'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Users, Layers, Clock, Settings, Plus, Trash2, Send, Play, Pause,
  AlertTriangle, CheckCircle2, Sparkles, Eye, ShieldCheck, RefreshCw,
  FileSpreadsheet, Mail, Edit3, ChevronDown, Monitor, Smartphone,
  Dice5, MessageSquare, Flag, Ban, X, ArrowLeft
} from 'lucide-react';
import {
  Campaign, SequenceStep, StepVariant, Lead, SenderAccount, LeadStatus,
  ROLE_PERMISSIONS, normalizeRole
} from '@/types';
import { Badge } from '@/components/ui/Badge';
import { checkSpamWords, applySpamFixes } from '@/lib/spamDetector';
import { resolveSpintax, generateSpintax, hasSpintax, resolveVariations } from '@/lib/spintax';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { v4 as uuidv4 } from 'uuid';
import LeadImportModal from './LeadImportModal';
import SendTestEmailModal from './SendTestEmailModal';
import EditLeadModal from './EditLeadModal';
import { buildMarketReviewConfirmOptions } from './MarketReviewNotice';
import { applyMarketReviewAckToOptions } from '@/core/services/MarketReviewGuard';
import { filterNonCoreCustomColumns } from '@/core/utils/leadColumns';

interface CampaignEditorProps {
  campaign: Campaign;
  onUpdateCampaign: (updated: Campaign) => void;
  openCopilot: () => void;
  leads?: Lead[];
  onRefreshLeads?: () => void;
  onBack?: () => void;
  allCampaigns?: Campaign[];
  onSelectCampaign?: (campaign: Campaign) => void;
  onCreateCampaign?: () => void;
}

interface DispatchLogItem {
  status?: string;
  error?: string;
  leadEmail?: string;
  senderEmail?: string;
  subject?: string;
  stepNumber?: number;
  timestamp?: string;
}

interface DispatchResultState {
  scheduledNotice?: string;
  suppressedNotice?: string;
  dailyLimitNotice?: string;
  skippedCount?: number;
  error?: string;
  campaignId?: string;
  totalPending?: number;
  processed?: number;
  sentCount?: number;
  suppressedCount?: number;
  logs?: DispatchLogItem[];
}

function isWithinCampaignSchedule(schedule?: Campaign['schedule'], now: Date = new Date()): boolean {
  if (!schedule || !schedule.timing?.from || !schedule.timing?.to) return true;
  try {
    const tz = schedule.timezone || 'America/Buenos_Aires';
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(now);
    const weekdayStr = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const hourStr = parts.find((p) => p.type === 'hour')?.value || '00';
    const minuteStr = parts.find((p) => p.type === 'minute')?.value || '00';
    const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const currentDay = dayMap[weekdayStr] ?? now.getDay();
    if (Array.isArray(schedule.days) && schedule.days.length > 0 && !schedule.days.includes(currentDay)) {
      return false;
    }
    const currentMinutes = (parseInt(hourStr, 10) % 24) * 60 + parseInt(minuteStr, 10);
    const [fromH, fromM] = schedule.timing.from.split(':').map((n) => parseInt(n, 10) || 0);
    const [toH, toM] = schedule.timing.to.split(':').map((n) => parseInt(n, 10) || 0);
    const fromMinutes = fromH * 60 + fromM;
    const toMinutes = toH * 60 + toM;
    if (fromMinutes <= toMinutes) {
      return currentMinutes >= fromMinutes && currentMinutes <= toMinutes;
    }
    return currentMinutes >= fromMinutes || currentMinutes <= toMinutes;
  } catch {
    return true;
  }
}

