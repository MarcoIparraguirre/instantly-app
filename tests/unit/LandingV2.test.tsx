import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import Landing from '@/components/landing/Landing';
import { getFaq } from '@/components/landing/faq';
import { landingMetadata } from '@/components/landing/site';
import { submitLandingRegistration, registrationReturnUrl } from '@/components/landing/registration';
import { normalizeLandingEvent, trackLanding } from '@/components/landing/tracking';
import { TRIAL_DAYS, TRIAL_QUOTA_CAPS, type Workspace } from '@/types';

vi.mock('@/core/security/rateLimiter', () => ({ checkDistributedRateLimit: vi.fn(async () => ({ allowed: true })) }));
import { checkDistributedRateLimit } from '@/core/security/rateLimiter';
import { POST } from '@/app/api/track/landing/route';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Landing rendered for each language', () => {
  it.each(['es', 'en'] as const)('renders complete %s copy, all plans and FAQ without browser execution', language => {
    const faq = getFaq(language);
    const html = renderToStaticMarkup(<Landing language={language} faq={faq}/>);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain(`aria-label="${language === 'es' ? 'Asistente de Sendípides' : 'Sendípides assistant'}"`);
    expect(html).toContain(`href="#inicio">${language === 'es' ? 'Volver arriba' : 'Back to top'}`);
    expect(html).toContain(language === 'es' ? 'Las campañas y respuestas de cada cliente' : 'Each client’s campaigns and replies');
    for (const plan of ['Starter', 'Growth', 'Agency']) expect(html).toContain(`<h3>${plan}</h3>`);
    expect(html.match(/<details/g)?.length).toBeGreaterThanOrEqual(11);
    expect(html).toContain('julia@estudio.example'); expect(html).toContain('diego@norte.example');
    expect(html).not.toMatch(/Más elegido|Most popular|aggregateRating/);
    for (const item of faq) {
      const escaped = renderToStaticMarkup(<p>{item.answer}</p>);
      expect(html).toContain(escaped);
    }
    expect(faq[5].answer).toContain(String(TRIAL_DAYS));
    expect(faq[5].answer).toContain(String(TRIAL_QUOTA_CAPS.credits));
  });
  it('keeps separate canonical languages and removes indexing in previews', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://public.example'); vi.stubEnv('VERCEL_ENV', 'production');
    expect(landingMetadata('es').alternates?.canonical).toBe('/es');
    expect(landingMetadata('en').alternates?.canonical).toBe('/en');
    expect(landingMetadata('en').alternates?.languages).toEqual({ es: '/es', en: '/en', 'x-default': '/es' });
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(landingMetadata('en').robots).toEqual({ index: false, follow: false });
  });
});

