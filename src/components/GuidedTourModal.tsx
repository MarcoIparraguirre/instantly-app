'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Server,
  FileSpreadsheet,
  Send,
  Inbox,
  Kanban,
  Lightbulb,
  ShieldBan,
  ExternalLink,
  ListChecks,
} from 'lucide-react';
import { AppTab } from '@/types';
import { useLanguage } from '@/context/LanguageContext';

interface GuidedTourModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTab: (tab: AppTab) => void;
}

interface TourStation {
  id: string;
  stepNumber: number;
  targetTab: AppTab;
  icon: React.ComponentType<{ className?: string }>;
  accentColor: string;
  shortLabelEs: string;
  shortLabelEn: string;
  titleEs: string;
  titleEn: string;
  badgeEs: string;
  badgeEn: string;
  whatItDoesEs: string;
  whatItDoesEn: string;
  stepsEs: string[];
  stepsEn: string[];
  tipEs: string;
  tipEn: string;
}

const TOUR_STATIONS: TourStation[] = [
  {
    id: 'welcome',
    stepNumber: 1,
    targetTab: 'accounts',
    icon: Compass,
    accentColor: 'text-[#14213D] bg-[#E6F6EE] border-[#B3E2CA]',
    shortLabelEs: 'Workspaces y Flujo',
    shortLabelEn: 'Workspaces & Flow',
    titleEs: 'Consola Operativa: Workspaces Multi-Cliente y Búsqueda Rápida',
    titleEn: 'Operations Console: Multi-Client Workspaces & Quick Search',
    badgeEs: 'Inicio Rápido',
    badgeEn: 'Quick Start',
    whatItDoesEs:
      'Sendípides sigue el orden real de operación: Cuentas -> Contactos -> Supresión -> Secuencias -> Bandeja. Cada Workspace aísla casillas, listas, secuencias y bloqueos por cliente o marca, y el buscador superior permite saltar entre vistas en un segundo.',
    whatItDoesEn:
      'Sendípides follows your actual outreach workflow: Accounts -> Contacts -> Suppression -> Sequences -> Inbox. Each Workspace isolates mailboxes, lists, sequences, and suppressions by client, while quick search jumps anywhere in one second.',
    stepsEs: [
      'Abrí el selector de Workspace arriba a la derecha para alternar o crear espacios independientes por cliente.',
      'Seguí el menú lateral izquierdo en orden operativo: Cuentas, Contactos, Supresión, Secuencias y Bandeja.',
      'Usá Buscar en la barra superior (o Ctrl+K) para saltar rápido entre vistas o secuencias activas.',
    ],
    stepsEn: [
      'Open the top-right Workspace switcher to switch or create isolated spaces per client.',
      'Follow the left sidebar in operational order: Accounts, Contacts, Suppression, Sequences, and Inbox.',
      'Use Search in the top bar (or Ctrl+K) to jump straight to any view or active sequence.',
    ],
    tipEs:
      'Creá un Workspace separado por cada cliente o línea comercial para mantener aislados sus dominios remitentes, límites diarios y listas de exclusión.',
    tipEn:
      'Create a separate Workspace per client or product line to isolate sending domains, daily limits, and suppression lists.',
  },
  {
    id: 'accounts',
    stepNumber: 2,
    targetTab: 'accounts',
    icon: Server,
    accentColor: 'text-amber-800 bg-amber-50 border-amber-200',
    shortLabelEs: 'Cuentas y Warmup',
    shortLabelEn: 'Accounts & Warmup',
    titleEs: 'Cuentas Remitentes: OAuth 1-Click, SMTP Manual y Auditoría DNS',
    titleEn: 'Sending Accounts: 1-Click OAuth, Manual SMTP & Live DNS Audit',
    badgeEs: 'Infraestructura & Warmup',
    badgeEn: 'Infrastructure & Warmup',
    whatItDoesEs:
      'Conectá buzones de Google Workspace, Microsoft 365 o SMTP personalizado (con Usuario SMTP dedicado para SES, Resend o Postmark), activá el calentamiento P2P y auditá SPF, DKIM, DMARC, MX y Tracking Domain en vivo.',
    whatItDoesEn:
      'Connect Google Workspace, Microsoft 365, or custom SMTP mailboxes (with dedicated SMTP Username for SES, Resend, or Postmark), run P2P Warmup, and audit SPF, DKIM, DMARC, MX, and Tracking Domain live.',
    stepsEs: [
      'Hacé clic en "Conectar Cuenta" y elegí OAuth 1-Click o la pestaña SMTP Manual.',
      'Abrí "Auditoría DNS" en cualquier casilla para verificar SPF, DKIM, DMARC y probar el handshake SMTP.',
      'Activá Warmup y mantené un límite diario seguro de 30 a 50 envíos por casilla.',
    ],
    stepsEn: [
      'Click "Add Account" and choose 1-Click OAuth or the Manual SMTP tab.',
      'Open "DNS Audit" on any mailbox to verify SPF, DKIM, DMARC, and run a live SMTP check.',
      'Enable Warmup and set a safe daily sending cap between 30 and 50 emails per mailbox.',
    ],
    tipEs:
      'Nunca superes los 40–50 envíos diarios por casilla. Rotar varias casillas con límites moderados protege la reputación de dominio mucho mejor que forzar un solo buzón.',
    tipEn:
      'Keep cold outreach under 40–50 emails/day per mailbox. Rotating multiple mailboxes at moderate volume protects domain reputation.',
  },
  {
    id: 'finder',
    stepNumber: 3,
    targetTab: 'finder',
    icon: FileSpreadsheet,
    accentColor: 'text-[#14213D] bg-[#E6F6EE] border-[#B3E2CA]',
    shortLabelEs: 'Contactos y Origen',
    shortLabelEn: 'Contacts & Origin',
    titleEs: 'Contactos: Importación con Contexto de Origen y Validación Previa',
    titleEn: 'Contacts: Origin-Aware Import & Pre-Save Validation',
    badgeEs: 'Listas & Trazabilidad',
    badgeEn: 'Lists & Provenance',
    whatItDoesEs:
      'Importá CSV o Google Sheets eligiendo columna de Email, variables personalizadas {{tag}} y contexto de origen (país, tipo de audiencia B2B/B2C, fuente y fecha), con pre-chequeo dryRun automático contra la supresión global.',
    whatItDoesEn:
      'Import CSV files or Google Sheets selecting Email, custom {{tag}} variables, and origin context (country, B2B/B2C audience, source, and date), with automatic dryRun deduplication against global suppression.',
    stepsEs: [
      'Pulsá "Importar lista" y pegá la URL pública de Google Sheets o subí tu archivo .CSV.',
      'Mapeá la columna de Email, marcá las variables de personalización y completá el contexto de origen del lote.',
      'Revisá el resumen en el footer (nuevos, excluidos e inválidos) antes de confirmar la importación.',
    ],
    stepsEn: [
      'Click "Import list" and paste a public Google Sheets link or upload a .CSV file.',
      'Map the Email column, choose personalization variables, and fill in the batch origin context.',
      'Check the sticky footer validation summary (new, suppressed, invalid) before confirming import.',
    ],
    tipEs:
      'Filtrá luego en Contactos por origen, país o audiencia para segmentar cada lote y ver el contexto del prospecto directamente desde Bandeja.',
    tipEn:
      'Filter Contacts by origin, country, or audience later and inspect prospect context directly inside Inbox threads.',
  },
  {
    id: 'suppression',
    stepNumber: 4,
    targetTab: 'suppression',
    icon: ShieldBan,
    accentColor: 'text-rose-800 bg-rose-50 border-rose-200',
    shortLabelEs: 'Supresión Global',
    shortLabelEn: 'Global Suppression',
    titleEs: 'Supresión Global: Control de Bajas, Dominios y Borrado GDPR',
    titleEn: 'Global Suppression: Opt-Outs, Domain Blocks & GDPR Erasure',
    badgeEs: 'Cumplimiento & Protección',
    badgeEn: 'Compliance & Guardrails',
    whatItDoesEs:
      'Centraliza emails y dominios bloqueados. Toda exclusión registrada impide el envío en todas las secuencias actuales y futuras y marca automáticamente como Baja a los contactos activos coincidentes.',
    whatItDoesEn:
      'Centralizes blocked emails and domains. Every rule prevents outreach across all current and future sequences and propagates unsubscribe status to matching active contacts.',
    stepsEs: [
      'Usá "Alta rápida" o "Lista masiva" para bloquear direcciones individuales o dominios completos (ej: competidor.com).',
      'Cambiá a "Verificar bloqueo" para consultar en vivo si un email o dominio ya está bloqueado en cualquier workspace.',
      'Si necesitás anonimizar datos personales, usá "Borrado GDPR" desde el header (conserva solo un hash SHA-256).',
    ],
    stepsEn: [
      'Use "Single entry" or "Bulk paste" to suppress individual addresses or entire domains.',
      'Switch to "Global check" to verify live if an email or domain is blocked across any workspace.',
      'For Art. 17 requests, use "GDPR Erase" in the header to remove PII while keeping a SHA-256 block hash.',
    ],
    tipEs:
      'Suprimir un dominio entero protege cuentas sensibles o clientes actuales frente a futuras importaciones con listas distintas.',
    tipEn:
      'Suppressing an entire domain protects existing customers or sensitive accounts across future list imports.',
  },
  {
    id: 'sequences',
    stepNumber: 5,
    targetTab: 'campaigns',
    icon: Send,
    accentColor: 'text-[#14213D] bg-[#ECF2EF] border-[#B3E2CA]',
    shortLabelEs: 'Secuencias y Horarios',
    shortLabelEn: 'Sequences & Windows',
    titleEs: 'Secuencias: Pasos, Variantes A/Z, Ventanas Horarias y Reporte',
    titleEn: 'Sequences: Steps, A/Z Variants, Sending Windows & Logs',
    badgeEs: 'Cadencia & Entregabilidad',
    badgeEn: 'Cadence & Deliverability',
    whatItDoesEs:
      'Armá secuencias multietapa con esperas en días, pesos A/Z, detector anti-spam, Spintax, Vista Previa Desktop/Móvil con datos reales y ventanas horarias estrictas por día, franja, zona horaria y rotación de casillas.',
    whatItDoesEn:
      'Build multi-step follow-ups, weighted A/Z variants, live anti-spam checks, Spintax, Desktop/Mobile Preview with real lead data, and strict sending windows by day, time range, timezone, and mailbox rotation.',
    stepsEs: [
      'En "1. Leads" revisá tus destinatarios y contexto; en "2. Secuencias" redactá cada paso y probalo en "Vista Previa en Vivo".',
      'En "3. Horarios" definí días hábiles, franja horaria, zona horaria y ritmo entre lotes.',
      'En "4. Opciones" elegí las casillas activas, modo texto plano y corte automático al responder del mismo dominio.',
    ],
    stepsEn: [
      'Review recipients and origin in "1. Leads", then draft steps and test variants in "2. Sequences -> Live Preview".',
      'Set active days, time window, timezone, and batch pacing in "3. Schedule".',
      'Choose active mailboxes, plain-text mode, and stop-on-domain-reply in "4. Options".',
    ],
    tipEs:
      'Antes de activar una secuencia en vivo, corré una Simulación para revisar qué contactos quedan cubiertos y ver el detalle por destinatario.',
    tipEn:
      'Before launching live, run a Simulation to verify per-recipient rendering, schedule checks, and suppression skips.',
  },
  {
    id: 'unibox',
    stepNumber: 6,
    targetTab: 'unibox',
    icon: Inbox,
    accentColor: 'text-[#14213D] bg-[#E6F6EE] border-[#B3E2CA]',
    shortLabelEs: 'Bandeja Unificada',
    shortLabelEn: 'Unified Inbox',
    titleEs: 'Bandeja: Respuestas Humanas, Baja en 1 Clic y Pase a CRM',
    titleEn: 'Unified Inbox: Human Replies, 1-Click Unsubscribe & CRM Sync',
    badgeEs: 'Respuestas Centralizadas',
    badgeEn: 'Centralized Replies',
    whatItDoesEs:
      'Separa respuestas humanas reales de rebotes y auto-respuestas OOO mediante sincronización IMAP, muestra el contexto completo del contacto (origen y secuencia) y permite responder, dar de baja en 1 clic o mover a CRM.',
    whatItDoesEn:
      'Separates real human replies from bounces and OOO auto-responders via IMAP sync, surfaces lead origin and sequence context, and lets you reply, unsubscribe in 1 click, or promote to CRM.',
    stepsEs: [
      'Pulsá "Sincronizar IMAP" para traer respuestas recientes y reflejar rebotes automáticamente.',
      'Alterná entre "Humanas", "Sin responder" y "Auto / Reb.", y abrí "Filtros" si necesitás acotar por secuencia o casilla.',
      'Respondé desde el hilo, aplicá baja global inmediata si el contacto no desea recibir más correos, o envialo al CRM.',
    ],
    stepsEn: [
      'Click "Sync IMAP" to pull recent replies and sync bounces back to active sequences.',
      'Switch between "Human", "Awaiting reply", and "Auto / Bnc.", or expand "Filters" by sequence or mailbox.',
      'Reply inside the thread, trigger an immediate 1-click suppression opt-out, or promote to CRM.',
    ],
    tipEs:
      'Al dar de baja desde Bandeja, el compositor se bloquea de inmediato y el email entra en la lista global de supresión.',
    tipEn:
      'Unsubscribing from a thread locks the reply composer immediately and adds the contact to global suppression.',
  },
  {
    id: 'crm',
    stepNumber: 7,
    targetTab: 'crm',
    icon: Kanban,
    accentColor: 'text-[#14213D] bg-[#ECF2EF] border-[#D6E2DC]',
    shortLabelEs: 'CRM y Analíticas',
    shortLabelEn: 'CRM & Analytics',
    titleEs: 'Seguimiento: Pipeline CRM Kanban, Analíticas y Planes SaaS',
    titleEn: 'Tracking: Kanban CRM Pipeline, Analytics & SaaS Plans',
    badgeEs: 'Cierre & Escala',
    badgeEn: 'Pipeline & Scale',
    whatItDoesEs:
      'Convertí respuestas calificadas en oportunidades con Drag & Drop en CRM, medí tasas reales de apertura/respuesta/rebote por casilla en Analíticas y gestioná cupos y facturación desde Facturación.',
    whatItDoesEn:
      'Turn qualified replies into drag-and-drop CRM opportunities, monitor per-mailbox deliverability in Analytics, and manage plan limits from Billing.',
    stepsEs: [
      'Arrastrá las tarjetas entre etapas del pipeline Kanban o registrá tratos manualmente.',
      'Revisá en Analíticas la tasa de rebote por casilla para pausar o ajustar límites a tiempo.',
      'Controlá el uso de casillas y contactos de tu Workspace desde Facturación y Equipo.',
    ],
    stepsEn: [
      'Drag deal cards across Kanban stages or log opportunities manually.',
      'Check per-mailbox bounce rates in Analytics to adjust daily caps early.',
      'Monitor workspace mailbox and lead quotas from Billing and Team.',
    ],
    tipEs:
      'Si la tasa de rebote de una casilla sube por encima del 2%, pausala o bajá su límite diario desde Cuentas antes de reanudar secuencias.',
    tipEn:
      'If a mailbox bounce rate rises above 2%, pause it or lower its daily cap in Accounts before continuing.',
  },
];

