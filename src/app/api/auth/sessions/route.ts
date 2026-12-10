import { NextRequest, NextResponse } from 'next/server';
import {
  NO_STORE_HEADERS,
  SESSION_COOKIE_NAME,
  isValidMutationOrigin,
  resolveCallerIdentity,
} from '@/core/security/session';
import {
  getSessionRecordById,
  listActiveSessionsForUser,
  revokeAllSessionsForUser,
  revokeSessionById,
  validateServerSession,
} from '@/core/security/sessionStore';
import { recordAuditLog } from '@/core/security/auditLog';

function getClientIp(req: NextRequest): string | undefined {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || undefined;
}

export async function GET(req: NextRequest) {
  const caller = resolveCallerIdentity(req);
  if (!caller) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid session required', code: 'UNAUTHORIZED' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (caller.sid) {
    const validation = await validateServerSession(caller.sid, { touch: true });
    if (!validation.valid) {
      return NextResponse.json(
        { error: 'Session revoked or expired', code: 'SESSION_REVOKED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
  }

  const targetUserIdParam = req.nextUrl.searchParams.get('userId')?.trim() || undefined;
  const targetEmailParam = req.nextUrl.searchParams.get('email')?.trim().toLowerCase() || undefined;

  if (
    caller.role !== 'super_admin' &&
    ((targetUserIdParam && targetUserIdParam !== caller.userId) ||
      (targetEmailParam && targetEmailParam !== caller.email))
  ) {
    return NextResponse.json(
      { error: 'Forbidden: You can only inspect your own active sessions', code: 'FORBIDDEN' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const sessions = await listActiveSessionsForUser({
    userId: caller.role === 'super_admin' ? targetUserIdParam || caller.userId : caller.userId,
    email: caller.role === 'super_admin' ? targetEmailParam || caller.email : caller.email,
    currentSid: caller.sid,
  });

  return NextResponse.json(
    {
      sessions,
      count: sessions.length,
    },
    { headers: NO_STORE_HEADERS }
  );
}

export async function DELETE(req: NextRequest) {
  if (!isValidMutationOrigin(req)) {
    return NextResponse.json(
      { error: 'Forbidden: Cross-origin request rejected', code: 'FORBIDDEN_ORIGIN' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const caller = resolveCallerIdentity(req);
  if (!caller) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid session required', code: 'UNAUTHORIZED' },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  if (caller.sid) {
    const validation = await validateServerSession(caller.sid, { touch: false });
    if (!validation.valid) {
      return NextResponse.json(
        { error: 'Session revoked or expired', code: 'SESSION_REVOKED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
  }

  const sidParam = req.nextUrl.searchParams.get('id')?.trim() || '';
  const scope = req.nextUrl.searchParams.get('scope')?.trim() || '';
  const targetUserIdParam = req.nextUrl.searchParams.get('userId')?.trim() || '';
  const targetEmailParam = req.nextUrl.searchParams.get('email')?.trim().toLowerCase() || '';

  // 1. Revoke a specific session by ID
  if (sidParam) {
    const targetSession = await getSessionRecordById(sidParam);
    if (!targetSession) {
      return NextResponse.json(
        { error: 'Session not found', code: 'NOT_FOUND' },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const ownsSession =
      (caller.userId && targetSession.userId === caller.userId) ||
      (caller.email && targetSession.email.toLowerCase() === caller.email);

    if (caller.role !== 'super_admin' && !ownsSession) {
      return NextResponse.json(
        { error: 'Forbidden: Cannot revoke another user session', code: 'FORBIDDEN' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    await revokeSessionById(sidParam, caller.role === 'super_admin' && !ownsSession ? 'admin_revoke' : 'user_revoke');

    await recordAuditLog({
      workspaceId: caller.workspaceId || 'ws-unassigned',
      actorId: caller.userId,
      actorEmail: caller.email,
      action: 'auth.session.revoked',
      resourceType: 'session',
      resourceId: sidParam,
      metadata: { targetEmail: targetSession.email },
      ipAddress: getClientIp(req),
      userAgent: req.headers.get('user-agent') || undefined,
    }).catch(() => {});

    const res = NextResponse.json(
      { success: true, revokedCount: 1, revokedId: sidParam },
      { headers: NO_STORE_HEADERS }
    );
    if (caller.sid && sidParam === caller.sid) {
      res.cookies.set(SESSION_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      });
    }
    return res;
  }

  // 2. Super Admin revoking all sessions of a target user
  if (targetUserIdParam || targetEmailParam) {
    const isSelf =
      (!targetUserIdParam || targetUserIdParam === caller.userId) &&
      (!targetEmailParam || targetEmailParam === caller.email);

    if (caller.role !== 'super_admin' && !isSelf) {
      return NextResponse.json(
        { error: 'Forbidden: Only Super Admin can revoke another user sessions', code: 'FORBIDDEN_SUPER_ADMIN' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const revokedCount = await revokeAllSessionsForUser({
      userId: targetUserIdParam || undefined,
      email: targetEmailParam || undefined,
      reason: isSelf ? 'user_logout_all' : 'admin_force_logout',
    });

    await recordAuditLog({
      workspaceId: caller.workspaceId || 'ws-unassigned',
      actorId: caller.userId,
      actorEmail: caller.email,
      action: 'auth.sessions.revoked_user',
      resourceType: 'session',
      resourceId: targetUserIdParam || targetEmailParam,
      metadata: { revokedCount, targetEmail: targetEmailParam || undefined },
      ipAddress: getClientIp(req),
      userAgent: req.headers.get('user-agent') || undefined,
    }).catch(() => {});

    return NextResponse.json(
      { success: true, revokedCount },
      { headers: NO_STORE_HEADERS }
    );
  }

  // 3. Revoke caller's own sessions (`scope=others` or `scope=all`)
  if (scope === 'others' || scope === 'all') {
    const revokedCount = await revokeAllSessionsForUser({
      userId: caller.userId,
      email: caller.email,
      exceptSid: scope === 'others' ? caller.sid : undefined,
      reason: scope === 'others' ? 'user_revoke_others' : 'user_logout_all',
    });

    await recordAuditLog({
      workspaceId: caller.workspaceId || 'ws-unassigned',
      actorId: caller.userId,
      actorEmail: caller.email,
      action: scope === 'others' ? 'auth.sessions.revoked_others' : 'auth.logout_all',
      resourceType: 'session',
      resourceId: caller.userId,
      metadata: { revokedCount },
      ipAddress: getClientIp(req),
      userAgent: req.headers.get('user-agent') || undefined,
    }).catch(() => {});

    const res = NextResponse.json(
      { success: true, scope, revokedCount },
      { headers: NO_STORE_HEADERS }
    );
    if (scope === 'all') {
      res.cookies.set(SESSION_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      });
    }
    return res;
  }

  return NextResponse.json(
    { error: 'Provide ?id=<sid>, ?scope=others, ?scope=all, or (Super Admin) ?userId= / ?email=' },
    { status: 400, headers: NO_STORE_HEADERS }
  );
}
