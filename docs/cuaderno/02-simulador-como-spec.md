# Simulador del pastillero leído como especificación funcional del firmware

En esta página

1.  [0. Lo más importante primero](02-simulador-como-spec.md)
2.  [1. Ciclo de vida](02-simulador-como-spec.md)
3.  [2. Cálculo de la próxima alarma](02-simulador-como-spec.md)
4.  [3. Ciclo de una alarma](02-simulador-como-spec.md)
5.  [4. Sin Wi-Fi: cola, reintentos, lotes y duplicados](02-simulador-como-spec.md)
6.  [5. Edición local (local_change) e ids provisorios](02-simulador-como-spec.md)
7.  [6. Batería](02-simulador-como-spec.md)
8.  [7. Botón: todas sus semánticas](02-simulador-como-spec.md)
9.  [8. Qué muestra la UI y cómo llevarlo a LCD 16x2 + LED rojo/verde + buzzer](02-simulador-como-spec.md)
10. [9. Conductas implícitas del simulador que no están en las specs ni en los ADRs](02-simulador-como-spec.md)
11. [10. Simulador (siempre despierto) contra ESP8266 a pilas con deep sleep, en el hardware armado](02-simulador-como-spec.md)

**Bases de las rutas:** todas cuelgan de `C:\Users\Botmaker\Claude\Projects\Pastillero\`. Abreviaturas: `dev` = `Pastillero/scripts/lib/sim/device.ts`, `state` = `.../sim/state.ts`, `reg` = `.../sim/registry.ts`, `aw` = `.../sim/admin-watch.ts`, `ws` = `.../sim/web-server.ts`, `cli` = `Pastillero/scripts/device-sim.ts`, `simweb` = `Pastillero/scripts/sim-web.ts`, `app` = `Pastillero/scripts/sim-web/app.js`, `html` = `.../sim-web/index.html`, `css` = `.../sim-web/style.css`, `ut` = `Pastillero/tests/unit/sim-device.test.ts`, `it` = `Pastillero/tests/integration/sim-web.test.ts`, `be/` = `Pastillero/src/`, `fwspec` = `PastilleroFirmware/docs/spec.md`, `fwadr2` = `PastilleroFirmware/docs/decisions/0002-alarma-y-cola.md`, `rb` = `Pastillero/docs/runbook.md`.

------------------------------------------------------------------------

## 0. Lo más importante primero

El simulador sirve de referencia para el **contrato** (firma, ids, cola, `local_change`, cadencia). En varios puntos **no** sirve de referencia, porque tiene limitaciones o bugs que el firmware no tiene que copiar:

1.  **Se pierde la segunda alarma si coincide con otra que está sonando** (ver §3). La spec del firmware (§7) y `core/schedule.h` piden encadenarlas.
2.  **Una alarma solo dispara en su minuto exacto** (`dev:623-635`). Un ESP8266 que despierta con atraso la perdería.
3.  **El sync por temporizador no vacía la cola** (`dev:662`). Los eventos que fallaron por red quedan esperando al próximo evento nuevo.
4.  **Un `local_change` rechazado deja al pastillero con un set distinto al del servidor para siempre** (ver §5).
5.  **En el hardware armado ningún botón despierta el chip**: no hay DS3231 y ningún botón llega a RST. El simulador está siempre despierto y todo gesto funciona en cualquier momento; el prototipo real, con deep sleep, no (ver §10).
6.  **El manual de armado contradice al simulador y a las dos specs**. Dice que una alarma sin confirmar "se apaga sola"; el simulador y las specs dicen que suena sin tope. Lo tiene que decidir el producto.

------------------------------------------------------------------------

## 1. Ciclo de vida

### 1.1 Arranque

- **Web.** `registry.loadAll()` lee cada `PB-XXXXXX.json` de la carpeta de estado (patrón `reg:12`) y por cada uno hace `#start` (escribe el estado, `reg:107-122`) y después `boot()` (`reg:42-49`, `simweb:64`).
- **Alta desde la web.** `POST /admin/provision` → `registry.create` → `newSimState` → `boot()` (`ws:383-399`, `reg:76-90`).
- **Estado inicial** (`state:48-63`): `v:0`, `alarms:[]`, `boot:0`, `seq:0`, `batteryMv:4100`, `fw:'sim-1.0.0'`, `queue:[]`, `offline:false`, `lastBatch:[]`.
- **CLI.** Lee el estado, o lo crea si recibe `--secret`, y llama a `sim.boot()` (`cli:53-59,146`).
- **`boot()`** hace, en este orden (`dev:203-213`):
  1.  `boot += 1`, `seq = 0`;
  2.  toma `dropped` y lo pone en 0;
  3.  encola `boot {fw, dropped}` con id `CODE-<boot>-1`;
  4.  `#flush()` (POST /events);
  5.  `#sync('boot')`.
- **Orden verificado por test:** primero `/events`, después `/sync` (`ut:102-116`).

### 1.2 Primer sync

- **Body** (`dev:785-791`): `{v, batt_mv, boot, fw, reason}`.
- **Qué hace el servidor** (`be/modules/devices/sync.ts`):
  - graba `last_seen_at`, batería y fw (`:44-48`);
  - si `v` es igual, libera los alias provisorios (`:51`, ADR 0027);
  - evalúa `battery_low` y `device_back` en la misma transacción (`:53-80`);
  - manda `alarms` solo si `v` difiere (`:40,82,95-100`).
- **Pastillero nuevo:** `v=0` contra un servidor en 0 da "sin cambios". El test de integración lo muestra: queda `boot:1`, `v:0` y `last_seen_at` deja de ser null (`it:229-243`).
- **Al recibir la respuesta** (`dev:792-815`):
  - guarda `next_sync_s`;
  - si viene `alarms`, reemplaza el set entero, adopta `v` y vuelve el contador de provisorios a 30000 (`dev:796-799`);
  - mide la deriva `now - reloj_de_firma` y **solo la loguea** si pasa de 5 s (`dev:813-814`).

