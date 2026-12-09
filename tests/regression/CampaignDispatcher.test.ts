import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CampaignDispatcher } from '@/core/services/CampaignDispatcher';
import { CampaignRepository } from '@/core/storage/CampaignRepository';
import { LeadRepository } from '@/core/storage/LeadRepository';
import { AccountRepository } from '@/core/storage/AccountRepository';
import { BlocklistRepository } from '@/core/storage/BlocklistRepository';
import { TemplateRenderer } from '@/core/services/TemplateRenderer';
import { SpintaxService } from '@/core/services/SpintaxService';
import { RoundRobinAccountRotator } from '@/core/services/AccountRotator';
import { SimulatedMailer } from '@/core/mailers/SimulatedMailer';
import { IMailer } from '@/core/mailers/interfaces';
import { IJsonStorageDriver } from '@/core/storage/JsonDriver';
import { verifyUnsubscribeSignature } from '@/core/security/crypto';
import { hashSuppressedEmail } from '@/core/security/suppression';
import { getEligibleLeadsForDispatch } from '@/core/services/MarketReviewGuard';
import { Campaign, Lead, SenderAccount } from '@/types';

class MemoryDriver implements IJsonStorageDriver {
  private data = new Map<string, unknown>();
  read<T>(filename: string, defaultValue: T): T {
    return this.data.has(filename) ? JSON.parse(JSON.stringify(this.data.get(filename))) : defaultValue;
  }
  readStrict<T>(filename: string, defaultValue: T): T {
    return this.read(filename, defaultValue);
  }
  write<T>(filename: string, val: T): void {
    this.data.set(filename, JSON.parse(JSON.stringify(val)));
  }
}

