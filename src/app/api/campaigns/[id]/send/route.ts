import { NextRequest, NextResponse } from 'next/server';
import { executeCampaignStep } from '@/lib/emailEngine';
import { container } from '@/core/container';
import {
  applyMarketReviewAckToOptions,
  getEligibleLeadsForDispatch,
  getMissingMarketReviewCountries
} from '@/core/services/MarketReviewGuard';
import {
  authorizeWorkspaceRequest,
  isResourceWorkspaceAuthorized,
} from '@/core/security/workspaceAuth';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body.workspaceId,
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const simulationOnly = Boolean(body.simulationOnly ?? false);
    const batchSize = typeof body.batchSize === 'number' ? body.batchSize : undefined;
    const respectSchedule = Boolean(body.respectSchedule ?? false);
    const marketReviewAcknowledged = body.marketReviewAcknowledged === true;
    const origin = new URL(req.url).origin;

    const { searchParams } = new URL(req.url);
    const requestedWs =
      searchParams.get('workspaceId')?.trim() ||
      (typeof body.workspaceId === 'string' && body.workspaceId.trim()) ||
      req.headers.get('x-workspace-id')?.trim() ||
      undefined;

    const campaign = await container.campaignRepo.getCampaignById(id);
    if (!campaign) {
      return NextResponse.json({ error: `Campaign ${id} not found` }, { status: 404 });
    }

    if (!isResourceWorkspaceAuthorized(auth.caller, campaign.workspaceId)) {
      return NextResponse.json(
        { error: 'Forbidden: Campaign belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
        { status: 403 }
      );
    }

    if (requestedWs && campaign.workspaceId && campaign.workspaceId !== requestedWs) {
      return NextResponse.json(
        { error: 'Forbidden: Campaign does not belong to the requested workspace' },
        { status: 403 }
      );
    }

    if (!simulationOnly) {
      const leads = await container.leadRepo.getLeads(id, campaign.workspaceId);
      const eligibleLeads = getEligibleLeadsForDispatch(campaign, leads);
      const missingCountries = getMissingMarketReviewCountries(campaign, eligibleLeads);

      if (missingCountries.length > 0) {
        if (marketReviewAcknowledged) {
          const actorEmail = req.headers.get('x-user-email')?.trim() || undefined;
          const updated = {
            ...campaign,
            options: applyMarketReviewAckToOptions(campaign, missingCountries, actorEmail)
          };
          await container.campaignRepo.saveCampaign(updated);
        } else {
          return NextResponse.json(
            {
              error: 'Market review confirmation required before live dispatch.',
              code: 'MARKET_REVIEW_REQUIRED',
              pendingCountries: missingCountries
            },
            { status: 428 }
          );
        }
      }
    }

    const result = await executeCampaignStep(id, {
      simulationOnly,
      batchSize,
      respectSchedule,
      baseUrl: process.env.NEXT_PUBLIC_APP_URL || origin
    });
    return NextResponse.json(result);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error executing campaign send' },
      { status: 400 }
    );
  }
}