### 1.3 Cadencia

- **Tick cada 1 s** en la web (`simweb:79-91`). En el CLI el intervalo es `max(100, min(1000, 60000/scale))` ms (`cli:177`). Si el tick anterior sigue en curso, se saltea (`reg:93-105`, `simweb:80-81`).
- **Qué hace cada tick, en orden** (`dev:612-663`):
  1.  vencimiento del portal;
  2.  cambio de minuto: evaluar alarmas;
  3.  patrón de sonido y `missed`;
  4.  sync por temporizador si `now >= nextSyncAtMs`.
- **Intervalo** = `next_sync_s` del servidor, que es `SYNC_INTERVAL_MIN*60` con default 3600 (`be/modules/devices/sync.ts:98`, `be/config.ts:126`). Antes del primer sync vale 3600 (`dev:28,172`). El modo "fast" (60 s) es solo del simulador (`dev:569-571`).
- **Cada `#sync` reprograma el próximo** a `now + intervalo` al empezar (`dev:779`), aun sin Wi-Fi o si falla. Por eso un sync fallido no se reintenta hasta el intervalo siguiente.
- **Syncs fuera de la cadencia** y su `reason`:

| Disparador                                                                | Eventos                 | `reason`                                 | Cita                                          |
|---------------------------------------------------------------------------|-------------------------|------------------------------------------|-----------------------------------------------|
| Arranque o corte de energía                                               | `boot` → flush          | `boot`                                   | `dev:203-213, 388-408`                        |
| Empieza una alarma                                                        | `alarm_started` → flush | `alarm`                                  | `dev:640-642`                                 |
| Confirmación                                                              | `confirmed` → flush     | `button`                                 | `dev:676-678`                                 |
| Botón fuera de alarma                                                     | `button_press` → flush  | `button`                                 | `dev:232-234`                                 |
| Edición local                                                             | `local_change` → flush  | `change`, solo si el flush no sincronizó | `dev:686-688`                                 |
| La `v` de /events difiere de la local                                     | —                       | `change`                                 | `dev:843-848`                                 |
| Vuelve el Wi-Fi, cierra el portal, se aplica batería, "Sincronizar ahora" | flush (salvo "ahora")   | `timer`                                  | `dev:275-278, 259-261, 618-620, 286-288, 293` |
| `missed`                                                                  | flush                   | **ninguno**                              | `dev:657-658`                                 |

- **Doble sync.** `boot`, `alarm`, `button` y el Wi-Fi que vuelve hacen **dos** syncs cuando el lote devuelve otra `v`: el `change` de adentro del flush más el propio. Solo `commitLocalChange` lo evita, con `synced` (`dev:687-688`).

### 1.4 Persistencia (equivale a la flash)

- **Escritura atómica** con temporal + rename (`state:74-79`).
- **Cuándo se escribe:**
  - en cada `#enqueue` (`dev:724`);
  - después de cada flush exitoso (`dev:842`) y de cada sync exitoso (`dev:815`);
  - al cambiar Wi-Fi, modo de sync, pantalla o preferencias (`dev:269,299,311,331`).

| Campo (`state:21-46`)                                                 | Para qué                             | ¿Va al firmware?                                      |
|-----------------------------------------------------------------------|--------------------------------------|-------------------------------------------------------|
| `code`, `secretHex`, `tz`                                             | Identidad, firma y zona IANA         | Sí (`/device.json`; el firmware usa offset fijo)      |
| `v`, `alarms`                                                         | Versión y set vigente; suena sin red | Sí (`/alarms.json`)                                   |
| `boot`, `seq`                                                         | Ids de evento únicos tras cortes     | `boot` sí; `seq` el firmware lo reinicia en cada boot |
| `queue`                                                               | Cola sin Wi-Fi                       | Sí (`/queue.jsonl`)                                   |
| `nextProvisionalId`, `dropped`                                        | ADR 0020 y tope de cola              | Sí (`/counters.json`)                                 |
| `batteryMv`                                                           | Simula la medición de A0             | No: el firmware mide                                  |
| `fw`                                                                  | Versión                              | Constante de compilación                              |
| `offline`, `lastBatch`, `syncMode`, `display`, `nickname`, `autoPair` | Herramientas del simulador           | No                                                    |

- **Solo en memoria (la "memoria RTC" del simulador),** se pierde con `powerCut` (`dev:163-167`): `#ringing`, `#portalUntilMs`, `#config`, `#confirmedBlink`.
- **Del proceso, no persistido** (`dev:169-179`): `#firedToday`, `#lastMinuteKey`, `#nextSyncS`, `#nextSyncAtMs`, estado del último sync, requests, outcomes y log.
- **Ejemplos reales** en `.device-sim/` (se omite `secretHex`):
  - `PB-JC4L9L`: `v:7`, `boot:6`, `seq:9`, `display:true`, `nextProvisionalId:30000`. Tres alarmas:
    - `i:2` 00:05, `d:127`, `p:0`, "la rosa";
    - `i:5` 18:00, `d:2` (martes), `p:1`, "amarilla";
    - `i:6` 15:25, `d:16` (viernes), `p:1`, "ibuprofeno color departa" (24 caracteres: llega recortada).
    - `lastBatch` = un `missed`.
  - `PB-WBXJPL`: `v:0`, `boot:1`, `lastBatch` = `boot {fw, dropped:0}`.

------------------------------------------------------------------------

## 2. Cálculo de la próxima alarma

### 2.1 Disparo, en `#tick` (`dev:623-645`)

- Solo cuando cambia el minuto local (`yyyy-LL-dd HH:mm` en `state.tz`) y **solo si no hay otra sonando**.
- Elige la **primera** alarma del array que cumple las cuatro condiciones:
  - `a === 1`;
  - `t === HH:mm` actual;
  - `d & bit(díaISO)`, con `bit = 1 << (iso-1)`, lunes = bit 0 (`be/modules/alarms/days.ts:51-53`);
  - que no esté en `#firedToday` con la clave `"${i}:${fechaISO}"`.
