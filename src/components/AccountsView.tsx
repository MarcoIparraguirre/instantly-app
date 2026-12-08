'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Plus,
  ShieldCheck,
  Server,
  Flame,
  X,
  CheckCircle,
  AlertTriangle,
  Activity,
  Trash2,
  ExternalLink,
  RefreshCw,
  Lightbulb,
  ArrowRight,
  Pause,
  Play
} from 'lucide-react';
import { SenderAccount } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { MetricStrip } from '@/components/ui/MetricStrip';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

export interface AccountsViewProps {
  onAccountsUpdated?: (accounts: SenderAccount[]) => void;
}

export default function AccountsView({ onAccountsUpdated }: AccountsViewProps = {}) {
  const { currentWorkspace } = useAuth();
  return (
    <AccountsViewContent
      key={currentWorkspace.id}
      workspaceId={currentWorkspace.id}
      onAccountsUpdated={onAccountsUpdated}
    />
  );
}

function AccountsViewContent({
  workspaceId,
  onAccountsUpdated
}: {
  workspaceId: string;
  onAccountsUpdated?: (accounts: SenderAccount[]) => void;
}) {
  const { t, language } = useLanguage();
  const { showToast, confirm } = useFeedback();

  const [accounts, setAccounts] = useState<SenderAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const onAccountsUpdatedRef = useRef(onAccountsUpdated);

  useEffect(() => {
    onAccountsUpdatedRef.current = onAccountsUpdated;
  }, [onAccountsUpdated]);

  useEffect(() => {
    if (!isLoading) {
      onAccountsUpdatedRef.current?.(accounts);
    }
  }, [accounts, isLoading]);
  const [selectedAccount, setSelectedAccount] = useState<SenderAccount | null>(null);
  const [drawerTab, setDrawerTab] = useState<'general' | 'warmup' | 'dns'>('dns');
  const [showAddModal, setShowAddModal] = useState(false);
  const [addMode, setAddMode] = useState<'oauth' | 'smtp'>('oauth');
  const [smtpUserCustom, setSmtpUserCustom] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isAuditingDns, setIsAuditingDns] = useState(false);
  const [isSavingLimit, setIsSavingLimit] = useState(false);
  const [isVerifyingSmtp, setIsVerifyingSmtp] = useState(false);
  const [smtpVerifyFeedback, setSmtpVerifyFeedback] = useState<{
    accountId: string;
    ok: boolean;
    text: string;
  } | null>(null);
  const [isRunningWarmup, setIsRunningWarmup] = useState(false);
  const [warmupMessage, setWarmupMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [isRunningWarmupCron, setIsRunningWarmupCron] = useState(false);
  const [warmupCronFeedback, setWarmupCronFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [accountSuccessNotice, setAccountSuccessNotice] = useState<string | null>(null);
  const [addFormError, setAddFormError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'warmup' | 'alert'>('all');

  const [oauthProvider, setOauthProvider] = useState<'google' | 'microsoft' | null>(null);
  const [oauthSmtpDefaults, setOauthSmtpDefaults] = useState<{
    smtpHost: string;
    smtpPort: number;
  } | null>(null);
  const [oauthEmail, setOauthEmail] = useState('');
  const [oauthName, setOauthName] = useState('');
  const [isConnectingOauth, setIsConnectingOauth] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  const defaultMailboxName = language === 'es' ? 'Casilla Comercial 1' : 'Sales Mailbox 1';
  const [formData, setFormData] = useState({
    name: defaultMailboxName,
    email: '',
    smtpHost: 'smtp.gmail.com',
    smtpPort: '587',
    smtpUser: '',
    smtpPass: '',
    dailyLimit: '50'
  });

  const fetchAccounts = useCallback(
    async (targetWsId: string = workspaceId) => {
      try {
        const res = await fetch(
          `/api/accounts?workspaceId=${encodeURIComponent(targetWsId)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (res.ok && Array.isArray(data)) {
          setAccounts(data);
        }
      } catch (err) {
        console.error('Error fetching accounts:', err);
      }
    },
    [workspaceId]
  );

  useEffect(() => {
    let cancelled = false;

    fetch(`/api/accounts?workspaceId=${encodeURIComponent(workspaceId)}`, {
      cache: 'no-store'
    })
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && Array.isArray(data)) {
          setAccounts(data);
        }
      })
      .catch((err) => {
        console.error('Error fetching accounts:', err);
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const runLiveDnsAudit = async (account: SenderAccount) => {
    const domain = account.email.split('@')[1];
    if (!domain) return;
    setIsAuditingDns(true);
    try {
      const res = await fetch('/api/accounts/dns-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain, accountId: account.id, workspaceId })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'DNS audit failed');
      }
      if (data && data.spf) {
        const updatedDnsChecks = Array.isArray(data.dnsChecks) && data.dnsChecks.length > 0
          ? data.dnsChecks
          : [
              {
                type: 'SPF' as const,
                valid: data.spf.valid,
                expected: 'v=spf1 include:... ~all',
                current: data.spf.record || 'No detectado',
                description: data.spf.details
              },
              {
                type: 'DKIM' as const,
                valid: data.dkim.valid,
                expected: 'selector._domainkey (2048-bit RSA)',
                current: data.dkim.selector ? `Selector: ${data.dkim.selector}` : 'No detectado',
                description: data.dkim.details
              },
              {
                type: 'DMARC' as const,
                valid: data.dmarc.valid,
                expected: 'v=DMARC1; p=quarantine o reject',
                current: data.dmarc.record || 'No detectado',
                description: data.dmarc.details
              },
              {
                type: 'MX' as const,
                valid: data.mx.valid,
                expected: 'Servidores MX activos',
                current: data.mx.records?.join(', ') || 'Sin MX',
                description: data.mx.details
              },
              {
                type: 'CTD' as const,
                valid: data.ctd.valid,
                expected: 'track.tudominio.com CNAME',
                current: data.ctd.valid ? 'Activo' : 'Inactivo',
                description: data.ctd.details
              }
            ];

        const updatedAccount = {
          ...account,
          healthScore: data.overallHealth,
          dnsChecks: updatedDnsChecks
        };
        setSelectedAccount(updatedAccount);
        setAccounts((prev) => prev.map((a) => (a.id === account.id ? updatedAccount : a)));
        showToast({
          title: language === 'es' ? 'Auditoría DNS completada' : 'DNS audit completed',
          description: `${domain} · Score: ${data.overallHealth}%`,
          variant: 'success'
        });
      }
    } catch (err) {
      console.error('DNS audit error:', err);
      showToast({
        title: language === 'es' ? 'Error al auditar DNS' : 'DNS audit failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      });
    } finally {
      setIsAuditingDns(false);
    }
  };

  const triggerWarmupRound = async () => {
    setIsRunningWarmup(true);
    setWarmupMessage(null);
    try {
      const res = await fetch('/api/accounts/warmup/run', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        const msg =
          language === 'es'
            ? `${data.roundsExecuted} intercambios P2P realizados exitosamente.`
            : `${data.roundsExecuted} P2P warmup exchanges completed.`;
        setWarmupMessage({ ok: true, text: msg });
        showToast({
          title: language === 'es' ? 'Ronda de Warmup completada' : 'Warmup round completed',
          description: msg,
          variant: 'success'
        });
        await fetchAccounts(workspaceId);
      } else {
        const msg =
          data.logs?.[0]?.error ||
          (language === 'es'
            ? 'No se pudo completar el intercambio'
            : 'Could not complete warmup exchange');
        setWarmupMessage({ ok: false, text: msg });
        showToast({
          title: language === 'es' ? 'Warmup con observaciones' : 'Warmup warning',
          description: msg,
          variant: 'warning'
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error running warmup';
      setWarmupMessage({ ok: false, text: msg });
      showToast({
        title: language === 'es' ? 'Error ejecutando Warmup' : 'Warmup failed',
        description: msg,
        variant: 'error'
      });
    } finally {
      setIsRunningWarmup(false);
    }
  };

  const triggerAutomatedWarmupCron = async () => {
    setIsRunningWarmupCron(true);
    setWarmupCronFeedback(null);
    try {
      const res = await fetch('/api/cron/warmup', {
        method: 'POST',
        headers: { 'x-manual-trigger': 'true' }
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const executed = data.warmupResult?.roundsExecuted ?? 0;
        if (data.warmupResult?.success) {
          const text =
            language === 'es'
              ? `Cron Warmup verificado: ${executed} intercambio(s) P2P ejecutado(s).`
              : `Warmup Cron verified: ${executed} P2P exchange(s) executed.`;
          setWarmupCronFeedback({ ok: true, text });
          showToast({
            title: language === 'es' ? 'Warmup Cron verificado' : 'Warmup Cron verified',
            description: text,
            variant: 'success'
          });
        } else {
          const warn = data.warmupResult?.logs?.[0]?.error;
          const text =
            warn ||
            (language === 'es'
              ? 'Cron ejecutado, sin suficientes casillas activas para intercambio P2P.'
              : 'Cron executed, not enough active mailboxes for P2P exchange.');
          setWarmupCronFeedback({ ok: false, text });
          showToast({
            title: language === 'es' ? 'Warmup Cron sin intercambios' : 'Warmup Cron skipped',
            description: text,
            variant: 'warning'
          });
        }
        await fetchAccounts(workspaceId);
      } else {
        const text =
          data.error ||
          (language === 'es' ? 'Error al ejecutar Warmup Cron' : 'Failed to run Warmup Cron');
        setWarmupCronFeedback({ ok: false, text });
        showToast({ title: text, variant: 'error' });
      }
    } catch (err: unknown) {
      const text =
        err instanceof Error ? err.message : language === 'es' ? 'Error de red' : 'Network error';
      setWarmupCronFeedback({ ok: false, text });
      showToast({ title: text, variant: 'error' });
    } finally {
      setIsRunningWarmupCron(false);
    }
  };

  const startOAuthConnection = async (provider: 'google' | 'microsoft') => {
    setOauthError(null);
    setIsConnectingOauth(true);
    try {
      const res = await fetch(`/api/accounts/oauth?provider=${provider}`);
      const data = await res.json();
      if (!res.ok) {
        setOauthError(data.error || 'Failed to initialize OAuth');
        return;
      }

      if (data.configured && (data.redirectUrl || data.authUrl)) {
        window.location.href = data.redirectUrl || data.authUrl;
        return;
      }

      setOauthProvider(provider);
      setOauthSmtpDefaults(
        data.smtpDefaults || {
          smtpHost: provider === 'google' ? 'smtp.gmail.com' : 'smtp.office365.com',
          smtpPort: 587
        }
      );
      setOauthEmail((prev) => prev || formData.email || '');
      setOauthName((prev) => {
        if (prev) return prev;
        if (
          formData.name &&
          formData.name !== 'Sales Mailbox 1' &&
          formData.name !== 'Sales Mailbox'
        ) {
          return formData.name;
        }
        return provider === 'google' ? 'Google Workspace' : 'Microsoft 365';
      });
    } catch (err: unknown) {
      setOauthError(
        err instanceof Error ? err.message : 'Error checking OAuth configuration'
      );
    } finally {
      setIsConnectingOauth(false);
    }
  };

  const confirmOAuthConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oauthProvider) return;
    setOauthError(null);
    setIsConnectingOauth(true);
    try {
      const res = await fetch('/api/accounts/oauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          provider: oauthProvider,
          email: oauthEmail.trim(),
          name: oauthName.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        const errMsg =
          data.error ||
          (language === 'es' ? 'No se pudo conectar la cuenta' : 'Could not connect account');
        setOauthError(errMsg);
        showToast({ title: errMsg, variant: 'error' });
        return;
      }

      await fetchAccounts(workspaceId);
      setShowAddModal(false);
      setOauthProvider(null);
      setOauthEmail('');
      setOauthName('');
      if (data.account) {
        setSelectedAccount(data.account);
        setDrawerTab('dns');
        const notice =
          language === 'es'
            ? `Casilla ${data.account.email} conectada vía ${
                oauthProvider === 'google' ? 'Google Workspace' : 'Microsoft 365'
              } (${data.account.smtpHost}:${data.account.smtpPort}) · Score DNS: ${
                data.account.healthScore
              }%`
            : `Mailbox ${data.account.email} connected via ${
                oauthProvider === 'google' ? 'Google Workspace' : 'Microsoft 365'
              } (${data.account.smtpHost}:${data.account.smtpPort}) · DNS Score: ${
                data.account.healthScore
              }%`;
        setAccountSuccessNotice(notice);
        showToast({
          title: language === 'es' ? 'Casilla conectada' : 'Mailbox connected',
          description: data.account.email,
          variant: 'success'
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error connecting OAuth account';
      setOauthError(msg);
      showToast({ title: msg, variant: 'error' });
    } finally {
      setIsConnectingOauth(false);
    }
  };

  // Escape key listener for active drawer or modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showAddModal) {
          setShowAddModal(false);
        } else if (selectedAccount) {
          setSelectedAccount(null);
        }
      }
    };
    if (selectedAccount || showAddModal) {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [selectedAccount, showAddModal]);

  // Mutual exclusivity: close accounts drawer/modal when copilot drawer opens
  useEffect(() => {
    const handleCloseFromCopilot = () => {
      setSelectedAccount(null);
      setShowAddModal(false);
    };
    window.addEventListener('misender:close-accounts-drawer', handleCloseFromCopilot);
    return () => window.removeEventListener('misender:close-accounts-drawer', handleCloseFromCopilot);
  }, []);

  // Mutual exclusivity: notify copilot to close when an account drawer or modal is opened
  useEffect(() => {
    if (selectedAccount || showAddModal) {
      window.dispatchEvent(new CustomEvent('misender:close-copilot'));
    }
  }, [selectedAccount, showAddModal]);

  const toggleWarmup = async (accountId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = accounts.find((a) => a.id === accountId);
    if (!target) return;
    const prevEnabled = Boolean(target.warmupEnabled);
    const nextEnabled = !prevEnabled;

    setAccounts((prev) =>
      prev.map((a) => (a.id === accountId ? { ...a, warmupEnabled: nextEnabled } : a))
    );
    if (selectedAccount?.id === accountId) {
      setSelectedAccount({ ...selectedAccount, warmupEnabled: nextEnabled });
    }

    try {
      const res = await fetch(`/api/accounts?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: accountId, workspaceId, warmupEnabled: nextEnabled })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update warmup');

      setAccounts((prev) => prev.map((a) => (a.id === accountId ? data : a)));
      if (selectedAccount?.id === accountId) {
        setSelectedAccount(data);
      }
      showToast({
        title: nextEnabled
          ? language === 'es'
            ? 'Warmup activado'
            : 'Warmup enabled'
          : language === 'es'
            ? 'Warmup pausado'
            : 'Warmup paused',
        description: target.email,
        variant: 'info'
      });
    } catch (err) {
      setAccounts((prev) =>
        prev.map((a) => (a.id === accountId ? { ...a, warmupEnabled: prevEnabled } : a))
      );
      if (selectedAccount?.id === accountId) {
        setSelectedAccount({ ...selectedAccount, warmupEnabled: prevEnabled });
      }
      showToast({
        title: language === 'es' ? 'No se pudo actualizar Warmup' : 'Failed to update Warmup',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      });
    }
  };

  const handleTogglePauseAccount = async (acc: SenderAccount, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const currentlyPausedOrError = acc.status === 'paused' || acc.status === 'error' || Boolean(acc.pausedReason);
    const nextStatus: SenderAccount['status'] = currentlyPausedOrError ? 'active' : 'paused';

    const confirmed = await confirm({
      title:
        nextStatus === 'paused'
          ? language === 'es'
            ? 'Pausar casilla remitente'
            : 'Pause sender mailbox'
          : language === 'es'
            ? 'Reactivar casilla remitente'
            : 'Resume sender mailbox',
      description:
        nextStatus === 'paused'
          ? language === 'es'
            ? `¿Pausar ${acc.email}? No saldrán correos ni seguimientos desde esta casilla hasta reactivarla.`
            : `Pause ${acc.email}? No sequence emails will be dispatched from this mailbox until resumed.`
          : language === 'es'
            ? `¿Reactivar ${acc.email} para volver a rotarla en secuencias activas?`
            : `Resume ${acc.email} for active sequence rotation?`,
      confirmLabel:
        nextStatus === 'paused'
          ? language === 'es'
            ? 'Pausar'
            : 'Pause'
          : language === 'es'
            ? 'Reactivar'
            : 'Resume',
      cancelLabel: t('common.cancel'),
      variant: nextStatus === 'paused' ? 'danger' : 'primary',
      initialFocus: 'cancel'
    });
    if (!confirmed) return;

    try {
      const res = await fetch(`/api/accounts?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: acc.id,
          workspaceId,
          status: nextStatus,
          ...(nextStatus === 'active' ? { pausedReason: null } : {})
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to update mailbox status');

      setAccounts((prev) => prev.map((a) => (a.id === acc.id ? data : a)));
      if (selectedAccount?.id === acc.id) {
        setSelectedAccount(data);
      }
      showToast({
        title:
          nextStatus === 'paused'
            ? language === 'es'
              ? 'Casilla pausada'
              : 'Mailbox paused'
            : language === 'es'
              ? 'Casilla reactivada'
              : 'Mailbox resumed',
        description: acc.email,
        variant: 'success'
      });
    } catch (err) {
      showToast({
        title: language === 'es' ? 'Error cambiando estado' : 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      });
    }
  };

  const handleSaveDailyLimit = async () => {
    if (!selectedAccount) return;
    setIsSavingLimit(true);
    try {
      const res = await fetch(`/api/accounts?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedAccount.id,
          workspaceId,
          dailyLimit: selectedAccount.dailyLimit
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save daily limit');
      setAccounts((prev) => prev.map((a) => (a.id === selectedAccount.id ? data : a)));
      setSelectedAccount(data);
      showToast({
        title: language === 'es' ? 'Límite diario guardado' : 'Daily limit saved',
        description: `${data.email}: ${data.dailyLimit}/día`,
        variant: 'success'
      });
    } catch (err) {
      showToast({
        title: language === 'es' ? 'Error al guardar límite' : 'Failed to save limit',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      });
    } finally {
      setIsSavingLimit(false);
    }
  };

  const handleVerifySmtp = async () => {
    if (!selectedAccount) return;
    const targetId = selectedAccount.id;
    setIsVerifyingSmtp(true);
    setSmtpVerifyFeedback(null);
    try {
      const res = await fetch(`/api/accounts/verify-smtp?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: targetId, workspaceId })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const text = data.simulated
          ? language === 'es'
            ? 'Modo simulación: credenciales de prueba válidas (sin handshake externo).'
            : 'Simulation mode: test credentials valid.'
          : language === 'es'
            ? `Conexión SMTP verificada en ${data.latencyMs}ms (${data.smtpHost}:${data.smtpPort}).`
            : `SMTP handshake verified in ${data.latencyMs}ms (${data.smtpHost}:${data.smtpPort}).`;
        setSmtpVerifyFeedback({ accountId: targetId, ok: true, text });
        showToast({
          title: language === 'es' ? 'SMTP operativo' : 'SMTP verified',
          description: text,
          variant: 'success'
        });
      } else {
        const text =
          data?.error ||
          (language === 'es' ? 'Fallo de autenticación o conexión SMTP' : 'SMTP connection failed');
        setSmtpVerifyFeedback({ accountId: targetId, ok: false, text });
        showToast({
          title: language === 'es' ? 'Error en prueba SMTP' : 'SMTP test failed',
          description: text,
          variant: 'error'
        });
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : 'SMTP verification network error';
      setSmtpVerifyFeedback({ accountId: targetId, ok: false, text });
      showToast({
        title: language === 'es' ? 'Error de red probando SMTP' : 'SMTP network error',
        description: text,
        variant: 'error'
      });
    } finally {
      setIsVerifyingSmtp(false);
    }
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setAddFormError(null);
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          smtpUser: formData.smtpUser.trim() || formData.email.trim(),
          workspaceId
        })
      });
      const data = await res.json();
      if (res.ok) {
        setShowAddModal(false);
        const savedEmail = formData.email;
        setSmtpUserCustom(false);
        setFormData({
          name: defaultMailboxName,
          email: '',
          smtpHost: 'smtp.gmail.com',
          smtpPort: '587',
          smtpUser: '',
          smtpPass: '',
          dailyLimit: '50'
        });
        await fetchAccounts(workspaceId);
        const dnsInfo =
          typeof data?.healthScore === 'number'
            ? ` · Score DNS: ${data.healthScore}%`
            : ` · ${t('accounts.statusUnaudited')}`;
        showToast({
          title: language === 'es' ? 'Casilla SMTP conectada' : 'SMTP mailbox connected',
          description: `${savedEmail}${dnsInfo}`,
          variant: 'success'
        });
      } else {
        const msg =
          data.error ||
          (language === 'es' ? 'Error al guardar la casilla' : 'Failed to save account');
        setAddFormError(msg);
        showToast({ title: msg, variant: 'error' });
      }
    } catch (err: unknown) {
      console.error('Error saving account:', err);
      const msg = err instanceof Error ? err.message : 'Error saving account';
      setAddFormError(msg);
      showToast({ title: msg, variant: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAccount = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = accounts.find((a) => a.id === id);
    const confirmed = await confirm({
      title: language === 'es' ? 'Desvincular casilla de correo' : 'Disconnect Email Account',
      description:
        language === 'es'
          ? `¿Deseas desvincular ${target?.email || 'esta casilla'} de este workspace?`
          : `Are you sure you want to disconnect ${target?.email || 'this email account'}?`,
      confirmLabel: language === 'es' ? 'Desvincular' : 'Disconnect',
      cancelLabel: t('common.cancel'),
      variant: 'danger'
    });
    if (!confirmed) return;

    try {
      let res = await fetch(
        `/api/accounts?id=${encodeURIComponent(id)}&workspaceId=${encodeURIComponent(workspaceId)}`,
        { method: 'DELETE' }
      );
      if (res.status === 409) {
        const conflict = await res.json().catch(() => ({}));
        const campNames = Array.isArray(conflict?.activeCampaigns)
          ? conflict.activeCampaigns
              .map((c: { name?: string }) => c.name)
              .filter(Boolean)
              .join(', ')
          : '';
        const forceConfirmed = await confirm({
          title: language === 'es' ? 'Casilla en secuencias activas' : 'Mailbox in active sequences',
          description:
            language === 'es'
              ? `Esta casilla está asignada a secuencias activas${campNames ? ` (${campNames})` : ''}. ¿Confirmás desvincularla igual?`
              : `This mailbox is assigned to active sequences${campNames ? ` (${campNames})` : ''}. Disconnect anyway?`,
          confirmLabel: language === 'es' ? 'Desvincular igual' : 'Disconnect anyway',
          cancelLabel: t('common.cancel'),
          variant: 'danger',
          initialFocus: 'cancel'
        });
        if (!forceConfirmed) return;
        res = await fetch(
          `/api/accounts?id=${encodeURIComponent(id)}&workspaceId=${encodeURIComponent(workspaceId)}&force=true`,
          { method: 'DELETE' }
        );
      }
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || 'Failed to delete account');
      }
      await fetchAccounts(workspaceId);
      if (selectedAccount?.id === id) setSelectedAccount(null);
      showToast({
        title: language === 'es' ? 'Casilla desvinculada' : 'Mailbox disconnected',
        description: target?.email,
        variant: 'success'
      });
    } catch (err) {
      console.error(err);
      showToast({
        title: language === 'es' ? 'Error al desvincular casilla' : 'Failed to disconnect mailbox',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      });
    }
  };

  const totalAccounts = accounts.length;
  const totalSentToday = accounts.reduce((sum, a) => sum + (a.sentToday || 0), 0);
  const totalDailyLimit = accounts.reduce((sum, a) => sum + (a.dailyLimit || 0), 0);
  const activeAccountsCount = accounts.filter(
    (a) => (a.status === 'active' || !a.status) && !a.pausedReason
  ).length;
  const warmupActiveCount = accounts.filter((a) => a.warmupEnabled).length;
  const alertAccountsCount = accounts.filter(
    (a) => a.status === 'error' || a.status === 'paused' || Boolean(a.pausedReason)
  ).length;
  const auditedScores = accounts
    .map((a) => a.healthScore)
    .filter((s): s is number => typeof s === 'number' && Number.isFinite(s));
  const avgHealthScore =
    auditedScores.length > 0
      ? Math.round(auditedScores.reduce((sum, s) => sum + s, 0) / auditedScores.length)
      : null;

  const filteredAccounts = accounts.filter((acc) => {
    const hasAlert = acc.status === 'error' || acc.status === 'paused' || Boolean(acc.pausedReason);
    if (statusFilter === 'active') return (acc.status === 'active' || !acc.status) && !acc.pausedReason;
    if (statusFilter === 'warmup') return Boolean(acc.warmupEnabled);
    if (statusFilter === 'alert') return hasAlert;
    return true;
  });

  const getAccountStatusInfo = (acc: SenderAccount) => {
    const isPaused = acc.status === 'paused';
    const isError = acc.status === 'error' || (!isPaused && Boolean(acc.pausedReason));
    if (isError) {
      return {
        variant: 'danger' as const,
        dot: 'bg-rose-600',
        label: t('accounts.statusError'),
      };
    }
    if (isPaused) {
      return {
        variant: 'warning' as const,
        dot: 'bg-amber-500',
        label: t('accounts.statusPaused'),
      };
    }
    if (acc.status === 'warmup') {
      return {
        variant: 'success' as const,
        dot: 'bg-[#0D9E59]',
        label: t('accounts.statusWarmup'),
      };
    }
    return {
      variant: 'success' as const,
      dot: 'bg-[#0D9E59]',
      label: t('accounts.statusActive'),
    };
  };

  return (
    <div className="flex-1 flex flex-col h-full min-h-0 overflow-hidden bg-[#F5F8F6] text-[#14213D] relative">
      <PageHeader
        title={t('accounts.title')}
        subtitle={t('accounts.subtitle')}
        actions={
          <Button
            variant="primary"
            size="md"
            onClick={() => {
              setSelectedAccount(null);
              setAddMode('oauth');
              setSmtpUserCustom(false);
              setOauthProvider(null);
              setOauthError(null);
              setAddFormError(null);
              setFormData((prev) => ({
                ...prev,
                name: prev.name === 'Sales Mailbox 1' || prev.name === 'Casilla Comercial 1' ? defaultMailboxName : prev.name,
              }));
              setShowAddModal(true);
            }}
          >
            <Plus className="w-4 h-4" />
            <span>{t('accounts.addBtn')}</span>
          </Button>
        }
      />

      {/* High-Density Account Table */}
      <div className="flex-1 min-h-0 p-6 overflow-y-auto space-y-5">
        {/* Flat Interactive MetricStrip */}
        <MetricStrip
          items={[
            {
              id: 'accounts-total',
              label: language === 'es' ? 'Total Casillas' : 'Total Mailboxes',
              value: totalAccounts,
              sublabel: `${totalSentToday} / ${totalDailyLimit} ${
                language === 'es' ? 'envíos hoy' : 'sent today'
              }`,
              active: statusFilter === 'all',
              onClick: () => setStatusFilter('all'),
            },
            {
              id: 'accounts-active',
              label: language === 'es' ? 'Activas' : 'Active',
              value: activeAccountsCount,
              sublabel:
                avgHealthScore !== null
                  ? `${avgHealthScore}% ${language === 'es' ? 'DNS prom.' : 'avg DNS'}`
                  : t('accounts.statusUnaudited'),
              tone: activeAccountsCount > 0 ? 'positive' : 'default',
              active: statusFilter === 'active',
              onClick: () => setStatusFilter(statusFilter === 'active' ? 'all' : 'active'),
            },
            {
              id: 'accounts-warmup',
              label: language === 'es' ? 'Warmup Activo' : 'Warmup Active',
              value: `${warmupActiveCount} / ${totalAccounts}`,
              sublabel: language === 'es' ? 'Reputación activa' : 'Reputation active',
              tone: warmupActiveCount > 0 ? 'positive' : 'default',
              active: statusFilter === 'warmup',
              onClick: () => setStatusFilter(statusFilter === 'warmup' ? 'all' : 'warmup'),
            },
            {
              id: 'accounts-alert',
              label: language === 'es' ? 'Con Alerta / Pausa' : 'Alerts / Paused',
              value: alertAccountsCount,
              sublabel:
                alertAccountsCount > 0
                  ? language === 'es'
                    ? 'Requieren atención'
                    : 'Needs attention'
                  : language === 'es'
                    ? 'Sin incidencias'
                    : 'No issues',
              tone: alertAccountsCount > 0 ? 'danger' : 'default',
              active: statusFilter === 'alert',
              onClick: () => setStatusFilter(statusFilter === 'alert' ? 'all' : 'alert'),
            },
          ]}
        />

        {warmupCronFeedback && (
          <div
            className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs font-medium ${
              warmupCronFeedback.ok
                ? 'bg-[#E6F6EE] border-[#B3E2CA] text-[#143326]'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {warmupCronFeedback.ok ? (
                <CheckCircle className="w-4 h-4 shrink-0 text-[#0D9E59]" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
              )}
              <span>{warmupCronFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setWarmupCronFeedback(null)}
              className="text-[#475D54] hover:text-[#14213D] transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {accountSuccessNotice && (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border bg-[#E6F6EE] border-[#B3E2CA] text-[#143326] text-xs font-medium">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-[#0D9E59] shrink-0" />
              <span>{accountSuccessNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setAccountSuccessNotice(null)}
              className="text-[#475D54] hover:text-[#14213D] transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="bg-white border border-[#D6E2DC] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#ECF2EF] text-[#475D54] uppercase tracking-wider text-[11px] border-b border-[#D6E2DC]">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">{t('accounts.colEmail')}</th>
                  <th className="py-2.5 px-4 font-semibold">{t('accounts.colProvider')}</th>
                  <th className="py-2.5 px-4 font-semibold">{t('accounts.colSent')}</th>
                  <th className="py-2.5 px-4 font-semibold">{t('accounts.colStatus')}</th>
                  <th className="py-2.5 px-4 font-semibold">Warmup</th>
                  <th className="py-2.5 px-4 font-semibold">{t('accounts.colHealth')}</th>
                  <th className="py-2.5 px-4 text-right font-semibold">{t('accounts.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D6E2DC] text-[#14213D]">
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#475D54]">
                      {t('common.loading')}
                    </td>
                  </tr>
                ) : filteredAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-[#475D54]">
                      <div className="space-y-2">
                        <div>
                          {accounts.length === 0
                            ? language === 'es'
                              ? 'No hay casillas de correo conectadas en este workspace.'
                              : 'No sender mailboxes connected in this workspace yet.'
                            : language === 'es'
                              ? 'Ninguna casilla coincide con el filtro activo.'
                              : 'No mailboxes match the selected filter.'}
                        </div>
                        {accounts.length === 0 && (
                          <Button variant="primary" size="sm" onClick={() => setShowAddModal(true)}>
                            <Plus className="w-3.5 h-3.5" />
                            <span>{t('accounts.addBtn')}</span>
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredAccounts.map((acc) => {
                    const hasAuditedHealth =
                      typeof acc.healthScore === 'number' && Number.isFinite(acc.healthScore);
                    const statusInfo = getAccountStatusInfo(acc);
                    const totalSentCount = acc.totalSent ?? 0;
                    const bounceCount = acc.bounceCount ?? 0;
                    const bounceRatePct =
                      totalSentCount > 0 ? ((bounceCount / totalSentCount) * 100).toFixed(1) : null;

                    return (
                      <tr
                        key={acc.id}
                        onClick={() => {
                          setShowAddModal(false);
                          setSelectedAccount(acc);
                        }}
                        className="hover:bg-[#F5F8F6] cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-4 min-w-[200px]">
                          <div className="font-semibold text-[#14213D]">{acc.name}</div>
                          <div className="text-[11px] text-[#475D54] font-mono">{acc.email}</div>
                          {acc.pausedReason && (
                            <div className="text-[11px] text-rose-700 mt-0.5 truncate max-w-[260px]" title={acc.pausedReason}>
                              {acc.pausedReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <Badge variant="neutral" mono className="uppercase">
                            {acc.provider || 'SMTP'}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-[#475D54] whitespace-nowrap">
                          <div>
                            <span className="text-[#14213D] font-bold">{acc.sentToday}</span> /{' '}
                            {acc.dailyLimit}
                          </div>
                          {bounceRatePct !== null && (
                            <div className="text-[11px] text-[#6E8279]">
                              {bounceRatePct}% {language === 'es' ? 'rebote' : 'bounce'}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <Badge
                            variant={statusInfo.variant}
                            dotClassName={statusInfo.dot}
                            title={acc.pausedReason || undefined}
                          >
                            {statusInfo.label}
                          </Badge>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => toggleWarmup(acc.id, e)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                              acc.warmupEnabled
                                ? 'bg-[#E6F6EE] text-[#143326] border-[#B3E2CA] hover:bg-[#B3E2CA]/55'
                                : 'bg-[#ECF2EF] text-[#475D54] border-[#D6E2DC] hover:bg-[#D6E2DC]'
                            }`}
                          >
                            <Flame
                              className={`w-3.5 h-3.5 ${
                                acc.warmupEnabled ? 'text-[#0D9E59]' : 'text-[#6E8279]'
                              }`}
                            />
                            <span>
                              {acc.warmupEnabled ? t('accounts.warmupActive') : t('accounts.warmupPaused')}
                            </span>
                            {acc.warmupEnabled && typeof acc.warmupRampDay === 'number' && acc.warmupRampDay > 0 && (
                              <span className="font-mono tabular-nums text-[10px] opacity-80">
                                · {language === 'es' ? 'Día' : 'D'} {acc.warmupRampDay}
                              </span>
                            )}
                          </button>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {hasAuditedHealth ? (
                            <div className="flex items-center gap-2">
                              <div className="w-16 h-1.5 bg-[#ECF2EF] rounded-full overflow-hidden border border-[#D6E2DC]">
                                <div
                                  className={`h-full rounded-full ${
                                    (acc.healthScore ?? 0) >= 75
                                      ? 'bg-[#0D9E59]'
                                      : (acc.healthScore ?? 0) >= 50
                                        ? 'bg-amber-500'
                                        : 'bg-rose-600'
                                  }`}
                                  style={{ width: `${acc.healthScore}%` }}
                                />
                              </div>
                              <span className="text-[#14213D] font-bold font-mono tabular-nums">
                                {acc.healthScore}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#6E8279] font-mono">
                              {t('accounts.statusUnaudited')}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setShowAddModal(false);
                                setSelectedAccount(acc);
                              }}
                              className="inline-flex items-center gap-1 bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 text-[#143326] border border-[#B3E2CA] px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer"
                            >
                              <span>{t('accounts.auditDnsBtn')}</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => void handleTogglePauseAccount(acc, e)}
                              className="p-1.5 rounded-lg text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] transition cursor-pointer"
                              title={
                                acc.status === 'paused' || acc.status === 'error'
                                  ? language === 'es'
                                    ? 'Reactivar casilla'
                                    : 'Resume mailbox'
                                  : language === 'es'
                                    ? 'Pausar casilla'
                                    : 'Pause mailbox'
                              }
                            >
                              {acc.status === 'paused' || acc.status === 'error' ? (
                                <Play className="w-3.5 h-3.5 text-[#0D9E59]" />
                              ) : (
                                <Pause className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteAccount(acc.id, e)}
                              className="p-1.5 rounded-lg text-[#475D54] hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer"
                              title={language === 'es' ? 'Eliminar cuenta' : 'Delete mailbox'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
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

      {/* Drawer Panel (Sliding in from Right) */}
      {selectedAccount && (
        <>
          <div
            onClick={() => setSelectedAccount(null)}
            className="fixed inset-0 bg-black/75 z-40 transition-opacity"
            aria-hidden="true"
          />
          <div className="fixed inset-y-0 right-0 w-[540px] max-w-full bg-white border-l border-[#D6E2DC] shadow-md z-50 flex flex-col transition-all text-[#14213D]">
            {/* Drawer Header */}
            <div className="h-16 px-6 border-b border-[#D6E2DC] flex items-center justify-between bg-[#F5F8F6] shrink-0">
              <div>
                <h2 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#14213D]" />
                  <span>{selectedAccount.name}</span>
                </h2>
                <div className="text-[11px] text-[#475D54] font-mono">
                  {selectedAccount.email}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAccount(null)}
                className="p-1.5 rounded-lg text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Tabs */}
            <div className="flex border-b border-[#D6E2DC] px-6 gap-6 text-xs font-semibold shrink-0 bg-white">
              <button
                type="button"
                onClick={() => setDrawerTab('dns')}
                className={`py-3 border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
                  drawerTab === 'dns'
                    ? 'border-[#14213D] text-[#14213D]'
                    : 'border-transparent text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{t('accounts.tabDns')}</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('warmup')}
                className={`py-3 border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
                  drawerTab === 'warmup'
                    ? 'border-[#14213D] text-[#14213D]'
                    : 'border-transparent text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                <Flame className="w-4 h-4" />
                <span>{t('accounts.tabWarmup')}</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('general')}
                className={`py-3 border-b-2 transition flex items-center gap-1.5 cursor-pointer ${
                  drawerTab === 'general'
                    ? 'border-[#14213D] text-[#14213D]'
                    : 'border-transparent text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                <span>{t('accounts.tabGeneral')}</span>
              </button>
            </div>

            {/* Drawer Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-[#F5F8F6]">
              {/* Tab: DNS Health Checker */}
              {drawerTab === 'dns' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-[#475D54]">{t('accounts.dnsSubtitle')}</p>
                    <button
                      type="button"
                      onClick={() => runLiveDnsAudit(selectedAccount)}
                      disabled={isAuditingDns}
                      className="flex items-center gap-1.5 bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-50 text-white text-[11px] font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer shrink-0 shadow-sm"
                    >
                      <Activity className={`w-3.5 h-3.5 ${isAuditingDns ? 'animate-spin' : ''}`} />
                      <span>
                        {isAuditingDns
                          ? language === 'es'
                            ? 'Consultando DNS...'
                            : 'Auditing DNS...'
                          : language === 'es'
                          ? 'Auditar DNS en vivo'
                          : 'Audit Live DNS'}
                      </span>
                    </button>
                  </div>

                  {!selectedAccount.dnsChecks || selectedAccount.dnsChecks.length === 0 ? (
                    <div className="bg-white border border-dashed border-[#D6E2DC] rounded-lg p-6 text-center space-y-1.5">
                      <p className="text-xs font-semibold text-[#14213D]">
                        {language === 'es' ? 'Sin registros DNS auditados todavía' : 'No DNS records audited yet'}
                      </p>
                      <p className="text-[11px] text-[#475D54]">
                        {language === 'es'
                          ? 'Ejecutá una auditoría en vivo para verificar SPF, DKIM, DMARC, MX y CTD del dominio.'
                          : 'Run a live audit to verify SPF, DKIM, DMARC, MX, and CTD for this domain.'}
                      </p>
                    </div>
                  ) : (
                    <div className="bg-white border border-[#D6E2DC] rounded-lg divide-y divide-[#D6E2DC]">
                      {selectedAccount.dnsChecks.map((dns, i) => (
                        <div
                          key={i}
                          className={`p-3.5 space-y-2 ${!dns.valid ? 'bg-rose-50/40' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="font-bold text-[11px] text-[#14213D] bg-[#ECF2EF] px-2 py-0.5 rounded font-mono shrink-0">
                                {dns.type}
                              </span>
                              <span className="text-xs text-[#14213D] font-medium leading-snug">
                                {dns.description}
                              </span>
                            </div>
                            <Badge
                              variant={dns.valid ? 'success' : 'danger'}
                              className="whitespace-nowrap shrink-0"
                            >
                              {dns.valid ? t('accounts.dnsItemStatusOk') : t('accounts.dnsItemStatusWarn')}
                            </Badge>
                          </div>

                          <div className="font-mono text-[11px] space-y-0.5 pl-1">
                            <div className="text-[#475D54] break-all">
                              {t('accounts.dnsExpected')}{' '}
                              <span className="text-[#143326] font-semibold">{dns.expected}</span>
                            </div>
                            <div className="text-[#475D54] break-all">
                              {t('accounts.dnsCurrent')}{' '}
                              <span className={dns.valid ? 'text-[#14213D]' : 'text-rose-700'}>
                                {dns.current}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab: Warmup Performance */}
              {drawerTab === 'warmup' && (
                <div className="space-y-4">
                  <div className="bg-white border border-[#D6E2DC] rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#14213D]">
                        {t('accounts.warmupStatsTitle')}
                      </span>
                      <Badge variant="success" mono>
                        {typeof selectedAccount.warmupRescueRate === 'number'
                          ? `${selectedAccount.warmupRescueRate}%`
                          : '—'}{' '}
                        {t('accounts.warmupRescue')}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 text-xs">
                      <div className="bg-[#F5F8F6] p-3 rounded-lg border border-[#D6E2DC]">
                        <div className="text-[#475D54] text-[10px] uppercase font-semibold">
                          {language === 'es' ? 'Enviados Hoy' : 'Sent Today'}
                        </div>
                        <div className="text-base font-bold text-[#14213D] font-mono tabular-nums mt-1">
                          {selectedAccount.warmupToday ?? 0}
                        </div>
                      </div>
                      <div className="bg-[#F5F8F6] p-3 rounded-lg border border-[#D6E2DC]">
                        <div className="text-[#475D54] text-[10px] uppercase font-semibold">
                          {language === 'es' ? 'Total Warmup' : 'Warmup Total'}
                        </div>
                        <div className="text-base font-bold text-[#143326] font-mono tabular-nums mt-1">
                          {selectedAccount.warmupTotal ?? 0}
                        </div>
                      </div>
                      <div className="bg-[#F5F8F6] p-3 rounded-lg border border-[#D6E2DC]">
                        <div className="text-[#475D54] text-[10px] uppercase font-semibold">
                          {language === 'es' ? 'Día Rampa' : 'Ramp Day'}
                        </div>
                        <div className="text-base font-bold text-[#14213D] font-mono tabular-nums mt-1">
                          {selectedAccount.warmupRampDay ?? '—'}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] text-[#475D54] bg-[#ECF2EF] p-2.5 rounded-lg border border-[#D6E2DC] flex items-center gap-2">
                      <Activity className="w-4 h-4 text-[#14213D] shrink-0" />
                      <span>{t('accounts.warmupRampUp')}</span>
                    </div>

                    {warmupMessage && (
                      <div
                        className={`p-2.5 rounded-lg text-xs border flex items-center gap-2 ${
                          warmupMessage.ok
                            ? 'bg-[#E6F6EE] border-[#B3E2CA] text-[#143326]'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}
                      >
                        {warmupMessage.ok ? (
                          <CheckCircle className="w-4 h-4 shrink-0 text-[#0D9E59]" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
                        )}
                        <span>{warmupMessage.text}</span>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2">
                      <Button
                        variant="dark"
                        size="md"
                        className="flex-1"
                        onClick={triggerWarmupRound}
                        loading={isRunningWarmup}
                      >
                        <Flame className="w-4 h-4 text-[#5EE8A5]" />
                        <span>
                          {isRunningWarmup
                            ? language === 'es'
                              ? 'Ejecutando intercambio P2P...'
                              : 'Running P2P exchange...'
                            : language === 'es'
                              ? 'Ejecutar Ronda Warmup'
                              : 'Run Warmup Round'}
                        </span>
                      </Button>

                      <Button
                        variant="secondary"
                        size="md"
                        onClick={triggerAutomatedWarmupCron}
                        loading={isRunningWarmupCron}
                        title={
                          language === 'es'
                            ? 'Ejecutar ronda global de cron warmup (/api/cron/warmup)'
                            : 'Run global warmup cron (/api/cron/warmup)'
                        }
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isRunningWarmupCron ? 'animate-spin' : ''}`} />
                        <span>{language === 'es' ? 'Cron Global' : 'Global Cron'}</span>
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab: General Settings (flat inside drawer surface) */}
              {drawerTab === 'general' && (
                <div className="space-y-4 text-xs">
                  <div>
                    <label className="text-[#475D54] font-medium block mb-1">
                      {language === 'es' ? 'Servidor SMTP' : 'SMTP Server'}
                    </label>
                    <input
                      type="text"
                      disabled
                      value={`${selectedAccount.smtpHost}:${selectedAccount.smtpPort}`}
                      className="w-full bg-[#ECF2EF] border border-[#D6E2DC] rounded-lg p-2 font-mono tabular-nums text-[#475D54]"
                    />
                  </div>
                  <div>
                    <label className="text-[#475D54] font-medium block mb-1">
                      {language === 'es' ? 'Límite Diario de Envíos' : 'Daily Sending Limit'}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={2000}
                        value={selectedAccount.dailyLimit}
                        onChange={(e) =>
                          setSelectedAccount({
                            ...selectedAccount,
                            dailyLimit: Math.max(1, parseInt(e.target.value, 10) || 50)
                          })
                        }
                        className="flex-1 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg p-2 font-mono tabular-nums text-[#14213D] focus:outline-none"
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleSaveDailyLimit()}
                        loading={isSavingLimit}
                      >
                        <span>{language === 'es' ? 'Guardar límite' : 'Save limit'}</span>
                      </Button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#D6E2DC] flex flex-wrap items-center gap-2">
                    <Button
                      variant="dark"
                      size="sm"
                      onClick={() => void handleVerifySmtp()}
                      loading={isVerifyingSmtp}
                    >
                      <Server className="w-3.5 h-3.5" />
                      <span>{language === 'es' ? 'Probar SMTP' : 'Test SMTP'}</span>
                    </Button>

                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleTogglePauseAccount(selectedAccount)}
                    >
                      {selectedAccount.status === 'paused' || selectedAccount.status === 'error' ? (
                        <>
                          <Play className="w-3.5 h-3.5 text-[#0D9E59]" />
                          <span>{language === 'es' ? 'Reactivar casilla' : 'Resume mailbox'}</span>
                        </>
                      ) : (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          <span>{language === 'es' ? 'Pausar casilla' : 'Pause mailbox'}</span>
                        </>
                      )}
                    </Button>
                  </div>

                  {smtpVerifyFeedback && smtpVerifyFeedback.accountId === selectedAccount.id && (
                    <div
                      className={`p-2.5 rounded-lg border flex items-center gap-2 text-xs ${
                        smtpVerifyFeedback.ok
                          ? 'bg-[#E6F6EE] border-[#B3E2CA] text-[#143326]'
                          : 'bg-rose-50 border-rose-200 text-rose-700'
                      }`}
                    >
                      {smtpVerifyFeedback.ok ? (
                        <CheckCircle className="w-4 h-4 shrink-0 text-[#0D9E59]" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                      )}
                      <span>{smtpVerifyFeedback.text}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Add Mailbox Modal */}
      {showAddModal && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddModal(false);
          }}
          className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4 transition-opacity"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white border border-[#D6E2DC] rounded-2xl p-6 max-w-lg w-full max-h-[90vh] overflow-y-auto space-y-4 shadow-md text-[#14213D]"
          >
            <div className="flex items-center justify-between border-b border-[#D6E2DC] pb-3">
              <h2 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                <Server className="w-4 h-4 text-[#14213D]" />
                <span>{t('accounts.modalTitle')}</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-lg text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] transition cursor-pointer"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Clean Mode Tabs: OAuth 1-Click vs Manual SMTP */}
            <div className="grid grid-cols-2 gap-1 bg-[#ECF2EF] p-1 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setAddMode('oauth');
                  setAddFormError(null);
                }}
                className={`py-1.5 px-3 rounded-md text-xs font-semibold transition cursor-pointer ${
                  addMode === 'oauth'
                    ? 'bg-[#14213D] text-white'
                    : 'text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                {language === 'es' ? 'OAuth 1-Click' : 'OAuth 1-Click'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddMode('smtp');
                  setOauthError(null);
                }}
                className={`py-1.5 px-3 rounded-md text-xs font-semibold transition cursor-pointer ${
                  addMode === 'smtp'
                    ? 'bg-[#14213D] text-white'
                    : 'text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                {language === 'es' ? 'SMTP Manual' : 'Manual SMTP'}
              </button>
            </div>

            {addMode === 'oauth' ? (
              <div className="space-y-3.5">
                <p className="text-xs text-[#475D54] leading-relaxed">
                  {language === 'es'
                    ? 'Conectá tu casilla corporativa con defaults SMTP automáticos y auditoría DNS en vivo.'
                    : 'Connect your workspace mailbox with automatic SMTP defaults and live DNS verification.'}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => startOAuthConnection('google')}
                    disabled={isConnectingOauth}
                    className={`flex items-center gap-2.5 px-3.5 py-3 rounded-xl border text-left transition disabled:opacity-50 cursor-pointer ${
                      oauthProvider === 'google'
                        ? 'bg-[#E6F6EE] border-[#14213D] text-[#14213D]'
                        : 'bg-white hover:bg-[#F5F8F6] border-[#D6E2DC] hover:border-[#6E8279] text-[#14213D]'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-lg bg-[#F5F8F6] border border-[#D6E2DC] flex items-center justify-center shrink-0">
                      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold">Google Workspace</div>
                      <div className="text-[10px] text-[#475D54] font-mono">
                        OAuth 2.0 · smtp.gmail.com:587
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => startOAuthConnection('microsoft')}
                    disabled={isConnectingOauth}
                    className={`flex items-center gap-2.5 px-3.5 py-3 rounded-xl border text-left transition disabled:opacity-50 cursor-pointer ${
                      oauthProvider === 'microsoft'
                        ? 'bg-[#E6F6EE] border-[#14213D] text-[#14213D]'
                        : 'bg-white hover:bg-[#F5F8F6] border-[#D6E2DC] hover:border-[#6E8279] text-[#14213D]'
                    }`}
                  >
                    <span className="w-8 h-8 rounded-lg bg-[#F5F8F6] border border-[#D6E2DC] flex items-center justify-center shrink-0">
                      <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="2" y="2" width="9" height="9" fill="#F25022" />
                        <rect x="13" y="2" width="9" height="9" fill="#7FBA00" />
                        <rect x="2" y="13" width="9" height="9" fill="#00A4EF" />
                        <rect x="13" y="13" width="9" height="9" fill="#FFB900" />
                      </svg>
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold">Microsoft 365</div>
                      <div className="text-[10px] text-[#475D54] font-mono">
                        OAuth 2.0 · smtp.office365.com:587
                      </div>
                    </div>
                  </button>
                </div>

                {oauthError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{oauthError}</span>
                  </div>
                )}

                {oauthProvider && (
                  <form
                    onSubmit={confirmOAuthConnect}
                    className="pt-3 border-t border-[#D6E2DC] space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#14213D]">
                        {oauthProvider === 'google' ? 'Google Workspace' : 'Microsoft 365'} ·{' '}
                        <span className="font-mono text-[#475D54]">
                          {oauthSmtpDefaults?.smtpHost}:{oauthSmtpDefaults?.smtpPort}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setOauthProvider(null);
                          setOauthError(null);
                        }}
                        className="text-[#475D54] hover:text-[#14213D] text-[10px] cursor-pointer"
                      >
                        {t('common.cancel')}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-[#475D54] font-medium">
                          {t('accounts.nicknameLabel')}
                        </label>
                        <input
                          type="text"
                          required
                          value={oauthName}
                          onChange={(e) => setOauthName(e.target.value)}
                          className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-2.5 py-1.5 text-xs text-[#14213D] focus:outline-none focus:border-[#0D9E59]"
                          placeholder={
                            oauthProvider === 'google' ? 'Google Workspace' : 'Microsoft 365'
                          }
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[#475D54] font-medium">
                          {t('accounts.emailLabel')}
                        </label>
                        <input
                          type="email"
                          required
                          autoFocus
                          value={oauthEmail}
                          onChange={(e) => setOauthEmail(e.target.value)}
                          className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#14213D] focus:outline-none focus:border-[#0D9E59]"
                          placeholder={
                            oauthProvider === 'google'
                              ? 'nombre@empresa.com'
                              : 'nombre@corporativo.com'
                          }
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isConnectingOauth}
                      className="w-full flex items-center justify-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-50 text-white text-xs font-semibold py-2 rounded-lg transition cursor-pointer"
                    >
                      <CheckCircle className="w-3.5 h-3.5 text-[#5EE8A5]" />
                      <span>
                        {isConnectingOauth
                          ? language === 'es'
                            ? 'Conectando y auditando DNS...'
                            : 'Connecting & auditing DNS...'
                          : language === 'es'
                            ? 'Confirmar Conexión OAuth + Auditar DNS'
                            : 'Confirm OAuth Connection + Audit DNS'}
                      </span>
                    </button>
                  </form>
                )}

                <div className="pt-2 border-t border-[#D6E2DC] flex items-center justify-between text-[11px] text-[#475D54]">
                  <span>
                    {language === 'es'
                      ? '¿Usás AWS SES, Resend, Postmark o App Password?'
                      : 'Using AWS SES, Resend, Postmark, or App Password?'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAddMode('smtp')}
                    className="font-semibold text-[#14213D] hover:underline cursor-pointer"
                  >
                    {language === 'es' ? 'Ir a SMTP Manual →' : 'Switch to Manual SMTP →'}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAddAccount} className="space-y-3">
                {addFormError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{addFormError}</span>
                  </div>
                )}

                <div>
                  <label className="text-xs text-[#475D54] font-medium">
                    {t('accounts.nicknameLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                    placeholder={t('accounts.nicknamePlaceholder')}
                  />
                </div>

                <div>
                  <label className="text-xs text-[#475D54] font-medium">
                    {t('accounts.emailLabel')}
                  </label>
                  <input
                    type="email"
                    required
                    value={formData.email}
                    onChange={(e) => {
                      const nextEmail = e.target.value;
                      setFormData((prev) => ({
                        ...prev,
                        email: nextEmail,
                        smtpUser: smtpUserCustom ? prev.smtpUser : nextEmail,
                      }));
                    }}
                    className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs font-mono text-[#14213D] focus:outline-none"
                    placeholder={t('accounts.emailPlaceholder')}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="text-xs text-[#475D54] font-medium">
                      {t('accounts.serverLabel')}
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.smtpHost}
                      onChange={(e) => setFormData({ ...formData, smtpHost: e.target.value })}
                      className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                      placeholder="smtp.gmail.com"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[#475D54] font-medium">
                      {t('accounts.portLabel')}
                    </label>
                    <input
                      type="number"
                      required
                      value={formData.smtpPort}
                      onChange={(e) => setFormData({ ...formData, smtpPort: e.target.value })}
                      className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[#14213D] focus:outline-none"
                      placeholder="587"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs text-[#475D54] font-medium">
                    {language === 'es' ? 'Usuario SMTP (opcional si difiere del email)' : 'SMTP Username (optional if different)'}
                  </label>
                  <input
                    type="text"
                    value={formData.smtpUser}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSmtpUserCustom(val.trim().length > 0 && val !== formData.email);
                      setFormData({ ...formData, smtpUser: val });
                    }}
                    className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs font-mono text-[#14213D] focus:outline-none"
                    placeholder={
                      language === 'es'
                        ? 'Igual al email (o usuario SES / Resend / Postmark)'
                        : 'Same as email (or SES / Resend / Postmark user)'
                    }
                  />
                </div>

                <div>
                  <label className="text-xs text-[#475D54] font-medium">
                    {t('accounts.passwordLabel')}
                  </label>
                  <input
                    type="password"
                    required
                    value={formData.smtpPass}
                    onChange={(e) => setFormData({ ...formData, smtpPass: e.target.value })}
                    className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                    placeholder={
                      language === 'es'
                        ? 'Contraseña de Aplicación (16 letras)'
                        : 'App Password (16 characters)'
                    }
                  />
                </div>

                {/* Google App Password Tip */}
                <div className="bg-[#ECF2EF] border border-[#D6E2DC] rounded-xl p-3 text-[11px] text-[#14213D] space-y-1">
                  <div className="font-semibold flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 text-[#14213D] shrink-0" />
                      <span>
                        {language === 'es'
                          ? '¿Usas Gmail o Google Workspace?'
                          : 'Using Gmail or Google Workspace?'}
                      </span>
                    </span>
                    <a
                      href="https://myaccount.google.com/apppasswords"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#14213D] font-semibold hover:underline flex items-center gap-1 text-[10px]"
                    >
                      <span>
                        {language === 'es' ? 'Generar Contraseña de App' : 'Generate App Password'}
                      </span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                  <p className="text-[#475D54] leading-relaxed text-[10px]">
                    {language === 'es'
                      ? 'Google bloquea las contraseñas habituales en SMTP. Debes generar una Contraseña de Aplicación de 16 letras en Seguridad de tu cuenta de Google.'
                      : 'Google blocks normal account passwords on SMTP. Generate a 16-character App Password in Google Account Security.'}
                  </p>
                </div>

                <div>
                  <label className="text-xs text-[#475D54] font-medium">
                    {t('accounts.limitLabel')}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    value={formData.dailyLimit}
                    onChange={(e) => setFormData({ ...formData, dailyLimit: e.target.value })}
                    className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-[#14213D] focus:outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] text-[#14213D] text-xs font-semibold rounded-lg transition cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-4 py-2 bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition cursor-pointer"
                  >
                    {isSaving
                      ? language === 'es'
                        ? 'Guardando...'
                        : 'Saving...'
                      : t('accounts.saveAndVerify')}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
