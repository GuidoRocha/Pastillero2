# Copiloto en un "pendrive": ESP32 + ELM327 + luz de cambio + app del celular

Para Adriel, 08/11/2026. Es la versión en hardware del [copiloto eco](../LEEME.md): en vez de una notebook, un
ESP32 metido en una cajita que se enchufa al USB de la radio del auto (solo para tomar 5 V), lee el auto a
través de un adaptador ELM327 Bluetooth puesto en el puerto OBD-II, y te avisa con una tira de 8 LEDs
(luz de cambio progresiva) y un buzzer. Tiene cinco modos, de menos a más revoluciones: **ECO, AHORRO,
CIUDAD, SPORT y CARRERA**. Un botón cambia el modo y queda guardado. Además es un servidor Bluetooth BLE:
una app web en el celular muestra los datos, cambia el modo y **lee los avisos en voz alta**.

**Solo lectura.** El ESP32 nunca escribe en la computadora del auto, no borra fallas, no toca nada. El que
decide es el que maneja.

```
   [auto] --OBD-II--> [ELM327 Bluetooth] ~~BT clásico~~> [ESP32 en el USB de la radio] ~~BLE~~> [celular: app + voz]
                                                            |-> tira de 8 LEDs (luz de cambio)
                                                            |-> buzzer (un sonido por aviso)
                                                            |-> botón (modo / silencio)
```

## Qué hay en esta carpeta

| Archivo | Qué es |
| --- | --- |
| `copiloto_esp32/copiloto_esp32.ino` | El firmware, un solo archivo para el IDE de Arduino. Está dentro de una carpeta con el mismo nombre porque el IDE lo exige. |
| `app/index.html` | La app del celular. Un solo archivo, sin bibliotecas. Chrome en Android. |
| este `LEEME.md` | Compra, conexión, carga, uso, ajuste y seguridad. |

## Qué comprar (precios estimados, Argentina, noviembre de 2026)

Los precios son **estimados** y cambian todas las semanas: antes de comprar, mirá MercadoLibre. Pedí todo
"con envío" en una sola compra para que salga más barato.

| Qué | Para qué | Precio estimado (ARS) |
| --- | --- | --- |
| ESP32 DevKit V1 (30 o 38 pines, con chip USB CP2102 o CH340). Tiene que ser **ESP32 original**, no S2/S3/C3: esos no tienen Bluetooth clásico | el cerebro | 12.000 a 20.000 |
| Barra ("stick") de 8 LEDs WS2812B | la luz de cambio | 4.000 a 8.000 |
| Buzzer piezo **pasivo** de 5 V (el que necesita una frecuencia; el activo suena a un solo tono) | los avisos | 1.000 a 2.500 |
| Pulsador de 12 mm o botón táctil | cambiar de modo | 500 a 1.500 |
| Resistencia de 330 Ω y capacitor electrolítico de 1.000 µF x 6,3 V o más | proteger la tira | 500 a 1.500 |
| Cable USB-A a micro-USB **con datos** (para cargar el firmware; en el auto sirve cualquiera) | alimentación | 2.000 a 5.000 |
| Cajita plástica chica (o impresa en 3D) y cables dupont hembra-hembra | el "pendrive" | 2.000 a 6.000 |
| Adaptador **ELM327 Bluetooth v1.5** (pedí que tenga chip PIC18F25K80; los "v2.1" fallan en muchos autos) | leer el auto | 15.000 a 40.000 |

Total estimado: unos 22.000 a 45.000 sin el ELM327; 37.000 a 85.000 con él. Si ya probaste el ELM327 con la
app Car Scanner, ese ya sirve.

## Cómo se conecta (ESP32 DevKit)

| Pin del ESP32 | Va a |
| --- | --- |
| `VIN` (5 V del USB) | `+5V` de la tira de LEDs |
| `GND` | `GND` de la tira, `-` del buzzer, una pata del botón |
| `GPIO 13` | `DIN` de la tira, **con la resistencia de 330 Ω en serie** |
| `GPIO 25` | `+` del buzzer |
| `GPIO 27` | la otra pata del botón (el firmware usa la resistencia interna; no hace falta otra) |