- La agrega a `#firedToday`. Ese registro se vacía al pasar por 00:00 (`dev:626`); igual la clave lleva la fecha.

### 2.2 Próxima alarma (solo para mostrar), `#nextAlarm` (`dev:583-610`)

- Recorre del día 0 al 7. Por cada alarma activa que tiene el bit de ese día arma `at = día@HH:MM:00` en la zona.
- Descarta `at <= now` y las ya disparadas. Se queda con la de menor `atMs` y corta en el primer día que tenga alguna.
- El día 7 cubre "mismo día de la semana que viene".
- En empate exacto gana el orden del array. El set del servidor viene ordenado por `local_id` (`be/modules/alarms/compact.ts:18`), igual que el criterio (hora, id) de `PastilleroFirmware/src/core/schedule.h:34-37`.

### 2.3 Zona horaria

- El simulador usa la zona IANA del estado con luxon (`dev:584,614`), que maneja horario de verano si lo hubiera.
- El firmware usa `TZ_OFFSET_MIN = -180` fijo (`PastilleroFirmware/src/config.h:27`, `fwspec:78`). La zona **no viaja en el contrato**; la spec lo deja pendiente (`fwspec:217`). Para Argentina, sin horario de verano, da igual.
- Algoritmo para el firmware, ya implementado en `schedule.h:30-44`:
  - `local = utc + off*60`;
  - `díaISO = ((floor(local/86400) + 3) % 7) + 1`, porque el 1970-01-01 fue jueves;
  - `at_utc = medianoche_local + hh*3600 + mm*60 - off*60`.

### 2.4 Período día/noche

- El simulador **nunca recalcula** el período de una alarma que viene del servidor: usa `p` tal cual para la casilla (`dev:517,603,672`; `app:368-370`).
- **La casilla = (día local de la ocurrencia, `p`)**, con el día tomado del **inicio** de la alarma (`dev:516,669-671`). Ejemplo: 00:05 con `p:0` un martes es "martes de día".
- Solo para alarmas creadas en el pastillero el período se deriva así: `hora < 15 ? 0 : 1`. El 15 está **escrito en el código** (`dev:149-151`; la UI lo propone en `app:944-946` y se puede cambiar). No lee `PERIOD_CUTOFF_HOUR` (`be/config.ts:125`).

### 2.5 `every_other_day`

- **No existe para el pastillero.** El set compacto solo lleva bitmask (`be/modules/alarms/types.ts:44-51`).
- El bot rechaza "día por medio" (`be/modules/conversation/reducer.ts:612-616`, `be/texts/es-AR.ts:236`).
- El planner lo saltea (`be/modules/occurrences/planner.ts:45`).
- Un `local_change` siempre crea alarmas `weekly` (`be/modules/devices/events.ts:149`). ADR 0001 lo deja fuera del contrato.
- `toCompactSet` no filtra por frecuencia (`compact.ts:12-27`) y la validación admite `d=0` en `every_other_day` (`be/modules/alarms/validation.ts:56-67`). **Regla para el firmware:** si llega `d=0`, la alarma no suena nunca y no tiene que romper nada (inferencia defensiva).

------------------------------------------------------------------------

## 3. Ciclo de una alarma

Línea de tiempo relativa a T0, el primer tick dentro del minuto HH:MM (hasta ~1 s después de :00):

| t                                | Qué hace                                                                                                                                                | Cita                                            |
|----------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------|
| T0                               | Arma `#ringing = {alarm (copia), startedAtMs: now, missedSent:false}`. Encola `alarm_started {alarm:i}`, `ts=floor(now/1000)` → flush → `sync('alarm')` | `dev:636-643, 715`                              |
| T0 (mismo tick)                  | Fase `on`: suena                                                                                                                                        | `dev:647-653`                                   |
| T0+60 s, +120 s…                 | Alterna `on`/`off` cada 60 s, sin tope: `floor((now-start)/60000) % 2 === 0` → `on`                                                                     | `dev:579-581`, `ut:151-166`                     |
| T0+180 s (primer tick ≥)         | `missedSent=true`, encola `missed {alarm}` → flush, **sin sync**. Sigue sonando. Cae al empezar el **segundo minuto de silencio** (180/60 = 3, impar)   | `dev:654-659`                                   |
| Botón en cualquier momento       | `#ringing=null`. Tres parpadeos durante 1,5 s en la casilla del inicio. Encola `confirmed {alarm}` → flush → `sync('button')`                           | `dev:665-679`, `ut:168-175`                     |
| Confirmación después de `missed` | El mismo evento `confirmed`. **El pastillero no distingue.** El servidor pasa a `confirmed_late` y avisa `late_confirmed`                               | `be/modules/occurrences/state-machine.ts:85-91` |
| Fin                              | **Solo** con el botón. No hay evento de "fin". Un corte de energía la pierde sin `confirmed`                                                            | `dev:388-399`, `ut:177-188`                     |

- **Del lado del servidor**, como respaldo:
  - con `alarm_started` agenda `missed-fallback` a +5 min;
  - sin `alarm_started` a los +10 min, la toma pasa a `unknown` y sale `device_unreachable` (spec §6 y §10 del backend).
- **El `ts` del evento importa.** El servidor asocia el evento a la ocurrencia que esté a ±20 min de ese `ts` (`be/modules/occurrences/matching.ts:11`). Si no encuentra, usa el slot más cercano y loguea "reloj corrido" (`be/modules/occurrences/service.ts:70-90`).
  - Una confirmación hecha más de 20 min después cae en esa segunda rama: igual resuelve, con un warning.
  - El firmware fija el `ts` de `missed` en `startedAt+180` (`fwadr2:24-25`). El simulador usa el momento del tick: diferencia mínima.
