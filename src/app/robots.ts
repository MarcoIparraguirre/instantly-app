import type { MetadataRoute } from 'next';
import { siteOrigin, indexableSite } from '@/components/landing/site';
export default function robots(): MetadataRoute.Robots {
  return { rules: indexableSite() ? { userAgent: '*', allow: '/', disallow: ['/api/'] } : { userAgent: '*', disallow: '/' }, sitemap: siteOrigin() + '/sitemap.xml' };
}
