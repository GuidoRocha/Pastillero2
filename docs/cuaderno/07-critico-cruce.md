# Informe del crítico: contradicciones, verificación y huecos

En esta página

1.  [0. Resumen](07-critico-cruce.md)
2.  [1. Contradicciones entre informes](07-critico-cruce.md)
3.  [2. Las 10 afirmaciones de mayor riesgo](07-critico-cruce.md)
4.  [3. Huecos que ningún informe cubrió](07-critico-cruce.md)
5.  [4. Decisiones de diseño, priorizadas](07-critico-cruce.md)
6.  [5. Preguntas para el dueño](07-critico-cruce.md)

**Prefijos de ruta**

- `B/` = `C:\Users\Botmaker\Claude\Projects\Pastillero\Pastillero\` (backend)
- `FW/` = `C:\Users\Botmaker\Claude\Projects\Pastillero\PastilleroFirmware\`
- `M:` = línea de [`C:\Users\Botmaker\AppData\Local\Temp\claude\C--Users-Botmaker-Claude-Projects-Pastillero\4f85f03b-d55c-4614-9a03-eec60ff15f3b\scratchpad\manual\manual.txt`](manual-armado.md)

**Método.** No modifiqué nada del repo. Usé:

- `cat`, `sed`, `grep` y `diff` sobre el código;
- `openssl` para recalcular los vectores HMAC 1 y 2 (coinciden);
- un `awk` sobre `B/.env` que imprime solo el nombre de cada variable y "CON VALOR" o "VACIA";
- fuera del repo: `Get-PnpDevice` para ver los puertos serie, `command -v` y `ls` para ver qué herramientas hay instaladas, y `find *.ino` en Downloads, Documents y Claude.

También corrí `docker version`, que no devolvió nada; no levanté contenedores. El único archivo que escribí es un temporal en el scratchpad para hacer el diff de §7.

------------------------------------------------------------------------

## 0. Resumen

1.  **Contrato:** las 10 afirmaciones críticas están VERIFICADAS contra el código (§2). Ninguna corrección cambia el contrato, pero hay cuatro matices que cambian la implementación.
2.  **Correcciones a los informes (§1):**
    - la ventana de ±20 min del matching **no es un corte duro**;
    - `src/main.cpp` no produce un corto; los firmwares de banco que hacen `beep` sí;
    - el "RC de DÍA/HORA a RST" del simulador no funciona contra los 470 Ω;
    - la copia del contrato en el firmware es idéntica a la del backend.
3.  **Huecos nuevos más graves (§3):**
    - el firmware no tiene dónde guardar la URL del servidor;
    - en esta PC no hay con qué flashear: no está PlatformIO ni Arduino IDE (el CH340 sí aparece, en COM4);
    - el servidor acepta cualquier `ts ≥ 0`, así que un evento sin hora válida se asocia a una toma equivocada sin dar error;
    - solo quedan libres GPIO1/GPIO3, que son la consola serie;
    - TLS también necesita la hora.
4.  **Decisiones que bloquean, en este orden:** fuente de hora → modelo de sueño → transporte y dominio → fin de la alarma → mapa de gestos (§4).
5.  **`.env`:** `TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY` y `GROQ_API_KEY` tienen valor. `TELEGRAM_WEBHOOK_SECRET`, `PUBLIC_BASE_URL` y `SENTRY_DSN` están vacías. No existen `OPS_ALERT_*` ni `BACKUP_*` (§5).

------------------------------------------------------------------------

## 1. Contradicciones entre informes

| \#  | Tema                                                       | Qué dice cada informe                                                                                                                                                                                                                                              | Verdad en el código                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
|-----|------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1   | **Matching ±20 min**                                       | *Firmware* §2 dice "solo matchea eventos a ±20 min… un tope de ~20 min es coherente". *Hardware* §2 tiene una columna "supera los ±20 min del matching". *Contrato* §4 y *simulador* §3 dicen que fuera de la ventana se crea la ocurrencia en el slot más cercano | Tienen razón contrato y simulador, y es todavía más laxo (ver el detalle debajo de la tabla). El límite efectivo es ±12 h                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2   | **`main.cpp` peligroso** (firmware §9.1, hardware §0.2)    | Dicen que configura GPIO13 como salida y eso es peligroso                                                                                                                                                                                                          | **Corregido en parte.** `FW/src/main.cpp:12-13` lo pone como OUTPUT en **LOW**: apretar HORA une bajo con masa y no circula corriente. El corto aparece donde GPIO13 va a **HIGH**: `FW/bench/common/bench.cpp:117-121` (`buzzer(true)`/`beep`), que usan `bench/buzzer/main.cpp:41,48,63,82`, `bench/wake_button/main.cpp:27-38`, `bench/wake_rtc/main.cpp:87` y `bench/wake_timer/main.cpp:25`. La conclusión "no flashear nada del repo" sigue en pie: además `bench.cpp:38` deja el buzzer real (GPIO14) como entrada flotante, y todos leen DÍA (GPIO12) como si fuera "el botón" |
| 3   | **LEDs de la spec**                                        | El contexto común y el contrato (§9, fila 4) dicen "14 LEDs"; el informe de firmware dice 8                                                                                                                                                                        | Son **8 LEDs** (7 días más "noche") que codifican 14 casillas (`FW/docs/spec.md:32`). No afecta al armado real                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 4   | **Copia del contrato en el firmware**                      | El contrato dice "idéntica salvo una línea en blanco"; el informe de firmware, "byte a byte"                                                                                                                                                                       | **Idénticas.** Usé el método del propio repo (`FW/scripts/check-contract.sh`: awk de §7 entre `## 7.` y `## 8.`) más un diff de ADR 0016/0017/0020 y de los vectores: no hay ninguna diferencia                                                                                                                                                                                                                                                                                                                                                                                        |
| 5   | **Despertar por botón con un RC**                          | El simulador (§10, opción b) propone "cablear DÍA u HORA a RST con RC". Hardware (§9) dice que contra los 470 Ω un RC con 1 kΩ deja RST en 2,24 V                                                                                                                  | **Tiene razón hardware.** La cuenta es 3,3 V × 1k / 1,47k ≈ 2,24 V, suponiendo GPIO16 en alto durante el deep sleep (inferencia, es el comportamiento documentado del ESP8266). La opción (b) solo funciona si se reemplaza la de 470 Ω por un diodo (H2 de hardware)                                                                                                                                                                                                                                                                                                                  |
| 6   | **Ventana de nonce**                                       | La spec copiada dice "nonce visto en los últimos 10 min" (`FW/docs/contract/spec-s7-api-de-dispositivos.md:7`), y `B/src/modules/devices/hmac.ts:21` define `NONCE_WINDOW_MIN=10` pero no se usa                                                                   | El código rechaza toda repetición mientras la fila exista: hay un unique `(device_id, nonce)` (`B/prisma/schema.prisma:400`) y una purga diaria de las filas de más de 1 día (`B/src/modules/watchdog/ops.ts:31`; `B/src/modules/admin/repository.ts:308`). Es más estricto que la spec. Al firmware no lo afecta, porque el nonce es aleatorio de 128 bits                                                                                                                                                                                                                            |
| 7   | **H1 de hardware: pulsador RST "conserva la memoria RTC"** | —                                                                                                                                                                                                                                                                  | La memoria RTC se conserva. Pero el contador `system_get_rtc_time()` se reinicia con cualquier reset que no sea el despertar del deep sleep (inferencia, por la doc del SDK non-OS). Resultado: con H1 el chip no sabe cuánto durmió y pierde la base de tiempo hasta el próximo NTP o sync. **Validar en banco antes de adoptar H1**                                                                                                                                                                                                                                                  |

