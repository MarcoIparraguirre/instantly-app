/** Public report contract. A contact is unique within a campaign, including the all-campaign view. */
export type AnalyticsKind = 'sent' | 'opened' | 'clicked' | 'replied' | 'bounced' | 'unsubscribed';
export type AnalyticsBucket = 'day' | 'week' | 'month';
export interface AnalyticsFilter {
  workspaceId: string;
  campaignId?: string;
  from?: string;
  to?: string;
  timezone: string;
  bucket: AnalyticsBucket;
}
export interface AnalyticsEvent {
  campaign_id: string;
  lead_id: string;
  workspace_id: string;
  kind: AnalyticsKind;
  event_key: string;
  occurred_at: string | null;
  legacy?: boolean;
}
export type AnalyticsCounts = Record<AnalyticsKind | 'reached', number>;
export interface AnalyticsReport {
  totals: AnalyticsCounts;
  cohort: { reached: number; attempted: number; opened: number; clicked: number; replied: number; bounced: number };
  campaigns: (AnalyticsCounts & { campaign_id: string })[];
  history: (AnalyticsCounts & { date: string })[];
  coverage: { startedAt: string; undated: number; legacy: number; firstDate: string | null };
}

export const emptyCounts = (): AnalyticsCounts => ({ sent: 0, reached: 0, opened: 0, clicked: 0, replied: 0, bounced: 0, unsubscribed: 0 });
export function percentage(numerator: number, denominator: number): string {
  return denominator > 0 ? `${(100 * numerator / denominator).toFixed(1)}%` : '—';
}
export function dateInZone(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
export function shiftDate(value: string, days: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function bucketDate(value: string, bucket: AnalyticsBucket): string {
  if (bucket === 'month') return value.slice(0, 7) + '-01';
  if (bucket === 'week') return shiftDate(value, -((new Date(value + 'T12:00:00Z').getUTCDay() + 6) % 7));
  return value;
}
export function validateAnalyticsFilter(filter: AnalyticsFilter): void {
  for (const date of [filter.from, filter.to]) {
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) {
      throw new Error('Invalid date');
    }
  }
  if (!filter.workspaceId || (filter.from && filter.to && filter.from > filter.to)) throw new Error('Invalid date range');
  if (!['day', 'week', 'month'].includes(filter.bucket)) throw new Error('Invalid interval');
  // Validate the IANA zone without reading the clock (also safe during static prerender).
  new Intl.DateTimeFormat('en-CA', { timeZone: filter.timezone });
}

/** Fill gaps with zeroes, without assigning dates to legacy observations. */
export function fillAnalyticsHistory(report: AnalyticsReport, filter: AnalyticsFilter): AnalyticsReport {
  const start = filter.from || report.coverage.firstDate;
  const end = filter.to || dateInZone(new Date(), filter.timezone);
  if (!start || start > end) return report;
  const rows = new Map(report.history.map(row => [row.date, row]));
  const history: AnalyticsReport['history'] = [];
  let date = bucketDate(start, filter.bucket);
  const last = bucketDate(end, filter.bucket);
  while (date <= last) {
    if (history.length >= 3660) throw new Error('Use a wider history interval');
    history.push(rows.get(date) || { date, ...emptyCounts() });
    date = filter.bucket === 'month'
      ? new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 1)).toISOString().slice(0, 10)
      : shiftDate(date, filter.bucket === 'week' ? 7 : 1);
  }
  return { ...report, history };
}

/** Same definitions as analytics_report; used by the offline JSON repository and unit tests. */
export function aggregateAnalytics(events: AnalyticsEvent[], filter: AnalyticsFilter, startedAt: string): AnalyticsReport {
  validateAnalyticsFilter(filter);
  const scoped = events.filter(e => e.workspace_id === filter.workspaceId && (!filter.campaignId || e.campaign_id === filter.campaignId));
  const period = scoped.filter(e => {
    if (!e.occurred_at) return !filter.from && !filter.to;
    const day = dateInZone(new Date(e.occurred_at), filter.timezone);
    return (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to);
  });
  const count = (rows: AnalyticsEvent[]): AnalyticsCounts => {
    const counts = emptyCounts();
    const sets = new Map<string, Set<string>>();
    for (const e of rows) {
      const key = JSON.stringify([e.campaign_id, e.lead_id]);
      const set = sets.get(e.kind) || new Set<string>();
      set.add(key); sets.set(e.kind, set);
      if (e.kind === 'sent') counts.sent++;
    }
    counts.reached = sets.get('sent')?.size || 0;
    for (const kind of ['opened', 'clicked', 'replied', 'bounced', 'unsubscribed'] as const) counts[kind] = sets.get(kind)?.size || 0;
    return counts;
  };
  const sent = new Map<string, string>();
  const attempted = new Set<string>();
  for (const e of period) {
    const key = JSON.stringify([e.campaign_id, e.lead_id]);
    if (e.kind === 'sent' || e.kind === 'bounced') attempted.add(key);
    if (e.kind === 'sent' && e.occurred_at && (!sent.has(key) || e.occurred_at < sent.get(key)!)) sent.set(key, e.occurred_at);
  }
  const cohort = { reached: sent.size, attempted: attempted.size, opened: 0, clicked: 0, replied: 0, bounced: count(period).bounced };
  for (const kind of ['opened', 'clicked', 'replied'] as const) {
    cohort[kind] = new Set(period.filter(e => {
      const first = sent.get(JSON.stringify([e.campaign_id, e.lead_id]));
      return e.kind === kind && first && (e.occurred_at ? e.occurred_at >= first : kind === 'replied' && !filter.from && !filter.to);
    }).map(e => JSON.stringify([e.campaign_id, e.lead_id]))).size;
  }
  const dates = period.flatMap(e => e.occurred_at ? [dateInZone(new Date(e.occurred_at), filter.timezone)] : []).sort();
  const history = [...new Set(dates.map(d => bucketDate(d, filter.bucket)))].map(date => ({ date, ...count(period.filter(e => e.occurred_at && bucketDate(dateInZone(new Date(e.occurred_at), filter.timezone), filter.bucket) === date)) }));
  return fillAnalyticsHistory({
    totals: count(period), cohort,
    campaigns: [...new Set(period.map(e => e.campaign_id))].map(campaign_id => ({ campaign_id, ...count(period.filter(e => e.campaign_id === campaign_id)) })),
    history, coverage: { startedAt, undated: scoped.filter(e => !e.occurred_at).length, legacy: scoped.filter(e => e.legacy).length, firstDate: dates[0] || null },
  }, filter);
}
