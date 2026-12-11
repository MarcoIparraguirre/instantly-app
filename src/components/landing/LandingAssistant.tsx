'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowUpRight, MessageCircle, X } from 'lucide-react';
import { BrandMark } from '@/components/ui/BrandMark';
import type { Language } from '@/i18n/translations';
import { answerQuestion, type Reply } from './assistantAnswers';
import './assistant.css';

const copy = {
  es: {
    help: 'Ayuda', name: 'Asistente de Sendípides', close: 'Cerrar asistente', send: 'Enviar pregunta',
    welcome: '¿Qué te gustaría saber sobre los planes o la prueba gratis?',
    plans: 'Comparar planes', trial: 'Cómo funciona la prueba', human: 'Hablar con una persona',
    placeholder: 'Escribí tu pregunta…', whatsapp: 'Abrir WhatsApp', you: 'Vos', conversation: 'Conversación',
    contactMessage: 'Hola, quisiera hacer una consulta sobre Sendípides.',
  },
  en: {
    help: 'Help', name: 'Sendípides assistant', close: 'Close assistant', send: 'Send question',
    welcome: 'What would you like to know about the plans or the free trial?',
    plans: 'Compare plans', trial: 'How the free trial works', human: 'Talk to a person',
    placeholder: 'Ask a question…', whatsapp: 'Open WhatsApp', you: 'You', conversation: 'Conversation',
    contactMessage: 'Hi, I have a question about Sendípides.',
  },
};
const teamWhatsApp = 'https://wa.me/5492236768576';

export default function LandingAssistant({ language }: { language: Language }) {
  const c = copy[language];
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<{ question: string; reply: Reply }[]>([]);
  const launcher = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) heading.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, turns]);

  function ask(value: string) {
    const question = value.trim();
    if (!question) return;
    setTurns(history => {
      const previous = history.at(-1)?.reply;
      return [...history, { question, reply: answerQuestion(question, language, previous?.topic) }];
    });
    setDraft('');
  }
  function close() {
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
  }

  return <div className="landing-assistant" onKeyDown={event => {
    if (event.key === 'Escape' && open) { event.preventDefault(); close(); }
  }}>
    {open && <div className="assistant-panel" role="dialog" aria-labelledby="assistant-title" id="landing-assistant-panel">
      <header className="assistant-header">
        <BrandMark variant="on-dark" size="md"/>
        <h2 id="assistant-title" ref={heading} tabIndex={-1}>{c.name}</h2>
        <button type="button" className="assistant-close" aria-label={c.close} onClick={close}><X size={20}/></button>
      </header>
      <div className="assistant-log" ref={log} role="log" aria-label={c.conversation} aria-live="polite" aria-relevant="additions">
        <p className="assistant-welcome">{c.welcome}</p>
        {turns.length === 0 && <div className="assistant-prompts">
          {[c.plans, c.trial].map(prompt => <button type="button" key={prompt} onClick={() => ask(prompt)}>{prompt}<ArrowUpRight size={15}/></button>)}
        </div>}
        {turns.map(({ question, reply }, index) => <div className="assistant-turn" key={index} lang={reply.language}>
          <p className="assistant-question"><span className="sr-only">{copy[reply.language].you}. </span>{question}</p>
          <div className="assistant-answer">
            <p><span className="sr-only">{copy[reply.language].name}. </span>{reply.text}</p>
            {(reply.topic === 'unknown' || reply.topic === 'human') &&
              <a href={teamWhatsApp + '?text=' + encodeURIComponent(copy[reply.language].contactMessage)} target="_blank" rel="noopener noreferrer">
                {copy[reply.language].whatsapp}<ArrowUpRight size={15}/>
              </a>}
          </div>
        </div>)}
      </div>
      <footer className="assistant-compose">
        <form onSubmit={event => { event.preventDefault(); ask(draft); }}>
          <input aria-label={c.placeholder} placeholder={c.placeholder} value={draft} maxLength={600}
            onChange={event => setDraft(event.target.value)} autoComplete="off" enterKeyHint="send"/>
          <button type="submit" aria-label={c.send} disabled={!draft.trim()}><ArrowUp size={19}/></button>
        </form>
        <button type="button" className="assistant-human" onClick={() => ask(c.human)}>{c.human}</button>
      </footer>
    </div>}
    {!open && <button type="button" ref={launcher} aria-haspopup="dialog" aria-expanded={open}
      aria-label={c.name} className="assistant-launcher" onClick={() => setOpen(true)}>
      <MessageCircle size={21}/>{c.help}
    </button>}
  </div>;
}
