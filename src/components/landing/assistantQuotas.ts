import { SAAS_PLANS, TRIAL_DAYS, TRIAL_QUOTA_CAPS, type WorkspacePlan } from '@/types';
import type { Language } from '@/i18n/translations';

type QuotaKey = 'maxAccounts' | 'maxLeads' | 'credits' | 'maxWorkspaces' | 'maxSeats';
type PlanSelection = WorkspacePlan | 'trial';
export interface AssistantContext {
  plan?: PlanSelection;
  quota?: QuotaKey;
  requirements?: Partial<Record<QuotaKey, number>>;
  awaitingClients?: boolean;
}
const quotas: { key: QuotaKey; words: string; es: [string, string]; en: [string, string] }[] = [
  { key: 'maxSeats', words: 'usuarios?|users?|seats?|personas?|people|miembros?|colaboradores?|team members?', es: ['usuario', 'usuarios'], en: ['user', 'users'] },
  { key: 'maxAccounts', words: 'casillas?|mailboxes|mailbox|inboxes|inbox|cuentas de (?:email|correo)', es: ['casilla', 'casillas'], en: ['mailbox', 'mailboxes'] },
  { key: 'maxLeads', words: 'contactos?|contacts?|leads?', es: ['contacto', 'contactos'], en: ['contact', 'contacts'] },
  { key: 'credits', words: 'creditos?|credits?', es: ['crédito de verificación', 'créditos de verificación'], en: ['verification credit', 'verification credits'] },
  { key: 'maxWorkspaces', words: 'espacios?|workspaces?|clientes?|clients?', es: ['espacio', 'espacios'], en: ['workspace', 'workspaces'] },
];
const numbers: Record<string, number> = { cero: 0, zero: 0, un: 1, una: 1, uno: 1, one: 1, dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4, cinco: 5, five: 5, seis: 6, six: 6, siete: 7, seven: 7, ocho: 8, eight: 8, nueve: 9, nine: 9, diez: 10, ten: 10, once: 11, eleven: 11, doce: 12, twelve: 12, trece: 13, thirteen: 13, catorce: 14, fourteen: 14, quince: 15, fifteen: 15, veinte: 20, twenty: 20 };
const numberPattern = `(?:\\d{1,3}(?:[.,]\\d{3})+|\\d+|${Object.keys(numbers).join('|')})`;
const quantity = (value: string) => numbers[value] ?? Number(value.replace(/[.,]/g, ''));
const limits = (plan: PlanSelection) => plan === 'trial' ? TRIAL_QUOTA_CAPS : SAAS_PLANS[plan];
const capacity = (plan: PlanSelection, key: QuotaKey) => {
  const n = limits(plan)[key];
  return (key === 'maxSeats' || key === 'maxAccounts') && n >= 999 ? Infinity : n;
};
const plans = Object.values(SAAS_PLANS).sort((a, b) => a.monthlyPriceUsd - b.monthlyPriceUsd);

