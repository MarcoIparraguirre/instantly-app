import { NextRequest, NextResponse } from 'next/server';
import { isFounderEmail } from '@/core/security/founder';
import { v4 as uuidv4 } from 'uuid';
import { supabase } from '@/core/supabase/client';
import {
  CallerIdentity,
  NO_STORE_HEADERS,
  hashAccessCode,
  isHashedAccessCode,
  isSessionAuthEnforced,
  isStrictProductionSessionMode,
  readSessionCookieFromRequest,
  resolveCallerIdentity,
} from '@/core/security/session';
import {
  revokeAllSessionsForUser,
  validateServerSession,
} from '@/core/security/sessionStore';
import { TeamMember, UserRole, Workspace, ROLE_PERMISSIONS, normalizeRole } from '@/types';
import { checkFeatureAccess, checkTeamSeatQuota } from '@/core/services/WorkspaceQuotaService';

export interface SanitizedTeamMember extends Omit<TeamMember, 'accessCode'> {
  hasAccessCode: boolean;
}

export function sanitizeTeamMember(member: TeamMember): SanitizedTeamMember {
  const { accessCode, ...rest } = member;
  return {
    ...rest,
    hasAccessCode: Boolean(accessCode && accessCode.trim()),
  };
}

interface QueryResult<T = Record<string, unknown>[]> {
  data?: T | null;
  error?: { message?: string } | null;
}

interface UserProfilesTableLike {
  select: (cols: string) => {
    order?: (col: string, opts: { ascending: boolean }) => Promise<QueryResult>;
  } & Promise<QueryResult>;
  upsert: (row: Record<string, unknown>, opts?: { onConflict?: string }) => Promise<QueryResult<unknown>>;
  delete: () => {
    eq: (col: string, val: string) => Promise<QueryResult<unknown>>;
  };
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

export function normalizeAllowedWorkspaceIds(raw: unknown, primaryWorkspaceId: string): string[] {
  const primary =
    typeof primaryWorkspaceId === 'string' && primaryWorkspaceId.trim()
      ? primaryWorkspaceId.trim()
      : 'ws-founder';
  const seen = new Set<string>([primary]);

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed) seen.add(trimmed);
      }
    }
  } else if (typeof raw === 'string') {
    for (const item of raw.split(',')) {
      const trimmed = item.trim();
      if (trimmed) seen.add(trimmed);
    }
  }

  return Array.from(seen);
}