- **Patrón audible dentro del minuto "on"** en la UI: beeps de 220 ms cada 500 ms a 2700 Hz (`app:416-419`). No es un tono continuo.
- **LED:** prendido durante toda la alarma, con pulso en la fase `on` (`css:364-378`; ADR 0026:77-78).

### Dos alarmas juntas

- **Lo que hace el simulador:** si cambia el minuto mientras otra suena, no evalúa nada (`dev:627`). La alarma que vencía **no se marca** como disparada, y como el disparo exige el minuto exacto, **no suena nunca**.
  - `nextAlarm` también la saltea (`at <= now`, `dev:593`).
  - Del lado del servidor esa toma termina en `unknown` y sale `device_unreachable`.
  - **Es un bug del simulador.** No hay test que lo cubra.
- **Lo que tiene que hacer el firmware:** "espera; al confirmar la primera arranca la segunda de inmediato, con sus propios eventos" (`fwspec:125`), con `nextOccurrenceAfter` (`schedule.h:39-44`, `fwadr2:64-69`).
- **Dos alarmas a la misma hora en días que se solapan:** el servidor no las permite (ADR 0004). Si llegaran por un set local inválido, el simulador toma la primera del array.

------------------------------------------------------------------------

## 4. Sin Wi-Fi: cola, reintentos, lotes y duplicados

- **"Sin conexión"** = `offline` o portal abierto (`dev:565-567`).
- **Encolar:**
  - id `${code}-${boot}-${seq}`, con `seq` que sube antes de usarse, así que el primero es 1 (`dev:711-713`);
  - `ts` del reloj del pastillero (`dev:715`);
  - log "(encolado, sin Wi-Fi)" (`dev:725`).
- **Tope de 200:** descarta los **más viejos** y los suma a `dropped`, que viaja en el próximo `boot` (`dev:32,719-722,207-209`).
- **Flush** (`dev:822-867`):
  1.  Toma los **primeros 20** (`dev:33,823`). Nunca reordena. El servidor acepta hasta 100 por lote (`be/modules/devices/schemas.ts:63`).
  2.  Sin conexión o con la cola vacía, no hace nada (`dev:824`).
  3.  POST firmado (`dev:728-776`): nonce nuevo en cada intento (`:731`), timeout de 15 s (`:38,762`), y una respuesta no 2xx lanza error (`:767`).
  4.  **Saca de la cola** lo que vuelve en `accepted ∪ duplicates ∪ rejected` (`dev:830-832`). Un `rejected` figura también en `accepted` (ADR 0016:25-30). Queda en `lastBatch` (`:827`).
  5.  Si `result.v ≠ v` local → `sync('change')` y **termina**. No sigue con el resto de la cola (`dev:843-849`).
  6.  Si el lote vino lleno (20), quedan eventos y la cola se achicó, se llama de nuevo. Si el servidor no sacó nada, corta (`dev:852-859`; test `ut:227-234`).
  7.  **Error de red o HTTP:** loguea y deja la cola como estaba. **No reintenta** (`dev:861-866`).
- **Cuándo se reintenta:** solo en otro flush. Disparan uno: un evento nuevo, `setWifi(true)` (`dev:275-277`), el cierre del portal (`dev:259-261,616-620`) o `resendLastBatch`. **El sync por temporizador no hace flush** (`dev:662`). Probado: el Wi-Fi que vuelve manda todo (`ut:192-204`, `it:270-289`).
- **Duplicados:** `resendLastBatch` reenvía `lastBatch` y el servidor los devuelve en `duplicates` sin efecto (`dev:454-465`; `rb:192-193`). La idempotencia la da `device_event.event_id` (`be/modules/devices/events.ts:217-231`).
- **Mientras no hay Wi-Fi:** las alarmas suenan igual y las ediciones locales se adoptan enseguida (`dev:682-685`).

------------------------------------------------------------------------

## 5. Edición local (`local_change`) e ids provisorios

### 5.1 Recorrido

- **`enterConfig`:** copia el set a `#config`, que está en RAM y se pierde con un corte (`dev:410-417`).
- **`cancelConfig`:** descarta (`dev:419-426`).
- **`exitConfig(alarms)`** (`dev:429-446`):
  - a cada alarma **sin `i`** le asigna `#nextProvisionalId()`: arranca en 30000, se persiste y sube 1 por vez (`dev:31,573-577`);
  - después llama a `#commitLocalChange`.
- **`#commitLocalChange`** (`dev:681-689`):
  1.  filtra **solo `a===1`**: desactivar una alarma equivale a sacarla del set;
  2.  **el pastillero adopta ese set ya** y suena con él aunque no haya red;
  3.  **no cambia `v`**;
  4.  encola **un solo** `local_change {base_v: v_actual, alarms: activas}`;
  5.  hace flush y, si el flush no sincronizó, `sync('change')`.
- **Del lado del servidor** (`events.ts:118-200`, ADR 0016): reconcilia, sube `v`, crea alarmas con `local_id` real y alias `provisional_id`, avisa `local_change` a todos los links, y el sync siguiente trae el set con ids reales (`ut:238-249`, `it:291-339`).
- **Reinicio del contador de provisorios:** vuelve a 30000 **solo cuando un sync trae `alarms`** (`dev:799`). ADR 0027 hizo que el servidor tolere ese reuso.

### 5.2 Validaciones y alarma de prueba

- **Lo que valida el simulador:**
  - en la UI: hora válida, al menos un día y etiqueta no vacía (`app:1023-1031`);
  - en el borde zod: `i` 1..32767 opcional, `d` 1..127, `n` 1..24 recortado, máximo 32 alarmas (`ws:60-69,83`);
  - **no valida solapes**.
- **Alarma de prueba** (`dev:356-385`): `now + N` min redondeado al minuto siguiente; corre un minuto si choca con otra activa el mismo día; `d` = solo el bit de hoy; `p` por la regla de las 15; `n='prueba'`; un `local_change` con el set completo más la nueva.

