import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { beginConsent, digest, exchangeConsent, type MailProvider } from '@/core/mailers/mailboxOAuth';
import { authorizeWorkspaceRequest } from '@/core/security/workspaceAuth';
import { decryptCredential, encryptCredential } from '@/core/security/crypto';
import { supabase } from '@/core/supabase/client';
import { publicMailAddress } from '@/core/security/ssrfValidator';
import { checkAccountQuota } from '@/core/services/WorkspaceQuotaService';

const roles = ['super_admin', 'admin', 'campaign_manager'] as const;
const reply = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { 'Cache-Control':'no-store' } });

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const provider = body?.provider;
  if (provider !== 'google' && provider !== 'microsoft') return reply('Invalid provider',400);
  const auth = await authorizeWorkspaceRequest(req, { requireAuth: true, allowedRoles: [...roles], bodyWorkspaceId: body.workspaceId });
  if (!auth.ok) return auth.response;
  if (!auth.workspaceId || !auth.caller?.sid) return reply('Authenticated workspace required',403);
  try {
    const redirectUrl = await beginConsent(provider,auth.workspaceId,auth.caller.sid);
    return NextResponse.json({ redirectUrl }, { headers: { 'Cache-Control':'no-store' } });
  } catch { return reply('No se pudo iniciar la autorización de la casilla.',503); }
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const state = params.get('state') || '';
  if (!/^[A-Za-z0-9_-]{43}$/.test(state)) return reply('Invalid or expired consent',400);
  const session = await authorizeWorkspaceRequest(req,{requireAuth:true, allowedRoles:[...roles]});
  if (!session.ok) return session.response;
  if (!session.caller?.sid) return reply('Session required',403);
  const { data: consent,error } = await supabase.from('mailbox_consents').delete().eq('state_hash',digest(state))
    .eq('session_hash',digest(session.caller.sid)).gt('expires_at',new Date().toISOString())
    .select('workspace_id,provider,verifier,nonce').maybeSingle();
  if (error) return reply('Consent storage unavailable',503);
  if (!consent || !params.get('code') || params.has('error')) return reply('Invalid, declined or expired consent',400);
  const auth = await authorizeWorkspaceRequest(req,{requireAuth:true,allowedRoles:[...roles],bodyWorkspaceId:consent.workspace_id});
  if (!auth.ok) return auth.response;
  try {
    const provider = consent.provider as MailProvider;
    const { token,email,smtp } = await exchangeConsent(provider,params.get('code')!,decryptCredential(consent.verifier),consent.nonce);
    const {data: existing,error: lookupError} = await supabase.from('sender_accounts').select('id')
      .eq('workspace_id',consent.workspace_id).eq('email',email).maybeSingle();
    if (lookupError) throw lookupError;
    const quota = await checkAccountQuota(consent.workspace_id,existing ? 0 : 1);
    if (!quota.allowed) return reply(quota.error,quota.status);
    const transport = nodemailer.createTransport({ host: await publicMailAddress(smtp), port:587, requireTLS:true,
      tls:{ servername:smtp, rejectUnauthorized:true }, connectionTimeout:8000, socketTimeout:10000, greetingTimeout:8000,
      auth:{type:'OAuth2',user:email,accessToken:token.access} });
    try { await transport.verify(); } finally { transport.close(); }
    const {error: saveError} = await supabase.rpc('connect_mailbox',{p_workspace:consent.workspace_id,p_email:email,
      p_provider:provider,p_access:encryptCredential(token.access),p_refresh:encryptCredential(token.refresh),p_expires:token.expires});
    if (saveError) throw saveError;
    const callback = process.env[provider === 'google' ? 'GOOGLE_OAUTH_REDIRECT_URI' : 'MICROSOFT_OAUTH_REDIRECT_URI']!;
    const res = NextResponse.redirect(new URL('/app?tab=accounts&mailboxConnected=1',callback),303);
    res.headers.set('Cache-Control','no-store'); res.headers.set('Referrer-Policy','no-referrer');
    return res;
  } catch { return reply('No se pudo verificar o guardar la casilla autorizada.',502); }
}
