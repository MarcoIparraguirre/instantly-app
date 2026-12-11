import { supabase } from '@/core/supabase/client';
import { container } from '@/core/container';
import {
  EffectiveWorkspaceLimits,
  PlanFeatureKey,
  SAAS_PLANS,
  SubscriptionStatus,
  TeamMember,
  TRIAL_QUOTA_CAPS,
  UserRole,
  Workspace,
  WorkspacePlan,
  getEffectiveWorkspaceLimits,
  getRequiredPlanForFeature,
  normalizePlan,
  normalizeRole,
} from '@/types';

export { TRIAL_QUOTA_CAPS, getEffectiveWorkspaceLimits };
export type { EffectiveWorkspaceLimits };

export type QuotaCheckResult =
  | { allowed: true; workspace?: Workspace; limits?: EffectiveWorkspaceLimits }
  | {
      allowed: false;
      status: 402 | 403;
      code:
        | 'QUOTA_EXCEEDED'
        | 'TRIAL_EXPIRED'
        | 'SUBSCRIPTION_INACTIVE'
        | 'FEATURE_NOT_IN_PLAN';
      resource?: 'accounts' | 'leads' | 'credits' | 'workspaces' | 'seats';
      feature?: PlanFeatureKey;
      requiredPlan?: WorkspacePlan;
      current?: number;
      limit?: number;
      incoming?: number;
      subscriptionStatus?: SubscriptionStatus;
      error: string;
    };

export type WorkspaceCreationQuotaResult = QuotaCheckResult & {
  inheritedPlan?: WorkspacePlan;
  inheritedStatus?: SubscriptionStatus;
  inheritedBillingProvider?: string;
  inheritedTrialEndsAt?: string;
  sharedCredits?: number;
};

function shouldUseSupabase(): boolean {
  const hasEnv = Boolean(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
  if (hasEnv) return true;

  const clientUrl = (supabase as unknown as { supabaseUrl?: string })?.supabaseUrl;
  const hasFrom = typeof (supabase as unknown as { from?: unknown })?.from === 'function';
  return Boolean(hasFrom && clientUrl && clientUrl !== 'https://placeholder.supabase.co');
}

function getFallbackWorkspaces(): Workspace[] {
  const g = globalThis as unknown as { __misenderWorkspacesStore?: Workspace[] };
  return Array.isArray(g.__misenderWorkspacesStore) ? g.__misenderWorkspacesStore : [];
}

function setFallbackWorkspaces(next: Workspace[]): void {
  const g = globalThis as unknown as { __misenderWorkspacesStore?: Workspace[] };
  g.__misenderWorkspacesStore = next;
}

function mapRowToWorkspace(row: Record<string, unknown>): Workspace {
  const plan = normalizePlan(typeof row.plan === 'string' ? row.plan : undefined);
  const defaults = SAAS_PLANS[plan];
  return {
    id: String(row.id),
    name: String(row.name || 'Workspace'),
    clientName: String(row.client_name ?? row.clientName ?? 'Internal'),
    credits: Number(row.credits ?? defaults.credits),
    agencyId:
      typeof (row.agency_id ?? row.agencyId) === 'string'
        ? String(row.agency_id ?? row.agencyId)
        : undefined,
    ownerId:
      typeof (row.owner_id ?? row.ownerId) === 'string'
        ? String(row.owner_id ?? row.ownerId)
        : undefined,
    ownerEmail:
      typeof (row.owner_email ?? row.ownerEmail) === 'string'
        ? String(row.owner_email ?? row.ownerEmail)
        : undefined,
    plan,
    subscriptionStatus: (row.subscription_status ||
      row.subscriptionStatus ||
      'trialing') as SubscriptionStatus,
    trialEndsAt:
      typeof (row.trial_ends_at ?? row.trialEndsAt) === 'string'
        ? String(row.trial_ends_at ?? row.trialEndsAt)
        : undefined,
    maxAccounts: Number(row.max_accounts ?? row.maxAccounts ?? defaults.maxAccounts),
    maxLeads: Number(row.max_leads ?? row.maxLeads ?? defaults.maxLeads),
    billingProvider: String(row.billing_provider ?? row.billingProvider ?? 'sandbox'),
    billingCycle:
      (row.billing_cycle ?? row.billingCycle) === 'annual'
        ? 'annual'
        : (row.billing_cycle ?? row.billingCycle) === 'monthly'
          ? 'monthly'
          : undefined,
    currentPeriodEnd:
      typeof (row.current_period_end ?? row.currentPeriodEnd) === 'string'
        ? String(row.current_period_end ?? row.currentPeriodEnd)
        : undefined,
  };
}

export async function resolveWorkspaceById(workspaceId: string): Promise<Workspace | null> {
  if (!workspaceId) return null;
  if (process.env.NODE_ENV === 'production') {
    const { data, error } = await supabase.from('workspaces').select('*').eq('id', workspaceId).maybeSingle();
    if (error) throw new Error('Workspace lookup unavailable');
    return data ? mapRowToWorkspace(data) : null;
  }

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('workspaces') as unknown as {
        select: (cols: string) => {
          eq?: (col: string, val: string) => {
            maybeSingle?: () => Promise<{ data?: Record<string, unknown> | null; error?: unknown }>;
          };
        } & Promise<{ data?: Record<string, unknown>[] | null; error?: unknown }>;
      };

      const selected = table.select('*');
      if (typeof selected?.eq === 'function') {
        const eqResult = selected.eq('id', workspaceId);
        if (typeof eqResult?.maybeSingle === 'function') {
          const { data, error } = await eqResult.maybeSingle();
          if (!error && data) {
            return mapRowToWorkspace(data);
          }
        }
      } else {
        const { data, error } = await selected;
        if (!error && Array.isArray(data)) {
          const match = data.find((r) => String(r.id) === workspaceId);
          if (match) return mapRowToWorkspace(match);
        }
      }
    } catch {
      // Fall back to in-memory store if Supabase lookup fails
    }
  }

  const fallback = getFallbackWorkspaces().find((w) => w.id === workspaceId);
  return fallback || null;
}

