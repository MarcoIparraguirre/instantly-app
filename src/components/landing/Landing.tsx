'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowRight, ArrowUp, ArrowUpRight, Check, ChevronDown, Mail, MessageSquare, Menu, Layers, Send, X } from 'lucide-react';
import { BrandMark, BrandWordmark } from '@/components/ui/BrandMark';
import { SAAS_PLANS, TRIAL_DAYS, TRIAL_QUOTA_CAPS as caps } from '@/types';
import type { Choice } from './Signup';
import type { LandingLanguage } from './site';
import type { FaqItem } from './faq';
import { landingCopy } from './copy';
import { trackLanding } from './tracking';
import SheetBackdrop from '@/app/SheetBackdrop';
import LandingAssistant from './LandingAssistant';

const Signup = dynamic(() => import('./Signup'));
const AnalyticsPreview = dynamic(() => import('./LandingAnalyticsPreview'));
const sectionIds = ['clientes', 'prueba', 'planes', 'preguntas'];
const choices = ['trial', 'starter', 'growth', 'agency'] as const;
const clients = ['Estudio Sur', 'Norte Digital'];
const mailboxes = ['julia@estudio.example', 'diego@norte.example'];
const wa = (message: string) => 'https://wa.me/5492236768576?text=' + encodeURIComponent(message);
function subscribeLocation(listener: () => void) {
  window.addEventListener('popstate', listener); window.addEventListener('hashchange', listener);
  return () => { window.removeEventListener('popstate', listener); window.removeEventListener('hashchange', listener); };
}
function currentLocation() { return window.location.search + window.location.hash; }

