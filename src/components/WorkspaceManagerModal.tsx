'use client';

import React, { useState, useEffect } from 'react';
import { Building2, Plus, Edit2, Trash2, X } from 'lucide-react';
import {
  Workspace,
  WorkspacePlan,
  SAAS_PLANS,
  TRIAL_QUOTA_CAPS,
  getEffectiveWorkspaceLimits,
  normalizePlan,
  normalizeRole,
} from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';

interface WorkspaceManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaces: Workspace[];
  currentWorkspace: Workspace;
  onSelectWorkspace: (ws: Workspace) => void;
  onUpdateWorkspaces: (workspaces: Workspace[]) => void;
}

export default function WorkspaceManagerModal({
  isOpen,
  onClose,
  workspaces,
  currentWorkspace,
  onSelectWorkspace,
  onUpdateWorkspaces,
}: WorkspaceManagerModalProps) {
  const { language } = useLanguage();
  const isEs = language === 'es';
  const { user, createWorkspace } = useAuth();
  const { showToast, confirm } = useFeedback();

  const isSuperAdmin = normalizeRole(user?.role) === 'super_admin';
  const effectiveLimits = getEffectiveWorkspaceLimits(currentWorkspace);
  const activePlanName = SAAS_PLANS[normalizePlan(currentWorkspace.plan)].name;
  const workspaceLimitReached = !isSuperAdmin && workspaces.length >= effectiveLimits.maxWorkspaces;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editClient, setEditClient] = useState('');

  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newClient, setNewClient] = useState('');
  const [newPlan, setNewPlan] = useState<WorkspacePlan>('growth');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleStartEdit = (ws: Workspace) => {
    setEditingId(ws.id);
    setEditName(ws.name);
    setEditClient(ws.clientName || '');
  };

  const handleSaveEdit = (wsId: string) => {
    if (!editName.trim()) {
      showToast({
        title: isEs ? 'Nombre requerido' : 'Name required',
        description: isEs
          ? 'Ingresa un nombre válido para el espacio de trabajo.'
          : 'Enter a valid workspace name.',
        variant: 'warning',
      });
      return;
    }
    const updated = workspaces.map((w) =>
      w.id === wsId
        ? { ...w, name: editName.trim(), clientName: editClient.trim() || 'Internal' }
        : w
    );
    onUpdateWorkspaces(updated);
    setEditingId(null);

    if (currentWorkspace.id === wsId) {
      const active = updated.find((w) => w.id === wsId);
      if (active) onSelectWorkspace(active);
    }

    showToast({
      title: isEs ? 'Workspace actualizado' : 'Workspace updated',
      description: editName.trim(),
      variant: 'success',
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || isSubmitting || workspaceLimitReached) return;

    setIsSubmitting(true);
    const res = await createWorkspace({
      name: newName.trim(),
      clientName: newClient.trim() || (isEs ? 'Interno' : 'Internal'),
      plan: isSuperAdmin ? newPlan : normalizePlan(currentWorkspace.plan),
    });
    setIsSubmitting(false);

    if (res.error || !res.workspace) {
      showToast({
        title: isEs ? 'Error al crear workspace' : 'Failed to create workspace',
        description: res.error || (isEs ? 'Intenta nuevamente.' : 'Please try again.'),
        variant: 'error',
      });
      return;
    }

    onSelectWorkspace(res.workspace);
    showToast({
      title: isEs ? 'Workspace creado y activado' : 'Workspace created & activated',
      description: `${res.workspace.name} (${SAAS_PLANS[normalizePlan(res.workspace.plan)].name})`,
      variant: 'success',
    });
    setNewName('');
    setNewClient('');
    setNewPlan('growth');
    setIsCreating(false);
  };

  const handleDelete = async (wsId: string) => {
    if (workspaces.length <= 1) {
      showToast({
        title: isEs ? 'Workspace requerido' : 'Workspace required',
        description: isEs
          ? 'Debes tener al menos un espacio de trabajo activo.'
          : 'You must have at least one active workspace.',
        variant: 'warning',
      });
      return;
    }

    const target = workspaces.find((w) => w.id === wsId);
    const confirmed = await confirm({
      title: isEs ? 'Eliminar espacio de trabajo' : 'Delete workspace',
      description: isEs
        ? `¿Estás seguro de eliminar "${target?.name || wsId}"? Sus configuraciones quedarán archivadas.`
        : `Are you sure you want to delete "${target?.name || wsId}"? Its settings will be archived.`,
      confirmLabel: isEs ? 'Eliminar' : 'Delete',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'danger',
    });

    if (!confirmed) return;

    const updated = workspaces.filter((w) => w.id !== wsId);
    onUpdateWorkspaces(updated);

    if (currentWorkspace.id === wsId && updated.length > 0) {
      onSelectWorkspace(updated[0]);
    }

    showToast({
      title: isEs ? 'Workspace eliminado' : 'Workspace deleted',
      description: target?.name || wsId,
      variant: 'info',
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEs ? 'Gestión de Espacios de Trabajo' : 'Workspace Management'}
      onClick={onClose}
      className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-2xl max-w-xl w-full p-6 shadow-md space-y-5"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#D6E2DC]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E6F6EE]/60 border border-[#B3E2CA] flex items-center justify-center text-[#14213D]">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#14213D] leading-tight">
                {isEs ? 'Gestión de Espacios de Trabajo' : 'Workspace Management'}
              </h2>
              <p className="text-xs text-[#475D54]">
                {isEs
                  ? 'Organiza tus clientes, marcas o campañas en entornos separados'
                  : 'Separate clients, brands or outbound campaigns'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isEs ? 'Cerrar modal' : 'Close modal'}
            className="w-8 h-8 rounded-lg bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] text-[#475D54] hover:text-[#14213D] flex items-center justify-center transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Workspace List */}
        <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
          {workspaces.length === 0 ? (
            <p className="py-6 px-4 text-center text-xs text-[#475D54]">
              {isEs
                ? 'Todavía no tienes espacios de trabajo. Crea el primero abajo.'
                : 'No workspaces yet. Create the first one below.'}
            </p>
          ) : (
            workspaces.map((ws) => {
            const isActive = currentWorkspace.id === ws.id;
            const isEditing = editingId === ws.id;
            const planCfg = SAAS_PLANS[normalizePlan(ws.plan)];

            if (isEditing) {
              return (
                <div
                  key={ws.id}
                  className="p-3 bg-[#ECF2EF] border border-[#14213D]/40 rounded-xl space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-[#475D54] font-semibold uppercase">
                        {isEs ? 'Nombre del Espacio' : 'Workspace Name'}
                      </label>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-3 py-1.5 text-xs text-[#14213D] focus:outline-none focus:border-[#0D9E59]"
                        autoFocus
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-[#475D54] font-semibold uppercase">
                        {isEs ? 'Cliente / Organización' : 'Client / Org'}
                      </label>
                      <input
                        type="text"
                        value={editClient}
                        onChange={(e) => setEditClient(e.target.value)}
                        className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-3 py-1.5 text-xs text-[#14213D] focus:outline-none focus:border-[#0D9E59]"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1 text-xs text-[#475D54] hover:text-[#14213D] cursor-pointer"
                    >
                      {isEs ? 'Cancelar' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(ws.id)}
                      className="px-3 py-1 bg-[#14213D] hover:bg-[#1D2F54] text-white rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      {isEs ? 'Guardar' : 'Save'}
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={ws.id}
                className={`p-3.5 rounded-xl border transition flex items-center justify-between ${
                  isActive
                    ? 'bg-[#E6F6EE]/40 border-[#B3E2CA] shadow-sm'
                    : 'bg-[#F5F8F6] border-[#D6E2DC] hover:border-[#6E8279]'
                }`}
              >
                <div
                  onClick={() => onSelectWorkspace(ws)}
                  className="flex items-center gap-3 cursor-pointer flex-1 min-w-0"
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                      isActive
                        ? 'bg-[#14213D] text-white'
                        : 'bg-white border border-[#D6E2DC] text-[#475D54]'
                    }`}
                  >
                    {ws.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-[#14213D] truncate">
                        {ws.name}
                      </span>
                      <span className="text-[10px] bg-white text-[#475D54] border border-[#D6E2DC] px-1.5 py-0.5 rounded-lg font-mono shrink-0">
                        {planCfg.name}
                      </span>
                      {isActive && (
                        <span className="text-[10px] bg-[#E6F6EE] text-[#14213D] border border-[#B3E2CA] px-2 py-0.5 rounded-lg font-semibold shrink-0">
                          {isEs ? 'Activo' : 'Active'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#475D54] truncate mt-0.5 flex items-center gap-2">
                      <span>{ws.clientName || 'Vectra Systems'}</span>
                      <span>•</span>
                      <span className="font-mono tabular-nums">
                        {ws.credits.toLocaleString()} {isEs ? 'créditos' : 'credits'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleStartEdit(ws)}
                    className="p-1.5 text-[#475D54] hover:text-[#14213D] hover:bg-white rounded-lg transition cursor-pointer"
                    title={isEs ? 'Editar nombre' : 'Edit name'}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>

                  {workspaces.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDelete(ws.id)}
                      className="p-1.5 text-[#475D54] hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                      title={isEs ? 'Eliminar espacio' : 'Delete workspace'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
          )}
        </div>

        {/* Create New Workspace Accordion */}
        {isCreating ? (
          <form
            onSubmit={handleCreate}
            className="p-4 bg-[#ECF2EF]/60 border border-[#D6E2DC] rounded-xl space-y-3"
          >
            <h3 className="text-xs font-bold text-[#14213D] flex items-center gap-2">
              <Plus className="w-3.5 h-3.5 text-[#14213D]" />
              <span>{isEs ? 'Nuevo Espacio de Trabajo' : 'New Workspace'}</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] text-[#475D54] font-semibold uppercase">
                  {isEs ? 'Nombre del Espacio' : 'Workspace Name'}
                </label>
                <input
                  type="text"
                  required
                  placeholder={isEs ? 'Ej: Campañas Inmobiliarias' : 'e.g. FinTech Outbound'}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-3 py-1.5 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none focus:border-[#0D9E59]"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#475D54] font-semibold uppercase">
                  {isEs ? 'Cliente u Organización' : 'Client or Organization'}
                </label>
                <input
                  type="text"
                  placeholder={isEs ? 'Ej: Cliente ABC' : 'e.g. Acme Corp'}
                  value={newClient}
                  onChange={(e) => setNewClient(e.target.value)}
                  className="w-full mt-1 bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-3 py-1.5 text-xs text-[#14213D] placeholder-[#6E8279] focus:outline-none focus:border-[#0D9E59]"
                />
              </div>
            </div>

            {isSuperAdmin ? (
              <div>
                <label className="text-[10px] text-[#475D54] font-semibold uppercase block mb-1.5">
                  {isEs ? 'Plan SaaS Inicial' : 'Initial SaaS Plan'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['starter', 'growth', 'agency'] as WorkspacePlan[]).map((p) => {
                    const cfg = SAAS_PLANS[p];
                    const selected = newPlan === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setNewPlan(p)}
                        className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                          selected
                            ? 'bg-[#E6F6EE]/50 border-[#14213D] text-[#14213D]'
                            : 'bg-[#F5F8F6] border-[#D6E2DC] text-[#475D54] hover:border-[#6E8279]'
                        }`}
                      >
                        <div className="text-xs font-bold text-[#14213D]">{cfg.name}</div>
                        <div className="text-[10px] text-[#475D54] font-mono tabular-nums">
                          ${cfg.monthlyPriceUsd}/m
                        </div>
                        <div className="text-[9px] text-[#143326] font-semibold font-mono tabular-nums mt-0.5">
                          {cfg.maxAccounts === 999 ? '∞' : cfg.maxAccounts}{' '}
                          {isEs ? 'casillas' : 'mailboxes'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="px-3 py-2 rounded-lg bg-[#F5F8F6] border border-[#D6E2DC] text-[11px] text-[#475D54]">
                {isEs
                  ? `Este espacio hereda la suscripción actual (${activePlanName}).`
                  : `This workspace inherits your active subscription (${activePlanName}).`}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                disabled={isSubmitting}
                className="px-3 py-1.5 text-xs text-[#475D54] hover:text-[#14213D] cursor-pointer"
              >
                {isEs ? 'Cancelar' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-4 py-1.5 bg-[#14213D] hover:bg-[#1D2F54] text-white rounded-lg text-xs font-semibold shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                {isSubmitting
                  ? isEs
                    ? 'Creando...'
                    : 'Creating...'
                  : isEs
                    ? 'Crear Espacio'
                    : 'Create Workspace'}
              </button>
            </div>
          </form>
        ) : workspaceLimitReached ? (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
            <span>
              {effectiveLimits.isTrial
                ? isEs
                  ? `La prueba gratuita permite hasta ${TRIAL_QUOTA_CAPS.maxWorkspaces} workspaces. Activa Growth (${SAAS_PLANS.growth.maxWorkspaces}) o Agency (${SAAS_PLANS.agency.maxWorkspaces}) en Facturación.`
                  : `Free trial includes up to ${TRIAL_QUOTA_CAPS.maxWorkspaces} workspaces. Upgrade to Growth (${SAAS_PLANS.growth.maxWorkspaces}) or Agency (${SAAS_PLANS.agency.maxWorkspaces}) in Billing.`
                : isEs
                  ? `Límite de Workspaces alcanzado (${workspaces.length}/${effectiveLimits.maxWorkspaces} en ${activePlanName}).`
                  : `Workspace limit reached (${workspaces.length}/${effectiveLimits.maxWorkspaces} on ${activePlanName}).`}
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(new CustomEvent('misender:navigate-tab', { detail: 'billing' }));
              }}
              className="px-2.5 py-1 bg-[#14213D] text-white rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer"
            >
              {isEs ? 'Mejorar plan' : 'Upgrade'}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setIsCreating(true)}
            className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
              workspaces.length === 0
                ? 'bg-[#14213D] hover:bg-[#1D2F54] text-white shadow-sm'
                : 'bg-[#F5F8F6] hover:bg-[#ECF2EF] border border-[#D6E2DC] hover:border-[#14213D]/40 text-[#14213D]'
            }`}
          >
            <Plus className={`w-4 h-4 ${workspaces.length === 0 ? 'text-[#5EE8A5]' : 'text-[#14213D]'}`} />
            <span>
              {isEs ? 'Crear Nuevo Espacio de Trabajo' : 'Create New Workspace'}
            </span>
          </button>
        )}

        <div className="pt-2 border-t border-[#D6E2DC] flex items-center justify-between text-[11px] text-[#475D54]">
          <span className="font-mono tabular-nums">
            {workspaces.length} / {isSuperAdmin ? '∞' : effectiveLimits.maxWorkspaces}{' '}
            {isEs ? 'espacios configurados' : 'workspaces'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] text-[#14213D] rounded-lg text-xs font-semibold transition cursor-pointer"
          >
            {isEs ? 'Cerrar' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
