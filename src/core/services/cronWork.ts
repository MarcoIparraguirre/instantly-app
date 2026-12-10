import { NextResponse } from 'next/server';
import { supabase } from '@/core/supabase/client';

export type CronJob = { resource_id: string; workspace_id: string; lease_id: string };
export async function runCronBatch(kind: 'dispatch' | 'inbox', workspace: string | null, processJob: (job: CronJob) => Promise<Response>) {
  const limit = 4;
  const { data, error } = await supabase.rpc('claim_cron_work', { p_kind:kind,p_workspace:workspace,p_count:limit });
  if (error) return NextResponse.json({success:false,error:'Work queue unavailable'},{status:503});
  const jobs: CronJob[] = data ?? [];
  const results = await Promise.all(jobs.map(async job => {
    let ok = false;
    let more = false;
    try {
      const response = await processJob(job);
      const outcome = await response.json();
      ok = response.ok && outcome.success === true;
      more = ok && outcome.moreDue === true;
    } catch { ok = false; }
    const finished = await supabase.rpc('finish_cron_work',{p_lease:job.lease_id,p_ok:ok,p_more:more});
    return {ok:ok && !finished.error && finished.data === true, more};
  }));
  const success = results.every(result => result.ok);
  return NextResponse.json({success,processed:jobs.length,failed:results.filter(result=>!result.ok).length,more:jobs.length===limit || results.some(result=>result.more)},
    {status:success?200:503});
}
