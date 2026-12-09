import { NextRequest, NextResponse } from 'next/server';
import {
  CallerIdentity,
  NO_STORE_HEADERS,
  SESSION_COOKIE_NAME,
  isSessionAuthEnforced,
  readSessionCookieFromRequest,
  resolveCallerIdentity,
} from '@/core/security/session';
import { validateServerSession } from '@/core/security/sessionStore';
import { UserRole } from '@/types';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface AuthorizeWorkspaceOptions {
  /** Candidate workspaceId read from request JSON body */
  bodyWorkspaceId?: unknown;
  /** Additional workspaceIds present in batch request arrays */
  additionalWorkspaceIds?: unknown[];
  /** Fallback workspaceId when unauthenticated dev/test or super_admin omits workspaceId */
  fallbackWorkspaceId?: string;
  /** When true, super_admin or unauthenticated dev/test requests without workspaceId get `undefined` */
  allowUnscopedForSuperAdmin?: boolean;
  /** Require an authenticated session regardless of ENFORCE_SESSION_AUTH */
  requireAuth?: boolean;
  /** Restrict allowed roles when a caller is present (or always with requireAuth) */
  allowedRoles?: UserRole[];
  /** Custom error code when role check fails */
  roleErrorCode?: string;
  /** Custom error message when role check fails */
  roleErrorMessage?: string;
  /** Allow read-only viewer role on mutating methods (default false) */
  allowViewerWrite?: boolean;
}

export type WorkspaceAuthResult =
  | {
      ok: true;
      workspaceId: string | undefined;
      caller: CallerIdentity | null;
    }
  | {
      ok: false;
      response: NextResponse;
    };

function buildSessionExpiredResponse(reason?: string): NextResponse {
  const res = NextResponse.json(
    {
      error:
        reason === 'idle_expired'
          ? 'Tu sesión expiró por inactividad. Inicia sesión nuevamente.'
          : 'Tu sesión ya no es válida o fue revocada. Inicia sesión nuevamente.',
      code: reason === 'idle_expired' ? 'SESSION_IDLE_EXPIRED' : 'SESSION_REVOKED',
    },
    { status: 401, headers: NO_STORE_HEADERS }
  );
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return res;
}

