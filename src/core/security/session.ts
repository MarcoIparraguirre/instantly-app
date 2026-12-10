import crypto from 'crypto';
import { isFounderEmail } from './founder';
import { UserRole, normalizeRole } from '@/types';

export const SESSION_COOKIE_NAME = 'misender_session';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days absolute lifetime
export const SESSION_IDLE_TIMEOUT_SECONDS = 60 * 60 * 24; // 24 hours inactivity timeout
export const SESSION_SLIDING_REFRESH_SECONDS = 60 * 15; // refresh sliding timestamp every 15 minutes

const SCRYPT_PREFIX = 'scrypt:v1:';
const SCRYPT_SALT_BYTES = 16;
const SCRYPT_KEY_LENGTH = 64;
const TOKEN_VERSION = 'v1';
const FALLBACK_DEV_SESSION_SECRET = 'misender-dev-session-secret-change-in-production';
const DEFAULT_ENCRYPTION_KEY_PLACEHOLDER = 'misender-secret-key-must-be-changed-in-production-32b';

export const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
} as const;

const VALID_USER_ROLES = new Set<UserRole>(['super_admin', 'admin', 'campaign_manager', 'viewer']);

export interface CallerIdentity {
  sid?: string;
  userId?: string;
  email?: string;
  role: UserRole;
  agencyId?: string;
  workspaceId?: string;
  allowedWorkspaceIds: string[];
  hasWorkspaceScope: boolean;
  source: 'session_cookie' | 'proxy_headers' | 'api_key';
}

export interface SessionPayload {
  sid?: string;
  userId: string;
  email: string;
  role: UserRole;
  agencyId?: string;
  workspaceId: string;
  allowedWorkspaceIds: string[];
  iat?: number;
  lastSeenAt?: number;
  exp: number;
}

export interface CreateSessionTokenInput {
  sid?: string;
  userId: string;
  email: string;
  role: UserRole | string;
  agencyId?: string;
  workspaceId: string;
  allowedWorkspaceIds: string[];
  iat?: number;
  lastSeenAt?: number;
  exp?: number;
}

