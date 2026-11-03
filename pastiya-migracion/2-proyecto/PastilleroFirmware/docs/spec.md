# Pastillero inteligente — Especificación del firmware

Fecha: 2026-09-22. Este documento es la fuente de verdad del firmware del pastillero. El contrato con el servidor ya está fijado y construido en el repo del backend (`docs/spec.md` §7, ADR 0016, 0017 y 0020, `docs/hmac-test-vectors.md`, y `scripts/device-sim.ts` como referencia ejecutable): el firmware lo cumple, no lo discute. Lo marcado como *default* se cambia en `config.h` y queda anotado en §14.

## 1. Qué es y qué no es

**El pastillero es autónomo.** Guarda sus alarmas, tiene su propio reloj (DS3231) y suena a la hora aunque no haya Wi-Fi ni servidor. El servidor es la fuente de verdad para editar alarmas; el pastillero converge por número de versión cada vez que sincroniza.

**Modelo de comunicación:** el pastillero siempre pregunta, el servidor nunca lo llama. Duerme casi todo el tiempo y se despierta por tres motivos: el temporizador (para sincronizar), la alarma del DS3231 (hora de una pastilla) o el botón. Cada vez que despierta: se conecta al Wi-Fi, hace `sync` y `events` por HTTP firmados con HMAC, y vuelve a dormir.

**Este repo incluye:** firmware para ESP8266 (PlatformIO, Arduino core), firmwares de banco para medir consumo y validar despertares, consola serie de desarrollo, tests nativos de la lógica pura, protocolo de mediciones y documentación de hardware (pinout, esquema, BOM).

**No incluye:** el backend, el bot, el diseño de la PCB de producción (se documenta el camino), ni el modo de configuración local con pantalla, que depende de una decisión pendiente del cliente (§10).

## 2. Principios no negociables

1. **La alarma no depende de la red.** Suena a la hora con Wi-Fi caído, servidor caído o pilas a media carga.
2. **Nunca se pierde un evento.** Todo lo que pasa (`alarm_started`, `missed`, `confirmed`, `button_press`, `local_change`, `battery`, `boot`) se encola en flash antes de intentar enviarlo, con un `event_id` único que sobrevive a cortes de energía.
3. **La batería manda.** Cada segundo despierto cuesta; cada decisión de diseño se justifica en miliamperes-hora. El objetivo es meses con 3 pilas AA.
4. **El contrato es sagrado.** Payloads, headers, firma, ids provisorios y reglas de `local_change` son exactamente los del backend. Si algo no cierra, se levanta como cambio de contrato, no se improvisa.
5. **Lo que dice el hardware gana.** Una medición en banco vale más que cualquier cifra de este documento: se actualiza la spec con un ADR.
6. **Sin estado escondido.** Todo lo que el pastillero "sabe" está en flash (LittleFS) o en memoria RTC con CRC; un reset en cualquier momento no rompe nada.

## 3. Hardware del prototipo

| Parte | Elección | Por qué |
| --- | --- | --- |
| MCU | LOLIN/Wemos D1 Mini **v3 o Pro** (regulador ME6211 / RT9013). No clones con USB-serie sin marca | Un clon puede consumir 9–13 mA dormido y las pilas duran días; un v3/Pro ronda 0,15 mA |
| Reloj | Módulo DS3231 (ZS-042 o similar) con pila CR2032. Quitar la resistencia del circuito de carga (es para LIR2032 recargable; con CR2032 es peligroso) y el LED del módulo | ±2 ppm; alarma por interrupción; hora sin Wi-Fi |
| Buzzer | Activo, 3–5 V, manejado por transistor NPN (2N2222 / BC337) con 1 kΩ en base, alimentado desde el rail de pilas | El GPIO no banca >12 mA; desde 4,5 V suena más fuerte |
| Botón | Pulsador grande (tipo arcade, 30 mm) para el usuario; táctil para el banco | Adulto mayor: grande, un solo botón |
| LEDs de casilla | 8 LEDs por un expansor I²C PCF8574: 7 LEDs de día de la semana + 1 LED "noche". Casilla día = LED del día; casilla noche = LED del día + LED noche | 14 casillas con un solo expansor y sin gastar pines |
| Batería | 3×AA alcalinas por el pin **5V** (nunca 4,5 V directo al pin 3V3) + electrolítico de 470 µF en 3V3 contra caídas cuando arranca el Wi-Fi | El regulador de la placa baja a 3,3 V; el capacitor evita resets por brownout |
| Medición de batería | Divisor 220 kΩ / 100 kΩ desde el positivo de pilas a A0 | El ADC lee 0–1 V; el D1 Mini ya trae divisor a 3,2 V; el externo extiende a ~4,8 V |

