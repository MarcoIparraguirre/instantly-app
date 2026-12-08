import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { checkFeatureAccess } from '@/core/services/WorkspaceQuotaService';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const workspaceId =
      (typeof body?.workspaceId === 'string' && body.workspaceId.trim()) ||
      req.headers.get('x-workspace-id')?.trim() ||
      undefined;
    const access = await checkFeatureAccess(workspaceId, 'copilot');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }
    const result = await container.copilotService.process(body);
    return NextResponse.json(result);
  } catch (err: unknown) {
    console.error('Copilot API error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}
