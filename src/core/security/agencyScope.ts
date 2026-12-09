import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, verifySessionToken } from './session';

export function agencySession(req: NextRequest) {
  const session = verifySessionToken(req.cookies.get(SESSION_COOKIE_NAME)?.value);
  return session?.role === 'super_admin' ? null : session;
}

export function agencyForbidden() {
  return NextResponse.json({ error: 'Operación fuera del alcance de la agencia' }, { status: 403 });
}
