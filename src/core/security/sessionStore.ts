import { supabase } from '@/core/supabase/client';
import {
  isStrictProductionSessionMode,
  SESSION_IDLE_TIMEOUT_SECONDS,
  SESSION_SLIDING_REFRESH_SECONDS,
} from '@/core/security/session';
import { UserRole, normalizeRole } from '@/types';

export interface ServerSessionRecord {
  id: string;
  userId: string;
  email: string;
  role: UserRole;
  agencyId?: string;
  workspaceId: string;
  ipAddress?: string;
  userAgent?: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt?: string | null;
  revokeReason?: string | null;
}

export interface CreateServerSessionInput {
  id: string;
  userId: string;
  email: string;
  role: UserRole;
  agencyId?: string;
  workspaceId: string;
  expiresAt: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface SanitizedActiveSession {
  id: string;
  userId: string;
  email: string;
  role: UserRole;
  workspaceId: string;
  ipMasked: string | null;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface SessionValidationResult {
  valid: boolean;
  reason?: 'revoked' | 'idle_expired' | 'expired';
  needsCookieRefresh?: boolean;
  session?: ServerSessionRecord;
}

interface CacheEntry {
  result: SessionValidationResult;
  cachedAt: number;
}

const VERIFY_CACHE_TTL_MS = 15 * 1000;

function getMemorySessionStore(): Map<string, ServerSessionRecord> {
  const g = globalThis as unknown as {
    __sendipidesSessionsStore?: Map<string, ServerSessionRecord>;
  };
  if (!g.__sendipidesSessionsStore) {
    g.__sendipidesSessionsStore = new Map();
  }
  return g.__sendipidesSessionsStore;
}

function getRevokedIdsSet(): Set<string> {
  const g = globalThis as unknown as {
    __sendipidesRevokedSessionIds?: Set<string>;
  };
  if (!g.__sendipidesRevokedSessionIds) {
    g.__sendipidesRevokedSessionIds = new Set();
  }
  return g.__sendipidesRevokedSessionIds;
}

function getVerifyCache(): Map<string, CacheEntry> {
  const g = globalThis as unknown as {
    __sendipidesSessionVerifyCache?: Map<string, CacheEntry>;
  };
  if (!g.__sendipidesSessionVerifyCache) {
    g.__sendipidesSessionVerifyCache = new Map();
  }
  return g.__sendipidesSessionVerifyCache;
}

export function resetSessionStoreCachesForTests(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  g.__sendipidesSessionsStore = undefined;
  g.__sendipidesRevokedSessionIds = undefined;
  g.__sendipidesSessionVerifyCache = undefined;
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

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  const msg = (error.message || '').toLowerCase();
  return (
    msg.includes('user_sessions') &&
    (msg.includes('does not exist') ||
      msg.includes('could not find') ||
      msg.includes('schema cache'))
  );
}

function mapDbRowToSession(row: Record<string, unknown>): ServerSessionRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id ?? row.userId ?? ''),
    email: String(row.email ?? '').trim().toLowerCase(),
    role: normalizeRole(typeof row.role === 'string' ? row.role : undefined),
    agencyId:
      typeof (row.agency_id ?? row.agencyId) === 'string' &&
      String(row.agency_id ?? row.agencyId).trim()
        ? String(row.agency_id ?? row.agencyId).trim()
        : undefined,
    workspaceId: String(row.workspace_id ?? row.workspaceId ?? ''),
    ipAddress:
      typeof (row.ip_address ?? row.ipAddress) === 'string'
        ? String(row.ip_address ?? row.ipAddress)
        : undefined,
    userAgent:
      typeof (row.user_agent ?? row.userAgent) === 'string'
        ? String(row.user_agent ?? row.userAgent)
        : undefined,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
    lastSeenAt: String(row.last_seen_at ?? row.lastSeenAt ?? new Date().toISOString()),
    expiresAt: String(row.expires_at ?? row.expiresAt ?? new Date().toISOString()),
    revokedAt:
      row.revoked_at !== undefined && row.revoked_at !== null
        ? String(row.revoked_at)
        : row.revokedAt !== undefined && row.revokedAt !== null
          ? String(row.revokedAt)
          : null,
    revokeReason:
      row.revoke_reason !== undefined && row.revoke_reason !== null
        ? String(row.revoke_reason)
        : row.revokeReason !== undefined && row.revokeReason !== null
          ? String(row.revokeReason)
          : null,
  };
}

