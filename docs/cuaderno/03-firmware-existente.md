# Informe: PastilleroFirmware frente al hardware que se armó

En esta página

1.  [0. Resumen](03-firmware-existente.md)
2.  [1. src/core, módulo por módulo](03-firmware-existente.md)
3.  [2. La máquina de la alarma (core/alarm_machine)](03-firmware-existente.md)
4.  [3. La cola de eventos](03-firmware-existente.md)
5.  [4. HMAC y string canónico](03-firmware-existente.md)
6.  [5. snapshot_codec y la memoria RTC](03-firmware-existente.md)
7.  [6. Lo que asume la spec](03-firmware-existente.md)
8.  [7. Estado real de los tests](03-firmware-existente.md)
9.  [8. Lo que falta para un producto funcionando](03-firmware-existente.md)
10. [9. Riesgos técnicos](03-firmware-existente.md)
11. [10. Decisiones que necesita el usuario antes de diseñar](03-firmware-existente.md)

Las rutas son relativas a `C:\Users\Botmaker\Claude\Projects\Pastillero\PastilleroFirmware\`, salvo las que empiezan con `Pastillero/` (backend) y la del manual, que va absoluta: [`C:\Users\Botmaker\AppData\Local\Temp\claude\C--Users-Botmaker-Claude-Projects-Pastillero\4f85f03b-d55c-4614-9a03-eec60ff15f3b\scratchpad\manual\manual.txt`](manual-armado.md). Fue solo lectura: no modifiqué nada y no corrí pio, npm ni docker. Lo único que ejecuté fueron `openssl` y `date` para verificar vectores y constantes, y un `diff` del contrato.

## 0. Resumen

- **Estado del repo.** Tiene 2 commits (`320defa`, `ce2eba8`, 2026-09-22) y el árbol está limpio. El núcleo puro (`src/core`, unas 1.700 líneas) tiene 66 tests nativos. `src/main.cpp` es un stub. No hay `src/hal`, `src/net` ni `src/console`.
- **El contrato sigue valiendo.** `docs/contract/*` es idéntico byte a byte al backend: lo comparé con `diff` contra `Pastillero/docs/decisions/0016|0017|0020`, `Pastillero/docs/hmac-test-vectors.md` y §7 de `Pastillero/docs/spec.md`. El contrato no depende ni del DS3231 ni del PCF8574.
- **Una corrección al planteo.** La spec no usa 14 LEDs. Usa **8 LEDs en un PCF8574 (7 días + 1 "noche")** que codifican 14 casillas (`docs/spec.md:32`, `docs/wiring.md:38`).
- **Qué se reutiliza.** Casi todo `src/core` es independiente del hardware: cola, ids, eventos, string canónico del HMAC, calendario, próxima ocurrencia, memoria RTC y la máquina de la alarma. Lo único 100 % DS3231 es `core/ds3231.*`, más dos funciones de `days.h`.
- **Qué hay que rediseñar en la spec y en el main.** Sin DS3231, el chip **solo** se despierta por el temporizador (D0→470 Ω→RST). Los botones no llegan a RST, así que **no pueden despertar al chip** del deep sleep. Además, la hora se pierde con cada corte de energía.
- **Lo más urgente:** de dónde sale la hora después de un corte, y **no flashear los firmwares actuales** (bench o main) en el prototipo sin cambiar el pinout (ver §9.1).

------------------------------------------------------------------------

## 1. `src/core`, módulo por módulo

### Tabla

| Módulo              | Qué hace                                                                                      | API pública                                                                                                                                                                                          | Depende de                                              | ¿DS3231 / PCF8574 / botón con RST?                                                                                                                                                                                                                        | Veredicto                                                                                                                                                                                                                                                                                                                  |
|---------------------|-----------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `days.h`            | Máscara de días (bit 0 = lunes), día de semana desde epoch, conversión al registro del DS3231 | `dayBit`, `isValidDaysMask`, `hasDay`, `daysSinceEpoch`, `weekdayIndex`, `ds3231DayOfWeek`, `dayIndexFromDs3231` (`days.h:12-46`)                                                                    | `stdint`                                                | Solo `ds3231DayOfWeek` y `dayIndexFromDs3231` (`days.h:41,44`)                                                                                                                                                                                            | **Reutilizar tal cual.** Las dos funciones del DS3231 quedan sin uso y no molestan                                                                                                                                                                                                                                         |
| `calendar.*`        | Gregoriano proléptico (Hinnant)                                                               | `toCivil`, `daysFromCivil`, `civilFromDays`, `isLeapYear`, `daysInMonth` (`calendar.h:22-29`)                                                                                                        | `days.h`                                                | No                                                                                                                                                                                                                                                        | **Reutilizar tal cual**                                                                                                                                                                                                                                                                                                    |
| `schedule.*`        | Próxima ocurrencia local → epoch UTC, encadenado y cuánto dormir                              | `struct Alarm`, `NextOccurrence`, `nextForAlarm`, `nextOccurrence`, `nextOccurrenceAfter`, `sleepSeconds` (`schedule.h:12-49`)                                                                       | `calendar`, `days`                                      | Conceptualmente sí: `sleepSeconds` suma el margen **después** de la alarma porque el timer es solo el respaldo de la interrupción del RTC (`schedule.cpp:78-80`, `spec.md:114`)                                                                           | **Adaptar.** Las tres funciones de ocurrencia sirven tal cual. `sleepSeconds` tiene que despertar **antes** (margen negativo proporcional a la deriva del reloj interno) y luego esperar hasta `atUtc`. Faltan además el encadenado de sueños más largos que `deepSleepMax` y el aviso de alarmas vencidas hace mucho (§9) |
| `ds3231.*`          | Registros BCD del reloj y de la Alarma 1, decodificación con chequeo del día                  | `encodeTimeRegisters`, `encodeAlarm1Registers`, `decodeTimeRegisters`, `clockFieldsFor`, `alarmFieldsFor`, BCD (`ds3231.h:48-71`)                                                                    | `calendar`, `days`                                      | 100 % DS3231                                                                                                                                                                                                                                              | **Descartar del producto.** Conservar en el árbol solo si se decide agregar un DS3231 (§9.3)                                                                                                                                                                                                                               |
| `canonical.*`       | Arma el string canónico del HMAC y valida formatos. No tiene criptografía                     | `buildCanonical`, `isValidNonceHex`, `isLowerHex`, `nonceFromBytes`, `toLowerHex`; constantes `NONCE_HEX_LEN`, `CANONICAL_MAX=183` (`canonical.h:12-31`)                                             | libc                                                    | No                                                                                                                                                                                                                                                        | **Reutilizar tal cual.** Falta un `fromHex` para el secreto (§4)                                                                                                                                                                                                                                                           |
| `clock.h`           | Interfaces inyectadas `Clock { nowUtc(), millis() }` y `Rng { next() }`                       | `clock.h:8-19`                                                                                                                                                                                       | —                                                       | El comentario dice "Epoch UTC (del DS3231)" (`clock.h:10`)                                                                                                                                                                                                | **Adaptar.** La interfaz sirve, pero `nowUtc()` no tiene forma de decir "no hay hora válida". Hay que agregar `bool valid()` o usar un valor centinela; sin RTC es el caso común                                                                                                                                           |
| `crc32.h`           | CRC-32 IEEE bit a bit                                                                         | `crc32()` (`crc32.h:10`)                                                                                                                                                                             | —                                                       | No                                                                                                                                                                                                                                                        | **Reutilizar tal cual**                                                                                                                                                                                                                                                                                                    |
| `event_id.*`        | Ids `PB-XXXXXX-boot-seq`, validación del código, ref compacta                                 | `isValidDeviceCode`, `hasDeviceCodeShape`, `formatEventId`, `parseEventId`, `EventRef`, `EventIdSequence` (`event_id.h:15-60`)                                                                       | libc                                                    | No                                                                                                                                                                                                                                                        | **Reutilizar tal cual.** El alfabeto coincide con el backend: `Pastillero/src/shared/ids.ts:10` y `event_id.cpp:10-15` excluyen ambos O, I, 0 y 1                                                                                                                                                                          |
| `event_json.*`      | Arma las líneas JSON de cada evento con `id` primero; chequeo estructural de línea            | `EventType` (`event_json.h:10`), `writeAlarmEvent`, `writeButtonPressEvent`, `writeBatteryEvent`, `writeBootEvent`, `lineEventId`, `isWellFormedEventLine`                                           | `event_id`                                              | No                                                                                                                                                                                                                                                        | **Reutilizar y extender.** `EventType` **no tiene `LocalChange`** y no existe función para escribirlo (`event_json.h:10,19-25`). El modo de configuración del manual lo necesita                                                                                                                                           |
| `event_queue.*`     | Cola JSONL pura detrás de `LineStore`                                                         | `LineStore` (`event_queue.h:36-46`), `AckSet` (cap. 64), `EventQueue::{stats, contains, enqueue, buildBatch, compact, refOf}`; `EVENT_LINE_MAX=3584`, `EVENTS_BODY_MAX=4096` (`event_queue.h:15-17`) | `config.h`, `event_id`, `event_json`                    | No                                                                                                                                                                                                                                                        | **Reutilizar tal cual.** Falta el `LineStore` sobre LittleFS                                                                                                                                                                                                                                                               |
| `events_response.*` | Parsea la respuesta de `POST /events` (accepted/duplicates/rejected/v)                        | `parseEventsResponse`, `EventsResponse`, `ResponseStatus` (`events_response.h:25-40`)                                                                                                                | ArduinoJson 7, `json_arena`, `event_queue`              | No                                                                                                                                                                                                                                                        | **Reutilizar.** Ojo con la pila (§9.2)                                                                                                                                                                                                                                                                                     |
| `json_arena.*`      | Asignador de pila para ArduinoJson 7 sobre un buffer fijo                                     | `JsonArena` (`json_arena.h:13-32`)                                                                                                                                                                   | ArduinoJson                                             | No                                                                                                                                                                                                                                                        | **Reutilizar tal cual**                                                                                                                                                                                                                                                                                                    |
| `alarm_machine.*`   | Máquina de la alarma (§2)                                                                     | `AlarmSnapshot`, `AlarmTiming`, `AlarmPort`, `Debouncer`, `AlarmMachine::{start, resume, tick}`                                                                                                      | `config`, `clock`, `event_id`, `schedule`, `event_json` | En el puerto: `clearWakeFlag()` es "A1F del DS3231" (`alarm_machine.h:57`), `setSlotLeds(dayIndex, period)` y `showConfirmed` están pensados para los LEDs de casilla (`:55-56`). La lógica es de un solo botón con antirrebote, compatible con CONFIRMAR | **Adaptar** (§2 y §9)                                                                                                                                                                                                                                                                                                      |
| `snapshot_codec.*`  | Estado de la alarma en la memoria RTC: dos ranuras de 52 B con generación y CRC               | `decodeSnapshotArea`, `encodeSnapshotSlot`, `SnapshotCursor` (`snapshot_codec.h:13-28`)                                                                                                              | `alarm_machine.h`, `crc32`                              | No                                                                                                                                                                                                                                                        | **Reutilizar tal cual.** Falta otra área para la base de tiempo, la reconexión rápida y el encadenado (§5)                                                                                                                                                                                                                 |

### Fuera de `core`

- **`src/config.h`: adaptar a fondo.**

  - El pinout (`config.h:10-16`) contradice el armado real. Hoy dice D5=RTC_INT, D6=BUTTON y D7=BUZZER. En el prototipo, D5 es el buzzer, D6 el botón DÍA, D7 el botón HORA, D3 el botón CONFIRMAR, D4 el LED rojo y D8 el LED verde ([manual.txt:17](#manual-L17)-36).
  - `i2c::PCF8574=0x20` (`config.h:22`) pasa a ser la dirección del LCD (0x27 o 0x3F).
  - `adc::MV_PER_COUNT=4.70` (`config.h:53`) está calculado para 220k/100k. Con el divisor real de 100k/27k más el divisor interno de 320k de la placa sale unos **15,7 mV/cuenta**, alrededor de 287 cuentas a 4,5 V (inferencia, cálculo). Hay que calibrar.

- **`src/main.cpp`: descartar.** Es un stub (`main.cpp:8-20`) y además pone D7 como OUTPUT (§9.1).

- **`bench/*`:**

  | Firmware           | Veredicto  | Motivo                                                                                                                                                                                                              |
  |--------------------|------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
  | `sleep`            | Reutilizar | Sirve para medir B1 con el LCD                                                                                                                                                                                      |
  | `wake_timer`       | Adaptar    | Reinicia el contador "con el botón apretado al arrancar" (`bench/wake_timer/main.cpp:19-23`). Si ese botón pasa a ser CONFIRMAR (GPIO0), apretarlo al arrancar manda la placa a modo flash: hay que usar DÍA o HORA |
  | `wake_rtc`         | Descartar  | No hay DS3231                                                                                                                                                                                                       |
  | `wake_button`      | Descartar  | No hay camino del botón a RST                                                                                                                                                                                       |
  | `buzzer`           | Adaptar    | Hoy maneja D7, que en el prototipo es el botón HORA (§9.1)                                                                                                                                                          |
  | `adc`              | Adaptar    | Constantes del divisor nuevo                                                                                                                                                                                        |
  | `common/bench.cpp` | Adaptar    | `banner()` hace `pinMode` sobre los pines viejos (`bench.cpp:37-40`)                                                                                                                                                |

------------------------------------------------------------------------

## 2. La máquina de la alarma (`core/alarm_machine`)

### Estados

`AlarmPhase { Idle, Ringing, Silent, Confirmed }` (`alarm_machine.h:79`). `active()` vale en Ringing o Silent (`:95`).

### Entradas

- `start(NextOccurrence)`.
- `resume(AlarmSnapshot)`.
- `tick(bool buttonPressed)`, a llamar cada ~10 ms con el nivel crudo del botón (`:87-92`).
- El tiempo viene de `Clock`: `millis()` para el patrón y `nowUtc()` para los `ts`.

### Salidas

Todas pasan por `AlarmPort` (`alarm_machine.h:52-62`): `setBuzzer`, `setSlotLeds(on, dayIndex, period)`, `showConfirmed`, `clearWakeFlag`, `persist(snapshot)` (memoria RTC), `enqueue(line)` (cola en flash, idempotente) y `flush()` (radio, POST /events, radio apagado).

El snapshot (`alarm_machine.h:18-32`) guarda: `inProgress`, `missedSent`, `confirmed`, `queued` (bits STARTED=1, MISSED=2, CONFIRMED=4), `localId`, `dayIndex`, `period`, `scheduledAtUtc`, `startedAtUtc`, `confirmedAtUtc` y tres `EventRef` (started, missed, confirmed).

### Transiciones y orden de escrituras

El orden es parte del contrato (ADR 0002:16-36).

1.  **`start`** (`alarm_machine.cpp:60-81`):
    - Snapshot nuevo con `inProgress=true`, `startedAtUtc = clock.nowUtc()` (**la hora real, no `occurrence.atUtc`**) y `startedId = ids.nextRef()`.
    - **`persist`** → `t0Ms = millis()` → buzzer ON → LEDs ON → `clearWakeFlag` → `drainPending` (encola `alarm_started` y vuelve a hacer `persist` con el bit puesto) → `flush` si agregó algo.
    - Pasa a **Ringing**.
2.  **Patrón** (`tick`, `:114-132`; `buzzerWanted`, `:136-140`):
    - `elapsed % (on+off) < on` → suena. Son 60/60 sin tope; `ringOffMs==0` deja el buzzer siempre prendido.
    - Cada cambio Ringing↔Silent llama a `setBuzzer`. Si quedó algo sin encolar, reintenta **una vez por cambio de fase** (`:129-131`).
3.  **`missed`**: cuando `elapsed ≥ 180 000 ms` y `!missedSent` (`:122`) → `emitMissed` (`:142-147`):
    - `missedSent=true`, `missedId=nextRef`, `persist`, `drainPending`, `flush`.
    - El `ts` es **determinista**: `startedAtUtc + 180` (`:202-205`).
    - **Sigue sonando.**
4.  **Botón** (`Debouncer`, `:36-52`):
    - Un cambio cuenta cuando se sostiene 50 ms.
    - La **primera lectura estable es la referencia**: un botón ya apretado o trabado nunca confirma; hay que soltarlo y volver a apretar (ADR 0002:47-53).
    - El flanco a "apretado" llama a `confirm` (`:149-159`): `confirmed=true`, `confirmedAtUtc=now`, `confirmedId=nextRef`, **`persist` antes de apagar el buzzer**, buzzer OFF, `showConfirmed`, `finish`.
5.  **`finish`** (`:161-169`): `drainPending`. Si no quedó nada pendiente → `inProgress=false` y `persist`. Luego `flush` si agregó algo. Pasa a **Confirmed**, que es terminal: `tick` ya no hace nada.

### `drainPending`

(`:184-197`, `:199-218`)

- Encola en orden fijo started → missed → confirmed.
- Ante un `Failed` corta, para no desordenar la cola.
- `Skipped` (evento que no se puede representar, por ejemplo `alarm=0`, o sin código de pastillero) marca el bit y no reintenta.
- Hace un solo `persist` al final.
- Sin provisionar, la alarma suena igual y no genera eventos (`:68`).

### Reanudación

`resume`, `:83-112`.

- Si `!inProgress` → `false`.
- `elapsedS = nowUtc − startedAtUtc`, con tope de 30 días. Después `t0Ms = millis() − elapsedS·1000` (la resta modular de uint32 funciona aunque `millis()` sea chico). O sea, **el patrón y el `missed` se cuentan desde el t=0 original usando el reloj de pared**.
- Si ya estaba confirmada: buzzer OFF, LEDs OFF, `clearWakeFlag`, `finish` (termina de encolar lo que faltaba sin volver a sonar).
- Si no: calcula la fase actual, pone buzzer y LEDs, `clearWakeFlag`, `drainPending` + `flush`, y emite `missed` si ya pasaron 180 s.
- Los ids generados antes del reset se **reusan** con el `boot` viejo (`EventRef` en el snapshot).

### Qué dispara una reanudación

Durante una alarma el chip **no duerme**: está despierto sonando. `resume` aplica a resets en medio de la alarma (brownout, watchdog, excepción, RST) y al despertar siguiente si `finish` no pudo encolar.

- **Corte total:** la memoria RTC se pierde. Con DS3231, A1F sobrevivía y la alarma rearrancaba si el corte caía antes de limpiarla (ADR 0002:104-113). **Sin DS3231 no existe ese respaldo.** Tras un corte total (pilas o llave) se pierden la alarma en curso **y la hora**.
- **Quién decide la causa del despertar:** el main, que no existe. En los tests lo simula una lambda: memoria RTC en curso \> A1F \> nada (`test/native/test_alarm/test_main.cpp:633-642`).

### Eventos que emite

| Evento          | Cuándo                        | `ts`               | `alarm`   |
|-----------------|-------------------------------|--------------------|-----------|
| `alarm_started` | t=0                           | `startedAtUtc`     | `localId` |
| `missed`        | elapsed ≥ 180 s, una sola vez | `startedAtUtc+180` | `localId` |
| `confirmed`     | Flanco estable del botón      | `confirmedAtUtc`   | `localId` |

No genera `button_press`, `battery`, `boot` ni `local_change`: eso le toca al main o a otros módulos.

### Qué cambia con el hardware real

- `clearWakeFlag` pasa a no hacer nada o se elimina.
- `setSlotLeds` pasa a ser "LCD muestra el compartimento + LED rojo **parpadeando**" ([manual.txt:175](#manual-L175)-176). La máquina solo llama a `setSlotLeds` al empezar o reanudar, así que el parpadeo lo tiene que manejar el HAL (Ticker) o un hook en `tick`.
- `showConfirmed` usa el LED verde y el LCD (inferencia sobre el uso del verde).
- **Conflicto de producto.** El manual dice "Dejar pasar la alarma sin confirmar → se apaga sola y queda como 'sin confirmar'" ([manual.txt:180](#manual-L180)). La spec §7 dice "sin límite de ciclos" (`spec.md:121`) y la máquina no tiene tope.
  - Agregar `maxRingMs` en `AlarmTiming` y un estado terminal `Expired` implica un layout nuevo del snapshot: quedan solo 4 bytes reservados (`snapshot_codec.cpp:14`).
  - El backend acepta un `confirmed` después de `missed` y lo marca `confirmed_late` (`Pastillero/src/modules/occurrences/state-machine.ts:9`), pero **solo matchea eventos a ±20 min de la hora programada** (`Pastillero/src/modules/occurrences/matching.ts:11`). Un tope de unos 20 min es coherente con eso (inferencia).
- Los tests de log (`test_alarm`) afirman `"clear-a1f"` y `"leds:on:d:p"`: cambiar el puerto obliga a actualizarlos.

------------------------------------------------------------------------

## 3. La cola de eventos

- **Formato en flash.** Archivo JSONL en LittleFS, `/queue.jsonl` (`spec.md:167`, `:177`). Una línea por evento, ya serializada, JSON compacto con `{"id":"…"` primero para leer el id sin parsear (`event_json.h:5-7`).

  - Una línea es válida si está terminada en `\n`, bien formada (`isWellFormedEventLine`, `event_json.cpp:124-161`: llaves balanceadas, sin caracteres de control, sin líneas pegadas, hasta 8 niveles), pertenece a **este** código de pastillero y mide ≤ `EVENT_LINE_MAX=3584` (`event_queue.cpp:31-37`).
  - El archivo está abstraído en `LineStore` con tres operaciones (`event_queue.h:36-46`): `forEachLine`, `append`, y `rewrite` atómico (temporal + rename). **No está implementado** para LittleFS.

- **`enqueue`** (`event_queue.cpp:80-141`):

  - Valida, recorre todo el archivo y, si el id ya está, devuelve `AlreadyQueued` sin escribir (idempotente).
  - Si encuentra un resto cortado, líneas corruptas o la cola llena (`valid ≥ max` → saca las `valid−max+1` más viejas, `:118`), hace **un** `rewrite` filtrado.
  - Después hace dos `append` (la línea y el `\n`).
  - `EnqueueResult.dropped` (corruptas + desbordadas) lo suma quien llama a `dropped` en `/counters.json`, y viaja en el próximo evento `boot` (`event_json.cpp:95-102`). El backend lo acepta, porque `boot` no es estricto: `Pastillero/src/modules/devices/schemas.ts:83`.
  - Nunca reordena.

- **Escrituras.** Una escritura por evento encolado, una por compactación y ninguna en bucle. `compact` no escribe si no hay nada que sacar (`:219`).

  - Spec §9 suma `/counters.json` en **cada** arranque (boot++, `spec.md:161`, `:178`), o sea en cada despertar, unas 30 por día (inferencia). LittleFS reparte el desgaste: no es un riesgo real de vida útil (inferencia).

- **Lotes y compactación.**

  - `buildBatch` (`:143-190`) arma `{"events":[l1,…]}` con hasta 20 líneas **tal cual están en flash**; la firma se calcula sobre esos bytes. El backend admite hasta 100 (`Pastillero/src/modules/devices/schemas.ts:63`).
  - `compact(AckSet)` (`:192-237`) saca accepted + duplicates + rejected (`AckSet` de 64 ids, `event_queue.h:49-56`) y la basura.
  - `parseEventsResponse` exige `"ok":true`. Ante cualquier otra cosa no se compacta y el próximo envío vuelve como `duplicates` (`events_response.h:37-40`).

- **Límites:**

  | Constante          | Valor                     | Dónde                  |
  |--------------------|---------------------------|------------------------|
  | `QUEUE_MAX`        | 200                       | `config.h:37`          |
  | `EVENTS_BATCH_MAX` | 20                        | `config.h:42`          |
  | Línea máxima       | 3584                      | `event_queue.h:15`     |
  | Cuerpo máximo      | 4096, con `static_assert` | `event_queue.h:17-18`  |
  | Arena de respuesta | 4096                      | `events_response.h:17` |

- **`event_id` y contador de boot.**

  - El id es `${code}-${boot}-${seq}`. `seq` arranca en 1 por boot y llega hasta 65535 (`event_id.cpp:86-92`).
  - `EventIdSequence(code, boot)` recibe `boot` desde afuera ("viene de flash", `event_id.h:40`). **No hay código que lo persista**: no existe el codec de `/counters.json` ni el HAL.
  - Invariante que el HAL debe respetar: **boot++ con fsync antes de generar el primer id del arranque**. Si no, un reset repite `boot` con `seq=1` y el backend descarta los eventos nuevos como `duplicates` (§9.7).

------------------------------------------------------------------------

## 4. HMAC y string canónico

- **Lo que hace el núcleo** (`canonical.cpp:43-55`): arma `METHOD\nPATH\nTIMESTAMP\nNONCE\nsha256hex(BODY)`.
  - Valida: método en mayúsculas de hasta 8 letras; path que empieza con `/`, sin `?` ni `#`, de hasta 64 caracteres; nonce de exactamente 32 hex minúscula; sha de 64 hex minúscula. El timestamp va en decimal sin ceros a la izquierda.
  - Helpers: `toLowerHex` y `nonceFromBytes` (16 bytes → 32 hex).
  - **No calcula ningún hash** (ADR 0001:32-38).
- **Lo que espera de la plataforma** (`spec.md:132`, `canonical.h:7-9`):
  - SHA-256 del body y HMAC-SHA256 con **los 32 bytes crudos** del secreto (ADR contrato 0017:16), usando BearSSL del core (`br_sha256_*`, `br_hmac_*`). Alternativa: `experimental::crypto::SHA256::hmac` de `Crypto.h` del core 3.x (inferencia).
  - Falta: decodificar `secret_hex` → 32 bytes (no hay `fromHex` en el núcleo); nonce desde un `Rng` real (`os_random`/`RANDOM_REG32`; con el radio prendido la entropía es buena, inferencia); headers `X-Device-Id/X-Timestamp/X-Nonce/X-Signature` y `Content-Type: application/json`.
- **Tests.** `test/native/test_core/sha256.cpp` es una implementación portable de FIPS 180-4 + RFC 2104 que **solo** usan los tests. Los tres vectores (`test_core/test_main.cpp:288-316`) coinciden con el contrato: los **recalculé con openssl y dan exactamente** `01ca6f5c…2e04`, `d9ac2a39…da76` y `218f503b…3c24`.
  - El ADR prevé repetir los vectores en el chip con `bench hmac` desde la consola (ADR 0001:81-82). Eso no existe todavía.
- **Dependencia crítica sin DS3231.** El backend rechaza con 401 si el reloj difiere en más de 300 s, y un 401 no trae `now` (`spec.md:132`). Sin una fuente de hora fuera del sync firmado, un pastillero que perdió la hora **no puede volver a sincronizar** (§9.4).

------------------------------------------------------------------------

## 5. `snapshot_codec` y la memoria RTC

- **Memoria RTC del ESP8266.** Son 512 B (128 bloques de 4 B). Los primeros 32 bloques (128 B) no se usan porque los pisa el core tras un OTA (`spec.md:181`), quedan 384 B útiles. Sobrevive al deep sleep y al reset; se pierde con un corte de energía.

- **Layout de cada ranura.** 52 B, múltiplo de 4, little endian explícito, sin `memcpy` del struct (`snapshot_codec.cpp:11-14`):

  | Offset       | Contenido                                                     |
  |--------------|---------------------------------------------------------------|
  | 0            | Magic `PBA1`                                                  |
  | 4            | Generación (u32)                                              |
  | 8            | Flags (inProgress, missedSent, confirmed)                     |
  | 9            | `queued`                                                      |
  | 10           | `localId` (u16)                                               |
  | 12           | Día                                                           |
  | 13           | Período                                                       |
  | 14           | `scheduledAt`                                                 |
  | 18           | `startedAt`                                                   |
  | 22           | `confirmedAt`                                                 |
  | 26 / 32 / 38 | `startedId` / `missedId` / `confirmedId` (boot u32 + seq u16) |
  | 44           | Reservado (4 B)                                               |
  | 48           | CRC32 de los bytes 0..47                                      |

- **Dos ranuras alternadas** (104 B en total, `snapshot_codec.h:13-14`).

  - `encodeSnapshotSlot` escribe en la ranura no activa con generación+1 (`:97-120`).
  - `decodeSnapshotArea` elige la ranura válida más nueva (magic + CRC + generación mayor, `:74-95`).
  - Una escritura cortada solo rompe la ranura que se estaba escribiendo.
  - El HAL solo copia bytes con `ESP.rtcUserMemoryWrite(offset ≥ 32 bloques, …)`. El bench usa el bloque 64 (`bench/common/bench.cpp:18`).

- **Lo que pide la spec y no está implementado:** `sleep_chain_remaining`, reconexión rápida (BSSID, canal, IP con CRC32; `spec.md:71`, `:181`) y, ahora sin DS3231, una **base de tiempo** (epoch del último ajuste + contador del RTC del chip + calibración).

  - No entran en el reservado del snapshot: hace falta otro registro con su propio CRC en otra zona de los 384 B (sobra espacio).

------------------------------------------------------------------------

## 6. Lo que asume la spec

### §6: ciclo de vida (`spec.md:84-114`)

`Boot → DecidirCausa` (leer A1F por I²C, D6 y memoria RTC), con este orden y **sin** `getResetReason()`:

1.  Memoria RTC con CRC válido e `alarm_in_progress` → reanudar.
2.  A1F → alarma (limpiar A1F recién después de prender el buzzer).
3.  D6 en bajo → botón: ≥5 s → portal Wi-Fi con doble beep; menos de 5 s → confirmación si hay alarma, o pairing (`button_press`) si no hay.
4.  Nada de lo anterior → temporizador: sync y a dormir.

Antes de dormir: recalcular, programar la Alarma 1 y dormir `min(next_sync_s, hasta_la_alarma+2, deepSleepMax≈3,5 h)`, encadenando ciclos con un contador en memoria RTC. El timer es el **respaldo** de la interrupción del RTC.

Reglas de batería (`spec.md:70-74`):

- Wi-Fi apagado salvo durante sync o events.
- Reconexión rápida con 3 s de tope y luego conexión normal.
- Un `sync` y un `events` por despertar, con 2 reintentos (2 y 4 s).
- 15 s de tope despierto.
- `WAKE_RF_DISABLED` si el despertar es solo para sonar.
- Modem-sleep en el minuto de silencio.

### §13: etapas (`spec.md:203-211`)

| Etapa       | Contenido                                                                                                                 | Se cierra cuando                                                                                                                                                                    |
|-------------|---------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| F0 Banco    | Bench + protocolo                                                                                                         | Deep sleep \< 0,3 mA con DS3231; timer, DS3231 y botón despiertan 20/20; nunca trabado en reset; sigue flasheando por USB. **Hoy: tablas vacías** (`docs/bench.md`), sin mediciones |
| F1 Núcleo   | config, causa, DS3231, LittleFS, ocurrencia, Alarma 1, sueño encadenado, consola, buzzer/LEDs                             | Con un set cargado por consola, suena a la hora 3 días seguidos, incluida una alarma en otro día de la semana                                                                       |
| F2 Servidor | Wi-Fi rápido, HMAC, sync con corrección de hora, cola, events, provisioning                                               | Recorrido de `device-sim` contra el docker del backend: duplicados sin efecto y la cola completa tras cortar el Wi-Fi                                                               |
| F3 Producto | Pairing con pulsación corta, portal con larga, LEDs PCF8574, batería calibrada, reanudación, alarmas consecutivas, `boot` | Un cuidador configura el Wi-Fi solo; un reset a mitad de alarma no duplica                                                                                                          |
| F4 Campo    | Una semana a pilas                                                                                                        | Autonomía ≥ 3 meses o ADR                                                                                                                                                           |

CLAUDE.md:59 prohíbe arrancar F1 sin F0 medido.

### §14: constantes (`spec.md:213-229`, `config.h:26-46`)

- De la spec: `TZ_OFFSET_MIN=-180`, `RING_ON/OFF_S=60/60`, `MISSED_AFTER_S=180`, `LONG_PRESS_MS=5000`, `DEBOUNCE_MS=50`, `DEFAULT_SYNC_S=3600`, `WIFI_FAST/TIMEOUT_MS=3000/12000`, `AWAKE_BUDGET_MS=15000`, `QUEUE_MAX=200`, `CLOCK_CORRECT_THRESHOLD_S=5`, `PORTAL_TIMEOUT_S=300`, `PROVISIONAL_ID_START=30000`, `LIGHT_SLEEP_IN_SILENCE=false`.
- Agregadas en `config.h`: `EVENTS_BATCH_MAX=20`, `SLEEP_MARGIN_S=2`, `MAX_ALARMS=32` (igual al backend, `Pastillero/src/modules/devices/schemas.ts:35`), `LABEL_MAX=24`.
- El backend manda `next_sync_s = SYNC_INTERVAL_MIN·60`, por defecto 60 min, y no manda la zona horaria (`Pastillero/src/modules/devices/sync.ts:96-99`, `Pastillero/src/config.ts:126`).

### Presupuesto de energía (`spec.md:57-66`)

- Supuestos: deep sleep de la placa + DS3231 ≈ 0,2-0,3 mA (avanzar si \< 0,3; no avanzar si \> 0,5); Wi-Fi 70-100 mA durante 0,5-3 s; sonando ≈ 40 mA.
- Con 2000 mAh útiles: ≈ 10 mAh/día → ≈ 6 meses.
- Criterios de medición (`docs/bench.md`):
  - B1: solo pilas, USB desconectado, multímetro en mA con resolución 0,01, a los 10 s y a los 60 s.
  - B2-B4: 20/20 despertares.
  - B5: mA del buzzer y mA totales sonando y en silencio.
  - B6: calibración del ADC en dos puntos, ±50 mV.

**Con el hardware real esto no se sostiene sin medir (inferencia):**

- El LCD va siempre alimentado desde el rail de 5 V ([manual.txt:95](#manual-L95)). Aun sin backlight, el módulo consume del orden de 1 mA o más.
- El divisor de 100k/27k drena unos 36 µA permanentes (≈ 4,5 V / 125 kΩ).
- Con eso el piso puede quedar en 1-2 mA, o sea 1-3 meses, y no 6.
- B1 hay que repetirlo con el LCD con backlight apagado por I²C. Esa medición decide entre deep sleep y light sleep (§8).

------------------------------------------------------------------------

## 7. Estado real de los tests

| Suite         | Casos                            | Qué cubre                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
|---------------|----------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `test_core`   | **22** (`test_main.cpp:349-370`) | Máscaras de días y día de semana con negativos; próxima ocurrencia (hoy, mañana, "ahora exacto no cuenta", otro día, vuelta de semana, frontera de día local ≠ UTC, inactivas o inválidas, empate por id, `nextOccurrenceAfter`, encadenado, `sleepSeconds`); ids (formato, alfabeto, secuencia por boot, ref de otro boot); **3 vectores HMAC de punta a punta**; validaciones del canónico; nonce                                                                                                                                                              |
| `test_ds3231` | **10** (`:185-194`)              | Ida y vuelta del calendario (−800..60000 días), BCD, reloj y Alarma 1 con el mismo día los 7 días como RTClib, alarma k días adelante, bytes exactos, modo 12 h, relojes imposibles, convención domingo=1                                                                                                                                                                                                                                                                                                                                                        |
| `test_queue`  | **15** (`:546-560`)              | CRC check value; líneas del contrato byte a byte; forma de línea; parse estricto de ids; idempotencia y orden; tope con `dropped`; tope 200; resto cortado reparado; corruptas; **corte en cada byte de un append**; lote de 20; compactación; parseo de la respuesta (accepted, duplicates, rejected, `v`, `NotOk`, `InvalidJson`, `NoMemory`); ida y vuelta 20 + 5                                                                                                                                                                                             |
| `test_alarm`  | **19** (`:728-746`)              | Antirrebote; orden exacto de efectos al empezar; 60/60 durante 10 ciclos; `missed` exacto a 180 s y una sola vez; botón; rebotes; botón trabado; resume en fase sonando, en silencio y ya confirmada; sin provisionar; alarma 0; cola que falla (≤ 6 intentos en 20.000 ticks); ranuras RTC con escritura cortada en cada byte; y **barrido de un corte de energía en cada unidad** de una alarma completa, con y sin memoria RTC (sin duplicados, sin contenido distinto para un mismo id, cola vacía, buzzer apagado; el hueco "alarma perdida" queda contado) |

Total: **66 casos**, lo mismo que dice el commit `ce2eba8`.

### ¿Deberían pasar? Sí (inferencia con buena base)

- Recorrí a mano el log esperado contra el código de los tests deterministas de `test_alarm` (start, botón, resume x3, sin provisionar, cola que falla, ranuras) y coinciden. Por ejemplo, el botón a los 30 050 ms da `ts=1790002830` e id `-42-2`.
- Verifiqué las constantes de epoch con `date`: `1790002800` = lunes 2026-09-21 15:00 UTC; `1789948800`; `1835481599` = martes 2028-02-29 23:59:59; `946684800`; `4102444799`. También verifiqué los 3 vectores HMAC con openssl.
- Evidencia de que pio corrió: `.pio/libdeps/` tiene dependencias instaladas para los 9 entornos (ArduinoJson 7.4.3, que define `ARDUINOJSON_POOL_CAPACITY` en `Configuration.hpp:112`; RTClib 2.1.4; WiFiManager 2.0.17). La fecha de la carpeta (2026-09-22 17:39:19) coincide con el commit. Pero no hay logs ni `.pio/build`: el script compila en `/tmp` del contenedor (`scripts/native-test.sh:19`).
- No pude garantizar sin correrlo el barrido completo de cortes (cientos de corridas), aunque la lógica que recorrí cierra.

### Lo que los tests **no** cubren

- Nada del HAL: LittleFS real, `rename` atómico, RTC del chip, I²C, ADC.
- El sync: ni el cuerpo del request ni la respuesta con `alarms`.
- `/alarms.json`, `/counters.json`, `local_change` e ids provisorios.
- La decisión de causa real y el sueño encadenado.
- Portal, pairing y modo de configuración.
- BearSSL en el chip (solo la implementación portable).
- Tiempos de red bloqueante.

------------------------------------------------------------------------

## 8. Lo que falta para un producto funcionando

### En `core` (puro, con tests nativos)

| Pieza                                           | Qué hace                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
|-------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `alarms_codec`                                  | `/alarms.json` (`v` + set compacto) ↔ `Alarm[32]` con ArduinoJson y arena; valida `t` como HH:MM, `d`, `p`, `n` ASCII de hasta 24                                                                                                                                                                                                                                                                                                                                                                                                                |
| `sync_codec`                                    | Cuerpo `{"v","batt_mv","boot","fw","reason"}`. Respuesta `{v, now, next_sync_s, alarms?}` → reemplazar el set, corregir la hora si difiere en más de 5 s, `next_sync_s`                                                                                                                                                                                                                                                                                                                                                                          |
| `local_change`                                  | Escritor del evento con `base_v` y set completo; asignador de provisorios ≥ 30000 sin reusar hasta el próximo sync (`next_provisional_id` en counters); **un solo `local_change` por salida** del modo de configuración, y sync obligatorio después (CLAUDE.md:43)                                                                                                                                                                                                                                                                               |
| Modo de configuración del manual                | Máquina de estados: DÍA+HORA sostenidos 3 s → entra; cargar "una toma"; salir guardando; 60 s sin tocar → sale sin guardar ([manual.txt:182](#manual-L182)-186). Las reglas de edición (qué cambia cada botón, qué hace CONFIRMAR, qué etiqueta lleva una alarma nueva, si el backend exige `n` de al menos 1 carácter) **no están definidas** en ningún repo. No existe el sketch que cita el manual ("esta línea del código: `LiquidCrystal_I2C lcd(0x27,16,2)`", [manual.txt:97](#manual-L97)-99): hice grep en todo el proyecto y no aparece |
| Decisión de causa sin A1F                       | Memoria RTC en curso → resume. Base de tiempo válida y una ocurrencia que vence → start. Memoria RTC inválida (arranque en frío) → `boot` y ventana despierto. Si no → timer o salto de cadena                                                                                                                                                                                                                                                                                                                                                   |
| Plan de sueño                                   | Despertar antes de la alarma según la deriva, encadenar más allá de `deepSleepMax`                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `counters_codec` y ensamblado del evento `boot` | Contador de boot, provisorios, `dropped`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

### HAL

- **`hal/clock`:** epoch sin DS3231. Base en memoria RTC con `system_get_rtc_time()` y `system_rtc_clock_cali_proc()` a través del deep sleep, ajustada con `now` del sync. Hay que validar en banco que el contador sobrevive al despertar por D0→RST (inferencia).
- **`hal/rtcmem`:** escritura alineada a `uint32_t` (§9.2).
- **`hal/storage`:** `LineStore` sobre LittleFS con buffer de 3,5 KB **estático**, más `device.json`, `alarms.json` y `counters.json` con escritura atómica.
- **`hal/lcd`:** LiquidCrystal_I2C en 0x27/0x3F con autodetección, backlight apagado antes de dormir, pantallas de inicio, próxima toma, alarma (compartimento día/noche + etiqueta truncada a 16) y configuración. Hay que agregar la librería en `lib_deps` y sacar RTClib y BusIO (inferencia sobre el nombre de la librería en el registro).
- **`hal/buttons`:** 3 botones con `Debouncer` reutilizado, combinación de 3 s, CONFIRMAR en GPIO0.
- **`hal/buzzer`:** GPIO14 directo.
- **`hal/leds`:** rojo en GPIO2 con parpadeo, verde en GPIO15.
- **`hal/battery`:** A0, promedio de 8, recalibrado.
- **`hal/sleep`:** deep sleep con margen. Alternativa: light sleep con despertar por GPIO para que los botones funcionen; decidir después de medir B1 con el LCD.
- **`hal/rng`.**

### `net`

- **Wi-Fi:** WiFiManager con AP `Pastillero-XXXX` y 5 min; reconexión rápida; `forceSleepBegin`.
- **HTTP plano:** ESP8266HTTPClient sobre `WiFiClient`. Spec §16 prohíbe TLS (`spec.md:253`), así que **en AWS hace falta un listener HTTP**. El HMAC autentica pero no cifra, y las etiquetas de medicación viajan en claro (riesgo de privacidad a decidir).
- **Firma** con BearSSL.
- **Sync, events y bucle de lotes:** `buildBatch` → POST → `parseEventsResponse` → `compact`; si `v` difiere, sync en el mismo despertar; presupuesto de 15 s.
- **Fuente de hora tras un corte** (§9.4).

### `console`

`provision <code> <secret_hex>` es **la única vía para cargar el secreto**, así que es imprescindible. También `time`, `alarm list|add|del`, `local_change`, `sync`, `events`, `queue`, `wifi portal|forget`, `sleep`, `batt` y `bench hmac` (`spec.md:199`).

### `main` y gestos

- `main`: decisión de causa → resume/start/tick → sync/events → dormir, más el modo `DEV_NO_SLEEP` (`platformio.ini:58`).
- **Portal y pairing:** hay que redefinir los gestos. Los botones no despiertan del deep sleep, así que una pulsación corta "para vincular" y una larga "para el portal" solo pueden pasar con el chip despierto. Por ejemplo, una ventana tras el encendido con la llave mostrando instrucciones en el LCD. Nunca un gesto con CONFIRMAR al arrancar (§9.1).

### Docs

ADR del cambio de hardware (CLAUDE.md:47 exige ADR para tocar el pinout), spec, `wiring.md`, `bench.md` con tablas nuevas y `hil.md`.

### Partes de la spec y de CLAUDE.md que quedan obsoletas

- **§1** (`spec.md:7,9,13`): "tiene su propio reloj (DS3231)", "se despierta por tres motivos" (queda solo el timer, más RST y la llave), "no incluye el modo de configuración con pantalla" (ahora sí lo incluye).
- **§3 completo** (`:26-53`): DS3231, buzzer con transistor, botón grande, PCF8574 con 8 LEDs, capacitor de 470 µF (el manual no lo menciona), divisor 220k/100k, pinout, los tres caminos a RST y la regla "no usar D3/D4 para el botón" (`:49`), que el armado real **viola**.
- **§4:** cifras de consumo y del presupuesto.
- **§5:** "El DS3231 guarda UTC", la Alarma 1 con día de semana, "No se usa NTP" (`:79`) y "sin DS3231 válido no suena" (`:80`), que pasa a ser el caso **normal** tras cada corte.
- **§6:** toda la decisión de causa por A1F/D6, el `+2 s` después de la alarma y el portal por pulsación larga desde el sueño.
- **§7** (`:120-126`): LED de casilla, limpiar A1F, "sin tope" (choca con el manual).
- **§9:** la memoria RTC suma la base de tiempo.
- **§10** (`:185-189`): gestos y LEDs; el modo local ahora lo define el manual.
- **§11:** constantes del ADC.
- **§13:** criterios de F0 ("con DS3231", "tres fuentes de despertar 20/20") y de F3 ("LEDs por PCF8574").
- **§15:** lista de compra.
- **CLAUDE.md:** `:16` (RTClib), `:44` (causa por A1F), `:45` (Alarma 1 reprogramada, LEDs), `:47` (pinout fijo).
- **README** y `docs/wiring.md` enteros.
- **Lo que sigue vigente:** el contrato (`docs/contract/*`), las reglas de la cola y de ids, el formato de eventos y casi todo `core`.

------------------------------------------------------------------------

## 9. Riesgos técnicos

### 9.1 Pinout viejo sobre el hardware nuevo: riesgo eléctrico inmediato

- `bench/common/bench.cpp:39-40` y `src/main.cpp:12-13` ponen **GPIO13 (D7) como OUTPUT**. En el prototipo D7 es el botón HORA, que va a masa.
- `bench::beep/buzzer` lo ponen en HIGH (`bench.cpp:117`; `bench/buzzer/main.cpp` entero). Apretar HORA mientras D7 está en HIGH es un **corto de un GPIO a masa**.
- Además `pinMode(pin::RTC_INT=14, INPUT)` (`bench.cpp:38`) deja flotando el pin del buzzer real.
- **No hay que flashear ningún entorno actual en el prototipo** antes de reescribir `config.h` (inferencia sobre el daño; la conexión eléctrica es un hecho).

### 9.2 Memoria y alineación en el ESP8266

- `parseEventsResponse` hace `out = EventsResponse();` (`events_response.cpp:39`). El struct ocupa unos 1,5 KB: 64 refs de 8 B + 20 rechazos de 48 B (`events_response.h:25-33`). Un temporal de ese tamaño, más el del llamador, en la pila de 4 KB de `loop` puede desbordarla.
- `EventsResponse`, el cuerpo de 4 KB, la línea de 3,5 KB y la arena tienen que ser **estáticos** (inferencia).
- `ESP.rtcUserMemoryWrite` toma un `uint32_t*`: la ranura de 52 B tiene que vivir en un buffer alineado a 4. `encodeSnapshotSlot` escribe sobre un `uint8_t*` (`snapshot_codec.h:27`).

### 9.3 Despertar y hora sin DS3231

- `sleepSeconds` garantiza llegar tarde (+2 s más la deriva, `schedule.cpp:79`). El reloj RC interno del ESP8266 deriva del orden de unidades de % (inferencia, hay que medirlo en banco): con sueños de 1 h, ±1 min o más.
- Un día sin Wi-Fi puede superar la ventana de **±20 min** con la que el backend matchea eventos (`Pastillero/src/modules/occurrences/matching.ts:11`) y hacer sonar la alarma fuera de hora.
- Opción barata a evaluar: agregar un módulo DS3231 al bus I²C que ya existe (D1/D2), aunque sea solo como fuente de hora y despertando con el timer. Es un cambio de hardware: lo tiene que decidir el usuario.

### 9.4 Hora perdida después de un corte

- Con la llave o al cambiar las pilas, la memoria RTC y la hora se pierden. Sin hora no se puede firmar: más de 300 s de diferencia da 401, y el 401 no trae `now` (`spec.md:132`). La spec no ofrece salida.
- Opciones:
  - NTP: hay que cambiar `spec.md:79`.
  - Leer el header `Date` de cualquier respuesta, incluido el 401: Node lo agrega por defecto (inferencia; verificar detrás del balanceador de AWS).
  - Un endpoint de hora sin firma: es un "cambio de contrato pendiente" según CLAUDE.md:10.

### 9.5 Botones

- **CONFIRMAR está en GPIO0.** Si alguien lo tiene apretado en el instante en que el timer resetea el chip, el chip arranca en **modo descarga UART y queda ahí** (ni suena ni duerme) hasta un corte de energía. El manual avisa del caso de la carcasa ([manual.txt:159](#manual-L159)-161). Es grave para un adulto mayor (inferencia sobre la frecuencia; el mecanismo es un hecho).
- **Ningún botón despierta al chip:** el pairing (`button_press`, `spec.md:185`) y el portal (`:187`) tal como están especificados no pueden ocurrir.
- **Durante `flush()` no se lee el botón** (ADR 0002:121-122). `start` hace `flush` en t=0 (`alarm_machine.cpp:80`) y sin Wi-Fi puede bloquear hasta 3 s + 12 s. Una pulsación en ese lapso se pierde, o, si se sostiene, queda como referencia del antirrebote y no confirma. Se arregla con un latch por interrupción o con un `flush` diferido o no bloqueante.

### 9.6 Brownout en bucle

- Wi-Fi y buzzer arrancan juntos y el armado no tiene el capacitor de 470 µF.
- Con eventos pendientes, cada reset reanuda, vuelve a `flush`, cae de nuevo y escribe `counters.json` (boot++) **en bucle**. Eso contradice CLAUDE.md:34.
- Hace falta un tope de reintentos en la memoria RTC (inferencia).

### 9.7 Contador de boot frágil

- Si `/counters.json` se pierde (`uploadfs`, "erase flash", LittleFS reformateado), `boot` vuelve a 0 o 1. Los ids nuevos chocan con los que el servidor ya tiene y el backend los descarta en silencio como `duplicates`.
- Propuesta: inicializar `boot` desde algo monótono (epoch/10 una vez que hay hora), o recuperar el máximo visto en la cola.

### 9.8 Productores distintos de la alarma

- `enqueue` hace dos `append` (línea y `\n`, `event_queue.cpp:138`). Un corte entre los dos deja una línea completa sin `\n`, que el próximo `enqueue` o `compact` **descarta sin contarla** (`:119-124`).
- La máquina se salva porque reencola con el id persistido. `button_press`, `battery`, `boot` y `local_change` tienen que seguir el mismo patrón (id persistido antes de encolar) o pierden eventos.
- Conviene un solo `append` con `línea\n`.

### 9.9 Cola sin código válido

- `EventQueue` con un código inválido trata todas las líneas como basura (`event_queue.cpp:32`). `compact()` y `buildBatch()` no lo verifican: un `compact` llamado sin provisionar **vaciaría la cola**.
- Hoy solo se llama tras un POST exitoso, pero hay que protegerlo en el HAL.

### 9.10 `resume` confía en el reloj de pared

- `alarm_machine.cpp:86-90` calcula el tiempo transcurrido con `nowUtc`. Si tras un reset la hora es inválida o retrocedió por una corrección, `elapsed=0`: el patrón y el `missed` se recalculan desde cero.
- Además, `ts` de `confirmed` y `startedAtUtc` se toman de `nowUtc` sin chequeo de validez (`:67`, `:151`).
- `start` no verifica `occurrence.found` ni que `now ≥ atUtc`: con despertar anticipado, el main tiene que esperar a la hora exacta.

### 9.11 Encadenado con alarmas viejas

`nextOccurrenceAfter` devuelve ocurrencias ya vencidas, y la regla es "arranca de inmediato" (ADR 0002:64-69). Si se confirma muy tarde o el pastillero estuvo apagado, puede hacer sonar una tras otra alarmas de hace horas. Falta un tope de antigüedad.

### 9.12 Snapshot sin margen

Quedan 4 bytes reservados (`snapshot_codec.cpp:14`). Agregar el estado "expirada" o la base de tiempo exige un magic nuevo (`PBA2`) y una migración.

### 9.13 `WAKE_RF_DISABLED`

La spec asume que se puede prender el radio en un despertar que arrancó con RF deshabilitado (`spec.md:73`). En el ESP8266 eso es conocidamente frágil y a veces requiere otro reset con RF habilitado (inferencia; hay que validarlo en banco).

### 9.14 Hardware que condiciona el firmware

Todo esto es inferencia; hay que medirlo y probarlo.

- LED rojo con 220 Ω a masa en **GPIO2**, que debe estar en alto al arrancar: el divisor contra el pull-up de la placa deja el pin cerca de 1,6-1,8 V. Probar 20 arranques en frío y 20 por timer.
- Buzzer directo en GPIO14, sin transistor: un buzzer activo suele pedir más de los ~12 mA de un GPIO. Suena más débil y fuerza el pin.
- Pull-ups del módulo I²C del LCD a 5 V sobre pines del ESP.
- Corriente de reposo del LCD.

### Menores

- Si un `confirm` no logra encolar, la alarma queda `inProgress=true` y Confirmed, y solo se reintenta en el próximo arranque (`alarm_machine.cpp:161-168`). Funciona, pero el main tiene que interpretar que `resume()==true` no significa "está sonando".
- En `resume` puede haber dos `flush` seguidos, uno para `alarm_started` y otro para `missed` (`:109-110`): dos sesiones de Wi-Fi.
- `TZ_OFFSET_MIN` está fijo. El backend tiene `device.tz` pero no lo manda (`Pastillero/src/modules/devices/sync.ts:62,96-99`).

------------------------------------------------------------------------

## 10. Decisiones que necesita el usuario antes de diseñar

1.  **Fuente de hora tras un corte:** NTP, header `Date`, endpoint nuevo en el backend, o agregar un DS3231.
2.  **Tope de la alarma:** el manual dice "se apaga sola", la spec dice "sin tope". ¿Cuántos minutos? ¿Qué pasa con un CONFIRMAR después de ese tope?
3.  **Reglas exactas del modo de configuración:** qué hace cada botón, qué es "una toma" (día, período, hora), qué etiqueta lleva una toma nueva.
4.  **Gestos de pairing y portal** sin despertar por botón: por ejemplo, una ventana tras el encendido con la llave. Nunca CONFIRMAR al arrancar.
5.  **Deep sleep o light sleep:** depende de medir B1 con el LCD.
6.  **Plain HTTP en AWS** (spec §16) o TLS, dado que las etiquetas de medicación viajan en claro.
7.  **Cambios de hardware chicos** (transistor para el buzzer, capacitor, LED rojo fuera de GPIO2, DS3231): hacerlos o no.

Archivo: `03-firmware-existente.md`