export default function Landing({ language, faq }: { language: LandingLanguage; faq: FaqItem[] }) {
  const c = landingCopy[language];
  const es = language === 'es';
  const [selectedChoice, setChoice] = useState<Choice | null>(null);
  const location = useSyncExternalStore(subscribeLocation, currentLocation, () => '');
  const registration = new URLSearchParams(location.split('#')[0]).get('registro');
  const choice = selectedChoice || (choices.includes(registration as Choice) ? registration as Choice : null);
  const hash = location.includes('#') ? '#' + location.split('#')[1] : '';
  const sectionHash = ['#inicio', '#clientes', '#operacion', '#resultados', '#prueba', '#planes', '#preguntas', '#empezar'].includes(hash) ? hash : '';
  const [menu, setMenu] = useState(false);
  const [client, setClient] = useState(0);
  const [exploreMetrics, setExploreMetrics] = useState(false);
  useEffect(() => {
    trackLanding('landing_view', { language });
  }, [language]);

  function cta(placement: string, plan: Choice = 'trial', className = 'land-action') {
    return <a className={className} href={`/${language}?registro=${plan}`} onClick={event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault(); setMenu(false); setChoice(plan);
      trackLanding('signup_open', { language, placement, plan });
    }}>{plan === 'trial' ? c.trial : c.choose + ' ' + SAAS_PLANS[plan].name}<ArrowRight size={18} aria-hidden="true"/></a>;
  }

  return <div className="land-v2">
    <SheetBackdrop/>
    <a href="#contenido" className="land-skip">{c.skip}</a>
    <header className="land-header"><div className="land-container land-header-inner">
      <a className="land-logo" href={`/${language}`} aria-label="Sendípides"><BrandMark size="sm"/><BrandWordmark/></a>
      <nav id="landing-navigation" className={menu ? 'land-nav is-open' : 'land-nav'} aria-label={es ? 'Navegación principal' : 'Main navigation'}>
        {sectionIds.map((id, i) => <a key={id} href={'#' + id} onClick={() => setMenu(false)}>{c.nav[i]}</a>)}
        <Link href="/app" prefetch={false} className="land-mobile-login">{c.login}</Link>
        <span className="land-mobile-cta">{cta('mobile_menu')}</span>
      </nav>
      <div className="land-header-actions"><div className="land-languages" aria-label={es ? 'Idioma' : 'Language'}>
        {(['es', 'en'] as const).map(lang => <Link key={lang} href={'/' + lang + sectionHash} hrefLang={lang} lang={lang} aria-current={language === lang ? 'page' : undefined}>{lang.toUpperCase()}</Link>)}
      </div><Link className="land-desktop-login" href="/app" prefetch={false}>{c.login}</Link><span className="land-header-cta">{cta('header')}</span>
      <button className="land-menu" aria-label={c.menu} aria-controls="landing-navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X/> : <Menu/>}</button></div>
    </div></header>

    <main id="contenido">
      <section id="inicio" className="land-hero-panel"><div className="land-hero land-container">
        <div className="land-hero-copy"><p className="land-eyebrow">{c.eyebrow}</p><h1>{c.title}</h1><p className="land-intro">{c.intro}</p>
          <div className="land-hero-actions">{cta('hero')}<p className="land-micro">{c.micro}</p><a className="land-text-link" href="#clientes">{c.tour}<ArrowRight size={17}/></a></div>
          <p className="land-preparation">{c.preparation}</p>
        </div>
        <div className="land-hero-preview" aria-label={c.demoLabel}>
          <div className="land-preview-top"><BrandMark size="sm" variant="on-dark"/><span>{c.agency}</span><Layers size={18}/></div>
          <div className="land-preview-body"><span className="land-overline">{c.clientSpaces}</span>
            {clients.map((name, i) => <div className={'land-preview-client ' + (i === 0 ? 'is-primary' : '')} key={name}>
              <div className="land-client-heading"><span className="land-avatar">{i === 0 ? 'ES' : 'ND'}</span><strong>{name}</strong></div>
              <div className="land-preview-row"><Send size={16}/><span>{c.campaigns[i]}</span></div>
              <div className="land-preview-row"><Mail size={16}/><span className="land-email">{mailboxes[i]}</span></div>
              <div className="land-preview-row"><MessageSquare size={16}/><span>{c.replies[i]}</span></div>
            </div>)}
          </div><p className="land-preview-caption">{c.demoLabel}</p>
        </div>
      </div></section>

      <section id="clientes" className="land-section land-tinted"><div className="land-container">
        <div className="land-section-heading"><p className="land-eyebrow">01 / {c.clientSpaces}</p><h2>{c.clientsTitle}</h2><p>{c.clientsText}</p></div>
        <p className="land-demo-instruction" id="demo-instruction">{c.demoInstruction}</p>
        <div className="land-demo"><aside className="land-demo-sidebar"><div className="land-demo-brand"><BrandMark variant="on-dark" size="sm"/><span>{c.agency}</span></div><p>{c.clientSpaces}</p>
          <div className="land-client-buttons" role="group" aria-describedby="demo-instruction" aria-label={c.clientSpaces}>
            {clients.map((name, i) => <button key={name} aria-pressed={client === i} aria-controls="client-preview" onClick={() => { setClient(i); trackLanding('demo_client_switch', { language }); }}>
              <span className="land-avatar">{i === 0 ? 'ES' : 'ND'}</span><span>{name}</span>{client === i && <Check size={16}/>}</button>)}
          </div></aside>
          <div id="client-preview" className="land-demo-content" aria-live="polite" aria-atomic="true"><div className="land-demo-heading"><h3>{clients[client]}</h3><span>{c.demoLabel}</span></div>
            <div className="land-demo-items"><article><Send size={21}/><h4>{c.labels[0]}</h4><strong>{c.campaigns[client]}</strong></article>
              <article><Mail size={21}/><h4>{c.labels[1]}</h4><strong className="land-email">{mailboxes[client]}</strong></article>
              <article><MessageSquare size={21}/><h4>{c.labels[2]}</h4><strong>{client === 0 ? 'Lucía' : 'Mateo'}</strong><p>“{c.replies[client]}”</p></article></div>
          </div>
        </div><div className="land-section-tail"><p>{c.demoNote}</p>{cta('demo', 'trial', 'land-text-link')}</div>
      </div></section>

      <section id="operacion" className="land-section"><div className="land-container"><div className="land-section-heading"><p className="land-eyebrow">02 / {es ? 'Operación diaria' : 'Daily workflow'}</p><h2>{c.operationTitle}</h2><p>{c.operationText}</p></div>
        <ol className="land-workflow">{c.steps.map(([title, text], i) => <li key={title}><span className="land-step-number">0{i + 1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol>
        <details className="land-explore"><summary>{es ? 'Ver el recorrido de una campaña' : 'Watch the campaign workflow'}<ChevronDown size={18}/></summary><video controls playsInline preload="none" poster={`/landing/inbox-${language}.webp`} aria-label={es ? 'Demostración sin audio: importar contactos, preparar seguimientos y responder dentro de Estudio Sur. Datos de ejemplo.' : 'Silent demo: import contacts, prepare follow-ups and reply within Estudio Sur. Sample data.'} src={`/landing/inbox-${language}.mp4`}/><p className="land-small">{c.demoLabel} · {es ? 'Video sin audio. Los tres pasos se describen arriba.' : 'Silent video. The three steps are described above.'}</p></details>
        <p className="land-definition">{c.definitions}</p><a href="#prueba" className="land-text-link">{c.trialLink}<ArrowRight size={17}/></a>
      </div></section>

      <section id="resultados" className="land-section land-white"><div className="land-container"><div className="land-section-heading"><p className="land-eyebrow">03 / {es ? 'Resultados y acceso' : 'Results and access'}</p><h2>{c.resultsTitle}</h2></div>
        <div className="land-results-grid"><div><h3>{c.resultsSubtitle}</h3><p>{c.resultsText}</p><p className="land-small">{c.metricNote}</p></div>
          <figure className="land-metrics"><figcaption><strong>Estudio Sur</strong><span>{c.campaigns[0]} · {c.period}</span></figcaption>
            <dl>{[384, 220, 36].map((value, i) => <div key={i}><dt>{c.metricLabels[i]}</dt><dd>{value}</dd></div>)}</dl>
            <div className="land-spark" role="img" aria-label={es ? 'Mensajes enviados del 1 al 7 de diciembre: 44, 44, 77, 77, 77, 33 y 32. Datos de ejemplo.' : 'Messages sent December 1–7: 44, 44, 77, 77, 77, 33 and 32. Sample data.'}>{[44, 44, 77, 77, 77, 33, 32].map((value, i) => <div key={i}><span style={{ height: value + 'px' }}/><small>{i + 1}</small></div>)}</div>
            <p>{c.sampleResults} · {c.demoNote}</p>
          </figure></div>
        <details className="land-explore" onToggle={event => setExploreMetrics(event.currentTarget.open)}><summary>{es ? 'Explorar métricas' : 'Explore metrics'}<ChevronDown size={18}/></summary>{exploreMetrics && <AnalyticsPreview language={language}/>}</details>
        <div className="land-portal"><div className="land-portal-label">Growth / Agency</div><div><h3>{c.portalTitle}</h3><p>{c.portalText}</p><p className="land-portal-note">{c.portalNote}</p><div className="land-link-row"><a href="#planes" className="land-text-link">{c.portalLink}<ArrowRight size={17}/></a><a href={wa(c.waPortal)} className="land-text-link" onClick={() => trackLanding('contact_click', { language, placement: 'portal' })}>{c.portalAsk}<ArrowUpRight size={17}/></a></div></div></div>
      </div></section>

      <section id="prueba" className="land-section"><div className="land-container land-trial"><div><p className="land-eyebrow">04 / {es ? 'Prueba gratuita' : 'Free trial'}</p><h2>{c.trialTitle}</h2><p>{c.trialText}</p><ul className="land-includes">{c.trialIncludes.map(item => <li key={item}><Check size={18}/><span>{item}</span></li>)}</ul>{cta('trial')}</div>
        <aside className="land-trial-details"><h3>{es ? 'Antes de empezar' : 'Before you start'}</h3><p>{c.preparation}</p><p>{c.trialScope}</p><hr/><h3>{es ? 'Al terminar la prueba' : 'When the trial ends'}</h3><p>{c.expiration}</p><hr/><h3>{es ? 'Ayuda para tu primera campaña' : 'Help with your first campaign'}</h3><p>{c.help}</p><a href={wa(c.waTrial)} className="land-text-link" onClick={() => trackLanding('contact_click', { language, placement: 'trial' })}>{c.ask}<ArrowUpRight size={17}/></a></aside>
      </div></section>

      <section id="planes" className="land-section land-tinted"><div className="land-container"><div className="land-section-heading"><p className="land-eyebrow">05 / {c.nav[2]}</p><h2>{c.priceTitle}</h2><p>{c.priceText}</p></div>
        <div className="land-plans">{choices.map((id, index) => {
          const plan = id === 'trial' ? caps : SAAS_PLANS[id];
          const values = [plan.maxWorkspaces, plan.maxSeats >= 999 ? c.unlimited : plan.maxSeats, plan.maxAccounts, plan.maxLeads.toLocaleString(es ? 'es-AR' : 'en-US'), `${plan.credits.toLocaleString(es ? 'es-AR' : 'en-US')} ${id === 'trial' ? c.duringTrial : c.monthly}`, plan.maxClientViewersPerWorkspace === 0 ? c.excluded : plan.maxClientViewersPerWorkspace >= 999 ? c.unlimited : plan.maxClientViewersPerWorkspace, id !== 'trial' && SAAS_PLANS[id].features.crm && SAAS_PLANS[id].features.copilot && SAAS_PLANS[id].features.automations ? c.included : c.excluded, id !== 'trial' && SAAS_PLANS[id].features.publicApi && SAAS_PLANS[id].features.webhooks ? c.included : c.excluded];
          return <article className="land-plan" key={id}><h3>{id === 'trial' ? c.trialName : SAAS_PLANS[id].name}</h3><p className="land-plan-description">{c.planDescriptions[index]}</p><div className="land-price">{id === 'trial' ? c.free : <><small>USD</small> {SAAS_PLANS[id].monthlyPriceUsd}</>}</div><p className="land-price-period">{id === 'trial' ? `${TRIAL_DAYS} ${es ? 'días sin tarjeta' : 'days, no card required'}` : c.perMonth}</p>
            {cta('pricing', id, id === 'trial' ? 'land-action' : 'land-action land-action-outline')}<dl>{values.map((value, i) => <div key={i}><dt>{c.planLabels[i]}</dt><dd>{value}</dd></div>)}</dl></article>;
        })}</div><p className="land-small land-pricing-note">{c.paidNote} {c.baseNote}</p><div className="land-shared-example"><Layers size={24}/><p>{c.sharedExample}</p></div>
        <dl className="land-commercial-definitions">{c.commercialDefinitions.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl><p className="land-small">{c.payment}</p>
      </div></section>

      <section id="preguntas" className="land-section"><div className="land-container land-faq"><div><p className="land-eyebrow">06 / {c.nav[3]}</p><h2>{c.faqTitle}</h2></div><div>{faq.map(item => <details key={item.question}><summary><h3>{item.question}</h3><ChevronDown size={19}/></summary><p>{item.answer}</p></details>)}</div></div></section>
      <section id="empezar" className="land-closing"><div className="land-container"><h2>{c.closingTitle}</h2><p>{c.closingText}</p>{cta('closing')}<p className="land-micro">{c.micro}</p></div></section>
    </main>
    <footer className="land-footer-panel"><div className="land-footer land-container"><div><a href={`/${language}`} className="land-logo"><BrandMark size="sm"/><BrandWordmark/></a><p>{c.footerText}</p><p className="land-small">{es ? 'Un producto de' : 'A product by'} <a href="https://vectrasystems.com.ar">Vectra Systems</a></p></div><nav aria-label={es ? 'Información legal' : 'Legal information'}><a href={'/legal/' + (es ? 'privacidad' : 'privacy')}>{c.privacy}</a><a href={'/legal/' + (es ? 'terminos' : 'terms')}>{c.terms}</a><a href={wa(c.waTrial)}>{c.contact}</a><Link href="/app" prefetch={false}>{c.login}</Link></nav><a className="land-back-top" href="#inicio">{es ? 'Volver arriba' : 'Back to top'}<ArrowUp size={16} aria-hidden="true"/></a></div></footer>
    <LandingAssistant language={language}/>
    <noscript><p className="land-container">{es ? 'El contenido está disponible sin JavaScript. Para crear tu cuenta y usar la demostración interactiva, activa JavaScript en tu navegador.' : 'The page content is available without JavaScript. Enable JavaScript to create your account and use the interactive demo.'}</p></noscript>
    {choice && <Signup choice={choice} close={() => { setChoice(null); const url = new URL(window.location.href); url.searchParams.delete('registro'); window.history.replaceState(null, '', url.pathname + url.search + url.hash); window.dispatchEvent(new PopStateEvent('popstate')); }}/ >}
  </div>;
}