export function maskIpAddress(ip?: string | null): string | null {
  if (!ip) return null;
  const clean = ip.trim();
  if (!clean) return null;
  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.*`;
    }
  }
  if (clean.includes(':')) {
    const parts = clean.split(':');
    return `${parts.slice(0, 3).join(':')}:*`;
  }
  return clean.slice(0, 8) + '*';
}

export function sanitizeActiveSession(
  record: ServerSessionRecord,
  currentSid?: string
): SanitizedActiveSession {
  return {
    id: record.id,
    userId: record.userId,
    email: record.email,
    role: record.role,
    workspaceId: record.workspaceId,
    ipMasked: maskIpAddress(record.ipAddress),
    userAgent: record.userAgent ? record.userAgent.slice(0, 160) : null,
    createdAt: record.createdAt,
    lastSeenAt: record.lastSeenAt,
    expiresAt: record.expiresAt,
    isCurrent: Boolean(currentSid && record.id === currentSid),
  };
}

function evaluateRecordState(
  record: ServerSessionRecord,
  nowMs: number
): SessionValidationResult {
  if (record.revokedAt) {
    return { valid: false, reason: 'revoked', session: record };
  }

  const expiresMs = Date.parse(record.expiresAt);
  if (Number.isFinite(expiresMs) && nowMs >= expiresMs) {
    return { valid: false, reason: 'expired', session: record };
  }

  const lastSeenMs = Date.parse(record.lastSeenAt);
  if (
    Number.isFinite(lastSeenMs) &&
    nowMs - lastSeenMs > SESSION_IDLE_TIMEOUT_SECONDS * 1000
  ) {
    return { valid: false, reason: 'idle_expired', session: record };
  }

  const needsCookieRefresh =
    Number.isFinite(lastSeenMs) &&
    nowMs - lastSeenMs >= SESSION_SLIDING_REFRESH_SECONDS * 1000;

  return { valid: true, needsCookieRefresh, session: record };
}

export async function createServerSession(
  input: CreateServerSessionInput
): Promise<ServerSessionRecord> {
  const nowIso = new Date().toISOString();
  const record: ServerSessionRecord = {
    id: input.id,
    userId: input.userId,
    email: input.email.trim().toLowerCase(),
    role: input.role,
    ...(input.agencyId ? { agencyId: input.agencyId } : {}),
    workspaceId: input.workspaceId,
    ipAddress: input.ipAddress,
    userAgent: input.userAgent ? input.userAgent.slice(0, 250) : undefined,
    createdAt: nowIso,
    lastSeenAt: nowIso,
    expiresAt: input.expiresAt,
    revokedAt: null,
    revokeReason: null,
  };

  if (isStrictProductionSessionMode()) {
    const { error } = await supabase.from('user_sessions').insert({
      id: record.id, user_id: record.userId, email: record.email, role: record.role,
      workspace_id: record.workspaceId, agency_id: record.agencyId, ip_address: record.ipAddress,
      user_agent: record.userAgent, expires_at: record.expiresAt, last_seen_at: record.lastSeenAt,
    });
    if (error) throw new Error('Session storage unavailable');
    return record;
  }

  getMemorySessionStore().set(record.id, record);
  getRevokedIdsSet().delete(record.id);
  getVerifyCache().set(record.id, {
    result: { valid: true, needsCookieRefresh: false, session: record },
    cachedAt: Date.now(),
  });

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('user_sessions') as unknown as {
        upsert?: (
          row: Record<string, unknown>,
          opts?: { onConflict?: string }
        ) => Promise<{ error?: { code?: string; message?: string } | null }>;
      };
      if (typeof table?.upsert === 'function') {
        const { error } = await table.upsert(
          {
            id: record.id,
            user_id: record.userId,
            email: record.email,
            role: record.role,
            agency_id: record.agencyId || null,
            workspace_id: record.workspaceId,
            ip_address: record.ipAddress || null,
            user_agent: record.userAgent || null,
            created_at: record.createdAt,
            last_seen_at: record.lastSeenAt,
            expires_at: record.expiresAt,
            revoked_at: null,
            revoke_reason: null,
          },
          { onConflict: 'id' }
        );
        if (error && !isMissingTableError(error)) {
          console.warn('createServerSession Supabase warning:', error.message);
        }
      }
    } catch {
      // Memory store retains record cleanly
    }
  }

  return record;
}

async function touchSessionLastSeen(sid: string, nowIso: string): Promise<void> {
  const mem = getMemorySessionStore().get(sid);
  if (mem) {
    mem.lastSeenAt = nowIso;
  }

  if (!shouldUseSupabase()) return;
  try {
    const table = supabase.from('user_sessions') as unknown as {
      update?: (row: Record<string, unknown>) => {
        eq?: (col: string, val: string) => Promise<unknown>;
      };
    };
    if (typeof table?.update === 'function') {
      const upd = table.update({ last_seen_at: nowIso });
      if (typeof upd?.eq === 'function') {
        await upd.eq('id', sid);
      }
    }
  } catch {
    // Non-fatal touch error
  }
}

/**
 * Validates that a session ID (`sid`) has not been revoked and has not exceeded its idle/absolute timeout.
 * Uses a 15-second in-process cache to keep per-request latency minimal while reflecting revocations immediately.
 */
export async function validateServerSession(
  sid?: string | null,
  options?: { touch?: boolean; bypassCache?: boolean }
): Promise<SessionValidationResult> {
  if (isStrictProductionSessionMode()) {
    if (!sid) return { valid: false, reason: 'revoked' };
    try {
      const { data, error } = await supabase.from('user_sessions').select('*').eq('id', sid).maybeSingle();
      if (error || !data) return { valid: false, reason: 'revoked' };
      const state = evaluateRecordState(mapDbRowToSession(data), Date.now());
      if (state.valid && state.needsCookieRefresh && options?.touch !== false) await touchSessionLastSeen(sid, new Date().toISOString());
      return state;
    } catch {
      return { valid: false, reason: 'revoked' };
    }
  }
  if (!sid || !sid.trim()) {
    // Legacy pre-Fase-2 token without sid: rely on cryptographic verification only
    return { valid: true };
  }

  const cleanSid = sid.trim();
  const nowMs = Date.now();

  if (getRevokedIdsSet().has(cleanSid)) {
    return { valid: false, reason: 'revoked' };
  }

  if (!options?.bypassCache) {
    const cached = getVerifyCache().get(cleanSid);
    if (cached && nowMs - cached.cachedAt < VERIFY_CACHE_TTL_MS) {
      if (cached.result.valid && cached.result.session) {
        const reEvaluated = evaluateRecordState(cached.result.session, nowMs);
        if (!reEvaluated.valid) {
          getVerifyCache().set(cleanSid, { result: reEvaluated, cachedAt: nowMs });
          return reEvaluated;
        }
        return reEvaluated;
      }
      return cached.result;
    }
  }

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('user_sessions') as unknown as {
        select?: (cols: string) => {
          eq?: (
            col: string,
            val: string
          ) => {
            maybeSingle?: () => Promise<{
              data?: Record<string, unknown> | null;
              error?: { code?: string; message?: string } | null;
            }>;
          };
        };
      };

      const eqBuilder = table?.select?.('*')?.eq?.('id', cleanSid);
      if (typeof eqBuilder?.maybeSingle === 'function') {
        const { data, error } = await eqBuilder.maybeSingle();

        if (!error) {
          if (data) {
            const record = mapDbRowToSession(data);
            getMemorySessionStore().set(cleanSid, record);
            const state = evaluateRecordState(record, nowMs);

            if (!state.valid) {
              if (state.reason === 'revoked') {
                getRevokedIdsSet().add(cleanSid);
              } else if (state.reason === 'idle_expired') {
                void revokeSessionById(cleanSid, 'idle_timeout');
              }
              getVerifyCache().set(cleanSid, { result: state, cachedAt: nowMs });
              return state;
            }

            if (options?.touch !== false && state.needsCookieRefresh) {
              const nowIso = new Date(nowMs).toISOString();
              record.lastSeenAt = nowIso;
              void touchSessionLastSeen(cleanSid, nowIso);
            }

            getVerifyCache().set(cleanSid, { result: state, cachedAt: nowMs });
            return state;
          }

          // Row does not exist in an existing user_sessions table:
          // check if it was created only in memory (e.g. unit test mock without user_sessions handler)
          const memFallback = getMemorySessionStore().get(cleanSid);
          if (!memFallback) {
            const revokedResult: SessionValidationResult = { valid: false, reason: 'revoked' };
            getVerifyCache().set(cleanSid, { result: revokedResult, cachedAt: nowMs });
            return revokedResult;
          }
        } else if (!isMissingTableError(error)) {
          console.warn('validateServerSession Supabase warning:', error.message);
        }
      }
    } catch {
      // Fall back cleanly to memory store below
    }
  }

  const memRecord = getMemorySessionStore().get(cleanSid);
  if (memRecord) {
    const state = evaluateRecordState(memRecord, nowMs);
    if (!state.valid) {
      if (state.reason === 'revoked') {
        getRevokedIdsSet().add(cleanSid);
      } else if (state.reason === 'idle_expired') {
        memRecord.revokedAt = new Date(nowMs).toISOString();
        memRecord.revokeReason = 'idle_timeout';
        getRevokedIdsSet().add(cleanSid);
      }
      getVerifyCache().set(cleanSid, { result: state, cachedAt: nowMs });
      return state;
    }

    if (options?.touch !== false && state.needsCookieRefresh) {
      memRecord.lastSeenAt = new Date(nowMs).toISOString();
    }
    getVerifyCache().set(cleanSid, { result: state, cachedAt: nowMs });
    return state;
  }

  // If user_sessions table is not yet migrated or Supabase is unconfigured and sid was never tracked,
  // preserve graceful compatibility for pre-migration deploys while honoring all explicit revocations.
  return { valid: true };
}

export async function revokeSessionById(
  sid: string,
  reason = 'revoked'
): Promise<boolean> {
  const cleanSid = sid.trim();
  if (!cleanSid) return false;

  const nowIso = new Date().toISOString();
  if (isStrictProductionSessionMode()) {
    const { error } = await supabase.from('user_sessions').update({ revoked_at: nowIso, revoke_reason: reason }).eq('id', cleanSid);
    if (error) throw new Error('Session revocation failed');
    return true;
  }
  getRevokedIdsSet().add(cleanSid);
  getVerifyCache().set(cleanSid, {
    result: { valid: false, reason: 'revoked' },
    cachedAt: Date.now(),
  });

  const mem = getMemorySessionStore().get(cleanSid);
  if (mem) {
    mem.revokedAt = nowIso;
    mem.revokeReason = reason;
  }

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('user_sessions') as unknown as {
        update?: (row: Record<string, unknown>) => {
          eq?: (col: string, val: string) => Promise<{ error?: { code?: string; message?: string } | null }>;
        };
      };
      const upd = table?.update?.({ revoked_at: nowIso, revoke_reason: reason });
      if (typeof upd?.eq === 'function') {
        await upd.eq('id', cleanSid);
      }
    } catch {
      // In-memory revocation still takes immediate effect
    }
  }

  return true;
}

export async function revokeAllSessionsForUser(target: {
  userId?: string;
  email?: string;
  exceptSid?: string;
  reason?: string;
}): Promise<number> {
  const cleanUserId = target.userId?.trim() || '';
  const cleanEmail = target.email?.trim().toLowerCase() || '';
  const exceptSid = target.exceptSid?.trim() || '';
  const reason = target.reason || 'revoked_all';

  if (!cleanUserId && !cleanEmail) return 0;

  const nowIso = new Date().toISOString();
  if (isStrictProductionSessionMode()) {
    let query = supabase.from('user_sessions').update({ revoked_at: nowIso, revoke_reason: reason }, { count: 'exact' }).is('revoked_at', null);
    query = cleanUserId ? query.eq('user_id', cleanUserId) : query.eq('email', cleanEmail);
    if (exceptSid) query = query.neq('id', exceptSid);
    const { error, count } = await query;
    if (error) throw new Error('Session revocation failed');
    return count || 0;
  }
  const revokedIds = new Set<string>();

  // 1. Revoke in local memory store & mark in revoked set
  for (const [sid, record] of getMemorySessionStore().entries()) {
    if (exceptSid && sid === exceptSid) continue;
    const matchesUser =
      (cleanUserId && record.userId === cleanUserId) ||
      (cleanEmail && record.email.toLowerCase() === cleanEmail);
    if (matchesUser && !record.revokedAt) {
      record.revokedAt = nowIso;
      record.revokeReason = reason;
      revokedIds.add(sid);
    }
  }

  // 2. Revoke in Supabase user_sessions
  if (shouldUseSupabase()) {
    try {
      const sessions = await listActiveSessionsRaw({ userId: cleanUserId, email: cleanEmail });
      for (const s of sessions) {
        if (exceptSid && s.id === exceptSid) continue;
        revokedIds.add(s.id);
      }

      const table = supabase.from('user_sessions') as unknown as {
        update?: (row: Record<string, unknown>) => {
          eq?: (col: string, val: string) => Promise<unknown>;
        };
      };
      if (typeof table?.update === 'function') {
        for (const sid of revokedIds) {
          const upd = table.update({ revoked_at: nowIso, revoke_reason: reason });
          if (typeof upd?.eq === 'function') {
            await upd.eq('id', sid);
          }
        }
      }
    } catch {
      // Local revocations remain active
    }
  }

  const nowMs = Date.now();
  for (const sid of revokedIds) {
    getRevokedIdsSet().add(sid);
    getVerifyCache().set(sid, {
      result: { valid: false, reason: 'revoked' },
      cachedAt: nowMs,
    });
  }

  return revokedIds.size;
}

async function listActiveSessionsRaw(target: {
  userId?: string;
  email?: string;
}): Promise<ServerSessionRecord[]> {
  const cleanUserId = target.userId?.trim() || '';
  const cleanEmail = target.email?.trim().toLowerCase() || '';
  if (isStrictProductionSessionMode()) {
    let query = supabase.from('user_sessions').select('*').is('revoked_at', null)
      .gt('expires_at', new Date().toISOString()).order('last_seen_at', { ascending: false }).limit(100);
    query = cleanUserId ? query.eq('user_id', cleanUserId) : query.eq('email', cleanEmail);
    const { data, error } = await query;
    if (error) throw new Error('Session listing unavailable');
    return (data || []).map(mapDbRowToSession).filter(record => evaluateRecordState(record, Date.now()).valid);
  }
  const byId = new Map<string, ServerSessionRecord>();

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('user_sessions') as unknown as {
        select?: (cols: string) => {
          order?: (
            col: string,
            opts: { ascending: boolean }
          ) => Promise<{ data?: Record<string, unknown>[] | null; error?: { code?: string; message?: string } | null }>;
        } & Promise<{ data?: Record<string, unknown>[] | null; error?: { code?: string; message?: string } | null }>;
      };
      if (typeof table?.select === 'function') {
        const query = table.select('*');
        const res =
          typeof query?.order === 'function'
            ? await query.order('last_seen_at', { ascending: false })
            : await query;
        if (!res?.error && Array.isArray(res?.data)) {
          for (const raw of res.data) {
            const rec = mapDbRowToSession(raw);
            const matches =
              (cleanUserId && rec.userId === cleanUserId) ||
              (cleanEmail && rec.email === cleanEmail);
            if (matches) {
              byId.set(rec.id, rec);
            }
          }
        }
      }
    } catch {
      // Fallback to memory store
    }
  }

  for (const rec of getMemorySessionStore().values()) {
    if (byId.has(rec.id)) continue;
    const matches =
      (cleanUserId && rec.userId === cleanUserId) ||
      (cleanEmail && rec.email === cleanEmail);
    if (matches) {
      byId.set(rec.id, rec);
    }
  }

  const nowMs = Date.now();
  return Array.from(byId.values())
    .filter((rec) => evaluateRecordState(rec, nowMs).valid && !getRevokedIdsSet().has(rec.id))
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
}

export async function listActiveSessionsForUser(target: {
  userId?: string;
  email?: string;
  currentSid?: string;
}): Promise<SanitizedActiveSession[]> {
  const raw = await listActiveSessionsRaw(target);
  return raw.map((rec) => sanitizeActiveSession(rec, target.currentSid));
}

export async function getSessionRecordById(sid: string): Promise<ServerSessionRecord | null> {
  const cleanSid = sid.trim();
  if (!cleanSid) return null;

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('user_sessions') as unknown as {
        select?: (cols: string) => {
          eq?: (
            col: string,
            val: string
          ) => {
            maybeSingle?: () => Promise<{
              data?: Record<string, unknown> | null;
              error?: { code?: string; message?: string } | null;
            }>;
          };
        };
      };
      const eqBuilder = table?.select?.('*')?.eq?.('id', cleanSid);
      if (typeof eqBuilder?.maybeSingle === 'function') {
        const { data, error } = await eqBuilder.maybeSingle();
        if (!error && data) {
          return mapDbRowToSession(data);
        }
      }
    } catch {
      // Fallback to memory store
    }
  }

  return getMemorySessionStore().get(cleanSid) || null;
}
