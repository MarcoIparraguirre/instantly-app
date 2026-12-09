import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { IJsonStorageDriver } from '@/core/storage/JsonDriver';
import { CampaignRepository } from '@/core/storage/CampaignRepository';
import { LeadRepository } from '@/core/storage/LeadRepository';
import { DealRepository } from '@/core/storage/DealRepository';
import { WebhookRepository } from '@/core/storage/WebhookRepository';
import { AccountRepository } from '@/core/storage/AccountRepository';
import { ThreadRepository } from '@/core/storage/ThreadRepository';
import { BlocklistRepository } from '@/core/storage/BlocklistRepository';

class InMemoryJsonDriver implements IJsonStorageDriver {
  private store = new Map<string, unknown>();

  read<T>(filename: string, defaultValue: T): T {
    if (this.store.has(filename)) {
      return JSON.parse(JSON.stringify(this.store.get(filename))) as T;
    }
    return JSON.parse(JSON.stringify(defaultValue)) as T;
  }

  write<T>(filename: string, data: T): void {
    this.store.set(filename, JSON.parse(JSON.stringify(data)));
  }
}

const { mockState, mockSupabase, mockContainer } = vi.hoisted(() => {
  const state = {
    userProfiles: [] as Array<Record<string, unknown>>,
    userSessions: [] as Array<Record<string, unknown>>,
    workspaces: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  const fromMock = vi.fn((tableName: string) => {
    if (tableName === 'user_sessions') {
      return {
        select: vi.fn(() => {
          const allCopy = () => state.userSessions.map((r) => ({ ...r }));
          const eqFn = vi.fn((col: string, val: string) => ({
            maybeSingle: vi.fn(async () => {
              const found = state.userSessions.find((r) => String(r[col] ?? '') === val);
              return { data: found ? { ...found } : null, error: null };
            }),
          }));
          const promise = Promise.resolve({ data: allCopy(), error: null });
          return Object.assign(promise, {
            order: vi.fn(async () => ({ data: allCopy(), error: null })),
            eq: eqFn,
          });
        }),
        upsert: vi.fn(async (row: Record<string, unknown>) => {
          const copy = { ...row };
          const idx = state.userSessions.findIndex((r) => r.id === copy.id);
          if (idx >= 0) {
            state.userSessions[idx] = { ...state.userSessions[idx], ...copy };
          } else {
            state.userSessions.push(copy);
          }
          return { error: null };
        }),
        update: vi.fn((row: Record<string, unknown>) => ({
          eq: vi.fn(async (col: string, val: string) => {
            for (let i = 0; i < state.userSessions.length; i++) {
              if (String(state.userSessions[i][col] ?? '') === val) {
                state.userSessions[i] = { ...state.userSessions[i], ...row };
              }
            }
            return { error: null };
          }),
        })),
      };
    }

    if (tableName === 'user_profiles') {
      return {
        select: vi.fn(() => {
          const allCopy = () => state.userProfiles.map((r) => ({ ...r }));
          const promise = Promise.resolve({ data: allCopy(), error: null });
          return Object.assign(promise, {
            order: vi.fn(async () => ({ data: allCopy(), error: null })),
          });
        }),
        upsert: vi.fn(async (row: Record<string, unknown>) => {
          const copy = { ...row };
          const idx = state.userProfiles.findIndex((r) => r.id === copy.id);
          if (idx >= 0) {
            state.userProfiles[idx] = { ...state.userProfiles[idx], ...copy };
          } else {
            state.userProfiles.push(copy);
          }
          return { error: null };
        }),
        delete: vi.fn(() => ({
          eq: vi.fn(async (_col: string, val: string) => {
            state.userProfiles = state.userProfiles.filter((r) => r.id !== val);
            return { error: null };
          }),
        })),
      };
    }

    if (tableName === 'workspaces') {
      return {
        select: vi.fn(() => {
          const allCopy = () => state.workspaces.map((w) => ({ ...w }));
          const promise = Promise.resolve({ data: allCopy(), error: null });
          return Object.assign(promise, {
            order: vi.fn(async () => ({ data: allCopy(), error: null })),
          });
        }),
        upsert: vi.fn(async (row: Record<string, unknown>) => {
          const idx = state.workspaces.findIndex((w) => w.id === row.id);
          if (idx >= 0) state.workspaces[idx] = { ...state.workspaces[idx], ...row };
          else state.workspaces.push({ ...row });
          return { error: null };
        }),
      };
    }

    if (tableName === 'audit_logs') {
      return {
        select: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn(async () => ({
              data: state.auditLogs.map((l) => ({ ...l })),
              error: null,
            })),
          })),
        })),
        insert: vi.fn(async (row: Record<string, unknown>) => {
          state.auditLogs.push({ ...row });
          return { error: null };
        }),
      };
    }

    if (tableName === 'payment_gateways') {
      return {
        select: vi.fn(async () => ({ data: [], error: null })),
      };
    }

    return {};
  });

  const containerHolder = {
    campaignRepo: null as unknown as CampaignRepository,
    leadRepo: null as unknown as LeadRepository,
    dealRepo: null as unknown as DealRepository,
    webhookRepo: null as unknown as WebhookRepository,
    accountRepo: null as unknown as AccountRepository,
    threadRepo: null as unknown as ThreadRepository,
    blocklistRepo: null as unknown as BlocklistRepository,
  };

  return {
    mockState: state,
    mockSupabase: {
      supabaseUrl: 'https://mock-phase2.supabase.co',
      from: fromMock,
    },
    mockContainer: containerHolder,
  };
});