### 5.3 Conductas implícitas a corregir en el firmware

- **(a) `local_change` rechazado → divergencia.** Ejemplo: dos activas a la misma hora. El servidor guarda el evento sin aplicarlo y no sube `v` (ADR 0016). El pastillero ya adoptó su set y en el sync siguiente `v` coincide, así que nunca recibe el del servidor.
  - El firmware tiene que validar localmente lo mismo que el servidor: hora, al menos un día, etiqueta, sin solapes, máximo 32.
  - Y, ante un `rejected` de su `local_change`, volver al último set del servidor (guardar una copia) o forzar un resync (inferencia).
- **(b) Id provisorio viejo en una alarma que está sonando.** `#ringing` guarda una copia de la alarma (`dev:638`). Si suena con `i=30000`, después un sync adopta el id real, y un sync con `v` al día libera el alias (`be/modules/devices/sync.ts:51`), entonces el `confirmed {alarm:30000}` termina en `UnknownAlarmError`, que es un `ValidationError`, y queda `rejected` (`be/modules/occurrences/service.ts:51,62-68`). La toma se pierde y el servidor manda "no confirmó".
  - Recomendación: al adoptar un set mientras suena, no liberar el id de la alarma en curso, o pedir que el servidor conserve el alias mientras haya una ocurrencia `ringing` (cambio de contrato; inferencia, sin test).
- **(c) Sync durante la edición.** Si entra un sync mientras se edita, el editor sigue con la copia vieja y al salir sobrescribe: por LWW se desactiva lo que el bot creó en el medio. Sugerencia: no sincronizar mientras se edita, con 60 s de tope según el manual (inferencia).

### 5.4 Etiqueta

- Llega en ≤ 24 ASCII imprimibles, derivada y sin repetidas, con sufijo " 2" (`be/modules/alarms/label.ts:9,48-58,75-93`).
- El servidor conserva la etiqueta larga si el pastillero devuelve la corta sin cambios (ADR 0016:19).
- Con solo los botones DÍA y HORA no se puede escribir una etiqueta: el firmware necesita un nombre fijo para las tomas nuevas. El CLI usa `"local"` (`cli:117`).

------------------------------------------------------------------------

## 6. Batería

- **`batt_mv` va en cada sync** (`dev:787`). En el simulador es un valor fijo: 4100 al crear (`state:57`), o lo que se cargue en la UI (rango 2800–4600, `html:124`; el borde valida 2500–5000, `ws:80`), o 3300 con la tecla `l` (`cli:127-128`).
- **El evento `battery {mv}`** sale **solo** cuando se cambia el valor a mano: encolar → flush → `sync('timer')` (`dev:282-290`). No hay medición periódica.
- **Del lado del servidor:**
  - el aviso `battery_low` sale **del sync** (`batt_mv < BATTERY_LOW_MV`, default 3500, máximo 1 por día; `be/modules/devices/sync.ts:55-56,77-79`; `be/config.ts:130`);
  - el evento `battery` **solo actualiza** `battery_mv` y no dispara ningún aviso (`be/modules/devices/events.ts:108-110`).
  - Para el firmware alcanza con un `batt_mv` bien medido en cada sync; el evento es opcional (por ejemplo, al cruzar el umbral; inferencia).
- **La UI** pinta en rojo por debajo de 3500 (`app:312`) y la OLED dibuja la barra entre 3300 y 4500 mV (`app:515`).
- **Hardware real (inferencia, a medir).** El divisor externo es 100k/27k sobre A0. El D1 Mini ya trae 220k/100k entre el pin A0 y el ADC (0–3,2 V), y ese divisor carga al externo.
  - Con 4,5 V el ADC ve ~0,28 V (~287 cuentas): unos 16 mV por cuenta.
  - El firmware asumía 220k/100k (`fwspec:34`, `config.h:53`, `MV_PER_COUNT 4.70`). Hay que recalibrar contra el multímetro, como dice el manual.

------------------------------------------------------------------------

## 7. Botón: todas sus semánticas

| Gesto                                                            | Si suena una alarma                               | Si no suena                                                                                                                      | Con el portal abierto                          | Cita                                                  |
|------------------------------------------------------------------|---------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------|-------------------------------------------------------|
| Corto (`pressButton`)                                            | Confirma (§3)                                     | `button_press` → flush → `sync('button')`. Del lado del servidor cierra el pairing pendiente si lo hay; si no, solo un log debug | **Se ignora** (log)                            | `dev:221-237`; `be/modules/devices/events.ts:102-106` |
| Largo, 5 s (`holdButton`)                                        | **Confirma**: cuenta el flanco, no abre el portal | Portal `Pastillero-<últimos 4 del código>` por 5 min, sin servidor                                                               | **Reabre y extiende** los 5 min: no hay guarda | `dev:240-252, 561-563`; `ut:206-218`                  |
| Botón automático (`pairButton`, "vincular solo", solo simulador) | No aprieta (`ringing`)                            | `button_press`                                                                                                                   | No aprieta (`portal`)                          | `dev:340-350`; `aw:196-208`                           |

- **Gesto en la UI** (`app:564-598`):
  - al apretar, beep de 1800 Hz / 70 ms;
  - si se suelta antes de 5 s, manda `button`;
  - a los 5 s, doble beep de 2200 Hz / 90 ms separados 160 ms, y manda `button-hold`;
  - si se suelta después, no manda nada;
  - Enter o Espacio = corto.
