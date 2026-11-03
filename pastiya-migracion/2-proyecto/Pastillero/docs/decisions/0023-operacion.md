# 0023 — Operación: admin, retención y olvido, backups, observabilidad y hardening

Fecha: 2026-09-24 · Estado: aceptada · Etapa 5 · **Precisa spec §7, §10, §11, §12, §13 y §16**

## Contexto

§11–§13 fijan qué tiene que existir (admin con `ADMIN_TOKEN`, backups cifrados, olvido de un
número, contadores, Sentry, runbook) pero no cómo se encaja con el outbox, los jobs y la
autenticación de dispositivos que ya existen, ni varios detalles que quedaron abiertos en
ADRs anteriores (rate limit en memoria, ADR 0017; rotación de la KEK, runbook §6).

## Decisiones

### Admin

HTML server-side generado con plantillas de texto (sin dependencias, sin JS, todo escapado)
y JSON con `Accept: application/json` o `?format=json`, bajo `/admin`. Bearer `ADMIN_TOKEN`
con `timingSafeEqual`; sin token el plugin no se registra (en producción `config.ts` lo
exige). Rate limit por IP de 60/min, `Cache-Control: no-store` y una CSP que solo permite
estilos inline. Los teléfonos se muestran **enmascarados** (últimos 4): el admin no necesita
el número completo para operar, y así la vista "no me llegó" no es una fuga de datos.

- "No me llegó" busca por número exacto o sufijo (≥ 4 caracteres) sobre `external_id` y
  `external_chat_id`: muestra links (con consentimiento, BAJA y ventana de 24 h),
  notificaciones con estado y `error_code`, y últimos mensajes recibidos con su
  procesamiento. Índice nuevo `notification(link_id, created_at)`.
- Reenviar = fila nueva en el outbox con el mismo payload congelado y `dedupe_key`
  `resend:<hash>:<ms>`; dentro del mismo milisegundo se deduplica (doble click).
- Provisioning devuelve el secreto una vez, igual que el script.

### Retención y olvido

Job `retention` diario a las 04:00 en `DEFAULT_TZ` (pg-boss admite `tz` por cron): eventos
procesados > `RETENTION_EVENTS_DAYS`, ocurrencias terminadas > `RETENTION_OCCURRENCES_DAYS`,
`inbound_message.raw` > 30 d (se pone en null, la fila queda para el dedupe), nonces > 1 d,
pairings no pendientes > 30 d.

`scripts/forget-link.ts` borra el `channel_link` (cascada: notificaciones, mensajes, estado
de conversación), los pairings y los mensajes sin vincular del mismo número, en una
transacción, y deja en `audit_log` `channel_link.forgotten` con el número enmascarado y su
SHA-256 (para poder responder "sí, se borró" sin guardar el número). **Las alarmas quedan**:
son del pastillero, no del número. La otra operación es `scripts/reset-device.ts`: un
pastillero que se da de baja o cambia de dueño desvincula todos sus números, desactiva las
alarmas, borra las tomas futuras y sube `alarms_version` (el set vacío llega en el próximo
sync), con `device.reset` en `audit_log`; código y secreto se conservan porque son del
hardware.

### Backups

`scripts/backup.sh`: `pg_dump -Fc` dentro del contenedor, cifrado con `age` (clave pública en
`BACKUP_AGE_RECIPIENT`) sin que el dump toque el disco en claro, a `BACKUP_DIR` con rotación
(`BACKUP_KEEP`) y copia opcional por `scp` a `BACKUP_REMOTE`. `scripts/restore.sh` descifra
con `BACKUP_AGE_IDENTITY` y restaura por defecto en `pastillero_restore` con conteos por
tabla y la última migración: así el restore se prueba sin tocar producción. Se eligió `age`
sobre gpg por simplicidad de claves; las variables `BACKUP_*` las leen solo los scripts.

### Observabilidad

`src/shared/metrics.ts`: contadores y latencias en memoria (se reinician con el proceso),
alimentados desde el sender, los statuses, los webhooks, los eventos y los clientes de LLM y
STT. `/admin/metrics` los suma a agregados de base de 24 h (notificaciones por estado, tasa
de `failed` sobre las terminadas, eventos por tipo). Registro global a propósito: son
contadores de proceso, no de dominio.

Sentry (`@sentry/node`, carga perezosa) solo con `SENTRY_DSN`: errores 5xx, jobs que fallan
y el reporte de operación.

Job `ops-report` diario a las 09:00 (`DEFAULT_TZ`): tasa de `failed` de 24 h ≥
`ALERT_FAILED_RATE` (con al menos 5 notificaciones) o una plantilla de WhatsApp que no esté
`APPROVED`/`PENDING` → `error` en el log, Sentry y un texto al contacto de operación
(`OPS_ALERT_CHANNEL` telegram|fake + `OPS_ALERT_EXTERNAL_ID`). WhatsApp no sirve como canal
de alerta: fuera de ventana exigiría una plantilla y una alerta no es una notificación del
pastillero.

### Hardening

- Rate limit por IP (`request.ip`, `trustProxy` ya activo): webhooks 300/min, admin 60/min.
- `bodyLimit` por ruta: dispositivos 64 KiB, webhooks 256 KiB, admin 64 KiB (global 1 MiB).
- Cabeceras en todas las respuestas: `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy:
no-referrer`, HSTS cuando `PUBLIC_BASE_URL` es https. Sin helmet: son cinco líneas.
- **Rate limit de dispositivos a Postgres** (cierra el pendiente de ADR 0017): la
  autenticación ya guarda un nonce por request; contar los nonces del pastillero en los
  últimos 10 min es exactamente la ventana deslizante, sin tabla nueva y válido con varias
  réplicas. `Retry-After` sale del nonce más viejo de la ventana. La versión en memoria queda
  para IPs y tests.
- `scripts/rotate-kek.ts` re-cifra `device.secret_enc` en una transacción; idempotente
  (una fila que ya descifra con la clave nueva se salta), así una corrida interrumpida se
  repite sin riesgo.

## Alternativas descartadas

- Prometheus: un `/metrics` en texto plano sin nadie que lo scrapee no sirve en el homelab;
  el JSON se lee a mano o desde un cron. Se agrega cuando haya un Prometheus.
- Borrar las alarmas al olvidar un número: rompería el pastillero de una persona que solo
  cambió de teléfono.
- Alertas por WhatsApp: ver arriba.

## Consecuencias

- Migración `20260924120000_notification_link_created_index`.
- Variables nuevas: `OPS_ALERT_CHANNEL`, `OPS_ALERT_EXTERNAL_ID`, `ALERT_FAILED_RATE`, y
  `BACKUP_*` solo para los scripts (spec §16, `.env.example`).
- Runbook: despliegue en el homelab, rotación (incluida la KEK), backups y restore,
  retención, alertas, "no me llegó", notas para un VPS.
