'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  CheckCircle2,
  Filter,
  CheckSquare,
  Square,
  Users,
  Edit3,
  FileSpreadsheet,
  RefreshCw,
  FolderKanban,
  Clock,
  AlertTriangle,
  MessageSquare,
  Eye,
  Flag,
  Ban,
  ShieldAlert,
  Plus,
  Trash2
} from 'lucide-react';
import { BlocklistItem, Campaign, Lead, LeadStatus, ROLE_PERMISSIONS, normalizeRole } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import EditLeadModal from './EditLeadModal';
import LeadImportModal from './LeadImportModal';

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
  const { language } = useLanguage();
  const { showToast, confirm } = useFeedback();
  const isEs = language === 'es';

  const [activeSubView, setActiveSubView] = useState<'leads' | 'blocklist'>('leads');
  const [fetchedLeads, setFetchedLeads] = useState<Lead[]>([]);
  const [selectedCampaignFilter, setSelectedCampaignFilter] = useState<string>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Blocklist state
  const [blocklistItems, setBlocklistItems] = useState<BlocklistItem[]>([]);
  const [blocklistLoading, setBlocklistLoading] = useState(false);
  const [blocklistError, setBlocklistError] = useState<string | null>(null);
  const [blocklistSearch, setBlocklistSearch] = useState('');
  const [newBlockValue, setNewBlockValue] = useState('');
  const [isAddingBlock, setIsAddingBlock] = useState(false);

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

  const fetchBlocklist = useCallback(async () => {
    setBlocklistLoading(true);
    setBlocklistError(null);
    try {
      const res = await fetch(`/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}`, {
        cache: 'no-store'
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to load suppression list');
      }
      setBlocklistItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setBlocklistError(
        err instanceof Error
          ? err.message
          : isEs
            ? 'No se pudo cargar la lista de exclusión'
            : 'Unable to load suppression list'
      );
    } finally {
      setBlocklistLoading(false);
    }
  }, [workspaceId, isEs]);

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

  useEffect(() => {
    if (activeSubView === 'blocklist') {
      void Promise.resolve().then(() => fetchBlocklist());
    }
  }, [activeSubView, fetchBlocklist]);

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
          cls: 'bg-[#D5ECD4] text-[#14213D] border-[#C3DAC3]',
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
          cls: 'bg-[#EEF3F0] text-[#5C6F68] border-[#DCE3DF]',
          Icon: Ban
        };
      case 'completed':
        return {
          label: isEs ? 'Secuencia Completa' : 'Completed',
          cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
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

  const filteredLeads = allLeads.filter((lead) => {
    if (selectedCampaignFilter !== 'all' && lead.campaignId !== selectedCampaignFilter) {
      return false;
    }
    if (selectedStatusFilter !== 'all' && lead.status !== selectedStatusFilter) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const inBasic =
        (lead.email || '').toLowerCase().includes(q) ||
        (lead.firstName || '').toLowerCase().includes(q) ||
        (lead.lastName || '').toLowerCase().includes(q) ||
        (lead.companyName || '').toLowerCase().includes(q) ||
        (lead.processingContext?.countryCode || '').toLowerCase().includes(q);
      const inCustom = Object.values(lead.customVariables || {}).some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
      if (!inBasic && !inCustom) return false;
    }
    return true;
  });

  const dynamicColumns = Array.from(
    new Set(filteredLeads.flatMap((l) => Object.keys(l.customVariables || {})))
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

    const confirmed = await confirm({
      title: isEs ? 'Cambiar estado en lote' : 'Bulk status update',
      description: isEs
        ? `¿Actualizar ${toUpdate.length} contacto(s) a "${newStatus}"?${protectedCount > 0 ? ` (${protectedCount} dado(s) de baja permanecerán excluidos.)` : ''}`
        : `Update ${toUpdate.length} contact(s) to "${newStatus}"?${protectedCount > 0 ? ` (${protectedCount} unsubscribed will remain excluded.)` : ''}`,
      confirmLabel: isEs ? 'Actualizar' : 'Update',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'primary',
      initialFocus: 'cancel'
    });
    if (!confirmed) return;

    setIsRefreshing(true);
    try {
      let updatedCount = 0;
      let skippedSuppressed = protectedCount;

      for (const lead of toUpdate) {
        const nextCustom = lead.customVariables ? { ...lead.customVariables } : {};
        if ('ESTADO' in nextCustom) {
          nextCustom.ESTADO =
            newStatus === 'pending' ? 'Pendiente' : newStatus === 'sent' ? 'Enviado' : newStatus;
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

  const handleAddBlocklistItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newBlockValue.trim().toLowerCase();
    if (!cleaned || isReadOnly) return;

    setIsAddingBlock(true);
    try {
      const res = await fetch(`/api/blocklist?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          value: cleaned,
          type: cleaned.includes('@') ? 'email' : 'domain',
          reason: 'manual'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to add entry');

      setNewBlockValue('');
      await fetchBlocklist();
      showToast({
        title: isEs ? 'Exclusión añadida' : 'Suppression entry added',
        description: cleaned,
        variant: 'success'
      });
    } catch (err) {
      showToast({
        title: isEs ? 'Error al añadir exclusión' : 'Failed to add exclusion',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error'
      });
    } finally {
      setIsAddingBlock(false);
    }
  };

  const handleRemoveBlocklistItem = async (item: BlocklistItem) => {
    if (isReadOnly) return;
    const confirmed = await confirm({
      title: isEs ? 'Quitar de la lista de exclusión' : 'Remove from suppression list',
      description: isEs
        ? `¿Quitar "${item.value}" de la lista de exclusión de este workspace? Solo hazlo si verificaste que el destinatario no pidió la baja o que existe base válida para contactarlo.`
        : `Remove "${item.value}" from this workspace suppression list? Only proceed if you verified no active opt-out applies.`,
      confirmLabel: isEs ? 'Quitar exclusión' : 'Remove entry',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'danger',
      initialFocus: 'cancel'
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
        title: isEs ? 'Registro eliminado de la lista' : 'Suppression entry removed',
        variant: 'success'
      });
    } catch {
      showToast({
        title: isEs ? 'Error al eliminar exclusión' : 'Failed to remove entry',
        variant: 'error'
      });
    }
  };

  const activeCampaignIdForImport =
    selectedCampaignFilter !== 'all'
      ? selectedCampaignFilter
      : campaigns[0]?.id || 'campaign-1';

  const filteredBlocklist = blocklistItems.filter((item) =>
    !blocklistSearch.trim()
      ? true
      : item.value.toLowerCase().includes(blocklistSearch.toLowerCase()) ||
        item.reason.toLowerCase().includes(blocklistSearch.toLowerCase())
  );

  return (
    <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden bg-[#F4F7F5] text-[#14213D]">
      {/* Left Sidebar: Lead Groups (By Campaign) & Status Filters */}
      <div className="w-full md:w-72 bg-white border-b md:border-b-0 md:border-r border-[#DCE3DF] p-4 md:p-5 overflow-y-auto space-y-5 shrink-0 max-h-64 md:max-h-none">
        {/* Sub-view switcher */}
        <div className="grid grid-cols-2 gap-1.5 bg-[#EEF3F0] p-1 rounded-xl border border-[#DCE3DF]">
          <button
            type="button"
            onClick={() => setActiveSubView('leads')}
            className={`px-2.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
              activeSubView === 'leads'
                ? 'bg-[#14213D] text-white shadow-sm'
                : 'text-[#5C6F68] hover:text-[#14213D]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{isEs ? 'Contactos' : 'Contacts'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubView('blocklist')}
            className={`px-2.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center justify-center gap-1.5 ${
              activeSubView === 'blocklist'
                ? 'bg-[#14213D] text-white shadow-sm'
                : 'text-[#5C6F68] hover:text-[#14213D]'
            }`}
          >
            <Ban className="w-3.5 h-3.5" />
            <span>{isEs ? 'Exclusiones' : 'Blocklist'}</span>
          </button>
        </div>

        {activeSubView === 'leads' ? (
          <>
            {/* Search Box */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-[#14213D]" />
                <h2 className="text-xs font-bold text-[#14213D] uppercase tracking-wider">
                  {isEs ? 'Buscador y Grupos' : 'Search & Lead Groups'}
                </h2>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#5C6F68] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isEs
                      ? 'Buscar email, país, variable...'
                      : 'Search email, country, variable...'
                  }
                  className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg pl-8 pr-3 py-2 text-xs text-[#14213D] placeholder-[#5C6F68]/60 focus:outline-none"
                />
              </div>
            </div>

            {/* Groups by Campaign */}
            <div className="space-y-1.5 border-t border-[#DCE3DF] pt-4">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6F68] flex items-center gap-1.5 mb-2">
                <FolderKanban className="w-3.5 h-3.5 text-[#14213D]" />
                <span>{isEs ? 'Grupos por Campaña' : 'Groups by Campaign'}</span>
              </div>

              <button
                type="button"
                onClick={() => setSelectedCampaignFilter('all')}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
                  selectedCampaignFilter === 'all'
                    ? 'bg-[#14213D] text-white'
                    : 'text-[#5C6F68] hover:text-[#14213D] hover:bg-[#EEF3F0]'
                }`}
              >
                <span className="truncate">
                  {isEs ? 'Todos los Contactos' : 'All Contacts'}
                </span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-lg font-mono tabular-nums ${
                    selectedCampaignFilter === 'all'
                      ? 'bg-white/15 text-white'
                      : 'bg-[#EEF3F0] border border-[#DCE3DF] text-[#5C6F68]'
                  }`}
                >
                  {allLeads.length}
                </span>
              </button>

              {campaigns.map((camp) => {
                const count = allLeads.filter((l) => l.campaignId === camp.id).length;
                const active = selectedCampaignFilter === camp.id;
                return (
                  <button
                    key={camp.id}
                    type="button"
                    onClick={() => setSelectedCampaignFilter(camp.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
                      active
                        ? 'bg-[#14213D] text-white'
                        : 'text-[#5C6F68] hover:text-[#14213D] hover:bg-[#EEF3F0]'
                    }`}
                  >
                    <span className="truncate pr-2">{camp.name}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-lg font-mono tabular-nums shrink-0 ${
                        active
                          ? 'bg-white/15 text-white'
                          : 'bg-[#EEF3F0] border border-[#DCE3DF] text-[#5C6F68]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Filter by Contact Status */}
            <div className="space-y-1.5 border-t border-[#DCE3DF] pt-4">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6F68] mb-2">
                {isEs ? 'Filtrar por Estado de Envío' : 'Filter by Dispatch Status'}
              </div>

              {[
                {
                  id: 'all',
                  label: isEs ? 'Todos los estados' : 'All statuses',
                  icon: Users,
                  color: 'text-[#5C6F68]'
                },
                {
                  id: 'pending',
                  label: isEs ? 'Pendientes' : 'Pending',
                  icon: Clock,
                  color: 'text-amber-600'
                },
                {
                  id: 'sent',
                  label: isEs ? 'Enviados' : 'Sent',
                  icon: CheckCircle2,
                  color: 'text-emerald-700'
                },
                {
                  id: 'opened',
                  label: isEs ? 'Abiertos' : 'Opened',
                  icon: Eye,
                  color: 'text-sky-700'
                },
                {
                  id: 'replied',
                  label: isEs ? 'Respondidos' : 'Replied',
                  icon: MessageSquare,
                  color: 'text-[#14213D]'
                },
                {
                  id: 'bounced',
                  label: isEs ? 'Rebotados' : 'Bounced',
                  icon: AlertTriangle,
                  color: 'text-rose-600'
                },
                {
                  id: 'unsubscribed',
                  label: isEs ? 'Dados de baja' : 'Unsubscribed',
                  icon: Ban,
                  color: 'text-[#5C6F68]'
                }
              ].map((st) => {
                const StatusFilterIcon = st.icon;
                const count = allLeads.filter((l) => {
                  const matchCamp =
                    selectedCampaignFilter === 'all' || l.campaignId === selectedCampaignFilter;
                  const matchStatus = st.id === 'all' || l.status === st.id;
                  return matchCamp && matchStatus;
                }).length;
                const active = selectedStatusFilter === st.id;

                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setSelectedStatusFilter(st.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between transition cursor-pointer ${
                      active
                        ? 'bg-[#D5ECD4] text-[#14213D] border border-[#C3DAC3]'
                        : 'text-[#5C6F68] hover:text-[#14213D] hover:bg-[#EEF3F0]'
                    }`}
                  >
                    <span
                      className={`flex items-center gap-2 truncate ${
                        active ? 'text-[#14213D]' : st.color
                      }`}
                    >
                      <StatusFilterIcon className={`w-3.5 h-3.5 shrink-0 ${st.color}`} />
                      <span className="truncate">{st.label}</span>
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-lg font-mono tabular-nums shrink-0 border ${
                        active
                          ? 'bg-white text-[#14213D] border-[#C3DAC3]'
                          : 'bg-[#EEF3F0] border-[#DCE3DF] text-[#5C6F68]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#14213D]" />
              <h2 className="text-xs font-bold text-[#14213D] uppercase tracking-wider">
                {isEs ? 'Alcance de exclusión' : 'Suppression scope'}
              </h2>
            </div>
            <p className="text-[11px] text-[#5C6F68] leading-relaxed">
              {isEs
                ? 'Las bajas y exclusiones se aplican de forma global en todos los envíos e importaciones gestionados por MiSender. Esta lista muestra los registros cargados en el workspace activo.'
                : 'Opt-outs and exclusions apply globally across all sends and imports managed by MiSender. This view lists entries recorded in the active workspace.'}
            </p>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#5C6F68] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={blocklistSearch}
                onChange={(e) => setBlocklistSearch(e.target.value)}
                placeholder={isEs ? 'Buscar email o dominio...' : 'Search email or domain...'}
                className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg pl-8 pr-3 py-2 text-xs text-[#14213D] placeholder-[#5C6F68]/60 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Panel */}
      {activeSubView === 'leads' ? (
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {/* Top Action Bar */}
          <div className="min-h-16 px-4 md:px-6 py-3 border-b border-[#DCE3DF] flex flex-wrap items-center justify-between gap-3 bg-white shrink-0">
            <div>
              <h1 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#14213D]" />
                <span>
                  {isEs ? 'Visor y Editor de Grupos de Leads' : 'Lead Groups Viewer & Editor'}
                </span>
              </h1>
              <p className="text-[11px] text-[#5C6F68] mt-0.5">
                <span className="font-mono tabular-nums font-semibold text-[#14213D]">
                  {filteredLeads.length}
                </span>{' '}
                {isEs
                  ? 'contactos en vista • Haz clic en "Editar" en cualquier fila para modificar sus datos o estado'
                  : 'contacts in view • Click "Edit" on any row to modify data or status'}
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {!isReadOnly && selectedLeadIds.length > 0 && (
                <div className="flex items-center gap-2 bg-[#EEF3F0] border border-[#DCE3DF] px-3 py-1.5 rounded-lg text-xs">
                  <span className="text-[#14213D] font-semibold font-mono tabular-nums">
                    {selectedLeadIds.length} {isEs ? 'seleccionados:' : 'selected:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleBulkStatusChange('pending')}
                    className="text-amber-700 hover:underline font-semibold cursor-pointer"
                  >
                    {isEs ? 'Marcar Pendiente' : 'Mark Pending'}
                  </button>
                  <span className="text-[#A1B0AB]">|</span>
                  <button
                    type="button"
                    onClick={() => handleBulkStatusChange('sent')}
                    className="text-emerald-700 hover:underline font-semibold cursor-pointer"
                  >
                    {isEs ? 'Marcar Enviado' : 'Mark Sent'}
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={refreshLeads}
                className="p-2 rounded-lg bg-[#EEF3F0] hover:bg-[#DCE3DF] text-[#5C6F68] hover:text-[#14213D] border border-[#DCE3DF] transition cursor-pointer"
                title={isEs ? 'Actualizar lista' : 'Refresh list'}
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#14213D]' : ''}`} />
              </button>

              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(true)}
                  className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1E3158] text-white text-xs font-semibold px-4 py-2 rounded-lg transition cursor-pointer shadow-sm"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>
                    {isEs
                      ? 'Importar / Sincronizar (Sheets o CSV)'
                      : 'Import / Sync (Sheets or CSV)'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Table Area */}
          <div className="flex-1 overflow-y-auto p-4 md:p-6">
            <div className="bg-white border border-[#DCE3DF] shadow-sm rounded-xl overflow-hidden">
              <div className="overflow-x-auto w-full max-w-full">
                <table className="w-full text-left text-xs whitespace-nowrap min-w-max">
                  <thead className="bg-[#EEF3F0] text-[#5C6F68] uppercase tracking-wider text-[10px] border-b border-[#DCE3DF]">
                    <tr>
                      <th className="py-3.5 px-4 w-12 sm:sticky left-0 z-20 bg-[#EEF3F0]">
                        <button
                          type="button"
                          onClick={toggleSelectAll}
                          className="text-[#5C6F68] hover:text-[#14213D] cursor-pointer"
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
                      <th className="py-3.5 px-4 font-bold text-[#14213D] w-36 min-w-[144px] sm:sticky left-12 z-20 bg-[#EEF3F0]">
                        {isEs ? 'Nombre' : 'Name'}
                      </th>
                      <th className="py-3.5 px-4 font-bold text-[#14213D] min-w-[200px] sm:sticky left-[192px] z-20 bg-[#EEF3F0] border-r border-[#DCE3DF] shadow-[2px_0_6px_rgba(20,33,61,0.06)]">
                        Email
                      </th>
                      <th className="py-3.5 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Estado' : 'Status'}
                      </th>
                      <th className="py-3.5 px-4 font-bold text-[#14213D]">
                        {isEs ? 'País / Contexto' : 'Country / Context'}
                      </th>
                      <th className="py-3.5 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Acción' : 'Action'}
                      </th>
                      <th className="py-3.5 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Grupo / Campaña' : 'Group / Campaign'}
                      </th>
                      <th className="py-3.5 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Último Envío' : 'Last Contacted'}
                      </th>
                      {dynamicColumns.map((col) => (
                        <th
                          key={col}
                          className="py-3.5 px-4 text-[#14213D] bg-[#D5ECD4]/60 border-l border-[#DCE3DF] font-mono font-bold"
                        >
                          {`{{${col}}}`}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3DF] text-[#14213D]">
                    {filteredLeads.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8 + dynamicColumns.length}
                          className="py-12 text-center text-[#5C6F68]"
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
                          ? 'bg-[#EBF5EB]'
                          : 'bg-white group-hover:bg-[#F4F7F5]';
                        return (
                          <tr
                            key={lead.id}
                            className={`group transition ${
                              isSelected ? 'bg-[#EBF5EB]' : 'bg-white hover:bg-[#F4F7F5]'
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
                                  <Square className="w-4 h-4 text-[#A1B0AB]" />
                                )}
                              </button>
                            </td>
                            <td
                              className={`py-3 px-4 text-[#14213D] w-36 min-w-[144px] max-w-[144px] truncate sm:sticky left-12 z-10 ${stickyBg}`}
                            >
                              {[lead.firstName, lead.lastName].filter(Boolean).join(' ') || '-'}
                            </td>
                            <td
                              className={`py-3 px-4 font-mono text-[#14213D] font-semibold min-w-[200px] sm:sticky left-[192px] z-10 border-r border-[#DCE3DF] shadow-[2px_0_6px_rgba(20,33,61,0.06)] ${stickyBg}`}
                            >
                              {lead.email}
                            </td>
                            <td className="py-3 px-4">
                              <span
                                className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-lg border ${badge.cls}`}
                              >
                                <StatusIcon className="w-3 h-3 shrink-0" />
                                <span>{badge.label}</span>
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <span className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-lg bg-[#EEF3F0] border border-[#DCE3DF] text-[#14213D]">
                                {lead.processingContext?.countryCode || '—'}
                              </span>
                            </td>
                            <td className="py-3 px-4">
                              <button
                                type="button"
                                disabled={isReadOnly}
                                onClick={() => setEditingLead(lead)}
                                className="flex items-center gap-1.5 bg-[#EEF3F0] hover:bg-[#14213D] text-[#14213D] hover:text-white px-2.5 py-1 rounded-lg border border-[#DCE3DF] hover:border-[#14213D] text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{isEs ? 'Editar' : 'Edit'}</span>
                              </button>
                            </td>
                            <td className="py-3 px-4 text-[#5C6F68]">
                              <span className="bg-[#EEF3F0] border border-[#DCE3DF] px-2 py-0.5 rounded-lg text-[11px] text-[#14213D]">
                                {getCampaignName(lead.campaignId)}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-[11px] text-[#5C6F68] font-mono tabular-nums">
                              {lead.lastContactedAt
                                ? new Date(lead.lastContactedAt).toLocaleString([], {
                                    dateStyle: 'short',
                                    timeStyle: 'short'
                                  })
                                : '-'}
                            </td>
                            {dynamicColumns.map((col) => (
                              <td
                                key={col}
                                className="py-3 px-4 font-mono text-[#5C6F68] border-l border-[#DCE3DF] bg-[#F4F7F5]/60 max-w-xs truncate"
                                title={String(lead.customVariables?.[col] ?? '')}
                              >
                                {lead.customVariables?.[col] !== undefined
                                  ? String(lead.customVariables[col])
                                  : '-'}
                              </td>
                            ))}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <div className="min-h-16 px-4 md:px-6 py-3 border-b border-[#DCE3DF] flex flex-wrap items-center justify-between gap-3 bg-white shrink-0">
            <div>
              <h1 className="text-base font-bold text-[#14213D] flex items-center gap-2">
                <Ban className="w-4 h-4 text-[#14213D]" />
                <span>
                  {isEs ? 'Lista de Exclusión (Blocklist)' : 'Suppression List (Blocklist)'}
                </span>
              </h1>
              <p className="text-[11px] text-[#5C6F68] mt-0.5">
                <span className="font-mono tabular-nums font-semibold text-[#14213D]">
                  {filteredBlocklist.length}
                </span>{' '}
                {isEs
                  ? 'registros bloqueados en este workspace • La supresión aplica de forma global a envíos e importaciones'
                  : 'entries in this workspace • Suppression applies globally across sends and imports'}
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              {!isReadOnly && (
                <form onSubmit={handleAddBlocklistItem} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newBlockValue}
                    onChange={(e) => setNewBlockValue(e.target.value)}
                    placeholder={isEs ? 'email@dominio.com o dominio.com' : 'email@domain.com or domain.com'}
                    className="bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] font-mono focus:outline-none w-56"
                  />
                  <button
                    type="submit"
                    disabled={isAddingBlock || !newBlockValue.trim()}
                    className="flex items-center gap-1.5 bg-[#14213D] hover:bg-[#1E3158] disabled:opacity-50 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isEs ? 'Excluir' : 'Add'}</span>
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => void fetchBlocklist()}
                className="p-2 rounded-lg bg-[#EEF3F0] hover:bg-[#DCE3DF] text-[#5C6F68] hover:text-[#14213D] border border-[#DCE3DF] transition cursor-pointer"
                title={isEs ? 'Actualizar lista de exclusión' : 'Refresh suppression list'}
              >
                <RefreshCw className={`w-4 h-4 ${blocklistLoading ? 'animate-spin text-[#14213D]' : ''}`} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-4">
            {blocklistError && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-xs text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{blocklistError}</span>
              </div>
            )}

            <div className="bg-white border border-[#DCE3DF] shadow-sm rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#EEF3F0] text-[#5C6F68] uppercase tracking-wider text-[10px] border-b border-[#DCE3DF]">
                    <tr>
                      <th className="py-3 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Dirección o Dominio' : 'Address or Domain'}
                      </th>
                      <th className="py-3 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Tipo' : 'Type'}
                      </th>
                      <th className="py-3 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Motivo' : 'Reason'}
                      </th>
                      <th className="py-3 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Registrado' : 'Recorded'}
                      </th>
                      <th className="py-3 px-4 font-bold text-[#14213D]">
                        {isEs ? 'Acción' : 'Action'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3DF] text-[#14213D]">
                    {filteredBlocklist.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-12 text-center text-[#5C6F68]">
                          {blocklistLoading
                            ? isEs
                              ? 'Cargando lista de exclusión...'
                              : 'Loading suppression list...'
                            : isEs
                              ? 'No hay registros en la lista de exclusión de este workspace.'
                              : 'No entries in this workspace suppression list.'}
                        </td>
                      </tr>
                    ) : (
                      filteredBlocklist.map((item) => (
                        <tr key={item.id} className="hover:bg-[#F4F7F5] transition">
                          <td className="py-3 px-4 font-mono text-[#14213D] font-semibold">
                            {item.value}
                          </td>
                          <td className="py-3 px-4">
                            <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-lg bg-[#EEF3F0] border border-[#DCE3DF]">
                              {item.type}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[#5C6F68]">{item.reason}</td>
                          <td className="py-3 px-4 text-[11px] text-[#5C6F68] font-mono tabular-nums">
                            {new Date(item.createdAt).toLocaleString([], {
                              dateStyle: 'short',
                              timeStyle: 'short'
                            })}
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              disabled={isReadOnly}
                              onClick={() => void handleRemoveBlocklistItem(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-[#5C6F68] hover:text-rose-700 border border-[#DCE3DF] hover:border-rose-200 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>{isEs ? 'Quitar' : 'Remove'}</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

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
        onImportSuccess={() => {
          void refreshLeads();
        }}
      />
    </div>
  );
}
