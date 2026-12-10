import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { v4 as uuidv4 } from 'uuid';
import { Deal } from '@/types';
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
      const access = await checkFeatureAccess(workspaceId, 'crm');
      if (!access.allowed) {
        return NextResponse.json(access, { status: access.status });
      }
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
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body?.workspaceId,
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;

    const workspaceId = auth.workspaceId || 'ws-primary';
    const access = await checkFeatureAccess(workspaceId, 'crm');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }
    const deal: Deal = {
      id: `deal-${uuidv4()}`,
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
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body?.workspaceId,
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const existing =
      typeof container.dealRepo.getDealById === 'function'
        ? await container.dealRepo.getDealById(body.id)
        : undefined;
    if (existing && !isResourceWorkspaceAuthorized(auth.caller, existing.workspaceId)) {
      return NextResponse.json(
        { error: 'Forbidden: Deal belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
        { status: 403 }
      );
    }

    const resolvedWorkspaceId = existing?.workspaceId || auth.workspaceId || 'ws-primary';
    const access = await checkFeatureAccess(resolvedWorkspaceId, 'crm');
    if (!access.allowed) {
      return NextResponse.json(access, { status: access.status });
    }
    const dealToUpdate: Deal = {
      ...body,
      workspaceId: resolvedWorkspaceId
    };
    await container.dealRepo.updateDeal(dealToUpdate);
    return NextResponse.json({ success: true, deal: dealToUpdate });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error updating deal' }, { status: 400 });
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
      return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    }

    if (auth.caller && auth.caller.role !== 'super_admin' && typeof container.dealRepo.getDealById === 'function') {
      const existing = await container.dealRepo.getDealById(id);
      if (existing && !isResourceWorkspaceAuthorized(auth.caller, existing.workspaceId)) {
        return NextResponse.json(
          { error: 'Forbidden: Deal belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
          { status: 403 }
        );
      }
    }

    await container.dealRepo.deleteDeal(id);
    return NextResponse.json({ success: true, deletedId: id });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error deleting deal' }, { status: 400 });
  }
}
