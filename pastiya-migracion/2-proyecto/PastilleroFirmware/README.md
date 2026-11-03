# Pastillero inteligente — firmware (ESP8266)

Firmware del pastillero: un D1 Mini a pilas con reloj DS3231, buzzer, un botón y LEDs de
casilla, que suena a la hora de cada pastilla aunque no haya Wi-Fi, confirma la toma con el
botón y habla con el backend por HTTP firmado. La especificación está en
[`docs/spec.md`](docs/spec.md); el contrato con el servidor, copiado e intocable, en
[`docs/contract/`](docs/contract/).

**Estado: etapa standalone sobre el armado de [ADR 0004](docs/decisions/0004-deep-sleep.md)
con light sleep ([ADR 0005](docs/decisions/0005-light-sleep.md); el deep sleep quedó
descartado con lo medido en la placa el 28/10):** sin DS3231, con LCD 16x2 I2C alimentado por
un transistor (D8), CONFIRMAR a RST (apretarlo reinicia el chip, despierto o dormido), D0 unido
a RST por 47 kΩ (ya no despierta al chip), DÍA/HORA en D6/D7 (despiertan del light sleep),
buzzer en D5 y LED RGB (verde D3, azul D4). El producto (`d1mini`) tiene reloj propio (NTP o
ajuste manual + RTC del chip, también dormido), causa del arranque por la memoria RTC, pantalla
con cuenta regresiva y porcentaje de pilas, alarma con la máquina de spec §7, alarmas con
nombre y color, historial de las últimas 30 tomas (consola `history` y la fila "Ult: ..." del
reposo; ya no está en el menú), modo de configuración (CONFIRMAR = guardar; la pantalla no
muestra teclas ni cómo entrar: eso va en el manual de usuario), portal Wi-Fi (red `Pastiya`) y light sleep en tramos de hasta 60 s con el LCD apagado. **F2
(ADR 0006):** provisionado, habla con el backend por HTTP firmado (HMAC del contrato): manda la
cola de eventos en cuanto ocurren (sonando, solo en el minuto de silencio), sincroniza el set
de alarmas por versión y corrige la hora con `now`; sin provisioning sigue standalone.
**Hasta que el dueño lo apruebe, en la placa solo se cargan los firmwares de diagnóstico** (ver
CLAUDE.md de la raíz del traspaso).

Pines (ADR 0004 y 0005): RST ← CONFIRMAR + D0 (47 kΩ) · D1/D2 SCL/SDA · D3 verde · D4 azul ·
D5 buzzer · D6 DÍA · D7 HORA · D8 transistor del LCD · A0 pilas. GPIO16 (D0) no lo maneja el
firmware, que nunca llama a `ESP.deepSleep`.

## Correr

