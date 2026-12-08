import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/core/security/session';
import {
  applyVerifiedMercadoPagoPayment,
  getBillingErrorMessage,
  parseExternalReference,
  verifyAndFetchMercadoPagoResource,
} from '@/core/billing/billingActivation';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      provider?: string;
      paymentId?: string;
      workspaceId?: string;
    };

    const provider = body?.provider === 'mercadopago' ? 'mercadopago' : '';
    const paymentId = typeof body?.paymentId === 'string' ? body.paymentId.trim() : '';
    const workspaceId = typeof body?.workspaceId === 'string' ? body.workspaceId.trim() : '';

    if (provider !== 'mercadopago' || !paymentId || !workspaceId) {
      return NextResponse.json(
        {
          verified: false,
          error: 'Se requiere provider=mercadopago, paymentId y workspaceId.',
        },
        { status: 400 }
      );
    }

    // Enforce authentication, billing role, and workspace access
    const sessionCookie = req.cookies?.get?.(SESSION_COOKIE_NAME)?.value;
    const session = verifySessionToken(sessionCookie);
    const headerRole = req.headers.get('x-user-role')?.trim() || '';
    const effectiveRole = session?.role || headerRole;

    if (process.env.ENFORCE_SESSION_AUTH === 'true' && !session && !headerRole) {
      return NextResponse.json(
        { verified: false, error: 'Unauthorized: Valid session required' },
        { status: 401 }
      );
    }

    if (effectiveRole && effectiveRole !== 'admin' && effectiveRole !== 'super_admin') {
      return NextResponse.json(
        {
          verified: false,
          error: 'Solo los administradores pueden confirmar pagos del workspace.',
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
            verified: false,
            error: 'No tienes permiso para verificar pagos de este workspace.',
            code: 'FORBIDDEN_WORKSPACE_ACCESS',
          },
          { status: 403 }
        );
      }
    }

    const verified = await verifyAndFetchMercadoPagoResource(paymentId, 'payment');
    if (!verified.ok || !verified.data) {
      return NextResponse.json(
        {
          verified: false,
          error: verified.error || 'No se pudo verificar el pago en MercadoPago.',
        },
        { status: verified.statusCode }
      );
    }

    const parsedRef = parseExternalReference(verified.data.external_reference);
    if (!parsedRef.workspaceId || parsedRef.workspaceId !== workspaceId) {
      return NextResponse.json(
        {
          verified: false,
          error: 'El comprobante de pago no pertenece a este workspace.',
          code: 'FORBIDDEN_PAYMENT_WORKSPACE',
        },
        { status: 403 }
      );
    }

    const applyResult = await applyVerifiedMercadoPagoPayment(
      verified.data,
      'payment',
      'return_verify'
    );

    if (applyResult.statusCode && applyResult.statusCode >= 400) {
      return NextResponse.json(
        {
          verified: false,
          handled: false,
          status: applyResult.status,
          error: applyResult.error || 'El pago no pudo validarse.',
        },
        { status: applyResult.statusCode }
      );
    }

    const isApproved =
      applyResult.handled &&
      (applyResult.status === 'approved' || applyResult.status === 'authorized');

    return NextResponse.json({
      verified: isApproved,
      handled: applyResult.handled,
      ...(applyResult.duplicate ? { duplicate: true } : {}),
      status: applyResult.status || verified.data.status || 'pending',
      workspaceId: applyResult.workspaceId,
      workspace: applyResult.workspace,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { verified: false, error: getBillingErrorMessage(err) || 'Payment verification failed' },
      { status: 500 }
    );
  }
}
