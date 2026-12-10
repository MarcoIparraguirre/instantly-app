import { legalContact, legalDocuments, type LegalSlug } from './legalDocuments';

export default function LegalArticle({ slug, standalone = false }: { slug: LegalSlug; standalone?: boolean }) {
  const doc = legalDocuments[slug];
  const es = doc.lang === 'es';
  const Title = standalone ? 'h1' : 'h2';
  const Heading = standalone ? 'h2' : 'h3';
  return <article className="legal-article" lang={doc.lang}>
    <Title id="legal-title">{doc.title}</Title>
    <p className="legal-summary">{doc.summary}</p>
    {doc.sections.map(([title, body]) => <section key={title}><Heading>{title}</Heading><p>{body}</p></section>)}
    <section><Heading>{es ? 'Contacto' : 'Contact'}</Heading>
      <a href={'mailto:' + legalContact}>{legalContact}</a>
      {['privacidad', 'privacy'].includes(slug) &&
        <p><a href="https://www.argentina.gob.ar/aaip/datospersonales/derechos">{es ? 'Derechos y reclamos ante la AAIP' : 'Data rights and complaints with the AAIP (Spanish)'}</a></p>}
    </section>
  </article>;
}
