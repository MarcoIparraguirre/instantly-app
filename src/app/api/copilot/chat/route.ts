import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { checkFeatureAccess } from '@/core/services/WorkspaceQuotaService';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body?.workspaceId,
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;

    const workspaceId = auth.workspaceId;
    const access = await checkFeatureAccess(workspaceId, 'copilot');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }
    const result = await container.copilotService.process({
      ...body,
      ...(workspaceId ? { workspaceId } : {}),
    });
    return NextResponse.json(result);
  } catch (err: unknown) {
    console.error('Copilot API error:', err);
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Internal server error' }, { status: 500 });
  }
}
