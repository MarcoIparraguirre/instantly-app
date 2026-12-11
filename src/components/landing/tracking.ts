export const LANDING_EVENTS = ['landing_view', 'signup_open', 'signup_submitted', 'confirmation_required', 'signup_error', 'account_created', 'workspace_created', 'mailbox_added', 'campaign_created', 'demo_client_switch', 'contact_click'] as const;
export type LandingEvent = typeof LANDING_EVENTS[number];
const placements = ['header', 'mobile_menu', 'hero', 'demo', 'trial', 'pricing', 'closing', 'portal'];
const plans = ['trial', 'starter', 'growth', 'agency'];
const sources = ['direct', 'organic', 'paid', 'email', 'social', 'referral'];
const storageKey = 'sendipides-landing-session';
type Context = { language?: 'es' | 'en'; placement?: string; plan?: string };

// Only categorical fields pass through. No form values, arbitrary UTMs, URLs or errors.
export function normalizeLandingEvent(input: unknown) {
  if (!input || typeof input !== 'object') return null;
  const value = input as Record<string, unknown>;
  if (!LANDING_EVENTS.includes(value.event as LandingEvent) || !/^[a-f0-9-]{36}$/.test(String(value.session || ''))) return null;
  return {
    event: value.event as LandingEvent, session: String(value.session),
    language: value.language === 'en' ? 'en' : 'es',
    source: sources.includes(String(value.source)) ? String(value.source) : 'direct',
    ...(placements.includes(String(value.placement)) ? { placement: String(value.placement) } : {}),
    ...(plans.includes(String(value.plan)) ? { plan: String(value.plan) } : {}),
  };
}

export function trackLanding(event: LandingEvent, context: Context = {}) {
  if (typeof window === 'undefined' || navigator.doNotTrack === '1' || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  try {
    let session = JSON.parse(sessionStorage.getItem(storageKey) || 'null') as { id: string; source: string; language: string; time: number; seen: string[] } | null;
    if (session && Date.now() - session.time > 24 * 60 * 60 * 1000) session = null;
    if (!session) {
      if (event !== 'landing_view') return; // No tracking of users who did not start on the landing.
      const medium = new URLSearchParams(window.location.search).get('utm_medium');
      let source = medium && sources.includes(medium) ? medium : ['cpc', 'ppc', 'paidsearch'].includes(medium || '') ? 'paid' : 'direct';
      if (source === 'direct' && document.referrer) {
        const ref = new URL(document.referrer);
        if (ref.origin !== window.location.origin) source = /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com)$/.test(ref.hostname) ? 'organic' : 'referral';
      }
      session = { id: crypto.randomUUID(), source, language: context.language || 'es', time: Date.now(), seen: [] };
    }
    const once = ['account_created', 'workspace_created', 'mailbox_added', 'campaign_created'].includes(event);
    if (once && session.seen.includes(event)) return;
    if (once) session.seen.push(event);
    sessionStorage.setItem(storageKey, JSON.stringify(session));
    const payload = normalizeLandingEvent({ event, session: session.id, source: session.source, language: session.language, ...context });
    if (!payload) return;
    void fetch('/api/track/landing', { method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).catch(() => {});
  } catch { /* Analytics must never block registration or the product. */ }
}
