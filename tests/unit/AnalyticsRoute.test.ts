import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), report: vi.fn(), campaign: vi.fn() }));
vi.mock('@/core/security/workspaceAuth', () => ({ authorizeWorkspaceRequest: mocks.auth }));
vi.mock('@/core/container', () => ({ container: { analytics: { report: mocks.report }, campaignRepo: { getCampaignById: mocks.campaign } } }));
import { GET } from '@/app/api/analytics/route';

describe('Analytics API', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ ok: true, workspaceId: 'w' });
    mocks.report.mockResolvedValue({ totals: { sent: 3 } });
  });
  it('uses the authorized workspace and returns uncached results', async () => {
    const response = await GET(new NextRequest('http://localhost/api/analytics?from=2026-12-01&to=2026-12-03&timezone=America/Buenos_Aires'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mocks.report).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'w', from: '2026-12-01', to: '2026-12-03', timezone: 'America/Buenos_Aires' }));
  });
  it('rejects invalid dates before querying', async () => {
    expect((await GET(new NextRequest('http://localhost/api/analytics?from=2026-02-30'))).status).toBe(400);
    expect(mocks.report).not.toHaveBeenCalled();
  });
  it('does not expose another workspace campaign', async () => {
    mocks.campaign.mockResolvedValue({ id: 'private', workspaceId: 'private' });
    expect((await GET(new NextRequest('http://localhost/api/analytics?campaignId=private'))).status).toBe(404);
    expect(mocks.report).not.toHaveBeenCalled();
  });
  it('does not turn a database failure into fabricated zero metrics', async () => {
    mocks.report.mockRejectedValue(new Error('Database unavailable'));
    expect((await GET(new NextRequest('http://localhost/api/analytics'))).status).toBe(503);
  });
  it('honors an authorization rejection', async () => {
    mocks.auth.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) });
    expect((await GET(new NextRequest('http://localhost/api/analytics'))).status).toBe(403);
    expect(mocks.report).not.toHaveBeenCalled();
  });
});
