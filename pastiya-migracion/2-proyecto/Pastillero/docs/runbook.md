# Runbook

Operación del backend del pastillero. Se completa a medida que avanzan las etapas; lo que
está acá está probado.

## 1. Arranque local

```bash
cp .env.example .env
openssl rand -base64 18   # POSTGRES_PASSWORD (y la misma dentro de DATABASE_URL)
openssl rand -base64 32   # DEVICE_SECRET_KEK
docker compose up -d
curl -s localhost:3000/ready
```

Si el puerto 5432 ya está ocupado por otro proyecto, cambiar `POSTGRES_PORT` en el `.env`
y ajustar el puerto dentro de `DATABASE_URL`. Compose publica la base solo en `127.0.0.1`.

La app arranca con `docker/entrypoint.sh`, que corre `prisma migrate deploy` y después
`node dist/server.js`. Para saltear las migraciones en un arranque puntual:
`RUN_MIGRATIONS=false`.

## 2. Estado del sistema

| Qué                        | Cómo                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| ¿El proceso vive?          | `curl localhost:3000/health` → 200 siempre que el proceso esté arriba                    |
| ¿Puede atender?            | `curl localhost:3000/ready` → 200, o 503 con el detalle por dependencia (base y pg-boss) |
| Estado de los contenedores | `docker compose ps`                                                                      |
| Logs de la app             | `docker compose logs -f app`                                                             |
| Logs de la base            | `docker compose logs -f postgres`                                                        |

`/ready` es la que mira el healthcheck del contenedor y la que hay que apuntar desde el
monitoreo. `/health` no toca dependencias a propósito: si lo usara un liveness probe, un
parpadeo de la base reiniciaría la app justo cuando no hay que reiniciarla
([ADR 0008](decisions/0008-health-y-ready.md)).

Los logs son JSON con `request_id`. El mismo id viaja en el header `x-request-id` de la
respuesta, así que si alguien reporta un problema y tiene la respuesta a mano, se puede
correlacionar directo:

```bash
docker compose logs app | grep '<request_id>'
```

Los números de teléfono nunca salen completos en un log: se ven como `***4455`.

## 3. Migraciones

```bash
npm run db:deploy      # aplica las pendientes; es lo que corre el contenedor
npm run db:migrate     # crea una migración nueva a partir de schema.prisma (solo en dev)
npm run db:studio      # explorador de la base
```

Para correr las migraciones a mano contra el stack de docker, sin levantar la app:

```bash
docker compose run --rm app npx prisma migrate deploy
```

> **Al crear una migración con `npm run db:migrate`, leer el SQL que genera Prisma antes de
> commitearlo.** El esquema tiene índices únicos parciales y `CHECK` que Prisma no sabe
> expresar y que viven al final de la migración inicial
> ([ADR 0014](decisions/0014-restricciones-fuera-de-prisma.md)). Prisma no los conoce, así
> que puede generar un `DROP INDEX` o un `DROP CONSTRAINT` sobre ellos. Si aparece: sacar
> esas líneas y volver a agregar los objetos al final de la migración nueva.
>
> Si alguien igual los borra, `npm run test:int` se pone en rojo en CI. Esa es la red.

Nunca `prisma db push` fuera de un experimento local descartable: en producción todo cambio
de esquema va con migración versionada.

## 4. Tests

```bash
npm run check      # typecheck + lint + formato + unitarios. No necesita base
npm run test:int   # contra Postgres real
```

Los de integración usan `TEST_DATABASE_URL` y, si no está, `DATABASE_URL`. **Usar una
base aparte**: si la app de docker está levantada contra la misma base, sus crons
(planner, heartbeat, sweeper) tocan los pastilleros que crean los tests y las
aserciones se pisan. Una sola vez:

```bash
docker compose exec postgres psql -U pastillero -d postgres -c "CREATE DATABASE pastillero_test"
```

y en el `.env`, `TEST_DATABASE_URL` igual a `DATABASE_URL` pero con `/pastillero_test`.
Después, con esa URL, `npm run db:deploy` (o `DATABASE_URL=<test url> npx prisma migrate
deploy`). Los tests borran solo las filas que crean ellos; pg-boss crea su schema
`pgboss` ahí también.

## 5. Despliegue en el homelab (Cloudflare Tunnel)

Lo que hace falta en la máquina: Docker con compose, `git`, `age` (para los backups) y
un túnel de Cloudflare creado en el panel (Zero Trust > Networks > Tunnels) con un hostname
público apuntando a `http://app:3000`.

1. Clonar el repo y armar el `.env` desde `.env.example`. Lo mínimo para producción:
   `NODE_ENV=production`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `DEVICE_SECRET_KEK`,
   `ADMIN_TOKEN` (≥ 32 caracteres), `PUBLIC_BASE_URL=https://<hostname del túnel>`,
   `CLOUDFLARE_TUNNEL_TOKEN`, el canal (`CHANNEL=whatsapp` con las `META_*`, §13) y los
   proveedores de IA con sus claves. En producción `config.ts` rechaza `fake` y `TELEGRAM_POLLING`.
2. Levantar todo con el perfil del túnel:

   ```bash
   docker compose --profile tunnel up -d --build
   ```

   La app corre las migraciones al arrancar (`docker/entrypoint.sh`). `curl -s localhost:3000/ready`
   tiene que dar 200; desde afuera, `curl -s https://<hostname>/ready`.

