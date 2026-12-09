import { NextRequest, NextResponse } from 'next/server';
import { authorizeCronRequest } from '@/core/security/cronAuth';
import { container } from '@/core/container';



async function handleCronWarmup(req: NextRequest) {
  const auth = authorizeCronRequest(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, error: auth.error }, { status: 401 });
  }

  try {
    const url = new URL(req.url);
    const resetDaily = url.searchParams.get('resetDaily') === 'true';

    if (process.env.NODE_ENV === 'production') {
      const { supabase } = await import('@/core/supabase/client');
      const { error } = await supabase.rpc('reset_warmup_day');
      if (error) throw new Error('Could not advance the warmup day');
    } else if (resetDaily) {
      const accounts = await container.accountRepo.getAccounts();
      if (accounts.length > 0) {
        const resetAccounts = accounts.map((acc) => ({
          ...acc,
          sentToday: 0,
          warmupToday: 0
        }));

        if (typeof container.accountRepo.saveAccounts === 'function') {
          await container.accountRepo.saveAccounts(resetAccounts);
        } else {
          for (const acc of resetAccounts) {
            await container.accountRepo.saveAccount(acc);
          }
        }
      }
    }

    const warmupResult = await container.warmupService.runWarmupRound();

    const failed = warmupResult.logs?.some(log => log.fromEmail !== 'N/A' && (log.status === 'error' || log.replyStatus === 'error'));
    return NextResponse.json({
      success: !failed,
      timestamp: new Date().toISOString(),
      resetDaily,
      warmupResult
    }, { status: failed ? 503 : 200 });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Cron warmup failed' },
      { status: 500 }
    );
  }
}

export async function GET(_req?: NextRequest) {
  return NextResponse.json({ error: 'POST required' }, { status: 405, headers: { Allow: 'POST' } });
}

export async function POST(req: NextRequest) {
  return handleCronWarmup(req);
}
