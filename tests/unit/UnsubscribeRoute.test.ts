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
import { POST as postLeads, PUT as putLeads } from '@/app/api/leads/route';
import { POST as syncLeads } from '@/app/api/leads/sync/route';
import { POST as postV1Leads } from '@/app/api/v1/leads/route';
import { generateUnsubscribeSignature } from '@/core/security/crypto';
import { hashSuppressedEmail } from '@/core/security/suppression';

class MemoryDriver implements IJsonStorageDriver {
  private data = new Map<string, unknown>();

  read<T>(key: string, defaultValue: T): T {
    return this.data.has(key) ? structuredClone(this.data.get(key)) as T : defaultValue;
  }

  readStrict<T>(key: string, defaultValue: T): T {
    return this.read(key, defaultValue);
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
    const sig = generateUnsubscribeSignature(lead.id, lead.campaignId);
    const request = new NextRequest(
      `http://localhost/api/track/unsubscribe?leadId=${lead.id}&campaignId=${lead.campaignId}&sig=${sig}`
    );

    const response = await getUnsubscribe(request);
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('method="post"');
    expect((await leadRepo.getLeadById(lead.id))?.status).toBe('pending');
    expect(await blocklistRepo.getBlocklist()).toHaveLength(0);
  });

  it('rejects GET and POST unsubscribe with 403 when signature is missing or invalid and 400 when campaignId is missing', async () => {
    const missingSigRes = await getUnsubscribe(
      new NextRequest(
        `http://localhost/api/track/unsubscribe?leadId=${lead.id}&campaignId=${lead.campaignId}`
      )
    );
    expect(missingSigRes.status).toBe(403);

    const invalidSigRes = await postUnsubscribe(
      new NextRequest(
        `http://localhost/api/track/unsubscribe?leadId=${lead.id}&campaignId=${lead.campaignId}&sig=bad-signature`,
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '198.51.100.14' }
        }
      )
    );
    expect(invalidSigRes.status).toBe(403);
    expect((await leadRepo.getLeadById(lead.id))?.status).toBe('pending');

    const missingCampaignRes = await getUnsubscribe(
      new NextRequest(`http://localhost/api/track/unsubscribe?leadId=${lead.id}&sig=anything`)
    );
    expect(missingCampaignRes.status).toBe(400);
  });

  it('applies the unsubscribe on POST, is idempotent on repeat POST, and records suppression with workspace context', async () => {
    const sig = generateUnsubscribeSignature(lead.id, lead.campaignId);
    const url = `http://localhost/api/track/unsubscribe?leadId=${lead.id}&campaignId=${lead.campaignId}&sig=${sig}`;

    const response = await postUnsubscribe(
      new NextRequest(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-forwarded-for': '198.51.100.15'
        },
        body: 'List-Unsubscribe=One-Click'
      })
    );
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

    const repeatResponse = await postUnsubscribe(
      new NextRequest(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'x-forwarded-for': '198.51.100.15'
        },
        body: 'List-Unsubscribe=One-Click'
      })
    );
    expect(repeatResponse.status).toBe(200);
    expect(await blocklistRepo.getBlocklist()).toHaveLength(1);
  });

  it('returns 500 HTML and keeps lead unchanged when blocklist persistence fails on POST', async () => {
    vi.spyOn(blocklistRepo, 'addToBlocklist').mockRejectedValueOnce(new Error('DB write error'));
    const sig = generateUnsubscribeSignature(lead.id, lead.campaignId);
    const response = await postUnsubscribe(
      new NextRequest(
        `http://localhost/api/track/unsubscribe?leadId=${lead.id}&campaignId=${lead.campaignId}&sig=${sig}`,
        {
          method: 'POST',
          headers: { 'x-forwarded-for': '198.51.100.17' }
        }
      )
    );

    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect((await leadRepo.getLeadById(lead.id))?.status).toBe('pending');
  });

  it('does not unsubscribe when the campaign does not match the lead', async () => {
    const sig = generateUnsubscribeSignature(lead.id, 'other-campaign');
    const request = new NextRequest(
      `http://localhost/api/track/unsubscribe?leadId=${lead.id}&campaignId=other-campaign&sig=${sig}`,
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
    expect(await blocklistRepo.isBlocked(lead.email, lead.workspaceId)).toBe(true);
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
    expect((await leadRepo.getLeadById(lead.id))?.status).toBe('unsubscribed');
  });

  it('blocks GDPR sha256-hashed suppressed emails across sync, POST /api/leads, and POST /api/v1/leads', async () => {
    const hashed = hashSuppressedEmail('erased@example.com');
    await blocklistRepo.addToBlocklist({
      workspaceId: 'ws-test',
      type: 'email',
      value: hashed,
      reason: 'manual'
    });

    const syncRes = await syncLeads(
      new NextRequest('http://localhost/api/leads/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          campaignId: lead.campaignId,
          workspaceId: lead.workspaceId,
          rows: [{ Email: 'ERASED@example.com' }],
          emailColumn: 'Email',
          selectedColumns: ['Email']
        })
      })
    );
    expect(syncRes.status).toBe(200);
    expect((await syncRes.json()).skippedSuppressedCount).toBe(1);

    const postRes = await postLeads(
      new NextRequest('http://localhost/api/leads?workspaceId=ws-test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify([{ campaignId: lead.campaignId, email: 'erased@example.com' }])
      })
    );
    expect(postRes.status).toBe(201);
    expect(await postRes.json()).toHaveLength(0);

    const v1Res = await postV1Leads(
      new NextRequest('http://localhost/api/v1/leads?workspaceId=ws-test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ campaignId: lead.campaignId, email: 'erased@example.com' })
      })
    );
    expect(v1Res.status).toBe(200);
    const v1Data = await v1Res.json();
    expect(v1Data.addedCount).toBe(0);
    expect(v1Data.skippedSuppressed).toBe(1);
    expect(v1Data.suppressed).toContain('erased@example.com');
  });

  it('prevents reactivating unsubscribed/blocklisted contacts via update_lead and skips blocklisted leads on reset_status', async () => {
    leadRepo.saveLeads([
      { ...lead, id: 'l-unsub', email: 'unsub@example.com', status: 'unsubscribed' },
      { ...lead, id: 'l-bl', email: 'bl@example.com', status: 'sent' }
    ]);
    await blocklistRepo.addToBlocklist({
      workspaceId: 'ws-test',
      type: 'email',
      value: 'bl@example.com',
      reason: 'manual'
    });

    const reactivateRes = await putLeads(
      new NextRequest('http://localhost/api/leads?workspaceId=ws-test', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'update_lead',
          lead: { ...lead, id: 'l-unsub', email: 'unsub@example.com', status: 'pending' }
        })
      })
    );
    expect(reactivateRes.status).toBe(409);

    const emailSwapRes = await putLeads(
      new NextRequest('http://localhost/api/leads?workspaceId=ws-test', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'update_lead',
          lead: { ...lead, id: 'l-unsub', email: 'new@example.com', status: 'unsubscribed' }
        })
      })
    );
    expect(emailSwapRes.status).toBe(409);

    const resetRes = await putLeads(
      new NextRequest(`http://localhost/api/leads?campaignId=${lead.campaignId}&workspaceId=ws-test`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'reset_status' })
      })
    );
    expect(resetRes.status).toBe(200);
    const resetData = await resetRes.json();
    expect(resetData.skippedUnsubscribedCount).toBe(2);
    expect((await leadRepo.getLeadById('l-bl'))?.status).toBe('unsubscribed');
  });

  it('normalizes per-row countryColumn overrides and enforces processingContext max length', async () => {
    const res = await syncLeads(
      new NextRequest('http://localhost/api/leads/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          campaignId: lead.campaignId,
          workspaceId: lead.workspaceId,
          rows: [
            { Email: 'row-country@example.com', Country: 'México' }
          ],
          emailColumn: 'Email',
          countryColumn: 'Country',
          selectedColumns: ['Email', 'Country'],
          processingContext: {
            countryCode: 'AR',
            audienceType: 'business',
            source: 'Mixed sheet'
          }
        })
      })
    );
    expect(res.status).toBe(200);
    const allLeads = await leadRepo.getLeads(lead.campaignId, lead.workspaceId);
    const syncedLead = allLeads.find(l => l.email === 'row-country@example.com');
    expect(syncedLead?.processingContext?.countryCode).toBe('MX');

    const longRes = await syncLeads(
      new NextRequest('http://localhost/api/leads/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          campaignId: lead.campaignId,
          workspaceId: lead.workspaceId,
          rows: [{ Email: 'too-long@example.com' }],
          emailColumn: 'Email',
          selectedColumns: ['Email'],
          processingContext: {
            evidenceNote: 'x'.repeat(1001)
          }
        })
      })
    );
    expect(longRes.status).toBe(400);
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
