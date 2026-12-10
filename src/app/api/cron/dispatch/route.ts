import { NextRequest, NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/core/security/cronAuth';
import { runCronBatch, type CronJob } from '@/core/services/cronWork';
import { supabase } from '@/core/supabase/client';
import { campaignAudience } from '@/core/services/campaignAudience';
import { leadFromRow } from '@/core/storage/supabase/SupabaseLeadRepository';
import type { Lead } from '@/types';
import { container } from '@/core/container';
import {
  getEligibleLeadsForDispatch,
  getMissingMarketReviewCountries, missingReviewCountries
} from '@/core/services/MarketReviewGuard';

export const maxDuration = 90;

const LOCK_TTL_MS = 60_000;

interface CronDispatchLockState {
  isRunning: boolean;
  startedAt: number;
}

function getDispatchLock(): CronDispatchLockState {
  const g = globalThis as unknown as { __misenderCronDispatchLock?: CronDispatchLockState };
  if (!g.__misenderCronDispatchLock) {
    g.__misenderCronDispatchLock = { isRunning: false, startedAt: 0 };
  }
  return g.__misenderCronDispatchLock;
}

async function handleCronDispatch(req: NextRequest, job?: CronJob): Promise<Response> {
  const auth = authorizeCronRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: 401 });
  }

  if (process.env.NODE_ENV === 'production' && !job) return runCronBatch('dispatch', null, item => handleCronDispatch(req, item));
  const lock = job ? { isRunning:false, startedAt:0 } : getDispatchLock();
  const now = Date.now();
  if (lock.isRunning && now - lock.startedAt < LOCK_TTL_MS) {
    return NextResponse.json({
      success: true,
      skipped: true,
      reason: 'already_running',
      startedAt: new Date(lock.startedAt).toISOString()
    });
  }

  lock.isRunning = true;
  lock.startedAt = now;

  try {
    const assigned = job ? await container.campaignRepo.getCampaignById(job.resource_id) : undefined;
    const campaigns = job ? (assigned?.workspaceId === job.workspace_id ? [assigned] : []) : await container.campaignRepo.getCampaigns(undefined, 'active');
    const activeCampaigns = campaigns.filter(c => c.status === 'active');

    let totalSent = 0;
    let moreDue = false;
    const details: Array<{
      campaignId: string;
      name: string;
      sentCount: number;
      processed: number;
      outsideScheduleWindow?: boolean;
      remainingPending?: number;
      error?: string;
    }> = [];

    async function dispatch(campaign: (typeof activeCampaigns)[number]) {
      try {
        let leads: Lead[] | undefined;
        if (typeof container.leadRepo?.getLeads === 'function') {
          let missingCountries: string[];
          if (job) {
            const review = await campaignAudience(campaign, container.leadRepo);
            missingCountries = missingReviewCountries(campaign,review.countries);
            const { data,error } = await supabase.rpc('dispatch_candidates',{p_workspace:job.workspace_id,p_campaign:campaign.id,p_limit:3});
            if (error) throw new Error('Dispatch candidates unavailable');
            leads = (data || []).map(leadFromRow);
          } else {
            leads = await container.leadRepo.getLeads(campaign.id, campaign.workspaceId);
            missingCountries = getMissingMarketReviewCountries(campaign, getEligibleLeadsForDispatch(campaign, leads));
          }
          if (missingCountries.length > 0) {
            details.push({
              campaignId: campaign.id,
              name: campaign.name,
              sentCount: 0,
              processed: 0,
              error: `Skipped: market review acknowledgement pending (${missingCountries.join(', ')})`
            });
            return;
          }
        }

        const result = await container.dispatcher.dispatchStep(campaign.id, {
          batchSize: job ? 3 : 15,
          respectSchedule: true,
          ...(leads ? { leads } : {}),
        });
        if (job && leads?.length === 3 && !result.dailyLimitReached &&
          (result.sentCount || result.bouncedCount || result.suppressedCount)) moreDue = true;
        totalSent += result.sentCount || 0;
        details.push({
          campaignId: campaign.id,
          name: campaign.name,
          sentCount: result.sentCount,
          processed: result.processed,
          outsideScheduleWindow: result.outsideScheduleWindow,
          remainingPending: result.remainingPending,
          ...(result.logs?.some(entry => entry.status === 'error') ? { error: 'SMTP delivery errors' } : {})
        });
      } catch (err: unknown) {
        details.push({
          campaignId: campaign.id,
          name: campaign.name,
          sentCount: 0,
          processed: 0,
          error: err instanceof Error ? err.message : 'Campaign dispatch failed'
        });
      }
    }

    const pending = activeCampaigns.values();
    await Promise.all(Array.from({ length: Math.min(4, activeCampaigns.length) }, async () => {
      for (const campaign of pending) await dispatch(campaign);
    }));

    if (!job && container.deliverabilityGuard) {
      await container.deliverabilityGuard
        .enforceWorkspaceDeliverability()
        .catch(err => {
          console.warn('Cron dispatch DeliverabilityGuard error:', err);
        });
    }

    const failed = details.some(item => item.error && !item.error.startsWith('Skipped:'));
    return NextResponse.json({
      success: !failed,
      timestamp: new Date().toISOString(),
      campaignsProcessed: details.filter(item => !item.error).length,
      totalSent, moreDue,
      details
    }, { status: failed ? 503 : 200 });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Cron dispatch failed' },
      { status: 500 }
    );
  } finally {
    lock.isRunning = false;
    lock.startedAt = 0;
  }
}

export async function GET(_req?: NextRequest) {
  return NextResponse.json({ error: 'POST required' }, { status: 405, headers: { Allow: 'POST' } });
}

export async function POST(req: NextRequest) {
  return handleCronDispatch(req);
}
