import { TRIAL_DAYS, TRIAL_QUOTA_CAPS as caps, SAAS_PLANS } from '@/types';
import type { LandingLanguage } from './site';
export type FaqItem = { question: string; answer: string };
const copy: Record<LandingLanguage, FaqItem[]> = {
  "es": [
    {
      "question": "¿Qué es Sendípides y para quién está pensado?",
      "answer": "Sendípides es un software de prospección por email para agencias que gestionan varios clientes. Permite organizar campañas, casillas conectadas y respuestas en espacios de cliente separados, accesibles desde una cuenta de agencia."
    },
    {
      "question": "¿Qué diferencia hay entre mi cuenta de agencia y un espacio de cliente?",
      "answer": "Tu cuenta de agencia reúne los espacios que administras y comparte los cupos de tu plan. Cada espacio organiza la operación de un cliente: sus contactos, campañas, casillas y respuestas."
    },
    {
      "question": "¿Qué reúne la bandeja de respuestas?",
      "answer": "La bandeja reúne las conversaciones de las casillas conectadas al espacio seleccionado. Al cambiar de cliente, trabajas con las conversaciones de ese espacio."
    },
    {
      "question": "¿Necesito mis propias casillas y contactos?",
      "answer": "Sí. Para el recorrido de campañas descrito aquí, conectas tus propias cuentas de correo e importas tu lista de contactos. Los límites de casillas indican cuántas puedes conectar; no son cuentas de correo que Sendípides te proporciona."
    },
    {
      "question": "¿Los límites son por cliente o por cuenta?",
      "answer": "Los límites de casillas, registros de contactos y usuarios operativos se comparten entre los espacios de la cuenta. Los lectores del portal se cuentan por espacio: hasta 2 en Growth y sin límite de plan en Agency."
    },
    {
      "question": "¿Qué incluye la prueba gratuita?",
      "answer": "La prueba dura 12 días e incluye hasta 2 espacios, 1 usuario operativo, 2 casillas en total, 200 registros de contactos y 200 créditos de verificación. No requiere tarjeta. El portal de clientes y el acceso de varios operadores no están incluidos."
    },
    {
      "question": "¿Mis clientes pueden consultar sus resultados?",
      "answer": "Sí, desde Growth puedes dar acceso de solo lectura al espacio del cliente. Growth incluye hasta 2 lectores por espacio y Agency permite lectores sin límite de plan. Estos accesos no consumen los usuarios operativos del equipo. El portal no está incluido en Starter ni en la prueba."
    },
    {
      "question": "¿Qué sucede cuando termina la prueba?",
      "answer": "No se realiza un cobro automático. Si no activas un plan pago, los envíos se detienen y tus listas, secuencias y configuración quedan guardadas."
    },
    {
      "question": "¿Puedo evaluar Sendípides si ya uso otra herramienta?",
      "answer": "Puedes usar la prueba con tus propias casillas y una lista de contactos para evaluar la organización por cliente. Si necesitas trasladar secuencias, conversaciones o configuraciones existentes, consulta su alcance con el equipo antes de planificar el cambio."
    },
    {
      "question": "¿Puedo recibir ayuda con la primera campaña?",
      "answer": "Sí. Al registrarte puedes coordinar una llamada de 15 minutos por WhatsApp para revisar DNS, conectar tus primeras casillas y preparar tu primera secuencia."
    },
    {
      "question": "¿Las cifras y conversaciones de la demo son reales?",
      "answer": "No. La demostración utiliza datos y conversaciones de ejemplo para explicar el funcionamiento. No representan resultados comerciales obtenidos por un cliente."
    }
  ],
  "en": [
    {
      "question": "What is Sendípides and who is it for?",
      "answer": "Sendípides is email outreach software for agencies managing several clients. It organizes campaigns, connected mailboxes and replies in separate client workspaces, accessible from one agency account."
    },
    {
      "question": "What is the difference between my agency account and a client workspace?",
      "answer": "Your agency account brings together the workspaces you manage and shares your plan's allowances. Each workspace organizes one client's contacts, campaigns, mailboxes and replies."
    },
    {
      "question": "What does the inbox bring together?",
      "answer": "The inbox brings together conversations from the mailboxes connected to the selected workspace. When you switch clients, you work with that workspace's conversations."
    },
    {
      "question": "Do I need my own mailboxes and contacts?",
      "answer": "Yes. For the campaign workflow described here, you connect your own email accounts and import your contact list. Mailbox limits describe how many accounts you can connect; they are not email accounts provided by Sendípides."
    },
    {
      "question": "Are the limits per client or per account?",
      "answer": "Mailbox, contact-record and operational-user limits are shared across the account's workspaces. Client portal viewers are counted per workspace: up to 2 on Growth and no plan cap on Agency."
    },
    {
      "question": "What is included in the free trial?",
      "answer": "The trial lasts 12 days and includes up to 2 workspaces, 1 operational user, 2 mailboxes in total, 200 contact records and 200 verification credits. No credit card is required. The client portal and access for multiple operators are not included."
    },
    {
      "question": "Can my clients view their results?",
      "answer": "Yes. Starting on Growth, you can give clients read-only access to their workspace. Growth includes up to 2 viewers per workspace, and Agency has no plan cap on viewers. These viewers do not use your team's operational seats. The portal is not included in Starter or the trial."
    },
    {
      "question": "What happens when the trial ends?",
      "answer": "There is no automatic charge. If you do not activate a paid plan, sending stops and your lists, sequences and settings remain saved."
    },
    {
      "question": "Can I evaluate Sendípides if I already use another tool?",
      "answer": "You can use the trial with your own mailboxes and a contact list to evaluate the client-workspace workflow. If you need to transfer existing sequences, conversations or settings, discuss the scope with the team before planning the switch."
    },
    {
      "question": "Can I get help with my first campaign?",
      "answer": "Yes. After signing up, you can arrange a 15-minute call via WhatsApp to review DNS, connect your first mailboxes and prepare your first sequence."
    },
    {
      "question": "Are the demo's figures and conversations real?",
      "answer": "No. The demo uses sample data and conversations to explain the workflow. They do not represent commercial results achieved by a customer."
    }
  ]
};
export function getFaq(lang: LandingLanguage): FaqItem[] {
  const items = copy[lang].map(item => ({ ...item }));
  const readers = SAAS_PLANS.growth.maxClientViewersPerWorkspace;
  items[4].answer = lang === 'es'
    ? `Los límites de casillas, registros de contactos y usuarios operativos se comparten entre los espacios de la cuenta. Los lectores del portal se cuentan por espacio: hasta ${readers} en Growth y sin límite de plan en Agency.`
    : `Mailbox, contact-record and operational-user limits are shared across the account's workspaces. Client portal viewers are counted per workspace: up to ${readers} on Growth and no plan cap on Agency.`;
  items[5].answer = lang === 'es'
    ? `La prueba dura ${TRIAL_DAYS} días e incluye hasta ${caps.maxWorkspaces} espacios, ${caps.maxSeats} usuario operativo, ${caps.maxAccounts} casillas en total, ${caps.maxLeads} registros de contactos y ${caps.credits} créditos de verificación. No requiere tarjeta. El portal de clientes y el acceso de varios operadores no están incluidos.`
    : `The trial lasts ${TRIAL_DAYS} days and includes up to ${caps.maxWorkspaces} workspaces, ${caps.maxSeats} operational user, ${caps.maxAccounts} mailboxes in total, ${caps.maxLeads} contact records and ${caps.credits} verification credits. No credit card is required. Client portal access and multiple operational users are not included.`;
  items[6].answer = lang === 'es'
    ? `Sí, desde Growth puedes dar acceso de solo lectura al espacio del cliente. Growth incluye hasta ${readers} lectores por espacio y Agency permite lectores sin límite de plan. Estos accesos no consumen los usuarios operativos del equipo. El portal no está incluido en Starter ni en la prueba.`
    : `Yes. Starting on Growth, you can give clients read-only access to their workspace. Growth includes up to ${readers} viewers per workspace; Agency has no plan cap. Viewers do not use operational seats. The portal is not included in Starter or the trial.`;
  return items;
}
