# Estado del backend — v0.1.0 (2026-09-22, actualizado 2026-09-23)

Una página para la demo: qué existe, cómo se corre, qué queda del lado de la operación.
Detalle en [`spec.md`](spec.md) (la fuente de verdad), [`runbook.md`](runbook.md) y los ADRs.

## Qué existe

| Pieza                                                                                                                                                         | Estado                                                                                                                                                                                               | Dónde                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| API de dispositivos (§7): HMAC con nonce y ventana de 300 s, `sync` por versión, `events` idempotentes, rate limit en Postgres                                | Listo, probado con el simulador contra docker                                                                                                                                                        | `src/modules/devices`, `scripts/device-sim.ts`        |
| Alarmas (§5): bitmask, período, "cada X h", solapamiento, cambios locales con último-gana, ids provisorios sin Wi-Fi                                          | Listo, dominio puro con tests al 100 % de las reglas                                                                                                                                                 | `src/modules/alarms`                                  |
| Ciclo de la toma (§6) y jobs (§10): planner, sonando → confirmada / no tomada / tarde, pastillero sin noticias / caído / de vuelta, pilas                     | Listo; at-least-once, nada se duplica en reintentos                                                                                                                                                  | `src/modules/occurrences`, `src/modules/watchdog`     |
| Notificaciones (§8): routing en un solo lugar, outbox con dedupe, reintentos, estados de entrega                                                              | Listo                                                                                                                                                                                                | `src/modules/notifications`                           |
| Canales: Telegram (desarrollo) y WhatsApp Cloud API (producción) detrás del mismo adapter; `fake` para tests                                                  | Código listo; **pruebas reales pendientes** (abajo)                                                                                                                                                  | `src/modules/channels`                                |
| Bot (§9): vinculación por código + botón, consentimiento versionado, crear/cambiar/borrar por texto o audio, confirmación por botón, flujo guiado, BAJA/ALTA  | Listo; 71 casos de eval por encima de los umbrales con el LLM `fake`                                                                                                                                 | `src/modules/conversation`, `src/modules/ai`, `eval/` |
| IA: Gemini u OpenAI para interpretar, Groq u OpenAI para transcribir; topes por persona y día                                                                 | Verificada contra Gemini y Groq el 2026-09-23: `eval:ai` 100 % en los 71 casos (prompt v2), `eval:stt` 9/9, `e2e:real` 11/11 con los topes; plan gratuito solo para datos de prueba (ADR 0024, 0025) | `src/modules/ai`, `scripts/`, `eval/`                 |
| Admin (§13): pastilleros, detalle, "no me llegó", reenviar, provisionar, métricas                                                                             | Listo, con `ADMIN_TOKEN`                                                                                                                                                                             | `/admin`                                              |
| Operación (§11–§12): backups cifrados con restore verificable, retención, olvido de un número, reset de pastillero, rotación de la KEK, Sentry, alerta diaria | Listo; backup y restore probados de punta a punta                                                                                                                                                    | `scripts/`, `docs/runbook.md`                         |

Reglas duras que se cumplen y están cubiertas por tests: ninguna alarma se escribe sin un
botón de confirmación; el LLM solo interpreta; eventos y notificaciones idempotentes; el
servidor nunca "ordena sonar"; sin consentimiento no sale nada; BAJA/STOP se respeta siempre.

Números: 280 tests unitarios, 101 de integración contra Postgres, `npm run check` y CI en
verde, imagen docker construida.

## Cómo se corre

```bash
cp .env.example .env            # POSTGRES_PASSWORD, DEVICE_SECRET_KEK (openssl rand -base64 32), ADMIN_TOKEN
docker compose up -d            # app + postgres; migra al arrancar
curl -s localhost:3000/ready
npm run provision:device        # código + secreto del pastillero (una sola vez)
npm run sim:device -- --code PB-XXXXXX --secret <hex> --time-scale 60
```

Con `CHANNEL=fake`, `LLM_PROVIDER=fake` y `STT_PROVIDER=fake` todo funciona sin ninguna
credencial. Para la demo con canal real: Telegram (`TELEGRAM_BOT_TOKEN`, runbook §10) o
WhatsApp con número de prueba de Meta (`META_*`, runbook §13). Panel: `/admin` con
`Authorization: Bearer <ADMIN_TOKEN>` (runbook §15).

## Qué queda del lado de la operación

Todo esto es verificación de campo; no hay features pendientes en el código.

1. **Telegram real**: cargar `TELEGRAM_BOT_TOKEN` y correr el recorrido del runbook §12
   (criterio §15 de la etapa 3).
