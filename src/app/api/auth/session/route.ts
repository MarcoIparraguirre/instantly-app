import crypto from 'crypto';
import { FOUNDER_EMAIL, isFounderEmail } from '@/core/security/founder';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/core/supabase/client';
import {
  NO_STORE_HEADERS,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  SessionPayload,
  createSessionToken,
  isProductionSessionSecretConfigured,
  isStrictProductionSessionMode,
  isValidMutationOrigin,
  readSessionCookieFromRequest,
  verifyAccessCodeAsync,
  verifySessionToken,
} from '@/core/security/session';
import {
  createServerSession,
  revokeAllSessionsForUser,
  revokeSessionById,
  validateServerSession,
} from '@/core/security/sessionStore';
import { checkDistributedRateLimit } from '@/core/security/rateLimiter';
import { recordAuditLog } from '@/core/security/auditLog';
import {
  TeamMember,
  UserRole,
  Workspace,
  ROLE_PERMISSIONS,
  normalizeRole,
} from '@/types';
import {
  createDefaultTeamMembers,
  normalizeAllowedWorkspaceIds,
} from '@/app/api/team/route';

interface QueryResult<T = Record<string, unknown>[]> {
  data?: T | null;
  error?: { message?: string } | null;
}

interface UserProfilesTableLike {
  select?: (cols: string) => {
    order?: (col: string, opts: { ascending: boolean }) => Promise<QueryResult>;
  } & Promise<QueryResult>;
}

const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_IP_LIMIT = 20;
const LOGIN_EMAIL_LIMIT = 10;
const JWT_EXCHANGE_IP_LIMIT = 40;

interface SupabaseAuthUserLike {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
}

interface SupabaseAuthLike {
  auth?: {
    getUser?: (jwt: string) => Promise<{
      data?: { user?: SupabaseAuthUserLike | null } | null;
      error?: { message?: string } | null;
    }>;
  };
}

function shouldUseSupabase(): boolean {
  const hasEnv = Boolean(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
  if (hasEnv) return true;

  const clientUrl = (supabase as unknown as { supabaseUrl?: string })?.supabaseUrl;
  const hasFrom = typeof (supabase as unknown as { from?: unknown })?.from === 'function';
  return hasFrom && clientUrl !== 'https://placeholder.supabase.co';
}

function getFallbackTeamStore(): TeamMember[] {
  const g = globalThis as unknown as { __misenderTeamStore?: TeamMember[] };
  if (!g.__misenderTeamStore || g.__misenderTeamStore.length === 0) {
    g.__misenderTeamStore = createDefaultTeamMembers();
  }
  return g.__misenderTeamStore;
}

function mapRowToTeamMember(row: Record<string, unknown>): TeamMember {
  const roleId: UserRole = normalizeRole(
    typeof (row.role_id ?? row.roleId) === 'string' ? String(row.role_id ?? row.roleId) : undefined
  );
  const workspaceId = String(row.workspace_id ?? row.workspaceId ?? 'ws-founder');
  const allowedWorkspaceIds = normalizeAllowedWorkspaceIds(
    row.allowed_workspace_ids ?? row.allowedWorkspaceIds,
    workspaceId
  );
  const rawAgencyId = row.agency_id ?? row.agencyId;
  const rawAccessCode = row.access_code ?? row.accessCode;

  return {
    id: String(row.id),
    workspaceId,
    allowedWorkspaceIds,
    agencyId: typeof rawAgencyId === 'string' && rawAgencyId.trim() ? rawAgencyId.trim() : undefined,
    accessCode: typeof rawAccessCode === 'string' && rawAccessCode.trim() ? rawAccessCode.trim() : undefined,
    fullName: String(row.full_name ?? row.fullName ?? 'Usuario'),
    email: String(row.email ?? '').trim().toLowerCase(),
    company: typeof row.company === 'string' ? row.company : '',
    roleId,
    roleName: ROLE_PERMISSIONS[roleId].labelEs,
    createdAt: typeof (row.created_at ?? row.createdAt) === 'string' ? String(row.created_at ?? row.createdAt) : undefined,
    updatedAt: typeof (row.updated_at ?? row.updatedAt) === 'string' ? String(row.updated_at ?? row.updatedAt) : undefined,
  };
}

async function findMembersByEmail(cleanEmail: string): Promise<TeamMember[]> {
  if (isStrictProductionSessionMode()) {
    const { data, error } = await supabase.from('user_profiles').select('*')
      .eq('email', cleanEmail).order('created_at').order('id');
    if (error) throw new Error('Membership lookup unavailable');
    return (data || []).map(mapRowToTeamMember);
  }
  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('user_profiles') as unknown as UserProfilesTableLike;
      if (typeof table?.select === 'function') {
        const query = table.select('*');
        const res =
          typeof query?.order === 'function'
            ? await query.order('created_at', { ascending: true })
            : await query;

        if (!res?.error && Array.isArray(res?.data) && res.data.length > 0) {
          const matches = res.data
            .map(mapRowToTeamMember)
            .filter((m) => m.email.trim().toLowerCase() === cleanEmail);
          if (matches.length > 0) {
            return matches;
          }
        }
      }
    } catch {
      // Fall back cleanly to in-memory team store
    }
  }

  const fallbackMatches = getFallbackTeamStore().filter(
    (m) => m.email.trim().toLowerCase() === cleanEmail
  );
  if (fallbackMatches.length > 0) {
    return fallbackMatches;
  }

  if (cleanEmail === FOUNDER_EMAIL) {
    return createDefaultTeamMembers();
  }

  return [];
}

