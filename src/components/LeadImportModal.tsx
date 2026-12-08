'use client';

import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import {
  X,
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Layers,
  CheckSquare,
  Square,
  ArrowLeft,
  ArrowRight,
  FileText,
  Mail,
} from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { Campaign, Lead } from '@/types';
import { GoogleSheetsService } from '@/core/services/GoogleSheetsService';
import { normalizeCountryInput } from '@/core/services/LeadContextValidator';
import { MetricStrip } from '@/components/ui/MetricStrip';
import { DismissibleBanner } from '@/components/ui/Notice';
import MarketReviewNotice from './MarketReviewNotice';

interface LeadImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  campaignId: string;
  campaigns?: Campaign[];
  onImportSuccess: (newLeads: Lead[], detectedColumns: string[]) => void;
}

interface SyncSummary {
  newAddedCount: number;
  updatedPendingCount: number;
  skippedSentCount: number;
  skippedSuppressedCount: number;
  totalProcessed: number;
  selectedColumns: string[];
}

interface DryRunPreview {
  totalRows: number;
  invalidEmailCount: number;
  duplicateInFileCount: number;
  newAddedCount: number;
  updatedPendingCount: number;
  skippedSentCount: number;
  skippedSuppressedCount: number;
  suppressedSample: string[];
  quota?: { allowed: boolean; error?: string; status?: number };
}

