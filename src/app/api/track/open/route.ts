import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { checkRateLimit } from '@/core/security/rateLimiter';

// 1x1 transparent GIF
const TRANSPARENT_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

import { verifyTrackingSignature } from '@/core/security/crypto';

export async function GET(req: NextRequest) {
  const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
  const rateCheck = checkRateLimit('track-open', clientIp, 180, 60 * 1000);
  
  if (!rateCheck.allowed) {
    return new NextResponse(TRANSPARENT_GIF, {
      status: 200,
      headers: {
        'Content-Type': 'image/gif',
        'Cache-Control': 'no-store, no-cache, must-revalidate'
      }
    });
  }

  const leadId = req.nextUrl.searchParams.get('leadId');
  const campaignId = req.nextUrl.searchParams.get('campaignId');

  try {
    const signature = req.nextUrl.searchParams.get('sig');
    if (leadId && campaignId && signature && verifyTrackingSignature(signature, 'open/' + campaignId, leadId)) {
      if (process.env.NODE_ENV === 'production') {
        const { supabase } = await import('@/core/supabase/client');
        const { error } = await supabase.rpc('track_contact', { p_campaign: campaignId, p_lead: leadId, p_click: false });
        if (error) throw error;
      } else {
      const lead = await container.leadRepo.getLeadById(leadId);
      if (lead && lead.campaignId === campaignId && lead.status === 'sent') {
        lead.status = 'opened';
        if (lead.customVariables && 'ESTADO' in lead.customVariables) {
          lead.customVariables = { ...lead.customVariables, ESTADO: 'Abierto' };
        }
        await container.leadRepo.updateLead(lead);

        const targetCampId = campaignId || lead.campaignId;
        if (targetCampId) {
          const camp = await container.campaignRepo.getCampaignById(targetCampId);
          if (camp) {
            camp.stats.opened = (camp.stats.opened || 0) + 1;
            await container.campaignRepo.saveCampaign(camp);
          }
        }
      }
      }
    }
  } catch (err) {
    console.error('Open tracking error:', err);
  }

  return new NextResponse(TRANSPARENT_GIF, {
    status: 200,
    headers: {
      'Content-Type': 'image/gif',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      Pragma: 'no-cache',
      Expires: '0'
    }
  });
}