2. **WhatsApp con número de prueba**: renombrar en el `.env` las variables viejas a
   `META_PHONE_NUMBER_ID`, `META_WABA_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET`,
   `META_VERIFY_TOKEN`, `META_GRAPH_VERSION`; `wa:webhook subscribe`, `wa:templates create`
   y esperar `APPROVED`, `wa:send-test`, y el recorrido del runbook §13 (criterio §15 de la
   etapa 4). Dos cosas a confirmar ahí: el largo máximo de un parámetro de plantilla (hoy 128) y la forma de las respuestas rápidas (ADR 0022).
3. **Proveedores de IA reales**: verificados, con los números en el runbook §12. Antes de
   tener usuarios reales:
   - pasar el proyecto de Gemini al plan pago, porque el gratuito usa lo que se manda
     (ADR 0024);
   - volver a medir la latencia para fijar `LLM_TIMEOUT_MS`.
4. **Homelab**: runbook §5 (túnel Cloudflare, `PUBLIC_BASE_URL`), instalar `age`,
   `age-keygen` con la clave privada guardada fuera del host, cron del backup (§14),
   `OPS_ALERT_*` con el chat de Telegram del operador (§15).
5. **Firmware**: es otro repo. El contrato dispositivo ↔ servidor es §7 + ADR 0016/0017/0020
   y los vectores de [`hmac-test-vectors.md`](hmac-test-vectors.md); el simulador es la
   referencia ejecutable.

Lo que salga de esas pruebas entra como hallazgos, de a uno.

## Checklist: Telegram real

Antes de empezar, `npm run ai:smoke` tiene que terminar en `ai:smoke OK`. Opcionalmente,
`npm run e2e:real` en `e2e:real OK: 11/11 pasos`.

**Variables** en el `.env`:

| Variable                                        | Valor                                                                                                                                  |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `CHANNEL`                                       | `telegram`                                                                                                                             |
| `TELEGRAM_BOT_TOKEN`                            | El que da @BotFather con `/newbot`                                                                                                     |
| `TELEGRAM_POLLING`                              | `true` para probar desde la PC, sin túnel. Con túnel: `PUBLIC_BASE_URL`, `TELEGRAM_WEBHOOK_SECRET` y `npm run telegram:webhook -- set` |
| `LLM_PROVIDER` · `LLM_MODEL` · `GEMINI_API_KEY` | `gemini` · `gemini-3.5-flash-lite` · tu clave                                                                                          |
| `STT_PROVIDER` · `STT_MODEL` · `GROQ_API_KEY`   | `groq` · `whisper-large-v3-turbo` · tu clave                                                                                           |
| `LLM_TIMEOUT_MS`                                | `20000` mientras se prueba en el plan gratuito de Gemini (ADR 0025)                                                                    |
| `ADMIN_TOKEN`                                   | El que ya está: lo usa el simulador web                                                                                                |
| `FFMPEG_CMD`                                    | Solo con `npm run dev` en una PC sin ffmpeg: `docker run --rm -i --entrypoint ffmpeg pastillero-app`                                   |

**Pasos** y qué tenés que ver en cada uno:

| #   | Hacés                                                                        | Tenés que ver                                                                                                                              |
| --- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `docker compose up -d --build` (o `docker compose stop app` y `npm run dev`) | En el log: `Telegram en modo polling (solo desarrollo)`. Además, `curl -s localhost:3000/ready` responde 200                               |
| 2   | `npm run sim:web` y abrís http://127.0.0.1:4100; tocás **Nuevo pastillero**  | El pastillero `PB-XXXXXX` encendido, con "Wi-Fi conectado" y la versión v0                                                                 |
| 3   | Le escribís "hola" al bot                                                    | "¡Hola! Soy el asistente del pastillero… escribime el código…"                                                                             |
| 4   | Le mandás el código                                                          | "Perfecto, PB-XXXXXX. Ahora apretá CONFIRMAR en el pastillero…". Tenés 10 minutos                                                          |
| 5   | Clic en el botón grande del simulador                                        | El aviso de datos con los botones **Acepto** / **No acepto**. En "lo que le llegó a los contactos" aparece el titular                      |
| 6   | Tocás **Acepto**                                                             | "¡Gracias! Ya estamos…"                                                                                                                    |
| 7   | Mandás un audio: "la blanca es cada 12 horas"                                | "escribiendo…", y después "Cada 12 horas, perfecto. ¿A qué hora es la primera toma del día?"                                               |
| 8   | Escribís "a las 8 de la mañana"                                              | "Queda así: blanca, todos los días, a las 08:00 y 20:00", con **Sí** / **Corregir** / **Cancelar**                                         |
| 9   | Tocás **Sí** y **Sincronizar ahora**                                         | "Listo, guardé los 2 recordatorios…". En el simulador, 08:00 en las casillas de día y 20:00 en las de noche, con la versión v1             |
| 10  | **Alarma de prueba en 2 min**                                                | "Cambiaron los recordatorios desde el pastillero…". A la hora, el LED y el buzzer se prenden y llega "Está sonando el pastillero: prueba…" |
| 11  | Clic en el botón grande, o esperar 3 min                                     | Con el clic: "Listo: tomó prueba de las …". Si esperás: "Ojo: no confirmó…" y, al apretar después, "Al final la tomó…"                     |