export function isStrictProductionSessionMode(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

export function isSessionAuthEnforced(): boolean {
  if (isStrictProductionSessionMode() || process.env.ENFORCE_SESSION_AUTH === 'true') return true;
  if (process.env.ENFORCE_SESSION_AUTH === 'false') return false;
  return isStrictProductionSessionMode();
}

function getSessionSecretOrNull(): string | null {
  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (sessionSecret && sessionSecret !== FALLBACK_DEV_SESSION_SECRET && (!isStrictProductionSessionMode() || sessionSecret.length >= 32)) {
    return sessionSecret;
  }

  const encryptionKey = (process.env.ENCRYPTION_KEY || '').trim();
  if (encryptionKey && encryptionKey !== DEFAULT_ENCRYPTION_KEY_PLACEHOLDER && (!isStrictProductionSessionMode() || encryptionKey.length >= 32)) {
    return encryptionKey;
  }

  if (isStrictProductionSessionMode()) {
    return null;
  }

  return sessionSecret || encryptionKey || FALLBACK_DEV_SESSION_SECRET;
}

function scryptAsync(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Checks whether a stored access code is already hashed in `scrypt:v1:<salt_hex>:<hash_hex>` format.
 */
export function isHashedAccessCode(stored?: string | null): boolean {
  if (!stored || typeof stored !== 'string') return false;
  return /^scrypt:v1:[0-9a-f]{32}:[0-9a-f]{64,}$/i.test(stored.trim());
}

/**
 * Hashes a plaintext password/access code using crypto.scryptSync with a 16-byte random salt.
 * Output format: `scrypt:v1:<salt_hex>:<hash_hex>`
 */
export function hashAccessCode(plain: string): string {
  if (!plain) return '';
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  const derived = crypto.scryptSync(plain, salt, SCRYPT_KEY_LENGTH);
  return `${SCRYPT_PREFIX}${salt.toString('hex')}:${derived.toString('hex')}`;
}

/**
 * Verifies a plaintext password/access code against a stored `scrypt:v1:...` hash
 * using timingSafeEqual, with backward-compatible constant-time comparison for
 * legacy unmigrated plaintext rows.
 */
export function verifyAccessCode(plain: string, stored?: string | null): boolean {
  if (!plain || !stored || typeof stored !== 'string') return false;

  if (stored.startsWith(SCRYPT_PREFIX)) {
    const parts = stored.slice(SCRYPT_PREFIX.length).split(':');
    if (parts.length !== 2) return false;

    const [saltHex, hashHex] = parts;
    if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) {
      return false;
    }

    try {
      const saltBuf = Buffer.from(saltHex, 'hex');
      const expectedBuf = Buffer.from(hashHex, 'hex');
      if (saltBuf.length === 0 || expectedBuf.length === 0) return false;

      const derived = crypto.scryptSync(plain, saltBuf, expectedBuf.length);
      if (derived.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(derived, expectedBuf);
    } catch {
      return false;
    }
  }

  // Backward-compatible constant-time comparison for legacy plaintext rows
  return safeStringEqual(plain, stored);
}

/**
 * Non-blocking async version of verifyAccessCode using crypto.scrypt worker threads.
 * Preferred in HTTP request handlers to avoid blocking the Node.js event loop under concurrency.
 */
export async function verifyAccessCodeAsync(
  plain: string,
  stored?: string | null
): Promise<boolean> {
  if (!plain || !stored || typeof stored !== 'string') return false;

  if (stored.startsWith(SCRYPT_PREFIX)) {
    const parts = stored.slice(SCRYPT_PREFIX.length).split(':');
    if (parts.length !== 2) return false;

    const [saltHex, hashHex] = parts;
    if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) {
      return false;
    }

    try {
      const saltBuf = Buffer.from(saltHex, 'hex');
      const expectedBuf = Buffer.from(hashHex, 'hex');
      if (saltBuf.length === 0 || expectedBuf.length === 0) return false;

      const derived = await scryptAsync(plain, saltBuf, expectedBuf.length);
      if (derived.length !== expectedBuf.length) return false;
      return crypto.timingSafeEqual(derived, expectedBuf);
    } catch {
      return false;
    }
  }

  return safeStringEqual(plain, stored);
}

/**
 * Signs a session payload into a compact HMAC-SHA256 token: `v1.<b64url_payload>.<b64url_sig>`.
 * Fails closed in production if neither SESSION_SECRET nor ENCRYPTION_KEY is configured.
 */
export function createSessionToken(input: CreateSessionTokenInput): string {
  const secret = getSessionSecretOrNull();
  if (!secret) {
    throw new Error('SESSION_SECRET or ENCRYPTION_KEY must be configured in production');
  }

  const workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId.trim() : '';

  const allowedSet = new Set<string>();
  if (workspaceId) {
    allowedSet.add(workspaceId);
  }
  if (Array.isArray(input.allowedWorkspaceIds)) {
    for (const id of input.allowedWorkspaceIds) {
      if (typeof id === 'string' && id.trim()) {
        allowedSet.add(id.trim());
      }
    }
  }

  const exp =
    typeof input.exp === 'number' && Number.isFinite(input.exp)
      ? input.exp
      : Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS;

  const payload: SessionPayload = {
    ...(typeof input.sid === 'string' && input.sid.trim() ? { sid: input.sid.trim() } : {}),
    userId: String(input.userId),
    email: String(input.email).trim().toLowerCase(),
    role: normalizeRole(input.role),
    ...(input.agencyId ? { agencyId: String(input.agencyId) } : {}),
    workspaceId,
    allowedWorkspaceIds: Array.from(allowedSet),
    ...(typeof input.iat === 'number' && Number.isFinite(input.iat) ? { iat: input.iat } : {}),
    ...(typeof input.lastSeenAt === 'number' && Number.isFinite(input.lastSeenAt)
      ? { lastSeenAt: input.lastSeenAt }
      : {}),
    exp,
  };

  const b64Payload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${TOKEN_VERSION}.${b64Payload}`;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(signingInput, 'utf8')
    .digest('base64url');

  return `${signingInput}.${sig}`;
}

/**
 * Verifies an HMAC-SHA256 signed `v1.<b64url_payload>.<b64url_sig>` session token.
 * Returns the decoded SessionPayload or `null` if missing, malformed, tampered, expired,
 * or if production signing secret is unconfigured.
 */
export function verifySessionToken(token?: string | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;

  const secret = getSessionSecretOrNull();
  if (!secret) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [version, b64Payload, b64Sig] = parts;
  if (version !== TOKEN_VERSION || !b64Payload || !b64Sig) return null;

  try {
    const signingInput = `${version}.${b64Payload}`;
    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(signingInput, 'utf8')
      .digest('base64url');

    if (!safeStringEqual(b64Sig, expectedSig)) {
      return null;
    }

    const decodedRaw = Buffer.from(b64Payload, 'base64url').toString('utf8');
    const parsed = JSON.parse(decodedRaw) as Partial<SessionPayload>;

    if (
      !parsed ||
      (isStrictProductionSessionMode() && !parsed.sid?.trim()) ||
      typeof parsed.userId !== 'string' ||
      !parsed.userId ||
      typeof parsed.email !== 'string' ||
      !parsed.email ||
      (parsed.role === 'super_admin' && !isFounderEmail(parsed.email)) ||
      typeof parsed.workspaceId !== 'string' ||
      !Array.isArray(parsed.allowedWorkspaceIds) ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      return null;
    }

    // Support both Unix epoch seconds (standard) and milliseconds if passed
    const nowSec = Math.floor(Date.now() / 1000);
    const now = parsed.exp > 1e11 ? Date.now() : nowSec;
    if (now >= parsed.exp) {
      return null;
    }

    // Enforce sliding idle timeout when lastSeenAt is present in the token
    if (typeof parsed.lastSeenAt === 'number' && Number.isFinite(parsed.lastSeenAt)) {
      const lastSeenSec =
        parsed.lastSeenAt > 1e11 ? Math.floor(parsed.lastSeenAt / 1000) : parsed.lastSeenAt;
      if (nowSec - lastSeenSec > SESSION_IDLE_TIMEOUT_SECONDS) {
        return null;
      }
    }

    return {
      ...(typeof parsed.sid === 'string' && parsed.sid.trim() ? { sid: parsed.sid.trim() } : {}),
      userId: parsed.userId,
      email: parsed.email.trim().toLowerCase(),
      role: normalizeRole(parsed.role),
      ...(typeof parsed.agencyId === 'string' && parsed.agencyId ? { agencyId: parsed.agencyId } : {}),
      workspaceId: parsed.workspaceId,
      allowedWorkspaceIds: parsed.allowedWorkspaceIds.filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0
      ),
      ...(typeof parsed.iat === 'number' && Number.isFinite(parsed.iat) ? { iat: parsed.iat } : {}),
      ...(typeof parsed.lastSeenAt === 'number' && Number.isFinite(parsed.lastSeenAt)
        ? { lastSeenAt: parsed.lastSeenAt }
        : {}),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function isProductionSessionSecretConfigured(): boolean {
  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  const encryptionKey = (process.env.ENCRYPTION_KEY || '').trim();
  return Boolean(
    (sessionSecret && sessionSecret !== FALLBACK_DEV_SESSION_SECRET && (!isStrictProductionSessionMode() || sessionSecret.length >= 32)) ||
      (encryptionKey && encryptionKey !== DEFAULT_ENCRYPTION_KEY_PLACEHOLDER && (!isStrictProductionSessionMode() || encryptionKey.length >= 32))
  );
}

interface RequestLike {
  headers: Headers;
  cookies?: {
    get?: (name: string) => { value?: string } | undefined;
  };
  nextUrl?: {
    host?: string;
  };
  url?: string;
}

export function readSessionCookieFromRequest(req: RequestLike): string | undefined {
  const viaApi = req.cookies?.get?.(SESSION_COOKIE_NAME)?.value;
  if (viaApi) return viaApi;

  const cookieHeader = req.headers?.get?.('cookie');
  if (!cookieHeader) return undefined;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return undefined;
}

/**
 * Resolves the authenticated caller from the signed HttpOnly `misender_session` cookie first,
 * falling back to verified `x-user-*` headers injected by `src/proxy.ts` (which strips client values).
 * Returns `null` if unauthenticated or if a supplied session cookie is invalid/expired.
 */
export function resolveCallerIdentity(req: RequestLike): CallerIdentity | null {
  const cookieToken = readSessionCookieFromRequest(req);
  if (cookieToken) {
    const session = verifySessionToken(cookieToken);
    if (!session) {
      return null;
    }

    const allowed = new Set<string>(session.allowedWorkspaceIds || []);
    if (session.workspaceId) {
      allowed.add(session.workspaceId);
    }

    return {
      ...(session.sid ? { sid: session.sid } : {}),
      userId: session.userId,
      email: session.email,
      role: session.role,
      ...(session.agencyId ? { agencyId: session.agencyId } : {}),
      workspaceId: session.workspaceId || undefined,
      allowedWorkspaceIds: Array.from(allowed),
      hasWorkspaceScope: true,
      source: 'session_cookie',
    };
  }

  const rawRole = req.headers.get('x-user-role')?.trim() || '';
  if (!rawRole || !VALID_USER_ROLES.has(rawRole as UserRole)) {
    return null;
  }

  const role = rawRole as UserRole;
  const sid = req.headers.get('x-session-id')?.trim() || undefined;
  const userId = req.headers.get('x-user-id')?.trim() || undefined;
  const rawEmail = req.headers.get('x-user-email')?.trim().toLowerCase() || undefined;
  const agencyId = req.headers.get('x-agency-id')?.trim() || undefined;
  const workspaceId = req.headers.get('x-workspace-id')?.trim() || undefined;
  const hasAllowedHeader = req.headers.has('x-allowed-workspaces');

  const allowedSet = new Set<string>();
  if (hasAllowedHeader) {
    const rawAllowed = req.headers.get('x-allowed-workspaces') || '';
    for (const item of rawAllowed.split(',')) {
      const trimmed = item.trim();
      if (trimmed) allowedSet.add(trimmed);
    }
  } else if (workspaceId) {
    allowedSet.add(workspaceId);
  }

  const hasWorkspaceScope = Boolean(
    hasAllowedHeader || userId || rawEmail || agencyId || workspaceId
  );

  return {
    ...(sid ? { sid } : {}),
    ...(userId ? { userId } : {}),
    ...(rawEmail ? { email: rawEmail } : {}),
    role,
    ...(agencyId ? { agencyId } : {}),
    ...(workspaceId ? { workspaceId } : {}),
    allowedWorkspaceIds: Array.from(allowedSet),
    hasWorkspaceScope,
    source: 'proxy_headers',
  };
}

/**
 * Validates the `Origin` header on cookie-authenticated state-changing requests (defense-in-depth CSRF).
 * Requests without an `Origin` header (server-to-server, same-origin tools) are allowed.
 */
export function isValidMutationOrigin(req: RequestLike): boolean {
  const originHeader = req.headers.get('origin')?.trim();
  if (!originHeader) return true;

  let originHost: string;
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    return false;
  }

  const allowedHosts = new Set<string>();
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedHost) allowedHosts.add(forwardedHost);

  const hostHeader = req.headers.get('host')?.trim().toLowerCase();
  if (hostHeader) allowedHosts.add(hostHeader);

  const nextUrlHost = req.nextUrl?.host?.trim().toLowerCase();
  if (nextUrlHost) allowedHosts.add(nextUrlHost);

  if (req.url) {
    try {
      allowedHosts.add(new URL(req.url).host.toLowerCase());
    } catch {
      // Ignore malformed URL
    }
  }

  const configuredAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      allowedHosts.add(new URL(configuredAppUrl).host.toLowerCase());
    } catch {
      // Ignore malformed env URL
    }
  }

  return allowedHosts.has(originHost);
}
