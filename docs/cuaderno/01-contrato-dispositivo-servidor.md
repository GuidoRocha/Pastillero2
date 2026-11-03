# Contrato dispositivo ↔ servidor del pastillero (extraído del backend)

En esta página

1.  [0. Hallazgos que condicionan todo lo demás](01-contrato-dispositivo-servidor.md)
2.  [1. Endpoints](01-contrato-dispositivo-servidor.md)
3.  [2. HMAC exacto](01-contrato-dispositivo-servidor.md)
4.  [3. Set compacto de alarmas (respuesta de sync)](01-contrato-dispositivo-servidor.md)
5.  [4. Eventos](01-contrato-dispositivo-servidor.md)
6.  [5. local_change e ids provisorios](01-contrato-dispositivo-servidor.md)
7.  [6. Campos de control](01-contrato-dispositivo-servidor.md)
8.  [7. Provisioning](01-contrato-dispositivo-servidor.md)
9.  [8. Botón y vinculación con un contacto](01-contrato-dispositivo-servidor.md)
10. [9. Supuestos del contrato que chocan con el hardware armado](01-contrato-dispositivo-servidor.md)

**Prefijos de ruta:** `B/` es `C:\Users\Botmaker\Claude\Projects\Pastillero\Pastillero\` y `FW/` es `C:\Users\Botmaker\Claude\Projects\Pastillero\PastilleroFirmware\`.

**Método:** fue una fase de solo lectura y no modifiqué nada del repo. Recalculé los 3 vectores HMAC con `openssl` y los 3 coinciden (ver §2). Las copias del contrato en `FW/docs/contract/` (§7, ADR 0016, 0017, 0020 y los vectores) son idénticas a las del backend, salvo una línea en blanco de diferencia. ADR 0027 no está copiada, pero según su propio texto no cambia el contrato del firmware (`B/docs/decisions/0027-vida-del-alias-provisorio.md:3`).

------------------------------------------------------------------------

## 0. Hallazgos que condicionan todo lo demás

1.  **No hay DS3231, y el contrato depende de la hora.**
    - El HMAC exige que el reloj del dispositivo esté a ±300 s del servidor (`B/src/modules/devices/hmac.ts:17,65-71`).
    - La respuesta 401 no trae `now` (`B/src/modules/devices/auth-plugin.ts:59-65`).
    - Consecuencia: después de cada apagado con la llave, el pastillero no puede autenticarse hasta conseguir la hora por otro camino.
    - Sin RTC hay que usar NTP o el header `Date` de cualquier respuesta (inferencia: Node lo manda por defecto). Ver §9.
2.  **El `event_id` es único en toda la base, no por dispositivo** (`B/prisma/schema.prisma:266`).
    - Si el contador `boot` vuelve a 0 (flash borrada al reprogramar), los ids se repiten.
    - El servidor los descarta como `duplicates` sin avisar: se pierden tomas.
3.  **Un evento con el sobre mal formado tumba el lote entero.**
    - El sobre mal formado (falta `id`/`type`/`ts`, o el lote tiene más de 100 eventos) devuelve 400 para todo el lote (`B/src/modules/devices/schemas.ts:54-67`, `routes.ts:37`).
    - Si el firmware reintenta igual, la cola queda trabada para siempre.
4.  **Un 429 que se reintenta extiende el bloqueo.**
    - El nonce se guarda antes del chequeo de rate limit (`auth-plugin.ts:109-113`).
    - El limitador de producción cuenta esos nonces (`B/src/server.ts:98-106`, `B/src/shared/rate-limit.ts:124-129`).
    - Hay que respetar `Retry-After` al pie de la letra.
5.  **El firmware F0 asume HTTP sin TLS** (`FW/platformio.ini:41`, `FW/docs/spec.md:253`). Un despliegue en AWS con HTTPS obliga a elegir: TLS en el ESP8266 o un listener HTTP solo para `/api/v1/devices/*`. Ver §9.
6.  **Bug del servidor (no del contrato) que afecta el eco de etiquetas.**
    - Las etiquetas cortas se derivan distinto al mandarlas que al recibirlas:
      - en el sync, solo de las alarmas activas (`B/src/modules/alarms/compact.ts:13-14`);
      - en `local_change`, de todas, incluidas las inactivas (`B/src/modules/alarms/local-change.ts:77`, con `listAlarms` sin filtro en `repository.ts:220-226`).
    - Si una alarma inactiva choca al truncar con una activa, el eco exacto de `n` no coincide.
    - Resultado: la etiqueta larga se pisa con la corta (`local-change.ts:95-97`).

------------------------------------------------------------------------

## 1. Endpoints

### 1.0 Común a ambos

- **Base:** prefijo `/api/v1/devices` (`B/src/app.ts:105-107`). Solo existen `POST /sync` y `POST /events` (`B/src/modules/devices/routes.ts:31,36`). Una barra final u otra ruta da 404 `not_found` (`app.ts:99-101`).
- **Transporte:** el servidor escucha HTTP plano en `PORT` (default 3000) y `HOST` 0.0.0.0 (`B/src/config.ts:65-66`). TLS, si lo hay, lo termina un proxy. El HSTS solo se agrega como header (`app.ts:58,65`).
- **Headers obligatorios:**

| Header         | Valor                                                            | Fuente                               |
|----------------|------------------------------------------------------------------|--------------------------------------|
| `Content-Type` | `application/json` (el parser solo existe para ese tipo)         | `auth-plugin.ts:36`                  |
| `X-Device-Id`  | código exacto `PB-XXXXXX`                                        | `hmac.ts:23,99`; `auth-plugin.ts:76` |
| `X-Timestamp`  | segundos unix en decimal, `^\d{1,12}$`, sin ceros a la izquierda | `hmac.ts:24,110`; ADR 0017:19        |
| `X-Nonce`      | exactamente 32 caracteres `[0-9a-f]`                             | `hmac.ts:25,28`                      |
| `X-Signature`  | 64 caracteres hex en minúscula                                   | `hmac.ts:26,29`                      |

- **Orden del pipeline:**
  1.  Parser de body: hace `JSON.parse` sobre los bytes crudos y guarda `rawBody` (`auth-plugin.ts:36-48`). Un JSON inválido da 400 antes de autenticar. Sin `Content-Type` y con body, Fastify 5 responde 415 (inferencia: comportamiento estándar, no lo vi en el código).
  2.  Autenticación en el hook `preHandler` (`auth-plugin.ts:50-52`). El orden de chequeos está en §2.
  3.  Validación del body con zod, ya autenticado (`routes.ts:32,37`; `schemas.ts:122-130`). Probado en `B/tests/integration/devices-api.test.ts:209-213`.
- **Cuerpo de error:** siempre `{"error":"<code>","message":"<texto>"}` (`app.ts:79-82`). En 401 y 500 el mensaje es genérico (`B/src/shared/errors.ts:39-43,67-71`).
  - Ejemplo de 401 real: `{"error":"unauthorized","message":"Uy, algo falló de nuestro lado. Probá de nuevo en un rato."}` (`devices-api.test.ts:122`; `B/src/texts/es-AR.ts:25`).
- **Headers de respuesta útiles:**
  - `x-request-id`, para cruzar con los logs del soporte (`app.ts:60`).
  - `retry-after` en 429 (`app.ts:75-77`).
  - `Date` (inferencia: el http de Node lo envía siempre).

### 1.1 Códigos y qué hace el dispositivo

| Status                                | Causa en el código                                                                                                                    | Acción del firmware (recomendada)                                                                                                                                                                                                                                                                                                                                                            |
|---------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 200                                   | OK                                                                                                                                    | Procesar (§1.2, §1.3)                                                                                                                                                                                                                                                                                                                                                                        |
| 400 `validation_error`                | JSON roto (`auth-plugin.ts:46`); body que no pasa zod (`schemas.ts:122-130`)                                                          | **sync:** es un bug del firmware. Loguear, no reintentar el mismo body y dormir `DEFAULT_SYNC_S`. **events:** el lote es veneno. Partirlo (bisección o uno por uno), descartar el evento culpable y anotarlo. Nunca reenviar en bucle (inferencia)                                                                                                                                           |
| 401 `unauthorized`                    | Cualquier falla de auth: headers, ventana, código desconocido, secreto indescifrable, firma, nonce repetido (`auth-plugin.ts:67-110`) | No se puede saber la causa. 1) Si el reloj puede estar mal: hora por NTP o `Date`, y si el desfase supera unos 60 s, corregir y reintentar **una vez** con nonce y timestamp nuevos. 2) Si no: backoff exponencial (1 min → 30 min), mantener la cola y mostrar "ERROR AUTH" en el LCD. No consume cupo de rate limit (el nonce se guarda después de validar la firma, `auth-plugin.ts:109`) |
| 404 `not_found`                       | Path mal escrito o con barra final                                                                                                    | Error de configuración: no reintentar                                                                                                                                                                                                                                                                                                                                                        |
| 415                                   | Falta o está mal `Content-Type` (inferencia, Fastify)                                                                                 | Bug: siempre mandar `application/json`                                                                                                                                                                                                                                                                                                                                                       |
| 429 `rate_limited` + `Retry-After: N` | Más de 60 requests autenticados en 10 min deslizantes (`rate-limit.ts:15-16`)                                                         | No mandar **nada** durante N segundos: cada intento cuenta (hallazgo 4)                                                                                                                                                                                                                                                                                                                      |
| 5xx / timeout / sin red               | Base caída, etc. Un fallo de `tx2` **no** da 5xx: el evento sale como `accepted` y lo reprocesa el sweeper (`events.ts:234-243`)      | Mantener la cola. Reintentar con los **mismos** `event_id` y nonce y timestamp nuevos, con backoff de 2 y 4 s (`FW/docs/spec.md` §4) y después en el próximo despertar. Es idempotente                                                                                                                                                                                                       |
| 3xx                                   | Un proxy redirige http→https (inferencia)                                                                                             | Error de configuración: el POST no sigue redirecciones                                                                                                                                                                                                                                                                                                                                       |

### 1.2 `POST /api/v1/devices/sync`

**Request** (`schemas.ts:14-20`). Las claves desconocidas se ignoran sin error (zod no estricto).

| Campo     | Tipo                                              | Regla                 | Qué hace el servidor                                                                                                                       |
|-----------|---------------------------------------------------|-----------------------|--------------------------------------------------------------------------------------------------------------------------------------------|
| `v`       | int ≥ 0, **obligatorio**                          | versión del set local | se compara con `!==` (`sync.ts:40`)                                                                                                        |
| `batt_mv` | int 0..65535, opcional                            | mV del pack           | guarda `battery_mv`; si es menor que `BATTERY_LOW_MV` (3500, `config.ts:130`) avisa `battery_low`, una vez por día (`sync.ts:55-57,77-79`) |
| `boot`    | int ≥ 0, opcional                                 | contador de arranques | **ignorado** (no se guarda)                                                                                                                |
| `fw`      | string 1..32 tras trim, opcional                  | versión del firmware  | guarda `fw_version` (`sync.ts:47`)                                                                                                         |
| `reason`  | `timer|alarm|button|change|boot`, **obligatorio** | motivo                | solo va al bus interno (`sync.ts:90`); otro valor da 400                                                                                   |

Ejemplo real (vector 1): `{"v":12,"batt_mv":4100,"boot":337,"fw":"1.0.0","reason":"timer"}`.

**Response** (`schemas.ts:98-103`, `sync.ts:95-100`). Las claves salen en este orden: `v`, `now`, `next_sync_s`, `alarms`.

- Con cambio (versión distinta), ejemplo real de `devices-api.test.ts:337-342` con reloj fijo `2026-09-21T15:00Z`: `{"v":1,"now":1790002800,"next_sync_s":3600,"alarms":[{"i":1,"t":"08:00","d":127,"p":0,"n":"rosa","a":1},{"i":2,"t":"20:00","d":127,"p":1,"n":"rosa 2","a":1}]}`
- Sin cambio: `{"v":0,"now":1790002800,"next_sync_s":3600}`. No viene la clave `alarms` (`devices-api.test.ts:204-207`).
- Con cambio y sin alarmas: `"alarms":[]`, que significa **borrar todo** (`devices-api.test.ts:196`).

**Efectos del sync**, todos en una transacción (`sync.ts:42-83`):

- Actualiza `last_seen_at`. **Solo el sync cuenta como latido**: los eventos no tocan `last_seen_at` (`repository.ts:184-193`; nada más lo escribe).
- Si la versión es igual, libera los alias provisorios (`sync.ts:51`, ADR 0027).
- Si estaba caído, avisa `device_back` (`sync.ts:68-76`).

### 1.3 `POST /api/v1/devices/events`

**Request** (`schemas.ts:54-67`): `{"events":[...]}`, con 1 a 100 eventos (`EVENTS_MAX_BATCH`, `schemas.ts:63`).

- Por convención, el firmware y el simulador usan 20 (`FW/src/config.h:42`; `B/scripts/lib/sim/device.ts:33`).
- El sobre de cada evento es `id` (string 1..128), `type` (string 1..32) y `ts` (int ≥ 0, en **segundos**). El resto de los campos queda como payload (`schemas.ts:54-60,91-94`).

Ejemplo real (`devices-api.test.ts:217-225`):

``` json
{"events":[
 {"id":"BATCH-1-1","type":"boot","ts":1758466000,"fw":"test-1.1"},
 {"id":"BATCH-1-2","type":"alarm_started","ts":1758466100,"alarm":1},
 {"id":"BATCH-1-3","type":"battery","ts":1758466200,"mv":3400},
 {"id":"BATCH-1-4","type":"telemetria_futura","ts":1758466300,"x":1},
 {"id":"BATCH-1-5","type":"battery","ts":1758466400}]}
```

**Response** (`schemas.ts:110-117`; `events.ts:247-253`). Real, de `devices-api.test.ts:231-240`:

``` json
{"ok":true,"accepted":["BATCH-1-1","BATCH-1-2","BATCH-1-3","BATCH-1-4","BATCH-1-5"],"duplicates":[],
 "rejected":[{"id":"BATCH-1-2","reason":"unknown_alarm"},{"id":"BATCH-1-5","reason":"invalid_payload"}],"v":0}
```

Si se reenvía el mismo lote, todo vuelve en `duplicates` y `rejected` queda vacío (`devices-api.test.ts:260-276`).

------------------------------------------------------------------------

## 2. HMAC exacto

**String canónico** (`hmac.ts:39-47`; spec `B/docs/spec.md:162`; ADR 0017:14-23):

    METHOD "\n" PATH "\n" TIMESTAMP "\n" NONCE "\n" sha256hex(BODY)
    X-Signature = lowercase_hex( HMAC-SHA256( key = 32 bytes crudos del secreto, msg = canonical ) )

| Parte     | Regla exacta                                                                                                                                                          |
|-----------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| METHOD    | en mayúsculas; el servidor también lo pasa a mayúsculas (`hmac.ts:41`; `B/tests/unit/hmac.test.ts:166-169`)                                                           |
| PATH      | pathname tal como lo ve Fastify, sin query ni host: `request.url.split('?')[0]` (`auth-plugin.ts:98`). Literalmente `/api/v1/devices/sync` o `/api/v1/devices/events` |
| TIMESTAMP | el mismo texto que va en `X-Timestamp`. El servidor firma `String(Number(x))` (`hmac.ts:43,116`), así que un cero a la izquierda da 401                               |
| NONCE     | 32 caracteres hex en minúscula (16 bytes aleatorios); con mayúsculas es 401 (`hmac.test.ts:231-238`)                                                                  |
| BODY      | bytes crudos tal cual se envían (`auth-plugin.ts:37,101`); no se reformatea. Body vacío: `e3b0c442…b855`                                                              |
| Separador | `\n` (0x0A), sin `\r`, sin salto final (`B/docs/hmac-test-vectors.md:36`)                                                                                             |
| Firma     | 64 caracteres hex en minúscula; con mayúsculas es rechazo (`hmac.ts:29,59`; `hmac.test.ts:210`). Se compara en tiempo constante (`hmac.ts:60-62`)                     |

- **Ventana de tiempo:** `|now − ts| ≤ 300` inclusive. 300 pasa y 301 falla (`hmac.ts:65-71`; `devices-api.test.ts:136-147`).
- **Nonce:**
  - Es único por `(device_id, nonce)` en la base (`schema.prisma:400`).
  - Se registra solo después de una firma válida y fuera de la transacción (`auth-plugin.ts:108-110`).
  - Se purga a los 1 día (`B/src/modules/watchdog/ops.ts:31`).
  - Consecuencias:
    - nonce nuevo y aleatorio en **cada** intento;
    - un nonce ya consumido (incluso por un request que después dio 400, 429 o 500) no se puede reusar;
    - no repetir nonces en al menos 24 h (con 128 bits aleatorios del RNG por hardware del ESP8266 alcanza; inferencia).
- **Orden de chequeos** (`auth-plugin.ts:67-120`; ADR 0017:25): headers → ventana → pastillero existe → descifrar secreto → firma → nonce → rate limit.
  - Un header repetido cuenta como faltante (`hmac.ts:86-90`; `hmac.test.ts:270`).
- **Rate limit:** 60 cada 10 min por `device_code`, después de autenticar. Se implementa en Postgres contando nonces, incluido el request actual (`rate-limit.ts:8-10,15-16,90-130`; `server.ts:98-106`).
  - ADR 0017:26 dice "en memoria"; quedó superada por ADR 0023 y por el código.
  - Un despertar normal usa 2 requests (`FW/docs/spec.md` §8).
- **Identificación del dispositivo:**
  - `X-Device-Id` es el `device_code` exacto, sin normalizar (`repository.ts:166-168`), `VARCHAR(16)` (`schema.prisma:99`).
  - Formato `PB-` más 6 caracteres de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, sin O/0/I/1 (`B/src/shared/ids.ts:10-16`).
  - Los ejemplos `PB-0001A2` (spec §7) y `PB-TEST01` (vectores) **no son códigos válidos**: solo ilustran.
- **Secreto:**
  - Son 32 bytes de `randomBytes` (`B/src/shared/crypto.ts:14,19-21`).
  - En el servidor se guarda como `iv(12)‖tag(16)‖ct(32)` con AES-256-GCM bajo `DEVICE_SECRET_KEK` (`crypto.ts:27-31`).
  - Se entrega **una sola vez** en hex de 64 caracteres (`B/src/modules/devices/provisioning.ts:31,73`).
  - Si la KEK no coincide, el pastillero recibe 401 (`auth-plugin.ts:79-92`). **Al migrar la base a AWS hay que llevar la misma KEK**, o rotarla con `scripts/rotate-kek.ts` (`B/src/modules/devices/rotate-kek.ts:38-42`).

**Vectores de prueba**, con secreto `0x42 × 32` (`B/docs/hmac-test-vectors.md`; `hmac.test.ts:109-142`). Los 3 los verifiqué con `openssl` y coinciden.

| \#  | path                     | ts         | nonce                              | body                                                                        | sha256(body)                                                       | X-Signature                                                        |
|-----|--------------------------|------------|------------------------------------|-----------------------------------------------------------------------------|--------------------------------------------------------------------|--------------------------------------------------------------------|
| 1   | `/api/v1/devices/sync`   | 1758470400 | `00112233445566778899aabbccddeeff` | `{"v":12,"batt_mv":4100,"boot":337,"fw":"1.0.0","reason":"timer"}`          | `dc0863ecd572d143eef1642526fe8c4114c9c03f5b2cc4200a28465230d5a8dd` | `01ca6f5cf80983f0abbcfc1a24cab936e4f6851a64e4aac3658e0cabe7112e04` |
| 2   | `/api/v1/devices/events` | 1758470401 | `ffeeddccbbaa99887766554433221100` | `{"events":[{"id":"PB-TEST01-1-1","type":"button_press","ts":1758470000}]}` | `3f96f6ee21672f7742d6f98aacee3030e6d4bc74e7838e14aac48c1f6e075f49` | `d9ac2a398e81f251662dd8038e9b8187bda00fe3d37598475a7a6d3090a6da76` |
| 3   | `/api/v1/devices/sync`   | 1758470402 | `0123456789abcdef0123456789abcdef` | (0 bytes)                                                                   | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | `218f503b77bf088045ca8ba87c858f10dd9459ab8701066bfb3a53bfea9c3c24` |

El vector 3 sirve solo para validar el hash del body vacío: un sync real con body vacío autentica pero devuelve 400 por zod.

Firma en el ESP8266 con BearSSL del core (inferencia: es la API estándar de BearSSL):

``` cpp
br_sha256_context s; br_sha256_init(&s); br_sha256_update(&s, body, len); br_sha256_out(&s, h); // -> hex minúscula
br_hmac_key_context kc; br_hmac_key_init(&kc, &br_sha256_vtable, secret32, 32);
br_hmac_context hc; br_hmac_init(&hc, &kc, 0); br_hmac_update(&hc, canon, clen); br_hmac_out(&hc, mac32);
```

------------------------------------------------------------------------

## 3. Set compacto de alarmas (respuesta de sync)

**Reglas del set** (`compact.ts:12-27`; ADR 0016:37-39; `B/src/modules/alarms/types.ts:44-51`):

- Solo viajan las alarmas **activas**.
- Ordenadas por `i` ascendente.
- Las claves salen en el orden `i, t, d, p, n, a`.

| Campo | Tipo             | Rango y codificación                                                                                                                                                                                                                                                     | Fuente                                                                            |
|-------|------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------|
| `i`   | int              | `local_id` real, de 1 a 32767 (smallint). Es monotónico, nunca se reusa y no es consecutivo después de borrados                                                                                                                                                          | `B/src/modules/alarms/local-id.ts:10,30-43`; ADR 0011:15-26                       |
| `t`   | string `"HH:MM"` | `^([01]\d|2[0-3]):([0-5]\d)$`. Es la hora de pared local en `device.tz` (default `America/Argentina/Buenos_Aires`, UTC−3 sin horario de verano)                                                                                                                          | `schemas.ts:10,25`; spec.md:98                                                    |
| `d`   | int 1..127       | bitmask con **bit 0 = lunes … bit 6 = domingo**. Lu=1, Ma=2, Mi=4, Ju=8, Vi=16, Sa=32, Do=64; lunes a viernes = 31; fin de semana = 96; todos = 127. Una alarma activa nunca llega con 0. Desde C `tm_wday` (0 = domingo): `bit = 1 << ((tm_wday + 6) % 7)` (inferencia) | `B/src/modules/alarms/days.ts:1-14,42-53`                                         |
| `p`   | 0 o 1            | 0 = día, 1 = noche. El bot lo deriva con corte `PERIOD_CUTOFF_HOUR` = 15 (antes de las 15:00 es día); la persona puede corregirlo                                                                                                                                        | `B/src/modules/alarms/period.ts:10-20`; `config.ts:125`                           |
| `n`   | string 1..24     | ASCII imprimible 0x20–0x7E, sin acentos (ñ → n), espacios colapsados. Si queda vacía viaja `"Pastilla"`. Si dos etiquetas coinciden al truncar, la segunda lleva sufijo `" 2"`, `" 3"`… El bot guarda las etiquetas en minúscula. El JSON puede traer `\"` y `\\`        | `B/src/modules/alarms/label.ts:9,15-17,42,48-58,75-93`; `devices-api.test.ts:341` |
| `a`   | 0 o 1            | **siempre 1** hoy (reservado para una futura "pausa")                                                                                                                                                                                                                    | `compact.ts:25`; ADR 0016:38                                                      |

- **Frecuencia:** no viaja.
  - `every_other_day` con su `anchor_date` no entra en el contrato (spec.md:123).
  - El bot rechaza "día por medio" (`B/src/modules/conversation/reducer.ts:612-616`).
  - El planner lo ignora (`B/src/modules/occurrences/planner.ts:30-31`).
  - Las alarmas creadas desde el pastillero siempre son `weekly` (`events.ts:149`).
  - Si alguna vez existiera una `every_other_day`, viajaría con su `d`, que puede ser 0, porque `compact.ts` no filtra por frecuencia (`B/src/modules/alarms/validation.ts:56-68`). El firmware debería ignorar `d = 0`.
- **Tampoco viajan** `quantity` ni `group_id`. "Cada X horas" llega como varias alarmas con horas concretas (`B/src/modules/alarms/expansion.ts:9-13`).
- **Versión `v`:** columna `Int`, int32 (`schema.prisma:104`). Sube +1 en cada cambio, venga del bot o de un `local_change` (`repository.ts:290-300`). El firmware la guarda tal cual, **aunque sea menor** que la local (base restaurada o `reset-device`). Nunca la incrementa por su cuenta.
- **Tope de alarmas:**
  - `local_change` acepta hasta 32 (`MAX_ALARMS_PER_DEVICE`, `schemas.ts:34,80`) y el firmware usa 32 (`FW/src/config.h:44`).
  - **El bot no tiene tope:** esa constante solo se usa en `schemas.ts`.
  - Es una brecha: un sync podría traer más de 32 alarmas y el dispositivo no podría devolverlas en un `local_change`.

**Tamaños** (calculados con `JSON.stringify`, que es lo que serializa Fastify sin schema de respuesta):

| Payload                                                                           | Bytes         |
|-----------------------------------------------------------------------------------|---------------|
| sync sin cambios                                                                  | 44            |
| sync con `alarms: []`                                                             | 56            |
| sync típico con 4 alarmas                                                         | 280           |
| 1 alarma en el peor caso (`i` = 32767, `n` de 24)                                 | 74            |
| sync con 32 alarmas, `n` = 24 ASCII, `v` int32 máximo                             | 2.463         |
| sync con 32 alarmas, `n` todo con escapes (`"`)                                   | 3.231         |
| request de sync típico                                                            | 64            |
| request de events con 20 × `alarm_started`                                        | 1.623         |
| request de events con 1 `local_change` de 32 alarmas (`n` = 24 / `n` = 60)        | 2.508 / 3.660 |
| respuesta de events con 20 aceptados                                              | 472           |
| respuesta de events con 20 aceptados y 20 rechazados                              | 1.522         |
| respuesta de events con 100 aceptados y 100 rechazados (lote máximo del servidor) | 7.644         |
| headers de respuesta (estimado, inferencia)                                       | ~350–600      |

**Recomendación para unos 40 KB de heap:**

- Buffer de body de 4 KB para requests y respuestas con lotes de 20.
- Arena de ArduinoJson de unos 6 KB para un sync de 32 alarmas (estimado; el arena actual de events es de 4096, `FW/src/core/events_response.h:17`). O parsear desde el stream.
- Si hay TLS, sumar unos 20–25 KB de BearSSL (inferencia), lo que deja el margen muy justo.

------------------------------------------------------------------------

## 4. Eventos

| `type`          | Campos además de `id`, `type`, `ts`                                                                                 | Efecto en el servidor                                                                                                                                                                              | Fuente                                                                                                                      |
|-----------------|---------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------|
| `alarm_started` | `alarm`: int 1..32767 (`local_id` o provisorio)                                                                     | Busca la ocurrencia por `ts` a ±20 min; si no hay, la crea en el slot más cercano. Pasa a `ringing`, avisa `ringing` al titular (TTL 600 s) y agenda el fallback a +5 min **desde que se procesa** | `schemas.ts:70-76`; `B/src/modules/occurrences/service.ts:56-104,195-201`; `B/src/modules/occurrences/matching.ts:11,48-60` |
| `missed`        | `alarm`                                                                                                             | Pasa a `missed` (origen device) y avisa al cuidador o al titular. Se manda a 180 s de empezar a sonar, aunque siga sonando                                                                         | `B/src/modules/occurrences/state-machine.ts:72-83`; spec.md:147                                                             |
| `confirmed`     | `alarm`                                                                                                             | Pasa a `confirmed`, o a `confirmed_late` si ya estaba `missed` (avisa `late_confirmed`)                                                                                                            | `state-machine.ts:85-102`                                                                                                   |
| `button_press`  | ninguno (`{}`)                                                                                                      | Confirma el pairing pendiente (§8); si no hay, no hace nada                                                                                                                                        | `schemas.ts:77`; `events.ts:102-106`                                                                                        |
| `local_change`  | `base_v` int ≥ 0; `alarms`: hasta 32 alarmas compactas (`i` 0..32767, `t`, `d` 0..127, `p` 0/1, `n` 1..60, `a` 0/1) | Ver §5                                                                                                                                                                                             | `schemas.ts:23-30,78-81`                                                                                                    |
| `battery`       | `mv` int 0..65535 (**obligatorio**)                                                                                 | Actualiza `battery_mv`. **No** dispara `battery_low`: eso solo pasa en el sync                                                                                                                     | `events.ts:108-110`; `sync.ts:55-57`                                                                                        |
| `boot`          | `fw` string 1..32, opcional                                                                                         | Actualiza `fw_version`. Campos extra como `dropped` se guardan y se ignoran                                                                                                                        | `schemas.ts:83`; `events.ts:112-116`                                                                                        |
| desconocido     | lo que sea                                                                                                          | Se guarda, se loguea y figura en `accepted` sin efecto                                                                                                                                             | `events.ts:315-318`; ADR 0005                                                                                               |

- **Formato de `event_id`:**
  - El servidor solo exige que sea un string de 1 a 128 caracteres, **único global** (`schema.prisma:266`).
  - La convención es `${device_code}-${boot}-${seq}` (spec.md:190; `FW/docs/spec.md:161`; simulador `device.ts:710-714`; `FW/src/core/event_id.h:5-7`).
  - `boot` es un contador persistido que no puede volver atrás; `seq` arranca en 1 en cada boot.
  - Recomendación (inferencia): si falta `/counters.json`, sembrar `boot` con algo único (época de NTP o 32 bits aleatorios) para no repetir ids después de borrar la flash.
- **Idempotencia** (`events.ts:208-254`; `repository.ts:228-234`):
  - Cada evento hace `INSERT … ON CONFLICT DO NOTHING` y se confirma (tx1). Si ya existía, va a `duplicates`.
  - Después se procesa en su propia transacción (tx2).
  - Si tx2 falla por algo inesperado, el evento igual sale `accepted` y lo reprocesa el sweeper cada minuto, hasta 10 intentos (`events.ts:45-47,237-242,390-430`).
  - Un `AppError` del handler o un payload inválido marcan el evento como procesado y lo ponen en `rejected` (`events.ts:322-353`).
- **Motivos posibles en `rejected`:**
  - `invalid_payload`
  - `unknown_alarm` (`service.ts:51-53`)
  - `invalid_local_id`, `duplicate_local_id`, `invalid_time`, `invalid_days`, `no_days`, `invalid_label`, `alarm_overlap` (`local-change.ts:141-183`)
  - `local_id_exhausted` (`local-id.ts:13-22`)
- **Orden:** el servidor procesa en el orden del array, de a un evento por vez. **Nunca reordenar la cola.** El lote `[local_change(i=30001), alarm_started(alarm=30001)]` depende de ese orden (`B/tests/integration/provisional-alias.test.ts:106-139`).
- **Qué sacar de la cola:** todo id que aparezca en `accepted`, `duplicates` o `rejected`. Un `rejected` también figura en `accepted`. Si la respuesta trae un `v` distinto del local, hacer sync en el mismo despertar (`FW/docs/spec.md:159`; `device.ts:830,843-848`).
- **Latencia que exige el servidor:**
  - `alarm_started` tiene que llegar antes de 10 min desde la hora programada. Si no, la ocurrencia pasa a `unknown` y se avisa `device_unreachable` (spec.md:149).
  - `confirmed` tiene que llegar antes de 5 min desde que se procesó `alarm_started`. Si no, el servidor marca `missed` y después llega como `confirmed_late` (spec.md:148).
  - Por eso los eventos se envían **en el momento**, no con el sync horario.
- **`ts` de los eventos de toma:**
  - Determina con qué ocurrencia se empareja.
  - Una confirmación hecha más de 12 h después se asociaría al slot de otro día. `nearestSlot` no mira el bitmask de días (`matching.ts:48-60`; inferencia por lectura del código).
  - Siempre en segundos: si se mandan milisegundos, la fecha cae en el año 58000.

------------------------------------------------------------------------

## 5. `local_change` e ids provisorios

**Qué manda el dispositivo** (spec.md:204; ADR 0016; ADR 0020:25-27):

- **Un solo** evento al salir del modo configuración guardando. Nunca uno por tecla.

- `base_v` = la `v` local.

- `alarms` = **el set completo de activas**. Las existentes van con su `i` real y `n` exactamente como llegó. Las nuevas van con `i` provisorio.

- Ejemplo (adaptado de `B/tests/integration/devices-api.test.ts:315-326`):

  ``` json
  {"events":[{"id":"PB-ABC234-12-3","type":"local_change","ts":1790002900,"base_v":4,
    "alarms":[{"i":1,"t":"08:30","d":127,"p":0,"n":"rosa","a":1},
              {"i":30000,"t":"21:00","d":31,"p":1,"n":"Pastilla","a":1}]}]}
  ```

**Ids provisorios:**

- Van de 30000 a 32767 (el tope sale de `schemas.ts:24,70`).
- No se repiten dentro del set hasta que un sync reemplace el set.
- Regla robusta (inferencia): `next = max(30000, mayor provisorio del set actual + 1)`, y volver a 30000 **solo** cuando llega un `alarms` nuevo, como hace el simulador (`device.ts:799`).

**Qué hace el servidor** (`local-change.ts:56-128`; `events.ts:118-203`):

1.  Valida el set entero antes de escribir (`local-change.ts:135-186`): ids sin repetir, `t` válida, `d` 0..127, activa con `d ≠ 0`, etiqueta no vacía de hasta 60 caracteres, sin dos activas a la misma `t` con días que se solapan.
    - Si algo falla, el evento se guarda, **no se aplica**, sale en `rejected` y `v` no cambia (`devices-api.test.ts:421-443`).
2.  Resuelve cada `i`:
    - primero por `local_id`;
    - si no, por el alias `provisional_id` de una alarma activa cuyo id real **no** venga en el set (ADR 0027; `local-change.ts:68-76,84`).
3.  Si la alarma existe, actualiza `t`, `d`, `p` y `active = a`.
    - Si `n` es "la misma pastilla" que la etiqueta corta derivada (sin contar mayúsculas, acentos ni artículo inicial), conserva la etiqueta larga.
    - Si no, guarda `n` normalizado (`local-change.ts:86-99`; `label.ts:23-32`).
    - **El firmware nunca debe truncar `n` al ancho del LCD al guardarlo**: si lo devuelve truncado, pisa la etiqueta de la persona. Ver también el hallazgo 6.
4.  Si el `i` es desconocido y `a = 1`, crea la alarma con un `local_id` fresco y guarda `provisional_id = i`. Si es desconocido con `a = 0`, lo ignora (`local-change.ts:105-113`).
5.  Las activas del servidor que no vienen en el set se desactivan. Nunca se borran (`local-change.ts:117-119`).
6.  Si `base_v` es más vieja que la del servidor, gana igual el cambio local (solo queda un log, `events.ts:125-130`).
7.  Orden de escritura, en una transacción:
    - liberar alias viejos;
    - desactivar las que se van y las que se mueven;
    - actualizar;
    - crear;
    - subir `v` +1;
    - auditar;
    - replanificar;
    - avisar `local_change` a **todos** los links, un aviso por evento (`events.ts:134-191`).
    - Cada `local_change` manda un mensaje por WhatsApp o Telegram: no emitirlo si el set no cambió (inferencia).

**Respuesta y adopción del id real:**

- La respuesta trae `accepted: [id]` y el `v` nuevo (`devices-api.test.ts:330-334`).
- El firmware ve que `v` no coincide, hace sync y recibe el set con los ids **reales**, con etiquetas que pueden venir desduplicadas ("rosa 2") (`devices-api.test.ts:337-342`).
- El firmware **reemplaza el set entero**. El servidor no manda un mapeo provisorio → real.
- **Vida del alias** (ADR 0020; ADR 0027:25-36). Hasta que se libera, los eventos de toma con el provisorio siguen funcionando por alias (`B/src/modules/occurrences/repository.ts:128-141`). El alias se libera cuando:
  - un `local_change` trae el id real de esa alarma (`local-change.ts:74-76`), o
  - llega un sync con la versión al día (`sync.ts:51`).
- **Reglas que se desprenden** (inferencia):
  - Vaciar la cola de eventos **antes** de cada sync, como hace el simulador: `flush` y después `sync` (`device.ts:210-211`, `233-234`…).
  - Si llega un set nuevo mientras suena una alarma con id provisorio, remapear la alarma en curso al id real (por `t` + `d`) antes de mandar `missed` o `confirmed`. Si no, un sync posterior al día libera el alias y la confirmación cae como `unknown_alarm`.
  - Si un `local_change` vuelve en `rejected`, el dispositivo quedó divergente. Para forzar que baje el set del servidor, mandar un sync con un `v` distinto del real (por ejemplo `4294967295`): el servidor compara con `!==` (`sync.ts:40`).

------------------------------------------------------------------------

## 6. Campos de control

| Campo                                | Dónde                 | Qué hace el dispositivo                                                                                                                                                                                                                                                         |
|--------------------------------------|-----------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `v` (respuesta de sync)              | `sync.ts:96`          | Si viene `alarms`, guardar `v` y el set de forma atómica en flash. Si no, ya coincide                                                                                                                                                                                           |
| `alarms`                             | `sync.ts:82,99`       | Si está presente, **reemplazar todo** (un array vacío borra todo) y reiniciar el contador de provisorios                                                                                                                                                                        |
| `now`                                | `sync.ts:97`          | Época UTC en segundos del servidor. Es la referencia de hora: corregir si el desfase supera 5 s (`FW/docs/spec.md:79`), compensando más o menos RTT/2 (inferencia). Sin DS3231 es la fuente principal junto con NTP                                                             |
| `next_sync_s`                        | `sync.ts:98`          | `SYNC_INTERVAL_MIN` × 60, default 3600 (`config.ts:126`). **Sincronizar como mucho a ese intervalo**: el heartbeat avisa `device_down` con `last_seen_at` de más de 3 × intervalo, o sea 3 h (`B/src/modules/watchdog/heartbeat.ts:31`; `config.ts:129`), y solo el sync cuenta |
| `v` (respuesta de events)            | `events.ts:246-253`   | Si difiere de la local, hacer sync ya                                                                                                                                                                                                                                           |
| `ok`                                 | siempre `true` en 200 | Ignorar                                                                                                                                                                                                                                                                         |
| `accepted`, `duplicates`, `rejected` | ver §4                | Sacarlos de la cola; loguear `rejected` con su `reason`                                                                                                                                                                                                                         |
| `Retry-After`                        | `app.ts:75-77`        | Silencio total por N segundos                                                                                                                                                                                                                                                   |
| `x-request-id`                       | `app.ts:60`           | Loguearlo por serie para soporte                                                                                                                                                                                                                                                |
| `Date` (inferencia)                  | Node                  | Respaldo de hora cuando hay 401 por reloj                                                                                                                                                                                                                                       |

No hay comandos del servidor: el servidor nunca ordena sonar (spec.md:21). Tampoco hay OTA, ni zona horaria, ni corte día/noche en el contrato.

------------------------------------------------------------------------

## 7. Provisioning

- **Cómo nace un pastillero:** se genera el código, un secreto de 32 bytes, el secreto se cifra con la KEK y se audita (`provisioning.ts:42-73`). Hay dos caminos:
  - `npm run provision:device -- [--tz …] [--code PB-XXXXXX] [--json]`, que imprime código, secreto hex y zona **una sola vez** (`B/scripts/provision-device.ts:14,51-72`).
  - `POST /admin/provision` con `Authorization: Bearer ADMIN_TOKEN` y `Accept: application/json`, que responde `201 {"deviceCode","secretHex","tz"}` (`B/src/modules/admin/routes.ts:43-48,183-200`; spec.md:351).
- **Estado inicial:** `alarms_version` = 0, `next_local_id` = 1 (`schema.prisma:104,107`).
  - El primer sync con `v: 0` no trae `alarms`.
  - Si la flash conserva una `v` de otro backend (por ejemplo el docker local), el servidor responde `alarms: []` y el dispositivo queda limpio.
- **Si se pierde el secreto:** no se puede recuperar.
  - `reset-device` conserva código y secreto (`B/scripts/reset-device.ts:14-16`).
  - `--code` solo sirve para un código que todavía no existe en la base (`provisioning.ts:46-55`).
- **Qué tiene que tener grabado el firmware** (lista mía, basada en `FW/docs/spec.md` §9 y §12 más el contrato):
  - `device_code`;
  - el secreto (32 bytes o 64 caracteres hex);
  - URL base del servidor (esquema, host, puerto; el path `/api/v1/devices` es fijo);
  - credenciales de Wi-Fi (portal);
  - offset de zona −180 (`FW/src/config.h:27`);
  - corte día/noche 15, para las alarmas creadas en el pastillero;
  - inicio de provisorios 30000;
  - contadores persistentes `boot` (nunca vuelve a 0) y `next_provisional_id`;
  - el set y `v`;
  - `fw` de hasta 32 caracteres;
  - si hay TLS, la CA raíz como trust anchor (`FW/docs/spec.md:253`).
  - El secreto queda en claro en la flash: con USB se puede leer. Es aceptable para un prototipo (inferencia).

------------------------------------------------------------------------

## 8. Botón y vinculación con un contacto

1.  Un número desconocido le escribe al bot, el bot pide el código, y con un código válido se crea un `pairing` pendiente de **10 min** (`B/src/modules/conversation/commands.ts:54,146-158`).
    - Hay uno solo abierto por pastillero (ADR 0010).
    - El bot dice "Ahora apretá el botón del pastillero una vez… Tenés 10 minutos" (`B/src/texts/es-AR.ts:203-204`; repregunta en `:337`).
2.  El dispositivo manda `{"id":…,"type":"button_press","ts":…}` sin otros campos. Es una pulsación de CONFIRMAR **fuera de una alarma**: durante una alarma, la misma pulsación es `confirmed`.
3.  En la transacción del evento, el servidor (`B/src/modules/conversation/service.ts:493-540`):
    - cierra los pairings vencidos;
    - toma el pendiente con `expires_at > ahora del servidor`;
    - crea el `channel_link` y confirma el pairing;
    - deja la conversación en `awaiting_consent`;
    - encola el consentimiento por el outbox.
4.  **La ventana se mide con la hora de recepción del servidor (`ctx.now`), no con el `ts` del evento** (`events.ts:104`). En la práctica:
    - el `button_press` tiene que **llegar** al servidor dentro de los 10 min, así que se envía en el acto;
    - un `button_press` viejo que estaba en la cola, si llega justo mientras hay un pairing pendiente, lo confirma (riesgo menor; inferencia).
5.  Sin pairing pendiente no tiene efecto: solo un log de debug (`events.ts:105`).

------------------------------------------------------------------------

## 9. Supuestos del contrato que chocan con el hardware armado

| \#  | Supuesto del contrato o la spec                                               | Dónde                                                         | Hardware real                                                                                                                                | Impacto y qué hacer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
|-----|-------------------------------------------------------------------------------|---------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1   | Hora del DS3231; `now` "permite corregir el DS3231"; "no se usa NTP"          | spec.md:11,184; `sync.ts:16`; `FW/docs/spec.md:78-79`         | **No hay reloj con pila**                                                                                                                    | Al encender con la llave, o tras un brownout, no hay hora. Firmar requiere ±300 s y el 401 no trae `now`, así que queda trabado. **Solución sin cambiar el contrato:** NTP al arrancar (`configTime`, UTC), respaldo con el header `Date` de cualquier respuesta, y `now` como corrección. No sonar ni firmar sin hora válida. Durante el deep sleep, estimar la hora con la duración dormida guardada en memoria RTC. El reloj interno del ESP deriva bastante (medirlo en banco; inferencia)                                                   |
| 2   | Despertar por botón y por INT del DS3231 vía RST; un solo botón en D6         | `FW/docs/spec.md:40-50`; `FW/src/config.h:10-15`              | Solo D0→RST (temporizador). CONFIRMAR en **D3/GPIO0**, que es pin de arranque (manual: "si queda apretado al encender, la placa no arranca") | En deep sleep se pierden las pulsaciones: no se puede vincular ni configurar. Si se aprieta CONFIRMAR justo cuando el temporizador despierta la placa, arranca en modo flash y queda colgada hasta un ciclo de energía (inferencia por el strapping del ESP8266). Hace falta una política de "despierto escuchando" (por ejemplo tras encender, alrededor de cada alarma y en modo configuración) y quizá ajustar el texto del bot para el pairing (`es-AR.ts:203-204`)                                                                          |
| 3   | Alarma 1 del DS3231 para sonar a la hora                                      | `FW/docs/spec.md` §5                                          | Solo el temporizador del deep sleep, que es impreciso                                                                                        | Despertar unos minutos antes, sincronizar o tomar hora por NTP, y esperar despierto hasta el minuto. `alarm_started` tiene que llegar en menos de 10 min (§4)                                                                                                                                                                                                                                                                                                                                                                                    |
| 4   | 14 LEDs de casilla por PCF8574; `p` y el día prenden la casilla               | spec.md:11,121; `FW/docs/spec.md:32`                          | LCD 16×2 más LED rojo y LED verde                                                                                                            | No rompe el contrato: `p` y el día local se muestran como texto ("LUNES NOCHE"). El manual ya prevé que la pantalla muestre el compartimento                                                                                                                                                                                                                                                                                                                                                                                                     |
| 5   | `n` de hasta 24 caracteres                                                    | `label.ts:9`                                                  | LCD de 16 columnas                                                                                                                           | Truncar o desplazar **solo al mostrar**. Guardar y devolver los 24 completos (§5.3). En la ROM A00 del HD44780, `\` se ve como ¥ y `~` como → (inferencia)                                                                                                                                                                                                                                                                                                                                                                                       |
| 6   | Edición local "pendiente de interfaz"; un solo botón                          | `FW/docs/spec.md:185-189`                                     | DÍA y HORA ocultos: los dos 3 s entran en configuración; salir guardando, o 60 s sin tocar sale sin guardar                                  | Encaja con el contrato: un `local_change` al guardar y ninguno al vencer. Pero la interfaz no permite escribir etiqueta y `n` es obligatoria: usar una por defecto (por ejemplo "Pastilla", `label.ts:42`), calcular `p` con corte 15, y **validar localmente** solapamiento, días ≠ 0 y hasta 32 alarmas, porque si no el servidor rechaza el set entero. El portal Wi-Fi por pulsación larga no está definido en el manual: hay que fijar el gesto                                                                                             |
| 7   | Suena "sin tope" hasta el botón                                               | spec.md:146; `FW/docs/spec.md` §7                             | El manual dice "se apaga sola y queda como 'sin confirmar'"                                                                                  | Es una decisión de producto. Contrato: mandar igual `missed` a los 180 s. Después de que se apaga, una pulsación es `button_press`, no `confirmed`: no hay `confirmed_late` y podría cerrar un pairing pendiente                                                                                                                                                                                                                                                                                                                                 |
| 8   | HTTP sin TLS (firmware) frente a "cifrado en tránsito" y admin solo por HTTPS | `FW/platformio.ini:41`; `FW/docs/spec.md:253`; spec.md:26,351 | Despliegue en AWS                                                                                                                            | \(a\) TLS con BearSSL: unos 20–25 KB de heap más (inferencia), con margen justo frente a unos 40 KB. (b) Listener HTTP solo para `/api/v1/devices/*`: el HMAC da autenticidad, integridad y protección contra replay, pero etiquetas y horarios (dato de salud) viajan en claro. En cualquier caso el proxy (ALB, CloudFront, API Gateway) tiene que **no reescribir el path** (un prefijo de stage rompe la firma), **no tocar el body**, **reenviar los `X-*`** (CloudFront no los reenvía por defecto; inferencia) y **no redirigir** el POST |
| 9   | Zona horaria del dispositivo                                                  | `schema.prisma:112`                                           | —                                                                                                                                            | `device.tz` no viaja en el contrato y el firmware usa −180 fijo. Funciona en Argentina (sin horario de verano); se rompe solo si se cambia `tz` en el servidor                                                                                                                                                                                                                                                                                                                                                                                   |
| 10  | Divisor de batería 220k/100k; umbral 3500 mV "a ajustar"                      | `FW/docs/spec.md` §3; spec.md:395; `config.ts:130`            | 100k/27k más el divisor propio de la placa; con USB enchufado la lectura no es del pack                                                      | Calibrar contra multímetro y reportar **mV del pack** en `batt_mv` del sync, que es el único que dispara `battery_low`                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 11  | El contador `boot` en LittleFS nunca vuelve atrás                             | `FW/docs/spec.md:161`                                         | Prototipo que se reprograma seguido                                                                                                          | Un "erase flash" al reprogramar reinicia `boot`, los ids se repiten y se pierden eventos en silencio (hallazgo 2). Sembrar `boot` de forma única                                                                                                                                                                                                                                                                                                                                                                                                 |
| 12  | Llave basculante de encendido                                                 | fotos                                                         | Cada apagado es un arranque en frío y se pierde la memoria RTC                                                                               | Mandar evento `boot`. Se pierde la alarma que estaba sonando (límite conocido, ya modelado en el simulador `powerCut`, `device.ts:387-408`). Más el punto 1 (hora)                                                                                                                                                                                                                                                                                                                                                                               |

**Brechas del lado del servidor para resolver antes del firmware** (ninguna rompe lo ya construido):

- \(a\) Tope de 32 alarmas activas en el bot.
- \(b\) Unificar la derivación de etiquetas entre `compact.ts:14` y `local-change.ts:77`.
- \(c\) Opcional: usar el `ts` del `button_press`, o descartar los que estén vencidos.
- \(d\) Opcional: mandar `tz` u offset en el sync.

Archivo: `01-contrato-dispositivo-servidor.md`
