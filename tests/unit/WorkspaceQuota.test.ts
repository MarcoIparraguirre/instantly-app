import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import {
  SAAS_PLANS,
  TRIAL_QUOTA_CAPS,
  getEffectiveWorkspaceLimits,
  hasWorkspaceFeature,
} from '@/types';
import { checkFeatureAccess } from '@/core/services/WorkspaceQuotaService';

const { state, mockContainer } = vi.hoisted(() => {
  const store = {
    accounts: [] as Array<Record<string, unknown>>,
    leads: [] as Array<Record<string, unknown>>,
    deals: [] as Array<Record<string, unknown>>,
  };

  return {
    state: store,
    mockContainer: {
      accountRepo: {
        getAccounts: vi.fn(async (workspaceId?: string) =>
          workspaceId
            ? store.accounts.filter((a) => (a.workspaceId || 'ws-primary') === workspaceId)
            : store.accounts
        ),
        saveAccount: vi.fn(async (acc: Record<string, unknown>) => {
          const idx = store.accounts.findIndex((a) => a.id === acc.id);
          if (idx >= 0) store.accounts[idx] = acc;
          else store.accounts.push(acc);
        }),
      },
      leadRepo: {
        getLeads: vi.fn(async (_campaignId?: string, workspaceId?: string) =>
          workspaceId
            ? store.leads.filter((l) => (l.workspaceId || 'ws-primary') === workspaceId)
            : store.leads
        ),
        addLeads: vi.fn(async (items: Array<Record<string, unknown>>) => {
          for (const item of items) {
            const idx = store.leads.findIndex((l) => l.id === item.id);
            if (idx >= 0) store.leads[idx] = item;
            else store.leads.push(item);
          }
        }),
      },
      dealRepo: {
        getDeals: vi.fn(async (workspaceId?: string) =>
          workspaceId
            ? store.deals.filter((d) => (d.workspaceId || 'ws-primary') === workspaceId)
            : store.deals
        ),
      },
      emailVerifier: {
        verifyEmail: vi.fn(async (email: string) => ({ email, isValid: true, score: 95 })),
        verifyBatch: vi.fn(async (emails: string[]) =>
          emails.map((email) => ({ email, isValid: true, score: 95 }))
        ),
      },
    },
  };
});

vi.mock('@/core/container', () => ({
  container: mockContainer,
}));

vi.mock('@/core/supabase/client', () => ({
  supabase: {
    supabaseUrl: 'https://placeholder.supabase.co',
  },
}));

import { POST as postAccount } from '@/app/api/accounts/route';
import { POST as postBulkImport } from '@/app/api/accounts/bulk-import/route';
import { POST as postLeads } from '@/app/api/leads/route';
import { POST as postV1Leads } from '@/app/api/v1/leads/route';
import { GET as getV1Campaigns } from '@/app/api/v1/campaigns/route';
import { POST as postVerifyLeads } from '@/app/api/leads/verify/route';
import { GET as getDeals, POST as postDeal } from '@/app/api/deals/route';
import { POST as postSuggestReply } from '@/app/api/ai/suggest-reply/route';
import { POST as postPersonalize } from '@/app/api/ai/personalize/route';
import { POST as postUniboxClassify } from '@/app/api/unibox/classify/route';
import { POST as postCopilot } from '@/app/api/copilot/chat/route';
import { GET as getAutomations } from '@/app/api/automations/route';
import { GET as getWebhooks } from '@/app/api/webhooks/route';
import { GET as getMultichannel } from '@/app/api/campaigns/[id]/multichannel/route';

function setFallbackWorkspaces(workspaces: Array<Record<string, unknown>>): void {
  (globalThis as unknown as { __misenderWorkspacesStore?: Array<Record<string, unknown>> }).__misenderWorkspacesStore =
    workspaces;
}

