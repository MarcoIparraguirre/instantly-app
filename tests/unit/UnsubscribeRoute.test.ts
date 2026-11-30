import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Lead } from '@/types';
import { IJsonStorageDriver } from '@/core/storage/JsonDriver';
import { LeadRepository } from '@/core/storage/LeadRepository';
import { BlocklistRepository } from '@/core/storage/BlocklistRepository';

const { mockContainer } = vi.hoisted(() => ({
  mockContainer: {} as Record<string, unknown>
}));

vi.mock('@/core/container', () => ({ container: mockContainer }));

import { GET as getUnsubscribe, POST as postUnsubscribe } from '@/app/api/track/unsubscribe/route';
import { PUT as putLeads } from '@/app/api/leads/route';
import { POST as syncLeads } from '@/app/api/leads/sync/route';

class MemoryDriver implements IJsonStorageDriver {
  private data = new Map<string, unknown>();

  read<T>(key: string, defaultValue: T): T {
    return this.data.has(key) ? structuredClone(this.data.get(key)) as T : defaultValue;
  }

  write<T>(key: string, value: T): void {
    this.data.set(key, structuredClone(value));
  }
}

describe('unsubscribe and suppression protections', () => {
  let leadRepo: LeadRepository;
  let blocklistRepo: BlocklistRepository;

  const lead: Lead = {
    id: 'lead-unsubscribe-1',
    workspaceId: 'ws-test',
    campaignId: 'campaign-unsubscribe-1',
    email: 'person@example.com',
    firstName: 'Test',
    lastName: 'Contact',
    companyName: 'Example',
    status: 'pending',
    currentStep: 1
  };

  beforeEach(() => {
    const driver = new MemoryDriver();
    leadRepo = new LeadRepository(driver);
    blocklistRepo = new BlocklistRepository(driver);
    leadRepo.saveLeads([{ ...lead }]);
    Object.assign(mockContainer, {
      leadRepo,
      blocklistRepo,
      webhookDispatcher: { trigger: vi.fn().mockResolvedValue(undefined) }
    });
  });

  it('shows a confirmation page on GET without changing contact status', async () => {
    const request = new NextRequest(
      'http://localhost/api/track/unsubscribe?leadId=lead-unsubscribe-1&campaignId=campaign-unsubscribe-1'
    );

    const response = await getUnsubscribe(request);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('method="post"');
    expect((await leadRepo.getLeadById(lead.id))?.status).toBe('pending');
    expect(await blocklistRepo.getBlocklist()).toHaveLength(0);
  });

  it('applies the unsubscribe on POST and records suppression with workspace context', async () => {
    const request = new NextRequest(
      'http://localhost/api/track/unsubscribe?leadId=lead-unsubscribe-1&campaignId=campaign-unsubscribe-1',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-forwarded-for': '198.51.100.15'
        },
        body: 'List-Unsubscribe=One-Click'
      }
    );

    const response = await postUnsubscribe(request);
    const updatedLead = await leadRepo.getLeadById(lead.id);
    const blocklist = await blocklistRepo.getBlocklist();

    expect(response.status).toBe(200);
    expect(updatedLead?.status).toBe('unsubscribed');
    expect(blocklist).toHaveLength(1);
    expect(blocklist[0]).toMatchObject({
      workspaceId: 'ws-test',
      value: lead.email,
      reason: 'unsubscribed'
    });
  });

  it('does not unsubscribe when the campaign does not match the lead', async () => {
    const request = new NextRequest(
      'http://localhost/api/track/unsubscribe?leadId=lead-unsubscribe-1&campaignId=other-campaign',
      {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.16' }
      }
    );

    const response = await postUnsubscribe(request);

    expect(response.status).toBe(404);
    expect((await leadRepo.getLeadById(lead.id))?.status).toBe('pending');
    expect(await blocklistRepo.getBlocklist()).toHaveLength(0);
  });

  it('keeps unsubscribed contacts unchanged when resetting a campaign', async () => {
    const unsubscribedLead = { ...lead, status: 'unsubscribed' as const };
    leadRepo.saveLeads([unsubscribedLead]);
    const request = new NextRequest(
      'http://localhost/api/leads?campaignId=campaign-unsubscribe-1&workspaceId=ws-test',
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'reset_status' })
      }
    );

    const response = await putLeads(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.skippedUnsubscribedCount).toBe(1);
    expect((await leadRepo.getLeadById(lead.id))?.status).toBe('unsubscribed');
  });

  it('adds manually unsubscribed contacts to the suppression list', async () => {
    const updatedLead = { ...lead, status: 'unsubscribed' as const };
    const request = new NextRequest('http://localhost/api/leads', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'update_lead', lead: updatedLead })
    });

    const response = await putLeads(request);

    expect(response.status).toBe(200);
    expect(await blocklistRepo.isBlocked(lead.email)).toBe(true);
  });

  it('does not reimport a contact present in the suppression list', async () => {
    await blocklistRepo.addToBlocklist({
      workspaceId: 'ws-test',
      type: 'email',
      value: lead.email,
      reason: 'unsubscribed'
    });
    const request = new NextRequest('http://localhost/api/leads/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        campaignId: lead.campaignId,
        workspaceId: lead.workspaceId,
        rows: [{ Email: lead.email }],
        emailColumn: 'Email',
        selectedColumns: ['Email']
      })
    });

    const response = await syncLeads(request);
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.skippedSuppressedCount).toBe(1);
    expect(payload.newAddedCount).toBe(0);
    expect(payload.leads).toHaveLength(0);
    expect((await leadRepo.getLeadById(lead.id))?.status).toBe('pending');
  });

  it('stores declared import context during batch sync', async () => {
    const request = new NextRequest('http://localhost/api/leads/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        campaignId: lead.campaignId,
        workspaceId: lead.workspaceId,
        rows: [{ Email: lead.email }],
        emailColumn: 'Email',
        selectedColumns: ['Email'],
        processingContext: {
          countryCode: 'MX',
          audienceType: 'business',
          source: 'CRM export',
          collectedAt: '2026-01-15',
          evidenceNote: 'source record 42'
        }
      })
    });

    const response = await syncLeads(request);
    const updatedLead = await leadRepo.getLeadById(lead.id);

    expect(response.status).toBe(200);
    expect(updatedLead?.processingContext).toEqual({
      countryCode: 'MX',
      audienceType: 'business',
      source: 'CRM export',
      collectedAt: '2026-01-15',
      evidenceNote: 'source record 42'
    });
  });

  it('rejects invalid collection dates in import context', async () => {
    const request = new NextRequest('http://localhost/api/leads/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        campaignId: lead.campaignId,
        workspaceId: lead.workspaceId,
        rows: [{ Email: lead.email }],
        emailColumn: 'Email',
        selectedColumns: ['Email'],
        processingContext: { collectedAt: '2026-02-31' }
      })
    });

    const response = await syncLeads(request);

    expect(response.status).toBe(400);
  });
});
