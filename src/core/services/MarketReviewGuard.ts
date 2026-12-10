import { Campaign, CampaignOptions, Lead, MarketReviewAcknowledgement } from '@/types';

export const REVIEW_STATUS_DATE = '2026-12-01';

/**
 * Selects leads that are currently eligible for dispatch (step 1 pending or step 2+ follow-up due).
 */
export function getEligibleLeadsForDispatch(
  campaign: Campaign,
  leads: Lead[],
  nowMs: number = Date.now()
): Lead[] {
  return leads.filter(lead => {
    if (lead.status === 'pending') {
      return true;
    }
    if ((lead.status === 'sent' || lead.status === 'opened') && lead.lastContactedAt) {
      const nextStepNum = lead.currentStep || 1;
      const nextStep = campaign.steps.find(s => s.stepNumber === nextStepNum);
      if (!nextStep) return false;

      const waitMs = (nextStep.waitDays || 0) * 86400000;
      const elapsedMs = nowMs - new Date(lead.lastContactedAt).getTime();
      return elapsedMs >= waitMs;
    }
    return false;
  });
}

/**
 * Collects unique normalized country codes for a set of leads (using UNKNOWN when undeclared).
 */
export function collectCampaignCountryCodes(leads: Lead[]): string[] {
  if (leads.length === 0) return [];
  const codes = new Set<string>();
  for (const lead of leads) {
    const code = lead.processingContext?.countryCode?.trim().toUpperCase();
    codes.add(code || 'UNKNOWN');
  }
  return Array.from(codes);
}

/**
 * Returns country codes present among leads that are not yet covered by a market review acknowledgement.
 */
export function getMissingMarketReviewCountries(campaign: Campaign, leads: Lead[]): string[] {
  return missingReviewCountries(campaign, collectCampaignCountryCodes(leads));
}

export function missingReviewCountries(campaign: Campaign, countries: string[]): string[] {
  if (countries.length === 0) return [];

  const ack = campaign.options?.marketReviewAck;
  if (!ack || !ack.acknowledgedAt || !Array.isArray(ack.countries)) {
    return countries;
  }

  const covered = new Set(ack.countries.map(c => c.trim().toUpperCase()));
  return countries.filter(code => !covered.has(code));
}

/**
 * Creates a normalized MarketReviewAcknowledgement record (operational notice acknowledgement only, never legal consent).
 */
export function buildMarketReviewAck(
  countryCodes: string[],
  actorEmail?: string
): MarketReviewAcknowledgement {
  const normalized = Array.from(
    new Set(
      (countryCodes.length > 0 ? countryCodes : ['UNKNOWN']).map(c =>
        c.trim().toUpperCase() || 'UNKNOWN'
      )
    )
  );

  return {
    acknowledgedAt: new Date().toISOString(),
    countries: normalized,
    reviewStatusDate: REVIEW_STATUS_DATE,
    ...(actorEmail ? { acknowledgedBy: actorEmail } : {}),
  };
}

/**
 * Returns a CampaignOptions object preserving defaults and attaching a marketReviewAck.
 */
export function applyMarketReviewAckToOptions(
  campaign: Campaign,
  countryCodes: string[],
  actorEmail?: string
): CampaignOptions {
  const existingAckCountries = campaign.options?.marketReviewAck?.countries || [];
  const mergedCountries = Array.from(new Set([...existingAckCountries, ...countryCodes]));

  return {
    stopOnReply: campaign.options?.stopOnReply ?? true,
    stopOnDomainReply: campaign.options?.stopOnDomainReply ?? true,
    plainTextMode: campaign.options?.plainTextMode ?? false,
    openTracking: campaign.options?.openTracking ?? campaign.openTracking ?? true,
    clickTracking: campaign.options?.clickTracking ?? campaign.clickTracking ?? true,
    marketReviewAck: buildMarketReviewAck(mergedCountries, actorEmail),
  };
}