**Detalle de la fila 1.** Si no hay ninguna candidata a ±20 min:

- `nearestSlot` elige ayer, hoy o mañana a la hora `t` de la alarma (`B/src/modules/occurrences/service.ts:70-90`; `matching.ts:48-65`);
- después `ensure` hace `INSERT … ON CONFLICT (alarm_id, scheduled_for) DO NOTHING` y relee (`occurrences/repository.ts:171-193`; unique en `schema.prisma:256`);
- resultado: el evento cae en **la misma ocurrencia que ya había creado el planner**, y solo queda un warning en el log.

Consecuencias:

- \(a\) Para la deriva del reloj lo que manda es el HMAC (±300 s) y el watchdog de +10 min, no los 20 min.
- \(b\) Un CONFIRMAR horas después de que la alarma "se apagó sola" se puede mandar como `confirmed` y el servidor lo registra como `confirmed_late` (`state-machine.ts:86-92`). El tope de 20 min que propone el informe de firmware no tiene base.

**En qué coinciden los seis informes, y el código lo confirma:**

- el pairing se cierra con `button_press`;
- el `event_id` tiene la forma `code-boot-seq`;
- todos los tiempos van en segundos;
- el proceso habla HTTP plano y TLS solo podría ir en un proxy;
- solo el `sync` actualiza `last_seen_at`;
- `battery_low` sale únicamente del `sync`.

------------------------------------------------------------------------

## 2. Las 10 afirmaciones de mayor riesgo

### 2.1 String canónico del HMAC — VERIFICADA

