import type { Lead, LeadStatus } from '@/types';

export type LeadCount = { campaign_id: string; status: LeadStatus; quantity: number; contacted: number };
export function countLeads(rows: LeadCount[], campaign?: string, status?: LeadStatus) {
  return rows.reduce((sum,row) => (!campaign || row.campaign_id===campaign) && (!status || row.status===status) ? sum+row.quantity : sum,0);
}
export function summarizeLeads(leads: Lead[]): LeadCount[] {
  const counts = new Map<string,LeadCount>();
  for (const lead of leads) {
    const key=JSON.stringify([lead.campaignId,lead.status]);
    const row=counts.get(key) || {campaign_id:lead.campaignId,status:lead.status,quantity:0,contacted:0};
    row.quantity++;
    if (lead.lastContactedAt) row.contacted++;
    counts.set(key,row);
  }
  return [...counts.values()];
}
