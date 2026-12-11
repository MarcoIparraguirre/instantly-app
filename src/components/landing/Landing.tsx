'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronDown, Menu, X } from 'lucide-react';
import { BrandMark, BrandWordmark } from '@/components/ui/BrandMark';
import { useLanguage } from '@/context/LanguageContext';
import { TRIAL_DAYS, SAAS_PLANS, TRIAL_QUOTA_CAPS as caps } from '@/types';
import SheetBackdrop from '@/app/SheetBackdrop';
import LegalLinks from './LegalLinks';
import LandingAssistant from './LandingAssistant';
import LandingAnalyticsPreview from './LandingAnalyticsPreview';
import type { Choice } from './Signup';

const Signup = dynamic(() => import('./Signup'));
const teamWhatsApp = 'https://wa.me/5492236768576';
const sections = [
  ['inicio', 'Inicio', 'Home'], ['agencias', 'Agencias', 'Agencies'], ['recorrido', 'Recorrido', 'Workflow'],
  ['control', 'Control', 'Controls'], ['planes', 'Planes', 'Pricing'], ['demo', 'Demo', 'Demo'],
  ['preguntas', 'Preguntas', 'FAQ'],
] as const;
const planIds = ['trial', 'starter', 'growth', 'agency'] as const;

const copy = {
  es: {
    title: 'Tus campañas,', accent: 'cliente por cliente.',
    intro: 'La prospección por email de tu agencia en un solo lugar. Organiza listas, casillas propias y respuestas de cada cliente en su propio espacio.',
    trial: `Probar ${TRIAL_DAYS} días gratis`, tour: 'Ver el recorrido', login: 'Ingresar',
    agency: 'Tú gestionas. Tu cliente ve el avance.',
    agencyText: 'Cambia de un cliente a otro sin mezclar contactos ni casillas. Desde el plan Growth puedes dar acceso de solo lectura al equipo de tu cliente para que siga sus resultados.',
    route: 'De la primera lista a la primera respuesta.',
    steps: [
      ['Conecta tus casillas e importa tu lista', 'Vincula tus cuentas SMTP, Google o Microsoft y registra el origen de cada contacto.'],
      ['Prepara la secuencia y el ritmo diario', 'Escribe el primer correo, programa los seguimientos y define límites por casilla.'],
      ['Responde desde la bandeja compartida', 'Lee y contesta las respuestas de todas las casillas del cliente en un solo lugar.'],
    ],
    control: 'Decide cómo sale cada correo.',
    controls: [
      ['Casillas propias y control DNS', 'Rota tus cuentas SMTP u OAuth con límites diarios y revisa SPF, DKIM y DMARC antes de enviar.'],
      ['Origen y verificación', 'Consulta de qué lista viene cada contacto y verifica direcciones riesgosas antes de lanzar la campaña.'],
      ['Horario, bajas y exclusiones', 'Asigna ventanas horarias por cliente y mantén las direcciones excluidas fuera de cualquier envío.'],
    ],
    pricing: 'Prueba con dos clientes. Escala sin mezclar datos.',
    plans: [
      'Para probar una campaña real con tus listas y dos espacios.',
      'Para freelancers o equipos con hasta dos espacios propios.',
      'Para agencias con hasta 5 clientes, CRM y portal de lectura.',
      'Para agencias que operan hasta 15 clientes a la vez.',
    ],
    free: 'Gratis', days: `${TRIAL_DAYS} días sin tarjeta`, month: 'por mes', space: 'espacio', spaces: 'espacios',
    seat: 'usuario operativo', seats: 'usuarios operativos', unlimitedSeats: 'Usuarios operativos sin límite',
    boxes: 'casillas propias', unlimitedBoxes: 'Casillas propias sin tope', leads: 'contactos',
    credits: 'créditos de verificación', creditsMonthly: 'créditos de verificación/mes',
    benefit: [
      'Secuencias, control DNS y bandeja unificada',
      'Portal cliente (hasta 2 lectores/espacio), CRM Kanban, IA y reglas',
      'Portal cliente ilimitado por espacio, API pública v1 y webhooks',
    ],
    trialBenefit: 'Secuencias, control DNS y bandeja unificada',
    choose: 'Elegir',
    pricingMeta: 'Los cupos de cada plan se comparten entre todos los espacios de tu cuenta. Pago en pesos argentinos (ARS) con Mercado Pago o en USD con Stripe y Lemon Squeezy, mensual o anual. Al vencer los 12 días de prueba no hay cobro automático.',
    pricingContact: '¿Dudas sobre qué plan elegir? Hablar por WhatsApp',
    pricingWhatsappMsg: 'Hola, quiero consultar qué plan de Sendípides conviene para mi agencia.',
    demo: 'Resultados claros, campaña por campaña.',
    demoText: 'Sigue los mensajes enviados, los contactos alcanzados y las respuestas. Filtra por fechas y consulta cómo evoluciona la actividad de cada cliente por día, semana o mes.',
    trackingNote: 'También puedes consultar aperturas y clics cuando el seguimiento está habilitado. Las aperturas son una señal orientativa, no una confirmación de lectura.',
    reporting: [
      ['Mensajes y personas', 'Distingue cuántos correos enviaste de cuántos contactos alcanzaste, incluidos los seguimientos.'],
      ['Fechas y evolución', 'Revisa un período y su actividad diaria, semanal o mensual.'],
      ['Respuestas e interacción', 'Consulta respuestas, rebotes y bajas; suma aperturas y clics cuando el seguimiento está habilitado.'],
    ],
    start: 'Crear mi cuenta gratis',
    demoWhatsapp: 'Agendar demo de 15 min por WhatsApp',
    demoWhatsappMsg: 'Hola, quiero agendar una demo de 15 minutos y configurar mi primera campaña en Sendípides.',
    faqTitle: 'Preguntas frecuentes',
    faqIntro: 'Lo que conviene saber antes de crear tu cuenta. Si necesitas revisar tu caso puntual, escríbenos directo.',
    faqCta: 'Consultar por WhatsApp',
    faqs: [
      ['¿Sendípides provee las casillas o conecto las mías?', 'Conectas tus propias cuentas de correo (Google Workspace, Microsoft 365 o servidores SMTP/IMAP). Sendípides las rota, aplica límites diarios y te ayuda a revisar SPF, DKIM y DMARC antes de lanzar envíos.'],
      ['¿Qué ocurre al terminar los 12 días de prueba?', 'No pedimos tarjeta al registrarte ni hacemos cobros automáticos. Si decides no activar un plan pago, los envíos se detienen y tus listas, secuencias y configuración quedan guardadas.'],
      ['¿Cómo se paga desde Argentina o el exterior?', 'Puedes abonar en pesos argentinos (ARS) mediante Mercado Pago —ves la cotización aplicada antes de confirmar— o en USD con tarjeta internacional vía Stripe o Lemon Squeezy, en ciclo mensual o anual.'],
      ['¿Qué ve mi cliente en el portal de solo lectura?', 'Disponible desde el plan Growth. Los accesos de solo lectura no consumen asientos operativos de tu equipo (hasta 2 lectores por espacio en Growth y sin límite en Agency). Tu cliente solo ve su espacio, sin editar secuencias ni ver otros clientes o facturación.'],
      ['¿Ofrecen ayuda para configurar DNS y la primera campaña?', 'Sí. Al registrarte puedes coordinar una llamada de 15 minutos por WhatsApp para revisar tus registros DNS, conectar tus primeras casillas y dejar lista tu primera secuencia.'],
    ],
    back: 'Volver arriba', product: 'Un producto de Vectra Systems', footer: 'Prospección por email para agencias.',
    campaignAlt: 'Secuencias de Estudio Sur con cinco campañas y sus respuestas. Datos de ejemplo.',
    inboxVideo: 'Importación de un CSV, preparación del seguimiento y respuesta a Lucía en la bandeja',
    reply: 'Última respuesta', quote: '¿Coordinamos una llamada el jueves?', trialPlan: 'Prueba gratis',
  },
  en: {
    title: 'Your campaigns,', accent: 'client by client.',
    intro: 'Manage your agency’s email outreach in one place. Give each client an isolated workspace for their lists, own mailboxes, and replies.',
    trial: `Try it free for ${TRIAL_DAYS} days`, tour: 'See the workflow', login: 'Sign in',
    agency: 'You run the campaigns. Your client sees the progress.',
    agencyText: 'Switch clients without mixing up contacts or mailboxes. Starting on Growth, give your client’s team read-only access to follow their results.',
    route: 'From the first list to the first reply.',
    steps: [
      ['Connect your mailboxes and import a list', 'Link your own SMTP, Google, or Microsoft accounts and record each contact’s source.'],
      ['Build the sequence and daily pace', 'Write the first email, schedule follow-ups, and set daily limits per mailbox.'],
      ['Reply from the shared inbox', 'Read and answer replies from every mailbox in the client’s workspace in one place.'],
    ],
    control: 'Choose how each email goes out.',
    controls: [
      ['Own mailboxes and DNS checks', 'Rotate your SMTP or OAuth accounts with daily caps and verify SPF, DKIM, and DMARC before sending.'],
      ['List source and verification', 'Check where each contact came from and flag risky addresses before launching a campaign.'],
      ['Schedule, opt-outs, and exclusions', 'Set sending hours per client and keep suppressed addresses out of every campaign.'],
    ],
    pricing: 'Test with two clients. Scale without mixing data.',
    plans: [
      'Try a real campaign with your own lists across two workspaces.',
      'For solo teams managing up to two workspaces.',
      'For agencies managing up to 5 clients with CRM and client portal.',
      'For agencies running up to 15 clients at scale.',
    ],
    free: 'Free', days: `${TRIAL_DAYS} days, no card required`, month: 'per month', space: 'workspace', spaces: 'workspaces',
    seat: 'team seat', seats: 'team seats', unlimitedSeats: 'Unlimited team seats',
    boxes: 'own mailboxes', unlimitedBoxes: 'Own mailboxes (no plan cap)', leads: 'contacts',
    credits: 'verification credits', creditsMonthly: 'verification credits/mo',
    benefit: [
      'Sequences, DNS checks & shared inbox',
      'Client portal (up to 2 viewers/workspace), Kanban CRM, AI & rules',
      'Unlimited client portal viewers/workspace, public API v1 & webhooks',
    ],
    trialBenefit: 'Sequences, DNS checks & shared inbox',
    choose: 'Choose',
    pricingMeta: 'All plan quotas are shared totals across your account workspaces. Pay in USD via Stripe or Lemon Squeezy, or in Argentine pesos (ARS) via Mercado Pago, monthly or annual. No automatic charge after the 12-day trial.',
    pricingContact: 'Questions about which plan fits? Chat on WhatsApp',
    pricingWhatsappMsg: 'Hi, I want to check which Sendípides plan fits my agency.',
    demo: 'Clear results, campaign by campaign.',
    demoText: 'Track messages sent, contacts reached and replies. Filter by date and follow each client’s activity by day, week or month.',
    trackingNote: 'You can also review opens and clicks when tracking is enabled. Opens are an indicative signal, not confirmation that an email was read.',
    reporting: [
      ['Messages and people', 'Distinguish emails sent from contacts reached, including follow-ups.'],
      ['Dates and trends', 'Review a period and its daily, weekly or monthly activity.'],
      ['Replies and engagement', 'Review replies, bounces and opt-outs; add opens and clicks when tracking is enabled.'],
    ],
    start: 'Create my free account',
    demoWhatsapp: 'Book a 15-min demo on WhatsApp',
    demoWhatsappMsg: 'Hi, I would like to book a 15-minute demo and set up my first campaign on Sendípides.',
    faqTitle: 'Frequently asked questions',
    faqIntro: 'What helps to know before creating an account. If you want to review your setup, message us directly.',
    faqCta: 'Message on WhatsApp',
    faqs: [
      ['Does Sendípides provide mailboxes or do I connect my own?', 'You connect your own email accounts (Google Workspace, Microsoft 365, or SMTP/IMAP). Sendípides handles rotation, daily limits, and SPF, DKIM, and DMARC checks before sending.'],
      ['What happens when the 12-day trial ends?', 'We do not ask for a card on sign-up and never charge automatically. If you do not activate a paid plan, sending pauses and your lists, sequences, and settings stay saved.'],
      ['How can I pay from Argentina or abroad?', 'Pay in USD via Stripe or Lemon Squeezy, or in Argentine pesos (ARS) via Mercado Pago —showing the applied exchange rate before you confirm— on monthly or annual billing.'],
      ['What does my client see in the read-only portal?', 'Included starting on Growth. Read-only viewers do not consume your team’s operational seats (up to 2 viewers per workspace on Growth, unlimited on Agency). Your client sees only their workspace without editing sequences or seeing other clients or billing.'],
      ['Do you help with DNS setup and the first campaign?', 'Yes. Once you sign up, you can book a 15-minute WhatsApp call to review your DNS records, connect your initial mailboxes, and prepare your first sequence.'],
    ],
    back: 'Back to top', product: 'A Vectra Systems product', footer: 'Email outreach for agencies.',
    campaignAlt: 'Estudio Sur sequences showing five campaigns and their replies, using sample data.',
    inboxVideo: 'Import a CSV, prepare the follow-up, and reply to Lucía in the inbox',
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
  const [openFaq, setOpenFaq] = useState<number | null>(0);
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
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('in-view');
        reveal.unobserve(entry.target);
      }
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
  const whatsappLink = (message: string) => `${teamWhatsApp}?text=${encodeURIComponent(message)}`;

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
          <dl className="land-controls land-still land-reporting">{c.reporting.map(([title, description]) => <div key={title}><dt>{title}</dt><dd>{description}</dd></div>)}</dl></div>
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
            isTrial ? `${caps.credits} ${c.credits}` : `${plan.credits.toLocaleString(es ? 'es-AR' : 'en-US')} ${c.creditsMonthly}`,
            isTrial ? c.trialBenefit : c.benefit[i - 1],
          ];
          const name = isTrial ? c.trialPlan : SAAS_PLANS[id].name;
          return <article key={id} id={'plan-' + id} data-visible={preferred === id} className={id === 'growth' ? 'featured-plan' : undefined}><div className="plan-title"><h3>{name}</h3>{id === 'growth' && <span>{es ? 'Más elegido' : 'Most popular'}</span>}</div><p>{c.plans[i]}</p><div className="land-price"><b>{isTrial ? c.free : 'USD ' + SAAS_PLANS[id].monthlyPriceUsd}</b><small>{isTrial ? c.days : c.month}</small></div>
            <ul>{features.map(f => <li key={f}><Check size={14}/>{f}</li>)}</ul>
            <button className="land-planbtn" aria-haspopup="dialog" onClick={() => setSelected(id)}>{isTrial ? c.trial : c.choose+' '+name}<ArrowUpRight size={15}/></button></article>;
        })}</div>
        <div className="land-pricing-meta">
          <p>{c.pricingMeta}</p>
          <a className="land-pricing-contact" href={whatsappLink(c.pricingWhatsappMsg)} target="_blank" rel="noopener noreferrer">{c.pricingContact}<ArrowUpRight size={15}/></a>
        </div>
        </div></section>
      <section id="demo" className="land-last"><div className="land-wrap land-section land-pair"><div><h2>{c.demo}</h2><p>{c.demoText}</p><p className="land-tracking-note">{c.trackingNote}</p><div className="land-actions">{trialButton(c.start)}<a className="land-textlink" href={whatsappLink(c.demoWhatsappMsg)} target="_blank" rel="noopener noreferrer">{c.demoWhatsapp}<ArrowUpRight size={15}/></a></div></div><LandingAnalyticsPreview language={language}/></div></section>
      <section id="preguntas" className="land-light"><div className="land-wrap land-section land-pair land-faq">
        <div><h2>{c.faqTitle}</h2><p>{c.faqIntro}</p><a className="land-faq-cta" href={whatsappLink(c.demoWhatsappMsg)} target="_blank" rel="noopener noreferrer">{c.faqCta}<ArrowUpRight size={15}/></a></div>
        <div className="land-faq-list">{c.faqs.map(([q, a], index) => {
          const isOpen = openFaq === index;
          return <div key={q} className="land-faq-item" data-open={isOpen}>
            <h3><button type="button" id={`faq-btn-${index}`} className="land-faq-trigger" aria-expanded={isOpen} aria-controls={`faq-panel-${index}`} onClick={() => setOpenFaq(isOpen ? null : index)}><span>{q}</span><ChevronDown size={18} aria-hidden="true"/></button></h3>
            <div id={`faq-panel-${index}`} role="region" aria-labelledby={`faq-btn-${index}`} className="land-faq-panel" data-open={isOpen} aria-hidden={!isOpen}><div className="land-faq-body"><p>{a}</p></div></div>
          </div>;
        })}</div>
      </div></section>
    </main>
    <footer className="land-footer"><div className="land-wrap"><div className="land-footrow">
      <div><Logo/><p>{c.footer}</p><SocialLinks/></div>
      <nav aria-label={es ? 'Pie de página' : 'Footer'}><h3>{es ? 'Producto' : 'Product'}</h3>{sections.map(([id, a, b]) => <a key={id} href={'#'+id}>{es ? a : b}</a>)}</nav>
      <div className="land-footlinks"><h3>{es ? 'Cuenta' : 'Account'}</h3><Link href="/app">{c.login}</Link><button onClick={() => setSelected('trial')}>{c.trial}</button></div>
      <LegalLinks es={es}/></div>
      <div className="land-footbase"><a href="https://www.vectrasystems.com.ar" target="_blank" rel="noopener noreferrer">{c.product}<ArrowUpRight size={16}/></a><a href="#inicio">{c.back}<ArrowUp size={16}/></a></div></div></footer>
    <LandingAssistant language={language}/>
    {selected && <Signup key={selected} choice={selected} close={closeSignup}/>}
  </div>;
}
