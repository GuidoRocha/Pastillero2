# Banco de pruebas (Etapa F0)

Registro oficial de las mediciones del prototipo (spec §13, F0). Cada bloque tiene: qué
conectar, qué flashear, qué comando, qué anotar. Las tablas vacías se completan con los
números medidos; cuando un número contradiga la spec, se cambia la spec con un ADR.

Criterio para cerrar F0: **B1 < 0,30 mA** (con DS3231), **B2, B3 y B4 20 de 20**, el chip
nunca queda trabado en reset, y se sigue pudiendo flashear por USB.

## Material y armado común

Todo según spec §3 y el esquema de [`wiring.md`](wiring.md). Antes de empezar:

1. Módulo DS3231: quitar la resistencia del circuito de carga (con CR2032 es peligroso) y el
   LED de power; verificar con lupa que quedó la CR2032, no una LIR2032.
2. D1 Mini alimentado por el pin **5V** desde el portapilas (3 × AA = ~4,5 V), electrolítico
   de 470 µF entre 3V3 y GND, cerca de la placa.
3. **Nunca medir consumo con el USB conectado**: el CH340 y el LED de la placa suman.
   Flashear, cerrar el monitor, desconectar el USB, y recién ahí alimentar por pilas.
4. Multímetro **en serie** con el positivo del portapilas. Para el sueño, rango de mA con
   resolución 0,01 (el rango de µA puede reiniciar el chip cuando arranca el Wi-Fi, spec §15).
   Alternativa: 10 Ω en serie y medir la caída de tensión (10 mV = 1 mA).
5. Para cada `bench_*`: `pio run -e <entorno> -t upload`, luego `pio device monitor -b 115200`.
   La consola imprime siempre `[bench] <nombre>` y el estado de D6 y D5 al arrancar.

Anotar en cada tabla: fecha, placa (v3 / Pro, chip USB, regulador), tensión de las pilas.

## B0 — Diagnóstico del armado real (`bench_diag`)

El prototipo se armó siguiendo el manual de armado del 2026-09-30, no §3. Diferencias:

- sin DS3231 ni PCF8574;
- LCD 16x2 I²C;
- CONFIRMAR en D3, DÍA en D6 y HORA en D7;
- LED en D4 y en D8;
- buzzer directo en D5;
- divisor de pilas 100k/27k.

**Hasta que haya un ADR del pinout nuevo, no flashear ningún otro `bench_*` ni `d1mini`.** Todos
configuran D7 como salida, y en este armado D7 es el botón HORA a masa. Además dejan el buzzer
flotando.

### M0 — Antes de flashear: por qué no arranca (sin soldar)

El 2026-10-27 la consola a 74880 baudios mostró `boot mode:(2,7)` y `Fatal exception (0)` en
bucle. El modo 2 indica GPIO0 en alto y **GPIO2 (D4) en bajo** al encender: con D4 en bajo el
ESP8266 no carga el programa.

Ningún firmware puede corregir esto, porque el chip lee esos pines antes de ejecutar nada.
Hay que encontrar qué tira D4 a masa.

Mediciones:

1. **Con el USB enchufado (en el bucle) y el multímetro en V DC**, entre cada pin y GND.
2. **Sin energía** (USB afuera y llave apagada):
   - continuidad, con el pitido, entre D4 y GND;
   - modo diodo, con la punta roja en D4 y la negra en GND.

| Fecha | Medición | Valor | Lectura |
| --- | --- | --- | --- |
| | V(D4–GND), con USB | | ≈0 V: corto, botón apretado o carga fuerte. 1,5–2,1 V: un LED directo a masa. ≥3 V: D4 bien |
| | V(D3–GND), con USB | | ≈3,3 V: bien (CONFIRMAR suelto) |
| | V(D8–GND), con USB | | ≈0 V: bien (tiene que estar en bajo al arrancar) |
| | V(D5–GND), con USB | | Para entender el pitido leve con la placa trabada |
| | Continuidad D4–GND, sin energía | | Si pita: puente de estaño o cables que se tocan |
| | Diodo D4(+) a GND(−), sin energía | | 1,6–2,0: LED rojo o amarillo (puede prender tenue). 2,5–3,0: verde o azul. OL: no hay nada. ≈0: corto |
| 2026-10-27 | Sin multímetro: resistencia de 3V3 a D4 mientras se resetea por RTS cada 1,5 s | Con la resistencia, `boot mode:(3,7)` y carga la flash; sin ella, `(2,7)` | El LED de D4 tira el pin a masa al arrancar; no hay corto. Separar los cables de D4 y GND no cambió nada |

