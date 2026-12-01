import { NextRequest, NextResponse } from 'next/server';
import { GoogleSheetsService } from '@/core/services/GoogleSheetsService';
import { container } from '@/core/container';
import { v4 as uuidv4 } from 'uuid';
import { Lead, LeadProcessingContext } from '@/types';
import { checkLeadQuota } from '@/core/services/WorkspaceQuotaService';
import { buildBlocklistMatcher, normalizeEmail } from '@/core/security/suppression';
import { normalizeCountryInput, parseProcessingContext } from '@/core/services/LeadContextValidator';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      campaignId,
      workspaceId,
      rows,
      emailColumn,
      selectedColumns,
      countryColumn,
      processingContext: rawProcessingContext
    }: {
      campaignId?: string;
      workspaceId?: string;
      rows?: Record<string, string>[];
      emailColumn?: string;
      selectedColumns?: string[];
      countryColumn?: string;
      processingContext?: unknown;
    } = body;

    const parsedProcessingContext = parseProcessingContext(rawProcessingContext);
    if (parsedProcessingContext.error) {
      return NextResponse.json({ error: parsedProcessingContext.error }, { status: 400 });
    }
    const baseProcessingContext = parsedProcessingContext.context || {};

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

    // Index raw rows by lowercase email so optional per-row countryColumn works even if not selected as a template variable
    const rawRowByEmail = new Map<string, Record<string, string>>();
    for (const row of rows) {
      const rawEmail = row[activeEmailCol];
      if (typeof rawEmail === 'string' && rawEmail.includes('@')) {
        rawRowByEmail.set(normalizeEmail(rawEmail), row);
      }
    }

    // Deduplicate incoming rows by lowercase email (keep latest row in file if duplicated)
    const uniqueIncomingMap = new Map<string, (typeof mappedRows)[0]>();
    for (const item of mappedRows) {
      uniqueIncomingMap.set(normalizeEmail(item.email), item);
    }

    const blocklistItems = await container.blocklistRepo.getBlocklist();
    const isSuppressed = buildBlocklistMatcher(blocklistItems);

    // Load existing leads for this campaign & workspace to perform incremental sync
    const existingLeads = await container.leadRepo.getLeads(targetCampaignId, targetWorkspaceId);
    const existingByEmail = new Map<string, Lead>();
    for (const lead of existingLeads) {
      if (lead.email) {
        existingByEmail.set(normalizeEmail(lead.email), lead);
      }
    }

    let newAddedCount = 0;
    let updatedPendingCount = 0;
    let skippedSentCount = 0;
    let skippedSuppressedCount = 0;
    const leadsToUpsert: Lead[] = [];
    const selectedSet = new Set(activeSelectedCols);

    const resolveRowContext = (normEmail: string): LeadProcessingContext => {
      if (typeof countryColumn === 'string' && countryColumn.trim()) {
        const rawRow = rawRowByEmail.get(normEmail);
        const rawCountry = rawRow?.[countryColumn.trim()];
        if (typeof rawCountry === 'string' && rawCountry.trim()) {
          const normalizedCountry = normalizeCountryInput(rawCountry);
          if (normalizedCountry) {
            return { ...baseProcessingContext, countryCode: normalizedCountry };
          }
        }
      }
      return { ...baseProcessingContext };
    };

    for (const [normEmail, item] of uniqueIncomingMap.entries()) {
      const existing = existingByEmail.get(normEmail);

      if (isSuppressed(normEmail) || existing?.status === 'unsubscribed') {
        skippedSuppressedCount++;
        if (existing && existing.status !== 'unsubscribed') {
          const nextVars = existing.customVariables ? { ...existing.customVariables } : {};
          if ('ESTADO' in nextVars) nextVars.ESTADO = 'Desuscrito';
          if ('Estado' in nextVars) nextVars.Estado = 'Desuscrito';
          leadsToUpsert.push({
            ...existing,
            status: 'unsubscribed',
            customVariables: nextVars
          });
        }
        existingByEmail.delete(normEmail);
        continue;
      }

      const rowContext = resolveRowContext(normEmail);

      if (existing) {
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
            ...rowContext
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
          processingContext: rowContext
        };
        newAddedCount++;
        leadsToUpsert.push(newLead);
      }
    }

    // Prune unselected customVariables from remaining existing leads in the campaign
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
      leads: leadsToUpsert.filter(l => l.status !== 'unsubscribed')
    });
  } catch (err: unknown) {
    console.error('Error syncing leads:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error al sincronizar los contactos en la base de datos' },
      { status: 500 }
    );
  }
}
