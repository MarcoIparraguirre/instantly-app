import { Campaign } from '@/types';

export interface CopilotActionResult {
  reply: string;
  updatedCampaign: Campaign;
}

export interface ICopilotActionHandler {
  readonly toolName: string;
  execute(parameters: Record<string, unknown>, campaign: Campaign): Promise<CopilotActionResult>;
}
