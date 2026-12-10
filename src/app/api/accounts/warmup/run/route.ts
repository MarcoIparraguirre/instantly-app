import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';
import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeWorkspaceRequest(req, { fallbackWorkspaceId: 'ws-primary' });
    if (!auth.ok) return auth.response;
    const result = await container.warmupService.runWarmupRound({ workspaceId: auth.workspaceId });
    return NextResponse.json(result);
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error running warmup round' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeWorkspaceRequest(req, { fallbackWorkspaceId: 'ws-primary' });
    if (!auth.ok) return auth.response;
    const logs = await container.warmupRepo.getWarmupLogs(50, auth.workspaceId);
    return NextResponse.json(logs);
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error fetching warmup logs' }, { status: 500 });
  }
}
