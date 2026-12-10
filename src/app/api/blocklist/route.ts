import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { BlocklistItem, Lead } from '@/types';
import {
  buildBlocklistMatcher,
  markLeadUnsubscribed,
  parseSuppressionEntry,
} from '@/core/security/suppression';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';

function resolveWorkspaceId(req: NextRequest, body?: Record<string, unknown>): string {
  const { searchParams } = new URL(req.url);
  const queryWs = searchParams.get('workspaceId')?.trim();
  if (queryWs) return queryWs;
  if (body && typeof body.workspaceId === 'string' && body.workspaceId.trim()) {
    return body.workspaceId.trim();
  }
  const headerWs = req.headers.get('x-workspace-id')?.trim();
  return headerWs || 'ws-primary';
}

function resolveReason(rawReason: unknown): BlocklistItem['reason'] {
  if (
    rawReason === 'unsubscribed' ||
    rawReason === 'bounced' ||
    rawReason === 'spam_complaint'
  ) {
    return rawReason;
  }
  return 'manual';
}

async function computeAffectedWorkspaceLeads(
  workspaceId: string,
  entries: Array<{ type: 'email' | 'domain'; value: string }>
): Promise<Lead[]> {
  if (entries.length === 0 || typeof container.leadRepo?.getLeads !== 'function') {
    return [];
  }
  const allLeads = await Promise.resolve(container.leadRepo.getLeads(undefined, workspaceId));
  const nowIso = new Date().toISOString();
  const tempItems: BlocklistItem[] = entries.map((e, idx) => ({
    id: `preview-${idx}`,
    workspaceId,
    type: e.type,
    value: e.value,
    reason: 'manual',
    createdAt: nowIso,
  }));
  const matcher = buildBlocklistMatcher(tempItems);
  return allLeads.filter((l) => l.status !== 'unsubscribed' && matcher(l.email || ''));
}

