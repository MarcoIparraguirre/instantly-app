import type { MetadataRoute } from 'next';
import { siteOrigin, indexableSite } from '@/components/landing/site';
import { legalDocuments } from '@/components/landing/legalDocuments';
export default function sitemap(): MetadataRoute.Sitemap {
  if (!indexableSite()) return [];
  const origin = siteOrigin();
  return [
    ...['es', 'en'].map(lang => ({ url: origin + '/' + lang, alternates: { languages: { es: origin + '/es', en: origin + '/en' } } })),
    ...Object.keys(legalDocuments).map(slug => ({ url: origin + '/legal/' + slug })),
  ];
}
