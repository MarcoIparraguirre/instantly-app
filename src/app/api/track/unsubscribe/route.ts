import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { checkRateLimit } from '@/core/security/rateLimiter';
import { verifyUnsubscribeSignature } from '@/core/security/crypto';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function pageResponse(
  title: string,
  message: string,
  status = 200,
  action?: string,
  isEnglish = false
) {
  const actionMarkup = action
    ? `<form method="post" action="${escapeHtml(action)}">
        <button type="submit">${isEnglish ? 'Confirm unsubscribe' : 'Confirmar baja'}</button>
      </form>`
    : '';
  const html = `<!doctype html>
    <html lang="${isEnglish ? 'en' : 'es'}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${escapeHtml(title)}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; box-sizing: border-box; background: #f8fafc; color: #1e293b; }
          main { width: min(100%, 460px); box-sizing: border-box; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; text-align: center; }
          h1 { margin: 0 0 12px; font-size: 22px; color: #0f172a; }
          p { margin: 0; color: #475569; font-size: 15px; line-height: 1.6; }
          form { margin-top: 24px; }
          button { min-height: 44px; padding: 0 20px; border: 0; border-radius: 6px; background: #14213d; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
          button:focus-visible { outline: 3px solid #6b9b75; outline-offset: 3px; }
        </style>
      </head>
      <body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${actionMarkup}</main></body>
    </html>`;

  return new NextResponse(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    }
  });
}

async function getRequestParameters(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  let formData: FormData | undefined;
  if (
    req.method === 'POST' &&
    req.headers.get('content-type')?.includes('application/x-www-form-urlencoded')
  ) {
    formData = await req.formData();
  }

  return {
    leadId: searchParams.get('leadId') || formData?.get('leadId')?.toString() || '',
    campaignId: searchParams.get('campaignId') || formData?.get('campaignId')?.toString() || '',
    sig: searchParams.get('sig') || formData?.get('sig')?.toString() || ''
  };
}

export async function GET(req: NextRequest) {
  const isEnglish = req.headers.get('accept-language')?.toLowerCase().startsWith('en') ?? false;
  try {
    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const rateCheck = checkRateLimit('track-unsub-get', clientIp, 60, 60 * 1000);
    if (!rateCheck.allowed) {
      return new NextResponse('Too Many Requests', { status: 429 });
    }

    const { leadId, campaignId, sig } = await getRequestParameters(req);
    if (!leadId || !campaignId) {
      return pageResponse(
        isEnglish ? 'Invalid unsubscribe link' : 'Enlace de baja no válido',
        isEnglish
          ? 'This link is incomplete. No changes were made.'
          : 'El enlace está incompleto. No se realizaron cambios.',
        400,
        undefined,
        isEnglish
      );
    }

    if (!verifyUnsubscribeSignature(sig, leadId, campaignId)) {
      return pageResponse(
        isEnglish ? 'Invalid unsubscribe link' : 'Enlace de baja no válido',
        isEnglish
          ? 'We could not verify this request. No changes were made.'
          : 'No pudimos verificar la solicitud. No se realizaron cambios.',
        403,
        undefined,
        isEnglish
      );
    }

    const lead = await container.leadRepo.getLeadById(leadId);
    if (!lead || lead.campaignId !== campaignId) {
      return pageResponse(
        isEnglish ? 'Invalid unsubscribe link' : 'Enlace de baja no válido',
        isEnglish
          ? 'We could not verify this request. No changes were made.'
          : 'No pudimos verificar la solicitud. No se realizaron cambios.',
        404,
        undefined,
        isEnglish
      );
    }

    const params = new URLSearchParams({
      leadId: lead.id,
      campaignId: lead.campaignId,
      sig
    });
    const action = `${new URL(req.url).pathname}?${params.toString()}`;
    return pageResponse(
      isEnglish ? 'Confirm your unsubscribe request' : 'Confirma tu solicitud de baja',
      isEnglish
        ? 'Confirm to exclude your address from all future sends managed through MiSender, not just this campaign. This page has not changed your subscription.'
        : 'Confirma para excluir tu dirección de todos los futuros envíos gestionados mediante MiSender, no solo de esta campaña. Esta página aún no ha cambiado tu suscripción.',
      200,
      action,
      isEnglish
    );
  } catch (err: unknown) {
    console.error('Error preparing unsubscribe confirmation:', err);
    return pageResponse(
      isEnglish ? 'Unable to prepare unsubscribe request' : 'No pudimos preparar la solicitud de baja',
      isEnglish
        ? 'A temporary error occurred. No changes were made; please try again shortly.'
        : 'Ocurrió un error temporal. No se realizaron cambios; intenta nuevamente en unos momentos.',
      500,
      undefined,
      isEnglish
    );
  }
}

