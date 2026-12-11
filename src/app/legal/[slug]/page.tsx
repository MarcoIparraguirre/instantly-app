import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import LegalArticle from '@/components/landing/LegalArticle';
import { legalDocuments, type LegalSlug } from '@/components/landing/legalDocuments';
import { BrandMark, BrandWordmark } from '@/components/ui/BrandMark';
import '../legal.css';
import { siteOrigin, indexableSite } from '@/components/landing/site';

type Props = { params: Promise<{ slug: string }> };

function legalSlug(value: string): LegalSlug {
  if (!Object.hasOwn(legalDocuments, value)) notFound();
  return value as LegalSlug;
}

export function generateStaticParams() {
  return Object.keys(legalDocuments).map(slug => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = legalSlug((await params).slug);
  const doc = legalDocuments[slug];
  return {
    title: doc.title + ' | Sendípides',
    description: doc.summary,
    alternates: {
      canonical: '/legal/' + slug,
      languages: { [doc.lang]: '/legal/' + slug, [legalDocuments[doc.alternate].lang]: '/legal/' + doc.alternate },
    },
    metadataBase: new URL(siteOrigin()),
    robots: { index: indexableSite(), follow: indexableSite() },
  };
}

export default async function Page({ params }: Props) {
  const slug = legalSlug((await params).slug);
  const doc = legalDocuments[slug];
  return <main className="legal-page" lang={doc.lang}>
    <header><Link href="/" aria-label="Sendípides"><BrandMark variant="plain"/><BrandWordmark/></Link>
      <a href={'/legal/' + doc.alternate} hrefLang={legalDocuments[doc.alternate].lang}>{doc.lang === 'es' ? 'English' : 'Español'}</a></header>
    <LegalArticle slug={slug} standalone/>
  </main>;
}
