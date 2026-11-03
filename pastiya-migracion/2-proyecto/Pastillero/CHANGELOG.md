# Changelog

Generado a partir de los commits (Conventional Commits). Formato: una sección por versión;
dentro, las entradas en el orden en que entraron.

## Sin publicar

### Guardas de la versión final (ADR 0030)

- Número sin vincular: tope de 8 mensajes por hora, contando solo los procesados sin ningún
  link (`inbound_message.counts_unlinked`). El primero que se pasa recibe un aviso corto;
  después, silencio. `npm run reset:spam -- --chat-suffix <dígitos>` destraba un chat.
- Si un comando se rechaza, la persona recibe solo el error, sin el "Listo..." que ya había
  armado el reducer.
- El evento `battery` corre el mismo aviso de pilas bajas que el sync (uno por día entre los
  dos). `BATTERY_LOW_MV` pasa a 3755 por defecto: el 20 % del firmware.
- Test candado de los textos de CONFIRMAR y "menos de una hora"; `updated` y `deleted` suman
  la frase de "menos de una hora".

### Varios pastilleros por chat, códigos fáciles y desvincular (ADR 0029)

- Un chat puede tener varios pastilleros: `channel_link` único por canal, contacto y
  pastillero, y `selected_at` para el que se está hablando. Mandar otro código lo vincula
  (mismo botón) y lo selecciona; "cambiar pastillero" muestra la lista. Con dos o más, las
  respuestas sobre alarmas y los avisos de Telegram llevan el código adelante.
- El código se acepta en minúscula, con espacios, puntos, sin guion o sin `PB`. Deep link
  de Telegram (`/start PBXXXXXX`) y `npm run link:device` para armarlo.
- "desvincular" con confirmación Sí/No: borra solo el link de ese chat, avisa a la otra
  persona y no toca las alarmas.

### Verificación de la IA real (ADR 0024)

- Gemini pide salida estructurada: `responseJsonSchema` con el contrato de §9, armado con
  las mismas listas que zod. Usa `thinkingLevel: minimal` y registra los tokens de
  razonamiento y de caché.
- Errores tipados de los proveedores de IA (`AiProviderError`): status, cuánto esperar y
  cuota diaria agotada, con la clave redactada de cualquier texto de error.
- `FFMPEG_CMD`: comando de ffmpeg con prefijo opcional, por ejemplo el de la imagen por
  docker en una PC sin ffmpeg.
- Scripts de verificación contra los proveedores reales:
  - `ai:smoke`.
  - `eval:ai`, que ahora hace pausas, reintenta los 429, sigue con `--resume` y muestra el
    JSON exacto de cada fallo.
  - `eval:stt`, que calcula el WER y juzga el JSON de cada transcripción.
  - `e2e:real`, el recorrido de §15 con IA real, canal fake y el simulador en otro proceso,
    más la verificación de los dos topes y el costo por llamada.
- Audios sintéticos de prueba en `eval/audio/`. Las grabaciones reales van en
  `eval/audio/real/`, fuera de git.
- Test de integración del tope diario de audio.
- Checklist de Telegram en `docs/estado.md`.

### Ajustes tras la verificación real (ADR 0025)

- `LLM_TIMEOUT_MS` configurable: default 8000, entre 1000 y 30000.
- Telegram muestra "escribiendo…" y lo renueva cada 4 s mientras se transcribe o interpreta.
- Las etiquetas de pastilla se guardan en minúscula y se comparan sin mayúsculas, acentos ni
  artículo: "La Amarilla" es la misma pastilla que "amarilla".
- Prompt v2: con Gemini 3.5 Flash-Lite, 100 % en los 71 casos del eval (antes, 93 % en
  intención).

### Simulador web (ADR 0026)

- `npm run sim:web`, en 127.0.0.1:4100 y solo para desarrollo: pastillero de 7 días por día
  y noche con LED, buzzer con sonido, botón corto y de 5 s, y OLED opcional.
- Controles de prueba: Wi-Fi, pilas, sync, alarma de prueba, corte de energía y modo
  configuración.
- Paneles: alarmas, cola de eventos, requests y lo que les llegó a los contactos.
- El núcleo del simulador pasó a `scripts/lib/sim/` y lo comparten el CLI y la web.
- Arreglo (ADR 0027): el alias provisorio se libera cuando el pastillero adopta el id real.
  Antes, un provisorio reusado pisaba una alarma existente.