- **Prioridades:** confirmar le gana a todo. No existe `button_press` mientras suena. Con el portal abierto, el corto queda muerto.
- **"Vincular solo":** aprieta una vez por vinculación (clave código + vencimiento, `aw:200-206`) y reintenta en la consulta siguiente si estaba sonando o con el portal abierto (`aw:205`; ADR 0028:68). **No existe en el hardware**: apretar el botón físico prueba la posesión (ADR 0028:70-71).
- **El pastillero no sabe si hay un pairing pendiente.** El banner de la UI viene del admin del backend (`app:1261-1290`), no del contrato. El texto del bot pide apretar el botón dentro de 10 min (`be/texts/es-AR.ts:204`).
- **Cada pulsación corta fuera de alarma emite un evento**, haya pairing o no. Cuesta 2 requests contra el tope de 60 cada 10 min (`rb:305`). Conviene un antirrebote de "ráfagas" en el firmware (inferencia).
- **Modo configuración:** en el simulador **no es un gesto**, es un botón "solo simulador" (`html:150-152`). En el hardware armado es DÍA + HORA durante 3 s, según el manual.

------------------------------------------------------------------------

## 8. Qué muestra la UI y cómo llevarlo a LCD 16x2 + LED rojo/verde + buzzer

### 8.1 Qué muestra hoy la UI

- **Cabecera** (`app:296-319`):
  - código y línea `firmware {fw} · arranque #{boot} · {tz}`;
  - chips: Wi-Fi (conectado / sin Wi-Fi / portal), `Pilas X.XX V` (rojo por debajo de 3500), `Alarmas vN`, y "Último sync falló" si corresponde.
- **Caja de 7×2 casillas** (`app:321-389`): cada casilla lista sus alarmas (`HH:MM etiqueta`) y marca el día de hoy. La casilla que suena tiene el LED prendido y pulso en la fase `on`; al confirmar hace 3 parpadeos de 0,5 s (`css:376-382`).
- **Buzzer:** "BZZZ… suena", "Calla 1 min (sigue la alarma)" o "en silencio" (`app:407-415`).
- **Cuentas regresivas** (`app:436-488`): sonando desde hace…, "no confirmó" en mm:ss o "enviado", próxima toma con su casilla, próximo sync o "sin Wi-Fi", cierre del portal.
- **OLED opcional** (`app:496-553`):
  - hora grande, `WiFi` / `AP` / `--`, barra de pilas;
  - tres líneas ASCII de hasta 21 caracteres, con esta **prioridad: configuración \> portal \> sonando \> próxima \> sin alarmas**;
  - mientras suena parpadea `>> SONANDO <<` cada 500 ms.
- **Paneles de depuración:** alarmas con `v`, cola y resultados, requests, log, contactos del admin. Son solo del simulador.

### 8.2 Propuesta para el hardware

Juego de caracteres del LCD: ASCII más 8 caracteres propios, para sol/luna, Wi-Fi y batería por niveles.

| Estado                                                           | Línea 1 (16)                                                   | Línea 2 (16)                                                                     | LED                                                                                 | Buzzer                                        |
|------------------------------------------------------------------|----------------------------------------------------------------|----------------------------------------------------------------------------------|-------------------------------------------------------------------------------------|-----------------------------------------------|
| Arranque (2–3 s)                                                 | `Pastiya v0.0.1`                                               | `Cod PB-ABC234`                                                                  | — (el rojo destella solo al arrancar, según el manual: no usarlo para señalizar)    | beep corto                                    |
| Reposo, durmiendo (luz de fondo apagada; la pantalla queda fija) | `Prox MIE 20:00` + ☾/☀ en la columna 15                        | etiqueta recortada a 13 + icono Wi-Fi + icono batería                            | apagados (obligatorio antes de dormir)                                              | —                                             |
| Reposo, despierto tras tocar algo                                | `MIE 14:32 W ▮▮`                                               | alterna cada 3 s: `Prox MIE 20:00 ☾` / etiqueta con desplazamiento si pasa de 16 | —                                                                                   | —                                             |
| Sin alarmas                                                      | igual                                                          | `Sin alarmas` / `Cod PB-ABC234`                                                  | —                                                                                   | —                                             |
| **Sonando, fase on**                                             | casilla en texto: `MIERCOLES NOCHE` (15), parpadea cada 500 ms | etiqueta (desplazamiento) / `Apreta CONFIRMAR`                                   | **rojo parpadeando** (el manual dice "parpadea")                                    | 220 ms prendido / 280 ms apagado durante 60 s |
| **Sonando, fase off**                                            | casilla fija                                                   | igual                                                                            | rojo fijo: la toma sigue pendiente                                                  | silencio 60 s                                 |
| Confirmada                                                       | `Toma confirmada`                                              | casilla                                                                          | **verde: 3 parpadeos en 1,5 s**; rojo apagado                                       | apagado                                       |
| Botón corto fuera de alarma                                      | `Boton enviado`                                                | `Enviando...` → `Listo` o `Sin WiFi (cola)`                                      | verde 1 parpadeo; rojo 2 cortos si falla                                            | beep de 70 ms                                 |
| Portal (5 s)                                                     | `WiFi: conectate`                                              | `Pastillero-C234` (15) / `cierra en 4:59`                                        | verde lento                                                                         | doble beep                                    |
| Configuración (DÍA + HORA 3 s)                                   | `NUEVA TOMA 08:00` (HORA cambia la hora)                       | `LMXJV-- NOCHE` (DÍA cambia los días; período automático, corte 15)              | rojo y verde alternando                                                             | beep por tecla                                |
| Pilas bajas (`batt_mv` \< 3500)                                  | icono `B!`                                                     | en reposo `Cambiar pilas`                                                        | —                                                                                   | —                                             |
| Sin hora (tras un corte)                                         | `Sin hora --:--`                                               | `Buscando WiFi..`                                                                | rojo doble parpadeo por cada intento fallido (la spec pide doble beep, `fwspec:80`) | —                                             |
| Información (HORA corto en reposo)                               | `PB-ABC234 v7`                                                 | `fw0.0.1 4.21V` / `sync ok`/`falla`                                              | —                                                                                   | —                                             |

- **Salida de la configuración:** CONFIRMAR guarda y sale con un solo `local_change`. 60 s sin tocar sale sin guardar.
- **Equivalencias de LEDs:**
  - el rojo reemplaza "el LED de la casilla mientras suena";
  - el verde, los "tres parpadeos al confirmar";
  - la casilla, que el simulador indica con 14 LEDs, en el LCD va escrita.
