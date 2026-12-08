import { NextRequest, NextResponse } from 'next/server';
import {
  BillingCycle,
  BillingProvider,
  SAAS_PLANS,
  WorkspacePlan,
  normalizePlan,
} from '@/types';
import { getUsdToArsRate } from '@/core/billing/exchangeRate';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/core/security/session';
import {
  getBillingErrorMessage,
  resolveWorkspaceContext,
} from '@/core/billing/billingActivation';
import {
  getAllResolvedGatewayConfigs,
  getResolvedLemonSqueezyConfig,
  getResolvedMercadoPagoConfig,
  getResolvedStripeConfig,
  ResolvedLemonSqueezyConfig,
} from '@/core/billing/paymentGatewayConfig';

function isPublicHttpsUrl(url: string): boolean {
  const clean = url.trim().toLowerCase();
  return (
    clean.startsWith('https://') &&
    !clean.includes('localhost') &&
    !clean.includes('127.0.0.1')
  );
}

function getRequestOrigin(req: NextRequest): string {
  const nextOrigin = req.nextUrl?.origin;
  if (nextOrigin && nextOrigin !== 'null') return nextOrigin;
  try {
    const parsed = new URL(req.url).origin;
    if (parsed && parsed !== 'null') return parsed;
  } catch {
    // Fall back to NEXT_PUBLIC_APP_URL below
  }
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '');
  return envUrl || 'https://sendipides.com';
}

function resolveWebhookOrigin(requestOrigin: string): string {
  if (isPublicHttpsUrl(requestOrigin)) {
    return requestOrigin;
  }
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') || '';
  if (isPublicHttpsUrl(envUrl)) {
    return envUrl;
  }
  return requestOrigin;
}

function resolveLemonSqueezyVariantId(
  variants: ResolvedLemonSqueezyConfig['variants'],
  planId: WorkspacePlan,
  billingCycle: BillingCycle
): string | undefined {
  if (billingCycle === 'annual') {
    const annualMap: Record<WorkspacePlan, string | undefined> = {
      starter: variants.starterAnnual,
      growth: variants.growthAnnual,
      agency: variants.agencyAnnual,
    };
    return annualMap[planId] || undefined;
  }

  const monthlyMap: Record<WorkspacePlan, string | undefined> = {
    starter: variants.starter,
    growth: variants.growth,
    agency: variants.agency,
  };
  return monthlyMap[planId] || variants.fallback || undefined;
}

