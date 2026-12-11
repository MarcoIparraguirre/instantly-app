'use client';

import { trackLanding } from '@/components/landing/tracking';

import React, { useState, useEffect, useId } from 'react';
import { Mail, Plus, X, CheckCircle2, Lightbulb } from 'lucide-react';
import { Campaign, SenderAccount } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAdminProfile } from '@/context/AdminProfileContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';

const TIMEZONE_OPTIONS = [
  { value: 'America/Buenos_Aires', label: 'America/Buenos_Aires (ART, UTC-3)' },
  { value: 'America/Montevideo', label: 'America/Montevideo (UYT, UTC-3)' },
  { value: 'America/Santiago', label: 'America/Santiago (CLT)' },
  { value: 'America/Sao_Paulo', label: 'America/Sao_Paulo (BRT, UTC-3)' },
  { value: 'America/Bogota', label: 'America/Bogota (COT, UTC-5)' },
  { value: 'America/Lima', label: 'America/Lima (PET, UTC-5)' },
  { value: 'America/Mexico_City', label: 'America/Mexico_City (CST)' },
  { value: 'America/New_York', label: 'America/New_York (EST / EDT)' },
  { value: 'America/Chicago', label: 'America/Chicago (CST / CDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PST / PDT)' },
  { value: 'Europe/Madrid', label: 'Europe/Madrid (CET / CEST)' },
  { value: 'Europe/London', label: 'Europe/London (GMT / BST)' },
  { value: 'UTC', label: 'UTC (Tiempo Universal)' },
];

function detectDefaultTimezone(isEs: boolean): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved) {
      if (resolved === 'America/Argentina/Buenos_Aires') return 'America/Buenos_Aires';
      if (TIMEZONE_OPTIONS.some((tz) => tz.value === resolved)) return resolved;
    }
  } catch {}
  return isEs ? 'America/Buenos_Aires' : 'America/New_York';
}

function computeRecommendedDailyLimit(selectedAccounts: SenderAccount[]): number {
  if (selectedAccounts.length === 0) return 50;
  const totalCapacity = selectedAccounts.reduce((sum, a) => sum + (a.dailyLimit || 50), 0);
  return Math.max(5, Math.min(totalCapacity, selectedAccounts.length * 50, 200));
}

interface CreateCampaignModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (campaign: Campaign) => void;
}