- Formato: `METHOD\nPATH\nTIMESTAMP\nNONCE\nsha256hex(BODY)`, unido con `\n` y sin salto final (`hmac.ts:39-47`).
- Clave: los 32 bytes crudos del secreto descifrado (`crypto.ts:62-64`; `auth-plugin.ts:81`).
- PATH: `request.url.split('?')[0]` (`auth-plugin.ts:98`).
- BODY: los bytes crudos tal como llegan (`auth-plugin.ts:37,101`).
- TIMESTAMP: el servidor lo re-serializa con `String(Number(x))` (`hmac.ts:43,116`). Un cero a la izquierda da 401.
- METHOD: se pasa a mayúsculas (`hmac.ts:41`).
- Firma: `^[0-9a-f]{64}$` (`hmac.ts:29,59`).
- Recalculé dos vectores con openssl: el 1 da `01ca6f5c…2e04` y el 2 da `d9ac2a39…da76`. Coinciden con la documentación.

### 2.2 Formato de sync y events — VERIFICADA, con un matiz

**Sync, request** (`schemas.ts:14-20`):

- `v`: int ≥ 0, obligatorio;
- `batt_mv`: 0..65535;
- `boot`: el servidor lo ignora;
- `fw`: 1..32 caracteres;
- `reason`: uno de timer, alarm, button, change, boot.

**Sync, respuesta:** `{v, now, next_sync_s, alarms?}` (`sync.ts:95-100`). `alarms` viene solo si `v` difiere (`sync.ts:40,82`), y `[]` significa "borrar todo".

**Events, request:** `{events:[…]}` con 1 a 100 eventos. El sobre es `id` (1..128), `type` (1..32) y `ts` (int ≥ 0); el resto pasa como payload (`schemas.ts:54-67`).

**Events, respuesta:** `{ok:true, accepted, duplicates, rejected:[{id,reason}], v}` (`events.ts:246-253`). Todo `rejected` figura también en `accepted` (`events.ts:232-236`).

**Matiz.** El `v` que devuelve el sync se lee al autenticar, pero `alarms` se lee dentro de la transacción (`sync.ts:82,96`). Si el bot confirma un cambio justo entre los dos, el pastillero guarda un `v` viejo con el set nuevo. Se corrige solo en el sync siguiente (inocuo; inferencia).

### 2.3 Evento de pairing — VERIFICADA

- Solo lo cierra `button_press` por `/events`, con payload `{}` (`schemas.ts:77`).
- El handler llama a `confirmOnButton(ctx.tx, ctx.device, ctx.now)` (`events.ts:102-106`).
- Un pairing está vigente si `status='pending' AND expires_at > now`, con la hora **del servidor** (`B/src/modules/conversation/repository.ts:320`).
- El TTL es de 10 min y es una constante, no una variable de entorno (`commands.ts:54,158`).
- Un `sync` con `reason=button` no vincula. El `ts` del evento no se mira.

### 2.4 Unidad del timestamp — VERIFICADA, con un matiz nuevo

- `X-Timestamp` va en segundos, en decimal: `^\d{1,12}$` (`hmac.ts:110`).
- La ventana es `|now−ts| ≤ 300`, inclusive (`hmac.ts:17,65-71`).
- El `ts` de los eventos también va en segundos; el servidor hace `new Date(s*1000)` (`events.ts:223`; `B/src/shared/time.ts:75-77`).

**Matiz.** No hay control de cordura del `ts`. Un valor en milisegundos, o en "segundos desde el arranque", pasa zod (`schemas.ts:58`) y se usa igual para el matching (`events.ts:93`).

### 2.5 Campo `now` — VERIFICADA

- Es `Math.floor(now/1000)` del reloj del servidor (`sync.ts:97`).
- Solo viene en el 200 de `/sync`. No está en `/events` (`schemas.ts:110-117`) ni en el 401 (`app.ts:79-82`).
- La respuesta no está firmada.

### 2.6 Set compacto — VERIFICADA

- Viajan solo las alarmas activas, ordenadas por `local_id`, con las claves `i,t,d,p,n,a`; `a` vale siempre 1 (`compact.ts:12-27`).
- `d`: bit 0 = lunes … bit 6 = domingo (`days.ts:1-14`).
- `p`: 0 día, 1 noche (`period.ts:18-20`).
- `n`: hasta 24 caracteres ASCII 0x20–0x7E. Si queda vacía viaja "Pastilla"; si dos coinciden, la segunda lleva sufijo " 2", " 3"… (`label.ts:9,42,48-58,75-93`).
- El bug de etiquetas (hallazgo 6 del contrato) es real: el sync deriva las etiquetas solo de las activas (`compact.ts:13-14`) y `local_change` de todas (`local-change.ts:77,95-97`).

### 2.7 Ruta base — VERIFICADA

