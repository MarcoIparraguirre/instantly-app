import { LeadProcessingContext } from '@/types';

const COUNTRY_NAME_ALIASES: Record<string, string> = {
  ARGENTINA: 'AR',
  BRASIL: 'BR',
  BRAZIL: 'BR',
  CHILE: 'CL',
  COLOMBIA: 'CO',
  MEXICO: 'MX',
  MÉXICO: 'MX',
  PERU: 'PE',
  PERÚ: 'PE',
  OTRO: 'OTHER',
  OTHER: 'OTHER',
  DESCONOCIDO: 'UNKNOWN',
  UNKNOWN: 'UNKNOWN',
};

/**
 * Normalizes a country value (ISO alpha-2 or Spanish/English country name) to an ISO-2/OTHER/UNKNOWN code.
 */
export function normalizeCountryInput(raw: string): string | undefined {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return undefined;
  if (COUNTRY_NAME_ALIASES[trimmed]) return COUNTRY_NAME_ALIASES[trimmed];
  if (/^[A-Z]{2}$/.test(trimmed)) return trimmed;
  return 'UNKNOWN';
}

/**
 * Validates and normalizes declared lead import/processing context.
 */
export function parseProcessingContext(value: unknown): {
  context?: LeadProcessingContext;
  error?: string;
} {
  if (value === undefined) return { context: {} };
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { error: 'Import context must be an object.' };
  }

  const input = value as Record<string, unknown>;
  const context: LeadProcessingContext = {};

  if (input.countryCode !== undefined) {
    if (typeof input.countryCode !== 'string') return { error: 'Country must be a string.' };
    const countryCode = input.countryCode.trim().toUpperCase();
    if (countryCode && !/^[A-Z]{2}$|^(OTHER|UNKNOWN)$/.test(countryCode)) {
      return { error: 'Country must be an ISO 3166-1 alpha-2 code, OTHER, or UNKNOWN.' };
    }
    if (countryCode) context.countryCode = countryCode;
  }

  if (input.audienceType !== undefined) {
    if (
      input.audienceType !== 'business' &&
      input.audienceType !== 'consumer' &&
      input.audienceType !== 'unknown' &&
      input.audienceType !== ''
    ) {
      return { error: 'Audience type is invalid.' };
    }
    if (input.audienceType) context.audienceType = input.audienceType;
  }

  for (const field of ['source', 'evidenceNote'] as const) {
    const fieldValue = input[field];
    if (fieldValue !== undefined) {
      if (typeof fieldValue !== 'string') return { error: `${field} must be a string.` };
      const maxLength = field === 'source' ? 200 : 1000;
      if (fieldValue.length > maxLength) {
        return { error: `${field} must be ${maxLength} characters or fewer.` };
      }
      if (fieldValue.trim()) context[field] = fieldValue.trim();
    }
  }

  if (input.collectedAt !== undefined) {
    if (
      typeof input.collectedAt !== 'string' ||
      (input.collectedAt &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(input.collectedAt) ||
          Number.isNaN(Date.parse(`${input.collectedAt}T00:00:00Z`)) ||
          new Date(`${input.collectedAt}T00:00:00Z`).toISOString().slice(0, 10) !== input.collectedAt))
    ) {
      return { error: 'Collection date must use YYYY-MM-DD format.' };
    }
    if (input.collectedAt) context.collectedAt = input.collectedAt;
  }

  return { context };
}
