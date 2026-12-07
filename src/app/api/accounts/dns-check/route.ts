import { NextRequest, NextResponse } from 'next/server';
import { container } from '@/core/container';
import { buildDnsChecksFromAudit } from '@/core/services/DnsCheckerService';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const domain = typeof body.domain === 'string' ? body.domain.trim() : '';
    if (!domain) {
      return NextResponse.json({ error: 'Domain is required' }, { status: 400 });
    }

    const dkimSelector = typeof body.selector === 'string' && body.selector.trim()
      ? body.selector.trim()
      : 'google';
    const audit = await container.dnsChecker.auditDomain(domain, dkimSelector);

    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const requestedWorkspaceId =
      (typeof body.workspaceId === 'string' && body.workspaceId.trim()) ||
      req.headers.get('x-workspace-id')?.trim() ||
      undefined;

    if (accountId) {
      const byId =
        typeof container.accountRepo?.getAccountById === 'function'
          ? await Promise.resolve(container.accountRepo.getAccountById(accountId))
          : undefined;
      const existing =
        byId ||
        (typeof container.accountRepo?.getAccounts === 'function'
          ? (await Promise.resolve(container.accountRepo.getAccounts(requestedWorkspaceId))).find(
              (a) => a.id === accountId
            )
          : undefined);

      if (!existing) {
        return NextResponse.json({ error: 'Sender account not found' }, { status: 404 });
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

      const dnsChecks = buildDnsChecksFromAudit(audit, existing.provider);
      await Promise.resolve(
        container.accountRepo.saveAccount({
          ...existing,
          healthScore: audit.overallHealth,
          dnsChecks,
        })
      );

      return NextResponse.json({
        ...audit,
        dnsChecks,
        persisted: true,
      });
    }

    const dnsChecks = buildDnsChecksFromAudit(audit);
    return NextResponse.json({
      ...audit,
      dnsChecks,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'DNS check failed' },
      { status: 500 }
    );
  }
}
