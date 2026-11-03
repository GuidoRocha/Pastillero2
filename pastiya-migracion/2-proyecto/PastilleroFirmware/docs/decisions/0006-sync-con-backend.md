# 0006 — Sync con el backend (F2)

Fecha: 2026-10-28 · Estado: aceptada (falta el recorrido de `scripts/hil.md` contra el backend
en docker y con Wi-Fi real) · Etapa F2

## Contexto

El firmware de producto (`d1mini`, ADR 0005: light sleep, CONFIRMAR = reset, NTP, portal) ya
encolaba los eventos en `/queue.jsonl` pero `RingPort::flush()` no mandaba nada. F2 conecta el
pastillero con el backend según el contrato, que manda y no se discute: `docs/contract/`
(spec §7, ADR 0016, 0017, 0020, `hmac-test-vectors.md`) y, como referencia ejecutable,
`scripts/lib/sim/device.ts` del backend. Restricciones del chip: RAM estática al 70 %, ~22 KB
de heap libre al arrancar, y la regla dura de que nada de la red está en el camino del buzzer.

## Decisión

### Provisioning y configuración (consola)

| Comando | Qué hace |
| --- | --- |
| `server http://host[:puerto]` | Guarda la URL en `/server.json`. Solo `http://` (sin TLS, spec §16) y sin path: el PATH firmado es el pathname exacto (ADR 0017). `server clear` la borra. |
| `provision <PB-XXXXXX> <secret_hex64>` | Escribe `/device.json` = `{"code","secret_hex"}` y reinicia (el código cambia los ids de evento). Rechaza si ya hay provisioning: primero `provision clear`. El secreto **nunca** se imprime, ni parcial; la línea de la consola y los buffers donde pasa se borran. |
| `provision clear` | Borra `/device.json` y reinicia: vuelve a standalone con el código del chip. |
| `sync` | Sync ya (eventos + sync), sin la espera de un reintento ni el bloqueo por 401. |
| `net` | Provisionado sí/no, URL, Wi-Fi guardado, último sync, última conexión (resultado, HTTP, ms, reconexión rápida, heap mínimo), último error, eventos pendientes, próximo intento. Sin secretos. |

Sin provisioning o sin servidor el equipo funciona como antes (standalone): no prende la radio
para el backend y no encola `button_press`.

**Al provisionar el servidor pasa a ser la fuente de verdad.** El set local queda con
`v = -1` (`VERSION_UNSYNCED`, se guarda así en `/alarms.json`) y la cola se borra (sus ids son
del código del chip, que el servidor no conoce). El primer POST /sync manda
`v = 2147483647`: el contrato acepta cualquier entero ≥ 0 y `sync.ts` manda el set completo
cuando `body.v !== device.alarmsVersion`, así que la respuesta trae el set del servidor y se
adopta. Si antes de ese sync hay un `local_change` (edición en el menú o la consola), sale
primero por /events con `base_v = 0`; el servidor aplica last-write-wins, sube la versión y el
sync de la misma conexión trae el resultado.

### Cuándo se prende la radio (`core/sync_plan`, puro y con tests)

- **Eventos en cuanto ocurren** (`alarm_started`, `missed`, `confirmed`, `button_press`,
  `local_change`, `battery`, `boot`). `RingPort::flush()` ya no hace red: avisa al planificador.
- **Nunca con el buzzer en una ráfaga ni en el menú.** Sonando, solo eventos y solo en el
  minuto de silencio si quedan ≥ 8 s; la conexión entera (conectar + POST) termina 3 s antes
  de la próxima ráfaga y se corta si el silencio se acaba mientras conecta. El sync y aplicar un
  set esperan a que termine la alarma (después de "Tomada").
- **Nada si una toma vence en menos de 20 s** (tope de 15 s + margen): primero suena.
- **Sync**: periódico cada `next_sync_s` del servidor (acotado a 60 s – 24 h; default 3600),
  al arrancar en frío (con el evento `boot`, cuando hay hora), recién provisionado, después
  de un `local_change` (spec §8: sync obligatorio), al confirmar una toma (spec §7:
  `reason = button`), con CONFIRMAR en reposo o dormido (`button_press` + `reason = button`:
  cierra la vinculación desde el bot, spec §9) y cuando la respuesta de /events trae otra `v`
  (en la misma conexión, si no suena).
- **Con la radio prendida para un sync, primero sale la cola** (un `local_change` antes que el
  set del servidor).
- **Fallas**: reintentos a 1, 5, 15 y 60 min (y después cada 60). Un evento nuevo no salta la
  espera; el botón sí (alguien está vinculando). Un portal guardado (red nueva) la reinicia.
