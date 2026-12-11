import RootDocument from '@/components/RootDocument';
import { legalDocuments, type LegalSlug } from '@/components/landing/legalDocuments';
export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const language = Object.hasOwn(legalDocuments, slug) ? legalDocuments[slug as LegalSlug].lang : 'es';
  return <RootDocument language={language}>{children}</RootDocument>;
}
