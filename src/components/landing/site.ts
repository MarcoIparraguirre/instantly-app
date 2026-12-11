import type { Metadata } from 'next';
import { TRIAL_DAYS } from '@/types';

export type LandingLanguage = 'es' | 'en';
export function siteOrigin() {
  const configured = process.env.NEXT_PUBLIC_APP_URL || 'https://instantly-app-ten.vercel.app';
  return new URL(configured).origin;
}
export function indexableSite() { return process.env.VERCEL_ENV !== 'preview' && process.env.SITE_NOINDEX !== 'true'; }
export function landingMetadata(lang: LandingLanguage): Metadata {
  const es = lang === 'es';
  const title = es ? 'Software de prospección por email para agencias | Sendípides' : 'Cold Email Software for Agencies | Sendípides';
  const description = es
    ? `Gestiona campañas, casillas y respuestas en un espacio por cliente. Software de prospección por email para agencias. Prueba ${TRIAL_DAYS} días sin tarjeta.`
    : `Manage each client's email campaigns, connected mailboxes and replies in a separate workspace. Built for outreach agencies. Try it free for ${TRIAL_DAYS} days, no card required.`;
  return {
    metadataBase: new URL(siteOrigin()), title, description, publisher: 'Vectra Systems',
    alternates: { canonical: '/' + lang, languages: { es: '/es', en: '/en', 'x-default': '/es' } },
    robots: { index: indexableSite(), follow: indexableSite() },
    openGraph: { title, description, url: '/' + lang, siteName: 'Sendípides', locale: es ? 'es_AR' : 'en_US', alternateLocale: es ? 'en_US' : 'es_AR', type: 'website', images: [{ url: '/brand/sendipides-logo.png', width: 320, height: 207, alt: 'Sendípides' }] },
    twitter: { card: 'summary', title, description },
  };
}
