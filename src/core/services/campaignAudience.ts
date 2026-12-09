import type { Campaign } from '@/types';
import type { ILeadRepository } from '../interfaces/storage';
import { supabase } from '../supabase/client';
import { collectCampaignCountryCodes, getEligibleLeadsForDispatch } from './MarketReviewGuard';

export async function campaignAudience(campaign: Campaign, repo: ILeadRepository) {
  if (process.env.NODE_ENV === 'production') {
    const {data,error} = await supabase.rpc('lead_market_review', {
      p_workspace:campaign.workspaceId, p_campaign:campaign.id, p_steps:campaign.steps,
    });
    if (error || !Number.isSafeInteger(data?.count) || !Array.isArray(data.countries)) {
      throw new Error('Campaign market review unavailable');
    }
    return { count: data.count as number, countries: data.countries as string[] };
  }
  const leads = typeof repo?.getLeads === 'function' ? await repo.getLeads(campaign.id,campaign.workspaceId) : [];
  const eligible = getEligibleLeadsForDispatch(campaign,leads);
  return {count:eligible.length,countries:collectCampaignCountryCodes(eligible)};
}