- **401** (firma u hora): sin reintentos en bucle; espera al próximo NTP bueno o al próximo
  sync periódico, y ahí un intento.
- Tope de 15 s con la radio prendida por conexión; hasta 5 lotes de 20 eventos por conexión
  (rate limit del servidor: 60 requests / 10 min).
- El estado del planificador (próximo intento, backoff, 401, sync pendiente y su `reason`)
  sobrevive a CONFIRMAR en la memoria RTC; `next_sync_s` vuelve al default tras un reset.

### Reconexión rápida (spec §4)

BSSID, canal y un hash de 8 bits del SSID guardado van en la memoria RTC (sobreviven a
CONFIRMAR, no a un corte). Si el hash coincide con la red guardada, `WiFi.begin(ssid, clave,
canal, bssid)`; si en 3 s no conectó, conexión normal. SSID y clave se leen de la config del
SDK (la que guarda WiFiManager) y nunca se escriben: `WiFi.persistent(false)` como hasta
ahora. NTP usa la misma conexión rápida.

**Memoria RTC.** Estaba llena (96..191). Para no tocar los bloques 64..95 (comando de eboot
para OTA, spec §9) ni achicar el borrador del menú (perdía capacidad), cada ranura de la alarma
en curso pasó de 52 a 48 bytes (tenía 4 reservados; magia `PBA2`) y el estado de arranque de 64
a 72 bytes (versión 3): 96..119 alarma, 120..137 arranque + red, 138..191 borrador. El byte
reservado 35 y la palabra 40..43 del estado de arranque pasaron a ser las banderas y el
próximo intento del planificador. **El primer arranque con este firmware es un arranque en
frío** (la versión vieja del registro no se lee): sin hora hasta NTP o ajuste a mano.

### Pedidos y respuestas (`core/device_api`, puro y con tests)

- Firma: `core::signRequest` sobre una primitiva inyectada; en el chip BearSSL del core
  (`br_sha256`, `br_hmac`, `src/net/device_client.cpp`), en los tests una implementación
  portable (`test/native/support/sha256.h`). Los tres vectores de `hmac-test-vectors.md` pasan
  por la misma función que usa el chip, y el cuerpo que arma `writeSyncRequest` es byte a byte
  el del vector 1. Nonce: 16 bytes del generador por hardware (`ESP.random`, con la radio
  prendida), hex minúscula. `X-Timestamp` = hora del pastillero.
- POST /sync: `{"v","batt_mv","boot","fw","reason"}` (`batt_mv` se omite sin lectura).
- Respuesta de /sync: se valida **todo** el set antes de tocar nada (ids 1..32767 sin repetir,
  `t` HH:MM estricto, `d` 1..127 en las activas, `p` 0|1, `a` 0|1, `n` no vacía, hasta 32
  activas). Una alarma mal formada descarta el set entero (`BadSet`): no se aplica, se anota el
  error y no se reintenta en bucle (el próximo sync lo vuelve a traer). Las de `a: 0` se
  ignoran (ADR 0016). `n` se sanea igual que `/alarms.json`; nombre y color viajan juntos en
  `n` ("ENALAPRIL Blanca") y `core/pill_label` los separa para la pantalla: no se pierden.
- Aplicar el set: una escritura de `/alarms.json` con la `v` nueva. Nunca sonando ni en el
  menú (no hay sync en esos modos; si llegara, se pide de nuevo al terminar). La toma recién
  atendida no vuelve a sonar con su id definitivo (el cursor cuenta todo ese instante como
  atendido).
- `now`: si difiere más de 5 s se corrige el reloj (como NTP: lo que vence en un salto chico
  suena igual) y la hora queda válida; si no, una hora dudosa queda confirmada.
- Ids provisorios (ADR 0020): el contador vuelve a 30000 recién en un sync **sin** set (la
  versión ya coincide), que es cuando el servidor libera los alias (`sync.ts`).
- Respuesta de /events: lo de siempre (`core/events_response` + `compact`); los `rejected` se
  loguean con su motivo.

### Memoria

HTTP plano con `ESP8266HTTPClient` + `WiFiClient`, una conexión TCP por pedido. Todo buffer de
la conexión es del heap y vive solo durante ella: cuerpo del lote (4 KB, que después de enviado
hace de arena para parsear la respuesta de /events), respuesta de /events (2 KB),
`EventsResponse` (~1,5 KB), respuesta de /sync (3 KB). El set se parsea **con la radio ya
apagada**, en una arena de 12 KB (lo medido en native; en el chip los slots de ArduinoJson son
de la mitad) o, si el heap está fragmentado, de 8 o 6 KB; el pico real queda en el log
(`[sync] respuesta de N bytes: ok (arena X de Y bytes)`). Los textos nuevos de la consola van
en flash (`PSTR`/`F`). RAM estática: 70,1 % → 72,3 % (+1,8 KB: estado del sync en `App`,
algunos textos y el `BSSID()` estático del core).

