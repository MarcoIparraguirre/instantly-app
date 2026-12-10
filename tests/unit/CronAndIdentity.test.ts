import { afterEach, expect, it, vi } from 'vitest';
import { runCronBatch } from '@/core/services/cronWork';
import { lookupTeamMemberByEmail } from '@/context/authIdentity';
const db=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('@/core/supabase/client',()=>({supabase:db}));
afterEach(()=>{vi.resetAllMocks();vi.unstubAllGlobals();});

it('reschedules a progressing resource immediately and preserves independent failures',async()=>{
  db.rpc.mockImplementation(async name => name==='claim_cron_work'
    ? {data:[{lease_id:'one',resource_id:'a'},{lease_id:'two',resource_id:'b'}]} : {data:true});
  const response=await runCronBatch('inbox',null,async job => job.resource_id==='a'
    ? Response.json({success:true,moreDue:true}) : Response.json({success:false},{status:503}));
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({success:false,processed:2,failed:1,more:true});
  expect(db.rpc).toHaveBeenCalledWith('finish_cron_work',{p_lease:'one',p_ok:true,p_more:true});
  expect(db.rpc).toHaveBeenCalledWith('finish_cron_work',{p_lease:'two',p_ok:false,p_more:false});
});
it('refuses to enrich an identity with ambiguous memberships',async()=>{
  const email='member@example.test';
  const row={email,role:'viewer',workspaceId:'ws'};
  const fetchTeam=vi.fn().mockResolvedValueOnce(Response.json([row])).mockResolvedValueOnce(Response.json([row,{...row,role:'admin',workspaceId:'other'}]));
  vi.stubGlobal('fetch',fetchTeam);
  expect(await lookupTeamMemberByEmail(email)).toEqual(row);
  expect(await lookupTeamMemberByEmail(email)).toBeNull();
});