async function propagateUnsubscribeToLeads(affectedLeads: Lead[]): Promise<number> {
  if (affectedLeads.length === 0) return 0;
  const updated = affectedLeads.map(markLeadUnsubscribed);
  if (typeof container.leadRepo?.addLeads === 'function') {
    await Promise.resolve(container.leadRepo.addLeads(updated));
    return updated.length;
  }
  if (typeof container.leadRepo?.updateLead === 'function') {
    for (const lead of updated) {
      await Promise.resolve(container.leadRepo.updateLead(lead));
    }
    return updated.length;
  }
  return 0;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeWorkspaceRequest(req, {
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const workspaceId = auth.workspaceId || resolveWorkspaceId(req);
    const checkRaw = searchParams.get('check');

    if (checkRaw !== null) {
      const parsed = parseSuppressionEntry(checkRaw);
      if (!parsed.ok) {
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      }

      let blocked = false;
      if (parsed.value.startsWith('sha256:')) {
        const allItems = await container.blocklistRepo.getBlocklist(workspaceId);
        blocked = allItems.some((item) => item.value.trim().toLowerCase() === parsed.value);
      } else {
        const probe = parsed.type === 'domain' ? `check@${parsed.value}` : parsed.value;
        blocked = await container.blocklistRepo.isBlocked(probe, workspaceId);
      }

      const currentWsItems = await container.blocklistRepo.getBlocklist(workspaceId);
      const inCurrentWorkspace = currentWsItems.some(
        (item) => item.value.trim().toLowerCase() === parsed.value
      );

      return NextResponse.json({
        query: checkRaw,
        normalized: parsed.value,
        type: parsed.type,
        isFreeDomain: parsed.isFreeDomain,
        blocked,
        inCurrentWorkspace,
        scope: 'global',
      });
    }

    const list = await container.blocklistRepo.getBlocklist(workspaceId);
    return NextResponse.json(list);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error fetching blocklist' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body?.workspaceId,
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;

    const workspaceId = auth.workspaceId || resolveWorkspaceId(req, body);
    const reason = resolveReason(body.reason);
    const isDryRun = body.dryRun === true;
    const allowFreeDomain = body.allowFreeDomain === true;
    const isBulk = Array.isArray(body.values);

    const rawInputs: string[] = isBulk
      ? (body.values as unknown[]).map((v) => String(v ?? ''))
      : [typeof body.value === 'string' ? body.value : ''];

    const explicitType =
      !isBulk && (body.type === 'email' || body.type === 'domain') ? body.type : undefined;

    if (!isBulk && !rawInputs[0].trim()) {
      return NextResponse.json({ error: 'value is required' }, { status: 400 });
    }

    const existingInWorkspace = await container.blocklistRepo.getBlocklist(workspaceId);
    const existingSet = new Set(existingInWorkspace.map((i) => i.value.trim().toLowerCase()));
    const seenNormalized = new Set<string>();

    const validEntries: Array<{ type: 'email' | 'domain'; value: string; isFreeDomain: boolean }> = [];
    const invalidEntries: Array<{ value: string; error: string }> = [];
    const duplicateEntries: string[] = [];

    for (const raw of rawInputs) {
      if (isBulk && !raw.trim()) continue;
      const parsed = parseSuppressionEntry(raw, explicitType);
      if (!parsed.ok) {
        invalidEntries.push({ value: raw, error: parsed.error });
        continue;
      }
      if (seenNormalized.has(parsed.value) || existingSet.has(parsed.value)) {
        duplicateEntries.push(parsed.value);
        continue;
      }
      seenNormalized.add(parsed.value);
      validEntries.push({
        type: parsed.type,
        value: parsed.value,
        isFreeDomain: parsed.isFreeDomain,
      });
    }

    const freeDomains = validEntries
      .filter((e) => e.type === 'domain' && e.isFreeDomain)
      .map((e) => e.value);

    const affectedLeads = await computeAffectedWorkspaceLeads(workspaceId, validEntries);
    const affectedCampaignIds = Array.from(new Set(affectedLeads.map((l) => l.campaignId).filter(Boolean)));

    if (isDryRun) {
      return NextResponse.json({
        dryRun: true,
        validEntries,
        invalidEntries,
        duplicateEntries,
        freeDomains,
        affectedLeadsCount: affectedLeads.length,
        affectedCampaignIds,
      });
    }

    if (!isBulk && invalidEntries.length > 0) {
      return NextResponse.json({ error: invalidEntries[0].error }, { status: 400 });
    }

    if (freeDomains.length > 0 && !allowFreeDomain) {
      return NextResponse.json(
        {
          error:
            'Bloquear un dominio de correo gratuito afectaría a todos los contactos de ese proveedor. Confirmá explícitamente para continuar.',
          code: 'FREE_DOMAIN_CONFIRM_REQUIRED',
          freeDomains,
        },
        { status: 422 }
      );
    }

    if (!isBulk) {
      const target = validEntries[0];
      if (!target) {
        const dupValue = duplicateEntries[0];
        const existingItem = existingInWorkspace.find(
          (i) => i.value.trim().toLowerCase() === dupValue
        );
        const dupAffected = existingItem
          ? await computeAffectedWorkspaceLeads(workspaceId, [
              { type: existingItem.type, value: existingItem.value },
            ])
          : [];
        const propagatedLeadsCount = await propagateUnsubscribeToLeads(dupAffected);
        return NextResponse.json(
          {
            ...(existingItem || {
              id: '',
              workspaceId,
              type: 'email' as const,
              value: dupValue || '',
              reason,
              createdAt: new Date().toISOString(),
            }),
            duplicate: true,
            propagatedLeadsCount,
          },
          { status: 201 }
        );
      }

      const item = await container.blocklistRepo.addToBlocklist({
        workspaceId,
        type: target.type,
        value: target.value,
        reason,
      });
      const propagatedLeadsCount = await propagateUnsubscribeToLeads(affectedLeads);
      return NextResponse.json(
        {
          ...item,
          isFreeDomain: target.isFreeDomain,
          propagatedLeadsCount,
        },
        { status: 201 }
      );
    }

    const added: BlocklistItem[] = [];
    for (const entry of validEntries) {
      const created = await container.blocklistRepo.addToBlocklist({
        workspaceId,
        type: entry.type,
        value: entry.value,
        reason,
      });
      added.push(created);
    }

    const propagatedLeadsCount = await propagateUnsubscribeToLeads(affectedLeads);
    return NextResponse.json(
      {
        added,
        skippedDuplicates: duplicateEntries.length,
        invalidEntries,
        freeDomains,
        propagatedLeadsCount,
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error adding to blocklist' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await authorizeWorkspaceRequest(req, {
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Missing id parameter' }, { status: 400 });
    }
    const workspaceId = auth.workspaceId || resolveWorkspaceId(req);
    const existingInWorkspace = await container.blocklistRepo.getBlocklist(workspaceId);
    const target = existingInWorkspace.find((item) => item.id === id);
    if (!target) {
      return NextResponse.json(
        { error: 'Blocklist entry not found in this workspace' },
        { status: 404 }
      );
    }
    await container.blocklistRepo.removeFromBlocklist(id, workspaceId);
    return NextResponse.json({ success: true, deletedId: id, workspaceId });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error removing from blocklist' },
      { status: 400 }
    );
  }
}
