import { paged } from '../helpers/paged';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { IJsonStorageDriver } from '@/core/storage/JsonDriver';
import { CampaignRepository } from '@/core/storage/CampaignRepository';
import { LeadRepository } from '@/core/storage/LeadRepository';
import { AccountRepository } from '@/core/storage/AccountRepository';
import { BlocklistRepository } from '@/core/storage/BlocklistRepository';
import { ThreadRepository } from '@/core/storage/ThreadRepository';
import { SupabaseAccountRepository } from '@/core/storage/supabase/SupabaseAccountRepository';
import { generateUnsubscribeSignature } from '@/core/security/crypto';
import { parseSuppressionEntry, FREE_EMAIL_DOMAINS } from '@/core/security/suppressionParser';
import type { Campaign, EmailThread, SenderAccount } from '@/types';

class InMemoryDriver implements IJsonStorageDriver {
  private store = new Map<string, unknown>();
  read<T>(filename: string, defaultValue: T): T {
    return this.store.has(filename)
      ? (JSON.parse(JSON.stringify(this.store.get(filename))) as T)
      : JSON.parse(JSON.stringify(defaultValue)) as T;
  }
  readStrict<T>(filename: string, defaultValue: T): T {
    return this.read(filename, defaultValue);
  }
  write<T>(filename: string, data: T): void {
    this.store.set(filename, JSON.parse(JSON.stringify(data)));
  }
}

const { mockContainer } = vi.hoisted(() => ({
  mockContainer: {} as Record<string, unknown>,
}));

vi.mock('@/core/container', () => ({
  container: mockContainer,
}));

import { GET as getAccounts, POST as postAccounts, PATCH as patchAccounts, DELETE as deleteAccounts } from '@/app/api/accounts/route';
import { POST as verifySmtpRoute } from '@/app/api/accounts/verify-smtp/route';
import { POST as dnsCheckRoute } from '@/app/api/accounts/dns-check/route';
import { GET as getBlocklist, POST as postBlocklist } from '@/app/api/blocklist/route';
import { POST as syncLeads } from '@/app/api/leads/sync/route';
import { PUT as putLeads } from '@/app/api/leads/route';
import { POST as postUnsubscribe } from '@/app/api/track/unsubscribe/route';
import { POST as postUniboxSync } from '@/app/api/unibox/sync/route';
import { PATCH as patchUniboxThread } from '@/app/api/unibox/threads/route';

