# Informe: cómo depende el bot de Telegram del pastillero físico

En esta página

1.  [Resumen](06-bot-telegram.md)
2.  [1. Recorrido paso a paso](06-bot-telegram.md)
3.  [2. Notificaciones: qué sale y qué lo dispara](06-bot-telegram.md)
4.  [3. Qué espera el backend de la periodicidad del pastillero](06-bot-telegram.md)
5.  [4. IA: configuración y qué pasa si falla](06-bot-telegram.md)
6.  [5. Comandos y funcionalidades del bot](06-bot-telegram.md)
7.  [6. Riesgos al pasar del simulador al pastillero real](06-bot-telegram.md)

Las rutas sin prefijo son relativas a `C:\Users\Botmaker\Claude\Projects\Pastillero\Pastillero\`. Las del firmware llevan el prefijo `PastilleroFirmware/`. Marco con **(inferencia)** lo que no vi escrito en el código.

## Resumen

- **El pairing se cierra con un único evento: `button_press`.** Llega por `POST /api/v1/devices/events` y se compara contra la hora del servidor al procesarlo, no contra el `ts` del dispositivo (`src/modules/devices/events.ts:102-106`). La ventana es de 10 minutos fijos (`src/modules/conversation/commands.ts:54`).
  - En el armado real ningún botón va a RST, así que un botón no despierta al pastillero dormido **(inferencia del manual: solo D0 va a RST)**. Es el riesgo número uno del pairing.
- **Los cambios hechos desde el bot solo llegan cuando el pastillero pregunta.** El servidor no tiene forma de empujarlos.
  - Las tomas se replanifican en el servidor en el mismo instante en que se confirma (`src/modules/conversation/commands.ts:419`).
  - Si una alarma nueva cae antes del próximo sync, el pastillero no suena y a los 10 minutos sale un `device_unreachable` falso.
  - El bot le dice a la persona "lo va a tener en unos minutos" (`src/texts/es-AR.ts:269-271`).
- **El servidor solo da por vivo al pastillero cuando hace `sync`.** Mandar eventos no actualiza `last_seen_at` (`src/modules/devices/sync.ts:44`; no hay otra escritura de `lastSeenAt`).
  - "Caído" se declara a los 180 min sin sync (3 × 60); el chequeo corre cada 15 min.
  - Si el firmware sincroniza menos seguido, aparece un problema de diseño: llegan mensajes "volvió a conectarse" repetidos, aunque el aviso de caída se haya deduplicado (detalle en §3).
- **`battery_low` sale solo del `batt_mv` del sync.** El evento `battery` guarda el valor y nada más (`src/modules/devices/events.ts:108-110`).
- **El bot nunca muestra datos que vengan del pastillero** (pilas, firmware, versión). Tampoco se guarda la `v` que el pastillero reporta: no hay forma de saber si ya tiene el set vigente.
- **Telegram real todavía no se probó** (`docs/estado.md:14`). Hay detalles concretos de Telegram en §6.

------------------------------------------------------------------------

## 1. Recorrido paso a paso

### 1.1 Crear el bot y configurar el backend

1.  **Crear el bot.** Con @BotFather y `/newbot` sale el token (`docs/estado.md:77`, `docs/runbook.md:322`).
2.  **Variables de entorno.** Solo nombres; los valores van en el `.env`.
    - `CHANNEL=telegram` (default) y `TELEGRAM_BOT_TOKEN`. El token es obligatorio si `CHANNEL=telegram` (`src/config.ts:84-88`, `146-147`).
    - Sin token no se registra el adapter de Telegram (`src/modules/channels/registry.ts:29-34`), y el webhook responde 200 sin hacer nada (`src/modules/channels/inbound.ts:79-82`).
3.  **Cómo entran los mensajes: dos modos.**
    - **Webhook.** Necesita:

      - `PUBLIC_BASE_URL` y `TELEGRAM_WEBHOOK_SECRET`;
      - registrarlo con `npm run telegram:webhook -- set`, que da de alta `PUBLIC_BASE_URL/webhooks/telegram` con `allowed_updates: message, callback_query` (`scripts/telegram-webhook.ts:35-44`, `src/modules/channels/telegram/adapter.ts:217-223`).

      El header `X-Telegram-Bot-Api-Secret-Token` se valida si hay secreto (`src/modules/channels/inbound.ts:70-77`).

    - **Polling.** `TELEGRAM_POLLING=true` usa `getUpdates` cada 25 s (`src/modules/channels/inbound.ts:97-121`). Antes hay que borrar el webhook.

    - **Con `NODE_ENV=production` el polling se rechaza** (`src/config.ts:194-196`). En AWS en producción hace falta webhook, y Telegram solo acepta URLs HTTPS **(inferencia: es regla de la Bot API, no está en el repo)**.
4.  **Otras variables relevantes.** `WORKER_ENABLED=true` (default): sin worker no se procesan mensajes ni se envían notificaciones (`docs/runbook.md:525`). `ADMIN_TOKEN` es obligatorio en producción (`src/config.ts:187`).
5.  **Provisionar el pastillero.** `npm run provision:device` o `/admin/provision` generan un `device_code` con formato `PB-XXXXXX` (sin O/0/I/1) y un secreto de 32 bytes. El secreto se muestra una sola vez (`docs/spec.md:165`, `src/texts/es-AR.ts:180-182`). Ese código y ese secreto van al firmware.

### 1.2 El usuario escribe al bot (número sin vincular)

- **Qué pasa con el mensaje.**
  - El webhook guarda el mensaje deduplicado por (canal, chat, mensaje) y encola `inbound-process` en la misma transacción (`src/modules/conversation/service.ts:81-118`).
  - El worker lo procesa (`src/modules/conversation/service.ts:124-282`).
- **Tope para números sin vincular.** Con más de 5 mensajes por hora el mensaje se descarta en silencio, con `process_error = rate_limited` (`src/modules/conversation/service.ts:77`, `152-163`).
- **Respuesta.** Un saludo o un "?" reciben `askCode` (`src/modules/conversation/reducer.ts:305-309`, `src/texts/es-AR.ts:191-192`). El LLM no se llama (`src/modules/conversation/reducer.ts:93`).
- **Problema con `/start`.** Lo primero que manda Telegram al tocar "Iniciar" es `/start`.
  - `normalizePhrase` lo convierte en `start` (`src/modules/ai/llm/fake.ts:15-23`), que no está en `REASK_WORDS` (`src/modules/conversation/reducer.ts:53-65`).
  - Se intenta leer como código y la primera respuesta es "Ese código no tiene la forma correcta" (`src/modules/conversation/reducer.ts:311-315`).
  - No hay ningún manejo de `/start` en `src/`.

### 1.3 Vinculación con el código PB-XXXXXX

- **El código se normaliza** a mayúsculas, sin espacios ni guiones, con el prefijo puesto (`src/shared/ids.ts:41-42`). Después se emite `start_pairing` (`src/modules/conversation/reducer.ts:317-322`).

- **`startPairing` resuelve los casos** (`src/modules/conversation/commands.ts:97-165`):

  | Caso                                    | Respuesta                                                                            |
  |-----------------------------------------|--------------------------------------------------------------------------------------|
  | Código con formato inválido             | `codeInvalid`                                                                        |
  | Código desconocido                      | `codeUnknown`                                                                        |
  | Ya hay 2 links (`MAX_LINKS_PER_DEVICE`) | `deviceFull` (`:113-116`)                                                            |
  | No hay titular                          | El que escribe será titular (`:121`)                                                 |
  | Hay titular y no hay cuidador           | Pregunta el rol con botones `role:primary:PB-…` / `role:caregiver:PB-…` (`:123-137`) |

- **Un solo pairing abierto por pastillero** (ADR 0010).

  - Al crear uno nuevo se vencen los viejos y se bloquea el vigente (`:147-148`).
  - Si el vigente es de otro contacto, la respuesta es `deviceFull` (`:149-151`). Ese texto dice "ya tiene dos personas vinculadas", que es falso. ADR 0010 (`docs/decisions/0010-un-pairing-abierto.md:19-21`) dice que se avise "vinculación en curso".
  - Si el mismo contacto reenvía el código, no se crea otro pairing ni se extiende el vencimiento (`:152-160`), pero el texto vuelve a decir "Tenés 10 minutos" (`src/texts/es-AR.ts:203-204`).

- **Vencimiento.** `expires_at = now + PAIRING_TTL_MIN` (10, constante, no es variable de entorno) (`src/modules/conversation/commands.ts:54`, `:158`).

- **Mientras espera el botón.** El estado del número sin vincular se deduce de si tiene un pairing vigente (`src/modules/conversation/service.ts:325-332`). Un "hola" repite `askButtonAgain`; cualquier otro texto recibe `unlinkedHint`, que vuelve a pedir el código (`src/modules/conversation/reducer.ts:313-315`).

### 1.4 Confirmación con el botón del pastillero

- **El evento que cierra el pairing.** Un `button_press` en `POST /api/v1/devices/events`, firmado con HMAC por el dispositivo de ese código.
  - El payload no lleva nada propio: `z.object({})` (`src/modules/devices/schemas.ts:77`).
  - **El `sync` con `reason=button` no vincula.** Solo el evento lo hace.
- **Qué hace el servidor al recibirlo.**
  - Lo procesa en línea, en la transacción del evento (`src/modules/devices/events.ts:208-244`, `:277-357`).
  - El handler llama a `confirmOnButton(ctx.tx, ctx.device, ctx.now)` (`src/modules/devices/events.ts:102-106`).
  - `confirmPairingOnButton` (`src/modules/conversation/service.ts:493-543`):
    - vence los pairings caducos y bloquea el pendiente con `expires_at > now` (`src/modules/conversation/repository.ts:308-334`, en particular `:320`);
    - crea el `channel_link` y confirma el pairing;
    - deja el estado en `awaiting_consent` y audita;
    - encola el pedido de consentimiento por el outbox con `enqueueDirect`, con dedupe `consent:<device>:<link>:<versión>` y TTL de 12 h (`:526-537`).
- **Ventana.** El botón tiene que **procesarse en el servidor** dentro de los 10 minutos desde que se escribió el código.
  - Se usa `ctx.now` (hora del servidor), no `deviceTs`, y el `ts` del evento no se valida.
  - Si el primer intento falla, el sweeper lo reprocesa a los ≥ 60 s con su propio `now` (`src/modules/devices/events.ts:390-430`).
  - El servidor no verifica si en ese momento estaba sonando una alarma: cualquier `button_press` cierra el pairing pendiente.
- **Si el pastillero está dormido.**
  - En el armado real, el deep sleep solo termina por D0→RST (manual, "El puente D0–RST"). Los botones van entre el pin y masa.
  - Un botón apretado durante el sueño no despierta al chip ni se registra **(inferencia)**. La persona aprieta y no pasa nada.
  - Si el firmware encola el `button_press` y lo manda en el próximo despertar (hasta 60 min después), el pairing ya venció y `confirmPairingOnButton` devuelve `false`, con un simple `debug` en el log (`src/modules/devices/events.ts:105`).
  - La persona no recibe ningún aviso: `texts.bot.pairingExpired` existe (`src/texts/es-AR.ts:205-206`) pero no se usa en ningún lado.
  - Un `button_press` viejo y encolado puede cerrar un pairing **posterior** que esté pendiente en ese momento, porque se ignora el `ts`.
  - Si después escribe "ya apreté", recibe `codeInvalid`: con el pairing vencido el estado vuelve a `awaiting_code` (`src/modules/conversation/reducer.ts:313-315`).
- **Plan B sin botón.** `npm run link:contact -- --code … --channel telegram --external-id <chat id> --role primary`.
  - Sin `--no-optin`, deja el consentimiento puesto con `optin_text_version = manual-etapa2` (`scripts/link-contact.ts:91-104`).
  - Con `--no-optin`, el bot pide el consentimiento en el primer mensaje.
  - El runbook §10 todavía dice "Hasta la etapa 3 no hay pairing" (`docs/runbook.md:309`): está desactualizado.
- **Para depurar.** El admin muestra la vinculación pendiente (`src/texts/es-AR.ts:152-153`).

### 1.5 Consentimiento

- **Envío.** El consentimiento sale por el outbox. En Telegram, `sendButtons` con `consent:yes` / `consent:no` (`src/modules/notifications/sender.ts:120-144`, `src/modules/conversation/types.ts:159-160`).
- **Respuesta.**
  - "Acepto" (botón, o el texto `acepto` / `si acepto` / `ok acepto`) emite `accept_consent`: se guarda `optin_at` y `CONSENT_TEXT_VERSION = '2026-09-v1'`, y se manda la bienvenida (`src/modules/conversation/reducer.ts:325-339`, `src/modules/conversation/commands.ts:167-184`, `src/texts/es-AR.ts:20`).
  - "No acepto" deja `optin_at = null`. El link sigue existiendo y cualquier mensaje vuelve a pedir el consentimiento.
- **Sin `optin_at`:** no se llama al LLM (`src/modules/conversation/reducer.ts:94`), no sale ninguna notificación (`src/modules/notifications/routing.ts:53-55`) y no se pueden crear alarmas (`src/modules/conversation/reducer.ts:129`).

### 1.6 Alta de recordatorios por texto o audio

1.  **Leído y "escribiendo…".** `acknowledge` y `startTyping`, que renueva `sendChatAction` cada 4 s y se corta en un `finally` (`src/modules/conversation/service.ts:181-195`, `src/modules/channels/telegram/adapter.ts:200-215`).
2.  **Audio.** Se descarga con `getFile` y se pasa por ffmpeg a WAV 16 kHz mono (`-t 120`). Si dura más de 120 s, o supera el tope diario, no se transcribe. Si no, va a Groq; ante cualquier falla, `audioFailed` (`src/modules/conversation/service.ts:370-388`).
3.  **LLM.** Solo si `needsInterpretation` (`src/modules/conversation/reducer.ts:87-114`). Las palabras clave, los botones y las listas no lo llaman.
4.  **Reducer de slot filling** (`src/modules/conversation/reducer.ts:401-453` y `601-659`; `src/modules/conversation/slots.ts:66-149`):
    - Pregunta una cosa por vez, en el orden hora → días → pastilla.
    - "A las 8" sin aclarar abre los botones "8 de la mañana" / "8 de la noche".
    - Expresiones como "a la noche" llevan a `askTimeRelative`.
    - Intervalos fuera de {6, 8, 12, 24} se descartan y se piden las horas una por una (`:604-609`).
    - "Día por medio" no está soportado y se piden días fijos (`:612-617`).
    - Si la toma se superpone con otra, ofrece sumar la pastilla al mismo aviso (`:644-656`).
5.  **Confirmación.** Botones Sí / Corregir / Cancelar (`src/modules/conversation/reducer.ts:670-682`).
    - **Nada se escribe hasta el Sí** (`commit`, `:747-778`). El e2e lo verifica: `alarms` vacío y versión 0 en `confirming` (`tests/integration/conversation-e2e.test.ts:276-280`).
    - Un texto libre en `confirming` cuenta como corrección (`src/modules/conversation/reducer.ts:731-743`).
    - "Corregir" pregunta qué cambiar: hora, días o pastilla (`:780-819`).
6.  **Escritura.** Va en una transacción (`src/modules/conversation/commands.ts:229-277`, `388-430`):
    - valida, asigna `local_id` monotónicos y `group_id` si es "cada X h";
    - `bumpAlarmsVersion` (`:404`), auditoría y `replanDevice` (`:419`), que borra las tomas futuras en `scheduled` y crea las de las próximas 25 h con su watchdog (`src/modules/occurrences/service.ts:294-307`, `240-274`);
    - publica `alarms.changed`, que **no tiene ningún suscriptor** (`grep subscribe` solo aparece en `src/shared/events.ts`).
7.  **Del lado del usuario.** Responde `saved` / `savedMany` ("en unos minutos"). Un cambio hecho por el bot no se avisa al otro contacto: solo `local_change` notifica a todos.

### 1.7 Cómo llega el cambio al pastillero

- **Mecanismo.** `POST /api/v1/devices/sync` con `{v, batt_mv?, fw?, reason}`.
  - Si `v` difiere de la del servidor, la respuesta trae el set completo compacto (`src/modules/devices/sync.ts:40`, `:82`).
  - Siempre trae `next_sync_s = SYNC_INTERVAL_MIN × 60` (3600 s por default) (`src/modules/devices/sync.ts:98`, `src/config.ts:126`).
- **Atajo.** La respuesta de `/events` trae `v` (`src/modules/devices/events.ts:246-253`). La spec del firmware pide hacer `sync` en el mismo despertar si difiere de la local (`PastilleroFirmware/docs/spec.md:159`). El simulador lo hace (`scripts/lib/sim/device.ts:843-846`). Así, cualquier alarma o confirmación acelera la propagación.
- **Peor caso con sync cada 60 min.**
  - Lo que falte para el próximo despertar: hasta `next_sync_s` (60 min), más el tiempo despierto (hasta 15 s según `PastilleroFirmware/docs/spec.md:72`).
  - Cada despertar sin Wi-Fi suma otros 60 min.
  - Si el firmware ignora `next_sync_s` y duerme hasta el máximo del deep sleep (~3,5 h, `PastilleroFirmware/docs/spec.md:114`), ese pasa a ser el peor caso.
- **Consecuencia.** Si la alarma creada cae antes del próximo sync:
  - el pastillero no suena;
  - a `scheduled_for + 10 min` el watchdog la pasa a `unknown` y manda `device_unreachable` a todos: "No tuvimos noticias… igual suena solo", cuando en realidad no sonó (`src/modules/occurrences/service.ts:261-269`, `src/texts/es-AR.ts:47-48`).
  - Ejemplo: se crea a las 10:00 una toma de las 10:30, con el último sync a las 09:59. El próximo sync es a las 10:59; la de las 10:30 no suena y a las 10:40 llega el aviso falso.

------------------------------------------------------------------------

## 2. Notificaciones: qué sale y qué lo dispara

Todas pasan por el outbox, en la misma transacción que el efecto que las origina (`src/modules/notifications/outbox.ts:115-158`).

- **Quién puede recibirlas:** links con `optin_at` y `notifications_enabled` (`src/modules/notifications/routing.ts:53-55`).
- **Envío:** job `notification-sender`, con 5 intentos (backoff de 30, 60, 120 y 240 s) (`src/shared/jobs.ts:55-56`, `src/modules/notifications/sender.ts:22`).
- **Vencimiento:** si se pasa el TTL antes de enviarse, queda `expired` (`src/modules/notifications/sender.ts:56-65`).
- **En Telegram** se usa `sendTemplate`, que es `sendText` con el texto ya renderizado (`src/modules/channels/telegram/adapter.ts:130-136`).

| Aviso (texto)                                                                    | Qué lo dispara                                                                                                                         | Tiempo                                                                                                                                                                                                           | A quién                                                                                                         | Tope / dedupe                                                                                                                                          | TTL                                                                    |
|----------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------|
| `ringing` "Está sonando…"                                                        | `alarm_started` del pastillero: `scheduled`/`unknown` pasa a `ringing` (`src/modules/occurrences/state-machine.ts:61-70`)              | Al procesar el evento                                                                                                                                                                                            | Titular con `notify_ringing` (`src/modules/notifications/routing.ts:67-68`)                                     | Una por toma (`:132-149`)                                                                                                                              | `RINGING_TTL_S` = 600 s (`src/modules/notifications/routing.ts:89-91`) |
| `confirmed` "Listo: tomó…"                                                       | `confirmed` del pastillero estando en `ringing`/`scheduled`/`unknown` (`src/modules/occurrences/state-machine.ts:94-101`)              | Al procesar                                                                                                                                                                                                      | Cuidador si existe, si no el titular; respeta `notify_confirmed` (`src/modules/notifications/routing.ts:69-70`) | Una por toma                                                                                                                                           | 12 h                                                                   |
| `missed` "Ojo: no confirmó… sigue sonando"                                       | `missed` del pastillero (a los 3 min según la spec) **o** el fallback del servidor                                                     | Fallback: job a +`MISSED_FALLBACK_MIN` (5) desde el **procesamiento** de `alarm_started`, si sigue en `ringing` (`src/modules/occurrences/service.ts:195-205`, `src/modules/occurrences/state-machine.ts:72-83`) | Cuidador si existe, si no el titular                                                                            | Una por toma                                                                                                                                           | 12 h                                                                   |
| `late_confirmed` "Al final la tomó…"                                             | `confirmed` con la toma en `missed` (`src/modules/occurrences/state-machine.ts:86-92`)                                                 | Al procesar                                                                                                                                                                                                      | Quienes recibieron el `missed` (`src/modules/occurrences/service.ts:210-213`)                                   | Una por toma                                                                                                                                           | 12 h                                                                   |
| `device_unreachable` "No tuvimos noticias…"                                      | Job `occurrence-watchdog`: la toma sigue en `scheduled`                                                                                | `scheduled_for` + `UNREACHABLE_AFTER_MIN` (10) (`src/modules/occurrences/service.ts:261-269`, `src/config.ts:128`)                                                                                               | Todos                                                                                                           | Bucket **fijo** de 6 h en UTC por link (`src/modules/notifications/routing.ts:122`, `:141`); pueden salir dos seguidos si se cruza el borde del bucket | 12 h                                                                   |
| `device_down` "No se conecta hace N horas"                                       | Job `heartbeat` (cada 15 min, `src/modules/watchdog/jobs.ts:119`)                                                                      | `last_seen_at` con más de `DEVICE_DOWN_MULTIPLIER` × `SYNC_INTERVAL_MIN` (3 × 60 = 180 min); se repite a las ≥ 24 h (`src/modules/watchdog/heartbeat.ts:27-36`)                                                  | Todos                                                                                                           | Una por día en la zona del pastillero (`src/modules/notifications/routing.ts:137-139`)                                                                 | 12 h                                                                   |
| `device_back` "Volvió a conectarse"                                              | El primer `sync` con la bandera `downNotifiedAt` puesta (`src/modules/devices/sync.ts:53`, `:68-74`)                                   | Al sincronizar                                                                                                                                                                                                   | Todos                                                                                                           | Por cada caída: la clave usa `downSince`                                                                                                               | 12 h                                                                   |
| `battery_low` "Las pilas…"                                                       | **Solo** un `sync` con `batt_mv < BATTERY_LOW_MV` (3500) (`src/modules/devices/sync.ts:55-56`, `:77-78`). El evento `battery` no avisa | En cada sync                                                                                                                                                                                                     | Todos                                                                                                           | Una por día y por link                                                                                                                                 | 12 h                                                                   |
| `local_change` "Cambiaron los recordatorios desde el pastillero. Ahora suena: …" | Evento `local_change` (`src/modules/devices/events.ts:118-203`)                                                                        | Al procesar                                                                                                                                                                                                      | Todos                                                                                                           | Una por evento (`discriminator = eventId`)                                                                                                             | 12 h                                                                   |
| `optout_notice`                                                                  | El titular manda BAJA y hay cuidador (`src/modules/conversation/commands.ts:202-216`)                                                  | En la misma transacción                                                                                                                                                                                          | Cuidador                                                                                                        | Una por link del titular                                                                                                                               | 12 h                                                                   |
| `consent`                                                                        | Pairing confirmado (§1.4)                                                                                                              | En la transacción del botón                                                                                                                                                                                      | El link nuevo                                                                                                   | Una por versión del texto                                                                                                                              | 12 h                                                                   |

**Detalles que cambian con el hardware real:**

- **TTL y eventos atrasados.** El TTL se cuenta desde que se crea la notificación, al procesar el evento. Un `alarm_started` que llega 50 min tarde igual genera un "Está sonando" válido por 10 minutos más, enviado fuera de hora.
- **Tomas reconciliadas tarde.** El watchdog pasa la toma a `unknown`. Si después llega el lote con `alarm_started` + `confirmed`, la toma se reconcilia (`src/modules/occurrences/state-machine.ts:62`, `:94`) y salen "sonando" y "tomó" juntos.
- **Sin `alarm_started` no hay fallback de "no confirmó".** El job de fallback solo se agenda al recibir `alarm_started`. Sin ese evento, nadie recibe "no confirmó"; solo `device_unreachable`, salvo que el pastillero mande `missed`, que está permitido desde `unknown` (`src/modules/occurrences/state-machine.ts:75`).
- **Lo que nunca notifica:**
  - un cambio hecho por el bot (a ningún contacto);
  - el evento `battery`;
  - `boot`;
  - que el pastillero recibió el set nuevo (`device.synced` no tiene suscriptor).
- **Preferencias sin interfaz.** `notify_ringing` y `notify_confirmed` arrancan en `true` (`prisma/schema.prisma:147-148`) y solo se cambian con `link:contact` (`scripts/link-contact.ts:97-98`). No hay comando del bot para eso.

------------------------------------------------------------------------

## 3. Qué espera el backend de la periodicidad del pastillero

- **Señal de vida.** Solo el `sync` actualiza `last_seen_at`, `battery_mv` y `fw_version` (`src/modules/devices/repository.ts:184-193`). `/events` no lo toca.

  - Un firmware que manda eventos sin hacer sync termina dado por caído.
  - Un pastillero que nunca sincronizó no se considera caído (`src/modules/watchdog/heartbeat.ts:29`).

- **Cadencia.** El servidor le indica `next_sync_s = SYNC_INTERVAL_MIN × 60` en cada respuesta, y usa ese mismo valor para el umbral de caído.

  - Se detecta la caída entre 180 y 195 min después del último sync (umbral más el período del cron), más la latencia de pg-boss.
  - El aviso dice `hours = round(Δ/60 min)`, con mínimo 1 (`src/modules/watchdog/heartbeat.ts:38-40`).

- **A la hora de la alarma.** El `alarm_started` tiene que llegar en menos de 10 min desde `scheduled_for`, o la toma pasa a `unknown`.

  - El firmware tiene que conectarse al Wi-Fi en el momento de sonar. El simulador lo hace: `flush` y `sync('alarm')` (`scripts/lib/sim/device.ts:640-642`).
  - El cruce de eventos con tomas usa el `ts` del pastillero con una ventana de ±20 min (`src/modules/occurrences/matching.ts:11`).
  - El HMAC exige una diferencia de reloj de ±300 s (`src/modules/devices/hmac.ts:17`).
  - Hay un límite de 60 requests cada 10 min por pastillero (`docs/spec.md:164`).

- **Si el firmware sincroniza cada N minutos:**

  | N                                                  | Qué pasa                                                                                          |
  |----------------------------------------------------|---------------------------------------------------------------------------------------------------|
  | N ≤ `SYNC_INTERVAL_MIN`                            | Lo esperado. Propagación ≤ N minutos                                                              |
  | `SYNC_INTERVAL_MIN` \< N ≤ 3 × `SYNC_INTERVAL_MIN` | No hay falsos "caído", pero la propagación tarda N y no coincide con lo que el servidor le indica |
  | N \> 3 × `SYNC_INTERVAL_MIN`                       | Cada ciclo: `device_down` (el primero del día) y "volvió" en el sync siguiente                    |

- **Por qué se repite el "volvió".** El heartbeat pone `downNotifiedAt` aunque el `device_down` se haya deduplicado por día (`src/modules/watchdog/heartbeat.ts:93-104`). El sync siguiente encola `device_back` con un `downSince` nuevo cada vez (`src/modules/devices/sync.ts:69`). Resultado: llegan varios "El pastillero volvió a conectarse" en el día, sin el aviso de caída correspondiente.

- **Recomendación.** Que `SYNC_INTERVAL_MIN` sea la cadencia real y que el firmware obedezca `next_sync_s`.

  - Bajarlo (por ejemplo a 15) acelera la propagación y también la detección de caída (3 × 15 = 45 min), a costa de pilas **(inferencia)**.

------------------------------------------------------------------------

## 4. IA: configuración y qué pasa si falla

### Gemini (LLM)

- **Variables.**
  - `LLM_PROVIDER=gemini` (default) y `GEMINI_API_KEY`.
  - `LLM_MODEL` obligatorio y sin default; el verificado es `gemini-3.5-flash-lite` (`src/config.ts:105-106`, `166-171`; `docs/runbook.md:408`).
  - En producción se rechaza `fake` para el LLM, pero no para el STT (`src/config.ts:191-193`).
- **El pedido** (`src/modules/ai/llm/gemini.ts`):
  - `generateContent` con la clave en el header `x-goog-api-key` (`:87-92`);
  - temperature 0, `maxOutputTokens` 400, `responseMimeType: application/json` y `responseJsonSchema` con el contrato (`:53-67`);
  - `thinkingLevel: minimal` (`:27`).
- **Política de llamada** (`src/modules/ai/llm/client.ts:81-172`):
  - `LLM_TIMEOUT_MS` por intento: default 8000, rango 1000–30000; 20000 mientras se use el plan gratuito (`src/config.ts:112`, ADR 0025).
  - Un reintento si el JSON no valida contra zod (`src/modules/ai/contract.ts:45-62`).
  - Cualquier error del proveedor, o dos JSON inválidos, termina en `LlmUnavailableError`.
- **Prompt.** `es-AR.v2` (`src/modules/ai/prompts/system.es-AR.ts:8`). Lleva inyectados las alarmas, el rol, el borrador y el último campo preguntado (`:93-108`).

### Groq (STT)

- **Variables.** `STT_PROVIDER=groq`, `STT_MODEL=whisper-large-v3-turbo` y `GROQ_API_KEY` (`src/config.ts:113-117`, `176-181`).
- **El pedido.** Endpoint `https://api.groq.com/openai/v1/audio/transcriptions`, multipart, `language=es` (`src/modules/ai/stt/providers.ts:25-36`, `:71`).
- **Topes.** Timeout de 20 s fijo; 5 MB; 120 s de audio (`src/modules/ai/stt/client.ts:15-18`).

