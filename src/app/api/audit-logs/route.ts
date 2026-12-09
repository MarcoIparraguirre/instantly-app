import { NextRequest, NextResponse } from 'next/server';
import { listAuditLogs } from '@/core/security/auditLog';
import { NO_STORE_HEADERS } from '@/core/security/session';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeWorkspaceRequest(req, {
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const workspaceId = auth.workspaceId;
    const action = searchParams.get('action')?.trim() || undefined;
    const rawLimit = searchParams.get('limit');
    const limit = rawLimit ? Number(rawLimit) : 100;

    const logs = await listAuditLogs({
      workspaceId,
      action,
      limit: Number.isFinite(limit) && limit > 0 ? limit : 100,
    });

    return NextResponse.json(
      {
        logs,
        count: logs.length,
        workspaceId: workspaceId || null,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch audit logs' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(_req?: NextRequest) {
  return NextResponse.json({ error: 'Audit events are recorded by the server' }, { status: 405, headers: { Allow: 'GET' } });
}
