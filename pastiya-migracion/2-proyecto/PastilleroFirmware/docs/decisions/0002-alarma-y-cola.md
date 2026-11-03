# 0002 — Máquina de la alarma, memoria RTC y cola de eventos (núcleo de F1)

Fecha: 2026-09-22 · Estado: aceptada · Etapa F1 (parte sin hardware) · **Precisa spec §7, §8 y §9**

## Contexto

Spec §7 fija el comportamiento de la alarma (60/60 sin tope, `missed` a los 180 s, botón
con antirrebote de 50 ms, reanudación desde la memoria RTC sin duplicar eventos) y §8/§9 la
cola de eventos en flash (JSONL, lotes de 20, compactación, tope de 200 con `dropped`). No
fija el orden exacto de escrituras que hace que un reset en cualquier momento no pierda ni
duplique nada, ni cómo se guarda el estado en la memoria RTC, ni cómo se cumple "ArduinoJson
con documentos de tamaño calculado" en ArduinoJson 7, que ya no tiene `StaticJsonDocument`.

## Decisiones

### El orden de escritura es el contrato

La máquina (`core/alarm_machine`) habla con el hardware por `AlarmPort` y respeta siempre el
mismo orden: **el id se genera y se guarda en la memoria RTC antes de encolar; el evento se
encola en flash antes de marcarlo como encolado; y recién después se envía.**

- t = 0: guardar estado (con el id de `alarm_started`) → buzzer → LED → limpiar A1F (spec §6:
  "recién después de arrancar el buzzer") → encolar → guardar "encolado" → enviar.
- 180 s: guardar (`missedSent` + id) → encolar → guardar → enviar. El `ts` de `missed` es
  `startedAt + 180` (determinista: la misma línea aunque se reencole después de un reset).
- Botón: guardar (`confirmed` + id + hora) **antes** de apagar el buzzer (si el corte cae ahí,
  al volver no suena de nuevo) → buzzer off → tres parpadeos → encolar → guardar → marcar
  la alarma como terminada → enviar.

La cola es idempotente por id (`enqueue` de un id que ya está devuelve `AlreadyQueued` sin
escribir). Con eso, cualquier corte cae en uno de dos casos: el id no llegó a la memoria RTC
(y entonces tampoco a la cola: se genera otro) o llegó (y se reusa, entre o no el evento a la
cola). Lo verifica un test que corta la energía **en cada unidad** de un recorrido completo
(cada byte escrito en la memoria RTC y en la flash, cada efecto), reinicia y termina la
alarma: siempre un `alarm_started`, un `missed` y un `confirmed`, sin ids repetidos con
contenido distinto, la cola vacía al final y el buzzer apagado.

### Ids compactos y memoria RTC en dos ranuras

Los ids se guardan como `(boot, seq)` (6 bytes) y se reconstruyen con el código del
pastillero: un id generado antes de un reset se formatea igual después, con el `boot` viejo.
El estado va en dos ranuras de 52 bytes alternadas, cada una con generación y CRC32
(`core/snapshot_codec`, layout fijo little endian): una escritura cortada solo rompe la
ranura que se estaba escribiendo y la reanudación lee el último estado completo. Ocupa 104
bytes de los 384 útiles (los primeros 32 bloques quedan libres, spec §9).

### Botón: solo el flanco a "apretado"

La primera lectura estable después de arrancar o reanudar es la referencia: un botón ya
apretado (o trabado, o en corto) **nunca** silencia la alarma; hay que soltar y volver a
apretar. El modo de falla de un botón roto es entonces "sigue sonando y sale `missed`", que
es el seguro. El LED de la casilla queda prendido toda la alarma (sonando y en silencio):
indica qué compartimento abrir.

### Reintento acotado

Si la cola no acepta un evento (flash con error), la máquina no reintenta en cada tick
(CLAUDE.md: ninguna escritura en bucle) sino una vez por cambio de fase del patrón (~1 por
minuto) y en cada transición, siempre en orden (`alarm_started` → `missed` → `confirmed`): la
cola nunca queda desordenada. Un evento que el contrato no puede representar (alarma 0) se
descarta en vez de trabar la alarma. Sin provisionar (sin código) la alarma suena igual y no
genera eventos.

