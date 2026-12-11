# Sendípides — Landing V2 lista para implementar

Fecha: 11 de diciembre de 2026.
Estado: especificación de contenido, interacción y publicación. No constituye un despliegue ni modifica capacidades o planes.
Origen: hallazgos H1–H10 de la consolidación UX/UI, CRO, SEO, GEO y posicionamiento de esta conversación.

## 1. Decisión de posicionamiento

**Software de prospección por email para agencias que gestionan varios clientes.**

La promesa demostrable es organizar campañas, casillas y respuestas en espacios de cliente separados, accesibles desde una cuenta de agencia. No se promete ahorrar un porcentaje de tiempo, mejorar entregabilidad, conseguir reuniones ni superar a otra plataforma sin evidencia.

Convención editorial: «cuenta de agencia» para el contenedor comercial; «espacio de cliente» para el entorno operativo; «casilla» para una cuenta de correo conectada; «bandeja» para la vista de conversaciones. Un espacio se presenta como el espacio de un cliente. El registro debe respetar esta distinción.

## 2. Estructura y navegación

Orden: Hero → demostración entre clientes → campañas y respuestas → resultados y portal → alcance de la prueba → planes → FAQ → cierre.

Cabecera: wordmark oficial | Cómo funciona (#clientes) | Qué puedes probar (#prueba) | Planes (#planes) | Preguntas (#preguntas) | ES/EN | Ingresar (/app) | Probar 12 días gratis.

ES/EN son enlaces a /es/ y /en/, conservando la sección equivalente cuando exista. No dependen de localStorage para decidir qué idioma entrega cada URL.

En móvil: logo, selector de idioma y menú; el menú incluye navegación, ingreso y CTA. Ningún elemento flotante debe cubrir texto, planes, formularios o controles.

Todos los CTA «Probar 12 días gratis» abren la misma experiencia de alta. No hay CTA «Crear cuenta gratis», porque la oferta es una prueba temporal.

## 3. Hero — #inicio

**Objetivo:** identificar producto, comprador y unidad de organización; permitir probar o comprobar cómo funciona.

**Antetítulo:** Software de prospección por email para agencias.

**H1:** Las campañas y respuestas de cada cliente, en su propio espacio.

**Subheadline:** Sendípides reúne la operación de email de tu agencia en una sola cuenta. Conecta las casillas de cada cliente, programa sus campañas y gestiona sus respuestas dentro de su espacio.

**CTA principal:** Probar 12 días gratis.

**Microtexto junto al CTA:** Sin tarjeta · Hasta 2 espacios de cliente · 2 casillas en total.

**CTA secundario:** Ver cómo funciona con dos clientes → #clientes.

**Texto de preparación:** Para enviar, necesitas tus propias casillas y una lista de contactos.

**Contenido visual:** vista frontal y legible del selector «Estudio Sur / Norte Digital», con Estudio Sur activo y tres elementos identificables: Campañas, Casillas y Respuestas. Etiqueta permanente «Demostración con datos de ejemplo». No es un testimonio ni una notificación de un cliente real.

En móvil se priorizan el nombre del cliente y tres resúmenes legibles; no se reduce una tabla de escritorio completa. La versión estática debe explicar el modelo aunque el usuario no interactúe.

## 4. Separación demostrada — #clientes

**Objetivo:** resolver H1 y H2 mostrando la relación cuenta–cliente–campañas–casillas–respuestas.

**H2:** Una cuenta para tu agencia. Un espacio para cada cliente.

**Copy:** Tu cuenta reúne los espacios de tus clientes. En cada espacio organizas sus contactos, campañas, casillas y respuestas. Cambia de cliente para trabajar con la información que le corresponde.

**Guía visible:** Selecciona un cliente y comprueba cómo cambian sus campañas, casillas y respuestas.

**Demo propuesta:**

| Elemento | Estudio Sur | Norte Digital |
| --- | --- | --- |
| Campaña | Distribuidores del sur | Empresas de servicios |
| Casilla | julia@estudio.example | diego@norte.example |
| Respuesta | Lucía: «¿Podrías enviarme más información?» | Mateo: «¿Lo vemos la próxima semana?» |

Los nombres y mensajes son ficticios. Rotularlos como datos de ejemplo dentro de la demo. El cambio debe actualizar los tres elementos conjuntamente, sin mezclar clientes ni mostrar acciones de envío reales.

**Nota de alcance:** La demo de esta página usa datos de ejemplo y no envía correos.

**CTA:** Probar 12 días gratis.

**Criterio funcional:** el contenido debe reproducir un comportamiento comprobado de la aplicación, con teclado, foco visible y nombres accesibles. No fabricar una nueva vista global o un selector que sugiera funciones no existentes. El conjunto de ejemplos también debe ser comprensible en HTML sin ejecutar la interacción.

## 5. Operación diaria — #operacion

**Objetivo:** explicar qué trabajo permite realizar el producto y qué tiene que aportar la agencia.

**H2:** Prepara campañas y responde desde el espacio de cada cliente.

**Introducción:** Desde la conexión de las casillas hasta la conversación, trabaja dentro del cliente que has seleccionado.

### H3: Conecta sus casillas e importa tus contactos

Vincula cuentas de Google Workspace, Microsoft 365 o SMTP/IMAP. Importa tu lista y registra de dónde provienen los contactos.

### H3: Programa el mensaje y sus seguimientos

Prepara la secuencia, asigna las casillas remitentes y define horarios y límites diarios. Revisa los controles DNS y las exclusiones antes de enviar.

### H3: Gestiona las respuestas de ese cliente

Consulta y responde las conversaciones de sus casillas desde la bandeja del espacio. Al cambiar de cliente, trabajas con la bandeja del cliente seleccionado.

**Aclaración junto a la evidencia:** Una casilla es una cuenta de correo conectada. La bandeja reúne las conversaciones de las casillas del espacio.

**Contenido:** capturas legibles de preparación de secuencia y respuesta, con el nombre del cliente visible. Se puede reutilizar el video vigente como evidencia complementaria, sin que sea necesario reproducirlo para entender el flujo.

**CTA contextual:** Ver qué incluye la prueba → #prueba.

## 6. Resultados y portal — #resultados

**Objetivo:** explicar reporting y acceso de clientes sin confundir funciones pagas con la prueba.

**H2:** Consulta los resultados de cada campaña y compártelos con tu cliente.

### H3: Actividad y respuestas por campaña

Consulta mensajes enviados, contactos alcanzados y respuestas. Filtra por fechas para revisar cómo evoluciona la actividad. Las aperturas y los clics se muestran cuando su seguimiento está habilitado.

**Nota de métricas:** Los mensajes enviados incluyen seguimientos. Los contactos alcanzados cuentan contactos distintos dentro de cada campaña y período. Las aperturas son una señal orientativa; no confirman que una persona haya leído el correo.

**Contenido:** vista de ejemplo con nombre de cliente, campaña y período visibles. Tres indicadores principales y una evolución histórica. No mostrar un número de ejemplo como rendimiento conseguido por Sendípides. Los controles avanzados quedan detrás de una acción secundaria «Explorar métricas».

### H3: Acceso de lectura para tus clientes, desde Growth

Invita a tu cliente a consultar su espacio con acceso de solo lectura. Growth incluye hasta 2 lectores por espacio; Agency permite lectores sin límite de plan. Estos lectores no consumen los usuarios operativos del equipo.

**Condición junto al beneficio:** El portal de clientes está disponible desde Growth. No está incluido en la prueba gratuita.

**CTA:** Ver planes con portal de clientes → #planes.

**Acción secundaria:** Consultar por el portal → WhatsApp con mensaje específico, sin afirmar que se reserva automáticamente una reunión.

Mensaje: «Hola, quiero conocer cómo funciona el portal de clientes de Sendípides y revisar si encaja con mi agencia.»

## 7. Prueba como evaluación — #prueba

**Objetivo:** concretar qué se puede comprobar, qué requiere preparación y qué queda fuera.

**H2:** Prueba cómo organizar dos clientes durante 12 días.

**Copy:** Crea un espacio para cada cliente y comprueba cómo se mantienen separadas sus campañas y respuestas. La prueba permite conectar hasta 2 casillas en total: por ejemplo, una por cliente.

**Incluye:**

- Hasta 2 espacios de cliente.
- 1 usuario operativo.
- 2 casillas conectadas en total.
- Hasta 200 registros de contactos en total.
- 200 créditos de verificación durante la prueba.
- Campañas, seguimientos, bandeja y controles DNS.

**Qué necesitas:** tus cuentas de correo y una lista de contactos para enviar una campaña.

**Alcance del equipo:** La prueba permite evaluar la operación con un usuario. No incluye lectores del portal ni varios operadores.

**Ayuda:** ¿Necesitas ayuda con DNS y la primera campaña? Al registrarte puedes coordinar una llamada de 15 minutos por WhatsApp.

**Al terminar:** No solicitamos tarjeta ni hacemos un cobro automático al finalizar la prueba. Si no activas un plan pago, los envíos se detienen y conservas tus listas, secuencias y configuración.

**CTA principal:** Probar 12 días gratis.

**CTA secundario:** Consultar mi caso por WhatsApp.

Mensaje: «Hola, gestiono campañas para varios clientes y quiero consultar si la prueba de Sendípides me permite evaluar mi operación.»

No se afirma que toda una agencia pueda evaluar colaboración con los límites actuales. H5 queda mitigado por claridad y evidencia pública, pero ampliar la evaluación funcional es una decisión de producto pendiente, fuera de esta landing.

## 8. Planes — #planes

**Objetivo:** permitir calcular la capacidad total de la cuenta sin confundirla con capacidad por cliente.

**H2:** Elige la capacidad que necesita tu agencia.

**Copy:** Pagas por tu cuenta de agencia. Los límites de casillas, contactos y usuarios operativos se comparten entre sus espacios. Los lectores del portal tienen un límite por espacio.

| Capacidad | Prueba | Starter | Growth | Agency |
| --- | --- | --- | --- | --- |
| Precio | Gratis durante 12 días | USD 39/mes por cuenta | USD 79/mes por cuenta | USD 149/mes por cuenta |
| Espacios de cliente | Hasta 2 | Hasta 2 | Hasta 5 | Hasta 15 |
| Usuarios operativos totales | 1 | 1 | 3 | Sin límite de plan |
| Casillas conectadas totales | 2 | 5 | 15 | 50 |
| Registros de contactos totales | 200 | 2.500 | 10.000 | 30.000 |
| Créditos de verificación | 200 durante la prueba | 1.500/mes | 5.000/mes | 15.000/mes |
| Lectores de portal por espacio | No incluido | No incluido | Hasta 2 | Sin límite de plan |
| CRM, IA y reglas | No incluido | No incluido | Incluido | Incluido |
| API pública y webhooks | No incluido | No incluido | No incluido | Incluido |

**Descripciones de planes:**

- Prueba: «Comprueba la organización de dos clientes antes de contratar.»
- Starter: «Para un operador que gestiona hasta dos espacios de cliente.»
- Growth: «Para un equipo de hasta tres operadores y cinco espacios, con portal de clientes.»
- Agency: «Para agencias con hasta quince espacios y necesidades de API y webhooks.»

**CTA prueba:** Probar 12 días gratis.

**CTA de cada plan pago:** Elegir Starter / Elegir Growth / Elegir Agency.

**Microtexto junto a los CTA pagos:** Primero creas tu cuenta. El plan se activa al confirmar el pago.

**Ejemplo de cupos:** En Growth puedes distribuir 15 casillas entre hasta 5 espacios. Son 15 casillas para toda la cuenta, no 15 por cliente.

**Definiciones comerciales:**

- Contactos: límite de registros guardados entre los espacios; no es un cupo mensual de mensajes enviados. Una misma dirección guardada en registros distintos puede contar más de una vez.
- Créditos de verificación: saldo destinado a verificar direcciones. No son créditos de envío.
- Usuarios operativos: miembros del equipo con permisos de trabajo según su rol. Los lectores de portal se cuentan por separado.

**Pagos:** Puedes pagar en USD o en pesos argentinos mediante las opciones disponibles en Facturación. Allí revisas el importe y el ciclo antes de confirmar.

**CTA de asistencia:** Consultar qué plan necesito → WhatsApp.

En móvil todos los planes deben resultar localizables y comparables; la prueba no queda oculta por una pestaña paga seleccionada. La frecuencia de los valores procede de las constantes de planes, no de números duplicados en componentes. Las funciones se heredan explícitamente: todos los planes pagos incluyen la operación base de campañas y respuestas.

## 9. Preguntas — #preguntas

**Objetivo:** resolver incertidumbres de categoría, organización, requisitos, capacidad y evaluación.

**H2:** Preguntas sobre Sendípides y la prueba gratuita.

Las preguntas son H3. Sus respuestas se entregan como HTML aunque el acordeón esté cerrado. El JSON-LD debe usar exactamente estas mismas respuestas.

### ¿Qué es Sendípides y para quién está pensado?

Sendípides es un software de prospección por email para agencias que gestionan varios clientes. Permite organizar campañas, casillas conectadas y respuestas en espacios de cliente separados, accesibles desde una cuenta de agencia.

### ¿Qué diferencia hay entre mi cuenta de agencia y un espacio de cliente?

Tu cuenta de agencia reúne los espacios que administras y comparte los cupos de tu plan. Cada espacio organiza la operación de un cliente: sus contactos, campañas, casillas y respuestas.

### ¿Qué reúne la bandeja de respuestas?

La bandeja reúne las conversaciones de las casillas conectadas al espacio seleccionado. Al cambiar de cliente, trabajas con las conversaciones de ese espacio.

### ¿Necesito mis propias casillas y contactos?

Sí. Para el recorrido de campañas descrito aquí, conectas tus propias cuentas de correo e importas tu lista de contactos. Los límites de casillas indican cuántas puedes conectar; no son cuentas de correo que Sendípides te proporciona.

### ¿Los límites son por cliente o por cuenta?

Los límites de casillas, registros de contactos y usuarios operativos se comparten entre los espacios de la cuenta. Los lectores del portal se cuentan por espacio: hasta 2 en Growth y sin límite de plan en Agency.

### ¿Qué incluye la prueba gratuita?

La prueba dura 12 días e incluye hasta 2 espacios, 1 usuario operativo, 2 casillas en total, 200 registros de contactos y 200 créditos de verificación. No requiere tarjeta. El portal de clientes y el acceso de varios operadores no están incluidos.

### ¿Mis clientes pueden consultar sus resultados?

Sí, desde Growth puedes dar acceso de solo lectura al espacio del cliente. Growth incluye hasta 2 lectores por espacio y Agency permite lectores sin límite de plan. Estos accesos no consumen los usuarios operativos del equipo. El portal no está incluido en Starter ni en la prueba.

### ¿Qué sucede cuando termina la prueba?

No se realiza un cobro automático. Si no activas un plan pago, los envíos se detienen y tus listas, secuencias y configuración quedan guardadas.

### ¿Puedo evaluar Sendípides si ya uso otra herramienta?

Puedes usar la prueba con tus propias casillas y una lista de contactos para evaluar la organización por cliente. Si necesitas trasladar secuencias, conversaciones o configuraciones existentes, consulta su alcance con el equipo antes de planificar el cambio.

### ¿Puedo recibir ayuda con la primera campaña?

Sí. Al registrarte puedes coordinar una llamada de 15 minutos por WhatsApp para revisar DNS, conectar tus primeras casillas y preparar tu primera secuencia.

### ¿Las cifras y conversaciones de la demo son reales?

No. La demostración utiliza datos y conversaciones de ejemplo para explicar el funcionamiento. No representan resultados comerciales obtenidos por un cliente.

**CTA contextual:** Consultar mi caso por WhatsApp.

## 10. Cierre — #empezar

**Objetivo:** terminar con una evaluación concreta y acotada.

**H2:** Comprueba cómo trabajar con dos clientes desde una sola cuenta.

**Copy:** Organiza sus campañas y respuestas en espacios separados y evalúa si este flujo encaja con tu agencia.

**CTA principal:** Probar 12 días gratis.

**Microtexto:** Sin tarjeta · 2 espacios · 2 casillas en total · 1 operador.

**CTA secundario:** Volver a la demostración → #clientes.

**Footer:** «Sendípides · Software de prospección por email para agencias.» / «Un producto de Vectra Systems.» Enlaces a las secciones reales, ingreso y páginas legales del idioma. No enlazar páginas comerciales todavía inexistentes.

## 11. Confianza, evidencia y prueba social

| Ubicación | Evidencia inicial | Condición |
| --- | --- | --- |
| Hero | Prueba sin tarjeta y límites próximos al CTA | Deben corresponder a la oferta activada |
| Demo | Cambio entre dos clientes con nombre y ámbito visibles | Datos de ejemplo rotulados y comportamiento fiel |
| Operación | Capturas reales y pasos concretos | Sin tiempo de configuración prometido sin medir |
| Portal | Condición de plan junto al beneficio | No insinuar disponibilidad en la prueba |
| Prueba y planes | Límites, requisitos y comportamiento al vencer | Una sola fuente de datos |
| Footer | Identidad del operador, contacto y páginas legales | Sin sellos ni certificaciones no acreditadas |

**Ubicación futura de prueba social:** después de Resultados y antes de la Prueba. Solo renderizar cuando exista un caso real con permiso: agencia identificada, contexto inicial, uso concreto, resultado verificable y fecha. No mostrar espacios vacíos, frases ficticias, logos no autorizados, cifras sintéticas ni «Más elegido» sin respaldo.

La versión inicial usa evidencia funcional. No presenta esa evidencia como prueba social. La falta de un motivo de cambio probado (H6) no queda completamente resuelta por copy; requiere evidencia comercial real.

## 12. Continuidad del registro

La promesa de un espacio por cliente requiere separar «Nombre de tu agencia» de «Nombre de tu primer cliente». Los datos de agencia no deben utilizarse silenciosamente para consumir un espacio con el nombre de la agencia.

Flujo objetivo: alta de cuenta de agencia → alta del primer espacio de cliente → conexión de casilla/importación según elección del usuario. El segundo cliente se crea como segundo espacio, dentro del mismo cupo. No modificar cuentas existentes ni trasladar datos como parte de este diseño.

Texto de alta: «Crea tu cuenta de agencia» / «Prueba Sendípides durante 12 días sin tarjeta. Después crearás el espacio de tu primer cliente.»

Campos iniciales: Tu nombre; Nombre de tu agencia; Correo de trabajo; Contraseña. Botón: «Empezar prueba de 12 días».

Siguiente paso: «Crea el espacio de tu primer cliente» / «Sus campañas, casillas y respuestas se organizarán aquí.» Campo: «Nombre del cliente». Botón: «Crear espacio de cliente».

Esta continuidad es un requisito de implementación; no afirmar que ya existe en el alta actual.

## 13. SEO

### Metadatos

- ES title: «Software de prospección por email para agencias | Sendípides».
- ES description: «Gestiona campañas, casillas y respuestas en un espacio por cliente. Software de prospección por email para agencias. Prueba 12 días sin tarjeta.»
- EN title: «Cold Email Software for Agencies | Sendípides».
- EN description: «Manage each client's email campaigns, connected mailboxes and replies in a separate workspace. Built for outreach agencies. Try it free for 12 days, no card required.»

Rutas: /es/ y /en/. El origen absoluto será el dominio público confirmado por el proyecto; no introducir un dominio supuesto. Canonical propio en cada idioma y hreflang recíprocos es/en. / puede redirigir de forma permanente a /es/ según la decisión de idioma predeterminado. x-default puede señalar /es/ si ese es el destino predeterminado. No canonicalizar /en/ hacia /es/.

Parámetros de registro y campañas no crean nuevas versiones canónicas. Conservar su función y atribución, pero declarar el canonical de la ruta lingüística. La URL exacta de canonical debe coincidir con el destino final real, incluida la política de slash.

Un H1 por página. H2: los ocho títulos de sección descritos. H3: pasos de operación, resultados/portal, planes y preguntas. Navegación y footer no requieren encabezados comerciales adicionales.

### Rastreo e indexación

- Contenido principal y FAQs disponibles en el HTML inicial por idioma; sin obligación de pulsar el selector.
- Sitemap con URLs canónicas indexables reales, incluidas traducciones y documentos públicos pertinentes.
- robots.txt explícito. No usar Disallow como sustituto de noindex.
- Meta o header noindex para aplicación/acceso cuando corresponda; conservar la autenticación existente.
- Publicación consistente de copy, planes, migraciones y capacidades: no actualizar promesas públicas antes de su disponibilidad.
- Las rutas de demostración son secciones de la página y no se presentan como páginas independientes.

### FAQ schema

Tipo: FAQPage; mainEntity: Question con name y acceptedAnswer de tipo Answer con text. Generar desde la misma colección que renderiza las 11 preguntas y respuestas, en el idioma de la URL.

Los archivos FAQ.es.json y FAQ.en.json acompañan esta propuesta con el contenido completo. No hay preguntas invisibles ni respuestas promocionales adicionales en el schema. No se promete resultado enriquecido: las FAQs tienen valor como información visible aunque no reciban un tratamiento especial en el buscador.

## 14. GEO y entidades

Principales: Sendípides (producto SaaS), Vectra Systems (organización), agencia, cuenta de agencia, cliente de agencia, espacio de cliente, campaña, casilla conectada, bandeja de respuestas y contacto prospectado.

Secundarias: secuencia, seguimiento, operador, lector, portal, plan, crédito de verificación, métrica, proveedor de correo y prueba temporal.

Relaciones semánticas:

- Vectra Systems opera Sendípides.
- Una agencia utiliza una cuenta de agencia.
- La cuenta administra espacios de clientes y sus cupos de plan.
- Cada espacio organiza la operación de un cliente.
- El espacio contiene campañas, contactos, casillas y conversaciones.
- Una campaña contiene mensajes y seguimientos dirigidos a contactos.
- La casilla conectada aporta la cuenta de correo remitente.
- La bandeja presenta conversaciones de las casillas del espacio seleccionado.
- Un operador trabaja según sus permisos; un lector consulta el espacio autorizado.
- El plan define capacidades; el portal tiene condiciones por plan y espacio.
- Una demo muestra datos de ejemplo; un caso real debe estar identificado por separado.

Definición pública de producto: la primera respuesta de FAQ. No duplicar textos en una sección oculta para bots. Los datos estructurados de organización/software, si se añaden, deben coincidir con el contenido visible y no incluir reseñas inventadas.

## 15. Diseño y comportamiento

Mantener el sistema de marca: Outfit para copy/UI, Plus Jakarta Sans exclusivamente para wordmark y JetBrains Mono para datos. Usar BrandMark, BrandWordmark y BrandLogoLockup. Prussian Blue para estructura del producto; Evergreen/Shamrock para identidad y acciones; canvas claro para lectura y comparación. Sobre Prussian Blue usar BrandMark on-dark.

La maqueta es frontal, con jerarquía por información: nombre del cliente → elemento operativo → acción. Las capturas tienen alternativa móvil específica. No se promete que todos los detalles de una captura densa sean legibles al reducirla.

Foco visible, controles táctiles adecuados, teclado en demo y FAQs, texto alternativo descriptivo y contenido disponible sin animación. Medir contraste real de cada combinación; el peso tipográfico no sustituye una comprobación de contraste.

## 16. Medición y aceptación

Medir sin registrar contenido de contactos ni correos: clic CTA, interacción con cambio de cliente, apertura de registro, alta completada, primer espacio, primera casilla y primera campaña. Distinguir visitantes de la demo de registros y de activación; conservar fuente/idioma del acceso.

La aceptación exige: /es/ y /en/ consistentes; planes derivados de la configuración vigente; demo fiel y accesible; límites de prueba visibles; portal condicionado; FAQ y schema idénticos; enlaces reales; ausencia de pruebas sociales ficticias; registro coherente con un espacio por cliente; página pública alineada con las capacidades desplegadas.

## 17. Cobertura de la priorización

| Hallazgo | Tratamiento en esta propuesta |
| --- | --- |
| H1 | Modelo cuenta/espacio definido y continuidad de registro requerida |
| H2 | Demostración con cambio completo entre dos clientes |
| H3 | Condición de coherencia entre versión pública, planes y capacidades |
| H4 | Rutas y copy completos por idioma |
| H5 | Alcance de prueba explicado; la limitación funcional persiste |
| H6 | Evaluación centrada en operación; caso comercial pendiente de evidencia |
| H7 | Cupos totales, lectores por espacio y definiciones próximas a precios |
| H8 | Secuencia única, CTAs consistentes y portal separado del flujo base |
| H9 | Canonical, idiomas, sitemap y política de indexación definidos |
| H10 | FAQ completa y explicación contextual dentro de la landing; no se simula una biblioteca inexistente |