export async function GET(req: NextRequest) {
  const configs = await getAllResolvedGatewayConfigs();
  const { usdToArsRate, rateSource } = await getUsdToArsRate({
    fallbackBaseRateOverride: configs.mercadopago.fallbackUsdToArsRate,
  });
  const origin = getRequestOrigin(req);
  const webhookOrigin = resolveWebhookOrigin(origin);

  return NextResponse.json({
    usdToArsRate,
    rateSource,
    mercadopagoConfigured: configs.mercadopago.isReady,
    mercadopagoMode: configs.mercadopago.mode,
    mercadopagoRecurringEnabled:
      configs.mercadopago.isReady && configs.mercadopago.enableRecurring,
    mercadopagoWebhookConfigured: Boolean(configs.mercadopago.webhookSecret),
    lemonsqueezyConfigured: configs.lemonsqueezy.isReady,
    lemonsqueezyMode: configs.lemonsqueezy.mode,
    stripeConfigured: configs.stripe.isReady,
    stripeMode: configs.stripe.mode,
    webhookUrl: `${webhookOrigin}/api/billing/webhook`,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      workspaceId?: string;
      planId?: string;
      billingCycle?: string;
      provider?: string;
      recurring?: boolean;
      payerEmail?: string;
    };

    const workspaceId: string =
      typeof body?.workspaceId === 'string' && body.workspaceId.trim()
        ? body.workspaceId.trim()
        : 'ws-primary';
    const rawPlanId = body?.planId;
    const billingCycle: BillingCycle = body?.billingCycle === 'annual' ? 'annual' : 'monthly';
    const provider: BillingProvider =
      body?.provider === 'mercadopago'
        ? 'mercadopago'
        : body?.provider === 'lemonsqueezy'
          ? 'lemonsqueezy'
          : body?.provider === 'sandbox'
            ? 'sandbox'
            : 'stripe';
    const recurring = Boolean(body?.recurring);

    // 1. Authentication, RBAC & Workspace Ownership Enforcement
    const sessionCookie = req.cookies?.get?.(SESSION_COOKIE_NAME)?.value;
    const session = verifySessionToken(sessionCookie);
    const headerRole = req.headers.get('x-user-role')?.trim() || '';
    const effectiveRole = session?.role || headerRole;

    if (process.env.ENFORCE_SESSION_AUTH === 'true' && !session && !headerRole) {
      return NextResponse.json(
        { error: 'Unauthorized: Valid session required for billing checkout' },
        { status: 401 }
      );
    }

    if (effectiveRole && effectiveRole !== 'admin' && effectiveRole !== 'super_admin') {
      return NextResponse.json(
        {
          error: 'Solo los administradores del workspace pueden gestionar suscripciones y pagos.',
          code: 'FORBIDDEN_BILLING_ROLE',
        },
        { status: 403 }
      );
    }

    if (session && session.role !== 'super_admin') {
      const allowed = new Set(session.allowedWorkspaceIds || []);
      if (session.workspaceId) {
        allowed.add(session.workspaceId);
      }
      if (!allowed.has(workspaceId)) {
        return NextResponse.json(
          {
            error: 'No tienes permiso para gestionar la facturación de este workspace.',
            code: 'FORBIDDEN_WORKSPACE_ACCESS',
          },
          { status: 403 }
        );
      }
    }

    if (!rawPlanId || !(rawPlanId in SAAS_PLANS)) {
      return NextResponse.json(
        { error: 'Invalid planId. Expected starter, growth, or agency.' },
        { status: 400 }
      );
    }

    const planId = rawPlanId as WorkspacePlan;
    const planConfig = SAAS_PLANS[planId];

    // 2. Prevent duplicate paid subscriptions or redundant same-plan purchases
    const { existing, foundInSupabase, foundInStore } = await resolveWorkspaceContext(workspaceId);
    if (foundInSupabase || foundInStore) {
      const isPaidProvider =
        existing.billingProvider === 'mercadopago' ||
        existing.billingProvider === 'stripe' ||
        existing.billingProvider === 'lemonsqueezy';

      if (
        existing.subscriptionStatus === 'active' &&
        Boolean(existing.billingSubscriptionId) &&
        isPaidProvider
      ) {
        if (normalizePlan(existing.plan) === planId) {
          return NextResponse.json(
            {
              error: 'Este workspace ya tiene este plan activo.',
              code: 'ALREADY_ON_PLAN',
            },
            { status: 409 }
          );
        }

        if (existing.billingProvider !== 'mercadopago') {
          return NextResponse.json(
            {
              error:
                'Ya tienes una suscripción paga activa en otro plan. Cancela o gestiona tu suscripción actual antes de cambiar de plan para evitar cobros duplicados.',
              code: 'ACTIVE_SUBSCRIPTION_EXISTS',
            },
            { status: 409 }
          );
        }
      }
    }

    const discountMultiplier = billingCycle === 'annual' ? 0.85 : 1;
    const monthlyEquivalent = Number((planConfig.monthlyPriceUsd * discountMultiplier).toFixed(2));
    const totalUsd =
      billingCycle === 'annual'
        ? Number((monthlyEquivalent * 12).toFixed(2))
        : monthlyEquivalent;

    const mpConfig =
      provider === 'mercadopago' ? await getResolvedMercadoPagoConfig() : null;
    const { usdToArsRate, rateSource } = await getUsdToArsRate({
      fallbackBaseRateOverride: mpConfig?.fallbackUsdToArsRate,
    });
    const totalArs = Math.round(totalUsd * usdToArsRate);

    const pricing = {
      planId,
      billingCycle,
      monthlyEquivalent,
      totalUsd,
      totalArs,
      usdToArsRate,
      rateSource,
      discountPercent: billingCycle === 'annual' ? 15 : 0,
      currency: 'USD',
    };

    const origin = getRequestOrigin(req);
    const webhookOrigin = resolveWebhookOrigin(origin);

    // 3. Live Stripe Checkout Session
    if (provider === 'stripe') {
      const stripeConfig = await getResolvedStripeConfig();
      if (stripeConfig.isReady) {
        const params = new URLSearchParams({
          mode: 'subscription',
          success_url: `${origin}/app?billing=success&provider=stripe&plan=${planId}&workspaceId=${encodeURIComponent(workspaceId)}`,
          cancel_url: `${origin}/app?billing=canceled&provider=stripe`,
          client_reference_id: workspaceId,
          'metadata[workspaceId]': workspaceId,
          'metadata[planId]': planId,
          'metadata[billingCycle]': billingCycle,
          'subscription_data[metadata][workspaceId]': workspaceId,
          'subscription_data[metadata][planId]': planId,
          'subscription_data[metadata][billingCycle]': billingCycle,
          'line_items[0][price_data][currency]': 'usd',
          'line_items[0][price_data][product_data][name]': `Sendípides ${planConfig.name} (${billingCycle})`,
          'line_items[0][price_data][unit_amount]': String(Math.round(totalUsd * 100)),
          'line_items[0][price_data][recurring][interval]': billingCycle === 'annual' ? 'year' : 'month',
          'line_items[0][quantity]': '1',
        });

        const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${stripeConfig.secretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params.toString(),
        });

        const stripeData = (await stripeRes.json()) as {
          id?: string;
          url?: string;
          error?: { message?: string };
        };
        if (!stripeRes.ok || !stripeData.url) {
          return NextResponse.json(
            { error: stripeData?.error?.message || 'Stripe checkout session creation failed' },
            { status: 502 }
          );
        }

        return NextResponse.json({
          success: true,
          mode: 'stripe',
          gatewayMode: stripeConfig.mode,
          url: stripeData.url,
          sessionId: stripeData.id,
          pricing,
        });
      }
    }

    // 4. Live MercadoPago Checkout (Preapproval recurring OR Checkout Pro ARS)
    if (provider === 'mercadopago' && mpConfig?.isReady) {
      const mpToken = mpConfig.accessToken;
      const useSandboxUrl = mpConfig.useSandboxUrl;

      if (recurring) {
        const payerEmail =
          (typeof body?.payerEmail === 'string' && body.payerEmail.trim()) ||
          req.headers.get('x-user-email')?.trim() ||
          session?.email ||
          undefined;

        const preapprovalBody: Record<string, unknown> = {
          reason: `Sendípides ${planConfig.name} (${billingCycle})`,
          external_reference: `${workspaceId}:${planId}:${billingCycle}`,
          auto_recurring: {
            frequency: billingCycle === 'annual' ? 12 : 1,
            frequency_type: 'months',
            transaction_amount: totalArs,
            currency_id: 'ARS',
          },
          back_url: `${origin}/app?billing=success&provider=mercadopago&plan=${planId}&workspaceId=${encodeURIComponent(workspaceId)}`,
          status: 'pending',
        };
        if (payerEmail) {
          preapprovalBody.payer_email = payerEmail;
        }

        const mpPreRes = await fetch('https://api.mercadopago.com/preapproval', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${mpToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(preapprovalBody),
        });

        const mpPreData = (await mpPreRes.json()) as {
          id?: string;
          init_point?: string;
          sandbox_init_point?: string;
          message?: string;
          error?: string;
        };

        const checkoutUrl = useSandboxUrl
          ? mpPreData.sandbox_init_point || mpPreData.init_point
          : mpPreData.init_point || mpPreData.sandbox_init_point;

        if (!mpPreRes.ok || !checkoutUrl) {
          return NextResponse.json(
            { error: mpPreData?.message || mpPreData?.error || 'MercadoPago preapproval creation failed' },
            { status: 502 }
          );
        }

        return NextResponse.json({
          success: true,
          mode: 'mercadopago',
          recurring: true,
          url: checkoutUrl,
          preapprovalId: mpPreData.id,
          pricing,
        });
      }

      const preferenceBody: Record<string, unknown> = {
        items: [
          {
            id: `sendipides-${planId}-${billingCycle}`,
            title: `Sendípides ${planConfig.name} (${billingCycle === 'annual' ? 'Anual -15%' : 'Mensual'})`,
            quantity: 1,
            currency_id: 'ARS',
            unit_price: totalArs,
          },
        ],
        external_reference: `${workspaceId}:${planId}:${billingCycle}`,
        statement_descriptor: 'SENDIPIDES',
        metadata: {
          workspace_id: workspaceId,
          plan_id: planId,
          billing_cycle: billingCycle,
          total_usd: totalUsd,
          total_ars: totalArs,
        },
        back_urls: {
          success: `${origin}/app?billing=success&provider=mercadopago&plan=${planId}&workspaceId=${encodeURIComponent(workspaceId)}`,
          failure: `${origin}/app?billing=canceled&provider=mercadopago`,
          pending: `${origin}/app?billing=pending&provider=mercadopago`,
        },
      };

      if (isPublicHttpsUrl(origin)) {
        preferenceBody.auto_return = 'approved';
      }
      if (isPublicHttpsUrl(webhookOrigin)) {
        preferenceBody.notification_url = `${webhookOrigin}/api/billing/webhook?provider=mercadopago`;
      }

      const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${mpToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(preferenceBody),
      });

      const mpData = (await mpRes.json()) as {
        id?: string;
        init_point?: string;
        sandbox_init_point?: string;
        message?: string;
        error?: string;
      };

      const checkoutUrl = useSandboxUrl
        ? mpData.sandbox_init_point || mpData.init_point
        : mpData.init_point || mpData.sandbox_init_point;

      if (!mpRes.ok || !checkoutUrl) {
        return NextResponse.json(
          { error: mpData?.message || mpData?.error || 'MercadoPago checkout preference creation failed' },
          { status: 502 }
        );
      }

      return NextResponse.json({
        success: true,
        mode: 'mercadopago',
        recurring: false,
        url: checkoutUrl,
        preferenceId: mpData.id,
        pricing,
      });
    }

    // 5. Live Lemon Squeezy Checkout
    if (provider === 'lemonsqueezy') {
      const lsConfig = await getResolvedLemonSqueezyConfig();
      if (lsConfig.enabled && lsConfig.apiKey && lsConfig.storeId) {
        const variantId = resolveLemonSqueezyVariantId(
          lsConfig.variants,
          planId,
          billingCycle
        );
        if (!variantId) {
          return NextResponse.json(
            {
              error: `La variante de Lemon Squeezy para ${planConfig.name} (${billingCycle}) no está configurada.`,
              code: 'BILLING_VARIANT_UNCONFIGURED',
              provider,
            },
            { status: 503 }
          );
        }

        const lsRes = await fetch('https://api.lemonsqueezy.com/v1/checkouts', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${lsConfig.apiKey}`,
            Accept: 'application/vnd.api+json',
            'Content-Type': 'application/vnd.api+json',
          },
          body: JSON.stringify({
            data: {
              type: 'checkouts',
              attributes: {
                checkout_data: {
                  custom: {
                    workspace_id: workspaceId,
                    plan_id: planId,
                    billing_cycle: billingCycle,
                  },
                },
                product_options: {
                  redirect_url: `${origin}/app?billing=success&provider=lemonsqueezy&plan=${planId}&workspaceId=${encodeURIComponent(workspaceId)}`,
                },
              },
              relationships: {
                store: {
                  data: {
                    type: 'stores',
                    id: String(lsConfig.storeId),
                  },
                },
                variant: {
                  data: {
                    type: 'variants',
                    id: String(variantId),
                  },
                },
              },
            },
          }),
        });

        const lsData = (await lsRes.json()) as {
          data?: { id?: string; attributes?: { url?: string } };
          url?: string;
          errors?: Array<{ detail?: string }>;
          message?: string;
        };

        const checkoutUrl = lsData?.data?.attributes?.url || lsData?.url;
        if (!lsRes.ok || !checkoutUrl) {
          return NextResponse.json(
            {
              error:
                lsData?.errors?.[0]?.detail ||
                lsData?.message ||
                'Lemon Squeezy checkout creation failed',
            },
            { status: 502 }
          );
        }

        return NextResponse.json({
          success: true,
          mode: 'lemonsqueezy',
          gatewayMode: lsConfig.mode,
          url: checkoutUrl,
          checkoutId: lsData?.data?.id,
          pricing,
        });
      }
    }

    // 6. Fail closed: NEVER activate or change a plan without a configured payment gateway
    return NextResponse.json(
      {
        error:
          'La pasarela de pago seleccionada no está configurada o habilitada en este momento. No es posible activar un plan sin completar el pago.',
        code: 'BILLING_PROVIDER_UNCONFIGURED',
        provider,
      },
      { status: 503 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getBillingErrorMessage(err) || 'Billing checkout failed' },
      { status: 500 }
    );
  }
}
