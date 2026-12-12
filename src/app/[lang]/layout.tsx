import { notFound } from 'next/navigation';
import RootDocument from '@/components/RootDocument';
import '@/app/landing.css';
import '@/app/sheet-backdrop.css';
export function generateStaticParams() { return [{ lang: 'es' }, { lang: 'en' }]; }
export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (lang !== 'es' && lang !== 'en') notFound();
  return <RootDocument language={lang}>{children}</RootDocument>;
}