function checkWorkspaceWriteStatus(ws: Workspace): QuotaCheckResult | null {
  const status = ws.subscriptionStatus || 'trialing';
  if (status !== 'active' && status !== 'trialing') {
    return {
      allowed: false,
      status: 402,
      code: 'SUBSCRIPTION_INACTIVE',
      subscriptionStatus: status,
      error:
        status === 'past_due'
          ? 'Tu suscripción tiene un pago pendiente. Actualiza tu plan en Facturación para seguir agregando recursos.'
          : 'Tu suscripción está cancelada. Reactiva un plan en Facturación para continuar.',
    };
  }

  if (status === 'trialing' && (ws.trialEndsAt || process.env.NODE_ENV === 'production')) {
    const endsAtMs = Date.parse(ws.trialEndsAt || '');
    if (!Number.isFinite(endsAtMs) || endsAtMs <= Date.now()) {
      return {
        allowed: false,
        status: 402,
        code: 'TRIAL_EXPIRED',
        subscriptionStatus: status,
        error:
          'Tu prueba gratuita finalizó. Activa un plan en Facturación para continuar agregando casillas o leads.',
      };
    }
  }

  if (status === 'active' && ws.currentPeriodEnd) {
    const periodEndMs = Date.parse(ws.currentPeriodEnd);
    if (!Number.isFinite(periodEndMs) || periodEndMs <= Date.now()) {
      return {
        allowed: false,
        status: 402,
        code: 'SUBSCRIPTION_INACTIVE',
        subscriptionStatus: 'past_due',
        error:
          'Tu período de suscripción venció. Renueva tu plan en Facturación para continuar agregando recursos.',
      };
    }
  }

  return null;
}

async function resolveAccountWorkspaces(ws: Workspace): Promise<Workspace[]> {
  if (!ws.agencyId && !ws.ownerId) {
    return [ws];
  }

  if (process.env.NODE_ENV === 'production') {
    const query = ws.agencyId
      ? supabase.from('workspaces').select('*').eq('agency_id', ws.agencyId)
      : supabase.from('workspaces').select('*').eq('owner_id', ws.ownerId!);
    const { data, error } = await query;
    if (error) throw new Error('Workspace lookup unavailable');
    const siblings = (data || []).map(mapRowToWorkspace);
    return siblings.some((w) => w.id === ws.id) ? siblings : [ws, ...siblings];
  }

  const allWorkspaces = await listAllWorkspaces();
  const siblings = allWorkspaces.filter((w) => {
    if (w.id === ws.id) return true;
    if (ws.agencyId) return w.agencyId === ws.agencyId;
    return Boolean(ws.ownerId && w.ownerId === ws.ownerId);
  });
  return siblings.some((w) => w.id === ws.id) ? siblings : [ws, ...siblings];
}

