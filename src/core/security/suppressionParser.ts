import { Lead } from '@/types';

export const FREE_EMAIL_DOMAINS = new Set<string>([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'yahoo.com',
  'icloud.com',
  'me.com',
  'live.com',
  'proton.me',
  'protonmail.com',
]);

export type ParsedSuppressionEntry =
  | {
      ok: true;
      type: 'email' | 'domain';
      value: string;
      isFreeDomain: boolean;
      original: string;
    }
  | {
      ok: false;
      error: string;
      original: string;
    };

const STRICT_EMAIL_REGEX =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

const STRICT_DOMAIN_REGEX =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/;

const SHA256_TOKEN_REGEX = /^sha256:[a-f0-9]{64}$/;

/**
 * Normalizes and strictly validates a suppression entry (email, domain, URL, @domain, or sha256 token).
 */
export function parseSuppressionEntry(
  raw: string,
  explicitType?: 'email' | 'domain'
): ParsedSuppressionEntry {
  const original = raw;
  let cleaned = (raw || '').trim().toLowerCase();

  if (!cleaned) {
    return { ok: false, error: 'El valor no puede estar vacío.', original };
  }
  if (cleaned.length > 254 || /\s/.test(cleaned)) {
    return { ok: false, error: 'Formato inválido: no debe contener espacios ni superar 254 caracteres.', original };
  }

  if (SHA256_TOKEN_REGEX.test(cleaned)) {
    return {
      ok: true,
      type: 'email',
      value: cleaned,
      isFreeDomain: false,
      original,
    };
  }

  if (cleaned.startsWith('mailto:')) {
    cleaned = cleaned.slice(7).trim();
  }

  if (cleaned.startsWith('@')) {
    const domainPart = cleaned.slice(1).replace(/^\.+|\.+$/g, '');
    if (!STRICT_DOMAIN_REGEX.test(domainPart)) {
      return { ok: false, error: `Dominio inválido "${original.trim()}".`, original };
    }
    return {
      ok: true,
      type: 'domain',
      value: domainPart,
      isFreeDomain: FREE_EMAIL_DOMAINS.has(domainPart),
      original,
    };
  }

  if (explicitType !== 'email' && (cleaned.includes('://') || cleaned.startsWith('www.') || (cleaned.includes('/') && !cleaned.includes('@')))) {
    const hostCandidate = cleaned
      .replace(/^[a-z]+:\/\//, '')
      .replace(/^www\./, '')
      .split('/')[0]
      .split('?')[0]
      .split('#')[0]
      .replace(/:\d+$/, '')
      .replace(/^\.+|\.+$/g, '');

    if (!STRICT_DOMAIN_REGEX.test(hostCandidate)) {
      return { ok: false, error: `No se pudo extraer un dominio válido de "${original.trim()}".`, original };
    }
    return {
      ok: true,
      type: 'domain',
      value: hostCandidate,
      isFreeDomain: FREE_EMAIL_DOMAINS.has(hostCandidate),
      original,
    };
  }

  if (cleaned.includes('@') && explicitType !== 'domain') {
    if (!STRICT_EMAIL_REGEX.test(cleaned)) {
      return { ok: false, error: `Email inválido "${original.trim()}".`, original };
    }
    return {
      ok: true,
      type: 'email',
      value: cleaned,
      isFreeDomain: false,
      original,
    };
  }

  const domainSource =
    explicitType === 'domain' && cleaned.includes('@')
      ? cleaned.slice(cleaned.indexOf('@') + 1)
      : cleaned;
  const domainClean = domainSource.replace(/^www\./, '').replace(/^\.+|\.+$/g, '');

  if (explicitType === 'email' || !STRICT_DOMAIN_REGEX.test(domainClean)) {
    return {
      ok: false,
      error: `Ingresá un email válido (nombre@empresa.com) o un dominio válido (empresa.com).`,
      original,
    };
  }

  return {
    ok: true,
    type: 'domain',
    value: domainClean,
    isFreeDomain: FREE_EMAIL_DOMAINS.has(domainClean),
    original,
  };
}

/**
 * Returns a copy of a lead marked as unsubscribed while preserving processingContext and variables.
 */
export function markLeadUnsubscribed(lead: Lead): Lead {
  const nextVars = lead.customVariables ? { ...lead.customVariables } : undefined;
  if (nextVars) {
    if ('ESTADO' in nextVars) nextVars.ESTADO = 'Desuscrito';
    if ('Estado' in nextVars) nextVars.Estado = 'Desuscrito';
  }
  return {
    ...lead,
    status: 'unsubscribed',
    ...(nextVars !== undefined ? { customVariables: nextVars } : {}),
  };
}