export default function LeadImportModal({
  isOpen,
  onClose,
  campaignId,
  campaigns,
  onImportSuccess,
}: LeadImportModalProps) {
  const { language } = useLanguage();
  const { currentWorkspace } = useAuth();
  const { showToast } = useFeedback();
  const isEs = language === 'es';
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [selectedCampaignOverride, setSelectedCampaignOverride] = useState<string | null>(null);
  const targetCampaignId = selectedCampaignOverride ?? (campaignId || campaigns?.[0]?.id || '');

  const [activeTab, setActiveTab] = useState<'sheets' | 'csv'>('sheets');
  const [wizardStep, setWizardStep] = useState<'source' | 'columns' | 'done'>('source');

  // Source Step states
  const [sheetUrl, setSheetUrl] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState('');
  const [showRawCsvInput, setShowRawCsvInput] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Parsed Preview & Column Selection states
  const [parsedRows, setParsedRows] = useState<Record<string, string>[]>([]);
  const [detectedColumns, setDetectedColumns] = useState<string[]>([]);
  const [emailColumn, setEmailColumn] = useState<string>('');
  const [countryColumn, setCountryColumn] = useState<string>('');
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [countryCode, setCountryCode] = useState('');
  const [audienceType, setAudienceType] = useState('');
  const [sourceDescription, setSourceDescription] = useState('');
  const [collectedAt, setCollectedAt] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');

  // Status states
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isCheckingDryRun, setIsCheckingDryRun] = useState(false);
  const [dryRunPreview, setDryRunPreview] = useState<DryRunPreview | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<SyncSummary | null>(null);

  const resetModalState = useCallback(() => {
    setWizardStep('source');
    setSelectedCampaignOverride(null);
    setDryRunPreview(null);
    setErrorMsg(null);
    setSyncSummary(null);
    setParsedRows([]);
    setDetectedColumns([]);
    setSelectedColumns([]);
    setEmailColumn('');
    setCountryColumn('');
    setCountryCode('');
    setAudienceType('');
    setSourceDescription('');
    setCollectedAt('');
    setEvidenceNote('');
  }, []);

  const handleClose = useCallback(() => {
    resetModalState();
    onClose();
  }, [resetModalState, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const closeBtn = dialogRef.current?.querySelector<HTMLElement>('button[data-close-dialog="true"]');
    closeBtn?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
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
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen, handleClose]);

  const runDryRunPreview = useCallback(
    async (signal?: AbortSignal) => {
      const resolvedCampaignId = targetCampaignId || campaignId;
      if (!resolvedCampaignId || !emailColumn || parsedRows.length === 0) return;

      setIsCheckingDryRun(true);
      try {
        const res = await fetch('/api/leads/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal,
          body: JSON.stringify({
            dryRun: true,
            campaignId: resolvedCampaignId,
            workspaceId: currentWorkspace.id,
            rows: parsedRows,
            emailColumn,
            selectedColumns,
            ...(countryColumn ? { countryColumn } : {}),
            processingContext: {
              countryCode,
              audienceType,
              source: sourceDescription,
              collectedAt,
              evidenceNote,
            },
          }),
        });
        const data = await res.json();
        if (res.ok && data.dryRun) {
          setDryRunPreview({
            totalRows: data.totalRows ?? parsedRows.length,
            invalidEmailCount: data.invalidEmailCount ?? 0,
            duplicateInFileCount: data.duplicateInFileCount ?? 0,
            newAddedCount: data.newAddedCount ?? 0,
            updatedPendingCount: data.updatedPendingCount ?? 0,
            skippedSentCount: data.skippedSentCount ?? 0,
            skippedSuppressedCount: data.skippedSuppressedCount ?? 0,
            suppressedSample: Array.isArray(data.suppressedSample) ? data.suppressedSample : [],
            quota: data.quota,
          });
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setDryRunPreview(null);
        }
      } finally {
        if (!signal?.aborted) {
          setIsCheckingDryRun(false);
        }
      }
    },
    [
      targetCampaignId,
      campaignId,
      currentWorkspace.id,
      parsedRows,
      emailColumn,
      selectedColumns,
      countryColumn,
      countryCode,
      audienceType,
      sourceDescription,
      collectedAt,
      evidenceNote,
    ]
  );

  useEffect(() => {
    if (
      !isOpen ||
      wizardStep !== 'columns' ||
      parsedRows.length === 0 ||
      !emailColumn ||
      !(targetCampaignId || campaignId)
    ) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void runDryRunPreview(controller.signal);
    }, 250);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [isOpen, wizardStep, parsedRows.length, emailColumn, targetCampaignId, campaignId, runDryRunPreview]);

  if (!isOpen) return null;

  // Transition to Step 2 with rows & detected columns
  const prepareColumnSelection = (
    rows: Record<string, string>[],
    cols: string[],
    suggestedEmailCol?: string,
    source?: string
  ) => {
    const sheetsService = new GoogleSheetsService();
    const finalCols = cols.length > 0 ? cols : sheetsService.getDetectedColumns(rows);
    const detectedEmail = suggestedEmailCol || sheetsService.detectEmailColumn(finalCols, rows);

    setParsedRows(rows);
    setDetectedColumns(finalCols);
    setEmailColumn(detectedEmail);
    setSelectedColumns(finalCols);
    setSourceDescription(source || '');
    setErrorMsg(null);
    setWizardStep('columns');
  };

  // Option A: Read Public Google Sheet -> Step 2
  const handleFetchSheetPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sheetUrl.trim()) return;

    setIsLoadingPreview(true);
    setErrorMsg(null);

    try {
      const effectiveCampaignId = targetCampaignId || campaignId || campaigns?.[0]?.id || '';
      const res = await fetch('/api/leads/sheets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sheetUrlOrId: sheetUrl.trim(),
          campaignId: effectiveCampaignId,
          workspaceId: currentWorkspace.id,
          previewOnly: true,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.error ||
            (isEs ? 'Error al leer la hoja de Google Sheets' : 'Failed to read Google Sheet')
        );
      }

      prepareColumnSelection(
        data.rows || [],
        data.detectedColumns || [],
        data.suggestedEmailColumn,
        isEs ? 'Importación de Google Sheets' : 'Google Sheets import'
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error leyendo Google Sheet');
    } finally {
      setIsLoadingPreview(false);
    }
  };

  // Option B: Read Uploaded CSV File or Pasted CSV Text -> Step 2
  const processCsvString = (rawContent: string, fileName?: string) => {
    setErrorMsg(null);
    try {
      const sheetsService = new GoogleSheetsService();
      const rows = sheetsService.parseCsvToRecords(rawContent);
      if (rows.length === 0) {
        throw new Error(
          isEs
            ? 'El archivo CSV no contiene filas válidas. Asegúrate de incluir una primera fila con los nombres de las columnas y al menos una fila de datos.'
            : 'CSV file has no valid rows. Include a header row and at least 1 data row.'
        );
      }
      const cols = sheetsService.getDetectedColumns(rows);
      if (fileName) setUploadedFileName(fileName);
      setCsvText(rawContent);
      prepareColumnSelection(
        rows,
        cols,
        undefined,
        fileName || (isEs ? 'Importación CSV' : 'CSV import')
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al procesar el archivo CSV');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = String(event.target?.result || '');
      processCsvString(content, file.name);
    };
    reader.onerror = () => {
      setErrorMsg(
        isEs ? 'No se pudo leer el archivo seleccionado.' : 'Could not read selected file.'
      );
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleDropFile = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = String(event.target?.result || '');
      processCsvString(content, file.name);
    };
    reader.readAsText(file, 'UTF-8');
  };

  const toggleColumnSelection = (col: string) => {
    setSelectedColumns((prev) =>
      prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]
    );
  };

  const handleSelectAllColumns = () => {
    setSelectedColumns([...detectedColumns]);
  };

  const handleDeselectAllColumns = () => {
    setSelectedColumns([]);
  };

  // Step 2 -> Final Sync to backend
  const handleSyncLeads = async () => {
    const resolvedCampaignId = targetCampaignId || campaignId;
    if (!resolvedCampaignId) {
      setErrorMsg(
        isEs
          ? 'Seleccioná una secuencia de destino para importar los contactos.'
          : 'Please select a target sequence before importing.'
      );
      return;
    }
    if (!emailColumn) {
      setErrorMsg(
        isEs
          ? 'Selecciona cuál es la columna que contiene el Email de los destinatarios.'
          : 'Please select the column containing recipient Email addresses.'
      );
      return;
    }

    setIsSyncing(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/leads/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: resolvedCampaignId,
          workspaceId: currentWorkspace.id,
          rows: parsedRows,
          emailColumn,
          selectedColumns,
          ...(countryColumn ? { countryColumn } : {}),
          processingContext: {
            countryCode,
            audienceType,
            source: sourceDescription,
            collectedAt,
            evidenceNote,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || (isEs ? 'Error al sincronizar contactos' : 'Error syncing contacts'));
      }

      const summary: SyncSummary = {
        newAddedCount: data.newAddedCount ?? 0,
        updatedPendingCount: data.updatedPendingCount ?? 0,
        skippedSentCount: data.skippedSentCount ?? 0,
        skippedSuppressedCount: data.skippedSuppressedCount ?? 0,
        totalProcessed: data.totalProcessed ?? 0,
        selectedColumns: data.selectedColumns || selectedColumns,
      };
      setSyncSummary(summary);
      setWizardStep('done');

      showToast({
        title: isEs ? 'Contactos sincronizados' : 'Contacts synchronized',
        description: isEs
          ? `+${summary.newAddedCount} nuevos, ${summary.updatedPendingCount} actualizados, ${summary.skippedSuppressedCount} excluidos`
          : `+${summary.newAddedCount} added, ${summary.updatedPendingCount} updated, ${summary.skippedSuppressedCount} excluded`,
        variant: 'success',
      });

      if (data.leads && Array.isArray(data.leads)) {
        onImportSuccess(data.leads, data.selectedColumns || selectedColumns);
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : isEs
            ? 'Error al sincronizar contactos'
            : 'Error syncing contacts';
      setErrorMsg(msg);
      showToast({
        title: isEs ? 'Error al sincronizar contactos' : 'Sync failed',
        description: msg,
        variant: 'error',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const resolvedCountryCodes = (() => {
    if (countryColumn) {
      const set = new Set<string>();
      for (const row of parsedRows) {
        const rawVal = row[countryColumn];
        const norm = typeof rawVal === 'string' ? normalizeCountryInput(rawVal) : undefined;
        if (norm) set.add(norm);
        else if (countryCode) set.add(countryCode);
        else set.add('UNKNOWN');
      }
      if (set.size > 0) return Array.from(set);
    }
    return [countryCode || 'UNKNOWN'];
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      onClick={handleClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border border-[#D6E2DC] text-[#14213D] rounded-2xl w-full max-w-3xl overflow-hidden shadow-md flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-[#D6E2DC] flex items-center justify-between bg-[#F5F8F6] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#E6F6EE] border border-[#B3E2CA] text-[#14213D] flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id={titleId} className="text-base font-bold text-[#14213D]">
                  {isEs
                    ? 'Importar y Sincronizar Contactos'
                    : 'Import & Sync Contacts Database'}
                </h2>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-lg bg-[#E6F6EE] text-[#14213D] border border-[#B3E2CA]">
                  {wizardStep === 'source'
                    ? isEs
                      ? 'Paso 1 de 2: Origen'
                      : 'Step 1 of 2: Source'
                    : wizardStep === 'columns'
                      ? isEs
                        ? 'Paso 2 de 2: Elegir Columnas'
                        : 'Step 2 of 2: Select Columns'
                      : isEs
                        ? 'Sincronizado'
                        : 'Synced'}
                </span>
              </div>
              <p className="text-xs text-[#475D54] mt-0.5">
                {isEs
                  ? 'Conectá tu Google Sheets público o subí un archivo .CSV y elegí exactamente qué columnas usar en tu secuencia.'
                  : 'Connect a public Google Sheet or upload a .CSV file and choose which columns to use in your campaign.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-close-dialog="true"
            aria-label={isEs ? 'Cerrar modal' : 'Close modal'}
            onClick={handleClose}
            className="text-[#475D54] hover:text-[#14213D] p-2 rounded-lg hover:bg-[#ECF2EF] transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* STEP 1: CHOOSE SOURCE (GOOGLE SHEETS OR CSV FILE) */}
        {wizardStep === 'source' && (
          <>
            {/* Tab Switcher */}
            <div className="flex border-b border-[#D6E2DC] px-6 bg-[#ECF2EF]/60 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('sheets');
                  setErrorMsg(null);
                }}
                className={`py-3.5 px-4 font-semibold text-xs border-b-2 flex items-center gap-2 transition cursor-pointer ${
                  activeTab === 'sheets'
                    ? 'border-[#14213D] text-[#14213D]'
                    : 'border-transparent text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>
                  {isEs ? 'Opción 1: Google Sheets Público' : 'Option 1: Public Google Sheets'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('csv');
                  setErrorMsg(null);
                }}
                className={`py-3.5 px-4 font-semibold text-xs border-b-2 flex items-center gap-2 transition cursor-pointer ${
                  activeTab === 'csv'
                    ? 'border-[#14213D] text-[#14213D]'
                    : 'border-transparent text-[#475D54] hover:text-[#14213D]'
                }`}
              >
                <Upload className="w-4 h-4" />
                <span>{isEs ? 'Opción 2: Subir Archivo .CSV' : 'Option 2: Upload .CSV File'}</span>
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* TAB 1: GOOGLE SHEETS */}
              {activeTab === 'sheets' && (
                <form onSubmit={handleFetchSheetPreview} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#14213D] block">
                      {isEs
                        ? 'Enlace público de Google Sheets'
                        : 'Public Google Sheet URL'}
                    </label>
                    <p className="text-[11px] text-[#475D54]">
                      {isEs
                        ? 'Compartí la hoja como "Cualquier persona con el enlace (Lector)". Al volver a sincronizar, solo se agregan filas nuevas sin reenviar a contactos previos.'
                        : 'Share the sheet as "Anyone with the link (Viewer)". Re-syncing only queues new rows without repeating already sent contacts.'}
                    </p>
                    <input
                      type="url"
                      required
                      value={sheetUrl}
                      onChange={(e) => setSheetUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/1X7c.../edit#gid=0"
                      className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg px-4 py-2.5 text-xs text-[#14213D] placeholder-[#475D54]/70 focus:outline-none transition font-mono"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={isLoadingPreview || !sheetUrl.trim()}
                      className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-50 text-white font-semibold text-xs px-5 py-2.5 rounded-lg transition cursor-pointer"
                    >
                      {isLoadingPreview ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>
                            {isEs
                              ? 'Leyendo columnas de la hoja...'
                              : 'Reading sheet columns...'}
                          </span>
                        </>
                      ) : (
                        <>
                          <span>
                            {isEs
                              ? 'Leer Hoja y Elegir Columnas'
                              : 'Read Sheet & Choose Columns'}
                          </span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 2: UPLOAD CSV FILE */}
              {activeTab === 'csv' && (
                <div className="space-y-4">
                  {/* File Drag & Drop Zone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDropFile}
                    onClick={() => fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-xl p-8 text-center transition cursor-pointer flex flex-col items-center justify-center gap-3 ${
                      isDragging
                        ? 'border-[#14213D] bg-[#E6F6EE]/40'
                        : 'border-[#D6E2DC] hover:border-[#14213D]/60 bg-[#F5F8F6] hover:bg-[#ECF2EF]/60'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.txt"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <div className="w-12 h-12 rounded-xl bg-[#E6F6EE] border border-[#B3E2CA] text-[#14213D] flex items-center justify-center">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-[#14213D]">
                        {uploadedFileName
                          ? `${isEs ? 'Archivo cargado:' : 'Loaded file:'} ${uploadedFileName}`
                          : isEs
                            ? 'Hacé clic para seleccionar un archivo .CSV o arrastralo acá'
                            : 'Click to select a .CSV file or drag and drop it here'}
                      </p>
                      <p className="text-[11px] text-[#475D54]">
                        {isEs
                          ? 'Soporta archivos CSV exportados de Excel o Google Sheets (separados por comas o punto y coma).'
                          : 'Supports CSV files exported from Excel or Google Sheets (comma or semicolon separated).'}
                      </p>
                    </div>
                    <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#14213D] bg-[#E6F6EE] border border-[#6E8279]/50 px-3.5 py-1.5 rounded-lg">
                      <FileText className="w-3.5 h-3.5" />
                      {isEs ? 'Examinar archivo .CSV en mi equipo' : 'Browse .CSV file'}
                    </span>
                  </div>

                  {/* Optional Manual CSV Text Paste Toggle */}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowRawCsvInput(!showRawCsvInput)}
                      className="text-[11px] text-[#475D54] hover:text-[#14213D] underline cursor-pointer"
                    >
                      {showRawCsvInput
                        ? isEs
                          ? 'Ocultar cuadro de texto manual'
                          : 'Hide manual text box'
                        : isEs
                          ? '¿Preferís pegar el texto CSV manualmente?'
                          : 'Prefer to paste CSV text manually?'}
                    </button>

                    {showRawCsvInput && (
                      <div className="mt-3 space-y-3">
                        <textarea
                          rows={5}
                          value={csvText}
                          onChange={(e) => setCsvText(e.target.value)}
                          placeholder={
                            'MAIL, Nombre, Empresa, DOLOR, ASUNTO\ncontacto@empresa.com, Juan, Acme, Demora en entregas, Propuesta para Acme'
                          }
                          className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] focus:bg-white rounded-lg p-3 text-xs font-mono text-[#14213D] placeholder-[#475D54]/70 focus:outline-none leading-relaxed transition"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => processCsvString(csvText, 'Texto CSV Manual')}
                            disabled={!csvText.trim()}
                            className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1D2F54] disabled:opacity-50 text-white font-semibold text-xs px-4 py-2 rounded-lg transition cursor-pointer"
                          >
                            <span>
                              {isEs
                                ? 'Analizar Texto y Elegir Columnas'
                                : 'Parse Text & Choose Columns'}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {errorMsg && (
                <DismissibleBanner
                  variant="error"
                  onDismiss={() => setErrorMsg(null)}
                  closeLabel={isEs ? 'Cerrar aviso' : 'Dismiss'}
                >
                  <div className="space-y-0.5">
                    <div className="font-bold">{isEs ? 'Aviso de lectura' : 'Read notice'}</div>
                    <div className="text-[11px] leading-relaxed">{errorMsg}</div>
                  </div>
                </DismissibleBanner>
              )}
            </div>
          </>
        )}

        {/* STEP 2: TARGET SEQUENCE, EMAIL COLUMN, VARIABLES & ORIGIN CONTEXT */}
        {wizardStep === 'columns' && (
          <>
            <div className="p-6 overflow-y-auto space-y-5 flex-1 min-h-0">
            {/* Top summary strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D6E2DC] text-xs">
              <div>
                <span className="font-bold text-[#14213D] font-mono tabular-nums">
                  {parsedRows.length}
                </span>{' '}
                <span className="text-[#475D54]">
                  {isEs ? 'filas leídas' : 'rows detected'}
                </span>
                <span className="mx-2 text-[#6E8279]">·</span>
                <span className="font-bold text-[#14213D] font-mono tabular-nums">
                  {detectedColumns.length}
                </span>{' '}
                <span className="text-[#475D54]">
                  {isEs ? 'columnas' : 'columns'}
                </span>
              </div>
              <span className="text-[11px] text-[#475D54]">
                {isEs
                  ? 'Las direcciones en lista global de supresión serán excluidas automáticamente.'
                  : 'Addresses in the global suppression list will be skipped automatically.'}
              </span>
            </div>

            {/* 1. Target Sequence (if selecting globally) + Mandatory Email Column */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 bg-[#F5F8F6] border border-[#D6E2DC] rounded-xl p-4">
              {campaigns && campaigns.length > 0 && (
                <div className="space-y-1">
                  <label htmlFor="lead-import-campaign" className="text-xs font-bold text-[#14213D] block">
                    {isEs ? 'Secuencia destino *' : 'Target sequence *'}
                  </label>
                  <select
                    id="lead-import-campaign"
                    value={targetCampaignId}
                    onChange={(e) => setSelectedCampaignOverride(e.target.value)}
                    className="w-full bg-white border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                  >
                    <option value="">
                      {isEs ? 'Seleccionar secuencia...' : 'Select sequence...'}
                    </option>
                    {campaigns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={`space-y-1 ${!campaigns || campaigns.length === 0 ? 'sm:col-span-2' : ''}`}>
                <label htmlFor="lead-import-email-col" className="text-xs font-bold text-[#14213D] block">
                  {isEs ? 'Columna con Email *' : 'Email column *'}
                </label>
                <select
                  id="lead-import-email-col"
                  value={emailColumn}
                  onChange={(e) => setEmailColumn(e.target.value)}
                  className="w-full bg-white border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs font-mono text-[#14213D] focus:outline-none"
                >
                  {detectedColumns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
                {parsedRows[0] && emailColumn && (
                  <p className="text-[11px] text-[#475D54] truncate">
                    {isEs ? 'Fila 1:' : 'Row 1:'}{' '}
                    <span className="font-mono text-[#14213D] font-semibold">
                      {parsedRows[0][emailColumn] || '(vacío)'}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* 2. Variables Checkboxes (no nested scroll container) */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-[#14213D] flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#14213D]" />
                    <span>
                      {isEs
                        ? 'Columnas y variables a importar'
                        : 'Columns & template variables to import'}
                    </span>
                  </h3>
                  <p className="text-[11px] text-[#475D54] mt-0.5">
                    {isEs
                      ? 'Las columnas marcadas estarán disponibles como {{Variable}} en la secuencia.'
                      : 'Checked columns will be available as {{Variable}} tags in the sequence.'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleSelectAllColumns}
                    className="text-[11px] text-[#143326] bg-[#E6F6EE] hover:bg-[#B3E2CA]/55 border border-[#B3E2CA] px-2.5 py-1 rounded-lg transition cursor-pointer font-semibold"
                  >
                    {isEs ? 'Marcar todas' : 'Select all'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDeselectAllColumns}
                    className="text-[11px] text-[#475D54] hover:text-[#14213D] bg-white hover:bg-[#ECF2EF] border border-[#D6E2DC] px-2.5 py-1 rounded-lg transition cursor-pointer"
                  >
                    {isEs ? 'Desmarcar todas' : 'Deselect all'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {detectedColumns.map((col) => {
                  const isChecked = selectedColumns.includes(col);
                  const isEmailCol = col === emailColumn;
                  const sampleVal =
                    parsedRows.find((r) => (r[col] || '').trim().length > 0)?.[col] || '';

                  return (
                    <button
                      key={col}
                      type="button"
                      onClick={() => toggleColumnSelection(col)}
                      className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-left transition cursor-pointer ${
                        isChecked
                          ? 'bg-[#E6F6EE]/50 border-[#0D9E59] text-[#14213D]'
                          : 'bg-white border-[#D6E2DC] text-[#475D54] hover:border-[#6E8279]'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {isChecked ? (
                          <CheckSquare className="w-4 h-4 text-[#0D9E59]" />
                        ) : (
                          <Square className="w-4 h-4 text-[#6E8279]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold truncate">
                            {`{{${col}}}`}
                          </span>
                          {isEmailCol && (
                            <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 bg-[#14213D] text-white rounded">
                              Email
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-[#475D54] truncate mt-0.5" title={sampleVal}>
                          {sampleVal ? `Ej: ${sampleVal}` : '—'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Batch Origin Context (below mandatory email/columns) */}
            <section className="border-t border-[#D6E2DC] pt-4 space-y-3">
              <div>
                <h3 className="text-xs font-bold text-[#14213D]">
                  {isEs ? 'Contexto de origen del lote (opcional)' : 'Batch origin context (optional)'}
                </h3>
                <p className="text-[11px] leading-relaxed text-[#475D54] mt-0.5">
                  {isEs
                    ? 'Se guarda en cada contacto para filtrarlo en Contactos y verlo en Bandeja.'
                    : 'Saved on every contact for filtering in Contacts and context in Inbox.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="lead-import-country" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'País por defecto' : 'Default country'}
                  </label>
                  <select
                    id="lead-import-country"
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
                  <label htmlFor="lead-import-audience" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'Tipo de audiencia' : 'Audience type'}
                  </label>
                  <select
                    id="lead-import-audience"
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
                  <label htmlFor="lead-import-source" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'Origen de los datos' : 'Data source'}
                  </label>
                  <input
                    id="lead-import-source"
                    type="text"
                    maxLength={200}
                    value={sourceDescription}
                    onChange={(e) => setSourceDescription(e.target.value)}
                    placeholder={isEs ? 'CRM, evento, formulario...' : 'CRM, event, form...'}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="lead-import-collected-at" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'Fecha de obtención' : 'Date collected'}
                  </label>
                  <input
                    id="lead-import-collected-at"
                    type="date"
                    value={collectedAt}
                    onChange={(e) => setCollectedAt(e.target.value)}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="lead-import-country-column" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'Columna de país por fila (opcional)' : 'Per-row country column (optional)'}
                  </label>
                  <select
                    id="lead-import-country-column"
                    value={countryColumn}
                    onChange={(e) => setCountryColumn(e.target.value)}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none font-mono"
                  >
                    <option value="">
                      {isEs ? 'Usar país por defecto' : 'Use default country'}
                    </option>
                    {detectedColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="lead-import-evidence-note" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'Nota de procedencia (opcional)' : 'Source note (optional)'}
                  </label>
                  <input
                    id="lead-import-evidence-note"
                    type="text"
                    maxLength={1000}
                    value={evidenceNote}
                    onChange={(e) => setEvidenceNote(e.target.value)}
                    placeholder={isEs ? 'Referencia o enlace interno' : 'Internal reference or link'}
                    className="w-full bg-[#F5F8F6] border border-[#D6E2DC] focus:border-[#0D9E59] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                  />
                </div>
              </div>

              <MarketReviewNotice countryCodes={resolvedCountryCodes} isEs={isEs} compact />
            </section>

            {/* 4. Live Table Preview of Selected Columns */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#14213D]">
                  {isEs
                    ? 'Vista previa (primeras 3 filas)'
                    : 'Preview (first 3 rows)'}
                </span>
                <span className="text-[11px] text-[#14213D] font-semibold font-mono tabular-nums">
                  {selectedColumns.length}{' '}
                  {isEs ? 'variables' : 'variables'}
                </span>
              </div>

              <div className="bg-white border border-[#D6E2DC] rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-w-full">
                  <table className="w-full text-left text-[11px] whitespace-nowrap">
                    <thead className="bg-[#ECF2EF] text-[#475D54] border-b border-[#D6E2DC]">
                      <tr>
                        <th className="py-2 px-3 font-bold text-[#14213D]">
                          <span className="inline-flex items-center gap-1.5">
                            <Mail className="w-3.5 h-3.5" />
                            <span>{emailColumn || 'Email'}</span>
                          </span>
                        </th>
                        {selectedColumns
                          .filter((c) => c !== emailColumn)
                          .map((col) => (
                            <th
                              key={col}
                              className="py-2 px-3 font-mono text-[#14213D] border-l border-[#D6E2DC]"
                            >
                              {`{{${col}}}`}
                            </th>
                          ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D6E2DC] text-[#14213D]">
                      {parsedRows.slice(0, 3).map((row, rIdx) => (
                        <tr key={rIdx}>
                          <td className="py-2 px-3 font-mono text-[#14213D] font-medium">
                            {row[emailColumn] || '-'}
                          </td>
                          {selectedColumns
                            .filter((c) => c !== emailColumn)
                            .map((col) => (
                              <td
                                key={col}
                                className="py-2 px-3 max-w-[200px] truncate border-l border-[#D6E2DC] text-[#475D54]"
                                title={row[col] || ''}
                              >
                                {row[col] || '-'}
                              </td>
                            ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* 5. Server Dry-Run Impact Summary */}
            <div className="space-y-2.5 border-t border-[#D6E2DC] pt-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#14213D]">
                  {isEs ? 'Validación previa al guardado' : 'Pre-import validation'}
                </span>
                <button
                  type="button"
                  onClick={() => void runDryRunPreview()}
                  disabled={isCheckingDryRun || !emailColumn || !(targetCampaignId || campaignId)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#14213D] hover:bg-[#ECF2EF] border border-[#D6E2DC] px-2.5 py-1 rounded-lg transition cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isCheckingDryRun ? 'animate-spin' : ''}`} />
                  <span>{isEs ? 'Revalidar' : 'Revalidate'}</span>
                </button>
              </div>

              {dryRunPreview && (
                <>
                  <MetricStrip
                    items={[
                      {
                        id: 'dry-new',
                        label: isEs ? 'Nuevos' : 'New',
                        value: dryRunPreview.newAddedCount,
                        tone: dryRunPreview.newAddedCount > 0 ? 'positive' : 'default',
                      },
                      {
                        id: 'dry-pending',
                        label: isEs ? 'Actualizables' : 'Updatable',
                        value: dryRunPreview.updatedPendingCount,
                      },
                      {
                        id: 'dry-sent',
                        label: isEs ? 'Ya enviados' : 'Already sent',
                        value: dryRunPreview.skippedSentCount,
                        sublabel: isEs ? 'Se conservan' : 'Preserved',
                      },
                      {
                        id: 'dry-suppressed',
                        label: isEs ? 'Excluidos (supresión)' : 'Suppressed',
                        value: dryRunPreview.skippedSuppressedCount,
                        tone: dryRunPreview.skippedSuppressedCount > 0 ? 'warning' : 'default',
                      },
                      {
                        id: 'dry-invalid',
                        label: isEs ? 'Inválidos / Duplicados' : 'Invalid / Duplicates',
                        value: dryRunPreview.invalidEmailCount + dryRunPreview.duplicateInFileCount,
                        sublabel: `${dryRunPreview.invalidEmailCount} inv · ${dryRunPreview.duplicateInFileCount} dup`,
                        tone: dryRunPreview.invalidEmailCount > 0 ? 'warning' : 'default',
                      },
                    ]}
                  />

                  {dryRunPreview.suppressedSample.length > 0 && (
                    <div className="text-[11px] text-[#475D54] flex flex-wrap items-center gap-1.5">
                      <span>{isEs ? 'Muestra excluida:' : 'Suppressed sample:'}</span>
                      {dryRunPreview.suppressedSample.map((em) => (
                        <span
                          key={em}
                          className="font-mono bg-[#ECF2EF] border border-[#D6E2DC] px-1.5 py-0.5 rounded text-[#14213D]"
                        >
                          {em}
                        </span>
                      ))}
                    </div>
                  )}

                  {dryRunPreview.quota && !dryRunPreview.quota.allowed && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-700 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        {dryRunPreview.quota.error ||
                          (isEs
                            ? 'La importación supera el límite de contactos del plan actual.'
                            : 'This import exceeds the current plan lead quota.')}
                      </span>
                    </div>
                  )}
                </>
              )}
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
            </div>

            {/* Sticky Action Footer with Compact Dry-Run Summary */}
            <div className="shrink-0 px-6 py-3.5 border-t border-[#D6E2DC] bg-[#F5F8F6] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setWizardStep('source');
                    setErrorMsg(null);
                  }}
                  className="flex items-center gap-1.5 text-xs text-[#475D54] hover:text-[#14213D] px-3 py-2 rounded-lg hover:bg-[#ECF2EF] transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{isEs ? 'Atrás' : 'Back'}</span>
                </button>

                {isCheckingDryRun ? (
                  <span className="text-[11px] font-mono text-[#475D54]">
                    {isEs ? 'Validando lote...' : 'Validating batch...'}
                  </span>
                ) : dryRunPreview ? (
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-mono tabular-nums">
                    <span className="px-2 py-0.5 rounded-md bg-[#E6F6EE] text-[#143326] border border-[#B3E2CA] font-semibold">
                      +{dryRunPreview.newAddedCount} {isEs ? 'nuevos' : 'new'}
                    </span>
                    {dryRunPreview.updatedPendingCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-white text-[#14213D] border border-[#D6E2DC]">
                        {dryRunPreview.updatedPendingCount} {isEs ? 'act.' : 'upd.'}
                      </span>
                    )}
                    {dryRunPreview.skippedSuppressedCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                        {dryRunPreview.skippedSuppressedCount} {isEs ? 'excl.' : 'supp.'}
                      </span>
                    )}
                    {dryRunPreview.invalidEmailCount + dryRunPreview.duplicateInFileCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                        {dryRunPreview.invalidEmailCount + dryRunPreview.duplicateInFileCount}{' '}
                        {isEs ? 'inv/dup' : 'inv/dup'}
                      </span>
                    )}
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                onClick={handleSyncLeads}
                disabled={
                  isSyncing ||
                  !emailColumn ||
                  (Boolean(campaigns?.length) && !targetCampaignId) ||
                  dryRunPreview?.quota?.allowed === false
                }
                className="flex items-center gap-2 bg-[#0D9E59] hover:bg-[#0A844A] disabled:opacity-50 text-white font-semibold text-xs px-5 py-2.5 rounded-lg transition cursor-pointer shrink-0"
              >
                {isSyncing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>
                      {isEs ? 'Sincronizando...' : 'Syncing...'}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {isEs
                        ? `Importar contactos (${selectedColumns.length} var.)`
                        : `Import contacts (${selectedColumns.length} var.)`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </>
        )}

        {/* STEP 3: SYNC SUMMARY (flat MetricStrip) */}
        {wizardStep === 'done' && syncSummary && (
          <div className="p-6 space-y-5 text-xs">
            <div className="flex items-center gap-2.5 font-bold text-[#143326] text-sm">
              <CheckCircle2 className="w-5 h-5 text-[#0D9E59]" />
              <span>
                {isEs
                  ? 'Importación completada'
                  : 'Import completed'}
              </span>
            </div>

            <MetricStrip
              items={[
                {
                  id: 'sync-new',
                  label: isEs ? 'Nuevos' : 'New',
                  value: `+${syncSummary.newAddedCount}`,
                  tone: 'positive',
                },
                {
                  id: 'sync-updated',
                  label: isEs ? 'Pendientes actualizados' : 'Updated pending',
                  value: syncSummary.updatedPendingCount,
                },
                {
                  id: 'sync-sent',
                  label: isEs ? 'Ya enviados' : 'Already sent',
                  value: syncSummary.skippedSentCount,
                  tone: syncSummary.skippedSentCount > 0 ? 'warning' : 'default',
                },
                {
                  id: 'sync-suppressed',
                  label: isEs ? 'Excluidos (supresión)' : 'Suppressed',
                  value: syncSummary.skippedSuppressedCount,
                  tone: syncSummary.skippedSuppressedCount > 0 ? 'danger' : 'default',
                },
              ]}
            />

            {syncSummary.selectedColumns.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#475D54]">
                  {isEs ? 'Variables habilitadas:' : 'Enabled variables:'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {syncSummary.selectedColumns.map((col, idx) => (
                    <span
                      key={idx}
                      className="bg-[#ECF2EF] border border-[#D6E2DC] text-[#14213D] font-mono text-[11px] px-2 py-0.5 rounded"
                    >
                      {`{{${col}}}`}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-[#D6E2DC]">
              <button
                type="button"
                onClick={handleClose}
                className="bg-[#14213D] hover:bg-[#1D2F54] text-white font-semibold text-xs px-5 py-2 rounded-lg transition cursor-pointer"
              >
                {isEs ? 'Listo' : 'Done'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
