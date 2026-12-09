import { NextRequest, NextResponse } from 'next/server';
import {
  NO_STORE_HEADERS,
  SESSION_COOKIE_NAME,
  resolveCallerIdentity,
} from '@/core/security/session';
import { validateServerSession } from '@/core/security/sessionStore';

export { NO_STORE_HEADERS };

export interface SuperAdminActor {
  sid?: string;
  userId?: string;
  email?: string;
  role: 'super_admin';
}

export type SuperAdminAuthResult =
  | { ok: true; actor: SuperAdminActor }
  | { ok: false; response: NextResponse };

/**
 * Strictly enforces super_admin identity (fail-closed).
 * Reads the signed HttpOnly misender_session cookie first, falling back to
 * verified x-user-* headers injected by src/proxy.ts (which strips client-spoofed values).
 */
export function requireSuperAdminRequest(req: NextRequest): SuperAdminAuthResult {
  const caller = resolveCallerIdentity(req);

  if (!caller) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            'Se requiere una sesión autenticada de Super Admin. Si ingresaste en modo demo local, cierra sesión e inicia con tu cuenta de fundador.',
          code: 'UNAUTHORIZED_SUPER_ADMIN',
        },
        { status: 401, headers: NO_STORE_HEADERS }
      ),
    };
  }

  if (caller.role !== 'super_admin') {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Acceso denegado: solo el Super Admin puede administrar pasarelas de pago.',
          code: 'FORBIDDEN_SUPER_ADMIN',
        },
        { status: 403, headers: NO_STORE_HEADERS }
      ),
    };
  }

  return {
    ok: true,
    actor: {
      sid: caller.sid,
      userId: caller.userId,
      email: caller.email,
      role: 'super_admin',
    },
  };
}

/**
 * Async super_admin guard that also verifies the session has not been revoked
 * or idle-expired in `user_sessions`.
 */
export async function requireActiveSuperAdminRequest(
  req: NextRequest
): Promise<SuperAdminAuthResult> {
  const base = requireSuperAdminRequest(req);
  if (!base.ok) return base;

  if (base.actor.sid) {
    const validation = await validateServerSession(base.actor.sid, { touch: true });
    if (!validation.valid) {
      const res = NextResponse.json(
        {
          error: 'Tu sesión de Super Admin fue revocada o expiró. Inicia sesión nuevamente.',
          code: validation.reason === 'idle_expired' ? 'SESSION_IDLE_EXPIRED' : 'SESSION_REVOKED',
        },
        { status: 401, headers: NO_STORE_HEADERS }
      );
      res.cookies.set(SESSION_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      });
      return { ok: false, response: res };
    }
  }

  return base;
}

export function getAdminClientIp(req: NextRequest): string | undefined {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || undefined;
}
