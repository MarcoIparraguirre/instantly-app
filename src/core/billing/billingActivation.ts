import { supabase } from '@/core/supabase/client';
import { getUsdToArsRate } from '@/core/billing/exchangeRate';
import { getResolvedMercadoPagoConfig } from '@/core/billing/paymentGatewayConfig';
import { recordAuditLog } from '@/core/security/auditLog';
import {
  BillingCycle,
  SAAS_PLANS,
  SubscriptionStatus,
  Workspace,
  WorkspacePlan,
  normalizePlan,
} from '@/types';

export interface WorkspaceRow {
  id: string;
  name?: string;
  client_name?: string;
  agency_id?: string | null;
  credits?: number;
  owner_id?: string | null;
  owner_email?: string | null;
  plan?: string | null;
  subscription_status?: string | null;
  trial_ends_at?: string | null;
  max_accounts?: number | null;
  max_leads?: number | null;
  billing_provider?: string | null;
  billing_subscription_id?: string | null;
  billing_cycle?: string | null;
  current_period_end?: string | null;
  billing_customer_id?: string | null;
}

interface QueryResult<T = Record<string, unknown>[]> {
  data?: T | null;
  error?: { message?: string } | null;
}

interface WorkspaceTableLike {
  select?: (cols: string) => Promise<QueryResult<WorkspaceRow[]>>;
  update?: (row: Record<string, unknown>) => {
    eq: (col: string, val: string) => Promise<QueryResult<unknown>>;
  };
  upsert?: (
    row: Record<string, unknown>,
    opts?: { onConflict?: string }
  ) => Promise<QueryResult<unknown>>;
}

interface BillingEventsQueryLike extends PromiseLike<QueryResult<Array<Record<string, unknown>>>> {
  eq?: (col: string, val: string) => BillingEventsQueryLike;
  maybeSingle?: () => Promise<QueryResult<Record<string, unknown> | null>>;
}

interface BillingEventsTableLike {
  select?: (cols: string) => BillingEventsQueryLike;
  insert?: (row: Record<string, unknown>) => Promise<QueryResult<unknown>>;
  upsert?: (
    row: Record<string, unknown>,
    opts?: { onConflict?: string }
  ) => Promise<QueryResult<unknown>>;
}

export interface BillingEventRecord {
  id: string;
  provider: string;
  eventType: string;
  workspaceId?: string;
  plan?: string;
  status?: string;
  amount?: number;
  currency?: string;
  payload?: Record<string, unknown>;
}

export interface MercadoPagoResourceData {
  id?: string | number;
  external_reference?: string;
  status?: string;
  status_detail?: string;
  transaction_amount?: number;
  currency_id?: string;
  live_mode?: boolean;
  metadata?: Record<string, unknown>;
  auto_recurring?: {
    transaction_amount?: number;
    currency_id?: string;
    frequency?: number;
  };
}

export interface MercadoPagoFetchResult {
  ok: boolean;
  statusCode: number;
  data?: MercadoPagoResourceData;
  error?: string;
}

export interface MercadoPagoApplyResult {
  received: boolean;
  handled: boolean;
  duplicate?: boolean;
  status?: string;
  eventType?: string;
  workspaceId?: string;
  workspace?: Workspace;
  error?: string;
  statusCode?: number;
}

const OPTIONAL_BILLING_COLUMNS = [
  'billing_cycle',
  'current_period_end',
  'billing_customer_id',
] as const;

export function getBillingErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