### ffmpeg

- **Conversión.** OGG/Opus de Telegram (`voice`/`audio`, `src/modules/channels/telegram/adapter.ts:178`) a WAV 16 kHz mono, sin shell (`src/modules/ai/audio.ts:36-61`).
- **Dónde está.** La imagen de Docker lo instala (`Dockerfile:9`). Fuera de Docker, `FFMPEG_CMD` (`src/config.ts:122`). Con STT `fake` no se usa ffmpeg (`src/modules/ai/index.ts:87-91`).

### Topes de uso

- `AI_LLM_DAILY_CAP=40` llamadas y `AI_AUDIO_DAILY_MINUTES_CAP=10` minutos, por link y por día en `DEFAULT_TZ` (`src/config.ts:119-120`, `src/modules/conversation/service.ts:307-323`).
- El contador de LLM suma uno por mensaje, no por reintento HTTP.
- Superado el tope, la respuesta es `aiCapReached` más el menú (`src/modules/conversation/service.ts:216-220`).

### Si algo falla

| Situación                                 | Resultado                                                                                                         |
|-------------------------------------------|-------------------------------------------------------------------------------------------------------------------|
| LLM no disponible, en `idle`              | Menú con lista: Crear / Ver / Cambiar / Borrar / Ayuda (`src/modules/conversation/reducer.ts:410-413`, `343-355`) |
| LLM no disponible, con pregunta pendiente | Repite la misma pregunta (`reask`, `:246-250`)                                                                    |
| Confianza \< `LLM_MIN_CONFIDENCE` (0,6)   | Lo mismo que LLM no disponible                                                                                    |
| STT o ffmpeg fallan                       | "No pude escuchar bien el audio. ¿Me lo escribís?"                                                                |

