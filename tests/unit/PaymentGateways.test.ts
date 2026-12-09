import crypto from 'crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockState, mockSupabase } = vi.hoisted(() => {
  const state = {
    gateways: [] as Array<Record<string, unknown>>,
    workspaces: [] as Array<Record<string, unknown>>,
    auditLogs: [] as Array<Record<string, unknown>>,
    simulateMissingTable: false,
  };

  const fromMock = vi.fn((tableName: string) => {
    if (tableName === 'user_sessions') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: {
      id: 'fixture-session', user_id: 'admin-default', email: 'marcos@vectrasystems.com.ar', role: 'super_admin',
      workspace_id: 'ws-founder', last_seen_at: new Date().toISOString(), expires_at: new Date(Date.now()+60000).toISOString(),
    }, error: null }) }) }) };
    if (tableName === 'payment_gateways') {
      return {
        select: vi.fn(async () => {
          if (state.simulateMissingTable) {
            return {
              data: null,
              error: {
                code: 'PGRST205',
                message: "Could not find the table 'misender.payment_gateways' in the schema cache",
              },
            };
          }
          return {
            data: state.gateways.map((g) => JSON.parse(JSON.stringify(g))),
            error: null,
          };
        }),
        upsert: vi.fn(async (row: Record<string, unknown>) => {
          if (state.simulateMissingTable) {
            return {
              error: {
                code: 'PGRST205',
                message: "Could not find the table 'misender.payment_gateways' in the schema cache",
              },
            };
          }
          const copy = JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
          const idx = state.gateways.findIndex((g) => g.provider === copy.provider);
          if (idx >= 0) {
            state.gateways[idx] = { ...state.gateways[idx], ...copy };
          } else {
            state.gateways.push(copy);
          }
          return { error: null };
        }),
        update: vi.fn((row: Record<string, unknown>) => ({
          eq: vi.fn(async (_col: string, val: string) => {
            const idx = state.gateways.findIndex((g) => g.provider === val);
            if (idx >= 0) {
              state.gateways[idx] = { ...state.gateways[idx], ...row };
            }
            return { error: null };
          }),
        })),
        delete: vi.fn(() => ({
          eq: vi.fn(async (_col: string, val: string) => {
            state.gateways = state.gateways.filter((g) => g.provider !== val);
            return { error: null };
          }),
        })),
      };
    }

    if (tableName === 'workspaces') {
      return {
        select: vi.fn(async () => ({
          data: state.workspaces.map((w) => ({ ...w })),
          error: null,
        })),
        update: vi.fn((row: Record<string, unknown>) => ({
          eq: vi.fn(async (_col: string, val: string) => {
            const idx = state.workspaces.findIndex((w) => w.id === val);
            if (idx >= 0) {
              state.workspaces[idx] = { ...state.workspaces[idx], ...row };
            }
            return { error: null };
          }),
        })),
        upsert: vi.fn(async (row: Record<string, unknown>) => {
          const idx = state.workspaces.findIndex((w) => w.id === row.id);
          if (idx >= 0) {
            state.workspaces[idx] = { ...state.workspaces[idx], ...row };
          } else {
            state.workspaces.push({ ...row });
          }
          return { error: null };
        }),
      };
    }

    if (tableName === 'audit_logs') {
      return {
        insert: vi.fn(async (row: Record<string, unknown>) => {
          state.auditLogs.push(JSON.parse(JSON.stringify(row)));
          return { error: null };
        }),
      };
    }

    return {};
  });

  return {
    mockState: state,
    mockSupabase: {
      supabaseUrl: 'https://mock-project.supabase.co',
      from: fromMock,
    },
  };
});

vi.mock('@/core/supabase/client', () => ({
  supabase: mockSupabase,
  getSupabaseClient: () => mockSupabase,
}));

import {
  DELETE as deleteAdminGateway,
  GET as getAdminGateways,
  PUT as putAdminGateway,
} from '@/app/api/admin/payment-gateways/route';
import { POST as postTestAdminGateway } from '@/app/api/admin/payment-gateways/test/route';
import {
  GET as getBillingCheckout,
  POST as postBillingCheckout,
} from '@/app/api/billing/checkout/route';
import { POST as postBillingWebhook } from '@/app/api/billing/webhook/route';
import { createSessionToken, SESSION_COOKIE_NAME } from '@/core/security/session';
import { applyExchangeSpread } from '@/core/billing/exchangeRate';
import { SAAS_PLANS } from '@/types';

