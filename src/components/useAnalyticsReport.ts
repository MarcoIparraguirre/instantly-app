'use client';
import { useEffect, useState } from 'react';
import type { AnalyticsFilter, AnalyticsReport } from '@/core/services/analytics';

export function useAnalyticsReport(filter: AnalyticsFilter, revision: number | string = 0, enabled = true) {
  const params = new URLSearchParams({ workspaceId: filter.workspaceId, timezone: filter.timezone, bucket: filter.bucket });
  if (filter.campaignId) params.set('campaignId', filter.campaignId);
  if (filter.from) params.set('from', filter.from);
  if (filter.to) params.set('to', filter.to);
  const url = `/api/analytics?${params}`;
  const key = `${url}:${revision}`;
  const [result, setResult] = useState<{ key: string; data?: AnalyticsReport; error?: boolean }>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch(url, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Analytics unavailable');
        return await response.json() as AnalyticsReport;
      })
      .then(data => { if (!controller.signal.aborted) setResult({ key, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ key, error: true }); });
    return () => controller.abort();
  }, [url, key, enabled]);
  return { data: enabled && result?.key === key ? result.data : undefined,
    error: enabled && result?.key === key && result.error,
    loading: enabled && result?.key !== key };
}