describe('CampaignDispatcher (Regression Tests)', () => {
  let driver: MemoryDriver;
  let campaignRepo: CampaignRepository;
  let leadRepo: LeadRepository;
  let accountRepo: AccountRepository;
  let dispatcher: CampaignDispatcher;

  const testCampaignId = 'regression-camp-1';

  beforeEach(() => {
    driver = new MemoryDriver();
    campaignRepo = new CampaignRepository(driver);
    leadRepo = new LeadRepository(driver);
    accountRepo = new AccountRepository(driver);

    const testCampaign: Campaign = {
      id: testCampaignId,
      name: 'Regression Outbound Flow',
      status: 'active',
      steps: [
        {
          id: 'step-1',
          stepNumber: 1,
          waitDays: 0,
          variants: [
            {
              id: 'var-1',
              name: 'Var A',
              subject: 'Hello {{firstName}} from {{companyName}}',
              body: 'Hi {{firstName}}, {hope you are great|reaching out}.'
            }
          ]
        }
      ],
      schedule: {
        timing: { from: '09:00', to: '17:00' },
        days: [1, 2, 3, 4, 5],
        timezone: 'UTC',
        dailyLimit: 100,
        strategy: 'office-hours'
      },
      senderAccountIds: ['acc-reg-1'],
      openTracking: true,
      clickTracking: true,
      stats: { sent: 0, opened: 0, replied: 0, bounced: 0, opportunities: 0 },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const testAccount: SenderAccount = {
      id: 'acc-reg-1',
      name: 'Sales Rep',
      email: 'rep@outreach.io',
      smtpHost: 'smtp.example.org',
      smtpPort: 587,
      smtpUser: 'rep@outreach.io',
      smtpPass: 'fixture-only',
      dailyLimit: 50,
      sentToday: 0,
      status: 'active'
    };

    const testLeads: Lead[] = [
      {
        id: 'lead-reg-1',
        campaignId: testCampaignId,
        email: 'ceo@target.com',
        firstName: 'Alice',
        lastName: 'Smith',
        companyName: 'TargetCo',
        status: 'pending',
        currentStep: 1
      },
      {
        id: 'lead-reg-2',
        campaignId: testCampaignId,
        email: 'cto@target.com',
        firstName: 'Bob',
        lastName: 'Jones',
        companyName: 'TargetCo',
        status: 'pending',
        currentStep: 1
      }
    ];

    campaignRepo.saveCampaign(testCampaign);
    accountRepo.saveAccounts([testAccount]);
    leadRepo.saveLeads(testLeads);

    const mailer: IMailer = { send: vi.fn().mockResolvedValue({ success: true, mode: 'smtp' }) };
    dispatcher = new CampaignDispatcher(
      campaignRepo,
      leadRepo,
      accountRepo,
      new TemplateRenderer(),
      new SpintaxService(),
      new RoundRobinAccountRotator(),
      mailer,
      new SimulatedMailer()
    );
  });

  it('previews without changing production domain state', async () => {
    const before = await leadRepo.getLeads(testCampaignId);
    const run = await dispatcher.dispatchStep(testCampaignId, { simulationOnly: true });
    expect(run.logs.map(log => log.status)).toEqual(['simulated', 'simulated']);
    expect(run.sentCount).toBe(0);
    expect(await leadRepo.getLeads(testCampaignId)).toEqual(before);
    expect((await campaignRepo.getCampaignById(testCampaignId))?.stats.sent).toBe(0);
  });

  it('successfully executes step dispatch and updates all domain state correctly', async () => {
    const result = await dispatcher.dispatchStep(testCampaignId, { simulationOnly: false });

    expect(result.processed).toBe(2);
    expect(result.sentCount).toBe(2);
    expect(result.logs.length).toBe(2);

    // Verify lead state transition (completed because campaign had only 1 step)
    const updatedLeads = leadRepo.getLeads(testCampaignId);
    expect(updatedLeads.every(l => l.status === 'completed')).toBe(true);
    expect(updatedLeads.every(l => Boolean(l.lastContactedAt))).toBe(true);

    // Verify account daily send count increment
    const updatedAccount = accountRepo.getAccountById('acc-reg-1');
    expect(updatedAccount?.sentToday).toBe(2);

    // Verify campaign stats increment
    const updatedCampaign = campaignRepo.getCampaignById(testCampaignId);
    expect(updatedCampaign?.stats.sent).toBe(2);
  });

  it('progresses multistep sequences and marks completed on final step', async () => {
    const multiCampId = 'multi-camp-1';
    const multiCampaign: Campaign = {
      id: multiCampId,
      name: 'Multistep Outbound Flow',
      status: 'active',
      steps: [
        {
          id: 'step-1',
          stepNumber: 1,
          waitDays: 0,
          variants: [{ id: 'v1', name: 'V1', subject: 'Step 1', body: 'Hello' }]
        },
        {
          id: 'step-2',
          stepNumber: 2,
          waitDays: 2,
          variants: [{ id: 'v2', name: 'V2', subject: 'Step 2 Followup', body: 'Checking in' }]
        }
      ],
      schedule: {
        timing: { from: '00:00', to: '23:59' },
        days: [0, 1, 2, 3, 4, 5, 6],
        timezone: 'UTC',
        dailyLimit: 100,
        strategy: 'anytime'
      },
      senderAccountIds: ['acc-reg-1'],
      openTracking: false,
      clickTracking: false,
      stats: { sent: 0, opened: 0, replied: 0, bounced: 0, opportunities: 0 },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const lead: Lead = {
      id: 'lead-multi-1',
      campaignId: multiCampId,
      email: 'multi@target.com',
      firstName: 'Multi',
      lastName: 'Lead',
      companyName: 'Target',
      status: 'pending',
      currentStep: 1
    };

    campaignRepo.saveCampaign(multiCampaign);
    leadRepo.saveLeads([lead]);

    // Dispatch step 1
    const run1 = await dispatcher.dispatchStep(multiCampId, { simulationOnly: false });
    expect(run1.sentCount).toBe(1);

    const leadAfterStep1 = leadRepo.getLeadById('lead-multi-1')!;
    expect(leadAfterStep1.status).toBe('sent');
    expect(leadAfterStep1.currentStep).toBe(2);

    // Immediate dispatch should NOT send step 2 because waitDays = 2 has not passed
    const run2 = await dispatcher.dispatchStep(multiCampId, { simulationOnly: false });
    expect(run2.sentCount).toBe(0);

    // Simulate 3 days passed
    leadAfterStep1.lastContactedAt = new Date(Date.now() - 3 * 86400000).toISOString();
    leadRepo.updateLead(leadAfterStep1);

    // Dispatch step 2
    const run3 = await dispatcher.dispatchStep(multiCampId, { simulationOnly: false });
    expect(run3.sentCount).toBe(1);

    const leadAfterStep2 = leadRepo.getLeadById('lead-multi-1')!;
    expect(leadAfterStep2.status).toBe('completed');
  });

  it('prevents regression: gracefully handles running campaign with no pending leads', async () => {
    // Run once to mark all as sent
    await dispatcher.dispatchStep(testCampaignId, { simulationOnly: false });

    // Run second time
    const secondResult = await dispatcher.dispatchStep(testCampaignId, { simulationOnly: false });
    expect(secondResult.processed).toBe(0);
    expect(secondResult.sentCount).toBe(0);
    expect(secondResult.logs).toHaveLength(0);
  });

  it('prevents regression: throws descriptive error when campaign has no sender accounts', async () => {
    accountRepo.saveAccounts([]); // clear accounts

    await expect(
      dispatcher.dispatchStep(testCampaignId)
    ).rejects.toThrow('No active sender accounts (mailboxes) found for this campaign.');
  });

  it('prevents regression: throws descriptive error when campaign has no sequence steps', async () => {
    const campaign = campaignRepo.getCampaignById(testCampaignId)!;
    campaign.steps = [];
    campaignRepo.saveCampaign(campaign);

    await expect(
      dispatcher.dispatchStep(testCampaignId)
    ).rejects.toThrow('This campaign does not have any sequence steps configured.');
  });

  it('supports batchSize dispatching and reports remainingPending accurately', async () => {
    const batch1 = await dispatcher.dispatchStep(testCampaignId, {
      simulationOnly: false,
      batchSize: 1
    });

    expect(batch1.processed).toBe(1);
    expect(batch1.sentCount).toBe(1);
    expect(batch1.remainingPending).toBe(1);

    const batch2 = await dispatcher.dispatchStep(testCampaignId, {
      simulationOnly: false,
      batchSize: 1
    });

    expect(batch2.processed).toBe(1);
    expect(batch2.sentCount).toBe(1);
    expect(batch2.remainingPending).toBe(0);
  });

  it('rewrites HTTP links to tracking redirects when clickTracking is enabled', async () => {
    const mockMailer = {
      send: vi.fn().mockResolvedValue({ success: true, mode: 'smtp' })
    };

    const campWithClick = campaignRepo.getCampaignById(testCampaignId)!;
    campWithClick.clickTracking = true;
    campWithClick.steps[0].variants[0].body = 'Check out https://myproduct.com/demo today!';
    campaignRepo.saveCampaign(campWithClick);

    // Reset leads to pending
    const leads = leadRepo.getLeads(testCampaignId);
    leads.forEach(l => { l.status = 'pending'; l.currentStep = 1; });
    leadRepo.saveLeads(leads);

    const testDispatcher = new CampaignDispatcher(
      campaignRepo,
      leadRepo,
      accountRepo,
      new TemplateRenderer(),
      new SpintaxService(),
      new RoundRobinAccountRotator(),
      mockMailer as unknown as IMailer,
      mockMailer as unknown as IMailer
    );

    await testDispatcher.dispatchStep(testCampaignId, {
      simulationOnly: false,
      baseUrl: 'http://localhost:3000'
    });

    expect(mockMailer.send).toHaveBeenCalled();
    const sendArgs = mockMailer.send.mock.calls[0][1];
    expect(sendArgs.html).toContain('/api/track/click?url=https%3A%2F%2Fmyproduct.com%2Fdemo');
  });

  it('skips leads sharing domain with replied lead when stopOnDomainReply is true', async () => {
    const mockMailer = {
      send: vi.fn().mockResolvedValue({ success: true, mode: 'smtp' })
    };

    const camp = campaignRepo.getCampaignById(testCampaignId)!;
    camp.options = {
      stopOnReply: true,
      stopOnDomainReply: true,
      plainTextMode: false,
      openTracking: true,
      clickTracking: true
    };
    campaignRepo.saveCampaign(camp);

    // Setup 3 leads:
    // Lead 1: target.com - already replied
    // Lead 2: target.com - pending (should be skipped!)
    // Lead 3: othercompany.com - pending (should be sent!)
    const mixedLeads: Lead[] = [
      {
        id: 'lead-replied-domain',
        campaignId: testCampaignId,
        email: 'alice@target.com',
        firstName: 'Alice',
        lastName: 'Smith',
        companyName: 'TargetCo',
        status: 'replied',
        currentStep: 1
      },
      {
        id: 'lead-pending-same-domain',
        campaignId: testCampaignId,
        email: 'bob@target.com',
        firstName: 'Bob',
        lastName: 'Jones',
        companyName: 'TargetCo',
        status: 'pending',
        currentStep: 1
      },
      {
        id: 'lead-pending-diff-domain',
        campaignId: testCampaignId,
        email: 'carol@different.org',
        firstName: 'Carol',
        lastName: 'White',
        companyName: 'DifferentOrg',
        status: 'pending',
        currentStep: 1
      }
    ];
    leadRepo.saveLeads(mixedLeads);

    const testDispatcher = new CampaignDispatcher(
      campaignRepo,
      leadRepo,
      accountRepo,
      new TemplateRenderer(),
      new SpintaxService(),
      new RoundRobinAccountRotator(),
      mockMailer as unknown as IMailer,
      mockMailer as unknown as IMailer
    );

    const result = await testDispatcher.dispatchStep(testCampaignId, {
      simulationOnly: false
    });

    // Only Carol (different.org) should be sent
    expect(result.sentCount).toBe(1);
    expect(mockMailer.send).toHaveBeenCalledTimes(1);
    expect(mockMailer.send.mock.calls[0][1].to).toBe('carol@different.org');

    // Bob should be logged as skipped due to domain reply
    const bobLog = result.logs.find(l => l.leadEmail === 'bob@target.com');
    expect(bobLog).toBeDefined();
    expect(bobLog?.status).toBe('skipped');
    expect(result.skippedCount).toBe(1);
    expect(bobLog?.error).toContain('already replied in this campaign');

    // Bob's status should remain pending (not sent or completed)
    const bobLead = leadRepo.getLeads(testCampaignId).find(l => l.id === 'lead-pending-same-domain');
    expect(bobLead?.status).toBe('pending');
  });

  it('sends to leads sharing domain when stopOnDomainReply is false', async () => {
    const mockMailer = {
      send: vi.fn().mockResolvedValue({ success: true, mode: 'smtp' })
    };

    const camp = campaignRepo.getCampaignById(testCampaignId)!;
    camp.options = {
      stopOnReply: true,
      stopOnDomainReply: false,
      plainTextMode: false,
      openTracking: true,
      clickTracking: true
    };
    campaignRepo.saveCampaign(camp);

    const leads: Lead[] = [
      {
        id: 'lead-replied-domain',
        campaignId: testCampaignId,
        email: 'alice@target.com',
        firstName: 'Alice',
        lastName: 'Smith',
        companyName: 'TargetCo',
        status: 'replied',
        currentStep: 1
      },
      {
        id: 'lead-pending-same-domain',
        campaignId: testCampaignId,
        email: 'bob@target.com',
        firstName: 'Bob',
        lastName: 'Jones',
        companyName: 'TargetCo',
        status: 'pending',
        currentStep: 1
      }
    ];
    leadRepo.saveLeads(leads);

    const testDispatcher = new CampaignDispatcher(
      campaignRepo,
      leadRepo,
      accountRepo,
      new TemplateRenderer(),
      new SpintaxService(),
      new RoundRobinAccountRotator(),
      mockMailer as unknown as IMailer,
      mockMailer as unknown as IMailer
    );

    const result = await testDispatcher.dispatchStep(testCampaignId, {
      simulationOnly: false
    });

    expect(result.sentCount).toBe(1);
    expect(mockMailer.send).toHaveBeenCalledTimes(1);
    expect(mockMailer.send.mock.calls[0][1].to).toBe('bob@target.com');
  });

  it('skips email, domain, and GDPR sha256 suppressed leads, signs List-Unsubscribe, and fails closed on blocklist errors', async () => {
    const blocklistRepo = new BlocklistRepository(driver);
    await blocklistRepo.addToBlocklist({
      workspaceId: 'ws-primary',
      type: 'email',
      value: 'blocked@other.io',
      reason: 'unsubscribed'
    });
    await blocklistRepo.addToBlocklist({
      workspaceId: 'ws-primary',
      type: 'domain',
      value: 'suppressed-domain.com',
      reason: 'manual'
    });
    await blocklistRepo.addToBlocklist({
      workspaceId: 'ws-primary',
      type: 'email',
      value: hashSuppressedEmail('hashed@gdpr.io'),
      reason: 'manual'
    });

    const mockMailer = {
      send: vi.fn().mockResolvedValue({ success: true })
    };

    const testLeads: Lead[] = [
      {
        id: 'l-email',
        campaignId: testCampaignId,
        email: 'blocked@other.io',
        firstName: 'EmailBlocked',
        lastName: 'Test',
        companyName: 'BlockedCo',
        status: 'pending',
        currentStep: 1,
        customVariables: { ESTADO: 'Pendiente' }
      },
      {
        id: 'l-domain',
        campaignId: testCampaignId,
        email: 'anyone@suppressed-domain.com',
        firstName: 'DomainBlocked',
        lastName: 'Test',
        companyName: 'DomainCo',
        status: 'pending',
        currentStep: 1,
        customVariables: {}
      },
      {
        id: 'l-hash',
        campaignId: testCampaignId,
        email: 'HASHED@gdpr.io',
        firstName: 'HashBlocked',
        lastName: 'Test',
        companyName: 'HashCo',
        status: 'pending',
        currentStep: 1,
        customVariables: {}
      },
      {
        id: 'l-allowed',
        campaignId: testCampaignId,
        email: 'allowed@valid.io',
        firstName: 'Allowed',
        lastName: 'Lead',
        companyName: 'ValidCo',
        status: 'pending',
        currentStep: 1,
        customVariables: {}
      }
    ];
    leadRepo.saveLeads(testLeads);

    const testDispatcher = new CampaignDispatcher(
      campaignRepo,
      leadRepo,
      accountRepo,
      new TemplateRenderer(),
      new SpintaxService(),
      new RoundRobinAccountRotator(),
      mockMailer as unknown as IMailer,
      mockMailer as unknown as IMailer,
      blocklistRepo
    );

    const result = await testDispatcher.dispatchStep(testCampaignId, {
      simulationOnly: false,
      baseUrl: 'https://app.misender.test'
    });

    expect(result.sentCount).toBe(1);
    expect(result.suppressedCount).toBe(3);
    expect(result.logs.filter(l => l.status === 'suppressed')).toHaveLength(3);
    expect(mockMailer.send).toHaveBeenCalledTimes(1);
    expect(mockMailer.send.mock.calls[0][1].to).toBe('allowed@valid.io');

    // Check List-Unsubscribe HMAC signature
    const headers = mockMailer.send.mock.calls[0][1].headers as Record<string, string>;
    const match = headers['List-Unsubscribe']?.match(/sig=([a-f0-9]+)/i);
    expect(match?.[1]).toBeTruthy();
    expect(verifyUnsubscribeSignature(match![1], 'l-allowed', testCampaignId)).toBe(true);

    // Check suppressed leads updated to unsubscribed + ESTADO: Desuscrito
    const updatedBlocked = await leadRepo.getLeadById('l-email');
    expect(updatedBlocked?.status).toBe('unsubscribed');
    expect(updatedBlocked?.customVariables?.ESTADO).toBe('Desuscrito');

    // Fail-closed: if blocklist check throws, dispatch must throw and NOT send
    mockMailer.send.mockClear();
    leadRepo.saveLeads([
      {
        id: 'l-failclosed',
        campaignId: testCampaignId,
        email: 'safe@valid.io',
        firstName: 'Safe',
        lastName: 'Lead',
        companyName: 'SafeCo',
        status: 'pending',
        currentStep: 1
      }
    ]);
    vi.spyOn(blocklistRepo, 'isBlocked').mockRejectedValueOnce(new Error('Blocklist store unavailable'));
    await expect(
      testDispatcher.dispatchStep(testCampaignId, { simulationOnly: false })
    ).rejects.toThrow('Blocklist store unavailable');
    expect(mockMailer.send).not.toHaveBeenCalled();
  });

  it('includes opened leads with elapsed waitDays for follow-up steps', async () => {
    const camp = campaignRepo.getCampaignById(testCampaignId)!;
    camp.steps = [
      {
        id: 'step-1',
        stepNumber: 1,
        waitDays: 0,
        variants: [{ id: 'v1', name: 'Var A', subject: 'Hello', body: 'Step 1' }],
      },
      {
        id: 'step-2',
        stepNumber: 2,
        waitDays: 2,
        variants: [{ id: 'v2', name: 'Var A', subject: 'Re: Hello', body: 'Step 2 follow-up' }],
      },
    ];
    campaignRepo.saveCampaign(camp);

    const fourDaysAgo = new Date(Date.now() - 4 * 86400000).toISOString();
    const openedLead: Lead = {
      id: 'lead-opened-followup',
      campaignId: testCampaignId,
      email: 'opened@prospect.io',
      firstName: 'Lucía',
      lastName: 'Ríos',
      companyName: 'RiosCo',
      status: 'opened',
      currentStep: 2,
      lastContactedAt: fourDaysAgo,
    };
    leadRepo.saveLeads([openedLead]);

    expect(getEligibleLeadsForDispatch(camp, [openedLead])).toHaveLength(1);

    const result = await dispatcher.dispatchStep(testCampaignId, { simulationOnly: false });
    expect(result.sentCount).toBe(1);
    expect(result.logs[0].stepNumber).toBe(2);
    expect(result.logs[0].leadEmail).toBe('opened@prospect.io');
    const updatedLead = leadRepo.getLeads(testCampaignId).find(l => l.id === 'lead-opened-followup');
    expect(updatedLead?.status).toBe('completed');
  });

  it('enforces campaign.schedule.dailyLimit in campaign timezone and reports dailyLimitReached', async () => {
    const camp = campaignRepo.getCampaignById(testCampaignId)!;
    camp.schedule = {
      ...camp.schedule,
      timezone: 'America/Buenos_Aires',
      dailyLimit: 2,
    };
    campaignRepo.saveCampaign(camp);

    const nowIso = new Date().toISOString();
    leadRepo.saveLeads([
      {
        id: 'lead-already-sent-1',
        campaignId: testCampaignId,
        email: 'done1@test.io',
        firstName: 'Done1',
        lastName: 'User',
        companyName: 'Co',
        status: 'sent',
        currentStep: 2,
        lastContactedAt: nowIso,
      },
      {
        id: 'lead-pending-quota-1',
        campaignId: testCampaignId,
        email: 'q1@test.io',
        firstName: 'Q1',
        lastName: 'User',
        companyName: 'Co',
        status: 'pending',
        currentStep: 1,
      },
      {
        id: 'lead-pending-quota-2',
        campaignId: testCampaignId,
        email: 'q2@test.io',
        firstName: 'Q2',
        lastName: 'User',
        companyName: 'Co',
        status: 'pending',
        currentStep: 1,
      },
    ]);

    // dailyLimit = 2, 1 already sent today -> dispatches at most 1 and sets dailyLimitReached = true
    const firstRun = await dispatcher.dispatchStep(testCampaignId, { simulationOnly: false });
    expect(firstRun.sentCount).toBe(1);
    expect(firstRun.dailyLimitReached).toBe(true);
    expect(firstRun.campaignSentToday).toBe(2);
    expect(firstRun.campaignDailyLimit).toBe(2);

    // Second run with quota exhausted dispatches 0
    const secondRun = await dispatcher.dispatchStep(testCampaignId, { simulationOnly: false });
    expect(secondRun.sentCount).toBe(0);
    expect(secondRun.dailyLimitReached).toBe(true);
    expect(secondRun.remainingPending).toBe(1);
  });
});