- **Tiempo total.** STT (20 s) más dos intentos de LLM tiene que entrar en los 90 s de vida del job `inbound-process` (`src/shared/jobs.ts:59`).
- **Mensajes en serie.** Los jobs se toman de a uno (`batchSize: 1`, `src/shared/jobs.ts:164-167`): un mensaje lento demora a los siguientes **(inferencia sobre la concurrencia por defecto de pg-boss)**.
- **Privacidad.** Con el plan gratuito de Gemini, Google usa lo que se le manda: solo datos sintéticos (ADR 0024).
  - Los audios de números sin vincular o sin consentimiento **sí se mandan a Groq**: `toReducerEvent` no mira el link (`src/modules/conversation/service.ts:370-388`).
  - Eso contradice el runbook (`docs/runbook.md:492`) y además no suma al tope de audio (`src/modules/conversation/service.ts:243-256`).

------------------------------------------------------------------------

## 5. Comandos y funcionalidades del bot

- **Palabras clave.** Valen en cualquier paso y no pasan por el LLM (`src/modules/conversation/reducer.ts:48-65`, `131-159`):
  - `BAJA` / `STOP`: `notifications_enabled=false` en el acto, con la respuesta de deshacer. Si el que se da de baja es el titular, avisa al cuidador.
  - `ALTA`: reactiva los avisos.
  - `CANCELAR` (y `cancela`, `dejalo`, `deja`, `olvidalo`): cancela el borrador; sin borrador, muestra el menú.
  - `AYUDA` / `help` / `menu`: menú.
  - `?`, `hola`, `buenas` y similares: repiten la pregunta pendiente.
  - `acepto`: solo mientras falta el consentimiento.