3. Verificar que el túnel llega: `docker compose logs cloudflared | tail`. `PUBLIC_BASE_URL`
   tiene que coincidir con el hostname del túnel: de ahí salen las URLs de los webhooks.
4. Registrar los webhooks (§10 para Telegram, §13 para WhatsApp) y las plantillas.
5. Abrir `https://<hostname>/admin` con el header `Authorization: Bearer <ADMIN_TOKEN>`
   (§15 para cómo hacerlo desde el navegador).
6. Programar el backup (§14) y guardar la clave privada de `age` fuera del host.

Actualizar: `git pull && docker compose --profile tunnel up -d --build`. La imagen nueva
migra al arrancar; si una migración falla, el contenedor no levanta y el viejo ya se apagó:
tener el backup del día antes de actualizar.

Sin túnel (solo pruebas): `docker compose up -d` y `TELEGRAM_POLLING=true`.

## 6. Rotación de secretos

| Secreto              | Cómo se rota                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN_TOKEN`        | Cambiar en el `.env` y reiniciar la app. Sin efectos de arrastre                                                                 |
| `DEVICE_SECRET_KEK`  | Descifra el secreto HMAC de cada pastillero: **no cambiarla a mano**. Procedimiento abajo                                        |
| Tokens de canal e IA | Cambiar en el `.env` y reiniciar                                                                                                 |
| `META_ACCESS_TOKEN`  | Generar uno nuevo en el panel de Meta (usuario de sistema), cambiar en el `.env`, reiniciar, y recién después invalidar el viejo |
| `BACKUP_AGE_*`       | Generar un par nuevo con `age-keygen`; los backups viejos siguen necesitando la clave vieja: guardar las dos                     |

Ninguno se commitea nunca. `.env` está en `.gitignore`.

### Rotar la KEK

Con la app parada (o aceptando unos segundos de 401 en los pastilleros):

```bash
docker compose stop app
NEW_KEK=$(openssl rand -base64 32); echo "$NEW_KEK"   # guardarla antes de seguir
NEW_KEK="$NEW_KEK" npm run rotate:kek
```

Poner esa clave en `DEVICE_SECRET_KEK` del `.env` y `docker compose up -d app`. El script
re-cifra `device.secret_enc` en una transacción y es idempotente: si se corta, se repite con
las mismas dos claves. Un pastillero que da 401 con `secret_undecryptable` en el log es la
señal de que el `.env` quedó con la clave vieja.

## 7. Provisionar un pastillero

```bash
npm run provision:device
npm run provision:device -- --tz America/Argentina/Buenos_Aires --code PB-ABC234
npm run provision:device -- --json      # solo {deviceCode, secretHex, tz}, para scripts
```

Imprime el código (va en la caja) y el secreto HMAC en hex (va en el firmware). **El secreto
no se guarda en claro y no se vuelve a mostrar**: si se pierde, se provisiona de nuevo. En
la base queda cifrado con `DEVICE_SECRET_KEK` y la acción queda en `audit_log`
(`device.provision`, actor `admin`).

Necesita `DATABASE_URL` y `DEVICE_SECRET_KEK` del `.env`: la misma KEK que usa la app, o
la app no va a poder descifrar el secreto (verá `secret_undecryptable` en el log y
responderá 401).

## 8. Simulador de pastillero

```bash
npm run sim:device -- --code PB-XXXXXX --secret <hex> --time-scale 60
```

| Opción           | Qué hace                                                                         |
| ---------------- | -------------------------------------------------------------------------------- |
| `--time-scale N` | El reloj simulado corre N veces más rápido. Con 60, un minuto pasa en un segundo |
| `--base-url`     | Backend a usar (default `http://localhost:3000`)                                 |
| `--state <ruta>` | Archivo de estado (default `.device-sim/<código>.json`, gitignored)              |
| `--headless`     | Sin teclado; para scripts y CI                                                   |
| `--secret`       | Solo hace falta la primera vez; queda en el archivo de estado                    |

El estado (versión, alarmas, cola offline, número de boot y secuencia de eventos) sobrevive
entre corridas. Cada arranque incrementa `boot` y manda un evento `boot`.

**Qué mirar para saber que anda**: `sync (boot)` con la versión del servidor; cuando llega
una hora de alarma, `ALARMA #n`, el patrón `BZZZZ`/`...` de 1 min, `alarm_started`, y a los
3 min sin `c`, `missed`. Con `o` se corta el Wi-Fi: los eventos dicen `(encolado)` y salen
todos juntos al reconectar. Con `r` se reenvía el último lote y el servidor los devuelve
todos en `duplicates` con la versión sin cambios: esa es la prueba de idempotencia.

**Reloj**: la hora de las alarmas y el `ts` de los eventos usan el reloj simulado; la firma
HMAC usa el reloj real, porque el servidor valida `X-Timestamp` contra el suyo (±300 s).

Teclas: `c` o `b` (botón), `p` (portal Wi-Fi), `o`, `e`, `n`, `r`, `s`, `l` y `q`. El núcleo
es el mismo que el del simulador web.

### Simulador web (`sim:web`)

La misma lógica, con una vista del pastillero para probar con Telegram real y mostrárselo
al cliente (ADR 0026). Es solo para desarrollo: escucha en `127.0.0.1:4100`, no está en la
imagen de docker ni pasa por el túnel, y no arranca con `NODE_ENV=production`.

```bash
npm run sim:web                                   # abre en http://127.0.0.1:4100
npm run sim:web -- --backend http://localhost:3000 --port 4100 --store .device-sim
```