describe('Agency account and first client are separate steps', () => {
  const fields = { name: ' Operador ', company: ' Agencia Sur ', email: 'owner@example.com', password: 'test-only-password', clientName: ' Estudio Sur ' };
  const input = { authenticated: false, hasWorkspace: false, language: 'en' as const, choice: 'growth' as const, fields };
  const workspace = { id: 'test-workspace', name: 'Estudio Sur' } as Workspace;
  it.each([true, false])('does not create an agency-named workspace during signup (confirmation: %s)', async confirmation => {
    const signUp = vi.fn().mockResolvedValue({ needsEmailConfirmation: confirmation });
    const createWorkspace = vi.fn();
    const result = await submitLandingRegistration(input, { signUp, createWorkspace });
    expect(signUp).toHaveBeenCalledWith(fields.email, fields.password, {
      fullName: 'Operador', company: 'Agencia Sur', plan: 'starter', landingChoice: 'growth', landingLanguage: 'en', deferWorkspace: true,
    });
    expect(createWorkspace).not.toHaveBeenCalled();
    expect(result).toEqual({ step: confirmation ? 'confirmation' : 'client' });
  });
  it('creates a client workspace after authentication and sends a paid choice to Billing', async () => {
    const signUp = vi.fn(); const createWorkspace = vi.fn().mockResolvedValue({ workspace });
    const result = await submitLandingRegistration({ ...input, authenticated: true }, { signUp, createWorkspace });
    expect(signUp).not.toHaveBeenCalled();
    expect(createWorkspace).toHaveBeenCalledWith({ name: 'Estudio Sur', clientName: 'Estudio Sur', plan: 'starter' });
    expect(result).toEqual({ step: 'ready', destination: '/app?tab=billing#plan-growth' });
  });
  it('does not duplicate workspaces when an existing account continues', async () => {
    const signUp = vi.fn(); const createWorkspace = vi.fn();
    expect(await submitLandingRegistration({ ...input, authenticated: true, hasWorkspace: true, choice: 'trial' }, { signUp, createWorkspace }))
      .toEqual({ step: 'ready', destination: '/app' });
    expect(createWorkspace).not.toHaveBeenCalled(); expect(signUp).not.toHaveBeenCalled();
  });
  it('rejects blank client names and surfaces provisioning errors instead of redirecting', async () => {
    const signUp = vi.fn(); const createWorkspace = vi.fn().mockResolvedValue({ error: 'Quota exceeded' });
    await expect(submitLandingRegistration({ ...input, authenticated: true, fields: { clientName: ' ' } }, { signUp, createWorkspace })).rejects.toThrow('first client');
    expect(createWorkspace).not.toHaveBeenCalled();
    await expect(submitLandingRegistration({ ...input, authenticated: true }, { signUp, createWorkspace })).rejects.toThrow('Quota exceeded');
  });
  it('preserves locale and plan in email confirmation return links', () => {
    expect(registrationReturnUrl('https://public.example', 'en', 'agency')).toBe('https://public.example/en?registro=agency');
    expect(registrationReturnUrl('https://public.example', 'es', 'trial')).toBe('https://public.example/es?registro=trial');
  });
});

describe('First-party funnel telemetry', () => {
  const payload = { event: 'signup_open', session: '12345678-1234-1234-1234-123456789012', language: 'es', source: 'organic', placement: 'hero', plan: 'trial' };
  const request = (body: unknown, origin = 'https://public.example') => new NextRequest('https://public.example/api/track/landing', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  it('drops form fields, arbitrary campaign parameters and error content', () => {
    expect(normalizeLandingEvent({ ...payload, email: 'private@example.com', password: 'secret', utm_campaign: 'private', error: 'private error' })).toEqual(payload);
    expect(normalizeLandingEvent({ ...payload, event: 'arbitrary_event' })).toBeNull();
    expect(normalizeLandingEvent({ ...payload, session: 'private@example.com' })).toBeNull();
  });
  it('accepts sanitized events and refuses foreign origins, oversize bodies and invalid events', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    expect((await POST(request({ ...payload, email: 'private@example.com' }))).status).toBe(204);
    expect(log.mock.calls[0][0]).not.toContain('private@example.com');
    expect((await POST(request(payload, 'https://foreign.example'))).status).toBe(403);
    expect((await POST(request({ ...payload, extra: 'x'.repeat(2000) }))).status).toBe(413);
    expect((await POST(request({ ...payload, event: 'no' }))).status).toBe(400);
  });
  it('enforces the rate limit', async () => {
    vi.mocked(checkDistributedRateLimit).mockResolvedValueOnce({ allowed: false, remaining: 0, resetAt: 0, backend: 'memory' });
    expect((await POST(request(payload))).status).toBe(429);
  });
  it('honors browser privacy signals before touching storage or sending a request', () => {
    const send = vi.fn(); vi.stubGlobal('window', {}); vi.stubGlobal('fetch', send);
    vi.stubGlobal('navigator', { doNotTrack: '1' }); trackLanding('landing_view');
    vi.stubGlobal('navigator', { globalPrivacyControl: true }); trackLanding('landing_view');
    expect(send).not.toHaveBeenCalled();
  });
});
