import type { Language } from '@/i18n/translations';
import { SAAS_PLANS, TRIAL_DAYS, TRIAL_QUOTA_CAPS, type PlanFeatureKey, type WorkspacePlan } from '@/types';
import { answerQuotaQuestion, type AssistantContext } from './assistantQuotas';

const plans = Object.values(SAAS_PLANS);
const planIds = plans.map(plan => plan.id);
type Topic = 'overview' | 'trial' | 'billing' | 'human' | 'unknown' | 'welcome' | 'analytics' | 'credits' | 'quota' | WorkspacePlan;

export type Reply = {
  language: Language;
  topic: Topic;
  text: string;
  context?: AssistantContext;
};

const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f¿¡]/g, '');

function questionLanguage(text: string, fallback: Language): Language {
  if (/\b(que|cuant[oa]s?|cuesta[n]?|cual(es)?|necesito|tengo|quiero|tarjeta|puedo|puedes|tienes|quieres|dias|hablame|hola|incluye|precios?|persona|clientes?|planes|casillas?|correos?|configurar|agendar|llamada|ayuda)\b/.test(text)) return 'es';
  if (/\b(what|which|how|do|does|is|can|i|my|the|tell|free|price|pricing|cost|days|please|person|hi|hello|clients?|compares?|plans|mailboxes?|configure|schedule|book|setup|own)\b/.test(text)) return 'en';
  return fallback;
}

const features: { match: RegExp; key: PlanFeatureKey; es: string; en: string }[] = [
  { match: /\bportal\b|read.only|solo lectura/, key: 'clientPortal', es: 'el portal de lectura para clientes', en: 'the read-only client portal' },
  { match: /\bwebhooks?\b/, key: 'webhooks', es: 'los webhooks', en: 'webhooks' },
  { match: /\bapi\b/, key: 'publicApi', es: 'la API pública', en: 'the public API' },
  { match: /\bcrm\b/, key: 'crm', es: 'el CRM', en: 'the CRM' },
  { match: /\b(ia|ai)\b|inteligencia artificial|artificial intelligence/, key: 'aiPersonalize', es: 'la personalización con IA', en: 'AI personalisation' },
  { match: /automatiza|automations?\b/, key: 'automations', es: 'las automatizaciones', en: 'automations' },
];

function planSummary(id: WorkspacePlan, lang: Language): string {
  const p = SAAS_PLANS[id];
  const es = lang === 'es';
  const format = (n: number) => n.toLocaleString(es ? 'es-AR' : 'en-US');
  const amount = (n: number, single: string, plural: string, unlimited: string) =>
    n >= 999 ? unlimited : `${format(n)} ${n === 1 ? single : plural}`;
  const spaces = amount(p.maxWorkspaces, es ? 'espacio' : 'workspace', es ? 'espacios' : 'workspaces', '');
  const seats = amount(p.maxSeats, es ? 'usuario operativo' : 'team seat', es ? 'usuarios operativos' : 'team seats', es ? 'usuarios operativos ilimitados' : 'unlimited team seats');
  const boxes = amount(p.maxAccounts, es ? 'casilla propia' : 'own mailbox', es ? 'casillas propias' : 'own mailboxes', es ? 'casillas ilimitadas' : 'unlimited mailboxes');
  const portalQuota = p.features.clientPortal
    ? p.maxClientViewersPerWorkspace >= 999
      ? (es ? ' con lectores ilimitados por espacio' : ' with unlimited viewers per workspace')
      : (es ? ` con hasta ${p.maxClientViewersPerWorkspace} lectores por espacio` : ` with up to ${p.maxClientViewersPerWorkspace} viewers per workspace`)
    : '';
  const quotas = es
    ? `${p.name} cuesta USD ${p.monthlyPriceUsd} por mes. Incluye en total ${spaces}, ${seats}, ${boxes}, ${format(p.maxLeads)} contactos y ${format(p.credits)} créditos.`
    : `${p.name} is USD ${p.monthlyPriceUsd} per month. It includes ${spaces}, ${seats}, ${boxes}, ${format(p.maxLeads)} contacts and ${format(p.credits)} credits total.`;
  const capabilities = features
    .filter(feature => p.features[feature.key])
    .map(feature => (feature.key === 'clientPortal' ? feature[lang] + portalQuota : feature[lang]));
  if (!capabilities.length) return quotas;
  return quotas + ' ' + (es ? 'También incluye ' : 'It also includes ') +
    new Intl.ListFormat(es ? 'es' : 'en', { type: 'conjunction' }).format(capabilities) + '.';
}