Necesita el backend levantado y `ADMIN_TOKEN` en el `.env`. Con ese token crea
pastilleros ("Nuevo pastillero", el mismo provisioning del admin) y lee lo que les llegó a
los contactos. El token y el secreto de cada pastillero quedan en el proceso Node: el
navegador recibe el estado por SSE y manda acciones, nunca secretos.

**Recorrido con Telegram real:**

1. Tocá **Nuevo pastillero** y después **Crear**, y anotá el código que muestra.
2. Escribile al bot y mandale el código.
3. Hacé clic en el botón grande: se vincula y llega el consentimiento. Con **Vincular
   solo** prendido, el simulador aprieta el botón por vos a los pocos segundos.
4. Pedile un recordatorio por texto o por audio. Al tocar **Sí**, la alarma aparece en su
   casilla después del próximo sync. Para no esperar, usá **Sincronizar ahora** o poné el
   intervalo en 1 min.

**Qué se ve:**

- el pastillero de 7 días por día y noche, con el LED de la casilla prendido mientras
  suena;
- el buzzer, que suena 1 min y calla 1 min (con botón para silenciar);
- el botón: con un clic confirma o vincula, y mantenido 5 s abre el portal Wi-Fi;
- las cuentas regresivas: próxima toma, próximo sync y "no confirmó" a los 3 min;
- la OLED opcional ("con pantalla").

**Controles "solo simulador":**

| Control                   | Qué hace                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------- |
| Wi-Fi                     | Apagado, los eventos se encolan; al encender se mandan todos                                             |
| Pilas                     | Cambia los mV y manda `battery` y un sync: por debajo de `BATTERY_LOW_MV` llega el aviso de pilas        |
| Sincronizar ahora         | Sync inmediato                                                                                           |
| Intervalo de sync         | El del servidor (`SYNC_INTERVAL_MIN`) o 1 min                                                            |
| Alarma de prueba en 2 min | Crea una alarma para hoy como si fuera en el pastillero (`local_change`); los contactos reciben el aviso |
| Corte de energía          | Se pierde la memoria RTC: una alarma que sonaba no se retoma (ADR 0002 del firmware); la cola queda      |
| Modo configuración        | Editar las alarmas en el pastillero; al salir, un solo `local_change` con el set completo                |

**Paneles:**

- alarmas con su versión;
- cola de eventos: pendientes, aceptados, duplicados y rechazados, con el motivo;
- requests y respuestas;
- log;
- "lo que le llegó a los contactos": vínculos y últimos avisos con su estado, del admin.

El estado de cada pastillero está en `.device-sim/<código>.json`, el mismo archivo que usa
el CLI. No hay que correr los dos con el mismo pastillero a la vez.

#### Varios testers a la vez

Los pastilleros quedan en tu PC y cada tester usa su propio Telegram (ADR 0028). Vos ves
todos y apretás los botones por ellos.

1. Tocá **Nuevo pastillero**. En "Apodos" escribí uno por línea, por ejemplo "Tester 1"; la
   cantidad sube sola. Dejá prendido **Vincular solo** y tocá **Crear**. Hay un máximo de
   10 por vez.
2. Tocá **Copiar la lista** (`apodo: código`) y mandale a cada tester su código y el
   usuario del bot.
3. Mirá la pestaña **Todos**. Cuando un tester manda su código, la tarjeta pasa a
   "Esperando el botón", con los 10 minutos corriendo. **Vincular solo** aprieta el botón a
   los pocos segundos. Después la tarjeta muestra "titular \*\*\*1234 · falta aceptar"
   hasta que el tester toca **Acepto**.
4. Cuando suena una alarma, la tarjeta se marca y suena el buzzer. **Confirmar la toma**
   hace como si el tester la hubiera tomado; si no tocás nada, a los 3 min sale "no
   confirmó".
5. Para ver el detalle de un pastillero (casillas, cola, requests y avisos), tocá **Abrir**.

Sobre **Vincular solo**:

- No aprieta mientras suena una alarma, porque confirmaría la toma, ni con el portal abierto.
  En esos casos lo intenta de nuevo a los pocos segundos.
- Con **Vincular solo**, cualquiera que mande el código queda vinculado. Dale cada código a
  una sola persona y mirá en **Todos** quién quedó vinculado, con un máximo de dos por
  pastillero. Cuando el tester ya esté vinculado, podés apagarlo en su tarjeta.
- Cada acción deja una línea en la consola del simulador, con el contacto enmascarado.

El simulador le hace al admin una consulta por vez para todos los pastilleros, cada 4 s. Lo
hace solo mientras la página está abierta o si hay algún **Vincular solo** prendido. Queda
lejos del tope del admin, que es de 60 pedidos por minuto.

## 9. API de dispositivos: qué mirar cuando un pastillero no entra

Todo rechazo de autenticación responde `401` sin detalle, a propósito. El motivo está en el
log, con `device_code`:

| `reason` en el log          | Qué significa                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `missing_*` / `malformed_*` | Falta un header o tiene un formato imposible (nonce que no es 32 hex, firma que no es 64 hex)                                  |
| `timestamp_out_of_window`   | Más de 300 s de diferencia con el servidor: el DS3231 está corrido. El `now` del sync lo corrige                               |
| `unknown_device`            | El código no está provisionado                                                                                                 |
| `bad_signature`             | Secreto distinto, o el firmware arma el string canónico distinto. Validar contra `docs/hmac-test-vectors.md`                   |
| `nonce_replayed`            | El mismo nonce dos veces para ese pastillero: el firmware repite nonces o reintenta el mismo request en vez de firmar de nuevo |
| `secret_undecryptable`      | La KEK del backend no es la que cifró ese secreto. Es `error`, no culpa del pastillero                                         |