- **Buzzer activo:** tiene frecuencia fija. Las alturas distintas del simulador se convierten en duraciones distintas.

------------------------------------------------------------------------

## 9. Conductas implícitas del simulador que no están en las specs ni en los ADRs

**Para replicar:**

1.  **Antes de cada sync se vacía la cola.** En el arranque, primero `events` y después `sync` (`dev:210-211`; `ut:109-112`).
2.  **Correspondencia entre evento y `reason`:**
    - `alarm_started` → `alarm`; `confirmed` y `button_press` → `button`; `local_change` → `change`;
    - `battery`, Wi-Fi que vuelve, portal cerrado y sync manual → `timer`;
    - `missed` no sincroniza (tabla de §1.3).
3.  **Una `v` distinta en la respuesta de /events dispara un sync en el mismo despertar** (`dev:843-848`; `fwspec:159` lo dice).
4.  **Registro de alarmas ya disparadas por (id, fecha local).** Evita volver a sonar si se confirma dentro del mismo minuto (`dev:629-637`). El firmware necesita su equivalente: la última ocurrencia disparada, guardada en memoria RTC.
5.  **La alarma en curso guarda una copia de su definición.** Un sync durante la alarma no la interrumpe ni le cambia la etiqueta o la casilla (`dev:638`).
6.  **La casilla y el parpadeo se toman del momento de inicio**, no del de confirmación (`dev:669-671`). Una alarma de 23:59 que se confirma después de medianoche parpadea en la casilla del día anterior.
7.  **`missed` sale una sola vez y no sincroniza** (`dev:654-659`).
8.  **Puede haber sync por temporizador mientras suena** (`dev:662`). El firmware, en cambio, manda los eventos y apaga el radio (`fwspec:70`).
9.  **Con el portal abierto:**
    - las alarmas siguen sonando y los eventos se encolan;
    - el botón corto se ignora;
    - al cerrar (por guardar o por vencer) hace flush y `sync('timer')` (`dev:255-263,616-620`).
    - Consecuencia: WiFiManager tiene que correr **en modo no bloqueante** (`setConfigPortalBlocking(false)` + `process()`), si no la alarma no suena con el portal abierto (inferencia).
10. **SSID = `"Pastillero-" + code.slice(-4)`**: con `PB-TESTAB` da `Pastillero-STAB` (`dev:562`; `ut:210`).
11. **Edición local:**
    - solo viajan las activas;
    - el set se adopta antes de enviarlo;
    - `v` no cambia hasta el sync;
    - `base_v` = `v` al salir;
    - el contador de provisorios se reinicia **solo cuando un sync trae set** (`dev:681-689,799`).
12. **La alarma de prueba evita chocar** con otra activa del mismo minuto y día (`dev:360-370`; `ut:252-259`).
13. **La corrección de hora usa un umbral de 5 s contra `now`** (`dev:813-814`). El simulador solo loguea; el firmware corrige su reloj.
14. **El cálculo de "próxima alarma" mira hasta 7 días** y desempata por orden de id (`dev:586-609`).
15. **Las operaciones se hacen de a una** (`dev:537-543`). En el chip, mientras bloquea el HTTP, el botón no se lee: la confirmación tiene que ir por interrupción (`fwadr2:121-122`).
16. **Un corte de energía:**
    - pierde la alarma en curso, el portal y la configuración;
    - incrementa `boot`, reinicia `seq` y manda `boot {fw, dropped}`;
    - **no** retoma la alarma (`dev:388-408`).
17. **Prioridad de pantallas: configuración \> portal \> sonando \> próxima \> nada** (`app:521-540`), y beeps de 220/280 ms dentro del minuto que suena (`app:416-419`).

**Para no replicar (limitaciones o bugs del simulador):**

18. Pierde la segunda alarma (§3).
19. Dispara solo en el minuto exacto (`dev:632`). Si el proceso no tickea en ese minuto, no suena.
20. El sync por temporizador no reintenta la cola (`dev:662`).
21. El flush corta tras un desajuste de `v` y deja el resto de la cola para otro momento (`dev:847-848`).
22. Hace dos syncs por despertar cuando la `v` difiere (§1.3).
23. Un sync fallido espera el intervalo completo, sin los 2 reintentos de 2 y 4 s de `fwspec:72`.
24. Divergencia tras un `local_change` rechazado, y provisorio viejo mientras suena (§5.3).
25. Mantener 5 s con el portal abierto lo extiende (`dev:246`).
26. `pressButton` durante la configuración no está bloqueado en el núcleo. En la UI lo bloquea el diálogo modal (`app:1009`).

------------------------------------------------------------------------

## 10. Simulador (siempre despierto) contra ESP8266 a pilas con deep sleep, en el hardware armado

