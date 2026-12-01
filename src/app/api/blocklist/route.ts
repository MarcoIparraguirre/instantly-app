import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';

function resolveWorkspaceId(req: NextRequest, body?: Record<string, unknown>): string {
  const { searchParams } = new URL(req.url);
  const queryWs = searchParams.get('workspaceId')?.trim();
  if (queryWs) return queryWs;
  if (body && typeof body.workspaceId === 'string' && body.workspaceId.trim()) {
    return body.workspaceId.trim();
  }
  const headerWs = req.headers.get('x-workspace-id')?.trim();
  return headerWs || 'ws-primary';
}

export async function GET(req: NextRequest) {
  try {
    const workspaceId = resolveWorkspaceId(req);
    const list = await container.blocklistRepo.getBlocklist(workspaceId);
    return NextResponse.json(list);
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error fetching blocklist' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const rawValue = typeof body?.value === 'string' ? body.value.trim().toLowerCase() : '';
    if (!rawValue) {
      return NextResponse.json({ error: 'value is required' }, { status: 400 });
    }
    const workspaceId = resolveWorkspaceId(req, body);
    const type = body?.type === 'domain' || (!body?.type && !rawValue.includes('@')) ? 'domain' : 'email';
    const reason =
      body?.reason === 'unsubscribed' ||
      body?.reason === 'bounced' ||
      body?.reason === 'spam_complaint'
        ? body.reason
        : 'manual';

    const item = await container.blocklistRepo.addToBlocklist({
      workspaceId,
      type,
      value: rawValue,
      reason
    });
    return NextResponse.json(item, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error adding to blocklist' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Missing id parameter' }, { status: 400 });
    }
    const workspaceId = resolveWorkspaceId(req);
    const existingInWorkspace = await container.blocklistRepo.getBlocklist(workspaceId);
    const target = existingInWorkspace.find(item => item.id === id);
    if (!target) {
      return NextResponse.json(
        { error: 'Blocklist entry not found in this workspace' },
        { status: 404 }
      );
    }
    await container.blocklistRepo.removeFromBlocklist(id, workspaceId);
    return NextResponse.json({ success: true, deletedId: id, workspaceId });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error removing from blocklist' },
      { status: 400 }
    );
  }
}
