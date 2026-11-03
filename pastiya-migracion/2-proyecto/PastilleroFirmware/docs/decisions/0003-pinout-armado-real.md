# 0003 — Pinout del armado real, reloj sin DS3231 y light sleep (etapa standalone)

Fecha: 2026-10-28 · Estado: aceptada · **Reemplaza spec §3 (pinout y hardware), §5 (DS3231),
§6 (deep sleep y causa del despertar) y §10 (un solo botón) para este prototipo**

> **Reemplazado en el pinout (§1), el light sleep (§5) y los botones del menú (§8) por
> [ADR 0004](0004-deep-sleep.md)** (cableado con deep sleep del 28/10). El resto sigue valiendo.

## Contexto

El prototipo que se armó y se midió con `bench_diag` (docs/bench.md, B0) no es el de spec §3:

- No hay **DS3231** ni **PCF8574 de LEDs**. Hay un **LCD 16x2 I2C** (backpack PCF8574 en 0x27,
  SDA=D2, SCL=D1). Después de un reinicio el bus puede quedar trabado: `Wire.status()` lo
  destraba (pasó en la placa).
- **D0 no va a RST**: el deep sleep no despierta solo. Sin soldar no hay deep sleep.
- Tres botones a masa (INPUT_PULLUP, activos en bajo): CONFIRMAR D5 (GPIO14), DÍA D6
  (GPIO12), HORA D7 (GPIO13). Nunca como salida: sería un corto.
- **Buzzer activo directo en D0** (GPIO16), sin transistor; HIGH suena. Se pone en LOW en
  `preinit()`. Nunca más de 1 s prendido seguido.
- LED RGB de **cátodo común** con la común a masa: prende con el pin en alto. Azul en D4
  (GPIO2): apagado = INPUT (en LOW prende el LED azul de la placa; queda un brillo tenue,
  aceptado por el dueño); al prender, `pinMode(OUTPUT)` explícito. Verde en D8 (GPIO15):
  apagado = OUTPUT LOW. Rojo quemado: D3 (GPIO0) solo como entrada. Antes de `ESP.restart()`
  D4 y D8 vuelven a INPUT (son pines de arranque).
- A0: divisor 100k/47k externo + 220k/100k interno = 10,75 mV/cuenta teórico (con USB lee
  ~469 cuentas, ~5,04 V). 3 pilas AA al pin 5V.
- **Light sleep forzado probado en la placa** (`lightSleep()` de bench/diag): despierta por
  tiempo (hasta 268 s por llamada) y por nivel bajo en cualquiera de los tres botones.
  `millis()` no avanza dormido; el tiempo dormido se mide con el RTC del chip
  (`system_get_rtc_time` × `system_rtc_clock_cali_proc() >> 12`). Deriva medida: ±0,15 %.

## Decisión

1. **Pinout**: `src/config.h` (`namespace pin`) pasa a ser el de arriba. El pinout viejo queda
   en `namespace pin_v0`, solo para los firmwares de banco de F0 (`bench/common` y compañía),
   que **no se cargan en este armado** (manejan D7 como salida). `bench_diag` es
   autocontenido y no cambia.
2. **Reloj sin DS3231** (`core/wall_clock`): epoch UTC = base + tiempo despierto (millis) +
   suma de tramos dormidos medidos con el RTC del chip. La hora es válida solo después de NTP
   o de un ajuste manual (menú o consola); sin hora no suena ninguna alarma y la pantalla dice
   "Sin hora / DIA+HORA 3s=Conf". La hora, los ticks del RTC y hasta dónde se atendieron las
   tomas se guardan **cada segundo despierto y antes de cada sueño** en la memoria RTC
   (bloques 128..135, con CRC32): sobreviven a un reinicio por software, watchdog o excepción
   (el RTC sigue contando) y al pin RST (el contador vuelve a cero), con un atraso de **hasta
   ~1 min** si el reset llega dormido (se pierde el tramo de sueño posterior al último
   guardado; abrir el monitor con DTR/RTS es un reset así). Si el hueco calculado pasa de
   3 min, la hora se descarta: con la calibración real un uint32 de ticks cubre ~7,6 h, y un
   hueco mayor solo sale de un supuesto equivocado sobre el contador (sin medir en la placa
   para watchdog y pin RST). Un corte de energía pierde la hora. Se usa el motivo del reset
   solo para saber si el RTC siguió contando, nunca para decidir la causa de un despertar.
