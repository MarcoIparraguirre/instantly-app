import crypto from 'crypto';
import { BlocklistItem } from '@/types';
export {
  FREE_EMAIL_DOMAINS,
  parseSuppressionEntry,
  markLeadUnsubscribed,
  type ParsedSuppressionEntry,
} from './suppressionParser';

/**
 * Normalizes an email address for suppression comparisons.
 */
export function normalizeEmail(email: string): string {
  return (email || '').trim().toLowerCase();
}

/**
 * Computes the canonical SHA-256 blocklist token used by GDPR erasure.
 */
export function hashSuppressedEmail(email: string): string {
  const normalized = normalizeEmail(email);
  const digest = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  return `sha256:${digest}`;
}

/**
 * Returns all blocklist lookup keys (normalized email, domain, and GDPR sha256 hash).
 */
export function getSuppressionLookupValues(email: string): string[] {
  const normalized = normalizeEmail(email);
  if (!normalized) return [];

  const values = [normalized];
  const atIndex = normalized.indexOf('@');
  if (atIndex > 0 && atIndex < normalized.length - 1) {
    values.push(normalized.slice(atIndex + 1));
  }
  values.push(hashSuppressedEmail(normalized));
  return values;
}

/**
 * Builds an in-memory matcher against blocklist items (emails, domains, and sha256 hashes).
 */
export function buildBlocklistMatcher(items: BlocklistItem[]): (email: string) => boolean {
  const blockedEmails = new Set<string>();
  const blockedDomains = new Set<string>();

  for (const item of items) {
    const val = (item.value || '').trim().toLowerCase();
    if (!val) continue;
    if (item.type === 'domain') {
      blockedDomains.add(val);
    } else {
      blockedEmails.add(val);
    }
  }

  return (email: string): boolean => {
    const normalized = normalizeEmail(email);
    if (!normalized) return false;

    if (blockedEmails.has(normalized)) return true;
    if (blockedEmails.has(hashSuppressedEmail(normalized))) return true;

    const atIndex = normalized.indexOf('@');
    if (atIndex > 0 && atIndex < normalized.length - 1) {
      const domain = normalized.slice(atIndex + 1);
      if (blockedDomains.has(domain)) return true;
    }

    return false;
  };
}
