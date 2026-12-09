import { NextRequest, NextResponse } from 'next/server';
import {
  getAdminClientIp,
  NO_STORE_HEADERS,
  requireActiveSuperAdminRequest,
} from '@/core/billing/adminGatewayAuth';
import {
  GatewayConfigError,
  isGatewayMode,
  isManagedGatewayProvider,
  testGatewayConnection,
} from '@/core/billing/paymentGatewayConfig';
import { recordAuditLog } from '@/core/security/auditLog';

export async function POST(req: NextRequest) {
  const auth = await requireActiveSuperAdminRequest(req);
  if (!auth.ok) return auth.response;

  try {
    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return NextResponse.json(
          { ok: false, error: 'Payload JSON inválido.', code: 'INVALID_JSON' },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { ok: false, error: 'Payload JSON inválido.', code: 'INVALID_JSON' },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (!isManagedGatewayProvider(body.provider)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Proveedor inválido. Usa mercadopago, lemonsqueezy o stripe.',
          code: 'INVALID_PROVIDER',
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    const mode = isGatewayMode(body.mode) ? body.mode : undefined;
    const secrets =
      body.secrets && typeof body.secrets === 'object' && !Array.isArray(body.secrets)
        ? (body.secrets as Record<string, string | undefined>)
        : undefined;
    const settings =
      body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)
        ? (body.settings as Record<string, unknown>)
        : undefined;

    const result = await testGatewayConnection({
      provider: body.provider,
      mode,
      secrets,
      settings,
    });

    // Audit test invocation without ever logging raw credentials
    await recordAuditLog({
      workspaceId: 'ws-founder',
      actorId: auth.actor.userId,
      actorEmail: auth.actor.email,
      action: 'admin.payment_gateway.tested',
      resourceType: 'payment_gateway',
      resourceId: body.provider,
      metadata: {
        provider: body.provider,
        mode: result.mode,
        ok: result.ok,
        detectedEnvironment: result.detectedEnvironment ?? 'unknown',
      },
      ipAddress: getAdminClientIp(req),
      userAgent: req.headers.get('user-agent') || undefined,
    }).catch(() => {});

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof GatewayConfigError) {
      return NextResponse.json(
        { ok: false, error: err.message, code: err.code },
        { status: err.status, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Error probando conexión con la pasarela.',
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
