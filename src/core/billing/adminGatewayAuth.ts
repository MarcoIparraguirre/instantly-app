import { NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/core/security/session';

export const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
} as const;

export interface SuperAdminActor {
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
  const sessionCookie = req.cookies?.get?.(SESSION_COOKIE_NAME)?.value;
  const session = verifySessionToken(sessionCookie);

  const headerRole = req.headers.get('x-user-role')?.trim() || '';
  const effectiveRole = session?.role || headerRole;

  if (!effectiveRole) {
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

  if (effectiveRole !== 'super_admin') {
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
      userId: session?.userId || req.headers.get('x-user-id')?.trim() || undefined,
      email: session?.email || req.headers.get('x-user-email')?.trim() || undefined,
      role: 'super_admin',
    },
  };
}

export function getAdminClientIp(req: NextRequest): string | undefined {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || undefined;
}