Con [PlatformIO](https://platformio.org/) (`pip install platformio` o la extensión de VS Code):

```bash
pio test -e native                          # tests de src/core en la PC, sin hardware
pio run -e d1mini                           # compila el producto (light sleep, ADR 0005)
pio run -e d1mini_dev                       # igual, sin dormir y con logs verbosos
pio device monitor -e <env> -p COMx         # consola (DTR/RTS en falso: un reset seria CONFIRMAR)
```

**Cargar en la placa:** hasta que el dueño lo apruebe, solo los firmwares de diagnóstico
(CLAUDE.md de la raíz del traspaso). `d1mini`/`d1mini_dev` son para el cableado de ADR 0004
(el de `bench_diag_ds`) y **nunca** van sobre el cableado viejo de ADR 0003 (CONFIRMAR en D5 a
masa: el buzzer en D5 en alto sería un corto).

**Volver a cargar con D0 unido a RST** (el comando `flash` anda despierto, medido el 28/10): el
auto-reset del USB no llega a poner GPIO0 en bajo a tiempo, así que la carga la pide el propio
chip. Con el monitor abierto (DTR/RTS en falso): apretar DÍA, HORA o CONFIRMAR (despierta),
`nosleep on`, `flash` (reinicia en
modo carga, sin LCD ni buzzer) y, sin tocar nada, subir con esptool sin reset previo, por
ejemplo `pio run -e <env> -t upload --upload-port COMx` con
`upload_resetmethod = no_reset` en el env (hoy no está puesto) o, directo,
`esptool.py --port COMx --before no_reset write_flash 0x0 firmware.bin`. Para salir del modo
carga sin cargar: CONFIRMAR. Como CONFIRMAR va a RST, antes de cargar mirá también que D3/D4
lean ALTO en el `[wake] pines de arranque` del log. Al salir del modo carga la hora queda
dudosa (`08:05?`: no se sabe cuánto estuvo ahí) hasta el próximo NTP o un ajuste a mano. El
buzzer queda OUTPUT LOW durante la carga (no zumba); con CONFIRMAR apretado el chip suelta el
pin y puede zumbar bajito: eso solo lo calla un pull-down en hardware (ADR 0005 §7).

La consola del producto no escucha mientras el chip duerme (light sleep, tramos de hasta
60 s): apretá DÍA u HORA (despierta 20 s) antes de escribir; después, 60 s sin dormir por cada
comando. O usá `d1mini_dev`, que nunca duerme. Cada arranque imprime `[wake] ...` con la causa
(y los ticks del RTC) y `wake` la repite, junto con el último tramo de sueño (pedido, RTC y
`millis`) y cuántos tramos de ≥ 2 s **no** durmieron de verdad (`millis` siguió corriendo): así
se ve sin multímetro si el light sleep entra.

Uso: DÍA u HORA despiertan sin reiniciar (reposo 20 s: la hora en la fila 0 y, rotando cada
3 s en la fila 1, la próxima toma con la cuenta regresiva, la última toma y `Pilas 85%`,
`Pilas USB` o `PILAS BAJAS 15%`). CONFIRMAR también despierta (es un reset: la hora se estima
con error ≤ 30 s y se pide NTP), confirma la toma que suena y guarda el menú. DÍA+HORA 3 s
(despierto) entra al menú: DÍA baja, HORA sube, DÍA+HORA juntos pasa al siguiente campo, 60 s
sin tocar sale sin guardar.

Sin PlatformIO ni compilador en la máquina, lo mismo en docker:

```bash
scripts/native-test.sh                      # pio test -e native
scripts/native-test.sh run -e d1mini        # cualquier otro comando de pio
```

Entornos (`platformio.ini`): `d1mini`, `d1mini_dev` (no duerme, logs verbosos), `native`,
`bench_diag` (diagnóstico del armado real) y los firmwares de banco de F0 del pinout viejo
(`bench_sleep`, `bench_wake_timer`, `bench_wake_rtc`, `bench_wake_button`, `bench_buzzer`,
`bench_adc`: **no cargarlos en el armado real**, manejan D7 como salida).

Consola del producto a 115200: `help`, `time`, `time set YYYY-MM-DD HH:MM`, `alarm
list|add HH:MM dias [nombre] [color]|name id nombre|color id color|del id`, `history`, `wake`,
`ring`, `ntp`, `wifi portal|forget`, `batt`, `cal <mV>`, `queue`, `server <url>|clear`,
`provision <code> <secret_hex>|clear`, `sync`, `net`, `nosleep on|off`, `flash` (modo carga),
`reset`.

## Conectar con el backend (F2, ADR 0006)

1. En el backend (repo `Pastillero`), provisionar el pastillero. Imprime el código y el secreto
   **una sola vez**; no los pegues en tickets ni chats:

   ```bash
   npm run provision:device -- --json      # {"deviceCode":"PB-XXXXXX","secretHex":"<64 hex>","tz":...}
   ```

2. Red Wi-Fi: menú del pastillero o `wifi portal` (red abierta `Pastiya`; la pantalla dice "Red: Pastiya"), si no estaba cargada.
3. En la consola del pastillero (despertalo con DÍA u HORA antes de escribir):

   ```text
   server http://<IP de la PC con el backend>:3000
   provision PB-XXXXXX <secretHex>
   ```

   `provision` guarda `/device.json`, reinicia y el primer sync trae el set del servidor (el
   servidor pasa a ser la fuente de verdad; la cola de antes se descarta). **Las alarmas que
   tenía cargadas el pastillero se reemplazan por las del servidor**: con un pastillero recién
   dado de alta en el backend (sin alarmas), queda sin alarmas. El secreto no se vuelve a
   mostrar nunca, ni en `net`. Para cambiar de pastillero: `provision clear`.
4. `net` muestra el estado (provisionado, URL, último sync, último error, eventos pendientes,
   próximo intento); `sync` fuerza una sincronización; `queue` lista la cola. El último sync y
   el último error son *desde este arranque*: CONFIRMAR reinicia y los borra.
5. Para vincular desde el bot: con el pastillero en reposo o dormido (no sonando, no en el
   menú), apretá CONFIRMAR: manda `button_press` y sincroniza. Ojo: el reset del USB (botón RST
   de la placa, o un monitor que mueva DTR/RTS) llega igual que CONFIRMAR y también cuenta como
   pulsación. El reset que saca del modo `flash` o que corta un portal abierto, no.
6. Solo en `d1mini_test`: `selftest hmac` (vectores de firma con el BearSSL del chip) y
   `resend` (el próximo lote sale dos veces; la segunda vuelve en `duplicates`).

Solo HTTP plano en la LAN (sin TLS en el prototipo). La hora tiene que estar bien (NTP) para
firmar: con un 401 el pastillero no reintenta en bucle, espera al próximo NTP o sync. El
recorrido completo contra el backend en docker está en `scripts/hil.md`.

## Banco (F0)

1. Armar el prototipo según [`docs/wiring.md`](docs/wiring.md) (spec §3).
2. Seguir [`docs/bench.md`](docs/bench.md): cada bloque dice qué conectar, qué flashear y
   qué anotar en su tabla.
3. F0 cierra cuando: deep sleep con DS3231 < 0,30 mA; temporizador, alarma del DS3231 y
   botón despiertan 20 de 20; el chip nunca queda trabado en reset; sigue flasheando por USB.

## Estructura

```
src/
  main.cpp          arranque y loop
  config.h          constantes de spec §14 y pinout del armado (ADR 0004/0005; pin_v0 = el viejo)
  core/             lógica pura sin Arduino.h (ADR 0001 a 0005):
                    days, calendar, schedule, ds3231 (registros, sin uso), canonical (HMAC), clock,
                    event_id, event_json, event_queue (cola JSONL), events_response,
                    json_arena, alarm_machine (spec §7), snapshot_codec (memoria RTC), crc32,
                    wall_clock (reloj sin DS3231), sleep_plan, display_text (LCD), alarm_set
                    (/alarms.json y local_change), text_parse, button_tracker, config_menu,
                    wake_state (memoria RTC, causa del arranque, tramos de light sleep),
                    config_draft (lo editado en el menu, en la memoria RTC), chord_input
                    (DIA+HORA), pill_label (nombre y color), history_log (/history.jsonl),
                    battery (porcentaje de 3 AA y texto de pilas), device_api (firma, POST /sync
                    y su respuesta, URL del servidor), sync_plan (cuando conectar, reintentos)
  hal/              board (pines), lcd (con transistor), storage (LittleFS), rtc_mem, sleep (light sleep),
                    net (NTP, portal, conexion con reconexion rapida)
  net/              device_client (POST firmado: HTTPClient + BearSSL)
  app/              app (controlador), app_sync (conexion con el backend), ring (AlarmPort del
                    armado), settings (archivos)
  console/          consola serie
bench/              firmwares de banco (common/ + uno por entorno)
test/native/        tests Unity de src/core: test_core (fechas, próxima alarma, ids, vectores HMAC),
                    test_ds3231 (reloj y Alarma 1 escriben el mismo día), test_queue (cola),
                    test_alarm (patrón, missed, botón, reanudación y cortes de energía en cada punto),
                    test_standalone (reloj, sueño, textos del LCD, alarmas, consola, botones, menú),
                    test_deepsleep (nombre de la versión de deep sleep; hoy: causa del arranque con
                    light sleep, tramos, pilas, borrador del menú, DIA+HORA, nombre y color,
                    historial, pantallas nuevas), test_sync (firma por la funcion del chip contra
                    los vectores HMAC, pedidos y respuestas de /sync, URL, planificador)
docs/               spec, contrato copiado, bench, wiring, decisiones (ADRs)
scripts/            check-contract.sh, native-test.sh, hil.md
```

## Contrato con el backend

`docs/contract/` es una copia literal de `docs/spec.md` §7, ADR 0016, 0017 y 0020 y
`docs/hmac-test-vectors.md` del backend. `scripts/check-contract.sh` hace el diff contra
`BACKEND_REPO` (default `../Pastillero`); `--update` vuelve a copiar. Si algo del contrato
no cierra con el hardware, no se adapta acá: se pide el cambio al backend (CLAUDE.md).

## Reglas duras

La alarma suena aunque no haya red; ningún evento se pierde ni se duplica; la firma es
exactamente la del contrato (test nativo contra los vectores siempre en verde); la causa del
despertar se decide por la memoria RTC (en este armado, CONFIRMAR es un reset y el resto es
light sleep sin reinicio: ADR 0005); antes de dormir LCD sin alimentar, buzzer en bajo y LEDs
apagados. Lista completa en `CLAUDE.md`.
