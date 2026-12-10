import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { Campaign } from '@/types';
import {
  applyMarketReviewAckToOptions,
  missingReviewCountries
} from '@/core/services/MarketReviewGuard';
import { campaignAudience } from '@/core/services/campaignAudience';
import {
  authorizeWorkspaceRequest,
  isResourceWorkspaceAuthorized,
} from '@/core/security/workspaceAuth';

function getExplicitWorkspaceId(req: NextRequest, bodyWorkspaceId?: unknown): string | undefined {
  const { searchParams } = new URL(req.url);
  const queryWs = searchParams.get('workspaceId')?.trim();
  if (queryWs) return queryWs;
  if (typeof bodyWorkspaceId === 'string' && bodyWorkspaceId.trim()) {
    return bodyWorkspaceId.trim();
  }
  const headerWs = req.headers.get('x-workspace-id')?.trim();
  return headerWs || undefined;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeWorkspaceRequest(req, {
    allowUnscopedForSuperAdmin: true,
  });
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const campaign = await container.campaignRepo.getCampaignById(id);
  if (!campaign) {
    return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
  }

  if (!isResourceWorkspaceAuthorized(auth.caller, campaign.workspaceId)) {
    return NextResponse.json(
      { error: 'Forbidden: Campaign belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
      { status: 403 }
    );
  }

  const requestedWs = getExplicitWorkspaceId(req);
  if (requestedWs && campaign.workspaceId && campaign.workspaceId !== requestedWs) {
    return NextResponse.json({ error: 'Campaign not found in workspace' }, { status: 404 });
  }

  return NextResponse.json(campaign);
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await req.json()) as Record<string, unknown>;
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body.workspaceId,
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const existing = await container.campaignRepo.getCampaignById(id);
    if (!existing) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    if (!isResourceWorkspaceAuthorized(auth.caller, existing.workspaceId)) {
      return NextResponse.json(
        { error: 'Forbidden: Campaign belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
        { status: 403 }
      );
    }

    const requestedWs = getExplicitWorkspaceId(req, body.workspaceId);
    if (requestedWs && existing.workspaceId && existing.workspaceId !== requestedWs) {
      return NextResponse.json(
        { error: 'Forbidden: Campaign does not belong to the requested workspace' },
        { status: 403 }
      );
    }

    const marketReviewAcknowledged = body.marketReviewAcknowledged === true;
    const editable = ['name', 'status', 'steps', 'schedule', 'senderAccountIds', 'openTracking', 'clickTracking', 'options'];
    const cleanBody = Object.fromEntries(editable.filter(key => key in body).map(key => [key, body[key]]));
    if (cleanBody.options && typeof cleanBody.options === 'object') {
      cleanBody.options = { ...existing.options, ...cleanBody.options, marketReviewAck: existing.options?.marketReviewAck };
    }

    const updated: Campaign = {
      ...existing,
      ...(cleanBody as Partial<Campaign>),
      id,
      workspaceId: existing.workspaceId || requestedWs || 'ws-primary',
      updatedAt: new Date().toISOString()
    };

    if (updated.status === 'active' && typeof container.leadRepo?.getLeads === 'function') {
      const audience = await campaignAudience(updated, container.leadRepo);
      const missingCountries = missingReviewCountries(updated, audience.countries);

      if (missingCountries.length > 0) {
        if (marketReviewAcknowledged) {
          const actorEmail = auth.caller?.email || undefined;
          updated.options = applyMarketReviewAckToOptions(updated, missingCountries, actorEmail);
        } else {
          return NextResponse.json(
            {
              error: 'Market review confirmation required before activating campaign.',
              code: 'MARKET_REVIEW_REQUIRED',
              pendingCountries: missingCountries
            },
            { status: 428 }
          );
        }
      }
    }

    await container.campaignRepo.saveCampaign(updated);
    return NextResponse.json(updated);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update campaign' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await authorizeWorkspaceRequest(req, {
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const { id } = await params;
    const existing = await container.campaignRepo.getCampaignById(id);
    if (!existing) {
      return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }

    if (!isResourceWorkspaceAuthorized(auth.caller, existing.workspaceId)) {
      return NextResponse.json(
        { error: 'Forbidden: Campaign belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
        { status: 403 }
      );
    }

    const requestedWs = getExplicitWorkspaceId(req);
    if (requestedWs && existing.workspaceId && existing.workspaceId !== requestedWs) {
      return NextResponse.json(
        { error: 'Forbidden: Campaign does not belong to the requested workspace' },
        { status: 403 }
      );
    }

    if (typeof container.campaignRepo.deleteCampaign === 'function') {
      await container.campaignRepo.deleteCampaign(id);
    }
    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete campaign' },
      { status: 500 }
    );
  }
}
