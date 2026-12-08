'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldBan,
  Plus,
  Trash2,
  RefreshCw,
  Search,
  AlertTriangle,
  Copy,
  Check,
  ShieldCheck,
  UserX,
  X,
} from 'lucide-react';
import { BlocklistItem, ROLE_PERMISSIONS, normalizeRole } from '@/types';
import { parseSuppressionEntry } from '@/core/security/suppressionParser';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { MetricStrip } from '@/components/ui/MetricStrip';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface SuppressionViewProps {
  onLeadsUpdated?: () => void;
}

export default function SuppressionView({ onLeadsUpdated }: SuppressionViewProps) {
  const { user, currentWorkspace } = useAuth();
  const isReadOnly = ROLE_PERMISSIONS[normalizeRole(user?.role)].isReadOnly;

  return (
    <SuppressionViewContent
      key={currentWorkspace.id}
      workspaceId={currentWorkspace.id}
      isReadOnly={isReadOnly}
      onLeadsUpdated={onLeadsUpdated}
    />
  );
}

function SuppressionViewContent({
  workspaceId,
  isReadOnly,
  onLeadsUpdated,
}: {
  workspaceId: string;
  isReadOnly: boolean;
  onLeadsUpdated?: () => void;
}) {
  const { t, language } = useLanguage();
  const { showToast, confirm } = useFeedback();
  const isEs = language === 'es';

  const [items, setItems] = useState<BlocklistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'email' | 'domain'>('all');
  const [newValue, setNewValue] = useState('');
  const [bulkValuesText, setBulkValuesText] = useState('');
  const [entryMode, setEntryMode] = useState<'single' | 'bulk' | 'verify'>(
    isReadOnly ? 'verify' : 'single'
  );
  const [newReason, setNewReason] = useState<BlocklistItem['reason']>('manual');
  const [inputHint, setInputHint] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Global check state
  const [checkQuery, setCheckQuery] = useState('');
  const [isCheckingGlobal, setIsCheckingGlobal] = useState(false);
  const [checkResult, setCheckResult] = useState<{
    normalized: string;
    type: 'email' | 'domain';
    blocked: boolean;
    inCurrentWorkspace: boolean;
    isFreeDomain: boolean;
  } | null>(null);

  // GDPR Art. 17 erasure modal state
  const [showGdprModal, setShowGdprModal] = useState(false);
  const [gdprEmail, setGdprEmail] = useState('');
  const [isErasingGdpr, setIsErasingGdpr] = useState(false);

  useEffect(() => {
    if (!showGdprModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowGdprModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showGdprModal]);

  const fetchBlocklist = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.error ||
            (isEs ? 'No se pudo cargar la lista de supresión' : 'Failed to load suppression list')
        );
      }
      setItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isEs
            ? 'No se pudo cargar la lista de supresión'
            : 'Unable to load suppression list'
      );
    } finally {
      setLoading(false);
    }
  }, [workspaceId, isEs]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchBlocklist();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchBlocklist]);

  const handleGlobalCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = checkQuery.trim();
    if (!trimmed) return;

    const parsed = parseSuppressionEntry(trimmed);
    if (!parsed.ok) {
      setInputHint(parsed.error);
      setCheckResult(null);
      return;
    }

    setInputHint(null);
    setIsCheckingGlobal(true);
    try {
      const res = await fetch(
        `/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}&check=${encodeURIComponent(trimmed)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Check failed');
      setCheckResult({
        normalized: data.normalized,
        type: data.type,
        blocked: Boolean(data.blocked),
        inCurrentWorkspace: Boolean(data.inCurrentWorkspace),
        isFreeDomain: Boolean(data.isFreeDomain),
      });
    } catch (err) {
      showToast({
        title: isEs ? 'Error al verificar supresión' : 'Suppression check failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setIsCheckingGlobal(false);
    }
  };

  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;

    setInputHint(null);

    if (entryMode === 'single') {
      const parsed = parseSuppressionEntry(newValue);
      if (!parsed.ok) {
        setInputHint(parsed.error);
        return;
      }

      setIsAdding(true);
      try {
        const dryRes = await fetch(`/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId,
            value: parsed.value,
            type: parsed.type,
            reason: newReason,
            dryRun: true,
          }),
        });
        const dryData = await dryRes.json();
        if (!dryRes.ok) throw new Error(dryData?.error || 'Dry-run validation failed');

        let allowFreeDomain = false;
        if (Array.isArray(dryData.freeDomains) && dryData.freeDomains.length > 0) {
          const okFree = await confirm({
            title: isEs ? 'Advertencia: dominio gratuito masivo' : 'Warning: free email provider domain',
            description: isEs
              ? `Estás por bloquear todo el dominio "${dryData.freeDomains.join(', ')}". Esto impedirá envíos a cualquier persona que use ese proveedor gratuito y dará de baja a ${dryData.affectedLeadsCount ?? 0} contacto(s) activos.`
              : `You are about to block the entire provider domain "${dryData.freeDomains.join(', ')}". This will block all recipients on that provider and unsubscribe ${dryData.affectedLeadsCount ?? 0} active contact(s).`,
            confirmLabel: isEs ? 'Confirmar bloqueo de dominio' : 'Confirm domain block',
            cancelLabel: t('common.cancel'),
            variant: 'danger',
            initialFocus: 'cancel',
          });
          if (!okFree) return;
          allowFreeDomain = true;
        } else if ((dryData.affectedLeadsCount ?? 0) > 0) {
          const okLeads = await confirm({
            title: isEs ? 'Confirmar supresión y propagación' : 'Confirm suppression & opt-out',
            description: isEs
              ? `Esta exclusión detendrá envíos en todas las secuencias y marcará como dados de baja a ${dryData.affectedLeadsCount} contacto(s) activos del workspace.`
              : `This exclusion stops all current and future dispatches and marks ${dryData.affectedLeadsCount} active workspace contact(s) as unsubscribed.`,
            confirmLabel: isEs ? 'Suprimir y dar de baja' : 'Suppress & unsubscribe',
            cancelLabel: t('common.cancel'),
            variant: 'danger',
            initialFocus: 'cancel',
          });
          if (!okLeads) return;
        }

        const res = await fetch(`/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId,
            value: parsed.value,
            type: parsed.type,
            reason: newReason,
            allowFreeDomain,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Failed to add entry');

        setNewValue('');
        await fetchBlocklist();
        onLeadsUpdated?.();
        const propagated = data.propagatedLeadsCount ?? 0;
        showToast({
          title: isEs ? 'Registro añadido a supresión' : 'Added to suppression list',
          description:
            propagated > 0
              ? `${parsed.value} (${propagated} ${isEs ? 'contacto(s) dados de baja' : 'contact(s) unsubscribed'})`
              : parsed.value,
          variant: 'success',
        });
      } catch (err) {
        showToast({
          title: isEs ? 'Error al suprimir registro' : 'Failed to suppress entry',
          description: err instanceof Error ? err.message : undefined,
          variant: 'error',
        });
      } finally {
        setIsAdding(false);
      }
      return;
    }

    // Bulk mode
    const rawValues = bulkValuesText
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (rawValues.length === 0) {
      setInputHint(
        isEs
          ? 'Pegá uno o más emails o dominios separados por salto de línea o coma.'
          : 'Paste one or more emails or domains separated by newline or comma.'
      );
      return;
    }

    setIsAdding(true);
    try {
      const dryRes = await fetch(`/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          values: rawValues,
          reason: newReason,
          dryRun: true,
        }),
      });
      const dryData = await dryRes.json();
      if (!dryRes.ok) throw new Error(dryData?.error || 'Bulk dry-run failed');

      const validCount = dryData.validEntries?.length ?? 0;
      const invalidCount = dryData.invalidEntries?.length ?? 0;
      const dupCount = dryData.duplicateEntries?.length ?? 0;
      const affectedCount = dryData.affectedLeadsCount ?? 0;
      const freeDomains: string[] = Array.isArray(dryData.freeDomains) ? dryData.freeDomains : [];

      if (validCount === 0) {
        setInputHint(
          isEs
            ? `No hay entradas nuevas válidas (${dupCount} duplicadas, ${invalidCount} inválidas).`
            : `No valid new entries (${dupCount} duplicates, ${invalidCount} invalid).`
        );
        return;
      }

      const confirmed = await confirm({
        title:
          freeDomains.length > 0
            ? isEs
              ? 'Confirmar supresión masiva (incluye dominio gratuito)'
              : 'Confirm bulk suppression (includes free provider domain)'
            : isEs
              ? 'Confirmar supresión masiva'
              : 'Confirm bulk suppression',
        description: isEs
          ? `Se agregarán ${validCount} regla(s) (${dupCount} duplicadas, ${invalidCount} inválidas) y se darán de baja ${affectedCount} contacto(s) activos.${
              freeDomains.length > 0 ? ` Atención: incluye dominios gratuitos (${freeDomains.join(', ')}).` : ''
            }`
          : `Adding ${validCount} rule(s) (${dupCount} duplicates, ${invalidCount} invalid) and unsubscribing ${affectedCount} active contact(s).${
              freeDomains.length > 0 ? ` Warning: includes free provider domains (${freeDomains.join(', ')}).` : ''
            }`,
        confirmLabel: isEs ? 'Aplicar supresión' : 'Apply suppression',
        cancelLabel: t('common.cancel'),
        variant: 'danger',
        initialFocus: 'cancel',
      });
      if (!confirmed) return;

      const res = await fetch(`/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          values: rawValues,
          reason: newReason,
          allowFreeDomain: freeDomains.length > 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Bulk suppression failed');

      setBulkValuesText('');
      await fetchBlocklist();
      onLeadsUpdated?.();
      showToast({
        title: isEs ? 'Supresión masiva aplicada' : 'Bulk suppression applied',
        description: isEs
          ? `${data.added?.length ?? validCount} agregadas · ${data.propagatedLeadsCount ?? 0} contacto(s) dados de baja`
          : `${data.added?.length ?? validCount} added · ${data.propagatedLeadsCount ?? 0} contact(s) unsubscribed`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: isEs ? 'Error en supresión masiva' : 'Bulk suppression failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setIsAdding(false);
    }
  };

  const handleGdprErase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;

    const parsed = parseSuppressionEntry(gdprEmail, 'email');
    if (!parsed.ok || parsed.type !== 'email' || parsed.value.startsWith('sha256:')) {
      setInputHint(
        isEs
          ? 'Ingresá un email válido para ejecutar el borrado GDPR (Art. 17).'
          : 'Enter a valid email address for GDPR Art. 17 erasure.'
      );
      return;
    }

    setInputHint(null);
    const confirmed = await confirm({
      title: isEs ? 'Borrado definitivo GDPR (Art. 17)' : 'Permanent GDPR Erasure (Art. 17)',
      description: isEs
        ? `¿Eliminar permanentemente los datos de "${parsed.value}" en este workspace (contactos, hilos de Bandeja y oportunidades CRM)? Se conservará únicamente un hash SHA-256 irreversible en supresión global para bloquear futuros envíos.`
        : `Permanently erase "${parsed.value}" across contacts, Inbox threads, and CRM deals in this workspace? Only an irreversible SHA-256 hash will remain in global suppression.`,
      confirmLabel: isEs ? 'Borrar definitivamente' : 'Erase permanently',
      cancelLabel: t('common.cancel'),
      variant: 'danger',
      initialFocus: 'cancel',
    });
    if (!confirmed) return;

    setIsErasingGdpr(true);
    try {
      const res = await fetch('/api/leads/gdpr-erase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: parsed.value, workspaceId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data?.error || 'GDPR erasure failed');
      }

      setGdprEmail('');
      setShowGdprModal(false);
      await fetchBlocklist();
      onLeadsUpdated?.();
      const erasedLeads = data.erased?.leads ?? 0;
      const erasedThreads = data.erased?.threads ?? 0;
      const erasedDeals = data.erased?.deals ?? 0;
      const hashPrefix =
        typeof data.blocklistHash === 'string' ? `${data.blocklistHash.slice(0, 18)}…` : 'sha256';
      showToast({
        title: isEs ? 'Borrado GDPR completado' : 'GDPR erasure completed',
        description: isEs
          ? `${erasedLeads} lead(s), ${erasedThreads} hilo(s), ${erasedDeals} deal(s) borrados · Hash ${hashPrefix}`
          : `${erasedLeads} lead(s), ${erasedThreads} thread(s), ${erasedDeals} deal(s) erased · Hash ${hashPrefix}`,
        variant: 'success',
      });
    } catch (err) {
      showToast({
        title: isEs ? 'Error en borrado GDPR' : 'GDPR erasure failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setIsErasingGdpr(false);
    }
  };

  const handleRemoveEntry = async (item: BlocklistItem) => {
    if (isReadOnly) return;
    const confirmed = await confirm({
      title: isEs ? 'Quitar de la lista de supresión' : 'Remove from suppression list',
      description: isEs
        ? `¿Quitar "${item.value}" de la lista visible de este workspace? Solo hacelo si confirmaste que no existe una baja vigente.`
        : `Remove "${item.value}" from this workspace list? Only proceed if no active opt-out applies.`,
      confirmLabel: isEs ? 'Quitar' : 'Remove',
      cancelLabel: t('common.cancel'),
      variant: 'danger',
      initialFocus: 'cancel',
    });
    if (!confirmed) return;

    try {
      const res = await fetch(
        `/api/blocklist?id=${encodeURIComponent(item.id)}&workspaceId=${encodeURIComponent(workspaceId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error('Failed to remove entry');
      await fetchBlocklist();
      showToast({
        title: isEs ? 'Registro quitado de supresión' : 'Entry removed from suppression',
        variant: 'success',
      });
    } catch {
      showToast({
        title: isEs ? 'Error al quitar registro' : 'Failed to remove entry',
        variant: 'error',
      });
    }
  };

  const handleCopyHash = (id: string, value: string) => {
    try {
      void navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {}
  };

  const getTypeLabel = (type: BlocklistItem['type']) =>
    type === 'domain' ? t('suppression.typeDomain') : t('suppression.typeEmail');

  const getReasonLabel = (reason: BlocklistItem['reason']) => {
    switch (reason) {
      case 'unsubscribed':
        return t('suppression.reasonUnsubscribed');
      case 'bounced':
        return t('suppression.reasonBounced');
      case 'spam_complaint':
        return t('suppression.reasonSpam');
      case 'manual':
      default:
        return t('suppression.reasonManual');
    }
  };

  const getReasonBadgeVariant = (reason: BlocklistItem['reason']) => {
    if (reason === 'spam_complaint' || reason === 'bounced') return 'danger' as const;
    if (reason === 'unsubscribed') return 'warning' as const;
    return 'neutral' as const;
  };

  const emailItems = items.filter((i) => i.type === 'email');
  const domainItems = items.filter((i) => i.type === 'domain');
  const gdprHashesCount = items.filter((i) => i.value.startsWith('sha256:')).length;

  const filteredItems = items.filter((item) => {
    if (typeFilter !== 'all' && item.type !== typeFilter) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.value.toLowerCase().includes(q) ||
      getReasonLabel(item.reason).toLowerCase().includes(q) ||
      getTypeLabel(item.type).toLowerCase().includes(q)
    );
  });

  const formatHashDisplay = (val: string) => {
    if (!val.startsWith('sha256:') || val.length <= 24) return val;
    return `${val.slice(0, 15)}…${val.slice(-8)}`;
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden bg-[#F5F8F6] text-[#14213D]">
      <PageHeader
        title={t('suppression.title')}
        subtitle={
          isEs
            ? 'Bloqueo global en Sendípides: detiene envíos en todas las secuencias actuales y futuras.'
            : 'Enforced globally across Sendípides: halts outreach in all current and future sequences.'
        }
        actions={
          <div className="flex items-center gap-2">
            {!isReadOnly && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setInputHint(null);
                  setShowGdprModal(true);
                }}
              >
                <UserX className="w-3.5 h-3.5 text-rose-700" />
                <span>{isEs ? 'Borrado GDPR' : 'GDPR Erase'}</span>
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => void fetchBlocklist()} loading={loading}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t('common.refresh')}</span>
            </Button>
          </div>
        }
      />

      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        <MetricStrip
          items={[
            {
              id: 'sup-total',
              label: t('suppression.metricTotal'),
              value: items.length,
              active: typeFilter === 'all',
              onClick: () => setTypeFilter('all'),
            },
            {
              id: 'sup-emails',
              label: t('suppression.metricEmails'),
              value: emailItems.length,
              active: typeFilter === 'email',
              onClick: () => setTypeFilter(typeFilter === 'email' ? 'all' : 'email'),
            },
            {
              id: 'sup-domains',
              label: t('suppression.metricDomains'),
              value: domainItems.length,
              active: typeFilter === 'domain',
              onClick: () => setTypeFilter(typeFilter === 'domain' ? 'all' : 'domain'),
            },
            {
              id: 'sup-gdpr',
              label: t('suppression.metricGdpr'),
              value: gdprHashesCount,
              sublabel: isEs ? 'Registros anonimizados' : 'Anonymized records',
            },
          ]}
        />

        {/* Streamlined Mode Bar + Search */}
        <div className="space-y-2.5 border-b border-[#D6E2DC] pb-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="inline-flex items-center gap-1 bg-white border border-[#D6E2DC] p-1 rounded-lg">
              {!isReadOnly && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode('single');
                      setInputHint(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                      entryMode === 'single'
                        ? 'bg-[#14213D] text-white'
                        : 'text-[#475D54] hover:text-[#14213D]'
                    }`}
                  >
                    {isEs ? 'Alta rápida' : 'Single entry'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode('bulk');
                      setInputHint(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                      entryMode === 'bulk'
                        ? 'bg-[#14213D] text-white'
                        : 'text-[#475D54] hover:text-[#14213D]'
                    }`}
                  >
                    {isEs ? 'Lista masiva' : 'Bulk paste'}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setEntryMode('verify');
                  setInputHint(null);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                  entryMode === 'verify'
                    ? 'bg-[#14213D] text-white'
                    : 'text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                {isEs ? 'Verificar bloqueo' : 'Global check'}
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {typeFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setTypeFilter('all')}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold bg-[#E6F6EE] text-[#143326] border border-[#B3E2CA] px-2.5 py-1.5 rounded-lg hover:bg-[#D6E2DC]/60 transition cursor-pointer"
                >
                  <span>
                    {typeFilter === 'email' ? t('suppression.typeEmail') : t('suppression.typeDomain')}
                  </span>
                  <X className="w-3 h-3" />
                </button>
              )}

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#6E8279] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('suppression.searchPlaceholder')}
                  className="w-full bg-white border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg pl-8 pr-3 py-1.5 text-xs text-[#14213D] placeholder-[#475D54]/70 focus:outline-none transition"
                />
              </div>
            </div>
          </div>

          {entryMode === 'verify' ? (
            <form onSubmit={handleGlobalCheck} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={checkQuery}
                onChange={(e) => {
                  setCheckQuery(e.target.value);
                  if (checkResult) setCheckResult(null);
                }}
                placeholder={
                  isEs
                    ? 'Ingresá un email o dominio para comprobar si está bloqueado globalmente...'
                    : 'Enter an email or domain to check global suppression status...'
                }
                aria-label={isEs ? 'Verificador global de supresión' : 'Global suppression check'}
                className="flex-1 min-w-[260px] max-w-xl bg-white border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs font-mono text-[#14213D] placeholder-[#475D54]/70 focus:outline-none"
              />
              <Button type="submit" variant="dark" size="md" loading={isCheckingGlobal} disabled={!checkQuery.trim()}>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isEs ? 'Verificar' : 'Check'}</span>
              </Button>
              {checkResult && (
                <Badge variant={checkResult.blocked ? 'danger' : 'success'}>
                  {checkResult.blocked
                    ? isEs
                      ? `Bloqueado globalmente${checkResult.inCurrentWorkspace ? ' (este workspace)' : ' (otro workspace)'}`
                      : `Globally blocked${checkResult.inCurrentWorkspace ? ' (this workspace)' : ' (other workspace)'}`
                    : isEs
                      ? 'No bloqueado'
                      : 'Not suppressed'}
                </Badge>
              )}
            </form>
          ) : (
            !isReadOnly && (
              <form onSubmit={handleAddEntry} className="flex flex-wrap items-start gap-2">
                {entryMode === 'single' ? (
                  <div className="flex-1 min-w-[260px] max-w-xl">
                    <input
                      type="text"
                      value={newValue}
                      onChange={(e) => {
                        setNewValue(e.target.value);
                        if (inputHint) setInputHint(null);
                      }}
                      placeholder={t('suppression.addPlaceholder')}
                      aria-label={t('suppression.addLabel')}
                      className="w-full bg-white border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs font-mono text-[#14213D] placeholder-[#475D54]/70 focus:outline-none transition"
                    />
                  </div>
                ) : (
                  <div className="flex-1 min-w-[260px] max-w-xl">
                    <textarea
                      rows={3}
                      value={bulkValuesText}
                      onChange={(e) => {
                        setBulkValuesText(e.target.value);
                        if (inputHint) setInputHint(null);
                      }}
                      placeholder={
                        isEs
                          ? 'Pegá emails o dominios (uno por línea o separados por coma)...'
                          : 'Paste emails or domains (one per line or comma-separated)...'
                      }
                      aria-label={isEs ? 'Lista masiva de exclusiones' : 'Bulk suppression list'}
                      className="w-full bg-white border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs font-mono text-[#14213D] placeholder-[#475D54]/70 focus:outline-none transition"
                    />
                  </div>
                )}

                <select
                  value={newReason}
                  onChange={(e) => setNewReason(e.target.value as BlocklistItem['reason'])}
                  aria-label={isEs ? 'Motivo' : 'Reason'}
                  className="bg-white border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none cursor-pointer"
                >
                  <option value="manual">{t('suppression.reasonManual')}</option>
                  <option value="unsubscribed">{t('suppression.reasonUnsubscribed')}</option>
                  <option value="bounced">{t('suppression.reasonBounced')}</option>
                  <option value="spam_complaint">{t('suppression.reasonSpam')}</option>
                </select>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={isAdding}
                  disabled={entryMode === 'single' ? !newValue.trim() : !bulkValuesText.trim()}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('suppression.addButton')}</span>
                </Button>
              </form>
            )
          )}
        </div>

        {inputHint && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 text-xs text-amber-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{inputHint}</span>
          </div>
        )}

        {errorMsg && (
          <div className="bg-rose-50 border border-rose-200 rounded-lg px-4 py-3 text-xs text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Table */}
        <div className="bg-white border border-[#D6E2DC] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#ECF2EF] text-[#475D54] uppercase tracking-wider text-[11px] border-b border-[#D6E2DC]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">
                    {isEs ? 'Dirección / Dominio' : 'Address / Domain'}
                  </th>
                  <th className="py-2.5 px-4 font-semibold">{isEs ? 'Tipo' : 'Type'}</th>
                  <th className="py-2.5 px-4 font-semibold">{isEs ? 'Motivo' : 'Reason'}</th>
                  <th className="py-2.5 px-4 font-semibold">{isEs ? 'Registrado' : 'Recorded'}</th>
                  <th className="py-2.5 px-4 font-semibold text-right">
                    {isEs ? 'Acción' : 'Action'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D6E2DC] text-[#14213D]">
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-[#475D54]">
                      <div className="flex flex-col items-center gap-1.5">
                        <ShieldBan className="w-6 h-6 text-[#6E8279]" />
                        <span className="font-semibold text-[#14213D]">
                          {loading ? t('common.loading') : t('suppression.emptyTitle')}
                        </span>
                        {!loading && <span className="text-[11px]">{t('suppression.emptyDesc')}</span>}
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const isGdprHash = item.value.startsWith('sha256:');
                    return (
                      <tr key={item.id} className="hover:bg-[#F5F8F6] transition-colors">
                        <td className="py-3 px-4 font-mono text-[#14213D]">
                          <div className="flex items-center gap-2">
                            {isGdprHash && <Badge variant="neutral">GDPR SHA-256</Badge>}
                            <span className="font-semibold" title={item.value}>
                              {isGdprHash ? formatHashDisplay(item.value) : item.value}
                            </span>
                            {isGdprHash && (
                              <button
                                type="button"
                                onClick={() => handleCopyHash(item.id, item.value)}
                                className="p-1 rounded text-[#6E8279] hover:text-[#14213D] hover:bg-[#ECF2EF] transition cursor-pointer"
                                title={isEs ? 'Copiar hash completo' : 'Copy full hash'}
                              >
                                {copiedId === item.id ? (
                                  <Check className="w-3 h-3 text-[#0D9E59]" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <Badge variant={item.type === 'domain' ? 'dark' : 'neutral'}>
                            {getTypeLabel(item.type)}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <Badge variant={getReasonBadgeVariant(item.reason)}>
                            {getReasonLabel(item.reason)}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 text-[11px] text-[#475D54] font-mono tabular-nums whitespace-nowrap">
                          {new Date(item.createdAt).toLocaleString([], {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => void handleRemoveEntry(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-[#475D54] hover:text-rose-700 border border-[#D6E2DC] hover:border-rose-200 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{isEs ? 'Quitar' : 'Remove'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Dedicated GDPR Art. 17 Erasure Modal */}
      {showGdprModal && !isReadOnly && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isEs ? 'Borrado definitivo GDPR (Art. 17)' : 'Permanent GDPR Erasure (Art. 17)'}
          onClick={() => setShowGdprModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-[#D6E2DC] rounded-2xl w-full max-w-md shadow-md overflow-hidden text-[#14213D]"
          >
            <div className="px-5 py-4 border-b border-[#D6E2DC] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center">
                  <UserX className="w-4 h-4" />
                </div>
                <h2 className="text-sm font-bold text-[#14213D]">
                  {isEs ? 'Borrado definitivo GDPR (Art. 17)' : 'Permanent GDPR Erasure (Art. 17)'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGdprModal(false)}
                aria-label={t('common.close')}
                className="p-1.5 rounded-lg text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGdprErase} className="p-5 space-y-4">
              <p className="text-xs text-[#475D54] leading-relaxed">
                {isEs
                  ? 'Elimina datos personales de un contacto (leads, hilos en Bandeja y oportunidades CRM) conservando solo un hash SHA-256 irreversible en supresión global para impedir futuros envíos.'
                  : 'Permanently erases personal data for an email across contacts, Inbox threads, and CRM deals while retaining an irreversible SHA-256 hash in global suppression.'}
              </p>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#14213D]">
                  {isEs ? 'Email del titular' : 'Data subject email'}
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={gdprEmail}
                  onChange={(e) => setGdprEmail(e.target.value)}
                  placeholder="contacto@empresa.com"
                  className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-rose-500 rounded-lg px-3 py-2 text-xs font-mono text-[#14213D] placeholder-[#475D54]/70 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#D6E2DC]">
                <Button type="button" variant="secondary" size="sm" onClick={() => setShowGdprModal(false)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  size="sm"
                  loading={isErasingGdpr}
                  disabled={!gdprEmail.trim()}
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>{isEs ? 'Ejecutar borrado GDPR' : 'Execute GDPR erase'}</span>
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
