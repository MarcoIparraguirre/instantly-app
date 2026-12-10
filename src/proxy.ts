import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import {
  SESSION_COOKIE_NAME,
  isSessionAuthEnforced,
  isStrictProductionSessionMode,
  isValidMutationOrigin,
  verifySessionToken,
} from '@/core/security/session';

// Public endpoints that must remain accessible without a session cookie
const PUBLIC_API_PREFIXES = [
  '/api/track/',
  '/api/auth/session',
  '/api/billing/webhook',
  '/api/health',
];

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isPublicApiRoute(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some((prefix) =>
    prefix.endsWith('/')
      ? pathname.startsWith(prefix)
      : pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function matchesRoute(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

function safeSecretEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const method = req.method.toUpperCase();
  const isMutating = MUTATING_METHODS.has(method);

  if (Number(req.headers.get('content-length')) > 2 * 1024 * 1024) {
    return NextResponse.json({ error: 'Request body too large' }, { status: 413 });
  }

  if (isMutating && req.body) {
    const reader = req.clone().body?.getReader();
    let bytes = 0;
    if (reader) {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > 2 * 1024 * 1024) {
            void reader.cancel();
            return NextResponse.json({ error: 'Request body too large' }, { status: 413 });
          }
        }
      } finally { reader.releaseLock(); }
    }
  }

  // 1. Allow public endpoints (tracking telemetry, auth session, billing webhooks, health)
  if (isPublicApiRoute(pathname)) {
    // Defense-in-depth CSRF check for cookie-authenticated session mutations
    if (pathname === '/api/auth/session' && isMutating && !isValidMutationOrigin(req)) {
      return NextResponse.json(
        { error: 'Forbidden: Cross-origin request rejected', code: 'FORBIDDEN_ORIGIN' },
        { status: 403 }
      );
    }

    const res = NextResponse.next();
    res.headers.set(
      'X-MiSender-Route-Type',
      pathname.startsWith('/api/track/') ? 'public-telemetry' : 'public'
    );
    return res;
  }

  // 2. Multi-tenant & verified identity header preparation (strip client-spoofed identity headers)
  const reqHeaders = new Headers(req.headers);
  reqHeaders.delete('x-session-id');
  reqHeaders.delete('x-user-id');
  reqHeaders.delete('x-user-email');
  reqHeaders.delete('x-user-role');
  reqHeaders.delete('x-allowed-workspaces');
  reqHeaders.delete('x-agency-id');

  const headerWorkspace = req.headers.get('x-workspace-id')?.trim() || '';
  const queryWorkspace = req.nextUrl.searchParams.get('workspaceId')?.trim() || '';
  const workspaceIdParam = matchesRoute(pathname, '/api/workspaces')
    ? req.nextUrl.searchParams.get('id')?.trim() || ''
    : '';

  // 2b. Allow authorized /api/cron/ requests when CRON_SECRET matches
  const cronSecret = process.env.CRON_SECRET;
  if (pathname.startsWith('/api/cron/') && cronSecret) {
    const authHeader = req.headers.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const xCronSecret = req.headers.get('x-cron-secret');

    if (
      (bearerMatch && safeSecretEqual(bearerMatch[1].trim(), cronSecret)) ||
      (xCronSecret && safeSecretEqual(xCronSecret.trim(), cronSecret))
    ) {
      if (!headerWorkspace) {
        reqHeaders.set('x-workspace-id', queryWorkspace || 'ws-primary');
      }
      return NextResponse.next({
        request: {
          headers: reqHeaders,
        },
      });
    }
  }

  // 3. Verify misender_session cookie whenever present (even in dev/unconfigured mode)
  const sessionCookie = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  let validSession: ReturnType<typeof verifySessionToken> = null;

  const managementRoute = ['/api/team', '/api/workspaces', '/api/user-profile'].includes(pathname);
  if (managementRoute && !sessionCookie) {
    return NextResponse.json({ error: 'Iniciá sesión' }, { status: 401 });
  }
  if (sessionCookie) {
    validSession = verifySessionToken(sessionCookie);
    if (validSession && isStrictProductionSessionMode()) {
      const { validateServerSession } = await import('@/core/security/sessionStore');
      if (!(await validateServerSession(validSession.sid, { touch: false })).valid) validSession = null;
    }
    if (!validSession) {
      return NextResponse.json(
        { error: 'Unauthorized: Invalid or expired session' },
        { status: 401 }
      );
    }

    // 3a. CSRF defense-in-depth: validate Origin header on cookie-authenticated mutations
    if (isMutating && !isValidMutationOrigin(req)) {
      return NextResponse.json(
        { error: 'Forbidden: Cross-origin request rejected', code: 'FORBIDDEN_ORIGIN' },
        { status: 403 }
      );
    }

    // 3b. Centralized RBAC enforcement
    if (
      validSession.role === 'viewer' &&
      isMutating &&
      !matchesRoute(pathname, '/api/auth/sessions')
    ) {
      return NextResponse.json(
        {
          error: 'Forbidden: Read-only viewer role cannot perform write operations',
          code: 'FORBIDDEN_READ_ONLY',
        },
        { status: 403 }
      );
    }

    if (matchesRoute(pathname, '/api/admin') && validSession.role !== 'super_admin') {
      return NextResponse.json(
        { error: 'Forbidden: Super Admin role required', code: 'FORBIDDEN_SUPER_ADMIN' },
        { status: 403 }
      );
    }

    if (
      isMutating &&
      (matchesRoute(pathname, '/api/team') || matchesRoute(pathname, '/api/workspaces')) &&
      validSession.role !== 'super_admin' &&
      validSession.role !== 'admin'
    ) {
      return NextResponse.json(
        { error: 'Forbidden: Admin or Super Admin role required', code: 'FORBIDDEN_ROLE' },
        { status: 403 }
      );
    }

    if (
      isMutating &&
      (pathname === '/api/billing/checkout' || pathname === '/api/billing/verify') &&
      validSession.role !== 'super_admin' &&
      validSession.role !== 'admin'
    ) {
      return NextResponse.json(
        {
          error: 'Forbidden: Admin or Super Admin role required for billing operations',
          code: 'FORBIDDEN_BILLING_ROLE',
        },
        { status: 403 }
      );
    }

    // 3c. Multi-tenant workspace isolation
    if (validSession.role !== 'super_admin') {
      if (managementRoute && req.method !== 'GET' && validSession.role !== 'admin') {
        return NextResponse.json({ error: 'Acceso reservado al administrador' }, { status: 403 });
      }
      const allowed = new Set(validSession.allowedWorkspaceIds || []);
      if (validSession.workspaceId) {
        allowed.add(validSession.workspaceId);
      }

      if (
        (queryWorkspace && !allowed.has(queryWorkspace)) ||
        (headerWorkspace && !allowed.has(headerWorkspace)) ||
        (workspaceIdParam && !allowed.has(workspaceIdParam))
      ) {
        return NextResponse.json(
          { error: 'Forbidden: Workspace access denied for this session' },
          { status: 403 }
        );
      }
    }

    if (validSession.sid) {
      reqHeaders.set('x-session-id', validSession.sid);
    }
    reqHeaders.set('x-user-id', validSession.userId);
    reqHeaders.set('x-user-email', validSession.email);
    reqHeaders.set('x-user-role', validSession.role);
    reqHeaders.set('x-allowed-workspaces', (validSession.allowedWorkspaceIds || []).join(','));
    if (validSession.agencyId) {
      reqHeaders.set('x-agency-id', validSession.agencyId);
    }
    const effectiveWorkspaceId = queryWorkspace || headerWorkspace || validSession.workspaceId;
    if (effectiveWorkspaceId) {
      reqHeaders.set('x-workspace-id', effectiveWorkspaceId);
    } else {
      reqHeaders.delete('x-workspace-id');
    }
  }

  // 4. API Authentication Enforcement (MISENDER_API_KEY / APP_API_KEY / ENFORCE_SESSION_AUTH / prod)
  const requiredApiKey = process.env.MISENDER_API_KEY || process.env.APP_API_KEY;
  const providedKey =
    req.headers.get('x-api-key') ||
    req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!sessionCookie && providedKey && pathname.startsWith('/api/v1/')) {
    return NextResponse.next({ request: { headers: reqHeaders } });
  }
  const hasValidApiKey = Boolean(
    !isStrictProductionSessionMode() && requiredApiKey &&
      providedKey &&
      safeSecretEqual(providedKey.trim(), requiredApiKey.trim())
  );

  if (requiredApiKey && providedKey && !hasValidApiKey) {
    return NextResponse.json(
      { error: 'Forbidden: Invalid API key credentials' },
      { status: 403 }
    );
  }

  if (isSessionAuthEnforced() && !validSession && !hasValidApiKey) {
    return NextResponse.json(
      { error: 'Unauthorized: Valid session cookie or API key required' },
      { status: 401 }
    );
  }

  if (requiredApiKey && !validSession && !hasValidApiKey) {
    return NextResponse.json(
      {
        error:
          'Unauthorized: Authentication required (provide session cookie, x-api-key, or Authorization Bearer header)',
      },
      { status: 401 }
    );
  }

  if (!validSession && !reqHeaders.get('x-workspace-id')) {
    reqHeaders.set('x-workspace-id', queryWorkspace || headerWorkspace || 'ws-primary');
  }

  return NextResponse.next({
    request: {
      headers: reqHeaders,
    },
  });
}

export const config = {
  matcher: ['/api/:path*'],
};
