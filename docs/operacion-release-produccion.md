# Puesta en producción de las correcciones de la auditoría

## Criterio de liberación

Responsables propuestos: DBA para restauración y migraciones, plataforma para secretos y alarmas, y responsables de producto y operaciones para entregas y cobros. Registrar en la release el SHA, proyecto y esquema destino, identidad del operador, hora UTC y resultado de cada comprobación. Conservar identificadores de transacción y de mensaje sin credenciales ni cuerpos de correo.

## Antes de intervenir

1. Inventariar la versión de PostgreSQL, esquemas expuestos en PostgREST, roles, privilegios efectivos y versiones de migración registradas. Cuatro fechas antiguas tuvieron más de un archivo. Comparar definiciones reales de tablas, columnas, índices y políticas con una base recién instalada. Aplicar diferencias aditivas revisadas en un clon. Una fecha coincidente por sí sola no prueba que ambas mitades existan.
2. Restaurar un backup reciente del entorno objetivo en un proyecto privado aislado. Desactivar crons, correo y facturación en la copia. Anotar antigüedad del último dato recuperado, duración total y tablas verificadas. Probar el acceso mediante los roles reales de la aplicación.
3. Comprobar en ambos esquemas duplicados por workspace, campaña y correo normalizado, referencias a campañas o workspaces ausentes, propietarios nulos y datos heredados que usan el workspace por defecto. Acordar con el propietario del dato cómo conciliar cada fila. El índice único bloquea duplicados. Las claves foráneas declaradas NOT VALID controlan nuevas escrituras y requieren VALIDATE CONSTRAINT tras reconciliar las previas. Estimar locks y espacio para índices con una copia representativa.
4. Inventariar las casillas OAuth existentes y comprobar autenticación real. Registrar las aplicaciones Google y Microsoft y su retorno HTTPS exacto en /api/accounts/oauth. Completar una autorización por proveedor y verificar envío, renovación y recepción con casillas controladas. Pausar las identidades históricas cuya posesión no se haya comprobado. Preservar el acceso administrativo mediante una identidad Supabase con correo verificado y revisar las identidades privilegiadas.
5. Verificar SUPABASE_SCHEMA, URL del proyecto, credenciales de servicio exclusivamente en backend y secretos fuertes independientes para sesión, tracking y cifrado. Un cambio de ENCRYPTION_KEY exige descifrar y volver a cifrar las credenciales existentes mediante un proceso ensayado. Una rotación de tracking afecta enlaces emitidos. Rotar códigos históricos de acceso y credenciales de proveedor que pudieran haber quedado expuestos. Evitar guardar valores en tickets o logs.
6. En producción, ejecutar `supabase/operations/prepare-production-cron.sql` en la base de Supabase y guardar el verificador devuelto en `SUPABASE_CRON_KEY_SHA256` de Vercel. Configurar la URL privada del monitor en `CRON_HEARTBEAT_URL` de Vercel. Ambas variables corresponden al entorno Production. Confirmar que hay un único programador activo y que controles anteriores de Vercel u otros servicios se retiraron. Registrar el destino de alertas de CI y ejecución programada. Configurar las claves de API por workspace, con hash SHA-256 y scopes explícitos. Los receptores de webhooks firmados verifican X-MiSender-Signature sobre el cuerpo original mediante HMAC-SHA256.
7. Separar las cotizaciones nuevas de Mercado Pago de las operaciones pendientes anteriores. Conciliar cobros previos sin cotización antes de activar beneficios. Comparar importe, moneda, referencia, plan y ciclo con el proveedor. Ensayar webhooks duplicados en las cuentas de prueba.

## Secuencia de publicación

- Pausar los trabajos de salida y escrituras, esperar a los ejecutores en curso y tomar un punto de recuperación. La migración modifica permisos de ambos esquemas, incorpora índices y revoca las sesiones activas. Programar la nueva autenticación.
- Aplicar la migración nueva con un rol autorizado y una transacción por archivo. Desplegar el backend compatible dentro de la ventana. El esquema de la aplicación y sus RPC deben quedar accesibles a service_role. Verificar que anon y authenticated carecen de privilegios sobre ambos esquemas privados.
- Con dos workspaces de prueba, verificar login, restricción de recursos cruzados y revocación desde dos instancias. Completar un envío, una respuesta y una baja con casillas controladas. Confirmar una sola entrega por paso, los contadores del remitente y el cursor IMAP. Verificar que los cambios de cobro son atómicos. Exigir 200 en salud con datos disponibles y comprobar que la alarma recibe un fallo inducido en staging.
- Una vez que el dominio de producción sirva la nueva versión y GitHub haya retirado sus horarios de producción, ejecutar `supabase/operations/production-cron.sql` en la base de producción. Revisar la primera ejecución de `sendipides-production-mail` en Supabase Cron y comprobar su hora en Healthchecks. Para pausar los trabajos, desactivarlos por nombre en el panel de Supabase Cron. Un HTTP 503 indica que el trabajo o una dependencia falló. Las alertas deben incluir también la ausencia de ejecuciones.

## Recuperación e incidentes

Una reserva en dispatch_attempts que permanece en estado reserved puede corresponder a un mensaje aceptado cuya confirmación se perdió. Investigar con la hora, el remitente y el Message-ID en el proveedor. La decisión de reenvío requiere evidencia de rechazo o ausencia de aceptación. Eliminar la reserva sin conciliación podría duplicar el envío. Un rechazo temporal SMTP explícito admite un nuevo intento.

Ante daño de datos o facturación, detener escrituras y trabajos, conservar el registro de operaciones y restaurar en una base separada. Verificar la consistencia con cobros y envíos posteriores al punto de recuperación antes de redirigir tráfico. El rollback exclusivo del binario anterior puede reintroducir lecturas globales o ignorar reservas. La restauración local en CI cubre el procedimiento técnico. Registrar por separado RPO y RTO observados con el volumen, permisos, infraestructura y backups alojados.