export function answerQuotaQuestion(input: string, language: Language, context: AssistantContext) {
  const es = language === 'es';
  const matched = quotas.filter(q => new RegExp(`\\b(?:${q.words})\\b`).test(input));
  if (!matched.length && context.quota && /^(?:(?:y|and)\s+)?(?:cuantos?(?:\s+(?:son|tengo|incluye|incluyen|permite))?|how many(?:\s+(?:are included|do i get))?)[?!. ]*$/.test(input)) {
    matched.push(quotas.find(q => q.key === context.quota)!);
  }
  if (!matched.length && context.quota === 'credits' && /^(?:y\s+)?(?:para que(?: sirven| son)?|de que|como se usan)[?!. ]*$/.test(input)) matched.push(quotas.find(q => q.key === 'credits')!);
  const response = (topic: 'credits' | 'quota' | 'unknown' | PlanSelection, text: string, next = context) => ({ topic, text, context: next, language });
  const display = (plan: PlanSelection, key: QuotaKey) => {
    const q = quotas.find(q => q.key === key)!;
    const n = capacity(plan, key);
    return n === Infinity ? (es ? `${q.es[1]} sin límite` : `Unlimited ${q.en[1]}`)
      : `${n.toLocaleString(es ? 'es-AR' : 'en-US')} ${q[language][n === 1 ? 0 : 1]}`;
  };
  const planName = (plan: PlanSelection) => plan === 'trial' ? (es ? 'la prueba gratuita' : 'the free trial') : SAAS_PLANS[plan].name;
  const creditQuestion = matched.some(q => q.key === 'credits');
  if (creditQuestion && /agot|acaban|run out|no (me )?quedan/.test(input)) return response('credits', es
    ? 'Al agotar el saldo no puedes solicitar más verificaciones de email con esos créditos. El saldo disponible lo ves en tu espacio. Los límites de envío se gestionan aparte.'
    : 'Once the balance is exhausted, you cannot request more email verifications with those credits. Check your workspace for the available balance. Sending limits are managed separately.', { ...context, quota: 'credits' });
  const creditMeaning = creditQuestion && (/de que|para que|que (son|significa)|como (se |los )?(usan|consumen)|what.*(for|mean)|what are|how.*(used|work|consum)/.test(input) || !/cuant|how many|how much|inclu|limite|limit|necesito|need|\d/.test(input));
  if (creditMeaning) return response('credits', es
    ? 'Son créditos para verificar direcciones de email antes de enviar. Cada verificación solicitada consume 1 crédito y ayuda a detectar direcciones inválidas o riesgosas. Por ejemplo, verificar 100 direcciones consume 100 créditos. El envío de campañas tiene límites aparte; la verificación no garantiza la entrega.'
    : 'These credits are for verifying email addresses before sending. Each requested verification uses 1 credit and helps flag invalid or risky addresses. For example, verifying 100 addresses uses 100 credits. Campaign sending has separate limits; verification does not guarantee delivery.', { ...context, quota: 'credits' });

  const requested: Partial<Record<QuotaKey, number>> = {};
  for (const q of quotas) {
    const match = input.match(new RegExp(`(?<![\\d.,-])\\b(${numberPattern})\\s+(?:${q.words})\\b`));
    if (match) requested[q.key] = quantity(match[1]);
  }
  if (!Object.keys(requested).length) {
    const team = input.match(new RegExp(`\\b(?:somos|we are|there are)\\s+(${numberPattern})(?:\\s+(?:en (?:mi|el|nuestro) equipo|on (?:my|our|the) team))?(?:[?.!, ]|$)`));
    if (team && (!matched.length || matched.some(q => q.key === 'maxSeats'))) requested.maxSeats = quantity(team[1]);
  }
  if (!Object.keys(requested).length && (context.quota || context.awaitingClients)) {
    const short = input.match(new RegExp(`^(?:(?:y|and)\\s+)?(?:(?:para|for)\\s+)?(${numberPattern})[?!. ]*$`));
    if (short) requested[context.awaitingClients ? 'maxWorkspaces' : context.quota!] = quantity(short[1]);
  }
  const keys = Object.keys(requested) as QuotaKey[];
  const recommends = /que (plan|me conviene)|cual (plan|me conviene)|which plan|recommend/.test(input);
  const eligibilityFollowup = /^(?:(?:y|and|pero|but)\s+)?(?:(?:con|with|en|on|el plan|the plan)\s+)?(?:gratis|prueba|trial|free|starter|growth|agency)[?!. ]*$|me sirve|puedo usar|can (?:i|we) use/.test(input);
  if (keys.length || ((recommends || eligibilityFollowup) && context.requirements)) {
    const requirements = { ...context.requirements, ...requested };
    const entries = Object.entries(requirements) as [QuotaKey, number][];
    const fits = (plan: PlanSelection) => entries.every(([key, value]) => value > 0 && Number.isSafeInteger(value) && capacity(plan, key) >= value);
    const fit = plans.find(p => fits(p.id));
    if (!fit) return response('unknown', es
      ? 'No encontré un plan publicado que cubra esas cantidades. El equipo puede ayudarte a revisar lo que necesitas.'
      : 'No published plan covers those quantities. Our team can help review your requirements.', { ...context, requirements });
    const needed = entries.map(([key, value]) => {
      const q = quotas.find(q => q.key === key)!;
      return `${value} ${q[language][value === 1 ? 0 : 1]}`;
    }).join(es ? ' y ' : ' and ');
    const summary = entries.map(([key]) => display(fit.id, key)).join(es ? ' y ' : ' and ');
    const scope = context.plan;
    const prefix = entries.some(([key]) => key === 'maxWorkspaces')
      ? (es ? 'Contando un espacio por cliente, ' : 'With one workspace per client, ') : '';
    const next: AssistantContext = { ...context, requirements, awaitingClients: false, quota: keys.length === 1 ? keys[0] : undefined, plan: scope && fits(scope) ? scope : fit.id };
    if (scope && fits(scope)) return response(scope, (es
      ? `Sí, ${planName(scope)} permite ${needed}.`
      : `Yes, ${planName(scope)} supports ${needed}.`) + (scope === 'trial' ? (es ? ` Es una prueba de ${TRIAL_DAYS} días, no un plan gratis permanente.` : ` It is a ${TRIAL_DAYS}-day trial, not a permanent free plan.`) : ''), next);
    const no = scope ? (es
      ? `No, ${planName(scope)} no alcanza para ${needed}: incluye ${entries.map(([key]) => display(scope, key)).join(' y ')}. `
      : `No, ${planName(scope)} does not cover ${needed}: it includes ${entries.map(([key]) => display(scope, key)).join(' and ')}. `) : '';
    return response(fit.id, no + prefix + (es
      ? `El primer plan que cubre esa cantidad es ${fit.name}, con ${summary}, a USD ${fit.monthlyPriceUsd}/mes.`
      : `The first plan that covers that is ${fit.name}, with ${summary}, at USD ${fit.monthlyPriceUsd}/month.`), next);
  }
  // Specific quota questions precede the generic trial/plan description.
  const asksClientPortal = /\bportal\b/.test(input) && matched.every(q => q.key === 'maxWorkspaces');
  if (matched.length && !asksClientPortal && /cuant|how many|how much|inclu|limite|limit|ilimitad|unlimited|\bplan|puedo|can i|admite|allows/.test(input)) {
    const q = matched[0];
    const next = { ...context, quota: q.key, awaitingClients: false };
    if (context.plan) return response(context.plan, es
      ? `${planName(context.plan)} incluye ${matched.map(m => display(context.plan!, m.key)).join(' y ')}.`
      : `${planName(context.plan)} includes ${matched.map(m => display(context.plan!, m.key)).join(' and ')}.`, next);
    return response('quota', (es ? 'Límites por plan:\n' : 'Limits by plan:\n') + plans.map(p => `${p.name} · ${display(p.id, q.key)}`).join('\n'), next);
  }
  return undefined;
}
