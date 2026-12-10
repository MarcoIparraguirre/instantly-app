export function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  if (!path) return undefined;
  if (path in obj) return obj[path];

  const parts = path.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in (current as Record<string, unknown>)) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function extractEmailFromPayload(payload: Record<string, unknown>): string {
  const raw =
    payload.leadEmail ||
    payload.email ||
    payload.contactEmail ||
    getNestedValue(payload, 'lead.email') ||
    '';
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

export function interpolateTemplate(template: string, payload: Record<string, unknown>): string {
  return template.replace(/\{\{([a-zA-Z0-9_.]+)\}\}/g, (_match, key: string) => {
    const val = getNestedValue(payload, key);
    return val !== undefined && val !== null ? String(val) : '';
  });
}

