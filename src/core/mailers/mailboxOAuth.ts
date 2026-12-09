import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, decodeJwt, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { decryptCredential, encryptCredential } from '@/core/security/crypto';
import { supabase } from '@/core/supabase/client';
import type { SenderAccount } from '@/types';

export type MailProvider = 'google' | 'microsoft';
export const OAUTH_MAILBOX = 'oauth-managed';
const microsoft = 'https://login.microsoftonline.com';
const providers = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
    keys: 'https://www.googleapis.com/oauth2/v3/certs', scopes: 'openid email https://mail.google.com/',
    smtp: 'smtp.gmail.com', imap: 'imap.gmail.com',
  },
  microsoft: {
    authorize: microsoft + '/common/oauth2/v2.0/authorize', token: microsoft + '/common/oauth2/v2.0/token',
    keys: microsoft + '/common/discovery/v2.0/keys',
    scopes: 'openid email profile offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send',
    smtp: 'smtp.office365.com', imap: 'outlook.office365.com',
  },
} as const;
const keys = {
  google: createRemoteJWKSet(new URL(providers.google.keys)),
  microsoft: createRemoteJWKSet(new URL(providers.microsoft.keys)),
};

export function providerConfig(provider: MailProvider) {
  const prefix = provider === 'google' ? 'GOOGLE' : 'MICROSOFT';
  const clientId = process.env[prefix + '_CLIENT_ID'];
  const clientSecret = process.env[prefix + '_CLIENT_SECRET'];
  const redirect = process.env[prefix + '_OAUTH_REDIRECT_URI'];
  if (!clientId || !clientSecret || !redirect) throw new Error('Mailbox OAuth is not configured');
  const uri = new URL(redirect);
  if ((uri.protocol !== 'https:' && !(uri.protocol === 'http:' && uri.hostname === 'localhost' && process.env.NODE_ENV !== 'production')) ||
    uri.pathname !== '/api/accounts/oauth' || uri.search || uri.hash || uri.username || uri.password) throw new Error('Invalid OAuth callback');
  return { ...providers[provider], clientId, clientSecret, redirect };
}

export function digest(value: string) { return createHash('sha256').update(value).digest('base64url'); }

export async function beginConsent(provider: MailProvider, workspace: string, sid: string) {
  const config = providerConfig(provider);
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const { error } = await supabase.from('mailbox_consents').insert({
    state_hash: digest(state), session_hash: digest(sid), workspace_id: workspace, provider, verifier: encryptCredential(verifier), nonce,
  });
  if (error) throw new Error('Unable to persist consent request');
  const url = new URL(config.authorize);
  url.search = new URLSearchParams({ response_type: 'code', client_id: config.clientId, redirect_uri: config.redirect,
    state, nonce, scope: config.scopes, code_challenge: digest(verifier), code_challenge_method: 'S256', prompt: 'consent' }).toString();
  if (provider === 'google') url.searchParams.set('access_type','offline');
  return url.toString();
}

async function exchange(provider: MailProvider, params: Record<string,string>) {
  const config = providerConfig(provider);
  const response = await fetch(config.token, { method: 'POST', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(10000), body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...params }) });
  if (!response.ok) throw new Error('Mailbox token exchange failed');
  const data = await response.json();
  if (typeof data.access_token !== 'string' || !data.access_token || !(Number(data.expires_in) > 0)) throw new Error('Invalid mailbox token response');
  if (params.grant_type === 'authorization_code' || data.scope !== undefined) {
    const scopes = String(data.scope || '').toLowerCase().split(/\s+/);
    const granted = provider === 'google' ? scopes.includes('https://mail.google.com/')
      : ['smtp.send','imap.accessasuser.all'].every(s => scopes.some(scope =>
          scope === s || scope === 'https://outlook.office.com/'+s || scope === 'https://outlook.office365.com/'+s));
    if (!granted) throw new Error('Required mailbox permissions were not granted');
  }
  return { access: data.access_token as string, refresh: typeof data.refresh_token === 'string' ? data.refresh_token : '',
    expires: new Date(Date.now() + Number(data.expires_in)*1000).toISOString(), identity: String(data.id_token || '') };
}