`429` con `Retry-After`: más de 60 requests en 10 minutos. Un firmware en loop.

## 10. Notificaciones: vincular un contacto y probar

Hasta la etapa 3 no hay pairing: se vincula a mano.

```bash
npm run link:contact -- --code PB-XXXXXX --channel telegram --external-id <chat id> --role primary
npm run link:contact -- --code PB-XXXXXX --channel telegram --external-id <otro chat id> --role caregiver
# Deep link de Telegram para vincular con un toque (ADR 0029); no toca red ni base:
npm run link:device -- --code PB-XXXXXX --bot <usuario del bot>
```

El chat id de Telegram es un número; lo muestra el log del backend cuando le escribís al
bot (`mensaje de un contacto sin vincular`, con el chat enmascarado) o `@userinfobot`.
Sin `--no-optin`, el link queda con consentimiento (`optin_at`): **no sale nada sin eso**.

### Telegram real

1. Crear el bot con @BotFather y poner `TELEGRAM_BOT_TOKEN` y `CHANNEL=telegram` en el `.env`.
2. Una de dos:
   - **Con túnel**: `PUBLIC_BASE_URL` y `TELEGRAM_WEBHOOK_SECRET` en el `.env`, y
     `npm run telegram:webhook -- set`. `info` muestra lo registrado; `delete` lo borra.
   - **Sin túnel (solo desarrollo)**: `TELEGRAM_POLLING=true`. Si había un webhook,
     `npm run telegram:webhook -- delete` primero, o Telegram no entrega por polling.
3. Reiniciar la app, vincular el chat, y correr el simulador con una alarma cercana.

### Qué mirar cuando un usuario dice "no me llegó"

```bash
docker compose exec postgres psql -U pastillero -d pastillero -c \
  "select kind, delivery_status, attempts, last_error, created_at from notification where device_id = (select id from device where device_code = 'PB-XXXXXX') order by created_at desc limit 20"
```

| `delivery_status`           | Qué significa                                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `queued` con `attempts` 0   | El worker no la tomó: ¿hay un proceso con `WORKER_ENABLED=true`? `/ready` dice si pg-boss responde         |
| `queued` con `attempts` > 0 | Falló y pg-boss la reintenta con backoff (30 s, 60 s, 120 s, 240 s). `last_error` dice por qué             |
| `sent`                      | Salió. En Telegram, `external_message_id` es el `message_id`                                               |
| `expired`                   | Venció el TTL antes de poder enviarse (el "está sonando" vale 10 min)                                      |
| `failed`                    | 5 intentos o un error definitivo (chat inexistente, bot bloqueado). Está en el log a nivel `error`         |
| no hay fila                 | El ruteo no la generó: el link no tiene `optin_at`, pidió la baja, o el intent no le corresponde (spec §8) |

Si no hay fila y tampoco cambió la ocurrencia, mirar el evento:

```bash
docker compose exec postgres psql -U pastillero -d pastillero -c \
  "select event_id, type, processed_at, process_attempts, process_error from device_event where processed_at is null or process_error is not null order by received_at desc limit 20"
```

`processed_at` null con `process_attempts` < 10: el sweeper lo va a reintentar en el
próximo minuto. Con 10: agotó los intentos y hay un `error` en el log con el motivo.
`process_error` con `processed_at` seteado: rechazado a propósito (payload inválido,
alarma inexistente), figura en `rejected` de la respuesta al pastillero.

## 11. Jobs (pg-boss)

Corren en el proceso que tenga `WORKER_ENABLED=true` (default). Para separar el worker
del HTTP: dos contenedores con la misma imagen, uno con `WORKER_ENABLED=false`.

| Job                   | Cuándo                   | Qué hace                                               |
| --------------------- | ------------------------ | ------------------------------------------------------ |
| `plan-occurrences`    | cada hora y al arrancar  | Crea las tomas de las próximas 25 h                    |
| `occurrence-watchdog` | `scheduled_for` + 10 min | Sin `alarm_started` → `unknown` + `device_unreachable` |
| `missed-fallback`     | `alarm_started` + 5 min  | Si sigue `ringing` → `missed` del servidor             |
| `heartbeat`           | cada 15 min              | `device_down` / diario                                 |
| `notification-sender` | cola                     | Envía el outbox                                        |
| `event-sweeper`       | cada minuto              | Reprocesa eventos sin `processed_at` (ADR 0018)        |

```bash
docker compose exec postgres psql -U pastillero -d pastillero -c \
  "select name, state, count(*) from pgboss.job group by 1, 2 order by 1, 2"
```

`created` son pendientes (los watchdogs y fallbacks esperan su hora); `retry`, fallaron y
esperan; `failed`, agotaron los reintentos. El schema `pgboss` lo administra pg-boss:
no está en las migraciones de Prisma.

> Si al arrancar el log dice `cola de pg-boss con politica distinta a la esperada`, la
> cola se creó con otra versión del código. Con la app parada:
> `DROP SCHEMA pgboss CASCADE` y volver a levantar. Descarta los jobs pendientes: los
> watchdogs se recrean con el planner de la próxima hora y las notificaciones en cola
> se pierden (quedan `queued` en la tabla; reencolarlas es de la etapa 5).

## 12. Conversación e IA (etapa 3)

### Probar el bot

