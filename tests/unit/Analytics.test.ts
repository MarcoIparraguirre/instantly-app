import { describe, it, expect } from 'vitest';
import { aggregateAnalytics, dateInZone, percentage, validateAnalyticsFilter, type AnalyticsEvent, type AnalyticsFilter } from '@/core/services/analytics';
import { LocalAnalyticsStore } from '@/core/services/AnalyticsService';
import type { IJsonStorageDriver } from '@/core/storage/JsonDriver';
import { LeadRepository } from '@/core/storage/LeadRepository';

const filter: AnalyticsFilter = { workspaceId: 'w', timezone: 'America/Buenos_Aires', bucket: 'day', from: '2026-12-01', to: '2026-12-03' };
const event = (kind: AnalyticsEvent['kind'], at: string | null, lead = 'a', campaign = 'c', step = 'unique'): AnalyticsEvent => ({
  kind, occurred_at: at, workspace_id: 'w', campaign_id: campaign, lead_id: lead, event_key: step,
});
class MemoryDriver implements IJsonStorageDriver {
  store = new Map<string, unknown>();
  read<T>(file: string, fallback: T): T { if (!this.store.has(file)) this.write(file, fallback); return structuredClone(this.store.get(file)) as T; }
  write<T>(file: string, value: T) { this.store.set(file, structuredClone(value)); }
}

describe('Outreach analytics', () => {
  it('separates messages and contacts, preserves historical engagement after a status changes', () => {
    const data = aggregateAnalytics([
      event('sent', '2026-12-01T12:00:00Z', 'a', 'c', '1'), event('sent', '2026-12-02T12:00:00Z', 'a', 'c', '2'),
      event('opened', '2026-12-01T13:00:00Z'), event('clicked', '2026-12-01T14:00:00Z'),
      event('replied', '2026-12-02T13:00:00Z'), event('unsubscribed', '2026-12-03T13:00:00Z'),
      event('bounced', '2026-12-01T12:00:00Z', 'b'),
    ], filter, '2026-12-01T00:00:00Z');
    expect(data.totals).toEqual({ sent: 2, reached: 1, opened: 1, clicked: 1, replied: 1, bounced: 1, unsubscribed: 1 });
    expect(data.cohort).toEqual({ reached: 1, attempted: 2, opened: 1, clicked: 1, replied: 1, bounced: 1 });
    expect(percentage(data.cohort.replied, data.cohort.reached)).toBe('100.0%');
    expect(percentage(data.cohort.bounced, data.cohort.attempted)).toBe('50.0%');
    expect(data.history.map(row => row.sent)).toEqual([1, 1, 0]);
  });
  it('sums per-campaign contacts consistently and isolates workspaces', () => {
    const events = [event('sent', '2026-12-01T12:00:00Z', 'a', 'c', '1'), event('sent', '2026-12-01T12:00:00Z', 'a', 'd', '1'),
      { ...event('sent', '2026-12-01T12:00:00Z'), workspace_id: 'private' }];
    const all = aggregateAnalytics(events, filter, '2026-12-01');
    expect(all.totals.reached).toBe(2);
    expect(all.campaigns.reduce((sum, row) => sum + row.reached, 0)).toBe(2);
    expect(aggregateAnalytics(events, { ...filter, campaignId: 'd' }, '2026-12-01').totals.sent).toBe(1);
  });
  it('counts late replies as activity, without attributing them to new sends', () => {
    const events = [event('sent', '2026-11-30T12:00:00Z'), event('replied', '2026-12-01T12:00:00Z'),
      event('sent', '2026-12-02T12:00:00Z', 'b'), event('opened', '2026-12-01T12:00:00Z', 'b')];
    const data = aggregateAnalytics(events, filter, '2026-12-01');
    expect(data.totals.replied).toBe(1);
    expect(data.cohort.replied).toBe(0);
    expect(data.cohort.opened).toBe(0);
  });
  it('respects inclusive local dates and fills empty days', () => {
    const data = aggregateAnalytics([event('sent', '2026-12-01T02:59:59Z', 'before'),
      event('sent', '2026-12-01T03:00:00Z', 'start'), event('sent', '2026-12-04T02:59:59Z', 'end'),
      event('sent', '2026-12-04T03:00:00Z', 'after')], filter, '2026-12-01');
    expect(data.totals.sent).toBe(2);
    expect(data.history.map(row => row.sent)).toEqual([1, 0, 1]);
    expect(dateInZone(new Date('2026-03-08T06:59:59Z'), 'America/New_York')).toBe('2026-03-08');
    expect(dateInZone(new Date('2026-03-09T03:59:59Z'), 'America/New_York')).toBe('2026-03-08');
  });
  it('keeps unknown dates out of history and bounded reports', () => {
    const events = [{ ...event('replied', null), legacy: true }];
    expect(aggregateAnalytics(events, filter, '2026-12-01').totals.replied).toBe(0);
    const data = aggregateAnalytics(events, { ...filter, from: undefined, to: undefined }, '2026-12-01');
    expect(data.totals.replied).toBe(1);
    expect(data.history).toEqual([]);
    expect(data.coverage.undated).toBe(1);
  });
  it('groups weeks from Monday and months from the first', () => {
    const events = [event('clicked', '2026-12-02T12:00:00Z')];
    expect(aggregateAnalytics(events, { ...filter, bucket: 'week' }, '2026-12-01').history[0].date).toBe('2026-11-30');
    expect(aggregateAnalytics(events, { ...filter, bucket: 'month' }, '2026-12-01').history[0].date).toBe('2026-12-01');
  });
  it('validates dates, intervals and timezones and does not invent a rate with no denominator', () => {
    expect(() => validateAnalyticsFilter({ ...filter, from: '2026-02-30' })).toThrow();
    expect(() => validateAnalyticsFilter({ ...filter, from: '2026-12-05' })).toThrow();
    expect(() => validateAnalyticsFilter({ ...filter, timezone: 'Unknown/Zone' })).toThrow();
    expect(percentage(0, 0)).toBe('—');
  });
  it('deduplicates observations and removes them when contacts are erased', () => {
    const driver = new MemoryDriver();
    const store = new LocalAnalyticsStore(driver);
    const e = event('clicked', '2026-12-01T12:00:00Z');
    expect(store.record(e)).toBe(true);
    expect(store.record(e)).toBe(false);
    expect(store.read().events).toHaveLength(1);
    store.removeLeads(new Set(['a']));
    expect(store.read().events).toEqual([]);
  });
  it('captures replies once even when contacts transition away and back', () => {
    const driver = new MemoryDriver();
    const repo = new LeadRepository(driver);
    const lead = repo.getLeadById('lead-1')!;
    repo.updateLead({ ...lead, status: 'replied' });
    repo.updateLead({ ...lead, status: 'opened' });
    repo.updateLead({ ...lead, status: 'replied' });
    expect(new LocalAnalyticsStore(driver).read().events.filter(e => e.kind === 'replied')).toHaveLength(1);
    repo.deleteLeads(lead.campaignId);
    expect(new LocalAnalyticsStore(driver).read().events).toEqual([]);
  });
});
