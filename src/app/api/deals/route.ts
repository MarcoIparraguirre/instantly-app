import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { v4 as uuidv4 } from 'uuid';
import { Deal } from '@/types';
import { checkFeatureAccess } from '@/core/services/WorkspaceQuotaService';

function resolveWorkspaceId(req: NextRequest, body?: Record<string, unknown>): string | undefined {
  const { searchParams } = new URL(req.url);
  const queryWs = searchParams.get('workspaceId')?.trim();
  if (queryWs) return queryWs;
  if (body && typeof body.workspaceId === 'string' && body.workspaceId.trim()) {
    return body.workspaceId.trim();
  }
  return req.headers.get('x-workspace-id')?.trim() || undefined;
}

export async function GET(req: NextRequest) {
  try {
    const workspaceId = resolveWorkspaceId(req);
    const access = await checkFeatureAccess(workspaceId, 'crm');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }
    const deals = await container.dealRepo.getDeals(workspaceId);
    return NextResponse.json(deals);
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error fetching deals' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const workspaceId = resolveWorkspaceId(req, body) || 'ws-primary';
    const access = await checkFeatureAccess(workspaceId, 'crm');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }
    const deal: Deal = {
      id: body.id || `deal-${uuidv4()}`,
      workspaceId,
      leadId: body.leadId || '',
      contactName: body.contactName,
      contactEmail: body.contactEmail,
      companyName: body.companyName || '',
      title: body.title || `${body.companyName || body.contactName} Deal`,
      value: Number(body.value) || 0,
      stage: body.stage || 'positive',
      daysInactive: 0,
      createdAt: new Date().toISOString()
    };

    await container.dealRepo.saveDeal(deal);
    return NextResponse.json(deal, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error creating deal' }, { status: 400 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.id) {
      return NextResponse.json({ error: 'Deal id is required' }, { status: 400 });
    }
    let resolvedWorkspaceId = resolveWorkspaceId(req, body);
    if (!resolvedWorkspaceId && typeof container.dealRepo.getDealById === 'function') {
      const existing = await container.dealRepo.getDealById(body.id);
      resolvedWorkspaceId = existing?.workspaceId;
    }
    const access = await checkFeatureAccess(resolvedWorkspaceId || 'ws-primary', 'crm');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }
    const dealToUpdate: Deal = {
      ...body,
      workspaceId: resolvedWorkspaceId || 'ws-primary'
    };
    await container.dealRepo.updateDeal(dealToUpdate);
    return NextResponse.json({ success: true, deal: dealToUpdate });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error updating deal' }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    }
    await container.dealRepo.deleteDeal(id);
    return NextResponse.json({ success: true, deletedId: id });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error deleting deal' }, { status: 400 });
  }
}
