import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body.workspaceId,
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;
    const workspaceId = auth.workspaceId || 'ws-primary';

    const threadId = typeof body.threadId === 'string' ? body.threadId.trim() : '';
    const replyBody = typeof body.body === 'string' ? body.body.trim() : '';

    if (!threadId || !replyBody) {
      return NextResponse.json(
        { error: 'threadId and reply body are required' },
        { status: 400 }
      );
    }

    const threads = await container.threadRepo.getThreads(workspaceId);
    const thread = threads.find(t => t.id === threadId);
    if (!thread) {
      return NextResponse.json(
        { error: 'Conversation thread not found in this workspace' },
        { status: 404 }
      );
    }

    if (
      typeof container.blocklistRepo?.isBlocked === 'function' &&
      (await container.blocklistRepo.isBlocked(thread.leadEmail, thread.workspaceId))
    ) {
      return NextResponse.json(
        {
          error:
            'This recipient is on the global suppression list and cannot receive replies.',
          code: 'SUPPRESSED_RECIPIENT'
        },
        { status: 409 }
      );
    }

    const accounts = await container.accountRepo.getAccounts(workspaceId);
    const sender =
      accounts.find(a => a.id === thread.senderAccountId) ||
      accounts.find(a => a.email.toLowerCase() === thread.messages[0]?.recipient?.toLowerCase()) ||
      accounts[0];

    if (!sender) {
      return NextResponse.json(
        { error: 'No active sender mailbox configured in this workspace' },
        { status: 400 }
      );
    }

    const subjectBase = thread.messages[0]?.subject || 'Follow up';
    const subject = /^re:/i.test(subjectBase) ? subjectBase : `Re: ${subjectBase}`;

    const isMockAccount =
      sender.smtpHost.includes('ethereal') ||
      sender.smtpPass === 'demo-pass' ||
      sender.smtpPass === 'demo-app-pass';
    const mailer = isMockAccount ? container.simulatedMailer : container.smtpMailer;

    const sendResult = await mailer.send(sender, {
      from: sender.email,
      fromName: sender.name,
      to: thread.leadEmail,
      subject,
      body: replyBody
    });

    if (!sendResult.success) {
      return NextResponse.json(
        { error: sendResult.error || 'SMTP reply delivery failed' },
        { status: 502 }
      );
    }

    const nowIso = new Date().toISOString();
    const newMessage = {
      id: sendResult.messageId || `msg-${Date.now()}`,
      sender: sender.email,
      recipient: thread.leadEmail,
      subject,
      body: replyBody,
      timestamp: nowIso,
      isIncoming: false
    };

    const updatedThread = {
      ...thread,
      unread: false,
      lastMessageSnippet: replyBody.slice(0, 140),
      lastActivityAt: nowIso,
      messages: [...thread.messages, newMessage]
    };

    await container.threadRepo.upsertThread(updatedThread);

    return NextResponse.json({
      success: true,
      mode: sendResult.mode,
      messageId: sendResult.messageId,
      message: newMessage,
      thread: updatedThread
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to send reply' },
      { status: 500 }
    );
  }
}