Sin arreglar D4, cada carga o reinicio necesita la resistencia puesta. Una vez que el programa arrancó,
sigue andando aunque se saque, porque D4 solo se lee en el reset.

### B0 — Con la placa arrancando

Firmware: lee el nivel de cada pin antes de tocarlo y apaga buzzer, LEDs y radio. Después
escanea I²C y levanta el LCD en la dirección que aparezca (0x20–0x27 o 0x38–0x3F). En el LCD
muestra A0 con la tensión estimada y el estado de los botones.

| Botón | Qué hace |
| --- | --- |
| CONFIRMAR | Pulso del LED de D8 |
| DÍA | Pulso del LED de D4 |
| HORA | Recorre 4 pruebas de buzzer: 2000 Hz, 2700 Hz, 4000 Hz y pin en alto |

Los pulsos de LED son de PWM al 10 % y cortos, por si falta la resistencia de 220 Ω. La consola
acepta comandos (`help`): `led4`, `led8`, `tone`, `bzhigh`, `bl on|off`, `adc`, `cal <mV>`.

Protocolo:

1. Flashear con el USB y **sin el jumper D0–RST**:
   `pio run -e bench_diag -t upload --upload-port COM4`.
2. Abrir el monitor con `pio device monitor -b 115200`. Anotar la línea
   `[diag] niveles al arrancar` y el escaneo I²C.
3. Si el LCD prende pero no muestra texto, girar el potenciómetro azul del módulo (contraste).
4. Apretar cada botón y verificar que el LCD y la consola lo registren.
5. Apretar CONFIRMAR y DÍA, y anotar qué color prende cada uno.
6. Apretar HORA cuatro veces y anotar cómo suena cada prueba. Un buzzer **activo** suena fuerte
   con "pin en alto" y raro con los tonos; uno **pasivo**, al revés.
7. Medir la tensión del portapilas con el multímetro y escribir `cal <mV>` en la consola.
   Anotar el mV/cuenta que imprime. Repetir con pilas más gastadas o con una fuente.

| Fecha | Dato | Valor |
| --- | --- | --- |
| | Niveles al arrancar (D3 / D4 / D5 / D6 / D7 / D8) | |
| 2026-10-27 | Dirección I²C del LCD | No responde en D1/D2, ni en ningún par de D1, D2, D3, D4, D5, D6, D7 y D8 (`i2cpairs`). La luz de fondo sí prende |
| | Contraste ajustado (sí/no); texto legible con luz de fondo apagada (sí/no) | |
| 2026-10-27 | CONFIRMAR / DÍA / HORA registran (sí/no cada uno) | Solo un botón, en D3 (GPIO0). Los otros dos no mueven D1, D2, D4, D6, D7 ni D8 (`watch`) y no resetean la placa. Falta vigilar D0, D5 y RX |
| 2026-10-27 | A0 | 1024 en reposo y cae al apretar el botón de D3: A0 está atado a la línea de CONFIRMAR, no al divisor de pilas |
| | Color en D4 / color en D8 / ¿pata del LED sin conectar? | |
| | ¿Los LEDs tienen su 220 Ω en serie? | |
| | Buzzer: 2000 / 2700 / 4000 Hz / pin en alto (cómo suena cada uno) | |
| | Tipo de buzzer (activo/pasivo) | |
| | Calibración: V portapilas (multímetro) / A0 crudo / mV por cuenta | |

### B0-A — Auditoría autónoma (`bench_diag`, comandos `audit` y `monitor`)

Sirve para revisar el cableado sin multímetro y sin nadie al lado.

**Qué mide**, en líneas `AUD|...`:
- de cada pin: nivel con y sin pull-up, tiempo de subida y de bajada, y si está unido directo a VCC o
  a masa;