**Pinout del prototipo** (fijo para todo el repo; cambiarlo requiere ADR):

| Pin D1 Mini | GPIO | Uso |
| --- | --- | --- |
| D1 | 5 | I²C SCL (DS3231, PCF8574, OLED si algún día va) |
| D2 | 4 | I²C SDA |
| D0 | 16 | Temporizador de deep sleep → RST a través de un diodo (ánodo en RST, cátodo en D0) |
| D5 | 14 | Sensado de INT/SQW del DS3231 (INPUT, el módulo trae pull-up) |
| D6 | 12 | Botón (INPUT_PULLUP, activo en bajo) |
| D7 | 13 | Base del transistor del buzzer |
| A0 | ADC | Divisor de batería |
| RST | — | Recibe tres fuentes: D0 vía diodo; INT del DS3231 vía capacitor de 100 nF en serie; botón vía RC (1 kΩ + 1 µF) a masa. Pull-up de 10 kΩ a 3V3 (la placa ya lo trae) |

No usar D3 (GPIO0) ni D4 (GPIO2) para el botón: son pines de arranque y un botón apretado al encender manda el chip a modo flash.

**Por qué el capacitor en INT→RST.** El deep sleep del ESP8266 solo termina con un pulso en RST. La salida INT del DS3231 queda en bajo hasta que el firmware limpia la bandera por I²C; si se conecta directa a RST, el chip queda en reset para siempre y nunca llega a limpiarla. El capacitor deja pasar solo el flanco de bajada (un pulso de ~1 ms con el pull-up de 10 kΩ), el chip arranca, lee la bandera A1F por I²C, y recién después la limpia. Opcional: un diodo Schottky de RST a 3V3 para recortar el pico positivo cuando INT vuelve a alto. **Todo esto se valida en el banco (§13, Etapa F0) antes de escribir el firmware de producto.**

**Camino a producción (documentado, no implementado acá):** ESP-12F pelado en PCB propia, regulador de bajo consumo (HT7333 / MCP1700), DS3231 como circuito integrado, y la variante de *power latch*: un MOSFET-P corta la alimentación del ESP mientras duerme; INT del DS3231 y el botón lo encienden, y el ESP se mantiene encendido con un GPIO hasta terminar. Consumo dormido = solo el reloj. Es la arquitectura correcta para fábrica; el prototipo usa deep sleep para no depender de la PCB.

## 4. Consumo y batería

Referencias de la investigación (mediciones de terceros; las del prototipo las reemplazan):

| Estado | Corriente | Nota |
| --- | --- | --- |
| Deep sleep, D1 Mini v3/Pro + DS3231 | ~0,2–0,3 mA | Objetivo. Umbral de decisión: **< 0,3 mA avanzar; > 0,5 mA no avanzar hasta bajarlo** |
| Deep sleep, clon con USB-serie sin marca | 9–13 mA | Descarta el proyecto: ~9 días de pilas |
| Wi-Fi conectando + HTTP | 70–100 mA durante 0,5–3 s | Con reconexión rápida (BSSID + canal en memoria RTC) baja a ~0,2–1 s |
| Sonando (buzzer + ESP despierto con Wi-Fi apagado) | ~40 mA promedio | 24 h sonando = media batería; evento raro, sin tope por decisión de producto |

Presupuesto de diseño con ~2.000 mAh útiles: dormir ~5–7 mAh/día, 24 syncs/día ~1 mAh, 3 alarmas/día con confirmación rápida ~2 mAh → ~10 mAh/día → ~6 meses. La tabla real sale del banco (docs/bench.md).

