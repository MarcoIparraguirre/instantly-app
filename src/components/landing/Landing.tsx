'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowDown, ArrowUp, ArrowUpRight, Check, Menu, X } from 'lucide-react';
import { BrandMark, BrandWordmark } from '@/components/ui/BrandMark';
import { useLanguage } from '@/context/LanguageContext';
import { TRIAL_DAYS, SAAS_PLANS, TRIAL_QUOTA_CAPS as caps } from '@/types';
import SheetBackdrop from '@/app/SheetBackdrop';
import LegalLinks from './LegalLinks';
import LandingAssistant from './LandingAssistant';
import type { Choice } from './Signup';

const Signup = dynamic(() => import('./Signup'));
const sections = [
  ['inicio', 'Inicio', 'Home'], ['agencias', 'Agencias', 'Agencies'], ['recorrido', 'Recorrido', 'Workflow'],
  ['control', 'Control', 'Controls'], ['planes', 'Planes', 'Pricing'], ['demo', 'Demo', 'Demo'],
] as const;
const planIds = ['trial', 'starter', 'growth', 'agency'] as const;

const copy = {
  es: {
    title: 'Tus campañas,', accent: 'cliente por cliente.',
    intro: 'La prospección por email de tu agencia en un solo lugar. Organizá las listas, los envíos y las respuestas de cada cliente en su propio espacio.',
    trial: `Probar ${TRIAL_DAYS} días gratis`, tour: 'Ver el recorrido', login: 'Ingresar',
    agency: 'Vos gestionás. Tu cliente ve el avance.',
    agencyText: 'Pasá de un cliente a otro sin mezclar contactos ni casillas. Con Agency podés dar acceso de lectura al equipo del cliente para que siga sus resultados.',
    route: 'De la primera lista a la primera respuesta.',
    steps: [['Importá los contactos', 'Traé tu lista y registrá de dónde viene.'], ['Prepará la secuencia', 'Escribí el primer correo y programá los seguimientos.'], ['Abrí la conversación', 'Leé las respuestas de tus casillas en la bandeja compartida.']],
    control: 'Decidí cómo sale cada correo.',
    controls: [['Origen', 'Consultá de qué lista viene cada contacto antes de sumarlo a una campaña.'], ['Remitente y horario', 'Asigná las casillas y la ventana horaria según el cliente.'], ['Bajas y exclusiones', 'Mantené las direcciones excluidas fuera de tus envíos.']],
    pricing: 'Empezá con una campaña. Escalá por cliente.',
    plans: ['Tu primera campaña con datos propios.', 'Para gestionar tu propia prospección.', 'Para equipos que también gestionan oportunidades.', 'Para trabajar con varios clientes a la vez.'],
    free: 'Gratis', days: `${TRIAL_DAYS} días sin tarjeta`, month: 'por mes', space: 'espacio', spaces: 'espacios', seat: 'usuario', seats: 'usuarios', unlimitedSeats: 'Usuarios ilimitados', boxes: 'casillas', unlimitedBoxes: 'Casillas ilimitadas', leads: 'contactos', credits: 'créditos de verificación',
    benefit: ['Secuencias y bandeja unificada', 'CRM, IA y automatizaciones', 'Portal de cliente, API y webhooks'], choose: 'Elegir',
    demo: 'Una campaña, vista desde adentro.',
    demoText: 'Seguí una campaña de Estudio Sur desde el panel de resultados hasta el hilo de una distribuidora que quiere coordinar una reunión. Datos de ejemplo.',
    start: 'Crear mi agencia', back: 'Volver arriba', product: 'Un producto de Vectra Systems', footer: 'Prospección por email para agencias.',
    campaignAlt: 'Secuencias de Estudio Sur con cinco campañas y sus respuestas. Datos de ejemplo.',
    reportAlt: 'Vista de lectura del informe de Distribuidores del sur con sus métricas de envío.',
    inboxVideo: 'Importación de un CSV, preparación del seguimiento y respuesta a Lucía en la bandeja', reportVideo: 'Campaña de ejemplo con 384 envíos y 36 respuestas, desde Analítica hasta el hilo de Lucía',
    reply: 'Última respuesta', quote: '¿Coordinamos una llamada el jueves?', trialPlan: 'Prueba gratis',
  },
  en: {
    title: 'Your campaigns,', accent: 'client by client.',
    intro: 'Manage your agency’s email outreach in one place. Give each client a workspace for their lists, campaigns, and replies.',
    trial: `Try it free for ${TRIAL_DAYS} days`, tour: 'See the workflow', login: 'Sign in',
    agency: 'You run the campaigns. Your client sees the progress.',
    agencyText: 'Switch clients without mixing up contacts or mailboxes. The Agency plan gives your clients read-only access to their results.',
    route: 'From the first list to the first reply.',
    steps: [['Import your contacts', 'Upload a list and record where it came from.'], ['Build the sequence', 'Write the first email and schedule follow-ups.'], ['Start a conversation', 'Read replies from your mailboxes in a shared inbox.']],
    control: 'Choose how each email goes out.',
    controls: [['List source', 'See where a contact came from before adding them to a campaign.'], ['Sender and schedule', 'Choose mailboxes and sending hours for each client.'], ['Opt-outs and exclusions', 'Keep suppressed addresses out of your campaigns.']],
    pricing: 'Start with one campaign. Grow client by client.',
    plans: ['Your first campaign with your own data.', 'For teams running their own outreach.', 'For teams that also manage a sales pipeline.', 'For agencies managing multiple clients.'],
    free: 'Free', days: `${TRIAL_DAYS} days, no card required`, month: 'per month', space: 'workspace', spaces: 'workspaces', seat: 'user', seats: 'users', unlimitedSeats: 'Unlimited users', boxes: 'mailboxes', unlimitedBoxes: 'Unlimited mailboxes', leads: 'contacts', credits: 'verification credits',
    benefit: ['Sequences and shared inbox', 'CRM, AI and automation', 'Client portal, API and webhooks'], choose: 'Choose',
    demo: 'Inside a running campaign.',
    demoText: 'Follow an Estudio Sur campaign from the results dashboard to a distributor’s reply asking for a meeting. Sample data.',
    start: 'Create my agency', back: 'Back to top', product: 'A Vectra Systems product', footer: 'Email outreach for agencies.',
    campaignAlt: 'Estudio Sur sequences showing five campaigns and their replies, using sample data.',
    reportAlt: 'Read-only report for Southern distributors showing sending metrics.',
    inboxVideo: 'Import a CSV, prepare the follow-up, and reply to Lucía in the inbox', reportVideo: 'Follow a sample campaign with 384 sends and 36 replies from Analytics to Lucía’s thread',
    reply: 'Latest reply', quote: 'Could we schedule a call on Thursday?', trialPlan: 'Free trial',
  },
};