### Alarmas encadenadas sin estado extra

"Otra alarma que vence mientras una está sonando espera" (spec §7) se resuelve con
`nextOccurrenceAfter(set, scheduledAt, id)` en orden (hora, id): al confirmar, si la
siguiente ya venció, arranca de inmediato; si no, se duerme hasta ella. Sale del set en flash
y del `scheduledAt` del snapshot, así que sobrevive a un reset.

### Cola: el archivo detrás de `LineStore`

La lógica de la cola es pura (`core/event_queue`) y el archivo es una interfaz de tres
operaciones: recorrer líneas, agregar bytes, reescribir atómicamente (temporal + rename en
LittleFS). Una escritura cortada deja un resto sin `\n`: no cuenta como encolado, no se envía
y se saca antes del próximo `append` (si no, la línea nueva quedaría pegada). Las líneas
corruptas (mal formadas, de otro código o más largas que `EVENT_LINE_MAX`) se descartan y se
cuentan en `dropped`, igual que las más viejas por el tope. Compactar sin nada para sacar no
escribe. Lotes: `{"events":[...]}` con hasta 20 líneas tal cual están en la flash (la firma
se calcula sobre esos bytes).

Tamaños: `EVENT_LINE_MAX` = 3584 (un `local_change` con 32 alarmas y etiquetas de 24
caracteres escapadas entra holgado) y `EVENTS_BODY_MAX` = 4096, con un `static_assert` que
garantiza que la línea más larga siempre entra sola en un lote.

### ArduinoJson 7 con memoria fija

ArduinoJson 7 no tiene documentos estáticos: toda la memoria sale de un `Allocator`. La regla
"sin `new` después del arranque" se cumple con `core/json_arena`, un asignador de pila sobre
un buffer que provee quien llama (estático en el HAL). Si no alcanza, el parseo termina en
`NoMemory` y no se compacta. Los pools por defecto de ArduinoJson son de 256 slots en 64 bits
(4 KB) y 128 en el ESP8266 (1 KB, verificado en la fuente 7.4.3): con
`ARDUINOJSON_POOL_CAPACITY=32` la arena de 4 KB alcanza para la respuesta de un lote de 20
igual en el chip y en native.

### Contrato verificado contra el backend

`schemas.ts` del backend: el sobre del evento es `passthrough` y el payload de `boot` es un
`z.object` no estricto, así que `dropped` en el `boot` (spec §11) se acepta y se guarda en
`device_event.payload`. `alarm` va de 1 a 32767 (los provisorios ≥ 30000 entran). La
respuesta trae `rejected` como `[{id, reason}]` (campo aditivo, ADR 0016): los tres listados
salen de la cola y los rechazados se loguean con su motivo.

## Límite conocido: corte total de energía

La reanudación supone que la memoria RTC sobrevive al reset (brownout, watchdog, RST). Con un
corte total (sacar las pilas), la memoria RTC se pierde (spec §9); A1F y la flash sobreviven.
Entonces: si el corte cae antes de limpiar A1F, la alarma arranca de nuevo al volver; si cae
después, **la alarma local no se reanuda** (el servidor igual pasa la toma a `unknown` y avisa
`device_unreachable`). Nunca hay eventos duplicados; el test lo recorre en cada punto de
corte y deja contado ese hueco. Si la medición de F3 muestra que un brownout real borra la
memoria RTC, la corrección es no limpiar A1F hasta confirmar (cambia spec §6) y reusar el id
de `alarm_started` que ya esté en la cola.

## Consecuencias

- `src/core/`: `calendar`, `ds3231`, `alarm_machine`, `snapshot_codec`, `event_json`,
  `event_queue`, `events_response`, `json_arena`, `crc32` (compartido con el banco).
- Tests nativos en cuatro suites (`test_core`, `test_ds3231`, `test_queue`, `test_alarm`).
- El HAL (F1, con hardware) implementa `AlarmPort` y `LineStore`; el main decide la causa del
  despertar y llama a `start`/`resume`/`tick`. La red (F2) tiene que ser no bloqueante o
  capturar el botón por interrupción: mientras `flush()` bloquea, `tick()` no lee D6.
