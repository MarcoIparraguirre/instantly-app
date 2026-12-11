import { TRIAL_DAYS } from '@/types';

export const legalContact = 'marcos@vectrasystems.com.ar';
export const legalDocuments = {
  privacidad: {
    lang: 'es', alternate: 'privacy', title: 'Política de privacidad',
    summary: 'Cómo se tratan los datos de las agencias, sus clientes y las personas que reciben campañas a través de Sendípides.',
    sections: [
      ['Quién trata los datos', 'Vectra Systems opera Sendípides desde Mar del Plata, provincia de Buenos Aires, Argentina. Gestiona los datos necesarios para prestar el servicio, administrar las cuentas y atender consultas. Cada agencia decide, por sí misma o por cuenta de su cliente, a quién contactar, con qué finalidad y durante cuánto tiempo conservar sus listas.'],
      ['Datos de cuenta y de campaña', 'Al registrarte, facilitas tu nombre, correo de trabajo y nombre de tu agencia o empresa. En cada espacio se procesan los contactos y campos que importas, las casillas que conectas, el contenido de las secuencias, los mensajes de respuesta y las bajas. Si activas la medición de aperturas o clics, también se registran esos eventos.'],
      ['Para qué se usan y quién puede acceder', 'Sendípides usa esos datos para autenticar usuarios, programar envíos, mostrar conversaciones y reportes, aplicar exclusiones, gestionar pagos y diagnosticar incidencias. El acceso en la agencia depende del espacio y el rol asignados. Intervienen los proveedores de alojamiento, autenticación, correo y pago necesarios para cada operación. Si la agencia usa funciones de IA, el contenido necesario para esa consulta puede enviarse al proveedor de IA configurado.'],
      ['Sesión y facturación', 'Usamos cookies y almacenamiento del navegador para mantener la sesión y recordar preferencias, como el idioma. Si contratas un plan, ingresas los medios de pago en la pasarela habilitada. Sendípides recibe referencias de la operación y su estado para activar la suscripción.'],
      ['Medición de la página pública', 'Registramos eventos como visitas, inicio del registro y creación del primer espacio mediante un identificador aleatorio de sesión del navegador. La medición recoge idioma, canal de llegada y plan seleccionado; no incluye campos del formulario ni contenido de campañas. El identificador vence a las 24 horas o al cerrar la sesión de la pestaña. Los eventos se conservan según la retención de los logs del alojamiento. Respetamos las señales Do Not Track y Global Privacy Control del navegador.'],
      ['Conservación y derechos', 'Los datos se conservan mientras sean necesarios para prestar el servicio, respetar bajas, gestionar la relación de facturación o cumplir obligaciones legales. Puedes solicitar acceso, rectificación, actualización o supresión. Indica el correo involucrado y, si lo conoces, el nombre de la agencia. Podemos pedir datos para verificar tu identidad o derivar el pedido a la agencia responsable.'],
      ['Si recibiste un correo', 'Puedes usar el enlace de baja del mensaje cuando esté disponible o pedir al remitente que deje de escribirte. También puedes contactarnos para identificar la campaña. La Agencia de Acceso a la Información Pública recibe consultas y denuncias sobre el tratamiento de datos personales en Argentina.'],
    ],
  },
  privacy: {
    lang: 'en', alternate: 'privacidad', title: 'Privacy policy',
    summary: 'How Sendípides handles information about agencies, their clients and the people who receive their campaigns.',
    sections: [
      ['Who handles your data', 'Vectra Systems operates Sendípides from Mar del Plata, Buenos Aires Province, Argentina. It manages the data needed to provide the service, administer accounts and respond to requests. Each agency decides, for itself or on behalf of its client, whom to contact, why to contact them and how long to keep its lists.'],
      ['Account and campaign data', 'When you sign up, you provide your name, work email and agency name. Each workspace processes the contacts and fields you import, connected mailboxes, sequence content, replies and opt-outs. If you enable open or click tracking, those events are recorded as well.'],
      ['Purposes and access', 'Sendípides uses this information to authenticate users, schedule emails, display conversations and reports, apply exclusions, manage payments and troubleshoot issues. Access within an agency depends on the assigned workspace and role. Hosting, authentication, email and payment providers take part as needed for each operation. When an agency uses AI features, the content needed for that request may be sent to its configured AI provider.'],
      ['Sessions and billing', 'We use cookies and browser storage to maintain your session and remember preferences such as language. When you purchase a plan, you enter payment details with the payment provider. Sendípides receives transaction references and status updates to activate the subscription.'],
      ['Public-page measurement', 'We record events such as visits, registration starts and first-workspace creation using a random browser-session identifier. Measurement includes language, acquisition channel and selected plan; it does not include form fields or campaign content. The identifier expires after 24 hours or when the tab session ends. Events are retained according to the hosting log retention policy. We respect browser Do Not Track and Global Privacy Control signals.'],
      ['Retention and your rights', 'Data is kept for as long as needed to provide the service, respect opt-outs, handle billing or meet legal obligations. You can request access, correction, updating or deletion. Include the email address concerned and the agency name if known. We may need to verify your identity or refer the request to the responsible agency.'],
      ['If you received an email', 'Use the unsubscribe link when available or ask the sender to stop contacting you. You can also contact us to help identify the campaign. In Argentina, the Agency for Access to Public Information handles questions and complaints about personal data.'],
    ],
  },
  terminos: {
    lang: 'es', alternate: 'terms', title: 'Términos de uso',
    summary: 'Condiciones para crear una agencia en Sendípides, gestionar campañas y contratar un plan.',
    sections: [
      ['El servicio y tu cuenta', 'Sendípides es un producto de Vectra Systems para gestionar campañas de email por espacio de trabajo. Quien administra la agencia debe estar autorizado para actuar por ella, mantener sus datos de cuenta actualizados y asignar a cada usuario los permisos que necesita.'],
      ['Prueba y contratación', `Las cuentas nuevas comienzan con una prueba gratuita de ${TRIAL_DAYS} días, con los límites que se muestran en Planes. Puedes registrarte sin tarjeta. Elegir Starter, Growth o Agency en la landing indica qué plan quieres contratar. Para activarlo, revisa el precio, la moneda, la periodicidad y el medio de pago en Facturación y confirma la operación en la pasarela. El alta por sí sola no genera un cargo.`],
      ['Vencimiento y cobros', 'Al vencer la prueba sin un pago confirmado, se restringen los envíos y las operaciones sujetas al plan. El precio, el ciclo y, cuando corresponda, la renovación de una compra son los informados al confirmar el pago. Para consultas sobre cargos, cancelación o un comprobante, indica el nombre de tu cuenta y la referencia de la operación al escribirnos.'],
      ['Campañas permitidas', 'La agencia debe tener autorización para usar las casillas, los contenidos y las listas que incorpora. Le corresponde documentar el origen de los contactos, identificar al remitente, cumplir la normativa aplicable y atender las solicitudes de baja. Está prohibido suplantar identidades, enviar contenido fraudulento o volver a contactar a quien pidió quedar excluido.'],
      ['Envíos y resultados', 'La agencia elige remitentes, horarios, destinatarios y mensajes, y debe revisar el contenido generado con asistencia de IA antes de usarlo. La entrega y las respuestas también dependen del proveedor de correo y del destinatario. Los resultados de la demo son ilustrativos.'],
      ['Soporte y privacidad', 'Para consultar sobre el servicio, reportar abuso o solicitar el cierre de una cuenta, escribe al contacto que figura al pie. Indica el espacio de trabajo o el mensaje involucrado. La política de privacidad explica el tratamiento de los datos.'],
    ],
  },
  terms: {
    lang: 'en', alternate: 'terminos', title: 'Terms of use',
    summary: 'Conditions for creating an agency in Sendípides, running campaigns and purchasing a plan.',
    sections: [
      ['The service and your account', 'Sendípides is a Vectra Systems product for managing email campaigns by workspace. Agency administrators must be authorised to act on behalf of their agency, keep account information up to date and assign each user the permissions they need.'],
      ['Trial and purchase', `New agencies start with a free ${TRIAL_DAYS}-day trial subject to the limits shown in Pricing. You can sign up without a card. Choosing Starter, Growth or Agency on the landing page indicates the plan you intend to buy. To activate it, review the price, currency, billing cycle and payment method in Billing and confirm the transaction with the payment provider. Signing up by itself does not incur a charge.`],
      ['Expiry and charges', 'When a trial expires without a confirmed payment, sending and operations subject to plan limits are restricted. The price, billing cycle and any renewal terms are those displayed when you confirm the purchase. For billing questions, cancellation or a receipt, contact us with your agency name and the transaction reference.'],
      ['Permitted campaigns', 'The agency must be authorised to use its mailboxes, content and contact lists. It is responsible for documenting how it obtained contacts, identifying the sender, complying with applicable laws and honouring opt-out requests. Impersonation, fraudulent content and contacting someone who has opted out are prohibited.'],
      ['Delivery and results', 'The agency chooses senders, schedules, recipients and messages and must review AI-assisted content before using it. Delivery and replies also depend on the email provider and the recipient. The demo uses illustrative results.'],
      ['Support and privacy', 'For service enquiries, abuse reports or requests to close an account, use the contact below. Include the workspace or message concerned. The privacy policy explains how data is processed.'],
    ],
  },
} as const;

export type LegalSlug = keyof typeof legalDocuments;