El capacitor de 1.000 µF va entre `+5V` y `GND` de la tira, lo más cerca posible de ella (la pata larga al
`+5V`). El LED azul de la placa (GPIO 2) queda fijo cuando está leyendo el auto y parpadea mientras busca.

Consumo: con el brillo en 40 (de 255, como viene) la tira gasta menos de 100 mA y el ESP32 con Bluetooth unos
150 a 250 mA; cualquier USB de radio (500 mA) alcanza. Si la radio dice "USB no reconocido" no pasa nada: el
ESP32 no manda datos por USB. Si molesta, usá un cargador de encendedor. Si la tira titila o prende colores
raros, bajá `BRILLO` o poné un convertidor de nivel 74HCT125 entre el GPIO 13 y `DIN` (los WS2812 quieren
datos de 5 V y el ESP32 da 3,3 V; casi siempre anda igual).

Todo lo que se enchufa en el auto se hace **con el auto apagado**. El puerto OBD-II está debajo del volante,
a la izquierda, a la altura de las rodillas.

## Cargar el firmware desde el IDE de Arduino (Windows)

**Antes de empezar, en la PC de PastiYa:** desenchufá el pastillero o asegurate de elegir el puerto COM del
ESP32 nuevo y no el del pastillero. Al abrir un puerto, el IDE pulsa RTS, y en el pastillero eso equivale a
apretar CONFIRMAR.

1. Instalá el **IDE de Arduino 2.x** desde arduino.cc.
2. *Archivo → Preferencias → URLs adicionales de gestor de placas*: pegá
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`.
3. *Herramientas → Placa → Gestor de placas*: buscá `esp32`, instalá **"esp32 by Espressif Systems" versión
   3.3.x** (no la 4.0: ahí BluetoothSerial deja de venir por defecto). Baja unos cientos de MB.
4. *Herramientas → Administrar bibliotecas*: buscá e instalá **Adafruit NeoPixel**.
5. Abrí `copiloto_esp32/copiloto_esp32.ino`.
6. En *Herramientas*: Placa = **ESP32 Dev Module**; **Partition Scheme = "Huge APP (3MB No OTA/1MB SPIFFS)"**
   (obligatorio: el binario pesa 1,15 MB y la partición común es de 1,2 MB, no entra con margen); Upload Speed
   = 921600 (si falla, 115200); Puerto = el COM del ESP32 (si no aparece, instalá el driver CP210x o CH340).
7. Arriba del archivo está la sección **CONFIGURACIÓN**. Revisá `ELM_NOMBRE` (el nombre Bluetooth del
   adaptador), `ELM_PIN`, `COMBUSTIBLE_DIESEL` y `RPM_CORTE` (el corte de tu motor; está en el manual o es el
   inicio de la zona roja del tacómetro).
8. Botón **Subir** (la flecha). Si se queda en `Connecting.....`, mantené apretado el botón **BOOT** de la
   placa hasta que empiece a escribir.
9. *Herramientas → Monitor serie* a **115200**: vas a ver los mensajes. Escribí `ayuda` para la lista de comandos.

Al prender, la tira hace un barrido de colores (autotest), muestra el color del modo un segundo y el buzzer
hace tantos bips como el número de modo (1 = ECO ... 5 = CARRERA).

## Emparejar el ELM327

No hay que emparejar nada desde el celular: el ESP32 es el que se conecta al adaptador, con el PIN del código.

1. Primero una tarde con el celular: enchufá el ELM327 en el OBD-II, contacto puesto, y con la app gratis
   **Car Scanner** confirmá que el adaptador anda con tu auto y qué datos da (revoluciones, velocidad,
   acelerador, carga, temperatura, MAF). Anotá el **nombre Bluetooth** del adaptador (suele ser `OBDII`,
   `OBD-II`, `V-LINK` o `Vgate`) y, si querés, la **dirección** (`00:1D:A5:...`) desde los ajustes de Bluetooth.
2. Ponelos en el firmware: `ELM_NOMBRE` o `ELM_MAC` (por dirección conecta más rápido y no se confunde con el
   adaptador del vecino). El PIN casi siempre es `1234`; si no, `0000` o `6789`.
3. **Desconectá el celular del ELM327** (o cerrá Car Scanner): el adaptador acepta un solo cliente a la vez.
4. Enchufá el ESP32 en el USB. Un punto azul va y viene por la tira mientras busca (tarda 5 a 15 segundos si el
   adaptador está encendido; si no aparece, cada intento dura hasta 32 s buscando por nombre o 10 s por
   dirección, y se repite a los 5 s). La búsqueda corre en una tarea aparte del ESP32: **mientras el monitor
   serie dice `Buscando ELM327...`, la tira tiene que seguir barriendo, el botón tiene que responder y los bips
   del modo tienen que sonar cortos**. Si la tira se queda quieta o el botón no hace nada durante la búsqueda,
   es un error: avisame. Cuando el auto responde, suena una escalita ascendente y la tira pasa a mostrar las
   revoluciones. Si a los 20 segundos no encontró nada, suena un tono grave doble y el monitor serie dice por qué.

Con el auto apagado pero el contacto puesto el adaptador contesta `UNABLE TO CONNECT`: es normal, el firmware
reintenta cada 4 segundos hasta que arranques. El ELM327 se alimenta del auto todo el tiempo; si el auto va a
estar semanas parado, sacalo.

## Abrir la app del celular

La app necesita **Chrome en Android** (Web Bluetooth). En iPhone no anda: Safari no lo tiene.

- **En la PC, para mirar y probar:** abrí `app/index.html` con Chrome haciendo doble clic. Tocá **"Probar sin
  auto"** para ver un viaje de mentira con avisos. Si la PC tiene Bluetooth, también se puede conectar al ESP32.
- **En el celular:** Web Bluetooth exige que la página venga por HTTPS, así que hay dos caminos:
  1. **Publicarla en GitHub Pages** (gratis, una URL fija para siempre). Esto necesita tu OK porque es
     publicar; cuando lo des, queda en un enlace que abrís en Chrome y listo.
  2. **Sin publicar, en casa:** en la PC, dentro de `app/`, corré `python -m http.server 8000`. En el
     celular, en Chrome, entrá a `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, escribí
     `http://<IP-de-la-PC>:8000`, ponelo en *Enabled* y relanzá Chrome. Abrí `http://<IP-de-la-PC>:8000`.
     Funciona mientras el celular esté en la misma red Wi-Fi que la PC.
