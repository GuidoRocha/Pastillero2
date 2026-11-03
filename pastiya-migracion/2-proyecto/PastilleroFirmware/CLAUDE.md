# Pastillero inteligente — firmware (ESP8266)

Este repo es el firmware del pastillero: un ESP8266 (D1 Mini v3/Pro) a pilas, con reloj DS3231, buzzer, un botón y LEDs de casilla, que suena a la hora de cada pastilla, confirma la toma con el botón y habla con el backend por HTTP firmado. La especificación completa está en @docs/spec.md y manda sobre cualquier suposición tuya. El contrato con el servidor está copiado en `docs/contract/` y es intocable desde acá.

## Cómo trabajar

1. **El hardware lo toca una persona, no vos.** No podés medir corriente ni ver si el chip despertó. Para cada cosa que dependa del hardware escribís tres piezas: el firmware de banco en `bench/`, el protocolo exacto en `docs/bench.md` (qué conectar, qué comando, qué anotar) y la tabla vacía donde van los números. Después pedís que se corra y esperás los valores. Una medición reportada vale más que cualquier cifra de la spec: si contradice algo, se actualiza la spec con un ADR.
2. **Plan antes de código**, por etapa (spec §13): archivos, módulos, qué se prueba en nativo y qué en hardware. Esperá el OK solo si el plan cambia una decisión de la spec; si no, avanzá.
3. **Una feature por vez, verificable.** Cada tarea termina con `pio test -e native` en verde, `pio run` compilando para el D1 Mini, y un resumen con qué cambió, qué hay que flashear y qué mirar en la consola.
4. **La spec decide; el contrato manda.** Si algo del contrato no cierra con el hardware, no lo adaptes: escribí el pedido de cambio en `docs/decisions/` como "cambio de contrato pendiente" y avisá; el backend lo versiona primero.
5. **Preguntá solo si estás bloqueado de verdad**: un valor medido que no tenés, una credencial, o una regla contradictoria. Decisiones menores: elegí lo simple, ADR, seguí.
6. **No degrades reglas duras** para que algo compile o pase.

## Stack y comandos

PlatformIO · framework Arduino para ESP8266 (core 3.x) · C++17 · ArduinoJson 7 · WiFiManager (tzapu) · RTClib (Adafruit) · LittleFS del core · BearSSL del core para HMAC/SHA-256 · Unity para tests nativos.

Entornos de `platformio.ini`:

- `d1mini` — firmware del producto (`pio run -e d1mini -t upload`, `pio device monitor -b 115200`)
- `d1mini_dev` — igual, con `DEV_NO_SLEEP=1` y logs verbosos
- `native` — tests de la lógica pura en la PC (`pio test -e native`)
- `bench_*` — un entorno por firmware de banco (`bench_sleep`, `bench_wake_timer`, `bench_wake_rtc`, `bench_wake_button`, `bench_buzzer`, `bench_adc`)

Scripts: `scripts/check-contract.sh` (diff de `docs/contract/` contra `$BACKEND_REPO`), `scripts/hil.md` (recorrido manual contra el backend en docker, espejo de `device-sim`).

## Convenciones

- Código, identificadores, commits y nombres de archivo en inglés; docs, ADRs y textos de consola en español. Conventional Commits.
- Estructura: `src/main.cpp` (solo arranque y loop), `src/config.h` (todas las constantes de spec §14 y el pinout de §3), `src/core/` (lógica pura, sin Arduino.h: schedule, days bitmask, state machine de alarma, event ids, queue serialization, HMAC canonical string), `src/hal/` (rtc, storage, wifi, buzzer, leds, battery, button, sleep), `src/net/` (signing, sync, events), `src/console/`, `bench/`, `test/native/`, `docs/`.
- Todo lo de `src/core/` compila en `native` y tiene test; el reloj y la fuente de aleatoriedad se inyectan (`Clock`, `Rng`), nunca `millis()` ni `random()` sueltos ahí.
- Sin `String` de Arduino en `core/`; buffers fijos y `ArduinoJson` con documentos de tamaño calculado; sin `new` después del arranque.
- Nada bloquea más de 50 ms sin `yield()`. Sin `delay()` largos en el loop de alarma: máquina de estados por `millis()`.
- Escrituras a flash: solo las que lista spec §9. Ninguna en bucle. LittleFS se abre una vez.
- Logs por serie con nivel y prefijo del módulo; nunca el secreto, ni completo ni parcial; el código del pastillero sí.
- `.gitignore`: `.pio/`, credenciales de banco, `docs/bench.md` no (es el registro oficial).

## Reglas duras (no se negocian en ningún commit)

- La alarma suena a la hora aunque no haya Wi-Fi, servidor ni respuesta: nada de la red está en el camino del buzzer.
- Todo evento se escribe en la cola de flash antes de intentar enviarlo, con `event_id` `${code}-${boot}-${seq}` y `boot` persistido. Un reset nunca duplica ni pierde un evento.
- Payloads, headers y firma exactamente como en `docs/contract/`; el test nativo de HMAC contra los vectores tiene que estar en verde siempre.
- Ids provisorios ≥ 30000, sin reutilizar hasta el próximo sync; un solo `local_change` por salida del modo de configuración; `sync` obligatorio después.
- Causa del despertar decidida por A1F del DS3231, el pin del botón y la memoria RTC; nunca por `getResetReason()`.
- Antes de dormir: buzzer y LEDs apagados, Alarma 1 reprogramada, temporizador como respaldo, radio apagado si no hay nada que mandar.
- Sin TLS, MQTT, OTA ni SmartConfig en el prototipo.
- El pinout de spec §3 es fijo; cambiarlo requiere ADR y aviso.

## Definición de terminado

- Tests nativos de la lógica nueva en verde y `pio run -e d1mini` compilando sin warnings nuevos.
- Si toca hardware: firmware de banco + protocolo + tabla en `docs/bench.md`, y la etapa no se cierra hasta que los números reportados cumplan el criterio de spec §13.
- Si toca el servidor: recorrido de `scripts/hil.md` corrido contra el backend en docker por la persona, con el resultado pegado en el resumen.
- Docs al día: spec (con ADR si cambió una regla), `README.md` (cómo flashear y probar), `docs/bench.md`.
- Resumen final: qué se hizo, qué flashear, qué mirar en consola, decisiones tomadas, qué falta medir.

## Etapas

Orden de spec §13: F0 Banco → F1 Núcleo → F2 Servidor → F3 Producto → F4 Campo. F0 no tiene código de producto: son firmwares de banco y un protocolo. No se arranca F1 hasta tener el deep sleep medido por debajo de 0,3 mA y las tres fuentes de despertar validadas.
