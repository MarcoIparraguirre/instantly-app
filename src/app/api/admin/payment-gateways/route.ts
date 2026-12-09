import { NextRequest, NextResponse } from 'next/server';
import {
  getAdminClientIp,
  NO_STORE_HEADERS,
  requireActiveSuperAdminRequest,
} from '@/core/billing/adminGatewayAuth';
import {
  deleteGatewayConfig,
  GatewayConfigError,
  isGatewayMode,
  isManagedGatewayProvider,
  listSanitizedGatewayConfigs,
  saveGatewayConfig,
} from '@/core/billing/paymentGatewayConfig';
import { recordAuditLog } from '@/core/security/auditLog';

function resolveWebhookBaseUrl(req: NextRequest): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '') || '';
  const reqOrigin =
    req.nextUrl?.origin && req.nextUrl.origin !== 'null'
      ? req.nextUrl.origin
      : (() => {
          try {
            return new URL(req.url).origin;
          } catch {
            return '';
          }
        })();

  const isPublicHttps = (u: string) =>
    u.toLowerCase().startsWith('https://') &&
    !u.toLowerCase().includes('localhost') &&
    !u.toLowerCase().includes('127.0.0.1');

  const base = isPublicHttps(reqOrigin)
    ? reqOrigin
    : isPublicHttps(envUrl)
      ? envUrl
      : reqOrigin || envUrl || 'https://sendipides.com';

  return `${base}/api/billing/webhook`;
}

function handleError(err: unknown): NextResponse {
  if (err instanceof GatewayConfigError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.status, headers: NO_STORE_HEADERS }
    );
  }
  return NextResponse.json(
    {
      error: err instanceof Error ? err.message : 'Error interno gestionando pasarelas de pago.',
    },
    { status: 500, headers: NO_STORE_HEADERS }
  );
}

export async function GET(req: NextRequest) {
  const auth = await requireActiveSuperAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const state = await listSanitizedGatewayConfigs();
    return NextResponse.json(
      {
        ...state,
        webhookBaseUrl: resolveWebhookBaseUrl(req),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleError(err);
  }
}

export async function PUT(req: NextRequest) {
  const auth = await requireActiveSuperAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: 'Payload JSON inválido.', code: 'INVALID_JSON' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { error: 'Payload JSON inválido.', code: 'INVALID_JSON' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!isManagedGatewayProvider(body.provider)) {
      return NextResponse.json(
        {
          error: 'Proveedor inválido. Usa mercadopago, lemonsqueezy o stripe.',
          code: 'INVALID_PROVIDER',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!isGatewayMode(body.mode)) {
      return NextResponse.json(
        { error: 'Modo inválido. Usa "test" o "live".', code: 'INVALID_MODE' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const targetMode = isGatewayMode(body.targetMode) ? body.targetMode : body.mode;
    const secrets =
      body.secrets && typeof body.secrets === 'object' && !Array.isArray(body.secrets)
        ? (body.secrets as Record<string, string | undefined>)
        : undefined;
    const clearSecrets = Array.isArray(body.clearSecrets)
      ? body.clearSecrets.filter((item): item is string => typeof item === 'string')
      : undefined;
    const settings =
      body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)
        ? (body.settings as Record<string, unknown>)
        : undefined;

    const result = await saveGatewayConfig({
      provider: body.provider,
      enabled: Boolean(body.enabled),
      mode: body.mode,
      targetMode,
      secrets,
      clearSecrets,
      settings,
      actorEmail: auth.actor.email,
    });

    // Record metadata only — NEVER log plaintext secrets
    await recordAuditLog({
      workspaceId: 'ws-founder',
      actorId: auth.actor.userId,
      actorEmail: auth.actor.email,
      action: 'admin.payment_gateway.updated',
      resourceType: 'payment_gateway',
      resourceId: body.provider,
      metadata: {
        provider: body.provider,
        enabled: result.gateway.enabled,
        mode: result.gateway.mode,
        targetMode,
        updatedSecretFields: result.updatedSecretFields,
        clearedSecretFields: result.clearedSecretFields,
        hasSettingsUpdate: Boolean(settings),
        storageStatus: result.storageStatus,
      },
      ipAddress: getAdminClientIp(req),
      userAgent: req.headers.get('user-agent') || undefined,
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        gateway: result.gateway,
        updatedSecretFields: result.updatedSecretFields,
        clearedSecretFields: result.clearedSecretFields,
        storageStatus: result.storageStatus,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireActiveSuperAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    const provider = req.nextUrl?.searchParams?.get('provider');
    if (!isManagedGatewayProvider(provider)) {
      return NextResponse.json(
        {
          error: 'Debes indicar ?provider=mercadopago|lemonsqueezy|stripe.',
          code: 'INVALID_PROVIDER',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    await deleteGatewayConfig(provider);

    await recordAuditLog({
      workspaceId: 'ws-founder',
      actorId: auth.actor.userId,
      actorEmail: auth.actor.email,
      action: 'admin.payment_gateway.deleted',
      resourceType: 'payment_gateway',
      resourceId: provider,
      metadata: { provider },
      ipAddress: getAdminClientIp(req),
      userAgent: req.headers.get('user-agent') || undefined,
    }).catch(() => {});

    return NextResponse.json(
      { success: true, provider },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    return handleError(err);
  }
}
