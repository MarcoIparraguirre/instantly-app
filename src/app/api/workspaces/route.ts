import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { supabase } from '@/core/supabase/client';
import { Workspace, SAAS_PLANS, TRIAL_QUOTA_CAPS, normalizePlan, SubscriptionStatus } from '@/types';
import { checkWorkspaceCreationQuota } from '@/core/services/WorkspaceQuotaService';
import {
  CallerIdentity,
  NO_STORE_HEADERS,
  isSessionAuthEnforced,
  readSessionCookieFromRequest,
  resolveCallerIdentity,
} from '@/core/security/session';
import { validateServerSession } from '@/core/security/sessionStore';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

interface QueryResult<T = Record<string, unknown>[]> {
  data?: T | null;
  error?: { message?: string } | null;
}

interface WorkspaceTableLike {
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

function getDefaultTrialEndsAt(): string {
  return new Date(Date.now() + SEVEN_DAYS_MS).toISOString();
}

function getFallbackStore(): Workspace[] {
  if (process.env.NODE_ENV === 'production') return [];
  const g = globalThis as unknown as { __misenderWorkspacesStore?: Workspace[] };
  if (!Array.isArray(g.__misenderWorkspacesStore)) {
    g.__misenderWorkspacesStore = [];
  }
  return g.__misenderWorkspacesStore;
}

function setFallbackStore(next: Workspace[]): void {
  if (process.env.NODE_ENV === 'production') return;
  const g = globalThis as unknown as { __misenderWorkspacesStore?: Workspace[] };
  g.__misenderWorkspacesStore = next;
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
  return hasFrom && clientUrl !== 'https://placeholder.supabase.co';
}

function mapDbRowToWorkspace(row: Record<string, unknown>): Workspace {
  const plan = normalizePlan(typeof row.plan === 'string' ? row.plan : undefined);
  const planDefaults = SAAS_PLANS[plan];
  const subStatus = (row.subscription_status || row.subscriptionStatus || 'trialing') as SubscriptionStatus;
  const rawAgencyId = row.agency_id ?? row.agencyId;

  return {
    id: String(row.id),
    name: String(row.name || 'Workspace'),
    clientName: String(row.client_name ?? row.clientName ?? 'Internal'),
    credits: Number(row.credits ?? planDefaults.credits),
    agencyId: typeof rawAgencyId === 'string' && rawAgencyId.trim() ? rawAgencyId.trim() : undefined,
    ownerId: typeof (row.owner_id ?? row.ownerId) === 'string' ? String(row.owner_id ?? row.ownerId) : undefined,
    ownerEmail: typeof (row.owner_email ?? row.ownerEmail) === 'string' ? String(row.owner_email ?? row.ownerEmail) : undefined,
    plan,
    subscriptionStatus: subStatus,
    trialEndsAt: String(row.trial_ends_at || row.trialEndsAt || getDefaultTrialEndsAt()),
    maxAccounts: Number(row.max_accounts ?? row.maxAccounts ?? planDefaults.maxAccounts),
    maxLeads: Number(row.max_leads ?? row.maxLeads ?? planDefaults.maxLeads),
    billingProvider: String(row.billing_provider ?? row.billingProvider ?? 'sandbox'),
    billingSubscriptionId:
      typeof (row.billing_subscription_id ?? row.billingSubscriptionId) === 'string'
        ? String(row.billing_subscription_id ?? row.billingSubscriptionId)
        : undefined,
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
    billingCustomerId:
      typeof (row.billing_customer_id ?? row.billingCustomerId) === 'string'
        ? String(row.billing_customer_id ?? row.billingCustomerId)
        : undefined,
    createdAt: typeof (row.created_at ?? row.createdAt) === 'string' ? String(row.created_at ?? row.createdAt) : undefined,
    updatedAt: typeof (row.updated_at ?? row.updatedAt) === 'string' ? String(row.updated_at ?? row.updatedAt) : undefined,
  };
}

function mapWorkspaceToDbRow(ws: Workspace): Record<string, unknown> {
  const plan = normalizePlan(ws.plan);
  const planDefaults = SAAS_PLANS[plan];
  const row: Record<string, unknown> = {
    id: ws.id,
    name: ws.name,
    client_name: ws.clientName || 'Internal',
    credits: Number.isFinite(Number(ws.credits)) ? Number(ws.credits) : planDefaults.credits,
    owner_id: ws.ownerId || null,
    owner_email: ws.ownerEmail || null,
    plan,
    subscription_status: ws.subscriptionStatus || 'trialing',
    trial_ends_at: ws.trialEndsAt || getDefaultTrialEndsAt(),
    max_accounts: Number.isFinite(Number(ws.maxAccounts)) ? Number(ws.maxAccounts) : planDefaults.maxAccounts,
    max_leads: Number.isFinite(Number(ws.maxLeads)) ? Number(ws.maxLeads) : planDefaults.maxLeads,
    billing_provider: ws.billingProvider || 'sandbox',
    billing_subscription_id: ws.billingSubscriptionId || null,
    updated_at: new Date().toISOString(),
  };
  if (ws.agencyId !== undefined) {
    row.agency_id = ws.agencyId || null;
  }
  if (ws.billingCycle) {
    row.billing_cycle = ws.billingCycle;
  }
  if (ws.currentPeriodEnd) {
    row.current_period_end = ws.currentPeriodEnd;
  }
  if (ws.billingCustomerId) {
    row.billing_customer_id = ws.billingCustomerId;
  }
  return row;
}

async function upsertWorkspaceToSupabase(ws: Workspace): Promise<{ error?: { message?: string } | null }> {
  let dbRow = mapWorkspaceToDbRow(ws);
  let res = await supabase.from('workspaces').upsert(dbRow, { onConflict: 'id' });
  const msg = (res.error?.message || '').toLowerCase();
  if (
    res.error &&
    (msg.includes('agency_id') ||
      msg.includes('billing_cycle') ||
      msg.includes('current_period_end') ||
      msg.includes('billing_customer_id'))
  ) {
    const legacyRow = { ...dbRow };
    if (msg.includes('agency_id')) delete legacyRow.agency_id;
    delete legacyRow.billing_cycle;
    delete legacyRow.current_period_end;
    delete legacyRow.billing_customer_id;
    dbRow = legacyRow;
    res = await supabase.from('workspaces').upsert(dbRow, { onConflict: 'id' });
  }
  return { error: res.error };
}

async function fetchWorkspacesFromDb(): Promise<{ rows: Workspace[]; error: { message?: string } | null }> {
  const table = supabase.from('workspaces') as unknown as WorkspaceTableLike;
  const query = table.select('*');
  const res =
    typeof query?.order === 'function'
      ? await query.order('created_at', { ascending: true })
      : await query;

  if (res?.error) {
    return { rows: [], error: res.error };
  }

  const rows = Array.isArray(res?.data) ? res.data.map(mapDbRowToWorkspace) : [];
  return { rows, error: null };
}

function filterWorkspaces(list: Workspace[], ownerId: string | null, agencyId: string | null): Workspace[] {
  let result = list;
  if (agencyId) {
    result = result.filter((w) => w.agencyId === agencyId);
  }
  if (ownerId) {
    result = result.filter((w) => w.ownerId === ownerId);
  }
  return result;
}

function hasInvalidSessionCookie(req: NextRequest, caller: CallerIdentity | null): boolean {
  return Boolean(readSessionCookieFromRequest(req) && !caller);
}

function isWorkspaceOwnedOrAllowed(ws: Workspace, caller: CallerIdentity): boolean {
  if (caller.role === 'super_admin') return true;
  if (caller.allowedWorkspaceIds.includes(ws.id)) return true;
  if (caller.userId && ws.ownerId && ws.ownerId === caller.userId) return true;
  if (caller.role === 'admin' && caller.agencyId && ws.agencyId && ws.agencyId === caller.agencyId) {
    return true;
  }
  return false;
}

function scopeWorkspacesForCaller(list: Workspace[], caller: CallerIdentity | null): Workspace[] {
  if (!caller || caller.role === 'super_admin') {
    return list;
  }
  if (!caller.hasWorkspaceScope && !isSessionAuthEnforced()) {
    return list;
  }
  return list.filter((ws) => isWorkspaceOwnedOrAllowed(ws, caller));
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
    const ownerId = searchParams.get('ownerId');
    const agencyId = searchParams.get('agencyId');

    const respond = (list: Workspace[]) => {
      const scoped = scopeWorkspacesForCaller(list, caller);
      return NextResponse.json(filterWorkspaces(scoped, ownerId, agencyId), {
        headers: NO_STORE_HEADERS,
      });
    };

    if (!shouldUseSupabase()) {
      return respond(getFallbackStore());
    }

    const { rows, error } = await fetchWorkspacesFromDb();
    if (error) {
      if (process.env.NODE_ENV === 'production') throw error;
      console.warn('GET /api/workspaces Supabase error, using fallback:', error.message || error);
      return respond(getFallbackStore());
    }

    return respond(rows);
  } catch (err: unknown) {
    if (process.env.NODE_ENV === 'production') return NextResponse.json({ error: 'Database unavailable' }, { status: 503, headers: NO_STORE_HEADERS });
    console.warn('GET /api/workspaces unexpected error, using fallback:', getErrorMessage(err));
    const caller = resolveCallerIdentity(req);
    if (!caller && isSessionAuthEnforced()) {
      return NextResponse.json(
        { error: 'Unauthorized: Authentication required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(scopeWorkspacesForCaller(getFallbackStore(), caller), {
      headers: NO_STORE_HEADERS,
    });
  }
}

export async function POST(req: NextRequest) {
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
    if (caller && caller.role !== 'super_admin' && caller.role !== 'admin') {
      return NextResponse.json(
        { error: 'Forbidden: Only Admin or Super Admin can create workspaces', code: 'FORBIDDEN_ROLE' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const body = (await req.json()) as Partial<Workspace>;

    if (typeof body?.name === 'string' && body.name.trim() === '') {
      return NextResponse.json(
        { error: 'Workspace name cannot be empty' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!body || (!body.name && !body.clientName)) {
      return NextResponse.json(
        { error: 'Workspace name is required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const callerRole = caller?.role || '';
    const isSuperAdmin = callerRole === 'super_admin';

    const effectiveOwnerId =
      !isSuperAdmin && caller?.userId ? caller.userId : body.ownerId || undefined;
    const effectiveOwnerEmail =
      !isSuperAdmin && caller?.email ? caller.email : body.ownerEmail || undefined;
    const requestedAgencyId =
      typeof body.agencyId === 'string' && body.agencyId.trim() ? body.agencyId.trim() : undefined;
    const agencyId = (isSuperAdmin ? requestedAgencyId : caller?.agencyId) || `ag-${uuidv4()}`;

    const quota = await checkWorkspaceCreationQuota({
      agencyId,
      ownerId: effectiveOwnerId,
      ownerEmail: effectiveOwnerEmail,
      callerRole,
    });
    if (!quota.allowed) {
      return NextResponse.json(quota, { status: quota.status, headers: NO_STORE_HEADERS });
    }

    const nowIso = new Date().toISOString();

    let plan = normalizePlan(body.plan);
    let planConfig = SAAS_PLANS[plan];
    let subscriptionStatus = (body.subscriptionStatus || 'trialing') as SubscriptionStatus;
    let trialEndsAt = (isSuperAdmin && body.trialEndsAt) || getDefaultTrialEndsAt();
    let credits = Number.isFinite(Number(body.credits)) ? Number(body.credits) : planConfig.credits;
    let maxAccounts = Number.isFinite(Number(body.maxAccounts))
      ? Number(body.maxAccounts)
      : planConfig.maxAccounts;
    let maxLeads = Number.isFinite(Number(body.maxLeads))
      ? Number(body.maxLeads)
      : planConfig.maxLeads;
    let billingProvider = (isSuperAdmin && body.billingProvider) || 'sandbox';

    if (!isSuperAdmin) {
      if (quota.workspace) {
        plan = normalizePlan(quota.inheritedPlan || quota.workspace.plan);
        planConfig = SAAS_PLANS[plan];
        subscriptionStatus = quota.inheritedStatus || quota.workspace.subscriptionStatus || 'active';
        trialEndsAt = quota.inheritedTrialEndsAt || trialEndsAt;
        billingProvider = quota.inheritedBillingProvider || quota.workspace.billingProvider || 'sandbox';
        credits = planConfig.credits;
        maxAccounts = planConfig.maxAccounts;
        maxLeads = planConfig.maxLeads;
      } else {
        plan = 'starter';
        planConfig = SAAS_PLANS.starter;
        subscriptionStatus = 'trialing';
        credits = TRIAL_QUOTA_CAPS.credits;
        maxAccounts = planConfig.maxAccounts;
        maxLeads = planConfig.maxLeads;
      }
    }

    const newWorkspace: Workspace = {
      id: (isSuperAdmin && body.id) ? body.id : `ws-${uuidv4()}`,
      name: (body.name || body.clientName || 'Nuevo Workspace').trim(),
      clientName: (body.clientName || 'Internal').trim(),
      credits,
      agencyId,
      ownerId: effectiveOwnerId,
      ownerEmail: effectiveOwnerEmail,
      plan,
      subscriptionStatus,
      trialEndsAt,
      maxAccounts,
      maxLeads,
      billingProvider,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const store = getFallbackStore();
    setFallbackStore([...store.filter((w) => w.id !== newWorkspace.id), newWorkspace]);

    if (!shouldUseSupabase()) {
      return NextResponse.json(newWorkspace, { status: 201, headers: NO_STORE_HEADERS });
    }

    const { error } = await upsertWorkspaceToSupabase(newWorkspace);
    if (error) {
      setFallbackStore(store);
      throw new Error('Workspace could not be persisted');
    }

    return NextResponse.json(newWorkspace, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err) || 'Failed to create workspace' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(req: NextRequest) {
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

    const body = (await req.json()) as Partial<Workspace> & { workspaceId?: string };
    const id = body?.id || body?.workspaceId;

    if (!id || typeof id !== 'string') {
      return NextResponse.json(
        { error: 'Workspace id is required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const effectiveRole = caller?.role || '';
    if (effectiveRole !== 'super_admin') {
      const privilegedFields = [
        'plan',
        'subscriptionStatus',
        'trialEndsAt',
        'maxAccounts',
        'maxLeads',
        'credits',
        'billingProvider',
        'billingSubscriptionId',
        'billingCycle',
        'currentPeriodEnd',
        'billingCustomerId',
        'ownerId',
        'ownerEmail',
      ] as const;
      const attemptedPrivileged = privilegedFields.some(
        (key) => (body as Record<string, unknown>)[key] !== undefined
      );
      if (attemptedPrivileged) {
        return NextResponse.json(
          {
            error:
              'Forbidden: Only super_admin can modify workspace plan, credits, or subscription entitlements',
            code: 'FORBIDDEN_BILLING_MUTATION',
          },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    if (!caller) {
      return NextResponse.json(
        { error: 'Unauthorized: Authenticated Admin or Super Admin session required', code: 'UNAUTHORIZED' },
        { status: 401, headers: NO_STORE_HEADERS }
      );
    }

    if (caller.role !== 'super_admin' && caller.role !== 'admin') {
      return NextResponse.json(
        { error: 'Forbidden: Only Admin or Super Admin can update workspaces', code: 'FORBIDDEN_ROLE' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const store = getFallbackStore();
    let existing: Workspace | undefined;

    if (shouldUseSupabase()) {
      const { rows } = await fetchWorkspacesFromDb();
      existing = rows.find((w) => w.id === id);
    }

    if (!existing) {
      existing = store.find((w) => w.id === id);
    }

    if (caller.role !== 'super_admin') {
      if (!existing) {
        return NextResponse.json(
          { error: 'Workspace not found' },
          { status: 404, headers: NO_STORE_HEADERS }
        );
      }
      if (
        (caller.hasWorkspaceScope || isSessionAuthEnforced()) &&
        !isWorkspaceOwnedOrAllowed(existing, caller)
      ) {
        return NextResponse.json(
          { error: 'Forbidden: Workspace access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
      if (body.agencyId !== undefined && body.agencyId !== existing.agencyId) {
        return NextResponse.json(
          { error: 'Forbidden: Cannot reassign workspace agency', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    const base: Workspace = existing || {
      id,
      name: body.name || 'Workspace',
      clientName: body.clientName || 'Internal',
      credits: SAAS_PLANS.growth.credits,
      plan: 'growth',
      subscriptionStatus: 'trialing',
      trialEndsAt: getDefaultTrialEndsAt(),
      maxAccounts: SAAS_PLANS.growth.maxAccounts,
      maxLeads: SAAS_PLANS.growth.maxLeads,
      billingProvider: 'sandbox',
    };

    const nextPlan = body.plan ? normalizePlan(body.plan) : normalizePlan(base.plan);
    const planChanged = Boolean(body.plan && body.plan !== base.plan);
    const planDefaults = SAAS_PLANS[nextPlan];

    const updatedWorkspace: Workspace = {
      ...base,
      name: body.name !== undefined ? String(body.name).trim() || base.name : base.name,
      clientName: body.clientName !== undefined ? String(body.clientName).trim() || base.clientName : base.clientName,
      agencyId: body.agencyId !== undefined ? body.agencyId : base.agencyId,
      plan: nextPlan,
      subscriptionStatus: (body.subscriptionStatus ?? base.subscriptionStatus ?? 'trialing') as SubscriptionStatus,
      trialEndsAt: body.trialEndsAt ?? base.trialEndsAt,
      maxAccounts:
        body.maxAccounts !== undefined
          ? Number(body.maxAccounts)
          : planChanged
            ? planDefaults.maxAccounts
            : (base.maxAccounts ?? planDefaults.maxAccounts),
      maxLeads:
        body.maxLeads !== undefined
          ? Number(body.maxLeads)
          : planChanged
            ? planDefaults.maxLeads
            : (base.maxLeads ?? planDefaults.maxLeads),
      credits:
        body.credits !== undefined
          ? Number(body.credits)
          : planChanged
            ? planDefaults.credits
            : base.credits,
      ownerId: body.ownerId !== undefined ? body.ownerId : base.ownerId,
      ownerEmail: body.ownerEmail !== undefined ? body.ownerEmail : base.ownerEmail,
      billingProvider: body.billingProvider !== undefined ? body.billingProvider : base.billingProvider,
      billingSubscriptionId:
        body.billingSubscriptionId !== undefined ? body.billingSubscriptionId : base.billingSubscriptionId,
      billingCycle: body.billingCycle !== undefined ? body.billingCycle : base.billingCycle,
      currentPeriodEnd: body.currentPeriodEnd !== undefined ? body.currentPeriodEnd : base.currentPeriodEnd,
      billingCustomerId: body.billingCustomerId !== undefined ? body.billingCustomerId : base.billingCustomerId,
      updatedAt: new Date().toISOString(),
    };

    const nextStore = store.some((w) => w.id === id)
      ? store.map((w) => (w.id === id ? updatedWorkspace : w))
      : [...store, updatedWorkspace];
    setFallbackStore(nextStore);

    if (shouldUseSupabase()) {
      const { error } = await upsertWorkspaceToSupabase(updatedWorkspace);
      if (error) {
        if (process.env.NODE_ENV === 'production') throw error;
        console.warn('PUT /api/workspaces Supabase error:', error.message);
      }
    }

    return NextResponse.json(updatedWorkspace, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err) || 'Failed to update workspace' },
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
        { error: 'Forbidden: Only Admin or Super Admin can delete workspaces', code: 'FORBIDDEN_ROLE' },
        { status: 403, headers: NO_STORE_HEADERS }
      );
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'Workspace id is required' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (caller.role !== 'super_admin') {
      const store = getFallbackStore();
      let existing: Workspace | undefined;
      if (shouldUseSupabase()) {
        const { rows } = await fetchWorkspacesFromDb();
        existing = rows.find((w) => w.id === id);
      }
      if (!existing) {
        existing = store.find((w) => w.id === id);
      }

      if (existing) {
        if (
          (caller.hasWorkspaceScope || isSessionAuthEnforced()) &&
          !isWorkspaceOwnedOrAllowed(existing, caller)
        ) {
          return NextResponse.json(
            { error: 'Forbidden: Workspace access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
            { status: 403, headers: NO_STORE_HEADERS }
          );
        }
      } else if (
        (caller.hasWorkspaceScope || isSessionAuthEnforced()) &&
        !caller.allowedWorkspaceIds.includes(id)
      ) {
        return NextResponse.json(
          { error: 'Forbidden: Workspace access denied', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403, headers: NO_STORE_HEADERS }
        );
      }
    }

    const store = getFallbackStore();
    setFallbackStore(store.filter((w) => w.id !== id));

    if (shouldUseSupabase()) {
      const { error } = await supabase.from('workspaces').delete().eq('id', id);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500, headers: NO_STORE_HEADERS });
      }
    }

    return NextResponse.json({ success: true, id }, { headers: NO_STORE_HEADERS });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err) || 'Failed to delete workspace' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
