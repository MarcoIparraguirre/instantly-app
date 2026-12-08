'use client';

import React, { useState, useEffect, useId, useRef } from 'react';
import { X, Save, UserCheck, Plus, Trash2, RefreshCw } from 'lucide-react';
import { Lead, LeadProcessingContext, LeadStatus } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { DismissibleBanner } from '@/components/ui/Notice';

interface EditLeadModalProps {
  isOpen: boolean;
  lead: Lead | null;
  onClose: () => void;
  onSaved: (updated: Lead) => void;
}

interface EditLeadFormProps {
  lead: Lead;
  onClose: () => void;
  onSaved: (updated: Lead) => void;
}

function EditLeadForm({ lead, onClose, onSaved }: EditLeadFormProps) {
  const { language } = useLanguage();
  const { currentWorkspace } = useAuth();
  const { showToast, confirm } = useFeedback();
  const isEs = language === 'es';
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  const isLockedUnsubscribed = lead.status === 'unsubscribed';

  const [email, setEmail] = useState(lead.email || '');
  const [firstName, setFirstName] = useState(lead.firstName || '');
  const [lastName, setLastName] = useState(lead.lastName || '');
  const [companyName, setCompanyName] = useState(lead.companyName || '');
  const [website, setWebsite] = useState(lead.website || '');
  const [status, setStatus] = useState<LeadStatus>(lead.status || 'pending');
  const [countryCode, setCountryCode] = useState(lead.processingContext?.countryCode || '');
  const [audienceType, setAudienceType] = useState<string>(
    lead.processingContext?.audienceType || ''
  );
  const [contextSource, setContextSource] = useState(lead.processingContext?.source || '');
  const [collectedAt, setCollectedAt] = useState(lead.processingContext?.collectedAt || '');
  const [evidenceNote, setEvidenceNote] = useState(lead.processingContext?.evidenceNote || '');
  const [customVars, setCustomVars] = useState<{ key: string; value: string }[]>(() =>
    Object.entries(lead.customVariables || {}).map(([key, value]) => ({
      key,
      value: String(value ?? ''),
    }))
  );
  const [newVarKey, setNewVarKey] = useState('');
  const [newVarVal, setNewVarVal] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const closeBtn = dialogRef.current?.querySelector<HTMLElement>('button[data-close-dialog="true"]');
    closeBtn?.focus();

    const handleTabTrap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleTabTrap);
    return () => {
      window.removeEventListener('keydown', handleTabTrap);
      previous?.focus?.();
    };
  }, []);

  const handleStatusChange = (nextStatus: LeadStatus) => {
    if (isLockedUnsubscribed) return;
    setStatus(nextStatus);
    const labelMap: Record<LeadStatus, string> = {
      pending: 'Pendiente',
      sent: 'Enviado',
      opened: 'Abierto',
      replied: 'Respondido',
      bounced: 'Rebotado',
      unsubscribed: 'Desuscrito',
      completed: 'Secuencia Completa',
    };
    setCustomVars((prev) =>
      prev.map((item) =>
        item.key.toUpperCase() === 'ESTADO'
          ? { ...item, value: labelMap[nextStatus] || nextStatus }
          : item
      )
    );
  };

  const handleUpdateVarValue = (idx: number, val: string) => {
    setCustomVars((prev) => prev.map((item, i) => (i === idx ? { ...item, value: val } : item)));
  };

  const handleDeleteVar = (idx: number) => {
    setCustomVars((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddCustomVar = () => {
    const trimmedKey = newVarKey.trim();
    if (!trimmedKey) return;
    setCustomVars((prev) => [...prev, { key: trimmedKey, value: newVarVal }]);
    setNewVarKey('');
    setNewVarVal('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg(isEs ? 'Ingresa un email válido.' : 'Please enter a valid email.');
      return;
    }

    if (lead.status !== 'unsubscribed' && status === 'unsubscribed') {
      const confirmedOptOut = await confirm({
        title: isEs ? 'Confirmar baja global del contacto' : 'Confirm global opt-out',
        description: isEs
          ? `Al marcar a ${email.trim()} como Dado de baja, se añadirá a la lista global de supresión, se detendrán todos sus envíos en el workspace y no podrá reactivarse desde la edición.`
          : `Marking ${email.trim()} as Unsubscribed adds it to global suppression, stops all workspace sequences for this address, and locks reactivation here.`,
        confirmLabel: isEs ? 'Confirmar baja' : 'Confirm opt-out',
        cancelLabel: isEs ? 'Cancelar' : 'Cancel',
        variant: 'danger',
        initialFocus: 'cancel',
      });
      if (!confirmedOptOut) return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    const rebuiltCustomVars: Record<string, string> = {};
    for (const item of customVars) {
      if (item.key.trim()) {
        rebuiltCustomVars[item.key.trim()] = item.value;
      }
    }

    const nextProcessingContext: LeadProcessingContext = {
      ...(countryCode ? { countryCode } : {}),
      ...(audienceType
        ? { audienceType: audienceType as LeadProcessingContext['audienceType'] }
        : {}),
      ...(contextSource.trim() ? { source: contextSource.trim() } : {}),
      ...(collectedAt ? { collectedAt } : {}),
      ...(evidenceNote.trim() ? { evidenceNote: evidenceNote.trim() } : {}),
    };

    const updatedLead: Lead = {
      ...lead,
      workspaceId: lead.workspaceId || currentWorkspace.id,
      email: email.trim(),
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      companyName: companyName.trim(),
      website: website.trim(),
      status,
      customVariables: rebuiltCustomVars,
      processingContext: nextProcessingContext,
    };

    try {
      const res = await fetch('/api/leads', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_lead',
          workspaceId: updatedLead.workspaceId,
          lead: updatedLead,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error || (isEs ? 'Error al guardar el contacto' : 'Failed to save contact')
        );
      }

      showToast({
        title: isEs ? 'Contacto actualizado' : 'Contact updated',
        description: updatedLead.email,
        variant: 'success',
      });
      onSaved(updatedLead);
      onClose();
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : isEs
            ? 'Error guardando cambios'
            : 'Error saving changes';
      setErrorMsg(msg);
      showToast({
        title: isEs ? 'Error al guardar contacto' : 'Failed to save contact',
        description: msg,
        variant: 'error',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-2xl w-full max-w-2xl overflow-hidden shadow-md flex flex-col max-h-[90vh]"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="px-6 py-4 border-b border-[#D6E2DC] flex items-center justify-between bg-[#F5F8F6] shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#E6F6EE] border border-[#B3E2CA] text-[#14213D] flex items-center justify-center">
            <UserCheck className="w-4 h-4" />
          </div>
          <div>
            <h2 id={titleId} className="text-sm font-bold text-[#14213D]">
              {isEs ? 'Editar Datos del Contacto (Lead)' : 'Edit Contact Data'}
            </h2>
            <p className="text-[11px] text-[#475D54] font-mono">{lead.email}</p>
          </div>
        </div>
        <button
          type="button"
          data-close-dialog="true"
          aria-label={isEs ? 'Cerrar modal' : 'Close modal'}
          onClick={onClose}
          className="text-[#475D54] hover:text-[#14213D] p-2 rounded-lg hover:bg-[#ECF2EF] transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-5 flex-1 text-xs">
        {/* Basic Fields & Status */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="edit-lead-email" className="text-[#14213D] font-semibold">
              Email *
            </label>
            <input
              id="edit-lead-email"
              type="email"
              required
              disabled={isLockedUnsubscribed}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3.5 py-2 text-[#14213D] font-mono focus:outline-none transition disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-lead-status" className="text-[#14213D] font-semibold">
              {isEs ? 'Estado del Contacto' : 'Contact Status'}
            </label>
            <select
              id="edit-lead-status"
              disabled={isLockedUnsubscribed}
              value={status}
              onChange={(e) => handleStatusChange(e.target.value as LeadStatus)}
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3.5 py-2 text-[#14213D] font-semibold focus:outline-none transition disabled:opacity-60 disabled:cursor-not-allowed"
            >
              <option value="pending">
                {isEs ? 'Pendiente (Por enviar)' : 'Pending (To send)'}
              </option>
              <option value="sent">
                {isEs ? 'Enviado (Contactado)' : 'Sent (Contacted)'}
              </option>
              <option value="opened">{isEs ? 'Abierto' : 'Opened'}</option>
              <option value="replied">{isEs ? 'Respondido' : 'Replied'}</option>
              <option value="bounced">
                {isEs ? 'Rebotado (Error de entrega)' : 'Bounced (Delivery error)'}
              </option>
              <option value="unsubscribed">{isEs ? 'Desuscrito' : 'Unsubscribed'}</option>
              <option value="completed">{isEs ? 'Secuencia Completa' : 'Completed'}</option>
            </select>
            {status === 'unsubscribed' && (
              <p className="text-[11px] leading-relaxed text-rose-700">
                {isLockedUnsubscribed
                  ? isEs
                    ? 'Contacto dado de baja: ni su estado ni su email pueden reactivarse desde aquí.'
                    : 'Unsubscribed contact: status and email are locked to preserve suppression.'
                  : isEs
                    ? 'Se añadirá a la lista global de exclusión de Sendípides; reiniciar la campaña no lo reactivará.'
                    : "This contact will be added to Sendípides's global suppression list; resetting the campaign will not reactivate it."}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-lead-firstname" className="text-[#14213D] font-semibold">
              {isEs ? 'Nombre' : 'First Name'}
            </label>
            <input
              id="edit-lead-firstname"
              type="text"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3.5 py-2 text-[#14213D] focus:outline-none transition"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-lead-lastname" className="text-[#14213D] font-semibold">
              {isEs ? 'Apellido' : 'Last Name'}
            </label>
            <input
              id="edit-lead-lastname"
              type="text"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3.5 py-2 text-[#14213D] focus:outline-none transition"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-lead-company" className="text-[#14213D] font-semibold">
              {isEs ? 'Empresa' : 'Company'}
            </label>
            <input
              id="edit-lead-company"
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3.5 py-2 text-[#14213D] focus:outline-none transition"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="edit-lead-website" className="text-[#14213D] font-semibold">
              {isEs ? 'Sitio Web' : 'Website'}
            </label>
            <input
              id="edit-lead-website"
              type="text"
              placeholder="https://empresa.com"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3.5 py-2 text-[#14213D] font-mono focus:outline-none transition"
            />
          </div>
        </div>

        {/* Declared Processing Context */}
        <div className="space-y-3 pt-3 border-t border-[#D6E2DC]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#14213D]">
              {isEs ? 'Contexto declarado de origen' : 'Declared processing context'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="edit-lead-country" className="text-[11px] font-semibold text-[#14213D]">
                {isEs ? 'País del destinatario' : 'Recipient country'}
              </label>
              <select
                id="edit-lead-country"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
              >
                <option value="">{isEs ? 'Sin indicar' : 'Not specified'}</option>
                <option value="AR">Argentina</option>
                <option value="BR">Brasil / Brazil</option>
                <option value="CL">Chile</option>
                <option value="CO">Colombia</option>
                <option value="MX">México / Mexico</option>
                <option value="PE">Perú / Peru</option>
                <option value="OTHER">{isEs ? 'Otro país' : 'Other country'}</option>
                <option value="UNKNOWN">{isEs ? 'Desconocido' : 'Unknown'}</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="edit-lead-audience" className="text-[11px] font-semibold text-[#14213D]">
                {isEs ? 'Tipo de audiencia' : 'Audience type'}
              </label>
              <select
                id="edit-lead-audience"
                value={audienceType}
                onChange={(e) => setAudienceType(e.target.value)}
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
              >
                <option value="">{isEs ? 'Sin indicar' : 'Not specified'}</option>
                <option value="business">{isEs ? 'Empresas (B2B)' : 'Businesses (B2B)'}</option>
                <option value="consumer">{isEs ? 'Personas consumidoras (B2C)' : 'Consumers (B2C)'}</option>
                <option value="unknown">{isEs ? 'Desconocido' : 'Unknown'}</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="edit-lead-source" className="text-[11px] font-semibold text-[#14213D]">
                {isEs ? 'Origen de los datos' : 'Data source'}
              </label>
              <input
                id="edit-lead-source"
                type="text"
                maxLength={200}
                value={contextSource}
                onChange={(e) => setContextSource(e.target.value)}
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="edit-lead-collected" className="text-[11px] font-semibold text-[#14213D]">
                {isEs ? 'Fecha de obtención' : 'Date collected'}
              </label>
              <input
                id="edit-lead-collected"
                type="date"
                value={collectedAt}
                onChange={(e) => setCollectedAt(e.target.value)}
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="edit-lead-note" className="text-[11px] font-semibold text-[#14213D]">
                {isEs ? 'Nota de procedencia' : 'Source reference note'}
              </label>
              <input
                id="edit-lead-note"
                type="text"
                maxLength={1000}
                value={evidenceNote}
                onChange={(e) => setEvidenceNote(e.target.value)}
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Custom Variables from Sheet / CSV */}
        <div className="space-y-3 pt-3 border-t border-[#D6E2DC]">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#14213D]">
              {isEs
                ? 'Variables Personalizadas de la Hoja / CSV:'
                : 'Custom Sheet / CSV Variables:'}
            </span>
            <span className="text-[11px] text-[#475D54] font-mono tabular-nums">
              {customVars.length} {isEs ? 'columnas' : 'columns'}
            </span>
          </div>

          <div className="bg-white border border-[#D6E2DC] rounded-lg divide-y divide-[#D6E2DC]">
            {customVars.length === 0 ? (
              <div className="p-3 text-[11px] text-[#475D54]">
                {isEs ? 'Sin variables personalizadas.' : 'No custom variables.'}
              </div>
            ) : (
              customVars.map((item, idx) => {
                const isLongText = item.value.length > 70 || item.key.toUpperCase() === 'CUERPO';
                return (
                  <div key={idx} className="p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] font-bold text-[#143326]">
                        {`{{${item.key}}}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteVar(idx)}
                        className="text-[#475D54] hover:text-rose-700 hover:bg-rose-50 p-1 rounded transition cursor-pointer"
                        title={isEs ? 'Eliminar variable' : 'Remove variable'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {isLongText ? (
                      <textarea
                        rows={3}
                        value={item.value}
                        onChange={(e) => handleUpdateVarValue(idx, e.target.value)}
                        className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg p-2 text-xs text-[#14213D] focus:outline-none leading-relaxed transition"
                      />
                    ) : (
                      <input
                        type="text"
                        value={item.value}
                        onChange={(e) => handleUpdateVarValue(idx, e.target.value)}
                        className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-1.5 text-xs text-[#14213D] focus:outline-none transition"
                      />
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Add new custom variable */}
          <div className="flex items-center gap-2 pt-1">
            <input
              type="text"
              placeholder={isEs ? 'Nueva columna (ej: CARGO)' : 'New column key'}
              value={newVarKey}
              onChange={(e) => setNewVarKey(e.target.value)}
              className="w-40 bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-3 py-2 text-xs font-mono text-[#14213D] placeholder-[#475D54]/70 focus:outline-none focus:border-[#0D9E59] focus:bg-white transition"
            />
            <input
              type="text"
              placeholder={isEs ? 'Valor...' : 'Value...'}
              value={newVarVal}
              onChange={(e) => setNewVarVal(e.target.value)}
              className="flex-1 bg-[#F5F8F6] border border-[#D6E2DC] rounded-lg px-3 py-2 text-xs text-[#14213D] placeholder-[#475D54]/70 focus:outline-none focus:border-[#0D9E59] focus:bg-white transition"
            />
            <button
              type="button"
              onClick={handleAddCustomVar}
              disabled={!newVarKey.trim()}
              className="bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 disabled:opacity-40 text-[#14213D] font-semibold px-3 py-2 rounded-lg border border-[#6E8279]/50 transition cursor-pointer flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isEs ? 'Agregar' : 'Add'}</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <DismissibleBanner
            variant="error"
            onDismiss={() => setErrorMsg(null)}
            closeLabel={isEs ? 'Cerrar aviso' : 'Dismiss'}
          >
            {errorMsg}
          </DismissibleBanner>
        )}

        <div className="flex justify-end gap-2.5 pt-3 border-t border-[#D6E2DC]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] text-[#14213D] font-semibold transition cursor-pointer"
          >
            {isEs ? 'Cancelar' : 'Cancel'}
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2 rounded-lg bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-50 text-white font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            {isSaving ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{isEs ? 'Guardar Cambios' : 'Save Changes'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export default function EditLeadModal({
  isOpen,
  lead,
  onClose,
  onSaved,
}: EditLeadModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !lead) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      onClick={onClose}
    >
      <EditLeadForm key={lead.id} lead={lead} onClose={onClose} onSaved={onSaved} />
    </div>
  );
}