- Tocá **Conectar**, elegí **Copiloto** en la lista. Prendé **Voz** una vez (Android pide que la primera vez
  sea con un toque). Dejá el celular en el soporte: la voz hace el trabajo, no hace falta mirarlo.

Si el celular corta los mensajes (pasa con algunos Android viejos que usan un MTU chico), la app lo nota y pasa
sola a un formato corto; lo avisa abajo. Ese formato son **15 caracteres hexadecimales de ancho fijo**
(revoluciones, velocidad, acelerador, modo, aviso, luz, número de aviso y dos banderas: auto respondiendo y
buzzer silenciado), así nunca se corta aunque las revoluciones tengan cuatro cifras, la voz dice cada aviso una
sola vez y el punto "auto" y el estado del buzzer siguen siendo reales.

## Qué hace cada modo

| Modo | Para qué | La tira se llena (y avisa "subí") a | Avisa "bajá" si vas a menos de... con el pedal a fondo | Otros avisos |
| --- | --- | --- | --- | --- |
| **ECO** | gastar lo mínimo | 2.000 rpm | 1.100 rpm | pedal brusco (más de 40 puntos por segundo), ralentí a los 30 s, felicita cuando dejás rodar |
| **AHORRO** | el equilibrio de las guías de conducción eficiente (igual que `reglas.yaml`) | 2.500 rpm | 1.200 rpm | brusco a 60, ralentí a los 60 s, felicita el rodar |
| **CIUDAD** | tráfico: salir con fuerza sin que sea un loro | 2.800 rpm | 1.200 rpm | brusco solo si es muy brusco (80), ralentí recién a los 90 s, no felicita |
| **SPORT** | luz de cambio alta, sin juzgar | 4.500 rpm | 1.800 rpm | nada más |
| **CARRERA** | máxima aceleración | 6.000 rpm (300 antes del corte) | 3.000 rpm (fuera del régimen de potencia) | el aviso de **CORTE** (todos los modos) suena a 100 rpm del corte |

