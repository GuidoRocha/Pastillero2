# 02 · Hardware: componentes, conexiones y cómo soldarlo

Estado real al **28/10/2026**. Este documento describe **el pastillero que está armado hoy** (código **PB-TKW37M**), no los planes viejos. Si algo de acá choca con un documento más viejo, vale este (y `10-CONTEXTO-TECNICO-PARA-CLAUDE.md`).

> **Ojo con los documentos viejos.** El plano en PDF (`Pastiya — plano de armado y especificación técnica (1) (1) (1).pdf`, del 22/09), la carpeta `pastiya-migracion\1-contexto`, `pastiya-migracion\2-proyecto\analisis` y `PastilleroFirmware\docs\spec.md` describen armados que **ya no son los de hoy**: CONFIRMAR en D5 o en D3, LED de ánodo común a 3V3, buzzer en D0, divisor de 27k, reloj DS3231, deep sleep. Sirven de fondo (sobre todo el PDF, para la lista de compras y la técnica), pero el mapa de pines que vale es el de la sección 3 de este documento.

Lo que no está medido o documentado figura como **(a verificar)**. Lo que es razonamiento y no medición figura como **(inferencia)**.

---

## Índice

1. [Lista de componentes](#1--lista-de-componentes)
2. [Cómo funciona cada bloque](#2--cómo-funciona-cada-bloque)
3. [Tabla de pines y diagrama de conexiones](#3--tabla-de-pines-y-diagrama-de-conexiones)
4. [Guía de soldadura paso a paso (para principiantes)](#4--guía-de-soldadura-paso-a-paso-para-principiantes)
5. [Límites conocidos del hardware y sus arreglos](#5--límites-conocidos-del-hardware-y-sus-arreglos)
6. [Fotos y fuentes](#6--fotos-y-fuentes)

---

## 1 · Lista de componentes

Todo se consigue en cualquier casa de electrónica. El PDF recomienda, en CABA, la zona de Paraná y Perón (microcentro).

### 1.1 Lo que lleva el pastillero

| # | Componente | Cant. | Modelo / cómo pedirlo | Para qué sirve |
|---|---|---|---|---|
| 1 | Placa con ESP8266 | 1 | "Wemos D1 Mini" (la chica, con micro USB). La que está armada es un **clon** con chip USB **CH340**; en la serigrafía dice "D1 mini 4MB" | Es el cerebro: corre el firmware, tiene Wi-Fi y habla por USB con la PC. **No** confundir con un NodeMCU, que es más grande y tiene otro mapa de pines |
| 2 | Pantalla | 1 | "LCD 16x2 con módulo I2C" (display 1602 con el adaptador de 4 patas atrás, chip **PCF8574**) | Muestra la hora, la próxima toma, el nombre de la pastilla, las pilas y el menú. Dirección I2C medida: **0x27** |
| 3 | Buzzer | 1 | "Buzzer activo de 5 V" (suena solo con que le llegue tensión) | La alarma sonora. **El pasivo no sirve** |
| 4 | Pulsadores | 3 | "Pulsadores de 6 por 6" (tact switch de 4 patas) | CONFIRMAR, DÍA y HORA |
| 5 | LED RGB | 1 | LED RGB de 5 mm, 4 patas. **El armado tiene uno de cátodo común** (el plano pedía de ánodo común) | Luz de aviso: azul titila mientras suena, verde parpadea al confirmar. **El rojo de este LED está muerto** |
| 6 | Transistor NPN | 1 | **2N2222A**, cápsula TO-92 (la de plástico negro con una cara plana) | Corta la masa del LCD para apagarlo del todo mientras el pastillero duerme |
| 7 | Resistencias de 220 Ω (1/4 W) | 2 | Rojo, rojo, marrón | Una en serie con el verde y otra con el azul del LED. (El plano pedía 3: la tercera era para el rojo, que no se usa) |
| 8 | Resistencia de 100 kΩ (1/4 W) | 1 | Marrón, negro, amarillo | Parte de arriba del divisor que mide las pilas |
| 9 | Resistencias de 47 kΩ (1/4 W) | 2 | Amarillo, violeta, naranja | Una es la parte de abajo del divisor de pilas; la otra une D0 con RST (ver 2.8) |
| 10 | Resistencia de base del transistor | 1 | **Valor (a verificar)**: no quedó anotado en ningún documento | Limita la corriente que sale de D8 hacia la base del 2N2222A |
| 11 | Portapilas | 1 | "Portapila para 3 pilas AA con cable", **con llave de encendido** | Alimentación a pilas. Que sea de **3** pilas, no de 4 (6 V es mucho para la placa) |
| 12 | Pilas | 3 | AA **alcalinas** | Las de zinc-carbón duran muy poco |
| 13 | Plaqueta perforada | 1 | "Plaqueta perforada" o pertinax perforado. La del armado es de **5 × 7 cm** (dice "PY-5CM*7CM") | Base donde se sueldan la placa y las masas |
| 14 | Cable fino | — | "Cable unipolar fino para plaqueta". Un pedazo de cable de red sirve: trae 8 hilos finitos de colores | Todas las conexiones |
| 15 | Termocontraíble | — | Funda termocontraíble de 2 y 3 mm | Aislar empalmes y patas sueltas |
| 16 | Tira de pines hembra (opcional) | 1 | Paso 2,54 mm, 8 pines por lado | El plano la pedía como zócalo. **En el armado real la D1 Mini está soldada directo**, del lado de abajo de la plaqueta |
| 17 | Cable micro USB | 1 | De **datos** (no solo de carga) | Cargar el firmware, la consola y alimentar mientras se prueba |

**Precios:** los documentos no tienen precios por pieza. La única referencia es una estimación de la investigación de septiembre (en `PastilleroFirmware\docs\spec.md`, para una lista de compras **distinta y con repuestos**: dos placas, reloj DS3231, etc.): "el conjunto ronda **ARS 20.000–30.000** sin el multímetro". Tomala solo como orden de magnitud **(a verificar)**.

### 1.2 Herramientas (no van al costo por unidad)

| Herramienta | Para qué |
|---|---|
| Soldador de ~40 W **con soporte** | Soldar. Siempre apoyado en el soporte |
| Esponja húmeda o virulana de bronce | Limpiar la punta |
| Estaño (para electrónica, con alma de resina) | La soldadura |
| Flux (pasta o lápiz) | Ayuda a que el estaño "moje"; imprescindible para desoldar |
| Malla desoldante o chupador | Sacar estaño de más |
| Pinza de punta | Sostener cables, tirar de un cable mientras se desuelda |
| Alicate de corte y pelacables | Cortar patas y pelar cables |
| Encendedor o pistola de calor | Encoger el termocontraíble |
| Lupa, o el celular con zoom y linterna | Revisar que no quede estaño entre agujeros |
| Anteojos | Al cortar patas: el pedacito sale volando |
| Multímetro (recomendado) | Continuidad y calibrar las pilas. **El dueño no tiene**: todo este documento se puede seguir sin multímetro, verificando por la consola del firmware |

---

## 2 · Cómo funciona cada bloque

### Vista general

```
   3 pilas AA ──llave──► 5V ─┬─► regulador de la D1 Mini ──► 3V3 ──► ESP8266
   (4,5 V nuevas)            │
   USB (5 V) ────────────────┤   (USB y pilas llegan al MISMO pin 5V:
                             │    nunca los dos a la vez, ver 2.9)
                             ├─► VCC del LCD (a verificar, ver 2.2)
                             └─► divisor 100k/47k ──► A0 (mide las pilas)

   ESP8266 ── I2C (D1/D2) ──► LCD 16x2 (PCF8574, 0x27)
           ── D8 ──► 2N2222A ──► masa del LCD (prende/apaga la pantalla)
           ── D5 ──► buzzer activo
           ── D3 ──► LED verde      D4 ──► LED azul
           ◄── D6 DÍA, D7 HORA (botones a masa)
   RST ◄── botón CONFIRMAR (a masa)  y  D0 ──47k── RST
```

### 2.1 La placa: ESP8266 (Wemos D1 Mini clon)

- Es un microcontrolador con Wi-Fi. Corre el firmware de `pastiya-migracion\2-proyecto\PastilleroFirmware` (PlatformIO, placa `d1_mini`).
- Tiene un regulador que baja de 5 V a 3,3 V. **Todos sus pines trabajan a 3,3 V.**
- Se conecta por USB con un chip **CH340**: en Windows aparece como `USB-SERIAL CH340 (COMx)`. La consola va a **115200 baudios** (`Consola-Pastillero.cmd`).
- **Es un clon**, y eso tiene dos consecuencias medidas:
  - **La radio venía mal calibrada.** Con la red propia del pastillero ("PastiYa") el celular o la PC se conectaban 1 de cada 8 veces. Se arregló por firmware (ver 5.1): ahora 8 de 8 con la PC.
  - Un clon puede gastar más dormido que un LOLIN original (la spec vieja hablaba de 9–13 mA en deep sleep). En esta placa el consumo dormido **no está medido**.
- **No tiene reloj con pila.** La hora se saca de internet (NTP) al conectarse y cada 6 horas; entre medio la cuenta el reloj interno del chip (deriva medida ±0,15 %, unos 2–3 min por día). Si se cortan las pilas, se pierde la hora hasta el próximo NTP o un ajuste a mano.
- **Sueño:** usa *light sleep* (sueño liviano) en tramos de hasta 60 s. El *deep sleep* se probó soldando y **se descartó**: el despertador colgaba esta placa (3 variantes probadas).

### 2.2 La pantalla: LCD 16x2 + backpack I2C (PCF8574)

- El LCD de 16 columnas × 2 filas lleva atrás un "backpack" con el chip PCF8574, que lo convierte a **I2C**: solo 4 cables (VCC, GND, SDA, SCL).
- **SDA → D2** y **SCL → D1**. Dirección medida: **0x27** (algunos módulos vienen en 0x3F; si fuera así hay que cambiarlo en el firmware).
- El potenciómetro azul del backpack ajusta el **contraste**: si se ve la luz pero no las letras (o se ven cuadraditos), girarlo despacio.
- Solo muestra **ASCII** (sin tildes ni ñ), 16 caracteres por fila.
- El firmware maneja el LCD con código propio (`src/hal/lcd.cpp`, sin la librería LiquidCrystal_I2C): prende en unos 125 ms y sin pantallazos. Al arrancar destraba el bus I2C si quedó colgado (pasó en la placa).
- **VCC del LCD:** según el plano va al pin **5V** de la D1 Mini. En el armado real **(a verificar)** de dónde sale (importa por los pull-ups, ver 5.5).
- El backpack tiene un **LED rojo de encendido** que no se puede apagar por software: por eso la pantalla se apaga entera con el transistor (2.3).

### 2.3 El transistor 2N2222A en D8: apaga la pantalla

- Un transistor NPN funciona como una **llave electrónica**: cuando entra un poquito de corriente por la **base (B)**, conecta el **colector (C)** con el **emisor (E)**.
- Acá se usa del **lado de masa** del LCD ("low side"): el cable de **GND del LCD se corta** y se pone el transistor en el medio.
  - **E (emisor)** → riel de masa.
  - **C (colector)** → pin GND del módulo LCD.
  - **B (base)** → **resistencia** → **D8** (GPIO15). Valor de la resistencia: **(a verificar)**.
- **D8 en ALTO = LCD alimentado**; D8 en BAJO = LCD apagado del todo (también su luz y su LED rojo).
- D8 (GPIO15) es un **pin de arranque** que tiene que estar en BAJO al encender. La D1 Mini ya trae una resistencia de 10 kΩ a masa en ese pin, así que al arrancar el transistor está cortado y el LCD apagado: es justo lo que se necesita.
- Cada vez que el LCD se vuelve a alimentar, el firmware espera 60 ms y lo reinicializa.
- Si el LCD no responde con el transistor prendido, la consola dice `[lcd] no responde con el transistor prendido: revisar el 2N2222A (D8) y el GND del LCD` (pasó el 28/10: estaba mal conectado al transistor y el dueño lo corrigió).

```
           Módulo LCD
         ┌────────────┐
         │ GND VCC SDA SCL
         └─┬───┬───┬───┬┘
           │   │   │   └──── D1
           │   │   └──────── D2
           │   └──────────── 5V (a verificar)
           │
           │ C (colector)
   D8 ──[ R base ]── B   2N2222A
           │ E (emisor)
           │
   ════════╧═══════ riel de masa
```

### 2.4 El buzzer activo en D5 (directo al pin)

- Un buzzer **activo** trae su propio oscilador: con tensión suena, sin tensión se calla. El firmware lo maneja con ALTO/BAJO (sin PWM).
- **Buzzer + → D5** (GPIO14). **Buzzer − → riel de masa**. La pata larga es el +.
- Va **directo al pin, sin transistor**. Por eso:
  - suena **más bajo** de lo que podría (es de 5 V y le llegan 3,3 V; un pin del ESP8266 entrega poca corriente, ~12 mA cómodos);
  - el firmware **nunca** lo deja prendido seguido: suena en ráfagas de **3 bips de 120 ms**, 120 ms entre bips y 600 ms de pausa (patrón aprobado por el dueño);
  - hay un **corte de seguridad de 1 s** en tres capas (en el loop, en una interrupción del timer1 y si el firmware se cuelga).
- Al encender, el firmware pone D5 en BAJO lo antes posible (`preinit()`), y dormido lo deja como salida en BAJO para que no zumbe.
- Se escucha un **pitido corto al prender** la placa: no tiene arreglo por firmware (aceptado).

### 2.5 El LED RGB de cátodo común (rojo muerto) en D3 y D4

- Un LED RGB son 3 LEDs en una cápsula. "**Cátodo común**" quiere decir que la pata común (la **más larga**) es el **negativo** y va a **masa**; cada color prende cuando su pin está en **ALTO**.
- Conexión real:
  - pata larga (común) → **riel de masa**;
  - verde → **220 Ω** → **D3** (GPIO0);
  - azul → **220 Ω** → **D4** (GPIO2);
  - **rojo: muerto** (no prendió ni con pilas directo). Su pata quedó **suelta y aislada** con termocontraíble.
- D3 y D4 son **pines de arranque** que tienen que leer ALTO al encender. Con este LED se probó: **20 de 20 arranques por reset y 5 enchufadas OK**. El firmware los suelta (los pasa a entrada) antes de cualquier reinicio.
- Detalles que se ven a simple vista:
  - **Verde apagado = salida en BAJO**: queda apagado del todo. (Antes, como entrada, la resistencia interna de la placa lo hacía brillar y parecía prendido.)
  - **Azul apagado = entrada**: queda un **brillo tenue** (aceptado). Si se pusiera en BAJO se prendería el LED azul propio de la D1 Mini, que está en el mismo pin.
- Uso: **azul titila** cada 400 ms mientras suena una toma; **3 parpadeos verdes** al confirmar.

```
                 ┌── verde ──[220 Ω]── D3
   LED RGB  ─────┼── azul  ──[220 Ω]── D4
 (cátodo común)  ├── rojo  ── (suelta y aislada: muerto)
                 └── común (pata larga) ── riel de masa
```

### 2.6 Los botones DÍA (D6) y HORA (D7)

- Pulsadores a **masa**, sin resistencias: el firmware usa el **pull-up interno** (el pin lee ALTO suelto y BAJO apretado).
- **DÍA → D6** (GPIO12) y masa. **HORA → D7** (GPIO13) y masa. **HORA es el botón del medio.**
- **Despiertan la placa** del sueño liviano: apretar DÍA u HORA prende la pantalla de reposo 20 s.
- DÍA + HORA juntos 3 s = entrar al menú de configuración (detalles en el documento del firmware/uso).
- **Nunca** deben configurarse como salida en un firmware: con el botón apretado sería un corto. Por eso los firmwares `bench_*` viejos (que usan D7 como salida) **no se cargan**.
- Ojo con los tact switch de 4 patas: **están unidas de a pares**. Hay que usar dos patas de **lados opuestos** (en diagonal es lo más seguro).

### 2.7 El botón CONFIRMAR va a RST

- **CONFIRMAR → RST y masa.** No es un pin común: **apretarlo reinicia el chip**. Es lo mismo que el botón RESET de la propia D1 Mini.
- El firmware guarda en la memoria RTC (que sobrevive al reset) qué estaba haciendo, y al arrancar decide qué significaba el apretón:
  - con una toma **sonando** → **confirma** la toma;
  - en el **menú** → **guarda y sale**;
  - en **reposo** o durmiendo → despierta, sincroniza la hora y avisa al servidor (sirve como confirmación física al vincular el pastillero).
- Ventaja: despierta la placa siempre, duerma como duerma.

### 2.8 La resistencia de 47 kΩ entre D0 y RST

- **Por qué está:** para el deep sleep, D0 (GPIO16) tenía que ir a RST para despertar la placa. Con **cable directo** el despertar colgaba la placa y además **dejó de andar la carga normal de firmware por USB**.
- El dueño soldó una resistencia de **47 kΩ** entre D0 y RST (foto `WhatsApp Image 2026-10-28 at 1.32.35 PM.jpeg`). Con ella:
  - D0 **ya no despierta** al chip (es demasiado grande para eso), y el deep sleep quedó descartado;
  - la **carga normal por USB volvió a andar**;
  - si algo pusiera D0 en ALTO, apretar CONFIRMAR ya no lo pondría en corto contra masa **(inferencia)**.
- **El firmware nunca toca D0** (no hay ni constante para ese pin).
- En una unidad nueva **no hace falta** (el firmware no usa GPIO16) **(inferencia)**. Si se pone, que sea la resistencia y no un cable.

### 2.9 Divisor de pilas 100k/47k en A0

- A0 es la entrada **analógica**: mide tensión. La D1 Mini ya trae un divisor interno (220k/100k) para que A0 aguante hasta ~3,2 V.
- Para medir las pilas (hasta ~5 V) se agrega uno externo:

```
   + (riel de 5 V / pilas) ──[100 kΩ]──┬── A0
                                       │
                                    [47 kΩ]
                                       │
                                  riel de masa
```

- Las dos juntas dan **~10,75 mV por cuenta** (cálculo, **sin calibrar**: no hay multímetro). Con USB, A0 lee ~466–469 cuentas ≈ 5,0 V.
- De dónde sale el "+" del divisor: el plano dice "positivo del portapilas". Como con USB enchufado A0 lee ~5 V, el divisor está **después de la llave, en el riel de 5 V** **(inferencia)**.
- El firmware promedia 8 lecturas y muestra un **porcentaje** según una tabla de pilas alcalinas (1,55 V por pila = 100 %, 1,10 V = 0 %). Con más de 4,9 V muestra **"Enchufado"**. Con 20 % o menos, **"PILAS BAJAS"**.
- El porcentaje es **aproximado**: la duración real de las pilas **no está medida**. Se puede calibrar con el comando de consola `cal <mV reales>` si algún día hay multímetro.

### 2.10 Pilas, llave y USB

- 3 pilas AA alcalinas = **4,5 V** nuevas, unos **2.000 mAh**. El **rojo** del portapilas va (por la llave) al pin **5V**; el **negro** al **riel de masa**; del riel sale **un solo cable** al pin **G** (GND) de la D1 Mini.
- **Regla de oro:** en la D1 Mini el pin 5V está unido al USB. Si están enchufados el USB **y** las pilas con la llave prendida, la tensión del USB entra en las pilas alcalinas (no son recargables). Por eso:
  - **con el USB enchufado, la llave del portapilas siempre APAGADA**;
  - para usarlo a pilas, desenchufá el USB y prendé la llave.
- **Duración de las pilas:** no medida. Estimación sin medir del 28/10 con sueño liviano + LCD apagado: del orden de **2 meses** **(inferencia)**.

---

## 3 · Tabla de pines y diagrama de conexiones

### 3.1 Tabla completa (armado real del 28/10)

| Pin D1 Mini | GPIO | Va a | Cómo lo usa el firmware | Notas |
|---|---|---|---|---|
| **RST** | — | Botón **CONFIRMAR** (a masa) + resistencia de **47 kΩ** a D0 | Reinicio; el firmware decide qué significaba | Igual que el botón RESET de la placa |
| **A0** | ADC | Punto medio del divisor **100k / 47k** | Mide las pilas (promedio de 8) | ~10,75 mV/cuenta, sin calibrar |
| **D0** | 16 | Resistencia de 47 kΩ a RST | **No lo toca** | Restos del intento de deep sleep |
| **D5** | 14 | **Buzzer +** | Salida; ALTO suena; BAJO desde el arranque | Directo, sin transistor |
| **D6** | 12 | Botón **DÍA** (a masa) | Entrada con pull-up; despierta | |
| **D7** | 13 | Botón **HORA** (a masa) — **el del medio** | Entrada con pull-up; despierta | Nunca como salida |
| **D8** | 15 | **Base del 2N2222A** por resistencia | ALTO = LCD alimentado | Pin de arranque (BAJO); 10k a masa en la placa |
| **3V3** | — | Nada **(a verificar)** | — | En el plano iba el ánodo del LED; hoy el LED es de cátodo común y va a masa |
| **TX** | 1 | Libre | Consola USB | No tocar |
| **RX** | 3 | Libre | Consola USB | No tocar |
| **D1** | 5 | **SCL** del LCD | I2C | |
| **D2** | 4 | **SDA** del LCD | I2C | |
| **D3** | 0 | LED **verde** por **220 Ω** | ALTO prende; apagado = salida BAJO | Pin de arranque (ALTO) |
| **D4** | 2 | LED **azul** por **220 Ω** | ALTO prende; apagado = entrada | Pin de arranque (ALTO); también el LED azul de la placa |
| **G (GND)** | — | **Riel de masa** (un solo cable) | — | Todas las masas van al riel |
| **5V** | — | **+ de las pilas** (por la llave) y VCC del LCD **(a verificar)** | — | También es el 5 V del USB |

**Dirección I2C del LCD:** 0x27. **Entornos del firmware:** `d1mini` (producto) y `d1mini_test` (pruebas). **No cargar** los `bench_*` viejos.

### 3.2 Dónde está cada agujero de la D1 Mini

Leé siempre el nombre impreso al lado de cada agujero (con zoom). **No cuentes de memoria.**

| Fila | Desde la antena hasta el USB |
|---|---|
| Termina en **3V3** | RST, A0, D0, D5, D6, D7, D8, 3V3 (3V3 queda al lado del botón RESET) |
| Termina en **5V** | TX, RX, D1, D2, D3, D4, GND, 5V |

**5V y 3V3 están los dos en la punta del USB**, uno en cada fila. No los confundas.

### 3.3 Diagrama de conexiones (ASCII)

```
                         ┌──────── antena Wi-Fi ────────┐
  CONFIRMAR ─┬────────── │ RST                       TX │  (libre)
   (a masa)  │  ┌─[47k]─ │ A0 ◄── divisor            RX │  (libre)
             └──┘        │ D0                        D1 │ ──────── SCL  ┐
  BUZZER + ───────────── │ D5                        D2 │ ──────── SDA  │ LCD 16x2
  DÍA  ───────────────── │ D6                        D3 │ ─[220Ω]─ verde│ + PCF8574
  HORA (medio) ───────── │ D7                        D4 │ ─[220Ω]─ azul │ (0x27)
  B 2N2222A ─[R base]─── │ D8                       GND │ ──┐           │
  (R base: a verificar)  │ 3V3 (libre)               5V │ ──┼── + pilas (llave) y VCC LCD
                         └──────[RESET]──[USB]──────────┘   │
                                                            │
  ══════════════════════ RIEL DE MASA ══════════════════════╧════════
     ▲          ▲            ▲             ▲           ▲         ▲
     │          │            │             │           │         │
  − pilas    − buzzer    otra pata de   común del   emisor E   47k del
                         CONFIRMAR,     LED RGB     2N2222A    divisor
                         DÍA y HORA

  Transistor:  C ── GND del LCD     B ──[R base]── D8     E ── riel de masa
  Divisor:     5V/+pilas ──[100k]──┬── A0
                                   └──[47k]── riel de masa
```

### 3.4 Patas del 2N2222A

```
     Cara plana mirándote, patas hacia abajo:

            ┌─────────┐
            │  2N2222A│   (cara plana con la inscripción)
            └─┬──┬──┬─┘
              │  │  │
              E  B  C
              │  │  └── al GND del LCD
              │  └───── a la resistencia que va a D8
              └──────── al riel de masa
```

- En la mayoría de los 2N2222A en TO-92 (por ejemplo P2N2222A / PN2222A) el orden, con la cara plana hacia vos y las patas abajo, es **E-B-C** de izquierda a derecha. **Algunos fabricantes cambian el orden**: si tenés la hoja de datos del tuyo, confirmalo ahí **(a verificar para el transistor que tengas)**.
- Si quedó al revés (E y C cambiados), lo típico es que el LCD **no prenda** o prenda débil: la consola avisa con `[lcd] no responde con el transistor prendido`.

---

## 4 · Guía de soldadura paso a paso (para principiantes)

La idea: **soldar por bloques y probar cada bloque antes de seguir**. Si algo falla, sabés que fue lo último que tocaste. Cada prueba se hace por la **consola del firmware** (no hace falta multímetro).

### 4.1 Seguridad (leelo antes de prender el soldador)

1. **Una pila afuera.** Mientras soldás, sacá una pila del portapilas y dejala afuera hasta el final. Con la llave apagada, el + igual llega hasta la llave; un estañazo entre 5V y GND con las pilas puestas es un corto de varios amperes (cables calientes, aislantes quemados). Sin una pila no hay riesgo.
2. **Nunca soldar con el USB enchufado.** El USB se enchufa solo para probar, con el soldador en el soporte.
3. **Con el USB enchufado, la llave de pilas APAGADA.** Siempre (ver 2.10).
4. **El soldador siempre en su soporte.** Nunca apoyado en la mesa ni sobre espuma o cartón. La punta quema aunque no se vea roja.
5. **Lugar ventilado**, sin acercar la cara al humo. Al terminar, lavate las manos.
6. **Al cortar patas:** anteojos, y tapá la punta con un dedo. Juntá cada pedacito de pata o hilito: suelto arriba de la placa hace un corto.
7. **No calientes un agujero de la D1 Mini más de 4 segundos seguidos.** Si el estaño no se derrite, dejá enfriar, limpiá la punta y agregá estaño nuevo o flux. No aprietes más fuerte.
8. **Si se levanta un anillo (pad) de la D1 Mini, pará** y no sigas calentando.

### 4.2 Técnica básica

**Estañar la punta y los cables:**
1. Calentá el soldador unos minutos. Limpiá la punta en la esponja húmeda o la virulana.
2. Poné un poquito de estaño en la punta: tiene que quedar brillante ("estañada"). Repetilo cada tanto.
3. En los cables de varios hilos: **pelá ~3 mm, retorcé los hilos y estañá la punta** antes de soldarla. No puede quedar ningún hilo afuera.

**Hacer una soldadura (2–3 segundos):**
1. Meté el cable o la pata en el agujero.
2. Apoyá la punta del soldador tocando **a la vez** el anillo de cobre y el cable.
3. Contá 1 segundo y acercá el estaño **al punto de unión** (no a la punta del soldador). Que se derrita y corra.
4. Retirá primero el estaño y después el soldador. **Total: 2–3 segundos.**
5. **No muevas el cable** hasta que el estaño se ponga opaco/sólido (unos segundos).

**Cómo reconocer una buena soldadura (sin multímetro):**

| Bien | Mal ("soldadura fría") |
|---|---|
| El estaño moja el anillo **y** el cable a la vez | Una bolita que no se pega al anillo |
| Forma de **cono liso** que sube por el cable (como un volcancito) | Estaño granulado, arrugado o con grietas |
| El cable no se mueve con un tirón suave | El cable se mueve adentro del estaño |
| Nada de estaño entre agujeros vecinos | Un puentecito de estaño que toca otro agujero |

- Si está mal: recalentá 2–3 s con un poco de estaño nuevo (o flux).
- Con estaño **sin plomo** es normal que quede **opaco**: fijate en la forma y hacé el tirón.
- **Prueba del tirón:** con la pinza, tirá suave del cable. No se tiene que mover.
- **Después de cada soldadura, sacá una foto con zoom** del punto y de sus dos vecinos: no puede haber estaño ni hilitos entre agujeros.

**Trabajar en la plaqueta perforada:**
- Cada agujero es una isla de cobre aislada (salvo que la plaqueta tenga tiras). Para unir dos puntos: un cable, o doblar una pata y soldarla al agujero vecino.
- Elegí **una fila entera como riel de masa** y uní sus agujeros con un alambre pelado o un puente de estaño. **Todas las masas van al riel**, y del riel sale **un solo** cable al pin G de la D1 Mini (nunca varios cables al mismo pin del ESP).
- Aislá con termocontraíble todo empalme y toda pata que pueda tocar a otra.

### 4.3 Orden de armado, con la prueba de cada paso

Antes de empezar: tené a mano `Cargar-Firmware.cmd` y `Consola-Pastillero.cmd` (en `C:\Pastillero`). La consola abre el puerto sin resetear la placa.

> **Si la consola no contesta:** el pastillero duerme y dormido no escucha. Apretá DÍA u HORA (o RESET/CONFIRMAR) y escribí enseguida. Cada comando lo mantiene despierto 60 s; `nosleep on` lo deja despierto hasta que pongas `nosleep off`.

| Paso | Qué se suelda | Prueba por consola (USB enchufado, llave apagada) | Qué tiene que dar |
|---|---|---|---|
| **0** | Nada. **Cargar el firmware en la D1 Mini pelada** con `Cargar-Firmware.cmd` (si la placa no tiene todavía nuestro firmware, el script prueba con el auto-reset normal del USB) | Abrir `Consola-Pastillero.cmd`, escribir `help` | Responde la lista de comandos. Prende el LED de la placa al enchufar |
| **1** | Montar la D1 Mini en la plaqueta (directo o con la tira de pines hembra). Hacer el **riel de masa** y unirlo al pin **G** con un solo cable | `help` otra vez | Sigue respondiendo igual que antes (si dejó de responder, hay un corto: desenchufá y revisá) |
| **2** | **Pantalla + transistor:** SDA→D2, SCL→D1, VCC→5V, GND del LCD → **colector** del 2N2222A; **emisor** → riel; **base** → resistencia → **D8** (ver 3.4) | Apretar RESET de la placa y mirar el arranque | `[lcd] prendida en N ms (0x27)` y la pantalla muestra texto. Si no se leen las letras, girar el **potenciómetro azul**. Si dice `no responde con el transistor prendido`, revisar el transistor (orden E-B-C) y el GND del LCD |
| **3** | **Botones DÍA y HORA:** una pata a D6 / D7, la otra (lado opuesto) al riel. HORA queda en el medio | Esperar a que la pantalla se apague (duerme) y apretar DÍA, después HORA | Cada uno **prende la pantalla de reposo** 20 s. DÍA+HORA 3 s entra al menú |
| **4** | **Botón CONFIRMAR:** una pata a **RST**, la otra al riel | Apretarlo | La placa se reinicia: en la consola aparece un arranque nuevo con líneas `[wake] ...`; la pantalla vuelve |
| **5** | **LED RGB:** pata larga (común) al **riel de masa**; verde →220 Ω→ **D3**; azul →220 Ω→ **D4**. Una pata de color que no uses: cortala corta y aislala | `ring` (prueba de alarma) y después apretar CONFIRMAR | Mientras suena, el **azul titila**; al confirmar, **3 parpadeos verdes** y "Tomada HH:MM". Probá además 5 reinicios con RESET: tiene que arrancar siempre (D3/D4 son pines de arranque) |
| **6** | **Buzzer:** + (pata larga) → **D5**; − → riel | `ring` | Ráfagas de 3 bips. CONFIRMAR lo calla. (Un pitido corto al prender la placa es normal) |
| **7** | **Divisor de pilas:** 100 kΩ entre el + (riel de 5 V) y un nodo; nodo → **A0**; 47 kΩ entre el nodo y el riel | `batt` | Con USB: `A0` ≈ 466–469 y "USB" (≈ 5 V). Si da 0 o algo muy chico, el nodo no llega a A0 |
| **8** | **(Opcional, solo para copiar el prototipo)** 47 kΩ entre **D0** y **RST** | `help` y una carga de firmware de prueba | Sigue respondiendo y cargando. **Nunca** un cable directo |
| **9** | **Portapilas:** rojo → llave → **5V**; negro → riel. **Recién ahora poné la pila que faltaba** | Desenchufar el USB, prender la llave | La placa arranca a pilas y la pantalla muestra "Pilas NN%" en la rotación del reposo. Para volver a enchufar el USB: **primero apagar la llave** |
| **10** | **Alivio de tensión y montaje:** termocontraíble y una gota de pegamento cerca de la placa; holgura en los cables del portapilas. Pantalla y CONFIRMAR al frente, DÍA y HORA ocultos bajo la tapa, LED visible, portapilas accesible | Prueba completa: `alarm add HH:MM todos` para dentro de 2 minutos, esperar que suene, confirmar con CONFIRMAR, `history` | Suena a la hora, confirma y queda en el historial. Borrala después con `alarm list` y `alarm del <id>` |

> En la unidad real (PB-TKW37M) **no se carga ningún firmware viejo** (`bench_*`): usan D7 como salida, y D7 es un botón a masa. Solo `d1mini` (producto) o `d1mini_test` (pruebas).

---

## 5 · Límites conocidos del hardware y sus arreglos

### 5.1 Resumen

| # | Límite | Arreglo actual | Mejora de hardware posible |
|---|---|---|---|
| 5.1 | **Radio del clon mal calibrada** (la red propia andaba 1 de 8 veces) | Firmware, en `src/main.cpp`: `RF_PRE_INIT()` con `system_phy_set_powerup_option(3)` (calibración completa de radio en cada arranque, ~200 ms) y `system_phy_freq_trace_enable(true)` (seguimiento de frecuencia). Ahora 8 de 8 con la PC | Usar un **D1 Mini original LOLIN** |
| 5.2 | **Samsung S23 FE no se conecta a la red "PastiYa"** (la tablet y la PC sí) | Cargar el Wi-Fi desde el menú del pastillero (**Elegir red**, clave con los botones) o por cable con `Configurar-WiFi-Pastillero.cmd` | D1 Mini original (LOLIN) **(inferencia)** |
| 5.3 | **LED rojo muerto** | El firmware usa solo verde y azul. La pata roja está suelta y aislada | LED RGB nuevo. Si es de **ánodo común**, cambian las conexiones y el firmware. El rojo **no** puede ir a D3 con cátodo común (GPIO0 tirado a masa por el LED rojo, de menor tensión, puede impedir el arranque) **(inferencia)** |
| 5.4 | **Buzzer directo al pin: suena más bajo** | Ráfagas de 3 bips, corte de seguridad a 1 s | Un **transistor NPN** (2N2222 o BC337) con **1 kΩ** en la base y el buzzer alimentado de 5 V: suena más fuerte. Además, un **pull-down de 10–100 kΩ** de D5 a masa calla el zumbido bajito que puede aparecer mientras CONFIRMAR está apretado **(inferencia)** |
| 5.5 | **Pull-ups del LCD a 5 V** | Funciona; riesgo bajo, queda para después | El backpack tiene resistencias de ~4,7 kΩ de SDA/SCL a su VCC. Si el VCC es 5 V, esas líneas (que llegan a pines de 3,3 V) quedan un poco por encima, y con la masa del LCD cortada pueden realimentar los pines mientras duerme (~0,1–0,3 mA por línea, **inferencia**). Arreglo: alimentar el LCD desde 3V3 (si el LCD anda a 3,3 V) o cortar el VCC en vez de la masa **(a verificar)** |
| 5.6 | **Sin reloj externo**: deriva ±0,15 % (~2–3 min/día) y un corte de pilas pierde la hora | NTP al conectarse y cada 6 h; ajuste a mano desde el menú | Módulo **DS3231** con pila (estaba en la spec original) |
| 5.7 | **Deep sleep descartado** (colgaba esta placa) | Light sleep en tramos de 60 s + LCD apagado por el transistor | D1 Mini original y repetir las pruebas **(inferencia)** |
| 5.8 | **Pilas sin calibrar** (sin multímetro) | Porcentaje aproximado; "Enchufado" con cable | Medir pilas nuevas con multímetro y usar `cal <mV>`; medir cuánto duran |
| 5.9 | **Azul con brillo tenue apagado** (comparte pin con el LED de la placa) | Aceptado | Mover el azul a otro pin (casi no quedan libres) |
| 5.10 | **Cargar firmware con D0 unido a RST** | Con 47 kΩ la carga normal anda; además `Cargar-Firmware.cmd` le pide al firmware el comando `flash` (entra solo en modo carga). **No usar** los botones Upload/Monitor de la extensión PlatformIO de VS Code | Sin la unión D0–RST la carga es la normal |
| 5.11 | **Bus I2C que se trababa** después de un reinicio | El firmware lo destraba al arrancar | — |

### 5.2 Para una tanda nueva (resumen de cambios de hardware recomendados)

Si se arman más unidades, lo que más conviene cambiar, en orden **(inferencias, no probadas en esta placa)**:

1. **D1 Mini original LOLIN** (regulador de bajo consumo, radio bien calibrada).
2. **Transistor para el buzzer** (2N2222/BC337 + 1 kΩ) y pull-down en D5.
3. **LED RGB que funcione los 3 colores**, revisando qué pines quedan para el rojo.
4. **No soldar** la unión D0–RST (el firmware no la usa).
5. Dejar anotado el **valor de la resistencia de base** del transistor del LCD y de dónde sale el **VCC del LCD**.
6. Opcional: **DS3231** para no perder la hora sin Wi-Fi.

Cualquier cambio de pines o de LED **requiere cambiar el firmware** (`src/config.h` y `src/hal/board.cpp`) y dejarlo anotado en un ADR nuevo (`PastilleroFirmware\docs\decisions\`).

---

## 6 · Fotos y fuentes

| Qué | Dónde |
|---|---|
| Plano original (lista de compras, técnica y armado paso a paso; **mapa de pines viejo**) | `C:\Pastillero\Pastiya — plano de armado y especificación técnica (1) (1) (1).pdf` |
| Cuál es el cable de GND del LCD que se corta para el transistor | `C:\Pastillero\guia-transistor-foto.png` |
| Resistencia de 47 kΩ entre D0 y RST, D1 Mini en la plaqueta de 5×7 cm | `C:\Pastillero\WhatsApp Image 2026-10-28 at 1.32.35 PM.jpeg` |
| LED RGB con la pata roja suelta | `C:\Pastillero\WhatsApp Image 2026-10-27 at 11.16.48 PM.jpeg` |
| Armado general (27/10, antes del transistor y del cambio de pines) | `C:\Pastillero\WhatsApp Image 2026-10-27 at 10.32.*.jpeg` |
| Pines y constantes del firmware | `PastilleroFirmware\src\config.h` (namespace `pin`) |
| Cómo maneja cada pin | `PastilleroFirmware\src\hal\board.cpp` |
| Decisiones de hardware | `PastilleroFirmware\docs\decisions\0003` (armado viejo), `0004` (cableado con transistor), `0005` (light sleep, el que vale) |
| Técnica de soldadura y seguridad (plan viejo de rearmado; los pasos físicos ya no aplican) | `pastiya-migracion\2-proyecto\analisis\08-plan-de-rearmado.md`, secciones 0, 4 y 5 |
| Historial de problemas | `historia\PROBLEMAS.md` |

**No borrar ni mover** `pastiya-migracion\2-proyecto\respaldo-flash\`: es el respaldo original de la placa.
