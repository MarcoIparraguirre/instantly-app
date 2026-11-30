import { NextRequest, NextResponse } from 'next/server';
import { GoogleSheetsService } from '@/core/services/GoogleSheetsService';
import { container } from '@/core/container';
import { v4 as uuidv4 } from 'uuid';
import { Lead, LeadProcessingContext } from '@/types';
import { checkLeadQuota } from '@/core/services/WorkspaceQuotaService';

function parseProcessingContext(value: unknown): { context?: LeadProcessingContext; error?: string } {
  if (value === undefined) return { context: {} };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'Import context must be an object.' };
  }

  const input = value as Record<string, unknown>;
  const context: LeadProcessingContext = {};

  if (input.countryCode !== undefined) {
    if (typeof input.countryCode !== 'string') return { error: 'Country must be a string.' };
    const countryCode = input.countryCode.trim().toUpperCase();
    if (countryCode && !/^[A-Z]{2}$|^(OTHER|UNKNOWN)$/.test(countryCode)) {
      return { error: 'Country must be an ISO 3166-1 alpha-2 code, OTHER, or UNKNOWN.' };
    }
    if (countryCode) context.countryCode = countryCode;
  }

  if (input.audienceType !== undefined) {
    if (
      input.audienceType !== 'business' &&
      input.audienceType !== 'consumer' &&
      input.audienceType !== 'unknown' &&
      input.audienceType !== ''
    ) {
      return { error: 'Audience type is invalid.' };
    }
    if (input.audienceType) context.audienceType = input.audienceType;
  }

  for (const field of ['source', 'evidenceNote'] as const) {
    const fieldValue = input[field];
    if (fieldValue !== undefined) {
      if (typeof fieldValue !== 'string') return { error: `${field} must be a string.` };
      const maxLength = field === 'source' ? 200 : 1000;
      if (fieldValue.length > maxLength) {
        return { error: `${field} must be ${maxLength} characters or fewer.` };
      }
      if (fieldValue.trim()) context[field] = fieldValue.trim();
    }
  }

  if (input.collectedAt !== undefined) {
    if (
      typeof input.collectedAt !== 'string' ||
      (input.collectedAt &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(input.collectedAt) ||
          Number.isNaN(Date.parse(`${input.collectedAt}T00:00:00Z`)) ||
          new Date(`${input.collectedAt}T00:00:00Z`).toISOString().slice(0, 10) !== input.collectedAt))
    ) {
      return { error: 'Collection date must use YYYY-MM-DD format.' };
    }
    if (input.collectedAt) context.collectedAt = input.collectedAt;
  }

  return { context };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      campaignId,
      workspaceId,
      rows,
      emailColumn,
      selectedColumns,
      processingContext: rawProcessingContext
    }: {
      campaignId?: string;
      workspaceId?: string;
      rows?: Record<string, string>[];
      emailColumn?: string;
      selectedColumns?: string[];
      processingContext?: unknown;
    } = body;

    const parsedProcessingContext = parseProcessingContext(rawProcessingContext);
    if (parsedProcessingContext.error) {
      return NextResponse.json({ error: parsedProcessingContext.error }, { status: 400 });
    }
    const processingContext = parsedProcessingContext.context || {};

    if (!rows || !Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json(
        { error: 'No se recibieron filas para sincronizar.' },
        { status: 400 }
      );
    }

    const targetCampaignId = campaignId || 'campaign-1';
    let resolvedWorkspaceId =
      typeof workspaceId === 'string' && workspaceId.trim() ? workspaceId.trim() : undefined;
    if (!resolvedWorkspaceId && typeof container.campaignRepo?.getCampaignById === 'function') {
      const targetCampaign = await container.campaignRepo.getCampaignById(targetCampaignId);
      if (targetCampaign?.workspaceId) {
        resolvedWorkspaceId = targetCampaign.workspaceId;
      }
    }
    const targetWorkspaceId = resolvedWorkspaceId || 'ws-primary';
    const sheetsService = new GoogleSheetsService();
    const detectedCols = sheetsService.getDetectedColumns(rows);
    const activeEmailCol = emailColumn || sheetsService.detectEmailColumn(detectedCols, rows);
    const activeSelectedCols = Array.isArray(selectedColumns) ? selectedColumns : detectedCols;

    const mappedRows = sheetsService.mapRowsWithSelection(rows, activeEmailCol, activeSelectedCols);

    if (mappedRows.length === 0) {
      return NextResponse.json(
        {
          error: `No se encontraron correos válidos en la columna "${activeEmailCol}". Verifica que la columna seleccionada contenga direcciones con "@".`
        },
        { status: 400 }
      );
    }

    // Deduplicate incoming rows by lowercase email (keep latest row in file if duplicated)
    const uniqueIncomingMap = new Map<string, (typeof mappedRows)[0]>();
    for (const item of mappedRows) {
      const normEmail = item.email.toLowerCase().trim();
      uniqueIncomingMap.set(normEmail, item);
    }

    const blocklistItems = await container.blocklistRepo.getBlocklist();
    const blockedEmails = new Set(
      blocklistItems.filter(item => item.type === 'email').map(item => item.value.toLowerCase().trim())
    );
    const blockedDomains = new Set(
      blocklistItems.filter(item => item.type === 'domain').map(item => item.value.toLowerCase().trim())
    );
    const isSuppressed = (email: string) => {
      const normalizedEmail = email.toLowerCase().trim();
      const domain = normalizedEmail.split('@')[1];
      return blockedEmails.has(normalizedEmail) || Boolean(domain && blockedDomains.has(domain));
    };

    // Load existing leads for this campaign & workspace to perform incremental sync
    const existingLeads = await container.leadRepo.getLeads(targetCampaignId, targetWorkspaceId);
    const existingByEmail = new Map<string, Lead>();
    for (const lead of existingLeads) {
      if (lead.email) {
        existingByEmail.set(lead.email.toLowerCase().trim(), lead);
      }
    }

    let newAddedCount = 0;
    let updatedPendingCount = 0;
    let skippedSentCount = 0;
    let skippedSuppressedCount = 0;
    const leadsToUpsert: Lead[] = [];
    const selectedSet = new Set(activeSelectedCols);

    for (const [normEmail, item] of uniqueIncomingMap.entries()) {
      const existing = existingByEmail.get(normEmail);

      if (isSuppressed(normEmail)) {
        skippedSuppressedCount++;
        existingByEmail.delete(normEmail);
        continue;
      }

      if (existing) {
        // Lead already exists in this campaign!
        // Preserve status ('sent', 'replied', 'opened', 'pending') and lastContactedAt
        const updatedLead: Lead = {
          ...existing,
          workspaceId: existing.workspaceId || targetWorkspaceId,
          firstName: item.firstName || existing.firstName || '',
          lastName: item.lastName || existing.lastName || '',
          companyName: item.companyName || existing.companyName || '',
          website: item.website || existing.website || '',
          customVariables: item.customVariables || {},
          processingContext: {
            ...existing.processingContext,
            ...processingContext
          }
        };

        if (existing.status !== 'pending') {
          skippedSentCount++;
        } else {
          updatedPendingCount++;
        }

        leadsToUpsert.push(updatedLead);
        existingByEmail.delete(normEmail);
      } else {
        // Brand new lead -> insert as 'pending'
        const newLead: Lead = {
          id: uuidv4(),
          workspaceId: targetWorkspaceId,
          campaignId: targetCampaignId,
          email: item.email.trim(),
          firstName: item.firstName || '',
          lastName: item.lastName || '',
          companyName: item.companyName || '',
          website: item.website || '',
          status: 'pending',
          currentStep: 1,
          customVariables: item.customVariables || {},
          processingContext
        };
        newAddedCount++;
        leadsToUpsert.push(newLead);
      }
    }

    // Also prune unselected customVariables from any remaining existing leads in the campaign
    // so only the user's selected columns appear in the editor
    for (const remainingLead of existingByEmail.values()) {
      if (remainingLead.customVariables) {
        const filteredVars: Record<string, string> = {};
        for (const [k, v] of Object.entries(remainingLead.customVariables)) {
          if (selectedSet.has(k)) {
            filteredVars[k] = v;
          }
        }
        leadsToUpsert.push({
          ...remainingLead,
          workspaceId: remainingLead.workspaceId || targetWorkspaceId,
          customVariables: filteredVars
        });
      }
    }

    if (newAddedCount > 0) {
      const quota = await checkLeadQuota(targetWorkspaceId, newAddedCount);
      if (!quota.allowed) {
        return NextResponse.json(quota, { status: quota.status });
      }
    }

    await container.leadRepo.addLeads(leadsToUpsert);

    return NextResponse.json({
      success: true,
      newAddedCount,
      updatedPendingCount,
      skippedSentCount,
      skippedSuppressedCount,
      totalProcessed: uniqueIncomingMap.size,
      selectedColumns: activeSelectedCols,
      leads: leadsToUpsert
    });
  } catch (err: unknown) {
    console.error('Error syncing leads:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error al sincronizar los contactos en la base de datos' },
      { status: 500 }
    );
  }
}
