import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  BillingCycle,
  normalizePlan,
  SAAS_PLANS,
  SubscriptionStatus,
  Workspace,
} from '@/types';
import {
  applyVerifiedMercadoPagoPayment,
  applyWorkspaceUpdate,
  computePeriodEndIso,
  getBillingErrorMessage,
  isEventAlreadyProcessed,
  markEventProcessed,
  resolveWorkspaceContext,
  verifyAndFetchMercadoPagoResource,
} from '@/core/billing/billingActivation';
import {
  getResolvedLemonSqueezyConfig,
  getResolvedMercadoPagoConfig,
  getResolvedStripeConfig,
} from '@/core/billing/paymentGatewayConfig';
import { recordAuditLog } from '@/core/security/auditLog';

interface StripeLineItemLike {
  metadata?: Record<string, string | undefined>;
}

interface WebhookEventPayload {
  id?: string | number;
  type?: string;
  topic?: string;
  action?: string;
  workspaceId?: string;
  planId?: string;
  subscriptionId?: string;
  status?: string;
  provider?: string;
  external_reference?: string;
  metadata?: Record<string, string | undefined>;
  meta?: {
    event_name?: string;
    custom_data?: Record<string, string | undefined>;
  };
  data?: {
    id?: string | number;
    type?: string;
    external_reference?: string;
    status?: string;
    attributes?: {
      status?: string;
      variant_id?: string | number;
    };
    object?: {
      id?: string;
      status?: string;
      customer?: string;
      subscription?: string;
      client_reference_id?: string;
      external_reference?: string;
      metadata?: Record<string, string | undefined>;
      subscription_details?: {
        metadata?: Record<string, string | undefined>;
      };
      lines?: {
        data?: StripeLineItemLike[];
      };
    };
  };
}

const LEMON_SQUEEZY_EVENTS = new Set([
  'order_created',
  'subscription_created',
  'subscription_updated',
  'subscription_cancelled',
  'subscription_payment_success',
]);

function safeTimingEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    const bufA = Buffer.from(a, 'hex');
    const bufB = Buffer.from(b, 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  } catch {
    return false;
  }
}