async function countAccountRows(
  table: 'sender_accounts' | 'leads',
  workspaceIds: string[]
): Promise<number> {
  const uniqueIds = Array.from(new Set(workspaceIds.filter(Boolean)));
  if (uniqueIds.length === 0) return 0;
  const { count, error } = await supabase
    .from(table)
    .select('id', { count: 'exact', head: true })
    .in('workspace_id', uniqueIds);
  if (error || count === null) throw new Error('Workspace usage unavailable');
  return count;
}

export async function checkAccountQuota(
  workspaceId: string,
  incomingNewAccounts: number
): Promise<QuotaCheckResult> {
  if (!workspaceId && process.env.NODE_ENV === 'production') {
    return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Workspace required' };
  }
  if (!workspaceId || incomingNewAccounts <= 0) {
    return { allowed: true };
  }

  const ws = await resolveWorkspaceById(workspaceId);
  if (!ws) {
    if (process.env.NODE_ENV === 'production') return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Unknown workspace' };
    return { allowed: true };
  }

  const siblings = await resolveAccountWorkspaces(ws);
  const authority = selectAuthoritativeWorkspace(siblings);
  const statusBlock = checkWorkspaceWriteStatus(authority);
  if (statusBlock) return statusBlock;

  const limits = getEffectiveWorkspaceLimits(authority);
  if (limits.maxAccounts >= 999) {
    return { allowed: true, workspace: authority, limits };
  }

  const siblingIds = siblings.map((w) => w.id);
  let current: number;
  if (process.env.NODE_ENV === 'production') {
    current = await countAccountRows('sender_accounts', siblingIds);
  } else {
    const batches = await Promise.all(siblingIds.map((id) => container.accountRepo.getAccounts(id)));
    const seen = new Set<string>();
    current = 0;
    for (const batch of batches) {
      for (const acc of batch) {
        const key = acc.id || `${acc.workspaceId || ''}:${acc.email}`;
        if (!seen.has(key)) {
          seen.add(key);
          current++;
        }
      }
    }
  }

  if (current + incomingNewAccounts > limits.maxAccounts) {
    const scopeLabel = limits.isTrial ? 'la prueba gratuita' : `tu plan ${SAAS_PLANS[normalizePlan(authority.plan)].name}`;
    return {
      allowed: false,
      status: 403,
      code: 'QUOTA_EXCEEDED',
      resource: 'accounts',
      current,
      limit: limits.maxAccounts,
      incoming: incomingNewAccounts,
      subscriptionStatus: authority.subscriptionStatus,
      error: `Límite de casillas alcanzado para ${scopeLabel} (${current}/${limits.maxAccounts}). Mejora tu plan en Facturación para conectar más buzones.`,
    };
  }

  return { allowed: true, workspace: authority, limits };
}

export async function checkLeadQuota(
  workspaceId: string,
  incomingNewLeads: number
): Promise<QuotaCheckResult> {
  if (!workspaceId && process.env.NODE_ENV === 'production') {
    return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Workspace required' };
  }
  if (!workspaceId || incomingNewLeads <= 0) {
    return { allowed: true };
  }

  const ws = await resolveWorkspaceById(workspaceId);
  if (!ws) {
    if (process.env.NODE_ENV === 'production') return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Unknown workspace' };
    return { allowed: true };
  }

  const siblings = await resolveAccountWorkspaces(ws);
  const authority = selectAuthoritativeWorkspace(siblings);
  const statusBlock = checkWorkspaceWriteStatus(authority);
  if (statusBlock) return statusBlock;

  const limits = getEffectiveWorkspaceLimits(authority);
  const siblingIds = siblings.map((w) => w.id);
  let current: number;
  if (process.env.NODE_ENV === 'production') {
    current = await countAccountRows('leads', siblingIds);
  } else {
    const batches = await Promise.all(
      siblingIds.map((id) => container.leadRepo.getLeads(undefined, id))
    );
    const seen = new Set<string>();
    current = 0;
    for (const batch of batches) {
      for (const lead of batch) {
        const key = lead.id || `${lead.workspaceId || ''}:${lead.campaignId || ''}:${lead.email}`;
        if (!seen.has(key)) {
          seen.add(key);
          current++;
        }
      }
    }
  }

  if (current + incomingNewLeads > limits.maxLeads) {
    const scopeLabel = limits.isTrial ? 'la prueba gratuita' : `tu plan ${SAAS_PLANS[normalizePlan(authority.plan)].name}`;
    return {
      allowed: false,
      status: 403,
      code: 'QUOTA_EXCEEDED',
      resource: 'leads',
      current,
      limit: limits.maxLeads,
      incoming: incomingNewLeads,
      subscriptionStatus: authority.subscriptionStatus,
      error: `Límite de leads alcanzado para ${scopeLabel} (${current}/${limits.maxLeads}). Activa o mejora tu plan en Facturación para cargar más contactos.`,
    };
  }

  return { allowed: true, workspace: authority, limits };
}