export default function CreateCampaignModal({
  isOpen,
  onClose,
  onCreated,
}: CreateCampaignModalProps) {
  const { language } = useLanguage();
  const { profile } = useAdminProfile();
  const { currentWorkspace } = useAuth();
  const { showToast } = useFeedback();
  const isEs = language === 'es';
  const titleId = useId();

  const [name, setName] = useState('');
  const [templateType, setTemplateType] = useState<'b2b' | 'short' | 'blank'>('b2b');
  const [timezone, setTimezone] = useState(() => detectDefaultTimezone(isEs));
  const [dailyLimit, setDailyLimit] = useState(50);
  const [dailyLimitTouched, setDailyLimitTouched] = useState(false);
  const [accounts, setAccounts] = useState<SenderAccount[]>([]);
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const initTimer = window.setTimeout(() => {
      if (!active) return;
      setDailyLimitTouched(false);
      setTimezone(detectDefaultTimezone(isEs));
      setError(null);
    }, 0);

    fetch(`/api/accounts?workspaceId=${encodeURIComponent(currentWorkspace.id)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data)) {
          setAccounts(data);
          const preferred =
            data.find((a) => (a.status === 'active' || !a.status) && !a.pausedReason) || data[0];
          const initialIds = preferred ? [preferred.id] : [];
          setSelectedAccountIds(initialIds);
          if (preferred) {
            setDailyLimit(computeRecommendedDailyLimit([preferred]));
          } else {
            setDailyLimit(50);
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      window.clearTimeout(initTimer);
    };
  }, [isOpen, currentWorkspace.id, isEs]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setIsSubmitting(true);
    setError(null);

    const senderSign = profile.name || 'Admin';

    let initialSubject = 'Pregunta rápida para {{firstName}}';
    let initialBody = `Hola {{firstName}},\n\nEstuve revisando {{companyName}} y me pareció muy interesante lo que están construyendo.\n\n¿Tendrías 5 minutos el próximo martes para una breve llamada?\n\nSaludos cordiales,\n${senderSign}`;

    if (templateType === 'short') {
      initialSubject = '{{firstName}}, consulta breve sobre {{companyName}}';
      initialBody = `Hola {{firstName}},\n\n¿Cómo gestionan actualmente la prospección en frío en {{companyName}}?\n\nMe encantaría compartirte cómo otros equipos aumentaron sus reuniones en un 40%.\n\nUn saludo,\n${senderSign}`;
    } else if (templateType === 'blank') {
      initialSubject = 'Asunto del correo para {{firstName}}';
      initialBody = `Hola {{firstName}},\n\nEscribe tu propuesta de valor aquí.\n\nSaludos,\n${senderSign}`;
    }

    try {
      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: currentWorkspace.id,
          name: name.trim(),
          steps: [
            {
              id: crypto.randomUUID(),
              stepNumber: 1,
              waitDays: 0,
              variants: [
                {
                  id: crypto.randomUUID(),
                  name: 'Variante A',
                  subject: initialSubject,
                  body: initialBody,
                },
              ],
            },
          ],
          schedule: {
            timing: { from: '09:00', to: '17:00' },
            days: [1, 2, 3, 4, 5],
            timezone,
            dailyLimit,
            strategy: 'office-hours',
          },
          senderAccountIds:
            selectedAccountIds.length > 0
              ? selectedAccountIds
              : accounts.length > 0
                ? [accounts[0].id]
                : [],
        }),
      });

      if (!res.ok) {
        throw new Error(
          isEs ? 'Error al crear la secuencia en el servidor' : 'Failed to create sequence on server'
        );
      }

      const created: Campaign = await res.json();
      trackLanding('campaign_created');
      showToast({
        title: isEs ? 'Secuencia creada' : 'Sequence created',
        description: created.name,
        variant: 'success',
      });
      onCreated(created);
      onClose();
      setName('');
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : isEs
            ? 'Error al crear la secuencia'
            : 'Failed to create sequence';
      setError(msg);
      showToast({
        title: isEs ? 'No se pudo crear la secuencia' : 'Could not create sequence',
        description: msg,
        variant: 'error',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedAccountsList = accounts.filter((a) => selectedAccountIds.includes(a.id));
  const selectedCapacity = selectedAccountsList.reduce((sum, a) => sum + (a.dailyLimit || 50), 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-2xl w-full max-w-lg shadow-md overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-[#D6E2DC] flex items-center justify-between bg-[#F5F8F6] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#14213D] flex items-center justify-center text-white">
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <h3 id={titleId} className="text-base font-bold text-[#14213D] leading-tight">
                {isEs ? 'Crear Nueva Secuencia' : 'Create New Sequence'}
              </h3>
              <p className="text-xs text-[#475D54]">
                {isEs ? 'Configurá tu secuencia de prospección y ventana horaria' : 'Set up your outreach sequence and schedule'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEs ? 'Cerrar' : 'Close'}
            className="p-1.5 text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] rounded-lg transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs">
              {error}
            </div>
          )}

          {/* Sequence Name */}
          <div>
            <label className="block text-xs font-semibold text-[#14213D] mb-1.5">
              {isEs ? 'Nombre de la Secuencia' : 'Sequence Name'}
            </label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isEs ? 'ej: Prospección SaaS Q4' : 'e.g., Q4 SaaS Outbound'}
              className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-4 py-2 text-sm text-[#14213D] placeholder-[#475D54]/70 focus:outline-none transition"
            />
          </div>

          {/* Quick-Start Template Selector */}
          <div>
            <label className="block text-xs font-semibold text-[#14213D] mb-2">
              {isEs ? 'Plantilla Inicial Recomendada' : 'Initial Template'}
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => setTemplateType('b2b')}
                className={`p-3 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                  templateType === 'b2b'
                    ? 'bg-[#E6F6EE]/55 border-[#14213D] text-[#14213D]'
                    : 'bg-[#F5F8F6] border-[#D6E2DC] text-[#475D54] hover:border-[#6E8279] hover:text-[#14213D]'
                }`}
              >
                <div className="text-xs font-bold text-[#14213D] mb-1">
                  {isEs ? 'Pitch Directo' : 'Direct Pitch'}
                </div>
                <div className="text-[10px] text-[#475D54]">
                  {isEs ? 'Eficaz para founders y ejecutivos' : 'High reply rate for founders'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTemplateType('short')}
                className={`p-3 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                  templateType === 'short'
                    ? 'bg-[#E6F6EE]/55 border-[#14213D] text-[#14213D]'
                    : 'bg-[#F5F8F6] border-[#D6E2DC] text-[#475D54] hover:border-[#6E8279] hover:text-[#14213D]'
                }`}
              >
                <div className="text-xs font-bold text-[#14213D] mb-1">
                  {isEs ? 'Consulta Corta' : 'Quick Question'}
                </div>
                <div className="text-[10px] text-[#475D54]">
                  {isEs ? 'Solo 3 líneas, alta apertura' : '3 lines, max open rate'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTemplateType('blank')}
                className={`p-3 rounded-xl border text-left transition flex flex-col justify-between cursor-pointer ${
                  templateType === 'blank'
                    ? 'bg-[#E6F6EE]/55 border-[#14213D] text-[#14213D]'
                    : 'bg-[#F5F8F6] border-[#D6E2DC] text-[#475D54] hover:border-[#6E8279] hover:text-[#14213D]'
                }`}
              >
                <div className="text-xs font-bold text-[#14213D] mb-1">
                  {isEs ? 'En Blanco' : 'Blank'}
                </div>
                <div className="text-[10px] text-[#475D54]">
                  {isEs ? 'Redacta desde cero' : 'Start from scratch'}
                </div>
              </button>
            </div>
          </div>

          {/* Sender Account Selection */}
          {accounts.length > 0 && (
            <div>
              <label className="text-xs font-semibold text-[#14213D] mb-1.5 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-[#14213D]" />
                <span>{isEs ? 'Casilla de Correo Remitente' : 'Sender Email Account'}</span>
              </label>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                {accounts.map((acc) => {
                  const isSelected = selectedAccountIds.includes(acc.id);
                  return (
                    <div
                      key={acc.id}
                      onClick={() => {
                        let nextIds: string[];
                        if (isSelected && selectedAccountIds.length > 1) {
                          nextIds = selectedAccountIds.filter((id) => id !== acc.id);
                        } else if (!isSelected) {
                          nextIds = [...selectedAccountIds, acc.id];
                        } else {
                          return;
                        }
                        setSelectedAccountIds(nextIds);
                        if (!dailyLimitTouched) {
                          const nextAccounts = accounts.filter((a) => nextIds.includes(a.id));
                          setDailyLimit(computeRecommendedDailyLimit(nextAccounts));
                        }
                      }}
                      className={`p-2.5 rounded-xl border flex items-center justify-between text-xs cursor-pointer transition ${
                        isSelected
                          ? 'bg-[#E6F6EE]/45 border-[#14213D] text-[#14213D]'
                          : 'bg-[#F5F8F6] border-[#D6E2DC] text-[#475D54] hover:border-[#6E8279]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-6 h-6 rounded-lg flex items-center justify-center font-bold text-[10px] font-mono ${
                            isSelected
                              ? 'bg-[#14213D] text-white'
                              : 'bg-white border border-[#D6E2DC] text-[#475D54]'
                          }`}
                        >
                          {acc.provider === 'google' ? 'G' : acc.provider === 'microsoft' ? 'M' : 'S'}
                        </div>
                        <div>
                          <span className="font-semibold text-[#14213D]">{acc.name || acc.email}</span>
                          <span className="text-[11px] text-[#475D54] ml-2 font-mono">
                            ({acc.email})
                          </span>
                        </div>
                      </div>
                      {isSelected ? (
                        <CheckCircle2 className="w-4 h-4 text-[#14213D]" />
                      ) : (
                        <div className="w-4 h-4 rounded-full border border-[#6E8279]" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Daily Sending Limit + Timezone */}
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-[#14213D]">
                  {isEs ? 'Límite Diario de Envíos' : 'Daily Sending Limit'}
                </label>
                <span className="text-xs font-bold text-[#14213D] font-mono tabular-nums">
                  {dailyLimit} {isEs ? 'correos/día' : 'emails/day'}
                </span>
              </div>
              <input
                type="range"
                min="5"
                max="200"
                step="5"
                value={dailyLimit}
                onChange={(e) => {
                  setDailyLimitTouched(true);
                  setDailyLimit(Number(e.target.value));
                }}
                className="w-full accent-[#0D9E59] bg-[#ECF2EF] rounded-lg cursor-pointer h-2"
              />
              <div className="text-[11px] text-[#475D54] mt-1.5 flex items-center gap-1.5">
                <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  {selectedCapacity > 0
                    ? dailyLimit > selectedCapacity
                      ? isEs
                        ? `El límite (${dailyLimit}/día) supera la capacidad combinada de casillas (${selectedCapacity}/día).`
                        : `Limit (${dailyLimit}/day) exceeds combined selected mailbox capacity (${selectedCapacity}/day).`
                      : isEs
                        ? `Capacidad de casillas seleccionadas: ${selectedCapacity}/día.`
                        : `Selected mailboxes capacity: ${selectedCapacity}/day.`
                    : isEs
                      ? 'Recomendación: 40–50/día por casilla para proteger reputación.'
                      : 'Tip: 40–50/day per mailbox protects domain reputation.'}
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#14213D] mb-1">
                {isEs ? 'Zona horaria inicial' : 'Initial timezone'}
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] font-mono focus:outline-none cursor-pointer"
              >
                {!TIMEZONE_OPTIONS.some((tz) => tz.value === timezone) && (
                  <option value={timezone}>{timezone}</option>
                )}
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#D6E2DC]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#14213D] bg-[#ECF2EF] hover:bg-[#D6E2DC] border border-[#D6E2DC] rounded-lg transition cursor-pointer"
            >
              {isEs ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !name.trim()}
              className="flex items-center gap-2 bg-[#0D9E59] hover:bg-[#0A844A] text-white font-semibold px-5 py-2 rounded-lg text-xs transition disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>{isEs ? 'Crear Secuencia' : 'Create Sequence'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