Con `CHANNEL=telegram` y el token en el `.env` (runbook §10 para webhook o polling):

1. `npm run provision:device` y anotar el código.
2. Escribirle al bot: pide el código. Mandarlo. Pide apretar el botón del pastillero.
3. Con el simulador de ese código corriendo, tecla `b` (botón fuera de alarma). El bot
   manda el aviso de datos con Acepto / No acepto.
4. Aceptar. Escribir o mandar un audio: "la blanca es cada 12 horas" → pregunta la
   primera toma → resume "08:00 y 20:00" con Sí / Corregir / Cancelar. Recién con Sí se
   guarda; el simulador recibe el set en el próximo sync (tecla `s`).

Sin Telegram, el mismo recorrido está automatizado con canal, LLM y STT `fake` en
`tests/integration/conversation-e2e.test.ts`.

### Proveedores

| Variable                     | Valores verificados (2026-09-23)                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `LLM_PROVIDER` / `LLM_MODEL` | `gemini` / `gemini-3.5-flash-lite`. `openai`: sin `gpt-5-nano` en la documentación; elegir el modelo chico de la línea vigente |
| `STT_PROVIDER` / `STT_MODEL` | `groq` / `whisper-large-v3-turbo`, `openai` / `gpt-4o-mini-transcribe`                                                         |

Con STT real hace falta ffmpeg: la imagen de docker lo trae; en local, en el PATH o por
`FFMPEG_CMD` (en una PC sin ffmpeg: `FFMPEG_CMD=docker run --rm -i --entrypoint ffmpeg
pastillero-app`, que usa el de la imagen). Si no anda, cada audio termina en "¿me lo
escribís?" y un `warn` en el log.

### Eval del intérprete (spec §9)

```bash
npm run eval:ai                  # contra LLM_PROVIDER del .env
npm run eval:ai -- --strict      # exit 1 si no se cumplen los umbrales (hora ≥ 95 %, días ≥ 90 %, médico 100 %)
npm run eval:ai -- --only medico -v
```

CI lo corre con `fake` y `--strict`: valida el harness y los umbrales con la tabla del
fake, que cubre los 71 casos. Contra Gemini/OpenAI se corre a mano con las claves
(ADR 0024):

- Hace una pausa entre llamadas (`--delay-ms`, default 4,5 s). Ante un 429 espera lo que
  pide el proveedor y reintenta.
- Si se agota la cuota del día, corta y muestra el comando `--resume
eval/results/<archivo>.jsonl` para seguir cuando se renueve (en Gemini, a la medianoche
  del Pacífico).
- Cada fallo sale con el JSON exacto que devolvió el modelo y su `finishReason`.
- El reporte muestra latencia p50/p95, tokens (entrada, salida, razonamiento y caché) y el
  costo que tendría con facturación activa.

Si no se cumplen los umbrales, se ajustan el prompt y los ejemplos
(`src/modules/ai/prompts/system.es-AR.ts`), nunca los umbrales.

### Verificar la IA real sin Telegram

Con `LLM_PROVIDER=gemini`, `LLM_MODEL`, `GEMINI_API_KEY`, `STT_PROVIDER=groq`, `STT_MODEL`
y `GROQ_API_KEY` en el `.env`, en este orden:

```bash
npm run ai:smoke              # el modelo existe, salida estructurada al primer intento, una transcripción
npm run eval:ai -- --strict -v
npm run eval:stt              # eval/audio/: WER contra el texto real y JSON de cada transcripción
npm run e2e:real              # §15 con IA real y canal fake: número nuevo → ... → el simulador recibe las 2 alarmas
```

- **`ai:smoke`** termina en `ai:smoke OK`. Si el id del modelo no existe, lista los
  Flash-Lite disponibles para esa clave.
- **`e2e:real`**:
  - Imprime los 11 pasos con lo que dijo el bot, la transcripción y el JSON de cada
    llamada, y los dos topes: tope de LLM y tope de audio, cada uno con aviso más menú y
    sin llamar a la IA.
  - Después muestra latencia, tokens y costo por llamada, y el costo estimado de una
    vinculación con su primer recordatorio.
  - Se puede repetir: cada corrida provisiona un pastillero nuevo, usa un chat nuevo y al
    final borra todo. Con `--keep` lo deja para mirarlo en `/admin`.
  - `--audio <archivo>` prueba con otra grabación.

Para sumar grabaciones reales: `eval/audio/README.md`. Ninguno de los scripts imprime las
claves: solo si están definidas.

### Costos, límites y resguardos

**Plan de cada clave.** Sin facturación no hay cobro posible: pasado el límite, la API
responde 429.

- **Gemini:** en aistudio.google.com, en la columna "Billing Tier" de Projects o en la
  columna Plan de API keys. Tiene que decir "Free".
- **Groq:** `npm run ai:smoke` muestra los encabezados de límites. `limit-requests=2000` y
  `limit-audio-seconds=7200` son los topes del plan Free, y el plan pago exige cargar una
  tarjeta.

**Privacidad.** En el plan gratuito de Gemini, Google puede usar lo que se manda para
mejorar sus productos: solo datos sintéticos, nunca personas reales. Antes de producción,
el proyecto de Gemini tiene que pasar al plan pago (ADR 0024).

**Qué llama a la IA en producción.** Solo un mensaje de un contacto vinculado que necesita
interpretación:

- a lo sumo 2 llamadas al LLM por mensaje (una con reintento por JSON inválido);
- a lo sumo 3 procesamientos por mensaje (`inbound-process`);
- hasta `AI_LLM_DAILY_CAP` llamadas y `AI_AUDIO_DAILY_MINUTES_CAP` minutos de audio por
  contacto y por día.

No llaman a la IA:

- los números sin vincular (además, tope de 8 mensajes por hora, ADR 0030);
- los botones, las listas y las notificaciones;
- los jobs.

Con `CHANNEL=fake` no entra ningún mensaje de afuera, así que la app no llama a la IA.

**Scripts.** Tienen pausas y tope de pedidos por corrida (ADR 0024), así que no pueden
quedar llamando en bucle. Costo medido con precios del plan pago al 2026-09-23:

| Qué                                                          | Costo                                                      |
| ------------------------------------------------------------ | ---------------------------------------------------------- |
| Una vinculación con su primer recordatorio (2 LLM + 1 audio) | unos US$ 0,0016                                            |
| Una llamada al LLM                                           | unos US$ 0,0007 (1.350 tokens de entrada y ~100 de salida) |
| Un audio en Groq                                             | US$ 0,00011 (mínimo 10 s)                                  |

**Timeout del LLM.** `LLM_TIMEOUT_MS`, por defecto 8000 ms: pasado ese tiempo, la
persona ve el menú de botones. Mientras se prueba en el plan gratuito conviene
`LLM_TIMEOUT_MS=20000` (máximo 30000, ADR 0025). Mientras se espera, Telegram muestra
"escribiendo…", que se renueva cada 4 s, y WhatsApp muestra el indicador de escritura.

**Latencia medida en el plan gratuito.** Entre 1,1 y 37 s por llamada al LLM. Las que
pasan los 8 s en producción terminan en el menú de botones, y los evals las cuentan aparte.
El audio en Groq: 0,4 a 0,6 s.

### Qué mirar cuando el bot no responde

```bash
docker compose exec postgres psql -U pastillero -d pastillero -c \
  "select external_chat_id, received_at, processed_at, process_attempts, process_error from inbound_message order by received_at desc limit 20"
```

| Estado                                    | Qué significa                                                                                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `processed_at` null, `process_attempts` 0 | El job `inbound-process` no corrió: ¿`WORKER_ENABLED=true`? ¿pg-boss en `/ready`?                                                                   |
| `process_attempts` > 0 con error          | Falló (LLM caído más de 8 s, base): pg-boss reintenta 2 veces con backoff                                                                           |
| `process_error = rate_limited_notice`     | Número sin vincular que superó 8 mensajes/hora: a este se le mandó el aviso "Recibí muchos mensajes seguidos..." (ADR 0030)                         |
| `process_error = rate_limited`            | Los siguientes de esa tanda: se ignoran en silencio a propósito. `npm run reset:spam` destraba el chat (§15)                                        |
| `process_error = unparseable`             | El adapter no reconoció el update (tipo de mensaje no soportado)                                                                                    |
| procesado y sin respuesta en el chat      | La respuesta se envía después del commit; si el canal falló hay un `error` en el log. La persona vuelve a escribir y sigue desde el estado guardado |

El estado de cada conversación está en `conversation_state` (`step`, `draft`); un
borrador vence a los 60 min (`draft-expiry`, cada 10 min).

## 13. WhatsApp Cloud API (etapa 4)

### Variables

En el `.env` (todas obligatorias con `CHANNEL=whatsapp`): `META_PHONE_NUMBER_ID`,
`META_WABA_ID`, `META_ACCESS_TOKEN` (token de usuario de sistema con
`whatsapp_business_messaging` y `whatsapp_business_management`), `META_APP_SECRET`,
`META_VERIFY_TOKEN` (lo elegís vos) y `META_GRAPH_VERSION` (por ejemplo `v23.0`). Con un
número de prueba de Meta, el destinatario tiene que estar en la lista de números permitidos
de la app (panel de Meta > WhatsApp > API Setup).

### Puesta en marcha

1. Túnel público (§5) y `PUBLIC_BASE_URL` en el `.env`; `docker compose up -d` o `npm run dev`.
2. En el panel de la app de Meta (WhatsApp > Configuration > Webhook): URL de callback
   `PUBLIC_BASE_URL/webhooks/whatsapp`, verify token = `META_VERIFY_TOKEN`, "Verify and
   save". Si falla, el log del backend dice `verificacion del webhook de WhatsApp rechazada`.
   Suscribirse al campo `messages`.
3. `npm run wa:webhook -- subscribe` (y `status` para ver que la app quedó suscripta a la WABA).
4. `npm run wa:templates -- create`; esperar a que `npm run wa:templates -- status` muestre
   todas `APPROVED` (suele ser minutos, puede ser horas). `check` tiene que dar exit 0.
5. `npm run wa:send-test -- --to <tu número sin +> --template pastillero_pilas`: tiene que
   llegar la plantilla. `--template pastillero_sonando --params "la rosa,08:00"` prueba las
   variables. Con `pastillero_consentimiento` tienen que llegar los dos botones.

### Criterio de aceptación de §15 (recorrido de la etapa 3 sobre WhatsApp)

Con `CHANNEL=whatsapp`, un proveedor real de LLM y STT o `fake`, y el simulador:

1. `npm run provision:device` y anotar el código. `npm run sim:device -- --code PB-XXXXXX`.
2. Desde el número permitido, escribirle al número de prueba: `hola`. Tiene que responder
   pidiendo el código. Mandar el código: pide apretar el botón del pastillero.
