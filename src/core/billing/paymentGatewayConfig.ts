import { supabase } from '@/core/supabase/client';
import {
  decryptCredential,
  encryptCredential,
  isProductionEncryptionKeyConfigured,
} from '@/core/security/crypto';
import { isSessionAuthEnforced } from '@/core/security/session';

export const MANAGED_GATEWAY_PROVIDERS = [
  'mercadopago',
  'lemonsqueezy',
  'stripe',
] as const;

export type ManagedGatewayProvider = (typeof MANAGED_GATEWAY_PROVIDERS)[number];
export type GatewayMode = 'test' | 'live';
export type GatewaySource = 'database' | 'env' | 'none';
export type GatewayStorageStatus = 'supabase' | 'migration_required' | 'memory';
export type GatewayTestStatus = 'ok' | 'error';

export interface SecretHint {
  configured: boolean;
  hint: string;
  source: GatewaySource;
}

export interface LemonSqueezyVariantSettings {
  storeId?: string;
  variantStarter?: string;
  variantGrowth?: string;
  variantAgency?: string;
  variantStarterAnnual?: string;
  variantGrowthAnnual?: string;
  variantAgencyAnnual?: string;
  variantFallback?: string;
}

export interface MercadoPagoSettings {
  fallbackUsdToArsRate?: number;
  enableRecurring?: boolean;
  useSandboxUrl?: boolean;
}

export interface LemonSqueezySettings {
  test?: LemonSqueezyVariantSettings;
  live?: LemonSqueezyVariantSettings;
}

export type GatewaySettingsPayload = MercadoPagoSettings | LemonSqueezySettings | Record<string, unknown>;

export interface PaymentGatewayDbRow {
  provider: ManagedGatewayProvider;
  enabled: boolean;
  mode: GatewayMode;
  credentials_encrypted: {
    test?: Record<string, string>;
    live?: Record<string, string>;
  };
  settings: Record<string, unknown>;
  last_tested_at?: string | null;
  last_test_status?: GatewayTestStatus | null;
  last_test_message?: string | null;
  updated_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SanitizedGatewayAdminView {
  provider: ManagedGatewayProvider;
  enabled: boolean;
  mode: GatewayMode;
  source: GatewaySource;
  isReady: boolean;
  secrets: {
    test: Record<string, SecretHint>;
    live: Record<string, SecretHint>;
  };
  settings: Record<string, unknown>;
  lastTestedAt: string | null;
  lastTestStatus: GatewayTestStatus | null;
  lastTestMessage: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface ResolvedMercadoPagoConfig {
  provider: 'mercadopago';
  enabled: boolean;
  mode: GatewayMode;
  source: GatewaySource;
  accessToken: string;
  webhookSecret: string;
  fallbackUsdToArsRate?: number;
  enableRecurring: boolean;
  useSandboxUrl: boolean;
  isReady: boolean;
}

export interface ResolvedLemonSqueezyConfig {
  provider: 'lemonsqueezy';
  enabled: boolean;
  mode: GatewayMode;
  source: GatewaySource;
  apiKey: string;
  webhookSecret: string;
  storeId: string;
  variants: {
    starter?: string;
    growth?: string;
    agency?: string;
    starterAnnual?: string;
    growthAnnual?: string;
    agencyAnnual?: string;
    fallback?: string;
  };
  isReady: boolean;
}

export interface ResolvedStripeConfig {
  provider: 'stripe';
  enabled: boolean;
  mode: GatewayMode;
  source: GatewaySource;
  secretKey: string;
  webhookSecret: string;
  isReady: boolean;
}

export interface AllResolvedGatewayConfigs {
  mercadopago: ResolvedMercadoPagoConfig;
  lemonsqueezy: ResolvedLemonSqueezyConfig;
  stripe: ResolvedStripeConfig;
}

export interface SaveGatewayInput {
  provider: ManagedGatewayProvider;
  enabled: boolean;
  mode: GatewayMode;
  targetMode?: GatewayMode;
  secrets?: Record<string, string | undefined>;
  clearSecrets?: string[];
  settings?: Record<string, unknown>;
  actorEmail?: string;
}

export interface SaveGatewayResult {
  gateway: SanitizedGatewayAdminView;
  updatedSecretFields: string[];
  clearedSecretFields: string[];
  storageStatus: GatewayStorageStatus;
}

export interface TestGatewayInput {
  provider: ManagedGatewayProvider;
  mode?: GatewayMode;
  secrets?: Record<string, string | undefined>;
  settings?: Record<string, unknown>;
}

export interface GatewayConnectionTestResult {
  ok: boolean;
  provider: ManagedGatewayProvider;
  mode: GatewayMode;
  detectedEnvironment?: 'test' | 'live' | 'unknown';
  accountLabel?: string;
  message: string;
  testedAt: string;
}

export class GatewayConfigError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'GatewayConfigError';
    this.status = status;
    this.code = code;
  }
}

interface SupabaseErrorLike {
  message?: string;
  code?: string;
}

interface QueryResultLike<T> {
  data?: T | null;
  error?: SupabaseErrorLike | null;
}

interface PaymentGatewaysTableLike {
  select?: (cols: string) => {
    eq?: (col: string, val: string) => {
      maybeSingle?: () => Promise<QueryResultLike<PaymentGatewayDbRow>>;
    } & Promise<QueryResultLike<PaymentGatewayDbRow[]>>;
  } & Promise<QueryResultLike<PaymentGatewayDbRow[]>>;
  upsert?: (
    row: Record<string, unknown>,
    opts?: { onConflict?: string }
  ) => Promise<QueryResultLike<unknown>>;
  update?: (row: Record<string, unknown>) => {
    eq: (col: string, val: string) => Promise<QueryResultLike<unknown>>;
  };
  delete?: () => {
    eq: (col: string, val: string) => Promise<QueryResultLike<unknown>>;
  };
}

interface CacheEntry {
  rows: Map<ManagedGatewayProvider, PaymentGatewayDbRow>;
  storageStatus: GatewayStorageStatus;
  expiresAt: number;
}