export function createDefaultTeamMembers(): TeamMember[] {
  const nowIso = new Date().toISOString();
  const allowDevFounderFallback =
    !isStrictProductionSessionMode() && process.env.NODE_ENV !== 'production';
  const founderCode =
    process.env.FOUNDER_ACCESS_CODE?.trim() ||
    (allowDevFounderFallback ? 'Vectra2026!' : '');

  return [
    {
      id: 'admin-default',
      workspaceId: 'ws-founder',
      allowedWorkspaceIds: ['ws-founder'],
      agencyId: 'ag-founder',
      ...(founderCode ? { accessCode: hashAccessCode(founderCode) } : {}),
      fullName: 'Marco Iparraguirre',
      email: 'marcos@vectrasystems.com.ar',
      company: 'Vectra Systems',
      roleId: 'super_admin',
      roleName: ROLE_PERMISSIONS.super_admin.labelEs,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

function getFallbackStore(): TeamMember[] {
  if (process.env.NODE_ENV === 'production') return [];
  const g = globalThis as unknown as { __misenderTeamStore?: TeamMember[] };
  if (!g.__misenderTeamStore || g.__misenderTeamStore.length === 0) {
    g.__misenderTeamStore = createDefaultTeamMembers();
  }
  return g.__misenderTeamStore;
}

function setFallbackStore(next: TeamMember[]): void {
  if (process.env.NODE_ENV === 'production') return;
  const g = globalThis as unknown as { __misenderTeamStore?: TeamMember[] };
  g.__misenderTeamStore = next;
}

function shouldUseSupabase(): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  const hasEnv = Boolean(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
  if (hasEnv) return true;

  const clientUrl = (supabase as unknown as { supabaseUrl?: string })?.supabaseUrl;
  const hasFrom = typeof (supabase as unknown as { from?: unknown })?.from === 'function';
  if (!hasFrom || clientUrl === 'https://placeholder.supabase.co') {
    return false;
  }

  try {
    const table = supabase.from('user_profiles') as unknown as Partial<UserProfilesTableLike>;
    return typeof table?.select === 'function';
  } catch {
    return false;
  }
}

function mapDbRowToMember(row: Record<string, unknown>): TeamMember {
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
    email: String(row.email ?? '').toLowerCase(),
    company: typeof row.company === 'string' ? row.company : '',
    roleId,
    roleName: ROLE_PERMISSIONS[roleId].labelEs,
    createdAt: typeof (row.created_at ?? row.createdAt) === 'string' ? String(row.created_at ?? row.createdAt) : undefined,
    updatedAt: typeof (row.updated_at ?? row.updatedAt) === 'string' ? String(row.updated_at ?? row.updatedAt) : undefined,
  };
}

function mapMemberToDbRow(member: TeamMember): Record<string, unknown> {
  const workspaceId = member.workspaceId || 'ws-founder';
  const row: Record<string, unknown> = {
    id: member.id,
    workspace_id: workspaceId,
    allowed_workspace_ids: normalizeAllowedWorkspaceIds(member.allowedWorkspaceIds, workspaceId),
    full_name: member.fullName,
    email: member.email.toLowerCase(),
    company: member.company || '',
    role_id: member.roleId,
    updated_at: member.updatedAt || new Date().toISOString(),
  };
  if (member.agencyId !== undefined) {
    row.agency_id = member.agencyId || null;
  }
  if (member.accessCode !== undefined) {
    row.access_code = member.accessCode || null;
  }
  return row;
}

function isOptionalColumnError(error: { message?: string } | null | undefined): boolean {
  const msg = (error?.message || '').toLowerCase();
  return (
    (msg.includes('allowed_workspace_ids') ||
      msg.includes('agency_id') ||
      msg.includes('access_code')) &&
    (msg.includes('column') ||
      msg.includes('schema') ||
      msg.includes('cache') ||
      msg.includes('does not exist') ||
      msg.includes('could not find'))
  );
}

async function upsertMemberToSupabase(
  table: UserProfilesTableLike,
  member: TeamMember
): Promise<{ error?: { message?: string } | null }> {
  const dbRow = mapMemberToDbRow(member);
  const { error } = await table.upsert(dbRow, { onConflict: 'id' });
  if (error && isOptionalColumnError(error)) {
    const legacyRow = { ...dbRow };
    delete legacyRow.allowed_workspace_ids;
    delete legacyRow.agency_id;
    delete legacyRow.access_code;
    return await table.upsert(legacyRow, { onConflict: 'id' });
  }
  return { error };
}

async function fetchTeamFromDb(): Promise<{ rows: TeamMember[]; error: { message?: string } | null }> {
  const table = supabase.from('user_profiles') as unknown as UserProfilesTableLike;
  if (!table || typeof table.select !== 'function') {
    return { rows: [], error: { message: 'user_profiles table interface unavailable' } };
  }

  const query = table.select('*');
  const res =
    typeof query?.order === 'function'
      ? await query.order('created_at', { ascending: true })
      : await query;

  if (res?.error) {
    return { rows: [], error: res.error };
  }

  const rows = Array.isArray(res?.data) ? res.data.map(mapDbRowToMember) : [];
  return { rows, error: null };
}

function filterMembers(
  members: TeamMember[],
  workspaceId: string | null,
  email: string | null,
  agencyId: string | null
): TeamMember[] {
  let result = members;
  if (agencyId) {
    result = result.filter((m) => m.agencyId === agencyId);
  }
  if (workspaceId) {
    result = result.filter(
      (m) => m.workspaceId === workspaceId || Boolean(m.allowedWorkspaceIds?.includes(workspaceId))
    );
  }
  if (email) {
    const cleanEmail = email.trim().toLowerCase();
    result = result.filter((m) => m.email.trim().toLowerCase() === cleanEmail);
  }
  return result;
}

function hasInvalidSessionCookie(req: NextRequest, caller: CallerIdentity | null): boolean {
  return Boolean(readSessionCookieFromRequest(req) && !caller);
}

async function isWorkspaceOwnedByCaller(
  caller: CallerIdentity,
  targetWorkspaceId: string
): Promise<boolean> {
  if (!targetWorkspaceId) return false;

  const matchesWorkspaceRecord = (row: Record<string, unknown>): boolean => {
    const id = String(row.id ?? '').trim();
    if (id !== targetWorkspaceId) return false;
    const ownerId = String(row.owner_id ?? row.ownerId ?? '').trim();
    const agencyId = String(row.agency_id ?? row.agencyId ?? '').trim();

    if (caller.userId && ownerId && ownerId === caller.userId) return true;
    if (caller.role === 'admin' && caller.agencyId && agencyId && agencyId === caller.agencyId) {
      return true;
    }
    return false;
  };

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('workspaces') as unknown as Partial<UserProfilesTableLike>;
      if (typeof table?.select === 'function') {
        const res = await table.select('*');
        if (!res?.error && Array.isArray(res?.data)) {
          if (res.data.some((row) => matchesWorkspaceRecord(row))) {
            return true;
          }
        }
      }
    } catch {
      // Fall back to in-memory workspaces store
    }
  }

  const g = globalThis as unknown as { __misenderWorkspacesStore?: Workspace[] };
  if (Array.isArray(g.__misenderWorkspacesStore)) {
    return g.__misenderWorkspacesStore.some((ws) =>
      matchesWorkspaceRecord(ws as unknown as Record<string, unknown>)
    );
  }

  return false;
}