export async function exchangeConsent(provider: MailProvider, code: string, verifier: string, nonce: string) {
  const config = providerConfig(provider);
  const token = await exchange(provider, { grant_type: 'authorization_code', code, redirect_uri: config.redirect, code_verifier: verifier });
  if (!token.refresh || !token.identity) throw new Error('Offline mailbox consent required');
  const email = await verifyMailboxIdentity(provider, token.identity, config.clientId, nonce);
  return { token, email, smtp: config.smtp };
}

export async function verifyMailboxIdentity(provider: MailProvider, identity: string, clientId: string, nonce: string,
  resolveKey: JWTVerifyGetKey = keys[provider]) {
  let issuer: string | string[] = ['https://accounts.google.com','accounts.google.com'];
  if (provider === 'microsoft') {
    const tenant = decodeJwt(identity).tid;
    if (typeof tenant !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(tenant)) throw new Error('Invalid identity tenant');
    issuer = microsoft + '/' + tenant + '/v2.0';
  }
  const { payload } = await jwtVerify(identity, resolveKey, { algorithms: ['RS256'], issuer, audience: clientId,
    requiredClaims: ['exp','iat','sub','nonce'], maxTokenAge: '10m' });
  if (payload.nonce !== nonce || (payload.azp && payload.azp !== clientId) ||
    (provider === 'google' && payload.email_verified !== true)) throw new Error('Invalid mailbox identity');
  const email = String(payload.email || payload.preferred_username || '').toLowerCase().trim();
  if (!/^[^\s@\x00-\x1f]+@[^\s@\x00-\x1f]+$/.test(email)) throw new Error('Provider returned no mailbox identity');
  return email;
}

export async function mailboxToken(account: SenderAccount, host: string, protocol: 'smtp' | 'imap') {
  if (account.smtpPass !== OAUTH_MAILBOX) return undefined;
  const provider = account.provider;
  if ((provider !== 'google' && provider !== 'microsoft') || providers[provider][protocol] !== host ||
    account.smtpUser.toLowerCase() !== account.email.toLowerCase() || (protocol === 'smtp' && account.smtpPort !== 587)) {
    throw new Error('Invalid OAuth mailbox transport');
  }
  const query = () => supabase.from('mailbox_tokens').select('version,email,provider,access_cipher,refresh_cipher,expires_at')
    .eq('account_id',account.id).eq('workspace_id',account.workspaceId || '').single();
  for (let attempt=0; attempt<5; attempt++) {
    const { data, error } = await query();
    if (error || !data || data.provider !== provider || data.email !== account.email.toLowerCase()) throw new Error('Mailbox requires reconnection');
    if (Date.parse(data.expires_at) > Date.now()+60000) {
      const access = decryptCredential(data.access_cipher);
      if (!access) throw new Error('Mailbox credential unavailable');
      return access;
    }
    const {data: claimed, error: leaseError} = await supabase.rpc('claim_mailbox_refresh',{
      p_account:account.id,p_workspace:account.workspaceId,p_version:data.version});
    if (leaseError) throw new Error('Unable to claim credential renewal');
    if (!claimed) {
      if (attempt < 4) await new Promise(resolve => setTimeout(resolve,250 * 2 ** attempt));
      continue;
    }
    const token = await exchange(provider, { grant_type: 'refresh_token', refresh_token: decryptCredential(data.refresh_cipher) });
    const { data: saved, error: updateError } = await supabase.from('mailbox_tokens').update({
      version: data.version + 1, refresh_after:null, access_cipher: encryptCredential(token.access),
      refresh_cipher: token.refresh ? encryptCredential(token.refresh) : data.refresh_cipher, expires_at: token.expires,
    }).eq('account_id',account.id).eq('workspace_id',account.workspaceId || '').eq('version',data.version).select('account_id').maybeSingle();
    if (updateError) throw new Error('Unable to persist refreshed credentials');
    if (saved) return token.access;
  }
  throw new Error('Mailbox credentials changed concurrently');
}

export function imapOAuthResponse(user: string, access: string) {
  return Buffer.from('user='+user+'\x01auth=Bearer '+access+'\x01\x01').toString('base64')+'\r\n';
}

export function imapLogin(user: string, pass: string, access?: string) {
  if (access) return 'A1 AUTHENTICATE XOAUTH2\r\n';
  const quote = (value: string) => value.replace(/[\r\n]/g,'').replace(/\\/g,'\\\\').replace(/"/g,'\\"');
  return 'A1 LOGIN "'+quote(user)+'" "'+quote(pass)+'"\r\n';
}