- `prefix:'/api/v1/devices'` (`app.ts:106`) más `/sync` y `/events` (`routes.ts:31,36`).
- Fastify 5.12.5 trae por defecto `ignoreTrailingSlash:false` y `caseSensitive:true` (`B/node_modules/fastify/lib/config-validator.js:6`). Una barra final o un cambio de mayúsculas da 404 (`app.ts:99-101`).

### 2.8 Código del dispositivo — VERIFICADA

- Viaja en el header `X-Device-Id` (`hmac.ts:23,99`).
- Se busca exacto, sin normalizar (`devices/repository.ts:166-168`): `pb-abc234` en minúsculas da 401 `unknown_device`.
- Un header repetido cuenta como faltante (`hmac.ts:86-90`).
- Formato: `PB-` más 6 caracteres de `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (`ids.ts:10-16`).

### 2.9 Rate limits — VERIFICADA, con precisión

- Pastilleros: 60 requests en 10 min deslizantes por `device_code` (`rate-limit.ts:15-16`). Se cuentan los nonces en Postgres, incluido el del request actual (`devices/repository.ts:205-218`; `rate-limit.ts:97,124-130`; `server.ts:100-106`).
- El nonce se registra **antes** de chequear el cupo (`auth-plugin.ts:109-113`). Por eso:
  - **sí cuentan** los 429, los 400 de zod y los 500 posteriores a autenticar;
  - **no cuentan** los 401, los 415 ni el 400 por JSON roto, que fallan antes.
- El 429 trae `Retry-After` (`app.ts:75-77`).
- Webhooks: 300 por minuto por IP. Admin: 60 por minuto por IP. Los dos en memoria del proceso (`rate-limit.ts:17-19,134-140`).

### 2.10 Transporte — VERIFICADA

- El proceso escucha HTTP plano en `0.0.0.0:3000` (`config.ts:65-66`; `server.ts:166`). No hay opción `https` (`app.ts:40-54`).
- Solo hay parser para `application/json` (`auth-plugin.ts:36`).
  - Sin `Content-Type` y con body, Fastify da 415 (`handle-request.js:66-73`).
  - Con JSON roto da 400 antes de autenticar (`auth-plugin.ts:46`).
- El firmware prohíbe TLS (`FW/docs/spec.md:253`; `FW/platformio.ini:41`).
- En producción el polling de Telegram está prohibido (`config.ts:194-196`). Eso obliga a usar webhook, y el webhook obliga a HTTPS (regla de la Bot API, inferencia).

### 2.11 Otras afirmaciones de alto impacto, verificadas

- **Eventos.** El `event_id` es único en toda la base (`schema.prisma:266`), y un id repetido sale en `duplicates` sin aviso (`events.ts:226-229`).
- **Latido.**
  - Solo `recordSync` escribe `last_seen_at` (`devices/repository.ts:184-193`).
  - El aviso `device_down` salta a 3 × `SYNC_INTERVAL_MIN` (`heartbeat.ts:31-32`).
  - El evento `battery` solo actualiza el valor (`events.ts:108-110`); `battery_low` sale del sync (`sync.ts:55-57,77-79`).
- **Despliegue.**
  - El `NODE_ENV` del `.env` pisa al de la imagen: compose usa `env_file` y no lo fija (`docker-compose.yml:43-49`, contra `Dockerfile:11`).
  - La imagen no trae `scripts/` ni `tsx` (`Dockerfile:26-36`).
  - `pgboss.send` no existe en pg-boss 12: las funciones SQL que crea son `job_now`, `job_table_*`, `create_queue` y `delete_queue` (`B/node_modules/pg-boss/dist/plans.js:216-751`). Por lo tanto `B/docs/runbook.md:677` está mal.
- **Alarmas.**
  - `findAlarm` no filtra por `active` cuando busca por `local_id`, pero sí cuando busca por el alias provisorio (`occurrences/repository.ts:129-141`).
  - El bot no tiene tope de alarmas: `MAX_ALARMS_PER_DEVICE` solo se usa en `schemas.ts:34,80`.
- **Bot de Telegram.**
  - `/start` se normaliza a `PB-/START` y responde `codeInvalid` (`ids.ts:41-44`; `reducer.ts:311-315`).
  - No hay ninguna llamada a `answerCallbackQuery` en `src/`.
  - El texto `pairingExpired` no se usa en ningún lado (solo aparece en `es-AR.ts:205`).
  - `TELEGRAM_WEBHOOK_SECRET` es opcional y se compara con `!==` (`inbound.ts:70-77`).

### 2.12 No verificable desde el código

Son datos externos o mediciones:

- precios y créditos de AWS;
- si DuckDNS y sslip.io están en la Public Suffix List;
- puertos e IPv4 de los webhooks de Telegram;
- consumos: LCD, light sleep, placa dormida;
- deriva del RC interno y valores de `cali`;
- margen de arranque de GPIO2 con el LED a masa;
- corriente del buzzer;
- que Node mande el header `Date` (es el default documentado de `sendDate`; no hay ningún `sendDate` en `B/src`) y que Caddy lo deje pasar.

------------------------------------------------------------------------

## 3. Huecos que ningún informe cubrió

### 3a. Firmware para el hardware real

1.  **La URL del servidor no tiene dónde vivir.** `/device.json` guarda `code, secret_hex, tz_offset_min` (`FW/docs/spec.md:175`), `config.h` no tiene ninguna constante y la consola solo ofrece `provision <code> <secret_hex>` (`spec.md:199`). Hay que agregar un campo `base_url` (esquema, host y puerto; el path es fijo). Conviene un hostname y no una IP, porque Caddy enruta por `Host` (inferencia).

2.  **Eventos sin hora válida** (ver 2.4). Hace falta una regla dura nueva: nunca estampar ni encolar un evento sin hora válida (ni `ts=0` ni el uptime). Eso incluye el evento `boot` del arranque en frío, que tiene que esperar a tener hora.

3.  **No hay con qué flashear desde esta PC.**

    - No están `pio`, `platformio`, `arduino-cli`, `~/.platformio`, Arduino15 ni la extensión PlatformIO de VS Code.
    - Sí están Python 3.13, VS Code, Node y Docker.
    - La placa está enumerada como `USB-SERIAL CH340 (COM4)`, estado OK.
    - `FW/scripts/native-test.sh:16-25` corre pio dentro de un contenedor. Sirve para compilar y para los tests nativos, pero no para `upload` ni `monitor`: Docker Desktop en Windows no expone COM4 (inferencia).
    - El sketch que mencionan las pruebas del manual ([M:97](#manual-L97)-99, 143-147) no está en el repo ni en Downloads, Documents o Claude.

4.  **Pines libres.** El armado ocupa D0–D8 y A0 ([M:15](#manual-L15)-36). Solo quedan GPIO1 y GPIO3 (TX/RX).

    - Cualquier agregado que necesite un GPIO (la línea INT de un DS3231, un MOSFET para el LCD, otro botón) se come la consola serie.
    - La consola es la única vía de provisioning (`spec.md:199`).
    - Un DS3231 conectado solo por I²C, como fuente de hora y sin INT, entra sin usar pines.

5.  **TLS también necesita hora.** BearSSL valida las fechas del certificado (inferencia), así que el orden de arranque es Wi-Fi → NTP → TLS. Además Go/Caddy no negocia MFLN (inferencia), y BearSSL necesitaría un buffer de recepción de unos 16 KB. Esto refuerza usar HTTP en el prototipo.

6.  **Respuestas sin autenticar por HTTP.** Conviene acotar en el firmware las correcciones con `now`: un salto grande se acepta solo si NTP lo confirma. Y validar el set recibido (rangos y máximo 32) antes de reemplazar el que hay (inferencia de diseño).

7.  **Ráfagas de `button_press`.**

    - En el simulador cada pulsación fuera de alarma cuesta 2 requests (`B/scripts/lib/sim/device.ts:232-234`), y la spec del firmware pide un sync después (`spec.md:185`).
    - 30 pulsaciones en 10 min llegan al tope de 60 y dan 429.
    - Hay que agrupar (como máximo un evento cada 30 s). El sync posterior no hace falta para vincular.

8.  **Validación local que el firmware tiene que replicar antes de mandar un `local_change`** (`local-change.ts:135-186`; tope en `schemas.ts:80`):

    - ids únicos;
    - `t` en formato HH:MM;
    - `d` entre 0 y 127, y distinto de 0 si la alarma está activa;
    - `n` de 1 a 60 caracteres después del trim;
    - sin dos activas a la misma `t` con días que se solapan;
    - hasta 32 alarmas.

    El servidor guarda `n` en minúscula (`label.ts:15-17`).

9.  **Forzar un resync después de un `local_change` rechazado.** `v` acepta cualquier entero ≥ 0, sin tope (`schemas.ts:15`), y se compara con `!==` (`sync.ts:40`). Sirve un valor centinela que entre en int32, por ejemplo 2147483647, porque la columna es `Int` (`schema.prisma:104`) (inferencia).

10. **Corte día/noche.** El valor 15 vive en el servidor como `PERIOD_CUTOFF_HOUR` (`config.ts:125`), fuera del contrato. Si se cambia del lado del servidor, el firmware queda divergente (menor).

11. **Reloj en light sleep.** En forced light sleep `millis()` no es confiable (inferencia). La base de tiempo tiene que salir del contador RTC con calibración también en ese modelo.

12. **Contador `boot`.** No existe el codec de `/counters.json`. Si el archivo falta, sembrar `boot` con 31 bits aleatorios del generador por hardware, que no necesita hora. Así no se repiten ids que el servidor ya vio (`schema.prisma:266`).

### 3b. Despliegue en AWS

1.  **Panel admin.** Pide `Authorization: Bearer` en cada request (`admin/routes.ts:50-55,80-84`) y un navegador no lo manda solo, aunque `runbook.md:118` lo da por supuesto. Las opciones son curl con `Accept: application/json` (`admin/routes.ts:194-197`) o una extensión que inyecte headers.
2.  **Scripts de operación.** `link:contact`, `reset:device`, `forget:link`, `rotate:kek` y `telegram:webhook` necesitan Node y tsx. También necesitan una `DATABASE_URL` hacia Postgres, que en compose solo escucha en el `127.0.0.1` de la instancia (`docker-compose.yml:24`). Hay que correrlos en la EC2 o usar un túnel por SSM (inferencia).
3.  **Reloj del servidor.** Es la referencia de la ventana de ±300 s y de `now` (`auth-plugin.ts:71-74`; `sync.ts:97`). Hay que confirmar que chrony o Amazon Time Sync estén activos (inferencia).
4.  **Primer request firmado.** No hay endpoint de hora. `/health` devuelve `{status, uptime_s}`, sin epoch (`health/routes.ts:15-18`). Quedan el header `Date` o NTP.
5.  **Hostname contra IP en Caddy.** Ver 3a.1. Alternativa: un bloque `:80` comodín solo para `/api/v1/devices/*` y `/health` (inferencia).
6.  **Bot local contra bot de producción.** Si el stack local sigue en polling con el mismo token, el `getUpdates` falla en cuanto se registra el webhook (`inbound.ts:94-95`). Hace falta un bot por entorno.

### 3c. Bot de Telegram con el pastillero real

1.  **Vinculación.**
    - Cuando el pairing vence no se avisa a nadie (`pairingExpired` no se usa).
    - El texto dice "el botón del pastillero" (`es-AR.ts:203-204,337`), pero el armado tiene tres botones: hay que decir "CONFIRMAR, el grande".
2.  **Llave basculante.** Si el pastillero queda apagado más de 3 h, todos los vinculados reciben `device_down` (`heartbeat.ts:31-32`), y al volver reciben `device_back` (`sync.ts:68-76`). Ningún informe lo conectó con la llave.
3.  **Promesa de propagación.** El bot replanifica las tomas en el acto (`commands.ts:419`) y dice "en unos minutos" (`es-AR.ts:269-271`). El pastillero recién se entera en hasta `SYNC_INTERVAL_MIN`. Se resuelve con configuración (decisión D8).
4.  **Alarma que se apaga sola.**
    - El aviso `missed` dice "El pastillero sigue sonando" (`es-AR.ts:35-36`) y sale a los 180 s (firmware) o a los +5 min (servidor). Es cierto si el tope dura al menos unos 6 min.
    - Una pulsación después del tope tiene que viajar como `confirmed` para que llegue "Al final la tomó". Si viaja como `button_press` no hace nada, o vincula a quien tenga un pairing pendiente.
5.  **Código del pastillero.** El bot pide "el código que está en la caja" (`es-AR.ts:191-192`). Tiene que estar impreso en la caja o verse en el LCD.
6.  **`/start` y botones.** El primer mensaje de cualquier usuario de Telegram es `/start`, y hoy recibe "Ese código no tiene la forma correcta". Tampoco se llama a `answerCallbackQuery` (ver 2.11).
7.  **Más de 32 alarmas.** El bot no tiene tope. Con 33, el pastillero no puede devolver el set en un `local_change` válido.

------------------------------------------------------------------------

## 4. Decisiones de diseño, priorizadas

**D1. Fuente de hora.** Bloquea todo: sin hora el pastillero no suena ni puede firmar, y `FW/docs/spec.md:80,132` no ofrece salida.

- Opciones:
  - \(a\) NTP al arrancar y ante un 401;
  - \(b\) header `Date` de `GET http://host/health`;
  - \(c\) endpoint de hora nuevo (cambio de contrato);
  - \(d\) un DS3231 solo por I²C.
- **Recomiendo (a), con (b) de respaldo y `now` como corrección acotada.** No toca el contrato.
- Si después de un corte no hay Wi-Fi: mostrar "SIN HORA" y no sonar, o poner en hora a mano (ver D6).
- Si se acepta soldar, (d) elimina la deriva cuando no hay Wi-Fi.
- Hace falta un ADR que reemplace `spec.md:79-80`.

**D2. Modelo de sueño.**

- Opciones:
  - \(a\) deep sleep puro: los botones no despiertan al chip y GPIO0 queda en riesgo en cada despertar;
  - \(b\) forced light sleep con despertar por GPIO: todos los gestos funcionan, sin resets periódicos, y cuesta unos +0,4 mA (inferencia);
  - \(c\) un híbrido.
- **Recomiendo (b).** Con el LCD consumiendo 1 a 3 mA siempre (inferencia), suma alrededor de un 20 %. Hay que validarlo en banco. El jumper D0–RST deja de hacer falta.
- Antes conviene saber si el pastillero puede quedar enchufado por USB: en ese caso no hace falta dormir.

**D3. Transporte y dominio.**

- **Recomiendo HTTP en el puerto 80 solo para `/api/v1/devices/*` y `/health`, sin redirección, y HTTPS con Caddy para todo lo demás.** Con un ADR que asuma que etiquetas y horarios viajan en claro y que la respuesta no va autenticada. TLS queda para una etapa posterior (ver 3a.5).
- El hostname queda grabado en el firmware. Si se va a comprar un dominio, conviene comprarlo ahora; si no, DuckDNS.

**D4. Fin de la alarma.** La spec dice "sin tope" (`B/docs/spec.md:146`; `FW/docs/spec.md:118`) y el manual dice "se apaga sola" ([M:180](#manual-L180)).

- **Recomiendo:**
  - un tope configurable, por ejemplo 30 min con el patrón 60/60;
  - mandar `missed` a los 180 s, como hoy;
  - después del tope, un estado "pendiente" con LED rojo fijo durante N horas, en el que CONFIRMAR manda `confirmed` (ver la fila 1 de §1). Fuera de esa ventana, CONFIRMAR es `button_press`.
- Hay que ampliar el snapshot: solo quedan 4 bytes reservados (`FW/src/core/snapshot_codec.cpp:13`).

**D5. Mapa de gestos (suponiendo D2 = b).**

| Gesto                                           | Qué hace                                                                |
|-------------------------------------------------|-------------------------------------------------------------------------|
| CONFIRMAR corto                                 | Confirma si suena o si está pendiente; si no, `button_press` (agrupado) |
| DÍA + HORA, 3 s                                 | Entra en configuración ([M:182](#manual-L182))                          |
| HORA 5 s despierto, o HORA apretado al encender | Portal Wi-Fi                                                            |
| DÍA corto                                       | Pantalla de información (código, pilas, Wi-Fi, versión)                 |

Nunca usar un gesto con CONFIRMAR al encender, porque es GPIO0. Hay que ajustar los textos del bot (ver 3c.1).

**D6. Alcance del modo configuración.**

- **Mínimo:**
  - agregar una toma: HORA cambia la hora; DÍA recorre presets (todos, lunes a viernes, fin de semana, un día); el período se calcula solo con corte 15; la etiqueta es fija, "Pastilla" (`label.ts:42`);
  - CONFIRMAR guarda y 60 s sin tocar cancela.
- **Opcional:** borrar una toma y poner en hora.
- Un solo `local_change` al guardar, más la validación local de 3a.8.

**D7. URL y provisioning.**

- Guardar `base_url` en `/device.json`.
- Consola: `provision <code> <secret_hex> <base_url>`.
- Provisionar en AWS con `POST /admin/provision`, sobre una base nueva y una KEK nueva.

**D8. Cadencia de sync.** Es configuración, no código: `SYNC_INTERVAL_MIN` y `DEVICE_DOWN_MULTIPLIER` (`config.ts:126,129`).

- **Recomiendo 15 min con multiplicador 8.**
- El aviso de caído sale a las 2 h.
- El consumo de los syncs pasa de unos 1,6 a unos 6,4 mAh por día (inferencia), poco al lado del LCD.
- La promesa "en unos minutos" se vuelve cierta y bajan los `device_unreachable` falsos.

**D9. Cambios chicos de backend antes del firmware.** Llevan ADR en el backend (`FW/CLAUDE.md:10`):

1.  tope de 32 alarmas en el bot;
2.  derivar las etiquetas solo de las activas en `local-change.ts:77`;
3.  manejar `/start` y `/start PB-XXXXXX`;
4.  avisar cuando vence el pairing y corregir el texto del botón;
5.  `TELEGRAM_WEBHOOK_SECRET` obligatorio en producción;
6.  llamar a `answerCallbackQuery`;
7.  corregir `runbook.md:677`.

**D10. Arquitectura en AWS.** Coincido con la opción A del informe de despliegue: EC2 t4g.small o t3.small con docker compose, Caddy, Elastic IP, S3 y snapshots con DLM. Región us-east-1, salvo que importe dónde quedan los datos.

**D11. Hardware opcional**, ordenado por costo y beneficio:

1.  capacitor de 470 µF en 3V3 (`FW/docs/spec.md:33`);
2.  LED rojo cableado activo-bajo;
3.  transistor para el buzzer;
4.  DS3231 por I²C;
5.  MOSFET para el LCD (se come la consola serie).

**D12. IA y entornos.** Decidir si se usa Gemini en plan gratuito con datos reales (ADR 0024) y separar un bot por entorno.

------------------------------------------------------------------------

## 5. Preguntas para el dueño

**Lo que ya pude inferir del `.env` (solo nombres, sin leer valores):**

- **Con valor:**
  - `NODE_ENV`, `PORT`, `HOST`, `LOG_LEVEL`;
  - `POSTGRES_*`, `DATABASE_URL`, `TEST_DATABASE_URL`, `DEFAULT_TZ`;
  - `ADMIN_TOKEN`, `DEVICE_SECRET_KEK`, `WORKER_ENABLED`;
  - `CHANNEL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_POLLING`;
  - `LLM_PROVIDER`, `LLM_MODEL`, `LLM_MIN_CONFIDENCE`, `LLM_TIMEOUT_MS`, `STT_PROVIDER`, `STT_MODEL`;
  - `GEMINI_API_KEY`, `GROQ_API_KEY`;
  - las 11 variables de comportamiento.
- **Vacías:**
  - `PUBLIC_BASE_URL`, `SENTRY_DSN`, `CLOUDFLARE_TUNNEL_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`;
  - `OPENAI_API_KEY`, `META_APP_SECRET`;
  - cuatro `WHATSAPP_*` que ningún código lee.
- **Ausentes:** `OPS_ALERT_*`, `BACKUP_*` y el resto de `META_*`.

**Qué se desprende:** hay un bot de Telegram creado y claves de Gemini y Groq cargadas. No sé si son válidas ni de qué plan son (inferencia). Falta todo lo necesario para exponer el backend en público. `B/docs/estado.md:14,46` dice que Telegram real nunca se probó.

### Hardware (antes de escribir el HAL)

1.  ¿Va a estar a pilas, o puede quedar enchufado a un cargador USB? Cambia D2 por completo.
2.  ¿Qué es la llave basculante y dónde corta? ¿Entre el portapilas y el pin 5V? ¿Corta también el USB? ¿Se va a apagar todos los días? Además, si USB y pilas están conectados a la vez, el USB podría cargar las alcalinas (inferencia).
3.  ¿El botón grande es CONFIRMAR, en D3? ¿Ya está atornillado sin que la carcasa lo apriete ([M:159](#manual-L159)-161)? ¿Cómo se llega a DÍA y HORA?
4.  ¿El buzzer es activo? ([M:118](#manual-L118) dice "que suene"). ¿Con qué programa lo probaste?
5.  ¿Qué dirección I²C dio el escáner para el LCD ([M:96](#manual-L96)-99)? ¿Qué color es la pantalla? ¿Se lee con la luz de fondo apagada?
6.  ¿Con qué programa y qué herramienta hiciste las pruebas del manual ([M:89](#manual-L89)-99, 143-147, 171-186)? En esta PC no hay PlatformIO ni Arduino IDE. ¿Lo podemos instalar acá?
7.  ¿Qué valores anotaste en el paso 3: la tensión del portapilas y la de A0 ([M:109](#manual-L109)-113)?
8.  ¿El jumper D0–RST está puesto ahora? ¿El LED es bicolor ([M:7](#manual-L7)) o son dos LEDs separados ([M:23](#manual-L23), 31)?
9.  ¿El código PB- va impreso en la caja?

### Producto

10. ¿Cuánto tiempo tiene que sonar la alarma antes de apagarse sola? ¿Qué tiene que pasar si alguien confirma después?
11. En el modo configuración, ¿qué querés que haga "cargar una toma"? ¿Solo crear, o también editar, borrar y poner en hora?
12. ¿Qué autonomía mínima aceptás con 3 pilas AA?
13. ¿Lo va a usar una persona real, con datos de salud reales, o es una demo? Esto define D3 y D12.

### Red, AWS y Telegram

14. ¿El Wi-Fi del lugar es de 2,4 GHz, WPA2-PSK y sin portal cautivo? ¿Deja pasar NTP (UDP 123)?
15. ¿Tenés cuenta de AWS con MFA? ¿Qué tope de gasto mensual? ¿Qué región preferís?
16. ¿Tenés un dominio propio, o vamos con DuckDNS?
17. ¿El `TELEGRAM_BOT_TOKEN` del `.env` es el bot que querés usar en producción? ¿El backend local sigue corriendo con ese token?
18. ¿Gemini en plan gratuito o en plan pago?
19. ¿Aceptás los cambios chicos de backend de D9?

Archivo: `07-critico-cruce.md`