export async function checkAndConsumeVerificationCredits(
  workspaceId: string | undefined,
  creditsNeeded: number
): Promise<QuotaCheckResult> {
  if (!workspaceId && process.env.NODE_ENV === 'production') {
    return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Workspace required' };
  }
  if (!workspaceId || creditsNeeded <= 0) {
    return { allowed: true };
  }

  const ws = await resolveWorkspaceById(workspaceId);
  if (!ws) {
    if (process.env.NODE_ENV === 'production') return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Unknown workspace' };
    return { allowed: true };
  }

  const siblings = await resolveAccountWorkspaces(ws);
  const authority = selectAuthoritativeWorkspace(siblings);
  const statusBlock = checkWorkspaceWriteStatus(authority);
  if (statusBlock) return statusBlock;

  const limits = getEffectiveWorkspaceLimits(authority);
  const availableCredits = Math.min(
    ...siblings.map((w) => getEffectiveWorkspaceLimits(w).credits),
    limits.credits
  );
  if (availableCredits < creditsNeeded) {
    return {
      allowed: false,
      status: 403,
      code: 'QUOTA_EXCEEDED',
      resource: 'credits',
      current: availableCredits,
      limit: availableCredits,
      incoming: creditsNeeded,
      subscriptionStatus: authority.subscriptionStatus,
      error: `Créditos de verificación insuficientes (${availableCredits} disponibles, ${creditsNeeded} requeridos).`,
    };
  }

  if (process.env.NODE_ENV === 'production') {
    const { data, error } = await supabase.rpc('consume_credits', { p_workspace: workspaceId, p_amount: creditsNeeded, p_cap: limits.credits });
    if (error) throw new Error('Credit accounting unavailable');
    if (typeof data !== 'number') return { allowed: false, status: 403, code: 'QUOTA_EXCEEDED', resource: 'credits', error: 'Insufficient verification credits' };
    return { allowed: true, workspace: { ...authority, credits: data }, limits: { ...limits, credits: data } };
  }

  const nextCredits = Math.max(0, availableCredits - creditsNeeded);
  const siblingIdSet = new Set(siblings.map((w) => w.id));
  const nowIso = new Date().toISOString();
  const fallback = getFallbackWorkspaces();
  if (fallback.some((w) => siblingIdSet.has(w.id))) {
    setFallbackWorkspaces(
      fallback.map((w) =>
        siblingIdSet.has(w.id) ? { ...w, credits: nextCredits, updatedAt: nowIso } : w
      )
    );
  }

  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('workspaces') as unknown as {
        update?: (row: Record<string, unknown>) => {
          eq: (col: string, val: string) => Promise<unknown>;
        };
      };
      if (typeof table.update === 'function') {
        await Promise.all(
          Array.from(siblingIdSet).map((id) =>
            table.update!({ credits: nextCredits, updated_at: nowIso }).eq('id', id)
          )
        );
      }
    } catch {
      // Non-blocking credit sync fallback
    }
  }

  return {
    allowed: true,
    workspace: { ...ws, credits: nextCredits },
    limits: { ...limits, credits: nextCredits },
  };
}

async function listAllWorkspaces(): Promise<Workspace[]> {
  if (process.env.NODE_ENV === 'production') {
    const { readPages } = await import('../storage/supabase/readPages');
    return readPages(async (offset, size) => {
      const { data, error } = await supabase.from('workspaces').select('*').order('id').range(offset, offset + size - 1);
      if (error) throw error;
      return (data || []).map(mapRowToWorkspace);
    });
  }
  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('workspaces') as unknown as {
        select?: (cols: string) => {
          order?: (col: string, opts: { ascending: boolean }) => Promise<{ data?: Record<string, unknown>[] | null; error?: unknown }>;
        } & Promise<{ data?: Record<string, unknown>[] | null; error?: unknown }>;
      };
      if (typeof table?.select === 'function') {
        const query = table.select('*');
        const res =
          typeof query?.order === 'function'
            ? await query.order('created_at', { ascending: true })
            : await query;
        if (!res?.error && Array.isArray(res?.data)) {
          return res.data.map(mapRowToWorkspace);
        }
      }
    } catch {
      // Fall back to in-memory store
    }
  }
  return getFallbackWorkspaces();
}

