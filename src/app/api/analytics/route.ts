import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';
import { validateAnalyticsFilter, type AnalyticsFilter, type AnalyticsBucket } from '@/core/services/analytics';

export async function GET(req: NextRequest) {
  const auth = await authorizeWorkspaceRequest(req, { fallbackWorkspaceId: 'ws-primary' });
  if (!auth.ok) return auth.response;
  if (!auth.workspaceId) return NextResponse.json({ error: 'Workspace required' }, { status: 400 });
  const query = req.nextUrl.searchParams;
  const filter: AnalyticsFilter = {
    workspaceId: auth.workspaceId, campaignId: query.get('campaignId') || undefined,
    from: query.get('from') || undefined, to: query.get('to') || undefined,
    timezone: query.get('timezone') || 'UTC', bucket: (query.get('bucket') || 'day') as AnalyticsBucket,
  };
  try { validateAnalyticsFilter(filter); }
  catch { return NextResponse.json({ error: 'Invalid analytics filters' }, { status: 400 }); }
  try {
    if (filter.campaignId) {
      const campaign = await container.campaignRepo.getCampaignById(filter.campaignId);
      if (!campaign || (campaign.workspaceId || 'ws-primary') !== auth.workspaceId) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
    }
    return NextResponse.json(await container.analytics.report(filter), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Analytics report unavailable', error);
    return NextResponse.json({ error: 'Analytics unavailable. Try again later.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
