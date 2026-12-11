import { notFound } from 'next/navigation';
import Landing from '@/components/landing/Landing';
import { landingMetadata, siteOrigin } from '@/components/landing/site';
import { getFaq } from '@/components/landing/faq';

type Props = { params: Promise<{ lang: string }> };
export async function generateMetadata({ params }: Props) {
  const { lang } = await params;
  if (lang !== 'es' && lang !== 'en') notFound();
  return landingMetadata(lang);
}
export default async function Page({ params }: Props) {
  const { lang } = await params;
  if (lang !== 'es' && lang !== 'en') notFound();
  const origin = siteOrigin();
  const faq = getFaq(lang);
  const data = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'Organization', '@id': origin + '/#organization', name: 'Vectra Systems', url: 'https://vectrasystems.com.ar' },
    { '@type': 'SoftwareApplication', '@id': origin + '/#software', name: 'Sendípides', applicationCategory: 'BusinessApplication', operatingSystem: 'Web', url: origin + '/' + lang,
      description: faq[0].answer, publisher: { '@id': origin + '/#organization' }, inLanguage: lang,
      audience: { '@type': 'Audience', audienceType: lang === 'es' ? 'Agencias de prospección por email' : 'Email outreach agencies' } },
    { '@type': 'FAQPage', '@id': origin + '/' + lang + '#preguntas', inLanguage: lang,
      mainEntity: faq.map(item => ({ '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer } })) },
  ] };
  return <><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}/><Landing language={lang} faq={faq}/></>;
}