Reglas de firmware para cuidar la batería:

- Wi-Fi apagado (`WiFi.forceSleepBegin`) salvo durante el sync y el envío de eventos. Nunca dejar el radio prendido mientras suena.
- Reconexión rápida: guardar SSID, BSSID, canal e IP en memoria RTC con CRC32; `WiFi.begin(ssid, pass, canal, bssid)` y fallback a conexión normal si falla en 3 s.
- Un `sync` y un `events` por despertar, como máximo dos reintentos con espera de 2 y 4 s. Tope de tiempo despierto por sync: 15 s; si no hay Wi-Fi, encolar y dormir.
- Apagar LEDs y buzzer antes de dormir; llamar a `ESP.deepSleep` con `WAKE_RF_DISABLED` cuando el próximo despertar es solo para sonar (se prende el radio recién si hay que enviar).
- Durante el minuto de silencio de la alarma: modem-sleep (radio apagado) y espera con `delay` por tramos con `yield()`; light sleep queda como optimización posterior (§14).

## 5. Tiempo

- El DS3231 guarda **UTC**. La hora local es UTC + `TZ_OFFSET_MIN` (*default* −180, Argentina sin horario de verano). Todo cálculo interno en epoch UTC; la conversión a hora local solo para evaluar alarmas y mostrar.
- El servidor manda `now` (epoch UTC) en cada respuesta de `sync`. Si |DS3231 − now| > 5 s, se corrige el DS3231 y se registra en el log. No se usa NTP: un solo origen de verdad, menos tráfico.
- Sin DS3231 válido (lost-power bit activo o fecha absurda): el pastillero no puede saber la hora; no suena, sincroniza en cuanto puede y toma `now`. Mientras tanto, doble beep cada sync fallido.
- Alarmas: hora local `HH:MM` + bitmask de días (bit 0 = lunes … bit 6 = domingo) + período (0 día, 1 noche) + etiqueta corta. La próxima ocurrencia se calcula con el día local; el resultado se programa en el DS3231 como **Alarma 1 en UTC con coincidencia de día de la semana, hora, minuto y segundo**.
- Al despertar, siempre se recalcula el set y se reprograma la Alarma 1, aunque el despertar haya sido por otro motivo.

## 6. Ciclo de vida y motivos de despertar

```mermaid
stateDiagram-v2
    [*] --> Boot
    Boot --> DecidirCausa: leer A1F por I²C, botón (D6), memoria RTC
    DecidirCausa --> ReanudarAlarma: memoria RTC dice "alarma en curso"
    DecidirCausa --> Alarma: A1F activa
    DecidirCausa --> Boton: D6 en bajo
    DecidirCausa --> Sync: ninguna
    Boton --> Portal: sostenido ≥ 5 s
    Boton --> Confirmacion: suelto antes de 5 s y hay alarma en curso
    Boton --> Pairing: suelto antes de 5 s y no hay alarma
    Alarma --> Sonando
    ReanudarAlarma --> Sonando
    Sonando --> Confirmacion: botón
    Confirmacion --> Sync
    Pairing --> Sync
    Portal --> Sync: credenciales guardadas
    Sync --> Dormir
    Dormir --> [*]
```

Decisión de causa, en este orden y sin usar `getResetReason()` (no distingue timer de reset externo):

1. Memoria RTC con CRC válido y `alarm_in_progress` → reanudar la alarma en curso (el chip se reinició sonando; se retoma el conteo desde `alarm_started_at`).
2. Bandera A1F del DS3231 activa → despertar por alarma. Limpiar la bandera recién después de arrancar el buzzer.
3. D6 en bajo → botón. Medir cuánto queda apretado: ≥ 5 s → portal Wi-Fi (doble beep a los 5 s); menos → pulsación corta.
4. Ninguna → temporizador: sync y volver a dormir.

Antes de dormir: recalcular la próxima alarma, programar la Alarma 1, y dormir `min(next_sync_s, segundos_hasta_la_alarma + 2, ESP.deepSleepMax())`. El temporizador es el respaldo de la interrupción: si el pulso INT→RST fallara, el chip igual despierta a tiempo. Si el sueño necesario supera `deepSleepMax` (~3,5 h), se encadenan ciclos contando en memoria RTC.

