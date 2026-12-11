import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
import {decryptCredential,encryptCredential} from '@/core/security/crypto';
import {GET} from '@/app/api/accounts/oauth/route';
const mock=vi.hoisted(()=>({from:vi.fn(),rpc:vi.fn(),authorize:vi.fn(),exchange:vi.fn(),verify:vi.fn(),close:vi.fn()}));
vi.mock('@/core/supabase/client',()=>({supabase:{from:mock.from,rpc:mock.rpc}}));
vi.mock('@/core/security/workspaceAuth',()=>({authorizeWorkspaceRequest:mock.authorize}));
vi.mock('@/core/mailers/mailboxOAuth',async importOriginal=>({...await importOriginal<typeof import('@/core/mailers/mailboxOAuth')>(),exchangeConsent:mock.exchange}));
vi.mock('@/core/security/ssrfValidator',()=>({publicMailAddress:vi.fn(async()=>'93.184.216.34')}));
vi.mock('@/core/services/WorkspaceQuotaService',()=>({checkAccountQuota:vi.fn(async()=>({allowed:true}))}));
vi.mock('nodemailer',()=>({default:{createTransport:()=>({verify:mock.verify,close:mock.close})}}));
const callback=()=>GET(new NextRequest('https://app.example.test/api/accounts/oauth?code=offline&state='+'a'.repeat(43)));
beforeEach(()=>{
  vi.resetAllMocks();
  vi.stubEnv('GOOGLE_OAUTH_REDIRECT_URI','https://app.example.test/api/accounts/oauth');
  mock.authorize.mockResolvedValue({ok:true,workspaceId:'w',caller:{sid:'s'}});
  const consent={workspace_id:'w',provider:'google',verifier:encryptCredential('verifier'),nonce:'nonce'};
  mock.from.mockImplementation(table=>({delete:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),gt:vi.fn().mockReturnThis(),
    maybeSingle:vi.fn(async()=>({data:table==='mailbox_consents'?consent:null}))}));
  mock.exchange.mockResolvedValue({token:{access:'access',refresh:'refresh',expires:new Date(Date.now()+3600000).toISOString()},email:'person@example.test',smtp:'smtp.gmail.com'});
  mock.rpc.mockResolvedValue({error:null});
});
afterEach(()=>vi.unstubAllEnvs());
it('saves both encrypted credentials only after SMTP accepts the authorized mailbox',async()=>{
  const response=await callback();
  expect(mock.authorize.mock.calls[1][1].bodyWorkspaceId).toBe('w');
  expect(mock.exchange).toHaveBeenCalledWith('google','offline','verifier','nonce');
  expect(mock.verify.mock.invocationCallOrder[0]).toBeLessThan(mock.rpc.mock.invocationCallOrder[0]);
  const [name, payload]=mock.rpc.mock.calls[0];
  expect(name).toBe('connect_mailbox');
  expect(decryptCredential(payload.p_access)).toBe('access');
  expect(decryptCredential(payload.p_refresh)).toBe('refresh');
  expect(payload.p_refresh).toMatch(/^enc:v1:/);
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe('https://app.example.test/app?tab=accounts&mailboxConnected=1');
});
it('refuses to activate a mailbox after a provider or SMTP rejection',async()=>{
  mock.verify.mockRejectedValue(new Error('rejected'));
  expect((await callback()).status).toBe(502);
  expect(mock.close).toHaveBeenCalled();
  expect(mock.rpc).not.toHaveBeenCalled();
});
it('rechecks workspace authorization before exchanging the code',async()=>{
  mock.authorize.mockResolvedValueOnce({ok:true,caller:{sid:'s'}}).mockResolvedValueOnce({ok:false,response:Response.json({},{status:403})});
  expect((await callback()).status).toBe(403);
  expect(mock.exchange).not.toHaveBeenCalled();
});