const counts: Record<string, number> = { un: 1, uno: 1, one: 1, dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4, cinco: 5, five: 5, diez: 10, ten: 10, once: 11, eleven: 11, doce: 12, twelve: 12, trece: 13, thirteen: 13, catorce: 14, fourteen: 14, quince: 15, fifteen: 15 };

export function answerQuestion(question: string, interfaceLanguage: Language, previous?: Topic | Reply): Reply {
  const input = normalize(question.trim());
  const previousTopic = typeof previous === 'string' ? previous : previous?.topic;
  const inherited = typeof previous === 'object' ? previous.context : undefined;
  const named = planIds.filter(id => id === 'agency'
    ? /\bagency\b/.test(input.replace(/\b(?:my|our|your|the|an|mi|nuestra|tu|una)\s+agency\b(?!\s+plan)/g, ''))
    : new RegExp(`\\b${id}\\b`).test(input));
  const mentionsTrial = /\b(trial|prueba|probar|gratis|gratuit[ao]|free)\b|cuantos dias dura|how long does it last/.test(input);
  const context: AssistantContext = { ...inherited,
    plan: mentionsTrial ? 'trial' : named.length === 1 ? named[0] : inherited?.plan ?? (previousTopic === 'trial' ? 'trial' : planIds.includes(previousTopic as WorkspacePlan) ? previousTopic as WorkspacePlan : undefined),
    awaitingClients: inherited?.awaitingClients ?? previousTopic === 'overview',
  };
  const language = questionLanguage(input, typeof previous === 'object' ? previous.language : interfaceLanguage);
  const es = language === 'es';
  const reply = (topic: Topic, text: string): Reply => ({ language, topic, text, context });
  const fallback = () => reply('unknown', es
    ? 'No tengo información suficiente para responder esa consulta con certeza. Puedes confirmarla con el equipo de Sendípides por WhatsApp.'
    : 'I do not have enough information to answer that question reliably. You can confirm it with the Sendípides team on WhatsApp.');
  if (/\b(human[oa]?|asesor[a]?|agente?|representative|whatsapp|soporte|support)\b|(?:hablar|contactar|talk|speak|chat).*(?:persona|person|alguien|someone)/.test(input))
    return reply('human', es ? 'Puedes hablar con el equipo de Sendípides por WhatsApp.' : 'You can talk to the Sendípides team on WhatsApp.');
  if (/^(hola|buenas|hello|hi|hey)[!. ]*$/.test(input))
    return reply('welcome', es ? '¡Hola! ¿Quieres comparar planes o saber cómo funciona la prueba?' : 'Hi! Would you like to compare plans or learn about the trial?');
  // Resolve the specific payment question before trial, quotas or generic billing.
  if (/reembols|refund|cancel|descuent|discount|factura fiscal|integra|problema|error|\bcustom\b|a medida|enterprise|contrasena|password/.test(input)) return fallback();
  if (/\b(euros?|eur|reales|brl|chilenos|uruguayos|mexicanos|colombianos|cuotas|installments?|transferencia|transfer|efectivo|cash|cripto|crypto|bitcoin|paypal)\b/.test(input)) return fallback();
  const asksExchangeRate = /tipo de cambio|cotizacion|exchange rate|conversion/.test(input);
  if (!asksExchangeRate && /\b(pesos?|ars|moneda|currency|currencies|dolares?|dollars?|usd)\b|mercado\s*pago/.test(input))
    return reply('billing', es
      ? 'Sí, puedes pagar en pesos argentinos (ARS) con Mercado Pago cuando esté habilitado en Facturación. Los precios de los planes se publican en USD; antes de pagar verás el tipo de cambio aplicado y el total en pesos. Elige tu plan y Mercado Pago en Facturación para revisar el importe.'
      : 'You can pay in Argentine pesos (ARS) through Mercado Pago when it is enabled in Billing. Plan prices are listed in USD; the applied exchange rate and total in pesos are shown before payment. Choose your plan and Mercado Pago in Billing to review the amount.');
  if (asksExchangeRate)
    return reply('billing', es
      ? 'Facturación muestra el tipo de cambio USD a ARS aplicado y el total en pesos al elegir Mercado Pago. El importe se calcula con la cotización disponible en ese momento; revísalo antes de confirmar el pago.'
      : 'Billing shows the applied USD to ARS exchange rate and the total in pesos when you select Mercado Pago. The amount uses the rate available at that time; review it before confirming payment.');
  if (/medios? de pago|formas? de pago|metodos? de pago|como (?:puedo )?pag|payment methods?|how (?:can|do) i pay|tarjeta de credito|\b(debito|debit|credit card|stripe|lemon squeezy)\b/.test(input))
    return reply('billing', es
      ? 'En Facturación ves los medios de pago habilitados: Mercado Pago para ARS y Stripe o Lemon Squeezy para USD. Mercado Pago permite saldo, débito o crédito según las opciones del checkout. Elige un medio disponible y revisa el total antes de pagar; el plan se activa cuando se confirma el pago.'
      : 'Billing lists the enabled payment methods: Mercado Pago for ARS and Stripe or Lemon Squeezy for USD. Mercado Pago supports wallet balance, debit or credit according to the checkout options. Choose an available method and review the total before paying; the plan activates once payment is confirmed.');
  if (/\b(demo|llamada|onboarding)\b|\bagendar\b|\bbook\s+(?:a\s+)?(?:demo|call)\b|(?:ayuda|help).*(?:configurar|set\s*up|dns|primera\s+campana|first\s+campaign)/.test(input))
    return reply('human', es
      ? 'Podemos hacer una llamada de 15 minutos por WhatsApp para mostrarte Sendípides, revisar tus registros DNS y ayudarte a dejar lista tu primera campaña.'
      : 'We can hop on a 15-minute call via WhatsApp to walk through Sendípides, check your DNS records, and help set up your first campaign.');
  const asksQuotaQuantity = /\b\d+\s+(?:casillas?|mailboxes|usuarios?|users?|clientes?|clients?|espacios?|workspaces?)|cuant|how many|how much|limite|limit|ilimitad|unlimited/.test(input);
  if (!asksQuotaQuantity && /\b(smtp|imap|oauth|google\s*workspace|microsoft\s*365|gmail|outlook|spf|dkim|dmarc|dns|propias?|own|provee|provide)\b/.test(input))
    return reply('overview', es
      ? 'Sendípides no provee casillas de correo: conectas tus propias cuentas (Google Workspace, Microsoft 365 o servidores SMTP/IMAP). La plataforma rota tus casillas, aplica límites diarios por envío y te permite revisar SPF, DKIM y DMARC antes de lanzar.'
      : 'Sendípides does not provide email accounts: you connect your own mailboxes (Google Workspace, Microsoft 365, or SMTP/IMAP). The platform rotates mailboxes, applies daily sending caps, and lets you check SPF, DKIM, and DMARC before sending.');
  const quotaReply = answerQuotaQuestion(input, language, context);
  if (quotaReply) return quotaReply;
  if (/metricas?|analitica|analytics|estadisticas?|historico|historical|aperturas?|open rates?|clicks?|clics?|filtros? por fechas?|date filters?/.test(input)) return reply('analytics', es
    ? 'Puedes ver mensajes enviados, contactos alcanzados, aperturas y clics únicos, respuestas, rebotes y bajas por campaña. Filtra por fechas y zona horaria, y consulta la evolución diaria, semanal o mensual. Aperturas y clics requieren seguimiento habilitado; una apertura es una señal orientativa, no una confirmación de lectura. El historial anterior al registro puede ser parcial.'
    : 'Review messages sent, contacts reached, unique opens and clicks, replies, bounces and opt-outs by campaign. Filter by date and time zone, and view daily, weekly or monthly trends. Opens and clicks require tracking enabled; an open is an indicative signal, not confirmation of reading. Earlier history may be partial.');
  if (/anual|annual|yearly/.test(input)) return reply('billing', es
    ? 'En Facturación puedes elegir el ciclo mensual o anual. Ahí ves el importe del plan antes de confirmar el pago.'
    : 'You can choose monthly or annual billing in Billing. Review the plan total there before you confirm payment.');

  if (/tarjeta|\bcard\b|cobr|charge|al venc|expir|vence|termina|despues|after/.test(input))
    return reply('billing', es
      ? `Las cuentas nuevas empiezan con ${TRIAL_DAYS} días sin tarjeta. Si eliges un plan pago, creas tu cuenta y sigues a Facturación. El plan se activa al confirmarse el pago. Si dejas vencer la prueba, se restringen los envíos y no hay cobro automático.`
      : `New accounts start with ${TRIAL_DAYS} days without a card. If you choose a paid plan, create your account and continue to Billing. The plan activates once payment is confirmed. If the trial expires, sending is restricted and there is no automatic charge.`);

  if (/\b(activar|activacion|activate|activation)\b|como (?:lo )?activo|cuando se activa|^(?:(?:donde|como) (?:puedo )?(?:pagar|pago)|pagar|pago|checkout|facturacion|billing)[?!. ]*$/.test(input))
    return reply('billing', es
      ? 'Para activar un plan pago, crea tu cuenta, entra a Facturación y elige el plan y un medio de pago habilitado. Ahí puedes revisar el total antes de confirmar. Los límites del plan se activan al confirmarse el pago.'
      : 'To activate a paid plan, create your account, open Billing, and choose a plan and an enabled payment method. Review the total before confirming. Plan limits activate once payment is confirmed.');

  const requestedFeatures = features.filter(item => item.match.test(input));
  if (requestedFeatures.length) {
    const details = requestedFeatures.map(feature => {
      const available = plans.filter(p => p.features[feature.key]).map(p => p.name).join(es ? ' y ' : ' and ');
      return es ? `Puedes usar ${feature.es} con ${available}.` : `You can use ${feature.en} with ${available}.`;
    });
    return reply(named[0] ?? 'overview', details.join(' '));
  }

  if (mentionsTrial || (!named.length && context.plan === 'trial' && /inclu|limit|cuant|how many/.test(input))) {
    const c = TRIAL_QUOTA_CAPS;
    const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`;
    return reply('trial', es
      ? `La prueba dura ${TRIAL_DAYS} días y puedes empezar sin tarjeta. Tienes ${plural(c.maxWorkspaces, 'espacio', 'espacios')}, ${plural(c.maxSeats, 'usuario', 'usuarios')}, ${plural(c.maxAccounts, 'casilla', 'casillas')}, ${c.maxLeads} contactos y ${c.credits} créditos de verificación para probar una campaña con tu lista.`
      : `The trial lasts ${TRIAL_DAYS} days, and you can start without a card. You get ${plural(c.maxWorkspaces, 'workspace', 'workspaces')}, ${plural(c.maxSeats, 'user', 'users')}, ${plural(c.maxAccounts, 'mailbox', 'mailboxes')}, ${c.maxLeads} contacts and ${c.credits} verification credits to try a campaign with your own list.`);
  }
  const clientCount = input.match(/\b(\d+|un|uno|one|dos|two|tres|three|cuatro|four|cinco|five|diez|ten|once|eleven|doce|twelve|trece|thirteen|catorce|fourteen|quince|fifteen)\s+(?:clientes?|clients?|workspaces?|espacios?)\b/);
  if (clientCount) {
    const n = counts[clientCount[1]] ?? Number(clientCount[1]);
    const fit = plans.find(p => p.maxWorkspaces >= n);
    if (!fit || n < 1) return fallback();
    const prefix = es ? 'Si usas un espacio por cliente, el primer plan que cubre esa cantidad es ' : 'With one workspace per client, the first plan that fits is ';
    return reply(fit.id, prefix + fit.name + '. ' + planSummary(fit.id, language));
  }
  if (named.length) return reply(named.length === 1 ? named[0] : 'overview', named.map(id => planSummary(id, language)).join('\n\n'));
  if (context.plan && context.plan !== 'trial' && /cuant|how many|credit|casilla|mailbox|usuarios?|users?|limites?|include|incluye|cuesta|cost/.test(input))
    return reply(context.plan, planSummary(context.plan, language));
  const quota = ([
    { match: /casillas?|mailboxes|mailbox|inboxes/, key: 'maxAccounts', es: 'Casillas', en: 'Mailboxes' },
    { match: /usuarios?|users?|seats?/, key: 'maxSeats', es: 'Usuarios', en: 'Users' },
    { match: /contactos?|contacts?|leads?/, key: 'maxLeads', es: 'Contactos', en: 'Contacts' },
    { match: /creditos?|credits?/, key: 'credits', es: 'Créditos', en: 'Credits' },
    { match: /espacios?|workspaces?|clientes?|clients?/, key: 'maxWorkspaces', es: 'Espacios', en: 'Workspaces' },
  ] as const).find(item => item.match.test(input));
  if (quota && /cuant|limite|limit|how many|how much|ilimitad|unlimited|\bplan/.test(input)) {
    const rows = plans.map(plan => {
      const n = plan[quota.key];
      const unlimited = (quota.key === 'maxAccounts' || quota.key === 'maxSeats') && n >= 999;
      return plan.name + ' · ' + (unlimited ? (es ? 'Sin límite' : 'Unlimited') : n.toLocaleString(es ? 'es-AR' : 'en-US'));
    });
    return reply('overview', quota[language] + (es ? ' por plan' : ' by plan') + '\n' + rows.join('\n'));
  }
  if (/\b(plan(es|s)?|precios?|pricing|prices?|costs?|cuesta[n]?|comparar|compare)\b|cuanto (sale|vale)/.test(input)) {
    context.awaitingClients = true;
    context.plan = undefined;
    context.quota = undefined;
    const overview = plans.map(p => es
      ? `${p.name} · USD ${p.monthlyPriceUsd}/mes · ${p.maxWorkspaces} ${p.maxWorkspaces === 1 ? 'espacio' : 'espacios'}`
      : `${p.name} · USD ${p.monthlyPriceUsd}/month · ${p.maxWorkspaces} ${p.maxWorkspaces === 1 ? 'workspace' : 'workspaces'}`);
    return reply('overview', overview.join('\n') + '\n\n' + (es ? '¿Para cuántos clientes trabajas?' : 'How many clients do you work with?'));
  }
  if (previousTopic === 'overview' && /^(\d+|uno|one|dos|two|tres|three|cuatro|four|cinco|five|diez|ten|once|eleven|doce|twelve|trece|thirteen|catorce|fourteen|quince|fifteen)[.!]?$/.test(input))
    return answerQuestion(input.replace(/[.!]$/, '') + (es ? ' clientes' : ' clients'), language);
  return fallback();
}
