import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { v4 as uuidv4 } from 'uuid';
import { WebhookItem } from '@/types';
import { validateWebhookUrl } from '@/core/security/ssrfValidator';
import { checkFeatureAccess } from '@/core/services/WorkspaceQuotaService';
import {
  authorizeWorkspaceRequest,
  isResourceWorkspaceAuthorized,
} from '@/core/security/workspaceAuth';

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeWorkspaceRequest(req, {
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const workspaceId = auth.workspaceId;
    if (workspaceId || auth.caller?.role !== 'super_admin') {
      const access = await checkFeatureAccess(workspaceId, 'webhooks');
      if (!access.allowed) {
        return NextResponse.json(access, { status: access.status });
      }
    }

    const list = await container.webhookRepo.getWebhooks(workspaceId);
    const scoped = workspaceId
      ? list.filter((wh) => (wh.workspaceId || 'ws-primary') === workspaceId)
      : list;
    return NextResponse.json(scoped.map(webhook => ({ ...webhook, secret: undefined, hasSecret: Boolean(webhook.secret) })));
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error fetching webhooks' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body?.workspaceId,
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;

    const workspaceId = auth.workspaceId || 'ws-primary';
    const access = await checkFeatureAccess(workspaceId, 'webhooks');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }

    if (!body.url) {
      return NextResponse.json({ error: 'Webhook url is required' }, { status: 400 });
    }

    const validation = await validateWebhookUrl(body.url, true);
    if (!validation.valid) {
      return NextResponse.json({ error: `Security Error: ${validation.reason}` }, { status: 400 });
    }

    const webhook: WebhookItem = {
      id: `wh-${uuidv4()}`,
      workspaceId,
      url: body.url,
      eventTypes: Array.isArray(body.eventTypes) && body.eventTypes.length > 0
        ? body.eventTypes
        : ['lead.replied', 'lead.bounced', 'lead.unsubscribed', 'email.sent'],
      isActive: body.isActive !== false,
      secret: body.secret,
      createdAt: new Date().toISOString()
    };

    await container.webhookRepo.saveWebhook(webhook);
    return NextResponse.json({ ...webhook, secret: undefined, hasSecret: Boolean(webhook.secret) }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error saving webhook' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await authorizeWorkspaceRequest(req, {
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Missing webhook id' }, { status: 400 });
    }

    if (auth.caller && auth.caller.role !== 'super_admin') {
      const list = await container.webhookRepo.getWebhooks();
      const target = list.find((wh) => wh.id === id);
      if (!target) {
        return NextResponse.json({ error: 'Webhook not found' }, { status: 404 });
      }
      if (!isResourceWorkspaceAuthorized(auth.caller, target.workspaceId)) {
        return NextResponse.json(
          { error: 'Forbidden: Webhook belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403 }
        );
      }
    }

    await container.webhookRepo.deleteWebhook(id);
    return NextResponse.json({ success: true, deletedId: id });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error deleting webhook' }, { status: 400 });
  }
}
