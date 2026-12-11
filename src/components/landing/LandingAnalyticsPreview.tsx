'use client';

import { useState } from 'react';
import { AnalyticsHistory, analyticsLabels } from '@/components/AnalyticsHistory';
import { MetricStrip } from '@/components/ui/MetricStrip';
import { aggregateAnalytics, type AnalyticsBucket, type AnalyticsEvent } from '@/core/services/analytics';

// Synthetic observations: the preview never reads customer data or calls the API.
const sample: AnalyticsEvent[] = [];
for (let i = 0; i < 220; i++) {
  const base = { workspace_id: 'example', campaign_id: 'example', lead_id: `example-${i}` };
  const day = 1 + i % 5;
  sample.push({ ...base, kind: 'sent', event_key: '1', occurred_at: `2026-12-0${day}T12:00:00Z` });
  if (i < 164) sample.push({ ...base, kind: 'sent', event_key: '2', occurred_at: `2026-12-0${day + 2}T12:00:00Z` });
  if (i < 118) sample.push({ ...base, kind: 'opened', event_key: 'unique', occurred_at: `2026-12-0${day}T14:00:00Z` });
  if (i < 52) sample.push({ ...base, kind: 'clicked', event_key: 'unique', occurred_at: `2026-12-0${day + 1}T14:00:00Z` });
  if (i < 36) sample.push({ ...base, kind: 'replied', event_key: 'unique', occurred_at: `2026-12-0${day + 2}T16:00:00Z` });
}

export default function LandingAnalyticsPreview({ language }: { language: 'es' | 'en' }) {
  const es = language === 'es';
  const [from, setFrom] = useState('2026-12-01');
  const [to, setTo] = useState('2026-12-07');
  const [bucket, setBucket] = useState<AnalyticsBucket>('day');
  const valid = Boolean(from && to && from <= to && from >= '2026-12-01' && to <= '2026-12-07');
  const report = valid ? aggregateAnalytics(sample, { workspaceId: 'example', from, to, timezone: 'UTC', bucket }, '2026-12-01T00:00:00Z') : undefined;
  return <div className="land-analytics-preview" aria-label={es ? 'Muestra interactiva de métricas' : 'Interactive analytics preview'}>
    <p className="land-analytics-caption">{es ? 'Vista de campaña y portal de solo lectura · Estudio Sur (datos de ejemplo · UTC)' : 'Campaign & read-only client portal view · Estudio Sur (sample data · UTC)'}</p>
    <div className="land-analytics-dates">
      <label>{es ? 'Desde' : 'From'}<input type="date" min="2026-12-01" max="2026-12-07" value={from} onChange={e => setFrom(e.target.value)}/></label>
      <label>{es ? 'Hasta (inclusive)' : 'To (inclusive)'}<input type="date" min="2026-12-01" max="2026-12-07" value={to} onChange={e => setTo(e.target.value)}/></label>
    </div>
    <p>{es ? 'Prueba con fechas del 1 al 7 de diciembre de 2026.' : 'Try dates from December 1–7, 2026.'}</p>
    {report ? <>
      <MetricStrip items={(['sent', 'reached', 'replied'] as const).map(key => ({ id: key, label: analyticsLabels[language][key], value: report.totals[key] }))}/>
      <AnalyticsHistory report={report} language={language} bucket={bucket} setBucket={setBucket}/>
    </> : <p role="alert">{es ? 'Elige un intervalo válido dentro de las fechas del ejemplo.' : 'Choose a valid range within the sample dates.'}</p>}
  </div>;
}
