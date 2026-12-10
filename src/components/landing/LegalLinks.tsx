'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import LegalArticle from './LegalArticle';
import { legalContact, legalDocuments, type LegalSlug } from './legalDocuments';

export default function LegalLinks({ es }: { es: boolean }) {
  const slugs: LegalSlug[] = es ? ['privacidad', 'terminos'] : ['privacy', 'terms'];
  const [open, setOpen] = useState<LegalSlug | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    dialog?.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      dialog?.close();
      document.body.style.overflow = previous;
    };
  }, [open]);
  return <div className="land-footlinks">
    <h3>Legal</h3>
    {slugs.map(slug => <a key={slug} href={'/legal/' + slug} aria-haspopup="dialog" onClick={event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      setOpen(slug);
    }}>{legalDocuments[slug].title}</a>)}
    <a href={'mailto:' + legalContact}>{es ? 'Consultas de privacidad' : 'Privacy enquiries'}</a>
    {open && <dialog ref={ref} className="legal-dialog" aria-labelledby="legal-title"
      onCancel={() => setOpen(null)} onClick={e => { if (e.target === e.currentTarget) setOpen(null); }}>
      <div className="legal-paper">
        <div className="legal-bar"><a href={'/legal/' + open}>{es ? 'Ver página completa' : 'View full page'}</a>
          <button aria-label={es ? 'Cerrar' : 'Close'} autoFocus onClick={() => setOpen(null)}><X size={20}/></button>
        </div>
        <LegalArticle slug={open}/>
      </div>
    </dialog>}
  </div>;
}