function verifyWebhookHmac(rawBody: string, req: NextRequest, secret: string): boolean {
  const stripeSig = req.headers.get('stripe-signature');
  if (stripeSig) {
    const parts = Object.fromEntries(
      stripeSig.split(',').map((kv) => {
        const [k, v] = kv.trim().split('=');
        return [k, v];
      })
    );
    if (!parts.t || !parts.v1) return false;
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${parts.t}.${rawBody}`)
      .digest('hex');
    return safeTimingEqualHex(parts.v1, expected);
  }

  const genericSig =
    req.headers.get('x-billing-signature') ||
    req.headers.get('x-webhook-signature') ||
    req.headers.get('x-signature');

  if (!genericSig) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeTimingEqualHex(genericSig.replace(/^sha256=/i, '').trim(), expected);
}

function verifyLemonSqueezyHmac(rawBody: string, req: NextRequest, secret: string): boolean {
  const sig = req.headers.get('x-signature')?.replace(/^sha256=/i, '').trim();
  if (!sig) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeTimingEqualHex(sig, expected);
}

function verifyMercadoPagoHmac(
  req: NextRequest,
  event: WebhookEventPayload,
  secret: string
): boolean {
  const xSig = req.headers.get('x-signature')?.trim();
  if (!xSig) return false;

  let ts = '';
  let v1 = '';
  for (const part of xSig.split(',')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (key === 'ts') ts = val;
    if (key === 'v1') v1 = val;
  }

  if (!ts || !v1) return false;

  const searchParams = req.nextUrl?.searchParams;
  const queryId = searchParams?.get('data.id') || searchParams?.get('id') || '';
  const bodyId = event?.data?.id !== undefined ? String(event.data.id) : '';
  const rawDataId = (queryId || bodyId).trim();
  const xRequestId = req.headers.get('x-request-id')?.trim() || '';

  const segments: string[] = [];
  if (rawDataId) {
    segments.push(`id:${rawDataId.toLowerCase()};`);
  }
  if (xRequestId) {
    segments.push(`request-id:${xRequestId};`);
  }
  segments.push(`ts:${ts};`);

  const manifest = segments.join('');
  const expected = crypto.createHmac('sha256', secret).update(manifest).digest('hex');
  return safeTimingEqualHex(v1.toLowerCase(), expected);
}

function mapStripeSubStatus(rawStatus?: string): SubscriptionStatus {
  switch (rawStatus) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'trialing';
    case 'past_due':
    case 'unpaid':
    case 'incomplete':
      return 'past_due';
    case 'canceled':
    case 'incomplete_expired':
      return 'canceled';
    default:
      return 'active';
  }
}

function mapLemonSqueezyStatus(rawStatus?: string, eventName?: string): SubscriptionStatus {
  const normalized = (rawStatus || '').toLowerCase();
  if (normalized === 'cancelled' || normalized === 'canceled' || normalized === 'expired') {
    return 'canceled';
  }
  if (normalized === 'past_due') {
    return 'past_due';
  }
  if (eventName === 'subscription_cancelled' && !normalized) {
    return 'canceled';
  }
  return 'active';
}

function normalizeCycle(raw?: string): BillingCycle {
  return raw === 'annual' ? 'annual' : 'monthly';
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();

    let event: WebhookEventPayload;
    try {
      event = JSON.parse(rawBody) as WebhookEventPayload;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const searchParams = req.nextUrl?.searchParams;
    const queryProvider = searchParams?.get('provider');
    const queryTopic = searchParams?.get('topic');
    const queryType = searchParams?.get('type');
    const queryDataId = searchParams?.get('data.id') || searchParams?.get('id');

    const lsEventName = event?.meta?.event_name || '';
    const isLemonSqueezy =
      LEMON_SQUEEZY_EVENTS.has(lsEventName) ||
      event?.provider === 'lemonsqueezy' ||
      queryProvider === 'lemonsqueezy';

    const isMercadoPago =
      !isLemonSqueezy &&
      (event?.type === 'payment' ||
        event?.topic === 'payment' ||
        event?.type === 'subscription_preapproval' ||
        queryTopic === 'payment' ||
        queryType === 'payment' ||
        queryType === 'subscription_preapproval' ||
        queryProvider === 'mercadopago' ||
        event?.provider === 'mercadopago');

    const nowDate = new Date();
    const nowIso = nowDate.toISOString();

    // 1. Lemon Squeezy webhook handling (Fail-closed signature check)
    if (isLemonSqueezy) {
      const lsConfig = await getResolvedLemonSqueezyConfig();
      const lsSecret = lsConfig.webhookSecret.trim();
      if (!lsSecret) {
        return NextResponse.json(
          { error: 'Lemon Squeezy webhook secret is not configured' },
          { status: 503 }
        );
      }

      if (!verifyLemonSqueezyHmac(rawBody, req, lsSecret)) {
        return NextResponse.json(
          { error: 'Invalid Lemon Squeezy webhook signature' },
          { status: 401 }
        );
      }

      if (!LEMON_SQUEEZY_EVENTS.has(lsEventName)) {
        return NextResponse.json({
          received: true,
          handled: false,
          eventType: lsEventName || event?.type || 'unknown',
          message: 'Unhandled Lemon Squeezy event ignored cleanly',
        });
      }

      const customData = event?.meta?.custom_data || {};
      const workspaceId = (
        customData.workspace_id ||
        customData.workspaceId ||
        event?.workspaceId ||
        ''
      ).trim();

      if (!workspaceId) {
        return NextResponse.json({
          received: true,
          handled: false,
          eventType: lsEventName,
          message: 'Missing workspace_id in Lemon Squeezy webhook metadata',
        });
      }

      const requestedPlan = customData.plan_id || customData.planId || event?.planId;
      const billingCycle = normalizeCycle(customData.billing_cycle || customData.billingCycle);
      const subscriptionId =
        event?.data?.id !== undefined ? String(event.data.id) : event?.subscriptionId;
      const nextStatus = mapLemonSqueezyStatus(
        event?.data?.attributes?.status || event?.status,
        lsEventName
      );

      const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 16);
      const eventKey = `lemonsqueezy:${lsEventName}:${subscriptionId || bodyHash}:${nextStatus}`;
      if (await isEventAlreadyProcessed(eventKey)) {
        const { existing } = await resolveWorkspaceContext(workspaceId);
        return NextResponse.json({
          received: true,
          handled: true,
          duplicate: true,
          eventType: lsEventName,
          workspaceId,
          workspace: existing,
        });
      }

      let patch: Partial<Workspace>;
      let resolvedPlan: string | undefined;
      if (nextStatus === 'canceled') {
        patch = {
          subscriptionStatus: 'canceled',
          billingProvider: 'lemonsqueezy',
          billingSubscriptionId: subscriptionId,
          updatedAt: nowIso,
        };
      } else {
        const { existing } = await resolveWorkspaceContext(workspaceId);
        const plan = normalizePlan(requestedPlan || existing.plan);
        resolvedPlan = plan;
        const planConfig = SAAS_PLANS[plan];
        patch = {
          plan,
          subscriptionStatus: nextStatus,
          maxAccounts: planConfig.maxAccounts,
          maxLeads: planConfig.maxLeads,
          credits: planConfig.credits,
          billingProvider: 'lemonsqueezy',
          billingSubscriptionId: subscriptionId,
          billingCycle,
          currentPeriodEnd:
            nextStatus === 'active' ? computePeriodEndIso(billingCycle, nowDate) : undefined,
          updatedAt: nowIso,
        };
      }

      const updatedWorkspace = await applyWorkspaceUpdate(workspaceId, patch, nowIso);
      await markEventProcessed({
        id: eventKey,
        provider: 'lemonsqueezy',
        eventType: lsEventName,
        workspaceId,
        plan: resolvedPlan,
        status: nextStatus,
      });
      await recordAuditLog({
        workspaceId,
        action: `billing.lemonsqueezy.${lsEventName}`,
        resourceType: 'workspace',
        resourceId: workspaceId,
        metadata: { subscriptionId, plan: resolvedPlan, status: nextStatus },
      }).catch(() => {});

      return NextResponse.json({
        received: true,
        handled: true,
        eventType: lsEventName,
        workspaceId,
        workspace: updatedWorkspace,
      });
    }

    // 2. MercadoPago webhook handling (Strict server-to-server verification)
    if (isMercadoPago) {
      const mpConfig = await getResolvedMercadoPagoConfig();
      const mpWebhookSecret = mpConfig.webhookSecret.trim();
      if (mpWebhookSecret) {
        if (!verifyMercadoPagoHmac(req, event, mpWebhookSecret)) {
          return NextResponse.json(
            { error: 'Invalid MercadoPago webhook signature' },
            { status: 401 }
          );
        }
      } else if (process.env.VERCEL_ENV === 'production') {
        return NextResponse.json(
          { error: 'MercadoPago webhook secret is not configured' },
          { status: 503 }
        );
      }

      const mpEventType = event?.type || event?.topic || queryType || queryTopic || 'payment';
      const dataId =
        event?.data?.id !== undefined
          ? String(event.data.id)
          : queryDataId || (event?.data?.object?.id ? String(event.data.object.id) : undefined);

      if (!dataId) {
        return NextResponse.json({
          received: true,
          handled: false,
          eventType: mpEventType,
          message: 'Missing MercadoPago resource ID',
        });
      }

      const isPreapproval =
        mpEventType === 'subscription_preapproval' || queryTopic === 'subscription_preapproval';
      const kind = isPreapproval ? 'subscription_preapproval' : 'payment';

      // NEVER trust status or external_reference from the incoming webhook body;
      // unconditionally fetch authoritative payment state from MercadoPago API.
      const verified = await verifyAndFetchMercadoPagoResource(dataId, kind);
      if (!verified.ok || !verified.data) {
        return NextResponse.json(
          { error: verified.error || 'MercadoPago verification failed' },
          { status: verified.statusCode }
        );
      }

      const applyResult = await applyVerifiedMercadoPagoPayment(
        verified.data,
        kind,
        'webhook'
      );

      return NextResponse.json(
        {
          received: applyResult.received,
          handled: applyResult.handled,
          ...(applyResult.duplicate ? { duplicate: true } : {}),
          ...(applyResult.status ? { status: applyResult.status } : {}),
          eventType: mpEventType,
          ...(applyResult.workspaceId ? { workspaceId: applyResult.workspaceId } : {}),
          ...(applyResult.workspace ? { workspace: applyResult.workspace } : {}),
          ...(applyResult.error ? { message: applyResult.error } : {}),
        },
        { status: applyResult.statusCode || 200 }
      );
    }

    // 3. Stripe webhook handling (Fail-closed signature check)
    const stripeConfig = await getResolvedStripeConfig();
    const stripeSecret = stripeConfig.webhookSecret.trim();
    if (!stripeSecret) {
      return NextResponse.json(
        { error: 'Stripe webhook secret is not configured' },
        { status: 503 }
      );
    }

    if (!verifyWebhookHmac(rawBody, req, stripeSecret)) {
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
    }

    const eventType: string = event?.type || '';
    const dataObj = event?.data?.object;
    const lineItemMeta = dataObj?.lines?.data?.[0]?.metadata;
    const metadata = {
      ...(lineItemMeta || {}),
      ...(dataObj?.subscription_details?.metadata || {}),
      ...(dataObj?.metadata || {}),
      ...(event?.metadata || {}),
    };
    const workspaceId: string = (
      metadata.workspaceId ||
      dataObj?.client_reference_id ||
      event?.workspaceId ||
      ''
    ).trim();

    if (!workspaceId) {
      return NextResponse.json({
        received: true,
        handled: false,
        eventType,
        message: 'Missing workspaceId in Stripe webhook metadata',
      });
    }

    const subscriptionId: string | undefined =
      typeof dataObj?.subscription === 'string'
        ? dataObj.subscription
        : dataObj?.id || event?.subscriptionId;
    const billingCycle = normalizeCycle(metadata.billingCycle);

    const stripeEventId =
      event?.id !== undefined
        ? String(event.id)
        : `${eventType}:${subscriptionId || dataObj?.id || crypto.createHash('sha256').update(rawBody).digest('hex').slice(0, 16)}`;
    const eventKey = `stripe:${stripeEventId}`;

    if (await isEventAlreadyProcessed(eventKey)) {
      const { existing } = await resolveWorkspaceContext(workspaceId);
      return NextResponse.json({
        received: true,
        handled: true,
        duplicate: true,
        eventType,
        workspaceId,
        workspace: existing,
      });
    }

    const { existing } = await resolveWorkspaceContext(workspaceId);
    let patch: Partial<Workspace> | null = null;
    let resolvedPlan: string | undefined;

    if (
      eventType === 'checkout.session.completed' ||
      eventType === 'invoice.paid' ||
      eventType === 'invoice.payment_succeeded'
    ) {
      const plan = normalizePlan(metadata.planId || event?.planId || existing.plan);
      resolvedPlan = plan;
      const planConfig = SAAS_PLANS[plan];
      patch = {
        plan,
        subscriptionStatus: 'active',
        maxAccounts: planConfig.maxAccounts,
        maxLeads: planConfig.maxLeads,
        credits: planConfig.credits,
        billingProvider: metadata.provider || event?.provider || 'stripe',
        billingSubscriptionId: subscriptionId,
        billingCustomerId: dataObj?.customer,
        billingCycle,
        currentPeriodEnd: computePeriodEndIso(billingCycle, nowDate),
        updatedAt: nowIso,
      };
    } else if (eventType === 'customer.subscription.updated') {
      const nextStatus = mapStripeSubStatus(dataObj?.status || event?.status);
      const requestedPlan = metadata.planId || event?.planId;
      if (requestedPlan) {
        const plan = normalizePlan(requestedPlan);
        resolvedPlan = plan;
        const planConfig = SAAS_PLANS[plan];
        patch = {
          plan,
          subscriptionStatus: nextStatus,
          maxAccounts: planConfig.maxAccounts,
          maxLeads: planConfig.maxLeads,
          credits: planConfig.credits,
          billingSubscriptionId: subscriptionId,
          billingCustomerId: dataObj?.customer,
          billingCycle,
          currentPeriodEnd:
            nextStatus === 'active' ? computePeriodEndIso(billingCycle, nowDate) : undefined,
          updatedAt: nowIso,
        };
      } else {
        patch = {
          subscriptionStatus: nextStatus,
          billingSubscriptionId: subscriptionId,
          billingCustomerId: dataObj?.customer,
          updatedAt: nowIso,
        };
      }
    } else if (eventType === 'customer.subscription.deleted') {
      patch = {
        subscriptionStatus: 'canceled',
        billingSubscriptionId: subscriptionId,
        updatedAt: nowIso,
      };
    } else {
      return NextResponse.json({
        received: true,
        handled: false,
        eventType,
        message: 'Unhandled event type ignored cleanly',
      });
    }

    const updatedWorkspace = await applyWorkspaceUpdate(workspaceId, patch, nowIso);
    await markEventProcessed({
      id: eventKey,
      provider: 'stripe',
      eventType,
      workspaceId,
      plan: resolvedPlan,
      status: updatedWorkspace.subscriptionStatus,
    });
    await recordAuditLog({
      workspaceId,
      action: `billing.stripe.${eventType}`,
      resourceType: 'workspace',
      resourceId: workspaceId,
      metadata: { subscriptionId, plan: resolvedPlan, status: updatedWorkspace.subscriptionStatus },
    }).catch(() => {});

    return NextResponse.json({
      received: true,
      handled: true,
      eventType,
      workspaceId,
      workspace: updatedWorkspace,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getBillingErrorMessage(err) || 'Webhook processing error' },
      { status: 500 }
    );
  }
}
