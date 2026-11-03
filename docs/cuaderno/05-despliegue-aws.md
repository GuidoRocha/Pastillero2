# Informe: backend del pastillero en producción y diseño del despliegue en AWS

En esta página

1.  [0. Hallazgos que condicionan el despliegue](05-despliegue-aws.md)
2.  [1. Procesos, puertos y rutas HTTP](05-despliegue-aws.md)
3.  [2. Variables de entorno](05-despliegue-aws.md)
4.  [3. Requisitos](05-despliegue-aws.md)
5.  [4. Tráfico saliente y entrante](05-despliegue-aws.md)
6.  [5. Telegram: polling o webhook](05-despliegue-aws.md)
7.  [6. El pastillero: HTTP plano y lo que supone el backend sobre el proxy](05-despliegue-aws.md)
8.  [7. Backups, retención, alertas y Sentry](05-despliegue-aws.md)
9.  [8. Arquitecturas en AWS](05-despliegue-aws.md)
10. [9. Lo del runbook que supone Cloudflare Tunnel u homelab, y cómo queda en AWS](05-despliegue-aws.md)

Rutas citadas relativas a `C:\Users\Botmaker\Claude\Projects\Pastillero\Pastillero\`, salvo las que empiezan con `PastilleroFirmware/`. Fase de solo lectura: no se modificó nada en el repo. No se imprimió ningún valor de `.env`: solo los nombres de las variables y si están vacías o definidas.

------------------------------------------------------------------------

## 0. Hallazgos que condicionan el despliegue

| \#  | Hallazgo                                                                                                                                                                                                                                                                   | Evidencia                                                                                                                                                     | Consecuencia en AWS                                                                                                                                                                                                                                                                                          |
|-----|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| H1  | En producción no hay polling de Telegram: hace falta el webhook, y por lo tanto HTTPS con un certificado válido.                                                                                                                                                           | `src/config.ts:194-196` rechaza `TELEGRAM_POLLING=true` si `NODE_ENV=production`                                                                              | Hace falta un hostname y TLS (Caddy + Let's Encrypt, o ALB + ACM).                                                                                                                                                                                                                                           |
| H2  | El firmware no usa TLS en el prototipo.                                                                                                                                                                                                                                    | `PastilleroFirmware/docs/spec.md:253`                                                                                                                         | Hay que servir `/api/v1/devices/*` por HTTP plano en el puerto 80, sin redirigir a HTTPS.                                                                                                                                                                                                                    |
| H3  | El hardware real no tiene DS3231, y el HMAC exige que el reloj esté a ±300 s del servidor.                                                                                                                                                                                 | `src/modules/devices/hmac.ts:17`, `auth-plugin.ts:71-74`. El firmware dice "No se usa NTP" (`PastilleroFirmware/docs/spec.md:79`)                             | El firmware va a necesitar NTP o leer el header `Date` de una respuesta HTTP. Node lo manda por defecto (inferencia). Conviene dejar `/health` accesible por HTTP.                                                                                                                                           |
| H4  | `NODE_ENV` del `.env` pisa al `ENV NODE_ENV=production` de la imagen.                                                                                                                                                                                                      | `Dockerfile:11` contra `docker-compose.yml:43-44` (`env_file`). En el `.env` local, `NODE_ENV` está definida (no la leí); `.env.example:8` trae `development` | En AWS hay que poner `NODE_ENV=production` explícito. Si no, no se exige `ADMIN_TOKEN` y se aceptan `fake` y polling.                                                                                                                                                                                        |
| H5  | La imagen de producción no trae `scripts/` ni `tsx`.                                                                                                                                                                                                                       | `Dockerfile:26-35` copia solo `package.json`, `prisma`, `dist`. `tsx` es devDependency (`package.json:66`)                                                    | `npm run telegram:webhook`, `provision:device`, `rotate:kek`, `forget:link` y `reset:device` no corren dentro del contenedor. Alternativas en §8.6.                                                                                                                                                          |
| H6  | `trustProxy: true` confía en cualquier `X-Forwarded-For`, y compose publica el 3000 en todas las interfaces.                                                                                                                                                               | `src/app.ts:53`, `docker-compose.yml:51`                                                                                                                      | El 3000 nunca puede quedar expuesto. Si queda expuesto, se puede falsear `request.ip` (rate limit por IP, `src/shared/rate-limit.ts:136`) y entrar a `/admin` por HTTP plano. Con un ALB el problema persiste, porque el ALB agrega al XFF (inferencia). Con Caddy no, porque reescribe el XFF (inferencia). |
| H7  | `TELEGRAM_WEBHOOK_SECRET` es opcional incluso en producción, y se compara con `!==`.                                                                                                                                                                                       | `src/config.ts:86`, `src/modules/channels/inbound.ts:70-77`                                                                                                   | En AWS conviene tratarla como obligatoria. Sin ella, cualquiera puede inyectar updates haciéndose pasar por un chat vinculado.                                                                                                                                                                               |
| H8  | El runbook genera `POSTGRES_PASSWORD` con base64, y compose la mete sin escapar en una URL.                                                                                                                                                                                | `docs/runbook.md:10`, `docker-compose.yml:47`                                                                                                                 | Un `/` o `+` puede romper `DATABASE_URL`. Usar `openssl rand -hex 24`.                                                                                                                                                                                                                                       |
| H9  | El repo no tiene remoto git, así que el CI nunca corrió (inferencia).                                                                                                                                                                                                      | `git remote -v` vacío, rama `main`, `.github/workflows/ci.yml` presente                                                                                       | Para el `git pull` del runbook hace falta un repo privado (GitHub), o copiar con scp/rsync.                                                                                                                                                                                                                  |
| H10 | Las respuestas del servidor al pastillero no van firmadas. Solo se verifica el request.                                                                                                                                                                                    | `auth-plugin.ts:94-106`, y no hay firma de respuesta en `src/`                                                                                                | Por HTTP plano, alguien en el camino puede alterar el set de alarmas o `now`. Riesgo aceptado para el prototipo. Además viajan en claro etiquetas de pastillas, que son dato de salud. Esto contradice el principio de cifrado en tránsito (`docs/spec.md` §2.6).                                            |
| H11 | El `.env` local tiene variables viejas que nadie lee: `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TOKEN`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_API_VERSION`. Están vacías `PUBLIC_BASE_URL`, `TELEGRAM_WEBHOOK_SECRET` y `SENTRY_DSN`. No aparecen ni `OPS_ALERT_*` ni `BACKUP_*`. | Listado de nombres del `.env`; `docs/estado.md:47-49`                                                                                                         | No reusar el `.env` local tal cual. Armar uno nuevo para producción.                                                                                                                                                                                                                                         |
| H12 | Un bot de Telegram admite un solo consumidor: o webhook o `getUpdates`.                                                                                                                                                                                                    | `inbound.ts:94-95`                                                                                                                                            | Si la PC local sigue con polling sobre el mismo token, choca con el webhook de AWS. Usar un bot de desarrollo aparte, o dejar de usar el local.                                                                                                                                                              |
| H13 | El runbook dice que `ops-report` se fuerza con `select pgboss.send('ops-report','{}')`.                                                                                                                                                                                    | `docs/runbook.md:677`                                                                                                                                         | pg-boss 12.33.4 no define esa función SQL (en `node_modules/pg-boss/dist/plans.js` hay `create_queue`, `delete_queue`, `job_table_*` y no `send`; inferencia). El comando probablemente falle.                                                                                                               |

------------------------------------------------------------------------

## 1. Procesos, puertos y rutas HTTP

### Procesos

- **Un solo proceso Node** (`node dist/server.js`, `Dockerfile:46`) hace HTTP y además corre los workers y crons de pg-boss si `WORKER_ENABLED=true` (`src/server.ts:142-158`).
  - Orden de arranque: `prisma.$connect`, `jobs.start`, workers, crons, polling (solo dev) y `listen` (`server.ts:139-170`).
  - Apagado ordenado con SIGTERM y SIGINT (`server.ts:115-137`). `jobs.stop` espera hasta 10 s (`src/shared/jobs.ts:147`).
- **Postgres 16** en su propio contenedor (`docker-compose.yml:11-33`). Expuesto solo en `127.0.0.1:5432` (`:24`).
- **cloudflared**, opcional con el perfil `tunnel` (`docker-compose.yml:57-63`). No se usa en AWS.
- **Crons** (`src/modules/watchdog/jobs.ts:117-128`):
  - en UTC: `plan-occurrences` cada hora, `heartbeat` cada 15 min, `event-sweeper` cada minuto, `draft-expiry` cada 10 min;
  - en `DEFAULT_TZ`: `retention` a las 04:00 y `ops-report` a las 09:00;
  - además encola `plan-occurrences` al arrancar (`:140`).
- **Puerto de la app:** 3000 (`Dockerfile:39`; compose fuerza `PORT=3000` y `HOST=0.0.0.0`, `docker-compose.yml:48-49`). El healthcheck de la imagen pega a `/ready` (`Dockerfile:42-43`).

### Rutas

| Ruta                              | Método                                        | Auth                                                                    | Archivo                                                                                  | ¿Exponer a Internet?                                                                                      |
|-----------------------------------|-----------------------------------------------|-------------------------------------------------------------------------|------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------|
| `/health`                         | GET                                           | ninguna (liveness)                                                      | `src/modules/health/routes.ts:15`                                                        | Sí, por HTTPS y por HTTP (le sirve al firmware para tomar la hora del header `Date`).                     |
| `/ready`                          | GET                                           | ninguna (base y pg-boss)                                                | `health/routes.ts:20`, `src/server.ts:92,96`                                             | Sí, por HTTPS, para el monitoreo externo.                                                                 |
| `/api/v1/devices/sync`            | POST                                          | HMAC + nonce + rate limit por `device_code`                             | `src/app.ts:106`, `src/modules/devices/routes.ts:31`                                     | Sí, **por HTTP en el 80** (pastillero sin TLS), y también por HTTPS para cuando el firmware tenga TLS.    |
| `/api/v1/devices/events`          | POST                                          | igual que `sync`                                                        | `devices/routes.ts:36`                                                                   | Igual que `sync`.                                                                                         |
| `/webhooks/telegram`              | POST                                          | header `X-Telegram-Bot-Api-Secret-Token` si hay secreto; 300/min por IP | `src/modules/channels/inbound.ts:69-89`                                                  | Sí, **solo HTTPS**.                                                                                       |
| `/webhooks/whatsapp`              | GET, POST                                     | `verify_token`, firma HMAC de Meta                                      | `src/modules/channels/whatsapp/routes.ts:61,76`; se registran siempre (`app.ts:109-112`) | No: con `CHANNEL=telegram` no se usan. Bloquearlas en el proxy. Igual devuelven 403/401 sin credenciales. |
| `/admin`                          | GET                                           | Bearer `ADMIN_TOKEN` (timing-safe) y 60/min por IP                      | `src/modules/admin/routes.ts:79-85,97`                                                   | Sí, **solo HTTPS** (spec §11, `docs/spec.md:351`).                                                        |
| `/admin/devices/:code`            | GET                                           | igual                                                                   | `admin/routes.ts:103`                                                                    | Solo HTTPS.                                                                                               |
| `/admin/lookup?phone=`            | GET                                           | igual                                                                   | `admin/routes.ts:123`                                                                    | Solo HTTPS.                                                                                               |
| `/admin/metrics`                  | GET                                           | igual                                                                   | `admin/routes.ts:141`                                                                    | Solo HTTPS.                                                                                               |
| `/admin/notifications/:id/resend` | POST                                          | igual                                                                   | `admin/routes.ts:155`                                                                    | Solo HTTPS.                                                                                               |
| `/admin/provision`                | GET, POST (devuelve `secretHex` una sola vez) | igual                                                                   | `admin/routes.ts:179,183-201`                                                            | Solo HTTPS.                                                                                               |

- Sin `ADMIN_TOKEN` no se registra ninguna ruta `/admin` (`admin/routes.ts:58-62`).
- Lo demás responde 404 JSON (`app.ts:99-101`).
- **Nunca exponer** el 3000 (H6) ni el 5432.

------------------------------------------------------------------------

## 2. Variables de entorno

### Tabla completa

C = condicional.

| Variable                                                                                                                                                                                                                                                  | Leída por                                     | Default                                     | ¿Obligatoria?                                                     | Notas                                                                                                                                                                                                          |
|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------|---------------------------------------------|-------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `NODE_ENV`                                                                                                                                                                                                                                                | `config.ts:64`                                | `development`                               | En AWS sí, `production`                                           | Con `production` se exige `ADMIN_TOKEN` y se rechazan `CHANNEL=fake`, `LLM_PROVIDER=fake` y el polling (`:186-197`). `STT_PROVIDER=fake` no se rechaza. H4.                                                    |
| `PORT`                                                                                                                                                                                                                                                    | `config.ts:65`                                | 3000                                        | No                                                                | Compose lo fuerza a 3000 adentro y usa el del `.env` para el puerto del host (`docker-compose.yml:49,51`).                                                                                                     |
| `HOST`                                                                                                                                                                                                                                                    | `config.ts:66`                                | `0.0.0.0`                                   | No                                                                | Compose lo fuerza (`:48`).                                                                                                                                                                                     |
| `LOG_LEVEL`                                                                                                                                                                                                                                               | `config.ts:67`                                | `info`                                      | No                                                                |                                                                                                                                                                                                                |
| `DATABASE_URL`                                                                                                                                                                                                                                            | `config.ts:68`                                | —                                           | **Sí**                                                            | Compose la reescribe para el contenedor (`docker-compose.yml:47`). La del `.env` solo la usan los scripts que corren en el host.                                                                               |
| `TEST_DATABASE_URL`                                                                                                                                                                                                                                       | `config.ts:69`                                | —                                           | No                                                                | Solo tests. No va en producción.                                                                                                                                                                               |
| `PUBLIC_BASE_URL`                                                                                                                                                                                                                                         | `config.ts:70`                                | —                                           | Opcional; en la práctica sí                                       | Activa HSTS (`app.ts:58-65`). La usa `scripts/telegram-webhook.ts:36-41` para armar la URL del webhook.                                                                                                        |
| `DEFAULT_TZ`                                                                                                                                                                                                                                              | `config.ts:71`                                | `America/Argentina/Buenos_Aires`            | No                                                                | Zona de los pastilleros nuevos y de los crons de calendario (`watchdog/jobs.ts:134-138`).                                                                                                                      |
| `ADMIN_TOKEN`                                                                                                                                                                                                                                             | `config.ts:72`                                | —                                           | **C: sí en producción** (`:187`)                                  | Mínimo 32 caracteres. `openssl rand -hex 32`.                                                                                                                                                                  |
| `DEVICE_SECRET_KEK`                                                                                                                                                                                                                                       | `config.ts:73`                                | —                                           | **Sí**                                                            | Exactamente 32 bytes en base64 (`:33-39`). Si se pierde, hay que re-provisionar todos los pastilleros (`.env.example:35-38`).                                                                                  |
| `SENTRY_DSN`                                                                                                                                                                                                                                              | `config.ts:74`                                | —                                           | No                                                                | Se carga en forma perezosa (`src/shared/sentry.ts:18-25`).                                                                                                                                                     |
| `WORKER_ENABLED`                                                                                                                                                                                                                                          | `config.ts:76`                                | `true`                                      | No                                                                | Solo un proceso con `true`.                                                                                                                                                                                    |
| `OPS_ALERT_CHANNEL`                                                                                                                                                                                                                                       | `config.ts:78`                                | —                                           | No                                                                | `telegram` o `fake`.                                                                                                                                                                                           |
| `OPS_ALERT_EXTERNAL_ID`                                                                                                                                                                                                                                   | `config.ts:79`                                | —                                           | C: si hay `OPS_ALERT_CHANNEL` (`:149-155`)                        | Chat id del operador.                                                                                                                                                                                          |
| `ALERT_FAILED_RATE`                                                                                                                                                                                                                                       | `config.ts:81`                                | 0.2                                         | No                                                                |                                                                                                                                                                                                                |
| `CHANNEL`                                                                                                                                                                                                                                                 | `config.ts:84`                                | `telegram`                                  | No                                                                | `fake` rechazado en producción.                                                                                                                                                                                |
| `TELEGRAM_BOT_TOKEN`                                                                                                                                                                                                                                      | `config.ts:85`                                | —                                           | C: `CHANNEL=telegram` u `OPS_ALERT_CHANNEL=telegram` (`:146-151`) |                                                                                                                                                                                                                |
| `TELEGRAM_WEBHOOK_SECRET`                                                                                                                                                                                                                                 | `config.ts:86`                                | —                                           | No según el código; **sí en la práctica** (H7)                    | Charset que acepta Telegram: `A-Za-z0-9_-`. Usar hex.                                                                                                                                                          |
| `TELEGRAM_POLLING`                                                                                                                                                                                                                                        | `config.ts:88`                                | `false`                                     | Debe ser `false` en producción                                    |                                                                                                                                                                                                                |
| `META_PHONE_NUMBER_ID`, `META_WABA_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_VERSION`                                                                                                                                 | `config.ts:90-102`                            | —                                           | C: `CHANNEL=whatsapp` (`:157-164`)                                | No hacen falta ahora.                                                                                                                                                                                          |
| `LLM_PROVIDER`                                                                                                                                                                                                                                            | `config.ts:105`                               | `gemini`                                    | No                                                                |                                                                                                                                                                                                                |
| `LLM_MODEL`                                                                                                                                                                                                                                               | `config.ts:106`                               | —                                           | C: proveedor distinto de `fake` (`:166-168`)                      | `gemini-3.5-flash-lite` (`docs/runbook.md:408`).                                                                                                                                                               |
| `LLM_MIN_CONFIDENCE`                                                                                                                                                                                                                                      | `config.ts:107`                               | 0.6                                         | No                                                                |                                                                                                                                                                                                                |
| `LLM_TIMEOUT_MS`                                                                                                                                                                                                                                          | `config.ts:112`                               | 8000                                        | No                                                                | Entre 1000 y 30000. Con el plan gratuito de Gemini conviene 20000 (`runbook.md:507-510`).                                                                                                                      |
| `STT_PROVIDER`                                                                                                                                                                                                                                            | `config.ts:113`                               | `groq`                                      | No                                                                |                                                                                                                                                                                                                |
| `STT_MODEL`                                                                                                                                                                                                                                               | `config.ts:114`                               | —                                           | C: proveedor distinto de `fake` (`:176-178`)                      | `whisper-large-v3-turbo`.                                                                                                                                                                                      |
| `GEMINI_API_KEY`                                                                                                                                                                                                                                          | `config.ts:115`                               | —                                           | C: `LLM_PROVIDER=gemini` (`:169-171`)                             |                                                                                                                                                                                                                |
| `OPENAI_API_KEY`                                                                                                                                                                                                                                          | `config.ts:116`                               | —                                           | C: openai                                                         | No se usa.                                                                                                                                                                                                     |
| `GROQ_API_KEY`                                                                                                                                                                                                                                            | `config.ts:117`                               | —                                           | C: `STT_PROVIDER=groq` (`:179-181`)                               |                                                                                                                                                                                                                |
| `AI_LLM_DAILY_CAP`, `AI_AUDIO_DAILY_MINUTES_CAP`                                                                                                                                                                                                          | `config.ts:119-120`                           | 40, 10                                      | No                                                                |                                                                                                                                                                                                                |
| `FFMPEG_CMD`                                                                                                                                                                                                                                              | `config.ts:122`                               | `ffmpeg`                                    | No                                                                | La imagen trae ffmpeg.                                                                                                                                                                                         |
| `PERIOD_CUTOFF_HOUR`, `SYNC_INTERVAL_MIN`, `MISSED_FALLBACK_MIN`, `UNREACHABLE_AFTER_MIN`, `DEVICE_DOWN_MULTIPLIER`, `BATTERY_LOW_MV`, `RINGING_TTL_S`, `MAX_LINKS_PER_DEVICE`, `DRAFT_EXPIRY_MIN`, `RETENTION_EVENTS_DAYS`, `RETENTION_OCCURRENCES_DAYS` | `config.ts:125-135`                           | 15, 60, 5, 10, 3, 3500, 600, 2, 60, 90, 180 | No                                                                | Revisar `BATTERY_LOW_MV` con el divisor 100k/27k y las 3 AA reales (spec §16: "ajustar con el hardware final"). `SYNC_INTERVAL_MIN` define cuánto tarda en llegar al pastillero una alarma cargada por el bot. |
| `POSTGRES_USER`, `POSTGRES_DB`                                                                                                                                                                                                                            | compose (`:15,17`), `backup.sh`, `restore.sh` | `pastillero`                                | No                                                                |                                                                                                                                                                                                                |
| `POSTGRES_PASSWORD`                                                                                                                                                                                                                                       | compose (`:16`, con `:?`)                     | —                                           | **Sí para compose**                                               | Hex (H8).                                                                                                                                                                                                      |
| `POSTGRES_PORT`                                                                                                                                                                                                                                           | compose (`:24`)                               | 5432                                        | No                                                                |                                                                                                                                                                                                                |
| `RUN_MIGRATIONS`                                                                                                                                                                                                                                          | `docker/entrypoint.sh:12`                     | `true`                                      | No                                                                |                                                                                                                                                                                                                |
| `CLOUDFLARE_TUNNEL_TOKEN`                                                                                                                                                                                                                                 | compose (`:63`)                               | —                                           | No en AWS                                                         |                                                                                                                                                                                                                |
| `BACKUP_AGE_RECIPIENT`                                                                                                                                                                                                                                    | `scripts/backup.sh:29`                        | —                                           | Sí para hacer backups                                             | Clave pública de age.                                                                                                                                                                                          |
| `BACKUP_AGE_IDENTITY`                                                                                                                                                                                                                                     | `scripts/restore.sh:25`                       | —                                           | Sí para restaurar                                                 | Clave privada; guardarla fuera del host.                                                                                                                                                                       |
| `BACKUP_DIR`, `BACKUP_REMOTE`, `BACKUP_KEEP`                                                                                                                                                                                                              | `backup.sh:30-31,51`                          | `./backups`, —, 14                          | No                                                                | `BACKUP_REMOTE` solo admite scp.                                                                                                                                                                               |
| `RESTORE_DB`                                                                                                                                                                                                                                              | `restore.sh:26`                               | `pastillero_restore`                        | No                                                                |                                                                                                                                                                                                                |
| `NEW_KEK`                                                                                                                                                                                                                                                 | `rotate-kek` (`runbook.md:146-147`)           | —                                           | Solo al rotar la KEK                                              |                                                                                                                                                                                                                |

### Set mínimo para producción (CHANNEL=telegram + Gemini + Groq)

    NODE_ENV=production
    POSTGRES_USER=pastillero
    POSTGRES_DB=pastillero
    POSTGRES_PASSWORD=<openssl rand -hex 24>
    DATABASE_URL=postgresql://pastillero:<misma>@localhost:5432/pastillero?schema=public   # solo para scripts en el host
    PUBLIC_BASE_URL=https://<hostname>
    ADMIN_TOKEN=<openssl rand -hex 32>
    DEVICE_SECRET_KEK=<openssl rand -base64 32>     # KEK nueva y base nueva en AWS
    CHANNEL=telegram
    TELEGRAM_BOT_TOKEN=<bot de producción>
    TELEGRAM_WEBHOOK_SECRET=<openssl rand -hex 32>
    TELEGRAM_POLLING=false
    LLM_PROVIDER=gemini
    LLM_MODEL=gemini-3.5-flash-lite
    GEMINI_API_KEY=...
    LLM_TIMEOUT_MS=20000          # mientras se use el plan gratuito
    STT_PROVIDER=groq
    STT_MODEL=whisper-large-v3-turbo
    GROQ_API_KEY=...
    # Recomendadas:
    OPS_ALERT_CHANNEL=telegram
    OPS_ALERT_EXTERNAL_ID=<chat id del operador>
    SENTRY_DSN=...
    BACKUP_AGE_RECIPIENT=age1...

Lo que `config.ts` exige de verdad con este set es `DATABASE_URL`, `DEVICE_SECRET_KEK`, `ADMIN_TOKEN`, `TELEGRAM_BOT_TOKEN`, `LLM_MODEL`, `GEMINI_API_KEY`, `STT_MODEL` y `GROQ_API_KEY`. Compose exige además `POSTGRES_PASSWORD`. `CHANNEL`, `LLM_PROVIDER` y `STT_PROVIDER` ya valen `telegram`, `gemini` y `groq` por defecto.

**Recomendación:** empezar en AWS con base y KEK nuevas, y provisionar el pastillero real ahí. En la base local hay solo pastilleros simulados; no hace falta migrarlos.

------------------------------------------------------------------------

## 3. Requisitos

**Node**

- Imagen `node:22-alpine` con tag flotante (`Dockerfile:6`).
- `engines` dice `>=22` (`package.json:7-9`), pero pg-boss 12.33.4 pide **Node ≥ 22.12** (`node_modules/pg-boss/README.md:78`). Hoy la imagen resuelve a la última 22.x (inferencia). Conviene fijar la versión exacta más adelante.

**Postgres**

- 16 en compose (`docker-compose.yml:12`) y en CI (`ci.yml:19`). El mínimo de pg-boss es 13.
- **No usa extensiones**: no hay `CREATE EXTENSION` en ninguna migración.
  - Los UUID los genera el cliente de Prisma (`@default(uuid())`, `prisma/schema.prisma:97`).
  - pg-boss usa `gen_random_uuid()`, que es nativo desde PG 13 (`pg-boss/dist/plans.js:333`).
- Zona de la base en UTC (`docker-compose.yml:19-20`).
- Las restricciones que Prisma no expresa (índices únicos parciales y `CHECK`) viven en el SQL de la migración inicial (`prisma/migrations/20260921120000_init/migration.sql:343-408`).

**pg-boss**

- Crea su propio schema `pgboss` (`plans.js:8`) al arrancar (`jobs.ts:125`), y crea o actualiza las colas con la política `short` (`jobs.ts:126-142`).
- No forma parte de las migraciones de Prisma (`runbook.md:378-379`). El usuario de la base necesita permiso de CREATE.
- Pool de 5 conexiones (`jobs.ts:108`), más el pool de Prisma (núm. de CPU × 2 + 1, inferencia). Unas 10 conexiones en total.
- Si una cola tiene otra política, la salida es `DROP SCHEMA pgboss CASCADE` (`runbook.md:381-385`).

**Migraciones**

- Hay 9, de `20260921120000_init` a `20260924120000_notification_link_created_index`.
- Se aplican solas al arrancar el contenedor con `npx prisma migrate deploy` (`docker/entrypoint.sh:12-18`). Es idempotente, y `prisma` es dependencia de producción a propósito (`Dockerfile:28-32`).
- Para correrlas a mano: `docker compose run --rm app npx prisma migrate deploy` (`entrypoint.sh:8-9`).

**Binarios en la imagen**

- `openssl` (lo necesita Prisma) y `ffmpeg` (`Dockerfile:9`).
- ffmpeg se usa solo con STT real (`src/modules/ai/index.ts:87-90`). Límites: 5 MB y 120 s por audio (`src/modules/ai/stt/client.ts:15-16`).
- El cliente de Prisma se genera dentro de la imagen (`Dockerfile:32`), así que el engine queda acorde a la arquitectura donde se construye. Debería andar en arm64/musl (Graviton), pero hay que verificarlo en el primer build (inferencia).

**Recursos (estimación, inferencia)**

- Memoria en uso: Node + Prisma 150–250 MB, Postgres 100–200 MB, Caddy 30–40 MB, Docker unos 100 MB, ffmpeg 30–60 MB por audio y solo mientras corre. Total 0,5–0,7 GB.
- Construir la imagen en el host (`npm ci` + `tsc`) suma 0,5–1 GB.
- Con 2 GB de RAM y 2 GB de swap sobra. Con 1 GB solo si se construye la imagen en otro lado.
- CPU casi nula; una instancia burstable alcanza.
- Disco: SO 3 GB, imágenes y caché de build 2–4 GB, datos de Postgres menos de 1 GB (la retención los acota), backups chicos. Con 20–30 GB gp3 alcanza. Hay que **rotar los logs de Docker**, porque el driver `json-file` por defecto no rota.

------------------------------------------------------------------------

## 4. Tráfico saliente y entrante

### Saliente (todo HTTPS 443)

| Destino                                  | Para qué                                                                     | Dónde                                                 |
|------------------------------------------|------------------------------------------------------------------------------|-------------------------------------------------------|
| `api.telegram.org`                       | `sendMessage`, `sendChatAction`, `getFile`, descarga de audios, `setWebhook` | `src/modules/channels/telegram/adapter.ts:25,143,256` |
| `generativelanguage.googleapis.com`      | Gemini                                                                       | `src/modules/ai/llm/gemini.ts:20`                     |
| `api.groq.com`                           | Whisper                                                                      | `src/modules/ai/stt/providers.ts:71`                  |
| Host de ingesta de Sentry (sale del DSN) | Errores                                                                      | `src/shared/sentry.ts:21`                             |
| `api.openai.com`, `graph.facebook.com`   | No se usan con este set                                                      | `llm/openai.ts:15`, `whatsapp/adapter.ts:39`          |

Además: Let's Encrypt (ACME, desde Caddy), Docker Hub, el registro de npm, los repos de Alpine y de apt (al construir), y S3 (backups). No hace falta NAT: la instancia tiene IP pública.

### Entrante

| Origen                                                                               | Destino                                                      |
|--------------------------------------------------------------------------------------|--------------------------------------------------------------|
| Servidores de Telegram (149.154.160.0/20 y 91.108.4.0/22, dato conocido de Telegram) | `POST https://host/webhooks/telegram`                        |
| El pastillero, desde la IP de la casa (NAT, dinámica)                                | `http://host:80/api/v1/devices/*`, y opcionalmente `/health` |
| El operador                                                                          | `https://host/admin*`                                        |
| El monitoreo                                                                         | `https://host/ready`                                         |
| Let's Encrypt                                                                        | 80 (HTTP-01) o 443 (TLS-ALPN-01)                             |

La casa no necesita abrir puertos: el pastillero siempre es el que inicia la conexión.

------------------------------------------------------------------------

## 5. Telegram: polling o webhook

**Polling**

- Se activa con `TELEGRAM_POLLING=true` (`server.ts:159-165`).
- Hace long polling con `getUpdates` cada 25 s (`adapter.ts:234-241`, `inbound.ts:97-121`). No necesita tráfico entrante.
- Si hay un webhook registrado, falla (`inbound.ts:94-95`).
- **Prohibido en producción** (`config.ts:194-196`). Solo se podría usar con `NODE_ENV=development`, perdiendo las exigencias de producción. No lo recomiendo.

**Webhook**

- `POST /webhooks/telegram` responde 200 enseguida y encola `inbound-process` (`inbound.ts:69-89`).
- Lo que pide Telegram (dato conocido de su documentación, no está en el repo):
  - URL HTTPS con un certificado válido, o autofirmado subido en `setWebhook`;
  - puertos 443, 80, 88 u 8443;
  - TLS 1.2 o superior;
  - IPv4 (los webhooks no admiten IPv6).
- Registro:
  - `npm run telegram:webhook -- set` arma `PUBLIC_BASE_URL + /webhooks/telegram` (`scripts/telegram-webhook.ts:35-45`). Llama a `setWebhook` con `secret_token` y `allowed_updates: ['message','callback_query']` (`adapter.ts:217-223`).

  - El script ejecuta `loadConfig()` completo (`telegram-webhook.ts:24`). Por eso necesita un `.env` válido aunque no se conecte a la base.

  - No está en la imagen (H5): correrlo desde la PC, o llamar directo a la API:

        curl -s https://api.telegram.org/bot<TOKEN>/setWebhook \
          -d url=https://<host>/webhooks/telegram -d secret_token=<SECRET> \
          -d 'allowed_updates=["message","callback_query"]'

  - Para verificar: `getWebhookInfo` (`last_error_message`).
- **Secreto:**
  - Telegram lo manda en `X-Telegram-Bot-Api-Secret-Token`.
  - El backend devuelve 401 si no coincide (`inbound.ts:70-77`). Si no hay secreto configurado, acepta todo (H7).
  - Telegram acepta de 1 a 256 caracteres `A-Za-z0-9_-`: base64 no sirve, usar `openssl rand -hex 32`.

------------------------------------------------------------------------

## 6. El pastillero: HTTP plano y lo que supone el backend sobre el proxy

**El pastillero habla HTTP plano** (`PastilleroFirmware/docs/spec.md:253`: "No implementar MQTT, TLS ni OTA en el prototipo"). Consecuencias:

1.  **Dos superficies en el mismo hostname:**
    - HTTP en el 80, solo para `/api/v1/devices/*` y `/health`, sin redirección. `ESP8266HTTPClient` no sigue redirecciones por defecto (inferencia), y un 308 rompería el POST firmado.
    - HTTPS en el 443 para todo lo demás. `/admin` y `/webhooks/telegram` nunca por HTTP.
2.  **La firma cubre el path:**
    - El HMAC firma el pathname sin query string (`auth-plugin.ts:98`, `docs/decisions/0017-detalles-de-hmac.md:18`) y el body crudo (`auth-plugin.ts:36-48,101`).
    - El proxy no puede reescribir el path, quitar prefijos ni tocar el body. El host no se firma.
3.  **`trustProxy: true`** (`app.ts:53`):
    - `request.ip` se usa solo para el rate limit por IP de webhooks (300/min) y admin (60/min) (`rate-limit.ts:17-19,134-140`), en memoria del proceso.
    - El rate limit del pastillero es por `device_code` en Postgres (`server.ts:100-106`, `auth-plugin.ts:113`), así que no lo afecta el proxy.
    - Con Caddy se obtiene la IP real, porque Caddy ignora el XFF que manda el cliente si no hay `trusted_proxies` (inferencia).
    - Con un ALB, Fastify tomaría la IP del cliente desde un XFF que el cliente puede falsear (inferencia; H6).
4.  **HSTS:**
    - Se manda en todas las respuestas si `PUBLIC_BASE_URL` es https (`app.ts:58-65`), incluidas las que van por HTTP al pastillero.
    - Es inofensivo: los navegadores ignoran HSTS recibido por HTTP y el ESP no lo implementa.
5.  **Hora:**
    - ±300 s (`hmac.ts:17`). Sin DS3231, el primer request firmado necesita la hora de otra fuente: NTP desde la red de la casa (UDP 123), o el header `Date` de un `GET http://host/health` (inferencia: Node lo manda por defecto).
    - `now` del sync (`docs/spec.md:175-184`) solo llega después de autenticarse.
6.  **Riesgo:**
    - Integridad y anti-replay del request: cubiertos (HMAC, nonce, timestamp).
    - Confidencialidad: no hay (etiquetas y horarios en claro).
    - Respuesta: no autenticada (H10).
    - Camino futuro: TLS en el ESP con trust anchor (`PastilleroFirmware/docs/spec.md:253`) y el mismo host en el 443, sin cambiar el backend.

------------------------------------------------------------------------

## 7. Backups, retención, alertas y Sentry

**Lo que hay en el repo**

- **`scripts/backup.sh`:**
  - `docker compose exec -T postgres pg_dump -Fc | age -r $BACKUP_AGE_RECIPIENT` hacia `BACKUP_DIR` (`:41-42`). Hay que correrlo desde el checkout, con el mismo proyecto de compose.
  - Falla si el resultado pesa menos de 1000 bytes (`:44-48`).
  - Copia remota solo por scp (`:51-53`) y rotación local de `BACKUP_KEEP` archivos (`:56-58`).
- **`scripts/restore.sh`:**
  - Restaura por defecto en `pastillero_restore` y muestra conteos y la última migración (`:41-55`).
  - Sobre producción pide escribir el nombre de la base (`:33-37`).
- **Retención:** job diario (`src/modules/watchdog/ops.ts:33-42`). Eventos a 90 d, ocurrencias a 180 d, `raw` de los mensajes a 30 d, nonces a 1 d. pg-boss limpia sus propios jobs (retención por defecto de 14 días, `plans.js:85`, inferencia).
- **Alertas:** `ops-report` corre a las 09:00 (`ops.ts:63-118`). Solo alerta si la tasa de `failed` es ≥ 0,2 con al menos 5 notificaciones, o por plantillas de WhatsApp. Manda texto al operador si hay `OPS_ALERT_*`, deja un `error` en el log y avisa a Sentry. `heartbeat` (`device_down`) les avisa a los contactos, no al operador.
- **Sentry:** solo `dsn` y `environment`, sin release ni tracing (`sentry.ts:21`). Captura errores 5xx (`app.ts:73,89`), jobs que fallan (`jobs.ts:174`) y el reporte de operación (`ops.ts:99`).
- **Métricas:** en memoria; se reinician con el proceso (`src/shared/metrics.ts`).
- **Logs:** JSON a stdout (`src/shared/logger.ts`).

**Hueco:** si se cae la EC2 o el proceso, nadie se entera. Eso choca con el principio "Nada falla en silencio" (spec §2.7).

**Lo que hace falta en AWS**

- **Backups a S3:**
  - Bucket privado: Block Public Access, SSE-S3, versionado, lifecycle de 60 días.
  - Rol de la instancia con `s3:PutObject` sobre el prefijo, sin access keys.
  - Envolver `backup.sh` con `aws s3 cp` del `.dump.age`, porque `BACKUP_REMOTE` solo admite scp.
  - Cron diario. En Ubuntu en EC2 el reloj está en UTC (inferencia): 06:30 UTC son las 03:30 en Argentina.
- **Clave privada de age:** fuera del host (gestor de contraseñas). Se copia solo para la prueba mensual de restore (`runbook.md:624-635`).
- **Snapshots EBS:** diarios con Data Lifecycle Manager, guardando 7. Son baratos y complementan el `pg_dump` (que es consistente a nivel aplicación).
- **Monitoreo externo de `https://host/ready`:** un health check de Route 53 con alarma de CloudWatch y SNS por mail (las métricas viven en us-east-1), o algo gratuito como UptimeRobot o Healthchecks.io.
- **Alarmas de CloudWatch:** `StatusCheckFailed_System` con acción *recover*. Además un Budget de AWS con aviso por mail.
- **Sentry:** proyecto en el plan gratuito y `SENTRY_DSN`.
- **Operación del host:**
  - rotación de logs de Docker en `/etc/docker/daemon.json` (`max-size` 10m, `max-file` 5);
  - `unattended-upgrades`;
  - `OPS_ALERT_CHANNEL=telegram` con el chat del operador.

------------------------------------------------------------------------

## 8. Arquitecturas en AWS

Los precios son de lista on-demand en us-east-1, aproximados, en USD por mes. Hay que confirmarlos en AWS Pricing Calculator. La IPv4 pública cuesta unos US\$ 3,65 al mes.

|                           | A\) EC2 + docker compose + Caddy + Elastic IP                                                                                                        | B\) Lightsail + compose + Caddy                                                       | C\) ECS Fargate + RDS + ALB                                                                                                                                                                          |
|---------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Piezas                    | 1 EC2 t4g.small (2 GB), EBS gp3 20–30 GB, Elastic IP, security group, rol IAM, bucket S3, snapshots con DLM                                          | 1 instancia de US\$ 12 (2 GB, 60 GB SSD, 3 TB de tráfico, IPv4 incluida), IP estática | VPC con 2 subredes públicas, ALB con listeners 80 y 443 y reglas por path, ACM, Fargate de 0,5 vCPU y 1 GB, RDS PG16 db.t4g.micro, ECR, Secrets Manager o Parameter Store, CloudWatch Logs, Route 53 |
| Costo                     | t4g.small 12,3 + EBS 1,6–2,4 + IPv4 3,65 + snapshots y S3 ~0,5 + alarmas ~0,3: **~US\$ 18–19**. Con t3.small, unos 21. En sa-east-1, **~US\$ 27–29** | **~US\$ 13–14** con snapshots                                                         | Fargate ~14–18, ALB ~18–22, 2 IPv4 del ALB 7,3, RDS con disco ~14, IPv4 de la tarea 3,65, secretos ~0–3, logs ~1–2, Route 53 0,5 más el dominio: **~US\$ 60–75**                                     |
| Complejidad               | Media-baja. Usa los mismos archivos que el homelab                                                                                                   | Baja                                                                                  | Alta (ver abajo)                                                                                                                                                                                     |
| HTTPS sin comprar dominio | Sí (DuckDNS)                                                                                                                                         | Sí (DuckDNS)                                                                          | No. ACM exige validar por DNS un dominio propio                                                                                                                                                      |
| Contras                   | Hay que administrar el SO                                                                                                                            | No está en sa-east-1 (inferencia, verificar). Sin rol IAM: S3 pide access keys        | Muchas piezas. ver detalle abajo                                                                                                                                                                     |

Detalle de las contras de C:

- `pg` 8.23 trata `sslmode=require` como `verify-full` (`node_modules/pg-connection-string/index.js:222-227`). RDS exige SSL por defecto en PG15+ (inferencia), así que hay que agregar el CA bundle de RDS o `uselibpqcompat=true`. Prisma y pg-boss parsean la URL distinto.
- Rate limit falseable detrás del ALB (H6).
- Las migraciones con varias tareas a la vez requieren cuidado.

Free tier: las cuentas nuevas desde julio de 2025 tienen un plan gratuito con créditos de hasta unos US\$ 200 durante 6 meses, y t4g.small tuvo prueba gratuita en algunos períodos (inferencia, verificar en la consola).

**Recomendación: A.** Es el mismo `docker-compose.yml` del homelab: solo cambia cloudflared por Caddy. Enseña las piezas estándar de AWS (EC2, security group, Elastic IP, IAM, S3) sin la complejidad de C, y el rol IAM evita guardar access keys para los backups, cosa que en B no se puede.

### 8.1 Región: us-east-1

- us-east-1 es un 35–45 % más barata que sa-east-1.
- Queda más cerca de Gemini y Groq (EE. UU.) y no más lejos de Telegram (Europa).
- La latencia del pastillero no importa: hace un sync por hora.
- Las métricas de los health checks de Route 53 viven en us-east-1.
- sa-east-1 da 30–50 ms desde Argentina y deja los datos en Sudamérica. Eso es relevante para usuarios reales (Ley 25.326), pero igual los mensajes ya salen hacia EE. UU. cuando se llama al LLM. Para el prototipo con datos de prueba no es determinante (inferencia, no es asesoramiento legal).

### 8.2 Recursos exactos

1.  **Cuenta:** MFA en root, usuario administrador (IAM Identity Center o IAM) y un AWS Budget de US\$ 25 con aviso por mail.

2.  **VPC:** la default, con subred pública.

3.  **Security group `pastillero-web`**, solo IPv4:

    | Entrada | Origen    | Para qué                                                  |
    |---------|-----------|-----------------------------------------------------------|
    | 80/tcp  | 0.0.0.0/0 | pastillero, ACME y redirecciones                          |
    | 443/tcp | 0.0.0.0/0 | Telegram, admin y monitoreo                               |
    | 22/tcp  | tu IP/32  | opcional; mejor usar SSM Session Manager y no abrir el 22 |

    - Nunca abrir 3000 ni 5432.
    - Salida: todo permitido.

4.  **Rol IAM e instance profile `pastillero-ec2`:** `AmazonSSMManagedInstanceCore`, más una política inline con `s3:PutObject` sobre `arn:aws:s3:::<bucket>/pastillero/*`. Para restaurar, agregar `GetObject` y `ListBucket`.

5.  **EC2:**

    - t4g.small con Ubuntu Server 24.04 LTS arm64. Si el build de Prisma en arm64 da problemas, t3.small x86.
    - gp3 de 30 GB cifrado, IMDSv2 obligatorio, protección de terminación.
    - En la instancia: Docker Engine con el plugin compose, git, `age`, awscli v2, `unattended-upgrades`, swap de 2 GB, rotación de logs de Docker y cron.
    - Ubuntu trae cron. Amazon Linux 2023 no trae `cronie` ni el plugin compose (inferencia).

6.  **Elastic IP** asociada a la instancia.

7.  **S3** `pastillero-backups-<id de cuenta>`: Block Public Access, SSE-S3, versionado, lifecycle de 60 días.

8.  **DLM:** snapshot diario del volumen, se guardan 7.

9.  **CloudWatch y SNS:** alarma `StatusCheckFailed_System` con *recover*; opcionalmente un health check de Route 53 sobre `/ready` (US\$ 0,50–0,75 al mes) con su alarma; tema SNS que manda mail.

10. **DNS:** registro A que apunte a la Elastic IP.

### 8.3 Dominio

Sin hostname no hay webhook HTTPS válido, así que hace falta uno. No hace falta comprarlo.

| Opción                                   | Ventajas                                                                                                                                                                                                                           | Contras                                                                                                                                                                                                                            |
|------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **DuckDNS** (recomendada para empezar)   | Gratis. **Está en la Public Suffix List** (verificado: `duckdns.org` aparece en `publicsuffix.org/list`), así que los límites de Let's Encrypt cuentan aparte para cada subdominio. Con la Elastic IP, la IP se carga una sola vez | Depende de un servicio gratuito                                                                                                                                                                                                    |
| sslip.io / nip.io                        | Cero configuración                                                                                                                                                                                                                 | **No están en la PSL** (verificado: no aparecen). Comparten con todo el mundo el límite de 50 certificados por semana y por dominio, así que la emisión puede fallar. Sirve para una prueba rápida, no para que esto quede andando |
| Dominio propio en Route 53               | Lo más robusto. Obligatorio para la opción C                                                                                                                                                                                       | ~US\$ 3–15 por año según el TLD, más US\$ 0,50 al mes por la zona                                                                                                                                                                  |
| Certificado de Let's Encrypt para una IP | —                                                                                                                                                                                                                                  | Es muy nuevo y de vida corta, y no está claro que Telegram lo acepte (inferencia). No lo recomiendo                                                                                                                                |

**Ojo:** el hostname va a quedar guardado en el firmware. Cambiarlo después obliga a reconfigurar el pastillero. Si se piensa comprar dominio, conviene hacerlo desde el principio.

### 8.4 Proxy: propuesta para la fase de implementación

No creé ningún archivo. La idea es:

- agregar un servicio `caddy` en compose, con los puertos 80 y 443 y volúmenes `caddy_data` y `caddy_config`;
- en `app`, quitar la publicación del puerto, o dejarla en `127.0.0.1:3000:3000`.

&nbsp;

    {
        email <tu mail>
    }
    <host> {
        @wa path /webhooks/whatsapp*
        respond @wa 404
        reverse_proxy app:3000
    }
    http://<host> {
        @device path /api/v1/devices/* /health
        handle @device {
            reverse_proxy app:3000
        }
        handle {
            redir https://{host}{uri} 308
        }
    }

Con un bloque `http://` explícito, Caddy no agrega la redirección automática, pero sigue resolviendo el desafío ACME HTTP-01. También tiene TLS-ALPN-01 en el 443 (inferencia).

El firmware apuntaría a `http://<host>/api/v1/devices/sync` y `/events`.

### 8.5 Migraciones y actualizaciones

**Migraciones**

- Se aplican solas en cada arranque de `app` (`entrypoint.sh:12-18`).
- Antes de actualizar, hacer un backup. Si una migración falla, el contenedor no levanta (`runbook.md:122-124`), y las migraciones no tienen vuelta atrás: se vuelve atrás con un restore.

**Actualizar**

- Primero, repo privado en GitHub (H9). Eso además activa el CI (`ci.yml:3-6`).
- En la EC2: `git pull && docker compose build app && docker compose up -d app`. Construir antes de recrear deja el corte en segundos.
- Durante el corte:
  - el pastillero vuelve a intentar en el próximo sync y encola los eventos;
  - Telegram reintenta los webhooks (inferencia).
- `docker stop` da 10 s por defecto, y `jobs.stop` también espera 10 s. Conviene `stop_grace_period: 20s` (inferencia).

### 8.6 Operar sin `tsx` en la imagen (H5)

| Tarea                                       | Cómo                                                                                                                                                                                                                |
|---------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Provisionar                                 | `curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Accept: application/json" https://<host>/admin/provision` devuelve `{deviceCode, secretHex, tz}` (`admin/routes.ts:183-197`)                              |
| Webhook de Telegram                         | `curl` directo a la API (§5), o el script desde la PC                                                                                                                                                               |
| `rotate:kek`, `forget:link`, `reset:device` | Node 22 y `npm ci` en el checkout de la EC2, contra `localhost:5432` (`docker-compose.yml:24`). O un contenedor descartable: `node:22-alpine` en la red `pastillero_default` con `npx tsx scripts/...` (inferencia) |

**Prueba antes de tener firmware:** desde la PC, `npm run sim:device -- --base-url http://<host> --code ... --secret ...` (`runbook.md:181`). Eso valida el camino HTTP del pastillero a través de Caddy, con Telegram real.

------------------------------------------------------------------------

## 9. Lo del runbook que supone Cloudflare Tunnel u homelab, y cómo queda en AWS

| Dónde                                                                                                  | Qué supone                                                                                                                                       | En AWS                                                                                                                                                 |
|--------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------|
| `runbook.md:95-104` (§5)                                                                               | Túnel en Zero Trust apuntando a `http://app:3000`, `CLOUDFLARE_TUNNEL_TOKEN`, `PUBLIC_BASE_URL=https://<hostname del túnel>`, `CHANNEL=whatsapp` | Caddy con Let's Encrypt, DNS (DuckDNS o Route 53) apuntando a la Elastic IP, `PUBLIC_BASE_URL=https://<host>`, `CHANNEL=telegram`, sin token de túnel  |
| `runbook.md:106-113`                                                                                   | `docker compose --profile tunnel up -d --build`                                                                                                  | `docker compose up -d --build`, con el servicio caddy                                                                                                  |
| `runbook.md:115-116`                                                                                   | `docker compose logs cloudflared`                                                                                                                | `docker compose logs caddy` (que haya obtenido el certificado), `curl https://<host>/ready` y `curl http://<host>/health`                              |
| `runbook.md:122-124`                                                                                   | `git pull && docker compose --profile tunnel up -d --build`                                                                                      | Repo remoto (H9), y después §8.5                                                                                                                       |
| `runbook.md:126` y `:326-327`                                                                          | Sin túnel, `TELEGRAM_POLLING=true`                                                                                                               | No se puede en producción (`config.ts:194-196`). Si se usa en local, con otro bot (H12)                                                                |
| `runbook.md:320-325` (§10)                                                                             | `npm run telegram:webhook -- set` en la máquina del túnel                                                                                        | `curl setWebhook` o el script desde la PC (H5). Secreto en hex                                                                                         |
| `runbook.md:604-622` (§14)                                                                             | `age` instalado en el homelab, `BACKUP_REMOTE` por scp a un NAS, cron a las 03:30                                                                | `apt install age` en la EC2, wrapper a S3 con el rol IAM, cron en UTC, snapshots con DLM, clave privada fuera del host                                 |
| `runbook.md:10` (§1)                                                                                   | `POSTGRES_PASSWORD` en base64                                                                                                                    | hex (H8)                                                                                                                                               |
| `runbook.md:707-721` (§16, "Migrar a un VPS")                                                          | Proxy con TLS, `trustProxy` ya activo, "los pastilleros no cambian: apuntan al hostname"                                                         | Es justamente la opción A. Agregar el bloque HTTP para el pastillero (§6). Restaurar no hace falta si se arranca con base nueva                        |
| `docs/decisions/0008-health-y-ready.md:20`                                                             | "monitoreo del homelab" sobre `/ready`                                                                                                           | Health check de Route 53 o un uptime checker externo, y alarmas de CloudWatch                                                                          |
| `docs/decisions/0026-simulador-web.md:25`                                                              | El túnel apunta a `app:3000` y no al simulador web                                                                                               | `sim:web` sigue siendo solo local. Se puede probar contra AWS con `--backend https://<host>` (lleva el `ADMIN_TOKEN` de producción en el `.env` local) |
| `docker-compose.yml:1-4,53-63`, `.env.example:25,43-44`, `docs/spec.md:39-40,364`, `docs/estado.md:58` | cloudflared como forma de exponer el prototipo                                                                                                   | Documentación a actualizar en la fase de implementación                                                                                                |
| `runbook.md:677`                                                                                       | `select pgboss.send(...)` para forzar `ops-report`                                                                                               | Probablemente no exista en pg-boss 12 (H13). Hay que buscar otra forma                                                                                 |

Archivo: `05-despliegue-aws.md`