## 7. Alarma sonando

Comportamiento exacto (decisión de producto, sin tope):

- t = 0: buzzer ON, LED de la casilla ON, encolar y enviar `alarm_started`. Wi-Fi solo para enviar; después apagar el radio.
- Patrón: 60 s sonando, 60 s en silencio, repetido hasta que se apriete el botón. Sin límite de ciclos.
- t = 180 s sin botón: encolar y enviar `missed`. Seguir sonando igual.
- Botón (antirrebote por software: estable 50 ms): buzzer OFF, LED OFF, encolar y enviar `confirmed`, `sync` con `reason = "button"`, dormir.
- Memoria RTC durante toda la alarma: `alarm_in_progress`, `local_id`, `alarm_started_at`, `missed_sent`. Un reset por brownout reanuda sin duplicar eventos: el `event_id` de `alarm_started` y `missed` se genera una vez y se guarda ahí.
- Otra alarma que vence mientras una está sonando espera: al confirmar la primera arranca la segunda de inmediato, con sus propios eventos. Dos alarmas exactamente a la misma hora no existen (el servidor lo impide).
- Si la pila está por debajo del umbral de corte del regulador, el chip se va a reiniciar: el capacitor de 470 µF y la reanudación por memoria RTC son la defensa. Reportar `battery` en cada sync es la otra.

## 8. Comunicación con el servidor (contrato)

Copiar al repo, en `docs/contract/`, estos archivos del backend y mantenerlos idénticos (script `scripts/check-contract.sh` que hace diff si `BACKEND_REPO` está definido): `docs/spec.md` §7, ADR 0016, ADR 0017, ADR 0020 y `docs/hmac-test-vectors.md`. Lo que sigue es el resumen; ante cualquier duda manda el original.

**Firma (ADR 0017).** Headers `X-Device-Id`, `X-Timestamp` (unix segundos, del DS3231), `X-Nonce` (32 caracteres hex en minúscula, aleatorio), `X-Signature` = hex(HMAC-SHA256(secreto, `METHOD\nPATH\nTIMESTAMP\nNONCE\nsha256hex(body)`)), con PATH sin query string y el secreto de 32 bytes que se entrega en hex. El servidor rechaza con 401 si la hora difiere más de 300 s: por eso el DS3231 tiene que estar en hora antes de firmar; si no está, se intenta igual una vez (para recibir `now` en un 401 no hay), así que la secuencia ante reloj perdido es: sync sin firma válida falla → esperar al portal o a un `sync` exitoso previo. Implementación con las primitivas de BearSSL del core (`br_hmac`, `br_sha256`), sin librerías externas, y **validada contra los vectores de `docs/contract/hmac-test-vectors.md` en un test nativo**.

**Rate limit:** 60 requests cada 10 minutos por pastillero, contado después de autenticar. Un despertar normal usa 2.

**`POST /api/v1/devices/sync`**

```json
{ "v": 12, "batt_mv": 4100, "boot": 337, "fw": "1.0.0", "reason": "timer" }
```

`reason` ∈ `timer | alarm | button | change | boot`. Respuesta con cambios: `{ "v": 13, "now": 1758470400, "next_sync_s": 3600, "alarms": [ { "i": 1, "t": "08:00", "d": 127, "p": 0, "n": "rosa", "a": 1 } ] }`. Sin cambios: `{ "v": 12, "now": …, "next_sync_s": 3600 }`. Al recibir `alarms`, se reemplaza el set completo en flash y `v`; el set compacto trae solo alarmas activas (ADR 0016). `n` llega en ≤ 24 caracteres ASCII.

**`POST /api/v1/devices/events`** (lote, idempotente)