const PLAN_TIER_RANK: Record<WorkspacePlan, number> = {
  starter: 1,
  growth: 2,
  agency: 3,
};

function selectAuthoritativeWorkspace(siblings: Workspace[]): Workspace {
  const sorted = [...siblings].sort((a, b) => {
    const aActive = a.subscriptionStatus === 'active' ? 1 : 0;
    const bActive = b.subscriptionStatus === 'active' ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;

    const aRank = PLAN_TIER_RANK[normalizePlan(a.plan)];
    const bRank = PLAN_TIER_RANK[normalizePlan(b.plan)];
    if (aRank !== bRank) return bRank - aRank;

    return 0;
  });
  return sorted[0];
}

const FEATURE_LABELS_ES: Record<PlanFeatureKey, string> = {
  warmup: 'Warmup P2P',
  uniboxAi: 'IA en Unibox (clasificación y sugerencias)',
  aiPersonalize: 'Personalización de icebreakers con IA',
  copilot: 'Copiloto IA',
  crm: 'CRM Kanban de oportunidades',
  automations: 'Automatizaciones y reglas',
  webhooks: 'Webhooks en tiempo real',
  publicApi: 'API Pública v1',
  multichannel: 'Secuencias Multicanal',
  clientPortal: 'Portal de cliente (Solo Lectura)',
};

export async function checkFeatureAccess(
  workspaceId: string | undefined,
  feature: PlanFeatureKey
): Promise<QuotaCheckResult> {
  if (!workspaceId && process.env.NODE_ENV === 'production') {
    return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Workspace required' };
  }
  if (!workspaceId) {
    return { allowed: true };
  }

  const ws = await resolveWorkspaceById(workspaceId);
  if (!ws) {
    if (process.env.NODE_ENV === 'production') return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Unknown workspace' };
    return { allowed: true };
  }

  const siblings = await resolveAccountWorkspaces(ws);
  const authority = selectAuthoritativeWorkspace(siblings);
  const statusBlock = checkWorkspaceWriteStatus(authority);
  if (statusBlock) return statusBlock;

  const limits = getEffectiveWorkspaceLimits(authority);
  if (!limits.features[feature]) {
    const requiredPlan = getRequiredPlanForFeature(feature);
    const requiredPlanName = SAAS_PLANS[requiredPlan].name;
    const featureLabel = FEATURE_LABELS_ES[feature] || feature;
    const currentLabel = limits.isTrial
      ? 'la prueba gratuita'
      : `tu plan ${SAAS_PLANS[limits.effectivePlan].name}`;

    return {
      allowed: false,
      status: 403,
      code: 'FEATURE_NOT_IN_PLAN',
      feature,
      requiredPlan,
      subscriptionStatus: authority.subscriptionStatus,
      error: `${featureLabel} no está incluido en ${currentLabel}. Activa el plan ${requiredPlanName} en Facturación para habilitarlo.`,
    };
  }

  return { allowed: true, workspace: authority, limits };
}