- uniones entre pines y con A0;
- el LCD, en todos los pares de pines como SDA/SCL (incluido TX);
- si está el jumper D0–RST.

Después queda en `monitor` toda la noche: cambios de clase de cada pin, glitches, cortes de
pull-ups externos y I2C.

**Cómo se corre:** el registrador `scripts/audit-logger.ps1` abre COM4 **una sola vez**. Abrir o
cerrar el puerto puede resetear la placa, y con D4 en bajo no vuelve a arrancar. El registro y el
resumen quedan en `analisis/auditoria/`.

| Fecha | Resultado |
| --- | --- |
| 2026-10-27 03:33 | Terminó en 1,8 s, sin resets. **D1:** pull-up externo (llega una línea del módulo, SDA o SCL: la medición no distingue cuál). **D2:** sin pull-up y con algo colgado (no llega el SDA). **D6 y D7:** nada conectado. **D3:** pull-up de la placa, unido a A0 por una resistencia (con D3 en bajo, A0 pasa de 1024 a 555). **D4, D5 y D8:** carga a masa (LED, buzzer, LED). **D0:** sin jumper. Ningún pin unido a otro, a VCC ni a masa. I2C: 0 ACK en los 30 pares que se pudieron escanear (de 72; los que usan D4, D5 o D8 se saltean porque esas líneas están en bajo). Plan de rearmado: `analisis/08-plan-de-rearmado.md` |

## B1 — Consumo en deep sleep (`bench_sleep`)

Firmware: escanea I²C (tiene que listar `0x68 DS3231`; `0x57` es la EEPROM del módulo),
apaga el radio y se duerme para siempre a los 5 s. Solo RST lo despierta.

**Condición de validez: el sueño se mide alimentado solo por las pilas y con el cable USB
desconectado.** Con el USB puesto, el conversor USB-serie (CH340) queda alimentado desde el
USB y la placa también toma energía de ahí: la lectura no representa al pastillero y la
fila no vale. Sin USB no hay consola; lo que hay que ver del firmware se ve en el paso 1.

Protocolo:

1. Flashear `bench_sleep` con el USB. En el monitor, confirmar el scan I²C. Cerrar el monitor.
2. **Desconectar el cable USB de la placa.** Multímetro en serie con el positivo de las pilas,
   rango mA. Recién ahí conectar las pilas.
3. Esperar 10 s (los 5 s de espera + estabilización). Leer. Esperar 1 minuto más y volver a leer.
4. Repetir con cada variante de lo conectado. **Mismo firmware.**

| Fecha | Placa (v3/Pro, USB, regulador) | Variante | Solo pilas, USB desconectado (sí/no) | Pilas (V) | mA a los 10 s | mA a los 60 s | Observaciones |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | (a) D1 Mini solo | | | | | |
| | | (b) + DS3231 (sin R de carga, sin LED) | | | | | |
| | | (c) + DS3231 + PCF8574 (LEDs apagados) | | | | | |
| | | (d) como (c), con el diodo D0→RST puesto | | | | | |

Decisión (spec §4): **< 0,30 mA → avanzar**; 0,30–0,50 mA → buscar qué consume (LED del
módulo, resistencia de carga, PCF8574 con pull-ups) antes de seguir; **> 0,50 mA → no
avanzar**. Si (a) ya da > 1 mA, la placa es un clon: cambiarla.

## B2 — Despertar por temporizador (`bench_wake_timer`)

Cableado bajo prueba: diodo 1N4148 entre RST y D0 (**ánodo en RST, cátodo en D0**).

Firmware: duerme 30 s, despierta, suma 1 al contador en memoria RTC, hace un beep corto e
imprime `despertar #n`. Con el botón apretado al arrancar reinicia el contador.

Protocolo:

1. Flashear con el diodo **desconectado** (con D0 a RST el USB a veces no entra en modo
   flash; si pasa, desconectar D0, flashear, reconectar).
2. Conectar el diodo. Abrir el monitor (acá el USB no molesta: se cuentan despertares, no mA).
3. Apretar RST con el botón apretado para arrancar en `#1`. Soltar. Cronómetro en marcha.
4. Dejar correr 20 ciclos (~10 min). Anotar cuántos `despertar #n` aparecieron y el tiempo
   total entre el `#1` y el `#21`.