```json
{ "events": [
  { "id": "PB-0001A2-337-1", "type": "alarm_started", "ts": 1758470400, "alarm": 1 },
  { "id": "PB-0001A2-337-2", "type": "missed",        "ts": 1758470580, "alarm": 1 },
  { "id": "PB-0001A2-337-3", "type": "confirmed",     "ts": 1758470700, "alarm": 1 },
  { "id": "PB-0001A2-337-4", "type": "button_press",  "ts": 1758470000 },
  { "id": "PB-0001A2-337-5", "type": "local_change",  "ts": 1758470900, "base_v": 12,
    "alarms": [ { "i": 30001, "t": "08:30", "d": 127, "p": 0, "n": "rosa", "a": 1 } ] },
  { "id": "PB-0001A2-337-6", "type": "battery", "ts": 1758470000, "mv": 3400 },
  { "id": "PB-0001A2-337-7", "type": "boot", "ts": 1758469990, "fw": "1.0.0" }
]}
```

Respuesta: `{ "ok": true, "accepted": [...], "duplicates": [...], "rejected": [...], "v": 13 }`. Los tres listados salen de la cola; `rejected` además se loguea con motivo. Si `v` de la respuesta difiere del local, hacer `sync` en el mismo despertar. Lotes de hasta 20 eventos.

**Ids de evento:** `${device_code}-${boot}-${seq}`. `boot` es un contador persistido en LittleFS que se incrementa una vez en cada arranque (una escritura chica por despertar); `seq` arranca en 1 en cada boot. Así el id es único aunque se corte la energía.

**Ids provisorios (ADR 0020):** las alarmas creadas en el pastillero llevan `i` ≥ 30000, de un contador persistido que no se reutiliza hasta que el próximo `sync` reemplace el set. El servidor devuelve la alarma con su id definitivo en ese `sync`.

**`local_change` (ADR 0016 y 0020):** un solo evento al salir del modo de configuración, con el set completo de alarmas activas y `base_v` igual a la versión local. Las alarmas ausentes en el set quedan desactivadas en el servidor; las de `i` desconocido con `a: 1` se crean. Después del envío, `sync` obligatorio.

**Cola de eventos:** archivo JSONL en LittleFS (`/queue.jsonl`), cada línea un evento ya serializado con su id. Se agrega antes de intentar enviar; se compacta al recibir la respuesta. Tope de 200 eventos: si se supera, se descartan los más viejos y se incrementa un contador `dropped` que viaja en el próximo `boot`. Nunca se reordena: el servidor concilia por `ts`.

## 9. Estado en flash y en memoria RTC

LittleFS (`/`):

| Archivo | Contenido | Cuándo se escribe |
| --- | --- | --- |
| `/device.json` | `code`, `secret_hex`, `tz_offset_min` | Una vez, en provisioning por consola serie (§12). Nunca se loguea el secreto |
| `/server.json` | `url` del backend (`http://host:puerto`, ADR 0006) | Con `server <url>` por consola |
| `/alarms.json` | `v` y el set compacto vigente | Al recibir `alarms` en un sync o al terminar una edición local |
| `/queue.jsonl` | Cola de eventos | Al encolar y al compactar |
| `/counters.json` | `boot`, `next_provisional_id`, `dropped` | `boot` en cada arranque; los demás cuando cambian |
| `/wifi.json` | Lo administra WiFiManager | En el portal |

Memoria RTC (512 bytes, con CRC32 en la cabecera; se descarta si el CRC falla o tras un corte de energía): `alarm_in_progress`, `local_id`, `alarm_started_at`, `missed_sent`, ids de evento ya generados, `sleep_chain_remaining`, y los datos de reconexión rápida (BSSID, canal, IP). No se guarda nada en los primeros 32 bloques (los pisa el core tras un OTA).

## 10. Interacción física

- **Pulsación corta sin alarma:** beep corto, evento `button_press` y `sync` con `reason = "button"`. Es la confirmación física de la vinculación: el servidor tiene un pairing pendiente de 10 minutos y este evento lo cierra.
- **Pulsación corta con alarma:** confirma la toma (§7).
- **Pulsación larga (≥ 5 s):** doble beep y portal Wi-Fi: el pastillero crea la red `Pastillero-XXXX` (XXXX = últimos 4 del código), portal cautivo con WiFiManager, tiempo máximo 5 minutos, y vuelve a dormir al guardar o al vencer. Es el único gesto que el cuidador tiene que aprender.
- **LED de casilla** mientras suena: el del día de la semana local, más el LED noche si `p = 1`. Al confirmar, tres parpadeos y apagado.
- **Modo de configuración local (editar alarmas en el pastillero):** pendiente de la decisión del cliente sobre pantalla. Hasta entonces, la edición local existe solo por consola serie (`alarm add|del|list`, `local_change`) para ejercitar el contrato de punta a punta. Cuando haya interfaz, se implementa sobre las mismas funciones.

