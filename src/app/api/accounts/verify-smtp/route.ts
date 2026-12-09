import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';
import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { SmtpMailer } from '@/core/mailers/SmtpMailer';
import { checkRateLimit } from '@/core/security/rateLimiter';

export async function POST(req: NextRequest) {
  try {
    const clientIp = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const rateCheck = checkRateLimit('verify-smtp', clientIp, 15, 10 * 60 * 1000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'Demasiados intentos de verificación SMTP. Esperá unos minutos e intentá nuevamente.' },
        { status: 429 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const auth = await authorizeWorkspaceRequest(req, { bodyWorkspaceId: body.workspaceId, fallbackWorkspaceId: 'ws-primary' });
    if (!auth.ok) return auth.response;
    const requestedWorkspaceId = auth.workspaceId;

    if (!accountId) {
      return NextResponse.json({ error: 'accountId is required' }, { status: 400 });
    }

    const fromById =
      typeof container.accountRepo?.getAccountById === 'function'
        ? await Promise.resolve(container.accountRepo.getAccountById(accountId))
        : undefined;
    const fromList =
      fromById ||
      (typeof container.accountRepo?.getAccounts === 'function'
        ? (await Promise.resolve(container.accountRepo.getAccounts(requestedWorkspaceId))).find(
            (a) => a.id === accountId
          )
        : undefined);

    if (!fromList) {
      return NextResponse.json({ error: 'Sender account not found' }, { status: 404 });
    }

    if (
      requestedWorkspaceId &&
      (fromList.workspaceId || 'ws-primary') !== requestedWorkspaceId
    ) {
      return NextResponse.json(
        { error: 'Sender account not found in this workspace' },
        { status: 404 }
      );
    }

    const isMockAccount =
      (fromList.smtpHost || '').includes('ethereal') ||
      fromList.smtpPass === 'demo-pass' ||
      fromList.smtpPass === 'demo-app-pass';

    if (isMockAccount && process.env.NODE_ENV === 'production') {
      return NextResponse.json({ success:false, error:'Reconnect this mailbox with real credentials' }, { status:409 });
    }
    if (isMockAccount) {
      return NextResponse.json({
        success: true,
        simulated: true,
        latencyMs: 0,
        email: fromList.email,
        smtpHost: fromList.smtpHost,
        smtpPort: fromList.smtpPort,
      });
    }

    if (!fromList.smtpHost?.trim()) {
      return NextResponse.json(
        { error: 'SMTP host is not configured for this mailbox' },
        { status: 400 }
      );
    }

    const result =
      typeof container.smtpMailer?.verify === 'function'
        ? await container.smtpMailer.verify(fromList)
        : await new SmtpMailer().verify(fromList);

    return NextResponse.json(
      {
        success: result.success,
        latencyMs: result.latencyMs,
        email: fromList.email,
        smtpHost: fromList.smtpHost,
        smtpPort: fromList.smtpPort,
        ...(result.error ? { error: result.error } : {}),
      },
      { status: result.success ? 200 : 422 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'SMTP verification error' },
      { status: 500 }
    );
  }
}