async function isWorkspaceAuthorizedForCaller(
  caller: CallerIdentity,
  targetWorkspaceId: string
): Promise<boolean> {
  if (caller.role === 'super_admin') return true;
  if (!caller.hasWorkspaceScope && !isSessionAuthEnforced()) return true;
  if (!targetWorkspaceId) return false;

  if (caller.allowedWorkspaceIds.includes(targetWorkspaceId)) {
    return true;
  }

  return await isWorkspaceOwnedByCaller(caller, targetWorkspaceId);
}

function scopeMembersForCaller(
  members: TeamMember[],
  caller: CallerIdentity | null,
  requestedEmail: string | null
): TeamMember[] {
  if (!caller || caller.role === 'super_admin') {
    return members;
  }

  const cleanRequestedEmail = requestedEmail?.trim().toLowerCase() || '';
  const callerAllowed = new Set(caller.allowedWorkspaceIds || []);

  // Non-super_admin users must never see super_admin / admin-default records
  const nonSuperMembers = members.filter(
    (m) => m.id !== 'admin-default' && m.roleId !== 'super_admin'
  );

  if (!caller.hasWorkspaceScope && !isSessionAuthEnforced()) {
    return nonSuperMembers;
  }

  if (cleanRequestedEmail && caller.email && cleanRequestedEmail === caller.email) {
    return nonSuperMembers.filter((m) => m.id === caller.userId);
  }

  return nonSuperMembers.filter((m) => {
    if (caller.userId && m.id === caller.userId) return true;
    if (callerAllowed.has(m.workspaceId)) return true;
    if (m.allowedWorkspaceIds?.some((wsId) => callerAllowed.has(wsId))) return true;
    if (caller.role === 'admin' && caller.agencyId && m.agencyId === caller.agencyId) return true;
    return false;
  });
}

async function findAllMembers(): Promise<TeamMember[]> {
  if (shouldUseSupabase()) {
    const { rows, error } = await fetchTeamFromDb();
    if (!error && rows.length > 0) {
      return rows;
    }
  }
  return getFallbackStore();
}