## Señales para operar

Medir duración y última ejecución correcta de cada cron, antigüedad de la reserva sin finalizar más antigua, tasa de aceptación SMTP, reintentos por proveedor, retraso de cursores IMAP, errores de facturación, latencia de PostgreSQL y conexiones activas. Como umbral inicial de aviso, dos ventanas de ejecución perdidas de forma consecutiva. Definir objetivos de latencia, entrega, recuperación y retención con los responsables del servicio antes del despliegue.

## Evolución según carga

| Carga respecto de la referencia | Verificación y decisión |
|---|---|
| 10× | Reproducir la mezcla observada de login, listado, despacho y sincronización con proveedores simulados y límites reales. Medir p95, memoria y antigüedad del trabajo. Contrastar la antigüedad de la cola con los tiempos de SMTP e IMAP y con las consultas agregadas del panel. |
| 100× | Separar trabajadores por proveedor y workspace cuando el ciclo de ejecución se aproxime a su intervalo. Ajustar el número de trabajadores con las cuotas reales y medir la distribución de esperas entre tenants. Verificar los índices de cursores y agregados. Medir duración y contención de la reserva en campañas grandes. |
| 1000× | Con carga sostenida y fallos de dependencias, comprobar distribución desigual entre clientes, tiempo de recuperación de la cola, capacidad PostgreSQL, índices y archivado de eventos. Particionar o ampliar capacidad solo en los componentes que alcance primero el límite medido. |

Los multiplicadores requieren una referencia real de solicitudes, tamaño de cartera, casillas, frecuencia de campaña y aceptaciones por proveedor. Los usuarios registrados por sí solos no determinan capacidad.

## Verificación de la rama y del candidato

El archivo `.github/rulesets/production.json` declara los checks estrictos `application` y `migrations` de GitHub Actions sobre la rama predeterminada. El administrador debe activar esa regla en el repositorio, comprobar los permisos de bypass y exigir ambos resultados en el SHA exacto que pasará a producción. El verificador consulta el estado efectivo con acceso de lectura.

```sh
python scripts/verify-release.py --repo MarcoIparraguirre/instantly-app --sha "$CANDIDATE_SHA"
```

Cada ejecución de dispatch e inbox reclama hasta cuatro recursos. El intervalo habitual tras éxito es de 15 minutos. Una página que avanzó y tiene trabajo pendiente vuelve a quedar disponible en la misma ventana. Un error difiere el recurso dos minutos y un trabajador interrumpido pierde la concesión tras cinco minutos. Supabase programa envíos y bandeja cada 15 minutos y calentamiento al minuto 7 de cada hora par UTC. La aplicación exige confirmación de Healthchecks al terminar envíos y bandeja. Habilitar avisos por ausencia de ventanas y revisar por separado los resultados del calentamiento en el historial de Supabase Cron. Recibir en guardia un aviso real de staging y comprobar la recuperación. Supervisar la antigüedad del trabajo vencido por tipo y workspace y las reservas SMTP ambiguas.

## Ensayo de restauración con un backup del entorno

Para los esquemas con esta migración aplicada, usar un archivo custom de `pg_dump` con `misender` y `misender_staging`, producido por un origen de confianza. Guardar con acceso restringido un manifiesto obtenido en el mismo snapshot consistente que el backup. Debe contener `snapshot_utc` con zona horaria, `sha256` y `counts` por esquema y por cada tabla indicada en `TABLES` de `tests/integration/recovery.py`. Conservar el manifiesto con integridad independiente del archivo. Para un respaldo administrado completo del proyecto, restaurar primero mediante el mecanismo del proveedor en un proyecto aislado y comprobar también extensiones, almacenamiento y configuración externa. Para la reconciliación previa a la migración, validar los objetos de la versión que produjo ese backup.

```sh
python tests/integration/recovery.py --archive "$BACKUP" --manifest "$MANIFEST" --max-age-seconds "$MAX_AGE" --max-restore-seconds "$MAX_RESTORE"
```

El verificador crea y elimina un clúster local en loopback. Requiere binarios PostgreSQL compatibles en `PG_BIN` o localizables por `pg_config` y espacio suficiente para restaurar. Conservar el JSON de salida junto con el SHA, el origen del snapshot y los límites aprobados. La antigüedad del snapshot y el tiempo de restaurar y validar PostgreSQL son parte de la medición. Para RPO y RTO de negocio, medir desde el incidente simulado hasta que la aplicación vuelve a servir y confrontar las últimas transacciones recuperadas.

## Configuración de buzones

Configurar `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` y `GOOGLE_OAUTH_REDIRECT_URI` en el backend. Para Microsoft se usa el prefijo `MICROSOFT_` con los mismos sufijos. Asegurar `ENCRYPTION_KEY` antes de aplicar las migraciones. Google requiere el alcance de correo y acceso offline. Exchange Online requiere acceso delegado SMTP e IMAP y SMTP AUTH habilitado para el buzón. En staging, usar el mismo navegador que inició el consentimiento. Verificar la denegación, un alta correcta, renovación después de expirar el acceso e ingreso de una respuesta para ambos proveedores. Registrar la identidad del buzón de prueba, la hora y los resultados sin tokens ni códigos. [Google OAuth para IMAP y SMTP](https://developers.google.com/workspace/gmail/imap/xoauth2-protocol) · [Autenticación OAuth en Exchange Online](https://learn.microsoft.com/en-us/exchange/client-developer/legacy-protocols/how-to-authenticate-an-imap-pop-smtp-application-by-using-oauth).