export async function checkWorkspaceCreationQuota(params: {
  agencyId?: string;
  ownerId?: string;
  ownerEmail?: string;
  callerRole?: string;
}): Promise<WorkspaceCreationQuotaResult> {
  if (params.callerRole === 'super_admin') {
    return { allowed: true };
  }

  const cleanAgencyId = typeof params.agencyId === 'string' ? params.agencyId.trim() : '';
  const cleanOwnerId = typeof params.ownerId === 'string' ? params.ownerId.trim() : '';

  if (!cleanAgencyId && !cleanOwnerId) {
    return { allowed: true };
  }

  const allWorkspaces = await listAllWorkspaces();
  const siblings = allWorkspaces.filter((w) => {
    if (cleanAgencyId && w.agencyId === cleanAgencyId) return true;
    if (cleanOwnerId && w.ownerId === cleanOwnerId) return true;

    return false;
  });

  if (siblings.length === 0) {
    return { allowed: true };
  }

  const authority = selectAuthoritativeWorkspace(siblings);
  const statusBlock = checkWorkspaceWriteStatus(authority);
  if (statusBlock) return statusBlock;

  const limits = getEffectiveWorkspaceLimits(authority);
  if (siblings.length >= limits.maxWorkspaces) {
    const scopeLabel = limits.isTrial
      ? 'la prueba gratuita (base Starter)'
      : `tu plan ${SAAS_PLANS[limits.effectivePlan].name}`;
    return {
      allowed: false,
      status: 403,
      code: 'QUOTA_EXCEEDED',
      resource: 'workspaces',
      current: siblings.length,
      limit: limits.maxWorkspaces,
      incoming: 1,
      subscriptionStatus: authority.subscriptionStatus,
      error: `Límite de workspaces alcanzado para ${scopeLabel} (${siblings.length}/${limits.maxWorkspaces}). Mejora tu plan en Facturación para sumar más espacios de trabajo.`,
    };
  }

  const sharedCredits = Math.min(
    ...siblings.map((w) => getEffectiveWorkspaceLimits(w).credits),
    limits.credits
  );

  return {
    allowed: true,
    workspace: authority,
    limits,
    inheritedPlan: normalizePlan(authority.plan),
    inheritedStatus: authority.subscriptionStatus || 'active',
    inheritedBillingProvider: authority.billingProvider || 'sandbox',
    inheritedTrialEndsAt: authority.trialEndsAt,
    sharedCredits,
  };
}

function getFallbackTeamMembers(): TeamMember[] {
  const g = globalThis as unknown as { __misenderTeamStore?: TeamMember[] };
  return Array.isArray(g.__misenderTeamStore) ? g.__misenderTeamStore : [];
}

async function listTeamMembers(): Promise<TeamMember[]> {
  if (shouldUseSupabase()) {
    try {
      const table = supabase.from('user_profiles') as unknown as {
        select?: (cols: string) => {
          order?: (col: string, opts: { ascending: boolean }) => Promise<{ data?: Record<string, unknown>[] | null; error?: unknown }>;
        } & Promise<{ data?: Record<string, unknown>[] | null; error?: unknown }>;
      };
      if (typeof table?.select === 'function') {
        const query = table.select('*');
        const res =
          typeof query?.order === 'function'
            ? await query.order('created_at', { ascending: true })
            : await query;
        if (!res?.error && Array.isArray(res?.data)) {
          return res.data.map((row) => {
            const roleId = normalizeRole(
              typeof (row.role_id ?? row.roleId) === 'string'
                ? String(row.role_id ?? row.roleId)
                : undefined
            );
            const workspaceId = String(row.workspace_id ?? row.workspaceId ?? 'ws-founder');
            const rawAllowed = row.allowed_workspace_ids ?? row.allowedWorkspaceIds;
            const allowedWorkspaceIds = Array.isArray(rawAllowed)
              ? rawAllowed.map(String)
              : [workspaceId];
            return {
              id: String(row.id),
              workspaceId,
              allowedWorkspaceIds,
              agencyId:
                typeof (row.agency_id ?? row.agencyId) === 'string'
                  ? String(row.agency_id ?? row.agencyId)
                  : undefined,
              fullName: String(row.full_name ?? row.fullName ?? 'Usuario'),
              email: String(row.email ?? '').toLowerCase(),
              roleId,
            };
          });
        }
      }
    } catch {
      // Fall back to in-memory store
    }
  }
  return getFallbackTeamMembers();
}

