# 0030 — Guardas de la versión final: tope sin vincular, error sin "Listo" y pilas por evento

Fecha: 2026-10-28 · Estado: aceptada · **Cambia ADR 0021 y spec §9, §10 y §16**

## Contexto

Tres cosas que se vieron probando la versión final:

1. **Tope de un número sin vincular.** Era de 5 mensajes por hora, contaba también lo que el
   chat mandó mientras estaba vinculado y, al pasarse, el bot se callaba sin explicar nada.
   Una persona mayor que prueba el código varias veces se queda sin respuesta y no sabe por
   qué.
2. **"Listo" antes del error.** El reducer arma el "Listo, ya está guardado" (y `savedMany`,
   `updated`, `deleted`, `merged`) antes de que corra el comando. Si el comando se rechazaba
   (por ejemplo, la alarma ya no estaba), la persona recibía "Listo..." y después el error.
3. **Pilas.** El evento `battery` solo guardaba los mV. El aviso de pilas bajas salía recién
   en el próximo sync, y el umbral del servidor (3500 mV) no coincidía con el "PILAS BAJAS"
   del pastillero (20 %, unos 3750 mV con 3 AA).

## Decisiones

### D. Tope de un número sin vincular

- Columna nueva `inbound_message.counts_unlinked` (boolean, default false; migración
  `20261028130000_inbound_message_counts_unlinked`, con índice parcial por chat). Se pone en
  true al procesar un mensaje cuando el chat **no tiene ningún link** (con varios pastilleros,
  ADR 0029, un chat con cualquier link está vinculado). Los mensajes de antes quedan en false.
- El tope sube a **8 por hora** (`UNLINKED_MAX_PER_HOUR`, `conversation/spam.ts`). La ventana
  es la última hora, o desde el último desvincular si fue después (ADR 0029).
- Al pasarse, el **primero** recibe un aviso corto (`texts.bot.tooManyMessages`), queda con
  `process_error = rate_limited_notice` y los demás con `rate_limited`, en silencio. Los
  cortados no cuentan: apenas el más viejo de los contados cumple una hora, vuelve a pasar uno.
  La decisión es una función pura (`decideUnlinkedRate`): hay silencio si ya hubo un aviso
  después del más viejo de los contados; si no, sale el aviso. Así el aviso sale una vez por
  tanda y como mucho una vez por hora.
- `npm run reset:spam -- --chat-suffix <últimos 3 o más dígitos> [--channel telegram]`
  busca los chats con contador en la última hora cuyo id termina en esos dígitos. Con
  exactamente uno, marca sus mensajes como que no cuentan (no borra filas). Con cero o con dos
  o más no toca nada. Imprime solo el id enmascarado.

### E. El error no sale después de un "Listo"

- `executeCommand` marca `failed: true` cuando atrapa un `AppError`. El orquestador deja de
  ejecutar comandos y, si alguno falló, **descarta las respuestas del reducer** (el "Listo..."
  y el aviso del tope de IA) y manda solo el error. La conversación queda en `idle`, como
  antes. Lo arma la función pura `assembleReplies` (`conversation/service.ts`).
- Como los comandos validan todo antes de escribir, un rechazo no deja escrituras a medias.

### F. Pilas bajas también por el evento `battery`

- El evento `battery` guarda los mV y corre el **mismo** battery-check que el sync
  (`devices/battery.ts`: `mv < BATTERY_LOW_MV` → `battery_low` a todos los links). Los dos
  caminos usan el mismo `dedupe_key` (fecha del día en la zona del pastillero), así que
  sigue saliendo uno por día aunque lleguen el evento y el sync.
- `BATTERY_LOW_MV` pasa de 3500 a **3755** por defecto: coincide con el 20 % del firmware
  (tabla de `core/battery`, 1,25 V por pila × 3 = 3750 mV; 3755 mV da 21 %). El firmware
  manda `battery` justo al cruzar ese 20 %, así que el cuidador se entera sin esperar al
  próximo sync.

### G. Candado de textos

- Un test unitario exige que `saved`, `savedMany`, `updated`, `deleted`, `merged` y `help`
  nombren CONFIRMAR y "menos de una hora" y no digan "unos minutos", y que los avisos del
  pastillero no lleven esa nota. Para cumplirlo, `updated` y `deleted` suman "Si no apretás
  nada, se entera en menos de una hora."

### H. Ajustes de la revisión final (28/10)

- **Un mensaje es siempre del link que se cargó.** Dentro de la transacción se refresca el
  mismo link (`findLinkById`), no "el seleccionado": si en el medio se selecciona otro
  pastillero del chat (un `select`, o el botón que confirma una vinculación nueva), el
  borrador, el estado, las alarmas y los comandos siguen siendo del que estaba.
- **Textos de la vinculación:** `askButton` y `askButtonAgain` nombran CONFIRMAR (DÍA y HORA
  no cierran la vinculación). Esperando el botón, un texto que no es código ("ya lo
  apreté") recibe `askButtonAgain`, no `unlinkedHint`. `codeInvalid` dice que no se encontró
  el código, en vez de que tiene mala forma. `tooManyMessages` promete una hora.
- **"Lleno" solo cuando está lleno:** el titular ocupado con el cuidador libre da `roleTaken`;
  otra vinculación abierta en ese pastillero da `pairingBusy`.
- **Consentimiento con otro pastillero en el chat:** `pendingConsentMulti` y
  `consentRejectedMulti` dicen que con "cambiar pastillero" se vuelve al otro.

## Alternativas descartadas

- **Contar todos los mensajes del chat y restar los vinculados en la consulta:** depende de
  `link_id`, que queda en null al desvincular o al borrar un link. Guardar el hecho al
  procesar es más simple y no cambia con el tiempo.
- **Contar también los mensajes cortados:** quien sigue escribiendo nunca saldría del tope.
- **Avisar en cada mensaje cortado:** sería otra forma de spam, y en WhatsApp cada mensaje
  se cobra.
- **Borrar las filas en `reset:spam`:** se pierde el dedupe de webhooks y el rastro.
- **Mandar el "Listo" después del comando desde el comando mismo:** cambiaba muchos tests y
  el reducer puro; descartar en el orquestador es local y fácil de probar.
