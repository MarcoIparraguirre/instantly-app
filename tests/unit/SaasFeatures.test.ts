import { paged } from '../helpers/paged';
import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockState, mockSupabase, mockContainer } = vi.hoisted(() => {
  const state = {
    workspaces: [] as Array<Record<string, unknown>>,
    upsertedWorkspaces: [] as Array<Record<string, unknown>>,
    userProfiles: [] as Array<Record<string, unknown>>,
    upsertedUserProfiles: [] as Array<Record<string, unknown>>,
    campaigns: [] as Array<Record<string, unknown>>,
    accounts: [] as Array<Record<string, unknown>>,
  };

  const fromMock = vi.fn((tableName: string) => {
    if (tableName === 'user_profiles') {
      return {
        select: vi.fn(() => {
          const result = { data: [...state.userProfiles], error: null };
          const promise = Promise.resolve(result) as Promise<typeof result> & {
            order: ReturnType<typeof vi.fn>;
          };
          promise.order = vi.fn().mockResolvedValue(result);
          return promise;
        }),
        upsert: vi.fn(async (row: Record<string, unknown>) => {
          state.upsertedUserProfiles.push(row);
          const idx = state.userProfiles.findIndex((m) => m.id === row.id);
          if (idx >= 0) {
            state.userProfiles[idx] = { ...state.userProfiles[idx], ...row };
          } else {
            state.userProfiles.push(row);
          }
          return { error: null };
        }),
        delete: vi.fn(() => ({
          eq: vi.fn(async (_col: string, val: string) => {
            state.userProfiles = state.userProfiles.filter((m) => m.id !== val);
            return { error: null };
          }),
        })),
      };
    }

    if (tableName !== 'workspaces') {
      return {};
    }

    return {
      select: vi.fn(() => {
        const result = { data: [...state.workspaces], error: null };
        const promise = Promise.resolve(result) as Promise<typeof result> & {
          order: ReturnType<typeof vi.fn>;
        };
        promise.order = vi.fn().mockResolvedValue(result);
        return promise;
      }),
      upsert: vi.fn(async (row: Record<string, unknown>) => {
        state.upsertedWorkspaces.push(row);
        const idx = state.workspaces.findIndex((w) => w.id === row.id);
        if (idx >= 0) {
          state.workspaces[idx] = { ...state.workspaces[idx], ...row };
        } else {
          state.workspaces.push(row);
        }
        return { error: null };
      }),
      update: vi.fn((row: Record<string, unknown>) => ({
        eq: vi.fn(async (_col: string, val: string) => {
          const idx = state.workspaces.findIndex((w) => w.id === val);
          if (idx >= 0) {
            state.workspaces[idx] = { ...state.workspaces[idx], ...row };
          }
          return { error: null };
        }),
      })),
      delete: vi.fn(() => ({
        eq: vi.fn(async (_col: string, val: string) => {
          state.workspaces = state.workspaces.filter((w) => w.id !== val);
          return { error: null };
        }),
      })),
    };
  });

  const supabaseMock = {
    supabaseUrl: 'https://mock-project.supabase.co',
    from: fromMock,
  };

  const containerMock = {
    campaignRepo: {
      getCampaigns: vi.fn(),
    },
    leadRepo: {
      getLeads: vi.fn(),
    },
    dispatcher: {
      dispatchStep: vi.fn(),
    },
    accountRepo: {
      getAccounts: vi.fn(),
      saveAccount: vi.fn(),
      saveAccounts: vi.fn(),
    },
    warmupService: {
      runWarmupRound: vi.fn(),
    },
    dnsChecker: {
      auditDomain: vi.fn(),
      checkDomain: vi.fn(),
    },
  };

  return {
    mockState: state,
    mockSupabase: supabaseMock,
    mockContainer: containerMock,
  };
});

vi.mock('@/core/supabase/client', () => ({
  supabase: mockSupabase,
  getSupabaseClient: () => mockSupabase,
}));

vi.mock('@/core/container', () => ({
  container: mockContainer,
  createContainer: () => mockContainer,
}));

import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseCampaignRepository } from '@/core/storage/supabase/SupabaseCampaignRepository';
import { GET as getWorkspaces, POST as postWorkspace, PUT as putWorkspace } from '@/app/api/workspaces/route';
import { GET as getBillingCheckout, POST as postBillingCheckout } from '@/app/api/billing/checkout/route';
import { POST as postBillingWebhook } from '@/app/api/billing/webhook/route';
import { POST as postBillingVerify } from '@/app/api/billing/verify/route';
import { POST as postCronDispatch } from '@/app/api/cron/dispatch/route';
import { POST as postCronWarmup } from '@/app/api/cron/warmup/route';
import { GET as getAccountsOAuth, POST as postAccountsOAuth } from '@/app/api/accounts/oauth/route';
import { GET as getTeam, POST as postTeam, PUT as putTeam, DELETE as deleteTeam } from '@/app/api/team/route';
import {
  applyExchangeSpread,
  DEFAULT_BASE_USD_TO_ARS,
  getUsdToArsRate,
} from '@/core/billing/exchangeRate';
import {
  Campaign,
  SAAS_PLANS,
  TRIAL_QUOTA_CAPS,
  ROLE_PERMISSIONS,
  normalizeRole,
  canAccessTab,
} from '@/types';

