import { container } from '@/core/container';

export interface DispatchLog {
  timestamp: string;
  leadEmail: string;
  senderEmail: string;
  subject: string;
  stepNumber: number;
  status: 'sent' | 'simulated' | 'suppressed' | 'skipped' | 'error';
  error?: string;
}

export interface CampaignRunResult {
  campaignId: string;
  totalPending: number;
  processed: number;
  sentCount: number;
  bouncedCount?: number;
  suppressedCount?: number;
  skippedCount?: number;
  remainingPending?: number;
  dailyLimitReached?: boolean;
  campaignSentToday?: number;
  campaignDailyLimit?: number;
  outsideScheduleWindow?: boolean;
  scheduledWindow?: string;
  logs: DispatchLog[];
}

export async function executeCampaignStep(
  campaignId: string,
  options?: {
    simulationOnly?: boolean;
    batchSize?: number;
    respectSchedule?: boolean;
    baseUrl?: string;
  }
): Promise<CampaignRunResult> {
  return container.dispatcher.dispatchStep(campaignId, options);
}