export function shouldUseBillingSupabase(): boolean {
  const hasEnv = Boolean(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
  if (hasEnv) return true;

  const clientUrl = (supabase as unknown as { supabaseUrl?: string })?.supabaseUrl;
  const hasFrom = typeof (supabase as unknown as { from?: unknown })?.from === 'function';
  return Boolean(hasFrom && clientUrl && clientUrl !== 'https://placeholder.supabase.co');
}

export function getFallbackWorkspacesStore(): Workspace[] {
  const g = globalThis as unknown as { __misenderWorkspacesStore?: Workspace[] };
  if (!Array.isArray(g.__misenderWorkspacesStore)) {
    g.__misenderWorkspacesStore = [];
  }
  return g.__misenderWorkspacesStore;
}

export function setFallbackWorkspacesStore(next: Workspace[]): void {
  const g = globalThis as unknown as { __misenderWorkspacesStore?: Workspace[] };
  g.__misenderWorkspacesStore = next;
}

function getProcessedEventsSet(): Set<string> {
  const g = globalThis as unknown as {
    __sendipidesProcessedBillingEvents?: Set<string>;
  };
  if (!(g.__sendipidesProcessedBillingEvents instanceof Set)) {
    g.__sendipidesProcessedBillingEvents = new Set<string>();
  }
  return g.__sendipidesProcessedBillingEvents;
}

export function parseExternalReference(externalRef?: string): {
  workspaceId?: string;
  planId?: string;
  billingCycle?: BillingCycle;
} {
  if (!externalRef || typeof externalRef !== 'string') return {};
  const [wsId, planId, rawCycle] = externalRef.split(':');
  const cleanCycle = rawCycle?.trim();
  const billingCycle: BillingCycle | undefined =
    cleanCycle === 'annual' ? 'annual' : cleanCycle === 'monthly' ? 'monthly' : undefined;
  return {
    workspaceId: wsId?.trim() || undefined,
    planId: planId?.trim() || undefined,
    billingCycle,
  };
}

export function computePeriodEndIso(
  billingCycle: BillingCycle = 'monthly',
  fromDate: Date = new Date()
): string {
  const days = billingCycle === 'annual' ? 365 : 31;
  return new Date(fromDate.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

export async function isEventAlreadyProcessed(eventKey: string): Promise<boolean> {
  if (!eventKey) return false;
  const memSet = getProcessedEventsSet();
  if (memSet.has(eventKey)) {
    return true;
  }

  if (shouldUseBillingSupabase()) {
    try {
      const table = supabase.from('billing_events') as unknown as BillingEventsTableLike;
      if (typeof table?.select === 'function') {
        const query = table.select('id');
        if (typeof query?.eq === 'function') {
          const eqQuery = query.eq('id', eventKey);
          const res =
            typeof eqQuery?.maybeSingle === 'function'
              ? await eqQuery.maybeSingle()
              : await eqQuery;
          if (!res?.error && res?.data) {
            const exists = Array.isArray(res.data) ? res.data.length > 0 : Boolean(res.data);
            if (exists) {
              memSet.add(eventKey);
              return true;
            }
          }
        }
      }
    } catch {
      // Ignore cleanly if billing_events table does not exist yet
    }
  }

  return false;
}

export async function markEventProcessed(record: BillingEventRecord): Promise<void> {
  if (!record.id) return;
  getProcessedEventsSet().add(record.id);

  if (shouldUseBillingSupabase()) {
    try {
      const table = supabase.from('billing_events') as unknown as BillingEventsTableLike;
      const row: Record<string, unknown> = {
        id: record.id,
        provider: record.provider,
        event_type: record.eventType,
        workspace_id: record.workspaceId || null,
        plan: record.plan || null,
        status: record.status || null,
        amount: typeof record.amount === 'number' && Number.isFinite(record.amount) ? record.amount : null,
        currency: record.currency || null,
        payload: record.payload || {},
        processed_at: new Date().toISOString(),
      };
      if (typeof table?.upsert === 'function') {
        await table.upsert(row, { onConflict: 'id' });
      } else if (typeof table?.insert === 'function') {
        await table.insert(row);
      }
    } catch {
      // Non-blocking if billing_events migration hasn't been applied yet
    }
  }
}

export async function resolveWorkspaceContext(workspaceId: string): Promise<{
  store: Workspace[];
  existing: Workspace;
  foundInSupabase: boolean;
  foundInStore: boolean;
  allDbRows: WorkspaceRow[];
}> {
  if (process.env.NODE_ENV === 'production') {
    const { resolveWorkspaceById } = await import('@/core/services/WorkspaceQuotaService');
    const existing = await resolveWorkspaceById(workspaceId);
    if (!existing) throw new Error('Billing workspace not found');
    return { existing, store: [], foundInStore: false, foundInSupabase: true, allDbRows: [] };
  }
  const store = getFallbackWorkspacesStore();
  let existing: Workspace | undefined = store.find((w) => w.id === workspaceId);
  const foundInStore = Boolean(existing);
  let foundInSupabase = false;
  let allDbRows: WorkspaceRow[] = [];

  if (shouldUseBillingSupabase()) {
    try {
      const table = supabase.from('workspaces') as unknown as WorkspaceTableLike;
      if (typeof table?.select === 'function') {
        const selectRes = await table.select('*');
        if (Array.isArray(selectRes?.data)) {
          allDbRows = selectRes.data;
          const found = selectRes.data.find((r) => r.id === workspaceId);
          if (found) {
            foundInSupabase = true;
            existing = {
              id: found.id,
              name: found.name || 'Espacio Principal',
              clientName: found.client_name || 'Internal',
              agencyId: found.agency_id ?? undefined,
              credits: Number(found.credits ?? SAAS_PLANS.starter.credits),
              ownerId: found.owner_id ?? undefined,
              ownerEmail: found.owner_email ?? undefined,
              plan: normalizePlan(found.plan),
              subscriptionStatus: (found.subscription_status || 'trialing') as SubscriptionStatus,
              trialEndsAt: found.trial_ends_at ?? undefined,
              maxAccounts: found.max_accounts ?? SAAS_PLANS.starter.maxAccounts,
              maxLeads: found.max_leads ?? SAAS_PLANS.starter.maxLeads,
              billingProvider: found.billing_provider ?? undefined,
              billingSubscriptionId: found.billing_subscription_id ?? undefined,
              billingCycle:
                found.billing_cycle === 'annual'
                  ? 'annual'
                  : found.billing_cycle === 'monthly'
                    ? 'monthly'
                    : undefined,
              currentPeriodEnd: found.current_period_end ?? undefined,
              billingCustomerId: found.billing_customer_id ?? undefined,
            };
          }
        }
      }
    } catch {
      // Ignore read error and fall back gracefully
    }
  }

  const base: Workspace = existing || {
    id: workspaceId,
    name: workspaceId === 'ws-primary' ? 'Espacio Principal' : 'Workspace',
    clientName: workspaceId === 'ws-primary' ? 'Vectra Systems' : 'Internal',
    credits: SAAS_PLANS.starter.credits,
    plan: 'starter',
    subscriptionStatus: 'trialing',
    maxAccounts: SAAS_PLANS.starter.maxAccounts,
    maxLeads: SAAS_PLANS.starter.maxLeads,
    billingProvider: 'sandbox',
  };

  return { store, existing: base, foundInSupabase, foundInStore, allDbRows };
}

function isMissingOptionalBillingColumnError(errorMessage?: string | null): boolean {
  if (!errorMessage) return false;
  const lower = errorMessage.toLowerCase();
  return OPTIONAL_BILLING_COLUMNS.some((col) => lower.includes(col));
}

function stripOptionalBillingColumns(row: Record<string, unknown>): Record<string, unknown> {
  const cleaned = { ...row };
  for (const col of OPTIONAL_BILLING_COLUMNS) {
    delete cleaned[col];
  }
  return cleaned;
}

async function persistWorkspacePatchToSupabase(
  table: WorkspaceTableLike,
  workspaceId: string,
  row: Record<string, unknown>,
  mode: 'update' | 'upsert'
): Promise<void> {
  const runOp = async (payload: Record<string, unknown>): Promise<QueryResult<unknown> | undefined> => {
    if (mode === 'update' && typeof table.update === 'function') {
      return await table.update(payload).eq('id', workspaceId);
    }
    if (mode === 'upsert' && typeof table.upsert === 'function') {
      return await table.upsert(payload, { onConflict: 'id' });
    }
    if (typeof table.update === 'function') {
      return await table.update(payload).eq('id', workspaceId);
    }
    return undefined;
  };

  const firstRes = await runOp(row);
  if (firstRes?.error && isMissingOptionalBillingColumnError(firstRes.error.message)) {
    await runOp(stripOptionalBillingColumns(row));
  }
}

export async function applyBillingEvent(record: BillingEventRecord, patch: Partial<Workspace>, nowIso: string): Promise<Workspace> {
  if (!record.workspaceId || !record.id) throw new Error('Missing billing event identity');
  if (process.env.NODE_ENV === 'production') {
    const { error } = await supabase.rpc('apply_billing_event', { p_event: record, p_patch: patch });
    if (error) throw new Error('Billing transaction failed');
    return (await resolveWorkspaceContext(record.workspaceId)).existing;
  }
  const workspace = await applyWorkspaceUpdate(record.workspaceId, patch, nowIso);
  await markEventProcessed(record);
  return workspace;
}

export async function applyWorkspaceUpdate(
  workspaceId: string,
  patch: Partial<Workspace>,
  nowIso: string
): Promise<Workspace> {
  const { store, existing, foundInSupabase, allDbRows } = await resolveWorkspaceContext(workspaceId);

  const updatedWorkspace: Workspace = {
    ...existing,
    id: workspaceId,
    ...patch,
  };

  const agencyId = updatedWorkspace.agencyId;
  const shouldSyncSiblings = Boolean(
    agencyId && (patch.plan !== undefined || patch.subscriptionStatus !== undefined)
  );
  const siblingPatch: Partial<Workspace> = {
    ...(patch.plan !== undefined ? { plan: patch.plan } : {}),
    ...(patch.subscriptionStatus !== undefined ? { subscriptionStatus: patch.subscriptionStatus } : {}),
    ...(patch.maxAccounts !== undefined ? { maxAccounts: patch.maxAccounts } : {}),
    ...(patch.maxLeads !== undefined ? { maxLeads: patch.maxLeads } : {}),
    ...(patch.credits !== undefined && updatedWorkspace.subscriptionStatus === 'active'
      ? { credits: patch.credits }
      : {}),
    ...(patch.billingProvider ? { billingProvider: patch.billingProvider } : {}),
    ...(patch.billingCycle ? { billingCycle: patch.billingCycle } : {}),
    ...(patch.currentPeriodEnd ? { currentPeriodEnd: patch.currentPeriodEnd } : {}),
    updatedAt: nowIso,
  };

  let nextStore = store.some((w) => w.id === workspaceId)
    ? store.map((w) => (w.id === workspaceId ? updatedWorkspace : w))
    : [...store, updatedWorkspace];

  if (shouldSyncSiblings) {
    nextStore = nextStore.map((w) =>
      w.id !== workspaceId && w.agencyId === agencyId ? { ...w, ...siblingPatch } : w
    );
  }
  setFallbackWorkspacesStore(nextStore);

  if (shouldUseBillingSupabase()) {
    try {
      const table = supabase.from('workspaces') as unknown as WorkspaceTableLike;
      const dbPatch: Record<string, unknown> = {
        subscription_status: updatedWorkspace.subscriptionStatus,
        updated_at: nowIso,
      };
      if (patch.plan) dbPatch.plan = patch.plan;
      if (patch.maxAccounts !== undefined) dbPatch.max_accounts = patch.maxAccounts;
      if (patch.maxLeads !== undefined) dbPatch.max_leads = patch.maxLeads;
      if (patch.credits !== undefined) dbPatch.credits = patch.credits;
      if (patch.billingProvider) dbPatch.billing_provider = patch.billingProvider;
      if (patch.billingSubscriptionId) dbPatch.billing_subscription_id = patch.billingSubscriptionId;
      if (patch.billingCycle) dbPatch.billing_cycle = patch.billingCycle;
      if (patch.currentPeriodEnd) dbPatch.current_period_end = patch.currentPeriodEnd;
      if (patch.billingCustomerId) dbPatch.billing_customer_id = patch.billingCustomerId;

      if (foundInSupabase && typeof table.update === 'function') {
        await persistWorkspacePatchToSupabase(table, workspaceId, dbPatch, 'update');
      } else if (typeof table.upsert === 'function') {
        await persistWorkspacePatchToSupabase(
          table,
          workspaceId,
          {
            id: updatedWorkspace.id,
            name: updatedWorkspace.name,
            client_name: updatedWorkspace.clientName,
            ...dbPatch,
          },
          'upsert'
        );
      } else if (typeof table.update === 'function') {
        await persistWorkspacePatchToSupabase(table, workspaceId, dbPatch, 'update');
      }

      if (shouldSyncSiblings && typeof table.update === 'function') {
        const siblingDbPatch: Record<string, unknown> = {
          updated_at: nowIso,
        };
        if (siblingPatch.plan) siblingDbPatch.plan = siblingPatch.plan;
        if (siblingPatch.subscriptionStatus) {
          siblingDbPatch.subscription_status = siblingPatch.subscriptionStatus;
        }
        if (siblingPatch.maxAccounts !== undefined) {
          siblingDbPatch.max_accounts = siblingPatch.maxAccounts;
        }
        if (siblingPatch.maxLeads !== undefined) {
          siblingDbPatch.max_leads = siblingPatch.maxLeads;
        }
        if (siblingPatch.credits !== undefined) {
          siblingDbPatch.credits = siblingPatch.credits;
        }
        if (siblingPatch.billingProvider) {
          siblingDbPatch.billing_provider = siblingPatch.billingProvider;
        }
        if (siblingPatch.billingCycle) {
          siblingDbPatch.billing_cycle = siblingPatch.billingCycle;
        }
        if (siblingPatch.currentPeriodEnd) {
          siblingDbPatch.current_period_end = siblingPatch.currentPeriodEnd;
        }

        const siblingIds = allDbRows
          .filter((r) => r.id !== workspaceId && r.agency_id === agencyId)
          .map((r) => r.id);

        for (const sibId of siblingIds) {
          await persistWorkspacePatchToSupabase(table, sibId, siblingDbPatch, 'update');
        }
      }
    } catch (err: unknown) {
      console.warn('applyWorkspaceUpdate Supabase warning:', getBillingErrorMessage(err));
    }
  }

  return updatedWorkspace;
}

export async function verifyAndFetchMercadoPagoResource(
  resourceId: string,
  kind: 'payment' | 'subscription_preapproval'
): Promise<MercadoPagoFetchResult> {
  const mpConfig = await getResolvedMercadoPagoConfig();
  const accessToken = mpConfig.accessToken.trim();
  if (!accessToken) {
    return {
      ok: false,
      statusCode: 503,
      error: 'MERCADOPAGO_ACCESS_TOKEN is not configured on the server',
    };
  }

  const cleanId = resourceId.trim();
  if (!cleanId) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Missing MercadoPago resource ID',
    };
  }

  const endpoint =
    kind === 'subscription_preapproval'
      ? `https://api.mercadopago.com/preapproval/${encodeURIComponent(cleanId)}`
      : `https://api.mercadopago.com/v1/payments/${encodeURIComponent(cleanId)}`;

  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(5000)
        : undefined;

    const mpRes = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal,
    });

    const mpPayload = (await mpRes.json().catch(() => null)) as MercadoPagoResourceData | null;
    if (!mpRes.ok || !mpPayload) {
      return {
        ok: false,
        statusCode: 502,
        error: `MercadoPago API verification failed (${mpRes.status})`,
      };
    }

    return {
      ok: true,
      statusCode: 200,
      data: mpPayload,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      statusCode: 502,
      error: getBillingErrorMessage(err) || 'Failed to verify payment with MercadoPago API',
    };
  }
}

