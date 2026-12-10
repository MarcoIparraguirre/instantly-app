'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  Database,
  Eye,
  EyeOff,
  Lock,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { CollapsibleNotice, DismissibleBanner } from '@/components/ui/Notice';
import { useLanguage } from '@/context/LanguageContext';
import { useFeedback } from '@/context/FeedbackContext';
import type {
  GatewayConnectionTestResult,
  GatewayMode,
  GatewayStorageStatus,
  LemonSqueezyVariantSettings,
  ManagedGatewayProvider,
  SanitizedGatewayAdminView,
  SecretHint,
} from '@/core/billing/paymentGatewayConfig';

interface PaymentGatewaysPanelProps {
  onConfigChanged?: (activeCount: number) => void;
}

interface AdminGatewaysApiResponse {
  storageStatus: GatewayStorageStatus;
  encryptionKeyReady: boolean;
  sessionAuthEnforced: boolean;
  webhookBaseUrl: string;
  gateways: SanitizedGatewayAdminView[];
}

interface GatewayCardDraft {
  enabled: boolean;
  mode: GatewayMode;
  secrets: Record<string, string>;
  clearSecrets: string[];
  // MercadoPago settings
  mpFallbackRate: string;
  mpEnableRecurring: boolean;
  mpUseSandboxUrl: boolean;
  // Lemon Squeezy per-mode settings
  lsSettings: {
    test: LemonSqueezyVariantSettings;
    live: LemonSqueezyVariantSettings;
  };
}

interface ProviderMeta {
  id: ManagedGatewayProvider;
  name: string;
  currency: 'ARS' | 'USD';
  subtitleEs: string;
  subtitleEn: string;
  webhookQuery: string;
}

const PROVIDER_META: Record<ManagedGatewayProvider, ProviderMeta> = {
  mercadopago: {
    id: 'mercadopago',
    name: 'MercadoPago',
    currency: 'ARS',
    subtitleEs: 'Checkout Pro (Saldo MP, débito y crédito en pesos argentinos). Ideal para clientes en Argentina.',
    subtitleEn: 'Checkout Pro (MP wallet, debit & credit in ARS). Ideal for Argentine customers.',
    webhookQuery: '?provider=mercadopago',
  },
  lemonsqueezy: {
    id: 'lemonsqueezy',
    name: 'Lemon Squeezy',
    currency: 'USD',
    subtitleEs: 'Merchant of Record global en USD (permite cobrar internacionalmente sin LLC).',
    subtitleEn: 'Global USD Merchant of Record (international billing without a US LLC).',
    webhookQuery: '?provider=lemonsqueezy',
  },
  stripe: {
    id: 'stripe',
    name: 'Stripe Internacional',
    currency: 'USD',
    subtitleEs: 'Tarjetas internacionales y suscripciones recurrentes en USD (requiere entidad en país soportado, ej. LLC).',
    subtitleEn: 'International cards & recurring USD subscriptions (requires entity in a supported country).',
    webhookQuery: '',
  },
};

const LS_VARIANT_FIELDS: Array<{
  key: keyof LemonSqueezyVariantSettings;
  labelEs: string;
  labelEn: string;
  placeholder: string;
}> = [
  { key: 'variantStarter', labelEs: 'Starter Mensual', labelEn: 'Starter Monthly', placeholder: 'Ej. 412901' },
  { key: 'variantGrowth', labelEs: 'Growth Mensual', labelEn: 'Growth Monthly', placeholder: 'Ej. 412902' },
  { key: 'variantAgency', labelEs: 'Agency Mensual', labelEn: 'Agency Monthly', placeholder: 'Ej. 412903' },
  { key: 'variantStarterAnnual', labelEs: 'Starter Anual (-15%)', labelEn: 'Starter Annual (-15%)', placeholder: 'Ej. 412904' },
  { key: 'variantGrowthAnnual', labelEs: 'Growth Anual (-15%)', labelEn: 'Growth Annual (-15%)', placeholder: 'Ej. 412905' },
  { key: 'variantAgencyAnnual', labelEs: 'Agency Anual (-15%)', labelEn: 'Agency Annual (-15%)', placeholder: 'Ej. 412906' },
];

function extractLsBucket(raw: unknown): LemonSqueezyVariantSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const rec = raw as Record<string, unknown>;
  const pick = (k: string) => (typeof rec[k] === 'string' ? rec[k] : '');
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

function buildDraftFromView(view: SanitizedGatewayAdminView): GatewayCardDraft {
  const settings = view.settings || {};
  const rawRate = settings.fallbackUsdToArsRate;
  return {
    enabled: view.enabled,
    mode: view.mode,
    secrets: {},
    clearSecrets: [],
    mpFallbackRate:
      typeof rawRate === 'number' && Number.isFinite(rawRate) ? String(rawRate) : '1660',
    mpEnableRecurring: Boolean(settings.enableRecurring),
    mpUseSandboxUrl: Boolean(settings.useSandboxUrl),
    lsSettings: {
      test: extractLsBucket(settings.test),
      live: extractLsBucket(settings.live),
    },
  };
}