async function checkActiveSession(caller: CallerIdentity | null): Promise<NextResponse | null> {
  if (!caller?.sid) return null;
  const validation = await validateServerSession(caller.sid, { touch: true });
  if (!validation.valid) {
    return NextResponse.json(
      {
        error: 'Session revoked or expired',
        code: validation.reason === 'idle_expired' ? 'SESSION_IDLE_EXPIRED' : 'SESSION_REVOKED',
      },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }
  return null;
}

export async function GET(req: NextRequest) {
  try {
    const caller = resolveCallerIdentity(req);
    if (hasInvalidSessionCookie(req, caller)) {
      return NextResponse.json(
        { error: 'Unauthorized: Invalid or expired session', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    const revokedRes = await checkActiveSession(caller);
    if (revokedRes) return revokedRes;
    if (!caller && isSessionAuthEnforced()) {
      return NextResponse.json(
        { error: 'Unauthorized: Authentication required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get('workspaceId');
    const email = searchParams.get('email');
    const agencyId = searchParams.get('agencyId');

    if (caller && caller.role !== 'super_admin' && caller.hasWorkspaceScope) {
      if (workspaceId && !(await isWorkspaceAuthorizedForCaller(caller, workspaceId))) {
        return NextResponse.json(
          { error: 'Forbidden: Workspace access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      if (agencyId && (!caller.agencyId || agencyId !== caller.agencyId)) {
        return NextResponse.json(
          { error: 'Forbidden: Agency access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    const buildResponse = (source: TeamMember[]) => {
      const scoped = scopeMembersForCaller(source, caller, email);
      return NextResponse.json(
        filterMembers(scoped, workspaceId, email, agencyId).map(sanitizeTeamMember),
        { headers: NO_STORE_HEADERS }
      );
    };

    if (!shouldUseSupabase()) {
      return buildResponse(getFallbackStore());
    }

    const { rows, error } = await fetchTeamFromDb();
    if (error) {
      if (process.env.NODE_ENV === 'production') throw error;
      console.warn('GET /api/team Supabase error, using fallback:', error.message || error);
      return buildResponse(getFallbackStore());
    }

    if (rows.length === 0 && process.env.NODE_ENV !== 'production') {
      const defaults = createDefaultTeamMembers();
      const table = supabase.from('user_profiles') as unknown as UserProfilesTableLike;
      if (typeof table.upsert === 'function') {
        for (const member of defaults) {
          await upsertMemberToSupabase(table, member);
        }
      }
      setFallbackStore(defaults);
      return buildResponse(defaults);
    }

    return buildResponse(rows);
  } catch (err: unknown) {
    if (process.env.NODE_ENV === 'production') return NextResponse.json({ error: 'Database unavailable' }, { status: 503, headers: NO_STORE_HEADERS });
    console.warn('GET /api/team unexpected error, using fallback:', getErrorMessage(err));
    const caller = resolveCallerIdentity(req);
    if (!caller && isSessionAuthEnforced()) {
      return NextResponse.json(
        { error: 'Unauthorized: Authentication required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    const { searchParams } = new URL(req.url);
    const email = searchParams.get('email');
    const scoped = scopeMembersForCaller(getFallbackStore(), caller, email);
    return NextResponse.json(
      filterMembers(
        scoped,
        searchParams.get('workspaceId'),
        email,
        searchParams.get('agencyId')
      ).map(sanitizeTeamMember),
      { headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = resolveCallerIdentity(req);
    if (!caller) {
      return NextResponse.json(
        { error: 'Unauthorized: Authenticated Admin or Super Admin session required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    const revokedRes = await checkActiveSession(caller);
    if (revokedRes) return revokedRes;

    if (caller.role !== 'super_admin' && caller.role !== 'admin') {
      return NextResponse.json(
        { error: 'Forbidden: Only Admin or Super Admin can create team members', code: 'FORBIDDEN_ROLE' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const body = (await req.json()) as Partial<TeamMember>;
    const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

    if (!fullName) {
      return NextResponse.json({ error: 'Full name is required' }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (!email || !email.includes('@')) {
      return NextResponse.json({ error: 'Valid email is required' }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const roleId = normalizeRole(body.roleId || 'campaign_manager');
    if ((roleId === 'super_admin' && !isFounderEmail(email)) ||
        (isFounderEmail(email) && caller.role !== 'super_admin')) {
      return NextResponse.json({ error: 'La cuenta de fundador está reservada', code: 'FORBIDDEN_ROLE_ESCALATION' }, { status: 403, headers: NO_STORE_HEADERS });
    }
    const nowIso = new Date().toISOString();
    const workspaceId =
      typeof body.workspaceId === 'string' && body.workspaceId.trim()
        ? body.workspaceId.trim()
        : caller.role === 'super_admin'
          ? 'ws-founder'
          : caller.workspaceId || '';

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Workspace id is required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const allowedWorkspaceIds = normalizeAllowedWorkspaceIds(body.allowedWorkspaceIds, workspaceId);
    const requestedAgencyId =
      typeof body.agencyId === 'string' && body.agencyId.trim() ? body.agencyId.trim() : undefined;

    if (caller.role !== 'super_admin') {
      if (roleId === 'super_admin' || body.id === 'admin-default') {
        return NextResponse.json(
          {
            error: 'Forbidden: Only Super Admin can create or modify Super Admin accounts',
            code: 'FORBIDDEN_ROLE_ESCALATION',
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }

      if (!(await isWorkspaceAuthorizedForCaller(caller, workspaceId))) {
        return NextResponse.json(
          { error: 'Forbidden: Workspace access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }

      for (const targetWsId of allowedWorkspaceIds) {
        if (!(await isWorkspaceAuthorizedForCaller(caller, targetWsId))) {
          return NextResponse.json(
            { error: 'Forbidden: Workspace access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
            { status: 403, headers: NO_STORE_HEADERS }
          );
        }
      }

      if (caller.agencyId && requestedAgencyId && requestedAgencyId !== caller.agencyId) {
        return NextResponse.json(
          { error: 'Forbidden: Agency access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }

      // Ensure POST cannot overwrite an existing super_admin or cross-tenant row via body.id/email
      const existingAll = await findAllMembers();
      const conflict = existingAll.find(
        (m) => (body.id && m.id === body.id) || (m.email.toLowerCase() === email && m.workspaceId === workspaceId)
      );
      if (conflict) {
        if (conflict.id === 'admin-default' || conflict.roleId === 'super_admin') {
          return NextResponse.json(
            {
              error: 'Forbidden: Cannot modify Super Admin account',
              code: 'FORBIDDEN_ROLE_ESCALATION',
            },
            { status: 403, headers: NO_STORE_HEADERS }
          );
        }
        if (!(await isWorkspaceAuthorizedForCaller(caller, conflict.workspaceId))) {
          return NextResponse.json(
            { error: 'Forbidden: Target member belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
            { status: 403, headers: NO_STORE_HEADERS }
          );
        }
      }
    }

    const callerRole = caller.role;
    const seatQuota = await checkTeamSeatQuota(
      workspaceId,
      email,
      callerRole,
      roleId,
      allowedWorkspaceIds
    );
    if (!seatQuota.allowed) {
      return NextResponse.json(seatQuota, { status: seatQuota.status, headers: NO_STORE_HEADERS });
    }

    if (roleId === 'viewer' && callerRole !== 'super_admin') {
      const portalAccess = await checkFeatureAccess(workspaceId, 'clientPortal');
      if (!portalAccess.allowed) {
        return NextResponse.json(portalAccess, { status: portalAccess.status, headers: NO_STORE_HEADERS });
      }
    }

    const agencyId = caller.role === 'super_admin' ? requestedAgencyId : caller.agencyId;
    const rawAccessCode =
      typeof body.accessCode === 'string' && body.accessCode.trim()
        ? body.accessCode.trim()
        : undefined;
    const hashedAccessCode = rawAccessCode
      ? isHashedAccessCode(rawAccessCode)
        ? rawAccessCode
        : hashAccessCode(rawAccessCode)
      : undefined;

    const newMember: TeamMember = {
      id: body.id || `usr-${uuidv4()}`,
      workspaceId,
      allowedWorkspaceIds,
      ...(agencyId !== undefined ? { agencyId } : {}),
      ...(hashedAccessCode !== undefined ? { accessCode: hashedAccessCode } : {}),
      fullName,
      email,
      company: typeof body.company === 'string' ? body.company.trim() : '',
      roleId,
      roleName: ROLE_PERMISSIONS[roleId].labelEs,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const store = getFallbackStore();
    const existingIdx = store.findIndex(
      (m) => m.id === newMember.id || (m.email.toLowerCase() === email && m.workspaceId === workspaceId)
    );
    let persistedMember: TeamMember = newMember;
    if (existingIdx >= 0) {
      const mergedAllowed =
        body.allowedWorkspaceIds !== undefined
          ? allowedWorkspaceIds
          : normalizeAllowedWorkspaceIds(store[existingIdx].allowedWorkspaceIds, workspaceId);
      const updatedExisting: TeamMember = {
        ...store[existingIdx],
        ...newMember,
        accessCode:
          hashedAccessCode !== undefined ? hashedAccessCode : store[existingIdx].accessCode,
        allowedWorkspaceIds: mergedAllowed,
        id: store[existingIdx].id,
      };
      const nextStore = store.map((m, idx) => (idx === existingIdx ? updatedExisting : m));
      setFallbackStore(nextStore);
      persistedMember = updatedExisting;
    } else {
      setFallbackStore([...store, newMember]);
    }

    if (shouldUseSupabase()) {
      const table = supabase.from('user_profiles') as unknown as UserProfilesTableLike;
      if (typeof table.upsert === 'function') {
        const { error } = await upsertMemberToSupabase(table, persistedMember);
        if (error) {
          if (process.env.NODE_ENV === 'production') throw error;
          console.warn('POST /api/team Supabase error, kept in fallback:', error.message);
        }
      }
    }

    // Return plaintext accessCode once on POST creation response when supplied,
    // while storing only the scrypt hash in DB and fallbackStore.
    return NextResponse.json(
      {
        ...sanitizeTeamMember(persistedMember),
        ...(rawAccessCode !== undefined ? { accessCode: rawAccessCode } : {}),
      },
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err) || 'Failed to create team member' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const caller = resolveCallerIdentity(req);
    if (!caller) {
      return NextResponse.json(
        { error: 'Unauthorized: Authenticated Admin or Super Admin session required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    const revokedRes = await checkActiveSession(caller);
    if (revokedRes) return revokedRes;

    if (caller.role !== 'super_admin' && caller.role !== 'admin') {
      return NextResponse.json(
        { error: 'Forbidden: Only Admin or Super Admin can update team members', code: 'FORBIDDEN_ROLE' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const body = (await req.json()) as Partial<TeamMember>;
    const id = typeof body?.id === 'string' ? body.id.trim() : '';

    if (!id) {
      return NextResponse.json({ error: 'Member id is required' }, { status: 400, headers: NO_STORE_HEADERS });
    }

    const store = getFallbackStore();
    let existing: TeamMember | undefined = store.find((m) => m.id === id);

    if (shouldUseSupabase()) {
      const { rows } = await fetchTeamFromDb();
      const dbMatch = rows.find((m) => m.id === id);
      if (dbMatch) existing = dbMatch;
    }

    if (!existing) {
      return NextResponse.json({ error: 'Team member not found' }, { status: 404, headers: NO_STORE_HEADERS });
    }

    const nextRole = body.roleId !== undefined ? normalizeRole(body.roleId) : existing.roleId;
    const nextEmail = typeof body.email === 'string' ? body.email : existing.email;
    if ((nextRole === 'super_admin' && !isFounderEmail(nextEmail)) ||
        ((isFounderEmail(nextEmail) || isFounderEmail(existing.email)) && caller.role !== 'super_admin')) {
      return NextResponse.json({ error: 'La cuenta de fundador está reservada', code: 'FORBIDDEN_ROLE_ESCALATION' }, { status: 403, headers: NO_STORE_HEADERS });
    }
    const nextWorkspaceId =
      body.workspaceId !== undefined ? String(body.workspaceId).trim() || existing.workspaceId : existing.workspaceId;
    const nextAllowedWorkspaceIds =
      body.allowedWorkspaceIds !== undefined
        ? normalizeAllowedWorkspaceIds(body.allowedWorkspaceIds, nextWorkspaceId)
        : normalizeAllowedWorkspaceIds(existing.allowedWorkspaceIds, nextWorkspaceId);

    if (caller.role !== 'super_admin') {
      if (
        id === 'admin-default' ||
        existing.roleId === 'super_admin' ||
        nextRole === 'super_admin'
      ) {
        return NextResponse.json(
          {
            error: 'Forbidden: Only Super Admin can manage Super Admin accounts or roles',
            code: 'FORBIDDEN_ROLE_ESCALATION',
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }

      if (caller.agencyId && existing.agencyId && existing.agencyId !== caller.agencyId) {
        return NextResponse.json(
          { error: 'Forbidden: Target member belongs to another agency', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }

      const existingAuthorized =
        (await isWorkspaceAuthorizedForCaller(caller, existing.workspaceId)) ||
        Boolean(caller.agencyId && existing.agencyId === caller.agencyId);
      if (!existingAuthorized) {
        return NextResponse.json(
          { error: 'Forbidden: Target member belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }

      if (
        body.agencyId !== undefined &&
        caller.agencyId &&
        String(body.agencyId).trim() !== caller.agencyId
      ) {
        return NextResponse.json(
          { error: 'Forbidden: Cannot reassign member to another agency', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }

      for (const targetWsId of nextAllowedWorkspaceIds) {
        if (!(await isWorkspaceAuthorizedForCaller(caller, targetWsId))) {
          return NextResponse.json(
            { error: 'Forbidden: Workspace access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
            { status: 403, headers: NO_STORE_HEADERS }
          );
        }
      }

      if (nextRole === 'viewer') {
        const existingViewerSet = new Set(
          existing.roleId === 'viewer'
            ? [existing.workspaceId, ...(existing.allowedWorkspaceIds || [])]
            : []
        );
        const addedWorkspaces = nextAllowedWorkspaceIds.filter((wId) => !existingViewerSet.has(wId));
        if (existing.roleId !== 'viewer') {
          const portalAccess = await checkFeatureAccess(nextWorkspaceId, 'clientPortal');
          if (!portalAccess.allowed) {
            return NextResponse.json(portalAccess, { status: portalAccess.status, headers: NO_STORE_HEADERS });
          }
        }
        if (existing.roleId !== 'viewer' || addedWorkspaces.length > 0) {
          const viewerQuota = await checkTeamSeatQuota(
            nextWorkspaceId,
            nextEmail.trim().toLowerCase(),
            caller.role,
            'viewer',
            addedWorkspaces.length > 0 ? addedWorkspaces : nextAllowedWorkspaceIds
          );
          if (!viewerQuota.allowed) {
            return NextResponse.json(viewerQuota, { status: viewerQuota.status, headers: NO_STORE_HEADERS });
          }
        }
      } else if (existing.roleId === 'viewer') {
        const opQuota = await checkTeamSeatQuota(
          nextWorkspaceId,
          existing.email,
          caller.role,
          nextRole,
          nextAllowedWorkspaceIds
        );
        if (!opQuota.allowed) {
          return NextResponse.json(opQuota, { status: opQuota.status, headers: NO_STORE_HEADERS });
        }
      }
    }

    let nextAccessCode = existing.accessCode;
    if (body.accessCode !== undefined) {
      const trimmed = typeof body.accessCode === 'string' ? body.accessCode.trim() : '';
      nextAccessCode = trimmed
        ? isHashedAccessCode(trimmed)
          ? trimmed
          : hashAccessCode(trimmed)
        : undefined;
    }

    const updatedMember: TeamMember = {
      ...existing,
      fullName: body.fullName !== undefined ? String(body.fullName).trim() || existing.fullName : existing.fullName,
      email: body.email !== undefined ? String(body.email).trim().toLowerCase() || existing.email : existing.email,
      company: body.company !== undefined ? String(body.company).trim() : existing.company,
      workspaceId: nextWorkspaceId,
      allowedWorkspaceIds: nextAllowedWorkspaceIds,
      ...(body.agencyId !== undefined && caller.role === 'super_admin'
        ? { agencyId: String(body.agencyId).trim() || undefined }
        : {}),
      accessCode: nextAccessCode,
      roleId: nextRole,
      roleName: ROLE_PERMISSIONS[nextRole].labelEs,
      updatedAt: new Date().toISOString(),
    };

    const nextStore = store.some((m) => m.id === id)
      ? store.map((m) => (m.id === id ? updatedMember : m))
      : [...store, updatedMember];
    setFallbackStore(nextStore);

    if (shouldUseSupabase()) {
      const table = supabase.from('user_profiles') as unknown as UserProfilesTableLike;
      if (typeof table.upsert === 'function') {
        const { error } = await upsertMemberToSupabase(table, updatedMember);
        if (error) {
          if (process.env.NODE_ENV === 'production') throw error;
          console.warn('PUT /api/team Supabase error:', error.message);
        }
      }
    }

    // Revoke target member's active sessions immediately on security-sensitive changes
    const prevAllowed = new Set(
      normalizeAllowedWorkspaceIds(existing.allowedWorkspaceIds, existing.workspaceId)
    );
    const nextAllowedSet = new Set(nextAllowedWorkspaceIds);
    const workspaceAccessShrank = Array.from(prevAllowed).some((wsId) => !nextAllowedSet.has(wsId));
    const securityChanged =
      nextRole !== existing.roleId ||
      body.accessCode !== undefined ||
      nextWorkspaceId !== existing.workspaceId ||
      workspaceAccessShrank;

    if (securityChanged) {
      await revokeAllSessionsForUser({
        userId: existing.id,
        email: existing.email,
        reason: 'member_security_change',
      }).catch(() => {});
    }

    return NextResponse.json(sanitizeTeamMember(updatedMember), { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err) || 'Failed to update team member' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const caller = resolveCallerIdentity(req);
    if (!caller) {
      return NextResponse.json(
        { error: 'Unauthorized: Authenticated Admin or Super Admin session required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    const revokedRes = await checkActiveSession(caller);
    if (revokedRes) return revokedRes;

    if (caller.role !== 'super_admin' && caller.role !== 'admin') {
      return NextResponse.json(
        { error: 'Forbidden: Only Admin or Super Admin can delete team members', code: 'FORBIDDEN_ROLE' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Member id is required' }, { status: 400, headers: NO_STORE_HEADERS });
    }

    if (id === 'admin-default') {
      if (caller.role !== 'super_admin') {
        return NextResponse.json(
          { error: 'Forbidden: Cannot delete Super Admin account', code: 'FORBIDDEN_ROLE_ESCALATION' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: 'Cannot delete primary Super Admin account' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const existingAll = await findAllMembers();
    const target = existingAll.find((m) => m.id === id);

    if (caller.role !== 'super_admin') {
      if (!target) {
        return NextResponse.json({ error: 'Team member not found' }, { status: 404, headers: NO_STORE_HEADERS });
      }
      if (target.roleId === 'super_admin') {
        return NextResponse.json(
          { error: 'Forbidden: Cannot delete Super Admin account', code: 'FORBIDDEN_ROLE_ESCALATION' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      const authorized =
        (await isWorkspaceAuthorizedForCaller(caller, target.workspaceId)) ||
        Boolean(caller.agencyId && target.agencyId === caller.agencyId);
      if (!authorized) {
        return NextResponse.json(
          { error: 'Forbidden: Target member belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    const store = getFallbackStore();
    setFallbackStore(store.filter((m) => m.id !== id));

    if (shouldUseSupabase()) {
      const table = supabase.from('user_profiles') as unknown as UserProfilesTableLike;
      if (typeof table.delete === 'function') {
        const { error } = await table.delete().eq('id', id);
        if (error) {
          return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE_HEADERS });
        }
      }
    }

    await revokeAllSessionsForUser({
      userId: id,
      email: target?.email,
      reason: 'member_deleted',
    }).catch(() => {});

    return NextResponse.json({ success: true, id }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err) || 'Failed to delete team member' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
