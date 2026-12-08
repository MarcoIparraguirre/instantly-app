'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  CheckCircle2,
  CheckSquare,
  Square,
  Edit3,
  FileSpreadsheet,
  RefreshCw,
  Clock,
  AlertTriangle,
  MessageSquare,
  Eye,
  Flag,
  Ban,
} from 'lucide-react';
import { Campaign, Lead, LeadStatus, ROLE_PERMISSIONS, normalizeRole } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import EditLeadModal from './EditLeadModal';
import LeadImportModal from './LeadImportModal';
import { filterNonCoreCustomColumns } from '@/core/utils/leadColumns';

interface LeadFinderViewProps {
  campaigns: Campaign[];
  leads?: Lead[];
  onLeadsInjected: () => void;
}

export default function LeadFinderView(props: LeadFinderViewProps) {
  const { user, currentWorkspace } = useAuth();
  const isReadOnly = ROLE_PERMISSIONS[normalizeRole(user?.role)].isReadOnly;

  return (
    <LeadFinderViewContent
      key={currentWorkspace.id}
      workspaceId={currentWorkspace.id}
      isReadOnly={isReadOnly}
      {...props}
    />
  );
}

interface LeadFinderViewContentProps extends LeadFinderViewProps {
  workspaceId: string;
  isReadOnly: boolean;
}

