import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { AiSentimentTag } from '@/types';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';

const ALLOWED_SENTIMENTS = new Set<AiSentimentTag>([
  'interested',
  'meeting-booked',
  'not-interested',
  'out-of-office',
  'wrong-person',
]);

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body.workspaceId,
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;
    const workspaceId = auth.workspaceId || 'ws-primary';

    const threadId = typeof body.threadId === 'string' ? body.threadId.trim() : '';
    const hasUnread = typeof body.unread === 'boolean';
    const hasSentiment = body.sentiment !== undefined;

    if (!threadId || (!hasUnread && !hasSentiment)) {
      return NextResponse.json(
        { error: 'threadId and at least one of unread or sentiment are required' },
        { status: 400 }
      );
    }

    if (
      hasSentiment &&
      (typeof body.sentiment !== 'string' || !ALLOWED_SENTIMENTS.has(body.sentiment as AiSentimentTag))
    ) {
      return NextResponse.json({ error: 'Invalid sentiment tag' }, { status: 400 });
    }

    const threads = await container.threadRepo.getThreads(workspaceId);
    const target = threads.find((t) => t.id === threadId);
    if (!target) {
      return NextResponse.json(
        { error: 'Conversation thread not found in this workspace' },
        { status: 404 }
      );
    }

    const updated = {
      ...target,
      workspaceId: target.workspaceId || workspaceId,
      ...(hasUnread ? { unread: body.unread as boolean } : {}),
      ...(hasSentiment ? { sentiment: body.sentiment as AiSentimentTag } : {}),
    };

    await container.threadRepo.upsertThread(updated);

    return NextResponse.json({
      success: true,
      thread: updated,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update thread' },
      { status: 500 }
    );
  }
}
