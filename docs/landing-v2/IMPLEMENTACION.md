# Landing V2 — Implementación y validación

11 de diciembre de 2026. Rama: `codex/landing-agencias-v2`. Base: `22e0a8c`.

Implementa la propuesta aprobada en `PROPUESTA.md` y `COPY_EN.md`. Esta entrega es código y vista local para revisión; no acredita un despliegue en producción ni una mejora de conversión medida.

## Alcance entregado

- Hero para agencias, demo de dos clientes que cambia campaña/casilla/respuesta conjuntamente y datos ficticios identificados.
- Secuencia de operación, video existente opcional, resultados resumidos y exploración de métricas bajo demanda. El resumen y la vista ampliada parten del mismo ejemplo: 384 envíos, 220 contactos alcanzados y 36 respuestas.
- Portal separado de la prueba; requisitos, vencimiento, cupos totales y lectores por espacio explícitos.
- Cuatro planes visibles también en móvil. Precios, capacidades y funciones proceden de `SAAS_PLANS` y `TRIAL_QUOTA_CAPS`.
- Registro en dos pasos: cuenta de agencia y primer espacio con el nombre del cliente. No se crea un espacio con el nombre de la agencia al registrarse desde la landing. Las cuentas existentes continúan sin crear otro espacio. Una elección de plan pago conduce a Facturación; no activa el plan sin pago.
- Español e inglés en `/es` y `/en`, prerenderizados y con `html lang` propio. `/` redirige mediante 308 a `/es`, conservando query strings.
- Canonical propio, hreflang recíproco, Open Graph, Organization/SoftwareApplication y FAQPage. Las 11 FAQ visibles y su schema comparten colección. Sitemap y robots; la aplicación declara `noindex, nofollow`.
- Instrumentación propia de visitas, CTA, demo, registro, primer espacio, primera casilla y primera campaña. No se añadieron testimonios, logos de clientes ni cifras de resultados comerciales.

## Arquitectura

Se usan varios root layouts de Next.js para resolver el idioma en el servidor sin leer cabeceras dinámicas ni modificar el idioma después de hidratar. `RootDocument` comparte fuentes, estilos globales y providers. `/app`, rutas API y documentos legales mantienen sus URLs. La landing usa el idioma de la ruta; la aplicación conserva su selector de preferencias.

`registration.ts` concentra las transiciones del registro y el retorno de confirmación. `AuthContext` permite diferir el primer espacio y sincroniza la sesión después de crearlo. Las reglas de autorización y los cupos siguen siendo responsabilidad del servidor.

Se conserva la identidad aprobada frente a las sugerencias genéricas de la skill de diseño: fuentes y paleta oficiales, información de ejemplo explícita y altura de secciones determinada por el contenido. La revisión visual se realizó en navegador.

## Validaciones ejecutadas

| Comprobación | Resultado |
| --- | --- |
| Suite unitaria | 400 tests, 48 archivos, todos aprobados |
| TypeScript | `npx tsc --noEmit`, aprobado |
| Build | `npm run build`, aprobado; `/es` y `/en` estáticas |
| Lint completo | 0 errores; 7 advertencias preexistentes de variables sin uso fuera del cambio |
| HTML inicial | `/es` y `/en`: 200, idioma correcto, un H1 |
| Redirección | `/?registro=agency&utm_medium=email` → `/es?registro=agency&utm_medium=email`, 308 |
| SEO técnico | robots y sitemap 200; `/app` noindex; idioma no soportado `/fr` devuelve 404 |
| FAQ | Las 11 preguntas y respuestas del schema coinciden con el DOM visible |
| Adaptación | Anchos 320, 390, 768, 1024 y 1440; sin desbordamiento horizontal en las comprobaciones realizadas |
| Demo | Cambio completo a Norte Digital; funcionamiento con Enter y foco visible |
| Registro | Modales de prueba y planes pagos, retorno `?registro=trial`, cierre con Escape y devolución del foco al CTA |
| Móvil | Menú, planes completos, modal desplazable; controles de idioma de 44 × 44 px a 320 px |
| Métricas | Expandir vista y cambiar fechas actualiza resultados; cierre devuelve al resumen |
| Telemetría | Visita, demo y CTA recibidos en los logs locales; pruebas de filtrado, origen, tamaño, rate limit y señales de privacidad |