describe('SaaS Features, Billing, Crons, OAuth & Repository Options', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.workspaces = [];
    mockState.upsertedWorkspaces = [];
    mockState.userProfiles = [];
    mockState.upsertedUserProfiles = [];
    (globalThis as unknown as { __misenderWorkspacesStore?: unknown }).__misenderWorkspacesStore = undefined;
    (globalThis as unknown as { __misenderTeamStore?: unknown }).__misenderTeamStore = undefined;
    (globalThis as unknown as { __sendipidesUsdArsRateCache?: unknown }).__sendipidesUsdArsRateCache = undefined;
    (globalThis as unknown as { __sendipidesProcessedBillingEvents?: unknown }).__sendipidesProcessedBillingEvents = undefined;
    (globalThis as unknown as { __sendipidesPaymentGatewaysStore?: unknown }).__sendipidesPaymentGatewaysStore = undefined;
    (globalThis as unknown as { __sendipidesGatewayConfigCache?: unknown }).__sendipidesGatewayConfigCache = undefined;

    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.BILLING_WEBHOOK_SECRET;
    delete process.env.MERCADOPAGO_ACCESS_TOKEN;
    delete process.env.MERCADOPAGO_WEBHOOK_SECRET;
    delete process.env.MERCADOPAGO_ENABLE_RECURRING;
    delete process.env.MERCADOPAGO_USE_SANDBOX_URL;
    delete process.env.MP_USD_TO_ARS_RATE;
    delete process.env.LEMONSQUEEZY_API_KEY;
    delete process.env.LEMONSQUEEZY_STORE_ID;
    delete process.env.LEMONSQUEEZY_VARIANT_ID;
    delete process.env.LEMONSQUEEZY_VARIANT_STARTER;
    delete process.env.LEMONSQUEEZY_VARIANT_GROWTH;
    delete process.env.LEMONSQUEEZY_VARIANT_AGENCY;
    delete process.env.LEMONSQUEEZY_VARIANT_STARTER_ANNUAL;
    delete process.env.LEMONSQUEEZY_VARIANT_GROWTH_ANNUAL;
    delete process.env.LEMONSQUEEZY_VARIANT_AGENCY_ANNUAL;
    delete process.env.LEMONSQUEEZY_WEBHOOK_SECRET;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.MICROSOFT_CLIENT_ID;
    delete process.env.CRON_SECRET;
    delete process.env.MISENDER_API_KEY;
    delete process.env.APP_API_KEY;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  describe('SupabaseCampaignRepository options mapping', () => {
    it('maps and preserves campaign options (stopOnDomainReply, plainTextMode, etc.) from DB and to DB', async () => {
      const upsertSpy = vi.fn().mockResolvedValue({ error: null });
      const mockRow = {
        id: 'camp-opt-1',
        name: 'SaaS Outbound Options',
        status: 'active',
        steps: [],
        schedule: {
          timing: { from: '09:00', to: '17:00' },
          days: [1, 2, 3, 4, 5],
          timezone: 'America/New_York',
          dailyLimit: 50,
          strategy: 'office-hours',
        },
        sender_account_ids: ['acc-1'],
        open_tracking: false,
        click_tracking: true,
        options: {
          stopOnReply: false,
          stopOnDomainReply: true,
          plainTextMode: true,
          openTracking: false,
          clickTracking: true,
        },
        stats: { sent: 10, opened: 3, replied: 1, bounced: 0, opportunities: 1 },
      };

      const mockRowNoOptions = {
        ...mockRow,
        id: 'camp-opt-default',
        open_tracking: true,
        click_tracking: false,
        options: null,
      };

      const mockClient = {
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            order: vi.fn().mockReturnValue(paged({ data: [mockRow, mockRowNoOptions], error: null })),
          }),
          upsert: upsertSpy,
        }),
      } as unknown as SupabaseClient;

      const repo = new SupabaseCampaignRepository(mockClient);
      const campaigns = await repo.getCampaigns();

      expect(campaigns).toHaveLength(2);
      expect(campaigns[0].options).toEqual({
        stopOnReply: false,
        stopOnDomainReply: true,
        plainTextMode: true,
        openTracking: false,
        clickTracking: true,
      });
      expect(campaigns[1].options).toEqual({
        stopOnReply: true,
        stopOnDomainReply: false,
        plainTextMode: false,
        openTracking: true,
        clickTracking: false,
      });

      const toSave: Campaign = {
        ...campaigns[0],
        options: {
          stopOnReply: true,
          stopOnDomainReply: true,
          plainTextMode: true,
          openTracking: false,
          clickTracking: true,
        },
      };

      await repo.saveCampaign(toSave);
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      const [dbPayload] = upsertSpy.mock.calls[0];
      expect(dbPayload.options).toEqual({
        stopOnReply: true,
        stopOnDomainReply: true,
        plainTextMode: true,
        openTracking: false,
        clickTracking: true,
      });
      expect(dbPayload.open_tracking).toBe(false);
      expect(dbPayload.click_tracking).toBe(true);
    });
  });

  describe('/api/workspaces GET, POST, PUT handlers', () => {
    it('GET returns [] when empty (clean zero state) without auto-seeding ws-primary', async () => {
      const req = new NextRequest('http://localhost:3000/api/workspaces');
      const res = await getWorkspaces(req);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(Array.isArray(data)).toBe(true);
      expect(data).toHaveLength(0);
      expect(mockState.upsertedWorkspaces).toHaveLength(0);
    });

    it('POST enforces Starter-capped trial on public signup and allows super_admin override', async () => {
      const req = new NextRequest('http://localhost:3000/api/workspaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Client Alpha Trial',
          clientName: 'Alpha Corp',
          plan: 'agency',
          ownerId: 'user-123',
          ownerEmail: 'founder@alpha.io',
        }),
      });

      const res = await postWorkspace(req);
      const data = await res.json();

      expect(res.status).toBe(201);
      expect(data.id).toMatch(/^ws-/);
      expect(data.name).toBe('Client Alpha Trial');
      expect(data.plan).toBe('starter');
      expect(data.subscriptionStatus).toBe('trialing');
      expect(data.maxAccounts).toBe(SAAS_PLANS.starter.maxAccounts);
      expect(data.maxLeads).toBe(SAAS_PLANS.starter.maxLeads);
      expect(data.credits).toBe(TRIAL_QUOTA_CAPS.credits);
      expect((Date.parse(data.trialEndsAt) - Date.now()) / 86_400_000).toBeCloseTo(12, 3);

      const adminReq = new NextRequest('http://localhost:3000/api/workspaces', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'super_admin',
        },
        body: JSON.stringify({
          name: 'Concierge Agency WS',
          clientName: 'Vip Corp',
          plan: 'agency',
          subscriptionStatus: 'active',
          agencyId: 'ag-vip',
        }),
      });
      const adminRes = await postWorkspace(adminReq);
      const adminData = await adminRes.json();
      expect(adminRes.status).toBe(201);
      expect(adminData.plan).toBe('agency');
      expect(adminData.subscriptionStatus).toBe('active');
      expect(adminData.maxAccounts).toBe(SAAS_PLANS.agency.maxAccounts);
      expect(adminData.credits).toBe(SAAS_PLANS.agency.credits);
    });

    it('enforces maxWorkspaces per owner/agency across Trial (2), Starter (2), Growth (5), and Agency (15) and inherits shared credits', async () => {
      // 1. Trial allows up to 2 workspaces and blocks 3rd with 403 QUOTA_EXCEEDED
      for (const n of [1, 2]) {
        const trialRes = await postWorkspace(
          new NextRequest('http://localhost:3000/api/workspaces', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
            body: JSON.stringify({
              name: `Trial WS ${n}`,
              agencyId: 'ag-trial-cap',
              ownerId: 'usr-trial-1',
            }),
          })
        );
        expect(trialRes.status).toBe(201);
      }

      const thirdTrialRes = await postWorkspace(
        new NextRequest('http://localhost:3000/api/workspaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            name: 'Trial WS 3',
            agencyId: 'ag-trial-cap',
            ownerId: 'usr-trial-1',
          }),
        })
      );
      const thirdTrialData = await thirdTrialRes.json();
      expect(thirdTrialRes.status).toBe(403);
      expect(thirdTrialData.code).toBe('QUOTA_EXCEEDED');
      expect(thirdTrialData.resource).toBe('workspaces');
      expect(thirdTrialData.limit).toBe(2);

      // 1b. Active Starter allows 2 workspaces and blocks 3rd, inheriting remaining shared credits
      mockState.workspaces.push({
        id: 'ws-starter-main',
        name: 'Starter Main',
        client_name: 'Starter',
        agency_id: 'ag-starter-cap',
        owner_id: 'usr-starter-1',
        plan: 'starter',
        subscription_status: 'active',
        max_accounts: SAAS_PLANS.starter.maxAccounts,
        max_leads: SAAS_PLANS.starter.maxLeads,
        credits: 950,
      });

      const secondStarterRes = await postWorkspace(
        new NextRequest('http://localhost:3000/api/workspaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            name: 'Starter WS 2',
            agencyId: 'ag-starter-cap',
            ownerId: 'usr-starter-1',
          }),
        })
      );
      const secondStarterData = await secondStarterRes.json();
      expect(secondStarterRes.status).toBe(201);
      expect(secondStarterData.credits).toBe(950);

      const thirdStarterRes = await postWorkspace(
        new NextRequest('http://localhost:3000/api/workspaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            name: 'Starter WS 3',
            agencyId: 'ag-starter-cap',
            ownerId: 'usr-starter-1',
          }),
        })
      );
      const thirdStarterData = await thirdStarterRes.json();
      expect(thirdStarterRes.status).toBe(403);
      expect(thirdStarterData.code).toBe('QUOTA_EXCEEDED');
      expect(thirdStarterData.resource).toBe('workspaces');
      expect(thirdStarterData.limit).toBe(SAAS_PLANS.starter.maxWorkspaces);

      // 2. Active Growth allows up to 5 workspaces inheriting growth/active and blocks 6th
      mockState.workspaces.push({
        id: 'ws-growth-main',
        name: 'Growth Main',
        client_name: 'Main',
        agency_id: 'ag-growth-cap',
        owner_id: 'usr-growth-1',
        plan: 'growth',
        subscription_status: 'active',
        max_accounts: SAAS_PLANS.growth.maxAccounts,
        max_leads: SAAS_PLANS.growth.maxLeads,
        credits: SAAS_PLANS.growth.credits,
      });

      for (const n of [2, 3, 4, 5]) {
        const res = await postWorkspace(
          new NextRequest('http://localhost:3000/api/workspaces', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
            body: JSON.stringify({
              name: `Growth Client ${n}`,
              agencyId: 'ag-growth-cap',
              ownerId: 'usr-growth-1',
              plan: 'agency', // client tries to escalate, must inherit growth
            }),
          })
        );
        const wsData = await res.json();
        expect(res.status).toBe(201);
        expect(wsData.plan).toBe('growth');
        expect(wsData.subscriptionStatus).toBe('active');
      }

      const sixthGrowthRes = await postWorkspace(
        new NextRequest('http://localhost:3000/api/workspaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            name: 'Growth Client 6',
            agencyId: 'ag-growth-cap',
            ownerId: 'usr-growth-1',
          }),
        })
      );
      const sixthGrowthData = await sixthGrowthRes.json();
      expect(sixthGrowthRes.status).toBe(403);
      expect(sixthGrowthData.resource).toBe('workspaces');
      expect(sixthGrowthData.limit).toBe(SAAS_PLANS.growth.maxWorkspaces);

      // 3. Active Agency allows up to 15 workspaces and blocks 16th
      mockState.workspaces.push({
        id: 'ws-agency-main',
        name: 'Agency Main',
        client_name: 'Agency 1',
        agency_id: 'ag-agency-cap',
        owner_id: 'usr-agency-1',
        plan: 'agency',
        subscription_status: 'active',
        max_accounts: SAAS_PLANS.agency.maxAccounts,
        max_leads: SAAS_PLANS.agency.maxLeads,
        credits: SAAS_PLANS.agency.credits,
      });
      for (let n = 2; n <= 15; n++) {
        const res = await postWorkspace(
          new NextRequest('http://localhost:3000/api/workspaces', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
            body: JSON.stringify({
              name: `Agency Client ${n}`,
              agencyId: 'ag-agency-cap',
              ownerId: 'usr-agency-1',
            }),
          })
        );
        expect(res.status).toBe(201);
      }
      const sixteenthAgencyRes = await postWorkspace(
        new NextRequest('http://localhost:3000/api/workspaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            name: 'Agency Client 16',
            agencyId: 'ag-agency-cap',
            ownerId: 'usr-agency-1',
          }),
        })
      );
      expect(sixteenthAgencyRes.status).toBe(403);
      expect((await sixteenthAgencyRes.json()).limit).toBe(SAAS_PLANS.agency.maxWorkspaces);

      // Super Admin still bypasses cap
      const superBypassRes = await postWorkspace(
        new NextRequest('http://localhost:3000/api/workspaces', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'super_admin' },
          body: JSON.stringify({
            name: 'Growth Extra Override',
            agencyId: 'ag-growth-cap',
            plan: 'growth',
            subscriptionStatus: 'active',
          }),
        })
      );
      expect(superBypassRes.status).toBe(201);
    });

    it('PUT updates workspace name and upgrades plan limits accurately', async () => {
      mockState.workspaces = [
        {
          id: 'ws-upgrade-1',
          name: 'Starter Org',
          client_name: 'Starter',
          plan: 'starter',
          subscription_status: 'trialing',
          max_accounts: 3,
          max_leads: 1000,
          credits: 1000,
        },
      ];

      const req = new NextRequest('http://localhost:3000/api/workspaces', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'super_admin',
        },
        body: JSON.stringify({
          id: 'ws-upgrade-1',
          name: 'Growth Org',
          plan: 'growth',
          subscriptionStatus: 'active',
        }),
      });

      const res = await putWorkspace(req);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.id).toBe('ws-upgrade-1');
      expect(data.name).toBe('Growth Org');
      expect(data.plan).toBe('growth');
      expect(data.subscriptionStatus).toBe('active');
      expect(data.maxAccounts).toBe(SAAS_PLANS.growth.maxAccounts);
      expect(data.maxLeads).toBe(SAAS_PLANS.growth.maxLeads);
      expect(data.credits).toBe(SAAS_PLANS.growth.credits);
    });

    it('blocks non-super_admin from mutating billing fields on PUT /api/workspaces while allowing name updates', async () => {
      mockState.workspaces = [
        {
          id: 'ws-sec-1',
          name: 'Starter Org',
          client_name: 'Starter',
          plan: 'starter',
          subscription_status: 'trialing',
          max_accounts: 3,
          max_leads: 1000,
          credits: 1000,
        },
      ];

      const forbiddenReq = new NextRequest('http://localhost:3000/api/workspaces', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'admin',
        },
        body: JSON.stringify({
          id: 'ws-sec-1',
          plan: 'agency',
          subscriptionStatus: 'active',
          credits: 99999,
        }),
      });
      const forbiddenRes = await putWorkspace(forbiddenReq);
      const forbiddenData = await forbiddenRes.json();
      expect(forbiddenRes.status).toBe(403);
      expect(forbiddenData.code).toBe('FORBIDDEN_BILLING_MUTATION');

      // Missing x-user-role (unauthenticated caller) must also fail closed with 403
      const unauthBillingReq = new NextRequest('http://localhost:3000/api/workspaces', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'ws-sec-1',
          plan: 'agency',
          subscriptionStatus: 'active',
        }),
      });
      const unauthBillingRes = await putWorkspace(unauthBillingReq);
      expect(unauthBillingRes.status).toBe(403);
      expect((await unauthBillingRes.json()).code).toBe('FORBIDDEN_BILLING_MUTATION');

      const renameReq = new NextRequest('http://localhost:3000/api/workspaces', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-role': 'admin',
        },
        body: JSON.stringify({
          id: 'ws-sec-1',
          name: 'Renamed Org',
        }),
      });
      const renameRes = await putWorkspace(renameReq);
      const renameData = await renameRes.json();
      expect(renameRes.status).toBe(200);
      expect(renameData.name).toBe('Renamed Org');
      expect(renameData.plan).toBe('starter');
      expect(renameData.credits).toBe(1000);
    });
  });

  describe('/api/billing/checkout hardened payment-only enforcement', () => {
    it('blocks unconfigured providers with 503 for ALL roles and never mutates workspace state', async () => {
      mockState.workspaces = [
        {
          id: 'ws-no-free-plan',
          name: 'Trial Org',
          client_name: 'Trial',
          plan: 'starter',
          subscription_status: 'trialing',
          max_accounts: 2,
          max_leads: 150,
          credits: 100,
        },
      ];

      for (const roleHeader of ['', 'admin', 'super_admin']) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (roleHeader) headers['x-user-role'] = roleHeader;

        const res = await postBillingCheckout(
          new NextRequest('http://localhost:3000/api/billing/checkout', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              workspaceId: 'ws-no-free-plan',
              planId: 'agency',
              billingCycle: 'monthly',
              provider: 'mercadopago',
            }),
          })
        );
        const data = await res.json();
        expect(res.status).toBe(503);
        expect(data.code).toBe('BILLING_PROVIDER_UNCONFIGURED');
      }

      // Workspace must still be trialing on starter
      expect(mockState.workspaces[0].plan).toBe('starter');
      expect(mockState.workspaces[0].subscription_status).toBe('trialing');
    });

    it('enforces billing RBAC (blocks campaign_manager and viewer with 403)', async () => {
      for (const role of ['campaign_manager', 'viewer']) {
        const res = await postBillingCheckout(
          new NextRequest('http://localhost:3000/api/billing/checkout', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-user-role': role,
            },
            body: JSON.stringify({
              workspaceId: 'ws-primary',
              planId: 'growth',
              billingCycle: 'monthly',
              provider: 'mercadopago',
            }),
          })
        );
        expect(res.status).toBe(403);
        expect((await res.json()).code).toBe('FORBIDDEN_BILLING_ROLE');
      }
    });

    it('GET returns usdToArsRate (+5% spread), webhookUrl, and gateway flags without exposing upstream provider', async () => {
      const expectedFallbackRate = applyExchangeSpread(DEFAULT_BASE_USD_TO_ARS);
      const unconfiguredReq = new NextRequest('http://localhost:3000/api/billing/checkout');
      const unconfiguredRes = await getBillingCheckout(unconfiguredReq);
      const unconfiguredData = await unconfiguredRes.json();

      expect(unconfiguredRes.status).toBe(200);
      expect(unconfiguredData).toEqual({
        usdToArsRate: expectedFallbackRate,
        rateSource: 'fallback',
        mercadopagoConfigured: false,
        mercadopagoMode: 'test',
        mercadopagoRecurringEnabled: false,
        mercadopagoWebhookConfigured: false,
        lemonsqueezyConfigured: false,
        lemonsqueezyMode: 'test',
        stripeConfigured: false,
        stripeMode: 'test',
        webhookUrl: 'http://localhost:3000/api/billing/webhook',
      });

      process.env.MP_USD_TO_ARS_RATE = '1340';
      process.env.MERCADOPAGO_ACCESS_TOKEN = 'APP_USR-test-token';
      process.env.MERCADOPAGO_WEBHOOK_SECRET = 'mp-secret';
      process.env.MERCADOPAGO_ENABLE_RECURRING = 'true';
      process.env.LEMONSQUEEZY_API_KEY = 'ls-api-key';
      process.env.LEMONSQUEEZY_STORE_ID = 'store-42';
      process.env.LEMONSQUEEZY_VARIANT_STARTER = 'var-starter';
      process.env.STRIPE_SECRET_KEY = 'sk_test_51abc';

      const configuredReq = new NextRequest('https://app.sendipides.com/api/billing/checkout');
      const configuredRes = await getBillingCheckout(configuredReq);
      const configuredData = await configuredRes.json();

      expect(configuredRes.status).toBe(200);
      expect(configuredData).toEqual({
        usdToArsRate: applyExchangeSpread(1340),
        rateSource: 'configured',
        mercadopagoConfigured: true,
        mercadopagoMode: 'test',
        mercadopagoRecurringEnabled: true,
        mercadopagoWebhookConfigured: true,
        lemonsqueezyConfigured: true,
        lemonsqueezyMode: 'test',
        stripeConfigured: true,
        stripeMode: 'test',
        webhookUrl: 'https://app.sendipides.com/api/billing/webhook',
      });
    });

    it('getUsdToArsRate applies +5% spread over live exchange rate, falls back cleanly across endpoints, and hides upstream source', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ venta: 1662.9, compra: 1612.5 }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );

      const primary = await getUsdToArsRate({ bypassTestGuard: true });
      expect(primary).toEqual({
        usdToArsRate: 1746.05,
        rateSource: 'live',
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      // Clear cache and simulate primary 404 -> fallback to secondary endpoint
      (globalThis as unknown as { __sendipidesUsdArsRateCache?: unknown }).__sendipidesUsdArsRateCache = undefined;
      fetchSpy
        .mockResolvedValueOnce(new Response('Not found', { status: 404 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              blue: { value_sell: 1660 },
              oficial: { value_sell: 1645 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );

      const secondary = await getUsdToArsRate({ bypassTestGuard: true });
      expect(secondary).toEqual({
        usdToArsRate: 1743,
        rateSource: 'live',
      });
    });

    it('POST handles provider mercadopago (Checkout Pro localhost vs HTTPS & recurring preapproval) without premature plan activation', async () => {
      process.env.MP_USD_TO_ARS_RATE = '1275.5';
      const expectedConfiguredRate = applyExchangeSpread(1275.5);
      mockState.workspaces = [
        {
          id: 'ws-primary',
          name: 'Espacio Principal',
          client_name: 'Vectra Systems',
          plan: 'starter',
          subscription_status: 'trialing',
          max_accounts: 3,
          max_leads: 1000,
          credits: 100,
        },
      ];

      process.env.MERCADOPAGO_ACCESS_TOKEN = 'APP_USR-live-mp';
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'pref-local-123',
              init_point: 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-local-123',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'pref-https-123',
              init_point: 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-https-123',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'pre-456',
              init_point: 'https://www.mercadopago.com.ar/subscriptions/checkout?preapproval_id=pre-456',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );

      // 1. Localhost Checkout Pro omits auto_return & localhost notification_url
      const localMpReq = new NextRequest('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-primary',
          planId: 'growth',
          billingCycle: 'monthly',
          provider: 'mercadopago',
          recurring: false,
        }),
      });
      const localMpRes = await postBillingCheckout(localMpReq);
      const localMpData = await localMpRes.json();

      expect(localMpRes.status).toBe(200);
      expect(localMpData.success).toBe(true);
      expect(localMpData.mode).toBe('mercadopago');
      expect(localMpData.preferenceId).toBe('pref-local-123');
      expect(localMpData.pricing.totalArs).toBe(Math.round(79 * expectedConfiguredRate));

      const localPrefBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
      expect(localPrefBody.auto_return).toBeUndefined();
      expect(localPrefBody.notification_url).toBeUndefined();
      expect(localPrefBody.external_reference).toBe('ws-primary:growth:monthly');

      // 2. Public HTTPS Checkout Pro sets auto_return and notification_url
      const httpsMpReq = new NextRequest('https://app.sendipides.com/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-primary',
          planId: 'growth',
          billingCycle: 'monthly',
          provider: 'mercadopago',
          recurring: false,
        }),
      });
      const httpsMpRes = await postBillingCheckout(httpsMpReq);
      expect(httpsMpRes.status).toBe(200);
      const httpsPrefBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
      expect(httpsPrefBody.auto_return).toBe('approved');
      expect(httpsPrefBody.notification_url).toBe(
        'https://app.sendipides.com/api/billing/webhook?provider=mercadopago'
      );

      // 3. Recurring Preapproval passes payer_email and frequency 12 for annual
      const mpRecReq = new NextRequest('https://app.sendipides.com/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-primary',
          planId: 'agency',
          billingCycle: 'annual',
          provider: 'mercadopago',
          recurring: true,
          payerEmail: 'buyer@agency.io',
        }),
      });
      const mpRecRes = await postBillingCheckout(mpRecReq);
      const mpRecData = await mpRecRes.json();

      expect(mpRecRes.status).toBe(200);
      expect(mpRecData.mode).toBe('mercadopago');
      expect(mpRecData.recurring).toBe(true);
      expect(mpRecData.preapprovalId).toBe('pre-456');
      expect(mpRecData.pricing.totalArs).toBe(Math.round(1519.8 * expectedConfiguredRate));

      const recCallBody = JSON.parse(String(fetchSpy.mock.calls[2][1]?.body));
      expect(fetchSpy.mock.calls[2][0]).toBe('https://api.mercadopago.com/preapproval');
      expect(recCallBody.payer_email).toBe('buyer@agency.io');
      expect(recCallBody.auto_recurring.frequency).toBe(12);
      expect(recCallBody.auto_recurring.transaction_amount).toBe(
        Math.round(1519.8 * expectedConfiguredRate)
      );
      expect(recCallBody.auto_recurring.currency_id).toBe('ARS');

      // Workspace MUST still remain in trialing starter until payment is confirmed!
      expect(mockState.workspaces[0].plan).toBe('starter');
      expect(mockState.workspaces[0].subscription_status).toBe('trialing');
    });

    it('POST sends subscription_data[metadata] on Stripe checkout and rejects duplicate active plans', async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_stripe';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'cs_test_123',
            url: 'https://checkout.stripe.com/c/pay/cs_test_123',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const stripeReq = new NextRequest('https://app.sendipides.com/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: 'ws-stripe-1',
          planId: 'growth',
          billingCycle: 'annual',
          provider: 'stripe',
        }),
      });
      const res = await postBillingCheckout(stripeReq);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.mode).toBe('stripe');
      expect(data.url).toBe('https://checkout.stripe.com/c/pay/cs_test_123');
      const formBody = new URLSearchParams(String(fetchSpy.mock.calls[0][1]?.body));
      expect(formBody.get('metadata[workspaceId]')).toBe('ws-stripe-1');
      expect(formBody.get('subscription_data[metadata][workspaceId]')).toBe('ws-stripe-1');
      expect(formBody.get('subscription_data[metadata][planId]')).toBe('growth');
      expect(formBody.get('subscription_data[metadata][billingCycle]')).toBe('annual');

      // Active paid Stripe workspace blocks duplicate or parallel plan purchases with 409
      mockState.workspaces = [
        {
          id: 'ws-stripe-active',
          name: 'Active Stripe',
          client_name: 'Client',
          plan: 'growth',
          subscription_status: 'active',
          billing_provider: 'stripe',
          billing_subscription_id: 'sub_active_1',
        },
      ];
      const samePlanRes = await postBillingCheckout(
        new NextRequest('https://app.sendipides.com/api/billing/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: 'ws-stripe-active',
            planId: 'growth',
            billingCycle: 'monthly',
            provider: 'stripe',
          }),
        })
      );
      expect(samePlanRes.status).toBe(409);
      expect((await samePlanRes.json()).code).toBe('ALREADY_ON_PLAN');

      const otherPlanRes = await postBillingCheckout(
        new NextRequest('https://app.sendipides.com/api/billing/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: 'ws-stripe-active',
            planId: 'agency',
            billingCycle: 'monthly',
            provider: 'stripe',
          }),
        })
      );
      expect(otherPlanRes.status).toBe(409);
      expect((await otherPlanRes.json()).code).toBe('ACTIVE_SUBSCRIPTION_EXISTS');
    });

    it('POST handles provider lemonsqueezy with monthly & annual variants and rejects missing annual variant with 503', async () => {
      process.env.LEMONSQUEEZY_API_KEY = 'ls-secret-key';
      process.env.LEMONSQUEEZY_STORE_ID = '998877';
      process.env.LEMONSQUEEZY_VARIANT_GROWTH = 'var-growth-monthly';

      // Missing annual variant must fail closed with 503 (never silently bill monthly)
      const missingAnnualRes = await postBillingCheckout(
        new NextRequest('http://localhost:3000/api/billing/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: 'ws-primary',
            planId: 'growth',
            billingCycle: 'annual',
            provider: 'lemonsqueezy',
          }),
        })
      );
      expect(missingAnnualRes.status).toBe(503);
      expect((await missingAnnualRes.json()).code).toBe('BILLING_VARIANT_UNCONFIGURED');

      process.env.LEMONSQUEEZY_VARIANT_GROWTH_ANNUAL = 'var-growth-annual';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: {
              id: 'chk-789',
              attributes: { url: 'https://checkout.lemonsqueezy.com/buy/chk-789' },
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      );

      const lsLiveRes = await postBillingCheckout(
        new NextRequest('http://localhost:3000/api/billing/checkout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspaceId: 'ws-primary',
            planId: 'growth',
            billingCycle: 'annual',
            provider: 'lemonsqueezy',
          }),
        })
      );
      const lsLiveData = await lsLiveRes.json();

      expect(lsLiveRes.status).toBe(200);
      expect(lsLiveData.success).toBe(true);
      expect(lsLiveData.mode).toBe('lemonsqueezy');
      expect(lsLiveData.checkoutId).toBe('chk-789');
      expect(lsLiveData.url).toBe('https://checkout.lemonsqueezy.com/buy/chk-789');

      const lsPayload = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
      expect(fetchSpy.mock.calls[0][0]).toBe('https://api.lemonsqueezy.com/v1/checkouts');
      expect(lsPayload.data.attributes.checkout_data.custom).toEqual({
        workspace_id: 'ws-primary',
        plan_id: 'growth',
        billing_cycle: 'annual',
      });
      expect(lsPayload.data.relationships.store.data.id).toBe('998877');
      expect(lsPayload.data.relationships.variant.data.id).toBe('var-growth-annual');
    });

    it('rejects unknown planId with HTTP 400', async () => {
      const req = new NextRequest('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: 'ws-primary', planId: 'enterprise_invalid' }),
      });

      const res = await postBillingCheckout(req);
      expect(res.status).toBe(400);
    });
  });

  describe('/api/billing/webhook & /api/billing/verify security, verification & idempotency', () => {
    it('rejects forged MercadoPago webhooks, validates x-signature + API fetch, verifies amount, and deduplicates', async () => {
      mockState.workspaces = [
        {
          id: 'ws-primary',
          name: 'Espacio Principal',
          client_name: 'Vectra Systems',
          plan: 'starter',
          subscription_status: 'trialing',
          max_accounts: 2,
          max_leads: 150,
          credits: 100,
        },
      ];

      // 1. Fails closed with 503 if MERCADOPAGO_ACCESS_TOKEN is missing
      const noTokenRes = await postBillingWebhook(
        new NextRequest('http://localhost:3000/api/billing/webhook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'payment',
            external_reference: 'ws-primary:agency:monthly',
            status: 'approved',
            data: { id: 'mp-pay-999' },
          }),
        })
      );
      expect(noTokenRes.status).toBe(503);

      process.env.MERCADOPAGO_ACCESS_TOKEN = 'APP_USR-test-mp';
      process.env.MERCADOPAGO_WEBHOOK_SECRET = 'mp-webhook-secret';
      const { usdToArsRate } = await getUsdToArsRate();
      const validAgencyArs = Math.round(SAAS_PLANS.agency.monthlyPriceUsd * usdToArsRate);

      // 2. Rejects bad x-signature with 401
      const badMpSigRes = await postBillingWebhook(
        new NextRequest('http://localhost:3000/api/billing/webhook?data.id=mp-pay-999', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-signature': 'ts=1700000000,v1=deadbeef',
            'x-request-id': 'req-1',
          },
          body: JSON.stringify({
            type: 'payment',
            data: { id: 'mp-pay-999' },
          }),
        })
      );
      expect(badMpSigRes.status).toBe(401);

      const signMp = (id: string, reqId: string, ts: string) => {
        const manifest = `id:${id.toLowerCase()};request-id:${reqId};ts:${ts};`;
        const v1 = crypto
          .createHmac('sha256', 'mp-webhook-secret')
          .update(manifest)
          .digest('hex');
        return `ts=${ts},v1=${v1}`;
      };

      // 3. Even if body lies with status:'approved', server trusts MP API status:'pending'
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'mp-pay-pending',
              external_reference: 'ws-primary:agency:monthly',
              status: 'pending',
              transaction_amount: validAgencyArs,
              currency_id: 'ARS',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'mp-pay-underpaid',
              external_reference: 'ws-primary:agency:monthly',
              status: 'approved',
              transaction_amount: 100,
              currency_id: 'ARS',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'mp-pay-999',
              external_reference: 'ws-primary:agency:monthly',
              status: 'approved',
              transaction_amount: validAgencyArs,
              currency_id: 'ARS',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'mp-pay-999',
              external_reference: 'ws-primary:agency:monthly',
              status: 'approved',
              transaction_amount: validAgencyArs,
              currency_id: 'ARS',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );

      const spoofedBodyRes = await postBillingWebhook(
        new NextRequest('http://localhost:3000/api/billing/webhook?data.id=mp-pay-pending', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-signature': signMp('mp-pay-pending', 'req-1', '1700000001'),
            'x-request-id': 'req-1',
          },
          body: JSON.stringify({
            type: 'payment',
            external_reference: 'ws-primary:agency:monthly',
            status: 'approved',
            data: { id: 'mp-pay-pending' },
          }),
        })
      );
      const spoofedBodyData = await spoofedBodyRes.json();
      expect(spoofedBodyRes.status).toBe(200);
      expect(spoofedBodyData.handled).toBe(false);
      expect(mockState.workspaces[0].subscription_status).toBe('trialing');

      // 4. Rejects tampered underpaid transaction_amount
      const underpaidRes = await postBillingWebhook(
        new NextRequest('http://localhost:3000/api/billing/webhook?data.id=mp-pay-underpaid', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-signature': signMp('mp-pay-underpaid', 'req-2', '1700000002'),
            'x-request-id': 'req-2',
          },
          body: JSON.stringify({
            type: 'payment',
            data: { id: 'mp-pay-underpaid' },
          }),
        })
      );
      expect(underpaidRes.status).toBe(400);
      expect(mockState.workspaces[0].subscription_status).toBe('trialing');

      // 5. Activates workspace when MP API confirms valid approved payment
      const approvedRes = await postBillingWebhook(
        new NextRequest('http://localhost:3000/api/billing/webhook?data.id=mp-pay-999', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-signature': signMp('mp-pay-999', 'req-3', '1700000003'),
            'x-request-id': 'req-3',
          },
          body: JSON.stringify({
            type: 'payment',
            data: { id: 'mp-pay-999' },
          }),
        })
      );
      const approvedData = await approvedRes.json();

      expect(approvedRes.status).toBe(200);
      expect(approvedData.received).toBe(true);
      expect(approvedData.handled).toBe(true);
      expect(approvedData.workspaceId).toBe('ws-primary');
      expect(approvedData.workspace.plan).toBe('agency');
      expect(approvedData.workspace.subscriptionStatus).toBe('active');
      expect(approvedData.workspace.billingProvider).toBe('mercadopago');
      expect(approvedData.workspace.billingSubscriptionId).toBe('mp-pay-999');
      expect(approvedData.workspace.billingCycle).toBe('monthly');
      expect(Date.parse(approvedData.workspace.currentPeriodEnd)).toBeGreaterThan(Date.now());
      expect(approvedData.workspace.maxAccounts).toBe(SAAS_PLANS.agency.maxAccounts);
      expect(approvedData.workspace.maxLeads).toBe(SAAS_PLANS.agency.maxLeads);
      expect(approvedData.workspace.credits).toBe(SAAS_PLANS.agency.credits);

      // 6. Replayed webhook for same payment ID is deduplicated cleanly
      const duplicateRes = await postBillingWebhook(
        new NextRequest('http://localhost:3000/api/billing/webhook?data.id=mp-pay-999', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-signature': signMp('mp-pay-999', 'req-4', '1700000004'),
            'x-request-id': 'req-4',
          },
          body: JSON.stringify({
            type: 'payment',
            data: { id: 'mp-pay-999' },
          }),
        })
      );
      const duplicateData = await duplicateRes.json();
      expect(duplicateRes.status).toBe(200);
      expect(duplicateData.duplicate).toBe(true);
      expect(fetchSpy).toHaveBeenCalledTimes(4);
    });

    it('POST /api/billing/verify verifies payment directly with MercadoPago and enforces workspace ownership', async () => {
      process.env.MERCADOPAGO_ACCESS_TOKEN = 'APP_USR-test-mp';
      const { usdToArsRate } = await getUsdToArsRate();
      const validGrowthArs = Math.round(SAAS_PLANS.growth.monthlyPriceUsd * usdToArsRate);

      mockState.workspaces = [
        {
          id: 'ws-verify-1',
          name: 'Verify WS',
          client_name: 'Client',
          plan: 'starter',
          subscription_status: 'trialing',
          max_accounts: 2,
          max_leads: 150,
          credits: 100,
        },
      ];

      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'pay-other-ws',
              external_reference: 'ws-other:agency:monthly',
              status: 'approved',
              transaction_amount: validGrowthArs * 2,
              currency_id: 'ARS',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'pay-verify-ok',
              external_reference: 'ws-verify-1:growth:monthly',
              status: 'approved',
              transaction_amount: validGrowthArs,
              currency_id: 'ARS',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );

      // Mismatched external_reference workspace must be rejected with 403
      const mismatchRes = await postBillingVerify(
        new NextRequest('http://localhost:3000/api/billing/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            provider: 'mercadopago',
            paymentId: 'pay-other-ws',
            workspaceId: 'ws-verify-1',
          }),
        })
      );
      expect(mismatchRes.status).toBe(403);
      expect((await mismatchRes.json()).code).toBe('FORBIDDEN_PAYMENT_WORKSPACE');

      // Matching approved payment activates workspace
      const okRes = await postBillingVerify(
        new NextRequest('http://localhost:3000/api/billing/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            provider: 'mercadopago',
            paymentId: 'pay-verify-ok',
            workspaceId: 'ws-verify-1',
          }),
        })
      );
      const okData = await okRes.json();
      expect(okRes.status).toBe(200);
      expect(okData.verified).toBe(true);
      expect(okData.handled).toBe(true);
      expect(okData.workspace.plan).toBe('growth');
      expect(okData.workspace.subscriptionStatus).toBe('active');
    });

    it('fails closed when Lemon Squeezy webhook secret is missing, verifies HMAC when set, and activates workspace', async () => {
      mockState.workspaces = [
        {
          id: 'ws-primary',
          name: 'Espacio Principal',
          client_name: 'Vectra Systems',
          plan: 'starter',
          subscription_status: 'trialing',
          max_accounts: 3,
          max_leads: 1000,
          credits: 1000,
        },
      ];

      const lsBody = JSON.stringify({
        meta: {
          event_name: 'subscription_created',
          custom_data: {
            workspace_id: 'ws-primary',
            plan_id: 'growth',
            billing_cycle: 'annual',
          },
        },
        data: {
          id: 'ls-sub-555',
          attributes: {
            status: 'active',
          },
        },
      });

      const missingSecretRes = await postBillingWebhook(
        new NextRequest('http://localhost:3000/api/billing/webhook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: lsBody,
        })
      );
      expect(missingSecretRes.status).toBe(503);

      process.env.LEMONSQUEEZY_WEBHOOK_SECRET = 'ls-webhook-secret';

      const badSigReq = new NextRequest('http://localhost:3000/api/billing/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-signature': 'deadbeef',
        },
        body: lsBody,
      });
      const badSigRes = await postBillingWebhook(badSigReq);
      expect(badSigRes.status).toBe(401);

      const validSig = crypto
        .createHmac('sha256', 'ls-webhook-secret')
        .update(lsBody)
        .digest('hex');

      const validReq = new NextRequest('http://localhost:3000/api/billing/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-signature': validSig,
        },
        body: lsBody,
      });
      const validRes = await postBillingWebhook(validReq);
      const validData = await validRes.json();

      expect(validRes.status).toBe(200);
      expect(validData.received).toBe(true);
      expect(validData.handled).toBe(true);
      expect(validData.eventType).toBe('subscription_created');
      expect(validData.workspaceId).toBe('ws-primary');
      expect(validData.workspace.plan).toBe('growth');
      expect(validData.workspace.subscriptionStatus).toBe('active');
      expect(validData.workspace.billingProvider).toBe('lemonsqueezy');
      expect(validData.workspace.billingSubscriptionId).toBe('ls-sub-555');
      expect(validData.workspace.billingCycle).toBe('annual');
      expect(validData.workspace.maxAccounts).toBe(SAAS_PLANS.growth.maxAccounts);
      expect(validData.workspace.maxLeads).toBe(SAAS_PLANS.growth.maxLeads);
      expect(validData.workspace.credits).toBe(SAAS_PLANS.growth.credits);
    });

    it('fails closed without Stripe secret, validates signature, refills credits on invoice.paid, and syncs agency siblings', async () => {
      mockState.workspaces = [
        {
          id: 'ws-ag-main',
          name: 'Agencia Main',
          client_name: 'Agencia',
          agency_id: 'ag-sync-1',
          plan: 'growth',
          subscription_status: 'active',
          max_accounts: SAAS_PLANS.growth.maxAccounts,
          max_leads: SAAS_PLANS.growth.maxLeads,
          credits: 120,
        },
        {
          id: 'ws-ag-client',
          name: 'Agencia Client 2',
          client_name: 'Cliente',
          agency_id: 'ag-sync-1',
          plan: 'growth',
          subscription_status: 'active',
          max_accounts: SAAS_PLANS.growth.maxAccounts,
          max_leads: SAAS_PLANS.growth.maxLeads,
          credits: 50,
        },
      ];

      const stripeBody = JSON.stringify({
        id: 'evt_renew_1',
        type: 'invoice.paid',
        data: {
          object: {
            subscription: 'sub_renew_1',
            subscription_details: {
              metadata: {
                workspaceId: 'ws-ag-main',
                planId: 'growth',
                billingCycle: 'monthly',
              },
            },
          },
        },
      });

      const noSecretRes = await postBillingWebhook(
        new NextRequest('http://localhost:3000/api/billing/webhook', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: stripeBody,
        })
      );
      expect(noSecretRes.status).toBe(503);

      process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_stripe';
      const ts = String(Math.floor(Date.now() / 1000));
      const stripeSig = crypto
        .createHmac('sha256', 'whsec_test_stripe')
        .update(`${ts}.${stripeBody}`)
        .digest('hex');

      const renewalReq = new NextRequest('http://localhost:3000/api/billing/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': `t=${ts},v1=${stripeSig}`,
        },
        body: stripeBody,
      });

      const renewalRes = await postBillingWebhook(renewalReq);
      const renewalData = await renewalRes.json();
      expect(renewalRes.status).toBe(200);
      expect(renewalData.handled).toBe(true);
      expect(renewalData.workspace.credits).toBe(SAAS_PLANS.growth.credits);

      const syncedSibling = mockState.workspaces.find((w) => w.id === 'ws-ag-client');
      expect(syncedSibling?.credits).toBe(SAAS_PLANS.growth.credits);
    });
  });

  describe('/api/cron/dispatch and /api/cron/warmup handlers', () => {
    it('enforces CRON_SECRET and dispatches active campaigns only', async () => {
      process.env.CRON_SECRET = 'super-cron-secret';

      mockContainer.campaignRepo.getCampaigns.mockResolvedValue([
        {
          id: 'c-active-1',
          name: 'Active 1',
          status: 'active',
          steps: [],
          options: {
            marketReviewAck: {
              acknowledgedAt: '2026-12-01T00:00:00.000Z',
              countries: ['AR'],
              reviewStatusDate: '2026-12-01',
            },
          },
        },
        { id: 'c-draft-1', name: 'Draft 1', status: 'draft', steps: [] },
        {
          id: 'c-active-2',
          name: 'Active 2',
          status: 'active',
          steps: [],
          options: {
            marketReviewAck: {
              acknowledgedAt: '2026-12-01T00:00:00.000Z',
              countries: ['AR'],
              reviewStatusDate: '2026-12-01',
            },
          },
        },
      ]);
      mockContainer.leadRepo.getLeads.mockResolvedValue([]);
      mockContainer.dispatcher.dispatchStep
        .mockResolvedValueOnce({ sentCount: 4, processed: 5, outsideScheduleWindow: false, remainingPending: 10 })
        .mockResolvedValueOnce({ sentCount: 2, processed: 2, outsideScheduleWindow: false, remainingPending: 0 });

      const unauthReq = new NextRequest('http://localhost:3000/api/cron/dispatch');
      const unauthRes = await postCronDispatch(unauthReq);
      expect(unauthRes.status).toBe(401);

      const authReq = new NextRequest('http://localhost:3000/api/cron/dispatch', {
        headers: { Authorization: 'Bearer super-cron-secret' },
      });
      const authRes = await postCronDispatch(authReq);
      const data = await authRes.json();

      expect(authRes.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.campaignsProcessed).toBe(2);
      expect(data.totalSent).toBe(6);
      expect(mockContainer.dispatcher.dispatchStep).toHaveBeenCalledTimes(2);
      expect(mockContainer.dispatcher.dispatchStep).toHaveBeenCalledWith('c-active-1', expect.objectContaining({
        batchSize: 15,
        respectSchedule: true,
      }));

      // x-manual-trigger without CRON_SECRET credentials must be rejected with 401
      const manualReq = new NextRequest('http://localhost:3000/api/cron/dispatch', {
        method: 'POST',
        headers: { 'x-manual-trigger': 'true' },
      });
      const manualRes = await postCronDispatch(manualReq);
      expect(manualRes.status).toBe(401);

      // Authenticated POST succeeds
      const authPostReq = new NextRequest('http://localhost:3000/api/cron/dispatch', {
        method: 'POST',
        headers: { Authorization: 'Bearer super-cron-secret' },
      });
      mockContainer.dispatcher.dispatchStep
        .mockResolvedValueOnce({ sentCount: 1, processed: 1, outsideScheduleWindow: false, remainingPending: 0 })
        .mockResolvedValueOnce({ sentCount: 1, processed: 1, outsideScheduleWindow: false, remainingPending: 0 });
      const authPostRes = await postCronDispatch(authPostReq);
      expect(authPostRes.status).toBe(200);

      // Active campaign with unacknowledged pending leads is skipped instead of dispatched
      mockContainer.dispatcher.dispatchStep.mockClear();
      mockContainer.campaignRepo.getCampaigns.mockResolvedValue([
        { id: 'c-unacked', name: 'Unacked Active', status: 'active', steps: [] },
      ]);
      mockContainer.leadRepo.getLeads.mockResolvedValue([
        {
          id: 'l-pending',
          campaignId: 'c-unacked',
          email: 'lead@example.com',
          status: 'pending',
          currentStep: 1,
          processingContext: { countryCode: 'MX' },
        },
      ]);
      const skippedRes = await postCronDispatch(
        new NextRequest('http://localhost:3000/api/cron/dispatch', {
          headers: { Authorization: 'Bearer super-cron-secret' },
        })
      );
      const skippedData = await skippedRes.json();
      expect(skippedRes.status).toBe(200);
      expect(mockContainer.dispatcher.dispatchStep).not.toHaveBeenCalled();
      expect(skippedData.details[0].error).toContain('market review acknowledgement pending (MX)');
    });

    it('runs warmup round and resets daily counters when resetDaily=true', async () => {
      process.env.CRON_SECRET = 'super-cron-secret';

      mockContainer.accountRepo.getAccounts.mockResolvedValue([
        { id: 'acc-1', email: 'a@test.io', sentToday: 25, warmupToday: 12 },
        { id: 'acc-2', email: 'b@test.io', sentToday: 10, warmupToday: 5 },
      ]);
      mockContainer.accountRepo.saveAccounts.mockResolvedValue(undefined);
      mockContainer.warmupService.runWarmupRound.mockResolvedValue({
        processed: 2,
        emailsSent: 4,
      });

      const unauthReq = new NextRequest('http://localhost:3000/api/cron/warmup');
      const unauthRes = await postCronWarmup(unauthReq);
      expect(unauthRes.status).toBe(401);

      const req = new NextRequest('http://localhost:3000/api/cron/warmup?resetDaily=true', {
        method: 'POST',
        headers: { Authorization: 'Bearer super-cron-secret' },
      });
      const res = await postCronWarmup(req);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(data.success).toBe(true);
      expect(data.resetDaily).toBe(true);
      expect(data.warmupResult).toEqual({ processed: 2, emailsSent: 4 });
      expect(mockContainer.accountRepo.saveAccounts).toHaveBeenCalledWith([
        expect.objectContaining({ id: 'acc-1', sentToday: 0, warmupToday: 0 }),
        expect.objectContaining({ id: 'acc-2', sentToday: 0, warmupToday: 0 }),
      ]);
      expect(mockContainer.warmupService.runWarmupRound).toHaveBeenCalledTimes(1);
    });
  });

  it('rejects a callback without state and an unauthenticated mailbox connection', async () => {
    expect((await getAccountsOAuth(new NextRequest('http://localhost/api/accounts/oauth?provider=google'))).status).toBe(400);
    const req = new NextRequest('http://localhost/api/accounts/oauth', { method: 'POST', body: JSON.stringify({ provider: 'google' }) });
    expect((await postAccountsOAuth(req)).status).toBe(401);
    expect(mockContainer.accountRepo.saveAccount).not.toHaveBeenCalled();
  });

  describe('RBAC permissions (ROLE_PERMISSIONS, canAccessTab) & /api/team management', () => {
    it('enforces exact tab and capability access across super_admin, admin, campaign_manager, and viewer', () => {
      // 1. Super Admin (restricted solely to Backoffice SaaS agency & user management)
      expect(ROLE_PERMISSIONS.super_admin.canAccessBackoffice).toBe(true);
      expect(ROLE_PERMISSIONS.super_admin.canManageTeam).toBe(true);
      expect(ROLE_PERMISSIONS.super_admin.canManageBilling).toBe(true);
      expect(ROLE_PERMISSIONS.super_admin.canManageWorkspaces).toBe(true);
      expect(ROLE_PERMISSIONS.super_admin.isReadOnly).toBe(false);
      expect(canAccessTab('super_admin', 'backoffice')).toBe(true);
      expect(canAccessTab('super_admin', 'campaigns')).toBe(false);
      expect(canAccessTab('super_admin', 'team')).toBe(false);
      expect(canAccessTab('super_admin', 'billing')).toBe(false);

      // 2. Agency Admin
      expect(ROLE_PERMISSIONS.admin.canAccessBackoffice).toBe(false);
      expect(ROLE_PERMISSIONS.admin.canManageTeam).toBe(true);
      expect(ROLE_PERMISSIONS.admin.canManageBilling).toBe(true);
      expect(ROLE_PERMISSIONS.admin.canManageWorkspaces).toBe(true);
      expect(ROLE_PERMISSIONS.admin.isReadOnly).toBe(false);
      expect(canAccessTab('admin', 'backoffice')).toBe(false);
      expect(canAccessTab('admin', 'team')).toBe(true);
      expect(canAccessTab('admin', 'billing')).toBe(true);
      expect(canAccessTab('admin', 'campaigns')).toBe(true);

      // 3. Campaign Manager (SDR)
      expect(ROLE_PERMISSIONS.campaign_manager.canAccessBackoffice).toBe(false);
      expect(ROLE_PERMISSIONS.campaign_manager.canManageTeam).toBe(false);
      expect(ROLE_PERMISSIONS.campaign_manager.canManageBilling).toBe(false);
      expect(ROLE_PERMISSIONS.campaign_manager.canManageWorkspaces).toBe(false);
      expect(ROLE_PERMISSIONS.campaign_manager.isReadOnly).toBe(false);
      expect(canAccessTab('campaign_manager', 'campaigns')).toBe(true);
      expect(canAccessTab('campaign_manager', 'finder')).toBe(true);
      expect(canAccessTab('campaign_manager', 'accounts')).toBe(true);
      expect(canAccessTab('campaign_manager', 'unibox')).toBe(true);
      expect(canAccessTab('campaign_manager', 'billing')).toBe(false);
      expect(canAccessTab('campaign_manager', 'team')).toBe(false);
      expect(canAccessTab('campaign_manager', 'backoffice')).toBe(false);

      // 4. Viewer (Client Read-Only)
      expect(ROLE_PERMISSIONS.viewer.isReadOnly).toBe(true);
      expect(ROLE_PERMISSIONS.viewer.canManageTeam).toBe(false);
      expect(ROLE_PERMISSIONS.viewer.canManageBilling).toBe(false);
      expect(canAccessTab('viewer', 'campaigns')).toBe(true);
      expect(canAccessTab('viewer', 'unibox')).toBe(true);
      expect(canAccessTab('viewer', 'crm')).toBe(true);
      expect(canAccessTab('viewer', 'analytics')).toBe(true);
      expect(canAccessTab('viewer', 'finder')).toBe(false);
      expect(canAccessTab('viewer', 'accounts')).toBe(false);
      expect(canAccessTab('viewer', 'billing')).toBe(false);
      expect(canAccessTab('viewer', 'team')).toBe(false);
      expect(canAccessTab('viewer', 'backoffice')).toBe(false);

      expect(normalizeRole('unknown-role')).toBe('admin');
    });

    it('supports GET by workspaceId/agencyId/email, POST creation with accessCode, PUT role update, and DELETE protection on /api/team', async () => {
      // Seed only founder super_admin on initial empty GET
      const getAllReq = new NextRequest('http://localhost:3000/api/team');
      const getAllRes = await getTeam(getAllReq);
      const initialMembers = await getAllRes.json();

      expect(getAllRes.status).toBe(200);
      expect(Array.isArray(initialMembers)).toBe(true);
      expect(initialMembers).toHaveLength(1);
      expect(initialMembers[0].id).toBe('admin-default');
      expect(initialMembers[0].email).toBe('marcos@vectrasystems.com.ar');
      expect(initialMembers[0].roleId).toBe('super_admin');
      expect(mockState.upsertedUserProfiles).toHaveLength(1);

      // Lookup by email (case-insensitive)
      const byEmailReq = new NextRequest('http://localhost:3000/api/team?email=MARCOS@vectrasystems.com.ar');
      const byEmailRes = await getTeam(byEmailReq);
      const byEmailData = await byEmailRes.json();
      expect(byEmailRes.status).toBe(200);
      expect(byEmailData).toHaveLength(1);
      expect(byEmailData[0].roleId).toBe('super_admin');

      // POST creates campaign_manager in isolated agency & workspace with accessCode
      const createSdrReq = new NextRequest('http://localhost:3000/api/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-role': 'super_admin' },
        body: JSON.stringify({
          workspaceId: 'ws-agency-99',
          agencyId: 'ag-99',
          accessCode: 'Code-9911',
          fullName: 'Valeria Soto',
          email: 'valeria@agencia99.com',
          company: 'Agencia 99',
          roleId: 'campaign_manager',
        }),
      });
      const createSdrRes = await postTeam(createSdrReq);
      const sdrData = await createSdrRes.json();
      expect(createSdrRes.status).toBe(201);
      expect(sdrData.id).toMatch(/^usr-/);
      expect(sdrData.workspaceId).toBe('ws-agency-99');
      expect(sdrData.agencyId).toBe('ag-99');
      expect(sdrData.accessCode).toBe('Code-9911');
      expect(sdrData.roleId).toBe('campaign_manager');

      // POST creates viewer client
      const createViewerReq = new NextRequest('http://localhost:3000/api/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-role': 'super_admin' },
        body: JSON.stringify({
          workspaceId: 'ws-agency-99',
          fullName: 'Cliente Demo',
          email: 'cliente@empresa.io',
          roleId: 'viewer',
        }),
      });
      const createViewerRes = await postTeam(createViewerReq);
      expect(createViewerRes.status).toBe(201);

      // GET filtered by workspaceId returns only ws-agency-99 members
      const wsFilterReq = new NextRequest('http://localhost:3000/api/team?workspaceId=ws-agency-99');
      const wsFilterRes = await getTeam(wsFilterReq);
      const wsFilterData = await wsFilterRes.json();
      expect(wsFilterData).toHaveLength(2);

      // PUT updates Valeria's role to admin
      const putReq = new NextRequest('http://localhost:3000/api/team', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-user-role': 'super_admin' },
        body: JSON.stringify({
          id: sdrData.id,
          roleId: 'admin',
        }),
      });
      const putRes = await putTeam(putReq);
      const putData = await putRes.json();
      expect(putRes.status).toBe(200);
      expect(putData.roleId).toBe('admin');

      // DELETE refuses to delete admin-default
      const protectReq = new NextRequest('http://localhost:3000/api/team?id=admin-default', {
        method: 'DELETE',
        headers: { 'x-user-role': 'super_admin' },
      });
      const protectRes = await deleteTeam(protectReq);
      expect(protectRes.status).toBe(400);

      // DELETE removes created member cleanly
      const delReq = new NextRequest(`http://localhost:3000/api/team?id=${sdrData.id}`, {
        method: 'DELETE',
        headers: { 'x-user-role': 'super_admin' },
      });
      const delRes = await deleteTeam(delReq);
      const delData = await delRes.json();
      expect(delRes.status).toBe(200);
      expect(delData.success).toBe(true);
    });

    it('enforces operational seat quota across account workspaces while exempting client viewers (up to 2/workspace on Growth)', async () => {
      mockState.workspaces = [
        {
          id: 'ws-seats-starter',
          name: 'Starter Seats',
          client_name: 'Starter',
          agency_id: 'ag-seats-starter',
          plan: 'starter',
          subscription_status: 'active',
        },
        {
          id: 'ws-seats-starter-viewer',
          name: 'Starter Viewer Gate',
          client_name: 'Starter Viewer',
          agency_id: 'ag-seats-starter-viewer',
          plan: 'starter',
          subscription_status: 'active',
        },
        {
          id: 'ws-seats-growth-1',
          name: 'Growth Client 1',
          client_name: 'Growth 1',
          agency_id: 'ag-seats-growth',
          plan: 'growth',
          subscription_status: 'active',
        },
        {
          id: 'ws-seats-growth-2',
          name: 'Growth Client 2',
          client_name: 'Growth 2',
          agency_id: 'ag-seats-growth',
          plan: 'growth',
          subscription_status: 'active',
        },
      ];

      // Starter allows 1 operational seat
      const s1 = await postTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            workspaceId: 'ws-seats-starter',
            agencyId: 'ag-seats-starter',
            fullName: 'Owner Starter',
            email: 'owner@starter.io',
            roleId: 'admin',
          }),
        })
      );
      expect(s1.status).toBe(201);

      const s2Blocked = await postTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            workspaceId: 'ws-seats-starter',
            agencyId: 'ag-seats-starter',
            fullName: 'Second Member',
            email: 'second@starter.io',
            roleId: 'campaign_manager',
          }),
        })
      );
      const s2Data = await s2Blocked.json();
      expect(s2Blocked.status).toBe(403);
      expect(s2Data.code).toBe('QUOTA_EXCEEDED');
      expect(s2Data.resource).toBe('seats');

      // Active Starter blocks viewer role (clientPortal requires Growth+)
      const starterViewer = await postTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
          body: JSON.stringify({
            workspaceId: 'ws-seats-starter-viewer',
            agencyId: 'ag-seats-starter-viewer',
            fullName: 'Viewer Attempt',
            email: 'client@starter.io',
            roleId: 'viewer',
          }),
        })
      );
      const starterViewerData = await starterViewer.json();
      expect(starterViewer.status).toBe(403);
      expect(starterViewerData.code).toBe('FEATURE_NOT_IN_PLAN');
      expect(starterViewerData.requiredPlan).toBe('growth');

      // Growth allows 3 unique operational seats across sibling workspaces and blocks 4th
      for (const [idx, wsId] of [
        [1, 'ws-seats-growth-1'],
        [2, 'ws-seats-growth-1'],
        [3, 'ws-seats-growth-2'],
      ] as const) {
        const opRes = await postTeam(
          new NextRequest('http://localhost:3000/api/team', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin', 'x-agency-id': 'ag-seats-growth' },
            body: JSON.stringify({
              workspaceId: wsId,
              allowedWorkspaceIds: ['ws-seats-growth-1', 'ws-seats-growth-2'],
              agencyId: 'ag-seats-growth',
              fullName: `Operator ${idx}`,
              email: `op${idx}@growth.io`,
              roleId: idx === 1 ? 'admin' : 'campaign_manager',
            }),
          })
        );
        expect(opRes.status).toBe(201);
      }

      const fourthOpBlocked = await postTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin', 'x-agency-id': 'ag-seats-growth' },
          body: JSON.stringify({
            workspaceId: 'ws-seats-growth-2',
            agencyId: 'ag-seats-growth',
            fullName: 'Operator 4',
            email: 'op4@growth.io',
            roleId: 'campaign_manager',
          }),
        })
      );
      expect(fourthOpBlocked.status).toBe(403);
      expect((await fourthOpBlocked.json()).code).toBe('QUOTA_EXCEEDED');

      // Growth allows up to 2 viewers per workspace WITHOUT consuming operational seats
      let firstViewerId = '';
      for (const n of [1, 2]) {
        const vRes = await postTeam(
          new NextRequest('http://localhost:3000/api/team', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin', 'x-agency-id': 'ag-seats-growth' },
            body: JSON.stringify({
              workspaceId: 'ws-seats-growth-1',
              agencyId: 'ag-seats-growth',
              fullName: `Client 1 Viewer ${n}`,
              email: `viewer1-${n}@client.io`,
              roleId: 'viewer',
            }),
          })
        );
        expect(vRes.status).toBe(201);
        const vData = await vRes.json();
        expect(vData.roleId).toBe('viewer');
        if (n === 1) firstViewerId = vData.id;
      }

      // 3rd viewer on ws-seats-growth-1 is blocked (limit 2 per workspace)
      const thirdViewerBlocked = await postTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin', 'x-agency-id': 'ag-seats-growth' },
          body: JSON.stringify({
            workspaceId: 'ws-seats-growth-1',
            agencyId: 'ag-seats-growth',
            fullName: 'Client 1 Viewer 3',
            email: 'viewer1-3@client.io',
            roleId: 'viewer',
          }),
        })
      );
      expect(thirdViewerBlocked.status).toBe(403);
      expect((await thirdViewerBlocked.json()).limit).toBe(2);

      // Viewer on ws-seats-growth-2 still succeeds (per-workspace viewer cap)
      const ws2Viewer = await postTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin', 'x-agency-id': 'ag-seats-growth' },
          body: JSON.stringify({
            workspaceId: 'ws-seats-growth-2',
            agencyId: 'ag-seats-growth',
            fullName: 'Client 2 Viewer 1',
            email: 'viewer2-1@client.io',
            roleId: 'viewer',
          }),
        })
      );
      expect(ws2Viewer.status).toBe(201);

      // Promoting a viewer to campaign_manager is blocked when operational seats (3/3) are full
      const promoteBlocked = await putTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin', 'x-agency-id': 'ag-seats-growth' },
          body: JSON.stringify({
            id: firstViewerId,
            roleId: 'campaign_manager',
          }),
        })
      );
      expect(promoteBlocked.status).toBe(403);
      expect((await promoteBlocked.json()).code).toBe('QUOTA_EXCEEDED');
    });
  });
});