export default function GuidedTourModal({
  isOpen,
  onClose,
  onNavigateTab,
}: GuidedTourModalProps) {
  const { language } = useLanguage();
  const isEs = language === 'es';

  const [currentStep, setCurrentStep] = useState(0);
  const onNavigateTabRef = useRef(onNavigateTab);

  useEffect(() => {
    onNavigateTabRef.current = onNavigateTab;
  }, [onNavigateTab]);

  const handleClose = useCallback(() => {
    setCurrentStep(0);
    onClose();
  }, [onClose]);

  const goToStep = useCallback((index: number) => {
    const clamped = Math.max(0, Math.min(TOUR_STATIONS.length - 1, index));
    setCurrentStep(clamped);
    onNavigateTabRef.current(TOUR_STATIONS[clamped].targetTab);
  }, []);

  // Sync first station's live tab only when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => {
      onNavigateTabRef.current(TOUR_STATIONS[0].targetTab);
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen]);

  // Keyboard navigation: ArrowRight, ArrowLeft, Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (e.key === 'Escape') {
          e.preventDefault();
          handleClose();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      } else if (e.key === 'ArrowRight' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (currentStep < TOUR_STATIONS.length - 1) {
          goToStep(currentStep + 1);
        }
      } else if (e.key === 'ArrowLeft' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (currentStep > 0) {
          goToStep(currentStep - 1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, currentStep, goToStep, handleClose]);

  if (!isOpen) return null;

  const station = TOUR_STATIONS[currentStep];
  const StationIcon = station.icon;
  const progressPct = Math.round(((currentStep + 1) / TOUR_STATIONS.length) * 100);
  const isFirst = currentStep === 0;
  const isLast = currentStep === TOUR_STATIONS.length - 1;

  const handleUseModuleNow = () => {
    onNavigateTab(station.targetTab);
    handleClose();
  };

  return (
    <div
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label={isEs ? 'Tour Guiado Interactivo de Sendípides' : 'Sendípides Interactive Guided Tour'}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/75"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-2xl w-full max-w-4xl max-h-[92vh] shadow-md flex flex-col overflow-hidden"
      >
        {/* Top Header + Progress Bar */}
        <div className="px-5 sm:px-6 pt-5 pb-4 border-b border-[#D6E2DC] bg-[#F5F8F6] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#E6F6EE] border border-[#B3E2CA] flex items-center justify-center text-[#14213D] shrink-0">
                <Compass className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm sm:text-base font-bold text-[#14213D] truncate">
                    {isEs ? 'Tour Guiado Interactivo — Sendípides' : 'Interactive Guided Tour — Sendípides'}
                  </h2>
                  <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-bold bg-[#E6F6EE] text-[#14213D] border border-[#B3E2CA] font-mono tabular-nums shrink-0">
                    {isEs
                      ? `Estación ${currentStep + 1} / ${TOUR_STATIONS.length}`
                      : `Station ${currentStep + 1} / ${TOUR_STATIONS.length}`}
                  </span>
                </div>
                <p className="text-[11px] text-[#475D54] truncate">
                  {isEs
                    ? 'Navega por cada estación para ver el módulo en vivo detrás del recorrido.'
                    : 'Step through each station to preview the live module behind the tour.'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono tabular-nums font-bold text-[#14213D] bg-[#ECF2EF] border border-[#D6E2DC] px-2.5 py-1 rounded-lg">
                {progressPct}%
              </span>
              <button
                type="button"
                onClick={handleClose}
                aria-label={isEs ? 'Cerrar tour' : 'Close tour'}
                className="p-1.5 rounded-lg text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF] transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Visual Progress Bar */}
          <div className="w-full h-1.5 bg-[#ECF2EF] border border-[#D6E2DC] rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300 bg-[#0D9E59]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Body: Clickable Station Sidebar + Active Station Detail */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Station List Sidebar */}
          <aside className="md:w-64 shrink-0 bg-[#F5F8F6] border-b md:border-b-0 md:border-r border-[#D6E2DC] p-3 overflow-x-auto md:overflow-y-auto flex md:flex-col gap-1.5">
            <div className="hidden md:flex items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#475D54]">
              <span>{isEs ? 'Estaciones del Recorrido' : 'Tour Stations'}</span>
              <span className="font-mono tabular-nums">
                {currentStep + 1}/{TOUR_STATIONS.length}
              </span>
            </div>

            {TOUR_STATIONS.map((item, idx) => {
              const Icon = item.icon;
              const isActive = idx === currentStep;
              const isVisited = idx < currentStep;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => goToStep(idx)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition cursor-pointer shrink-0 md:w-full ${
                    isActive
                      ? 'bg-[#E6F6EE]/65 border border-[#B3E2CA] text-[#14213D]'
                      : 'border border-transparent text-[#475D54] hover:text-[#14213D] hover:bg-[#ECF2EF]'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] font-mono tabular-nums font-bold shrink-0 ${
                      isActive
                        ? 'bg-[#14213D] text-white'
                        : isVisited
                          ? 'bg-[#E6F6EE] text-[#14213D] border border-[#B3E2CA]'
                          : 'bg-white border border-[#D6E2DC] text-[#475D54]'
                    }`}
                  >
                    {isVisited ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <span>{item.stepNumber}</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Icon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isActive ? 'text-[#14213D]' : 'text-[#475D54]'
                        }`}
                      />
                      <span className="text-xs font-semibold truncate">
                        {isEs ? item.shortLabelEs : item.shortLabelEn}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Main Station Content */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-white">
            {/* Station Title Header */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg border ${station.accentColor}`}
                >
                  <StationIcon className="w-3.5 h-3.5" />
                  <span>{isEs ? station.badgeEs : station.badgeEn}</span>
                </span>
                <span className="text-[10px] font-mono text-[#475D54] bg-[#ECF2EF] border border-[#D6E2DC] px-2 py-1 rounded-lg">
                  {isEs ? 'Vista activa:' : 'Active tab:'} {station.targetTab}
                </span>
              </div>

              <h3 className="text-lg sm:text-xl font-bold text-[#14213D] leading-snug">
                {isEs ? station.titleEs : station.titleEn}
              </h3>
            </div>

            {/* What this module does (flat prose) */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#14213D]">
                {isEs ? '¿Qué hace este módulo?' : 'What does this module do?'}
              </div>
              <p className="text-xs sm:text-sm text-[#14213D]/90 leading-relaxed">
                {isEs ? station.whatItDoesEs : station.whatItDoesEn}
              </p>
            </div>

            {/* Step-by-step usage (divider instead of nested card) */}
            <div className="pt-4 border-t border-[#D6E2DC] space-y-3">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#475D54]">
                <ListChecks className="w-4 h-4" />
                <span>{isEs ? 'Cómo usarlo paso a paso' : 'How to use it step-by-step'}</span>
              </div>

              <ol className="space-y-2.5">
                {(isEs ? station.stepsEs : station.stepsEn).map((stepText, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 text-xs sm:text-[13px] text-[#475D54] leading-relaxed"
                  >
                    <span className="w-5 h-5 rounded-lg bg-[#E6F6EE] border border-[#B3E2CA] text-[#14213D] font-mono tabular-nums font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span className="text-[#14213D]">{stepText}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Expert Tip (single flat callout without inner icon box) */}
            <div className="pt-4 border-t border-[#D6E2DC] flex items-start gap-2.5 text-xs">
              <Lightbulb className="w-4 h-4 text-[#0D9E59] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#14213D]">
                  {isEs ? 'Recomendación operativa' : 'Operational tip'}
                </div>
                <p className="text-[#475D54] leading-relaxed">
                  {isEs ? station.tipEs : station.tipEn}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="px-5 sm:px-6 py-4 border-t border-[#D6E2DC] bg-[#F5F8F6] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={isFirst}
              onClick={() => goToStep(currentStep - 1)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-[#ECF2EF] disabled:opacity-40 disabled:pointer-events-none border border-[#D6E2DC] text-xs font-semibold text-[#14213D] transition cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{isEs ? 'Anterior' : 'Previous'}</span>
            </button>

            <span className="hidden lg:inline-flex items-center gap-1.5 text-[11px] text-[#475D54] font-mono">
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#D6E2DC] text-[#14213D]">
                ←
              </kbd>
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#D6E2DC] text-[#14213D]">
                →
              </kbd>
              <span>{isEs ? 'Navegar' : 'Navigate'}</span>
              <span>•</span>
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-[#D6E2DC] text-[#14213D]">
                ESC
              </kbd>
              <span>{isEs ? 'Cerrar' : 'Close'}</span>
            </span>
          </div>

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={handleUseModuleNow}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 border border-[#B3E2CA] text-[#14213D] text-xs font-bold transition cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{isEs ? 'Ir a usar este módulo ahora' : 'Go use this module now'}</span>
            </button>

            {!isLast ? (
              <button
                type="button"
                onClick={() => goToStep(currentStep + 1)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14213D] hover:bg-[#1D2F54] text-white text-xs font-bold shadow-sm transition cursor-pointer"
              >
                <span>{isEs ? 'Siguiente' : 'Next'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleClose}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#14213D] hover:bg-[#1D2F54] text-white text-xs font-bold shadow-sm transition cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isEs ? 'Finalizar Tour' : 'Finish Tour'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
