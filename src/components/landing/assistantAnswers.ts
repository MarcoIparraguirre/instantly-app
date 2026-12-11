import type { Language } from '@/i18n/translations';
import { SAAS_PLANS, TRIAL_DAYS, TRIAL_QUOTA_CAPS, type PlanFeatureKey, type WorkspacePlan } from '@/types';

const plans = Object.values(SAAS_PLANS);
const planIds = plans.map(plan => plan.id);
type Topic = 'overview' | 'trial' | 'billing' | 'human' | 'unknown' | 'welcome' | WorkspacePlan;

export type Reply = {
  language: Language;
  topic: Topic;
  text: string;
};

const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function questionLanguage(text: string, fallback: Language): Language {
  if (/\b(que|cuant[oa]s?|cuesta[n]?|cual(es)?|necesito|tengo|quiero|tarjeta|puedo|dias|hablame|hola|incluye|precios?|persona|clientes?|planes)\b/.test(text)) return 'es';
  if (/\b(what|which|how|do|does|is|can|i|my|the|tell|free|price|pricing|cost|days|please|person|hi|hello|clients?|compares?|plans)\b/.test(text)) return 'en';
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
  const seats = amount(p.maxSeats, es ? 'usuario' : 'user', es ? 'usuarios' : 'users', es ? 'usuarios ilimitados' : 'unlimited users');
  const boxes = amount(p.maxAccounts, es ? 'casilla' : 'mailbox', es ? 'casillas' : 'mailboxes', es ? 'casillas ilimitadas' : 'unlimited mailboxes');
  const quotas = es
    ? `${p.name} cuesta USD ${p.monthlyPriceUsd} por mes. Incluye ${spaces}, ${seats}, ${boxes}, ${format(p.maxLeads)} contactos y ${format(p.credits)} créditos.`
    : `${p.name} is USD ${p.monthlyPriceUsd} per month. It includes ${spaces}, ${seats}, ${boxes}, ${format(p.maxLeads)} contacts and ${format(p.credits)} credits.`;
  const capabilities = features.filter(feature => p.features[feature.key]).map(feature => feature[lang]);
  if (!capabilities.length) return quotas;
  return quotas + ' ' + (es ? 'También incluye ' : 'It also includes ') +
    new Intl.ListFormat(es ? 'es' : 'en', { type: 'conjunction' }).format(capabilities) + '.';
}

const counts: Record<string, number> = { un: 1, uno: 1, one: 1, dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4, cinco: 5, five: 5, diez: 10, ten: 10 };