function formatNowInTimezone(timezone: string, now: Date): string {
  try {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone: timezone || 'UTC',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat('es-AR', {
      timeZone: 'UTC',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(now);
  }
}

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

function computeJitterDelayMs(baseDelaySeconds: number, jitterSeconds: number): number {
  const base = Math.max(0, baseDelaySeconds || 0);
  const jitter = Math.max(0, jitterSeconds || 0);
  return (base + (jitter > 0 ? Math.random() * jitter : 0)) * 1000;
}

const WEEKDAY_ITEMS = [
  { day: 1, labelEs: 'L', labelEn: 'Mon' },
  { day: 2, labelEs: 'M', labelEn: 'Tue' },
  { day: 3, labelEs: 'X', labelEn: 'Wed' },
  { day: 4, labelEs: 'J', labelEn: 'Thu' },
  { day: 5, labelEs: 'V', labelEn: 'Fri' },
  { day: 6, labelEs: 'S', labelEn: 'Sat' },
  { day: 0, labelEs: 'D', labelEn: 'Sun' },
];

export default function CampaignEditor({
  campaign,
  onUpdateCampaign,
  openCopilot,
  leads = [],
  onRefreshLeads,
  onBack,
  allCampaigns = [],
  onSelectCampaign,
}: CampaignEditorProps) {
  const { t, language } = useLanguage();
  const { user, currentWorkspace } = useAuth();
  const { showToast, confirm } = useFeedback();
  const isEs = language === 'es';
  const isReadOnly = ROLE_PERMISSIONS[normalizeRole(user?.role)].isReadOnly;

  const [activePhase, setActivePhase] = useState<'leads' | 'sequences' | 'schedule' | 'options'>(() =>
    leads.some((l) => l.campaignId === campaign.id) ? 'sequences' : 'leads'
  );
  const [activeStepIndex, setActiveStepIndex] = useState(0);
  const [activeVariantIndex, setActiveVariantIndex] = useState(0);
  const [previewSpintaxModal, setPreviewSpintaxModal] = useState(false);
  const [spintaxPreviews, setSpintaxPreviews] = useState<string[]>([]);

  useEffect(() => {
    if (!previewSpintaxModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewSpintaxModal(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewSpintaxModal]);

  const [isSending, setIsSending] = useState(false);
  const [dispatchResult, setDispatchResult] = useState<DispatchResultState | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isTestEmailModalOpen, setIsTestEmailModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [accounts, setAccounts] = useState<SenderAccount[]>([]);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [isActionDropdownOpen, setIsActionDropdownOpen] = useState(false);
  const [sequenceMode, setSequenceMode] = useState<'editor' | 'preview'>('editor');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewLeadIndex, setPreviewLeadIndex] = useState(0);
  const [previewRandomSeed, setPreviewRandomSeed] = useState(0);
  const [liveNowMs, setLiveNowMs] = useState<number | null>(null);

  const subjectInputRef = useRef<HTMLInputElement>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const cancelSendRef = useRef(false);
  const sleepResolveRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const initTimer = window.setTimeout(() => setLiveNowMs(Date.now()), 0);
    const interval = window.setInterval(() => setLiveNowMs(Date.now()), 30000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
    };
  }, []);

  const campaignRef = useRef(campaign);
  const onUpdateCampaignRef = useRef(onUpdateCampaign);
  const isReadOnlyRef = useRef(isReadOnly);

  useEffect(() => {
    campaignRef.current = campaign;
  }, [campaign]);

  useEffect(() => {
    onUpdateCampaignRef.current = onUpdateCampaign;
  }, [onUpdateCampaign]);

  useEffect(() => {
    isReadOnlyRef.current = isReadOnly;
  }, [isReadOnly]);

  useEffect(() => {
    let active = true;
    fetch(`/api/accounts?workspaceId=${encodeURIComponent(currentWorkspace.id)}`)
      .then(r => r.json())
      .then(data => {
        if (!active) return;
        if (Array.isArray(data)) {
          setAccounts(data);
          if (!isReadOnlyRef.current && data.length > 0) {
            const currentCampaign = campaignRef.current;
            const currentIds = currentCampaign.senderAccountIds || [];
            const validIds = currentIds.filter(id => data.some(a => a.id === id));
            if (validIds.length === 0) {
              const autoSelected = [data[0].id];
              const updated = { ...currentCampaign, senderAccountIds: autoSelected };
              onUpdateCampaignRef.current(updated);
              fetch(`/api/campaigns/${updated.id}?workspaceId=${encodeURIComponent(updated.workspaceId || currentWorkspace.id)}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...updated,
                  workspaceId: updated.workspaceId || currentWorkspace.id
                })
              }).catch(() => {});
            }
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [campaign.id, currentWorkspace.id]);

  const handleToggleAccount = (accountId: string) => {
    if (isReadOnly) return;
    const current = campaign.senderAccountIds || [];
    let updatedIds: string[];
    if (current.includes(accountId)) {
      if (current.length === 1) return;
      updatedIds = current.filter(id => id !== accountId);
    } else {
      updatedIds = [...current, accountId];
    }
    const updated = { ...campaign, senderAccountIds: updatedIds };
    onUpdateCampaign(updated);
    saveToServer(updated);
  };

  const safeStepIndex = Math.min(activeStepIndex, Math.max(0, campaign.steps.length - 1));
  const activeStep = campaign.steps[safeStepIndex];
  const safeVariantIndex = Math.min(
    activeVariantIndex,
    Math.max(0, (activeStep?.variants.length || 1) - 1)
  );
  const activeVariant = activeStep?.variants[safeVariantIndex];

  // Live Spam Check on Active Variant supporting English & Spanish
  const subjectSpam = activeVariant ? checkSpamWords(activeVariant.subject, language) : [];
  const bodySpam = activeVariant ? checkSpamWords(activeVariant.body, language) : [];
  const totalSpamWords = [...subjectSpam, ...bodySpam];

  const campaignLeads = leads.filter(l => l.campaignId === campaign.id);
  const allRelevantLeads = campaignLeads;
  const availableLeads = allRelevantLeads;

  // Extract detected unique variables from campaign leads' customVariables
  const detectedVariables = Array.from(
    new Set(
      allRelevantLeads.flatMap(l => Object.keys(l.customVariables || {}))
    )
  );
  const tableCustomColumns = filterNonCoreCustomColumns(detectedVariables);

  // If the user imported a sheet/CSV and selected specific columns, show ONLY those selected columns.
  const availableTags =
    detectedVariables.length > 0
      ? detectedVariables
      : ['firstName', 'lastName', 'companyName', 'email'];

  const [isResettingLeads, setIsResettingLeads] = useState(false);
  const handleResetLeads = async () => {
    if (isReadOnly) return;
    const confirmed = await confirm({
      title: isEs ? 'Reiniciar estado de leads' : 'Reset leads status',
      description: isEs
        ? '¿Deseas reiniciar todos los leads de esta campaña a estado "Pendiente"? Esto te permitirá volver a enviar la campaña o probarla.'
        : 'Reset all leads in this campaign to "Pending" status to re-test sending?',
      confirmLabel: isEs ? 'Reiniciar' : 'Reset',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'primary'
    });
    if (!confirmed) return;

    setIsResettingLeads(true);
    try {
      const res = await fetch(
        `/api/leads?campaignId=${encodeURIComponent(campaign.id)}&workspaceId=${encodeURIComponent(currentWorkspace.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reset_status', workspaceId: currentWorkspace.id })
        }
      );
      if (!res.ok) throw new Error('Failed to reset leads');
      if (onRefreshLeads) onRefreshLeads();
      showToast({
        title: isEs ? 'Leads reiniciados a Pendiente' : 'Leads reset to Pending',
        variant: 'success'
      });
    } catch (e) {
      console.error(e);
      showToast({
        title: isEs ? 'Error al reiniciar leads' : 'Failed to reset leads',
        variant: 'error'
      });
    } finally {
      setIsResettingLeads(false);
    }
  };

  const handleClearLeads = async () => {
    if (isReadOnly) return;
    const confirmed = await confirm({
      title: isEs ? 'Vaciar leads de la campaña' : 'Clear campaign leads',
      description: isEs
        ? '¿Deseas vaciar todos los leads de esta campaña?'
        : 'Clear all leads in this campaign?',
      confirmLabel: isEs ? 'Vaciar' : 'Clear',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'danger'
    });
    if (!confirmed) return;

    try {
      const res = await fetch(
        `/api/leads?campaignId=${encodeURIComponent(campaign.id)}&workspaceId=${encodeURIComponent(currentWorkspace.id)}`,
        {
          method: 'DELETE'
        }
      );
      if (!res.ok) throw new Error('Failed to clear leads');
      if (onRefreshLeads) onRefreshLeads();
      showToast({
        title: isEs ? 'Lista de leads vaciada' : 'Campaign leads cleared',
        variant: 'success'
      });
    } catch {
      showToast({
        title: isEs ? 'Error al vaciar leads' : 'Failed to clear leads',
        variant: 'error'
      });
    }
  };

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const saveToServer = async (updated: Campaign) => {
    if (isReadOnly) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setSaveStatus('saving');
    try {
      const wsId = updated.workspaceId || currentWorkspace.id;
      const res = await fetch(`/api/campaigns/${updated.id}?workspaceId=${encodeURIComponent(wsId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...updated,
          workspaceId: wsId
        })
      });
      if (res.ok) {
        setSaveStatus('saved');
      } else {
        setSaveStatus('error');
        showToast({
          title: isEs ? 'Error al guardar cambios' : 'Failed to save changes',
          variant: 'error'
        });
      }
    } catch (err) {
      console.error('Failed to auto-save campaign:', err);
      setSaveStatus('error');
      showToast({
        title: isEs ? 'Error de red al guardar' : 'Network error while saving',
        variant: 'error'
      });
    }
  };

  const scheduleSaveToServer = (updated: Campaign) => {
    if (isReadOnly) return;
    setSaveStatus('saving');
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(() => {
      void saveToServer(updated);
    }, 500);
  };

  const handleUpdateActiveVariant = (updates: Partial<StepVariant>) => {
    if (isReadOnly) return;
    if (!activeStep || !activeVariant) return;

    const newSteps = campaign.steps.map((step, sIdx) => {
      if (sIdx !== safeStepIndex) return step;
      return {
        ...step,
        variants: step.variants.map((variant, vIdx) =>
          vIdx === safeVariantIndex ? { ...variant, ...updates } : variant
        )
      };
    });

    const updated = { ...campaign, steps: newSteps };
    onUpdateCampaign(updated);
    scheduleSaveToServer(updated);
  };

  const handleUpdateWaitDays = (days: number) => {
    if (isReadOnly) return;
    if (!activeStep) return;
    const newSteps = campaign.steps.map((step, sIdx) =>
      sIdx === activeStepIndex ? { ...step, waitDays: days } : step
    );
    const updated = { ...campaign, steps: newSteps };
    onUpdateCampaign(updated);
    saveToServer(updated);
  };

  const handleAddStep = () => {
    if (isReadOnly) return;
    const nextStepNum = campaign.steps.length + 1;
    const newStep: SequenceStep = {
      id: uuidv4(),
      stepNumber: nextStepNum,
      waitDays: 3,
      variants: [
        {
          id: uuidv4(),
          name: isEs ? 'Variante A' : 'Variant A',
          subject: isEs ? 'Re: Consulta breve sobre {{companyName}}' : 'Re: Quick question regarding {{companyName}}',
          body: isEs
            ? 'Hola {{firstName}},\n\nTe escribo brevemente por si no viste mi correo anterior. ¿Tendrías 5 minutos para hablar esta semana?\n\nUn saludo,\nAlex'
            : 'Hi {{firstName}},\n\nJust checking in on my previous email. Let me know if you would be open to a quick call.\n\nBest,\nAlex'
        }
      ]
    };
    const updated = { ...campaign, steps: [...campaign.steps, newStep] };
    onUpdateCampaign(updated);
    saveToServer(updated);
    setActiveStepIndex(campaign.steps.length);
    setActiveVariantIndex(0);
  };

  const handleAddVariantToStep = () => {
    if (isReadOnly) return;
    if (!activeStep) return;
    const alphabet = ['A', 'B', 'C', 'D', 'E'];
    const nextLetter = alphabet[activeStep.variants.length] || `V${activeStep.variants.length + 1}`;
    const newVariant: StepVariant = {
      id: uuidv4(),
      name: `${isEs ? 'Variante' : 'Variant'} ${nextLetter}`,
      subject: activeVariant?.subject || 'Quick question',
      body: activeVariant?.body || 'Hi {{firstName}}...'
    };

    const newSteps = campaign.steps.map((step, sIdx) =>
      sIdx === activeStepIndex
        ? { ...step, variants: [...step.variants, newVariant] }
        : step
    );
    const updated = { ...campaign, steps: newSteps };
    onUpdateCampaign(updated);
    saveToServer(updated);
    setActiveVariantIndex(newSteps[activeStepIndex].variants.length - 1);
  };

  const handleDeleteVariant = async (variantIndex: number) => {
    if (isReadOnly) return;
    if (!activeStep || activeStep.variants.length <= 1) return;
    const confirmed = await confirm({
      title: isEs ? 'Eliminar variante' : 'Delete variant',
      description: isEs
        ? '¿Estás seguro de eliminar esta variante de prueba A/B?'
        : 'Are you sure you want to delete this test variant?',
      confirmLabel: isEs ? 'Eliminar' : 'Delete',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'danger'
    });
    if (!confirmed) return;

    const newSteps = campaign.steps.map((step, sIdx) =>
      sIdx === activeStepIndex
        ? { ...step, variants: step.variants.filter((_, idx) => idx !== variantIndex) }
        : step
    );
    const updated = { ...campaign, steps: newSteps };
    onUpdateCampaign(updated);
    saveToServer(updated);
    setActiveVariantIndex(Math.max(0, variantIndex - 1));
    showToast({
      title: isEs ? 'Variante eliminada' : 'Variant deleted',
      variant: 'success'
    });
  };

  const handleDeleteStep = async (index: number) => {
    if (isReadOnly) return;
    if (campaign.steps.length <= 1) return;
    const targetStep = campaign.steps[index];
    const confirmed = await confirm({
      title: isEs ? `Eliminar Paso ${targetStep?.stepNumber ?? index + 1}` : `Delete Step ${targetStep?.stepNumber ?? index + 1}`,
      description: isEs
        ? 'Se eliminará este paso y todas sus variantes A/Z. Los pasos siguientes se renumerarán automáticamente.'
        : 'This will remove the step and all its A/Z variants. Following steps will be renumbered automatically.',
      confirmLabel: isEs ? 'Eliminar paso' : 'Delete step',
      cancelLabel: isEs ? 'Cancelar' : 'Cancel',
      variant: 'danger',
      initialFocus: 'cancel',
    });
    if (!confirmed) return;

    const newSteps = campaign.steps
      .filter((_, i) => i !== index)
      .map((s, i) => ({ ...s, stepNumber: i + 1 }));
    const updated = { ...campaign, steps: newSteps };
    onUpdateCampaign(updated);
    saveToServer(updated);
    setActiveStepIndex(Math.max(0, index - 1));
    setActiveVariantIndex(0);
  };

  const handleUpdateVariantWeight = (variantIndex: number, weight: number) => {
    if (isReadOnly || !activeStep) return;
    const clamped = Math.max(1, Math.min(100, Math.round(weight) || 1));
    const newSteps = campaign.steps.map((step, sIdx) =>
      sIdx === activeStepIndex
        ? {
            ...step,
            variants: step.variants.map((v, vIdx) =>
              vIdx === variantIndex ? { ...v, distributionWeight: clamped } : v
            ),
          }
        : step
    );
    const updated = { ...campaign, steps: newSteps };
    onUpdateCampaign(updated);
    scheduleSaveToServer(updated);
  };

  const handleEqualizeVariantWeights = () => {
    if (isReadOnly || !activeStep || activeStep.variants.length <= 1) return;
    const equalWeight = Math.max(1, Math.round(100 / activeStep.variants.length));
    const newSteps = campaign.steps.map((step, sIdx) =>
      sIdx === activeStepIndex
        ? {
            ...step,
            variants: step.variants.map((v) => ({ ...v, distributionWeight: equalWeight })),
          }
        : step
    );
    const updated = { ...campaign, steps: newSteps };
    onUpdateCampaign(updated);
    saveToServer(updated);
  };

  const handleQuickCleanSpam = () => {
    if (isReadOnly) return;
    if (!activeVariant) return;
    const cleanSub = applySpamFixes(activeVariant.subject, language);
    const cleanBody = applySpamFixes(activeVariant.body, language);
    handleUpdateActiveVariant({ subject: cleanSub, body: cleanBody });
    showToast({
      title: isEs ? 'Texto limpio de disparadores de spam' : 'Spam triggers cleaned',
      variant: 'success'
    });
  };

  const handleAddSpintaxToBody = () => {
    if (isReadOnly) return;
    if (!activeVariant) return;
    const spintaxBody = generateSpintax(activeVariant.body, language);
    handleUpdateActiveVariant({ body: spintaxBody });
    showToast({
      title: isEs ? 'Spintax automático aplicado' : 'Auto Spintax applied',
      variant: 'success'
    });
  };

  const handlePreviewSpintax = () => {
    if (!activeVariant) return;
    const body = activeVariant.body || '';
    const samples = resolveVariations(body, 3);
    setSpintaxPreviews(samples);
    setPreviewSpintaxModal(true);
  };

  const confirmMarketReview = async (mode: 'activate' | 'send' = 'send'): Promise<string[] | null> => {
    const { eligibleLeads, countryCodes, confirmOptions } = buildMarketReviewConfirmOptions(
      campaign,
      leads,
      isEs,
      mode
    );
    if (eligibleLeads.length === 0) return [];
    const confirmed = await confirm(confirmOptions);
    return confirmed ? countryCodes : null;
  };

  const toggleCampaignStatus = async () => {
    if (isReadOnly) return;
    const nextStatus: Campaign['status'] = campaign.status === 'active' ? 'paused' : 'active';
    let updated: Campaign = { ...campaign, status: nextStatus };

    if (nextStatus === 'active') {
      const ackCountries = await confirmMarketReview('activate');
      if (ackCountries === null) return;
      if (ackCountries.length > 0) {
        updated = {
          ...updated,
          options: applyMarketReviewAckToOptions(updated, ackCountries, user?.email)
        };
      }
    }

    onUpdateCampaign(updated);
    await saveToServer(updated);
    showToast({
      title:
        nextStatus === 'active'
          ? isEs
            ? 'Campaña activada'
            : 'Campaign activated'
          : isEs
            ? 'Campaña pausada'
            : 'Campaign paused',
      variant: 'success'
    });
    if (nextStatus === 'active') {
      await handleRunCampaign(false, true, true);
    }
  };

  const [sendProgress, setSendProgress] = useState<{ sent: number; total: number } | null>(null);

  const sleepCancelable = (ms: number): Promise<void> => {
    if (ms <= 0 || cancelSendRef.current) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => {
        sleepResolveRef.current = null;
        resolve();
      };
      const timer = window.setTimeout(finish, ms);
      sleepResolveRef.current = () => {
        window.clearTimeout(timer);
        finish();
      };
    });
  };

  const handleCancelRun = () => {
    cancelSendRef.current = true;
    sleepResolveRef.current?.();
  };

  const handleRunCampaign = async (
    simulationOnly: boolean = false,
    respectSchedule: boolean = false,
    marketReviewConfirmed: boolean = false
  ) => {
    if (isReadOnly) return;
    if (!simulationOnly && !respectSchedule && !isWithinCampaignSchedule(campaign.schedule)) {
      const tz = campaign.schedule?.timezone || 'America/Buenos_Aires';
      const nowLabel = formatNowInTimezone(tz, new Date());
      const outConfirmed = await confirm({
        title: isEs ? 'Enviar fuera de la ventana horaria' : 'Send outside scheduled window',
        description: isEs
          ? `La hora actual en ${tz} es ${nowLabel}, fuera de la franja configurada (${campaign.schedule?.timing?.from || '09:00'} - ${campaign.schedule?.timing?.to || '17:00'}). ¿Confirmás despachar igual ahora?`
          : `Current time in ${tz} is ${nowLabel}, outside your configured window (${campaign.schedule?.timing?.from || '09:00'} - ${campaign.schedule?.timing?.to || '17:00'}). Dispatch immediately anyway?`,
        confirmLabel: isEs ? 'Enviar fuera de ventana' : 'Send outside window',
        cancelLabel: isEs ? 'Cancelar' : 'Cancel',
        variant: 'danger',
        initialFocus: 'cancel',
      });
      if (!outConfirmed) return;
    }

    if (!simulationOnly && !marketReviewConfirmed) {
      const ackCountries = await confirmMarketReview('send');
      if (ackCountries === null) return;
    }

    cancelSendRef.current = false;
    setIsSending(true);
    setDispatchResult(null);
    const pendingTotal = campaignLeads.filter(l => l.status === 'pending' || l.status === 'sent' || l.status === 'opened').length;
    setSendProgress({ sent: 0, total: pendingTotal });

    try {
      const batchSize = simulationOnly ? 50 : 5;
      let cumulativeSent = 0;
      let cumulativeProcessed = 0;
      let cumulativeSuppressed = 0;
      let cumulativeSkipped = 0;
      const allLogs: DispatchLogItem[] = [];
      let safetyIterations = 0;

      while (safetyIterations < 200) {
        if (cancelSendRef.current) break;
        safetyIterations++;
        const res = await fetch(
          `/api/campaigns/${campaign.id}/send?workspaceId=${encodeURIComponent(currentWorkspace.id)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(user?.email ? { 'x-user-email': user.email } : {})
            },
            body: JSON.stringify({
              simulationOnly,
              batchSize,
              respectSchedule,
              workspaceId: currentWorkspace.id,
              marketReviewAcknowledged: !simulationOnly
            })
          }
        );
        const data = await res.json();

        if (!res.ok || data.error) {
          const errMsg = data.error || (isEs ? 'Error enviando lote de campaña' : 'Batch send error');
          setDispatchResult({ error: errMsg });
          showToast({
            title: isEs ? 'Error en envío' : 'Dispatch error',
            description: errMsg,
            variant: 'error'
          });
          break;
        }

        if (data.outsideScheduleWindow) {
          const notice = isEs
            ? `Campaña activada en espera: se enviará automáticamente en tu franja programada (${data.scheduledWindow}). El cron diario del servidor corre a las 13:00 UTC.`
            : `Campaign armed: emails will dispatch automatically within your scheduled window (${data.scheduledWindow}). Server cron runs daily at 13:00 UTC.`;
          setDispatchResult({ scheduledNotice: notice });
          showToast({
            title: isEs ? 'Campaña programada en espera' : 'Campaign scheduled',
            description: data.scheduledWindow,
            variant: 'info'
          });
          break;
        }

        cumulativeSent += data.sentCount || 0;
        cumulativeProcessed += data.processed || 0;
        cumulativeSuppressed += data.suppressedCount || 0;
        cumulativeSkipped += data.skippedCount || 0;
        if (Array.isArray(data.logs)) {
          allLogs.push(...data.logs);
        }

        const totalTarget = Math.max(pendingTotal, cumulativeSent + (data.remainingPending || 0));
        setSendProgress({ sent: cumulativeSent, total: totalTarget });

        if (data.dailyLimitReached) {
          const sentTodayVal = data.campaignSentToday ?? cumulativeSent;
          const limitVal = data.campaignDailyLimit ?? campaign.schedule?.dailyLimit ?? 50;
          const limitMsg = isEs
            ? `Límite diario de la secuencia alcanzado (${sentTodayVal}/${limitVal}). Los envíos pendientes continuarán en la próxima jornada.`
            : `Sequence daily limit reached (${sentTodayVal}/${limitVal}). Remaining leads will continue on the next cycle.`;
          setDispatchResult({
            campaignId: campaign.id,
            totalPending: pendingTotal,
            processed: cumulativeProcessed,
            sentCount: cumulativeSent,
            suppressedCount: cumulativeSuppressed,
            skippedCount: cumulativeSkipped,
            dailyLimitNotice: limitMsg,
            logs: allLogs,
          });
          showToast({
            title: isEs ? 'Límite diario alcanzado' : 'Daily limit reached',
            description: `${sentTodayVal}/${limitVal}`,
            variant: 'info',
          });
          break;
        }

        if (!data.remainingPending || data.remainingPending <= 0 || data.sentCount === 0 || cancelSendRef.current) {
          const firstErrorLog = allLogs.find(l => l.status === 'error');
          const suppressedTotal =
            cumulativeSuppressed || allLogs.filter(l => l.status === 'suppressed').length;

          if (cumulativeSent === 0 && firstErrorLog?.error) {
            setDispatchResult({
              error: `Fallo SMTP: ${firstErrorLog.error}`,
              suppressedCount: suppressedTotal,
              skippedCount: cumulativeSkipped,
            });
            showToast({
              title: isEs ? 'Fallo SMTP' : 'SMTP failure',
              description: firstErrorLog.error,
              variant: 'error'
            });
          } else if (cumulativeSent === 0 && suppressedTotal > 0) {
            const suppressedNotice = isEs
              ? `${suppressedTotal} destinatario(s) excluido(s) por lista de exclusión. No se realizaron envíos.`
              : `${suppressedTotal} recipient(s) skipped by suppression list. No emails were sent.`;
            setDispatchResult({
              campaignId: campaign.id,
              totalPending: pendingTotal,
              processed: cumulativeProcessed,
              sentCount: 0,
              suppressedCount: suppressedTotal,
              skippedCount: cumulativeSkipped,
              suppressedNotice,
              logs: allLogs
            });
            showToast({
              title: isEs ? 'Envíos omitidos por supresión' : 'Skipped due to suppression',
              description: suppressedNotice,
              variant: 'info'
            });
          } else {
            const suppressedNotice =
              suppressedTotal > 0
                ? isEs
                  ? `${suppressedTotal} destinatario(s) omitido(s) por lista de exclusión.`
                  : `${suppressedTotal} recipient(s) skipped by suppression list.`
                : undefined;
            setDispatchResult({
              campaignId: campaign.id,
              totalPending: pendingTotal,
              processed: cumulativeProcessed,
              sentCount: cumulativeSent,
              suppressedCount: suppressedTotal,
              skippedCount: cumulativeSkipped,
              suppressedNotice,
              logs: allLogs
            });
            showToast({
              title: cancelSendRef.current
                ? isEs
                  ? 'Envío detenido'
                  : 'Dispatch stopped'
                : simulationOnly
                  ? isEs
                    ? 'Simulación completada'
                    : 'Simulation complete'
                  : isEs
                    ? 'Envío completado'
                    : 'Dispatch complete',
              description: isEs
                ? `${cumulativeSent} correos procesados${cumulativeSkipped > 0 ? ` · ${cumulativeSkipped} omitidos por dominio` : ''}`
                : `${cumulativeSent} emails processed${cumulativeSkipped > 0 ? ` · ${cumulativeSkipped} domain-skipped` : ''}`,
              variant: 'success'
            });
          }
          break;
        }

        if (!simulationOnly) {
          const baseDelay = Number(campaign.schedule?.batchDelaySeconds) || 0;
          const jitter = Number(campaign.schedule?.jitterSeconds) || 0;
          const waitMs = computeJitterDelayMs(baseDelay, jitter);
          if (waitMs > 0) {
            await sleepCancelable(waitMs);
          }
        }
      }

      const refreshed = await fetch(
        `/api/campaigns/${campaign.id}?workspaceId=${encodeURIComponent(currentWorkspace.id)}`
      ).then(r => r.json());
      if (refreshed && refreshed.id) {
        onUpdateCampaign(refreshed);
      }
      if (onRefreshLeads) onRefreshLeads();
    } catch (err: unknown) {
      console.error(err);
      const errMsg =
        err instanceof Error
          ? err.message
          : isEs
            ? 'Error de red durante el envío'
            : 'Network error during dispatch';
      setDispatchResult({ error: errMsg });
      showToast({
        title: isEs ? 'Error de envío' : 'Dispatch error',
        description: errMsg,
        variant: 'error'
      });
    } finally {
      cancelSendRef.current = false;
      sleepResolveRef.current = null;
      setIsSending(false);
      setSendProgress(null);
    }
  };

  const insertVariable = (variable: string, field: 'subject' | 'body') => {
    if (isReadOnly || !activeVariant) return;
    const tag = `{{${variable}}}`;
    const el = field === 'subject' ? subjectInputRef.current : bodyTextareaRef.current;
    const currentText = field === 'subject' ? (activeVariant.subject || '') : (activeVariant.body || '');

    const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : currentText.length;
    const end = el && typeof el.selectionEnd === 'number' ? el.selectionEnd : currentText.length;
    const nextText = `${currentText.slice(0, start)}${tag}${currentText.slice(end)}`;
    const nextCursor = start + tag.length;

    handleUpdateActiveVariant(field === 'subject' ? { subject: nextText } : { body: nextText });

    if (el) {
      window.requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      });
    }
  };

  const scheduleDays =
    Array.isArray(campaign.schedule.days) && campaign.schedule.days.length > 0
      ? campaign.schedule.days
      : [1, 2, 3, 4, 5];
  const liveNowDate = liveNowMs ? new Date(liveNowMs) : new Date(0);
  const inWindowNow = liveNowMs
    ? isWithinCampaignSchedule(campaign.schedule, liveNowDate)
    : true;
  const tzNowText = liveNowMs
    ? formatNowInTimezone(campaign.schedule.timezone, liveNowDate)
    : '—';
  const crossesMidnight =
    (campaign.schedule.timing.from || '09:00') > (campaign.schedule.timing.to || '17:00');
  const hasCustomTz = !TIMEZONE_OPTIONS.some(
    (tz) => tz.value === campaign.schedule.timezone
  );
  const selectedActiveCapacity = accounts
    .filter(
      (a) =>
        (campaign.senderAccountIds || []).includes(a.id) &&
        a.status !== 'paused' &&
        a.status !== 'error'
    )
    .reduce((sum, a) => sum + (a.dailyLimit || 0), 0);

  void openCopilot;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#F5F8F6] text-[#14213D]">
      {/* Single Unified Top Header (h-14) */}
      <div className="h-14 px-5 border-b border-[#D6E2DC] flex items-center justify-between bg-white shrink-0 gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {onBack && (
            <>
              <button
                type="button"
                onClick={onBack}
                className="flex items-center gap-1.5 text-[#475D54] hover:text-[#14213D] px-2 py-1 rounded-lg text-xs font-semibold hover:bg-[#ECF2EF] transition cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('nav.campaigns')}</span>
              </button>
              <div className="h-4 w-px bg-[#D6E2DC] shrink-0" />
            </>
          )}

          {allCampaigns.length > 1 && onSelectCampaign && (
            <select
              value={campaign.id}
              onChange={(e) => {
                const found = allCampaigns.find((c) => c.id === e.target.value);
                if (found) onSelectCampaign(found);
              }}
              aria-label={isEs ? 'Cambiar secuencia' : 'Switch sequence'}
              className="hidden md:block bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-2 py-1 text-xs text-[#14213D] font-medium focus:outline-none max-w-[160px] cursor-pointer shrink-0"
            >
              {allCampaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <input
            type="text"
            disabled={isReadOnly}
            value={campaign.name}
            onChange={(e) => {
              if (isReadOnly) return;
              const updated = { ...campaign, name: e.target.value };
              onUpdateCampaign(updated);
              scheduleSaveToServer(updated);
            }}
            className="text-sm sm:text-base font-bold text-[#14213D] bg-transparent border-b border-transparent hover:border-[#D6E2DC] focus:border-[#0D9E59] focus:outline-none px-1 py-0.5 transition disabled:cursor-not-allowed min-w-0 flex-1 max-w-[260px]"
          />

          <Badge
            variant={
              campaign.status === 'active'
                ? 'success'
                : campaign.status === 'paused'
                  ? 'warning'
                  : campaign.status === 'completed'
                    ? 'dark'
                    : 'neutral'
            }
            dotClassName={
              campaign.status === 'active'
                ? 'bg-[#0D9E59]'
                : campaign.status === 'paused'
                  ? 'bg-amber-600'
                  : 'bg-[#6E8279]'
            }
            className="shrink-0"
          >
            {campaign.status === 'active'
              ? t('common.active')
              : campaign.status === 'paused'
                ? t('common.paused')
                : campaign.status === 'completed'
                  ? t('common.completed')
                  : t('common.draft')}
          </Badge>

          {!isReadOnly && (
            <div className="hidden lg:flex items-center gap-1.5 text-[11px] font-medium shrink-0">
              {saveStatus === 'saved' && (
                <span className="text-[#475D54]">{isEs ? 'Guardado' : 'Saved'}</span>
              )}
              {saveStatus === 'saving' && (
                <span className="text-amber-800 flex items-center gap-1">
                  <RefreshCw className="w-3 h-3 animate-spin" />
                  {isEs ? 'Guardando...' : 'Saving...'}
                </span>
              )}
              {saveStatus === 'error' && (
                <span className="text-rose-700">{isEs ? 'Error al guardar' : 'Save error'}</span>
              )}
            </div>
          )}
        </div>

        {/* Global Action Controls: Schedule Toggle + Split-Button + New Sequence */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isReadOnly}
            onClick={toggleCampaignStatus}
            title={
              isReadOnly
                ? isEs
                  ? 'Modo Solo Lectura'
                  : 'Read-Only Mode'
                : campaign.status === 'active'
                  ? isEs
                    ? 'Pausar campaña programada'
                    : 'Pause scheduled campaign'
                  : isEs
                    ? `Activar campaña según horario (${campaign.schedule?.timing?.from || '09:00'} - ${campaign.schedule?.timing?.to || '17:00'})`
                    : 'Activate campaign on schedule'
            }
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition ${
              isReadOnly
                ? 'opacity-50 cursor-not-allowed bg-[#ECF2EF] border-[#D6E2DC] text-[#475D54]'
                : campaign.status === 'active'
                  ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100 cursor-pointer'
                  : 'bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 border-[#B3E2CA] text-[#143326] cursor-pointer'
            }`}
          >
            {campaign.status === 'active' ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>{isEs ? 'Pausar' : 'Pause'}</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>
                  {isEs
                    ? `Activar (${campaign.schedule?.timing?.from || '09:00'})`
                    : 'Activate'}
                </span>
              </>
            )}
          </button>

          {/* Unified Split-Button: Send Now + Dropdown */}
          <div className="relative inline-flex rounded-lg">
            <button
              type="button"
              onClick={() => handleRunCampaign(false, false)}
              disabled={isReadOnly || isSending}
              className="flex items-center gap-1.5 bg-[#0D9E59] hover:bg-[#0A844A] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold px-3 py-1.5 rounded-l-lg transition cursor-pointer border-r border-white/20"
              title={
                isReadOnly
                  ? isEs
                    ? 'Modo Solo Lectura'
                    : 'Read-Only Mode'
                  : isEs
                    ? 'Envía los correos pendientes ahora'
                    : 'Send pending emails immediately'
              }
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {isSending
                  ? isEs
                    ? 'Enviando...'
                    : 'Sending...'
                  : isEs
                    ? 'Enviar Ahora'
                    : 'Send Now'}
              </span>
            </button>
            <button
              type="button"
              disabled={isReadOnly || isSending}
              onClick={() => !isReadOnly && setIsActionDropdownOpen(!isActionDropdownOpen)}
              className="bg-[#0D9E59] hover:bg-[#0A844A] disabled:opacity-45 disabled:cursor-not-allowed text-white px-2 py-1.5 rounded-r-lg transition cursor-pointer flex items-center justify-center"
              title={isEs ? 'Más opciones de envío' : 'More sending options'}
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {isActionDropdownOpen && !isReadOnly && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setIsActionDropdownOpen(false)}
                />
                <div className="absolute right-0 top-full mt-1.5 w-60 bg-white border border-[#D6E2DC] rounded-xl shadow-md p-1.5 z-30 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionDropdownOpen(false);
                      if (!isReadOnly) setIsTestEmailModalOpen(true);
                    }}
                    className="w-full text-left flex items-center gap-2 px-3 py-2 text-xs text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] rounded-lg transition cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#14213D]" />
                    <span>{isEs ? 'Prueba Real a mi casilla' : 'Test Email to My Mailbox'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionDropdownOpen(false);
                      handleRunCampaign(true);
                    }}
                    className="w-full text-left flex items-center gap-2 px-3 py-2 text-xs text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] rounded-lg transition cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#475D54]" />
                    <span>{t('campaignWizard.runColdRun')}</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 4-Phase Wizard Navigation Bar */}
      <div className="bg-white border-b border-[#D6E2DC] px-8 flex items-center justify-center gap-2 py-2 shrink-0">
        {(
          [
            { id: 'leads', label: t('campaignWizard.wizardPhase1'), icon: Users },
            { id: 'sequences', label: t('campaignWizard.wizardPhase2'), icon: Layers },
            { id: 'schedule', label: t('campaignWizard.wizardPhase3'), icon: Clock },
            { id: 'options', label: t('campaignWizard.wizardPhase4'), icon: Settings },
          ] as const
        ).map((phase, idx) => {
          const Icon = phase.icon;
          const active = activePhase === phase.id;
          return (
            <React.Fragment key={phase.id}>
              {idx > 0 && <div className="w-6 h-px bg-[#D6E2DC]" />}
              <button
                type="button"
                onClick={() => setActivePhase(phase.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-[#14213D] text-white'
                    : 'text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-[#475D54]'}`} />
                <span>{phase.label}</span>
              </button>
            </React.Fragment>
          );
        })}
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-6 lg:p-8 max-w-7xl mx-auto w-full">
        {/* PHASE 1: LEADS */}
        {activePhase === 'leads' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#D6E2DC] pb-4">
              <div>
                <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#14213D]" />
                  {t('campaignWizard.wizardPhase1')}
                </h3>
                <p className="text-xs text-[#475D54] mt-0.5">{t('campaignWizard.leadsPhaseDesc')}</p>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => !isReadOnly && setIsImportModalOpen(true)}
                  className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold px-3.5 py-1.5 rounded-lg transition cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{isEs ? 'Importar (Google Sheets / CSV)' : 'Import (Google Sheets / CSV)'}</span>
                </button>

                {campaignLeads.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleResetLeads}
                      disabled={isReadOnly || isResettingLeads}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-[#ECF2EF] text-[#14213D] border border-[#D6E2DC] shadow-sm transition text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      title={
                        isEs
                          ? 'Reiniciar estado de leads a pendiente para reenviar o probar'
                          : 'Reset leads status to pending'
                      }
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isResettingLeads ? 'animate-spin' : ''}`} />
                      <span>{isEs ? 'Reiniciar a Pendiente' : 'Reset to Pending'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={handleClearLeads}
                      className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-[#475D54] hover:text-rose-700 border border-[#D6E2DC] hover:border-rose-200 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      title={isEs ? 'Vaciar leads' : 'Clear leads'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}

                <div className="text-xs text-[#475D54] font-mono tabular-nums pl-2 border-l border-[#D6E2DC]">
                  {campaignLeads.length} leads
                </div>
              </div>
            </div>

            {/* Campaign Leads Status Banner */}
            {campaignLeads.length > 0 && (
              <div className="flex items-center justify-between p-3.5 bg-white border border-[#D6E2DC] shadow-sm rounded-xl text-xs">
                <div className="flex items-center gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[#0D9E59]" />
                    <span className="text-[#475D54]">{isEs ? 'Enviados:' : 'Sent:'}</span>
                    <span className="font-bold text-[#14213D] font-mono tabular-nums">
                      {
                        campaignLeads.filter((l) =>
                          ['sent', 'opened', 'replied', 'completed'].includes(l.status)
                        ).length
                      }
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    <span className="text-[#475D54]">{isEs ? 'Pendientes:' : 'Pending:'}</span>
                    <span className="font-bold text-[#14213D] font-mono tabular-nums">
                      {campaignLeads.filter((l) => l.status === 'pending').length}
                    </span>
                  </div>
                </div>

                {campaignLeads.filter((l) => l.status === 'pending').length === 0 &&
                  campaignLeads.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-[#14213D] font-medium bg-[#E6F6EE] border border-[#B3E2CA] px-3 py-1 rounded-lg">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#14213D]" />
                      <span>
                        {isEs
                          ? 'Todos los correos fueron despachados'
                          : 'All emails dispatched'}
                      </span>
                    </span>
                  )}
              </div>
            )}

            {/* Leads Table Preview with Full Horizontal Scroll and Dynamic Sheet Columns */}
            <div className="bg-white border border-[#D6E2DC] rounded-xl overflow-hidden">
              <div className="overflow-x-auto w-full max-w-full">
                <table className="w-full text-left text-xs whitespace-nowrap min-w-max">
                  <thead className="bg-[#ECF2EF] text-[#475D54] uppercase tracking-wider text-[10px] border-b border-[#D6E2DC]">
                    <tr>
                      <th className="py-3 px-4 font-bold text-[#14213D] w-12 sm:sticky left-0 z-20 bg-[#ECF2EF]">
                        #
                      </th>
                      <th className="py-3 px-4 font-bold text-[#14213D] w-36 min-w-[144px] sm:sticky left-12 z-20 bg-[#ECF2EF]">
                        {isEs ? 'Nombre' : 'Name'}
                      </th>
                      <th className="py-3 px-4 font-bold text-[#14213D] min-w-[175px] max-w-[215px] sm:sticky left-[192px] z-20 bg-[#ECF2EF] border-r border-[#D6E2DC] shadow-[2px_0_6px_rgba(20,33,61,0.06)]">
                        Email
                      </th>
                      <th className="py-3 px-4 font-bold text-[#14213D]">{isEs ? 'Estado' : 'Status'}</th>
                      <th className="py-3 px-4 font-bold text-[#14213D]">{isEs ? 'País' : 'Country'}</th>
                      <th className="py-3 px-4 font-bold text-[#14213D]">{isEs ? 'Origen' : 'Origin'}</th>
                      <th className="py-3 px-4 font-bold text-[#14213D]">{isEs ? 'Empresa' : 'Company'}</th>
                      {tableCustomColumns.map((col) => (
                        <th
                          key={col}
                          className="py-3 px-4 text-[#14213D] bg-[#E6F6EE]/45 border-l border-[#D6E2DC] font-mono font-bold"
                        >
                          &#123;&#123;{col}&#125;&#125;
                        </th>
                      ))}
                      <th className="py-3 px-4 font-bold text-[#14213D] text-right">
                        {t('common.edit')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D6E2DC] text-[#14213D]">
                    {campaignLeads.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8 + tableCustomColumns.length}
                          className="py-8 text-center text-[#475D54]"
                        >
                          {isEs
                            ? 'No hay destinatarios cargados en esta campaña.'
                            : 'No leads loaded in this campaign.'}
                        </td>
                      </tr>
                    ) : (
                      campaignLeads.map((l, i) => {
                        const statusLabelMap: Record<
                          LeadStatus,
                          {
                            text: string;
                            cls: string;
                            Icon: React.ComponentType<{ className?: string }>;
                          }
                        > = {
                          pending: {
                            text: isEs ? 'Pendiente' : 'Pending',
                            cls: 'bg-amber-50 text-amber-800 border-amber-200',
                            Icon: Clock,
                          },
                          sent: {
                            text: isEs ? 'Enviado' : 'Sent',
                            cls: 'bg-[#E6F6EE] text-[#14213D] border-[#B3E2CA]',
                            Icon: CheckCircle2,
                          },
                          opened: {
                            text: isEs ? 'Abierto' : 'Opened',
                            cls: 'bg-sky-50 text-sky-800 border-sky-200',
                            Icon: Eye,
                          },
                          replied: {
                            text: isEs ? 'Respondido' : 'Replied',
                            cls: 'bg-[#14213D] text-white border-[#14213D]',
                            Icon: MessageSquare,
                          },
                          bounced: {
                            text: isEs ? 'Rebotado' : 'Bounced',
                            cls: 'bg-rose-50 text-rose-700 border-rose-200',
                            Icon: AlertTriangle,
                          },
                          unsubscribed: {
                            text: isEs ? 'Baja' : 'Unsubscribed',
                            cls: 'bg-[#ECF2EF] text-[#475D54] border-[#D6E2DC]',
                            Icon: Ban,
                          },
                          completed: {
                            text: isEs ? 'Completo' : 'Completed',
                            cls: 'bg-[#14213D] text-white border-[#14213D]',
                            Icon: Flag,
                          },
                        };
                        const st = statusLabelMap[l.status] || statusLabelMap.pending;
                        const StatusIcon = st.Icon;

                        return (
                          <tr key={l.id} className="group hover:bg-[#ECF2EF] transition">
                            <td className="py-2.5 px-4 text-[#475D54] font-mono tabular-nums text-[10px] w-12 sm:sticky left-0 z-10 bg-white group-hover:bg-[#ECF2EF] transition">
                              {i + 1}
                            </td>
                            <td className="py-2.5 px-4 text-[#14213D] w-36 min-w-[144px] max-w-[144px] truncate sm:sticky left-12 z-10 bg-white group-hover:bg-[#ECF2EF] transition">
                              {[l.firstName, l.lastName].filter(Boolean).join(' ') || '-'}
                            </td>
                            <td
                              title={l.email}
                              className="py-2.5 px-4 font-mono text-[#14213D] font-medium min-w-[175px] max-w-[215px] truncate sm:sticky left-[192px] z-10 bg-white group-hover:bg-[#ECF2EF] border-r border-[#D6E2DC] shadow-[2px_0_6px_rgba(20,33,61,0.06)] transition"
                            >
                              {l.email}
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-0.5 rounded-lg border ${st.cls}`}
                              >
                                <StatusIcon className="w-3 h-3 shrink-0" />
                                <span>{st.text}</span>
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-[#475D54] font-mono">
                              {l.processingContext?.countryCode || '—'}
                            </td>
                            <td
                              className="py-2.5 px-4 max-w-[200px]"
                              title={l.processingContext?.evidenceNote || l.processingContext?.source || undefined}
                            >
                              <div className="flex items-center gap-1.5">
                                {l.processingContext?.audienceType && (
                                  <Badge variant="neutral">
                                    {l.processingContext.audienceType === 'business'
                                      ? 'B2B'
                                      : l.processingContext.audienceType === 'consumer'
                                        ? 'B2C'
                                        : '?'}
                                  </Badge>
                                )}
                                <span className="text-[11px] text-[#475D54] truncate">
                                  {l.processingContext?.source || (!l.processingContext?.audienceType ? '—' : '')}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-[#475D54]">{l.companyName || '-'}</td>
                            {tableCustomColumns.map((col) => (
                              <td
                                key={col}
                                className="py-2.5 px-4 font-mono text-[#475D54] border-l border-[#D6E2DC] bg-[#F5F8F6]/60 max-w-xs truncate"
                                title={String(l.customVariables?.[col] ?? '')}
                              >
                                {l.customVariables?.[col] !== undefined
                                  ? String(l.customVariables[col])
                                  : '-'}
                              </td>
                            ))}
                            <td className="py-2.5 px-4 text-right">
                              <button
                                type="button"
                                disabled={isReadOnly}
                                onClick={() => !isReadOnly && setEditingLead(l)}
                                className="inline-flex items-center gap-1 bg-[#ECF2EF] hover:bg-[#14213D] text-[#14213D] hover:text-white px-2.5 py-1 rounded-lg border border-[#D6E2DC] hover:border-[#14213D] text-[10px] font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>{isEs ? 'Editar' : 'Edit'}</span>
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
        )}

        {/* PHASE 2: SEQUENCES */}
        {activePhase === 'sequences' && (
          <div className="space-y-6">
            {/* Step Tabs */}
            <div className="flex items-center gap-2 border-b border-[#D6E2DC] pb-3 overflow-x-auto">
              {campaign.steps.map((step, idx) => (
                <div
                  key={step.id}
                  className={`flex items-center rounded-lg text-xs font-semibold transition ${
                    activeStepIndex === idx
                      ? 'bg-[#14213D] text-white'
                      : 'bg-white text-[#475D54] hover:text-[#14213D] border border-[#D6E2DC]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveStepIndex(idx);
                      setActiveVariantIndex(0);
                    }}
                    className="px-3.5 py-1.5 cursor-pointer focus:outline-none"
                  >
                    {idx === 0
                      ? t('campaignWizard.stepInitial')
                      : `${t('campaignWizard.stepFollowUp')} ${step.stepNumber} (+${step.waitDays}d)`}
                  </button>
                  {campaign.steps.length > 1 && !isReadOnly && (
                    <button
                      type="button"
                      onClick={() => handleDeleteStep(idx)}
                      aria-label={isEs ? 'Eliminar paso' : 'Delete step'}
                      className="pr-2.5 py-1.5 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}

              <button
                type="button"
                disabled={isReadOnly}
                onClick={handleAddStep}
                className="flex items-center gap-1.5 text-xs font-medium text-[#14213D] bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 border border-[#6E8279]/50 px-3 py-1.5 rounded-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('campaignWizard.addStep')}
              </button>
            </div>

            {/* Delay Settings if Follow-up */}
            {activeStepIndex > 0 && activeStep && (
              <div className="flex items-center gap-3 bg-white border border-[#D6E2DC] shadow-sm px-4 py-2.5 rounded-xl text-xs">
                <Clock className="w-4 h-4 text-[#475D54]" />
                <span className="text-[#475D54]">{t('campaignWizard.wait')}</span>
                <input
                  type="number"
                  min="1"
                  max="30"
                  disabled={isReadOnly}
                  value={activeStep.waitDays}
                  onChange={(e) => handleUpdateWaitDays(parseInt(e.target.value, 10) || 1)}
                  className="w-14 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white text-[#14213D] font-mono tabular-nums text-xs px-2 py-1 rounded-lg text-center focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <span className="text-[#475D54]">{t('campaignWizard.daysIfNoReply')}</span>
              </div>
            )}

            {/* A/Z Testing Variant Tabs */}
            {activeStep && (
              <div className="flex items-center gap-2 pt-1 flex-wrap">
                <span className="text-xs font-semibold text-[#475D54] uppercase tracking-wider mr-2">
                  A/Z Testing:
                </span>
                {activeStep.variants.map((v, vIdx) => (
                  <div
                    key={v.id}
                    className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                      activeVariantIndex === vIdx
                        ? 'bg-[#14213D] text-white'
                        : 'bg-white border border-[#D6E2DC] text-[#475D54] hover:text-[#14213D]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveVariantIndex(vIdx)}
                      className="focus:outline-none cursor-pointer"
                    >
                      {v.name.replace(/^Variant\s+/i, isEs ? 'Variante ' : 'Variant ')}
                    </button>
                    {activeStep.variants.length > 1 && !isReadOnly && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteVariant(vIdx);
                        }}
                        className={`ml-1 p-0.5 rounded transition cursor-pointer ${
                          activeVariantIndex === vIdx
                            ? 'text-white/75 hover:text-rose-200 hover:bg-white/10'
                            : 'text-[#475D54] hover:text-rose-700 hover:bg-rose-50'
                        }`}
                        title={isEs ? 'Eliminar variante' : 'Delete variant'}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}

                {activeStep.variants.length < 5 && (
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={handleAddVariantToStep}
                    className="text-xs font-medium text-[#14213D] bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 border border-[#6E8279]/50 px-2.5 py-1 rounded-lg flex items-center gap-1 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-3 h-3" />
                    {t('campaignWizard.addVariant')}
                  </button>
                )}
              </div>
            )}

            {/* A/Z Distribution Weights */}
            {activeStep && activeStep.variants.length > 1 && (
              <div className="bg-white border border-[#D6E2DC] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-[#475D54]">
                    {isEs ? 'Distribución A/Z:' : 'A/Z Split:'}
                  </span>
                  {(() => {
                    const totalW = activeStep.variants.reduce(
                      (s, item) => s + (item.distributionWeight ?? 100),
                      0
                    );
                    return activeStep.variants.map((v, vIdx) => {
                      const w = v.distributionWeight ?? 100;
                      const pct = totalW > 0 ? Math.round((w / totalW) * 100) : 0;
                      return (
                        <div key={v.id} className="inline-flex items-center gap-1.5">
                          <span className="font-semibold text-[#14213D]">
                            {v.name.replace(/^Variant\s+/i, isEs ? 'Var. ' : 'Var. ')}
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            disabled={isReadOnly}
                            value={w}
                            onChange={(e) =>
                              handleUpdateVariantWeight(vIdx, parseInt(e.target.value, 10) || 1)
                            }
                            aria-label={`${v.name} weight`}
                            className="w-14 bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded px-2 py-1 font-mono tabular-nums text-center text-[#14213D] focus:outline-none disabled:opacity-60"
                          />
                          <span className="text-[11px] font-mono tabular-nums text-[#475D54]">
                            ({pct}%)
                          </span>
                        </div>
                      );
                    });
                  })()}
                </div>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={handleEqualizeVariantWeights}
                    className="text-[11px] font-semibold text-[#143326] hover:underline cursor-pointer"
                  >
                    {isEs ? 'Repartir igual' : 'Equal split'}
                  </button>
                )}
              </div>
            )}

            {/* View Mode Toggle: Editor vs Live Preview */}
            <div className="flex items-center justify-between border-b border-[#D6E2DC] pb-3 flex-wrap gap-3">
              <div className="flex items-center bg-white border border-[#D6E2DC] shadow-sm p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setSequenceMode('editor')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    sequenceMode === 'editor'
                      ? 'bg-[#14213D] text-white'
                      : 'text-[#475D54] hover:text-[#14213D]'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isEs ? 'Editor de Contenido' : 'Content Editor'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSequenceMode('preview')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    sequenceMode === 'preview'
                      ? 'bg-[#14213D] text-white'
                      : 'text-[#475D54] hover:text-[#14213D]'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isEs ? 'Vista Previa en Vivo' : 'Live Preview'}</span>
                </button>
              </div>

              {sequenceMode === 'preview' && (
                <div className="flex items-center gap-3 flex-wrap">
                  {/* Lead Selector for Preview */}
                  {availableLeads.length > 0 && (
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-[#475D54]">{isEs ? 'Ver como:' : 'Preview as:'}</span>
                      <select
                        value={previewLeadIndex}
                        onChange={(e) => setPreviewLeadIndex(Number(e.target.value))}
                        className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-lg px-2.5 py-1 text-xs focus:outline-none focus:border-[#0D9E59] cursor-pointer"
                      >
                        {availableLeads.map((l, i) => {
                          const fullName = [l.firstName, l.lastName].filter(Boolean).join(' ');
                          return (
                            <option key={l.id || i} value={i}>
                              Lead #{i + 1}: {fullName ? `${fullName} (${l.email})` : l.email}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  {/* Device Switcher */}
                  <div className="flex items-center bg-white border border-[#D6E2DC] p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`p-1.5 rounded-md transition cursor-pointer ${
                        previewDevice === 'desktop'
                          ? 'bg-[#14213D] text-white'
                          : 'text-[#475D54] hover:text-[#14213D]'
                      }`}
                      title={isEs ? 'Vista Escritorio (640px)' : 'Desktop View (640px)'}
                    >
                      <Monitor className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`p-1.5 rounded-md transition cursor-pointer ${
                        previewDevice === 'mobile'
                          ? 'bg-[#14213D] text-white'
                          : 'text-[#475D54] hover:text-[#14213D]'
                      }`}
                      title={isEs ? 'Vista Móvil (375px)' : 'Mobile View (375px)'}
                    >
                      <Smartphone className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Re-roll Spintax Button */}
                  <button
                    type="button"
                    onClick={() => setPreviewRandomSeed((prev) => prev + 1)}
                    className="flex items-center gap-1.5 bg-white hover:bg-[#ECF2EF] text-[#14213D] text-xs font-medium px-2.5 py-1 rounded-lg border border-[#D6E2DC] transition cursor-pointer"
                    title={
                      isEs
                        ? 'Generar otra variante spintax aleatoria'
                        : 'Re-roll spintax variation'
                    }
                  >
                    <Dice5 className="w-3.5 h-3.5 text-[#14213D]" />
                    <span>{isEs ? 'Variar Spintax' : 'Re-roll Spintax'}</span>
                  </button>
                </div>
              )}
            </div>

            {sequenceMode === 'editor' ? (
              <>
                {/* Spam Detection Banner (shown only when triggers detected) */}
                {totalSpamWords.length > 0 && (
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
                      <div>
                        <div className="text-xs font-semibold text-rose-800">
                          {t('campaignWizard.spamWarningTitle')}{' '}
                          <span className="font-mono tabular-nums">{totalSpamWords.length}</span>{' '}
                          {t('campaignWizard.spamWarningDetected')}
                        </div>
                        <div className="text-[11px] text-rose-700 mt-0.5 flex flex-wrap gap-1">
                          {totalSpamWords.map((w, i) => (
                            <span
                              key={i}
                              className="font-mono bg-rose-100 border border-rose-200 px-1.5 py-0.5 rounded text-rose-800"
                            >
                              {w.word}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={handleQuickCleanSpam}
                      className="bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {t('campaignWizard.cleanSpamAi')}
                    </button>
                  </div>
                )}

                {/* Unified Subject Line & Email Body Composer */}
                <div className="bg-white border border-[#D6E2DC] rounded-xl divide-y divide-[#D6E2DC]">
                  {/* Subject Section */}
                  <div className="p-5 space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <label className="text-xs font-semibold text-[#14213D] uppercase tracking-wider">
                        {t('campaignWizard.subjectLine')}
                      </label>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] text-[#475D54] mr-1">
                          {t('campaignWizard.insertTag')}
                        </span>
                        {availableTags.map((tag) => {
                          const isCustomSheet = detectedVariables.includes(tag);
                          return (
                            <button
                              key={tag}
                              type="button"
                              disabled={isReadOnly}
                              onClick={() => insertVariable(tag, 'subject')}
                              className={`text-[10px] px-2 py-0.5 rounded-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                isCustomSheet
                                  ? 'bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 text-[#14213D] border border-[#6E8279]/50 font-mono font-medium'
                                  : 'bg-[#ECF2EF] hover:bg-[#D6E2DC] text-[#14213D] border border-[#D6E2DC]'
                              }`}
                              title={
                                isCustomSheet
                                  ? isEs
                                    ? 'Columna de tu Hoja de Leads'
                                    : 'Sheet Column Tag'
                                  : 'Campo de contacto'
                              }
                            >
                              +{tag}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <input
                      ref={subjectInputRef}
                      type="text"
                      disabled={isReadOnly}
                      value={activeVariant?.subject || ''}
                      onChange={(e) => handleUpdateActiveVariant({ subject: e.target.value })}
                      className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:bg-white rounded-lg px-4 py-2.5 text-sm text-[#14213D] placeholder-[#475D54]/70 focus:outline-none focus:border-[#0D9E59] transition disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>

                  {/* Body Section */}
                  <div className="p-5 space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <label className="text-xs font-semibold text-[#14213D] uppercase tracking-wider">
                        {t('campaignWizard.emailBody')}
                      </label>
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={handleAddSpintaxToBody}
                          className="text-[11px] bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 text-[#14213D] border border-[#6E8279]/50 font-medium px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          title={isEs ? 'Aplicar Spintax automático' : 'Apply Auto Spintax'}
                        >
                          <Sparkles className="w-3 h-3 text-[#14213D]" />
                          {t('campaignWizard.autoSpintax')}
                        </button>

                        <button
                          type="button"
                          onClick={handlePreviewSpintax}
                          className="text-[11px] bg-[#ECF2EF] hover:bg-[#D6E2DC] text-[#14213D] border border-[#D6E2DC] px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer"
                          title={isEs ? 'Previsualizar variaciones' : 'Preview variations'}
                        >
                          <Eye className="w-3 h-3 text-[#475D54]" />
                          {t('campaignWizard.previewSpintax')}
                        </button>

                        <div className="h-4 w-px bg-[#D6E2DC] hidden sm:block" />

                        <div className="flex items-center gap-1 flex-wrap">
                          {availableTags.map((tag) => {
                            const isCustomSheet = detectedVariables.includes(tag);
                            return (
                              <button
                                key={tag}
                                type="button"
                                disabled={isReadOnly}
                                onClick={() => insertVariable(tag, 'body')}
                                className={`text-[10px] px-2 py-0.5 rounded-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                  isCustomSheet
                                    ? 'bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 text-[#14213D] border border-[#6E8279]/50 font-mono font-medium'
                                    : 'bg-[#ECF2EF] hover:bg-[#D6E2DC] text-[#14213D] border border-[#D6E2DC]'
                                }`}
                                title={
                                  isCustomSheet
                                    ? isEs
                                      ? 'Columna de tu Hoja de Leads'
                                      : 'Sheet Column Tag'
                                    : 'Campo de contacto'
                                }
                              >
                                +{tag}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <textarea
                      ref={bodyTextareaRef}
                      rows={9}
                      disabled={isReadOnly}
                      value={activeVariant?.body || ''}
                      onChange={(e) => handleUpdateActiveVariant({ body: e.target.value })}
                      placeholder={t('campaignWizard.bodyPlaceholder')}
                      className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:bg-white rounded-lg p-4 text-sm text-[#14213D] placeholder-[#475D54]/70 focus:outline-none focus:border-[#0D9E59] transition leading-relaxed font-sans disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              </>
            ) : (
              /* Live Email Preview Container (Crisp Light Email Client) */
              <div className="flex flex-col items-center py-4 px-2 w-full">
                {(() => {
                  const safeLeadIndex = Math.min(
                    previewLeadIndex,
                    Math.max(0, availableLeads.length - 1)
                  );
                  const targetLead = availableLeads[safeLeadIndex] || {
                    firstName: 'Juan',
                    lastName: 'Pérez',
                    companyName: 'Acme Corp',
                    email: 'juan.perez@empresa.com',
                    customVariables: {
                      cargo: 'Director Comercial',
                      ciudad: 'Buenos Aires',
                      telefono: '+54 11 5555-0123',
                    },
                  };
                  const senderAcct =
                    accounts.find((a) => campaign.senderAccountIds?.includes(a.id)) ||
                    accounts[0] || {
                      name: 'Ventas Sendípides',
                      email: 'ventas@tudominio.com',
                    };

                  const renderLeadText = (text: string) => {
                    const withSpintax = resolveSpintax(text || '');
                    let res = withSpintax;
                    res = res.replace(
                      /\{\{\s*(firstName|nombre|primerNombre|primer_nombre)\s*\}\}/gi,
                      targetLead.firstName || 'Juan'
                    );
                    res = res.replace(
                      /\{\{\s*(lastName|apellido)\s*\}\}/gi,
                      targetLead.lastName || 'Pérez'
                    );
                    res = res.replace(
                      /\{\{\s*(companyName|empresa|compania|compañía|organizacion|organización)\s*\}\}/gi,
                      targetLead.companyName || 'Acme Corp'
                    );
                    res = res.replace(
                      /\{\{\s*(email|correo|mail)\s*\}\}/gi,
                      targetLead.email || 'juan.perez@empresa.com'
                    );
                    if (targetLead.website) {
                      res = res.replace(
                        /\{\{\s*(website|sitio|web)\s*\}\}/gi,
                        targetLead.website
                      );
                    }
                    if (targetLead.customVariables) {
                      for (const [k, v] of Object.entries(targetLead.customVariables)) {
                        const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                        res = res.replace(
                          new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`, 'gi'),
                          String(v ?? '')
                        );
                      }
                    }
                    detectedVariables.forEach((v) => {
                      const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                      res = res.replace(
                        new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`, 'gi'),
                        String(targetLead.customVariables?.[v] ?? '')
                      );
                    });
                    return res;
                  };

                  const previewSubject = renderLeadText(activeVariant?.subject || '');
                  const previewBody = renderLeadText(activeVariant?.body || '');

                  return (
                    <div
                      key={`${activeStep?.id ?? safeStepIndex}:${activeVariant?.id ?? safeVariantIndex}:${previewLeadIndex}:${previewRandomSeed}`}
                      className={`w-full bg-white border border-[#D6E2DC] text-[#14213D] rounded-xl shadow-md overflow-hidden transition-all duration-200 ${
                        previewDevice === 'mobile' ? 'max-w-[375px]' : 'max-w-[640px]'
                      }`}
                    >
                      {/* Window Header */}
                      <div className="bg-[#ECF2EF] px-4 py-2.5 border-b border-[#D6E2DC] flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#475D54] truncate">
                          {previewDevice === 'mobile' ? (
                            <>
                              <Smartphone className="w-3.5 h-3.5 shrink-0" />
                              <span>Mobile Mail (375px)</span>
                            </>
                          ) : (
                            <>
                              <Monitor className="w-3.5 h-3.5 shrink-0" />
                              <span>Desktop Mail (640px)</span>
                            </>
                          )}
                        </span>
                        <span className="text-[10px] font-mono bg-white border border-[#D6E2DC] text-[#14213D] px-2 py-0.5 rounded-md truncate">
                          {isEs ? 'Paso' : 'Step'} {activeStep?.stepNumber ?? safeStepIndex + 1} ·{' '}
                          {(activeVariant?.name || (isEs ? 'Variante A' : 'Variant A')).replace(
                            /^Variant\s+/i,
                            isEs ? 'Variante ' : 'Variant '
                          )}
                        </span>
                      </div>

                      {/* Email Envelope Meta */}
                      <div className="p-4 bg-[#F5F8F6] border-b border-[#D6E2DC] text-xs space-y-2">
                        <div className="flex items-start sm:items-center gap-2">
                          <span className="text-[#475D54] font-medium w-12 text-right shrink-0">
                            De:
                          </span>
                          <div className="flex flex-wrap items-baseline gap-1.5 min-w-0">
                            <span className="text-[#14213D] font-medium truncate">
                              {senderAcct.name}
                            </span>
                            <span className="text-[#475D54] font-mono text-[11px] truncate">
                              &lt;{senderAcct.email}&gt;
                            </span>
                          </div>
                        </div>
                        <div className="flex items-start sm:items-center gap-2">
                          <span className="text-[#475D54] font-medium w-12 text-right shrink-0">
                            Para:
                          </span>
                          <div className="flex flex-wrap items-baseline gap-1.5 min-w-0">
                            <span className="text-[#14213D] font-medium truncate">
                              {targetLead.firstName} {targetLead.lastName}
                            </span>
                            <span className="text-[#475D54] font-mono text-[11px] truncate">
                              &lt;{targetLead.email}&gt;
                            </span>
                          </div>
                        </div>
                        <div className="flex items-start sm:items-center gap-2 pt-1 border-t border-[#D6E2DC]">
                          <span className="text-[#475D54] font-medium w-12 text-right shrink-0">
                            Asunto:
                          </span>
                          <span className="text-[#14213D] font-bold break-words min-w-0">
                            {previewSubject || '(Sin asunto)'}
                          </span>
                        </div>
                      </div>

                      {/* Email Body Content */}
                      <div className="p-5 sm:p-6 bg-white min-h-[220px]">
                        <div className="whitespace-pre-wrap font-sans text-sm text-[#14213D] leading-relaxed break-words">
                          {previewBody || (
                            <span className="text-[#475D54] italic">
                              {isEs
                                ? 'El cuerpo del correo está vacío.'
                                : 'Email body is empty.'}
                            </span>
                          )}
                        </div>

                        {/* Unsubscribe Simulation */}
                        <div className="mt-8 pt-4 border-t border-[#D6E2DC] text-[10px] text-[#475D54] font-sans leading-normal">
                          <p>
                            {isEs
                              ? 'Si no deseas recibir más comunicaciones sobre esta propuesta, responde "dar de baja" o '
                              : 'If you would prefer not to receive further emails, reply "unsubscribe" or '}
                            <span className="text-[#14213D] font-medium underline cursor-pointer">
                              {isEs ? 'haz clic aquí' : 'click here'}
                            </span>
                            .
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}

        {/* PHASE 3: SCHEDULE */}
        {activePhase === 'schedule' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D6E2DC] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#14213D]" />
                  {t('campaignWizard.wizardPhase3')}
                </h3>
                <p className="text-xs text-[#475D54] mt-0.5">
                  {t('campaignWizard.schedulePhaseDesc')}
                </p>
              </div>

              {liveNowMs && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono text-[#475D54]">{tzNowText}</span>
                  <Badge variant={inWindowNow ? 'success' : 'warning'}>
                    {inWindowNow
                      ? isEs
                        ? 'Dentro de ventana'
                        : 'Inside window'
                      : isEs
                        ? 'Fuera de ventana'
                        : 'Outside window'}
                  </Badge>
                </div>
              )}
            </div>

            <div className="bg-white border border-[#D6E2DC] shadow-sm rounded-xl p-6 space-y-5 text-xs">
              {/* Days of week */}
              <div>
                <span className="text-[#14213D] font-semibold block mb-2">
                  {isEs ? 'Días habilitados para enviar' : 'Active sending days'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {WEEKDAY_ITEMS.map((item) => {
                    const activeDay = scheduleDays.includes(item.day);
                    return (
                      <button
                        key={item.day}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => {
                          if (isReadOnly) return;
                          const nextDays = activeDay
                            ? scheduleDays.length > 1
                              ? scheduleDays.filter((d) => d !== item.day)
                              : scheduleDays
                            : [...scheduleDays, item.day];
                          const updated = {
                            ...campaign,
                            schedule: { ...campaign.schedule, days: nextDays },
                          };
                          onUpdateCampaign(updated);
                          saveToServer(updated);
                        }}
                        className={`min-w-[38px] px-3 py-1.5 rounded-lg border font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                          activeDay
                            ? 'bg-[#14213D] border-[#14213D] text-white'
                            : 'bg-[#F5F8F6] border-[#D6E2DC] text-[#475D54] hover:border-[#6E8279]'
                        }`}
                      >
                        {isEs ? item.labelEs : item.labelEn}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Timezone + From / To */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="text-[#14213D] font-semibold block mb-1">
                    {t('campaignWizard.timezoneLabel')}
                  </label>
                  <select
                    disabled={isReadOnly}
                    value={campaign.schedule.timezone}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const updated = {
                        ...campaign,
                        schedule: { ...campaign.schedule, timezone: e.target.value },
                      };
                      onUpdateCampaign(updated);
                      saveToServer(updated);
                    }}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-[#14213D] focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {hasCustomTz && (
                      <option value={campaign.schedule.timezone}>
                        {campaign.schedule.timezone}
                      </option>
                    )}
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[#14213D] font-semibold block mb-1">
                    {t('campaignWizard.windowFrom')}
                  </label>
                  <input
                    type="time"
                    disabled={isReadOnly}
                    value={campaign.schedule.timing.from}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const updated = {
                        ...campaign,
                        schedule: {
                          ...campaign.schedule,
                          timing: { ...campaign.schedule.timing, from: e.target.value },
                        },
                      };
                      onUpdateCampaign(updated);
                      saveToServer(updated);
                    }}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-[#14213D] font-mono tabular-nums focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>

                <div>
                  <label className="text-[#14213D] font-semibold block mb-1">
                    {t('campaignWizard.windowTo')}
                  </label>
                  <input
                    type="time"
                    disabled={isReadOnly}
                    value={campaign.schedule.timing.to}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const updated = {
                        ...campaign,
                        schedule: {
                          ...campaign.schedule,
                          timing: { ...campaign.schedule.timing, to: e.target.value },
                        },
                      };
                      onUpdateCampaign(updated);
                      saveToServer(updated);
                    }}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-[#14213D] font-mono tabular-nums focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              {crossesMidnight && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-[11px] text-amber-800 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isEs
                      ? `La hora de inicio (${campaign.schedule.timing.from}) es posterior al fin (${campaign.schedule.timing.to}): se interpretará como ventana nocturna que cruza medianoche.`
                      : `Start time (${campaign.schedule.timing.from}) is after end time (${campaign.schedule.timing.to}): treated as an overnight window crossing midnight.`}
                  </span>
                </div>
              )}

              {/* Pacing & Daily Cap */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[#D6E2DC]">
                <div>
                  <label className="text-[#14213D] font-semibold block mb-1">
                    {isEs ? 'Límite diario de la secuencia' : 'Sequence daily limit'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    disabled={isReadOnly}
                    value={campaign.schedule.dailyLimit ?? 50}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const nextLimit = Math.max(1, parseInt(e.target.value, 10) || 1);
                      const updated = {
                        ...campaign,
                        schedule: { ...campaign.schedule, dailyLimit: nextLimit },
                      };
                      onUpdateCampaign(updated);
                      scheduleSaveToServer(updated);
                    }}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-[#14213D] font-mono tabular-nums focus:outline-none disabled:opacity-60"
                  />
                  <span className="text-[11px] text-[#475D54] block mt-1">
                    {isEs
                      ? `Capacidad sumada de casillas activas: ${selectedActiveCapacity}/día`
                      : `Combined active mailbox capacity: ${selectedActiveCapacity}/day`}
                  </span>
                </div>

                <div>
                  <label className="text-[#14213D] font-semibold block mb-1">
                    {isEs ? 'Pausa entre lotes (seg)' : 'Delay between batches (sec)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    disabled={isReadOnly}
                    value={campaign.schedule.batchDelaySeconds ?? 0}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const val = Math.max(0, Math.min(300, parseInt(e.target.value, 10) || 0));
                      const updated = {
                        ...campaign,
                        schedule: { ...campaign.schedule, batchDelaySeconds: val },
                      };
                      onUpdateCampaign(updated);
                      scheduleSaveToServer(updated);
                    }}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-[#14213D] font-mono tabular-nums focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="text-[#14213D] font-semibold block mb-1">
                    {isEs ? 'Variación aleatoria (seg)' : 'Random jitter (sec)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    disabled={isReadOnly}
                    value={campaign.schedule.jitterSeconds ?? 0}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const val = Math.max(0, Math.min(120, parseInt(e.target.value, 10) || 0));
                      const updated = {
                        ...campaign,
                        schedule: { ...campaign.schedule, jitterSeconds: val },
                      };
                      onUpdateCampaign(updated);
                      scheduleSaveToServer(updated);
                    }}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-3 py-2 text-[#14213D] font-mono tabular-nums focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>

              <p className="text-[11px] text-[#475D54] pt-2 border-t border-[#D6E2DC] leading-relaxed">
                {isEs
                  ? 'Frecuencia automática: el cron del servidor ejecuta una pasada diaria a las 13:00 UTC respetando esta ventana horaria. Mientras tengas la consola abierta, el planificador cliente despacha lotes cada 25 segundos dentro de la ventana activa.'
                  : 'Automation cadence: server cron executes once daily at 13:00 UTC within this window. While the console is open, the browser scheduler dispatches small batches every 25 seconds inside active hours.'}
              </p>
            </div>
          </div>
        )}

        {/* PHASE 4: OPTIONS */}
        {activePhase === 'options' && (
          <div className="space-y-6">
            <div className="border-b border-[#D6E2DC] pb-3">
              <h3 className="text-sm font-bold text-[#14213D] flex items-center gap-2">
                <Settings className="w-4 h-4 text-[#14213D]" />
                {t('campaignWizard.wizardPhase4')}
              </h3>
              <p className="text-xs text-[#475D54] mt-0.5">
                {t('campaignWizard.optionsPhaseDesc')}
              </p>
            </div>

            <div className="space-y-4">
              {/* Sender Accounts / Inbox Selection */}
              <div className="bg-white border border-[#D6E2DC] shadow-sm rounded-xl p-5 space-y-4 text-xs">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-[#14213D] text-sm flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[#14213D]" />
                      <span>
                        {isEs
                          ? 'Casillas de Correo Remitentes (Sender Accounts)'
                          : t('campaignWizard.inboxRotationTitle')}
                      </span>
                    </h4>
                    <p className="text-[#475D54] mt-0.5">
                      {isEs
                        ? 'Selecciona las cuentas de correo desde las cuales se enviarán los mensajes de esta campaña.'
                        : t('campaignWizard.inboxRotationDesc')}
                    </p>
                  </div>
                </div>

                {accounts.length === 0 ? (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs">
                    {isEs
                      ? 'No tienes casillas de correo conectadas.'
                      : 'No sender accounts connected.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {accounts.map((acc) => {
                      const isSelected = (campaign.senderAccountIds || []).includes(acc.id);
                      return (
                        <div
                          key={acc.id}
                          onClick={() => !isReadOnly && handleToggleAccount(acc.id)}
                          aria-disabled={isReadOnly}
                          className={`p-3.5 rounded-xl border transition flex items-center justify-between gap-3 ${
                            isReadOnly ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                          } ${
                            isSelected
                              ? 'bg-[#E6F6EE]/45 border-[#14213D] text-[#14213D]'
                              : 'bg-[#F5F8F6] border-[#D6E2DC] hover:border-[#6E8279] text-[#475D54]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold font-mono uppercase shrink-0 ${
                                isSelected
                                  ? 'bg-[#14213D] text-white'
                                  : 'bg-white border border-[#D6E2DC] text-[#475D54]'
                              }`}
                            >
                              {acc.provider === 'google'
                                ? 'G'
                                : acc.provider === 'microsoft'
                                  ? 'M'
                                  : 'SMTP'}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-[#14213D] truncate text-xs">
                                {acc.name || acc.email}
                              </div>
                              <div className="text-[11px] text-[#475D54] font-mono truncate">
                                {acc.email}
                              </div>
                              <div className="text-[10px] text-[#475D54] font-medium flex items-center gap-1.5 mt-1 flex-wrap">
                                <Badge
                                  variant={
                                    acc.status === 'error'
                                      ? 'danger'
                                      : acc.status === 'paused'
                                        ? 'warning'
                                        : 'success'
                                  }
                                >
                                  {acc.status === 'error'
                                    ? t('accounts.statusError')
                                    : acc.status === 'paused'
                                      ? t('accounts.statusPaused')
                                      : acc.status === 'warmup'
                                        ? t('accounts.statusWarmup')
                                        : t('accounts.statusActive')}
                                </Badge>
                                <span className="font-mono tabular-nums text-[#14213D] font-semibold">
                                  {acc.sentToday ?? 0}/{acc.dailyLimit || 50}
                                </span>
                                <span>{isEs ? 'hoy' : 'today'}</span>
                              </div>
                              {acc.pausedReason && (
                                <div className="text-[10px] text-rose-700 truncate mt-0.5" title={acc.pausedReason}>
                                  {acc.pausedReason}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0">
                            {isSelected ? (
                              <CheckCircle2 className="w-5 h-5 text-[#14213D]" />
                            ) : (
                              <div className="w-5 h-5 rounded-full border border-[#6E8279]" />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Toggles */}
              <div className="bg-white border border-[#D6E2DC] shadow-sm rounded-xl p-5 space-y-4 text-xs">
                <label
                  className={`flex items-start gap-3 ${
                    isReadOnly ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={campaign.options?.stopOnReply ?? true}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const updated = {
                        ...campaign,
                        options: {
                          ...(campaign.options || {
                            stopOnDomainReply: true,
                            plainTextMode: false,
                            openTracking: true,
                            clickTracking: true,
                          }),
                          stopOnReply: e.target.checked,
                        },
                      };
                      onUpdateCampaign(updated);
                      saveToServer(updated);
                    }}
                    className="mt-0.5 rounded bg-[#F5F8F6] border-[#D6E2DC] accent-[#14213D] focus:ring-0 disabled:cursor-not-allowed"
                  />
                  <div>
                    <div className="font-semibold text-[#14213D]">
                      {t('campaignWizard.stopOnReply')}
                    </div>
                    <div className="text-[11px] text-[#475D54]">
                      {t('campaignWizard.stopOnReplyDesc')}
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 ${
                    isReadOnly ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={campaign.options?.stopOnDomainReply ?? true}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const updated = {
                        ...campaign,
                        options: {
                          ...(campaign.options || {
                            stopOnReply: true,
                            plainTextMode: false,
                            openTracking: true,
                            clickTracking: true,
                          }),
                          stopOnDomainReply: e.target.checked,
                        },
                      };
                      onUpdateCampaign(updated);
                      saveToServer(updated);
                    }}
                    className="mt-0.5 rounded bg-[#F5F8F6] border-[#D6E2DC] accent-[#14213D] focus:ring-0 disabled:cursor-not-allowed"
                  />
                  <div>
                    <div className="font-semibold text-[#14213D]">
                      {t('campaignWizard.stopOnDomainReply')}
                    </div>
                    <div className="text-[11px] text-[#475D54]">
                      {t('campaignWizard.stopOnDomainReplyDesc')}
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 ${
                    isReadOnly ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={campaign.options?.plainTextMode ?? false}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const updated = {
                        ...campaign,
                        options: {
                          ...(campaign.options || {
                            stopOnReply: true,
                            stopOnDomainReply: true,
                            openTracking: true,
                            clickTracking: true,
                          }),
                          plainTextMode: e.target.checked,
                        },
                      };
                      onUpdateCampaign(updated);
                      saveToServer(updated);
                    }}
                    className="mt-0.5 rounded bg-[#F5F8F6] border-[#D6E2DC] accent-[#14213D] focus:ring-0 disabled:cursor-not-allowed"
                  />
                  <div>
                    <div className="font-semibold text-[#14213D]">
                      {t('campaignWizard.plainTextMode')}
                    </div>
                    <div className="text-[11px] text-[#475D54]">
                      {t('campaignWizard.plainTextModeDesc')}
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 ${
                    isReadOnly || campaign.options?.plainTextMode ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isReadOnly || Boolean(campaign.options?.plainTextMode)}
                    checked={Boolean(campaign.options?.plainTextMode ? false : (campaign.options?.openTracking ?? campaign.openTracking ?? true))}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const nextOpen = e.target.checked;
                      const updated: Campaign = {
                        ...campaign,
                        openTracking: nextOpen,
                        options: {
                          ...(campaign.options || {
                            stopOnReply: true,
                            stopOnDomainReply: true,
                            plainTextMode: false,
                            clickTracking: campaign.clickTracking ?? true,
                          }),
                          openTracking: nextOpen,
                        },
                      };
                      onUpdateCampaign(updated);
                      saveToServer(updated);
                    }}
                    className="mt-0.5 rounded bg-[#F5F8F6] border-[#D6E2DC] accent-[#14213D] focus:ring-0 disabled:cursor-not-allowed"
                  />
                  <div>
                    <div className="font-semibold text-[#14213D]">
                      {isEs ? 'Seguimiento de aperturas (píxel)' : 'Open tracking (pixel)'}
                    </div>
                    <div className="text-[11px] text-[#475D54]">
                      {campaign.options?.plainTextMode
                        ? isEs
                          ? 'Deshabilitado automáticamente mientras Texto Plano esté activo.'
                          : 'Automatically disabled while Plain-Text Mode is active.'
                        : isEs
                          ? 'Registra aperturas para habilitar pasos de seguimiento condicionales.'
                          : 'Tracks email opens and enables follow-up progression.'}
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 ${
                    isReadOnly || campaign.options?.plainTextMode ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={isReadOnly || Boolean(campaign.options?.plainTextMode)}
                    checked={Boolean(campaign.options?.plainTextMode ? false : (campaign.options?.clickTracking ?? campaign.clickTracking ?? false))}
                    onChange={(e) => {
                      if (isReadOnly) return;
                      const nextClick = e.target.checked;
                      const updated: Campaign = {
                        ...campaign,
                        clickTracking: nextClick,
                        options: {
                          ...(campaign.options || {
                            stopOnReply: true,
                            stopOnDomainReply: true,
                            plainTextMode: false,
                            openTracking: campaign.openTracking ?? true,
                          }),
                          clickTracking: nextClick,
                        },
                      };
                      onUpdateCampaign(updated);
                      saveToServer(updated);
                    }}
                    className="mt-0.5 rounded bg-[#F5F8F6] border-[#D6E2DC] accent-[#14213D] focus:ring-0 disabled:cursor-not-allowed"
                  />
                  <div>
                    <div className="font-semibold text-[#14213D]">
                      {isEs ? 'Seguimiento de clics en enlaces' : 'Link click tracking'}
                    </div>
                    <div className="text-[11px] text-[#475D54]">
                      {isEs
                        ? 'Reescribe URLs en modo HTML para medir clics (puede aumentar sensibilidad de filtros spam).'
                        : 'Rewrites URLs in HTML mode to measure link clicks.'}
                    </div>
                  </div>
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Live Batch Sending Progress Bar */}
        {isSending && sendProgress && (
          <div className="mt-6 bg-white border border-[#14213D]/30 shadow-sm rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs gap-3">
              <div className="flex items-center gap-2 font-bold text-[#14213D]">
                <RefreshCw className="w-4 h-4 animate-spin text-[#14213D]" />
                <span>
                  {isEs
                    ? 'Despachando correos por lotes seguros...'
                    : 'Dispatching emails in safe batches...'}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums font-bold text-[#14213D]">
                  {sendProgress.sent} / {sendProgress.total || '?'}
                </span>
                <button
                  type="button"
                  onClick={handleCancelRun}
                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer"
                >
                  {isEs ? 'Detener envío' : 'Stop sending'}
                </button>
              </div>
            </div>
            <div className="w-full h-2 bg-[#ECF2EF] rounded-full overflow-hidden border border-[#D6E2DC]">
              <div
                className="h-full bg-[#14213D] transition-all duration-300"
                style={{
                  width: `${
                    sendProgress.total > 0
                      ? Math.min(100, Math.round((sendProgress.sent / sendProgress.total) * 100))
                      : 15
                  }%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Live Dispatch Logs Modal / Panel */}
        {dispatchResult &&
          (dispatchResult.dailyLimitNotice ? (
            <div className="mt-6 bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-amber-900 text-xs">
                  <Clock className="w-4 h-4 text-amber-700" />
                  <span>{isEs ? 'Límite diario alcanzado' : 'Daily Limit Reached'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDispatchResult(null)}
                  className="text-xs text-amber-800 hover:text-amber-950 cursor-pointer"
                >
                  {t('common.close')}
                </button>
              </div>
              <p className="text-xs text-amber-900">{dispatchResult.dailyLimitNotice}</p>
            </div>
          ) : dispatchResult.scheduledNotice ? (
            <div className="mt-6 bg-[#E6F6EE]/60 border border-[#B3E2CA] rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-[#14213D] text-xs">
                  <Clock className="w-4 h-4 text-[#14213D]" />
                  <span>{isEs ? 'Programación Activada' : 'Schedule Armed'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDispatchResult(null)}
                  className="text-xs text-[#475D54] hover:text-[#14213D] cursor-pointer"
                >
                  {t('common.close')}
                </button>
              </div>
              <p className="text-xs text-[#14213D]">{dispatchResult.scheduledNotice}</p>
            </div>
          ) : dispatchResult.error ? (
            <div className="mt-6 bg-rose-50 border border-rose-200 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-rose-700 text-xs">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>{isEs ? 'Aviso de Envío' : 'Dispatch Notice'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDispatchResult(null)}
                  className="text-xs text-rose-600 hover:text-rose-800 cursor-pointer"
                >
                  {t('common.close')}
                </button>
              </div>
              <p className="text-xs text-rose-700">{dispatchResult.error}</p>
            </div>
          ) : dispatchResult.suppressedNotice && (!dispatchResult.sentCount || dispatchResult.sentCount === 0) ? (
            <div className="mt-6 bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-amber-800 text-xs">
                  <Ban className="w-4 h-4 text-amber-700" />
                  <span>{isEs ? 'Destinatarios excluidos' : 'Recipients suppressed'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDispatchResult(null)}
                  className="text-xs text-amber-700 hover:text-amber-900 cursor-pointer"
                >
                  {t('common.close')}
                </button>
              </div>
              <p className="text-xs text-amber-900">{dispatchResult.suppressedNotice}</p>
            </div>
          ) : (
            <div className="mt-6 bg-white border border-[#D6E2DC] shadow-sm rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-[#14213D]" />
                  <span className="text-sm font-bold text-[#14213D]">
                    {t('campaignWizard.reportTitle')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDispatchResult(null)}
                  className="text-xs text-[#475D54] hover:text-[#14213D] cursor-pointer"
                >
                  {t('common.close')}
                </button>
              </div>

              {dispatchResult.suppressedNotice && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center gap-2">
                  <Ban className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                  <span>{dispatchResult.suppressedNotice}</span>
                </div>
              )}

              <div className={`grid gap-3 ${(dispatchResult.suppressedCount || 0) > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3'}`}>
                <div className="bg-[#F5F8F6] p-3 rounded-xl border border-[#D6E2DC]">
                  <div className="text-[10px] text-[#475D54] uppercase font-semibold">
                    {isEs ? 'Contactos evaluados' : 'Contacts targeted'}
                  </div>
                  <div className="text-lg font-bold text-[#14213D] mt-1 font-mono tabular-nums">
                    {dispatchResult.processed || 0}
                  </div>
                </div>
                <div className="bg-[#E6F6EE]/60 p-3 rounded-xl border border-[#B3E2CA]">
                  <div className="text-[10px] text-[#475D54] uppercase font-semibold">
                    {isEs ? 'Correos enviados' : 'Emails dispatched'}
                  </div>
                  <div className="text-lg font-bold text-[#14213D] mt-1 font-mono tabular-nums">
                    {dispatchResult.sentCount || 0}
                  </div>
                </div>
                {(dispatchResult.suppressedCount || 0) > 0 && (
                  <div className="bg-amber-50 p-3 rounded-xl border border-amber-200">
                    <div className="text-[10px] text-amber-800 uppercase font-semibold">
                      {isEs ? 'Excluidos' : 'Suppressed'}
                    </div>
                    <div className="text-lg font-bold text-amber-900 mt-1 font-mono tabular-nums">
                      {dispatchResult.suppressedCount}
                    </div>
                  </div>
                )}
                <div className="bg-[#F5F8F6] p-3 rounded-xl border border-[#D6E2DC]">
                  <div className="text-[10px] text-[#475D54] uppercase font-semibold">
                    {isEs ? 'Modo de envío' : 'Dispatch mode'}
                  </div>
                  <div className="text-sm font-semibold text-[#14213D] mt-1">
                    {dispatchResult.logs?.[0]?.status === 'simulated'
                      ? isEs
                        ? 'Simulación'
                        : 'Test Simulation'
                      : 'SMTP'}
                  </div>
                </div>
              </div>

              {Array.isArray(dispatchResult.logs) && dispatchResult.logs.length > 0 && (
                <details className="border-t border-[#D6E2DC] pt-3">
                  <summary className="text-xs font-semibold text-[#14213D] cursor-pointer select-none hover:text-[#0D9E59] transition">
                    {isEs
                      ? `Ver detalle por contacto (${dispatchResult.logs.length})`
                      : `View per-recipient details (${dispatchResult.logs.length})`}
                  </summary>
                  <div className="mt-2.5 max-h-56 overflow-y-auto rounded-lg border border-[#D6E2DC] divide-y divide-[#D6E2DC] text-[11px]">
                    {dispatchResult.logs.map((logItem, idx) => {
                      const st = logItem.status || 'sent';
                      const badgeVariant =
                        st === 'sent'
                          ? 'success'
                          : st === 'error'
                            ? 'danger'
                            : st === 'suppressed' || st === 'skipped'
                              ? 'warning'
                              : 'neutral';
                      const badgeLabel =
                        st === 'sent'
                          ? isEs
                            ? 'Enviado'
                            : 'Sent'
                          : st === 'simulated'
                            ? isEs
                              ? 'Simulado'
                              : 'Simulated'
                            : st === 'suppressed'
                              ? isEs
                                ? 'Excluido'
                                : 'Suppressed'
                              : st === 'skipped'
                                ? isEs
                                  ? 'Omitido'
                                  : 'Skipped'
                                : 'Error';

                      return (
                        <div
                          key={`${logItem.leadEmail || idx}-${idx}`}
                          className="px-3 py-2 bg-white flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-semibold text-[#14213D] truncate">
                                {logItem.leadEmail || `#${idx + 1}`}
                              </span>
                              {typeof logItem.stepNumber === 'number' && (
                                <span className="text-[10px] font-mono text-[#475D54] shrink-0">
                                  {isEs ? `Paso ${logItem.stepNumber}` : `Step ${logItem.stepNumber}`}
                                </span>
                              )}
                            </div>
                            {logItem.senderEmail && (
                              <div className="text-[10px] font-mono text-[#475D54] truncate">
                                {isEs ? 'Desde:' : 'From:'} {logItem.senderEmail}
                              </div>
                            )}
                            {logItem.error && (
                              <div className="text-[10px] text-rose-700 break-words">
                                {logItem.error}
                              </div>
                            )}
                          </div>
                          <Badge variant={badgeVariant} className="shrink-0">
                            {badgeLabel}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>
          ))}

        {/* Spintax Preview Modal */}
        {previewSpintaxModal && (
          <div
            className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4"
            onClick={() => setPreviewSpintaxModal(false)}
          >
            <div
              className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-2xl p-6 max-w-2xl w-full space-y-4 shadow-md"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-[#D6E2DC]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#E6F6EE] border border-[#B3E2CA] text-[#14213D] flex items-center justify-center">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#14213D]">
                      {isEs ? 'Variaciones Spintax' : 'Spintax Variations'}
                    </h3>
                    <p className="text-[11px] text-[#475D54]">
                      {isEs
                        ? 'Simula las diferentes versiones únicas que recibirá cada prospecto'
                        : 'Preview distinct randomized variations sent to each prospect'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewSpintaxModal(false)}
                  className="text-[#475D54] hover:text-[#14213D] p-1 rounded-lg hover:bg-[#ECF2EF] transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!hasSpintax(activeVariant?.body || '') ? (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-3">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="text-xs font-bold text-amber-900">
                        {isEs
                          ? 'No se detectó sintaxis Spintax en este correo'
                          : 'No Spintax syntax detected'}
                      </div>
                      <p className="text-[11px] text-amber-800/90 leading-relaxed">
                        {isEs
                          ? 'El Spintax te permite alternar saludos y frases para que cada correo enviado sea único y no caiga en spam. Por ejemplo: {Hola|Qué tal|Espero que todo vaya bien}.'
                          : 'Spintax lets you randomize greetings and sentences so each email is unique. For example: {Hi|Hello|Hey}.'}
                      </p>
                    </div>
                  </div>
                  {!isReadOnly && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (isReadOnly) return;
                          handleAddSpintaxToBody();
                          if (activeVariant) {
                            const newBody = generateSpintax(activeVariant.body, language);
                            setSpintaxPreviews(resolveVariations(newBody, 3));
                          }
                        }}
                        className="px-3.5 py-2 bg-[#14213D] hover:bg-[#1D2F54] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {isEs
                            ? 'Aplicar Spintax Automático a este correo'
                            : 'Apply Auto Spintax Now'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3 max-h-[360px] overflow-y-auto pr-1">
                  {spintaxPreviews.map((sample, i) => (
                    <div
                      key={i}
                      className="bg-[#F5F8F6] border border-[#D6E2DC] p-4 rounded-xl space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-[#14213D] font-mono tabular-nums font-semibold uppercase">
                          {isEs ? `Variación #${i + 1}:` : `Variation #${i + 1}:`}
                        </span>
                        <span className="text-[10px] text-[#475D54] font-mono">
                          {isEs ? 'Muestra generada' : 'Generated sample'}
                        </span>
                      </div>
                      <p className="text-xs text-[#14213D] whitespace-pre-wrap leading-relaxed font-sans">
                        {sample}
                      </p>
                    </div>
                  ))}
                  <div className="flex justify-between items-center pt-2">
                    <span className="text-[11px] text-[#475D54] font-mono">
                      {isEs
                        ? 'Sintaxis: {opción 1|opción 2|opción 3}'
                        : 'Syntax: {option 1|option 2}'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (activeVariant) {
                          setSpintaxPreviews(resolveVariations(activeVariant.body, 3));
                        }
                      }}
                      className="text-xs font-semibold text-[#14213D] hover:text-[#1D2F54] flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>
                        {isEs ? 'Generar otras muestras aleatorias' : 'Re-roll variations'}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        {/* Lead Import Modal (Google Sheets / CSV) */}
        <LeadImportModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          campaignId={campaign.id}
          onImportSuccess={() => {
            if (onRefreshLeads) onRefreshLeads();
          }}
        />

        {/* Send Real Test Email Modal */}
        <SendTestEmailModal
          isOpen={isTestEmailModalOpen}
          onClose={() => setIsTestEmailModalOpen(false)}
          campaignId={campaign.id}
        />

        {/* Edit Lead Modal */}
        <EditLeadModal
          isOpen={Boolean(editingLead)}
          lead={editingLead}
          onClose={() => setEditingLead(null)}
          onSaved={() => {
            if (onRefreshLeads) onRefreshLeads();
          }}
        />
      </div>
    </div>
  );
}
