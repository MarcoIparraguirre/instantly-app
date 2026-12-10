import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockState, mockSupabase } = vi.hoisted(() => {
  const state = {
    userProfiles: [] as Array<Record<string, unknown>>,
    workspaces: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  const fromMock = vi.fn((tableName: string) => {
    if (tableName === 'user_profiles') {
      return {
        select: vi.fn(() => {
          const allCopy = () => state.userProfiles.map((r) => ({ ...r }));
          const eqFn = vi.fn((col: string, val: string) => ({
            order: () => ({ order: async () => ({ data: allCopy().filter(r => r[col] === val), error: null }) }),
            maybeSingle: vi.fn(async () => {
              const found = state.userProfiles.find(
                (r) => String(r[col] ?? '').toLowerCase() === String(val).toLowerCase()
              );
              return { data: found ? { ...found } : null, error: null };
            }),
          }));
          const promise = Promise.resolve({ data: allCopy(), error: null });
          return Object.assign(promise, {
            order: vi.fn(async () => ({ data: allCopy(), error: null })),
            eq: eqFn,
          });
        }),
        upsert: vi.fn((row: Record<string, unknown>) => {
          const copy = { ...row };
          const idx = state.userProfiles.findIndex((r) => r.id === copy.id);
          if (idx >= 0) {
            state.userProfiles[idx] = { ...state.userProfiles[idx], ...copy };
          } else {
            state.userProfiles.push(copy);
          }
          const result = Promise.resolve({ error: null });
          return Object.assign(result, {
            select: vi.fn(() => ({
              single: vi.fn(async () => ({ data: copy, error: null })),
            })),
          });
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
          if (idx >= 0) {
            state.workspaces[idx] = { ...state.workspaces[idx], ...row };
          } else {
            state.workspaces.push({ ...row });
          }
          return { error: null };
        }),
        delete: vi.fn(() => ({
          eq: vi.fn(async (_col: string, val: string) => {
            state.workspaces = state.workspaces.filter((w) => w.id !== val);
            return { error: null };
          }),
        })),
      };
    }

    if (tableName === 'audit_logs') {
      return {
        insert: vi.fn(async (row: Record<string, unknown>) => {
          state.auditLogs.push({ ...row });
          return { error: null };
        }),
      };
    }

    return {};
  });

  const authMock = {
    getUser: vi.fn<
      (jwt: string) => Promise<{
        data: { user: Record<string, unknown> | null };
        error: { message: string } | null;
      }>
    >(async () => ({
      data: { user: null },
      error: { message: 'Unmocked JWT' },
    })),
  };

  return {
    mockState: state,
    mockSupabase: {
      supabaseUrl: 'https://mock-security.supabase.co',
      from: fromMock,
      auth: authMock,
    },
  };
});

vi.mock('@/core/supabase/client', () => ({
  supabase: mockSupabase,
  getSupabaseClient: () => mockSupabase,
}));

import {
  SESSION_COOKIE_NAME,
  createSessionToken,
  hashAccessCode,
  isSessionAuthEnforced,
  verifyAccessCodeAsync,
  verifySessionToken,
} from '@/core/security/session';
import { proxy } from '@/proxy';
import {
  DELETE as deleteSession,
  GET as getSession,
  POST as postSession,
} from '@/app/api/auth/session/route';
import {
  DELETE as deleteTeam,
  GET as getTeam,
  POST as postTeam,
  PUT as putTeam,
} from '@/app/api/team/route';
import {
  DELETE as deleteWorkspace,
  GET as getWorkspaces,
  POST as postWorkspace,
  PUT as putWorkspace,
} from '@/app/api/workspaces/route';
import {
  GET as getUserProfile,
  PUT as putUserProfile,
} from '@/app/api/user-profile/route';

describe('Fase 1 Security Hardening — Sessions, RBAC, CSRF & Multi-Tenant Isolation', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.userProfiles = [];
    mockState.workspaces = [];
    mockState.auditLogs = [];

    const g = globalThis as unknown as Record<string, unknown>;
    g.__misenderTeamStore = undefined;
    g.__misenderWorkspacesStore = undefined;
    g.__misenderAuditLogsStore = undefined;

    process.env.SESSION_SECRET = 'sec-hardening-test-secret-32-bytes-ok';
    delete process.env.ENCRYPTION_KEY;
    delete process.env.VERCEL_ENV;
    delete process.env.ENFORCE_SESSION_AUTH;
    delete process.env.MISENDER_API_KEY;
    delete process.env.APP_API_KEY;
    delete process.env.FOUNDER_ACCESS_CODE;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  function cookieFor(payload: {
    userId: string;
    email: string;
    role: 'super_admin' | 'admin' | 'campaign_manager' | 'viewer';
    workspaceId: string;
    allowedWorkspaceIds: string[];
    agencyId?: string;
  }): string {
    const token = createSessionToken(payload);
    return `${SESSION_COOKIE_NAME}=${token}`;
  }

  describe('Core Session Hardening (src/core/security/session.ts)', () => {
    it('verifies scrypt hashes asynchronously without blocking and rejects invalid secrets', async () => {
      const hashed = hashAccessCode('AsyncSecret-2026!');
      expect(await verifyAccessCodeAsync('AsyncSecret-2026!', hashed)).toBe(true);
      expect(await verifyAccessCodeAsync('WrongSecret!', hashed)).toBe(false);
      expect(await verifyAccessCodeAsync('AsyncSecret-2026!', 'scrypt:v1:zz:yy')).toBe(false);
    });

    it('fails closed in production when SESSION_SECRET and ENCRYPTION_KEY are missing', () => {
      const devToken = createSessionToken({
        userId: 'u-dev',
        email: 'dev@agency.io',
        role: 'admin',
        workspaceId: 'ws-dev',
        allowedWorkspaceIds: ['ws-dev'],
      });
      expect(verifySessionToken(devToken)).not.toBeNull();

      process.env.VERCEL_ENV = 'production';
      delete process.env.SESSION_SECRET;
      delete process.env.ENCRYPTION_KEY;

      expect(isSessionAuthEnforced()).toBe(true);
      expect(() =>
        createSessionToken({
          userId: 'u-prod',
          email: 'prod@agency.io',
          role: 'admin',
          workspaceId: 'ws-prod',
          allowedWorkspaceIds: ['ws-prod'],
        })
      ).toThrow(/SESSION_SECRET/i);
      expect(verifySessionToken(devToken)).toBeNull();
    });

    it('preserves empty workspaceId and empty allowedWorkspaceIds without falling back to ws-founder', () => {
      const token = createSessionToken({
        userId: 'u-new',
        email: 'new@agency.io',
        role: 'admin',
        workspaceId: '',
        allowedWorkspaceIds: [],
      });
      const decoded = verifySessionToken(token);
      expect(decoded).not.toBeNull();
      expect(decoded?.workspaceId).toBe('');
      expect(decoded?.allowedWorkspaceIds).toEqual([]);
    });
  });

  describe('Proxy Hardening (src/proxy.ts)', () => {
    it('removes legacy misender_auth_token cookie bypass completely', async () => {
      process.env.MISENDER_API_KEY = 'strict-api-key-99';

      const bypassAttempt = (await proxy(
        new NextRequest('http://localhost:3000/api/leads', {
          headers: { cookie: 'misender_auth_token=anything-forged' },
        })
      ));
      expect(bypassAttempt.status).toBe(401);
    });

    it('auto-enforces session authentication when VERCEL_ENV=production without ENFORCE_SESSION_AUTH', async () => {
      process.env.VERCEL_ENV = 'production';

      const unauth = (await proxy(new NextRequest('http://localhost:3000/api/campaigns')));
      expect(unauth.status).toBe(401);
    });

    it('enforces viewer read-only on ALL mutating API methods while permitting GET', async () => {
      const viewerCookie = cookieFor({
        userId: 'usr-viewer',
        email: 'viewer@client.io',
        role: 'viewer',
        workspaceId: 'ws-client-1',
        allowedWorkspaceIds: ['ws-client-1'],
      });

      const getRes = (await proxy(
        new NextRequest('http://localhost:3000/api/campaigns?workspaceId=ws-client-1', {
          method: 'GET',
          headers: { cookie: viewerCookie },
        })
      ));
      expect(getRes.status).toBe(200);

      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        const res = (await proxy(
          new NextRequest('http://localhost:3000/api/campaigns?workspaceId=ws-client-1', {
            method,
            headers: { cookie: viewerCookie },
          })
        ));
        expect(res.status).toBe(403);
      }
    });

    it('blocks non-super_admin from /api/admin/* and blocks campaign_manager from team, workspace, and billing mutations', async () => {
      const adminCookie = cookieFor({
        userId: 'usr-admin',
        email: 'admin@agency.io',
        role: 'admin',
        workspaceId: 'ws-a',
        allowedWorkspaceIds: ['ws-a'],
      });
      const cmCookie = cookieFor({
        userId: 'usr-cm',
        email: 'cm@agency.io',
        role: 'campaign_manager',
        workspaceId: 'ws-a',
        allowedWorkspaceIds: ['ws-a'],
      });

      expect(
        (await proxy(
          new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
            headers: { cookie: adminCookie },
          })
        )).status
      ).toBe(403);

      expect(
        (await proxy(
          new NextRequest('http://localhost:3000/api/team', {
            method: 'POST',
            headers: { cookie: cmCookie },
          })
        )).status
      ).toBe(403);

      expect(
        (await proxy(
          new NextRequest('http://localhost:3000/api/workspaces?id=ws-a', {
            method: 'DELETE',
            headers: { cookie: cmCookie },
          })
        )).status
      ).toBe(403);

      expect(
        (await proxy(
          new NextRequest('http://localhost:3000/api/billing/checkout', {
            method: 'POST',
            headers: { cookie: cmCookie },
          })
        )).status
      ).toBe(403);

      // Admin cannot delete another tenant's workspace via ?id=
      expect(
        (await proxy(
          new NextRequest('http://localhost:3000/api/workspaces?id=ws-victim', {
            method: 'DELETE',
            headers: { cookie: adminCookie },
          })
        )).status
      ).toBe(403);
    });

    it('rejects cross-origin mutations with 403 FORBIDDEN_ORIGIN while allowing same-origin requests', async () => {
      const adminCookie = cookieFor({
        userId: 'usr-admin',
        email: 'admin@agency.io',
        role: 'admin',
        workspaceId: 'ws-a',
        allowedWorkspaceIds: ['ws-a'],
      });

      const evilRes = (await proxy(
        new NextRequest('http://localhost:3000/api/campaigns?workspaceId=ws-a', {
          method: 'POST',
          headers: {
            cookie: adminCookie,
            origin: 'https://attacker.example',
          },
        })
      ));
      expect(evilRes.status).toBe(403);

      const okRes = (await proxy(
        new NextRequest('http://localhost:3000/api/campaigns?workspaceId=ws-a', {
          method: 'POST',
          headers: {
            cookie: adminCookie,
            origin: 'http://localhost:3000',
          },
        })
      ));
      expect(okRes.status).toBe(200);
    });
  });

  describe('/api/auth/session Hardening (no-store, prod fail-closed, rate limiting, no ws-primary leak)', () => {
    it('sets Cache-Control: no-store on GET, POST, and DELETE and rejects production without signing secret', async () => {
      const getRes = await getSession(new NextRequest('http://localhost:3000/api/auth/session'));
      expect(getRes.headers.get('cache-control')).toContain('no-store');

      const delRes = await deleteSession(
        new NextRequest('http://localhost:3000/api/auth/session', { method: 'DELETE' })
      );
      expect(delRes.headers.get('cache-control')).toContain('no-store');

      process.env.VERCEL_ENV = 'production';
      delete process.env.SESSION_SECRET;
      delete process.env.ENCRYPTION_KEY;

      const prodRes = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'test@x.io', password: 'abc' }),
        })
      );
      expect(prodRes.status).toBe(503);
      expect((await prodRes.json()).code).toBe('SESSION_SECRET_REQUIRED');
    });

    it('never accepts hardcoded Vectra2026! fallback in production when FOUNDER_ACCESS_CODE is unset', async () => {
      process.env.VERCEL_ENV = 'production';
      process.env.SESSION_SECRET = 'prod-signing-secret-32-chars-minimum';
      delete process.env.FOUNDER_ACCESS_CODE;

      const res = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '198.51.100.11',
          },
          body: JSON.stringify({
            email: 'marcos@vectrasystems.com.ar',
            password: 'Vectra2026!',
          }),
        })
      );
      expect(res.status).toBe(401);
    });

    it('never assigns ws-primary or trusts user_metadata.agencyId on Supabase JWT login', async () => {
      mockSupabase.auth.getUser.mockResolvedValueOnce({
        data: {
          user: {
            id: 'sb-fresh-user-1',
            email: 'fresh@newtenant.io',
            user_metadata: {
              full_name: 'Fresh User',
              agencyId: 'ag-victim-spoofed',
            },
          },
        },
        error: null,
      });

      const res = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '198.51.100.22',
          },
          body: JSON.stringify({ supabaseAccessToken: 'fresh-jwt-1' }),
        })
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toContain('no-store');
      const data = await res.json();
      expect(data.session.workspaceId).toBe('');
      expect(data.session.allowedWorkspaceIds).toEqual([]);
      expect(data.session.agencyId).toBeUndefined();

      // Once user owns a workspace, re-syncing picks up ONLY their owned workspace
      mockState.workspaces.push({
        id: 'ws-fresh-owned',
        name: 'Fresh WS',
        client_name: 'Fresh',
        owner_id: 'sb-fresh-user-1',
        owner_email: 'fresh@newtenant.io',
        agency_id: 'ag-fresh-real',
      });
      mockSupabase.auth.getUser.mockResolvedValueOnce({
        data: {
          user: {
            id: 'sb-fresh-user-1',
            email: 'fresh@newtenant.io',
            user_metadata: { agencyId: 'ag-victim-spoofed' },
          },
        },
        error: null,
      });

      const res2 = await postSession(
        new NextRequest('http://localhost:3000/api/auth/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '198.51.100.22',
          },
          body: JSON.stringify({ supabaseAccessToken: 'fresh-jwt-2' }),
        })
      );
      const data2 = await res2.json();
      expect(res2.status).toBe(200);
      expect(data2.session.workspaceId).toBe('ws-fresh-owned');
      expect(data2.session.allowedWorkspaceIds).toEqual(['ws-fresh-owned']);
      expect(data2.session.agencyId).toBe('ag-fresh-real');
    });

    it('rate-limits brute-force login attempts with 429 RATE_LIMITED and Retry-After', async () => {
      let lastStatus = 0;
      let retryAfter: string | null = null;

      for (let i = 0; i < 12; i++) {
        const res = await postSession(
          new NextRequest('http://localhost:3000/api/auth/session', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-forwarded-for': '198.51.100.99',
            },
            body: JSON.stringify({
              email: 'bruteforce-target@agency.io',
              password: `wrong-${i}`,
            }),
          })
        );
        lastStatus = res.status;
        retryAfter = res.headers.get('retry-after');
      }

      expect(lastStatus).toBe(429);
      expect(Number(retryAfter)).toBeGreaterThan(0);
    });
  });

  describe('Privilege Escalation & Cross-Tenant IDOR Prevention (/api/team, /api/workspaces, /api/user-profile)', () => {
    beforeEach(() => {
      mockState.workspaces = [
        {
          id: 'ws-agency-a',
          name: 'Agency A',
          client_name: 'Client A',
          agency_id: 'ag-a',
          owner_id: 'usr-admin-a',
          owner_email: 'admin@agency-a.io',
          plan: 'agency',
          subscription_status: 'active',
        },
        {
          id: 'ws-agency-b',
          name: 'Agency B',
          client_name: 'Client B',
          agency_id: 'ag-b',
          owner_id: 'usr-admin-b',
          owner_email: 'admin@agency-b.io',
          plan: 'agency',
          subscription_status: 'active',
        },
      ];
      mockState.userProfiles = [
        {
          id: 'admin-default',
          workspace_id: 'ws-founder',
          allowed_workspace_ids: ['ws-founder'],
          agency_id: 'ag-founder',
          full_name: 'Marco Founder',
          email: 'marcos@vectrasystems.com.ar',
          role_id: 'super_admin',
          access_code: hashAccessCode('FounderRealSecret!'),
        },
        {
          id: 'usr-admin-a',
          workspace_id: 'ws-agency-a',
          allowed_workspace_ids: ['ws-agency-a'],
          agency_id: 'ag-a',
          full_name: 'Admin A',
          email: 'admin@agency-a.io',
          role_id: 'admin',
        },
        {
          id: 'usr-member-b',
          workspace_id: 'ws-agency-b',
          allowed_workspace_ids: ['ws-agency-b'],
          agency_id: 'ag-b',
          full_name: 'Member B',
          email: 'member@agency-b.io',
          role_id: 'campaign_manager',
        },
      ];
    });

    it('blocks unauthenticated, viewer, campaign_manager, privilege escalation, and cross-tenant mutations on /api/team', async () => {
      const adminACookie = cookieFor({
        userId: 'usr-admin-a',
        email: 'admin@agency-a.io',
        role: 'admin',
        agencyId: 'ag-a',
        workspaceId: 'ws-agency-a',
        allowedWorkspaceIds: ['ws-agency-a'],
      });
      const viewerCookie = cookieFor({
        userId: 'usr-viewer-a',
        email: 'viewer@agency-a.io',
        role: 'viewer',
        workspaceId: 'ws-agency-a',
        allowedWorkspaceIds: ['ws-agency-a'],
      });

      // Unauthenticated PUT -> 401
      const unauthPut = await putTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: 'admin-default', accessCode: 'Hacked!' }),
        })
      );
      expect(unauthPut.status).toBe(401);

      // Viewer POST -> 403
      const viewerPost = await postTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', cookie: viewerCookie },
          body: JSON.stringify({
            workspaceId: 'ws-agency-a',
            fullName: 'Rogue',
            email: 'rogue@agency-a.io',
            roleId: 'admin',
          }),
        })
      );
      expect(viewerPost.status).toBe(403);

      // Agency A Admin cannot hijack admin-default password -> 403 FORBIDDEN_ROLE_ESCALATION
      const hijackFounder = await putTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', cookie: adminACookie },
          body: JSON.stringify({ id: 'admin-default', accessCode: 'Pwned123!' }),
        })
      );
      expect(hijackFounder.status).toBe(403);
      expect((await hijackFounder.json()).code).toBe('FORBIDDEN_ROLE_ESCALATION');

      // Agency A Admin cannot promote self to super_admin -> 403 FORBIDDEN_ROLE_ESCALATION
      const selfPromote = await putTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', cookie: adminACookie },
          body: JSON.stringify({ id: 'usr-admin-a', roleId: 'super_admin' }),
        })
      );
      expect(selfPromote.status).toBe(403);
      expect((await selfPromote.json()).code).toBe('FORBIDDEN_ROLE_ESCALATION');

      // Agency A Admin cannot modify or delete Agency B member -> 403
      const crossPut = await putTeam(
        new NextRequest('http://localhost:3000/api/team', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', cookie: adminACookie },
          body: JSON.stringify({ id: 'usr-member-b', fullName: 'Cross Tenant Hack' }),
        })
      );
      expect(crossPut.status).toBe(403);

      const crossDel = await deleteTeam(
        new NextRequest('http://localhost:3000/api/team?id=usr-member-b', {
          method: 'DELETE',
          headers: { cookie: adminACookie },
        })
      );
      expect(crossDel.status).toBe(403);

      // Agency A Admin GET /api/team returns ONLY Agency A members (never Agency B or admin-default)
      const scopedGet = await getTeam(
        new NextRequest('http://localhost:3000/api/team', {
          headers: { cookie: adminACookie },
        })
      );
      expect(scopedGet.status).toBe(200);
      const scopedList = (await scopedGet.json()) as Array<{ id: string }>;
      expect(scopedList.map((m) => m.id)).toEqual(['usr-admin-a']);
    });

    it('isolates /api/workspaces GET, PUT, and DELETE strictly by tenant ownership', async () => {
      const adminACookie = cookieFor({
        userId: 'usr-admin-a',
        email: 'admin@agency-a.io',
        role: 'admin',
        agencyId: 'ag-a',
        workspaceId: 'ws-agency-a',
        allowedWorkspaceIds: ['ws-agency-a'],
      });
      const cmACookie = cookieFor({
        userId: 'usr-cm-a',
        email: 'cm@agency-a.io',
        role: 'campaign_manager',
        workspaceId: 'ws-agency-a',
        allowedWorkspaceIds: ['ws-agency-a'],
      });

      // GET /api/workspaces returns ONLY ws-agency-a for Agency A Admin
      const listRes = await getWorkspaces(
        new NextRequest('http://localhost:3000/api/workspaces', {
          headers: { cookie: adminACookie },
        })
      );
      const listData = (await listRes.json()) as Array<{ id: string }>;
      expect(listRes.status).toBe(200);
      expect(listData.map((w) => w.id)).toEqual(['ws-agency-a']);

      // campaign_manager cannot POST or DELETE workspaces
      expect(
        (
          await postWorkspace(
            new NextRequest('http://localhost:3000/api/workspaces', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', cookie: cmACookie },
              body: JSON.stringify({ name: 'Unauthorized WS' }),
            })
          )
        ).status
      ).toBe(403);

      // Unauthenticated DELETE -> 401
      expect(
        (
          await deleteWorkspace(
            new NextRequest('http://localhost:3000/api/workspaces?id=ws-agency-b', {
              method: 'DELETE',
            })
          )
        ).status
      ).toBe(401);

      // Agency A Admin cannot rename or delete Agency B workspace -> 403
      expect(
        (
          await putWorkspace(
            new NextRequest('http://localhost:3000/api/workspaces', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json', cookie: adminACookie },
              body: JSON.stringify({ id: 'ws-agency-b', name: 'Hijacked B' }),
            })
          )
        ).status
      ).toBe(403);

      expect(
        (
          await deleteWorkspace(
            new NextRequest('http://localhost:3000/api/workspaces?id=ws-agency-b', {
              method: 'DELETE',
              headers: { cookie: adminACookie },
            })
          )
        ).status
      ).toBe(403);

      // Only a super admin can delete a workspace, including one owned by the agency
      expect(
        (
          await deleteWorkspace(
            new NextRequest('http://localhost:3000/api/workspaces?id=ws-agency-a', {
              method: 'DELETE',
              headers: { cookie: adminACookie },
            })
          )
        ).status
      ).toBe(403);
    });

    it('protects /api/user-profile against unauthenticated access, admin-default hijacking, and role escalation', async () => {
      const adminACookie = cookieFor({
        userId: 'usr-admin-a',
        email: 'admin@agency-a.io',
        role: 'admin',
        agencyId: 'ag-a',
        workspaceId: 'ws-agency-a',
        allowedWorkspaceIds: ['ws-agency-a'],
      });
      const viewerCookie = cookieFor({
        userId: 'usr-viewer-a',
        email: 'viewer@agency-a.io',
        role: 'viewer',
        workspaceId: 'ws-agency-a',
        allowedWorkspaceIds: ['ws-agency-a'],
      });

      // Unauthenticated GET & PUT -> 401
      expect((await getUserProfile(new NextRequest('http://localhost:3000/api/user-profile'))).status).toBe(401);
      expect(
        (
          await putUserProfile(
            new NextRequest('http://localhost:3000/api/user-profile', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fullName: 'Hacker', roleId: 'super_admin' }),
            })
          )
        ).status
      ).toBe(401);

      // Viewer PUT -> 403
      expect(
        (
          await putUserProfile(
            new NextRequest('http://localhost:3000/api/user-profile', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json', cookie: viewerCookie },
              body: JSON.stringify({ fullName: 'Viewer Edit' }),
            })
          )
        ).status
      ).toBe(403);

      // Admin A GET returns Admin A profile, NEVER admin-default
      const ownGet = await getUserProfile(
        new NextRequest('http://localhost:3000/api/user-profile', {
          headers: { cookie: adminACookie },
        })
      );
      const ownData = await ownGet.json();
      expect(ownGet.status).toBe(200);
      expect(ownData.id).toBe('usr-admin-a');
      expect(ownData.email).toBe('admin@agency-a.io');

      // Admin A cannot promote self to super_admin or touch admin-default
      const escalateRes = await putUserProfile(
        new NextRequest('http://localhost:3000/api/user-profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', cookie: adminACookie },
          body: JSON.stringify({ fullName: 'Admin A', roleId: 'super_admin' }),
        })
      );
      expect(escalateRes.status).toBe(403);
      expect((await escalateRes.json()).code).toBe('FORBIDDEN_ROLE_ESCALATION');

      // Admin A CAN safely update own name/company without altering admin-default
      const selfUpdate = await putUserProfile(
        new NextRequest('http://localhost:3000/api/user-profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', cookie: adminACookie },
          body: JSON.stringify({ fullName: 'Admin A Updated', company: 'Agency A LLC' }),
        })
      );
      const selfData = await selfUpdate.json();
      expect(selfUpdate.status).toBe(200);
      expect(selfData.id).toBe('usr-admin-a');
      expect(selfData.fullName).toBe('Admin A Updated');
      expect(selfData.roleId).toBe('admin');

      const founderRow = mockState.userProfiles.find((r) => r.id === 'admin-default');
      expect(founderRow?.email).toBe('marcos@vectrasystems.com.ar');
    });
  });
});