Valores para nafta; con `COMBUSTIBLE_DIESEL 1` se usan los de diésel (corte 4.500, ECO cambia a 1.600, etc.).
En todos los modos, si el agua está por debajo de 60 °C y pasás de 3.500 rpm, suena "motor frío".

**La tira:** se prende de izquierda (verde) a derecha (rojo) entre `rpmLuzInicio` y `rpmSubir`; a `rpmSubir`
parpadea toda en rojo (azul en SPORT/CARRERA) y en blanco cuando estás en el corte. Un destello naranja es
"brusco", dos LEDs azules abajo es "bajá", el último LED verde es "bien, dejalo rodar". Al cambiar de modo la
tira se pone del color del modo un segundo y medio. En CARRERA, parado con el embrague pisado, sirve de
tacómetro para la largada.

**El buzzer:** cada aviso tiene su sonido: "subí" dos bips agudos, "bajá" dos graves, "brusco" tres bajando,
"rodar" dos subiendo, "ralentí" dos largos, "corte" cuatro rapidísimos. Pulsación corta del botón = silencio
(y vuelve a sonar con otra corta). Pulsación larga (0,8 s) = siguiente modo.

**La voz** la pone el celular, con las mismas frases del copiloto de notebook ("Subí el cambio", "Bajá un
cambio, va tironeando", "Más suave con el acelerador", "Bien, dejalo rodar"...). En SPORT y CARRERA dice solo
"¡Cambiá!" porque hay que ser rápido.

## Ajustar los umbrales al auto

Todo está en la tabla `MODOS[]` del `.ino` (una fila por modo) y en la sección CONFIGURACIÓN. Cambiás, subís de
nuevo, y listo.

1. **`RPM_CORTE`** es lo primero. Buscalo en el manual ("régimen máximo") o mirá dónde empieza la zona roja.
   Nunca lo pongas más alto que el real: CARRERA pone la luz 300 rpm antes del corte.
2. **Acelerador.** Con el contacto puesto y el motor apagado, mirá en la app el valor del acelerador suelto y a
   fondo (muchos autos dan 15 % y 85 %). Cargalos en `ACEL_MIN_PCT` y `ACEL_MAX_PCT` para que 0..100 sea real.
3. **ECO y AHORRO.** Después de tres o cuatro viajes, fijate a qué revoluciones el motor empuja sin tironear
   en cada cambio. Si al cambiar donde dice la tira el auto se queda sin fuerza, subí `rpmSubir` de a 200. Si
   tironea seguido, subí `rpmBajar` de a 100.
4. **CIUDAD.** Si en el tráfico te pide "subí" a cada rato, subí `rpmSubir` o `repetirS`.
5. **SPORT.** Un buen punto de partida es el 70 a 75 % del corte.
6. **Avisos que molestan.** Cada fila tiene `bruscoPctPorS`, `ralentiS` y `velRodarKmh`: poné `0` y ese aviso
   desaparece en ese modo. `repetirS` y `silencioS` son los segundos de espera entre avisos.
7. **Diésel.** `COMBUSTIBLE_DIESEL 1` cambia toda la tabla.

Decime marca, modelo, año y combustible y te propongo la tabla.

## Probarlo sin auto

- **Solo el ESP32**, en el monitor serie: `sim:1` genera revoluciones de mentira y vas a ver la tira subir y
  oír los avisos; `modo:SPORT` o `modo:3` cambia el modo; `mute:1` silencia; `estado` imprime el JSON que
  viaja por BLE; `sim:0` vuelve a buscar el auto.
- **La app sola**, en Chrome: "Probar sin auto".
- **ESP32 + app sin auto:** conectá la app por BLE y tocá **"Prueba de banco"**: el celular le manda al ESP32
  un viaje de mentira cada 200 ms y la tira y el buzzer reaccionan como si fuera el auto. Sirve para armar la
  cajita en la mesa y para ver que todo se entiende antes de salir. Si el celular se desconecta, o la app deja de
  mandar lecturas 3 segundos (pantalla bloqueada, Chrome cerrado), el ESP32 **sale solo del banco** y vuelve a
  escuchar al auto; lo dice el monitor serie. El banco prendido desde el monitor serie (`banco:1`) no se apaga
  solo: mandá `banco:0`.

## Seguridad: reglas que no se negocian

- **Solo lectura.** El firmware manda únicamente pedidos de lectura (`01xx`) y los `AT` de configuración del
  adaptador. Nunca escribe en la ECU, nunca borra códigos de falla, nunca toca frenos, dirección ni airbags.
  Reprogramar una ECU puede dejar el auto sin andar, anular la garantía o hacer que no pase la VTV.
- **El conductor decide.** El copiloto sugiere; si la sugerencia no tiene sentido en ese momento, no se sigue.
- **Nada de pantallas al manejar.** Por eso existen la tira (se ve de reojo) y la voz. La app es para el
  acompañante o para cuando el auto está parado. Mirar el celular manejando es ilegal y peligroso.
- **CARRERA** es para lugares permitidos (autódromo, picadas legales). En la calle, el modo es otro.
- **Cables prolijos.** Nada suelto cerca de los pedales ni del volante. La cajita va en la guantera o pegada al
  tablero, con el cable por el borde.
- Todo se conecta y desconecta con el auto apagado.

## Qué se probó y qué falta

**Probado acá, sin hardware:**
- El firmware **compila** con arduino-cli 1.2.2 y el core esp32 **3.3.12** de Espressif para "ESP32 Dev
  Module" con partición Huge APP: **1.148.791 bytes de programa (36 % de 3 MB)** y **44.404 bytes de RAM
  estática (13 %)**. Sin errores; el único aviso del compilador es que BluetoothSerial dejará de venir por
  defecto en el core 4.0. También compila la variante plan B (`FUENTE_ELM327 0`): 1.130.791 bytes y 42.932 de RAM.
- El `.ino` real se compiló también **en la PC con g++** sobre stubs de Arduino, BLE, BluetoothSerial y FreeRTOS,
  y pasa **47 chequeos** de la máquina de estados con el reloj simulado: con el adaptador ausente (connect de
  32 s) los bips de modo duran 60 ms, la tira se refresca 1.400 veces en 35 s, el botón cambia de modo y el BLE
  notifica mientras busca, `sin_obd` suena a los 20 s, el tope de 60 s devuelve a esperar sin crear dos tareas;
  la secuencia ATZ...0100 y los PIDs 010C/010D/0111/0104/0105/0110 se interpretan bien (con cabeceras CAN y
  `SEARCHING...`); el banco prendido por BLE se apaga solo al cortarse el BLE o a los 3 s sin lecturas y el de
  serie no; el formato corto da siempre 15 caracteres (3.000 tramas al azar) y el JSON entra en 182 bytes.
- La app pasa **28 chequeos** en Chromium (Playwright, a 400 px y en escritorio, claro y oscuro): carga sin
  errores de JavaScript, conecta con un Bluetooth simulado, si el JSON llega cortado pasa sola al formato corto,
  con el formato corto hex habla **una sola vez** por aviso y muestra el punto "auto" y el buzzer reales, ignora
  tramas inválidas, se reconecta tras dos cortes y se rinde al quinto, la demo anda y no hay scroll horizontal.

**No probado, porque acá no hay hardware ni auto:**
- Cargar el firmware en una placa real; Bluetooth clásico y BLE funcionando **a la vez** (el riesgo conocido:
  ver el encabezado del `.ino`); que la tira siga barriendo, el botón responda y los bips del modo suenen cortos
  mientras dice `Buscando ELM327...` (la búsqueda corre en una tarea aparte; acá solo se simuló en la PC); la
  conexión con un ELM327 real y cuántas lecturas por segundo da (el objetivo
  son 5; los clones lentos pueden dar 3); los umbrales en un auto de verdad; la app en un Android real (el MTU,
  la voz, el permiso de Bluetooth).
- Publicar la app en GitHub Pages: hace falta tu OK.

**Plan B si BT clásico + BLE no conviven:** `FUENTE_ELM327 0`. El ESP32 queda como tablero (tira + buzzer +
BLE) y recibe las lecturas por BLE en JSON. Para eso el celular tiene que leer él el ELM327: con un adaptador
**ELM327 BLE** ("Bluetooth 4.0") se puede desde la misma app web en una versión futura; con uno Bluetooth
clásico haría falta una app nativa de Android. La otra salida es un **ESP32 con dos chips**: uno lee el ELM327
y otro hace de tablero, unidos por un cable serie.
