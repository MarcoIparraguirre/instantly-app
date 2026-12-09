import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { v4 as uuidv4 } from 'uuid';
import { DnsAuditResult, DnsCheckItem, SenderAccount } from '@/types';
import { maskCredential } from '@/core/security/crypto';
import { checkAccountQuota } from '@/core/services/WorkspaceQuotaService';
import { buildDnsChecksFromAudit } from '@/core/services/DnsCheckerService';
import {
  authorizeWorkspaceRequest,
  isResourceWorkspaceAuthorized,
} from '@/core/security/workspaceAuth';

const ALLOWED_ACCOUNT_STATUSES = new Set<SenderAccount['status']>([
  'active',
  'warmup',
  'paused',
  'error',
]);

async function runSafeDnsAudit(
  domain: string,
  dkimSelector: string
): Promise<DnsAuditResult | null> {
  const checker = (container as unknown as {
    dnsChecker?: { auditDomain?: (d: string, sel?: string) => Promise<DnsAuditResult> };
  })?.dnsChecker;
  if (typeof checker?.auditDomain !== 'function') {
    return null;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 3500);
    });
    return await Promise.race([checker.auditDomain(domain, dkimSelector), timeoutPromise]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function resolveRequestedWorkspaceId(
  req: NextRequest,
  body?: Record<string, unknown>
): string | undefined {
  const { searchParams } = new URL(req.url);
  const queryWs = searchParams.get('workspaceId')?.trim();
  if (queryWs) return queryWs;
  if (body && typeof body.workspaceId === 'string' && body.workspaceId.trim()) {
    return body.workspaceId.trim();
  }
  const headerWs = req.headers.get('x-workspace-id')?.trim();
  return headerWs || undefined;
}

export async function GET(req: NextRequest) {
  const auth = await authorizeWorkspaceRequest(req, {
    allowUnscopedForSuperAdmin: true,
  });
  if (!auth.ok) return auth.response;

  const accounts = await Promise.resolve(container.accountRepo.getAccounts(auth.workspaceId));
  const safeAccounts = accounts.map((a) => ({
    ...a,
    smtpPass: maskCredential(a.smtpPass),
  }));
  return NextResponse.json(safeAccounts);
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body.workspaceId,
      fallbackWorkspaceId: 'ws-primary',
    });
    if (!auth.ok) return auth.response;

    const rawEmail = typeof body.email === 'string' ? body.email : '';

    if (!rawEmail.trim()) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 });
    }

    const targetWorkspaceId = auth.workspaceId || 'ws-primary';
    const cleanEmail = rawEmail.trim().toLowerCase();
    const existingAccounts = await Promise.resolve(
      container.accountRepo.getAccounts(targetWorkspaceId)
    );
    const existingAccount = existingAccounts.find(
      (a) => (body.id && a.id === body.id) || a.email.toLowerCase().trim() === cleanEmail
    );

    if (!existingAccount) {
      const quota = await checkAccountQuota(targetWorkspaceId, 1);
      if (!quota.allowed) {
        return NextResponse.json(quota, { status: quota.status });
      }
    }

    const smtpHostInput = typeof body.smtpHost === 'string' ? body.smtpHost : '';
    const isGoogle =
      smtpHostInput.toLowerCase().includes('gmail') || cleanEmail.includes('@gmail.com');
    const isMicrosoft =
      smtpHostInput.toLowerCase().includes('outlook') ||
      smtpHostInput.toLowerCase().includes('office');
    const provider: SenderAccount['provider'] = isGoogle
      ? 'google'
      : isMicrosoft
        ? 'microsoft'
        : 'smtp';

    const rawPass = typeof body.smtpPass === 'string' ? body.smtpPass : '';
    const isMaskedPass = !rawPass || rawPass === '••••••••' || rawPass === '********';
    const resolvedPass = isMaskedPass && existingAccount ? existingAccount.smtpPass : rawPass;

    let healthScore = existingAccount?.healthScore;
    let dnsChecks: DnsCheckItem[] = existingAccount?.dnsChecks ?? [];

    if (body.skipDnsAudit !== true && cleanEmail.includes('@')) {
      const domain = cleanEmail.split('@')[1]?.trim();
      if (domain) {
        const dkimSelector =
          typeof body.dkimSelector === 'string' && body.dkimSelector.trim()
            ? body.dkimSelector.trim()
            : isMicrosoft
              ? 'selector1'
              : 'google';
        const audit = await runSafeDnsAudit(domain, dkimSelector);
        if (audit) {
          healthScore = audit.overallHealth;
          dnsChecks = buildDnsChecksFromAudit(audit, provider);
        }
      }
    }

    const newAccount: SenderAccount = {
      id:
        (typeof body.id === 'string' && body.id.trim()) ||
        existingAccount?.id ||
        uuidv4(),
      workspaceId: targetWorkspaceId,
      name:
        (typeof body.name === 'string' && body.name.trim()) ||
        existingAccount?.name ||
        (isGoogle ? 'Gmail Mailbox' : 'Outbound Mailbox'),
      email: rawEmail.trim(),
      provider,
      smtpHost:
        smtpHostInput.trim() ||
        existingAccount?.smtpHost ||
        (isGoogle ? 'smtp.gmail.com' : 'smtp.office365.com'),
      smtpPort: Number(body.smtpPort) || existingAccount?.smtpPort || 587,
      smtpUser:
        (typeof body.smtpUser === 'string' && body.smtpUser.trim()) ||
        existingAccount?.smtpUser ||
        rawEmail.trim(),
      smtpPass: resolvedPass,
      dailyLimit: Number(body.dailyLimit) || existingAccount?.dailyLimit || 50,
      sentToday: existingAccount?.sentToday ?? 0,
      status: existingAccount?.status ?? 'active',
      warmupEnabled:
        typeof body.warmupEnabled === 'boolean'
          ? body.warmupEnabled
          : (existingAccount?.warmupEnabled ?? true),
      warmupToday: existingAccount?.warmupToday ?? 0,
      warmupTotal: existingAccount?.warmupTotal ?? 0,
      warmupRescueRate: existingAccount?.warmupRescueRate,
      warmupRampDay: existingAccount?.warmupRampDay,
      warmupNetworkOptIn: existingAccount?.warmupNetworkOptIn ?? true,
      healthScore,
      dnsChecks,
      bounceCount: existingAccount?.bounceCount ?? 0,
      totalSent: existingAccount?.totalSent ?? 0,
      pausedReason: existingAccount?.pausedReason ?? null,
      lastUsedAt: existingAccount?.lastUsedAt ?? null,
    };

    await Promise.resolve(container.accountRepo.saveAccount(newAccount));
    return NextResponse.json(
      {
        ...newAccount,
        smtpPass: maskCredential(newAccount.smtpPass),
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save account' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const auth = await authorizeWorkspaceRequest(req, {
      bodyWorkspaceId: body.workspaceId,
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const id = typeof body.id === 'string' ? body.id.trim() : '';
    if (!id) {
      return NextResponse.json({ error: 'Account ID required' }, { status: 400 });
    }

    const requestedWorkspaceId = resolveRequestedWorkspaceId(req, body) || auth.workspaceId;
    const byId =
      typeof container.accountRepo.getAccountById === 'function'
        ? await Promise.resolve(container.accountRepo.getAccountById(id))
        : undefined;
    const existing =
      byId ||
      (await Promise.resolve(container.accountRepo.getAccounts(requestedWorkspaceId))).find(
        (a) => a.id === id
      );

    if (!existing) {
      return NextResponse.json({ error: 'Sender account not found' }, { status: 404 });
    }

    if (!isResourceWorkspaceAuthorized(auth.caller, existing.workspaceId)) {
      return NextResponse.json(
        { error: 'Forbidden: Sender account belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
        { status: 403 }
      );
    }

    if (
      requestedWorkspaceId &&
      (existing.workspaceId || 'ws-primary') !== requestedWorkspaceId
    ) {
      return NextResponse.json(
        { error: 'Sender account not found in this workspace' },
        { status: 404 }
      );
    }

    let nextStatus = existing.status;
    if (body.status !== undefined) {
      if (
        typeof body.status !== 'string' ||
        !ALLOWED_ACCOUNT_STATUSES.has(body.status as SenderAccount['status'])
      ) {
        return NextResponse.json({ error: 'Invalid account status' }, { status: 400 });
      }
      nextStatus = body.status as SenderAccount['status'];
    }

    let nextDailyLimit = existing.dailyLimit;
    if (body.dailyLimit !== undefined) {
      const parsedLimit = Number(body.dailyLimit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 2000) {
        return NextResponse.json(
          { error: 'dailyLimit must be an integer between 1 and 2000' },
          { status: 400 }
        );
      }
      nextDailyLimit = parsedLimit;
    }

    const rawPass = typeof body.smtpPass === 'string' ? body.smtpPass : '';
    const shouldUpdatePass =
      rawPass.trim().length > 0 && rawPass !== '••••••••' && rawPass !== '********';

    const nextPausedReason =
      body.pausedReason !== undefined
        ? (body.pausedReason === null ? null : String(body.pausedReason))
        : nextStatus === 'active'
          ? null
          : existing.pausedReason ?? null;

    const updated: SenderAccount = {
      ...existing,
      workspaceId: existing.workspaceId || requestedWorkspaceId || 'ws-primary',
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name,
      dailyLimit: nextDailyLimit,
      warmupEnabled:
        typeof body.warmupEnabled === 'boolean' ? body.warmupEnabled : existing.warmupEnabled,
      warmupNetworkOptIn:
        typeof body.warmupNetworkOptIn === 'boolean'
          ? body.warmupNetworkOptIn
          : existing.warmupNetworkOptIn,
      status: nextStatus,
      pausedReason: nextPausedReason,
      dnsChecks: Array.isArray(body.dnsChecks)
        ? (body.dnsChecks as DnsCheckItem[])
        : existing.dnsChecks,
      healthScore:
        typeof body.healthScore === 'number' && Number.isFinite(body.healthScore)
          ? body.healthScore
          : existing.healthScore,
      smtpHost:
        typeof body.smtpHost === 'string' && body.smtpHost.trim()
          ? body.smtpHost.trim()
          : existing.smtpHost,
      smtpPort:
        typeof body.smtpPort === 'number' && Number.isFinite(body.smtpPort)
          ? body.smtpPort
          : existing.smtpPort,
      smtpUser:
        typeof body.smtpUser === 'string' && body.smtpUser.trim()
          ? body.smtpUser.trim()
          : existing.smtpUser,
      smtpPass: shouldUpdatePass ? rawPass : existing.smtpPass,
    };

    await Promise.resolve(container.accountRepo.saveAccount(updated));
    return NextResponse.json({
      ...updated,
      smtpPass: maskCredential(updated.smtpPass),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update account' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await authorizeWorkspaceRequest(req, {
      allowUnscopedForSuperAdmin: true,
    });
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Account ID required' }, { status: 400 });
    }

    const requestedWorkspaceId = resolveRequestedWorkspaceId(req) || auth.workspaceId;
    const force = searchParams.get('force') === 'true';

    const byId =
      typeof container.accountRepo.getAccountById === 'function'
        ? await Promise.resolve(container.accountRepo.getAccountById(id))
        : undefined;
    const existing =
      byId ||
      (await Promise.resolve(container.accountRepo.getAccounts(requestedWorkspaceId))).find(
        (a) => a.id === id
      );

    if (!existing) {
      return NextResponse.json({ error: 'Sender account not found' }, { status: 404 });
    }

    if (!isResourceWorkspaceAuthorized(auth.caller, existing.workspaceId)) {
      return NextResponse.json(
        { error: 'Forbidden: Sender account belongs to another workspace', code: 'FORBIDDEN_WORKSPACE_ACCESS' },
        { status: 403 }
      );
    }

    if (
      requestedWorkspaceId &&
      (existing.workspaceId || 'ws-primary') !== requestedWorkspaceId
    ) {
      return NextResponse.json(
        { error: 'Sender account not found in this workspace' },
        { status: 404 }
      );
    }

    const targetWorkspaceId = existing.workspaceId || requestedWorkspaceId || 'ws-primary';
    const hasCampaignRepo = typeof container.campaignRepo?.getCampaigns === 'function';

    if (hasCampaignRepo) {
      const wsCampaigns = await Promise.resolve(
        container.campaignRepo.getCampaigns(targetWorkspaceId)
      );

      if (!force) {
        const wsAccounts = await Promise.resolve(
          container.accountRepo.getAccounts(targetWorkspaceId)
        );
        const activeMatches = wsCampaigns.filter(
          (c) =>
            c.status === 'active' &&
            ((c.senderAccountIds || []).includes(id) ||
              ((c.senderAccountIds || []).length === 0 && wsAccounts.length <= 1))
        );
        if (activeMatches.length > 0) {
          return NextResponse.json(
            {
              error: 'La casilla está asignada a secuencias activas.',
              code: 'ACCOUNT_IN_ACTIVE_CAMPAIGNS',
              activeCampaigns: activeMatches.map((c) => ({ id: c.id, name: c.name })),
            },
            { status: 409 }
          );
        }
      }

      await Promise.resolve(container.accountRepo.deleteAccount(id));

      if (typeof container.campaignRepo.saveCampaign === 'function') {
        for (const camp of wsCampaigns) {
          if ((camp.senderAccountIds || []).includes(id)) {
            await Promise.resolve(
              container.campaignRepo.saveCampaign({
                ...camp,
                senderAccountIds: camp.senderAccountIds.filter((accId) => accId !== id),
              })
            );
          }
        }
      }

      return NextResponse.json({ success: true, id });
    }

    await Promise.resolve(container.accountRepo.deleteAccount(id));
    return NextResponse.json({ success: true, id });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete account' },
      { status: 500 }
    );
  }
}