const CACHE_TTL_MS = 30_000;
const CONNECTION_TEST_TIMEOUT_MS = 6_000;

const PROVIDER_SECRET_KEYS: Record<ManagedGatewayProvider, readonly string[]> = {
  mercadopago: ['accessToken', 'webhookSecret'],
  lemonsqueezy: ['apiKey', 'webhookSecret'],
  stripe: ['secretKey', 'webhookSecret'],
};

const MP_PUBLIC_KEY_UUID_REGEX =
  /^(?:APP_USR|TEST)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isManagedGatewayProvider(value: unknown): value is ManagedGatewayProvider {
  return value === 'mercadopago' || value === 'lemonsqueezy' || value === 'stripe';
}

export function isGatewayMode(value: unknown): value is GatewayMode {
  return value === 'test' || value === 'live';
}

/**
 * Produces a non-sensitive masked suffix hint for write-only secret display.
 * Never returns the prefix or more than the last 4 characters.
 */
export function makeSecretHint(plainText: string): string {
  const clean = (plainText || '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  return `••••••••${clean.slice(-4)}`;
}

function isMaskedPlaceholder(value: string): boolean {
  return value.trim().startsWith('••••');
}

function isTestRuntime(): boolean {
  return Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
}

function getMemoryStore(): Map<ManagedGatewayProvider, PaymentGatewayDbRow> {
  const g = globalThis as unknown as {
    __sendipidesPaymentGatewaysStore?: Map<ManagedGatewayProvider, PaymentGatewayDbRow>;
  };
  if (!(g.__sendipidesPaymentGatewaysStore instanceof Map)) {
    g.__sendipidesPaymentGatewaysStore = new Map();
  }
  return g.__sendipidesPaymentGatewaysStore;
}

function getCacheSlot(): { __sendipidesGatewayConfigCache?: CacheEntry } {
  return globalThis as unknown as { __sendipidesGatewayConfigCache?: CacheEntry };
}

export function invalidateGatewayConfigCache(): void {
  getCacheSlot().__sendipidesGatewayConfigCache = undefined;
}

function shouldTrySupabase(): boolean {
  const hasEnv = Boolean(
    (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
  );
  if (hasEnv) return true;

  const clientUrl = (supabase as unknown as { supabaseUrl?: string })?.supabaseUrl;
  const hasFrom = typeof (supabase as unknown as { from?: unknown })?.from === 'function';
  return Boolean(hasFrom && clientUrl && clientUrl !== 'https://placeholder.supabase.co');
}

function isMissingTableError(error?: SupabaseErrorLike | null): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01') return true;
  const msg = (error.message || '').toLowerCase();
  return (
    msg.includes('could not find the table') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function normalizeDbRow(raw: Partial<PaymentGatewayDbRow>): PaymentGatewayDbRow | null {
  if (!isManagedGatewayProvider(raw?.provider)) return null;
  const creds =
    raw.credentials_encrypted &&
    typeof raw.credentials_encrypted === 'object' &&
    !Array.isArray(raw.credentials_encrypted)
      ? raw.credentials_encrypted
      : {};
  const settings =
    raw.settings && typeof raw.settings === 'object' && !Array.isArray(raw.settings)
      ? (raw.settings as Record<string, unknown>)
      : {};

  return {
    provider: raw.provider,
    enabled: Boolean(raw.enabled),
    mode: raw.mode === 'live' ? 'live' : 'test',
    credentials_encrypted: {
      test:
        creds.test && typeof creds.test === 'object' && !Array.isArray(creds.test)
          ? { ...creds.test }
          : {},
      live:
        creds.live && typeof creds.live === 'object' && !Array.isArray(creds.live)
          ? { ...creds.live }
          : {},
    },
    settings,
    last_tested_at: typeof raw.last_tested_at === 'string' ? raw.last_tested_at : null,
    last_test_status:
      raw.last_test_status === 'ok' || raw.last_test_status === 'error'
        ? raw.last_test_status
        : null,
    last_test_message: typeof raw.last_test_message === 'string' ? raw.last_test_message : null,
    updated_by: typeof raw.updated_by === 'string' ? raw.updated_by : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : undefined,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : undefined,
  };
}

async function loadAllRows(): Promise<{
  rows: Map<ManagedGatewayProvider, PaymentGatewayDbRow>;
  storageStatus: GatewayStorageStatus;
}> {
  const now = Date.now();
  const cacheSlot = getCacheSlot();
  if (!isTestRuntime() && cacheSlot.__sendipidesGatewayConfigCache) {
    if (cacheSlot.__sendipidesGatewayConfigCache.expiresAt > now) {
      return {
        rows: cacheSlot.__sendipidesGatewayConfigCache.rows,
        storageStatus: cacheSlot.__sendipidesGatewayConfigCache.storageStatus,
      };
    }
  }

  if (shouldTrySupabase()) {
    try {
      const table = supabase.from('payment_gateways') as unknown as PaymentGatewaysTableLike;
      if (typeof table?.select === 'function') {
        const res = await table.select('*');
        if (res?.error) {
          if (isMissingTableError(res.error)) {
            return { rows: new Map(), storageStatus: 'migration_required' };
          }
          console.warn('payment_gateways select warning:', res.error.message);
          return { rows: new Map(), storageStatus: 'supabase' };
        }

        const rows = new Map<ManagedGatewayProvider, PaymentGatewayDbRow>();
        if (Array.isArray(res?.data)) {
          for (const rawRow of res.data) {
            const normalized = normalizeDbRow(rawRow);
            if (normalized) rows.set(normalized.provider, normalized);
          }
        }

        if (!isTestRuntime()) {
          cacheSlot.__sendipidesGatewayConfigCache = {
            rows,
            storageStatus: 'supabase',
            expiresAt: now + CACHE_TTL_MS,
          };
        }
        return { rows, storageStatus: 'supabase' };
      }
    } catch (err) {
      console.warn('payment_gateways unexpected read warning:', err);
      return { rows: new Map(), storageStatus: 'supabase' };
    }
  }

  const memRows = new Map<ManagedGatewayProvider, PaymentGatewayDbRow>();
  for (const [key, value] of getMemoryStore().entries()) {
    memRows.set(key, value);
  }
  return { rows: memRows, storageStatus: 'memory' };
}

function readDecryptedSecret(
  row: PaymentGatewayDbRow | undefined,
  mode: GatewayMode,
  key: string
): string {
  const raw = row?.credentials_encrypted?.[mode]?.[key];
  if (!raw || typeof raw !== 'string') return '';
  return decryptCredential(raw).trim();
}

function getEnvDefaultMode(provider: ManagedGatewayProvider): GatewayMode {
  if (provider === 'stripe') {
    const key = process.env.STRIPE_SECRET_KEY?.trim() || '';
    if (key.startsWith('sk_live_')) return 'live';
    if (key.startsWith('sk_test_')) return 'test';
  }
  if (provider === 'mercadopago') {
    const token = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim() || '';
    if (process.env.MERCADOPAGO_USE_SANDBOX_URL === 'true' || token.startsWith('TEST-')) {
      return 'test';
    }
  }
  return process.env.VERCEL_ENV === 'production' ? 'live' : 'test';
}

function hasAnyLsVariant(variants: ResolvedLemonSqueezyConfig['variants']): boolean {
  return Boolean(
    variants.starter ||
      variants.growth ||
      variants.agency ||
      variants.starterAnnual ||
      variants.growthAnnual ||
      variants.agencyAnnual ||
      variants.fallback
  );
}

function extractLsModeSettings(
  settings: Record<string, unknown>,
  mode: GatewayMode
): LemonSqueezyVariantSettings {
  const bucket = settings[mode];
  if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) {
    return {};
  }
  const rec = bucket as Record<string, unknown>;
  const pick = (k: string): string | undefined => {
    const v = typeof rec[k] === 'string' ? rec[k].trim() : '';
    return v || undefined;
  };
  return {
    storeId: pick('storeId'),
    variantStarter: pick('variantStarter'),
    variantGrowth: pick('variantGrowth'),
    variantAgency: pick('variantAgency'),
    variantStarterAnnual: pick('variantStarterAnnual'),
    variantGrowthAnnual: pick('variantGrowthAnnual'),
    variantAgencyAnnual: pick('variantAgencyAnnual'),
    variantFallback: pick('variantFallback'),
  };
}

function resolveMercadoPagoFromRow(row?: PaymentGatewayDbRow): ResolvedMercadoPagoConfig {
  if (row) {
    const mode = row.mode;
    const accessToken = readDecryptedSecret(row, mode, 'accessToken');
    const webhookSecret = readDecryptedSecret(row, mode, 'webhookSecret');
    const rawRate = Number(row.settings.fallbackUsdToArsRate);
    const fallbackUsdToArsRate =
      Number.isFinite(rawRate) && rawRate >= 100 && rawRate <= 100_000 ? rawRate : undefined;
    const enableRecurring = Boolean(row.settings.enableRecurring);
    const useSandboxUrl = Boolean(row.settings.useSandboxUrl);
    return {
      provider: 'mercadopago',
      enabled: row.enabled,
      mode,
      source: 'database',
      accessToken,
      webhookSecret,
      fallbackUsdToArsRate,
      enableRecurring,
      useSandboxUrl,
      isReady: row.enabled && Boolean(accessToken),
    };
  }

  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim() || '';
  const webhookSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim() || '';
  const envRate = Number(process.env.MP_USD_TO_ARS_RATE);
  const fallbackUsdToArsRate =
    Number.isFinite(envRate) && envRate > 0 ? envRate : undefined;
  const hasAnyEnv = Boolean(accessToken || webhookSecret);
  const mode = getEnvDefaultMode('mercadopago');

  return {
    provider: 'mercadopago',
    enabled: Boolean(accessToken),
    mode,
    source: hasAnyEnv ? 'env' : 'none',
    accessToken,
    webhookSecret,
    fallbackUsdToArsRate,
    enableRecurring: process.env.MERCADOPAGO_ENABLE_RECURRING === 'true',
    useSandboxUrl: process.env.MERCADOPAGO_USE_SANDBOX_URL === 'true',
    isReady: Boolean(accessToken),
  };
}

function resolveLemonSqueezyFromRow(row?: PaymentGatewayDbRow): ResolvedLemonSqueezyConfig {
  if (row) {
    const mode = row.mode;
    const apiKey = readDecryptedSecret(row, mode, 'apiKey');
    const webhookSecret = readDecryptedSecret(row, mode, 'webhookSecret');
    const modeCfg = extractLsModeSettings(row.settings, mode);
    const variants = {
      starter: modeCfg.variantStarter,
      growth: modeCfg.variantGrowth,
      agency: modeCfg.variantAgency,
      starterAnnual: modeCfg.variantStarterAnnual,
      growthAnnual: modeCfg.variantGrowthAnnual,
      agencyAnnual: modeCfg.variantAgencyAnnual,
      fallback: modeCfg.variantFallback,
    };
    const storeId = modeCfg.storeId || '';
    return {
      provider: 'lemonsqueezy',
      enabled: row.enabled,
      mode,
      source: 'database',
      apiKey,
      webhookSecret,
      storeId,
      variants,
      isReady: row.enabled && Boolean(apiKey && storeId && hasAnyLsVariant(variants)),
    };
  }

  const apiKey = process.env.LEMONSQUEEZY_API_KEY?.trim() || '';
  const webhookSecret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET?.trim() || '';
  const storeId = process.env.LEMONSQUEEZY_STORE_ID?.trim() || '';
  const variants = {
    starter: process.env.LEMONSQUEEZY_VARIANT_STARTER?.trim() || undefined,
    growth: process.env.LEMONSQUEEZY_VARIANT_GROWTH?.trim() || undefined,
    agency: process.env.LEMONSQUEEZY_VARIANT_AGENCY?.trim() || undefined,
    starterAnnual: process.env.LEMONSQUEEZY_VARIANT_STARTER_ANNUAL?.trim() || undefined,
    growthAnnual: process.env.LEMONSQUEEZY_VARIANT_GROWTH_ANNUAL?.trim() || undefined,
    agencyAnnual: process.env.LEMONSQUEEZY_VARIANT_AGENCY_ANNUAL?.trim() || undefined,
    fallback: process.env.LEMONSQUEEZY_VARIANT_ID?.trim() || undefined,
  };
  const hasAnyEnv = Boolean(apiKey || webhookSecret || storeId || hasAnyLsVariant(variants));
  const isReady = Boolean(apiKey && storeId && hasAnyLsVariant(variants));

  return {
    provider: 'lemonsqueezy',
    enabled: isReady,
    mode: getEnvDefaultMode('lemonsqueezy'),
    source: hasAnyEnv ? 'env' : 'none',
    apiKey,
    webhookSecret,
    storeId,
    variants,
    isReady,
  };
}

function resolveStripeFromRow(row?: PaymentGatewayDbRow): ResolvedStripeConfig {
  if (row) {
    const mode = row.mode;
    const secretKey = readDecryptedSecret(row, mode, 'secretKey');
    const webhookSecret = readDecryptedSecret(row, mode, 'webhookSecret');
    return {
      provider: 'stripe',
      enabled: row.enabled,
      mode,
      source: 'database',
      secretKey,
      webhookSecret,
      isReady: row.enabled && Boolean(secretKey),
    };
  }

  const secretKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
  const webhookSecret =
    process.env.STRIPE_WEBHOOK_SECRET?.trim() || process.env.BILLING_WEBHOOK_SECRET?.trim() || '';
  const hasAnyEnv = Boolean(secretKey || webhookSecret);

  return {
    provider: 'stripe',
    enabled: Boolean(secretKey),
    mode: getEnvDefaultMode('stripe'),
    source: hasAnyEnv ? 'env' : 'none',
    secretKey,
    webhookSecret,
    isReady: Boolean(secretKey),
  };
}

export async function getAllResolvedGatewayConfigs(): Promise<AllResolvedGatewayConfigs> {
  const { rows } = await loadAllRows();
  return {
    mercadopago: resolveMercadoPagoFromRow(rows.get('mercadopago')),
    lemonsqueezy: resolveLemonSqueezyFromRow(rows.get('lemonsqueezy')),
    stripe: resolveStripeFromRow(rows.get('stripe')),
  };
}

export async function getResolvedMercadoPagoConfig(): Promise<ResolvedMercadoPagoConfig> {
  const { rows } = await loadAllRows();
  return resolveMercadoPagoFromRow(rows.get('mercadopago'));
}

export async function getResolvedLemonSqueezyConfig(): Promise<ResolvedLemonSqueezyConfig> {
  const { rows } = await loadAllRows();
  return resolveLemonSqueezyFromRow(rows.get('lemonsqueezy'));
}

export async function getResolvedStripeConfig(): Promise<ResolvedStripeConfig> {
  const { rows } = await loadAllRows();
  return resolveStripeFromRow(rows.get('stripe'));
}

function buildSanitizedView(
  provider: ManagedGatewayProvider,
  row?: PaymentGatewayDbRow
): SanitizedGatewayAdminView {
  const keys = PROVIDER_SECRET_KEYS[provider];
  const emptyHints = (): Record<string, SecretHint> => {
    const out: Record<string, SecretHint> = {};
    for (const k of keys) {
      out[k] = { configured: false, hint: '', source: 'none' };
    }
    return out;
  };

  if (row) {
    const testHints = emptyHints();
    const liveHints = emptyHints();
    for (const k of keys) {
      const testPlain = readDecryptedSecret(row, 'test', k);
      if (testPlain) {
        testHints[k] = {
          configured: true,
          hint: makeSecretHint(testPlain),
          source: 'database',
        };
      }
      const livePlain = readDecryptedSecret(row, 'live', k);
      if (livePlain) {
        liveHints[k] = {
          configured: true,
          hint: makeSecretHint(livePlain),
          source: 'database',
        };
      }
    }

    const isReady =
      provider === 'mercadopago'
        ? resolveMercadoPagoFromRow(row).isReady
        : provider === 'lemonsqueezy'
          ? resolveLemonSqueezyFromRow(row).isReady
          : resolveStripeFromRow(row).isReady;

    let sanitizedSettings: Record<string, unknown> = {};
    if (provider === 'mercadopago') {
      const rawRate = Number(row.settings.fallbackUsdToArsRate);
      sanitizedSettings = {
        fallbackUsdToArsRate:
          Number.isFinite(rawRate) && rawRate >= 100 && rawRate <= 100_000 ? rawRate : null,
        enableRecurring: Boolean(row.settings.enableRecurring),
        useSandboxUrl: Boolean(row.settings.useSandboxUrl),
      };
    } else if (provider === 'lemonsqueezy') {
      sanitizedSettings = {
        test: extractLsModeSettings(row.settings, 'test'),
        live: extractLsModeSettings(row.settings, 'live'),
      };
    }

    return {
      provider,
      enabled: row.enabled,
      mode: row.mode,
      source: 'database',
      isReady,
      secrets: { test: testHints, live: liveHints },
      settings: sanitizedSettings,
      lastTestedAt: row.last_tested_at ?? null,
      lastTestStatus: row.last_test_status ?? null,
      lastTestMessage: row.last_test_message ?? null,
      updatedAt: row.updated_at ?? null,
      updatedBy: row.updated_by ?? null,
    };
  }

  // Env-only fallback view (no DB row saved yet)
  const testHints = emptyHints();
  const liveHints = emptyHints();
  const envMode = getEnvDefaultMode(provider);
  const targetHints = envMode === 'live' ? liveHints : testHints;

  if (provider === 'mercadopago') {
    const resolved = resolveMercadoPagoFromRow(undefined);
    if (resolved.accessToken) {
      targetHints.accessToken = {
        configured: true,
        hint: makeSecretHint(resolved.accessToken),
        source: 'env',
      };
    }
    if (resolved.webhookSecret) {
      targetHints.webhookSecret = {
        configured: true,
        hint: makeSecretHint(resolved.webhookSecret),
        source: 'env',
      };
    }
    return {
      provider,
      enabled: resolved.enabled,
      mode: resolved.mode,
      source: resolved.source,
      isReady: resolved.isReady,
      secrets: { test: testHints, live: liveHints },
      settings: {
        fallbackUsdToArsRate: resolved.fallbackUsdToArsRate ?? null,
        enableRecurring: resolved.enableRecurring,
        useSandboxUrl: resolved.useSandboxUrl,
      },
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      updatedAt: null,
      updatedBy: null,
    };
  }

  if (provider === 'lemonsqueezy') {
    const resolved = resolveLemonSqueezyFromRow(undefined);
    if (resolved.apiKey) {
      targetHints.apiKey = {
        configured: true,
        hint: makeSecretHint(resolved.apiKey),
        source: 'env',
      };
    }
    if (resolved.webhookSecret) {
      targetHints.webhookSecret = {
        configured: true,
        hint: makeSecretHint(resolved.webhookSecret),
        source: 'env',
      };
    }
    const modeVars: LemonSqueezyVariantSettings = {
      storeId: resolved.storeId || undefined,
      variantStarter: resolved.variants.starter,
      variantGrowth: resolved.variants.growth,
      variantAgency: resolved.variants.agency,
      variantStarterAnnual: resolved.variants.starterAnnual,
      variantGrowthAnnual: resolved.variants.growthAnnual,
      variantAgencyAnnual: resolved.variants.agencyAnnual,
      variantFallback: resolved.variants.fallback,
    };
    return {
      provider,
      enabled: resolved.enabled,
      mode: resolved.mode,
      source: resolved.source,
      isReady: resolved.isReady,
      secrets: { test: testHints, live: liveHints },
      settings: {
        test: envMode === 'test' ? modeVars : {},
        live: envMode === 'live' ? modeVars : {},
      },
      lastTestedAt: null,
      lastTestStatus: null,
      lastTestMessage: null,
      updatedAt: null,
      updatedBy: null,
    };
  }

  const resolved = resolveStripeFromRow(undefined);
  if (resolved.secretKey) {
    targetHints.secretKey = {
      configured: true,
      hint: makeSecretHint(resolved.secretKey),
      source: 'env',
    };
  }
  if (resolved.webhookSecret) {
    targetHints.webhookSecret = {
      configured: true,
      hint: makeSecretHint(resolved.webhookSecret),
      source: 'env',
    };
  }
  return {
    provider,
    enabled: resolved.enabled,
    mode: resolved.mode,
    source: resolved.source,
    isReady: resolved.isReady,
    secrets: { test: testHints, live: liveHints },
    settings: {},
    lastTestedAt: null,
    lastTestStatus: null,
    lastTestMessage: null,
    updatedAt: null,
    updatedBy: null,
  };
}

export async function listSanitizedGatewayConfigs(): Promise<{
  storageStatus: GatewayStorageStatus;
  encryptionKeyReady: boolean;
  sessionAuthEnforced: boolean;
  gateways: SanitizedGatewayAdminView[];
}> {
  const { rows, storageStatus } = await loadAllRows();
  return {
    storageStatus,
    encryptionKeyReady: isProductionEncryptionKeyConfigured(),
    sessionAuthEnforced: isSessionAuthEnforced(),
    gateways: MANAGED_GATEWAY_PROVIDERS.map((p) => buildSanitizedView(p, rows.get(p))),
  };
}

function validateCredentialFormat(
  provider: ManagedGatewayProvider,
  mode: GatewayMode,
  key: string,
  value: string
): void {
  if (provider === 'mercadopago' && key === 'accessToken') {
    if (MP_PUBLIC_KEY_UUID_REGEX.test(value)) {
      throw new GatewayConfigError(
        'Pegaste la Public Key en lugar del Access Token. Copia el campo "Access Token" (el valor oculto con puntos en Credenciales).',
        400,
        'INVALID_CREDENTIAL_FORMAT'
      );
    }
    if (value.length < 12) {
      throw new GatewayConfigError(
        'El Access Token de MercadoPago parece incompleto.',
        400,
        'INVALID_CREDENTIAL_FORMAT'
      );
    }
  }

  if (provider === 'stripe' && key === 'secretKey') {
    if (value.startsWith('pk_')) {
      throw new GatewayConfigError(
        'Pegaste una Publishable Key (pk_...) en lugar de la Secret Key (sk_...).',
        400,
        'INVALID_CREDENTIAL_FORMAT'
      );
    }
    if (mode === 'test' && value.startsWith('sk_live_')) {
      throw new GatewayConfigError(
        'No puedes guardar una clave de Producción (sk_live_...) en el slot de Modo Prueba.',
        400,
        'MODE_KEY_MISMATCH'
      );
    }
    if (mode === 'live' && value.startsWith('sk_test_')) {
      throw new GatewayConfigError(
        'No puedes guardar una clave de Prueba (sk_test_...) en el slot de Modo Producción.',
        400,
        'MODE_KEY_MISMATCH'
      );
    }
  }

  if (provider === 'lemonsqueezy' && key === 'apiKey' && value.length < 16) {
    throw new GatewayConfigError(
      'La API Key de Lemon Squeezy parece incompleta.',
      400,
      'INVALID_CREDENTIAL_FORMAT'
    );
  }
}

function mergeSettings(
  provider: ManagedGatewayProvider,
  existingSettings: Record<string, unknown>,
  incoming: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return existingSettings;
  }

  if (provider === 'mercadopago') {
    const next: Record<string, unknown> = { ...existingSettings };
    if ('fallbackUsdToArsRate' in incoming) {
      const raw = incoming.fallbackUsdToArsRate;
      if (raw === null || raw === '' || raw === undefined) {
        delete next.fallbackUsdToArsRate;
      } else {
        const num = Number(raw);
        if (!Number.isFinite(num) || num < 100 || num > 100_000) {
          throw new GatewayConfigError(
            'El tipo de cambio base USD → ARS debe ser un número entre 100 y 100.000.',
            400,
            'INVALID_SETTINGS'
          );
        }
        next.fallbackUsdToArsRate = num;
      }
    }
    if (typeof incoming.enableRecurring === 'boolean') {
      next.enableRecurring = incoming.enableRecurring;
    }
    if (typeof incoming.useSandboxUrl === 'boolean') {
      next.useSandboxUrl = incoming.useSandboxUrl;
    }
    return next;
  }

  if (provider === 'lemonsqueezy') {
    const next: Record<string, unknown> = {
      test: extractLsModeSettings(existingSettings, 'test'),
      live: extractLsModeSettings(existingSettings, 'live'),
    };
    const allowedFields: Array<keyof LemonSqueezyVariantSettings> = [
      'storeId',
      'variantStarter',
      'variantGrowth',
      'variantAgency',
      'variantStarterAnnual',
      'variantGrowthAnnual',
      'variantAgencyAnnual',
      'variantFallback',
    ];
    for (const slot of ['test', 'live'] as const) {
      const slotIncoming = incoming[slot];
      if (slotIncoming && typeof slotIncoming === 'object' && !Array.isArray(slotIncoming)) {
        const rec = slotIncoming as Record<string, unknown>;
        const merged: LemonSqueezyVariantSettings = {
          ...(next[slot] as LemonSqueezyVariantSettings),
        };
        for (const field of allowedFields) {
          if (field in rec) {
            const val = typeof rec[field] === 'string' ? rec[field].trim() : '';
            if (val) merged[field] = val;
            else delete merged[field];
          }
        }
        next[slot] = merged;
      }
    }
    return next;
  }

  return {};
}

export async function saveGatewayConfig(input: SaveGatewayInput): Promise<SaveGatewayResult> {
  if (!isManagedGatewayProvider(input.provider)) {
    throw new GatewayConfigError('Proveedor de pago no soportado.', 400, 'INVALID_PROVIDER');
  }
  if (!isGatewayMode(input.mode)) {
    throw new GatewayConfigError('Modo inválido. Debe ser "test" o "live".', 400, 'INVALID_MODE');
  }
  const slotMode: GatewayMode = isGatewayMode(input.targetMode) ? input.targetMode : input.mode;

  const { rows, storageStatus } = await loadAllRows();
  if (storageStatus === 'migration_required') {
    throw new GatewayConfigError(
      'Falta crear la tabla payment_gateways en Supabase. Ejecuta la migración supabase/migrations/20261208_payment_gateways.sql y vuelve a intentar.',
      503,
      'MIGRATION_REQUIRED'
    );
  }

  const allowedSecretKeys = new Set(PROVIDER_SECRET_KEYS[input.provider]);
  const incomingSecrets = input.secrets || {};
  const clearSet = new Set(
    (input.clearSecrets || []).filter((k) => typeof k === 'string' && allowedSecretKeys.has(k))
  );

  const hasIncomingSecretToEncrypt = Object.entries(incomingSecrets).some(([key, rawVal]) => {
    if (!allowedSecretKeys.has(key) || typeof rawVal !== 'string') return false;
    const trimmed = rawVal.trim();
    return Boolean(trimmed) && !isMaskedPlaceholder(trimmed);
  });

  if (
    hasIncomingSecretToEncrypt &&
    process.env.VERCEL_ENV === 'production' &&
    !isProductionEncryptionKeyConfigured()
  ) {
    throw new GatewayConfigError(
      'ENCRYPTION_KEY no está configurada con una clave segura en producción. Configura una ENCRYPTION_KEY aleatoria de al menos 32 caracteres en tu servidor antes de guardar credenciales.',
      503,
      'ENCRYPTION_KEY_REQUIRED'
    );
  }

  const existing = rows.get(input.provider);
  const nextCreds: PaymentGatewayDbRow['credentials_encrypted'] = {
    test: { ...(existing?.credentials_encrypted?.test || {}) },
    live: { ...(existing?.credentials_encrypted?.live || {}) },
  };
  const slotBucket = nextCreds[slotMode] || {};

  const updatedSecretFields: string[] = [];
  const clearedSecretFields: string[] = [];

  for (const key of clearSet) {
    if (key in slotBucket) {
      delete slotBucket[key];
      clearedSecretFields.push(key);
    }
  }

  for (const [key, rawVal] of Object.entries(incomingSecrets)) {
    if (!allowedSecretKeys.has(key) || typeof rawVal !== 'string') continue;
    const trimmed = rawVal.trim();
    if (!trimmed || isMaskedPlaceholder(trimmed)) continue;
    validateCredentialFormat(input.provider, slotMode, key, trimmed);
    slotBucket[key] = encryptCredential(trimmed);
    updatedSecretFields.push(key);
    clearSet.delete(key);
  }

  nextCreds[slotMode] = slotBucket;
  const nextSettings = mergeSettings(
    input.provider,
    existing?.settings || {},
    input.settings
  );

  const nowIso = new Date().toISOString();
  const nextRow: PaymentGatewayDbRow = {
    provider: input.provider,
    enabled: Boolean(input.enabled),
    mode: input.mode,
    credentials_encrypted: nextCreds,
    settings: nextSettings,
    last_tested_at:
      updatedSecretFields.length > 0 || clearedSecretFields.length > 0
        ? null
        : (existing?.last_tested_at ?? null),
    last_test_status:
      updatedSecretFields.length > 0 || clearedSecretFields.length > 0
        ? null
        : (existing?.last_test_status ?? null),
    last_test_message:
      updatedSecretFields.length > 0 || clearedSecretFields.length > 0
        ? null
        : (existing?.last_test_message ?? null),
    updated_by: input.actorEmail?.trim().toLowerCase() || existing?.updated_by || null,
    created_at: existing?.created_at || nowIso,
    updated_at: nowIso,
  };

  // Validate required credentials when trying to enable the active mode
  if (nextRow.enabled) {
    if (input.provider === 'mercadopago' && !resolveMercadoPagoFromRow(nextRow).isReady) {
      throw new GatewayConfigError(
        `Debes configurar el Access Token de MercadoPago para el modo ${
          nextRow.mode === 'live' ? 'Producción' : 'Prueba'
        } antes de habilitar la pasarela.`,
        400,
        'INCOMPLETE_GATEWAY_CONFIG'
      );
    }
    if (input.provider === 'lemonsqueezy' && !resolveLemonSqueezyFromRow(nextRow).isReady) {
      throw new GatewayConfigError(
        `Debes configurar API Key, Store ID y al menos un Variant ID de Lemon Squeezy para el modo ${
          nextRow.mode === 'live' ? 'Producción' : 'Prueba'
        } antes de habilitar la pasarela.`,
        400,
        'INCOMPLETE_GATEWAY_CONFIG'
      );
    }
    if (input.provider === 'stripe' && !resolveStripeFromRow(nextRow).isReady) {
      throw new GatewayConfigError(
        `Debes configurar la Secret Key de Stripe para el modo ${
          nextRow.mode === 'live' ? 'Producción' : 'Prueba'
        } antes de habilitar la pasarela.`,
        400,
        'INCOMPLETE_GATEWAY_CONFIG'
      );
    }
  }

  if (storageStatus === 'supabase') {
    const table = supabase.from('payment_gateways') as unknown as PaymentGatewaysTableLike;
    if (typeof table?.upsert !== 'function') {
      throw new GatewayConfigError(
        'Cliente de Supabase no disponible para guardar pasarelas.',
        503,
        'STORAGE_UNAVAILABLE'
      );
    }
    const { error } = await table.upsert(
      {
        provider: nextRow.provider,
        enabled: nextRow.enabled,
        mode: nextRow.mode,
        credentials_encrypted: nextRow.credentials_encrypted,
        settings: nextRow.settings,
        last_tested_at: nextRow.last_tested_at,
        last_test_status: nextRow.last_test_status,
        last_test_message: nextRow.last_test_message,
        updated_by: nextRow.updated_by,
        updated_at: nextRow.updated_at,
      },
      { onConflict: 'provider' }
    );
    if (error) {
      if (isMissingTableError(error)) {
        throw new GatewayConfigError(
          'Falta crear la tabla payment_gateways en Supabase. Ejecuta supabase/migrations/20261208_payment_gateways.sql.',
          503,
          'MIGRATION_REQUIRED'
        );
      }
      throw new GatewayConfigError(
        error.message || 'No se pudo guardar la configuración en Supabase.',
        500,
        'STORAGE_WRITE_ERROR'
      );
    }
  } else {
    getMemoryStore().set(input.provider, nextRow);
  }

  invalidateGatewayConfigCache();

  return {
    gateway: buildSanitizedView(input.provider, nextRow),
    updatedSecretFields,
    clearedSecretFields,
    storageStatus,
  };
}

export async function deleteGatewayConfig(provider: ManagedGatewayProvider): Promise<void> {
  if (!isManagedGatewayProvider(provider)) {
    throw new GatewayConfigError('Proveedor de pago no soportado.', 400, 'INVALID_PROVIDER');
  }

  const { storageStatus } = await loadAllRows();
  if (storageStatus === 'migration_required') {
    throw new GatewayConfigError(
      'Falta crear la tabla payment_gateways en Supabase. Ejecuta supabase/migrations/20261208_payment_gateways.sql.',
      503,
      'MIGRATION_REQUIRED'
    );
  }

  if (storageStatus === 'supabase') {
    const table = supabase.from('payment_gateways') as unknown as PaymentGatewaysTableLike;
    if (typeof table?.delete === 'function') {
      const { error } = await table.delete().eq('provider', provider);
      if (error) {
        if (isMissingTableError(error)) {
          throw new GatewayConfigError(
            'Falta crear la tabla payment_gateways en Supabase.',
            503,
            'MIGRATION_REQUIRED'
          );
        }
        throw new GatewayConfigError(
          error.message || 'No se pudo eliminar la configuración de la pasarela.',
          500,
          'STORAGE_DELETE_ERROR'
        );
      }
    }
  } else {
    getMemoryStore().delete(provider);
  }

  invalidateGatewayConfigCache();
}

async function persistLastTestResult(
  provider: ManagedGatewayProvider,
  status: GatewayTestStatus,
  message: string,
  testedAt: string
): Promise<void> {
  try {
    const { rows, storageStatus } = await loadAllRows();
    const existing = rows.get(provider);
    if (!existing) return;

    if (storageStatus === 'supabase') {
      const table = supabase.from('payment_gateways') as unknown as PaymentGatewaysTableLike;
      if (typeof table?.update === 'function') {
        await table
          .update({
            last_tested_at: testedAt,
            last_test_status: status,
            last_test_message: message,
            updated_at: testedAt,
          })
          .eq('provider', provider);
      }
    } else if (storageStatus === 'memory') {
      getMemoryStore().set(provider, {
        ...existing,
        last_tested_at: testedAt,
        last_test_status: status,
        last_test_message: message,
        updated_at: testedAt,
      });
    }
    invalidateGatewayConfigCache();
  } catch {
    // Non-blocking audit update
  }
}

function makeTimeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

export async function testGatewayConnection(
  input: TestGatewayInput
): Promise<GatewayConnectionTestResult> {
  if (!isManagedGatewayProvider(input.provider)) {
    throw new GatewayConfigError('Proveedor de pago no soportado.', 400, 'INVALID_PROVIDER');
  }

  const { rows } = await loadAllRows();
  const row = rows.get(input.provider);
  const mode: GatewayMode = isGatewayMode(input.mode)
    ? input.mode
    : row?.mode || getEnvDefaultMode(input.provider);
  const testedAt = new Date().toISOString();

  const pickSecret = (key: string, envFallback: string): string => {
    const candidate = input.secrets?.[key];
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed && !isMaskedPlaceholder(trimmed)) {
        validateCredentialFormat(input.provider, mode, key, trimmed);
        return trimmed;
      }
    }
    if (row) return readDecryptedSecret(row, mode, key);
    return envFallback;
  };

  let result: GatewayConnectionTestResult;

  if (input.provider === 'mercadopago') {
    const token = pickSecret('accessToken', process.env.MERCADOPAGO_ACCESS_TOKEN?.trim() || '');
    if (!token) {
      throw new GatewayConfigError(
        'Ingresa o guarda un Access Token de MercadoPago para probar la conexión.',
        400,
        'MISSING_CREDENTIALS'
      );
    }

    try {
      const res = await fetch('https://api.mercadopago.com/users/me', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: makeTimeoutSignal(CONNECTION_TEST_TIMEOUT_MS),
      });
      const data = (await res.json().catch(() => null)) as {
        id?: string | number;
        nickname?: string;
        site_id?: string;
        email?: string;
        tags?: string[];
        message?: string;
      } | null;

      if (!res.ok || !data?.id) {
        result = {
          ok: false,
          provider: 'mercadopago',
          mode,
          message:
            res.status === 401 || res.status === 403
              ? 'Access Token inválido o revocado por MercadoPago.'
              : data?.message || `MercadoPago respondió HTTP ${res.status}.`,
          testedAt,
        };
      } else {
        const isTestUser =
          token.startsWith('TEST-') ||
          (Array.isArray(data.tags) && data.tags.includes('test_user')) ||
          (typeof data.email === 'string' && data.email.endsWith('@testuser.com'));
        const label = [data.nickname || `ID ${data.id}`, data.site_id].filter(Boolean).join(' · ');
        result = {
          ok: true,
          provider: 'mercadopago',
          mode,
          detectedEnvironment: isTestUser ? 'test' : 'unknown',
          accountLabel: label,
          message: isTestUser
            ? `Conexión verificada con cuenta de prueba (${label}).`
            : `Conexión verificada correctamente con MercadoPago (${label}).`,
          testedAt,
        };
      }
    } catch {
      result = {
        ok: false,
        provider: 'mercadopago',
        mode,
        message: 'No se pudo contactar la API de MercadoPago (error de red o timeout).',
        testedAt,
      };
    }
  } else if (input.provider === 'lemonsqueezy') {
    const apiKey = pickSecret('apiKey', process.env.LEMONSQUEEZY_API_KEY?.trim() || '');
    if (!apiKey) {
      throw new GatewayConfigError(
        'Ingresa o guarda una API Key de Lemon Squeezy para probar la conexión.',
        400,
        'MISSING_CREDENTIALS'
      );
    }
    const mergedSettings = mergeSettings('lemonsqueezy', row?.settings || {}, input.settings);
    const slotCfg = extractLsModeSettings(mergedSettings, mode);
    const storeId = slotCfg.storeId || (!row ? process.env.LEMONSQUEEZY_STORE_ID?.trim() : '') || '';
    const endpoint = storeId
      ? `https://api.lemonsqueezy.com/v1/stores/${encodeURIComponent(storeId)}`
      : 'https://api.lemonsqueezy.com/v1/users/me';

    try {
      const res = await fetch(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/vnd.api+json',
        },
        cache: 'no-store',
        signal: makeTimeoutSignal(CONNECTION_TEST_TIMEOUT_MS),
      });
      const data = (await res.json().catch(() => null)) as {
        data?: {
          id?: string;
          attributes?: { name?: string; test_mode?: boolean };
        };
        errors?: Array<{ detail?: string }>;
      } | null;

      if (!res.ok || !data?.data?.id) {
        result = {
          ok: false,
          provider: 'lemonsqueezy',
          mode,
          message:
            res.status === 401
              ? 'API Key de Lemon Squeezy inválida.'
              : res.status === 404 && storeId
                ? `No se encontró la tienda Store ID "${storeId}" con esta API Key.`
                : data?.errors?.[0]?.detail || `Lemon Squeezy respondió HTTP ${res.status}.`,
          testedAt,
        };
      } else {
        const testMode = data.data.attributes?.test_mode;
        const label = data.data.attributes?.name || `ID ${data.data.id}`;
        result = {
          ok: true,
          provider: 'lemonsqueezy',
          mode,
          detectedEnvironment:
            typeof testMode === 'boolean' ? (testMode ? 'test' : 'live') : 'unknown',
          accountLabel: label,
          message: storeId
            ? `Tienda "${label}" verificada en Lemon Squeezy.`
            : `API Key verificada (${label}). Agrega un Store ID para validar la tienda.`,
          testedAt,
        };
      }
    } catch {
      result = {
        ok: false,
        provider: 'lemonsqueezy',
        mode,
        message: 'No se pudo contactar la API de Lemon Squeezy (error de red o timeout).',
        testedAt,
      };
    }
  } else {
    const secretKey = pickSecret('secretKey', process.env.STRIPE_SECRET_KEY?.trim() || '');
    if (!secretKey) {
      throw new GatewayConfigError(
        'Ingresa o guarda una Secret Key de Stripe para probar la conexión.',
        400,
        'MISSING_CREDENTIALS'
      );
    }

    try {
      const res = await fetch('https://api.stripe.com/v1/account', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
        },
        cache: 'no-store',
        signal: makeTimeoutSignal(CONNECTION_TEST_TIMEOUT_MS),
      });
      const data = (await res.json().catch(() => null)) as {
        id?: string;
        charges_enabled?: boolean;
        country?: string;
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.id) {
        result = {
          ok: false,
          provider: 'stripe',
          mode,
          message:
            res.status === 401
              ? 'Secret Key de Stripe inválida o revocada.'
              : data?.error?.message || `Stripe respondió HTTP ${res.status}.`,
          testedAt,
        };
      } else {
        const detected = secretKey.startsWith('sk_live_')
          ? 'live'
          : secretKey.startsWith('sk_test_')
            ? 'test'
            : 'unknown';
        const label = [data.id, data.country].filter(Boolean).join(' · ');
        result = {
          ok: true,
          provider: 'stripe',
          mode,
          detectedEnvironment: detected,
          accountLabel: label,
          message: `Cuenta Stripe verificada (${label}${
            data.charges_enabled === false ? ' · cobros pendientes de activación' : ''
          }).`,
          testedAt,
        };
      }
    } catch {
      result = {
        ok: false,
        provider: 'stripe',
        mode,
        message: 'No se pudo contactar la API de Stripe (error de red o timeout).',
        testedAt,
      };
    }
  }

  await persistLastTestResult(
    input.provider,
    result.ok ? 'ok' : 'error',
    result.message,
    testedAt
  );

  return result;
}