function formatDateShort(iso: string | null, locale: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(locale, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface SecretInputFieldProps {
  id: string;
  label: string;
  helper?: string;
  placeholder: string;
  value: string;
  hint: SecretHint | undefined;
  markedForClear: boolean;
  revealed: boolean;
  isEs: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
  onToggleReveal: () => void;
  onToggleClear: () => void;
}

function SecretInputField({
  id,
  label,
  helper,
  placeholder,
  value,
  hint,
  markedForClear,
  revealed,
  isEs,
  disabled,
  onChange,
  onToggleReveal,
  onToggleClear,
}: SecretInputFieldProps) {
  const isConfigured = Boolean(hint?.configured);
  const canClear = isConfigured && hint?.source === 'database';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label htmlFor={id} className="text-xs font-semibold text-[#14213D] flex items-center gap-1.5">
          <Lock className="w-3 h-3 text-[#6E8279]" />
          <span>{label}</span>
        </label>

        <div className="flex items-center gap-1.5">
          {markedForClear ? (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
              {isEs ? 'Se borrará al guardar' : 'Will clear on save'}
            </span>
          ) : isConfigured ? (
            <span
              className={`text-[10px] font-mono tabular-nums px-2 py-0.5 rounded border ${
                hint?.source === 'database'
                  ? 'bg-[#E6F6EE] text-[#143326] border-[#B3E2CA]'
                  : 'bg-[#ECF2EF] text-[#475D54] border-[#D6E2DC]'
              }`}
            >
              {hint?.source === 'database'
                ? `${isEs ? 'Cifrado' : 'Encrypted'} ${hint.hint}`
                : `${isEs ? 'Vía .env' : 'Via .env'} ${hint?.hint || ''}`}
            </span>
          ) : (
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
              {isEs ? 'Sin configurar' : 'Not set'}
            </span>
          )}

          {canClear && (
            <button
              type="button"
              disabled={disabled}
              onClick={onToggleClear}
              className="text-[10px] font-semibold text-[#475D54] hover:text-rose-700 underline cursor-pointer disabled:opacity-50"
            >
              {markedForClear ? (isEs ? 'Deshacer' : 'Undo') : isEs ? 'Borrar' : 'Clear'}
            </button>
          )}
        </div>
      </div>

      <div className="relative flex items-center">
        <input
          id={id}
          type={revealed ? 'text' : 'password'}
          autoComplete="new-password"
          spellCheck={false}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            isConfigured && !markedForClear
              ? isEs
                ? 'Pegar un valor nuevo para reemplazar (opcional)'
                : 'Paste new value to replace (optional)'
              : placeholder
          }
          className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:outline-none focus:ring-2 focus:ring-[#0D9E59]/20 rounded-lg pl-3 pr-10 py-2 text-xs font-mono text-[#14213D] placeholder:text-[#6E8279] disabled:opacity-55 transition"
        />
        <button
          type="button"
          disabled={disabled || !value}
          onClick={onToggleReveal}
          title={
            revealed
              ? isEs
                ? 'Ocultar texto ingresado'
                : 'Hide typed text'
              : isEs
                ? 'Ver texto ingresado'
                : 'Show typed text'
          }
          aria-label={
            revealed
              ? isEs
                ? 'Ocultar texto ingresado'
                : 'Hide typed text'
              : isEs
                ? 'Ver texto ingresado'
                : 'Show typed text'
          }
          className="absolute right-2 p-1 rounded text-[#6E8279] hover:text-[#14213D] disabled:opacity-30 cursor-pointer disabled:cursor-default transition"
        >
          {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>

      {helper && <p className="text-[11px] text-[#475D54] leading-relaxed">{helper}</p>}
    </div>
  );
}

export default function PaymentGatewaysPanel({ onConfigChanged }: PaymentGatewaysPanelProps) {
  const { language } = useLanguage();
  const { showToast, confirm } = useFeedback();
  const isEs = language === 'es';
  const locale = isEs ? 'es-AR' : 'en-US';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState<GatewayStorageStatus>('supabase');
  const [encryptionKeyReady, setEncryptionKeyReady] = useState<boolean>(true);
  const [sessionAuthEnforced, setSessionAuthEnforced] = useState<boolean>(false);
  const [webhookBaseUrl, setWebhookBaseUrl] = useState<string>('/api/billing/webhook');
  const [gateways, setGateways] = useState<SanitizedGatewayAdminView[]>([]);
  const [drafts, setDrafts] = useState<Record<ManagedGatewayProvider, GatewayCardDraft>>(
    {} as Record<ManagedGatewayProvider, GatewayCardDraft>
  );
  const [expanded, setExpanded] = useState<Record<ManagedGatewayProvider, boolean>>({
    mercadopago: true,
    lemonsqueezy: false,
    stripe: false,
  });
  const [revealedFields, setRevealedFields] = useState<Record<string, boolean>>({});
  const [savingProvider, setSavingProvider] = useState<ManagedGatewayProvider | null>(null);
  const [testingProvider, setTestingProvider] = useState<ManagedGatewayProvider | null>(null);
  const [resettingProvider, setResettingProvider] = useState<ManagedGatewayProvider | null>(null);
  const [copiedProvider, setCopiedProvider] = useState<ManagedGatewayProvider | null>(null);
  const [liveTestResults, setLiveTestResults] = useState<
    Partial<Record<ManagedGatewayProvider, GatewayConnectionTestResult>>
  >({});
  const [dismissedTestStatus, setDismissedTestStatus] = useState<
    Partial<Record<ManagedGatewayProvider, boolean>>
  >({});
  const [dismissedAuthReminder, setDismissedAuthReminder] = useState<boolean>(false);
  const [cardErrors, setCardErrors] = useState<Partial<Record<ManagedGatewayProvider, string>>>({});
  const onConfigChangedRef = useRef(onConfigChanged);
  useEffect(() => {
    onConfigChangedRef.current = onConfigChanged;
  }, [onConfigChanged]);

  const loadGateways = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/admin/payment-gateways', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as Partial<AdminGatewaysApiResponse> & {
        error?: string;
      };
      if (!res.ok) {
        setLoadError(
          data?.error ||
            (isEs
              ? 'No se pudo cargar la configuración de pasarelas de pago.'
              : 'Could not load payment gateway settings.')
        );
        return;
      }

      const list = Array.isArray(data.gateways) ? data.gateways : [];
      setStorageStatus(data.storageStatus || 'supabase');
      setEncryptionKeyReady(Boolean(data.encryptionKeyReady));
      setSessionAuthEnforced(Boolean(data.sessionAuthEnforced));
      if (typeof data.webhookBaseUrl === 'string' && data.webhookBaseUrl) {
        setWebhookBaseUrl(data.webhookBaseUrl);
      }
      setGateways(list);

      const nextDrafts = {} as Record<ManagedGatewayProvider, GatewayCardDraft>;
      for (const item of list) {
        nextDrafts[item.provider] = buildDraftFromView(item);
      }
      setDrafts(nextDrafts);
      onConfigChangedRef.current?.(list.filter((g) => g.isReady).length);
    } catch {
      setLoadError(
        isEs
          ? 'Error de red al consultar /api/admin/payment-gateways.'
          : 'Network error loading payment gateway settings.'
      );
    } finally {
      setLoading(false);
    }
  }, [isEs]);

  useEffect(() => {
    let active = true;
    const loadInitial = async () => {
      try {
        const res = await fetch('/api/admin/payment-gateways', { cache: 'no-store' });
        const data = (await res.json().catch(() => ({}))) as Partial<AdminGatewaysApiResponse> & {
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setLoadError(
            data?.error ||
              (isEs
                ? 'No se pudo cargar la configuración de pasarelas de pago.'
                : 'Could not load payment gateway settings.')
          );
          return;
        }

        const list = Array.isArray(data.gateways) ? data.gateways : [];
        setStorageStatus(data.storageStatus || 'supabase');
        setEncryptionKeyReady(Boolean(data.encryptionKeyReady));
        setSessionAuthEnforced(Boolean(data.sessionAuthEnforced));
        if (typeof data.webhookBaseUrl === 'string' && data.webhookBaseUrl) {
          setWebhookBaseUrl(data.webhookBaseUrl);
        }
        setGateways(list);

        const nextDrafts = {} as Record<ManagedGatewayProvider, GatewayCardDraft>;
        for (const item of list) {
          nextDrafts[item.provider] = buildDraftFromView(item);
        }
        setDrafts(nextDrafts);
        onConfigChangedRef.current?.(list.filter((g) => g.isReady).length);
      } catch {
        if (!active) return;
        setLoadError(
          isEs
            ? 'Error de red al consultar /api/admin/payment-gateways.'
            : 'Network error loading payment gateway settings.'
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadInitial();
    return () => {
      active = false;
    };
  }, [isEs]);

  const updateDraft = (
    provider: ManagedGatewayProvider,
    updater: (prev: GatewayCardDraft) => GatewayCardDraft
  ) => {
    setDrafts((prev) => {
      const current = prev[provider];
      if (!current) return prev;
      return { ...prev, [provider]: updater(current) };
    });
    setCardErrors((prev) => ({ ...prev, [provider]: undefined }));
  };

  const buildSettingsPayload = (
    provider: ManagedGatewayProvider,
    draft: GatewayCardDraft
  ): Record<string, unknown> => {
    if (provider === 'mercadopago') {
      const trimmedRate = draft.mpFallbackRate.trim();
      return {
        fallbackUsdToArsRate: trimmedRate ? Number(trimmedRate) : null,
        enableRecurring: draft.mpEnableRecurring,
        useSandboxUrl: draft.mpUseSandboxUrl,
      };
    }
    if (provider === 'lemonsqueezy') {
      return {
        test: draft.lsSettings.test,
        live: draft.lsSettings.live,
      };
    }
    return {};
  };

  const handleSave = async (provider: ManagedGatewayProvider) => {
    const draft = drafts[provider];
    if (!draft) return;

    setSavingProvider(provider);
    setCardErrors((prev) => ({ ...prev, [provider]: undefined }));

    try {
      const res = await fetch('/api/admin/payment-gateways', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          enabled: draft.enabled,
          mode: draft.mode,
          targetMode: draft.mode,
          secrets: draft.secrets,
          clearSecrets: draft.clearSecrets,
          settings: buildSettingsPayload(provider, draft),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        gateway?: SanitizedGatewayAdminView;
        error?: string;
      };

      if (!res.ok || !data.gateway) {
        const msg =
          data?.error ||
          (isEs ? 'No se pudo guardar la configuración.' : 'Failed to save configuration.');
        setCardErrors((prev) => ({ ...prev, [provider]: msg }));
        showToast(msg, 'error');
        return;
      }

      const saved = data.gateway;
      setGateways((prev) => {
        const updated = prev.map((g) => (g.provider === provider ? saved : g));
        onConfigChangedRef.current?.(updated.filter((g) => g.isReady).length);
        return updated;
      });
      setDrafts((prev) => ({ ...prev, [provider]: buildDraftFromView(saved) }));
      setRevealedFields((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          if (k.startsWith(`${provider}:`)) delete next[k];
        }
        return next;
      });

      showToast(
        isEs
          ? `${PROVIDER_META[provider].name} guardado y cifrado correctamente (${
              saved.enabled
                ? saved.mode === 'live'
                  ? 'Activa · Producción'
                  : 'Activa · Prueba'
                : 'Deshabilitada'
            }).`
          : `${PROVIDER_META[provider].name} saved and encrypted cleanly.`,
        'success'
      );
    } catch {
      const msg = isEs ? 'Error de red al guardar pasarela.' : 'Network error saving gateway.';
      setCardErrors((prev) => ({ ...prev, [provider]: msg }));
      showToast(msg, 'error');
    } finally {
      setSavingProvider(null);
    }
  };

  const handleTest = async (provider: ManagedGatewayProvider) => {
    const draft = drafts[provider];
    if (!draft) return;

    setTestingProvider(provider);
    setCardErrors((prev) => ({ ...prev, [provider]: undefined }));
    setDismissedTestStatus((prev) => ({ ...prev, [provider]: false }));

    try {
      const res = await fetch('/api/admin/payment-gateways/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          mode: draft.mode,
          secrets: draft.secrets,
          settings: buildSettingsPayload(provider, draft),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<GatewayConnectionTestResult> & {
        error?: string;
      };

      if (!res.ok) {
        const msg =
          data?.error || (isEs ? 'No se pudo ejecutar la prueba.' : 'Connection test failed.');
        setCardErrors((prev) => ({ ...prev, [provider]: msg }));
        showToast(msg, 'error');
        return;
      }

      const testResult: GatewayConnectionTestResult = {
        ok: Boolean(data.ok),
        provider,
        mode: draft.mode,
        detectedEnvironment: data.detectedEnvironment,
        accountLabel: data.accountLabel,
        message: data.message || '',
        testedAt: data.testedAt || new Date().toISOString(),
      };
      setLiveTestResults((prev) => ({ ...prev, [provider]: testResult }));
      setGateways((prev) =>
        prev.map((g) =>
          g.provider === provider
            ? {
                ...g,
                lastTestedAt: testResult.testedAt,
                lastTestStatus: testResult.ok ? 'ok' : 'error',
                lastTestMessage: testResult.message,
              }
            : g
        )
      );

      showToast(testResult.message, testResult.ok ? 'success' : 'error');
    } catch {
      const msg = isEs ? 'Error de red al probar conexión.' : 'Network error testing connection.';
      setCardErrors((prev) => ({ ...prev, [provider]: msg }));
      showToast(msg, 'error');
    } finally {
      setTestingProvider(null);
    }
  };

  const handleReset = async (provider: ManagedGatewayProvider) => {
    const meta = PROVIDER_META[provider];
    const ok = await confirm({
      title: isEs ? `Restablecer ${meta.name}` : `Reset ${meta.name}`,
      description: isEs
        ? `Se eliminarán todas las credenciales cifradas guardadas en la base de datos para ${meta.name} (tanto Prueba como Producción) y la pasarela quedará deshabilitada.`
        : `This removes all encrypted credentials saved in the database for ${meta.name} (both Test and Live) and disables the gateway.`,
      confirmLabel: isEs ? 'Eliminar credenciales' : 'Remove credentials',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;

    setResettingProvider(provider);
    try {
      const res = await fetch(`/api/admin/payment-gateways?provider=${encodeURIComponent(provider)}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        showToast(
          data?.error || (isEs ? 'No se pudo restablecer la pasarela.' : 'Reset failed.'),
          'error'
        );
        return;
      }
      setLiveTestResults((prev) => ({ ...prev, [provider]: undefined }));
      await loadGateways();
      showToast(
        isEs
          ? `Credenciales de ${meta.name} eliminadas de la base de datos.`
          : `${meta.name} credentials removed from database.`,
        'success'
      );
    } catch {
      showToast(isEs ? 'Error de red.' : 'Network error.', 'error');
    } finally {
      setResettingProvider(null);
    }
  };

  const handleCopyWebhook = async (provider: ManagedGatewayProvider) => {
    const url = `${webhookBaseUrl}${PROVIDER_META[provider].webhookQuery}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedProvider(provider);
      showToast(isEs ? 'Webhook URL copiada' : 'Webhook URL copied', 'success');
      setTimeout(() => setCopiedProvider(null), 2000);
    } catch {
      showToast(isEs ? 'No se pudo copiar al portapapeles' : 'Copy failed', 'error');
    }
  };

  const activeCount = gateways.filter((g) => g.isReady).length;

  return (
    <div className="space-y-5">
      {/* Top Security & Storage Readiness Strip */}
      <div className="bg-white border border-[#D6E2DC] shadow-sm rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[11px] font-semibold ${
              encryptionKeyReady
                ? 'bg-[#E6F6EE] text-[#143326] border-[#B3E2CA]'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {encryptionKeyReady ? (
              <ShieldCheck className="w-3.5 h-3.5 text-[#0D9E59]" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 text-amber-700" />
            )}
            <span>
              {encryptionKeyReady
                ? isEs
                  ? 'Cifrado AES-256-GCM activo'
                  : 'AES-256-GCM encryption active'
                : isEs
                  ? 'ENCRYPTION_KEY por defecto (dev)'
                  : 'Default ENCRYPTION_KEY (dev)'}
            </span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-[11px] font-semibold ${
              storageStatus === 'supabase'
                ? 'bg-[#E6F6EE] text-[#143326] border-[#B3E2CA]'
                : storageStatus === 'migration_required'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-[#ECF2EF] text-[#475D54] border-[#D6E2DC]'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>
              {storageStatus === 'supabase'
                ? isEs
                  ? 'Almacenamiento: Supabase (service_role)'
                  : 'Storage: Supabase (service_role)'
                : storageStatus === 'migration_required'
                  ? isEs
                    ? 'Migración SQL pendiente'
                    : 'SQL migration required'
                  : isEs
                    ? 'Memoria local (sin Supabase)'
                    : 'Local memory (no Supabase)'}
            </span>
          </span>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border bg-[#F5F8F6] border-[#D6E2DC] text-[#14213D] font-mono tabular-nums text-[11px] font-semibold">
            <CreditCard className="w-3.5 h-3.5 text-[#475D54]" />
            <span>
              {isEs ? `${activeCount}/3 activas en Facturación` : `${activeCount}/3 live in Billing`}
            </span>
          </span>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadGateways()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] text-xs font-semibold text-[#14213D] transition cursor-pointer disabled:opacity-50 self-start lg:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{isEs ? 'Actualizar' : 'Refresh'}</span>
        </button>
      </div>

      {/* Dismissible production reminder when session auth is not enforced */}
      {!loading && !sessionAuthEnforced && !dismissedAuthReminder && (
        <DismissibleBanner
          variant="warning"
          onDismiss={() => setDismissedAuthReminder(true)}
          closeLabel={isEs ? 'Cerrar recordatorio' : 'Dismiss reminder'}
        >
          {isEs
            ? 'Recordatorio para producción: configura ENFORCE_SESSION_AUTH=true en tu servidor para exigir sesión firmada en todas las rutas /api/*.'
            : 'Production reminder: set ENFORCE_SESSION_AUTH=true on your server to enforce signed sessions across all /api/* routes.'}
        </DismissibleBanner>
      )}

      {/* Collapsible persistent security explanation (visible by default, collapsible) */}
      <CollapsibleNotice
        title={
          isEs
            ? 'Almacenamiento cifrado de solo escritura (write-only)'
            : 'Write-only encrypted credential storage'
        }
        variant="info"
        defaultOpen={true}
        storageKey="sendipides_notice_gateways_security"
        icon={<Lock className="w-4 h-4 text-[#0D9E59]" aria-hidden="true" />}
        collapseLabel={isEs ? 'Ocultar' : 'Hide'}
        expandLabel={isEs ? 'Mostrar' : 'Show'}
      >
        {isEs
          ? 'Las credenciales son de solo escritura (write-only): se cifran en el servidor con AES-256-GCM antes de guardarse en Supabase y nunca vuelven al navegador. Cada cambio impacta en vivo sin redeploy y queda registrado en audit_logs.'
          : 'Credentials are strictly write-only: encrypted server-side with AES-256-GCM before storage in Supabase and never returned to the browser. Changes take effect immediately without redeploys and are logged in audit_logs.'}
      </CollapsibleNotice>

      {/* Collapsible SQL migration notice when payment_gateways table is missing */}
      {storageStatus === 'migration_required' && (
        <CollapsibleNotice
          title={
            isEs
              ? 'Falta ejecutar la migración SQL de pasarelas en Supabase'
              : 'Supabase payment_gateways SQL migration required'
          }
          variant="warning"
          defaultOpen={true}
          storageKey="sendipides_notice_gateways_migration"
          icon={<ShieldAlert className="w-4 h-4 text-amber-700" aria-hidden="true" />}
          collapseLabel={isEs ? 'Ocultar' : 'Hide'}
          expandLabel={isEs ? 'Mostrar' : 'Show'}
        >
          {isEs
            ? 'La tabla payment_gateways todavía no existe en tu schema de Supabase. Ejecuta '
            : 'The payment_gateways table does not exist yet in your Supabase schema. Run '}
          <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded border border-amber-300 text-[11px]">
            supabase/migrations/20261208_payment_gateways.sql
          </code>
          {isEs
            ? ' (y 20261208_billing_hardening.sql) una sola vez en el SQL Editor de Supabase y haz clic en Actualizar.'
            : ' once in the Supabase SQL Editor, then click Refresh.'}
        </CollapsibleNotice>
      )}

      {loadError && (
        <DismissibleBanner
          variant="error"
          onDismiss={() => setLoadError(null)}
          closeLabel={isEs ? 'Cerrar' : 'Dismiss'}
        >
          {loadError}
        </DismissibleBanner>
      )}

      {loading && gateways.length === 0 ? (
        <div className="bg-white border border-[#D6E2DC] rounded-xl p-10 text-center text-xs text-[#475D54]">
          {isEs ? 'Cargando pasarelas de pago...' : 'Loading payment gateways...'}
        </div>
      ) : (
        <div className="space-y-4">
          {gateways.map((view) => {
            const meta = PROVIDER_META[view.provider];
            const draft = drafts[view.provider];
            if (!draft) return null;

            const isOpen = expanded[view.provider];
            const isBusy =
              savingProvider === view.provider ||
              testingProvider === view.provider ||
              resettingProvider === view.provider;
            const slotHints = view.secrets[draft.mode] || {};
            const webhookUrl = `${webhookBaseUrl}${meta.webhookQuery}`;
            const testResult = liveTestResults[view.provider];
            const lastStatus = testResult ? (testResult.ok ? 'ok' : 'error') : view.lastTestStatus;
            const lastMessage = testResult ? testResult.message : view.lastTestMessage;
            const lastTime = testResult ? testResult.testedAt : view.lastTestedAt;
            const cardErr = cardErrors[view.provider];

            return (
              <div
                key={view.provider}
                className="bg-white border border-[#D6E2DC] shadow-sm rounded-xl overflow-hidden"
              >
                {/* Card Header */}
                <div className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white">
                  <button
                    type="button"
                    onClick={() =>
                      setExpanded((prev) => ({ ...prev, [view.provider]: !prev[view.provider] }))
                    }
                    className="flex items-start gap-3 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <span className="mt-0.5 font-mono tabular-nums text-[10px] font-bold px-2 py-0.5 rounded bg-[#ECF2EF] border border-[#D6E2DC] text-[#14213D] shrink-0">
                      {meta.currency}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-[#14213D]">{meta.name}</h3>
                        {view.isReady ? (
                          <span
                            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg border ${
                              view.mode === 'live'
                                ? 'bg-[#E6F6EE] text-[#143326] border-[#B3E2CA]'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {view.mode === 'live'
                              ? isEs
                                ? 'Activa · Producción'
                                : 'Active · Live'
                              : isEs
                                ? 'Activa · Prueba'
                                : 'Active · Test'}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-[#ECF2EF] text-[#475D54] border border-[#D6E2DC]">
                            {isEs ? 'Deshabilitada' : 'Disabled'}
                          </span>
                        )}
                        {view.source === 'env' && (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-lg bg-[#F5F8F6] text-[#475D54] border border-[#D6E2DC]">
                            {isEs ? 'Origen: .env' : 'Source: .env'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#475D54] mt-0.5">
                        {isEs ? meta.subtitleEs : meta.subtitleEn}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    {/* Accessible enable/disable toggle */}
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold text-[#475D54]">
                        {draft.enabled
                          ? isEs
                            ? 'Habilitada'
                            : 'Enabled'
                          : isEs
                            ? 'Apagada'
                            : 'Off'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={draft.enabled}
                        aria-label={`${isEs ? 'Habilitar' : 'Enable'} ${meta.name}`}
                        disabled={isBusy}
                        onClick={() => {
                          setExpanded((prev) => ({ ...prev, [view.provider]: true }));
                          updateDraft(view.provider, (d) => ({ ...d, enabled: !d.enabled }));
                        }}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                          draft.enabled
                            ? 'bg-[#0D9E59] border-[#0A844A]'
                            : 'bg-[#ECF2EF] border-[#D6E2DC]'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                            draft.enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [view.provider]: !prev[view.provider] }))
                      }
                      aria-label={isOpen ? 'Colapsar' : 'Expandir'}
                      className="p-1.5 rounded-lg hover:bg-[#ECF2EF] text-[#475D54] cursor-pointer transition"
                    >
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Expandable Configuration Body */}
                {isOpen && (
                  <div className="px-5 pb-5 pt-4 border-t border-[#D6E2DC] bg-[#F5F8F6]/50 space-y-5">
                    {/* Environment Mode Switch (Test vs Live independent slots) */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-[#D6E2DC] rounded-xl p-3.5">
                      <div>
                        <div className="text-xs font-bold text-[#14213D]">
                          {isEs ? 'Ambiente activo y slot de credenciales' : 'Active environment & credential slot'}
                        </div>
                        <p className="text-[11px] text-[#475D54] mt-0.5">
                          {isEs
                            ? 'Las credenciales de Prueba y Producción se guardan por separado para evitar mezclas.'
                            : 'Test and Live credentials are stored independently to prevent accidental mix-ups.'}
                        </p>
                      </div>

                      <div className="flex items-center bg-[#ECF2EF] border border-[#D6E2DC] rounded-lg p-1 shrink-0 self-start sm:self-auto">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            updateDraft(view.provider, (d) => ({
                              ...d,
                              mode: 'test',
                              secrets: {},
                              clearSecrets: [],
                            }))
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                            draft.mode === 'test'
                              ? 'bg-amber-600 text-white shadow-sm'
                              : 'text-[#475D54] hover:text-[#14213D]'
                          }`}
                        >
                          {isEs ? 'Modo Prueba' : 'Test Mode'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            updateDraft(view.provider, (d) => ({
                              ...d,
                              mode: 'live',
                              secrets: {},
                              clearSecrets: [],
                            }))
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                            draft.mode === 'live'
                              ? 'bg-[#14213D] text-white shadow-sm'
                              : 'text-[#475D54] hover:text-[#14213D]'
                          }`}
                        >
                          {isEs ? 'Producción' : 'Live Mode'}
                        </button>
                      </div>
                    </div>

                    {cardErr && (
                      <DismissibleBanner
                        variant="error"
                        onDismiss={() =>
                          setCardErrors((prev) => ({ ...prev, [view.provider]: undefined }))
                        }
                        closeLabel={isEs ? 'Cerrar' : 'Dismiss'}
                      >
                        {cardErr}
                      </DismissibleBanner>
                    )}

                    {/* Provider-specific fields */}
                    {view.provider === 'mercadopago' && (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 bg-white border border-[#D6E2DC] rounded-xl p-4">
                        <SecretInputField
                          id={`mp-token-${draft.mode}`}
                          label={`Access Token (${draft.mode === 'live' ? 'Producción' : 'Prueba'})`}
                          helper={
                            isEs
                              ? 'En MercadoPago Developers → Credenciales, copia el Access Token (campo oculto con puntos). No uses la Public Key.'
                              : 'In MercadoPago Developers → Credentials, copy the masked Access Token (not the Public Key).'
                          }
                          placeholder="APP_USR-..."
                          value={draft.secrets.accessToken || ''}
                          hint={slotHints.accessToken}
                          markedForClear={draft.clearSecrets.includes('accessToken')}
                          revealed={Boolean(revealedFields['mercadopago:accessToken'])}
                          isEs={isEs}
                          disabled={isBusy}
                          onChange={(val) =>
                            updateDraft('mercadopago', (d) => ({
                              ...d,
                              secrets: { ...d.secrets, accessToken: val },
                              clearSecrets: d.clearSecrets.filter((k) => k !== 'accessToken'),
                            }))
                          }
                          onToggleReveal={() =>
                            setRevealedFields((prev) => ({
                              ...prev,
                              'mercadopago:accessToken': !prev['mercadopago:accessToken'],
                            }))
                          }
                          onToggleClear={() =>
                            updateDraft('mercadopago', (d) => ({
                              ...d,
                              secrets: { ...d.secrets, accessToken: '' },
                              clearSecrets: d.clearSecrets.includes('accessToken')
                                ? d.clearSecrets.filter((k) => k !== 'accessToken')
                                : [...d.clearSecrets, 'accessToken'],
                            }))
                          }
                        />

                        <SecretInputField
                          id={`mp-webhook-${draft.mode}`}
                          label={`Webhook Secret (${draft.mode === 'live' ? 'Producción' : 'Prueba'})`}
                          helper={
                            isEs
                              ? 'Clave secreta de "Configuración de webhooks". Opcional en localhost; obligatoria en producción HTTPS.'
                              : 'Secret signature from MercadoPago Webhooks panel. Optional on localhost; required in HTTPS production.'
                          }
                          placeholder="Clave secreta de firma HMAC"
                          value={draft.secrets.webhookSecret || ''}
                          hint={slotHints.webhookSecret}
                          markedForClear={draft.clearSecrets.includes('webhookSecret')}
                          revealed={Boolean(revealedFields['mercadopago:webhookSecret'])}
                          isEs={isEs}
                          disabled={isBusy}
                          onChange={(val) =>
                            updateDraft('mercadopago', (d) => ({
                              ...d,
                              secrets: { ...d.secrets, webhookSecret: val },
                              clearSecrets: d.clearSecrets.filter((k) => k !== 'webhookSecret'),
                            }))
                          }
                          onToggleReveal={() =>
                            setRevealedFields((prev) => ({
                              ...prev,
                              'mercadopago:webhookSecret': !prev['mercadopago:webhookSecret'],
                            }))
                          }
                          onToggleClear={() =>
                            updateDraft('mercadopago', (d) => ({
                              ...d,
                              secrets: { ...d.secrets, webhookSecret: '' },
                              clearSecrets: d.clearSecrets.includes('webhookSecret')
                                ? d.clearSecrets.filter((k) => k !== 'webhookSecret')
                                : [...d.clearSecrets, 'webhookSecret'],
                            }))
                          }
                        />

                        <div className="space-y-1.5">
                          <label
                            htmlFor="mp-fallback-rate"
                            className="text-xs font-semibold text-[#14213D]"
                          >
                            {isEs
                              ? 'Tipo de cambio base de respaldo (1 USD → ARS)'
                              : 'Fallback base exchange rate (1 USD → ARS)'}
                          </label>
                          <input
                            id="mp-fallback-rate"
                            type="number"
                            min={100}
                            max={100000}
                            step="0.5"
                            disabled={isBusy}
                            value={draft.mpFallbackRate}
                            onChange={(e) =>
                              updateDraft('mercadopago', (d) => ({
                                ...d,
                                mpFallbackRate: e.target.value,
                              }))
                            }
                            className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:outline-none rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[#14213D]"
                          />
                          <p className="text-[11px] text-[#475D54]">
                            {isEs
                              ? 'Solo se usa si fallan las consultas en vivo de cotización (se suma +5% de cobertura).'
                              : 'Used only if live FX endpoints fail (+5% spread applied).'}
                          </p>
                        </div>

                        <div className="space-y-2.5 pt-1">
                          <label className="flex items-start gap-2.5 text-xs text-[#14213D] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              disabled={isBusy}
                              checked={draft.mpUseSandboxUrl}
                              onChange={(e) =>
                                updateDraft('mercadopago', (d) => ({
                                  ...d,
                                  mpUseSandboxUrl: e.target.checked,
                                }))
                              }
                              className="mt-0.5 w-4 h-4 accent-[#0D9E59] cursor-pointer"
                            />
                            <span>
                              <span className="font-semibold">
                                {isEs ? 'Preferir sandbox_init_point (legacy)' : 'Prefer sandbox_init_point (legacy)'}
                              </span>
                              <span className="block text-[11px] text-[#475D54]">
                                {isEs
                                  ? 'Déjalo desmarcado para credenciales APP_USR de prueba actuales.'
                                  : 'Leave unchecked for modern APP_USR test credentials.'}
                              </span>
                            </span>
                          </label>

                          <label className="flex items-start gap-2.5 text-xs text-[#14213D] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              disabled={isBusy}
                              checked={draft.mpEnableRecurring}
                              onChange={(e) =>
                                updateDraft('mercadopago', (d) => ({
                                  ...d,
                                  mpEnableRecurring: e.target.checked,
                                }))
                              }
                              className="mt-0.5 w-4 h-4 accent-[#0D9E59] cursor-pointer"
                            />
                            <span>
                              <span className="font-semibold">
                                {isEs
                                  ? 'Mostrar opción de débito automático (/preapproval)'
                                  : 'Show automatic recurring debit option (/preapproval)'}
                              </span>
                              <span className="block text-[11px] text-[#475D54]">
                                {isEs
                                  ? 'Actívalo solo si habilitaste Suscripciones en tu app de MercadoPago.'
                                  : 'Enable only if Subscriptions are configured in your MercadoPago app.'}
                              </span>
                            </span>
                          </label>
                        </div>
                      </div>
                    )}

                    {view.provider === 'lemonsqueezy' && (
                      <div className="bg-white border border-[#D6E2DC] rounded-xl p-4 space-y-4">
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                          <SecretInputField
                            id={`ls-key-${draft.mode}`}
                            label={`API Key (${draft.mode === 'live' ? 'Producción' : 'Prueba'})`}
                            placeholder="eyJ..."
                            value={draft.secrets.apiKey || ''}
                            hint={slotHints.apiKey}
                            markedForClear={draft.clearSecrets.includes('apiKey')}
                            revealed={Boolean(revealedFields['lemonsqueezy:apiKey'])}
                            isEs={isEs}
                            disabled={isBusy}
                            onChange={(val) =>
                              updateDraft('lemonsqueezy', (d) => ({
                                ...d,
                                secrets: { ...d.secrets, apiKey: val },
                                clearSecrets: d.clearSecrets.filter((k) => k !== 'apiKey'),
                              }))
                            }
                            onToggleReveal={() =>
                              setRevealedFields((prev) => ({
                                ...prev,
                                'lemonsqueezy:apiKey': !prev['lemonsqueezy:apiKey'],
                              }))
                            }
                            onToggleClear={() =>
                              updateDraft('lemonsqueezy', (d) => ({
                                ...d,
                                secrets: { ...d.secrets, apiKey: '' },
                                clearSecrets: d.clearSecrets.includes('apiKey')
                                  ? d.clearSecrets.filter((k) => k !== 'apiKey')
                                  : [...d.clearSecrets, 'apiKey'],
                              }))
                            }
                          />

                          <SecretInputField
                            id={`ls-webhook-${draft.mode}`}
                            label={`Webhook Secret (${draft.mode === 'live' ? 'Producción' : 'Prueba'})`}
                            placeholder="Signing secret"
                            value={draft.secrets.webhookSecret || ''}
                            hint={slotHints.webhookSecret}
                            markedForClear={draft.clearSecrets.includes('webhookSecret')}
                            revealed={Boolean(revealedFields['lemonsqueezy:webhookSecret'])}
                            isEs={isEs}
                            disabled={isBusy}
                            onChange={(val) =>
                              updateDraft('lemonsqueezy', (d) => ({
                                ...d,
                                secrets: { ...d.secrets, webhookSecret: val },
                                clearSecrets: d.clearSecrets.filter((k) => k !== 'webhookSecret'),
                              }))
                            }
                            onToggleReveal={() =>
                              setRevealedFields((prev) => ({
                                ...prev,
                                'lemonsqueezy:webhookSecret': !prev['lemonsqueezy:webhookSecret'],
                              }))
                            }
                            onToggleClear={() =>
                              updateDraft('lemonsqueezy', (d) => ({
                                ...d,
                                secrets: { ...d.secrets, webhookSecret: '' },
                                clearSecrets: d.clearSecrets.includes('webhookSecret')
                                  ? d.clearSecrets.filter((k) => k !== 'webhookSecret')
                                  : [...d.clearSecrets, 'webhookSecret'],
                              }))
                            }
                          />

                          <div className="space-y-1.5">
                            <label
                              htmlFor={`ls-store-${draft.mode}`}
                              className="text-xs font-semibold text-[#14213D]"
                            >
                              {`Store ID (${draft.mode === 'live' ? 'Producción' : 'Prueba'})`}
                            </label>
                            <input
                              id={`ls-store-${draft.mode}`}
                              type="text"
                              disabled={isBusy}
                              placeholder="Ej. 104521"
                              value={draft.lsSettings[draft.mode].storeId || ''}
                              onChange={(e) =>
                                updateDraft('lemonsqueezy', (d) => ({
                                  ...d,
                                  lsSettings: {
                                    ...d.lsSettings,
                                    [d.mode]: {
                                      ...d.lsSettings[d.mode],
                                      storeId: e.target.value,
                                    },
                                  },
                                }))
                              }
                              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:outline-none rounded-lg px-3 py-2 text-xs font-mono text-[#14213D]"
                            />
                          </div>
                        </div>

                        <div className="pt-3 border-t border-[#D6E2DC]">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#475D54] mb-2.5">
                            {isEs
                              ? `Variant IDs (${draft.mode === 'live' ? 'Producción' : 'Prueba'})`
                              : `Variant IDs (${draft.mode === 'live' ? 'Live' : 'Test'})`}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {LS_VARIANT_FIELDS.map((field) => (
                              <div key={field.key} className="space-y-1">
                                <label
                                  htmlFor={`ls-${field.key}-${draft.mode}`}
                                  className="text-[11px] font-semibold text-[#14213D]"
                                >
                                  {isEs ? field.labelEs : field.labelEn}
                                </label>
                                <input
                                  id={`ls-${field.key}-${draft.mode}`}
                                  type="text"
                                  disabled={isBusy}
                                  placeholder={field.placeholder}
                                  value={draft.lsSettings[draft.mode][field.key] || ''}
                                  onChange={(e) =>
                                    updateDraft('lemonsqueezy', (d) => ({
                                      ...d,
                                      lsSettings: {
                                        ...d.lsSettings,
                                        [d.mode]: {
                                          ...d.lsSettings[d.mode],
                                          [field.key]: e.target.value,
                                        },
                                      },
                                    }))
                                  }
                                  className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:outline-none rounded-lg px-3 py-1.5 text-xs font-mono text-[#14213D]"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {view.provider === 'stripe' && (
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 bg-white border border-[#D6E2DC] rounded-xl p-4">
                        <SecretInputField
                          id={`stripe-key-${draft.mode}`}
                          label={`Secret Key (${draft.mode === 'live' ? 'sk_live_...' : 'sk_test_...'})`}
                          helper={
                            isEs
                              ? 'Validamos automáticamente que el prefijo coincida con el modo seleccionado.'
                              : 'Key prefix is validated automatically against the selected mode.'
                          }
                          placeholder={draft.mode === 'live' ? 'sk_live_...' : 'sk_test_...'}
                          value={draft.secrets.secretKey || ''}
                          hint={slotHints.secretKey}
                          markedForClear={draft.clearSecrets.includes('secretKey')}
                          revealed={Boolean(revealedFields['stripe:secretKey'])}
                          isEs={isEs}
                          disabled={isBusy}
                          onChange={(val) =>
                            updateDraft('stripe', (d) => ({
                              ...d,
                              secrets: { ...d.secrets, secretKey: val },
                              clearSecrets: d.clearSecrets.filter((k) => k !== 'secretKey'),
                            }))
                          }
                          onToggleReveal={() =>
                            setRevealedFields((prev) => ({
                              ...prev,
                              'stripe:secretKey': !prev['stripe:secretKey'],
                            }))
                          }
                          onToggleClear={() =>
                            updateDraft('stripe', (d) => ({
                              ...d,
                              secrets: { ...d.secrets, secretKey: '' },
                              clearSecrets: d.clearSecrets.includes('secretKey')
                                ? d.clearSecrets.filter((k) => k !== 'secretKey')
                                : [...d.clearSecrets, 'secretKey'],
                            }))
                          }
                        />

                        <SecretInputField
                          id={`stripe-webhook-${draft.mode}`}
                          label={`Webhook Signing Secret (whsec_...)`}
                          helper={
                            isEs
                              ? 'Eventos recomendados: checkout.session.completed, invoice.paid, customer.subscription.updated/deleted.'
                              : 'Recommended events: checkout.session.completed, invoice.paid, customer.subscription.updated/deleted.'
                          }
                          placeholder="whsec_..."
                          value={draft.secrets.webhookSecret || ''}
                          hint={slotHints.webhookSecret}
                          markedForClear={draft.clearSecrets.includes('webhookSecret')}
                          revealed={Boolean(revealedFields['stripe:webhookSecret'])}
                          isEs={isEs}
                          disabled={isBusy}
                          onChange={(val) =>
                            updateDraft('stripe', (d) => ({
                              ...d,
                              secrets: { ...d.secrets, webhookSecret: val },
                              clearSecrets: d.clearSecrets.filter((k) => k !== 'webhookSecret'),
                            }))
                          }
                          onToggleReveal={() =>
                            setRevealedFields((prev) => ({
                              ...prev,
                              'stripe:webhookSecret': !prev['stripe:webhookSecret'],
                            }))
                          }
                          onToggleClear={() =>
                            updateDraft('stripe', (d) => ({
                              ...d,
                              secrets: { ...d.secrets, webhookSecret: '' },
                              clearSecrets: d.clearSecrets.includes('webhookSecret')
                                ? d.clearSecrets.filter((k) => k !== 'webhookSecret')
                                : [...d.clearSecrets, 'webhookSecret'],
                            }))
                          }
                        />
                      </div>
                    )}

                    {/* Copyable Provider Webhook URL */}
                    <div className="bg-white border border-[#D6E2DC] rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#475D54]">
                          {isEs ? 'Webhook URL para pegar en el panel del proveedor' : 'Webhook URL for provider dashboard'}
                        </div>
                        <div className="font-mono text-xs text-[#14213D] break-all mt-0.5">
                          {webhookUrl}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyWebhook(view.provider)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] text-xs font-semibold text-[#14213D] shrink-0 cursor-pointer transition self-start sm:self-auto"
                      >
                        {copiedProvider === view.provider ? (
                          <Check className="w-3.5 h-3.5 text-[#0D9E59]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {copiedProvider === view.provider
                            ? isEs
                              ? 'Copiada'
                              : 'Copied'
                            : isEs
                              ? 'Copiar URL'
                              : 'Copy URL'}
                        </span>
                      </button>
                    </div>

                    {/* Dismissible live/last connection test feedback */}
                    {lastStatus && !dismissedTestStatus[view.provider] && (
                      <DismissibleBanner
                        variant={lastStatus === 'ok' ? 'success' : 'error'}
                        autoDismissMs={testResult?.ok ? 8000 : undefined}
                        onDismiss={() => {
                          setDismissedTestStatus((prev) => ({ ...prev, [view.provider]: true }));
                          setLiveTestResults((prev) => ({ ...prev, [view.provider]: undefined }));
                        }}
                        closeLabel={isEs ? 'Cerrar resultado' : 'Dismiss result'}
                      >
                        <span>{lastMessage}</span>
                        {lastTime && (
                          <span className="ml-1.5 font-mono tabular-nums text-[10px] opacity-80">
                            ({formatDateShort(lastTime, locale)})
                          </span>
                        )}
                      </DismissibleBanner>
                    )}

                    {/* Card Action Footer */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
                      <div className="text-[11px] min-w-0">
                        {view.updatedAt ? (
                          <span className="text-[#475D54] font-mono tabular-nums">
                            {isEs ? 'Actualizado:' : 'Updated:'}{' '}
                            {formatDateShort(view.updatedAt, locale)}
                            {view.updatedBy ? ` · ${view.updatedBy}` : ''}
                          </span>
                        ) : (
                          <span className="text-[#6E8279]">
                            {isEs
                              ? 'Sin cambios guardados en base de datos.'
                              : 'No database changes saved yet.'}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {view.source === 'database' && (
                          <button
                            type="button"
                            disabled={isBusy || storageStatus === 'migration_required'}
                            onClick={() => void handleReset(view.provider)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white hover:bg-rose-50 border border-[#D6E2DC] hover:border-rose-200 text-xs font-semibold text-[#475D54] hover:text-rose-700 transition cursor-pointer disabled:opacity-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>
                              {resettingProvider === view.provider
                                ? isEs
                                  ? 'Eliminando...'
                                  : 'Resetting...'
                                : isEs
                                  ? 'Restablecer'
                                  : 'Reset'}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleTest(view.provider)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#14213D] hover:bg-[#1D2F54] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-50 shadow-sm"
                        >
                          <PlugZap className="w-3.5 h-3.5 text-[#5EE8A5]" />
                          <span>
                            {testingProvider === view.provider
                              ? isEs
                                ? 'Probando...'
                                : 'Testing...'
                              : isEs
                                ? 'Probar conexión'
                                : 'Test connection'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy || storageStatus === 'migration_required'}
                          onClick={() => void handleSave(view.provider)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D9E59] hover:bg-[#0A844A] text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 shadow-sm"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>
                            {savingProvider === view.provider
                              ? isEs
                                ? 'Guardando...'
                                : 'Saving...'
                              : isEs
                                ? 'Guardar cambios'
                                : 'Save changes'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