vi.mock('@/core/supabase/client', () => ({
  supabase: mockSupabase,
  getSupabaseClient: () => mockSupabase,
}));

vi.mock('@/core/container', () => ({
  container: mockContainer,
}));

import {
  SESSION_COOKIE_NAME,
  SESSION_IDLE_TIMEOUT_SECONDS,
  createSessionToken,
  hashAccessCode,
  verifySessionToken,
} from '@/core/security/session';
import {
  createServerSession,
  resetSessionStoreCachesForTests,
} from '@/core/security/sessionStore';
import { proxy } from '@/proxy';
import {
  DELETE as deleteSession,
  GET as getSession,
  POST as postSession,
} from '@/app/api/auth/session/route';
import {
  DELETE as deleteSessions,
  GET as getSessions,
} from '@/app/api/auth/sessions/route';
import {
  DELETE as deleteTeam,
  PUT as putTeam,
} from '@/app/api/team/route';
import { GET as getAdminGateways } from '@/app/api/admin/payment-gateways/route';
import { POST as postBillingCheckout } from '@/app/api/billing/checkout/route';
import {
  GET as getCampaigns,
  POST as postCampaign,
} from '@/app/api/campaigns/route';
import {
  DELETE as deleteCampaignById,
  GET as getCampaignById,
  PUT as putCampaignById,
} from '@/app/api/campaigns/[id]/route';
import {
  GET as getLeads,
  POST as postLeads,
} from '@/app/api/leads/route';
import { POST as postGdprErase } from '@/app/api/leads/gdpr-erase/route';
import {
  DELETE as deleteWebhook,
  GET as getWebhooks,
  POST as postWebhook,
} from '@/app/api/webhooks/route';
import {
  DELETE as deleteDeal,
  POST as postDeal,
} from '@/app/api/deals/route';
import {
  GET as getAuditLogs,
  POST as postAuditLogs,
} from '@/app/api/audit-logs/route';