## 11. Batería y salud del dispositivo

- Medir A0 al despertar (promedio de 8 lecturas) con el divisor externo; calibrar `ADC_MV_PER_COUNT` y `ADC_OFFSET_MV` en el banco contra el multímetro. Reportar `batt_mv` en cada sync; el umbral de "pilas bajas" lo decide el servidor.
- Evento `boot` en cada arranque en frío (contador `boot` recién creado o memoria RTC inválida), con `fw` y `dropped`.
- Watchdog: nunca bloquear más de 50 ms sin `yield()`; el hardware WDT del ESP8266 reinicia el chip si se bloquea y la reanudación por memoria RTC lo cubre.

## 12. Provisioning y consola serie

- Consola serie a 115200 baudios, activa siempre que haya USB, para desarrollo y provisioning: `provision <code> <secret_hex>` (escribe `/device.json` una sola vez; para reescribir hay que borrar el archivo), `time`, `time set <epoch>`, `alarm list|add|del`, `local_change`, `sync`, `events`, `queue`, `wifi portal|forget`, `sleep <s>`, `batt`, `bench <test>`.
- El código y el secreto salen de `npm run provision:device` del backend (o del panel admin) y se cargan una vez por consola; en producción esto lo hace la fábrica.
- Modo desarrollo (`DEV_NO_SLEEP=1` en `config.h` o comando `sleep off`): en vez de deep sleep, el loop simula el despertar con `delay`, para depurar con el cable puesto.

## 13. Etapas y criterios de aceptación

| Etapa | Contenido | Se considera terminada cuando |
| --- | --- | --- |
| F0. Banco | Armado en protoboard según §3; firmwares de banco en `bench/` (`sleep`, `wake-timer`, `wake-rtc`, `wake-button`, `buzzer`, `adc`); protocolo de medición en `docs/bench.md`; ADR con los valores medidos | Deep sleep medido < 0,3 mA; cada fuente de despertar acierta 20 de 20 intentos; el chip nunca queda trabado en reset; sigue pudiéndose flashear por USB |
| F1. Núcleo | `config.h`, decisión de causa, DS3231 en UTC, LittleFS, cálculo de próxima ocurrencia, programación de Alarma 1, deep sleep encadenado, consola serie, buzzer/LEDs | Con un set cargado por consola, el pastillero despierta y suena a la hora correcta tres días seguidos, incluida una alarma que cae en otro día de la semana |
| F2. Servidor | Wi-Fi con reconexión rápida, HMAC validado con los vectores, `sync` con aplicación del set y corrección de hora, cola de eventos con ids únicos, `events` con lotes y compactación, provisioning | Contra el backend en docker, el mismo recorrido que hace `device-sim`: sync, alarma, `alarm_started`, `missed` a los 3 min, `confirmed`; reenviar un lote devuelve `duplicates` sin efectos; cortar el Wi-Fi durante una alarma y restaurarlo entrega la cola completa en orden |
| F3. Producto | Vinculación por pulsación corta, portal Wi-Fi por pulsación larga, LEDs de casilla por PCF8574, medición de batería calibrada, reanudación tras reset, alarmas consecutivas, evento `boot` | Un cuidador que sigue la guía del cliente conecta el pastillero al Wi-Fi sin ayuda; la vinculación desde el bot cierra con una pulsación real; un reset a mitad de alarma reanuda sin duplicar eventos |
| F4. Campo | Prueba de una semana a pilas con registro de consumo; comparación con el presupuesto de §4; documento del camino a producción (ESP-12F, PCB, power latch, OTA) | Autonomía proyectada ≥ 3 meses con el patrón de uso del piloto, o un ADR que explique qué la limita y cómo se corrige |