| Fecha | Despertares en 20 ciclos | Tiempo entre #1 y #21 (s) | Desvío por ciclo (s) | Trabas en reset | Observaciones |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

Pasa con 20 de 20 y desvío < 2 s por ciclo. Si el chip no despierta nunca: diodo al revés o
D0 sin cablear. Si despierta a destiempo: ruido en RST, revisar el pull-up de 10 k.

## B3 — Despertar por la alarma del DS3231 (`bench_wake_rtc`)

Cableado bajo prueba: INT/SQW del DS3231 → capacitor **100 nF** → RST; INT también a D5
(lectura). Opcional: Schottky de RST a 3V3 (ánodo en RST) para recortar el pico positivo.
Diodo D0→RST **desconectado** en esta prueba (aísla la fuente de despertar).

Firmware: programa la Alarma 1 para el segundo 0 de cada minuto, limpia la bandera y se
duerme hasta RST. Al despertar lee A1F **antes** de tocar nada e imprime
`A1F=ACTIVA (despertar por RTC)`; recién después limpia la bandera y muestra que D5 volvió
a alto. En el primer arranque pone la hora del DS3231 desde la de compilación. Guarda en la
memoria RTC la hora de la próxima alarma y, en cada arranque, imprime el veredicto del
despertar anterior (`OK` o `FALLO`) y el acumulado `OK n / FALLOS m`.

**Criterio de fallo: se declara fallo de despertar si el chip no arranca solo dentro de los
10 s posteriores a la hora de la alarma** (el segundo 0 de cada minuto). Es el síntoma de
quedar trabado en reset. Antes de dormirse, el firmware imprime hasta qué hora hay que
esperar (`si a las hh:mm:10 no apareció el despertar…`).

Protocolo:

1. Flashear, abrir el monitor, apretar RST con el botón apretado (arranca `#1` con los
   contadores en cero, pone hora, programa).
2. Dejar correr 20 minutos. Cada minuto tiene que aparecer un `despertar #n` con
   `A1F=ACTIVA` y el veredicto `OK (arrancó N s después)`.
3. Si a los 10 s del segundo 0 no apareció la línea nueva, el chip quedó trabado: apretar RST
   a mano. Ese arranque sale como `FALLO` en el acumulado (el firmware ve que llegó tarde) y
   la prueba sigue sola desde ahí.
4. Al final, copiar el último `acumulado` a la tabla. Verificar que se puede volver a
   flashear por USB con el capacitor puesto.

| Fecha | Capacitor (nF) | Schottky | OK (arrancó solo en ≤ 10 s, de 20) | FALLOS (> 10 s o trabado) | Despertares sin A1F | D5 vuelve a alto tras limpiar | Reflashea por USB | Observaciones |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | 100 | no | | | | | | |
| | 100 | sí | | | | | | |
| | 220 | | | | | | | |

Pasa con 20 OK y 0 FALLOS, reflasheando. Si no despierta: pulso muy corto (probar 220 nF).
Si queda trabado: INT está directo a RST sin capacitor.

## B4 — Despertar por el botón (`bench_wake_button`)

Cableado bajo prueba: botón entre el nodo del RC y masa: 1 kΩ en serie desde RST al botón,
1 µF entre RST y masa (spec §3, "botón vía RC"). El mismo botón también a D6 (INPUT_PULLUP,
activo en bajo). Diodo D0→RST y capacitor INT→RST desconectados.

Firmware: al despertar lee D6: en bajo = despertar por botón. Mide cuánto queda apretado:
≥ 5 s = doble beep (pulsación larga), menos = un beep corto. Imprime la duración.

Protocolo:

1. Flashear, abrir el monitor, apretar RST para arrancar.
2. 20 pulsaciones cortas (< 1 s), esperando a que el chip se duerma entre una y otra
   (mensaje `a dormir`). Contar cuántas veces dice `D6 al arrancar: BAJO -> boton`.
3. 5 pulsaciones largas (mantener > 5 s): tiene que sonar el doble beep a los 5 s mientras
   se mantiene apretado, sin que el chip se reinicie.