El contraste blanco/Shamrock es 3,47:1; los CTA usan 19 px y peso 700, por encima del umbral de texto grande. Blanco/Evergreen: 13,71:1; texto secundario sobre blanco: 7,09:1. Esta revisión no equivale a una certificación completa de accesibilidad.

Las pruebas de registro aíslan sus dependencias: verifican confirmación pendiente, separación agencia/cliente, error de creación, cuenta existente y conservación de plan/idioma. No se creó una cuenta real ni se envió un correo de confirmación durante esta entrega.

## Lectura de la medición

Los eventos llegan a `POST /api/track/landing` y se escriben como JSON en los logs del alojamiento con `type: landing_funnel`. El endpoint admite exclusivamente eventos y propiedades categóricas conocidos. No guarda nombres, emails, contraseñas, contenido de campañas, URLs completas ni UTMs arbitrarios. El identificador aleatorio vive en `sessionStorage` durante un máximo de 24 horas; DNT/GPC desactivan la medición.

Para el embudo, contar sesiones distintas por evento, idioma, canal y plan. La primera casilla incluye SMTP y el retorno exitoso de OAuth. `campaign_created` significa campaña creada, no campaña enviada. Los hitos de activación se deduplican dentro de la sesión.

Limitaciones: son eventos reportados por el cliente y registros sujetos a la retención del alojamiento. No constituyen evidencia de facturación, una base analítica duradera ni atribución entre dispositivos. Bloqueadores, cierre de pestaña, correo abierto en otro navegador y errores de red pueden interrumpir el embudo. No hay proveedor de analítica externo ni dashboard nuevo.

## Antes de publicar

1. Revisar `NEXT_PUBLIC_APP_URL` **antes del build**: es la fuente del origen canónico y del sitemap. En local está configurada como `http://localhost:3000`; producción debe usar su origen público confirmado. No se modificaron variables remotas.
2. Confirmar que Supabase Auth admite los retornos del dominio elegido a `/es?registro=...` y `/en?registro=...`; probar un alta real con confirmación y creación del primer cliente en el entorno de destino.
3. Verificar esa versión desplegada contra los cupos y funciones activos. La página pública anterior no cambia por este commit.
4. Los previews de Vercel llevan noindex automáticamente. En otro entorno de pruebas, definir `SITE_NOINDEX=true` antes del build. La app usa noindex sin bloquear su rastreo en robots, para que el crawler pueda leer la directiva.

Vista local de revisión: `http://localhost:3002/es` y `http://localhost:3002/en`. Para reproducir: `npm run build`, después `npm run start -- --port 3002`.

## Fondo animado recuperado

La landing conserva un fondo Evergreen continuo. Las filas y columnas equidistantes se dibujan en orden aleatorio; después la grilla se aleja y aparece el contenido. El fondo sigue al mouse en dirección contraria con aceleración y amortiguación suaves. Cada sección usa una superficie semitransparente.

La secuencia termina en 2,55 segundos y se omite al interactuar, entrar por un ancla o abrir el registro directamente. Con movimiento reducido, el contenido y la grilla aparecen sin animación. El desplazamiento solo responde al mouse en dispositivos con puntero preciso; el bucle se detiene al estabilizarse y al ocultar la pestaña.

Validación del ajuste: build y lint de los archivos modificados aprobados; 13 tests de `LandingV2` aprobados. En navegador se comprobaron el contenido oculto durante el trazado, la escala inicial/final, el desplazamiento progresivo opuesto al mouse, las transparencias y las rutas ES/EN a 390 y 320 px, sin desbordamiento horizontal ni errores de consola.
