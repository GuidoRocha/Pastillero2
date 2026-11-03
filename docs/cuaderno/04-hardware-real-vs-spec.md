# Informe: hardware armado vs. hardware que asume el firmware

En esta página

1.  [0. Resumen](04-hardware-real-vs-spec.md)
2.  [1. Tabla pin por pin](04-hardware-real-vs-spec.md)
3.  [2. Sin DS3231: mantener la hora](04-hardware-real-vs-spec.md)
4.  [3. Botones que no despiertan del deep sleep](04-hardware-real-vs-spec.md)
5.  [4. Pines de arranque](04-hardware-real-vs-spec.md)
6.  [5. Buzzer directo en GPIO14](04-hardware-real-vs-spec.md)
7.  [6. A0 con el divisor interno (220k/100k) más el externo (100k/27k)](04-hardware-real-vs-spec.md)
8.  [7. LCD 16x2 con módulo I²C a 5 V](04-hardware-real-vs-spec.md)
9.  [8. Presupuesto de energía con 3×AA (2000-2500 mAh)](04-hardware-real-vs-spec.md)
10. [9. Puente D0 → 470 Ω → RST](04-hardware-real-vs-spec.md)
11. [10. Modo configuración local](04-hardware-real-vs-spec.md)
12. [11. Portal Wi-Fi sin la pulsación larga de 5 s](04-hardware-real-vs-spec.md)
13. [Mediciones de banco que hacen falta (antes de escribir el HAL)](04-hardware-real-vs-spec.md)