4. Probar una pulsación "de adulto mayor": lenta, con el dedo apoyado 1–2 s.

| Fecha | RC (kΩ / µF) | Despertares detectados como botón (de 20) | Despertares con D6 alto | Pulsaciones largas OK (de 5) | Reinicios mientras se mantiene apretado | Observaciones |
| --- | --- | --- | --- | --- | --- | --- |
| | 1 / 1 | | | | | |

Pasa con 20 de 20 y 5 de 5. Si D6 aparece en alto: el botón se soltó antes de que el chip
lea el pin (~100 ms); si pasa seguido, subir el capacitor del RC a 2,2 µF. Si se reinicia
mientras se mantiene apretado: la constante RC es muy larga o el botón está directo a RST.

## B5 — Buzzer y consumo sonando (`bench_buzzer`)

Cableado: D7 → 1 kΩ → base del NPN, emisor a masa, buzzer entre el positivo de pilas y el
colector. Comandos por consola: `on`, `off`, `pattern [on_s] [off_s]`, `stop`.

El buzzer se alimenta del rail de pilas (spec §3), así que su corriente se mide **en serie
con el cable del buzzer** (positivo de pilas → multímetro → buzzer), con el USB conectado
para mandar comandos. La corriente del ESP despierto se mide aparte, sin USB: si en 10 s no
llega ningún comando, el firmware arranca solo el patrón 60/60.

Protocolo:

1. Flashear, monitor abierto: `on` → tiene que sonar; `off` → callar.
2. Multímetro en serie con el buzzer. `on`: anotar mA del buzzer. `off`: tiene que dar 0.
3. Cerrar el monitor, desconectar el USB, multímetro en serie con el positivo de pilas,
   alimentar por pilas. A los 10 s arranca el patrón: anotar mA en la fase sonando y en la
   fase de silencio (ESP despierto con radio apagado, en los dos casos).
4. Nivel sonoro: a 1 m y desde otra habitación con la puerta cerrada (sí/no).

| Fecha | Buzzer (modelo) | mA del buzzer (en serie con él) | mA total sonando | mA total en silencio (ESP despierto, radio off) | Se escucha desde otra habitación | Observaciones |
| --- | --- | --- | --- | --- | --- | --- |
| | | | | | | |

Referencia spec §4: ~40 mA promedio sonando. Sin criterio de corte: es dato para el
presupuesto de batería (F4).

## B6 — ADC y calibración de batería (`bench_adc`)

Cableado: positivo de pilas → 220 kΩ → A0 → 100 kΩ → masa. Cada 2 s imprime el promedio de
8 lecturas y los mV con las constantes de `config.h`.

Protocolo:

1. Flashear, monitor abierto, alimentar por pilas (el USB puede quedar: A0 mide las pilas).
2. Medir con el multímetro la tensión real de las pilas. Escribir `cal <mv>` (ej. `cal 4512`).
   Anotar `raw` y el `MV_PER_COUNT` que calcula.
3. Repetir con pilas más gastadas o con una fuente variable a ~3,6 V (segundo punto).
4. Con dos puntos: `MV_PER_COUNT = (V2 − V1) / (raw2 − raw1)`, `OFFSET_MV = V1 − raw1 × MV_PER_COUNT`.
   Pasar los dos a `config.h` y verificar que la lectura queda dentro de ±50 mV.

| Fecha | Punto | Multímetro (mV) | raw (promedio de 8) | MV_PER_COUNT calculado | Observaciones |
| --- | --- | --- | --- | --- | --- |
| | 1 (pilas nuevas) | | | | |
| | 2 (~3,6 V) | | | | |
| | Verificación tras config.h | | | error (mV): | |

## Resultado de F0

Se completa al cerrar la etapa y se copia al ADR de valores medidos:

| Criterio (spec §13) | Valor medido | Pasa |
| --- | --- | --- |
| Deep sleep con DS3231 < 0,30 mA | | |
| Temporizador 20/20 | | |
| Alarma del DS3231 20/20, sin trabas | | |
| Botón 20/20 | | |
| Reflashea por USB con todo conectado | | |