export async function POST(req: NextRequest) {
  const isEnglish = req.headers.get('accept-language')?.toLowerCase().startsWith('en') ?? false;
  try {
    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const rateCheck = checkRateLimit('track-unsub', clientIp, 30, 60 * 1000);
    if (!rateCheck.allowed) {
      return new NextResponse('Too Many Requests', { status: 429 });
    }

    const { leadId, campaignId, sig } = await getRequestParameters(req);
    if (!leadId || !campaignId) {
      return pageResponse(
        isEnglish ? 'Invalid unsubscribe request' : 'Solicitud de baja no válida',
        isEnglish
          ? 'This request is incomplete. No changes were made.'
          : 'La solicitud está incompleta. No se realizaron cambios.',
        400,
        undefined,
        isEnglish
      );
    }

    if (!verifyUnsubscribeSignature(sig, leadId, campaignId)) {
      return pageResponse(
        isEnglish ? 'Invalid unsubscribe request' : 'Solicitud de baja no válida',
        isEnglish
          ? 'We could not verify this request. No changes were made.'
          : 'No pudimos verificar la solicitud. No se realizaron cambios.',
        403,
        undefined,
        isEnglish
      );
    }

    const lead = await container.leadRepo.getLeadById(leadId);
    if (!lead || lead.campaignId !== campaignId) {
      return pageResponse(
        isEnglish ? 'Invalid unsubscribe request' : 'Solicitud de baja no válida',
        isEnglish
          ? 'We could not verify this request. No changes were made.'
          : 'No pudimos verificar la solicitud. No se realizaron cambios.',
        404,
        undefined,
        isEnglish
      );
    }

    // Record global suppression first so a storage error cannot leave the lead marked unsubscribed without blocklist entry
    if (!(await container.blocklistRepo.isBlocked(lead.email))) {
      await container.blocklistRepo.addToBlocklist({
        workspaceId: lead.workspaceId || 'ws-primary',
        type: 'email',
        value: lead.email,
        reason: 'unsubscribed'
      });
    }

    lead.status = 'unsubscribed';
    if (lead.customVariables) {
      if ('ESTADO' in lead.customVariables) {
        lead.customVariables = { ...lead.customVariables, ESTADO: 'Desuscrito' };
      } else if ('Estado' in lead.customVariables) {
        lead.customVariables = { ...lead.customVariables, Estado: 'Desuscrito' };
      }
    }
    await container.leadRepo.updateLead(lead);

    container.webhookDispatcher
      .trigger('lead.unsubscribed', {
        leadId: lead.id,
        campaignId: lead.campaignId,
        email: lead.email
      })
      .catch((err: unknown) => {
        console.error('Failed to dispatch lead.unsubscribed webhook:', err);
      });

    return pageResponse(
      isEnglish ? 'Unsubscribe confirmed' : 'Baja confirmada',
      isEnglish
        ? 'Your address has been excluded from all future sends managed through MiSender.'
        : 'Tu dirección quedó excluida de todos los futuros envíos gestionados mediante MiSender.',
      200,
      undefined,
      isEnglish
    );
  } catch (err: unknown) {
    console.error('Error processing unsubscribe:', err);
    return pageResponse(
      isEnglish ? 'Unable to process unsubscribe request' : 'No pudimos procesar la solicitud de baja',
      isEnglish
        ? 'A temporary error occurred. Please try again shortly.'
        : 'Ocurrió un error temporal. Por favor intenta nuevamente en unos momentos.',
      500,
      undefined,
      isEnglish
    );
  }
}