3. En el simulador, tecla `b`. Llega el aviso de datos **con botones** (interactivo, dentro
   de ventana). En `notification` queda una fila `consent` con `delivery_status = sent` y
   `external_message_id = wamid...`; en segundos pasa a `delivered` y, al abrirlo, a `read`.
4. Tocar **Acepto**. Mandar un audio: "la blanca es cada 12 horas". Pide la primera toma,
   resume 08:00 y 20:00 con Sí / Corregir / Cancelar (botones). Recién con **Sí** se guarda;
   en el simulador, `s` sincroniza y muestra las dos alarmas.
5. Tocar la lista del menú (`ayuda` → lista interactiva) y elegir "Ver recordatorios".
6. Escribir `BAJA`: responde con el deshacer y `notifications_enabled = false`. `ALTA` la
   reactiva.
7. Fuera de ventana: esperar 24 h sin escribir (o poner `last_inbound_at` dos días atrás en
   `channel_link`) y forzar un `battery_low` con el simulador: sale por plantilla y su
   estado avanza `sent → delivered → read`.

Qué mirar:

```bash
docker compose exec postgres psql -U pastillero -d pastillero -c \
  "select kind, template_name, delivery_status, external_message_id, error_code, error_subcode, last_error, created_at from notification order by created_at desc limit 20"
```

| Síntoma                                                                              | Qué revisar                                                                                                              |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| El `GET` de verificación falla                                                       | `META_VERIFY_TOKEN` distinto al del panel; la URL tiene que ser exactamente `/webhooks/whatsapp`                         |
| `POST` responde 401                                                                  | `META_APP_SECRET` no es el app secret de **esa** app (panel > App settings > Basic)                                      |
| Llega el webhook pero no responde                                                    | `webhook de otro numero emisor` en el log → `META_PHONE_NUMBER_ID` equivocado; o el job `inbound-process` no corre (§12) |
| `error_code = 131047`                                                                | Fuera de la ventana de 24 h: el texto/botones no salen; los intents con plantilla se reenvían solos por plantilla        |
| `error_code = 131030`                                                                | El destinatario no está en la lista de números permitidos de la app de prueba                                            |
| `error_code = 132001` / `132015`                                                     | La plantilla no existe, no está aprobada o está pausada: `npm run wa:templates -- status`                                |
| `error_code = 130429`                                                                | Rate limit: pg-boss reintenta con backoff                                                                                |
| La persona escribe y el bot manda el menú con "Por hoy ya usamos mucho el asistente" | Tope diario de IA (`AI_LLM_DAILY_CAP` / `AI_AUDIO_DAILY_MINUTES_CAP`); ver `conversation_state.llm_calls_today`          |

### Cambiar un texto de plantilla

Ver `docs/plantillas.md`: Meta no deja editar una plantilla aprobada sin nueva revisión;
se crea una versión nueva y se cambia el nombre en `TEMPLATE_NAMES`.

## 14. Backups y restore

