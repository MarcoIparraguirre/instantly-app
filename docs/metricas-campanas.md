# Métricas de campañas

El panel y la lista de campañas consultan `/api/analytics`, con autorización por workspace. La base de producción agrega `analytics_events` mediante `analytics_report`; el modo local JSON usa las mismas definiciones. No se reconstruyen resultados a partir del estado actual de los leads ni de `campaign.stats`.

## Definiciones

| Dato | Unidad y origen |
| --- | --- |
| Mensajes enviados | Una aceptación SMTP por contacto, campaña y paso. Incluye seguimientos; excluye simulaciones, reservas sin finalizar y rechazos. |
| Contactos alcanzados | Contactos distintos con al menos un envío aceptado en el período, únicos dentro de cada campaña. |
| Aperturas únicas | Primera carga del píxel por contacto y campaña. No se infieren de respuestas ni de clics nuevos. |
| Clics únicos | Primera visita a un enlace medido por contacto y campaña. No equivalen a oportunidades comerciales. |
| Respuestas únicas | Primera transición a respondido, registrada al detectar la respuesta durante IMAP. La sincronización existente intenta excluir fuera de oficina. |
| Contactos rebotados | Primera detección de rechazo permanente o aviso de rebote por contacto y campaña. |
| Bajas | Primera transición a desuscripto por contacto y campaña. |

La misma persona en dos campañas cuenta dos veces al sumar campañas. Se eligió esta unidad para que el total general coincida con la suma de cada campaña, sin combinar públicos distintos. Aperturas y clics son señales de interacción, sujetas a bloqueo de imágenes, precarga y escáneres automáticos. Una aceptación SMTP no acredita entrega a inbox.

## Fechas y tasas

Las tarjetas y la evolución muestran actividad registrada dentro del intervalo. Desde/Hasta incluyen ambos días según la zona IANA seleccionada, con límites semiabiertos en UTC y soporte de cambios de horario estacional. Las semanas comienzan el lunes; los meses, el día 1. Los intervalos sin actividad se muestran con cero. El total de contactos del período es único; la suma de contactos de varios días puede ser mayor si una persona recibió seguimientos en días diferentes.

Las tasas de apertura, clic y respuesta usan contactos alcanzados durante el período como denominador. Solo incluyen interacciones registradas en ese período y posteriores al primer envío del período a ese contacto. Las respuestas a envíos de períodos anteriores sí figuran en la tarjeta de actividad, pero no en estas tasas. La tasa de rebote divide contactos rebotados por la unión de contactos con envío o rebote en el período. Un denominador vacío se muestra como `—`.

Los eventos únicos reflejan la primera observación por contacto y campaña, no el número de veces que una persona abrió o hizo clic, ni atribución por enlace, variante o mensaje. Los eventos IMAP usan la fecha de detección, no la fecha declarada en el encabezado del email. El gráfico es actividad histórica, no una serie de instantáneas del estado de la campaña.

## Activación y datos anteriores

Aplicar `supabase/migrations/20261211000000_outreach_analytics.sql` **antes de desplegar el código**. La migración crea tablas, índices, funciones y triggers en `misender` y `misender_staging`. Ensayar en staging antes de producción, con el procedimiento habitual de backup/release. No ejecuta envíos ni sincronizaciones externas.

- Los envíos aceptados existentes se recuperan de `dispatch_attempts`, marcados como heredados porque usan la fecha aproximada de reserva.
- Las aperturas/clics anteriores se recuperan de `tracking_receipts`. Algunas aperturas antiguas podían haberse inferido de clics; se conservan como datos heredados.
- Respuestas, bajas y rebotes anteriores sin fecha fiable se conservan sin fecha. Solo aparecen en el total sin filtro de fechas; nunca se inventa un punto en el gráfico.
- Los contadores antiguos sin evidencia de eventos no se reparten entre días ni se convierten en envíos inventados. Por eso los totales recuperables pueden ser menores que los anteriores.
- `analytics_coverage.started_at` identifica el inicio del registro continuo. El modo JSON registra eventos nuevos; no reconstruye los antiguos archivos de contadores.
- El borrado de contactos/campañas elimina sus eventos en cascada, también durante la eliminación de datos personales.
- Ante una migración ausente o un error de lectura, la API devuelve 503 y la UI muestra un error, sin fabricar ceros.

Los contadores anteriores siguen existiendo por compatibilidad con procesos operativos. El panel y el listado no los utilizan como fuente analítica. La salud de las casillas es un puntaje interno actual; sin medición se muestra “Sin datos”. El uso diario de casillas refleja reservas/uso del límite y no tiene filtro histórico.

## Landing

Una vez migrado, desplegado y verificado el flujo real en staging/producción, es pertinente anunciar:

> Seguí los resultados de cada campaña: mensajes enviados, contactos alcanzados y respuestas. Filtrá por fechas y consultá cómo evoluciona la actividad de cada cliente.

Como detalle secundario: “Seguimiento de aperturas y clics cuando está habilitado”. No prometer lectura exacta, entrega garantizada, datos instantáneos de IMAP, oportunidades calificadas a partir de clics ni reconstrucción completa de períodos anteriores al registro.

La landing bilingüe incluye estos beneficios y reemplaza la captura y el video antiguos de analítica por una muestra interactiva del panel actual. La muestra usa eventos sintéticos, señalados como datos de ejemplo, con filtros de fechas y el mismo componente de evolución histórica. El asistente público también explica las métricas y sus limitaciones.

## Registro de aplicación

- Proyecto: `jxkfkcvosfjitrrknwrp` (VectraSystem).
- Esquemas: `misender` y `misender_staging`.
- Migración remota: `20261211104005_outreach_analytics`, aplicada el 11 de diciembre de 2026 a las 10:40 UTC por el agente, por instrucción del propietario.
- Archivo local equivalente: `20261211000000_outreach_analytics.sql`. No volver a aplicar el mismo DDL con otra versión; el proyecto mantiene versiones históricas remotas diferentes a las de la instalación local.
- Verificado: lectura del reporte por esquema, seis triggers activos, acceso de servicio y ausencia de acceso público a la tabla. Había un evento heredado sin fecha en producción y ningún envío o recibo de tracking recuperable. No se generaron envíos de prueba ni se inventó actividad.

## Verificación

- `npm test -- tests/unit/Analytics.test.ts tests/unit/AnalyticsRoute.test.ts`
- `python tests/integration/analytics.py` con `PG_BIN` apuntando a PostgreSQL local: bases desechables, sin credenciales de producción.
- `python tests/integration/migrations.py`, TypeScript, ESLint y `npm run build`.