- **Texto o audio libre:**
  - crear ("todos los días a las 8 la rosa", "la blanca cada 12 horas");
  - listar ("qué recordatorios tengo");
  - cambiar o sacar por referencia: por etiqueta, "cada X h" (el grupo entero), hora ±30 min o franja del día (mañana \< 12, mediodía \< 14, tarde \< 19, noche) (`src/modules/conversation/references.ts:78-120`).
  - Con varias candidatas muestra una lista: 5 filas para el titular, 10 para el cuidador (`src/modules/conversation/reducer.ts:67-68`, `455-492`).
  - Preguntas médicas: `outOfScope`.
- **Menú guiado.** Las cinco opciones de la lista. "Cambiar uno" pide primero la hora; los días y la pastilla se cambian con "Corregir" (`src/modules/conversation/slots.ts:66-77`).
- **Segundo contacto.**
  - Otra cuenta de Telegram manda el mismo código, elige "Cuido a esa persona" y **vuelve a apretar el botón del pastillero** (`src/modules/conversation/commands.ts:119-160`).
  - Máximo 2 contactos: un titular y un cuidador.
  - Un número no puede estar en dos pastilleros (`docs/decisions/0003-links-por-pastillero.md:24-27`).
- **Lo que no existe:**
  - "desvincular": el texto `deviceFull` lo menciona (`src/texts/es-AR.ts:197-198`), pero no hay handler. Solo están `scripts/forget-link.ts` y `scripts/reset-device.ts`;
  - cambiar `notify_ringing` / `notify_confirmed`;
  - consultar el estado del pastillero (pilas, última conexión, si ya recibió el cambio);
  - "día por medio";
  - manejo de `/start`.

