# 0022 — WhatsApp Cloud API: adapter, webhook, ventana de 24 h, estados y topes de costo

Fecha: 2026-09-24 · Estado: aceptada · Etapa 4 · **Precisa spec §8, §9 y §16**

## Contexto

§8 fija las reglas de la Cloud API (firma del webhook, ventana de 24 h, plantillas utility,
estados de entrega, BSUID, opt-out) pero no cómo se encajan en el outbox y la conversación
que ya existen, ni varios límites que la documentación de Meta deja abiertos.

## Decisiones

### Variables y versión de la Graph API

`META_PHONE_NUMBER_ID`, `META_WABA_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET`,
`META_VERIFY_TOKEN` y `META_GRAPH_VERSION` (forma `vNN.N`, sin default: subir de versión es
un cambio a propósito). Todas obligatorias con `CHANNEL=whatsapp`. Reemplazan a las
`WHATSAPP_*` de la etapa 0 (ADR 0006), que nunca se usaron.

### Adapter

Graph API directa con `fetch`; base URL inyectable para probar contra un servidor HTTP stub
que graba los payloads exactos. Texto, botones (`interactive.button`, ≤ 3, títulos ≤ 20) y
listas (`interactive.list`, ≤ 10 filas, títulos ≤ 24, descripciones ≤ 72) solo dentro de la
ventana; plantillas con `language.code = es_AR`, parámetros posicionales del body y
`message_send_ttl_seconds` recortado a 30–43200 s (rango documentado para utility).

### Ventana de 24 h

`LinkRef.lastInboundAt` viaja desde `channel_link.last_inbound_at` hasta el adapter. Fuera
de la ventana, texto/botones/lista fallan **antes** de llamar a Meta con
`ChannelSendError{code: 'outside_window', retryable: false}`; el 131047 de Meta se mapea al
mismo código por si el reloj local quedó atrás. El sender del outbox intenta el mensaje con
botones y, si cae en `outside_window`, manda la plantilla del mismo intent con respuestas
rápidas (`pastillero_consentimiento`); los intents sin botones salen siempre por plantilla.
Las respuestas del bot (no pasan por el outbox) fuera de ventana se loguean como `warn` y no
se mandan: la persona acaba de escribir, así que en la práctica no ocurre salvo con el aviso
de borrador vencido.

### Una plantilla por intent

§8 agrupaba `device_unreachable` / `device_down` / `device_back` bajo `pastillero_sin_conexion`
con "tiempo" como variable. Una plantilla tiene un solo cuerpo y Meta rechaza variables que
son oraciones enteras, así que son tres: `pastillero_sin_noticias`, `pastillero_sin_conexion`,
`pastillero_volvio`. Los cuerpos viven en `texts.templates` y un test exige que cada
notificación renderizada sea la plantilla rellenada.

### Parámetros

Meta exige una sola línea sin tabs ni más de 4 espacios seguidos: se normaliza. **La
documentación no fija un largo máximo por parámetro**; se adopta 128 caracteres con `…`,
suficiente para la lista de `local_change` y bajo cualquier tope razonable. Si Meta
rechazara un envío por largo, es un 132012/132018 no reintentable que queda en `last_error`.
La forma exacta de las respuestas rápidas al enviar (`sub_type: quick_reply` con
`parameters[{type: payload}]`) y el formato con que vuelven (`type: button`, `button.payload`)
tampoco pudieron verificarse contra la documentación en línea al escribir esto: quedan
cubiertos por `wa-send-test` en el criterio de §15.

### Webhook

Plugin de Fastify encapsulado que reemplaza el parser JSON por `parseAs: 'buffer'` solo en
`/webhooks/whatsapp`, para firmar el body crudo (`X-Hub-Signature-256`, `timingSafeEqual`).
El `GET` devuelve `hub.challenge` en `text/plain`. El `POST` responde 200 en cuanto los
mensajes quedan en `inbound_message` con su job (mismo at-least-once de ADR 0018) y los
estados aplicados; nunca espera al STT/LLM. Un webhook de otro `phone_number_id` se ignora
con 200. Cada mensaje se guarda en `raw` como un webhook de un solo mensaje, para que
`parseInbound(raw)[0]` devuelva exactamente ese.

### Estados de entrega

`notification.delivery_status` por `external_message_id` (`wamid`). Solo avanza:
`queued < sent < delivered < read`; los webhooks llegan fuera de orden. `failed` es definitivo
desde `queued`/`sent` y no pisa una entrega confirmada. Se guardan `error_code`,
`error_subcode` y `error_fbtrace_id` (columnas nuevas) más el texto en `last_error`, y se
publica `notification.failed` como cuando se agotan los intentos. Al enviar, 131047
(ventana), 131026/131030 (destinatario), 100/131008/131009 (parámetros) y 132xxx (plantilla)
no se reintentan; 130429/131048/131056, 4/80007, 1/2 y 5xx sí, con `retry-after` si viene.

### BSUID

`contacts[].user_id` se guarda en `channel_link.bsuid` cuando viene y cambia; la resolución
del link es por (`channel`, `bsuid`) con fallback a (`channel`, `external_id`). Así un cambio
de número no pierde la vinculación.

### Topes de costo

Por link y por día calendario en `DEFAULT_TZ`: `AI_LLM_DAILY_CAP` (40 llamadas) y
`AI_AUDIO_DAILY_MINUTES_CAP` (10 min), contadores en `conversation_state`
(`usage_day`, `llm_calls_today`, `audio_seconds_today`) que se suman en la misma transacción
que el estado. Superado el tope, el mensaje sigue con `interpretation: 'unavailable'` (flujo
guiado por botones, ADR 0021) y se antepone el aviso corto `aiCapReached` una vez por
mensaje bloqueado. La duración del audio se calcula del WAV normalizado (2 bytes por muestra a
16 kHz), con tope de 2 min por audio y 5 MB por descarga.

## Alternativas descartadas

- Contar la ventana en el sender consultando la base: el adapter es el único que sabe qué
  tipos de mensaje exigen ventana; pasar `lastInboundAt` en `LinkRef` mantiene la regla en un
  lugar y deja al canal fake y Telegram ignorarla.
- Marcar `failed` desde `delivered`/`read`: Meta no lo hace, y perderíamos la evidencia de
  entrega.
- Un job para aplicar los statuses: es un `UPDATE` por fila y el 200 sigue saliendo en
  milisegundos; si crece el volumen, se mueve a pg-boss sin cambiar el contrato.

## Consecuencias

- Migración `20260924100000_whatsapp_usage_and_delivery_errors`.
- Spec §8 (tabla de plantillas, opt-out ya cubierto en ADR 0021) y §16 (variables) actualizados.
- Scripts `wa:templates`, `wa:webhook`, `wa:send-test`; runbook §13 con el criterio de §15.