## Alternativas descartadas

- **Usar los bloques 64..95 de la memoria RTC** (no hay OTA): spec §9 lo prohíbe y un OTA
  futuro los pisaría.
- **Achicar el borrador del menú**: hoy entran 6 altas con etiquetas de 24 (hay un test que lo
  fija); con 16 bytes menos no.
- **Mandar `v` = la local aunque nunca se haya sincronizado**: si coincidiera con la del
  servidor (p. ej. 0 y 0), el servidor no mandaría su set y el pastillero seguiría con el set
  standalone, contra la regla "el servidor es la fuente de verdad".
- **Sincronizar también sonando**: un set nuevo no se puede aplicar a mitad de una alarma y la
  conexión más larga achica el margen del silencio; el sync espera a que termine.
- **Mantener la radio prendida entre eventos**: cada segundo despierto con Wi-Fi son ~70 mA.

## Consecuencias / pendiente de verificar con hardware y backend

- Sin backend ni Wi-Fi no se verificó: conexión rápida real (BSSID/canal), HTTP contra el
  backend en docker, 401 por hora corrida, `rejected`, compactación con respuestas reales, el
  heap mínimo durante la conexión (`net` lo muestra) y el pico real de la arena del set en el
  chip. El recorrido es el de `scripts/hil.md` (espejo de `device-sim`).
- Una conexión bloquea el loop mientras dura cada POST (≤ 8 s, normalmente < 1 s en la LAN):
  en reposo la pantalla se congela ese rato; sonando solo ocurre en el silencio.
- Un /events que responda siempre 400 (lote que el servidor no acepta) deja la cola trabada
  con reintentos espaciados; se ve en `net` (último error). No debería pasar: las líneas se
  validan al encolar.

## Correcciones de la revisión de F2 (2026-10-28)

- **Orden cola → sync (decisión 2).** El lote dice si quedaron líneas afuera (`BatchResult.more`:
  tope de 20 o una línea grande que no entraba). La cola se da por terminada solo sin `more`.
  Si después de los lotes de la conexión sigue habiendo un `local_change` en la cola, el sync no
  sale: queda pendiente y la conexión siguiente sigue con los eventos. Un lote que el servidor
  responde 200 sin confirmar ningún id (o que no se puede compactar) cuenta como falla, con su
  espera: así no hay bucle.
- **Ids provisorios (ADR 0020).** Un sync sin set ya no vuelve el contador a 30000 a ciegas: usa
  el primero libre por encima de los provisorios del set (`core::freeProvisionalId`), igual que
  el menú y `alarm add`. Si el servidor rechaza un `local_change`, o un sync sin set deja
  provisorios en el pastillero sin ningún `local_change` en la cola, el set local queda con
  `v = VERSION_UNSYNCED` y el sync siguiente trae el del servidor (fuente de verdad). Inferencia
  no verificada: los ids reales del servidor nunca llegan a 30000 (si llegaran, el pastillero
  pediría el set una vez por sync periódico, sin otro daño).
- **Tope de tiempo por pedido.** `net::signedPost` acota cada fase de HTTPClient a un cuarto del
  tope del pedido y corta la lectura del cuerpo al vencerlo (`HTTPC_ERROR_READ_TIMEOUT`, cuenta
  como falla de red). Un servidor que manda el header byte a byte todavía podría pasarse.
- **Backoff y eventos de alarma.** Se deja como está (decisión 3): después de 3 o 4 fallas
  seguidas, `alarm_started`/`missed`/`confirmed` pueden esperar 15 a 60 min y el backend puede
  marcar la toma como `missed`/`unknown` por su cuenta (+5/+10 min) antes de recibirlos. Solo
  CONFIRMAR en reposo salta la espera. Si molesta en el piloto, se cambia acá.
- **`battery`** se encola una vez por cruce también a través de CONFIRMAR (bit en la memoria RTC).
  **`button_press`** no sale por el reset que saca del modo `flash` ni por el que corta un portal
  abierto; el reset del USB sí cuenta (no se distingue de CONFIRMAR).
- Cambios de contrato pendientes que salieron de la revisión: `docs/decisions/0007-cambios-de-contrato-pendientes.md`.
