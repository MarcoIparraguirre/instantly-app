'use client';

import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import {
  X,
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  RefreshCw,
  Layers,
  CheckSquare,
  Square,
  ArrowLeft,
  ArrowRight,
  FileText,
  ShieldCheck,
  Mail,
} from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { Lead } from '@/types';
import { GoogleSheetsService } from '@/core/services/GoogleSheetsService';
import MarketReviewNotice from './MarketReviewNotice';

interface LeadImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  campaignId: string;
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

export default function LeadImportModal({
  isOpen,
  onClose,
  campaignId,
  onImportSuccess,
}: LeadImportModalProps) {
  const { language } = useLanguage();
  const { currentWorkspace } = useAuth();
  const { showToast } = useFeedback();
  const isEs = language === 'es';
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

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
  const [isSyncing, setIsSyncing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncSummary, setSyncSummary] = useState<SyncSummary | null>(null);

  const resetModalState = useCallback(() => {
    setWizardStep('source');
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
      const res = await fetch('/api/leads/sheets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sheetUrlOrId: sheetUrl.trim(),
          campaignId,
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
          campaignId,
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={handleClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white border border-[#DCE3DF] text-[#14213D] rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-[#DCE3DF] flex items-center justify-between bg-[#F4F7F5] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#D5ECD4] border border-[#C3DAC3] text-[#14213D] flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id={titleId} className="text-base font-bold text-[#14213D]">
                  {isEs
                    ? 'Importar y Sincronizar Contactos'
                    : 'Import & Sync Contacts Database'}
                </h2>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-lg bg-[#D5ECD4] text-[#14213D] border border-[#C3DAC3]">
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
              <p className="text-xs text-[#5C6F68] mt-0.5">
                {isEs
                  ? 'Conecta tu Google Sheets público o sube un archivo .CSV y elige exactamente qué columnas usar en tu campaña.'
                  : 'Connect a public Google Sheet or upload a .CSV file and choose which columns to use in your campaign.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-close-dialog="true"
            aria-label={isEs ? 'Cerrar modal' : 'Close modal'}
            onClick={handleClose}
            className="text-[#5C6F68] hover:text-[#14213D] p-2 rounded-lg hover:bg-[#EEF3F0] transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* STEP 1: CHOOSE SOURCE (GOOGLE SHEETS OR CSV FILE) */}
        {wizardStep === 'source' && (
          <>
            {/* Tab Switcher */}
            <div className="flex border-b border-[#DCE3DF] px-6 bg-[#EEF3F0]/60 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('sheets');
                  setErrorMsg(null);
                }}
                className={`py-3.5 px-4 font-semibold text-xs border-b-2 flex items-center gap-2 transition cursor-pointer ${
                  activeTab === 'sheets'
                    ? 'border-[#14213D] text-[#14213D]'
                    : 'border-transparent text-[#5C6F68] hover:text-[#14213D]'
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
                    : 'border-transparent text-[#5C6F68] hover:text-[#14213D]'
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
                  <div className="bg-[#F4F7F5] border border-[#DCE3DF] rounded-xl p-4 text-xs space-y-2">
                    <div className="font-semibold text-[#14213D] flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-[#14213D]" />
                      <span>
                        {isEs
                          ? 'Sincronización Inteligente con Google Sheets:'
                          : 'Smart Google Sheets Synchronization:'}
                      </span>
                    </div>
                    <ol className="text-[#5C6F68] space-y-1.5 pl-4 list-decimal marker:text-[#14213D] text-[11px] leading-relaxed">
                      <li>
                        {isEs
                          ? 'En tu hoja de Google Sheets, haz clic en Compartir > Acceso general > "Cualquier persona con el enlace (Lector)".'
                          : 'In your Google Sheet, click Share > General access > "Anyone with the link (Viewer)".'}
                      </li>
                      <li>
                        {isEs
                          ? 'Pega el enlace abajo. En el siguiente paso podrás marcar con tildes qué columnas puntuales quieres usar.'
                          : 'Paste the link below. In the next step you will choose which specific columns to use.'}
                      </li>
                      <li>
                        {isEs
                          ? 'Cuando tu hoja crezca con filas nuevas, vuelve a sincronizarla aquí: el sistema solo enviará correos a los registros nuevos sin repetir los ya enviados.'
                          : 'When your sheet grows with new rows, re-sync here: only new records will be queued, never repeating already sent emails.'}
                      </li>
                    </ol>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#14213D] block">
                      {isEs
                        ? 'Enlace de tu archivo público de Google Sheets:'
                        : 'Public Google Sheet URL:'}
                    </label>
                    <input
                      type="url"
                      required
                      value={sheetUrl}
                      onChange={(e) => setSheetUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/1X7c.../edit#gid=0"
                      className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] focus:bg-white rounded-lg px-4 py-3 text-xs text-[#14213D] placeholder-[#5C6F68]/70 focus:outline-none transition font-mono"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={isLoadingPreview || !sheetUrl.trim()}
                      className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1E3158] disabled:opacity-50 text-white font-semibold text-xs px-5 py-2.5 rounded-lg transition cursor-pointer"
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
                        ? 'border-[#14213D] bg-[#D5ECD4]/40'
                        : 'border-[#DCE3DF] hover:border-[#14213D]/60 bg-[#F4F7F5] hover:bg-[#EEF3F0]/60'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv,.txt"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <div className="w-12 h-12 rounded-xl bg-[#D5ECD4] border border-[#C3DAC3] text-[#14213D] flex items-center justify-center">
                      <Upload className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-[#14213D]">
                        {uploadedFileName
                          ? `${isEs ? 'Archivo cargado:' : 'Loaded file:'} ${uploadedFileName}`
                          : isEs
                            ? 'Haz clic para seleccionar un archivo .CSV o arrástralo aquí'
                            : 'Click to select a .CSV file or drag and drop it here'}
                      </p>
                      <p className="text-[11px] text-[#5C6F68]">
                        {isEs
                          ? 'Soporta archivos CSV exportados de Excel o Google Sheets (separados por comas o punto y coma).'
                          : 'Supports CSV files exported from Excel or Google Sheets (comma or semicolon separated).'}
                      </p>
                    </div>
                    <span className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#14213D] bg-[#D5ECD4] border border-[#A1B0AB]/50 px-3.5 py-1.5 rounded-lg">
                      <FileText className="w-3.5 h-3.5" />
                      {isEs ? 'Examinar archivo .CSV en mi equipo' : 'Browse .CSV file'}
                    </span>
                  </div>

                  {/* Optional Manual CSV Text Paste Toggle */}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowRawCsvInput(!showRawCsvInput)}
                      className="text-[11px] text-[#5C6F68] hover:text-[#14213D] underline cursor-pointer"
                    >
                      {showRawCsvInput
                        ? isEs
                          ? 'Ocultar cuadro de texto manual'
                          : 'Hide manual text box'
                        : isEs
                          ? '¿Prefieres pegar el texto CSV manualmente?'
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
                          className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] focus:bg-white rounded-lg p-3 text-xs font-mono text-[#14213D] placeholder-[#5C6F68]/70 focus:outline-none leading-relaxed transition"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => processCsvString(csvText, 'Texto CSV Manual')}
                            disabled={!csvText.trim()}
                            className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1E3158] disabled:opacity-50 text-white font-semibold text-xs px-4 py-2 rounded-lg transition cursor-pointer"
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
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-start gap-3 text-xs text-rose-700 animate-in fade-in">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold">{isEs ? 'Aviso de lectura' : 'Read notice'}</div>
                    <div className="text-[11px] leading-relaxed">{errorMsg}</div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* STEP 2: INTERACTIVE COLUMN SELECTOR & PREVIEW */}
        {wizardStep === 'columns' && (
          <div className="p-6 overflow-y-auto space-y-5 flex-1">
            {/* Top summary bar with Back button */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#EEF3F0] border border-[#DCE3DF] rounded-xl p-3.5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setWizardStep('source');
                    setErrorMsg(null);
                    setCountryCode('');
                    setAudienceType('');
                    setCollectedAt('');
                    setEvidenceNote('');
                  }}
                  className="flex items-center gap-1.5 text-xs text-[#14213D] bg-white hover:bg-[#F4F7F5] border border-[#DCE3DF] px-3 py-1.5 rounded-lg transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{isEs ? 'Cambiar origen' : 'Change source'}</span>
                </button>
                <div className="text-xs">
                  <span className="font-bold text-[#14213D] font-mono tabular-nums">
                    {parsedRows.length}
                  </span>{' '}
                  <span className="text-[#5C6F68]">
                    {isEs ? 'registros leídos' : 'rows detected'}
                  </span>
                  <span className="mx-2 text-[#A1B0AB]">•</span>
                  <span className="font-bold text-[#14213D] font-mono tabular-nums">
                    {detectedColumns.length}
                  </span>{' '}
                  <span className="text-[#5C6F68]">
                    {isEs ? 'columnas encontradas' : 'columns found'}
                  </span>
                </div>
              </div>

              <div className="text-[11px] text-[#5C6F68] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#14213D]" />
                <span>
                  {isEs
                    ? 'Los contactos ya enviados y los de la lista global de exclusión no se reactivarán'
                    : "Already sent contacts and contacts in MiSender's global suppression list will not be reactivated"}
                </span>
              </div>
            </div>

            <section className="bg-white border border-[#DCE3DF] rounded-xl p-4 space-y-3">
              <div>
                <h3 className="text-xs font-bold text-[#14213D]">
                  {isEs ? 'Contexto del lote (opcional)' : 'Import batch context (optional)'}
                </h3>
                <p className="text-[11px] leading-relaxed text-[#5C6F68] mt-1">
                  {isEs
                    ? 'Estos datos se aplican a todos los contactos del lote. Si mezclas países o audiencias, sepáralos en lotes distintos.'
                    : 'These values apply to every contact in this batch. Split mixed countries or audiences into separate batches.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="lead-import-country" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'País del destinatario' : 'Recipient country'}
                  </label>
                  <select
                    id="lead-import-country"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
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
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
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
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="lead-import-collected-at" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'Fecha de obtención (si se conoce)' : 'Date collected (if known)'}
                  </label>
                  <input
                    id="lead-import-collected-at"
                    type="date"
                    value={collectedAt}
                    onChange={(e) => setCollectedAt(e.target.value)}
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label htmlFor="lead-import-country-column" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'Columna de país por fila (opcional, para lotes mixtos)' : 'Per-row country column (optional, for mixed batches)'}
                  </label>
                  <select
                    id="lead-import-country-column"
                    value={countryColumn}
                    onChange={(e) => setCountryColumn(e.target.value)}
                    className="w-full bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none font-mono"
                  >
                    <option value="">
                      {isEs ? 'Usar país único del lote para todas las filas' : 'Use batch country above for all rows'}
                    </option>
                    {detectedColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label htmlFor="lead-import-evidence-note" className="text-[11px] font-semibold text-[#14213D]">
                    {isEs ? 'Nota o referencia de procedencia (opcional)' : 'Source note or reference (optional)'}
                  </label>
                  <textarea
                    id="lead-import-evidence-note"
                    rows={2}
                    maxLength={1000}
                    value={evidenceNote}
                    onChange={(e) => setEvidenceNote(e.target.value)}
                    placeholder={isEs ? 'Identificador interno o enlace a documentación de origen' : 'Internal reference or link to source documentation'}
                    className="w-full resize-y bg-[#F4F7F5] border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3 py-2 text-xs text-[#14213D] focus:outline-none"
                  />
                </div>
              </div>

              <MarketReviewNotice countryCodes={[countryCode || 'UNKNOWN']} isEs={isEs} />

              <p className="text-[10px] leading-relaxed text-[#5C6F68]">
                {isEs
                  ? 'Este registro aporta contexto; no determina la base jurídica ni confirma que el uso esté permitido.'
                  : 'This records context only; it does not determine a legal basis or confirm that the use is permitted.'}
              </p>
            </section>

            {/* 1. Mandatory Email Column Selector */}
            <div className="bg-[#F4F7F5] border border-[#DCE3DF] rounded-xl p-4 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#14213D] flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#14213D]" />
                  <span>
                    {isEs
                      ? '1. ¿Cuál es la columna que contiene la dirección de Email?'
                      : '1. Which column contains the Email address?'}
                  </span>
                </label>
                <select
                  value={emailColumn}
                  onChange={(e) => setEmailColumn(e.target.value)}
                  className="bg-white border border-[#DCE3DF] focus:border-[#14213D] rounded-lg px-3.5 py-2 text-xs font-mono text-[#14213D] focus:outline-none transition"
                >
                  {detectedColumns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </div>
              {parsedRows[0] && emailColumn && (
                <p className="text-[11px] text-[#5C6F68]">
                  {isEs ? 'Ejemplo detectado en fila 1:' : 'Sample from row 1:'}{' '}
                  <span className="font-mono text-[#14213D] font-semibold">
                    {parsedRows[0][emailColumn] || '(vacío)'}
                  </span>
                </p>
              )}
            </div>

            {/* 2. Interactive Checkboxes for Campaign Variables */}
            <div className="bg-[#F4F7F5] border border-[#DCE3DF] rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-[#14213D] flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#14213D]" />
                    <span>
                      {isEs
                        ? '2. Selecciona qué columnas quieres importar y usar como variables en tu campaña:'
                        : '2. Select which columns to import and use as variables in your campaign:'}
                    </span>
                  </h3>
                  <p className="text-[11px] text-[#5C6F68] mt-0.5">
                    {isEs
                      ? 'Solo las columnas marcadas se guardarán en la tabla de la campaña y aparecerán como botones {{Variable}} en el editor.'
                      : 'Only checked columns will be saved to the campaign table and shown as {{Variable}} tags in the editor.'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleSelectAllColumns}
                    className="text-[11px] text-[#14213D] bg-[#D5ECD4] hover:bg-[#C3DAC3] border border-[#A1B0AB]/50 px-2.5 py-1 rounded-lg transition cursor-pointer font-semibold"
                  >
                    {isEs ? 'Marcar todas' : 'Select all'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDeselectAllColumns}
                    className="text-[11px] text-[#5C6F68] hover:text-[#14213D] bg-white hover:bg-[#EEF3F0] border border-[#DCE3DF] px-2.5 py-1 rounded-lg transition cursor-pointer"
                  >
                    {isEs ? 'Desmarcar todas' : 'Deselect all'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 pt-1 max-h-52 overflow-y-auto pr-1">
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
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        isChecked
                          ? 'bg-[#D5ECD4]/50 border-[#14213D] text-[#14213D]'
                          : 'bg-white border-[#DCE3DF] text-[#5C6F68] hover:border-[#A1B0AB]'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {isChecked ? (
                          <CheckSquare className="w-4 h-4 text-[#14213D]" />
                        ) : (
                          <Square className="w-4 h-4 text-[#A1B0AB]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold truncate">
                            {`{{${col}}}`}
                          </span>
                          {isEmailCol && (
                            <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 bg-[#14213D] text-white rounded-lg">
                              Email
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-[#5C6F68] truncate mt-0.5" title={sampleVal}>
                          {sampleVal ? `Ej: ${sampleVal}` : '(Sin vista previa)'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Live Table Preview of Selected Columns */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#14213D]">
                  {isEs
                    ? 'Vista previa de cómo quedará tu tabla en la campaña (primeros 3 registros):'
                    : 'Preview of your campaign table (first 3 records):'}
                </span>
                <span className="text-[11px] text-[#14213D] font-semibold font-mono tabular-nums">
                  {selectedColumns.length}{' '}
                  {isEs ? 'variables seleccionadas' : 'variables selected'}
                </span>
              </div>

              <div className="bg-white border border-[#DCE3DF] rounded-xl overflow-hidden">
                <div className="overflow-x-auto max-w-full">
                  <table className="w-full text-left text-[11px] whitespace-nowrap">
                    <thead className="bg-[#EEF3F0] text-[#5C6F68] border-b border-[#DCE3DF]">
                      <tr>
                        <th className="py-2.5 px-3 font-bold text-[#14213D]">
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
                              className="py-2.5 px-3 font-mono text-[#14213D] border-l border-[#DCE3DF]"
                            >
                              {`{{${col}}}`}
                            </th>
                          ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE3DF] text-[#14213D]">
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
                                className="py-2 px-3 max-w-[200px] truncate border-l border-[#DCE3DF] text-[#5C6F68]"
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

            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-start gap-3 text-xs text-rose-700">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>{errorMsg}</div>
              </div>
            )}

            {/* Action Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-[#DCE3DF]">
              <button
                type="button"
                onClick={() => setWizardStep('source')}
                className="flex items-center gap-1.5 text-xs text-[#5C6F68] hover:text-[#14213D] px-4 py-2 rounded-lg hover:bg-[#EEF3F0] transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isEs ? 'Atrás' : 'Back'}</span>
              </button>

              <button
                type="button"
                onClick={handleSyncLeads}
                disabled={isSyncing || !emailColumn}
                className="flex items-center gap-2 bg-[#14213D] hover:bg-[#1E3158] disabled:opacity-50 text-white font-bold text-xs px-6 py-2.5 rounded-lg transition cursor-pointer"
              >
                {isSyncing ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>
                      {isEs ? 'Sincronizando tabla de contactos...' : 'Syncing contacts table...'}
                    </span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {isEs
                        ? `Sincronizar e Importar Contactos (${selectedColumns.length} columnas)`
                        : `Sync & Import Contacts (${selectedColumns.length} columns)`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: SYNC SUMMARY */}
        {wizardStep === 'done' && syncSummary && (
          <div className="p-6 space-y-5">
            <div className="bg-[#D5ECD4]/45 border border-[#C3DAC3] rounded-xl p-5 space-y-4 text-xs">
              <div className="flex items-center gap-2.5 font-bold text-[#14213D] text-sm">
                <CheckCircle2 className="w-5 h-5 text-[#14213D]" />
                <span>
                  {isEs
                    ? '¡Tabla de la campaña sincronizada con éxito!'
                    : 'Campaign table synchronized successfully!'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="bg-white border border-[#C3DAC3] p-3.5 rounded-xl">
                  <div className="text-[10px] uppercase text-[#5C6F68] font-semibold">
                    {isEs ? 'Nuevos (Pendientes de envío)' : 'New (Pending send)'}
                  </div>
                  <div className="text-xl font-bold text-[#14213D] mt-1 font-mono tabular-nums">
                    +{syncSummary.newAddedCount}
                  </div>
                </div>

                <div className="bg-white border border-[#DCE3DF] p-3.5 rounded-xl">
                  <div className="text-[10px] uppercase text-[#5C6F68] font-semibold">
                    {isEs ? 'Pendientes Actualizados' : 'Updated Pending'}
                  </div>
                  <div className="text-xl font-bold text-[#14213D] mt-1 font-mono tabular-nums">
                    {syncSummary.updatedPendingCount}
                  </div>
                </div>

                <div className="bg-amber-50 border border-amber-200 p-3.5 rounded-xl">
                  <div className="text-[10px] uppercase text-amber-800 font-semibold">
                    {isEs ? 'Ya Enviados (Protegidos)' : 'Already Sent (Protected)'}
                  </div>
                  <div className="text-xl font-bold text-amber-800 mt-1 font-mono tabular-nums">
                    {syncSummary.skippedSentCount}
                  </div>
                </div>

                <div className="bg-rose-50 border border-rose-200 p-3.5 rounded-xl">
                  <div className="text-[10px] uppercase text-rose-800 font-semibold">
                    {isEs ? 'Excluidos (lista global)' : 'Excluded (global list)'}
                  </div>
                  <div className="text-xl font-bold text-rose-800 mt-1 font-mono tabular-nums">
                    {syncSummary.skippedSuppressedCount}
                  </div>
                </div>
              </div>

              {syncSummary.selectedColumns.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[#C3DAC3]">
                  <div className="text-[11px] font-semibold text-[#14213D] flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#14213D]" />
                    <span>
                      {isEs
                        ? 'Variables habilitadas para tus plantillas de correo:'
                        : 'Variables enabled for your email templates:'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {syncSummary.selectedColumns.map((col, idx) => (
                      <span
                        key={idx}
                        className="bg-white border border-[#C3DAC3] text-[#14213D] font-mono text-[11px] px-2.5 py-1 rounded-lg"
                      >
                        {`{{${col}}}`}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleClose}
                className="bg-[#14213D] hover:bg-[#1E3158] text-white font-bold text-xs px-6 py-2.5 rounded-lg transition cursor-pointer"
              >
                {isEs ? 'Listo, volver a la campaña' : 'Done, return to campaign'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
