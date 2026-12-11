'use client';
import { useState } from 'react';
import type { AnalyticsBucket, AnalyticsCounts, AnalyticsReport } from '@/core/services/analytics';

export const analyticsLabels = {
  es: { sent: 'Mensajes enviados', reached: 'Contactos alcanzados', opened: 'Aperturas únicas', clicked: 'Clics únicos', replied: 'Respuestas únicas', bounced: 'Contactos rebotados', unsubscribed: 'Bajas' },
  en: { sent: 'Messages sent', reached: 'Contacts reached', opened: 'Unique opens', clicked: 'Unique clicks', replied: 'Unique replies', bounced: 'Bounced contacts', unsubscribed: 'Unsubscribes' },
};
export const analyticsControl = 'min-h-[44px] rounded-lg border border-[#D6E2DC] bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0D9E59]/30';
export function BucketSelect({ bucket, setBucket, es }: { bucket: AnalyticsBucket; setBucket: (v: AnalyticsBucket) => void; es: boolean }) {
  return <select className={analyticsControl} value={bucket} onChange={e => setBucket(e.target.value as AnalyticsBucket)}>
    <option value="day">{es ? 'Por día' : 'Daily'}</option><option value="week">{es ? 'Por semana' : 'Weekly'}</option><option value="month">{es ? 'Por mes' : 'Monthly'}</option>
  </select>;
}
export function AnalyticsHistory({ report, language, bucket, setBucket }: { report: AnalyticsReport; language: 'es' | 'en'; bucket: AnalyticsBucket; setBucket: (v: AnalyticsBucket) => void }) {
  const es = language === 'es';
  const labels = analyticsLabels[language];
  const [metric, setMetric] = useState<keyof AnalyticsCounts>('sent');
  const rows = report.history;
  const max = Math.max(1, ...rows.map(row => row[metric]));
  const x = (i: number) => rows.length === 1 ? 400 : 48 + i * 704 / (rows.length - 1);
  const y = (n: number) => 195 - n / max * 160;
  const points = rows.map((row, i) => `${x(i)},${y(row[metric])}`).join(' ');
  return <section className="rounded-xl border border-[#D6E2DC] bg-white p-4 space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold text-sm">{es ? 'Evolución histórica' : 'Historical activity'}</h2>
      <label className="text-xs flex items-center gap-2">{es ? 'Agrupar' : 'Group'}<BucketSelect bucket={bucket} setBucket={setBucket} es={es}/></label></div>
    <div className="flex flex-wrap gap-2" role="group" aria-label={es ? 'Métrica del gráfico' : 'Chart metric'}>{(Object.keys(labels) as (keyof AnalyticsCounts)[]).map(key => <button type="button" key={key} aria-pressed={key === metric} onClick={() => setMetric(key)} className={`min-h-[44px] rounded-lg px-3 text-xs border ${key === metric ? 'bg-[#E6F6EE] border-[#0D9E59] text-[#143326]' : 'border-[#D6E2DC] text-[#475D54]'}`}>{labels[key]}</button>)}</div>
    {rows.length === 0 ? <p className="py-8 text-sm text-[#475D54]">{es ? 'No hay actividad con fecha en este período.' : 'No dated activity in this period.'}</p> : <svg viewBox="0 0 800 235" role="img" aria-label={`${labels[metric]}: ${rows[0].date} – ${rows.at(-1)!.date}`} className="w-full max-h-72">
      <title>{labels[metric]}</title>
      {[0, max / 2, max].map(n => <g key={n}><line x1="48" x2="752" y1={y(n)} y2={y(n)} stroke="#D6E2DC"/><text x="40" y={y(n) + 4} textAnchor="end" fill="#475D54" fontSize="12" className="font-mono">{Number(n.toFixed(1))}</text></g>)}
      <polyline points={points} fill="none" stroke="#0D9E59" strokeWidth="2.5"/>
      {rows.length <= 100 && rows.map((row, i) => <circle key={row.date} cx={x(i)} cy={y(row[metric])} r="3" fill="#143326"><title>{`${row.date}: ${row[metric]}`}</title></circle>)}
      <text x="48" y="225" fill="#475D54" fontSize="12" className="font-mono">{rows[0].date}</text><text x="752" y="225" textAnchor="end" fill="#475D54" fontSize="12" className="font-mono">{rows.at(-1)!.date}</text>
    </svg>}
    <p className="text-xs text-[#475D54]">{es ? 'Las semanas empiezan el lunes. Un contacto alcanzado en varios días cuenta una vez en el total del período; sumar los contactos diarios puede dar un número mayor.' : 'Weeks start on Monday. A contact reached on multiple days counts once in the period total; adding daily contacts may give a larger number.'}</p>
    <details><summary className="cursor-pointer text-sm text-[#143326] py-2">{es ? 'Ver datos del gráfico' : 'View chart data'}</summary><div className="overflow-auto max-h-96"><table className="w-full text-xs text-right">
      <caption className="sr-only">{es ? 'Actividad por intervalo' : 'Activity by interval'}</caption><thead className="bg-[#ECF2EF] text-[#475D54]"><tr><th className="p-2 text-left">{es ? 'Inicio del intervalo' : 'Interval start'}</th>{Object.values(labels).map(label => <th key={label} className="p-2">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.date} className="border-b border-[#D6E2DC] font-mono tabular-nums"><th scope="row" className="p-2 text-left">{row.date}</th>{(Object.keys(labels) as (keyof AnalyticsCounts)[]).map(key => <td key={key} className="p-2">{row[key]}</td>)}</tr>)}</tbody>
    </table></div></details>
  </section>;
}
