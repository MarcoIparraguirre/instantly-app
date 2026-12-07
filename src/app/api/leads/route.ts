import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { v4 as uuidv4 } from 'uuid';
import { BlocklistItem, Lead } from '@/types';
import { checkLeadQuota } from '@/core/services/WorkspaceQuotaService';
import {
  buildBlocklistMatcher,
  markLeadUnsubscribed,
  normalizeEmail
} from '@/core/security/suppression';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const campaignId = searchParams.get('campaignId') || undefined;
  const workspaceId = searchParams.get('workspaceId') || undefined;
  const leads = await container.leadRepo.getLeads(campaignId, workspaceId);
  return NextResponse.json(leads);
}

export async function POST(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const body = await req.json();
    const items = Array.isArray(body) ? body : [body];

    const newLeads: Lead[] = items.map(item => ({
      id: item.id || uuidv4(),
      workspaceId:
        item.workspaceId ||
        (!Array.isArray(body) ? body?.workspaceId : undefined) ||
        searchParams.get('workspaceId') ||
        'ws-primary',
      campaignId: item.campaignId || 'campaign-1',
      email: item.email,
      firstName: item.firstName || '',
      lastName: item.lastName || '',
      companyName: item.companyName || '',
      website: item.website || '',
      status: 'pending',
      currentStep: 1,
      customVariables: item.customVariables || {},
      ...(item.processingContext && typeof item.processingContext === 'object'
        ? { processingContext: item.processingContext }
        : {})
    }));

    // Enforce global suppression list before inserting
    const blocklistItems =
      typeof container.blocklistRepo?.getBlocklist === 'function'
        ? await container.blocklistRepo.getBlocklist()
        : [];
    const isSuppressed = buildBlocklistMatcher(blocklistItems);

    const allowedLeads: Lead[] = [];
    const leadsByWorkspace = new Map<string, Lead[]>();
    for (const lead of newLeads) {
      if (isSuppressed(lead.email || '')) {
        continue;
      }
      const wsId = lead.workspaceId || 'ws-primary';
      const bucket = leadsByWorkspace.get(wsId) || [];
      bucket.push(lead);
      leadsByWorkspace.set(wsId, bucket);
    }

    for (const [wsId, wsNewLeads] of leadsByWorkspace.entries()) {
      const existing = await container.leadRepo.getLeads(undefined, wsId);
      const existingIds = new Set(existing.map(l => l.id));
      const existingById = new Map(existing.map(l => [l.id, l]));
      const existingByKey = new Map(
        existing.map(l => [`${l.campaignId || 'campaign-1'}:${normalizeEmail(l.email || '')}`, l])
      );
      const seenIncoming = new Set<string>();
      let netNewCount = 0;

      for (const candidate of wsNewLeads) {
        const key = `${candidate.campaignId || 'campaign-1'}:${normalizeEmail(candidate.email || '')}`;
        const prev = existingById.get(candidate.id) || existingByKey.get(key);
        if (prev?.status === 'unsubscribed') {
          continue;
        }
        allowedLeads.push(candidate);
        if (existingIds.has(candidate.id) || existingByKey.has(key) || seenIncoming.has(key)) {
          continue;
        }
        seenIncoming.add(key);
        netNewCount++;
      }

      if (netNewCount > 0) {
        const quota = await checkLeadQuota(wsId, netNewCount);
        if (!quota.allowed) {
          return NextResponse.json(quota, { status: quota.status });
        }
      }
    }

    if (allowedLeads.length > 0) {
      await container.leadRepo.addLeads(allowedLeads);
    }
    return NextResponse.json(allowedLeads, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to add leads' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const campaignId = searchParams.get('campaignId');
    if (!campaignId) {
      return NextResponse.json(
        { error: 'campaignId query parameter is strictly required to prevent global lead deletion' },
        { status: 400 }
      );
    }
    await container.leadRepo.deleteLeads(campaignId);
    return NextResponse.json({ success: true, clearedCampaignId: campaignId });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete leads' },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const campaignId = searchParams.get('campaignId') || undefined;
    const workspaceId = searchParams.get('workspaceId') || undefined;
    const body = await req.json();

    if (body.action === 'reset_status') {
      const leads = await container.leadRepo.getLeads(
        campaignId,
        workspaceId || body.workspaceId || undefined
      );
      const blocklistItems =
        typeof container.blocklistRepo?.getBlocklist === 'function'
          ? await container.blocklistRepo.getBlocklist()
          : [];
      const isSuppressed = buildBlocklistMatcher(blocklistItems);

      let skippedUnsubscribedCount = 0;
      const toSave: Lead[] = [];

      for (const l of leads) {
        const suppressed = l.status === 'unsubscribed' || isSuppressed(l.email || '');
        if (suppressed) {
          skippedUnsubscribedCount++;
          if (l.status !== 'unsubscribed') {
            const nextVars = l.customVariables ? { ...l.customVariables } : {};
            if ('ESTADO' in nextVars) nextVars.ESTADO = 'Desuscrito';
            if ('Estado' in nextVars) nextVars.Estado = 'Desuscrito';
            toSave.push({
              ...l,
              status: 'unsubscribed',
              customVariables: nextVars
            });
          }
          continue;
        }

        const nextCustomVars = l.customVariables ? { ...l.customVariables } : {};
        if ('ESTADO' in nextCustomVars) nextCustomVars.ESTADO = 'Pendiente';
        if ('Estado' in nextCustomVars) nextCustomVars.Estado = 'Pendiente';
        toSave.push({
          ...l,
          status: 'pending' as const,
          currentStep: 1,
          lastContactedAt: undefined,
          customVariables: nextCustomVars
        });
      }

      if (toSave.length > 0) {
        await container.leadRepo.addLeads(toSave);
      }
      const resetCount = toSave.filter(l => l.status === 'pending').length;
      return NextResponse.json({
        success: true,
        count: resetCount,
        skippedUnsubscribedCount
      });
    }

    if (body.action === 'update_lead' && body.lead) {
      const existing =
        typeof container.leadRepo.getLeadById === 'function'
          ? await Promise.resolve(container.leadRepo.getLeadById(body.lead.id))
          : undefined;

      const leadWorkspaceId =
        body.lead.workspaceId || workspaceId || body.workspaceId || existing?.workspaceId || 'ws-primary';
      const mergedCustomVariables =
        body.lead.customVariables !== undefined
          ? body.lead.customVariables
          : existing?.customVariables;
      const mergedProcessingContext =
        body.lead.processingContext !== undefined
          ? (existing?.processingContext && body.replaceProcessingContext !== true
              ? { ...existing.processingContext, ...body.lead.processingContext }
              : body.lead.processingContext)
          : existing?.processingContext;

      const updatedLead: Lead = {
        ...(existing || {}),
        ...body.lead,
        workspaceId: leadWorkspaceId,
        ...(mergedCustomVariables !== undefined ? { customVariables: mergedCustomVariables } : {}),
        ...(mergedProcessingContext !== undefined ? { processingContext: mergedProcessingContext } : {})
      };

      // Prevent silent reactivation or email-swap evasion for unsubscribed/suppressed contacts
      if (existing?.status === 'unsubscribed') {
        if (updatedLead.status !== 'unsubscribed') {
          return NextResponse.json(
            {
              error:
                'Los contactos dados de baja no pueden reactivarse desde la edición de leads.',
              code: 'SUPPRESSED_REACTIVATION_BLOCKED'
            },
            { status: 409 }
          );
        }
        if (
          normalizeEmail(existing.email || '') !== normalizeEmail(updatedLead.email || '')
        ) {
          return NextResponse.json(
            {
              error: 'No se puede modificar el email de un contacto dado de baja.',
              code: 'SUPPRESSED_EMAIL_LOCKED'
            },
            { status: 409 }
          );
        }
      }

      if (
        updatedLead.status !== 'unsubscribed' &&
        typeof container.blocklistRepo?.isBlocked === 'function' &&
        (await container.blocklistRepo.isBlocked(updatedLead.email))
      ) {
        return NextResponse.json(
          {
            error:
              'Esta dirección o dominio está en la lista global de exclusión y no puede activarse.',
            code: 'SUPPRESSED_REACTIVATION_BLOCKED'
          },
          { status: 409 }
        );
      }

      if (updatedLead.status === 'unsubscribed') {
        if (
          typeof container.blocklistRepo?.isBlocked === 'function' &&
          !(await container.blocklistRepo.isBlocked(updatedLead.email))
        ) {
          await container.blocklistRepo.addToBlocklist({
            workspaceId: updatedLead.workspaceId,
            type: 'email',
            value: updatedLead.email,
            reason: 'unsubscribed'
          });
        }

        const finalPrimary = markLeadUnsubscribed(updatedLead);
        await Promise.resolve(container.leadRepo.updateLead(finalPrimary));

        // Propagate opt-out to sibling leads in the same workspace
        if (typeof container.leadRepo.getLeads === 'function') {
          const normTarget = normalizeEmail(finalPrimary.email || '');
          const wsLeads = await Promise.resolve(
            container.leadRepo.getLeads(undefined, leadWorkspaceId)
          );
          for (const sibling of wsLeads) {
            if (
              sibling.id !== finalPrimary.id &&
              sibling.status !== 'unsubscribed' &&
              normalizeEmail(sibling.email || '') === normTarget
            ) {
              await Promise.resolve(container.leadRepo.updateLead(markLeadUnsubscribed(sibling)));
            }
          }
        }

        return NextResponse.json({ success: true, lead: finalPrimary });
      }

      await Promise.resolve(container.leadRepo.updateLead(updatedLead));
      return NextResponse.json({ success: true, lead: updatedLead });
    }

    if (body.action === 'bulk_unsubscribe') {
      const wsId =
        (typeof body.workspaceId === 'string' && body.workspaceId.trim()) ||
        workspaceId ||
        req.headers.get('x-workspace-id')?.trim() ||
        'ws-primary';
      const leadIdsSet = new Set<string>(
        Array.isArray(body.leadIds)
          ? body.leadIds.map((id: unknown) => String(id || '').trim()).filter(Boolean)
          : []
      );
      const targetEmails = new Set<string>(
        Array.isArray(body.emails)
          ? body.emails.map((e: unknown) => normalizeEmail(String(e || ''))).filter(Boolean)
          : []
      );
      const reason: BlocklistItem['reason'] =
        body.reason === 'bounced' || body.reason === 'spam_complaint' || body.reason === 'manual'
          ? body.reason
          : 'unsubscribed';

      const wsLeads = await Promise.resolve(container.leadRepo.getLeads(undefined, wsId));
      for (const lead of wsLeads) {
        if (leadIdsSet.has(lead.id) && lead.email) {
          targetEmails.add(normalizeEmail(lead.email));
        }
      }

      if (targetEmails.size === 0) {
        return NextResponse.json(
          { error: 'leadIds or emails required for bulk_unsubscribe' },
          { status: 400 }
        );
      }

      let blocklistAddedCount = 0;
      if (typeof container.blocklistRepo?.addToBlocklist === 'function') {
        for (const email of targetEmails) {
          const alreadyBlocked =
            typeof container.blocklistRepo.isBlocked === 'function'
              ? await container.blocklistRepo.isBlocked(email)
              : false;
          if (!alreadyBlocked) {
            await container.blocklistRepo.addToBlocklist({
              workspaceId: wsId,
              type: 'email',
              value: email,
              reason
            });
            blocklistAddedCount++;
          }
        }
      }

      const toUnsubscribe = wsLeads
        .filter((l) => l.status !== 'unsubscribed' && targetEmails.has(normalizeEmail(l.email || '')))
        .map(markLeadUnsubscribed);

      if (toUnsubscribe.length > 0) {
        if (typeof container.leadRepo.addLeads === 'function') {
          await Promise.resolve(container.leadRepo.addLeads(toUnsubscribe));
        } else {
          for (const item of toUnsubscribe) {
            await Promise.resolve(container.leadRepo.updateLead(item));
          }
        }
      }

      return NextResponse.json({
        success: true,
        unsubscribedCount: toUnsubscribe.length,
        blocklistAddedCount,
        emails: Array.from(targetEmails)
      });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update leads' },
      { status: 500 }
    );
  }
}
