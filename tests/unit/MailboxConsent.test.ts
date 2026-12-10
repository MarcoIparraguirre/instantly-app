import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { SenderAccount } from '@/types';
import { decryptCredential, encryptCredential } from '@/core/security/crypto';
import { beginConsent, digest, exchangeConsent, imapLogin, imapOAuthResponse, mailboxToken, verifyMailboxIdentity } from '@/core/mailers/mailboxOAuth';

const db = vi.hoisted(() => ({from:vi.fn(),rpc:vi.fn()}));
vi.mock('@/core/supabase/client', () => ({supabase:db}));
const pair = await generateKeyPair('RS256', {extractable:true});
const key = createLocalJWKSet({keys:[{...await exportJWK(pair.publicKey), kid:'fixture'}]});
const issuer = 'https://accounts.google.com';
const user = 'mail@example.test';
const account = {id:'a',workspaceId:'ws',provider:'google',smtpUser:user,email:user,smtpPort:587,smtpPass:'oauth-managed'} as SenderAccount;
async function signed(claims: Record<string,unknown> = {}, audience='app', authority=issuer) {
  return new SignJWT({nonce:'bound',email:user,email_verified:true,...claims})
    .setProtectedHeader({alg:'RS256',kid:'fixture'}).setAudience(audience).setIssuer(authority)
    .setSubject('subject').setIssuedAt().setExpirationTime('5m').sign(pair.privateKey);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('GOOGLE_CLIENT_ID','app');
  vi.stubEnv('GOOGLE_CLIENT_SECRET','local-fixture');
  vi.stubEnv('GOOGLE_OAUTH_REDIRECT_URI','https://app.example.test/api/accounts/oauth');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Mailbox OAuth', () => {
  it('binds one consent to its session, workspace and S256 verifier',async()=>{
    const insert=vi.fn().mockResolvedValue({error:null});
    db.from.mockReturnValue({insert});
    const url=new URL(await beginConsent('google','tenant','session'));
    const record=insert.mock.calls[0][0];
    expect(record).toMatchObject({workspace_id:'tenant',session_hash:digest('session'),state_hash:digest(url.searchParams.get('state')!),nonce:url.searchParams.get('nonce')});
    expect(record.verifier).toMatch(/^enc:v1:/);
    expect(digest(decryptCredential(record.verifier))).toBe(url.searchParams.get('code_challenge'));
    expect(url.searchParams.get('access_type')).toBe('offline');
  });
  it('validates a signed Google subject and a tenant-specific Microsoft subject',async()=>{
    expect(await verifyMailboxIdentity('google',await signed(),'app','bound',key)).toBe(user);
    const tid='01234567-abcd-abcd-abcd-012345678901';
    expect(await verifyMailboxIdentity('microsoft',await signed({tid},'app','https://login.microsoftonline.com/'+tid+'/v2.0'),'app','bound',key)).toBe(user);
  });
  it.each(['nonce','audience','email','issuer','signature'])('requires the expected %s',async(reason)=>{
    const token=await signed(reason==='email'?{email_verified:false}:{},reason==='audience'?'different':'app',reason==='issuer'?'https://other.test':issuer);
    const wrongKey=await generateKeyPair('RS256',{extractable:true});
    const resolver=reason==='signature'?createLocalJWKSet({keys:[{...await exportJWK(wrongKey.publicKey),kid:'fixture'}]}):key;
    await expect(verifyMailboxIdentity('google',token,'app',reason==='nonce'?'different':'bound',resolver)).rejects.toThrow();
  });
  it('refuses partial consent even with a successful token response',async()=>{
    const fetchToken=vi.fn().mockResolvedValue(Response.json({access_token:'fixture',refresh_token:'refresh',id_token:'jwt',expires_in:3600,scope:'openid email'}));
    vi.stubGlobal('fetch',fetchToken);
    await expect(exchangeConsent('google','code','verifier','bound')).rejects.toThrow(/permissions/);
    expect(fetchToken.mock.calls[0][1].body.get('code_verifier')).toBe('verifier');
  });
  it('renews using the stored token and persists encrypted credentials with the original version',async()=>{
    const row={provider:'google',email:user,version:7,expires_at:new Date(0).toISOString(),access_cipher:encryptCredential('old'),refresh_cipher:encryptCredential('refresh')};
    const builder={select:vi.fn().mockReturnThis(),update:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
      single:vi.fn().mockResolvedValue({data:row}),maybeSingle:vi.fn().mockResolvedValue({data:{account_id:'a'}})};
    db.from.mockReturnValue(builder); db.rpc.mockResolvedValue({data:true});
    const token=vi.fn().mockResolvedValue(Response.json({access_token:'new',refresh_token:'rotated',expires_in:3600}));
    vi.stubGlobal('fetch',token);
    expect(await mailboxToken(account,'smtp.gmail.com','smtp')).toBe('new');
    expect(token.mock.calls[0][1].body.get('refresh_token')).toBe('refresh');
    expect(db.rpc).toHaveBeenCalledWith('claim_mailbox_refresh',{p_workspace:'ws',p_account:'a',p_version:7});
    expect(builder.eq).toHaveBeenCalledWith('version',7);
    const saved=builder.update.mock.calls[0][0];
    expect(saved.version).toBe(8);
    expect(decryptCredential(saved.refresh_cipher)).toBe('rotated');
    expect(saved.access_cipher).toMatch(/^enc:v1:/);
  });
  it('binds the credential to the provider transport and uses an IMAP SASL continuation',async()=>{
    await expect(mailboxToken(account,'other.example.test','smtp')).rejects.toThrow(/transport/);
    expect(db.from).not.toHaveBeenCalled();
    expect(imapLogin(user,'unused','access')).toBe('A1 AUTHENTICATE XOAUTH2\r\n');
    expect(Buffer.from(imapOAuthResponse(user,'access').trim(),'base64').toString()).toBe('user='+user+'\x01auth=Bearer access\x01\x01');
  });
});
