import type {User as SupabaseUser} from '@supabase/supabase-js';
import { isFounderEmail } from '@/core/security/founder';
export { isFounderEmail } from '@/core/security/founder';
import {normalizeRole,SAAS_PLANS,type TeamMember,type Workspace,type UserRole} from '@/types';
export const ROLE_OVERRIDE_STORAGE_KEY = 'misender_role_override';
export interface AuthUser {
  id: string;
  email: string;
  fullName?: string;
  company?: string;
  avatarInitials: string;
  role: UserRole;
  agencyId?: string;
  workspaceId?: string;
  allowedWorkspaceIds?: string[];
  isDemo?: boolean;
  provider?: string;
}


export function buildInitials(name?: string, email?: string): string {
  const source = (name || email || 'US').trim();
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function inferDefaultRoleFromEmail(email?: string): UserRole {
  if (isFounderEmail(email)) {
    return 'super_admin';
  }
  return 'admin';
}

export function getSavedRoleOverride(): UserRole | null {
  try {
    const raw = localStorage.getItem(ROLE_OVERRIDE_STORAGE_KEY);
    if (
      raw === 'super_admin' ||
      raw === 'admin' ||
      raw === 'campaign_manager' ||
      raw === 'viewer'
    ) {
      return raw;
    }
  } catch {}
  return null;
}

export function normalizeOptionalWorkspaceIds(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) seen.add(trimmed);
    }
  }
  return seen.size > 0 ? Array.from(seen) : undefined;
}

export function mapSupabaseUser(sbUser: SupabaseUser, teamMatch?: TeamMember | null): AuthUser {
  const meta = (sbUser.user_metadata || {}) as Record<string, unknown>;
  const rawFullName =
    teamMatch?.fullName ||
    (typeof meta.full_name === 'string'
      ? meta.full_name
      : typeof meta.name === 'string'
        ? meta.name
        : undefined);
  const email = sbUser.email || '';
  const fullName = rawFullName || email.split('@')[0] || 'Usuario';
  const roleOverride = isFounderEmail(email) ? getSavedRoleOverride() : null;
  const role = normalizeRole(
    (isFounderEmail(email) ? roleOverride || 'super_admin' : undefined) ||
      (teamMatch?.roleId === 'super_admin' ? undefined : teamMatch?.roleId) ||
      inferDefaultRoleFromEmail(email)
  );
  const allowedWorkspaceIds = normalizeOptionalWorkspaceIds(
    teamMatch?.allowedWorkspaceIds
  );

  return {
    id: sbUser.id,
    email,
    fullName,
    company:
      teamMatch?.company ||
      (typeof meta.company === 'string' ? meta.company : undefined),
    avatarInitials: buildInitials(fullName, email),
    role,
    agencyId: teamMatch?.agencyId,
    workspaceId: teamMatch?.workspaceId || allowedWorkspaceIds?.[0],
    allowedWorkspaceIds,
    isDemo: false,
    provider:
      typeof sbUser.app_metadata?.provider === 'string'
        ? sbUser.app_metadata.provider
        : 'email',
  };
}

export function normalizeStoredAuthUser(raw: Partial<AuthUser>): AuthUser {
  const email = raw.email || 'demo@misender.app';
  const fullName = raw.fullName || email.split('@')[0] || 'Usuario';
  const roleOverride = isFounderEmail(email) ? getSavedRoleOverride() : null;
  const storedRole = normalizeRole(
    raw.role || roleOverride || inferDefaultRoleFromEmail(email)
  );
  const role = storedRole === 'super_admin' && !isFounderEmail(email) ? 'admin' : storedRole;
  const allowedWorkspaceIds = normalizeOptionalWorkspaceIds(raw.allowedWorkspaceIds);
  return {
    id: raw.id || 'demo-staging-user',
    email,
    fullName,
    company: raw.company,
    avatarInitials: raw.avatarInitials || buildInitials(fullName, email),
    role,
    agencyId: raw.agencyId,
    workspaceId: raw.workspaceId || allowedWorkspaceIds?.[0],
    allowedWorkspaceIds,
    isDemo: raw.isDemo ?? true,
    provider: raw.provider || 'staging-demo',
  };
}

export function enrichWorkspaceDefaults(ws: Workspace): Workspace {
  const plan = ws.plan || 'growth';
  const config = SAAS_PLANS[plan] || SAAS_PLANS.growth;
  return {
    ...ws,
    plan,
    subscriptionStatus: ws.subscriptionStatus || 'trialing',
    maxAccounts: ws.maxAccounts ?? config.maxAccounts,
    maxLeads: ws.maxLeads ?? config.maxLeads,
    credits: ws.credits ?? config.credits,
    billingProvider: ws.billingProvider || 'sandbox',
  };
}

export async function lookupTeamMemberByEmail(email: string): Promise<TeamMember | null> {
  try {
    const res = await fetch(`/api/team?email=${encodeURIComponent(email.trim().toLowerCase())}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      const rows = data as TeamMember[];
      // A single verified membership may enrich the current identity. Ambiguous rows cannot expand its scope.
      return rows.length===1 && rows[0].email?.toLowerCase()===email.toLowerCase() ? rows[0] : null;
    }
    return null;
  } catch {
    return null;
  }
}