------------------------------------------------------------------------

## 6. Riesgos al pasar del simulador al pastillero real

1.  **La latencia del sync rompe lo que el bot promete.**
    - Las tomas se planifican en el servidor apenas se confirma, pero el pastillero se entera hasta 60 min después (§1.7).
    - Consecuencias: alarmas que no suenan, `device_unreachable` falsos, y el texto "en unos minutos" queda mal.
    - El simulador lo esconde: en el recorrido se usa "Sincronizar ahora" (`docs/estado.md:97`) y el modo `fast` de 60 s (`scripts/lib/sim/device.ts:29`).
2.  **Pairing con un pastillero que duerme** (§1.4).
    - Ningún botón despierta al chip, la ventana es de 10 minutos fijos, el servidor mira su propia hora y no avisa cuando vence.
    - Un `button_press` encolado puede vincular más tarde a quien esté pendiente en ese momento.
    - D3 es GPIO0: si CONFIRMAR queda apretado al arrancar, la placa no arranca (manual, tabla de pines).
    - Hace falta definir en el firmware una ventana despierto para vincular (por ejemplo, después de encender con la llave) **(inferencia/propuesta)**, o usar `link:contact`.
3.  **No hay DS3231.**
    - **Reloj.** La hora la lleva el ESP8266 en deep sleep, y el RTC interno se corre **(inferencia)**. Esto afecta la firma (±300 s), el cruce de eventos (±20 min) y la puntualidad de la alarma.
    - **Sin hora no hay firma.** Al cortar las pilas o la llave se pierde la hora y no se puede firmar; la spec del firmware lo reconoce (`PastilleroFirmware/docs/spec.md:80`, `:132`).
    - **Salida posible.** Leer el header HTTP `Date` de cualquier respuesta, incluso un 401 **(inferencia: Node lo agrega por defecto)**.