| Tema                | Simulador                                                                         | ESP8266 armado (sin DS3231 ni PCF8574)                                                                                                                                    | Consecuencia o propuesta                                                                                                                                                                                                                                                                                                                                                                             |
|---------------------|-----------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Despertar           | Tick cada 1 s, siempre                                                            | Solo por temporizador (D0 → 470 Ω → RST). **Ningún botón va a RST** y no hay alarma por interrupción                                                                      | En deep sleep **los botones no funcionan**: vinculación, configuración y portal solo andan despierto. Opciones: (a) ventana despierta de unos minutos tras encender con la llave o tras cada alarma; (b) cablear DÍA u HORA a RST con RC (CONFIRMAR **no**, porque GPIO0 en bajo al reset entra en modo flash); (c) light sleep con despertar por GPIO, con más consumo. Inferencia: decidir y medir |
| Hora                | Reloj del host, nunca se pierde                                                   | Sin DS3231: el contador RTC del ESP sigue durante el deep sleep pero **se desvía** (inferencia: varios %, medir) y **se pierde con cada corte** (llave o cambio de pilas) | Después de un corte no puede sonar ni firmar hasta tener hora. Firmar requiere hora (±300 s), así que el `now` del sync no alcanza: hace falta NTP, que la spec descarta (`fwspec:79`), o un cambio de contrato (endpoint de hora sin firma), o leer el header `Date` del 401 (inferencia: Node lo manda por defecto)                                                                                |
| Disparo             | Minuto exacto                                                                     | Puede despertar antes o después                                                                                                                                           | Despertar unos 60–120 s antes, corregir la hora (sync o NTP) y esperar despierto o en light sleep. Disparar con **ventana** (`programada ≤ now < programada + margen`, margen ≤ 20 min por el matching del servidor) más la última disparada en memoria RTC                                                                                                                                          |
| Zona horaria        | IANA                                                                              | Offset fijo de −180                                                                                                                                                       | Igual para Argentina; la zona no viaja en el contrato                                                                                                                                                                                                                                                                                                                                                |
| Red                 | Siempre "online" salvo el interruptor; `fetch` con TLS gratis                     | Conexión de 0,5 a 12 s; HTTP plano (la spec del firmware prohíbe TLS en el prototipo, `fwspec:253`)                                                                       | En AWS: la spec del backend exige cifrado en tránsito (principio 6) y HSTS. Hay que elegir entre TLS con BearSSL en el ESP (más tiempo despierto) o un endpoint HTTP aparte. Decisión pendiente                                                                                                                                                                                                      |
| Reintentos          | Ninguno; el sync espera el intervalo                                              | 2 reintentos (2 y 4 s), tope de 15 s despierto, después encolar y dormir (`fwspec:72`)                                                                                    | En cada despertar: vaciar la cola (si tiene algo) y después **un** sync                                                                                                                                                                                                                                                                                                                              |
| `boot`              | Sube solo al arrancar el proceso o con un corte, y siempre manda el evento `boot` | Cada despertar es un reset: el contador `boot` sube en **cada** despertar y el **evento** `boot` sale solo en arranque en frío (memoria RTC inválida) (`fwspec:161,194`)  | No mandar `boot` en cada despertar                                                                                                                                                                                                                                                                                                                                                                   |
| Alarma sonando      | Proceso despierto y Wi-Fi disponible                                              | Despierto todo el tiempo que suena (~40 mA + LCD con luz de fondo), radio apagado salvo para enviar                                                                       | Sin tope de duración: el manual pide que "se apague sola". **Decisión de producto pendiente**                                                                                                                                                                                                                                                                                                        |
| Memoria RTC         | Campos del objeto                                                                 | 512 B con CRC; reanudar tras brownout (`fwadr2`)                                                                                                                          | Mismo orden de escritura que ADR 0002 del firmware                                                                                                                                                                                                                                                                                                                                                   |
| Persistencia        | JSON completo en cada evento                                                      | LittleFS con escrituras acotadas (`fwspec:169-179`)                                                                                                                       | Una escritura por evento y por despertar                                                                                                                                                                                                                                                                                                                                                             |
| Batería             | Valor fijo en mV                                                                  | A0 con doble divisor (ver §6)                                                                                                                                             | Recalibrar. El LCD está sobre el riel de pilas: **consume durante el deep sleep** (inferencia: 1–2 mA sin luz de fondo, más que el ESP dormido) y pierde contraste cuando baja la tensión. Medir                                                                                                                                                                                                     |
| Pantalla            | OLED virtual o grilla de 14 casillas                                              | LCD 16x2: el PCF8574 mantiene sus salidas mientras el ESP duerme                                                                                                          | La luz de fondo hay que apagarla a mano antes de dormir. El texto queda congelado: **no mostrar la hora en reposo**, sino la próxima toma. No reinicializar el LCD en cada despertar para evitar parpadeo (inferencia)                                                                                                                                                                               |
| Botón               | Uno solo, sin antirrebote                                                         | Tres: CONFIRMAR en GPIO0 (pin de arranque), DÍA en GPIO12, HORA en GPIO13; antirrebote de 50 ms; el primer flanco tras arrancar o reanudar no cuenta (`fwadr2:47-53`)     | Confirmar por interrupción mientras hay red. CONFIRMAR apretado al encender = la placa no arranca                                                                                                                                                                                                                                                                                                    |
| LEDs                | 14 casillas                                                                       | Rojo en GPIO2 (al arrancar tiene que estar en alto; el LED azul de la placa también está en GPIO2 y prende en bajo), verde en GPIO15 (en bajo al arrancar, sirve)         | Con el rojo apagado, el LED de la placa queda prendido (inferencia, coincide con las fotos): consume despierto                                                                                                                                                                                                                                                                                       |
| Buzzer              | Web Audio                                                                         | Buzzer activo directo en GPIO14, sin transistor                                                                                                                           | Frecuencia fija; corriente limitada por el GPIO (inferencia: ~12 mA, medir volumen)                                                                                                                                                                                                                                                                                                                  |
| Vinculación         | El admin le avisa al simulador ("vincular solo")                                  | El pastillero no sabe si hay un pairing pendiente                                                                                                                         | El usuario tiene que despertarlo y apretar dentro de los 10 min: hay que ajustar el texto del bot (`be/texts/es-AR.ts:204`) a la mecánica real de despertar                                                                                                                                                                                                                                          |
| Configuración local | Diálogo que edita el set completo                                                 | DÍA + HORA 3 s, una toma por vez, 60 s de inactividad cancelan, sin teclado para la etiqueta                                                                              | Igual: un solo `local_change` con el set completo más la nueva con id provisorio; etiqueta fija; validación local para no divergir (§5.3)                                                                                                                                                                                                                                                            |

**Rate limit:** un despertar normal usa 2 requests. Con los dobles syncs del simulador pueden ser 3. El tope es 60 cada 10 min (`fwspec:134`).

Archivo: `02-simulador-como-spec.md`