async function findOwnedWorkspacesForUser(
  userId: string,
  cleanEmail: string
): Promise<{ workspaceIds: string[]; agencyId?: string }> {
  const seenIds = new Set<string>();
  let foundAgencyId: string | undefined;

  const inspectRow = (row: Record<string, unknown>) => {
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    if (!id) return;
    const ownerId = String(row.owner_id ?? row.ownerId ?? '').trim();
    const ownerEmail = String(row.owner_email ?? row.ownerEmail ?? '').trim().toLowerCase();
    if ((userId && ownerId === userId) || (cleanEmail && ownerEmail === cleanEmail)) {
      seenIds.add(id);
      if (!foundAgencyId) {
        const rawAgency = String(row.agency_id ?? row.agencyId ?? '').trim();
        if (rawAgency) foundAgencyId = rawAgency;
      }
    }
  };

  if (isStrictProductionSessionMode()) {
    const { data, error } = await supabase.from('workspaces')
      .select('id,owner_id,agency_id').eq('owner_id', userId);
    if (error) throw new Error('Workspace ownership lookup unavailable');
    for (const row of data || []) inspectRow(row);
    return { workspaceIds: Array.from(seenIds), agencyId: foundAgencyId };
  }

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('workspaces') as unknown as UserProfilesTableLike;
      if (typeof table?.select === 'function') {
        const query = table.select('*');
        const res =
          typeof query?.order === 'function'
            ? await query.order('created_at', { ascending: true })
            : await query;
        if (!res?.error && Array.isArray(res?.data)) {
          for (const row of res.data) {
            inspectRow(row);
          }
        }
      }
    } catch {
      // Fall back cleanly to in-memory workspace store
    }
  }

  const g = globalThis as unknown as { __misenderWorkspacesStore?: Workspace[] };
  if (Array.isArray(g.__misenderWorkspacesStore)) {
    for (const ws of g.__misenderWorkspacesStore) {
      inspectRow(ws as unknown as Record<string, unknown>);
    }
  }

  return { workspaceIds: Array.from(seenIds), agencyId: foundAgencyId };
}

function getClientIp(req: NextRequest): string | undefined {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || undefined;
}

function buildRateLimitedResponse(resetAt: number): NextResponse {
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
  return NextResponse.json(
    {
      error: 'Demasiados intentos de inicio de sesión. Espera unos minutos e intenta nuevamente.',
      code: 'RATE_LIMITED',
    },
    {
      status: 429,
      headers: {
        ...NO_STORE_HEADERS,
        'Retry-After': String(retryAfterSeconds),
      },
    }
  );
}