describe('Fase 2 Security Hardening — Server-Side Session Revocation, Idle Timeout & Body IDOR Protection', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.userProfiles = [];
    mockState.userSessions = [];
    mockState.workspaces = [
      {
        id: 'ws-tenant-a',
        name: 'Tenant A',
        client_name: 'Tenant A',
        agency_id: 'ag-a',
        plan: 'agency',
        subscription_status: 'active',
        max_accounts: 999,
        max_leads: 50000,
        credits: 15000,
      },
      {
        id: 'ws-tenant-b',
        name: 'Tenant B',
        client_name: 'Tenant B',
        agency_id: 'ag-b',
        plan: 'agency',
        subscription_status: 'active',
        max_accounts: 999,
        max_leads: 50000,
        credits: 15000,
      },
    ];
    mockState.auditLogs = [];

    resetSessionStoreCachesForTests();
    const g = globalThis as unknown as Record<string, unknown>;
    g.__misenderTeamStore = undefined;
    g.__misenderWorkspacesStore = undefined;
    g.__misenderAuditLogsStore = undefined;
    g.__sendipidesPaymentGatewaysStore = undefined;
    g.__sendipidesGatewayConfigCache = undefined;

    process.env.SESSION_SECRET = 'phase2-test-session-secret-32-chars-ok';
    process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    delete process.env.VERCEL_ENV;
    delete process.env.ENFORCE_SESSION_AUTH;

    const driver = new InMemoryJsonDriver();
    mockContainer.campaignRepo = new CampaignRepository(driver);
    mockContainer.leadRepo = new LeadRepository(driver);
    mockContainer.dealRepo = new DealRepository(driver);
    mockContainer.webhookRepo = new WebhookRepository(driver);
    mockContainer.accountRepo = new AccountRepository(driver);
    mockContainer.threadRepo = new ThreadRepository(driver);
    mockContainer.blocklistRepo = new BlocklistRepository(driver);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  describe('Server-Side Revocation, Logout Everywhere & /api/auth/sessions', () => {
    it('immediately revokes a stolen session cookie upon DELETE /api/auth/session across all routes', async () => {
      mockState.userProfiles.push({
        id: 'admin-default',
        workspace_id: 'ws-founder',
        allowed_workspace_ids: ['ws-founder'],
        agency_id: 'ag-founder',
        full_name: 'Marco Founder',
        email: 'marcos@vectrasystems.com.ar',
        role_id: 'super_admin',
        access_code: hashAccessCode('FounderPass-2026!'),
      });

      const loginRes = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '203.0.113.50',
            'user-agent': 'Mozilla/5.0 Phase2Test',
          },
          body: JSON.stringify({
            email: 'marcos@vectrasystems.com.ar',
            password: 'FounderPass-2026!',
          }),
        })
      );
      expect(loginRes.status).toBe(200);
      const token = loginRes.cookies.get(SESSION_COOKIE_NAME)?.value || '';
      const decoded = verifySessionToken(token);
      expect(decoded?.sid).toBeTruthy();
      expect(mockState.userSessions).toHaveLength(1);

      // Before logout: GET /api/auth/session and /api/admin/payment-gateways succeed
      const beforeRes = await getAdminGateways(
        new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
        })
      );
      expect(beforeRes.status).toBe(200);

      // Logout revokes the session ID server-side
      const logoutRes = await deleteSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'DELETE',
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
        })
      );
      expect(logoutRes.status).toBe(200);

      // Replaying the stolen cookie is IMMEDIATELY rejected everywhere
      const afterSessionRes = await getSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
        })
      );
      const afterSessionJson = await afterSessionRes.json();
      expect(afterSessionJson.authenticated).toBe(false);
      expect(afterSessionJson.reason).toBe('revoked');

      const afterAdminRes = await getAdminGateways(
        new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
        })
      );
      expect(afterAdminRes.status).toBe(401);
      expect((await afterAdminRes.json()).code).toBe('SESSION_REVOKED');

      const afterBillingRes = await postBillingCheckout(
        new NextRequest('http://localhost:3000/api/billing/checkout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            cookie: `${SESSION_COOKIE_NAME}=${token}`,
          },
          body: JSON.stringify({ workspaceId: 'ws-tenant-a', planId: 'growth' }),
        })
      );
      expect(afterBillingRes.status).toBe(401);
      expect((await afterBillingRes.json()).code).toBe('SESSION_REVOKED');
    });

    it('lists active sessions, revokes other sessions (?scope=others), blocks cross-user revocation, and allows viewer self-revocation in proxy', async () => {
      mockState.userProfiles.push({
        id: 'usr-viewer-1',
        workspace_id: 'ws-tenant-a',
        allowed_workspace_ids: ['ws-tenant-a'],
        full_name: 'Viewer User',
        email: 'viewer-sessions@tenant-a.io',
        role_id: 'viewer',
        access_code: hashAccessCode('ViewerPass-1!'),
      });

      const login1 = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.71' },
          body: JSON.stringify({ email: 'viewer-sessions@tenant-a.io', password: 'ViewerPass-1!' }),
        })
      );
      const login2 = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.72' },
          body: JSON.stringify({ email: 'viewer-sessions@tenant-a.io', password: 'ViewerPass-1!' }),
        })
      );
      const token1 = login1.cookies.get(SESSION_COOKIE_NAME)?.value || '';
      const token2 = login2.cookies.get(SESSION_COOKIE_NAME)?.value || '';

      // Proxy permits viewer to call DELETE /api/auth/sessions (so viewers can revoke stolen devices)
      expect(
        proxy(
          new NextRequest('http://localhost:3000/api/auth/sessions?scope=others', {
            method: 'DELETE',
            headers: { cookie: `${SESSION_COOKIE_NAME}=${token2}` },
          })
        ).status
      ).toBe(200);

      // GET /api/auth/sessions lists both active sessions with masked IPs
      const listRes = await getSessions(
        new NextRequest('http://localhost:3000/api/auth/sessions', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token2}` },
        })
      );
      const listData = await listRes.json();
      expect(listRes.status).toBe(200);
      expect(listData.count).toBe(2);
      expect(listData.sessions.some((s: { isCurrent: boolean }) => s.isCurrent)).toBe(true);
      expect(listData.sessions[0].ipMasked).toMatch(/^203\.0\.113\.\*$/);

      // Revoke others from session 2 -> session 1 dies immediately, session 2 stays active
      const revokeOthersRes = await deleteSessions(
        new NextRequest('http://localhost:3000/api/auth/sessions?scope=others', {
          method: 'DELETE',
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token2}` },
        })
      );
      expect(revokeOthersRes.status).toBe(200);
      expect((await revokeOthersRes.json()).revokedCount).toBe(1);

      const check1 = await (
        await getSession(
          new NextRequest('http://localhost:3000/api/auth/session', {
            headers: { cookie: `${SESSION_COOKIE_NAME}=${token1}` },
          })
        )
      ).json();
      expect(check1.authenticated).toBe(false);

      const check2 = await (
        await getSession(
          new NextRequest('http://localhost:3000/api/auth/session', {
            headers: { cookie: `${SESSION_COOKIE_NAME}=${token2}` },
          })
        )
      ).json();
      expect(check2.authenticated).toBe(true);

      // Another non-super_admin cannot revoke viewer's session
      const attackerCookie = createSessionToken({
        userId: 'usr-other',
        email: 'other@tenant-b.io',
        role: 'admin',
        workspaceId: 'ws-tenant-b',
        allowedWorkspaceIds: ['ws-tenant-b'],
      });
      const sid2 = verifySessionToken(token2)?.sid || '';
      const crossRevoke = await deleteSessions(
        new NextRequest(`http://localhost:3000/api/auth/sessions?id=${sid2}`, {
          method: 'DELETE',
          headers: { cookie: `${SESSION_COOKIE_NAME}=${attackerCookie}` },
        })
      );
      expect(crossRevoke.status).toBe(403);
    });

    it('auto-revokes a team member sessions immediately when role/accessCode/workspaces change or member is deleted', async () => {
      mockState.userProfiles.push({
        id: 'usr-sdr-revoke',
        workspace_id: 'ws-tenant-a',
        allowed_workspace_ids: ['ws-tenant-a'],
        agency_id: 'ag-a',
        full_name: 'SDR Revocable',
        email: 'sdr-revoke@tenant-a.io',
        role_id: 'campaign_manager',
        access_code: hashAccessCode('SdrPass-2026!'),
      });

      const sdrLogin = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.80' },
          body: JSON.stringify({ email: 'sdr-revoke@tenant-a.io', password: 'SdrPass-2026!' }),
        })
      );
      const sdrToken = sdrLogin.cookies.get(SESSION_COOKIE_NAME)?.value || '';
      expect(sdrLogin.status).toBe(200);

      // Admin downgrades SDR to viewer via PUT /api/team -> existing SDR session must be revoked immediately!
      const putRes = await putTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'x-user-role': 'super_admin' },
          body: JSON.stringify({ id: 'usr-sdr-revoke', roleId: 'viewer' }),
        })
      );
      expect(putRes.status).toBe(200);

      const postDowngradeCamp = await postCampaign(
        new NextRequest('http://localhost:3000/api/campaigns', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            cookie: `${SESSION_COOKIE_NAME}=${sdrToken}`,
          },
          body: JSON.stringify({ name: 'Stale Role Write', workspaceId: 'ws-tenant-a' }),
        })
      );
      expect(postDowngradeCamp.status).toBe(401);
      expect((await postDowngradeCamp.json()).code).toBe('SESSION_REVOKED');

      // Login again, then DELETE /api/team -> session immediately dies again
      const sdrLogin2 = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.81' },
          body: JSON.stringify({ email: 'sdr-revoke@tenant-a.io', password: 'SdrPass-2026!' }),
        })
      );
      const sdrToken2 = sdrLogin2.cookies.get(SESSION_COOKIE_NAME)?.value || '';

      const delMember = await deleteTeam(
        new NextRequest('http://localhost:3000/api/team?id=usr-sdr-revoke', {
          method: 'DELETE',
          headers: { 'x-user-role': 'super_admin' },
        })
      );
      expect(delMember.status).toBe(200);

      const postDeleteCheck = await (
        await getSession(
          new NextRequest('http://localhost:3000/api/auth/session', {
            headers: { cookie: `${SESSION_COOKIE_NAME}=${sdrToken2}` },
          })
        )
      ).json();
      expect(postDeleteCheck.authenticated).toBe(false);
    });

    it('enforces 24h sliding idle timeout and refreshes cookie lastSeenAt after 15m while keeping original absolute exp', async () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const originalExp = nowSec + 3600 * 24 * 5;

      // 1. Cryptographic idle timeout (> 24h since lastSeenAt) rejected immediately
      const idleToken = createSessionToken({
        sid: 'sid-idle-expired',
        userId: 'usr-idle',
        email: 'idle@tenant-a.io',
        role: 'admin',
        workspaceId: 'ws-tenant-a',
        allowedWorkspaceIds: ['ws-tenant-a'],
        iat: nowSec - SESSION_IDLE_TIMEOUT_SECONDS - 100,
        lastSeenAt: nowSec - SESSION_IDLE_TIMEOUT_SECONDS - 60,
        exp: originalExp,
      });
      expect(verifySessionToken(idleToken)).toBeNull();

      // 2. Active session older than 15m triggers sliding refresh keeping original exp
      const sidActive = 'sid-sliding-refresh';
      await createServerSession({
        id: sidActive,
        userId: 'usr-active',
        email: 'active@tenant-a.io',
        role: 'admin',
        workspaceId: 'ws-tenant-a',
        expiresAt: new Date(originalExp * 1000).toISOString(),
      });
      const twentyMinsAgoIso = new Date(Date.now() - 20 * 60 * 1000).toISOString();
      mockState.userSessions[0].last_seen_at = twentyMinsAgoIso;
      resetSessionStoreCachesForTests();

      const activeToken = createSessionToken({
        sid: sidActive,
        userId: 'usr-active',
        email: 'active@tenant-a.io',
        role: 'admin',
        workspaceId: 'ws-tenant-a',
        allowedWorkspaceIds: ['ws-tenant-a'],
        iat: nowSec - 1200,
        lastSeenAt: nowSec - 1200,
        exp: originalExp,
      });

      const refreshRes = await getSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${activeToken}` },
        })
      );
      expect(refreshRes.status).toBe(200);
      const refreshedCookie = refreshRes.cookies.get(SESSION_COOKIE_NAME)?.value;
      expect(refreshedCookie).toBeTruthy();
      const refreshedPayload = verifySessionToken(refreshedCookie);
      expect(refreshedPayload?.sid).toBe(sidActive);
      expect(refreshedPayload?.exp).toBe(originalExp);
      expect((refreshedPayload?.lastSeenAt || 0)).toBeGreaterThanOrEqual(nowSec - 2);
    });
  });

  describe('Operational Routes Body-workspaceId & Resource-ID IDOR Prevention', () => {
    function makeTenantACookie(): string {
      const token = createSessionToken({
        userId: 'usr-admin-a',
        email: 'admin@tenant-a.io',
        role: 'admin',
        agencyId: 'ag-a',
        workspaceId: 'ws-tenant-a',
        allowedWorkspaceIds: ['ws-tenant-a'],
      });
      return `${SESSION_COOKIE_NAME}=${token}`;
    }

    it('blocks body workspaceId spoofing and unscoped tenant leakage on /api/campaigns, /api/campaigns/[id], /api/leads, and /api/leads/gdpr-erase', async () => {
      const cookieA = makeTenantACookie();

      // Seed Tenant B campaign & lead
      await mockContainer.campaignRepo.saveCampaign({
        id: 'camp-b-secret',
        workspaceId: 'ws-tenant-b',
        name: 'Tenant B Confidential',
        status: 'draft',
        steps: [],
        schedule: {
          timing: { from: '09:00', to: '17:00' },
          days: [1, 2, 3, 4, 5],
          timezone: 'UTC',
          dailyLimit: 50,
          strategy: 'office-hours',
        },
        senderAccountIds: [],
        openTracking: true,
        clickTracking: true,
        stats: { sent: 0, opened: 0, replied: 0, bounced: 0, opportunities: 0 },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await mockContainer.leadRepo.addLeads([
        {
          id: 'lead-b-vip',
          workspaceId: 'ws-tenant-b',
          campaignId: 'camp-b-secret',
          email: 'ceo@victim-b.io',
          firstName: 'CEO',
          lastName: 'Victim',
          companyName: 'Victim Corp',
          status: 'pending',
          currentStep: 1,
          customVariables: {},
        },
      ]);

      // 1. GET /api/campaigns without ?workspaceId= MUST NOT leak Tenant B's campaign
      const listCamps = await (
        await getCampaigns(
          new NextRequest('http://localhost:3000/api/campaigns', {
            headers: { cookie: cookieA },
          })
        )
      ).json();
      expect(listCamps).toHaveLength(0);

      // 2. POST /api/campaigns with body.workspaceId = ws-tenant-b -> 403
      const createSpoofCamp = await postCampaign(
        new NextRequest('http://localhost:3000/api/campaigns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', cookie: cookieA },
          body: JSON.stringify({ name: 'Injected', workspaceId: 'ws-tenant-b' }),
        })
      );
      expect(createSpoofCamp.status).toBe(403);

      // 3. GET / PUT / DELETE /api/campaigns/camp-b-secret by ID -> 403
      expect(
        (
          await getCampaignById(
            new NextRequest('http://localhost:3000/api/campaigns/camp-b-secret', {
              headers: { cookie: cookieA },
            }),
            { params: Promise.resolve({ id: 'camp-b-secret' }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await putCampaignById(
            new NextRequest('http://localhost:3000/api/campaigns/camp-b-secret', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json', cookie: cookieA },
              body: JSON.stringify({ name: 'Defaced' }),
            }),
            { params: Promise.resolve({ id: 'camp-b-secret' }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await deleteCampaignById(
            new NextRequest('http://localhost:3000/api/campaigns/camp-b-secret', {
              method: 'DELETE',
              headers: { cookie: cookieA },
            }),
            { params: Promise.resolve({ id: 'camp-b-secret' }) }
          )
        ).status
      ).toBe(403);

      // 4. GET /api/leads without ?workspaceId= MUST NOT leak Tenant B's lead
      const listLeads = await (
        await getLeads(
          new NextRequest('http://localhost:3000/api/leads', {
            headers: { cookie: cookieA },
          })
        )
      ).json();
      expect(listLeads).toHaveLength(0);

      // 5. POST /api/leads batch with one item targeting ws-tenant-b -> 403
      const batchSpoof = await postLeads(
        new NextRequest('http://localhost:3000/api/leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', cookie: cookieA },
          body: JSON.stringify([
            { email: 'ok@tenant-a.io', workspaceId: 'ws-tenant-a' },
            { email: 'evil@tenant-b.io', workspaceId: 'ws-tenant-b' },
          ]),
        })
      );
      expect(batchSpoof.status).toBe(403);

      // 6. POST /api/leads/gdpr-erase targeting ws-tenant-b or lead-b-vip -> 403
      expect(
        (
          await postGdprErase(
            new NextRequest('http://localhost:3000/api/leads/gdpr-erase', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', cookie: cookieA },
              body: JSON.stringify({ email: 'ceo@victim-b.io', workspaceId: 'ws-tenant-b' }),
            })
          )
        ).status
      ).toBe(403);
      expect(
        (
          await postGdprErase(
            new NextRequest('http://localhost:3000/api/leads/gdpr-erase', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', cookie: cookieA },
              body: JSON.stringify({ leadId: 'lead-b-vip' }),
            })
          )
        ).status
      ).toBe(403);
    });

    it('blocks cross-tenant leakage & IDOR on /api/webhooks, /api/deals, and /api/audit-logs', async () => {
      const cookieA = makeTenantACookie();

      // Seed Tenant B webhook, deal, and audit log
      await mockContainer.webhookRepo.saveWebhook({
        id: 'wh-tenant-b',
        workspaceId: 'ws-tenant-b',
        url: 'https://hooks.tenant-b.example/events',
        eventTypes: ['lead.replied'],
        isActive: true,
        createdAt: new Date().toISOString(),
      });
      await mockContainer.dealRepo.saveDeal({
        id: 'deal-tenant-b',
        workspaceId: 'ws-tenant-b',
        leadId: 'lead-b',
        contactName: 'Secret Contact',
        contactEmail: 'secret@tenant-b.io',
        companyName: 'Tenant B',
        title: 'Big Enterprise Deal',
        value: 50000,
        stage: 'positive',
        daysInactive: 0,
        createdAt: new Date().toISOString(),
      });
      mockState.auditLogs.push({
        id: 'audit-b-1',
        workspace_id: 'ws-tenant-b',
        actor_email: 'admin@tenant-b.io',
        action: 'auth.login',
        created_at: new Date().toISOString(),
      });

      // Webhooks: GET scopes to ws-tenant-a; POST with body ws-tenant-b -> 403; DELETE wh-tenant-b -> 403
      const whList = await (
        await getWebhooks(
          new NextRequest('http://localhost:3000/api/webhooks', {
            headers: { cookie: cookieA },
          })
        )
      ).json();
      expect(whList).toHaveLength(0);

      expect(
        (
          await postWebhook(
            new NextRequest('http://localhost:3000/api/webhooks', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', cookie: cookieA },
              body: JSON.stringify({
                workspaceId: 'ws-tenant-b',
                url: 'https://attacker.example/hook',
              }),
            })
          )
        ).status
      ).toBe(403);

      expect(
        (
          await deleteWebhook(
            new NextRequest('http://localhost:3000/api/webhooks?id=wh-tenant-b', {
              method: 'DELETE',
              headers: { cookie: cookieA },
            })
          )
        ).status
      ).toBe(403);

      // Deals: POST to ws-tenant-b -> 403; DELETE deal-tenant-b -> 403
      expect(
        (
          await postDeal(
            new NextRequest('http://localhost:3000/api/deals', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', cookie: cookieA },
              body: JSON.stringify({
                workspaceId: 'ws-tenant-b',
                contactName: 'Fake',
                contactEmail: 'fake@b.io',
              }),
            })
          )
        ).status
      ).toBe(403);

      expect(
        (
          await deleteDeal(
            new NextRequest('http://localhost:3000/api/deals?id=deal-tenant-b', {
              method: 'DELETE',
              headers: { cookie: cookieA },
            })
          )
        ).status
      ).toBe(403);

      // Audit logs: GET never leaks ws-tenant-b; POST pins actorEmail from session & blocks ws-tenant-b
      const auditGet = await (
        await getAuditLogs(
          new NextRequest('http://localhost:3000/api/audit-logs', {
            headers: { cookie: cookieA },
          })
        )
      ).json();
      expect(auditGet.logs).toHaveLength(0);

      expect(
        (
          await postAuditLogs(
            new NextRequest('http://localhost:3000/api/audit-logs', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', cookie: cookieA },
              body: JSON.stringify({
                workspaceId: 'ws-tenant-b',
                action: 'forged.event',
              }),
            })
          )
        ).status
      ).toBe(403);

      const auditOwnPost = await postAuditLogs(
        new NextRequest('http://localhost:3000/api/audit-logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', cookie: cookieA },
          body: JSON.stringify({
            workspaceId: 'ws-tenant-a',
            actorEmail: 'spoofed-superadmin@vectrasystems.com.ar',
            action: 'campaign.viewed',
          }),
        })
      );
      expect(auditOwnPost.status).toBe(201);
      const auditEntry = (await auditOwnPost.json()).entry;
      expect(auditEntry.actorEmail).toBe('admin@tenant-a.io');
    });
  });
});