function Logo() {
  return <span className="land-logo"><BrandMark variant="on-dark" /><BrandWordmark tone="light" /></span>;
}

function SocialLinks() {
  return <div className="land-social">
    <a aria-label="Instagram · Vectra Systems" href="https://instagram.com/vectrasystems" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.6" r="1" fill="currentColor" stroke="none"/></svg></a>
    <a aria-label="LinkedIn · Vectra Systems" href="https://www.linkedin.com/company/vectra-systems/" target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.5 2h-17A1.5 1.5 0 0 0 2 3.5v17A1.5 1.5 0 0 0 3.5 22h17a1.5 1.5 0 0 0 1.5-1.5v-17A1.5 1.5 0 0 0 20.5 2ZM8 19H5V9h3ZM6.5 7.7a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4ZM19 19h-3v-5.2c0-1.3-.4-2.1-1.5-2.1-1.3 0-1.9.9-1.9 2.1V19H9.7V9h2.8v1.4c.6-1 1.6-1.7 3-1.7 2.3 0 3.5 1.4 3.5 4.2Z"/></svg></a>
  </div>;
}

function Clip({ scene, language, label }: {scene: string; language: string; label: string}) {
  const path = '/landing/' + scene + '-' + language;
  return <video key={path} className="land-film" controls playsInline preload="none" poster={path + '.webp'} aria-label={label} src={path + '.mp4'} />;
}