Requiere `age` en el host: **instalarlo en el homelab** (`apt install age`, o el binario de
https://github.com/FiloSottile/age/releases); no viene en la imagen de docker porque el cifrado
corre fuera del contenedor. Una vez:

```bash
age-keygen -o ~/.config/pastillero/backup.key     # imprime la clave pública age1...
```

En el `.env`: `BACKUP_AGE_RECIPIENT=age1...` (pública), `BACKUP_AGE_IDENTITY=/ruta/backup.key`
(privada, con permisos 600 y **una copia fuera del host**), `BACKUP_DIR` (default
`./backups`), `BACKUP_REMOTE` (opcional, destino `scp`, ej. `usuario@nas:/backups/pastillero`)
y `BACKUP_KEEP` (default 14).

```bash
scripts/backup.sh          # pg_dump -Fc -> age -> BACKUP_DIR/pastillero-<fecha>.dump.age (+ scp)
```

El dump nunca toca el disco sin cifrar. Programarlo diario, por ejemplo en cron a las 03:30:
`30 3 * * * cd /ruta/pastillero && scripts/backup.sh >> backups/backup.log 2>&1`.

### Restore (probar una vez por mes)

```bash
scripts/restore.sh backups/pastillero-20260924T033000Z.dump.age
```

Sin más parámetros restaura en una base aparte, `pastillero_restore`, y muestra los conteos
por tabla y la última migración: eso es la verificación. Para restaurar de verdad sobre
producción: `docker compose stop app`, `RESTORE_DB=pastillero scripts/restore.sh <archivo>`
(pide escribir el nombre de la base para confirmar) y `docker compose up -d app`. Si el
backup es de una versión anterior del esquema, la app aplica las migraciones que falten al
arrancar.

## 15. Operación diaria: admin, métricas, alertas, retención

### Admin

Todo bajo `/admin` con `Authorization: Bearer <ADMIN_TOKEN>`; HTML si se abre desde un
navegador y JSON con `Accept: application/json` o `?format=json`. Desde un navegador hace
falta una extensión que agregue el header, o usar `curl`:

```bash
curl -s -H "Authorization: Bearer $ADMIN_TOKEN" https://<host>/admin?format=json | jq
```

| Ruta                                             | Qué hay                                                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `/admin`                                         | Pastilleros: código, último contacto, pilas, versión, alarmas activas, contactos (enmascarados, con consentimiento y BAJA)                    |
| `/admin/devices/PB-XXXXXX`                       | Alarmas, últimas tomas, notificaciones con estado y error (con botón **Reenviar**), últimos eventos con su procesamiento                      |
| `/admin/lookup?phone=<número o últimos dígitos>` | **"No me llegó"**: contactos con ese número, sus notificaciones con estado y `error_code`, ventana de 24 h, últimos mensajes recibidos        |
| `/admin/metrics`                                 | Notificaciones por estado y tasa de `failed` (24 h), eventos por tipo (24 h), contadores del proceso (LLM, STT, webhooks, envíos) y latencias |
| `/admin/provision`                               | Provisionar un pastillero desde el navegador; el secreto se muestra una vez                                                                   |
| `POST /admin/notifications/<id>/resend`          | Crea una notificación nueva con el mismo texto y la encola                                                                                    |

Rate limit: 60 requests por minuto por IP; los teléfonos nunca se muestran completos.

### "No me llegó", paso a paso

1. `/admin/lookup?phone=<últimos 4 a 8 dígitos>`.
2. ¿Hay contacto? Si no: nunca se vinculó, o pidió el borrado (mirar `audit_log`).
3. ¿Tiene consentimiento y no está en BAJA? Sin eso no sale nada (spec §8).
4. Mirar la notificación: `queued` (§10 y §11 de este runbook), `failed` con `error_code`
   (tabla de §13), `expired` (venció el TTL: el "está sonando" vale 10 min), `sent` sin
   `delivered` en WhatsApp (teléfono apagado o sin datos; Meta reintenta 30 días).
5. Si el problema fue transitorio, **Reenviar**. Aparece como fila nueva con su propio estado.

### Alertas y Sentry

`SENTRY_DSN` definido → errores 5xx, jobs que fallan y el reporte de operación van a Sentry.
El job `ops-report` corre a las 09:00 (`DEFAULT_TZ`) y avisa por texto a `OPS_ALERT_CHANNEL`
(`telegram` o `fake`) / `OPS_ALERT_EXTERNAL_ID` (chat id del operador) cuando la tasa de
`failed` de las últimas 24 h supera `ALERT_FAILED_RATE` (default 0.2, con al menos 5
notificaciones) o una plantilla de WhatsApp quedó `PAUSED`, `DISABLED`, `REJECTED` o falta.
Para forzarlo: en `psql`, `select pgboss.send('ops-report', '{}')` con el worker levantado.

### Retención y borrado de un número

`retention` corre a las 04:00 (`DEFAULT_TZ`): eventos > 90 d, ocurrencias terminadas > 180 d,
`inbound_message.raw` > 30 d, nonces > 1 d, pairings viejos > 30 d (spec §10, valores por env).

Cuando alguien pide que se borren sus datos:

```bash
npm run forget:link -- --channel whatsapp --external-id 5491122334455        # muestra qué se borraría
npm run forget:link -- --channel whatsapp --external-id 5491122334455 --yes  # borra
```

Se van el contacto, sus notificaciones, mensajes, estado de conversación y pairings; quedan
el pastillero y sus alarmas, y un rastro en `audit_log` con el número enmascarado y su hash.

### Pastillero que se da de baja o cambia de dueño

```bash
npm run reset:device -- --code PB-XXXXXX        # muestra qué se haría
npm run reset:device -- --code PB-XXXXXX --yes  # hace el reset
```

Desvincula todos los números (con sus notificaciones, mensajes y estado), borra los pairings,
desactiva las alarmas, borra las tomas futuras y sube `alarms_version`: en el próximo sync el
pastillero recibe el set vacío y deja de sonar. Código y secreto quedan (son del hardware),
así que el mismo pastillero se vincula de nuevo con el código de la caja. Queda `device.reset`
en `audit_log`. Si además hay que borrar un número de la base, `forget:link`.

### Un número sin vincular dice que el bot no le contesta

Un número sin vincular tiene un tope de 8 mensajes por hora (ADR 0030). Al pasarlo recibe una
vez "Recibí muchos mensajes seguidos..." y después el bot no contesta hasta que el más viejo
de esos mensajes cumpla una hora. Para destrabarlo ya:

```bash
npm run reset:spam -- --chat-suffix 4455                     # Telegram (por defecto)
npm run reset:spam -- --chat-suffix 5491122334455 --channel whatsapp
```

Busca los chats con contador en la última hora cuyo id termina en esos dígitos (3 o más). Con
exactamente uno, deja de contar sus mensajes (no borra nada) y ya puede mandar el código. Con
cero o con dos o más no toca nada: pasá más dígitos. Solo muestra el id enmascarado.

## 16. Migrar a un VPS

Nada del código depende del homelab. Lo que cambia:

- Sin túnel: un reverse proxy con TLS (Caddy o nginx) delante de `app:3000`, y
  `PUBLIC_BASE_URL` con el dominio nuevo. `trustProxy` ya está activo: el rate limit por IP
  usa `X-Forwarded-For` del proxy.
- Postgres: el mismo `docker compose` sirve; con más de un pastillero real conviene volumen
  en disco propio y `BACKUP_REMOTE` apuntando fuera del VPS.
- Dos réplicas de la app funcionan: el rate limit de dispositivos ya está en Postgres y los
  jobs de pg-boss son singleton; solo una réplica debería tener `WORKER_ENABLED=true`.
- Webhooks: volver a verificar el de WhatsApp (§13) y `npm run telegram:webhook -- set` con
  la URL nueva. Los pastilleros no cambian: apuntan al hostname, que se mueve con el DNS.
- Restaurar el último backup en el VPS con `RESTORE_DB=pastillero scripts/restore.sh` antes
  de apuntar el DNS; el corte es el tiempo del restore.
