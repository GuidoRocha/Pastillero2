# 0001 — Layout del repo, toolchain sin instalación local y convenciones del núcleo

Fecha: 2026-09-22 · Estado: aceptada · Etapa F0

## Contexto

La spec (§3, §13) y CLAUDE.md fijan el stack (PlatformIO, Arduino core 3.x, C++17, Unity)
y la estructura, pero dejan abiertos tres detalles que hay que decidir antes del primer
commit: dónde viven los firmwares de banco respecto de `src/`, cómo se corren los tests
nativos en una máquina sin PlatformIO ni compilador C++, y qué convenciones toma el
núcleo puro para el día de la semana del DS3231 y la validación del código.

## Decisiones

### `src_dir = .` y un entorno por firmware

Los firmwares de banco viven en `bench/<nombre>/`, fuera de `src/`, como pide CLAUDE.md.
PlatformIO solo compila `src_dir`, y `build_src_filter` no puede salir de él, así que
`src_dir` es la raíz del repo y cada entorno elige qué compila: `d1mini` toma `src/`,
`native` toma `src/core/` (con `test_build_src = yes`, sin eso los tests no linkean), y
`bench_<x>` toma `bench/common/` + `bench/<x>/`. Alternativa descartada: meter los bench
dentro de `src/bench/`, que los mezcla con el producto y obliga a excluirlos en cada
entorno.

### Tests nativos en un contenedor

La máquina de desarrollo no tiene PlatformIO ni gcc y no se instala nada en ella:
`scripts/native-test.sh` corre `pio test -e native` (o cualquier otro comando de pio) en
`python:3.12-slim` con `build-essential`, cacheando `~/.platformio` en un volumen. CI hace
lo mismo en Ubuntu con `pio` instalado. Quien tenga PlatformIO local usa `pio` directo.

### El núcleo no tiene criptografía

`src/core/canonical` arma el string canónico y valida formatos; el SHA-256/HMAC lo hace
BearSSL del core en `src/net` (F2). Para verificar los tres vectores del contrato de punta
a punta en native, `test/native/test_core/sha256.cpp` trae una implementación portable que
**solo** usan los tests. Dos implementaciones de SHA-256 contra los mismos vectores es
justamente el punto: si BearSSL y la portable coinciden con el backend, la firma está bien.

### Día de la semana del DS3231: 1 = lunes … 7 = domingo, en un solo lugar

El registro de día del DS3231 (0x03 del reloj y bits 2..0 de 0x0A en la Alarma 1) acepta
1–7 con el significado que elija el usuario: el chip solo exige que reloj y alarma usen el
mismo valor, y lo incrementa 7 → 1 a medianoche. Se usa `bitmask + 1` (bit 0 = lunes del
contrato → 1). **Es también lo que escribe RTClib**: verificado en la fuente 2.1.4
descargada, `dowToDS3231(d) { return d == 0 ? 7 : d; }` (RTClib.h:398) sobre
`DateTime::dayOfTheWeek()` con 0 = domingo (RTClib.cpp:553), usado por `adjust()`
(RTC_DS3231.cpp:52) y por `setAlarm1()` con `DS3231_A1_Day` (RTC_DS3231.cpp:140). No hay
dos convenciones en juego.

Un solo lugar: `core::ds3231DayOfWeek` (days.h). `core/ds3231` arma con ella los bytes del
reloj (`encodeTimeRegisters`) y de la Alarma 1 (`encodeAlarm1Registers`, coincidencia de
día/hora/minuto/segundo en **UTC**, spec §5); el HAL (F1) escribe esos bytes por I²C y usa
RTClib solo para leer la hora y las banderas (`now()` ignora el registro de día). Tests
nativos: para los siete días (y tres horas de cada uno) el día del reloj y el de la alarma
coinciden entre sí y con una réplica literal de la conversión de RTClib; y una alarma
programada k días adelante lleva el valor al que llega el chip solo, medianoche a
medianoche. En F1 se prueba en hardware con una alarma que cae otro día.

Además `decodeTimeRegisters` avisa si el registro de día no coincide con la fecha (un módulo
puesto en hora por otro programa con domingo = 1): el HAL reescribe el reloj, porque si no
la Alarma 1 caería un día corrido aunque la hora esté bien y nunca haga falta corregirla.

### Código del pastillero: forma vs. alfabeto

`isValidDeviceCode` exige el alfabeto de spec §7 (sin O/0/I/1) y es lo que acepta el
provisioning por consola. `formatEventId` y `EventIdSequence` solo exigen la forma
`PB-` + 6 alfanuméricos, porque los ejemplos literales del contrato (`PB-0001A2`,
`PB-TEST01`) usan `0` y `1` y el test del vector 2 tiene que poder armarlos.

### Empate en `nextOccurrence`

Dos alarmas para el mismo instante no existen (el servidor lo impide, ADR 0004 del
backend); si igual llegaran, gana el `id` menor: determinista y sin estado.

## Consecuencias

- `platformio.ini` con `src_dir = .`; `bench/` y `test/native/` como carpetas hermanas de `src/`.
- `scripts/native-test.sh` y `.github/workflows/ci.yml` como única forma verificada de
  correr los tests hasta que haya PlatformIO local.
- Cuando F2 implemente la firma con BearSSL, su test en hardware reutiliza los mismos
  vectores desde la consola (`bench hmac`).