export async function mercadoPagoReference(workspaceId: string, plan: WorkspacePlan, cycle: BillingCycle, amount: number): Promise<string> {
  const reference = [workspaceId, plan, cycle].join(':');
  if (process.env.NODE_ENV !== 'production') return reference;
  const quoteId = crypto.randomUUID();
  const { error } = await supabase.from('billing_quotes').insert({ id: quoteId, workspace_id: workspaceId, plan, cycle, amount, currency: 'ARS' });
  if (error) throw new Error('Could not persist checkout quote');
  return reference + ':' + quoteId;
}

export async function validateMercadoPagoAmount(
  planId: WorkspacePlan,
  billingCycle: BillingCycle,
  paidAmount: unknown,
  currencyId?: string
): Promise<{ valid: boolean; reason?: string }> {
  if (currencyId?.toUpperCase() !== 'ARS') {
    return { valid: false, reason: `Unexpected currency: ${currencyId}` };
  }

  if (paidAmount === undefined || paidAmount === null) {
    return { valid: false, reason: 'Missing payment amount' };
  }

  const numericAmount = Number(paidAmount);
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    return { valid: false, reason: 'Invalid or non-positive paid amount' };
  }

  const planConfig = SAAS_PLANS[planId];
  const discountMultiplier = billingCycle === 'annual' ? 0.85 : 1;
  const monthlyEquivalent = Number((planConfig.monthlyPriceUsd * discountMultiplier).toFixed(2));
  const totalUsd =
    billingCycle === 'annual' ? Number((monthlyEquivalent * 12).toFixed(2)) : monthlyEquivalent;
  const mpConfig = await getResolvedMercadoPagoConfig();
  const { usdToArsRate } = await getUsdToArsRate({
    fallbackBaseRateOverride: mpConfig.fallbackUsdToArsRate,
  });
  const expectedArs = Math.round(totalUsd * usdToArsRate);
  const minimumAcceptedArs = expectedArs;

  if (numericAmount < minimumAcceptedArs) {
    return {
      valid: false,
      reason: `Paid ARS amount (${numericAmount}) is below minimum expected (${minimumAcceptedArs})`,
    };
  }

  return { valid: true };
}