3. **Memoria RTC**: los bloques de usuario 64..95 los usa eboot para el comando de OTA
   (`eboot_command`, 32 palabras): no se tocan. Alarma en curso (dos ranuras de
   `core/snapshot_codec`, 104 bytes) en 96..121; reloj en 128..135.
4. **NTP** (`hal/net`), si hay red guardada por WiFiManager: al arrancar y cada 6 h, radio
   prendida solo para eso (tope 15 s), `configTime` UTC con pool.ntp.org y time.google.com,
   radio apagada. Si falla sigue el reloj interno (reintenta en 6 h; si todavía no hay hora,
   en 30 min, 1 h, 2 h, 4 h y después cada 6 h). Una hora anterior a 2024 se descarta. Nunca
   durante una alarma: si vence una toma con NTP en curso, se corta. Si NTP adelanta el reloj
   más de 5 min **y hasta 30 min** (`NTP_JUMP_LATE_MAX_S`), lo que vencía en el salto suena
   igual; con un salto mayor solo suena lo vencido hace ≤ 5 min (si no, sonaría una dosis de
   horas o días atrás). **A confirmar con el dueño.** Si NTP (o un ajuste) atrasa el reloj
   más de 5 min, las tomas vuelven a sonar a su hora real; un atraso menor no repite una toma
   recién confirmada.
   - El portal es una red abierta: se sacan del menú y se bloquean (404) las rutas de
     WiFiManager para cargar firmware (`/update`, `/u`), borrar la configuración (`/erase`) y
     reiniciar (`/restart`): spec §16 prohíbe OTA. CONFIRMAR corta el portal (también el
     abierto desde la consola) y la pantalla lo alterna con "Conectate celu".
5. **Light sleep** entre eventos, en tramos de hasta 60 s alineados al cambio de minuto (para
   refrescar la hora del LCD) o hasta la próxima toma o el próximo NTP. Despierta con cualquier
   botón. No duerme: sonando, en configuración, en el portal, con NTP en curso, con la luz de
   fondo prendida (15 s después de un botón), con un botón apretado (salvo trabado > 30 s, que
   además deja de despertar), con un comando de consola hace menos de 60 s, con `nosleep on` o
   compilado con `DEV_NO_SLEEP` (`d1mini_dev`). Antes de dormir: luz de fondo, LEDs y buzzer
   apagados. Mientras suena no se duerme (`LIGHT_SLEEP_IN_SILENCE = false`).
6. **Alarma** sobre `core/alarm_machine` sin cambios (60 s / 60 s sin tope, `missed` a los
   180 s, confirmación con CONFIRMAR). `AlarmPort` del armado (`app/ring`): sonar = ráfagas de 3
   bips de 120 ms con 120 ms entre bips y 600 ms de pausa (~27 %, aprobado por el dueño); "LED
   de casilla" = LCD "TOMAR PASTILLA" + "HH:MM etiqueta" (o "NO TOMADA" después de los 180 s)
   con la luz de fondo y el LED azul titilando cada 400 ms; confirmación = 3 parpadeos verdes +
   "Toma confirmada" 5 s; `clearWakeFlag` y `flush` no hacen nada (sin DS3231 ni backend);
   `persist` a la memoria RTC; `enqueue` a `/queue.jsonl`.
7. **Tomas tarde** (`core/sleep_plan`, `nextDueStep` y `BusyWindow`): una toma vencida suena si
   pasó hace ≤ 5 min o si venció mientras el equipo estaba ocupado (sonando otra, en
   configuración o en un salto de NTP). El tramo ocupado **se extiende, no se pisa**: con
   tomas encadenadas (A suena; B y C vencen mientras tanto) suenan todas, una detrás de otra,
   y el tramo se borra cuando ya no queda nada vencido. Una alarma creada en el menú para una
   hora que ya había pasado antes de entrar no suena. Las tomas se revisan antes de mirar la
   combinación del menú. En el menú: si vence una toma, el portal se corta; sin cambios
   pendientes se sale del menú y suena; con cambios, suena al salir (guardar o 60 s sin tocar)
   y se avisa "Hay una toma!".