export default function Landing() {
  const { language, toggleLanguage } = useLanguage();
  const es = language === 'es';
  const c = copy[language];
  const [selected, setSelected] = useState<Choice | null>(null);
  const [preferred, setPreferred] = useState<Choice>('growth');
  const [menu, setMenu] = useState(false);
  const [active, setActive] = useState<string>('inicio');
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const hash = location.hash;
    const section = sections.find(([id]) => '#' + id === hash);
    if (!section) return;
    let cancelled = false;
    void document.fonts.ready.then(() => {
      if (!cancelled && location.hash === hash) {
        document.getElementById(section[0])?.scrollIntoView({ behavior: 'instant' });
      }
    });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    const candidate = new URLSearchParams(location.search).get('registro');
    if (candidate === 'trial' || candidate === 'starter' || candidate === 'growth' || candidate === 'agency') {
      const id = requestAnimationFrame(() => setSelected(candidate));
      return () => cancelAnimationFrame(id);
    }
  }, []);
  useEffect(() => {
    const oldLang = document.documentElement.lang;
    document.documentElement.lang = language;
    return () => { document.documentElement.lang = oldLang; };
  }, [language]);
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
    }, { rootMargin: '-15% 0px -66% 0px' });
    const reveal = new IntersectionObserver(entries => {
      for (const entry of entries) entry.target.classList.toggle('in-view', entry.isIntersecting);
    }, { threshold: 0.08 });
    sections.forEach(([id]) => {
      const el = document.getElementById(id);
      if (el) { observer.observe(el); reveal.observe(el); }
    });
    return () => { observer.disconnect(); reveal.disconnect(); };
  }, []);
  const closeSignup = () => {
    setSelected(null);
    const url = new URL(location.href);
    if (url.searchParams.has('registro')) {
      url.searchParams.delete('registro');
      history.replaceState(null, '', url);
    }
  };
  const trialButton = (text: string) => <button className="land-action" onClick={() => setSelected('trial')}>{text}<ArrowUpRight size={17}/></button>;

  return <div className="land" lang={language}>
    <SheetBackdrop/>
    <header className="land-head" onKeyDown={event => { if (event.key === 'Escape' && menu) { setMenu(false); menuButton.current?.focus(); } }}>
      <div className="land-wrap land-navrow">
        <a href="#inicio" aria-label="Sendípides" onClick={() => setMenu(false)}><Logo/></a>
        <nav id="landing-navigation" aria-label={es ? 'Secciones' : 'Sections'} className={menu ? 'expanded' : ''}>
          {sections.map(([id, a, b]) => <a key={id} href={'#'+id} aria-current={active === id ? 'location' : undefined} onClick={() => setMenu(false)}>{es ? a : b}</a>)}
        </nav>
        <div className="land-tools"><button className="land-lang" onClick={toggleLanguage} aria-label={es ? 'Switch to English' : 'Cambiar a español'}>{es ? 'EN' : 'ES'}</button>
          <Link href="/app">{c.login}<ArrowUpRight size={15}/></Link>
          <button ref={menuButton} className="land-menu" aria-label={es ? 'Menú' : 'Menu'} aria-expanded={menu} aria-controls="landing-navigation" onClick={() => setMenu(!menu)}>{menu ? <X/> : <Menu/>}</button>
        </div>
      </div>
    </header>
    <main>
      <section id="inicio" className="land-hero">
        <div className="land-wrap land-intro">
          <div className="land-hero-copy"><h1>{c.title}<br/><em>{c.accent}</em></h1><p>{c.intro}</p>
            <div className="land-actions">{trialButton(c.trial)}<a className="land-textlink" href="#recorrido">{c.tour}<ArrowDown size={15}/></a></div>
          </div>
          <figure className="land-hero-media"><Image src={`/landing/campaigns-${language}.webp`} alt={c.campaignAlt} width={1160} height={682} priority unoptimized/>
            <figcaption><span>{c.reply} <time>10:42</time></span><strong>Lucía Acosta</strong><q>{c.quote}</q></figcaption>
          </figure>
        </div>
      </section>
      <section id="agencias" className="land-light">
        <div className="land-wrap land-section land-pair agency-layout"><div><h2>{c.agency}</h2><p>{c.agencyText}</p></div>
          <Image className="land-still" src={`/landing/report-${language}.webp`} alt={c.reportAlt} width={1160} height={682} unoptimized/></div>
      </section>
      <section id="recorrido" className="land-blue"><div className="land-wrap land-section land-route">
        <div><h2>{c.route}</h2><ol>{c.steps.map(([label, body]) => <li key={label}><h3>{label}</h3><p>{body}</p></li>)}</ol></div>
        <Clip scene="inbox" language={language} label={c.inboxVideo}/></div>
      </section>
      <section id="control" className="land-light"><div className="land-wrap land-section land-pair">
        <h2>{c.control}</h2><dl className="land-controls">{c.controls.map(([q,a]) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}</dl>
      </div></section>
      <section id="planes" className="land-pricing"><div className="land-wrap land-section"><h2>{c.pricing}</h2>
        <div className="land-plan-switch" role="group" aria-label={es ? 'Comparar planes' : 'Compare plans'}>
          {planIds.map(id => <button key={id} aria-controls={'plan-' + id} aria-pressed={preferred === id} onClick={() => setPreferred(id)}>
            {id === 'trial' ? (es ? 'Prueba' : 'Trial') : SAAS_PLANS[id].name}
          </button>)}
        </div>
        <div className="land-planlist">{planIds.map((id,i) => {
          const isTrial = id === 'trial';
          const plan = isTrial ? caps : SAAS_PLANS[id];
          const features = [
            `${plan.maxWorkspaces} ${plan.maxWorkspaces === 1 ? c.space : c.spaces}`,
            plan.maxSeats >= 999 ? c.unlimitedSeats : `${plan.maxSeats} ${plan.maxSeats === 1 ? c.seat : c.seats}`,
            plan.maxAccounts >= 999 ? c.unlimitedBoxes : `${plan.maxAccounts} ${c.boxes}`,
            `${plan.maxLeads.toLocaleString(es ? 'es-AR' : 'en-US')} ${c.leads}`,
            isTrial ? `${caps.credits} ${c.credits}` : c.benefit[i - 1],
          ];
          const name = isTrial ? c.trialPlan : SAAS_PLANS[id].name;
          return <article key={id} id={'plan-' + id} data-visible={preferred === id} className={id === 'growth' ? 'featured-plan' : undefined}><div className="plan-title"><h3>{name}</h3>{id === 'growth' && <span>{es ? 'Más elegido' : 'Most popular'}</span>}</div><p>{c.plans[i]}</p><div className="land-price"><b>{isTrial ? c.free : 'USD ' + SAAS_PLANS[id].monthlyPriceUsd}</b><small>{isTrial ? c.days : c.month}</small></div>
            <ul>{features.map(f => <li key={f}><Check size={14}/>{f}</li>)}</ul>
            <button className="land-planbtn" aria-haspopup="dialog" onClick={() => setSelected(id)}>{isTrial ? c.trial : c.choose+' '+name}<ArrowUpRight size={15}/></button></article>;
        })}</div></div></section>
      <section id="demo" className="land-last"><div className="land-wrap land-section land-pair"><div><h2>{c.demo}</h2><p>{c.demoText}</p>{trialButton(c.start)}</div><Clip scene="analysis" language={language} label={c.reportVideo}/></div></section>
    </main>
    <footer className="land-footer"><div className="land-wrap"><div className="land-footrow">
      <div><Logo/><p>{c.footer}</p><SocialLinks/></div>
      <nav aria-label={es ? 'Pie de página' : 'Footer'}><h3>{es ? 'Producto' : 'Product'}</h3>{sections.map(([id, a, b]) => <a key={id} href={'#'+id}>{es ? a : b}</a>)}</nav>
      <div className="land-footlinks"><h3>{es ? 'Cuenta' : 'Account'}</h3><Link href="/app">{c.login}</Link><button onClick={() => setSelected('trial')}>{c.trial}</button></div>
      <LegalLinks es={es}/></div>
      <div className="land-footbase"><span>{c.product}</span><a href="#inicio">{c.back}<ArrowUp size={16}/></a></div></div></footer>
    <LandingAssistant language={language}/>
    {selected && <Signup key={selected} choice={selected} close={closeSignup}/>}
  </div>;
}
