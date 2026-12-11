'use client';
import React, { useEffect, useState } from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { Campaign, SenderAccount, ROLE_PERMISSIONS, normalizeRole } from '@/types';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { useFeedback } from '@/context/FeedbackContext';
import { MetricStrip } from '@/components/ui/MetricStrip';
import { CollapsibleNotice } from '@/components/ui/Notice';
import type { LeadCount } from '@/core/services/leadOverview';
import { dateInZone, percentage, shiftDate, type AnalyticsBucket, type AnalyticsCounts } from '@/core/services/analytics';
import { useAnalyticsReport } from './useAnalyticsReport';
import { AnalyticsHistory, BucketSelect, analyticsLabels, analyticsControl as control } from './AnalyticsHistory';

interface AnalyticsViewProps {
  campaign: Campaign | null;
  campaigns?: Campaign[];
  onSelectCampaign?: (campaignId: string | null) => void;
  leadCounts: LeadCount[];
  accounts?: SenderAccount[];
  onRefreshData?: () => void;
}
export default function AnalyticsView(props: AnalyticsViewProps) {
  const { currentWorkspace } = useAuth();
  return <AnalyticsContent key={currentWorkspace.id} {...props} workspaceId={currentWorkspace.id} />;
}
function AnalyticsContent({ workspaceId, campaign, campaigns = [], onSelectCampaign, accounts: initialAccounts = [], onRefreshData }: AnalyticsViewProps & { workspaceId: string }) {
  const { language } = useLanguage();
  const { user } = useAuth();
  const { showToast } = useFeedback();
  const es = language === 'es';
  const labels = analyticsLabels[language];
  const readOnly = ROLE_PERMISSIONS[normalizeRole(user?.role)].isReadOnly;
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [range, setRange] = useState(() => {
    const today = dateInZone(new Date(), timezone);
    return { from: shiftDate(today, -29), to: today };
  });
  const [preset, setPreset] = useState('30');
  const [bucket, setBucket] = useState<AnalyticsBucket>('day');
  const [revision, setRevision] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [accounts, setAccounts] = useState(initialAccounts);
  const valid = (!range.from && !range.to) || Boolean(range.from && range.to && range.from <= range.to);
  const { data, error, loading } = useAnalyticsReport({ workspaceId, campaignId: campaign?.id,
    from: range.from || undefined, to: range.to || undefined, timezone, bucket }, revision, valid);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/accounts?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store', signal: controller.signal })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(value => { if (Array.isArray(value) && !controller.signal.aborted) setAccounts(value); }).catch(() => {});
    return () => controller.abort();
  }, [workspaceId, revision]);
  function choosePreset(value: string, zone = timezone) {
    setPreset(value);
    if (value === 'custom') return;
    const today = dateInZone(new Date(), zone);
    setRange(value === 'all' ? { from: '', to: '' } : { from: shiftDate(today, 1 - Number(value)), to: today });
    setBucket(value === 'all' ? 'month' : value === '90' ? 'week' : 'day');
  }
  async function refresh() {
    setSyncing(true);
    try {
      if (!readOnly) {
        const response = await fetch(`/api/unibox/sync?workspaceId=${encodeURIComponent(workspaceId)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }),
        });
        if (!response.ok) throw new Error('Sync failed');
      }
      onRefreshData?.();
      showToast({ title: es ? 'Sincronización completada' : 'Sync completed', variant: 'success' });
    } catch {
      showToast({ title: es ? 'No se completó la sincronización de las casillas' : 'Mailbox sync did not complete', variant: 'error' });
    } finally { setRevision(value => value + 1); setSyncing(false); }
  }
  const item = (key: keyof AnalyticsCounts) => ({ id: key, label: labels[key], value: data!.totals[key].toLocaleString(),
    sublabel: key === 'sent' ? (es ? 'Incluye seguimientos' : 'Includes follow-ups') : (es ? 'Por contacto y campaña' : 'Per contact and campaign') });
  return <div className="flex-1 min-h-0 overflow-y-auto bg-[#F5F8F6] p-4 md:p-6 space-y-5 text-[#14213D]">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D6E2DC] pb-4">
      <div><h1 className="flex items-center gap-2 font-bold"><BarChart3 size={20}/>{es ? 'Métricas de campañas' : 'Campaign analytics'}</h1>
        <p className="text-sm text-[#475D54]">{campaign?.name || (es ? 'Todas las campañas' : 'All campaigns')}</p></div>
      <button type="button" className="min-h-[44px] rounded-lg px-3 py-2 text-sm bg-[#14213D] text-white flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-[#0D9E59]" disabled={syncing} onClick={refresh}>
        <RefreshCw size={15} className={syncing ? 'animate-spin' : ''}/>{syncing ? (es ? 'Actualizando…' : 'Refreshing…') : readOnly ? (es ? 'Actualizar' : 'Refresh') : (es ? 'Sincronizar y actualizar' : 'Sync and refresh')}
      </button>
    </header>
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-xs">{es ? 'Campaña' : 'Campaign'}<select className={control} value={campaign?.id || ''} onChange={e => onSelectCampaign?.(e.target.value || null)}>
        <option value="">{es ? 'Todas las campañas' : 'All campaigns'}</option>{campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <label className="grid gap-1 text-xs">{es ? 'Período' : 'Period'}<select className={control} value={preset} onChange={e => choosePreset(e.target.value)}>
        <option value="7">{es ? 'Últimos 7 días' : 'Last 7 days'}</option><option value="30">{es ? 'Últimos 30 días' : 'Last 30 days'}</option>
        <option value="90">{es ? 'Últimos 90 días' : 'Last 90 days'}</option><option value="all">{es ? 'Todo el historial disponible' : 'All available history'}</option><option value="custom">{es ? 'Personalizado' : 'Custom'}</option>
      </select></label>
      <label className="grid gap-1 text-xs">{es ? 'Desde' : 'From'}<input type="date" className={control} value={range.from} max={range.to || undefined} onChange={e => { setPreset('custom'); setRange({ ...range, from: e.target.value }); }}/></label>
      <label className="grid gap-1 text-xs">{es ? 'Hasta (inclusive)' : 'To (inclusive)'}<input type="date" className={control} value={range.to} min={range.from || undefined} onChange={e => { setPreset('custom'); setRange({ ...range, to: e.target.value }); }}/></label>
      <label className="grid gap-1 text-xs">{es ? 'Zona horaria' : 'Time zone'}<select className={control} value={timezone} onChange={e => { setTimezone(e.target.value); choosePreset(preset, e.target.value); }}>
        {[...new Set([Intl.DateTimeFormat().resolvedOptions().timeZone, 'America/Buenos_Aires', 'UTC', 'America/New_York', 'Europe/Madrid'])].map(zone => <option key={zone} value={zone}>{zone}</option>)}
      </select></label>
    </div>
    {!valid && <p role="alert" className="text-rose-700">{es ? 'Seleccioná ambas fechas y verificá que Desde sea anterior o igual a Hasta.' : 'Choose both dates, with From on or before To.'}</p>}
    {loading && <p role="status">{es ? 'Cargando métricas…' : 'Loading analytics…'}</p>}
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-700">
      {es ? 'No pudimos cargar las métricas. Probá nuevamente; para períodos muy extensos, elegí una agrupación mensual.' : 'Could not load analytics. Try again; for long ranges, choose monthly grouping.'}
      <button type="button" className={`${control} ml-3`} onClick={() => setRevision(r => r + 1)}>{es ? 'Reintentar' : 'Retry'}</button>
    </div>}
    {data && <>
      <MetricStrip items={(['sent', 'reached', 'opened', 'clicked'] as const).map(item)}/>
      <MetricStrip items={(['replied', 'bounced', 'unsubscribed'] as const).map(item)}/>
      <p className="text-xs text-[#475D54]">{es ? 'Actividad registrada en el período. Cada contacto se cuenta una vez por campaña: una misma persona en dos campañas cuenta dos veces en el total.' : 'Activity recorded in this period. Contacts are unique per campaign: the same person in two campaigns counts twice in the total.'}</p>
      <section className="rounded-xl border border-[#D6E2DC] bg-white p-4 space-y-3">
        <h2 className="font-semibold text-sm">{es ? 'Tasas sobre contactos del período' : 'Rates for contacts in this period'}</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">{(['opened', 'clicked', 'replied', 'bounced'] as const).map(kind => <div key={kind}>
          <p className="text-xs text-[#475D54]">{labels[kind]}</p><p className="font-mono tabular-nums text-xl font-bold">{percentage(data.cohort[kind], kind === 'bounced' ? data.cohort.attempted : data.cohort.reached)}</p>
        </div>)}</div>
        <p className="text-xs text-[#475D54]">{es
          ? 'Aperturas, clics y respuestas: contactos con esa interacción después de un envío dentro del período ÷ contactos alcanzados en el período. Rebotes: contactos rebotados ÷ contactos con envío o rebote en el período. Las respuestas a envíos anteriores aparecen en la actividad, pero no en estas tasas.'
          : 'Opens, clicks and replies: contacts with that interaction after a send within this period ÷ contacts reached in this period. Bounces: bounced contacts ÷ contacts with a send or bounce in this period. Replies to earlier sends appear in activity, but not in these rates.'}</p>
      </section>
      <AnalyticsHistory report={data} language={language} bucket={bucket} setBucket={setBucket}/>
      <CollapsibleNotice title={es ? 'Cómo interpretar los datos' : 'Understanding these numbers'} storageKey="sendipides_analytics_definitions" collapseLabel={es ? 'Ocultar' : 'Hide'} expandLabel={es ? 'Mostrar' : 'Show'}>
        <div className="space-y-2 text-xs text-[#475D54]">
          <p>{es ? 'Enviado significa aceptado por el servidor de salida; no confirma llegada a la bandeja principal. Las aperturas miden cargas del píxel y pueden verse afectadas por bloqueos o cargas automáticas. Un clic no equivale a una oportunidad comercial.' : 'Sent means accepted by the outgoing server, not confirmed inbox delivery. Opens measure pixel loads and may be affected by blocking or automatic loading. A click is not a qualified sales opportunity.'}</p>
          <p>{es ? 'Respuestas y rebotes recibidos se registran al detectarlos en la sincronización IMAP. Aperturas y clics requieren seguimiento habilitado, correo HTML y un dominio público accesible. Se guarda la primera detección de cada tipo por contacto y campaña.' : 'Incoming replies and bounces are dated when detected during IMAP sync. Opens and clicks require tracking enabled, HTML email and a reachable public domain. Only the first observation of each kind per contact and campaign is recorded.'}</p>
          <p>{es ? 'Registro continuo desde: ' : 'Continuous recording since: '}{new Date(data.coverage.startedAt).toLocaleDateString(language, { timeZone: timezone })}.
            {' '}{es ? 'El historial anterior puede ser parcial; no se reconstruyen fechas desconocidas.' : 'Earlier history may be partial; unknown dates are not reconstructed.'}</p>
          {(data.coverage.legacy > 0 || data.coverage.undated > 0) && <p>{es ? `${data.coverage.legacy} registros heredados; ${data.coverage.undated} sin fecha. Los registros sin fecha solo se incluyen en “Todo el historial disponible” y nunca en el gráfico. Los envíos heredados usan la fecha aproximada de reserva; las aperturas heredadas pueden incluir inferencias por clic.` : `${data.coverage.legacy} legacy observations; ${data.coverage.undated} undated. Undated observations appear only in all-history totals, never in the chart. Legacy sends use approximate reservation dates; legacy opens may include clicks inferred as opens.`}</p>}
        </div>
      </CollapsibleNotice>
    </>}
    {!data && <label className="grid gap-1 text-xs max-w-xs">{es ? 'Agrupar historial por' : 'Group history by'}<BucketSelect bucket={bucket} setBucket={setBucket} es={es}/></label>}
    <section className="rounded-xl border border-[#D6E2DC] bg-white p-4 space-y-3">
      <h2 className="font-semibold text-sm">{es ? 'Casillas · estado actual del espacio' : 'Mailboxes · current workspace status'}</h2>
      <p className="text-xs text-[#475D54]">{es ? 'Esta tabla no cambia con el filtro de fechas. La salud es un puntaje interno de diagnóstico y calentamiento, no un porcentaje de entrega.' : 'This table is not date-filtered. Health is an internal diagnostic and warmup score, not a delivery percentage.'}</p>
      <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="bg-[#ECF2EF] text-[#475D54]"><tr>
        {[es ? 'Casilla' : 'Mailbox', es ? 'Límite diario' : 'Daily limit', es ? 'Uso de hoy (UTC)' : 'Usage today (UTC)', es ? 'Salud interna' : 'Internal health'].map(label => <th key={label} className="p-3">{label}</th>)}
      </tr></thead><tbody>{accounts.map(account => <tr key={account.id} className="border-b border-[#D6E2DC]">
        <td className="p-3">{account.email}</td><td className="p-3 font-mono tabular-nums">{account.dailyLimit}</td>
        <td className="p-3 font-mono tabular-nums">{account.lastUsedAt && dateInZone(new Date(account.lastUsedAt), 'UTC') === dateInZone(new Date(), 'UTC') ? account.sentToday : 0}</td>
        <td className="p-3 font-mono tabular-nums">{account.healthScore == null ? (es ? 'Sin datos' : 'No data') : `${account.healthScore}/100`}</td>
      </tr>)}</tbody></table></div>
      {accounts.length === 0 && <p className="text-xs text-[#475D54]">{es ? 'No hay casillas conectadas.' : 'No connected mailboxes.'}</p>}
    </section>
  </div>;
}