4.  **Eventos que el simulador manda y el firmware podría no mandar, o mandar distinto:**
    - **`alarm_started` inmediato.** Es crítico: sin él no hay "sonando", no hay fallback de "no confirmó" y sale `device_unreachable` (`scripts/lib/sim/device.ts:640-642`).
    - **`missed` a los 3 min (`:657`).** Si falta, lo cubre el servidor a los +5 min.
    - **Diferencia de comportamiento.** El manual dice que la alarma "se apaga sola y queda como 'sin confirmar'"; el backend asume que suena sin tope (`docs/spec.md:146`).
      - El texto de `missed` dice "sigue sonando" (`src/texts/es-AR.ts:35-36`).
      - Si apretar después de que se apagó genera `button_press` en vez de `confirmed`, nunca llega "Al final la tomó".
    - **`confirmed` con el `alarm` correcto (`:676`).** Hay que enviarlo apenas se aprieta.
    - **`button_press` fuera de una alarma (`:232`, `:345`).** Es lo único que vincula; un sync con `reason=button` no alcanza.
    - **`batt_mv` en cada sync (`:787`).** Tiene que ser la tensión del **portapilas en mV**, no la lectura de A0 (unos 960 mV con el divisor 100k/27k).
      - Si llega crudo, sale "pilas bajas" todos los días.
      - El umbral de 3500 mV es para "ajustar con el hardware final" (`docs/spec.md:395`); el LCD a 5 V con 3 AA podría fallar antes de ese umbral **(inferencia)**.
      - El evento `battery` solo no alcanza para avisar.
    - **`local_change`.** Uno solo al salir del modo configuración, con el set completo e ids provisorios ≥ 30000 (`docs/spec.md:204`). El simulador lo hace en `scripts/lib/sim/device.ts:686`.
    - **Sync tras un `v` distinto en `/events`.** Sin esto la propagación es más lenta.
