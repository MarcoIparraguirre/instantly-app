import type { IJsonStorageDriver } from '../storage/JsonDriver';
import { aggregateAnalytics, fillAnalyticsHistory, validateAnalyticsFilter, type AnalyticsEvent, type AnalyticsFilter, type AnalyticsReport } from './analytics';

export class LocalAnalyticsStore {
  constructor(private driver: IJsonStorageDriver) {}
  read() { return this.driver.read<{ startedAt: string; events: AnalyticsEvent[] }>('analytics.json', { startedAt: new Date().toISOString(), events: [] }); }
  record(event: AnalyticsEvent): boolean {
    const data = this.read();
    if (data.events.some(e => e.workspace_id === event.workspace_id && e.campaign_id === event.campaign_id && e.lead_id === event.lead_id && e.kind === event.kind && e.event_key === event.event_key)) return false;
    data.events.push(event);
    this.driver.write('analytics.json', data);
    return true;
  }
  removeLeads(ids: Set<string>) {
    const data = this.read();
    this.driver.write('analytics.json', { ...data, events: data.events.filter(e => !ids.has(e.lead_id)) });
  }
}

export class AnalyticsService {
  constructor(private driver: IJsonStorageDriver, private database: boolean) {}
  async record(event: AnalyticsEvent): Promise<boolean> {
    if (!this.database) return new LocalAnalyticsStore(this.driver).record(event);
    const { supabase } = await import('../supabase/client');
    // Ordinary INSERT avoids needing UPDATE permission for immutable observations.
    const { error } = await supabase.from('analytics_events').insert(event);
    if (error?.code === '23505') return false;
    if (error) throw new Error('Analytics event could not be recorded', { cause: error });
    return true;
  }
  async report(filter: AnalyticsFilter): Promise<AnalyticsReport> {
    validateAnalyticsFilter(filter);
    if (!this.database) {
      const data = new LocalAnalyticsStore(this.driver).read();
      return aggregateAnalytics(data.events, filter, data.startedAt);
    }
    const { supabase } = await import('../supabase/client');
    const { data, error } = await supabase.rpc('analytics_report', {
      p_workspace: filter.workspaceId, p_campaign: filter.campaignId || null,
      p_from: filter.from || null, p_to: filter.to || null, p_zone: filter.timezone, p_bucket: filter.bucket,
    });
    if (error || !data) throw new Error('Analytics report unavailable', { cause: error });
    return fillAnalyticsHistory(data as AnalyticsReport, filter);
  }
}