Rutas relativas a `C:\Users\Botmaker\Claude\Projects\Pastillero\`. Manual: [`C:\Users\Botmaker\AppData\Local\Temp\claude\C--Users-Botmaker-Claude-Projects-Pastillero\4f85f03b-d55c-4614-9a03-eec60ff15f3b\scratchpad\manual\manual.txt`](manual-armado.md) (lo cito como `manual:N`). Todo lo marcado *(inferencia)* no lo vi en código ni en hojas de datos.

## 0. Resumen

1.  **El firmware está escrito para otro aparato.** La decisión de por qué despertó (A1F del DS3231, spec.md:107-112), la Alarma 1 (spec.md:81-82), los LEDs de casilla por PCF8574 (spec.md:32,188) y el pinout de `config.h:10-16` no existen en el armado. Lo que sí se reutiliza: `core/schedule`, `alarm_machine`, `snapshot_codec`, `event_queue`, `event_json`, `canonical`/HMAC y el contrato completo.
2.  **Peligro inmediato.** `src/main.cpp:12-13` y todos los `bench_*` configuran GPIO13 como salida. En el armado, GPIO13 es el botón HORA, conectado a masa. `bench_buzzer` y `bench_wake_timer` lo ponen en alto, así que apretar HORA corta una salida en alto contra masa. **No hay que flashear nada del repo tal como está.**
3.  **Sin DS3231, la hora sale de un oscilador RC.** Error típico de 0,2 a 3 % (anécdotas de hasta 15-20 %). Con sync cada 60 min el error se acota. Sin Wi-Fi durante días, la firma HMAC (ventana de 300 s) falla en 3 a 42 h, según la deriva.
4.  **Ningún botón despierta al chip del deep sleep.** Pairing, modo configuración y sync manual dejan de andar con deep sleep puro. La salida sin re-soldar es **forced light sleep con despertar por GPIO0**: unos 0,4 mA de chip según LowPowerDemo, unos 0,38 mA más que el deep sleep (≈ +9 mAh/día).
5.  **El LCD alimentado a pilas domina el consumo** *(inferencia, hay que medirlo)*: 1 a 3 mA permanentes. Con el armado actual la autonomía estimada es de **~35-55 días**, no los ~6 meses de spec.md:66.

## 1. Tabla pin por pin

| Pin          | GPIO | Spec / `config.h`                                                                             | Armado real                                                                                                                         | ¿Rompe el código existente?                                                                                                                                                             |
|--------------|------|-----------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| D0           | 16   | Temporizador → RST **vía diodo** 1N4148, ánodo en RST (config.h:12, spec.md:42, wiring.md:90) | D0 → **470 Ω** → RST, en un jumper que se saca ([manual:34](#manual-L34),40-52)                                                     | El código no (mismo GPIO). La electrónica sí: durante el sueño D0 tira de RST hacia 3,3 V con 470 Ω (ver §9). bench.md:59 describe el diodo.                                            |
| D1           | 5    | SCL (DS3231 + PCF8574)                                                                        | SCL del LCD                                                                                                                         | No (config.h:10).                                                                                                                                                                       |
| D2           | 4    | SDA                                                                                           | SDA del LCD                                                                                                                         | No (config.h:11).                                                                                                                                                                       |
| D3           | 0    | **Prohibido para botón** (spec.md:49, wiring.md:100)                                          | **CONFIRMAR** (botón grande), a masa con INPUT_PULLUP ([manual:21](#manual-L21),79-80)                                              | Contradice la regla dura. No hay constante para este pin. `pin::BUTTON` apunta a otro botón.                                                                                            |
| D4           | 2    | Sin uso                                                                                       | **LED rojo** + 220 Ω a masa ([manual:23](#manual-L23)). La placa trae además pull-up de 10 k y el LED azul activo-bajo en este pin. | No existe en config. Riesgo de arranque y una fuga en sueño (§4).                                                                                                                       |
| D5           | 14   | `RTC_INT`, entrada (config.h:13)                                                              | **Buzzer** directo a masa ([manual:25](#manual-L25),74)                                                                             | `bench.cpp:38` lo pone como entrada: el buzzer queda callado, pero el pin se usa para otra cosa.                                                                                        |
| D6           | 12   | `BUTTON`, el único botón, + RC a RST (config.h:14, spec.md:47)                                | Botón **DÍA** oculto, sin camino a RST                                                                                              | `main.cpp:14`, `bench.cpp:37,43`, `wake_button/main.cpp:17-24` y `wake_timer/main.cpp:19` leen DÍA creyendo que es "el botón".                                                          |
| D7           | 13   | `BUZZER`, base del NPN, **salida** (config.h:15)                                              | Botón **HORA** oculto, a masa                                                                                                       | **Peligro:** `main.cpp:12-13`, `bench.cpp:39-40,117`, `buzzer/main.cpp:41,48,63,82` y `wake_timer/main.cpp:25` (`beep`) manejan GPIO13. En alto, con HORA apretado, es un corto a masa. |
| D8           | 15   | Sin uso                                                                                       | **LED verde** + 220 Ω a masa ([manual:31](#manual-L31)). La placa trae pull-down de 10 k.                                           | No existe en config. Arranca bien (§4).                                                                                                                                                 |
| A0           | ADC  | Divisor 220k/100k, `MV_PER_COUNT=4.70` (config.h:16,53)                                       | Divisor **100k/27k** ([manual:59](#manual-L59)-66)                                                                                  | Constante equivocada: el valor real es ≈15,7 mV por cuenta (§6). 4,70 tampoco es correcto para el divisor de la spec, que da ≈12,2.                                                     |
| RST          | —    | Tres fuentes: diodo de D0, INT del DS3231 por 100 nF, botón por RC (spec.md:47)               | Solo D0 por 470 Ω, más el botón RST de la placa                                                                                     | Toda la decisión de causa de spec §6 y la regla de CLAUDE.md sobre A1F dejan de aplicar.                                                                                                |
| I²C          | —    | DS3231 0x68, PCF8574 0x20/0x38 (config.h:21-22)                                               | LCD con PCF8574 en **0x27 o 0x3F** ([manual:97](#manual-L97)-99)                                                                    | `bench.cpp:55` lo etiqueta como "?".                                                                                                                                                    |
| Alimentación | —    | 3×AA al 5V + **470 µF en 3V3** (spec.md:33)                                                   | 3×AA al 5V ([manual:7](#manual-L7)). El manual no menciona el 470 µF. Hay una llave basculante *(inferencia: encendido)*.           | Cortar la llave o cambiar pilas borra la hora (§2).                                                                                                                                     |

En el código de `src/core` quedan muertos o hay que cambiarlos:

- `core/ds3231.*`, `test_ds3231` y `days.h:41`.
- `AlarmPort::clearWakeFlag` (alarm_machine.h:57) pasa a no hacer nada.
- `setSlotLeds`/`showConfirmed` (alarm_machine.h:55-56) pasan a ser LCD + LED rojo/verde.
- `Clock::nowUtc` "del DS3231" (clock.h:11) pasa a ser un reloj por software.
- `sleepSeconds(... + marginS)` (schedule.cpp:75-85, config.h:43) hoy despierta 2 s **después** de la alarma porque contaba con la interrupción del DS3231. Ahora tiene que despertar **antes**.
- RTClib en platformio.ini:29 sobra; falta LiquidCrystal_I2C.
- `event_json` todavía no tiene `local_change` (event_json.h:10,14).

## 2. Sin DS3231: mantener la hora

**Datos.**

- `ESP.deepSleepMax()` en core 3.x es `system_rtc_clock_cali_proc()*(0x80000000-1)/0x1000` (Esp.cpp, 3.1.2).
- `cali` es µs por ciclo del RTC en punto fijo con 12 bits de fracción. Se mide contra el cristal de 26 MHz en el momento de la llamada.
- Valores reportados de `cali`: 23 500 a 24 000, o sea 5,74-5,86 µs por ciclo (≈172 kHz; "~150 kHz" es solo el nominal). Varía ~2 % entre una lectura y otra.
- Con eso, `deepSleepMax` da **12 300 a 12 600 s (≈3,4-3,5 h)**. LowPowerDemo dice 3 a 4 h según el chip y la temperatura, y que el RTC va de 5 a 7 µs por tick con la temperatura.
- `system_get_rtc_time()` es un contador de 32 bits que sigue corriendo en el deep sleep. Desborda cada 2³²×5,8 µs ≈ **6,9 h**, así que hay que leerlo antes de eso.
- Se pierde con un corte de energía. Si sobrevive a un reset por el pin RST no está documentado *(validar en banco)*.

**Deriva.**

- Reportes de foros: suele despertar **0,2 a 3 % antes**.
- Tasmota corrige con un multiplicador aprendido (ejemplo publicado: 1,0257).
- Con cambios grandes de temperatura hay reportes de 15 a 20 %.
- La doc de NodeMCU explica por qué: el chip se enfría al dormirse, y la calibración hecha despierto deja de valer enseguida.

Error acumulado según la deriva:

| Deriva | 1 h   | 24 h     | 72 h    | 7 días | Supera los 300 s del HMAC en | Supera los ±20 min del matching en |
|--------|-------|----------|---------|--------|------------------------------|------------------------------------|
| 0,2 %  | 7 s   | 2,9 min  | 8,6 min | 20 min | 41,7 h                       | 167 h                              |
| 1 %    | 36 s  | 14,4 min | 43 min  | 1,7 h  | 8,3 h                        | 33 h                               |
| 3 %    | 108 s | 43 min   | 2,2 h   | 5 h    | 2,8 h                        | 11 h                               |

Referencias: ventana de 300 s en contract/spec-s7:7; matching de ±20 min en `Pastillero/src/modules/occurrences/matching.ts:11`.

**Estrategia propuesta (cambia spec §5, necesita ADR).**

1.  **Ancla.** En cada sync se guarda `(E_a = now, C_a = contador RTC)` en memoria RTC (el CRC ya existe, snapshot_codec). La hora es `E_a + (C − C_a)·cali/4096·k`.

    - El campo `now` es un entero de segundos (sync.ts:97), así que la precisión es ±1 s más la latencia de red.

2.  **Factor `k` aprendido.** En cada sync, `k ← EWMA(k·(1 + error/Δt))`, acotado entre 0,8 y 1,2. Se guarda en flash porque es propio de cada chip.

3.  **Alarma puntual.** Antes de dormir para la alarma `T`, se despierta en `W = T − G`, con `G = 30 s + e_max·(T − E_a)`. `e_max` arranca en 3 % y baja a ~1 % cuando `k` converge. Al despertar:

    - Wi-Fi con reconexión rápida, `sync` para leer `now`, radio apagado.
    - Light sleep temporizado hasta `T − 3 s − 3 %·R`. Cada llamada dura como mucho 268 s; se encadenan. Despierta en 3 a 5,5 ms.
    - Los últimos segundos se esperan despierto con el cristal (`millis`, ±20 ppm).
    - Costo por alarma: Wi-Fi 3 s a 80 mA = 0,067 mAh, más light sleep de ~140 s a 0,4 mA = 0,016 mAh, más espera con cristal de 8 s a 16 mA = 0,036 mAh. Total **≈0,12 mAh, unos 0,47 mAh/día con 4 tomas**.
    - Esperar en modem sleep (15-16 mA) en lugar de light sleep costaría 0,53 mAh por cada 2 minutos.
    - Si el sync horario se corre para que caiga justo en `W`, el costo extra es cero. El servidor solo declara `device_down` a las 3 h (heartbeat.ts:31; config.ts:126,129), así que hay margen.
    - Si no hay Wi-Fi, suena a la hora estimada: la alarma no depende de la red (spec.md:17).

4.  **NTP.** La spec lo prohíbe (spec.md:79). Ahora hace falta en dos casos:

    - Al encender en frío (llave o pilas nuevas): no hay hora, y sin hora no se puede firmar.
    - Ante un 401 por reloj corrido: el 401 no trae `now` (spec.md:132).

    Alternativa sin NTP: el header HTTP `Date`, que Node manda por defecto. El backend no lo desactiva: no hay `sendDate` en `src/` *(inferencia: verificar con curl contra el despliegue en AWS)*.

5.  **Días sin Wi-Fi.** Las tomas suenan con el error de la tabla.

    - El servidor las marca `unknown` a los 10 min (config.ts:128, state-machine.ts:6) y después las acepta como eventos tardíos (state-machine.ts:10-11).
    - Los `ts` encolados llevan el error. Más allá de 20 min caen en `nearestSlot` con un warning (service.ts:78-86).
    - Propuesta: guardar el contador RTC con cada evento y, al reconectar, interpolar linealmente entre las dos anclas antes del primer envío. Toca la cola (ADR 0002), pero no la idempotencia, que es por id.

6.  **Corte de energía** (llave o cambio de pilas). Se pierde la hora. spec.md:80 dice que entonces no suena.

    - Si hay Wi-Fi, NTP lo resuelve en segundos.
    - Si no hay Wi-Fi, se pone en hora a mano en el modo configuración (§10). Los botones se llaman DÍA y HORA, lo que sugiere que esa era la intención *(inferencia)*.
    - Mientras no haya hora, el LCD muestra "SIN HORA".

## 3. Botones que no despiertan del deep sleep

Del deep sleep solo se sale por RST. GPIO0, GPIO12 y GPIO13 sí pueden despertar del **light sleep**, por nivel y no por flanco (doc de Espressif; LowPowerDemo test 6 usa justo D3/GPIO0).

| Caso                         | Con deep sleep puro          | Detalle                                                                                                                                                                                                                                                                                          |
|------------------------------|------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Confirmar mientras suena     | Anda: el chip está despierto | En el silencio de 60 s, usar light sleep con despertar por GPIO0 en bajo (`LIGHT_SLEEP_IN_SILENCE`, config.h:41). Capturar la pulsación con `attachInterrupt(0, FALLING)` mientras `flush()` bloquea (ADR 0002:122). El antirrebote por flanco (ADR 0002:47) sigue valiendo porque no hay reset. |
| Pairing                      | **No anda**                  | El servidor espera un `button_press` dentro de los 10 min (commands.ts:54,158; events.ts:102-106). Usa la hora del servidor (`ctx.now`, events.ts:104). El bot dice "apretá el botón… Tenés 10 minutos" (es-AR.ts:204). Con sync cada 60 min, una pulsación mientras duerme se pierde.           |
| Entrar al modo configuración | **No anda**                  | DÍA+HORA durante 3 s necesitan el chip despierto.                                                                                                                                                                                                                                                |
| Sync manual                  | **No anda**                  | Pulsación corta → `button_press` + sync (spec.md:185).                                                                                                                                                                                                                                           |

**Soluciones de firmware, sin re-soldar:**

- **A (recomendada para el prototipo): reposo en forced light sleep.**
  - Despertar por GPIO0 en bajo, más un light sleep temporizado encadenado (≤268 s por llamada) para el sync y las alarmas.
  - Todos los gestos funcionan. No hay resets, así que no hay riesgo de pines de arranque en cada despertar, la RAM se conserva, y el jumper D0-RST deja de hacer falta.
  - Costo: +0,38 mA (≈ +9 mAh/día; ver la tabla de §8).
  - A validar: si `gpio_pin_wakeup_enable` acepta varios pines. Si no, el gesto es "CONFIRMAR despierta la pantalla, después DÍA+HORA 3 s".
  - Antes de volver a dormir hay que esperar a que suelten el botón: el despertar es por nivel y se dispararía en bucle.
- **B: deep sleep con ventana al encender.** Llave apagada y prendida, y durante 120 s el chip queda en light sleep atento a los botones. Pierde la hora en cada ciclo de encendido y obliga a cambiar los textos del bot (es-AR.ts:204,337).
- **C: híbrido.** Light sleep de día y 15 min después de cada alarma; deep sleep de noche.

**Cambio de hardware mínimo (opcional):**

- **H1, sin componentes:** un pulsador oculto "DESPERTAR" entre RST y GND, en paralelo con el de la placa.
  - Funciona contra los 470 Ω, porque es un corto directo de unos 7 mA. No toca GPIO0 y conserva la memoria RTC.
  - El firmware detecta que despertó antes de lo esperado comparando el contador RTC *(inferencia)*.
  - Permite quedarse en deep sleep, que da la máxima autonomía.
- **H2, si CONFIRMAR tiene que despertar:**
  - Intercambiar CONFIRMAR a D6 y DÍA a D3.
  - Cambiar los 470 Ω por un Schottky (ánodo en RST, cátodo en D0).
  - Acoplar CONFIRMAR a RST por capacitor (≈1 µF), con un pull-up externo de 10 k en GPIO12.
  - Cada pulsación resetea el chip. Durante una alarma, el firmware tiene que tomar "arranque con CONFIRMAR en bajo + alarma en curso" como confirmación, lo que cambia ADR 0002:47 y alarm_machine.cpp:43-47.
  - Validar 20 de 20 en banco.
- **No recomiendo un diodo de CONFIRMAR (GPIO0) a RST:**
  1.  Mientras se aprieta, el chip queda en reset y arranca al soltar, así que no ve la pulsación. Pasa lo mismo con el RC de la spec: 10 k arriba y 1 k abajo dejan RST en 0,3 V, por lo que lo que espera bench.md:141 no se cumple.
  2.  Al soltar, GPIO0 y RST suben juntos. Si GPIO0 se lee bajo, el chip entra en modo de descarga UART y queda ahí sin alarmas hasta un corte de energía.
  3.  Contra los 470 Ω, un 1N4148 deja RST en ~0,7 V con 7 mA, casi en el VIL máximo de 0,825 V.

## 4. Pines de arranque

| Pin                 | Situación                                                       | Riesgo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Mitigación                                                                                                                                                                         |
|---------------------|-----------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| GPIO0, CONFIRMAR    | Pull-up de 10 k en la placa: arranca alto                       | Apretado en cualquier reset (encendido, despertar del timer, watchdog, brownout) → modo de descarga UART **sin timeout**: no hay alarmas hasta cortar la energía. El manual lo advierte ([manual:21](#manual-L21),159-161).                                                                                                                                                                                                                                                                                                         | Mecánica (que la carcasa no lo apriete). En firmware: minimizar resets, lo que favorece la solución A de §3, y nunca usar "mantener CONFIRMAR al encender".                        |
| GPIO2, LED rojo     | 10 k a 3V3 contra el LED rojo con 220 Ω a masa                  | Durante el arranque el LED fija el nodo en ≈1,6-1,8 V, justo en la zona indefinida entre VIL 0,825 V y VIH 2,475 V. El pin tiene que estar alto *(inferencia)*. Arrancó en las pruebas, pero el margen es mínimo y cambia con la temperatura. En deep sleep el pin queda con un manejo de solo 2 µA (Espressif), así que el pull-up alimenta el LED: **≈0,16 mA de fuga y un resplandor rojo tenue** *(inferencia: medir V(D4) y mirar a oscuras)*. Cuando el rojo está "apagado" (pin en bajo), se prende el LED azul de la placa. | Hardware: cablear el LED rojo activo-bajo (3V3 → 220 Ω → LED → D4). Con eso el pin queda alto al arrancar y no hay fuga. Un pull-up extra no sirve, porque el LED fija la tensión. |
| GPIO15, LED verde   | 10 k a masa en la placa + LED: arranca bajo, que es lo correcto | Ninguno                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | El manual está en lo cierto ([manual:31](#manual-L31)-32).                                                                                                                         |
| GPIO12/13, DÍA/HORA | No son pines de arranque                                        | Se pueden mantener apretados al encender sin problema                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Buenos para gestos de arranque (§11).                                                                                                                                              |
| GPIO16              | Sin función de arranque                                         | Configurarlo como salida en bajo con el jumper puesto resetea el chip                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Nunca usarlo como salida.                                                                                                                                                          |

## 5. Buzzer directo en GPIO14

- **Corriente.** La spec pedía transistor (spec.md:30). El ESP8266 tiene un IMAX de 12 mA por pin y VOH ≥ 0,8·VIO *(datasheet, de memoria)*.
  - Un buzzer activo de 5 V a 3,3 V consume ~10-20 mA *(inferencia)*. Sonando sin tope (spec.md:118-122), lo excede durante horas.
  - Hay que medir con el multímetro en serie entre D5 y el buzzer.
  - El volumen será menor que a 4,5 V con transistor. Falta la prueba "otra habitación" (bench.md:164).
- **Cómo saber cuál es:**
  - Activo: fondo sellado con epoxi, marca "+", patas de distinto largo. Con 3 V de continua suena de forma continua.
  - Pasivo magnético: placa verde visible abajo. El óhmetro da ~16-42 Ω. Con continua solo hace un clic.
  - Pasivo piezo: el óhmetro marca abierto.
  - La prueba del manual ("que suene", [manual:118](#manual-L118)): si sonó con `digitalWrite(HIGH)`, es activo.
- **Cómo se maneja cada uno:**
  - Activo: `digitalWrite`, con un patrón de 0,5 s encendido / 0,5 s apagado dentro del minuto que suena. Eso además reduce a la mitad la corriente promedio.
  - Pasivo magnético: `tone(14, ~2,3-2,7 kHz)` / `noTone`, sin dejar nunca el pin en alto. 3,3 V sobre 16 Ω pedirían ~200 mA, así que necesita al menos 100 Ω en serie o un transistor.
  - Piezo: `tone()` a ~4 kHz, consumo bajo.
  - El PWM y el `tone` se detienen en light sleep: el CPU tiene que quedar despierto mientras suena.
- **Hardware opcional:** NPN con 1 k en la base y el buzzer al rail de pilas, como pedía la spec (wiring.md:93).

## 6. A0 con el divisor interno (220k/100k) más el externo (100k/27k)

- Entre A0 y masa hay 27 k en paralelo con 320 k (el divisor interno) = **24,90 k**.
- V_A0 = Vbat·24,90/124,90 = **0,19935·Vbat**. V_ADC = V_A0·100/320 = **0,062298·Vbat**.
- El ADC da ~1024 cuentas por 1,0 V, así que resultan **63,79 cuentas por voltio, o 15,68 mV por cuenta**. El fondo de escala equivalente es 16,05 V de pilas.

| Vbat      | A0          | ADC del chip | Cuentas |
|-----------|-------------|--------------|---------|
| 4,8 V     | 0,957 V     | 0,299 V      | 306     |
| **4,5 V** | **0,897 V** | 0,280 V      | **287** |
| **3,6 V** | 0,718 V     | 0,224 V      | **230** |
| **3,0 V** | 0,598 V     | 0,187 V      | **191** |

- **El 0,96 V del manual** ([manual:63](#manual-L63),110) es 4,5·27/127 medido **sin la placa conectada**. Con la placa da 0,897 V (−6 %). No hay que calibrar con ese número.
- **Fórmula:** `mV = raw·K + OFFSET`, con K teórico de 15,68 (hoy `config.h:53` dice 4,70).
  - Calibración en dos puntos con el multímetro en el portapilas: `K = ΔV/Δraw`. El procedimiento y el comando `cal` ya están en bench.md:182 y adc/main.cpp:37-45.
  - Leer con el radio apagado (`WAKE_RF_DISABLED`), promediando 8-16 lecturas, **antes** de prender el Wi-Fi: los picos de 250-350 mA hunden las pilas.
  - Sin calibrar, el error esperable es ±5-8 % *(inferencia)*.
- **Consumo del divisor:** 36 µA a 4,5 V (29 µA a 3,6 V), las 24 h: 0,86 mAh/día.
  - Con 1 M / 270 k más 100 nF en A0 bajaría a ~4 µA. Solo vale la pena si se resuelve el consumo del LCD (§8).

## 7. LCD 16x2 con módulo I²C a 5 V

- **Pull-ups a 5 V.** La mayoría de los módulos traen 4,7 k en SDA/SCL hacia su VCC, que acá es el rail de pilas: 4,5-4,8 V con pilas nuevas *(verificar con el óhmetro)*. El bus I²C es de drenador abierto, así que los pines D1/D2 quedan en Vbat las 24 h. Eso supera el VIH máximo oficial de 3,6 V; la tolerancia a 5 V solo está "afirmada", no documentada *(inferencia)*.
  - Cómo verificarlo: medir V(D2) con el chip dormido. Si da ≈Vbat, no conduce nada pero el pin está sobretensionado. Si da ≈3,8-3,9 V, está entrando corriente al rail de 3V3 (~0,13 mA por línea).
  - Mitigación correcta: un adaptador de nivel BSS138.
  - Con pull-ups a 3V3 no alcanza: el VIH del PCF8574 es 0,7·VDD = 3,15 V a 4,5 V y 3,36 V a 4,8 V.
- **Consumo:**
  - Backlight encendido: ~20-50 mA (foros); los vendedores dicen ~25 mA en total.
  - Backlight apagado: controlador más divisor de polarización más el potenciómetro de 10 k (≈0,45 mA a 4,5 V) más el PCF8574, más el LED del módulo si lo tiene. Estimo **1-3 mA** (los vendedores dicen "\<5 mA").
  - **En deep sleep sigue igual**, porque está colgado de las pilas.
- **Lo que puede hacer el firmware:**
  - Backlight solo durante la interacción, con 15-20 s de timeout.
  - Antes de dormir, escribir en el PCF8574 0xF3 (datos en alto, E en bajo, backlight apagado). Así no drena los pull-ups internos del HD44780, que pueden sumar cientos de µA *(inferencia)*.
- **Legibilidad:**
  - Si el módulo es azul (texto blanco), sin backlight no se lee *(inferencia)*.
  - El contraste depende de VDD−V0. A medida que bajan las pilas puede volverse ilegible por debajo de ~3,8-4,0 V *(inferencia: medir con una fuente variable)*. Eso limitaría la capacidad útil de las pilas a ~50 %.
  - El umbral de pilas bajas del backend, `BATTERY_LOW_MV=3500` (config.ts:130), puede quedar por debajo de ese límite.
- **Hardware opcional:** P-MOSFET en el VCC del LCD manejado desde GPIO3/RX. Implica perder la consola por RX o reasignarla.

## 8. Presupuesto de energía con 3×AA (2000-2500 mAh)

**Supuestos:**

| Concepto                                                                     | Valor                                                 | Fuente                                                                                                                 |
|------------------------------------------------------------------------------|-------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------|
| Placa D1 Mini V3 dormida (ESP 20 µA, ME6211 40-60 µA, CH340C y flash en 3V3) | **0,15 mA**                                           | 0,13 mA medido en foro; clones 0,3-1,8 mA                                                                              |
| Fuga de GPIO2                                                                | 0,16 mA                                               | §4                                                                                                                     |
| Divisor de A0                                                                | 0,036 mA                                              | §6                                                                                                                     |
| LCD con backlight apagado                                                    | 1,5 mA (rango 1-3)                                    | §7                                                                                                                     |
| Sync                                                                         | 3 s a 80 mA = 0,067 mAh; 24 por día = **1,6 mAh/día** | —                                                                                                                      |
| Alarma confirmada en ~60 s                                                   | ≈1,0 mAh                                              | ESP sin radio 16 mA, buzzer ≤12 mA al 50 %, LED, backlight ~25 mA = ~50 mA × 60 s; más 2 envíos y la corrección previa |
| Forced light sleep, extra sobre deep sleep                                   | +0,38 mA                                              | LowPowerDemo: 0,4 mA vs 20 µA                                                                                          |

**Resultados:**

| Configuración                                                   | Consumo de base | mAh/día (2 / 4 tomas) | Días con 2000 / 2500 mAh |
|-----------------------------------------------------------------|-----------------|-----------------------|--------------------------|
| **A: como está, deep sleep**                                    | 1,85 mA         | 47,9 / 49,9           | **42-40 / 52-50**        |
| A, con LCD de 1 mA                                              | 1,35 mA         | 35,9 / 37,9           | 56-53 / 70-66            |
| A, con LCD de 3 mA                                              | 3,35 mA         | 83,9 / 85,9           | 24-23 / 30-29            |
| A, en light sleep (solución A de §3)                            | 2,23 mA         | 57,0 / 59,0           | 35-34 / 44-42            |
| C: LCD sin energía al dormir + LED rojo activo-bajo, deep sleep | 0,19 mA         | 8,1 / 10,1            | 248-199 / 310-249        |
| C, en light sleep                                               | 0,57 mA         | 17,2 / 19,2           | 116-104 / 146-130        |

- Si el LCD deja de leerse a ~3,8-4,0 V, todo lo anterior se reduce a ~la mitad *(inferencia)*.
- **Una alarma sin confirmar cuesta 25-45 mAh por hora** (spec.md:64): una sola hora equivale a un día entero de A. Recomiendo un tope o atenuación, aunque es una decisión de producto (spec.md:118).

**Firmware para alargar la duración:**

- Backlight solo a pedido y el PCF8574 en 0xF3 antes de dormir.
- Light sleep durante los silencios de la alarma.
- Que la corrección de hora previa a cada alarma coincida con un sync.
- Reconexión rápida (BSSID, canal e IP en memoria RTC; spec.md:71), `WiFi.persistent(false)` y keep-alive para que sync y events vayan en una sola conexión TCP.
- Subir `SYNC_INTERVAL_MIN` en el backend (es una variable de entorno, sync.ts:98), lo que mueve también el umbral de `device_down` (×3).

**Otros:**

- Agregar el 470 µF en 3V3 (spec.md:33): no requiere recablear.
- **USB y pilas a la vez:** el VBUS puede cargar las alcalinas a través del diodo de la placa *(inferencia)*. Cortar la llave cuando el USB está conectado.
- Si el despliegue en AWS exige HTTPS, el handshake con BearSSL suma ~1-2 s por sync *(inferencia)*, y la spec lo excluye (spec.md:253).

## 9. Puente D0 → 470 Ω → RST

- **Despertar:** D0 baja y RST queda en 3,3·470/10 470 ≈ **0,15 V**: resetea bien.
- **Durante el deep sleep D0 está en alto**, así que cualquier otra fuente de RST tiene que hundir ≥7 mA.
  - Un RC con 1 k como el de la spec dejaría RST en 2,24 V: no resetea.
  - El botón RST de la placa sí funciona.
  - Con un diodo (como en wiring.md:90) RST queda flotando con su pull-up de 10 k y es fácil de bajar.
- **Flashear:** sin el jumper funciona. Con el jumper probablemente también: el transistor de auto-reset hunde los 7 mA *(inferencia)*. Igual conviene mantener la regla del manual ([manual:145](#manual-L145)).
- **Jumper olvidado** con pilas: el chip no despierta nunca ([manual:40](#manual-L40)-41).
  - Detección *(inferencia, validar)*: al arrancar, `pinMode(16, INPUT_PULLDOWN_16)`. Si lee alto, el jumper está (el pull-up de RST gana); si lee bajo, falta.
  - Si falta: no entrar en deep sleep, usar light sleep y mostrar "FALTA PUENTE D0-RST" en el LCD.
- Con la solución A de §3 (light sleep), el jumper no hace falta.
- `getResetReason()` no distingue el timer de un RST manual durante el sueño (spec.md:107). Para eso sirve comparar el contador RTC con el esperado.

## 10. Modo configuración local

- **Entrada:** DÍA+HORA durante 3 s ([manual:182](#manual-L182)), con el chip despierto: light sleep o ventana al encender, como en §3.

- **Salida:** 60 s sin tocar sale sin guardar ([manual:186](#manual-L186)). Guardar persiste en `/alarms.json` ([manual:184](#manual-L184), spec.md:176).

- **Si vence una alarma** durante la edición: descartar los cambios y sonar, porque la alarma manda (spec.md:17).

- **Pantallas de 16 caracteres:**

      T1 08:00 LMXJVSD
      rosa       [DIA]

  - HORA: +1 al campo; manteniéndolo, avanza rápido.
  - DÍA: siguiente campo, o alterna el día en el campo de días.
  - CONFIRMAR: aceptar.
  - Al final: "Guardar? CONF=Si".
  - La ROM A00 del HD44780 no trae acentos ni ñ: harían falta caracteres propios en sus 8 lugares de CGRAM *(inferencia)*.

- **Qué se puede editar:**

  - Hora y minuto.
  - Días: presets Todos / L-V / S-D, o día por día.
  - Período: automático con el corte de 15 h (period.ts:10-14, config.ts:125), y se puede cambiar.
  - Activa o borrada.
  - Nueva toma, hasta 32 (config.h:44).
  - Poner en hora (§2.6).
  - Wi-Fi: portal u olvidar la red.
  - Info: código, mV, versión, `v`, último sync.
  - Vincular, que fuerza un `button_press`.

- **La etiqueta no se puede tipear con tres botones.** Se conserva la existente; las tomas nuevas usan "TOMA n". El servidor rechaza etiquetas vacías (local-change.ts:165-168).

- **Cómo encaja con `local_change`:**

  - Un solo evento al guardar, con el set completo de alarmas activas y `base_v` igual a la versión local.
  - Ids provisorios ≥30 000 tomados de `next_provisional_id` (spec.md:163,178; ADR 0020).
  - Después: encolar, enviar y **sync obligatorio** (spec.md:165).
  - Validar en el dispositivo lo mismo que rechaza el servidor (solapamiento, local-change.ts:178), para no recibir `rejected`.
  - Sin red, el set local manda de inmediato, y los eventos con id provisorio se aceptan después (ADR 0020).
  - El cambio local gana aunque `base_v` sea vieja (ADR 0016).
  - Cada `local_change` le llega al cuidador como aviso por el bot (spec-s7:48).
  - Falta el serializador (event_json.h:14); el tamaño ya está previsto (ADR 0002, `EVENT_LINE_MAX` 3584).

## 11. Portal Wi-Fi sin la pulsación larga de 5 s

- La spec usa "5 s en el único botón" (spec.md:187, config.h:31). En el armado ese gesto no conviene.

- **No poner el portal en CONFIRMAR:** es el botón del adulto mayor, y si hay un reinicio mientras está apretado (WiFiManager puede reiniciar al guardar) el chip entra en modo de descarga.

- **Gestos propuestos:**

  - Automático si no hay credenciales.
  - **Mantener HORA y prender la llave.** GPIO13 no es pin de arranque, así que funciona también con deep sleep.
  - HORA sola durante 5 s con el chip despierto.
  - Ítem "Wi-Fi" dentro del menú de configuración.

- **WiFiManager:**

  - `setConfigPortalBlocking(false)` + `process()` en el loop, para actualizar el LCD y leer los botones.
  - `setAPCallback` para mostrar el SSID.
  - `setConfigPortalTimeout(300)` (config.h:39).

- **LCD:**

      Pastillero-AB12
      192.168.4.1 4:59

  - 15 y 16 caracteres, con cuenta regresiva.
  - Al terminar: "Wi-Fi OK", la IP local y el RSSI.
  - Si el AP lleva clave, mostrarla alternada en la línea 2. Nunca usar el secreto del HMAC.

- **Costo:** ~75 mA durante 5 min ≈ 6,3 mAh.

- SmartConfig sigue prohibido (spec.md:255).

## Mediciones de banco que hacen falta (antes de escribir el HAL)

1.  Corriente dormido, a pilas y sin USB, en tres variantes: solo la placa, con el LCD con backlight apagado, y con el LCD desconectado.
2.  V(D4) dormido, y si se ve el LED rojo a oscuras; V(D1/D2) dormido.
3.  Tipo de buzzer y su corriente en D5.
4.  Valor de `cali` en frío y en caliente, y error de 10 sueños de 60 min contra NTP.
5.  Corriente en forced light sleep en esta placa, y si despierta con varios pines.
6.  Legibilidad del LCD según Vbat (de 4,8 a 3,3 V).
7.  A0 en dos puntos.
8.  Detección del jumper con `INPUT_PULLDOWN_16`.

Los ADR que hacen falta: pinout, reloj sin DS3231 con NTP, causa del despertar, light sleep, modo configuración y portal. Invalidan spec.md:7,49,79-82,107-114,187-188 y las reglas de A1F y del pinout en CLAUDE.md.

**Sources:**

- [Esp.cpp, core 3.1.2](https://raw.githubusercontent.com/esp8266/Arduino/3.1.2/cores/esp8266/Esp.cpp)
- [LowPowerDemo README](https://raw.githubusercontent.com/esp8266/Arduino/3.1.2/libraries/esp8266/examples/LowPowerDemo/README.md)
- [LowPowerDemo.ino](https://raw.githubusercontent.com/esp8266/Arduino/3.1.2/libraries/esp8266/examples/LowPowerDemo/LowPowerDemo.ino)
- [Espressif ESP8266 Low Power Solutions](https://documentation.espressif.com/9b-esp8266-low_power_solutions__en.html)
- [ESP8266 RTOS SDK sleep modes](https://docs.espressif.com/projects/esp8266-rtos-sdk/en/latest/api-reference/system/sleep_modes.html)
- [NodeMCU rtctime](https://nodemcu-firmware.readthedocs.io/en/dev/modules/rtctime/)
- [MicroPython machine_rtc.c](https://git.linaro.org/plugins/gitiles/lite/micropython/+/HEAD/ports/esp8266/machine_rtc.c)
- [esp8266.com: valores de cali](https://www.esp8266.com/viewtopic.php?p=25009)
- [esp8266.com: deriva del deep sleep](https://esp8266.com/viewtopic.php?p=85692)
- [Tasmota Deepsleep wiki](https://github.com/stefanbode/Sonoff-Tasmota/wiki/Deepsleep)
- [Home Assistant: corriente del D1 mini v3](https://community.home-assistant.io/t/deep-sleep-current-drained/530309)
- [LetsControlIt: CH340C](https://www.letscontrolit.com/forum/viewtopic.php?p=64671)
- [Datasheet ME6211 (LCSC)](https://wmsc.lcsc.com/wmsc/upload/file/pdf/v2/lcsc/2201121200_MICRONE-Nanjing-Micro-One-Elec-ME6211C25M5G_C2835813.pdf)
- [JLCPCB ME6211C33](https://jlcpcb.com/partdetail/C82942)
- [Arduino forum: corriente del LCD I²C](https://forum.arduino.cc/t/max-current-lcd-with-i2c-backpack/514028)
- [Docs de pines LOLIN/Wemos](https://wemos-docs.readthedocs.io/en/latest/d1/d1_mini_pro.html)

Archivo: `04-hardware-real-vs-spec.md`