function makeCampaign(overrides: Partial<Campaign> = {}): Campaign {
  return {
    id: 'camp-1',
    workspaceId: 'ws-primary',
    name: 'Test Sequence',
    status: 'draft',
    steps: [{ id: 's1', stepNumber: 1, waitDays: 0, variants: [{ id: 'v1', name: 'Var A', subject: 'Hi', body: 'Body' }] }],
    schedule: {
      timing: { from: '09:00', to: '17:00' },
      days: [1, 2, 3, 4, 5],
      timezone: 'America/Buenos_Aires',
      dailyLimit: 50,
      strategy: 'office-hours',
    },
    senderAccountIds: [],
    openTracking: true,
    clickTracking: false,
    stats: { sent: 0, opened: 0, replied: 0, bounced: 0, opportunities: 0 },
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeAccount(overrides: Partial<SenderAccount> = {}): SenderAccount {
  return {
    id: 'acc-1',
    workspaceId: 'ws-primary',
    name: 'Primary Sender',
    email: 'sender@empresa.com',
    provider: 'google',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 587,
    smtpUser: 'sender@empresa.com',
    smtpPass: 'real-secret-password',
    dailyLimit: 50,
    sentToday: 0,
    status: 'active',
    warmupEnabled: true,
    dnsChecks: [],
    ...overrides,
  };
}

describe('Fase 3 Regression Suite (AuditFixesRegression)', () => {
  let driver: InMemoryDriver;
  let campaignRepo: CampaignRepository;
  let leadRepo: LeadRepository;
  let accountRepo: AccountRepository;
  let blocklistRepo: BlocklistRepository;
  let threadRepo: ThreadRepository;

  beforeEach(() => {
    driver = new InMemoryDriver();
    campaignRepo = new CampaignRepository(driver);
    leadRepo = new LeadRepository(driver);
    accountRepo = new AccountRepository(driver);
    blocklistRepo = new BlocklistRepository(driver);
    threadRepo = new ThreadRepository(driver);

    // Clear default mock seeds for clean workspace setup
    accountRepo.saveAccounts([]);
    campaignRepo.saveCampaigns([makeCampaign()]);
    leadRepo.saveLeads([]);
    driver.write('unibox_threads', []);
    driver.write('workspaces', [
      { id: 'ws-primary', name: 'Primary', clientName: 'Primary', credits: 1000, plan: 'agency', subscriptionStatus: 'active', maxAccounts: 50, maxLeads: 10000 },
    ]);

    Object.assign(mockContainer, {
      storageDriver: driver,
      campaignRepo,
      leadRepo,
      accountRepo,
      blocklistRepo,
      threadRepo,
      dnsChecker: {
        auditDomain: vi.fn().mockResolvedValue({
          domain: 'empresa.com',
          spf: { valid: true, record: 'v=spf1 include:_spf.google.com ~all', details: 'SPF OK' },
          dmarc: { valid: false, details: 'No DMARC' },
          dkim: { valid: true, selector: 'google', details: 'DKIM OK' },
          mx: { valid: true, records: ['ASPMX.L.GOOGLE.COM'], details: 'MX OK' },
          ctd: { valid: false, details: 'No CTD' },
          overallHealth: 65,
        }),
      },
      smtpMailer: {
        send: vi.fn().mockResolvedValue({ success: true, mode: 'simulated' }),
        verify: vi.fn().mockResolvedValue({ success: true, latencyMs: 42 }),
      },
      uniboxClassifier: {
        classify: vi.fn().mockReturnValue({ sentiment: 'interested' }),
        processIncomingReply: vi.fn().mockResolvedValue(undefined),
      },
      webhookDispatcher: {
        trigger: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('1. POST /api/accounts uses real DNS audit and falls back to unaudited when DNS check fails or is skipped', async () => {
    const resOk = await postAccounts(
      new NextRequest('http://localhost/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'sales@empresa.com', smtpPass: 'app-pass', workspaceId: 'ws-primary' }),
      })
    );
    const createdOk = await resOk.json();
    expect(resOk.status).toBe(201);
    expect(createdOk.healthScore).toBe(65);
    expect(createdOk.dnsChecks).toHaveLength(5);
    expect(createdOk.dnsChecks.find((d: { type: string }) => d.type === 'SPF')?.valid).toBe(true);
    expect(createdOk.dnsChecks.find((d: { type: string }) => d.type === 'DMARC')?.valid).toBe(false);

    // Fallback when auditDomain rejects
    (mockContainer.dnsChecker as { auditDomain: ReturnType<typeof vi.fn> }).auditDomain.mockRejectedValueOnce(new Error('DNS timeout'));
    const resFallback = await postAccounts(
      new NextRequest('http://localhost/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'backup@nodns.invalid', smtpPass: 'app-pass', workspaceId: 'ws-primary' }),
      })
    );
    const createdFallback = await resFallback.json();
    expect(resFallback.status).toBe(201);
    expect(createdFallback.healthScore).toBeUndefined();
    expect(createdFallback.dnsChecks).toEqual([]);
  });

  it('2. PATCH /api/accounts updates dailyLimit, warmupEnabled, paused status, preserves smtpPass, and isolates workspaces', async () => {
    accountRepo.saveAccounts([makeAccount({ id: 'acc-p1', workspaceId: 'ws-primary', smtpPass: 'secret-123' })]);

    const patchRes = await patchAccounts(
      new NextRequest('http://localhost/api/accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'acc-p1',
          workspaceId: 'ws-primary',
          dailyLimit: 90,
          warmupEnabled: false,
          status: 'paused',
          smtpPass: '••••••••',
        }),
      })
    );
    const patched = await patchRes.json();
    expect(patchRes.status).toBe(200);
    expect(patched.dailyLimit).toBe(90);
    expect(patched.warmupEnabled).toBe(false);
    expect(patched.status).toBe('paused');
    expect(accountRepo.getAccountById('acc-p1')?.smtpPass).toBe('secret-123');

    const crossRes = await patchAccounts(
      new NextRequest('http://localhost/api/accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'acc-p1', workspaceId: 'ws-other', dailyLimit: 10 }),
      })
    );
    expect(crossRes.status).toBe(404);
  });

  it('3. DELETE /api/accounts enforces workspace isolation, blocks active campaign mailboxes with 409, and unassigns on force=true', async () => {
    accountRepo.saveAccounts([makeAccount({ id: 'acc-del', workspaceId: 'ws-primary' })]);
    campaignRepo.saveCampaigns([
      makeCampaign({ id: 'camp-active', workspaceId: 'ws-primary', status: 'active', senderAccountIds: ['acc-del'] }),
    ]);

    const crossDel = await deleteAccounts(
      new NextRequest('http://localhost/api/accounts?id=acc-del&workspaceId=ws-other', { method: 'DELETE' })
    );
    expect(crossDel.status).toBe(404);

    const conflictDel = await deleteAccounts(
      new NextRequest('http://localhost/api/accounts?id=acc-del&workspaceId=ws-primary', { method: 'DELETE' })
    );
    expect(conflictDel.status).toBe(409);
    const conflictData = await conflictDel.json();
    expect(conflictData.code).toBe('ACCOUNT_IN_ACTIVE_CAMPAIGNS');
    expect(conflictData.activeCampaigns).toHaveLength(1);

    const forceDel = await deleteAccounts(
      new NextRequest('http://localhost/api/accounts?id=acc-del&workspaceId=ws-primary&force=true', { method: 'DELETE' })
    );
    expect(forceDel.status).toBe(200);
    expect(accountRepo.getAccountById('acc-del')).toBeUndefined();
    expect(campaignRepo.getCampaignById('camp-active')?.senderAccountIds).toEqual([]);

    const getAfter = await (await getAccounts(new NextRequest('http://localhost/api/accounts?workspaceId=ws-primary'))).json();
    expect(getAfter).toHaveLength(0);
  });

  it('4 & 5. /api/accounts/dns-check persists audit when accountId is given and /api/accounts/verify-smtp verifies workspace mailbox', async () => {
    accountRepo.saveAccounts([makeAccount({ id: 'acc-v1', workspaceId: 'ws-primary' })]);

    const dnsRes = await dnsCheckRoute(
      new NextRequest('http://localhost/api/accounts/dns-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: 'empresa.com', accountId: 'acc-v1', workspaceId: 'ws-primary' }),
      })
    );
    const dnsData = await dnsRes.json();
    expect(dnsRes.status).toBe(200);
    expect(dnsData.persisted).toBe(true);
    expect(accountRepo.getAccountById('acc-v1')?.healthScore).toBe(65);
    expect(accountRepo.getAccountById('acc-v1')?.dnsChecks).toHaveLength(5);

    const verifyRes = await verifySmtpRoute(
      new NextRequest('http://localhost/api/accounts/verify-smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: 'acc-v1', workspaceId: 'ws-primary' }),
      })
    );
    const verifyData = await verifyRes.json();
    expect(verifyRes.status).toBe(200);
    expect(verifyData.success).toBe(true);
    expect(verifyData.latencyMs).toBe(42);
  });

  it('6. SupabaseAccountRepository maps 20261123 hardening columns and respects 0 / null healthScore', async () => {
    const mockRow = {
      id: 'acc-supa-1',
      workspace_id: 'ws-primary',
      name: 'Supa Mailbox',
      email: 'supa@empresa.com',
      provider: 'smtp',
      smtp_host: 'smtp.empresa.com',
      smtp_port: 587,
      smtp_user: 'supa@empresa.com',
      smtp_pass: 'pass',
      daily_limit: 40,
      sent_today: 5,
      status: 'paused',
      warmup_enabled: false,
      warmup_today: 0,
      warmup_total: 12,
      warmup_rescue_rate: 0,
      health_score: null,
      dns_checks: [],
      bounce_count: 3,
      total_sent: 75,
      warmup_ramp_day: 6,
      warmup_network_opt_in: false,
      paused_reason: 'High bounce rate',
      last_used_at: '2026-12-01T10:00:00.000Z',
    };

    const upsertSpy = vi.fn().mockResolvedValue({ error: null });
    const mockClient = {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({ order: vi.fn().mockReturnValue(paged({ data: [mockRow], error: null })) }),
        upsert: upsertSpy,
      }),
    } as unknown as SupabaseClient;

    const repo = new SupabaseAccountRepository(mockClient);
    const accounts = await repo.getAccounts();
    expect(accounts[0].status).toBe('paused');
    expect(accounts[0].healthScore).toBeUndefined();
    expect(accounts[0].warmupRescueRate).toBe(0);
    expect(accounts[0].bounceCount).toBe(3);
    expect(accounts[0].totalSent).toBe(75);
    expect(accounts[0].warmupRampDay).toBe(6);
    expect(accounts[0].warmupNetworkOptIn).toBe(false);
    expect(accounts[0].pausedReason).toBe('High bounce rate');
    expect(accounts[0].lastUsedAt).toBe('2026-12-01T10:00:00.000Z');

    await repo.saveAccounts(accounts);
    expect(upsertSpy).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          health_score: null,
          warmup_rescue_rate: 0,
          bounce_count: 3,
          total_sent: 75,
          warmup_ramp_day: 6,
          warmup_network_opt_in: false,
          paused_reason: 'High bounce rate',
        }),
      ],
      { onConflict: 'id' }
    );
  });

  it('7. parseSuppressionEntry normalizes @domain, URLs, emails, sha256 tokens and flags free domains', () => {
    expect(FREE_EMAIL_DOMAINS.has('gmail.com')).toBe(true);
    expect(parseSuppressionEntry('@Empresa.COM')).toMatchObject({ ok: true, type: 'domain', value: 'empresa.com', isFreeDomain: false });
    expect(parseSuppressionEntry('https://www.MiEmpresa.com/contacto?ref=1')).toMatchObject({ ok: true, type: 'domain', value: 'miempresa.com', isFreeDomain: false });
    expect(parseSuppressionEntry('gmail.com')).toMatchObject({ ok: true, type: 'domain', value: 'gmail.com', isFreeDomain: true });
    expect(parseSuppressionEntry('Ana.Perez@Empresa.com')).toMatchObject({ ok: true, type: 'email', value: 'ana.perez@empresa.com', isFreeDomain: false });
    const hashToken = `sha256:${'a'.repeat(64)}`;
    expect(parseSuppressionEntry(hashToken)).toMatchObject({ ok: true, type: 'email', value: hashToken });
    expect(parseSuppressionEntry('invalido con espacios').ok).toBe(false);
  });

  it('8. Blocklist GET ?check is scoped without leaking cross-workspace rows; POST handles dryRun, free domain 422, bulk, and workspace lead opt-out', async () => {
    await blocklistRepo.addToBlocklist({ workspaceId: 'ws-other', type: 'domain', value: 'competitor.io', reason: 'manual' });
    leadRepo.saveLeads([
      { id: 'l-1', workspaceId: 'ws-primary', campaignId: 'camp-1', email: 'ceo@targetco.com', firstName: 'CEO', lastName: 'Co', companyName: 'Target', status: 'pending', currentStep: 1 },
      { id: 'l-2', workspaceId: 'ws-primary', campaignId: 'camp-2', email: 'sales@targetco.com', firstName: 'Sales', lastName: 'Co', companyName: 'Target', status: 'sent', currentStep: 1 },
    ]);

    const allowedRes = await getBlocklist(new NextRequest('http://localhost/api/blocklist?workspaceId=ws-primary&check=juan@allowed.io'));
    const allowedData = await allowedRes.json();
    expect(allowedRes.status).toBe(200);
    expect(allowedData.blocked).toBe(false);

    const checkRes = await getBlocklist(new NextRequest('http://localhost/api/blocklist?workspaceId=ws-primary&check=juan@competitor.io'));
    const checkData = await checkRes.json();
    expect(checkRes.status).toBe(200);
    expect(checkData.blocked).toBe(false);
    expect(checkData.inCurrentWorkspace).toBe(false);

    const checkDomainRes = await getBlocklist(new NextRequest('http://localhost/api/blocklist?workspaceId=ws-primary&check=@competitor.io'));
    const checkDomainData = await checkDomainRes.json();
    expect(checkDomainData.blocked).toBe(false);
    expect(checkDomainData.inCurrentWorkspace).toBe(false);

    // Ensure regular GET remains workspace isolated
    const wsPrimaryList = await (await getBlocklist(new NextRequest('http://localhost/api/blocklist?workspaceId=ws-primary'))).json();
    expect(wsPrimaryList).toHaveLength(0);

    // Free domain without allowFreeDomain -> 422
    const freeRes = await postBlocklist(
      new NextRequest('http://localhost/api/blocklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: 'ws-primary', value: 'gmail.com' }),
      })
    );
    expect(freeRes.status).toBe(422);

    // dryRun preview
    const dryRes = await postBlocklist(
      new NextRequest('http://localhost/api/blocklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: 'ws-primary', value: 'https://www.targetco.com/about', dryRun: true }),
      })
    );
    const dryData = await dryRes.json();
    expect(dryRes.status).toBe(200);
    expect(dryData.affectedLeadsCount).toBe(2);
    expect(await blocklistRepo.getBlocklist('ws-primary')).toHaveLength(0);

    // Real bulk add propagates unsubscribed to workspace leads
    const bulkRes = await postBlocklist(
      new NextRequest('http://localhost/api/blocklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: 'ws-primary', values: ['@targetco.com', 'solo@otro.com'], reason: 'manual' }),
      })
    );
    const bulkData = await bulkRes.json();
    expect(bulkRes.status).toBe(201);
    expect(bulkData.added).toHaveLength(2);
    expect(bulkData.propagatedLeadsCount).toBe(2);
    expect((await leadRepo.getLeadById('l-1'))?.status).toBe('unsubscribed');
    expect((await leadRepo.getLeadById('l-2'))?.status).toBe('unsubscribed');
  });

  it('9. POST /api/track/unsubscribe propagates unsubscribed status to sibling leads in same workspace', async () => {
    leadRepo.saveLeads([
      { id: 'l-sib-1', workspaceId: 'ws-primary', campaignId: 'camp-1', email: 'same@client.com', firstName: 'Same', lastName: 'One', companyName: 'C', status: 'sent', currentStep: 1 },
      { id: 'l-sib-2', workspaceId: 'ws-primary', campaignId: 'camp-2', email: 'SAME@client.com', firstName: 'Same', lastName: 'One', companyName: 'C', status: 'pending', currentStep: 1, customVariables: { ESTADO: 'Pendiente' } },
    ]);

    const sig = generateUnsubscribeSignature('l-sib-1', 'camp-1');
    const res = await postUnsubscribe(
      new NextRequest(`http://localhost/api/track/unsubscribe?leadId=l-sib-1&campaignId=camp-1&sig=${sig}`, {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.55' },
      })
    );
    expect(res.status).toBe(200);
    expect((await leadRepo.getLeadById('l-sib-1'))?.status).toBe('unsubscribed');
    const sibling = await leadRepo.getLeadById('l-sib-2');
    expect(sibling?.status).toBe('unsubscribed');
    expect(sibling?.customVariables?.ESTADO).toBe('Desuscrito');
  });

  it('10. POST /api/leads/sync supports dryRun, preserves existing customVariables without pruning, never overwrites sent leads, and merges pending', async () => {
    leadRepo.saveLeads([
      {
        id: 'l-untouched-other',
        workspaceId: 'ws-primary',
        campaignId: 'camp-1',
        email: 'keepvars@co.com',
        firstName: 'Keep',
        lastName: 'Vars',
        companyName: 'Co',
        status: 'pending',
        currentStep: 1,
        customVariables: { Cargo: 'CTO', NotaExtra: 'Importante' },
      },
      {
        id: 'l-sent-locked',
        workspaceId: 'ws-primary',
        campaignId: 'camp-1',
        email: 'sent@co.com',
        firstName: 'OriginalName',
        lastName: 'Keep',
        companyName: 'Co',
        status: 'replied',
        currentStep: 2,
        customVariables: { Cargo: 'VP Sales' },
        processingContext: { countryCode: 'AR', source: 'Evento 2025' },
      },
      {
        id: 'l-pending-merge',
        workspaceId: 'ws-primary',
        campaignId: 'camp-1',
        email: 'pend@co.com',
        firstName: 'Pend',
        lastName: 'User',
        companyName: 'Co',
        status: 'pending',
        currentStep: 1,
        customVariables: { LegacyVar: 'keep-me' },
      },
    ]);

    const dryRes = await syncLeads(
      new NextRequest('http://localhost/api/leads/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dryRun: true,
          campaignId: 'camp-1',
          workspaceId: 'ws-primary',
          emailColumn: 'Email',
          selectedColumns: ['Email', 'firstName'],
          rows: [
            { Email: 'new@co.com', firstName: 'New' },
            { Email: 'pend@co.com', firstName: 'PendUpdated' },
            { Email: 'sent@co.com', firstName: 'OverwriteAttempt' },
          ],
        }),
      })
    );
    const dryData = await dryRes.json();
    expect(dryRes.status).toBe(200);
    expect(dryData.dryRun).toBe(true);
    expect(dryData.newAddedCount).toBe(1);
    expect(dryData.updatedPendingCount).toBe(1);
    expect(dryData.skippedSentCount).toBe(1);
    expect(leadRepo.getLeads('camp-1', 'ws-primary')).toHaveLength(3);

    const realRes = await syncLeads(
      new NextRequest('http://localhost/api/leads/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: 'camp-1',
          workspaceId: 'ws-primary',
          emailColumn: 'Email',
          selectedColumns: ['Email', 'firstName', 'Ciudad'],
          rows: [
            { Email: 'new@co.com', firstName: 'New', Ciudad: 'Cordoba' },
            { Email: 'pend@co.com', firstName: 'PendUpdated', Ciudad: 'Rosario' },
            { Email: 'sent@co.com', firstName: 'OverwriteAttempt', Ciudad: 'Mendoza' },
          ],
        }),
      })
    );
    expect(realRes.status).toBe(200);

    // Unmentioned lead retains all customVariables (no destructive pruning)
    expect(leadRepo.getLeadById('l-untouched-other')?.customVariables).toEqual({
      Cargo: 'CTO',
      NotaExtra: 'Importante',
    });

    // Replied/sent lead is untouched
    const locked = leadRepo.getLeadById('l-sent-locked');
    expect(locked?.firstName).toBe('OriginalName');
    expect(locked?.processingContext?.source).toBe('Evento 2025');

    // Pending lead merges existing customVariables with new ones
    const merged = leadRepo.getLeadById('l-pending-merge');
    expect(merged?.firstName).toBe('PendUpdated');
    expect(merged?.customVariables?.LegacyVar).toBe('keep-me');
    expect(merged?.customVariables?.Ciudad).toBe('Rosario');
  });

  it('11. PUT /api/leads update_lead preserves processingContext & customVariables, and bulk_unsubscribe propagates opt-out', async () => {
    leadRepo.saveLeads([
      {
        id: 'l-ctx-1',
        workspaceId: 'ws-primary',
        campaignId: 'camp-1',
        email: 'ctx@co.com',
        firstName: 'Old',
        lastName: 'Name',
        companyName: 'Co',
        status: 'pending',
        currentStep: 1,
        customVariables: { Cargo: 'Director' },
        processingContext: { countryCode: 'AR', source: 'Sheet X', evidenceNote: 'Opt-in form' },
      },
      {
        id: 'l-ctx-2',
        workspaceId: 'ws-primary',
        campaignId: 'camp-2',
        email: 'ctx@co.com',
        firstName: 'Old',
        lastName: 'Name',
        companyName: 'Co',
        status: 'sent',
        currentStep: 2,
      },
    ]);

    // Partial update without customVariables or processingContext preserves both
    const partialRes = await putLeads(
      new NextRequest('http://localhost/api/leads', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_lead',
          workspaceId: 'ws-primary',
          lead: { id: 'l-ctx-1', firstName: 'NewFirst' },
        }),
      })
    );
    expect(partialRes.status).toBe(200);
    const updated = leadRepo.getLeadById('l-ctx-1');
    expect(updated?.firstName).toBe('NewFirst');
    expect(updated?.processingContext).toEqual({ countryCode: 'AR', source: 'Sheet X', evidenceNote: 'Opt-in form' });
    expect(updated?.customVariables).toEqual({ Cargo: 'Director' });

    // bulk_unsubscribe suppresses email and updates both leads in workspace
    const bulkRes = await putLeads(
      new NextRequest('http://localhost/api/leads', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_unsubscribe',
          workspaceId: 'ws-primary',
          leadIds: ['l-ctx-1'],
        }),
      })
    );
    const bulkData = await bulkRes.json();
    expect(bulkRes.status).toBe(200);
    expect(bulkData.unsubscribedCount).toBe(2);
    expect(await blocklistRepo.isBlocked('ctx@co.com')).toBe(true);
    expect(leadRepo.getLeadById('l-ctx-2')?.status).toBe('unsubscribed');
  });

  it('12 & 13. POST /api/unibox/sync protects unsubscribed leads and excludes never-sent opt-outs from sentCount; PATCH /api/unibox/threads persists unread and sentiment', async () => {
    leadRepo.saveLeads([
      {
        id: 'l-never-sent-unsub',
        workspaceId: 'ws-primary',
        campaignId: 'camp-1',
        email: 'unsub@prospect.io',
        firstName: 'Unsub',
        lastName: 'Lead',
        companyName: 'Co',
        status: 'unsubscribed',
        currentStep: 1,
      },
    ]);

    const thread: EmailThread = {
      id: 'th-1',
      workspaceId: 'ws-primary',
      campaignId: 'camp-1',
      leadId: 'l-never-sent-unsub',
      leadName: 'Unsub Lead',
      leadEmail: 'unsub@prospect.io',
      companyName: 'Co',
      sentiment: 'not-interested',
      unread: true,
      lastMessageSnippet: 'Remove me',
      lastActivityAt: '2026-12-01T12:00:00.000Z',
      senderAccountId: 'acc-1',
      messages: [],
    };
    await threadRepo.upsertThread(thread);

    const syncRes = await postUniboxSync(
      new NextRequest('http://localhost/api/unibox/sync?workspaceId=ws-primary', { method: 'POST' })
    );
    expect(syncRes.status).toBe(200);
    expect(leadRepo.getLeadById('l-never-sent-unsub')?.status).toBe('unsubscribed');
    expect(campaignRepo.getCampaignById('camp-1')?.stats.sent).toBe(0);

    const patchRes = await patchUniboxThread(
      new NextRequest('http://localhost/api/unibox/threads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: 'th-1',
          workspaceId: 'ws-primary',
          unread: false,
          sentiment: 'interested',
        }),
      })
    );
    const patchData = await patchRes.json();
    expect(patchRes.status).toBe(200);
    expect(patchData.thread.unread).toBe(false);
    expect(patchData.thread.sentiment).toBe('interested');

    const stored = await threadRepo.getThreads('ws-primary');
    expect(stored[0].unread).toBe(false);
    expect(stored[0].sentiment).toBe('interested');

    const crossPatch = await patchUniboxThread(
      new NextRequest('http://localhost/api/unibox/threads', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threadId: 'th-1', workspaceId: 'ws-other', unread: true }),
      })
    );
    expect(crossPatch.status).toBe(404);
  });
});