function normalizeWs(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

/**
 * Authorizes an operational API request against:
 * 1) Cryptographic session integrity (fail-closed if cookie is tampered/expired),
 * 2) Server-side session revocation & sliding idle timeout (`user_sessions`),
 * 3) Role-Based Access Control (viewer read-only + optional `allowedRoles`),
 * 4) Multi-tenant workspace isolation across query string, headers, AND JSON body.
 */
export async function authorizeWorkspaceRequest(
  req: NextRequest,
  options?: AuthorizeWorkspaceOptions
): Promise<WorkspaceAuthResult> {
  const rawCookie = readSessionCookieFromRequest(req);
  let caller = resolveCallerIdentity(req);
  if (!rawCookie && req.nextUrl?.pathname.startsWith('/api/v1/')) {
    const token = req.headers.get('x-api-key') || req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (token) {
      const { createHash } = await import('node:crypto');
      const { supabase } = await import('@/core/supabase/client');
      const { data, error } = await supabase.from('api_keys').select('id,workspace_id,scopes,expires_at')
        .eq('key_hash', createHash('sha256').update(token).digest('hex')).eq('is_active', true).maybeSingle();
      const scope = MUTATING_METHODS.has(req.method) ? 'write' : 'read';
      if (error || !data || !data.workspace_id || (data.expires_at && !(Date.parse(data.expires_at) > Date.now())) || !data.scopes?.includes(scope)) {
        return { ok: false, response: NextResponse.json({ error: 'Invalid API credentials or scope' }, { status: 403 }) };
      }
      caller = { userId: data.id, role: scope === 'write' ? 'campaign_manager' : 'viewer', workspaceId: data.workspace_id,
        allowedWorkspaceIds: [data.workspace_id], hasWorkspaceScope: true, source: 'api_key' };
    }
  }

  if (rawCookie && !caller) {
    return {
      ok: false,
      response: buildSessionExpiredResponse('expired'),
    };
  }

  if (caller?.sid) {
    const validation = await validateServerSession(caller.sid, { touch: true });
    if (!validation.valid) {
      return {
        ok: false,
        response: buildSessionExpiredResponse(validation.reason),
      };
    }
  }

  if (!caller && (options?.requireAuth || isSessionAuthEnforced())) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unauthorized: Valid session required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }

  const method = (req.method || 'GET').toUpperCase();
  const isMutating = MUTATING_METHODS.has(method);

  if (caller) {
    if (caller.role === 'viewer' && isMutating && !options?.allowViewerWrite) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: 'Forbidden: Read-only viewer role cannot perform write operations',
            code: 'FORBIDDEN_READ_ONLY',
          },
          { status: 403, headers: NO_STORE_HEADERS }
        ),
      };
    }

    if (options?.allowedRoles && !options.allowedRoles.includes(caller.role)) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error:
              options.roleErrorMessage ||
              'Forbidden: Insufficient permissions for this operation',
            code: options.roleErrorCode || 'FORBIDDEN_ROLE',
          },
          { status: 403, headers: NO_STORE_HEADERS }
        ),
      };
    }
  }

  const queryWs = req.nextUrl?.searchParams?.get('workspaceId')?.trim() || '';
  const headerWs = req.headers.get('x-workspace-id')?.trim() || '';
  const bodyWs = normalizeWs(options?.bodyWorkspaceId);
  const extraWsList = (options?.additionalWorkspaceIds || [])
    .map(normalizeWs)
    .filter(Boolean);

  if (
    caller &&
    caller.role !== 'super_admin' &&
    (caller.hasWorkspaceScope || isSessionAuthEnforced())
  ) {
    const allowedSet = new Set<string>(caller.allowedWorkspaceIds || []);
    if (caller.workspaceId) {
      allowedSet.add(caller.workspaceId);
    }

    const candidatesToCheck = [queryWs, headerWs, bodyWs, ...extraWsList].filter(Boolean);
    for (const candidate of candidatesToCheck) {
      if (!allowedSet.has(candidate)) {
        return {
          ok: false,
          response: NextResponse.json(
            {
              error: 'Forbidden: Workspace access denied for this session',
              code: 'FORBIDDEN_WORKSPACE_ACCESS',
            },
            { status: 403, headers: NO_STORE_HEADERS }
          ),
        };
      }
    }

    const resolvedWs =
      bodyWs || queryWs || headerWs || caller.workspaceId || caller.allowedWorkspaceIds[0] || '';

    if (!resolvedWs) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            error: 'Forbidden: No authorized workspace assigned to this session',
            code: 'FORBIDDEN_WORKSPACE_ACCESS',
          },
          { status: 403, headers: NO_STORE_HEADERS }
        ),
      };
    }

    return { ok: true, workspaceId: resolvedWs, caller };
  }

  const explicitWs = bodyWs || queryWs || headerWs;
  if (!explicitWs && options?.allowUnscopedForSuperAdmin) {
    return { ok: true, workspaceId: undefined, caller };
  }

  return {
    ok: true,
    workspaceId: explicitWs || options?.fallbackWorkspaceId || 'ws-primary',
    caller,
  };
}

/**
 * Verifies that an existing resource fetched by ID (campaign, deal, webhook, account, lead)
 * belongs to a workspace authorized for the authenticated caller.
 */
export function isResourceWorkspaceAuthorized(
  caller: CallerIdentity | null,
  resourceWorkspaceId?: string | null
): boolean {
  if (!caller || caller.role === 'super_admin') return true;
  if (!caller.hasWorkspaceScope && !isSessionAuthEnforced()) return true;

  const targetWs = (resourceWorkspaceId || 'ws-primary').trim();
  const allowedSet = new Set<string>(caller.allowedWorkspaceIds || []);
  if (caller.workspaceId) {
    allowedSet.add(caller.workspaceId);
  }
  return allowedSet.has(targetWs);
}