Si algo no llega: runbook §12, "Qué mirar cuando el bot no responde", y `/admin/lookup`.

## Índice de ADRs

| ADR                                                     | Decisión                                                                                                |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [0001](decisions/0001-frecuencia-de-alarmas.md)         | Frecuencia de alarmas: `weekly` y `every_other_day`                                                     |
| [0002](decisions/0002-device-id-en-notification.md)     | `notification.device_id` explícito                                                                      |
| [0003](decisions/0003-links-por-pastillero.md)          | Un link por rol, límite en el dominio                                                                   |
| [0004](decisions/0004-unicidad-de-alarmas.md)           | Unicidad de alarmas: la unidad es la toma, no la pastilla                                               |
| [0005](decisions/0005-tipo-de-evento-como-texto.md)     | `device_event.type` es texto, no enum                                                                   |
| [0006](decisions/0006-superficie-de-variables.md)       | Variables de entorno en tres bloques                                                                    |
| [0007](decisions/0007-proveedor-fake.md)                | Proveedor `fake` para canal, LLM y STT                                                                  |
| [0008](decisions/0008-health-y-ready.md)                | `/health` es liveness, `/ready` chequea dependencias                                                    |
| [0009](decisions/0009-confirmed-late-sin-columna.md)    | `confirmed_late` es un estado, no una columna `late`                                                    |
| [0010](decisions/0010-un-pairing-abierto.md)            | Un solo pairing abierto por pastillero y por contacto                                                   |
| [0011](decisions/0011-local-id-monotonico.md)           | `local_id` no se reutiliza nunca                                                                        |
| [0012](decisions/0012-etiqueta-de-pastilla.md)          | La etiqueta corta del firmware se deriva, no se guarda                                                  |
| [0013](decisions/0013-pendientes-anotados.md)           | Pendientes conocidos de la spec (todos resueltos en etapas posteriores)                                 |
| [0014](decisions/0014-restricciones-fuera-de-prisma.md) | Restricciones de Postgres fuera del alcance de Prisma                                                   |
| [0015](decisions/0015-id-de-mensaje-entrante.md)        | Dedupe de mensajes entrantes por (canal, chat, mensaje)                                                 |
| [0016](decisions/0016-semantica-de-local-change.md)     | Semántica de `local_change` y del set compacto                                                          |
| [0017](decisions/0017-detalles-de-hmac.md)              | Detalles de HMAC y rate limit que §7 no fija                                                            |
| [0018](decisions/0018-procesamiento-at-least-once.md)   | Procesamiento at-least-once de eventos y outbox transaccional                                           |
| [0019](decisions/0019-outbox-dedupe-y-planner.md)       | Detalles del outbox, del dedupe y del planner                                                           |
| [0020](decisions/0020-ids-provisorios.md)               | Alias del id provisorio de una alarma creada sin Wi-Fi                                                  |
| [0021](decisions/0021-conversacion.md)                  | Conversación como reducer puro, entrada at-least-once, detalles de §9                                   |
| [0022](decisions/0022-whatsapp-cloud-api.md)            | WhatsApp Cloud API: adapter, webhook, ventana de 24 h, estados, topes de costo                          |
| [0023](decisions/0023-operacion.md)                     | Operación: admin, retención y olvido, backups, observabilidad, hardening                                |
| [0024](decisions/0024-verificacion-ia-real.md)          | Verificación de la IA real: salida estructurada, razonamiento mínimo, arnés de eval y e2e, `FFMPEG_CMD` |
| [0025](decisions/0025-ajustes-tras-la-verificacion.md)  | `LLM_TIMEOUT_MS`, "escribiendo…" en Telegram, etiquetas en minúscula, prompt v2                         |
| [0026](decisions/0026-simulador-web.md)                 | Simulador web del pastillero (`sim:web`): solo desarrollo, 127.0.0.1, núcleo compartido con el CLI      |
| [0027](decisions/0027-vida-del-alias-provisorio.md)     | El alias provisorio se libera cuando el pastillero adopta el id real                                    |
| [0028](decisions/0028-simulador-para-varios-testers.md) | Simulador web para varios testers: alta en lote, vista "Todos", "vincular solo", vinculación pendiente  |