describe('Super Admin Payment Gateways (Encrypted-at-Rest & Fail-Closed)', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    mockState.gateways = [];
    mockState.workspaces = [];
    mockState.auditLogs = [];
    mockState.simulateMissingTable = false;

    const g = globalThis as unknown as Record<string, unknown>;
    g.__sendipidesPaymentGatewaysStore = undefined;
    g.__sendipidesGatewayConfigCache = undefined;
    g.__sendipidesProcessedBillingEvents = undefined;
    g.__sendipidesUsdArsRateCache = undefined;
    g.__misenderWorkspacesStore = undefined;
    g.__misenderAuditLogsStore = undefined;

    process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.SESSION_SECRET = 'test-session-secret-for-payment-gateways-32b';
    delete process.env.VERCEL_ENV;
    delete process.env.MERCADOPAGO_ACCESS_TOKEN;
    delete process.env.MERCADOPAGO_WEBHOOK_SECRET;
    delete process.env.MERCADOPAGO_ENABLE_RECURRING;
    delete process.env.MERCADOPAGO_USE_SANDBOX_URL;
    delete process.env.MP_USD_TO_ARS_RATE;
    delete process.env.LEMONSQUEEZY_API_KEY;
    delete process.env.LEMONSQUEEZY_STORE_ID;
    delete process.env.LEMONSQUEEZY_WEBHOOK_SECRET;
    delete process.env.LEMONSQUEEZY_VARIANT_STARTER;
    delete process.env.LEMONSQUEEZY_VARIANT_GROWTH;
    delete process.env.LEMONSQUEEZY_VARIANT_AGENCY;
    delete process.env.LEMONSQUEEZY_VARIANT_ID;
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.BILLING_WEBHOOK_SECRET;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  function makeSuperAdminCookie(): string {
    return createSessionToken({
      sid: 'fixture-session',
      userId: 'admin-default',
      email: 'marcos@vectrasystems.com.ar',
      role: 'super_admin',
      workspaceId: 'ws-founder',
      allowedWorkspaceIds: ['ws-founder'],
    });
  }

  it('enforces strict fail-closed super_admin auth across GET, PUT, DELETE, and POST /test', async () => {
    // 1. Unauthenticated -> 401
    expect((await getAdminGateways(new NextRequest('http://localhost:3000/api/admin/payment-gateways'))).status).toBe(401);
    expect(
      (
        await putAdminGateway(
          new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider: 'mercadopago', enabled: false, mode: 'test' }),
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await deleteAdminGateway(
          new NextRequest('http://localhost:3000/api/admin/payment-gateways?provider=mercadopago', {
            method: 'DELETE',
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await postTestAdminGateway(
          new NextRequest('http://localhost:3000/api/admin/payment-gateways/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider: 'mercadopago' }),
          })
        )
      ).status
    ).toBe(401);

    // 2. Non-super_admin roles -> 403
    for (const role of ['admin', 'campaign_manager', 'viewer'] as const) {
      const token = createSessionToken({
        userId: `usr-${role}`,
        email: `${role}@agency.io`,
        role,
        workspaceId: 'ws-1',
        allowedWorkspaceIds: ['ws-1'],
      });
      const res = await getAdminGateways(
        new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
        })
      );
      expect(res.status).toBe(403);
      expect((await res.json()).code).toBe('FORBIDDEN_SUPER_ADMIN');
    }

    // 3. Valid signed super_admin session cookie -> 200 with no-store header
    const okRes = await getAdminGateways(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${makeSuperAdminCookie()}` },
      })
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('cache-control')).toContain('no-store');
    const data = await okRes.json();
    expect(data.storageStatus).toBe('supabase');
    expect(data.encryptionKeyReady).toBe(true);
    expect(data.gateways).toHaveLength(3);
  });

  it('encrypts secrets with AES-256-GCM (enc:v1:), never leaks plaintext in responses or audit logs, preserves on partial updates, and clears on demand', async () => {
    const rawAccessToken = 'APP_USR-1122334455667788-120816-a1b2c3d4e5f60718293a4b5c6d7e9f12-987654321';
    const rawWebhookSecret = 'mp-super-secret-hmac-signing-key-9876';
    const cookie = makeSuperAdminCookie();

    const saveRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          enabled: true,
          mode: 'test',
          secrets: {
            accessToken: rawAccessToken,
            webhookSecret: rawWebhookSecret,
          },
          settings: {
            fallbackUsdToArsRate: 1700,
            enableRecurring: false,
            useSandboxUrl: false,
          },
        }),
      })
    );

    const saveText = await saveRes.text();
    expect(saveRes.status).toBe(200);
    expect(saveText).not.toContain(rawAccessToken);
    expect(saveText).not.toContain(rawWebhookSecret);

    const saveJson = JSON.parse(saveText);
    expect(saveJson.gateway.enabled).toBe(true);
    expect(saveJson.gateway.isReady).toBe(true);
    expect(saveJson.gateway.secrets.test.accessToken).toEqual({
      configured: true,
      hint: '••••••••4321',
      source: 'database',
    });
    expect(saveJson.gateway.secrets.test.webhookSecret).toEqual({
      configured: true,
      hint: '••••••••9876',
      source: 'database',
    });
    expect(saveJson.gateway.secrets.live.accessToken.configured).toBe(false);

    // Verify stored row in Supabase mock is AES-256-GCM encrypted
    const storedRow = mockState.gateways.find((g) => g.provider === 'mercadopago') as {
      credentials_encrypted: { test: Record<string, string> };
    };
    expect(storedRow.credentials_encrypted.test.accessToken).toMatch(/^enc:v1:[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/);
    expect(storedRow.credentials_encrypted.test.accessToken).not.toContain(rawAccessToken);
    expect(storedRow.credentials_encrypted.test.webhookSecret).toMatch(/^enc:v1:/);

    // Verify audit log recorded update with zero raw secret leakage
    const auditSerialized = JSON.stringify(mockState.auditLogs);
    expect(auditSerialized).toContain('admin.payment_gateway.updated');
    expect(auditSerialized).not.toContain(rawAccessToken);
    expect(auditSerialized).not.toContain(rawWebhookSecret);

    // Partial update with masked placeholder & new rate preserves original encrypted secrets
    const partialRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          enabled: true,
          mode: 'test',
          secrets: {
            accessToken: '••••••••4321',
            webhookSecret: '',
          },
          settings: { fallbackUsdToArsRate: 1750 },
        }),
      })
    );
    expect(partialRes.status).toBe(200);
    const partialJson = await partialRes.json();
    expect(partialJson.updatedSecretFields).toEqual([]);
    expect(partialJson.gateway.secrets.test.accessToken.hint).toBe('••••••••4321');
    expect(partialJson.gateway.secrets.test.webhookSecret.hint).toBe('••••••••9876');
    expect(partialJson.gateway.settings.fallbackUsdToArsRate).toBe(1750);

    // Explicit clearSecrets removes only webhookSecret
    const clearRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          enabled: true,
          mode: 'test',
          clearSecrets: ['webhookSecret'],
        }),
      })
    );
    expect(clearRes.status).toBe(200);
    const clearJson = await clearRes.json();
    expect(clearJson.clearedSecretFields).toEqual(['webhookSecret']);
    expect(clearJson.gateway.secrets.test.webhookSecret.configured).toBe(false);
    expect(clearJson.gateway.secrets.test.accessToken.configured).toBe(true);
  });

  it('enforces validation guardrails (MP Public Key UUID, Stripe mode mismatch, incomplete config, production ENCRYPTION_KEY)', async () => {
    const cookie = makeSuperAdminCookie();

    // 1. MercadoPago Public Key UUID rejected
    const pkRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          enabled: true,
          mode: 'test',
          secrets: { accessToken: 'APP_USR-76402515-d588-41b7-bd39-ad4a0c5b1234' },
        }),
      })
    );
    expect(pkRes.status).toBe(400);
    expect((await pkRes.json()).code).toBe('INVALID_CREDENTIAL_FORMAT');

    // 2. Stripe sk_live_ rejected inside mode=test
    const mismatchRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'stripe',
          enabled: true,
          mode: 'test',
          secrets: { secretKey: 'sk_live_51realkeydonotputintest' },
        }),
      })
    );
    expect(mismatchRes.status).toBe(400);
    expect((await mismatchRes.json()).code).toBe('MODE_KEY_MISMATCH');

    // 3. Cannot enable gateway when active mode has no required credentials
    const incompleteRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          enabled: true,
          mode: 'live',
        }),
      })
    );
    expect(incompleteRes.status).toBe(400);
    expect((await incompleteRes.json()).code).toBe('INCOMPLETE_GATEWAY_CONFIG');

    // 4. Production requires non-default ENCRYPTION_KEY
    process.env.VERCEL_ENV = 'production';
    delete process.env.ENCRYPTION_KEY;
    const noEncKeyRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'stripe',
          enabled: false,
          mode: 'live',
          secrets: { secretKey: 'sk_live_51prodtestkey' },
        }),
      })
    );
    expect(noEncKeyRes.status).toBe(503);
    expect((await noEncKeyRes.json()).code).toBe('ENCRYPTION_KEY_REQUIRED');
  });

  it('powers /api/billing/checkout and /api/billing/webhook directly from encrypted DB config with zero billing env vars and overrides .env when disabled', async () => {
    const cookie = makeSuperAdminCookie();
    const dbMpToken = 'APP_USR-9988776655443322-120816-deadbeefdeadbeefdeadbeefdeadbeef-123456';
    const dbMpWebhookSecret = 'db-mp-hmac-secret-2026';

    mockState.workspaces = [
      {
        id: 'ws-ui-mp',
        name: 'UI Configured WS',
        client_name: 'Client',
        plan: 'starter',
        subscription_status: 'trialing',
        max_accounts: 2,
        max_leads: 150,
        credits: 100,
      },
    ];

    // Save MercadoPago via Admin API (no billing env vars set)
    const putRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          enabled: true,
          mode: 'test',
          secrets: {
            accessToken: dbMpToken,
            webhookSecret: dbMpWebhookSecret,
          },
          settings: {
            fallbackUsdToArsRate: 1500,
          },
        }),
      })
    );
    expect(putRes.status).toBe(200);

    // GET /api/billing/checkout sees configured DB gateway immediately
    const getRes = await getBillingCheckout(
      new NextRequest('http://localhost:3000/api/billing/checkout')
    );
    const getData = await getRes.json();
    expect(getData.mercadopagoConfigured).toBe(true);
    expect(getData.mercadopagoMode).toBe('test');
    expect(getData.mercadopagoWebhookConfigured).toBe(true);
    expect(getData.usdToArsRate).toBe(applyExchangeSpread(1500));

    // POST /api/billing/checkout sends Authorization Bearer with decrypted DB token
    const expectedArs = Math.round(SAAS_PLANS.growth.monthlyPriceUsd * applyExchangeSpread(1500));
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'pref-db-1',
            init_point: 'https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-db-1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'pay-db-777',
            external_reference: 'ws-ui-mp:growth:monthly',
            status: 'approved',
            transaction_amount: expectedArs,
            currency_id: 'ARS',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const checkoutRes = await postBillingCheckout(
      new NextRequest('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
        body: JSON.stringify({
          workspaceId: 'ws-ui-mp',
          planId: 'growth',
          billingCycle: 'monthly',
          provider: 'mercadopago',
        }),
      })
    );
    expect(checkoutRes.status).toBe(200);
    const authHeader = (fetchSpy.mock.calls[0][1]?.headers as Record<string, string>)?.Authorization;
    expect(authHeader).toBe(`Bearer ${dbMpToken}`);

    // Disabling gateway in UI overrides even an old .env token for NEW checkouts
    process.env.MERCADOPAGO_ACCESS_TOKEN = 'APP_USR-stale-env-token';
    const disableRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          enabled: false,
          mode: 'test',
        }),
      })
    );
    expect(disableRes.status).toBe(200);

    const blockedCheckoutRes = await postBillingCheckout(
      new NextRequest('http://localhost:3000/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-user-role': 'admin' },
        body: JSON.stringify({
          workspaceId: 'ws-ui-mp',
          planId: 'growth',
          billingCycle: 'monthly',
          provider: 'mercadopago',
        }),
      })
    );
    expect(blockedCheckoutRes.status).toBe(503);
    expect((await blockedCheckoutRes.json()).code).toBe('BILLING_PROVIDER_UNCONFIGURED');

    // In-flight webhook still verifies HMAC with DB secret & fetches payment with DB token even after switch off
    const ts = '1700000100';
    const reqId = 'req-db-1';
    const manifest = `id:pay-db-777;request-id:${reqId};ts:${ts};`;
    const v1 = crypto.createHmac('sha256', dbMpWebhookSecret).update(manifest).digest('hex');

    const whRes = await postBillingWebhook(
      new NextRequest('http://localhost:3000/api/billing/webhook?data.id=pay-db-777', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-signature': `ts=${ts},v1=${v1}`,
          'x-request-id': reqId,
        },
        body: JSON.stringify({ type: 'payment', data: { id: 'pay-db-777' } }),
      })
    );
    expect(whRes.status).toBe(200);
    const whData = await whRes.json();
    expect(whData.handled).toBe(true);
    expect(whData.workspace.plan).toBe('growth');
    expect(whData.workspace.subscriptionStatus).toBe('active');
    expect((fetchSpy.mock.calls[1][1]?.headers as Record<string, string>)?.Authorization).toBe(
      `Bearer ${dbMpToken}`
    );
  });

  it('tests live connectivity for MercadoPago, Lemon Squeezy, and Stripe without echoing secrets', async () => {
    const cookie = makeSuperAdminCookie();
    const mpToken = 'APP_USR-1234567890123456-010101-abcdefabcdefabcdefabcdefabcdefab-99999';

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 202020,
            nickname: 'TESTUSER_SENDIPIDES',
            site_id: 'MLA',
            tags: ['test_user'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { id: '4455', attributes: { name: 'Sendípides Global', test_mode: true } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Invalid API Key' } }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const mpTestRes = await postTestAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          mode: 'test',
          secrets: { accessToken: mpToken },
        }),
      })
    );
    const mpRaw = await mpTestRes.text();
    expect(mpTestRes.status).toBe(200);
    expect(mpRaw).not.toContain(mpToken);
    const mpJson = JSON.parse(mpRaw);
    expect(mpJson.ok).toBe(true);
    expect(mpJson.detectedEnvironment).toBe('test');
    expect(mpJson.accountLabel).toContain('MLA');

    const lsTestRes = await postTestAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'lemonsqueezy',
          mode: 'test',
          secrets: { apiKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9_ls_test_key' },
          settings: { test: { storeId: '4455' } },
        }),
      })
    );
    const lsJson = await lsTestRes.json();
    expect(lsJson.ok).toBe(true);
    expect(lsJson.detectedEnvironment).toBe('test');
    expect(lsJson.accountLabel).toBe('Sendípides Global');

    const stripeFailRes = await postTestAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'stripe',
          mode: 'test',
          secrets: { secretKey: 'sk_test_invalid_12345678' },
        }),
      })
    );
    const stripeFailJson = await stripeFailRes.json();
    expect(stripeFailRes.status).toBe(200);
    expect(stripeFailJson.ok).toBe(false);
    expect(stripeFailJson.message).toContain('inválida');
  });

  it('detects missing payment_gateways table (PGRST205) on GET and refuses silent memory write on PUT', async () => {
    mockState.simulateMissingTable = true;
    const cookie = makeSuperAdminCookie();

    const getRes = await getAdminGateways(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${cookie}` },
      })
    );
    expect(getRes.status).toBe(200);
    const getData = await getRes.json();
    expect(getData.storageStatus).toBe('migration_required');

    const putRes = await putAdminGateway(
      new NextRequest('http://localhost:3000/api/admin/payment-gateways', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${cookie}`,
        },
        body: JSON.stringify({
          provider: 'mercadopago',
          enabled: false,
          mode: 'test',
        }),
      })
    );
    expect(putRes.status).toBe(503);
    expect((await putRes.json()).code).toBe('MIGRATION_REQUIRED');
  });
});
