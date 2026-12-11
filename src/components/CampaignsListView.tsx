'use client';

import React, { useState } from 'react';
import {
  Plus,
  Search,
  Play,
  Pause,
  Trash2,
  Mail,
  Copy,
  Eye,
} from 'lucide-react';
import { Campaign, SenderAccount, ROLE_PERMISSIONS, normalizeRole } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import {countLeads, type LeadCount} from '@/core/services/leadOverview';
import { loadReviewConfirmation } from './MarketReviewNotice';
import { applyMarketReviewAckToOptions } from '@/core/services/MarketReviewGuard';
import { PageHeader } from '@/components/ui/PageHeader';
import { MetricStrip } from '@/components/ui/MetricStrip';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useAnalyticsReport } from './useAnalyticsReport';

interface CampaignsListViewProps {
  campaigns: Campaign[];
  leadCounts: LeadCount[];
  accounts?: SenderAccount[];
  onSelectCampaign: (campaign: Campaign) => void;
  onCreateCampaign: () => void;
  onRefreshCampaigns: () => void;
}

export default function CampaignsListView({
  campaigns,
  leadCounts,
  accounts = [],
  onSelectCampaign,
  onCreateCampaign,
  onRefreshCampaigns,
}: CampaignsListViewProps) {
  const { t, language } = useLanguage();
  const { user, currentWorkspace } = useAuth();
  const { showToast, confirm } = useFeedback();
  const isEs = language === 'es';
  const isReadOnly = ROLE_PERMISSIONS[normalizeRole(user?.role)].isReadOnly;

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused' | 'draft'>('all');
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  const filteredCampaigns = campaigns.filter((c) => {
    const matchesSearch = c.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const analytics = useAnalyticsReport({ workspaceId: currentWorkspace.id, timezone: 'UTC', bucket: 'month' },
    JSON.stringify(campaigns.map(c => [c.id, c.updatedAt, c.stats])));
  const totalSent = analytics.data?.totals.sent;
  const totalReplied = analytics.data?.totals.replied;

  const handleToggleStatus = async (c: Campaign, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isReadOnly) return;

    const nextStatus = c.status === 'active' ? 'paused' : 'active';
    let nextOptions = c.options;
    let acknowledged = false;

    if (nextStatus === 'active') {
      const review=await loadReviewConfirmation(c,c.workspaceId || currentWorkspace.id,isEs,'activate').catch(()=>null);
      if (!review) { showToast({title:isEs?'Revisión de mercado no disponible':'Market review unavailable',variant:'error'}); return; }
      const {count,countryCodes,confirmOptions}=review;
      if (count > 0) {
        const confirmed = await confirm(confirmOptions);
        if (!confirmed) return;
        acknowledged = true;
        nextOptions = applyMarketReviewAckToOptions(c, countryCodes, user?.email);
      }
    }

    setActionLoadingId(c.id);
    try {
      const res = await fetch(
        `/api/campaigns/${c.id}?workspaceId=${encodeURIComponent(c.workspaceId || currentWorkspace.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...c,
            workspaceId: c.workspaceId || currentWorkspace.id,
            status: nextStatus,
            ...(nextOptions ? { options: nextOptions } : {}),
            marketReviewAcknowledged: acknowledged,
          }),
        }
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(
          errData?.error || (isEs ? 'No se pudo actualizar el estado' : 'Failed to update status')
        );
      }
      onRefreshCampaigns();
      showToast({
        title:
          nextStatus === 'active'
            ? isEs
              ? 'Campaña activada'
              : 'Campaign activated'
            : isEs
              ? 'Campaña pausada'
              : 'Campaign paused',
        description: c.name,
        variant: 'success',
      });
    } catch (err) {
      console.error('Error toggling campaign status:', err);
      showToast({
        title: isEs ? 'Error al cambiar estado de la campaña' : 'Failed to update campaign status',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleDelete = async (c: Campaign, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isReadOnly) return;

    const confirmed = await confirm({
      title: isEs ? 'Eliminar campaña' : 'Delete campaign',
      description: isEs
        ? `¿Seguro que deseas eliminar la campaña "${c.name}"? Esta acción no se puede deshacer.`
        : `Are you sure you want to delete "${c.name}"? This action cannot be undone.`,
      confirmLabel: isEs ? 'Eliminar' : 'Delete',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'danger',
    });
    if (!confirmed) return;

    setActionLoadingId(c.id);
    try {
      const res = await fetch(`/api/campaigns/${c.id}`, { method: 'DELETE' });
      if (!res.ok) {
        throw new Error(isEs ? 'No se pudo eliminar la campaña' : 'Failed to delete campaign');
      }
      onRefreshCampaigns();
      showToast({
        title: isEs ? 'Campaña eliminada' : 'Campaign deleted',
        description: c.name,
        variant: 'success',
      });
    } catch (err) {
      console.error('Error deleting campaign:', err);
      showToast({
        title: isEs ? 'Error al eliminar campaña' : 'Failed to delete campaign',
        variant: 'error',
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleDuplicate = async (c: Campaign, e: React.MouseEvent) => {
    e.stopPropagation();
    if (isReadOnly) return;

    setActionLoadingId(c.id);
    try {
      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...c,
          id: undefined,
          workspaceId: currentWorkspace.id,
          name: `${c.name} (${isEs ? 'Copia' : 'Copy'})`,
          status: 'draft',
          stats: { sent: 0, opened: 0, replied: 0, bounced: 0, opportunities: 0 },
        }),
      });
      if (!res.ok) {
        throw new Error(isEs ? 'No se pudo duplicar la campaña' : 'Failed to duplicate campaign');
      }
      onRefreshCampaigns();
      showToast({
        title: isEs ? 'Campaña duplicada' : 'Campaign duplicated',
        description: `${c.name} (${isEs ? 'Copia' : 'Copy'})`,
        variant: 'success',
      });
    } catch (err) {
      console.error('Error duplicating campaign:', err);
      showToast({
        title: isEs ? 'Error al duplicar campaña' : 'Failed to duplicate campaign',
        variant: 'error',
      });
    } finally {
      setActionLoadingId(null);
    }
  };

  const activeCount = campaigns.filter((c) => c.status === 'active').length;
  const pausedCount = campaigns.filter((c) => c.status === 'paused').length;
  const draftCount = campaigns.filter((c) => c.status === 'draft').length;

  const dayNames = isEs
    ? ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const formatDaysCompact = (days?: number[]) => {
    if (!Array.isArray(days) || days.length === 0) return isEs ? 'Todos los días' : 'Daily';
    if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) {
      return isEs ? 'Lun–Vie' : 'Mon–Fri';
    }
    return days.map((d) => dayNames[d] ?? '').filter(Boolean).join(', ');
  };

  const getStatusLabel = (status: Campaign['status']) => {
    if (status === 'active') return t('common.active');
    if (status === 'paused') return t('common.paused');
    if (status === 'completed') return t('common.completed');
    return t('common.draft');
  };

  const getStatusBadgeVariant = (status: Campaign['status']) => {
    if (status === 'active') return 'success';
    if (status === 'paused') return 'warning';
    if (status === 'completed') return 'dark';
    return 'neutral';
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#F5F8F6] text-[#14213D] overflow-hidden">
      <PageHeader
        title={t('nav.campaigns')}
        subtitle={
          isEs
            ? 'Secuencias de prospección, ventanas horarias y asignación de casillas.'
            : 'Outreach sequences, sending windows, and mailbox rotation.'
        }
        badge={
          isReadOnly ? (
            <Badge variant="neutral">
              <Eye className="w-3 h-3" />
              <span>{isEs ? 'Solo lectura' : 'Read-only'}</span>
            </Badge>
          ) : undefined
        }
        actions={
          !isReadOnly ? (
            <Button onClick={onCreateCampaign} variant="primary" size="md">
              <Plus className="w-4 h-4" />
              <span>{isEs ? 'Nueva Secuencia' : 'New Sequence'}</span>
            </Button>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {/* Flat Interactive MetricStrip */}
        <MetricStrip
          items={[
            {
              id: 'all-campaigns',
              label: isEs ? 'Total Secuencias' : 'Total Sequences',
              value: campaigns.length,
              sublabel: isEs ? `${draftCount} borrador(es)` : `${draftCount} draft(s)`,
              active: statusFilter === 'all',
              onClick: () => setStatusFilter('all'),
            },
            {
              id: 'active-campaigns',
              label: isEs ? 'Activas' : 'Active',
              value: activeCount,
              sublabel: isEs ? `${pausedCount} pausada(s)` : `${pausedCount} paused`,
              tone: activeCount > 0 ? 'positive' : 'default',
              active: statusFilter === 'active',
              onClick: () => setStatusFilter(statusFilter === 'active' ? 'all' : 'active'),
            },
            {
              id: 'sent-emails',
              label: isEs ? 'Correos Enviados' : 'Emails Sent',
                value: totalSent?.toLocaleString() ?? '—',
                sublabel: analytics.error ? (isEs ? 'Métricas no disponibles' : 'Metrics unavailable') : (isEs ? 'Historial disponible · incluye seguimientos' : 'Available history · includes follow-ups'),
            },
            {
              id: 'reply-rate',
              label: isEs ? 'Respuestas' : 'Replies',
                value: totalReplied?.toLocaleString() ?? '—',
                sublabel: isEs ? 'Contactos únicos por campaña' : 'Unique contacts per campaign',
                tone: (totalReplied || 0) > 0 ? 'positive' : 'default',
            },
          ]}
        />

        {/* Compact Filter & Search Toolbar */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-[#6E8279] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isEs ? 'Buscar secuencias...' : 'Search sequences...'}
              className="w-full bg-white border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg pl-9 pr-3 py-1.5 text-xs text-[#14213D] placeholder-[#475D54]/70 focus:outline-none transition"
            />
          </div>

          <div className="flex items-center gap-1 bg-white border border-[#D6E2DC] p-1 rounded-lg w-full sm:w-auto flex-wrap">
            {(
              [
                { id: 'all', label: isEs ? 'Todas' : 'All', count: campaigns.length },
                { id: 'active', label: isEs ? 'Activas' : 'Active', count: activeCount },
                { id: 'paused', label: isEs ? 'Pausadas' : 'Paused', count: pausedCount },
                { id: 'draft', label: isEs ? 'Borradores' : 'Drafts', count: draftCount },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-[#14213D] text-white'
                    : 'text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF]'
                }`}
              >
                {tab.label} (<span className="font-mono tabular-nums">{tab.count}</span>)
              </button>
            ))}
          </div>
        </div>

        {/* Dense Operational Sequences Table */}
        {filteredCampaigns.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 bg-white border border-dashed border-[#D6E2DC] rounded-xl text-center">
            <div className="w-12 h-12 rounded-xl bg-[#ECF2EF] border border-[#D6E2DC] text-[#14213D] flex items-center justify-center mb-3">
              <Mail className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-[#14213D]">
              {isEs ? 'No se encontraron secuencias' : 'No sequences found'}
            </h3>
            <p className="text-xs text-[#475D54] max-w-sm mt-1 mb-4">
              {isReadOnly
                ? isEs
                  ? 'No hay secuencias disponibles en este espacio de trabajo todavía.'
                  : 'There are no sequences available in this workspace yet.'
                : isEs
                  ? 'Crea tu primera secuencia para definir pasos, ventana horaria y cuentas remitentes.'
                  : 'Create your first sequence to configure steps, sending windows, and sender mailboxes.'}
            </p>
            {!isReadOnly && (
              <Button onClick={onCreateCampaign} variant="primary" size="md">
                <Plus className="w-4 h-4" />
                <span>{isEs ? 'Crear Primera Secuencia' : 'Create First Sequence'}</span>
              </Button>
            )}
          </div>
        ) : (
          <div className="bg-white border border-[#D6E2DC] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#ECF2EF] text-[#475D54] uppercase tracking-wider text-[11px] border-b border-[#D6E2DC]">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">{isEs ? 'Secuencia' : 'Sequence'}</th>
                    <th className="py-2.5 px-4 font-semibold">{isEs ? 'Estado' : 'Status'}</th>
                    <th className="py-2.5 px-4 font-semibold">{isEs ? 'Casillas remitentes' : 'Sender mailboxes'}</th>
                    <th className="py-2.5 px-4 font-semibold">{isEs ? 'Ventana horaria' : 'Send window'}</th>
                    <th className="py-2.5 px-4 font-semibold text-right">{isEs ? 'Enviados' : 'Sent'}</th>
                    <th className="py-2.5 px-4 font-semibold text-right">{isEs ? 'Respuestas' : 'Replies'}</th>
                    <th className="py-2.5 px-4 font-semibold text-right">{isEs ? 'Acciones' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D6E2DC] text-[#14213D]">
                  {filteredCampaigns.map((camp) => {
                    const leadTotal = countLeads(leadCounts,camp.id);
                    const stepsCount = camp.steps?.length || 0;
                    const measured = analytics.data?.campaigns.find(row => row.campaign_id === camp.id);
                    const sent = analytics.data ? measured?.sent || 0 : undefined;
                    const reached = analytics.data ? measured?.reached || 0 : undefined;
                    const replied = analytics.data ? measured?.replied || 0 : undefined;

                    const linkedAccounts = (camp.senderAccountIds || [])
                      .map((id) => accounts.find((a) => a.id === id))
                      .filter((a): a is SenderAccount => Boolean(a));
                    const senderIdsCount = camp.senderAccountIds?.length || 0;
                    const senderSummary =
                      linkedAccounts.length > 0
                        ? linkedAccounts.length === 1
                          ? linkedAccounts[0].email
                          : `${linkedAccounts[0].email} +${linkedAccounts.length - 1}`
                        : senderIdsCount > 0
                          ? isEs
                            ? `${senderIdsCount} casilla(s)`
                            : `${senderIdsCount} mailbox(es)`
                          : isEs
                            ? 'Pool automático (activas)'
                            : 'Auto pool (active)';
                    const senderTooltip =
                      linkedAccounts.length > 0
                        ? linkedAccounts.map((a) => a.email).join(', ')
                        : undefined;

                    const fromTime = camp.schedule?.timing?.from || '09:00';
                    const toTime = camp.schedule?.timing?.to || '17:00';
                    const dailyLimit = camp.schedule?.dailyLimit || 50;

                    return (
                      <tr
                        key={camp.id}
                        onClick={() => onSelectCampaign(camp)}
                        className="hover:bg-[#F5F8F6] cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4 min-w-[200px]">
                          <div className="font-semibold text-[#14213D] truncate max-w-[260px]">
                            {camp.name}
                          </div>
                          <div className="text-[11px] text-[#475D54] font-mono tabular-nums mt-0.5">
                            {stepsCount} {isEs ? 'pasos' : 'steps'} · {leadTotal}{' '}
                            {isEs ? 'contactos' : 'contacts'}
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <Badge
                            variant={getStatusBadgeVariant(camp.status)}
                            dotClassName={
                              camp.status === 'active'
                                ? 'bg-[#0D9E59]'
                                : camp.status === 'paused'
                                  ? 'bg-amber-500'
                                  : 'bg-[#6E8279]'
                            }
                          >
                            {getStatusLabel(camp.status)}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 min-w-[160px]" title={senderTooltip}>
                          <span className="text-[11px] font-mono text-[#14213D] truncate block max-w-[210px]">
                            {senderSummary}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono tabular-nums text-[11px] text-[#14213D]">
                            {fromTime}–{toTime}{' '}
                            <span className="text-[#475D54] font-sans">
                              ({formatDaysCompact(camp.schedule?.days)})
                            </span>
                          </div>
                          <div className="text-[11px] text-[#475D54] font-mono tabular-nums">
                            {dailyLimit}
                            {t('accounts.perDay')}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap font-mono tabular-nums">
                          <div className="font-semibold text-[#14213D]">{sent?.toLocaleString() ?? '—'}</div>
                          <div className="text-[11px] text-[#475D54]">
                            {reached ?? '—'} {isEs ? 'contactos alcanzados' : 'contacts reached'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap font-mono tabular-nums">
                          <div className="font-semibold text-[#143326]">{replied?.toLocaleString() ?? '—'}</div>
                          <div className="text-[11px] text-[#475D54]">{isEs ? 'contactos únicos' : 'unique contacts'}</div>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            {!isReadOnly && (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => handleToggleStatus(camp, e)}
                                  disabled={actionLoadingId === camp.id}
                                  title={
                                    camp.status === 'active'
                                      ? isEs
                                        ? 'Pausar secuencia'
                                        : 'Pause sequence'
                                      : isEs
                                        ? 'Activar secuencia'
                                        : 'Activate sequence'
                                  }
                                  className="p-1.5 rounded-lg text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] border border-transparent hover:border-[#D6E2DC] transition cursor-pointer disabled:opacity-50"
                                >
                                  {camp.status === 'active' ? (
                                    <Pause className="w-3.5 h-3.5" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleDuplicate(camp, e)}
                                  disabled={actionLoadingId === camp.id}
                                  title={isEs ? 'Duplicar secuencia' : 'Duplicate'}
                                  className="p-1.5 rounded-lg text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] border border-transparent hover:border-[#D6E2DC] transition cursor-pointer disabled:opacity-50"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleDelete(camp, e)}
                                  disabled={actionLoadingId === camp.id}
                                  title={isEs ? 'Eliminar secuencia' : 'Delete'}
                                  className="p-1.5 rounded-lg text-[#475D54] hover:text-rose-700 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