### Simulador web para varios testers (ADR 0028)

- "Nuevo pastillero" crea de 1 a 10 de una vez, cada uno con un apodo que queda solo en la
  PC, y muestra la lista `apodo: código` para copiar.
- Pestaña **Todos**: una tarjeta por pastillero con quién está vinculado, quién espera el
  botón (con la cuenta de los 10 minutos) y si suena, más el botón y "abrir".
- "Vincular solo": aprieta el botón cuando un tester manda el código, nunca mientras suena.
- El admin muestra la vinculación pendiente de cada pastillero (lista y detalle, HTML y
  JSON, con el contacto enmascarado).

## v0.1.0 — 2026-09-22

Primera versión completa del backend: las cinco etapas de la spec (§15) implementadas y
probadas con canal, LLM y STT `fake`; WhatsApp y Telegram reales quedan para las pruebas
de campo (ver `docs/estado.md`).

### Etapa 0 — Base

- `0cfc7b5` chore(repo): scaffold de la etapa 0 (base). Fastify con `/health` y `/ready`,
  config tipada con zod (`fake` levanta sin credenciales), esquema Prisma completo con
  índices parciales y `CHECK` en la migración, docker compose (app + postgres + cloudflared
  opcional), CI. ADR 0001–0015.
- `fea1f63` feat(schema): dedupe de `inbound_message` por (canal, chat, mensaje). ADR 0015.

### Etapa 1 — Dispositivos

- `9b1780e` feat(devices): dominio de alarmas (bitmask, período, "cada X h", etiqueta corta,
  solapamiento, LWW, `local_id` monotónico), API de dispositivos con HMAC (§7, vectores
  publicados), `sync` por versión, `events` idempotentes con `rejected`, bus de dominio,
  `provision-device` y el simulador `device-sim`. ADR 0016, 0017.

### Etapa 2 — Tomas y notificaciones

- `5e1c50e` feat(occurrences): procesamiento at-least-once (`processed_at`, sweeper, outbox
  y job en la misma transacción), máquina de estados de la toma (§6), matching ±20 min,
  planner a 25 h, routing y outbox con `dedupe_key`, sender con backoff, jobs de pg-boss
  (§10), `ChannelAdapter` con `fake` y Telegram, `link-contact` y `telegram-webhook`.
  ADR 0018, 0019.
- `d701a18` docs(runbook): base de test separada (`TEST_DATABASE_URL`).

### Etapa 3 — Conversación e IA

- `910c64e` feat(conversation): reducer puro por link con slot filling (§9), confirmación
  por botón, flujo guiado, pairing por código + botón, consentimiento por outbox,
  BAJA/STOP/ALTA; `LlmClient` (fake, Gemini, OpenAI) y `SttClient` (fake, Groq, OpenAI)
  con ffmpeg; eval con umbrales (71 casos); alias de id provisorio (ADR 0020). ADR 0021.
- `05f2f63` feat(conversation): baja inmediata con deshacer (ALTA), `CANCELAR` ya no da de
  baja, intent `optout_notice` al cuidador, re-ask idempotente.

### Etapa 4 — WhatsApp Cloud API

- `7d74d69` feat(whatsapp): adapter sobre la Graph API (versión pinneada), texto/botones/
  listas/plantillas `es_AR` con TTL y quick replies, webhook firmado sobre el body crudo,
  estados de entrega solo hacia adelante con `error_code`/`subcode`/`fbtrace_id`, BSUID,
  ventana de 24 h con caída a plantilla, topes de costo por link y día, scripts
  `wa:templates` / `wa:webhook` / `wa:send-test`, `docs/plantillas.md`. ADR 0022.
- `a67e8ce` feat(whatsapp): leído y "escribiendo…" mientras se transcribe o interpreta.

### Etapa 5 — Operación

- `a3506d3` feat(ops): panel `/admin` (lista, detalle, "no me llegó", reenvío, provisioning,
  métricas), job `retention`, `forget:link` con auditoría, `backup.sh` / `restore.sh` con
  `age`, métricas en memoria, Sentry, job `ops-report` con alerta al contacto de operación,
  rate limit por IP y por Postgres, cabeceras de seguridad, `rotate:kek`. ADR 0023.
- feat(ops): `reset:device` para un pastillero que se da de baja o cambia de dueño; nota
  sobre `age` en el homelab; `docs/estado.md` y este changelog.