describe('WorkspaceQuotaService & Backend Quota Enforcement', () => {
  beforeEach(() => {
    state.accounts = [];
    state.leads = [];
    setFallbackWorkspaces([]);
    vi.clearAllMocks();
  });

  it('caps trialing workspaces at Starter-level features and TRIAL_QUOTA_CAPS even if plan is agency', () => {
    const trialLimits = getEffectiveWorkspaceLimits({
      plan: 'agency',
      subscriptionStatus: 'trialing',
      maxAccounts: 999,
      maxLeads: 50000,
      credits: 15000,
    });
    expect(trialLimits.isTrial).toBe(true);
    expect(trialLimits.effectivePlan).toBe('starter');
    expect(trialLimits.maxAccounts).toBe(TRIAL_QUOTA_CAPS.maxAccounts);
    expect(trialLimits.maxLeads).toBe(TRIAL_QUOTA_CAPS.maxLeads);
    expect(trialLimits.credits).toBe(TRIAL_QUOTA_CAPS.credits);
    expect(TRIAL_QUOTA_CAPS.maxWorkspaces).toBe(2);
    expect(TRIAL_QUOTA_CAPS.maxLeads).toBe(200);
    expect(TRIAL_QUOTA_CAPS.credits).toBe(200);
    expect(TRIAL_QUOTA_CAPS.maxClientViewersPerWorkspace).toBe(0);
    expect(trialLimits.maxWorkspaces).toBe(TRIAL_QUOTA_CAPS.maxWorkspaces);
    expect(trialLimits.maxSeats).toBe(TRIAL_QUOTA_CAPS.maxSeats);
    expect(trialLimits.maxClientViewersPerWorkspace).toBe(0);
    expect(trialLimits.features.warmup).toBe(true);
    expect(trialLimits.features.crm).toBe(false);
    expect(trialLimits.features.uniboxAi).toBe(false);
    expect(trialLimits.features.clientPortal).toBe(false);
    expect(trialLimits.features.webhooks).toBe(false);
    expect(trialLimits.features.publicApi).toBe(false);

    const activeLimits = getEffectiveWorkspaceLimits({
      plan: 'growth',
      subscriptionStatus: 'active',
      maxAccounts: SAAS_PLANS.growth.maxAccounts,
      maxLeads: SAAS_PLANS.growth.maxLeads,
      credits: SAAS_PLANS.growth.credits,
    });
    expect(activeLimits.isTrial).toBe(false);
    expect(activeLimits.effectivePlan).toBe('growth');
    expect(activeLimits.maxAccounts).toBe(15);
    expect(activeLimits.maxLeads).toBe(10000);
    expect(activeLimits.credits).toBe(5000);
    expect(activeLimits.maxWorkspaces).toBe(5);
    expect(activeLimits.maxSeats).toBe(3);
    expect(activeLimits.maxClientViewersPerWorkspace).toBe(2);
    expect(activeLimits.features.crm).toBe(true);
    expect(activeLimits.features.clientPortal).toBe(true);
    expect(activeLimits.features.webhooks).toBe(false);

    const agencyLimits = getEffectiveWorkspaceLimits({
      plan: 'agency',
      subscriptionStatus: 'active',
      maxAccounts: SAAS_PLANS.agency.maxAccounts,
      maxLeads: SAAS_PLANS.agency.maxLeads,
      credits: SAAS_PLANS.agency.credits,
    });
    expect(agencyLimits.maxWorkspaces).toBe(15);
    expect(agencyLimits.maxAccounts).toBe(50);
    expect(agencyLimits.maxLeads).toBe(30000);
    expect(agencyLimits.credits).toBe(15000);
    expect(agencyLimits.maxClientViewersPerWorkspace).toBe(999);
  });

  it('enforces trial mailbox cap on POST /api/accounts and /api/accounts/bulk-import, while allowing existing updates', async () => {
    setFallbackWorkspaces([
      {
        id: 'ws-trial',
        name: 'Trial WS',
        clientName: 'Test',
        plan: 'growth',
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() + 86400000).toISOString(),
        maxAccounts: 10,
        maxLeads: 10000,
        credits: 2500,
      },
    ]);

    // 1st and 2nd mailbox succeed
    for (const email of ['m1@empresa.com', 'm2@empresa.com']) {
      const res = await postAccount(
        new NextRequest('http://localhost:3000/api/accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId: 'ws-trial', email, smtpHost: 'smtp.gmail.com' }),
        })
      );
      expect(res.status).toBe(201);
    }

    // 3rd new mailbox is blocked by trial cap (2)
    const blockedRes = await postAccount(
      new NextRequest('http://localhost:3000/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-trial',
          email: 'm3@empresa.com',
          smtpHost: 'smtp.gmail.com',
        }),
      })
    );
    const blockedData = await blockedRes.json();
    expect(blockedRes.status).toBe(403);
    expect(blockedData.code).toBe('QUOTA_EXCEEDED');
    expect(blockedData.resource).toBe('accounts');

    // Updating an existing mailbox in the workspace still succeeds
    const updateRes = await postAccount(
      new NextRequest('http://localhost:3000/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-trial',
          email: 'm1@empresa.com',
          name: 'Updated Mailbox 1',
          smtpHost: 'smtp.gmail.com',
        }),
      })
    );
    expect(updateRes.status).toBe(201);

    // Bulk import adding 1 new mailbox above cap fails atomically with 403
    const bulkRes = await postBulkImport(
      new NextRequest('http://localhost:3000/api/accounts/bulk-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-trial',
          runDnsAudit: false,
          accounts: [{ email: 'm4@empresa.com', smtpPass: 'secret' }],
        }),
      })
    );
    expect(bulkRes.status).toBe(403);
  });

  it('enforces lead quota on /api/leads and /api/v1/leads and blocks expired trials', async () => {
    setFallbackWorkspaces([
      {
        id: 'ws-leads-trial',
        name: 'Trial Leads WS',
        clientName: 'Test',
        plan: 'starter',
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() + 86400000).toISOString(),
        maxAccounts: 3,
        maxLeads: 1000,
        credits: 1000,
      },
    ]);

    // Pre-populate 199 leads
    for (let i = 0; i < 199; i++) {
      state.leads.push({
        id: `l-${i}`,
        workspaceId: 'ws-leads-trial',
        campaignId: 'camp-1',
        email: `lead${i}@acme.com`,
      });
    }

    // Adding 2 leads exceeds 200 trial cap
    const overRes = await postLeads(
      new NextRequest('http://localhost:3000/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([
          { workspaceId: 'ws-leads-trial', campaignId: 'camp-1', email: 'new1@acme.com' },
          { workspaceId: 'ws-leads-trial', campaignId: 'camp-1', email: 'new2@acme.com' },
        ]),
      })
    );
    const overData = await overRes.json();
    expect(overRes.status).toBe(403);
    expect(overData.code).toBe('QUOTA_EXCEEDED');
    expect(overData.limit).toBe(200);

    // Public API v1 is blocked on trial (requires Agency)
    const blockedV1Res = await postV1Leads(
      new NextRequest('http://localhost:3000/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-leads-trial',
          campaignId: 'camp-1',
          email: 'new1@acme.com',
        }),
      })
    );
    const blockedV1Data = await blockedV1Res.json();
    expect(blockedV1Res.status).toBe(403);
    expect(blockedV1Data.code).toBe('FEATURE_NOT_IN_PLAN');
    expect(blockedV1Data.requiredPlan).toBe('agency');

    // Adding 1 lead via /api/leads fits within 200 trial cap
    const okRes = await postLeads(
      new NextRequest('http://localhost:3000/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-leads-trial',
          campaignId: 'camp-1',
          email: 'new1@acme.com',
        }),
      })
    );
    expect(okRes.status).toBe(201);

    // Public API v1 succeeds on active Agency workspace and still enforces lead quota
    setFallbackWorkspaces([
      {
        id: 'ws-leads-agency',
        name: 'Agency Leads WS',
        clientName: 'Agency',
        plan: 'agency',
        subscriptionStatus: 'active',
        maxAccounts: SAAS_PLANS.agency.maxAccounts,
        maxLeads: SAAS_PLANS.agency.maxLeads,
        credits: SAAS_PLANS.agency.credits,
      },
    ]);
    const okV1Res = await postV1Leads(
      new NextRequest('http://localhost:3000/api/v1/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-leads-agency',
          campaignId: 'camp-1',
          email: 'agency1@acme.com',
        }),
      })
    );
    expect(okV1Res.status).toBe(201);

    // Expired trial blocks writes with 402 TRIAL_EXPIRED
    setFallbackWorkspaces([
      {
        id: 'ws-expired',
        name: 'Expired WS',
        clientName: 'Test',
        plan: 'starter',
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() - 3600000).toISOString(),
        maxAccounts: 3,
        maxLeads: 1000,
        credits: 1000,
      },
    ]);

    const expiredRes = await postLeads(
      new NextRequest('http://localhost:3000/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-expired',
          campaignId: 'camp-1',
          email: 'someone@acme.com',
        }),
      })
    );
    const expiredData = await expiredRes.json();
    expect(expiredRes.status).toBe(402);
    expect(expiredData.code).toBe('TRIAL_EXPIRED');
  });

  it('caps /api/leads/verify batch size at 100 and deducts workspace verification credits', async () => {
    const tooMany = Array.from({ length: 101 }, (_, idx) => `u${idx}@acme.com`);
    const batchErrRes = await postVerifyLeads(
      new NextRequest('http://localhost:3000/api/leads/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails: tooMany }),
      })
    );
    expect(batchErrRes.status).toBe(400);

    setFallbackWorkspaces([
      {
        id: 'ws-credits',
        name: 'Credits WS',
        clientName: 'Test',
        plan: 'starter',
        subscriptionStatus: 'active',
        maxAccounts: 3,
        maxLeads: 1000,
        credits: 2,
      },
    ]);

    const okVerifyRes = await postVerifyLeads(
      new NextRequest('http://localhost:3000/api/leads/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-credits',
          emails: ['a@acme.com', 'b@acme.com'],
        }),
      })
    );
    expect(okVerifyRes.status).toBe(200);

    const noCreditsRes = await postVerifyLeads(
      new NextRequest('http://localhost:3000/api/leads/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-credits',
          email: 'c@acme.com',
        }),
      })
    );
    const noCreditsData = await noCreditsRes.json();
    expect(noCreditsRes.status).toBe(403);
    expect(noCreditsData.code).toBe('QUOTA_EXCEEDED');
    expect(noCreditsData.resource).toBe('credits');

    // Trial workspace with stored 15000 credits is still capped at TRIAL_QUOTA_CAPS.credits (200)
    setFallbackWorkspaces([
      {
        id: 'ws-trial-credits',
        name: 'Trial Credits WS',
        clientName: 'Test',
        plan: 'agency',
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() + 86400000).toISOString(),
        credits: 15000,
      },
    ]);
    for (const batch of [1, 2]) {
      const trialBatchRes = await postVerifyLeads(
        new NextRequest('http://localhost:3000/api/leads/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: 'ws-trial-credits',
            emails: Array.from({ length: 100 }, (_, i) => `t-${batch}-${i}@acme.com`),
          }),
        })
      );
      expect(trialBatchRes.status).toBe(200);
    }

    const exhaustedTrialCreditsRes = await postVerifyLeads(
      new NextRequest('http://localhost:3000/api/leads/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-trial-credits',
          email: 'one-too-many@acme.com',
        }),
      })
    );
    const exhaustedData = await exhaustedTrialCreditsRes.json();
    expect(exhaustedTrialCreditsRes.status).toBe(403);
    expect(exhaustedData.code).toBe('QUOTA_EXCEEDED');
    expect(exhaustedData.resource).toBe('credits');
  });

  it('enforces plan feature gating across CRM, AI, Automations, Webhooks, Public API v1, and Multichannel', async () => {
    setFallbackWorkspaces([
      {
        id: 'ws-trial-starter',
        name: 'Trial WS',
        clientName: 'Trial',
        plan: 'agency',
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() + 86400000).toISOString(),
      },
      {
        id: 'ws-starter-active',
        name: 'Starter WS',
        clientName: 'Starter',
        plan: 'starter',
        subscriptionStatus: 'active',
      },
      {
        id: 'ws-growth-active',
        name: 'Growth WS',
        clientName: 'Growth',
        plan: 'growth',
        subscriptionStatus: 'active',
      },
      {
        id: 'ws-agency-active',
        name: 'Agency WS',
        clientName: 'Agency',
        plan: 'agency',
        subscriptionStatus: 'active',
      },
    ]);

    // Trial (even with plan='agency') and active Starter block Growth+ features
    for (const wsId of ['ws-trial-starter', 'ws-starter-active']) {
      const dealsRes = await getDeals(
        new NextRequest(`http://localhost:3000/api/deals?workspaceId=${wsId}`)
      );
      expect(dealsRes.status).toBe(403);
      expect((await dealsRes.json()).requiredPlan).toBe('growth');

      const postDealRes = await postDeal(
        new NextRequest('http://localhost:3000/api/deals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId: wsId, contactName: 'Ana', contactEmail: 'ana@x.com' }),
        })
      );
      expect(postDealRes.status).toBe(403);

      const suggestRes = await postSuggestReply(
        new NextRequest('http://localhost:3000/api/ai/suggest-reply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId: wsId, body: 'Interested' }),
        })
      );
      expect(suggestRes.status).toBe(403);

      const classifyRes = await postUniboxClassify(
        new NextRequest('http://localhost:3000/api/unibox/classify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId: wsId, body: 'Interested' }),
        })
      );
      expect(classifyRes.status).toBe(403);

      const personalizeRes = await postPersonalize(
        new NextRequest('http://localhost:3000/api/ai/personalize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId: wsId, leads: [{ email: 'a@b.com' }] }),
        })
      );
      expect(personalizeRes.status).toBe(403);

      const copilotRes = await postCopilot(
        new NextRequest('http://localhost:3000/api/copilot/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ workspaceId: wsId, message: 'hola' }),
        })
      );
      expect(copilotRes.status).toBe(403);

      const autoRes = await getAutomations(
        new NextRequest(`http://localhost:3000/api/automations?workspaceId=${wsId}`)
      );
      expect(autoRes.status).toBe(403);
    }

    // Growth unlocks CRM + AI + Automations, but blocks Agency-only Webhooks / API v1 / Multichannel
    const growthDealsRes = await getDeals(
      new NextRequest('http://localhost:3000/api/deals?workspaceId=ws-growth-active')
    );
    expect(growthDealsRes.status).toBe(200);
    expect(hasWorkspaceFeature({ plan: 'growth', subscriptionStatus: 'active' }, 'uniboxAi')).toBe(true);
    expect(hasWorkspaceFeature({ plan: 'growth', subscriptionStatus: 'active' }, 'copilot')).toBe(true);

    const growthWebhookRes = await getWebhooks(
      new NextRequest('http://localhost:3000/api/webhooks?workspaceId=ws-growth-active')
    );
    expect(growthWebhookRes.status).toBe(403);
    expect((await growthWebhookRes.json()).requiredPlan).toBe('agency');

    const growthV1CampRes = await getV1Campaigns(
      new NextRequest('http://localhost:3000/api/v1/campaigns?workspaceId=ws-growth-active')
    );
    expect(growthV1CampRes.status).toBe(403);

    const growthMultiRes = await getMultichannel(
      new NextRequest('http://localhost:3000/api/campaigns/camp-1/multichannel?workspaceId=ws-growth-active'),
      { params: Promise.resolve({ id: 'camp-1' }) }
    );
    expect(growthMultiRes.status).toBe(403);

    const starterPortalCheck = await checkFeatureAccess('ws-starter-active', 'clientPortal');
    expect(starterPortalCheck.allowed).toBe(false);
    if (!starterPortalCheck.allowed) {
      expect(starterPortalCheck.requiredPlan).toBe('growth');
    }

    const growthPortalCheck = await checkFeatureAccess('ws-growth-active', 'clientPortal');
    expect(growthPortalCheck.allowed).toBe(true);

    // Agency unlocks all Agency features
    for (const feature of ['webhooks', 'publicApi', 'multichannel', 'clientPortal'] as const) {
      const check = await checkFeatureAccess('ws-agency-active', feature);
      expect(check.allowed).toBe(true);
    }
  });

  it('pools mailboxes, leads, and verification credits across sibling workspaces sharing an agency', async () => {
    setFallbackWorkspaces([
      {
        id: 'ws-pool-1',
        name: 'Client 1',
        clientName: 'Client 1',
        agencyId: 'ag-pooled',
        plan: 'starter',
        subscriptionStatus: 'active',
        maxAccounts: SAAS_PLANS.starter.maxAccounts,
        maxLeads: SAAS_PLANS.starter.maxLeads,
        credits: 120,
      },
      {
        id: 'ws-pool-2',
        name: 'Client 2',
        clientName: 'Client 2',
        agencyId: 'ag-pooled',
        plan: 'starter',
        subscriptionStatus: 'active',
        maxAccounts: SAAS_PLANS.starter.maxAccounts,
        maxLeads: SAAS_PLANS.starter.maxLeads,
        credits: 120,
      },
    ]);

    // 1. Accounts across ws-pool-1 (3) + ws-pool-2 (2) hit Starter total cap (5)
    for (let i = 1; i <= 3; i++) {
      state.accounts.push({
        id: `pool-acc-1-${i}`,
        workspaceId: 'ws-pool-1',
        email: `s1-${i}@agency.com`,
      });
    }
    for (let i = 1; i <= 2; i++) {
      const res = await postAccount(
        new NextRequest('http://localhost:3000/api/accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: 'ws-pool-2',
            email: `s2-${i}@agency.com`,
            smtpHost: 'smtp.gmail.com',
          }),
        })
      );
      expect(res.status).toBe(201);
    }
    const sixthAccountRes = await postAccount(
      new NextRequest('http://localhost:3000/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-pool-2',
          email: 's2-overflow@agency.com',
          smtpHost: 'smtp.gmail.com',
        }),
      })
    );
    expect(sixthAccountRes.status).toBe(403);
    expect((await sixthAccountRes.json()).limit).toBe(5);

    // 2. Leads across ws-pool-1 (2499) + ws-pool-2 (1) hit Starter total cap (2500)
    for (let i = 0; i < 2499; i++) {
      state.leads.push({
        id: `pool-lead-${i}`,
        workspaceId: 'ws-pool-1',
        campaignId: 'camp-1',
        email: `lead${i}@client1.com`,
      });
    }
    const okLeadRes = await postLeads(
      new NextRequest('http://localhost:3000/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-pool-2',
          campaignId: 'camp-2',
          email: 'last@client2.com',
        }),
      })
    );
    expect(okLeadRes.status).toBe(201);

    const overflowLeadRes = await postLeads(
      new NextRequest('http://localhost:3000/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-pool-2',
          campaignId: 'camp-2',
          email: 'overflow@client2.com',
        }),
      })
    );
    expect(overflowLeadRes.status).toBe(403);
    expect((await overflowLeadRes.json()).limit).toBe(2500);

    // 3. Credits consumed in ws-pool-1 deduct from ws-pool-2 shared balance
    const verify1 = await postVerifyLeads(
      new NextRequest('http://localhost:3000/api/leads/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-pool-1',
          emails: Array.from({ length: 100 }, (_, i) => `v1-${i}@client1.com`),
        }),
      })
    );
    expect(verify1.status).toBe(200);

    const verify2 = await postVerifyLeads(
      new NextRequest('http://localhost:3000/api/leads/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-pool-2',
          emails: Array.from({ length: 21 }, (_, i) => `v2-${i}@client2.com`),
        }),
      })
    );
    const verify2Data = await verify2.json();
    expect(verify2.status).toBe(403);
    expect(verify2Data.code).toBe('QUOTA_EXCEEDED');
    expect(verify2Data.resource).toBe('credits');
    expect(verify2Data.current).toBe(20);
  });
});