export async function checkTeamSeatQuota(
  workspaceId: string | undefined,
  incomingEmail: string,
  callerRole?: string,
  roleId: UserRole = 'campaign_manager',
  targetWorkspaceIds?: string[]
): Promise<QuotaCheckResult> {
  if (callerRole === 'super_admin' || !workspaceId) {
    return { allowed: true };
  }

  const ws = await resolveWorkspaceById(workspaceId);
  if (!ws) {
    if (process.env.NODE_ENV === 'production') return { allowed: false, status: 403, code: 'SUBSCRIPTION_INACTIVE', error: 'Unknown workspace' };
    return { allowed: true };
  }

  const siblings = await resolveAccountWorkspaces(ws);
  const authority = selectAuthoritativeWorkspace(siblings);
  const statusBlock = checkWorkspaceWriteStatus(authority);
  if (statusBlock) return statusBlock;

  const limits = getEffectiveWorkspaceLimits(authority);
  const allMembers = (await listTeamMembers()).filter(
    (m) => m.id !== 'admin-default' && m.roleId !== 'super_admin'
  );
  const normalizedIncoming = incomingEmail.trim().toLowerCase();

  if (roleId === 'viewer') {
    if (!limits.features.clientPortal) {
      const requiredPlan = getRequiredPlanForFeature('clientPortal');
      const requiredPlanName = SAAS_PLANS[requiredPlan].name;
      const currentLabel = limits.isTrial
        ? 'la prueba gratuita'
        : `tu plan ${SAAS_PLANS[limits.effectivePlan].name}`;
      return {
        allowed: false,
        status: 403,
        code: 'FEATURE_NOT_IN_PLAN',
        feature: 'clientPortal',
        requiredPlan,
        subscriptionStatus: authority.subscriptionStatus,
        error: `${FEATURE_LABELS_ES.clientPortal} no está incluido en ${currentLabel}. Activa el plan ${requiredPlanName} en Facturación para habilitarlo.`,
      };
    }

    const maxViewers = limits.maxClientViewersPerWorkspace;
    if (maxViewers >= 999) {
      return { allowed: true, workspace: authority, limits };
    }

    const workspacesToCheck = Array.from(
      new Set((targetWorkspaceIds && targetWorkspaceIds.length > 0 ? targetWorkspaceIds : [workspaceId]).filter(Boolean))
    );
    for (const targetWsId of workspacesToCheck) {
      const targetViewers = allMembers.filter(
        (m) =>
          m.roleId === 'viewer' &&
          (m.workspaceId === targetWsId || Boolean(m.allowedWorkspaceIds?.includes(targetWsId)))
      );
      if (
        normalizedIncoming &&
        targetViewers.some((m) => (m.email || '').trim().toLowerCase() === normalizedIncoming)
      ) {
        continue;
      }
      if (targetViewers.length >= maxViewers) {
        const scopeLabel = `tu plan ${SAAS_PLANS[limits.effectivePlan].name}`;
        return {
          allowed: false,
          status: 403,
          code: 'QUOTA_EXCEEDED',
          resource: 'seats',
          current: targetViewers.length,
          limit: maxViewers,
          incoming: 1,
          subscriptionStatus: authority.subscriptionStatus,
          error: `Límite de lectores de portal por espacio alcanzado para ${scopeLabel} (${targetViewers.length}/${maxViewers}). Mejora a Agency para invitar clientes ilimitados.`,
        };
      }
    }

    return { allowed: true, workspace: authority, limits };
  }

  if (limits.maxSeats >= 999) {
    return { allowed: true, workspace: authority, limits };
  }

  const siblingIdSet = new Set(siblings.map((w) => w.id));
  const accountOperationalMembers = allMembers.filter(
    (m) =>
      m.roleId !== 'viewer' &&
      (siblingIdSet.has(m.workspaceId) ||
        Boolean(m.allowedWorkspaceIds?.some((id) => siblingIdSet.has(id))) ||
        Boolean(authority.agencyId && m.agencyId === authority.agencyId))
  );

  const uniqueOperational = new Map<string, TeamMember>();
  for (const m of accountOperationalMembers) {
    const key = (m.email || '').trim().toLowerCase() || m.id;
    if (!uniqueOperational.has(key)) {
      uniqueOperational.set(key, m);
    }
  }

  if (normalizedIncoming && uniqueOperational.has(normalizedIncoming)) {
    return { allowed: true, workspace: authority, limits };
  }

  if (uniqueOperational.size >= limits.maxSeats) {
    const scopeLabel = limits.isTrial
      ? 'la prueba gratuita'
      : `tu plan ${SAAS_PLANS[limits.effectivePlan].name}`;
    return {
      allowed: false,
      status: 403,
      code: 'QUOTA_EXCEEDED',
      resource: 'seats',
      current: uniqueOperational.size,
      limit: limits.maxSeats,
      incoming: 1,
      subscriptionStatus: authority.subscriptionStatus,
      error: `Límite de usuarios operativos alcanzado para ${scopeLabel} (${uniqueOperational.size}/${limits.maxSeats}). Mejora tu plan en Facturación para invitar más miembros.`,
    };
  }

  return { allowed: true, workspace: authority, limits };
}