function LeadFinderViewContent({
  workspaceId,
  isReadOnly,
  campaigns,
  leads: propLeads,
  onLeadsInjected
}: LeadFinderViewContentProps) {
  const { t, language } = useLanguage();
  const { showToast, confirm } = useFeedback();
  const isEs = language === 'es';

  const [fetchedLeads, setFetchedLeads] = useState<Lead[]>([]);
  const [selectedCampaignFilter, setSelectedCampaignFilter] = useState<string>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('all');
  const [selectedCountryFilter, setSelectedCountryFilter] = useState<string>('all');
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<string>('all');
  const [selectedAudienceFilter, setSelectedAudienceFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const allLeads = propLeads ?? fetchedLeads;

  const refreshLeads = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const res = await fetch(`/api/leads?workspaceId=${encodeURIComponent(workspaceId)}`, {
        cache: 'no-store'
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data)) {
        setFetchedLeads(data);
      }
      onLeadsInjected();
    } catch (err) {
      console.error(err);
      showToast({
        title: isEs ? 'Error al actualizar contactos' : 'Failed to refresh leads',
        variant: 'error'
      });
    } finally {
      setIsRefreshing(false);
    }
  }, [workspaceId, onLeadsInjected, showToast, isEs]);

  useEffect(() => {
    if (propLeads !== undefined) return;
    let active = true;
    fetch(`/api/leads?workspaceId=${encodeURIComponent(workspaceId)}`, {
      cache: 'no-store'
    })
      .then((res) => res.json())
      .then((data) => {
        if (active && Array.isArray(data)) {
          setFetchedLeads(data);
        }
      })
      .catch((err) => {
        console.error(err);
      });
    return () => {
      active = false;
    };
  }, [propLeads, workspaceId]);

  const getCampaignName = (campId: string) => {
    return (
      campaigns.find((c) => c.id === campId)?.name ||
      (isEs ? 'Grupo General' : 'General Group')
    );
  };

  const getStatusBadge = (status: LeadStatus) => {
    switch (status) {
      case 'sent':
        return {
          label: isEs ? 'Enviado' : 'Sent',
          cls: 'bg-[#E6F6EE] text-[#14213D] border-[#B3E2CA]',
          Icon: CheckCircle2
        };
      case 'opened':
        return {
          label: isEs ? 'Abierto' : 'Opened',
          cls: 'bg-sky-50 text-sky-800 border-sky-200',
          Icon: Eye
        };
      case 'replied':
        return {
          label: isEs ? 'Respondido' : 'Replied',
          cls: 'bg-[#14213D] text-white border-[#14213D]',
          Icon: MessageSquare
        };
      case 'bounced':
        return {
          label: isEs ? 'Rebotado' : 'Bounced',
          cls: 'bg-rose-50 text-rose-700 border-rose-200',
          Icon: AlertTriangle
        };
      case 'unsubscribed':
        return {
          label: isEs ? 'Baja' : 'Unsubscribed',
          cls: 'bg-[#ECF2EF] text-[#475D54] border-[#D6E2DC]',
          Icon: Ban
        };
      case 'completed':
        return {
          label: isEs ? 'Secuencia Completa' : 'Completed',
          cls: 'bg-[#E6F6EE] text-[#143326] border-[#B3E2CA]',
          Icon: Flag
        };
      case 'pending':
      default:
        return {
          label: isEs ? 'Pendiente' : 'Pending',
          cls: 'bg-amber-50 text-amber-800 border-amber-200',
          Icon: Clock
        };
    }
  };

  const uniqueCountries = Array.from(
    new Set(
      allLeads
        .map((l) => l.processingContext?.countryCode?.trim())
        .filter((v): v is string => Boolean(v))
    )
  ).sort();

  const uniqueSources = Array.from(
    new Set(
      allLeads
        .map((l) => l.processingContext?.source?.trim())
        .filter((v): v is string => Boolean(v))
    )
  ).sort();

  const filteredLeads = allLeads.filter((lead) => {
    if (selectedCampaignFilter !== 'all' && lead.campaignId !== selectedCampaignFilter) {
      return false;
    }
    if (selectedStatusFilter !== 'all' && lead.status !== selectedStatusFilter) {
      return false;
    }
    if (
      selectedCountryFilter !== 'all' &&
      (lead.processingContext?.countryCode || '') !== selectedCountryFilter
    ) {
      return false;
    }
    if (
      selectedSourceFilter !== 'all' &&
      (lead.processingContext?.source || '') !== selectedSourceFilter
    ) {
      return false;
    }
    if (
      selectedAudienceFilter !== 'all' &&
      (lead.processingContext?.audienceType || '') !== selectedAudienceFilter
    ) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const inBasic =
        (lead.email || '').toLowerCase().includes(q) ||
        (lead.firstName || '').toLowerCase().includes(q) ||
        (lead.lastName || '').toLowerCase().includes(q) ||
        (lead.companyName || '').toLowerCase().includes(q) ||
        (lead.processingContext?.countryCode || '').toLowerCase().includes(q) ||
        (lead.processingContext?.source || '').toLowerCase().includes(q) ||
        (lead.processingContext?.audienceType || '').toLowerCase().includes(q) ||
        (lead.processingContext?.evidenceNote || '').toLowerCase().includes(q);
      const inCustom = Object.values(lead.customVariables || {}).some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
      if (!inBasic && !inCustom) return false;
    }
    return true;
  });

  const hasActiveFilters =
    selectedCampaignFilter !== 'all' ||
    selectedStatusFilter !== 'all' ||
    selectedCountryFilter !== 'all' ||
    selectedSourceFilter !== 'all' ||
    selectedAudienceFilter !== 'all' ||
    searchQuery.trim().length > 0;

  const clearFilters = () => {
    setSelectedCampaignFilter('all');
    setSelectedStatusFilter('all');
    setSelectedCountryFilter('all');
    setSelectedSourceFilter('all');
    setSelectedAudienceFilter('all');
    setSearchQuery('');
  };

  const dynamicColumns = filterNonCoreCustomColumns(
    Array.from(new Set(filteredLeads.flatMap((l) => Object.keys(l.customVariables || {}))))
  );

  const toggleSelectLead = (id: string) => {
    setSelectedLeadIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedLeadIds.length === filteredLeads.length) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(filteredLeads.map((l) => l.id));
    }
  };

  const handleBulkStatusChange = async (newStatus: LeadStatus) => {
    if (isReadOnly || selectedLeadIds.length === 0) return;

    const selectedSet = new Set(selectedLeadIds);
    const selectedLeads = allLeads.filter((l) => selectedSet.has(l.id));
    const protectedCount = selectedLeads.filter((l) => l.status === 'unsubscribed').length;
    const toUpdate = selectedLeads.filter((l) => l.status !== 'unsubscribed');

    if (toUpdate.length === 0) {
      showToast({
        title: isEs ? 'Contactos protegidos' : 'Protected contacts',
        description: isEs
          ? 'Los contactos dados de baja no pueden reactivarse.'
          : 'Unsubscribed contacts cannot be reactivated.',
        variant: 'info'
      });
      return;
    }

    const statusActionLabel =
      newStatus === 'unsubscribed'
        ? isEs
          ? 'Dar de baja'
          : 'Unsubscribe'
        : newStatus === 'pending'
          ? isEs
            ? 'Pendiente'
            : 'Pending'
          : isEs
            ? 'Enviado'
            : 'Sent';

    const confirmed = await confirm({
      title:
        newStatus === 'unsubscribed'
          ? isEs
            ? 'Dar de baja contactos seleccionados'
            : 'Unsubscribe selected contacts'
          : isEs
            ? 'Cambiar estado en lote'
            : 'Bulk status update',
      description:
        newStatus === 'unsubscribed'
          ? isEs
            ? `¿Dar de baja y agregar a la lista global de supresión a ${toUpdate.length} contacto(s)? Esta acción detiene envíos en todas las secuencias actuales y futuras.`
            : `Unsubscribe and add ${toUpdate.length} contact(s) to global suppression? This stops dispatches across all current and future sequences.`
          : isEs
            ? `¿Actualizar ${toUpdate.length} contacto(s) a "${statusActionLabel}"?${protectedCount > 0 ? ` (${protectedCount} dado(s) de baja permanecerán excluidos.)` : ''}`
            : `Update ${toUpdate.length} contact(s) to "${statusActionLabel}"?${protectedCount > 0 ? ` (${protectedCount} unsubscribed will remain excluded.)` : ''}`,
      confirmLabel: newStatus === 'unsubscribed' ? (isEs ? 'Confirmar baja' : 'Confirm opt-out') : (isEs ? 'Actualizar' : 'Update'),
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: newStatus === 'unsubscribed' ? 'danger' : 'primary',
      initialFocus: 'cancel'
    });
    if (!confirmed) return;

    setIsRefreshing(true);
    try {
      let updatedCount = 0;
      let skippedSuppressed = protectedCount;

      if (newStatus === 'unsubscribed') {
        const bulkRes = await fetch('/api/leads', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'bulk_unsubscribe',
            workspaceId,
            leadIds: toUpdate.map((l) => l.id),
            reason: 'unsubscribed',
          }),
        });
        const bulkData = await bulkRes.json().catch(() => ({}));
        if (!bulkRes.ok) {
          throw new Error(bulkData?.error || 'Failed to bulk unsubscribe contacts');
        }
        updatedCount = bulkData.unsubscribedCount ?? toUpdate.length;
      } else {
        for (const lead of toUpdate) {
          const nextCustom = lead.customVariables ? { ...lead.customVariables } : {};
          if ('ESTADO' in nextCustom) {
            nextCustom.ESTADO =
              newStatus === 'pending'
                ? 'Pendiente'
                : newStatus === 'sent'
                  ? 'Enviado'
                  : newStatus;
          }
          const res = await fetch('/api/leads', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'update_lead',
              workspaceId,
              lead: {
                ...lead,
                workspaceId: lead.workspaceId || workspaceId,
                status: newStatus,
                customVariables: nextCustom
              }
            })
          });
          if (res.status === 409) {
            skippedSuppressed++;
            continue;
          }
          if (!res.ok) {
            throw new Error('Failed to update lead status');
          }
          updatedCount++;
        }
      }

      setSelectedLeadIds([]);
      await refreshLeads();
      showToast({
        title: isEs
          ? `${updatedCount} contacto(s) actualizados`
          : `${updatedCount} contact(s) updated`,
        description:
          skippedSuppressed > 0
            ? isEs
              ? `${skippedSuppressed} excluido(s) protegidos sin cambios`
              : `${skippedSuppressed} suppressed contact(s) left unchanged`
            : undefined,
        variant: 'success'
      });
    } catch (e) {
      console.error(e);
      showToast({
        title: isEs ? 'Error al actualizar estado de contactos' : 'Failed to update contact statuses',
        variant: 'error'
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const activeCampaignIdForImport =
    selectedCampaignFilter !== 'all'
      ? selectedCampaignFilter
      : campaigns[0]?.id || '';

  const getAudienceLabel = (audience?: string) => {
    if (audience === 'business') return 'B2B';
    if (audience === 'consumer') return 'B2C';
    if (audience === 'unknown') return isEs ? 'Desconocido' : 'Unknown';
    return null;
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-[#F5F8F6] text-[#14213D]">
      <PageHeader
        title={t('nav.finder')}
        subtitle={
          isEs
            ? `${filteredLeads.length} de ${allLeads.length} contactos · Base importada con contexto de origen`
            : `${filteredLeads.length} of ${allLeads.length} contacts · Imported list with origin context`
        }
        actions={
          <>
            {!isReadOnly && selectedLeadIds.length > 0 && (
              <div className="flex items-center gap-2 bg-[#ECF2EF] border border-[#D6E2DC] px-3 py-1.5 rounded-lg text-xs">
                <span className="text-[#14213D] font-semibold font-mono tabular-nums">
                  {selectedLeadIds.length}
                </span>
                <button
                  type="button"
                  onClick={() => handleBulkStatusChange('pending')}
                  className="text-amber-800 hover:underline font-semibold cursor-pointer"
                >
                  {isEs ? 'Pendiente' : 'Pending'}
                </button>
                <span className="text-[#6E8279]">·</span>
                <button
                  type="button"
                  onClick={() => handleBulkStatusChange('sent')}
                  className="text-[#143326] hover:underline font-semibold cursor-pointer"
                >
                  {isEs ? 'Enviado' : 'Sent'}
                </button>
                <span className="text-[#6E8279]">·</span>
                <button
                  type="button"
                  onClick={() => handleBulkStatusChange('unsubscribed')}
                  className="text-rose-700 hover:underline font-semibold cursor-pointer"
                >
                  {isEs ? 'Dar de baja' : 'Unsubscribe'}
                </button>
              </div>
            )}

            <Button variant="secondary" size="sm" onClick={() => void refreshLeads()} loading={isRefreshing}>
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{t('common.refresh')}</span>
            </Button>

            {!isReadOnly && (
              <Button variant="primary" size="md" onClick={() => setIsImportModalOpen(true)}>
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{isEs ? 'Importar lista' : 'Import list'}</span>
              </Button>
            )}
          </>
        }
      />

      {/* Horizontal Filter Bar */}
      <div className="px-5 py-2.5 bg-white border-b border-[#D6E2DC] flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-[170px] max-w-[260px]">
          <Search className="w-3.5 h-3.5 text-[#6E8279] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isEs
                ? 'Buscar email, origen, país...'
                : 'Search email, source, country...'
            }
            className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-[#14213D] placeholder-[#475D54]/60 focus:outline-none transition"
          />
        </div>

        <select
          value={selectedCampaignFilter}
          onChange={(e) => setSelectedCampaignFilter(e.target.value)}
          aria-label={isEs ? 'Secuencia' : 'Sequence'}
          className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-2 py-1.5 text-xs text-[#14213D] focus:outline-none cursor-pointer max-w-[155px]"
        >
          <option value="all">{isEs ? 'Todas secuencias' : 'All sequences'}</option>
          {campaigns.map((camp) => (
            <option key={camp.id} value={camp.id}>
              {camp.name}
            </option>
          ))}
        </select>

        <select
          value={selectedStatusFilter}
          onChange={(e) => setSelectedStatusFilter(e.target.value)}
          aria-label={isEs ? 'Estado' : 'Status'}
          className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-2 py-1.5 text-xs text-[#14213D] focus:outline-none cursor-pointer max-w-[135px]"
        >
          <option value="all">{isEs ? 'Todos estados' : 'All statuses'}</option>
          <option value="pending">{isEs ? 'Pendiente' : 'Pending'}</option>
          <option value="sent">{isEs ? 'Enviado' : 'Sent'}</option>
          <option value="opened">{isEs ? 'Abierto' : 'Opened'}</option>
          <option value="replied">{isEs ? 'Respondido' : 'Replied'}</option>
          <option value="bounced">{isEs ? 'Rebotado' : 'Bounced'}</option>
          <option value="unsubscribed">{isEs ? 'Baja' : 'Unsubscribed'}</option>
          <option value="completed">{isEs ? 'Completado' : 'Completed'}</option>
        </select>

        <select
          value={selectedCountryFilter}
          onChange={(e) => setSelectedCountryFilter(e.target.value)}
          aria-label={isEs ? 'País' : 'Country'}
          className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-2 py-1.5 text-xs text-[#14213D] focus:outline-none cursor-pointer max-w-[130px]"
        >
          <option value="all">{isEs ? 'Todos países' : 'All countries'}</option>
          {uniqueCountries.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={selectedSourceFilter}
          onChange={(e) => setSelectedSourceFilter(e.target.value)}
          aria-label={isEs ? 'Origen' : 'Source'}
          className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-2 py-1.5 text-xs text-[#14213D] focus:outline-none cursor-pointer max-w-[145px]"
        >
          <option value="all">{isEs ? 'Todos orígenes' : 'All sources'}</option>
          {uniqueSources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          value={selectedAudienceFilter}
          onChange={(e) => setSelectedAudienceFilter(e.target.value)}
          aria-label={isEs ? 'Audiencia' : 'Audience'}
          className="bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-2 py-1.5 text-xs text-[#14213D] focus:outline-none cursor-pointer max-w-[130px]"
        >
          <option value="all">{isEs ? 'Toda audiencia' : 'All audiences'}</option>
          <option value="business">B2B</option>
          <option value="consumer">B2C</option>
          <option value="unknown">{isEs ? 'Desconocido' : 'Unknown'}</option>
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-semibold text-[#475D54] hover:text-[#14213D] px-2 py-1 cursor-pointer"
          >
            {isEs ? 'Limpiar' : 'Clear'}
          </button>
        )}
      </div>

      {/* Table Area */}
      <div className="flex-1 overflow-y-auto p-5">
        <div className="bg-white border border-[#D6E2DC] rounded-xl overflow-hidden">
          <div className="overflow-x-auto w-full max-w-full">
            <table className="w-full text-left text-xs whitespace-nowrap min-w-max border-collapse">
              <thead className="bg-[#ECF2EF] text-[#475D54] uppercase tracking-wider text-[10px] border-b border-[#D6E2DC]">
                <tr>
                  <th className="py-3 px-4 w-12 sm:sticky left-0 z-20 bg-[#ECF2EF]">
                    <button
                      type="button"
                      onClick={toggleSelectAll}
                      className="text-[#475D54] hover:text-[#14213D] cursor-pointer"
                      aria-label={isEs ? 'Seleccionar todos' : 'Select all'}
                    >
                      {selectedLeadIds.length > 0 &&
                      selectedLeadIds.length === filteredLeads.length ? (
                        <CheckSquare className="w-4 h-4 text-[#14213D]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-4 font-bold text-[#14213D] w-36 min-w-[144px] sm:sticky left-12 z-20 bg-[#ECF2EF]">
                    {isEs ? 'Nombre' : 'Name'}
                  </th>
                  <th className="py-3 px-4 font-bold text-[#14213D] min-w-[170px] max-w-[210px] sm:sticky left-[192px] z-20 bg-[#ECF2EF] border-r border-[#D6E2DC] shadow-[2px_0_6px_rgba(20,33,61,0.06)]">
                    Email
                  </th>
                  <th className="py-3 px-4 font-bold text-[#14213D]">
                    {isEs ? 'Estado' : 'Status'}
                  </th>
                  <th className="py-3 px-4 font-bold text-[#14213D]">
                    {isEs ? 'Origen y Contexto' : 'Origin & Context'}
                  </th>
                  <th className="py-3 px-4 font-bold text-[#14213D]">
                    {isEs ? 'Secuencia' : 'Sequence'}
                  </th>
                  <th className="py-3 px-4 font-bold text-[#14213D]">
                    {isEs ? 'Último Envío' : 'Last Contacted'}
                  </th>
                  {dynamicColumns.map((col) => (
                    <th
                      key={col}
                      className="py-3 px-4 text-[#14213D] bg-[#E6F6EE]/60 border-l border-[#D6E2DC] font-mono font-bold"
                    >
                      {`{{${col}}}`}
                    </th>
                  ))}
                  <th className="py-3 px-4 font-bold text-[#14213D] text-right">
                    {isEs ? 'Acción' : 'Action'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D6E2DC] text-[#14213D]">
                {filteredLeads.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8 + dynamicColumns.length}
                      className="py-12 text-center text-[#475D54]"
                    >
                      {isEs
                        ? 'No hay contactos que coincidan con este filtro.'
                        : 'No contacts match the selected filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredLeads.map((lead) => {
                    const isSelected = selectedLeadIds.includes(lead.id);
                    const badge = getStatusBadge(lead.status);
                    const StatusIcon = badge.Icon;
                    const stickyBg = isSelected
                      ? 'bg-[#E6F6EE]'
                      : 'bg-white group-hover:bg-[#F5F8F6]';
                    const audienceChip = getAudienceLabel(lead.processingContext?.audienceType);
                    const sourceText = lead.processingContext?.source;
                    const countryText = lead.processingContext?.countryCode;

                    return (
                      <tr
                        key={lead.id}
                        className={`group transition ${
                          isSelected ? 'bg-[#E6F6EE]' : 'bg-white hover:bg-[#F5F8F6]'
                        }`}
                      >
                        <td className={`py-3 px-4 w-12 sm:sticky left-0 z-10 ${stickyBg}`}>
                          <button
                            type="button"
                            onClick={() => toggleSelectLead(lead.id)}
                            className="cursor-pointer"
                            aria-label={lead.email}
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-[#14213D]" />
                            ) : (
                              <Square className="w-4 h-4 text-[#6E8279]" />
                            )}
                          </button>
                        </td>
                        <td
                          className={`py-3 px-4 text-[#14213D] w-36 min-w-[144px] max-w-[144px] truncate sm:sticky left-12 z-10 ${stickyBg}`}
                        >
                          {[lead.firstName, lead.lastName].filter(Boolean).join(' ') || '-'}
                        </td>
                        <td
                          title={lead.email}
                          className={`py-3 px-4 font-mono text-[#14213D] font-semibold min-w-[170px] max-w-[210px] truncate sm:sticky left-[192px] z-10 border-r border-[#D6E2DC] shadow-[2px_0_6px_rgba(20,33,61,0.06)] ${stickyBg}`}
                        >
                          {lead.email}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-md border ${badge.cls}`}
                          >
                            <StatusIcon className="w-3 h-3 shrink-0" />
                            <span>{badge.label}</span>
                          </span>
                        </td>
                        <td
                          className="py-3 px-4 max-w-[240px]"
                          title={lead.processingContext?.evidenceNote || sourceText || undefined}
                        >
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {countryText && <Badge variant="neutral" mono>{countryText}</Badge>}
                            {audienceChip && <Badge variant="neutral">{audienceChip}</Badge>}
                            {sourceText ? (
                              <span className="text-[11px] text-[#475D54] truncate max-w-[150px]">
                                {sourceText}
                              </span>
                            ) : (
                              !countryText &&
                              !audienceChip && <span className="text-[11px] text-[#6E8279]">—</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-[#475D54]">
                          <span className="text-[11px] text-[#14213D]">
                            {getCampaignName(lead.campaignId)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[11px] text-[#475D54] font-mono tabular-nums">
                          {lead.lastContactedAt
                            ? new Date(lead.lastContactedAt).toLocaleString([], {
                                dateStyle: 'short',
                                timeStyle: 'short'
                              })
                            : '—'}
                        </td>
                        {dynamicColumns.map((col) => (
                          <td
                            key={col}
                            className="py-3 px-4 font-mono text-[#475D54] border-l border-[#D6E2DC] bg-[#F5F8F6]/60 max-w-xs truncate"
                            title={String(lead.customVariables?.[col] ?? '')}
                          >
                            {lead.customVariables?.[col] !== undefined
                              ? String(lead.customVariables[col])
                              : '-'}
                          </td>
                        ))}
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => setEditingLead(lead)}
                            className="inline-flex items-center gap-1 bg-[#ECF2EF] hover:bg-[#14213D] text-[#14213D] hover:text-white px-2.5 py-1 rounded-lg border border-[#D6E2DC] hover:border-[#14213D] text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>{t('common.edit')}</span>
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

      {/* Edit Lead Modal */}
      <EditLeadModal
        isOpen={Boolean(editingLead)}
        lead={editingLead}
        onClose={() => setEditingLead(null)}
        onSaved={() => {
          void refreshLeads();
        }}
      />

      {/* Import / Sync Modal */}
      <LeadImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        campaignId={activeCampaignIdForImport}
        campaigns={campaigns}
        onImportSuccess={() => {
          void refreshLeads();
        }}
      />
    </div>
  );
}