export async function applyVerifiedMercadoPagoPayment(
  mpData: MercadoPagoResourceData,
  kind: 'payment' | 'subscription_preapproval',
  eventSource: 'webhook' | 'return_verify'
): Promise<MercadoPagoApplyResult> {
  const parsedRef = parseExternalReference(mpData.external_reference);
  const workspaceId = parsedRef.workspaceId;
  const requestedPlan = parsedRef.planId;
  const billingCycle: BillingCycle = parsedRef.billingCycle || 'monthly';

  if (!workspaceId || !requestedPlan || !(requestedPlan in SAAS_PLANS)) {
    return {
      received: true,
      handled: false,
      statusCode: 200,
      error: 'Missing or invalid external_reference (expected workspaceId:planId:billingCycle)',
    };
  }

  const plan = normalizePlan(requestedPlan);
  const normalizedStatus = (mpData.status || '').toLowerCase();
  const resourceId = mpData.id !== undefined ? String(mpData.id) : '';
  const paidAmount =
    mpData.transaction_amount ?? mpData.auto_recurring?.transaction_amount;
  const currencyId = mpData.currency_id ?? mpData.auto_recurring?.currency_id;

  const isApproved =
    normalizedStatus === 'approved' || normalizedStatus === 'authorized';
  const isCancelled =
    normalizedStatus === 'cancelled' || normalizedStatus === 'canceled';
  const isPastDue =
    normalizedStatus === 'rejected' ||
    normalizedStatus === 'charged_back' ||
    normalizedStatus === 'paused';

  if (!isApproved && !isCancelled && !isPastDue) {
    return {
      received: true,
      handled: false,
      statusCode: 200,
      status: normalizedStatus || 'pending',
      eventType: kind,
      workspaceId,
    };
  }

  if (isApproved) {
    let amountCheck: { valid: boolean; reason?: string };
    if (process.env.NODE_ENV === 'production') {
      const quoteId = mpData.external_reference?.split(':')[3];
      if (!quoteId) return { received: true, handled: false, statusCode: 409, error: 'Legacy checkout requires reconciliation' };
      const { data, error } = await supabase.from('billing_quotes').select('amount,currency')
        .eq('id', quoteId).eq('workspace_id', workspaceId).eq('plan', plan).eq('cycle', billingCycle).maybeSingle();
      if (error) throw new Error('Billing quote lookup unavailable');
      amountCheck = { valid: Boolean(data && Number(data.amount) > 0 && Number(paidAmount) === Number(data.amount) && currencyId === data.currency), reason: 'Payment does not match checkout quote' };
    } else {
      amountCheck = await validateMercadoPagoAmount(plan, billingCycle, paidAmount, currencyId);
    }
    if (!amountCheck.valid) {
      return {
        received: true,
        handled: false,
        statusCode: 400,
        status: normalizedStatus,
        eventType: kind,
        workspaceId,
        error: amountCheck.reason || 'Payment amount verification failed',
      };
    }
  }

  const eventKey = resourceId
    ? `mercadopago:${kind}:${resourceId}:${normalizedStatus}`
    : '';

  if (eventKey && (await isEventAlreadyProcessed(eventKey))) {
    const { existing } = await resolveWorkspaceContext(workspaceId);
    return {
      received: true,
      handled: true,
      duplicate: true,
      status: normalizedStatus,
      eventType: kind,
      workspaceId,
      workspace: existing,
    };
  }

  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const planConfig = SAAS_PLANS[plan];

  let patch: Partial<Workspace>;
  if (isApproved) {
    patch = {
      plan,
      subscriptionStatus: 'active',
      maxAccounts: planConfig.maxAccounts,
      maxLeads: planConfig.maxLeads,
      credits: planConfig.credits,
      billingProvider: 'mercadopago',
      billingSubscriptionId: resourceId || undefined,
      billingCycle,
      currentPeriodEnd: computePeriodEndIso(billingCycle, nowDate),
      updatedAt: nowIso,
    };
  } else if (isCancelled) {
    patch = {
      subscriptionStatus: 'canceled',
      billingProvider: 'mercadopago',
      billingSubscriptionId: resourceId || undefined,
      updatedAt: nowIso,
    };
  } else {
    patch = {
      subscriptionStatus: 'past_due',
      billingProvider: 'mercadopago',
      billingSubscriptionId: resourceId || undefined,
      updatedAt: nowIso,
    };
  }

  const updatedWorkspace = await applyBillingEvent({
      id: eventKey,
      provider: 'mercadopago',
      eventType: `${kind}.${normalizedStatus}`,
      workspaceId,
      plan,
      status: normalizedStatus,
      amount: typeof paidAmount === 'number' ? paidAmount : undefined,
      currency: currencyId,
      payload: {
        source: eventSource,
        live_mode: mpData.live_mode,
        status_detail: mpData.status_detail,
      },
    }, patch, nowIso);

  await recordAuditLog({
    workspaceId,
    action: `billing.mercadopago.${normalizedStatus}`,
    resourceType: 'workspace',
    resourceId: workspaceId,
    metadata: {
      source: eventSource,
      kind,
      paymentId: resourceId,
      plan,
      billingCycle,
      amount: paidAmount,
      currency: currencyId,
      liveMode: mpData.live_mode,
    },
  }).catch(() => {});

  return {
    received: true,
    handled: true,
    status: normalizedStatus,
    eventType: kind,
    workspaceId,
    workspace: updatedWorkspace,
  };
}