5.  **Gana el último cambio (LWW) contra el bot.** Si alguien edita en el pastillero mientras este tiene una `v` vieja, el cambio local pisa los del bot que todavía no le llegaron (`src/modules/devices/events.ts:125-130`). La persona ve "Listo, guardado" y después "Cambiaron desde el pastillero…" sin su alarma. Cuanto más largo el intervalo de sync, más probable.
6.  **Borrar o cambiar desde el bot antes del sync.**
    - El pastillero sigue sonando la alarma borrada. `findAlarm` no filtra por `active` (`src/modules/occurrences/repository.ts:129-141`), así que salen "sonando" y "tomó" de una alarma borrada.
    - Si se cambió la hora, el evento con la hora vieja puede quedar atado a la toma de la hora nueva (`src/modules/occurrences/service.ts:77-89`).
7.  **LCD de 16 columnas.** `n` llega con hasta 24 caracteres ASCII y con sufijos derivados como "blanca 2" (`src/modules/alarms/label.ts:9`, `tests/integration/conversation-e2e.test.ts:305`). El firmware tiene que desplazar o recortar.
8.  **Datos que vienen del dispositivo.**
    - El bot no muestra pilas, firmware ni versión.
    - Esos datos solo están en el admin (`src/modules/admin/html.ts:145`), y la `v` que reporta el pastillero **no se guarda** (`src/modules/devices/repository.ts:184-193`).
    - Las horas de `device_down` se calculan en el servidor.
9.  **Telegram e infraestructura.**
    - **Detalles del bot:**
      - `/start` recibe "código inválido";
      - no hay `answerCallbackQuery` en `src/`, así que el botón tocado puede quedar mostrando "cargando" un rato **(inferencia sobre el cliente)**;
      - la descripción de las filas de lista se pierde (`src/modules/channels/telegram/adapter.ts:122`).
    - **Infraestructura:**
      - en producción hace falta webhook HTTPS (el polling está prohibido);
      - el firmware no usa TLS en el prototipo (`PastilleroFirmware/docs/spec.md:253`), así que la API de dispositivos tiene que quedar accesible por HTTP plano;
      - en AWS: HTTPS para Telegram y HTTP para `/api/v1/devices/*` **(inferencia de infraestructura)**.
    - **Verificación:** Telegram real nunca se probó (`docs/estado.md:14`, `:46`).

Archivo: `06-bot-telegram.md`
