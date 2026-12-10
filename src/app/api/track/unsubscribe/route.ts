import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { checkRateLimit } from '@/core/security/rateLimiter';
import { verifyUnsubscribeSignature } from '@/core/security/crypto';
import { markLeadUnsubscribed, normalizeEmail } from '@/core/security/suppression';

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
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; box-sizing: border-box; background: #F5F8F6; color: #14213D; }
          main { width: min(100%, 460px); box-sizing: border-box; padding: 32px; border: 1px solid #D6E2DC; border-radius: 12px; background: #FFFFFF; text-align: center; }
          .brand { margin: 0 0 16px; font-size: 14px; font-weight: 700; letter-spacing: -0.02em; color: #143326; text-transform: lowercase; }
          h1 { margin: 0 0 12px; font-size: 22px; color: #14213D; }
          p { margin: 0; color: #475D54; font-size: 15px; line-height: 1.6; }
          form { margin-top: 24px; }
          button { min-height: 44px; padding: 0 20px; border: 0; border-radius: 8px; background: #14213D; color: #FFFFFF; font: inherit; font-weight: 600; cursor: pointer; }
          button:hover { background: #1D2F54; }
          button:focus-visible { outline: 3px solid #0D9E59; outline-offset: 3px; }
        </style>
      </head>
      <body><main><div class="brand">sendípides</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${actionMarkup}</main></body>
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
        ? 'Confirm to exclude your address from all future sends managed through Sendípides, not just this campaign. This page has not changed your subscription.'
        : 'Confirma para excluir tu dirección de todos los futuros envíos gestionados mediante Sendípides, no solo de esta campaña. Esta página aún no ha cambiado tu suscripción.',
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
    if (!(await container.blocklistRepo.isBlocked(lead.email, lead.workspaceId))) {
      await container.blocklistRepo.addToBlocklist({
        workspaceId: lead.workspaceId || 'ws-primary',
        type: 'email',
        value: lead.email,
        reason: 'unsubscribed'
      });
    }

    const unsubscribedPrimary = markLeadUnsubscribed(lead);
    await container.leadRepo.updateLead(unsubscribedPrimary);

    // Propagate unsubscribe status across sibling leads with same email in the workspace
    if (typeof container.leadRepo.getLeads === 'function') {
      const targetWs = lead.workspaceId || 'ws-primary';
      const targetEmail = normalizeEmail(lead.email);
      const wsLeads = await Promise.resolve(container.leadRepo.getLeads(undefined, targetWs));
      for (const sibling of wsLeads) {
        if (
          sibling.id !== lead.id &&
          sibling.status !== 'unsubscribed' &&
          normalizeEmail(sibling.email) === targetEmail
        ) {
          await Promise.resolve(container.leadRepo.updateLead(markLeadUnsubscribed(sibling)));
        }
      }
    }

    container.webhookDispatcher
      .trigger('lead.unsubscribed', {
        leadId: lead.id,
        campaignId: lead.campaignId,
        email: lead.email
      }, lead.workspaceId || 'ws-primary')
      .catch((err: unknown) => {
        console.error('Failed to dispatch lead.unsubscribed webhook:', err);
      });

    return pageResponse(
      isEnglish ? 'Unsubscribe confirmed' : 'Baja confirmada',
      isEnglish
        ? 'Your address has been excluded from all future sends managed through Sendípides.'
        : 'Tu dirección quedó excluida de todos los futuros envíos gestionados mediante Sendípides.',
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
