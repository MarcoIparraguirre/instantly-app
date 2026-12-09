import { NextRequest, NextResponse } from 'next/server';
import { listAuditLogs, recordAuditLog } from '@/core/security/auditLog';
import { NO_STORE_HEADERS } from '@/core/security/session';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';

function getClientIp(req: NextRequest): string | undefined {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || undefined;
}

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

export async function POST(req: NextRequest) {
  try {
    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body.workspaceId,
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;

    const action = typeof body.action === 'string' ? body.action.trim() : '';
    if (!action) {
      return NextResponse.json({ error: 'action is required' }, { status: 400 });
    }

    const workspaceId = auth.workspaceId || 'ws-primary';

    // Prefer authenticated session identity so callers cannot forge another actor in audit logs
    const actorId =
      auth.caller?.userId ||
      (typeof body.actorId === 'string' && body.actorId.trim()) ||
      req.headers.get('x-user-id')?.trim() ||
      undefined;
    const actorEmail =
      auth.caller?.email ||
      (typeof body.actorEmail === 'string' && body.actorEmail.trim()) ||
      req.headers.get('x-user-email')?.trim() ||
      undefined;

    const entry = await recordAuditLog({
      workspaceId,
      actorId,
      actorEmail,
      action,
      resourceType: typeof body.resourceType === 'string' ? body.resourceType.trim() : undefined,
      resourceId: typeof body.resourceId === 'string' ? body.resourceId.trim() : undefined,
      metadata:
        body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
          ? (body.metadata as Record<string, unknown>)
          : undefined,
      ipAddress: getClientIp(req),
      userAgent: req.headers.get('user-agent') || undefined,
    });

    return NextResponse.json({ success: true, entry }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record audit log' },
      { status: 500 }
    );
  }
}