export function answerQuestion(question: string, interfaceLanguage: Language, previous?: Topic): Reply {
  const input = normalize(question.trim());
  const language = questionLanguage(input, interfaceLanguage);
  const es = language === 'es';
  const reply = (topic: Topic, text: string): Reply => ({ language, topic, text });
  const fallback = () => reply('unknown', es
    ? 'Esa consulta necesita al equipo de Sendípides. Podés escribirle a una persona por WhatsApp.'
    : 'Our team can help with that question. You can message someone at Sendípides on WhatsApp.');
  if (/\b(human[oa]?|person[as]?|alguien|asesor[a]?|agente?|representative|someone|whatsapp|soporte|support)\b/.test(input))
    return reply('human', es ? 'Podés hablar con el equipo de Sendípides por WhatsApp.' : 'You can talk to the Sendípides team on WhatsApp.');
  if (/^(hola|buenas|hello|hi|hey)[!. ]*$/.test(input))
    return reply('welcome', es ? '¡Hola! ¿Querés comparar planes o saber cómo funciona la prueba?' : 'Hi! Would you like to compare plans or learn about the trial?');
  if (/reembols|refund|cancel|descuent|discount|factura fiscal|integra|problema|error|\bcustom\b|a medida|enterprise|contrasena|password/.test(input)) return fallback();
  if (/anual|annual|yearly/.test(input)) return reply('billing', es
    ? 'En Facturación podés elegir el ciclo mensual o anual. Ahí ves el importe del plan antes de confirmar el pago.'
    : 'You can choose monthly or annual billing in Billing. Review the plan total there before you confirm payment.');

  const named = planIds.filter(id => new RegExp(`\\b${id}\\b`).test(input));
  const mentionsTrial = /\b(trial|prueba|probar|gratis|gratuit[ao]|free)\b|cuantos dias dura|how long does it last/.test(input);
  if (/tarjeta|credit card|\bcard\b|cobr|charge|bill(ed|ing)?\b|al venc|expir|vence|termina|despues|after|\bpagar\b|checkout/.test(input))
    return reply('billing', es
      ? `Las agencias nuevas empiezan con ${TRIAL_DAYS} días sin tarjeta. Si elegís un plan pago, creás tu agencia y seguís a Facturación. El plan se activa al confirmarse el pago. Si dejás vencer la prueba, se restringen los envíos y no hay cobro automático.`
      : `New agencies start with ${TRIAL_DAYS} days without a card. If you choose a paid plan, create your agency and continue to Billing. The plan activates once payment is confirmed. If the trial expires, sending is restricted and there is no automatic charge.`);

  const requestedFeatures = features.filter(item => item.match.test(input));
  if (requestedFeatures.length) {
    const details = requestedFeatures.map(feature => {
      const available = plans.filter(p => p.features[feature.key]).map(p => p.name).join(es ? ' y ' : ' and ');
      return es ? `Podés usar ${feature.es} con ${available}.` : `You can use ${feature.en} with ${available}.`;
    });
    return reply(named[0] ?? 'overview', details.join(' '));
  }

  if (mentionsTrial || (!named.length && previous === 'trial' && /inclu|limit|cuant|how many|casilla|mailbox|contact|credit/.test(input))) {
    const c = TRIAL_QUOTA_CAPS;
    return reply('trial', es
      ? `La prueba dura ${TRIAL_DAYS} días y podés empezar sin tarjeta. Tenés ${c.maxWorkspaces} espacio, ${c.maxSeats} usuario, ${c.maxAccounts} casillas, ${c.maxLeads} contactos y ${c.credits} créditos de verificación para probar una campaña con tu lista.`
      : `The trial lasts ${TRIAL_DAYS} days, and you can start without a card. You get ${c.maxWorkspaces} workspace, ${c.maxSeats} user, ${c.maxAccounts} mailboxes, ${c.maxLeads} contacts and ${c.credits} verification credits to try a campaign with your own list.`);
  }
  const clientCount = input.match(/\b(\d+|un|uno|one|dos|two|tres|three|cuatro|four|cinco|five|diez|ten)\s+(?:clientes?|clients?|workspaces?|espacios?)\b/);
  if (clientCount) {
    const n = counts[clientCount[1]] ?? Number(clientCount[1]);
    const fit = plans.find(p => p.maxWorkspaces >= n);
    if (!fit || n < 1) return fallback();
    const prefix = es ? 'Si usás un espacio por cliente, el primer plan que cubre esa cantidad es ' : 'With one workspace per client, the first plan that fits is ';
    return reply(fit.id, prefix + fit.name + '. ' + planSummary(fit.id, language));
  }
  if (named.length) return reply(named.length === 1 ? named[0] : 'overview', named.map(id => planSummary(id, language)).join('\n\n'));
  if (previous && planIds.includes(previous as WorkspacePlan) && /cuant|how many|credit|casilla|mailbox|usuarios?|users?|limites?|include|incluye|cuesta|cost/.test(input))
    return reply(previous, planSummary(previous as WorkspacePlan, language));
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
    const overview = plans.map(p => es
      ? `${p.name} · USD ${p.monthlyPriceUsd}/mes · ${p.maxWorkspaces} ${p.maxWorkspaces === 1 ? 'espacio' : 'espacios'}`
      : `${p.name} · USD ${p.monthlyPriceUsd}/month · ${p.maxWorkspaces} ${p.maxWorkspaces === 1 ? 'workspace' : 'workspaces'}`);
    return reply('overview', overview.join('\n') + '\n\n' + (es ? '¿Para cuántos clientes trabajás?' : 'How many clients do you work with?'));
  }
  if (previous === 'overview' && /^(\d+|uno|one|dos|two|tres|three|cuatro|four|cinco|five|diez|ten)[.!]?$/.test(input))
    return answerQuestion(input.replace(/[.!]$/, '') + (es ? ' clientes' : ' clients'), language);
  return fallback();
}