## 14. Decisiones por defecto (cambiables en `config.h`)

| Constante | Default | Qué controla |
| --- | --- | --- |
| `TZ_OFFSET_MIN` | −180 | Hora local (Argentina, sin horario de verano). Pendiente: que el servidor la mande en `sync` |
| `RING_ON_S` / `RING_OFF_S` | 60 / 60 | Patrón de alarma |
| `MISSED_AFTER_S` | 180 | Cuándo se emite `missed` |
| `LONG_PRESS_MS` | 5000 | Portal Wi-Fi |
| `DEBOUNCE_MS` | 50 | Antirrebote |
| `DEFAULT_SYNC_S` | 3600 | Si el servidor no manda `next_sync_s` |
| `WIFI_FAST_TIMEOUT_MS` / `WIFI_TIMEOUT_MS` | 3000 / 12000 | Reconexión rápida / normal |
| `AWAKE_BUDGET_MS` | 15000 | Tope despierto por sync |
| `QUEUE_MAX` | 200 | Cola de eventos |
| `CLOCK_CORRECT_THRESHOLD_S` | 5 | Corrección del DS3231 con `now` |
| `PORTAL_TIMEOUT_S` | 300 | Portal cautivo |
| `PROVISIONAL_ID_START` | 30000 | Ids locales |
| `LIGHT_SLEEP_IN_SILENCE` | off | Optimización futura del minuto de silencio |

## 15. Lista de compra del prototipo

Dos juegos de lo barato, por si algo se quema en el banco. Precios orientativos de la investigación: el conjunto ronda ARS 20.000–30.000 sin el multímetro.

- 2 × LOLIN/Wemos D1 Mini v3 o D1 Mini Pro (verificar que el chip USB sea CH340C y el regulador ME6211 o RT9013)
- 2 × módulo DS3231 con pila CR2032 (no LIR2032)
- 1 × módulo PCF8574 (expansor I²C) + 8 LEDs de 3 mm + 8 resistencias de 330 Ω
- 2 × buzzer activo 3–5 V
- 1 × pulsador tipo arcade 30 mm + 2 pulsadores táctiles
- 2 × transistor 2N2222 o BC337
- 4 × diodo 1N4148, 1 × Schottky (BAT85 o 1N5819)
- Capacitores: 3 × 100 nF, 2 × 1 µF, 1 × 470 µF electrolítico
- Resistencias: 4 × 10 kΩ, 3 × 1 kΩ, 1 × 220 kΩ, 1 × 100 kΩ
- 1 × portapilas 3×AA con cable + 6 pilas alcalinas
- Protoboard, cables dupont macho-macho y macho-hembra, cable micro-USB de datos
- Multímetro con rango de microamperes o al menos 0,01 mA de resolución (para medir el deep sleep en serie con las pilas)
- Opcional, para el camino a producción: 1 × ESP-12F con placa adaptadora + 1 × regulador HT7333; y si el cliente decide pantalla, 1 × OLED SSD1306 0,96" I²C

Nota para medir: un multímetro en el rango de µA puede reiniciar el chip cuando el Wi-Fi arranca (la resistencia interna del instrumento hace caer la tensión). Medir el sueño en el rango de mA con resolución 0,01, o con una resistencia de 10 Ω en serie y un voltímetro.

## 16. Fuera de alcance y prohibiciones

- No implementar MQTT, TLS ni OTA en el prototipo. Quedan documentados como camino: TLS por trust anchor de CA raíz (nunca fingerprint) y OTA por `ESP8266httpUpdate` con chequeo de versión dentro del sync, que necesita un endpoint nuevo en el backend.
- No usar `getResetReason()` para decidir la causa del despertar.
- No usar SmartConfig / ESP-Touch (manda la clave del Wi-Fi sin cifrar).
- No guardar nada personal en el pastillero: código, secreto, alarmas, cola y contadores. Nada más.
- No cambiar el contrato con el servidor desde este repo: se pide, se acuerda y se versiona en el backend primero.