export async function GET(req: NextRequest) {
  const token = readSessionCookieFromRequest(req);
  const session = verifySessionToken(token);

  if (!session) {
    const res = NextResponse.json(
      {
        authenticated: false,
        session: null,
      },
      { headers: NO_STORE_HEADERS }
    );
    if (token) {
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

  if (session.sid) {
    const validation = await validateServerSession(session.sid, { touch: true });
    if (!validation.valid) {
      const res = NextResponse.json(
        {
          authenticated: false,
          session: null,
          reason: validation.reason || 'revoked',
        },
        { headers: NO_STORE_HEADERS }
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

    // Sliding idle window refresh: rotate lastSeenAt in the signed cookie while keeping original exp
    if (validation.needsCookieRefresh) {
      const nowSec = Math.floor(Date.now() / 1000);
      const refreshedPayload: SessionPayload = {
        ...session,
        lastSeenAt: nowSec,
      };
      try {
        const refreshedToken = createSessionToken(refreshedPayload);
        const remainingMaxAge = Math.max(60, session.exp - nowSec);
        const res = NextResponse.json(
          {
            authenticated: true,
            session: refreshedPayload,
          },
          { headers: NO_STORE_HEADERS }
        );
        res.cookies.set(SESSION_COOKIE_NAME, refreshedToken, {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          path: '/',
          maxAge: remainingMaxAge,
        });
        return res;
      } catch {
        // Fall through and return existing valid session if signing fails unexpectedly
      }
    }
  }

  return NextResponse.json(
    {
      authenticated: true,
      session,
    },
    { headers: NO_STORE_HEADERS }
  );
}

async function issueSessionResponse(
  req: NextRequest,
  verifiedMember: TeamMember,
  authMethod: 'access_code' | 'supabase_jwt'
) {
  const isFounder = verifiedMember.roleId === 'super_admin';
  if (isFounder && (!isFounderEmail(verifiedMember.email) ||
      (authMethod === 'access_code' && (isStrictProductionSessionMode() || verifiedMember.id !== 'admin-default')))) {
    return NextResponse.json({ error: 'Rol no autorizado' }, { status: 403, headers: NO_STORE_HEADERS });
  }
  const effectiveRole: UserRole = isFounder ? 'super_admin' : normalizeRole(verifiedMember.roleId);
  const baseWorkspaceId = (verifiedMember.workspaceId || '').trim() || (isFounder ? 'ws-founder' : '');

  const mergedAllowed = new Set<string>();
  if (baseWorkspaceId) {
    mergedAllowed.add(baseWorkspaceId);
  }
  if (Array.isArray(verifiedMember.allowedWorkspaceIds)) {
    for (const wsId of verifiedMember.allowedWorkspaceIds) {
      if (typeof wsId === 'string' && wsId.trim()) {
        mergedAllowed.add(wsId.trim());
      }
    }
  }
  const allowedWorkspaceIds = Array.from(mergedAllowed);
  const primaryWorkspaceId = baseWorkspaceId || allowedWorkspaceIds[0] || '';
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + SESSION_MAX_AGE_SECONDS;
  const sid = crypto.randomUUID();

  const sessionPayload: SessionPayload = {
    sid,
    userId: verifiedMember.id,
    email: verifiedMember.email,
    role: effectiveRole,
    ...(verifiedMember.agencyId ? { agencyId: verifiedMember.agencyId } : {}),
    workspaceId: primaryWorkspaceId,
    allowedWorkspaceIds,
    iat: nowSec,
    lastSeenAt: nowSec,
    exp,
  };

  const token = createSessionToken(sessionPayload);

  await createServerSession({
    id: sid,
    userId: verifiedMember.id,
    email: verifiedMember.email,
    role: effectiveRole,
    agencyId: verifiedMember.agencyId,
    workspaceId: primaryWorkspaceId,
    expiresAt: new Date(exp * 1000).toISOString(),
    ipAddress: getClientIp(req),
    userAgent: req.headers.get('user-agent') || undefined,
  });

  await recordAuditLog({
    workspaceId: primaryWorkspaceId || 'ws-unassigned',
    actorId: verifiedMember.id,
    actorEmail: verifiedMember.email,
    action: 'auth.login',
    resourceType: 'session',
    resourceId: verifiedMember.id,
    metadata: {
      role: effectiveRole,
      workspaceCount: allowedWorkspaceIds.length,
      authMethod,
    },
    ipAddress: getClientIp(req),
    userAgent: req.headers.get('user-agent') || undefined,
  });

  const sanitizedUser = {
    id: verifiedMember.id,
    workspaceId: primaryWorkspaceId,
    allowedWorkspaceIds,
    ...(verifiedMember.agencyId ? { agencyId: verifiedMember.agencyId } : {}),
    fullName: verifiedMember.fullName,
    email: verifiedMember.email,
    company: verifiedMember.company || '',
    roleId: effectiveRole,
    role: effectiveRole,
    roleName: ROLE_PERMISSIONS[effectiveRole].labelEs,
    hasAccessCode: Boolean(verifiedMember.accessCode),
  };

  const res = NextResponse.json(
    {
      authenticated: true,
      user: sanitizedUser,
      session: sessionPayload,
    },
    { headers: NO_STORE_HEADERS }
  );

  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });

  return res;
}

export async function POST(req: NextRequest) {
  try {
    if (!isValidMutationOrigin(req)) {
      return NextResponse.json(
        { error: 'Forbidden: Cross-origin request rejected', code: 'FORBIDDEN_ORIGIN' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    if (isStrictProductionSessionMode() && !isProductionSessionSecretConfigured()) {
      return NextResponse.json(
        {
          error: 'Server session signing secret is not configured for production',
          code: 'SESSION_SECRET_REQUIRED',
        },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: 'Invalid JSON payload' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON payload' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const clientIp = getClientIp(req) || 'unknown';
    const supabaseAccessToken =
      typeof body.supabaseAccessToken === 'string' ? body.supabaseAccessToken.trim() : '';

    if (supabaseAccessToken) {
      const jwtRl = await checkDistributedRateLimit(
        'auth-jwt-ip',
        clientIp,
        JWT_EXCHANGE_IP_LIMIT,
        LOGIN_RATE_LIMIT_WINDOW_MS
      );
      if (!jwtRl.allowed) {
        return buildRateLimitedResponse(jwtRl.resetAt);
      }

      const authApi = (supabase as unknown as SupabaseAuthLike)?.auth;
      if (typeof authApi?.getUser !== 'function') {
        return NextResponse.json(
          { error: 'Supabase authentication client is unavailable on server' },
          { status: 503, headers: NO_STORE_HEADERS }
        );
      }

      const { data: authData, error: authError } = await authApi.getUser(supabaseAccessToken);
      const sbUser = authData?.user;
      if (authError || !sbUser?.email || (isStrictProductionSessionMode() && !sbUser.email_confirmed_at)) {
        return NextResponse.json(
          { error: 'Invalid or expired Supabase access token' },
          { status: 401, headers: NO_STORE_HEADERS }
        );
      }

      const verifiedEmail = sbUser.email.trim().toLowerCase();
      const candidates = await findMembersByEmail(verifiedEmail);
      const meta = (sbUser.user_metadata || {}) as Record<string, unknown>;
      const appMeta = (sbUser.app_metadata || {}) as Record<string, unknown>;
      const isFounder = isFounderEmail(verifiedEmail) &&
        (!isStrictProductionSessionMode() || Boolean(sbUser.email_confirmed_at));
      const metaFullName =
        typeof meta.full_name === 'string'
          ? meta.full_name
          : typeof meta.name === 'string'
            ? meta.name
            : '';
      const metaCompany = typeof meta.company === 'string' ? meta.company : '';
      // Never trust user-editable user_metadata.agencyId for multi-tenant authorization
      const trustedAppAgencyId =
        typeof appMeta.agencyId === 'string' && appMeta.agencyId.trim()
          ? appMeta.agencyId.trim()
          : undefined;

      let verifiedMember: TeamMember;
      if (isFounder) {
        verifiedMember = {
          id: candidates[0]?.id || sbUser.id,
          workspaceId: candidates[0]?.workspaceId || 'ws-founder',
          allowedWorkspaceIds: candidates[0]?.allowedWorkspaceIds || ['ws-founder'],
          agencyId: candidates[0]?.agencyId || 'ag-founder',
          accessCode: candidates[0]?.accessCode,
          fullName: candidates[0]?.fullName || metaFullName || verifiedEmail.split('@')[0] || 'Founder',
          email: verifiedEmail,
          company: candidates[0]?.company || metaCompany || 'Vectra Systems',
          roleId: 'super_admin',
          roleName: ROLE_PERMISSIONS.super_admin.labelEs,
        };
      } else if (candidates[0]) {
        verifiedMember = candidates[0];
      } else {
        const owned = await findOwnedWorkspacesForUser(sbUser.id, verifiedEmail);
        verifiedMember = {
          id: sbUser.id,
          workspaceId: owned.workspaceIds[0] || '',
          allowedWorkspaceIds: owned.workspaceIds,
          agencyId: owned.agencyId || trustedAppAgencyId,
          fullName: metaFullName || verifiedEmail.split('@')[0] || 'Usuario',
          email: verifiedEmail,
          company: metaCompany,
          roleId: 'admin',
          roleName: ROLE_PERMISSIONS.admin.labelEs,
        };
      }

      return await issueSessionResponse(req, verifiedMember, 'supabase_jwt');
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const secret =
      typeof body.password === 'string'
        ? body.password
        : typeof body.accessCode === 'string'
          ? body.accessCode
          : '';

    if (!email || !email.includes('@') || !secret) {
      return NextResponse.json(
        { error: 'Email and password/accessCode are required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const ipRl = await checkDistributedRateLimit(
      'auth-login-ip',
      clientIp,
      LOGIN_IP_LIMIT,
      LOGIN_RATE_LIMIT_WINDOW_MS
    );
    if (!ipRl.allowed) {
      return buildRateLimitedResponse(ipRl.resetAt);
    }

    const emailRl = await checkDistributedRateLimit(
      'auth-login-email',
      email,
      LOGIN_EMAIL_LIMIT,
      LOGIN_RATE_LIMIT_WINDOW_MS
    );
    if (!emailRl.allowed) {
      return buildRateLimitedResponse(emailRl.resetAt);
    }

    const candidates = await findMembersByEmail(email);
    if (candidates.length === 0) {
      return NextResponse.json(
        { error: 'Invalid email or access code' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const allowDevFounderFallback =
      !isStrictProductionSessionMode() && process.env.NODE_ENV !== 'production';
    const founderFallbackSecret =
      process.env.FOUNDER_ACCESS_CODE?.trim() ||
      (allowDevFounderFallback ? 'Vectra2026!' : '');

    let verifiedMember: TeamMember | undefined;
    for (const candidate of candidates) {
      const storedSecret =
        candidate.id === 'admin-default' && isStrictProductionSessionMode()
          ? founderFallbackSecret
          : candidate.accessCode || (candidate.id === 'admin-default' ? founderFallbackSecret : '');
      if (storedSecret && (await verifyAccessCodeAsync(secret, storedSecret))) {
        verifiedMember = candidate;
        break;
      }
    }

    if (!verifiedMember) {
      return NextResponse.json(
        { error: 'Invalid email or access code' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    return await issueSessionResponse(req, verifiedMember, 'access_code');
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create session' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!isValidMutationOrigin(req)) {
    return NextResponse.json(
      { error: 'Forbidden: Cross-origin request rejected', code: 'FORBIDDEN_ORIGIN' },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const token = readSessionCookieFromRequest(req);
  const existing = verifySessionToken(token);
  const revokeAll = req.nextUrl?.searchParams?.get('all') === 'true';

  if (existing) {
    try {
      if (revokeAll) {
        await revokeAllSessionsForUser({
          userId: existing.userId,
          email: existing.email,
          reason: 'user_logout_all',
        });
      } else if (existing.sid) {
        await revokeSessionById(existing.sid, 'user_logout');
      }
    } catch {
      return NextResponse.json({ error: 'No se pudo confirmar la revocación de la sesión.' }, { status: 503, headers: NO_STORE_HEADERS });
    }

    await recordAuditLog({
      workspaceId: existing.workspaceId || 'ws-unassigned',
      actorId: existing.userId,
      actorEmail: existing.email,
      action: revokeAll ? 'auth.logout_all' : 'auth.logout',
      resourceType: 'session',
      resourceId: existing.sid || existing.userId,
      ipAddress: getClientIp(req),
      userAgent: req.headers.get('user-agent') || undefined,
    }).catch(() => {});
  }

  const res = NextResponse.json(
    { authenticated: false, success: true },
    { headers: NO_STORE_HEADERS }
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