8. **Modo configuración** (aprobado por el dueño, `core/config_menu`): DÍA+HORA juntos 3 s
   (también desde dormido). DÍA = anterior/bajar, HORA = siguiente/subir (autorepetición),
   CONFIRMAR corto = elegir/siguiente campo, CONFIRMAR 3 s = guardar y salir, 60 s sin tocar =
   salir sin guardar. Para entrar hace falta una pulsación nueva de los dos: si quedaron
   apretados (un objeto encima, o desde una alarma o el menú) no se vuelve a entrar hasta
   soltarlos. Guardar con CONFIRMAR 3 s dentro de "Ajustar hora" fija la hora solo si se cambió
   algún campo (los valores se cargan con la hora de ese momento); sin hora válida, además hay
   que haber llegado a la fecha ("Falta la fecha"). Un guardado rápido desde un aviso de
   edición ("Ya hay otra a esa hora") vuelve a la edición en vez de descartarla. En "Elegir
   días" el patrón usa X para miércoles (LMXJVSD): **a confirmar con el dueño**. Menú: Alarmas
   (lista + "+ Nueva"; hora, minutos, días con presets o
   "Elegir días" recorriendo Lu..Do, Guardar/Borrar/Cancelar), Ajustar hora (HH, MM, día, mes,
   año), Wi-Fi (portal WiFiManager "Pastiya-XXXX", 300 s; al guardar, NTP) y Salir (pregunta si
   hay cambios). Hasta 10 alarmas desde el menú. Las nuevas llevan id provisorio ≥ 30000 de
   `next_provisional_id` en `/counters.json` y la etiqueta "Pastilla" (ADR 0016: una etiqueta
   vacía invalida el set). Dos alarmas a la misma hora en días que se solapan no se dejan
   guardar (el servidor rechazaría el set). Al guardar: una escritura de `/alarms.json` y un
   solo `local_change` en la cola (`core/alarm_set`), listo para el sync futuro.
9. **Ids de evento**: `boot` de `/counters.json` (sube una vez por arranque) y el código de
   `/device.json` si hay provisioning; si no, `PB-` + chip id en hex (alcanza para la forma de
   los ids; el secreto nunca se lee).

## Consecuencias

- `CLAUDE.md` y spec §3/§5/§6/§10 quedan viejas en esos puntos para este armado: manda este ADR
  (y el CONTEXTO del traspaso, sección 6.9).
- La hora depende de NTP o del ajuste manual; sin Wi-Fi deriva lo que mida el RTC (±0,15 %:
  hasta ~2 min por día dormido). A medir en la placa: deriva real en 24 h sin NTP, consumo en
  light sleep con el LCD, y si el RTC sigue contando tras `ESP.restart()` (lo dice el SDK).
- Un corte de energía pierde la hora (no hay pila de respaldo) y la alarma en curso.
- La cola de eventos se llena hasta `QUEUE_MAX` sin backend; al tope descarta las más viejas y
  lo cuenta en `dropped`.
- Si se suelda D0→RST, el deep sleep vuelve a ser posible, pero D0 hoy es el buzzer: requiere
  otro ADR.
- **`d1mini` / `d1mini_dev` NO se cargan sobre el cableado del plan del 28/10**
  (`bench_diag_ds`: D0 y CONFIRMAR a RST, buzzer en D5, verde en D3, transistor del LCD en
  D8). Este firmware pone D0 como salida en `preinit()` (con D0 unido a RST la placa queda en
  reset) y en ALTO al sonar (apretar CONFIRMAR, que en ese plan va de RST a masa, pondría
  GPIO16 en ALTO contra masa). Si el dueño elige ese armado: ADR nuevo y rehacer `config.h` y
  `hal/board`.
- **La consola no escucha mientras el chip duerme** (inferencia, sin medir: el despertar es
  solo por botones y por tiempo). Apretar un botón antes de escribir, o usar `d1mini_dev`.
- **LittleFS no se monta** si la flash real es más chica que el mapa del linker (4 MB): con
  una flash de 1 MB, el formateo automático borraría el firmware. Confirmar el tamaño con la
  línea `flash N KB` de `bench_diag` (o `[fs] flash real` de este firmware) antes de la
  primera carga.
- Seguridad del buzzer (sin transistor): además del corte de 1 s del loop, se apaga antes de
  cada escritura de la alarma a flash o a la memoria RTC (con la cola llena, encolar reescribe
  el archivo entero) y en `custom_crash_callback` (excepción). Un cuelgue sin excepción queda
  cubierto solo por el watchdog (~3 s, inferencia).
- `/counters.json` que no se puede escribir se reintenta cada 10 min o en el próximo cambio
  (no cada segundo). Si falta o está roto al arrancar, `boot` sigue desde el mayor de la cola.
