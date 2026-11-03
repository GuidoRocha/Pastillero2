- **Título original:** Pastillero inteligente — contexto del proyecto
- **Fecha:** 21/09/2026
- **Fuente:** https://claude.ai/artifact/V2LdVAzqdLPbM3AhBBesat (Claude Docs, pestañas "Pastillero inteligente — contexto del proyecto" y "Código fuente")
- **Por qué es histórico:** contexto del proyecto del colegio con D1 Mini y 21 compartimentos; el pinout que describe quedó superado.
- **Código de la pestaña "Código fuente":** también guardado sin cambios en [`2026-09-21-wokwi/sketch.ino`](2026-09-21-wokwi/sketch.ino) y [`2026-09-21-wokwi/diagram.json`](2026-09-21-wokwi/diagram.json).

---

# Pastillero inteligente — contexto del proyecto

2026-09-21 · @Guido Pola

## Resumen

Pastiya es un pastillero inteligente para adultos mayores: suena a la hora de cada toma, muestra en pantalla qué compartimento abrir y avisa al cuidador si la toma se confirmó o quedó sin confirmar. Es un proyecto organizacional del colegio que incluye prototipo, simulación, presupuesto y análisis económico (TIR).

| Aspecto | Estado al cierre de la última conversación |
| --- | --- |
| Placa | ESP8266 D1 Mini (la simulación corre en Wokwi con un ESP32) |
| Interfaz | LCD 1602 I2C, buzzer, 1 botón de confirmar al frente, 2 botones ocultos para configurar |
| Compartimentos | 21 (7 días × 3 tomas) en un pastillero impreso en 3D |
| Alimentación | 3 pilas AA alcalinas |
| Aviso al cuidador | Chatbot; en el código actual está simulado por monitor serie |
| Costo por unidad | $28.046 (unos $24.500 comprando de a 10) |

El pedido original incluía una compuerta que se abriera sola en el compartimento de cada toma. Esa versión con motor quedó atrás por costo, y hoy es la pantalla la que indica qué compartimento abrir.

## Componentes

La lista cerrada tiene 11 ítems y suma $28.046 por unidad. Diez precios están confirmados; la placa perforada es el único estimado.

| # | Componente | Cant. | Precio (ARS) | Para qué está |
| --- | --- | --- | --- | --- |
| 1 | ESP8266 D1 Mini | 1 | 6.834 | Microcontrolador con WiFi |
| 2 | LCD 1602 con módulo I2C | 1 | 5.612 | Hora, día, % de pilas, próxima toma y compartimento |
| 3 | Buzzer activo | 1 | 1.100 | Alarma sonora |
| 4 | Pulsador tact switch 6×6×6 mm | 3 | 900 | Confirmar (frente), DÍA y HORA (ocultos) |
| 5 | Cable y estaño | 1 | 1.600 | Conexiones soldadas |
| 6 | Portapilas 3× AA con cable | 1 | 3.500 | Alimentación |
| 7 | Pilas AA alcalinas | 3 | 3.000 | Van incluidas con el producto |
| 8 | Resistencias (3× 220 Ω, 100 kΩ, 27 kΩ) | 5 | 500 | LED RGB y divisor para medir las pilas |
| 9 | Pastillero impreso en 3D | 1 | 2.500 | Estructura de 21 compartimentos y tapa de los botones ocultos |
| 10 | Packaging + QR al manual | 1 | 1.000 | Caja y manual digital |
| 11 | Placa perforada 4×6 cm | 1 | 1.500 (estimado) | Riel de GND común y anclaje de cables |

D1 Mini y LCD se verificaron en TodoMicro; los pulsadores salen de un pack de 50 de MercadoLibre. Buzzer, portapilas, pilas, resistencias, cable, pastillero y packaging tienen precios cargados por el equipo.

**LED RGB, sin definir:** no está en la lista, pero las tres resistencias de 220 Ω son para él. El código lo deja opcional con `USA_LED_RGB`; si se saca, quedan libres D4, D5 y D8.

### Pines

| Pin D1 Mini | Pin ESP32 (Wokwi) | Conexión |
| --- | --- | --- |
| D1 | GPIO 22 | LCD — SCL |
| D2 | GPIO 21 | LCD — SDA |
| D0 | GPIO 33 | Buzzer |
| D3 | GPIO 32 | Botón confirmar (frente) |
| D6 | GPIO 25 | Botón DÍA (oculto) |
| D7 | GPIO 26 | Botón HORA (oculto) |
| D5 | GPIO 27 | LED RGB — rojo |
| D8 | GPIO 14 | LED RGB — verde |
| D4 | GPIO 12 | LED RGB — azul |
| A0 | GPIO 34 | Divisor 100 kΩ / 27 kΩ para medir las pilas |

### Armado físico

- **GND común:** el D1 Mini tiene un solo pin de GND. Buzzer, pulsadores, pantalla y divisor van al riel de la placa perforada, y de ahí sale un solo cable al ESP.
- **Resto de las señales:** un cable por pin, directo, como en la simulación.
- **Alivio de tensión:** fijar los cables con termocontraíble o una gota de pegamento cerca del ESP, para que el movimiento no llegue a la soldadura.
- **Dirección I2C del LCD:** suele ser 0x27; algunos vienen en 0x3F. Pantalla en blanco con la luz prendida es síntoma de dirección equivocada.
- **Pines de arranque:** D3 es pin de arranque del ESP8266, así que el botón de confirmar no tiene que estar apretado al encender.

## Arquitectura

El sistema tiene dos partes: el firmware del pastillero (Arduino/C++ en el ESP8266) y un chatbot que avisa al cuidador. Hoy existe el firmware completo; la hora real y el chatbot están simulados.

```mermaid
flowchart LR
  U[Usuario] -->|confirma toma| P[Pastillero<br/>ESP8266 D1 Mini]
  K[Botones ocultos] -->|configura horarios| P
  P -->|alarma| A[Buzzer, LCD<br/>y LED RGB]
  N[Servidor NTP] -->|hora real| P
  P -->|avisos| B[Chatbot]
  B -->|mensajes| C[Cuidador]
  C -.->|tratamiento| B
  B -.->|configuración| P
```

Las líneas punteadas son la configuración remota: estaba en el pedido original y no está implementada.

| Pieza | Cómo está resuelta | Estado |
| --- | --- | --- |
| Firmware | Arduino (C++) con Wire, LiquidCrystal I2C y EEPROM | Hecho y probado en Wokwi |
| Simulación | Wokwi con ESP32 DevKit C v4 y su `diagram.json` | Hecha |
| Hora | Reloj simulado: 1 minuto cada 400 ms. En el real, NTP por WiFi con huso horario −3 | Simulada |
| Memoria | EEPROM de 512 bytes con las tomas programadas | Hecha |
| Aviso al cuidador | `chatbot()` imprime en el monitor serie. En el real, un pedido HTTP a la API del chatbot | Simulado |
| Configuración remota | Medicamentos, horarios y color de pastilla opcional, cargados desde el chatbot | Sin empezar |
| Carcasa | Pastillero semanal impreso en 3D, con la tapa de los botones integrada al diseño | Sin diseñar |

**Plataforma del chatbot, abierta:** el código final sugiere Telegram porque es gratis y no pide aprobación previa como WhatsApp Business. Versiones anteriores mostraban el aviso como WhatsApp, y la elección no quedó cerrada.

**Herramientas:** Arduino IDE para el firmware y Wokwi para el circuito. Para la carcasa se recomendaron Tinkercad 3D o Fusion 360 con cuenta de estudiante.

## Casos de uso

Siete de los nueve casos ya están en el código; falta la configuración desde el chatbot y la recarga no tiene soporte en el firmware. En las conversaciones no se escribieron casos de uso formales: estos salen del diseño acordado y del código final.

Actores: el **usuario** (adulto mayor que toma la medicación), el **cuidador** (familiar que carga, configura y recibe avisos) y el **sistema** (reloj y firmware).

| # | Caso de uso | Actor | Qué pasa | Estado |
| --- | --- | --- | --- | --- |
| CU1 | Recibir aviso de toma | Usuario | A la hora programada suena el buzzer, el LED parpadea naranja y la pantalla muestra `COMP n` y el medicamento. Al cuidador le llega "Es hora de tomar…" | Hecho, chatbot simulado |
| CU2 | Confirmar toma | Usuario | Aprieta el botón del frente: se apaga la alarma, el cuidador recibe "Toma confirmada" y el contador pasa al compartimento siguiente | Hecho |
| CU3 | Toma sin confirmar | Sistema | Si nadie confirma dentro de la ventana (15 s en la demo), el cuidador recibe "SIN CONFIRMAR" y el contador avanza igual | Hecho |
| CU4 | Ver el estado | Usuario, cuidador | En reposo la pantalla muestra hora, día, % de pilas y la próxima toma con su compartimento (`Prox 14:00 C3`) | Hecho |
| CU5 | Configurar horarios en el aparato | Cuidador | Los dos botones ocultos 3 s entran a configuración; DÍA cambia el día, HORA suma media hora, DÍA 3 s pasa a la toma siguiente y los dos 3 s guardan. A los 60 s sin tocar nada sale sin guardar | Hecho |
| CU6 | Configurar el tratamiento desde el chatbot | Cuidador | Cargar a distancia medicamentos, horarios y color de pastilla (este último opcional) | Sin empezar |
| CU7 | Aviso de pilas bajas | Sistema | Mide las pilas cada 30 s; debajo del 20% avisa al cuidador y el LED pasa a rojo | Hecho, chatbot simulado |
| CU8 | Recargar el pastillero | Cuidador | Llena los 21 compartimentos para la semana | Manual; el firmware no registra la recarga |
| CU9 | Recuperarse de un corte | Sistema | Al volver la energía carga los horarios guardados en la EEPROM | Hecho, salvo el número de compartimento (ver Pendientes) |

## Código implementado

La última versión es un solo sketch de Arduino que corre en el D1 Mini real y en Wokwi con ESP32; solo cambia el bloque de pines. La hora y el chatbot están simulados. El sketch completo y el `diagram.json` están en la pestaña **Código fuente**.

```mermaid
stateDiagram-v2
  [*] --> Reposo
  Reposo --> Alarma: llega la hora de una toma
  Alarma --> Reposo: botón confirmar
  Alarma --> Reposo: vencen 15 s
  Reposo --> Configuracion: 2 ocultos 3 s
  Configuracion --> Reposo: 2 ocultos 3 s, guarda
  Configuracion --> Reposo: 60 s sin tocar, no guarda
```

En los dos caminos de salida de la alarma el contador pasa al compartimento siguiente. Mientras está en configuración no suenan alarmas.

### Bloques del sketch

| Bloque | Funciones | Qué hace |
| --- | --- | --- |
| Arranque | `setup()`, `loop()` | Inicializa pines, LCD, EEPROM y pilas; el loop alterna entre modo NORMAL y CONFIG |
| Reloj | `reloj()` | Suma un minuto simulado cada 400 ms y cambia de día a medianoche |
| Alarmas | `chequearAlarmas()`, `dispararAlarma()`, `vencimiento()`, `apagarAlarma()`, `parpadeoAlarma()` | Dispara la toma que coincide con día, hora y minuto; suena a 2000 Hz cada 500 ms |
| Botones | `botonesNormal()`, `confirmarToma()` | Confirma con el botón del frente; los dos ocultos 3 s entran a configuración |
| Configuración | `entrarConfig()`, `botonesConfig()`, `cambiarDia()`, `avanzarMediaHora()`, `siguienteToma()`, `timeoutConfig()`, `guardarYSalir()` | Edita día y hora de cada toma, con un sonido distinto por botón |
| Pilas | `controlPilas()`, `medirPilas()`, `ledEstadoPilas()`, `ledColor()` | Lee A0 cada 30 s y calcula el %: 4,5 V es 100% y 3,0 V es 0% |
| Memoria | `guardarEnMemoria()`, `cargarDeMemoria()`, `valoresPorDefecto()` | Guarda las tomas; con la EEPROM vacía carga 3 tomas diarias de ejemplo |
| Pantalla | `mostrarNormal()`, `mostrarAlarma()`, `mostrarConfig()`, `mensajeBreve()`, `proximaToma()` | Arma las pantallas del LCD |
| Chatbot | `chatbot()` | Imprime el mensaje en el monitor serie |

### Datos y memoria

- **Toma:** `dia` (0 a 6 = lunes a domingo, 7 = todos los días), `hora`, `minuto`, `med` (11 caracteres útiles) y `activa`. Entran hasta 6 tomas (`MAX_TOMAS`); por defecto hay 3.
- **Tomas de ejemplo:** 08:00 Enalapril, 14:00 Metformina y 20:00 Atorvasta, todos los días.
- **EEPROM:** byte 0 = 42 como marca de configuración válida; byte 1 = cantidad de tomas; desde el byte 10, 18 bytes por toma (día, hora, minuto, activa y nombre).
- **Constantes:** `TOTAL_COMP` 21, ventana para confirmar 15 s, pulsación larga 3 s, salida de configuración 60 s, LCD en 0x27, `USA_LED_RGB` en `true`.

### Pantalla y señales

| Situación | Línea 1 | Línea 2 | LED RGB |
| --- | --- | --- | --- |
| Reposo | `08:15 Lun   85%` | `Prox 14:00 C3` | Verde >50%, amarillo >20%, rojo ≤20% |
| Alarma | `08:00  COMP 3` | `Enalapril` | Naranja parpadeando |
| Confirmada | `08:02` | `Toma registrada` | Vuelve al color de pilas |
| Vencida | `08:15` | `Sin confirmar` | Vuelve al color de pilas |
| Configuración | `CONFIG toma 2/3` | `Todos  14:00` | Azul |

### Cómo correrlo

1. En wokwi.com, crear un proyecto de ESP32 y pegar el `diagram.json` y el `sketch.ino`.
2. Agregar la librería **LiquidCrystal I2C** y darle Play con el monitor serie abierto.
3. El reloj arranca el lunes a las 07:58 y la primera alarma salta a las 08:00.

Para el hardware real, el mismo archivo indica cuatro cambios: activar el bloque de pines del D1 Mini, reemplazar el reloj simulado por NTP, reemplazar `chatbot()` por un pedido HTTP y poner `USA_LED_RGB` en `false` si no va el LED.

## Decisiones tomadas

El diseño se cerró en un pastillero sin partes móviles, con pantalla, pilas y botones ocultos. Estas decisiones las tomó el equipo en la conversación; lo que quedó como propuesta sin confirmar está en Pendientes.

| Tema | Decisión | Qué se descartó |
| --- | --- | --- |
| Mecanismo | Sin motor: la pantalla dice qué compartimento abrir | Carrusel con motor paso a paso y compuerta con servo |
| Placa | ESP8266 D1 Mini | ESP32 DevKit y NodeMCU |
| Pantalla | LCD 1602 I2C | OLED 0,96" y LCD 2004 (sin stock en TodoMicro) |
| Aviso visual | Sin LED de alarma por compartimento | 6 LEDs, 4 LEDs por franja horaria y matriz de 30 NeoPixel |
| Botones | Uno al frente que apaga la alarma y confirma; DÍA y HORA escondidos bajo una tapa | Botón de silenciar, switch de modo y microswitch en la tapa |
| Alimentación | 3 pilas AA alcalinas, incluidas en la caja porque le dan mejor imagen al producto | 18650 con cargador TP4056, 4 AA, 2 AAA y entrada USB de respaldo |
| Pastillero | Semanal, impreso en 3D, con la tapa integrada al diseño | Pastillero comercial, bisagra, imán y tornillería |
| Color de pastilla | Se muestra en pantalla solo si el cliente lo carga por el chatbot | LED del mismo color que la pastilla |
| Circuito | Placa perforada 4×6 cm con riel de GND | Soldar todo directo al ESP y bornera de tornillo |
| Pulsadores | Tact switch 6×6×6 mm, los tres iguales, de un pack de 50 a $300 cada uno | Pulsadores sueltos de TodoMicro a $2.002 |

### Precio y presupuesto

El objetivo inicial era vender a $30.000 como máximo; con un costo de $28.046 ese precio no deja margen. Los últimos cálculos usan tres precios, con costos fijos de $685.000 al año:

| Precio de venta | Margen | Ganancia por unidad | Equilibrio anual |
| --- | --- | --- | --- |
| $45.000 | 38% | $16.954 | 41 unidades |
| $50.000 | 44% | $21.954 | 32 unidades |
| $55.000 | 49% | $26.954 | 26 unidades |

Comprando de a 10 el costo baja a unos $24.500 por unidad. Cuando se empezaron a verificar precios, el techo con estimaciones altas era $49.531; de ahí se bajó a $28.046.

## Pendientes

Para pasar del simulador al aparato real faltan tres cosas grandes: la hora real, el chatbot y la autonomía de las pilas. Antes de armar conviene corregir también las fallas del código que se listan más abajo.

### Decisiones abiertas

- [ ] **LED RGB:** fue un pedido del equipo, salió de la lista final por costo y el código lo sigue usando. Definir si va.
- [ ] **Tomas por día:** el código asume 21 compartimentos (7 × 3). Se definió pastillero semanal, pero no cuántas tomas por día; también se planteó 28 (7 × 4 franjas).
- [ ] **Plataforma del chatbot:** Telegram, sugerida en el código final, o WhatsApp.
- [ ] **Precio de venta:** elegir entre los escenarios de $45.000, $50.000 y $55.000.
- [ ] **Placa perforada:** confirmar el precio de $1.500; cortando una plancha de 10×15 cm sale unos $300 por unidad.

### Para llevarlo al hardware real

- [ ] Activar el bloque de pines del D1 Mini y comentar el del ESP32.
- [ ] Reemplazar el reloj simulado por NTP (hay un ejemplo en la pestaña Código fuente).
- [ ] Implementar `chatbot()` con el pedido HTTP a la plataforma elegida.
- [ ] Implementar la carga del tratamiento desde el chatbot: medicamentos, horarios y color de pastilla opcional.
- [ ] Permitir cambiar el nombre del medicamento: en el aparato solo se editan día y hora.
- [ ] Definir la ventana real para confirmar: hoy son 15 s, pensados para la simulación.

### Fallas y riesgos del código actual

No salieron en las conversaciones: aparecen al revisar el código final para este documento.

| # | Problema | Por qué pasa | Qué hacer |
| --- | --- | --- | --- |
| 1 | La alarma se repite con reloj real | `chequearAlarmas()` compara hora y minuto exactos y no marca la toma como hecha. Si se confirma o vence dentro de ese minuto, vuelve a sonar y el contador avanza de más | Guardar qué tomas ya sonaron en el día |
| 2 | El compartimento se pierde al cambiar las pilas | `compActual` no se guarda en la EEPROM y vuelve a 1 al reiniciar; tampoco depende del día de la semana | Guardarlo, o calcularlo a partir del día y la toma |
| 3 | Toques de más al configurar | Al soltar los dos botones ocultos, el último en soltarse cuenta como DÍA u HORA. Si se mantienen más de 6 s, entra y sale guardando. Y soltar DÍA después de una pulsación larga cambia el día de la toma a la que se acaba de pasar | Contar cada toque recién al soltar y descartar la suelta que cierra una pulsación larga |
| 4 | Las pilas duran días, no meses | Los 120 días con 3 AA suponían deep sleep, que el código no tiene; el WiFi y la luz del LCD quedan siempre prendidos | Definir la estrategia de energía. Ojo: despertar por tiempo en el ESP8266 usa D0 unido a RST, y D0 hoy es el buzzer |
| 5 | Sin WiFi no hay hora | La lista final no tiene reloj RTC, y el ejemplo de NTP espera el WiFi para siempre al arrancar | Poner un tiempo límite y permitir cargar la hora desde el aparato, o volver a sumar un RTC |
| 6 | El buzzer activo no hace tonos distintos | `tone()` es para buzzer pasivo; el activo suena siempre igual, así que se pierde el sonido distinto por botón | Usar buzzer pasivo, o distinguir por cantidad y duración de pitidos |
| 7 | La pantalla puede apagarse con pilas gastadas | El LCD 1602 es de 5 V; alimentado desde las pilas arranca en 4,5 V y baja | Probar que se lea cerca de 3,5 V |
| 8 | El % de pilas puede estar corrido | El D1 Mini ya trae un divisor en A0 (acepta hasta 3,2 V) que se suma al de 100 kΩ / 27 kΩ | Calibrar contra un multímetro |
| 9 | La placa puede no arrancar | D3, D4 y D8 son pines de arranque y tienen el botón de confirmar y dos patas del LED RGB | Probar el encendido con todo conectado |

### Proyecto

- [ ] Actualizar la TIR y el VAN con el costo final: el modelo "realista" de TIR 76,3% usaba un costo de $42.000 y un precio de $75.000.
- [ ] Verificar los cuatro datos de mercado del documento original (16,2% de mayores de 60, 7,4 millones, 52% según INDEC y 62% de incumplimiento). Dos de esas fuentes son españolas.
- [ ] Diseñar el pastillero en 3D: compartimentos, hueco para la electrónica, tapa de los botones ocultos y acceso al portapilas.

## Fuentes

Todo el contexto sale de una sola conversación del proyecto, aunque su título sea de otro tema: [Cadenas tróficas en Parque Nacional Monte León](https://claude.ai/chat/4e3df6eb-6228-4b9c-80f0-1e89e35ff862), actualizada por última vez el 17/09/2026. El pastillero ocupa su tramo final, desde el pedido inicial hasta el código final.

Buscando por pastillero, Pastiya, chatbot y casos de uso no apareció ninguna otra conversación con el tema; las demás son trabajos del IB.

El código completo está en Código fuente.

---

*Segunda pestaña del documento original:*

# Código fuente

Última versión del firmware y del diagrama de Wokwi, tal como quedaron en la conversación. No incluye las correcciones listadas en Pendientes.

## sketch.ino

```cpp
/* ============================================================
   PASTIYA - Pastillero inteligente
   ESP8266 D1 Mini + LCD 1602 I2C + 3 pulsadores + 3 pilas AA

   Para simular en Wokwi usar los pines de ESP32 (bloque de abajo).
   Para el hardware real, descomentar el bloque del D1 Mini.
   ============================================================ */

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <EEPROM.h>

// ---------- PINES: Wokwi / ESP32 ----------
#define PIN_SDA      21
#define PIN_SCL      22
#define PIN_BUZZER   33
#define PIN_OK       32
#define PIN_DIA      25
#define PIN_HORA     26
#define PIN_LED_R    27
#define PIN_LED_G    14
#define PIN_LED_B    12
#define PIN_PILAS    34
#define ADC_MAX      4095.0

/* ---------- PINES: D1 Mini real ----------
#define PIN_SDA      D2
#define PIN_SCL      D1
#define PIN_BUZZER   D0
#define PIN_OK       D3
#define PIN_DIA      D6
#define PIN_HORA     D7
#define PIN_LED_R    D5
#define PIN_LED_G    D8
#define PIN_LED_B    D4
#define PIN_PILAS    A0
#define ADC_MAX      1023.0
------------------------------------------- */

// Poner en false si el producto no lleva LED RGB
#define USA_LED_RGB  true

#define MAX_TOMAS     6
#define TOTAL_COMP   21          // 7 dias x 3 tomas

LiquidCrystal_I2C lcd(0x27, 16, 2);

const unsigned long MS_VENTANA = 15000;   // tiempo para confirmar
const unsigned long MS_LARGO   = 3000;    // pulsacion larga
const unsigned long MS_TIMEOUT = 60000;   // salida de config

const char* nombreDia[8] = {
  "Lun", "Mar", "Mie", "Jue", "Vie", "Sab", "Dom", "Todos"
};
#define TODOS_LOS_DIAS 7

struct Toma {
  uint8_t dia;
  uint8_t hora;
  uint8_t minuto;
  char    med[12];
  bool    activa;
};

Toma tomas[MAX_TOMAS];
uint8_t cantTomas = 3;

enum Modo { NORMAL, CONFIG };
Modo modo = NORMAL;

int  activo     = -1;
int  compActual = 0;
bool sonando    = false;
unsigned long tInicio = 0;

uint8_t tomaEditando = 0;
unsigned long tUltimaAccion = 0;

// Reloj simulado. En el hardware real se reemplaza por NTP.
int horaSim = 7, minSim = 58, diaSim = 0;
int ultimoMin = -1;
unsigned long tTick = 0;
const unsigned long MS_POR_MINUTO = 400;

float voltajePilas = 4.5;
int   porcentaje   = 100;
bool  pilasBajas   = false;
unsigned long tPilas = 0;


/* ============================================================
   ARRANQUE
   ============================================================ */
void setup() {
  Serial.begin(115200);
  delay(300);

  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_OK,   INPUT_PULLUP);
  pinMode(PIN_DIA,  INPUT_PULLUP);
  pinMode(PIN_HORA, INPUT_PULLUP);

  if (USA_LED_RGB) {
    pinMode(PIN_LED_R, OUTPUT);
    pinMode(PIN_LED_G, OUTPUT);
    pinMode(PIN_LED_B, OUTPUT);
  }

  Wire.begin(PIN_SDA, PIN_SCL);
  lcd.init();
  lcd.backlight();

  lcd.setCursor(4, 0); lcd.print("PASTIYA");
  lcd.setCursor(1, 1); lcd.print("Iniciando...");
  delay(1500);

  EEPROM.begin(512);
  cargarDeMemoria();

  medirPilas();
  ledEstadoPilas();

  Serial.println();
  Serial.println("=== PASTIYA iniciado ===");
  Serial.print("Tomas programadas: ");
  Serial.println(cantTomas);
  Serial.println("Los dos botones ocultos 3s = configuracion");
  Serial.println();

  mostrarNormal();
}


void loop() {
  if (modo == NORMAL) {
    reloj();
    chequearAlarmas();
    botonesNormal();
    vencimiento();
    parpadeoAlarma();
    controlPilas();
  } else {
    botonesConfig();
    timeoutConfig();
  }
}


/* ============================================================
   RELOJ
   ============================================================ */
void reloj() {
  if (millis() - tTick < MS_POR_MINUTO) return;
  tTick = millis();

  minSim++;
  if (minSim >= 60) { minSim = 0; horaSim++; }
  if (horaSim >= 24) {
    horaSim = 0;
    diaSim  = (diaSim + 1) % 7;
    Serial.print(">> Nuevo dia: ");
    Serial.println(nombreDia[diaSim]);
  }

  if (minSim != ultimoMin) {
    ultimoMin = minSim;
    if (activo < 0) mostrarNormal();
  }
}


/* ============================================================
   ALARMAS
   ============================================================ */
void chequearAlarmas() {
  if (activo >= 0) return;

  for (int i = 0; i < cantTomas; i++) {
    if (!tomas[i].activa) continue;
    bool hoyToca = (tomas[i].dia == TODOS_LOS_DIAS || tomas[i].dia == diaSim);
    if (hoyToca && tomas[i].hora == horaSim && tomas[i].minuto == minSim) {
      dispararAlarma(i);
      return;
    }
  }
}


void dispararAlarma(int i) {
  activo  = i;
  sonando = true;
  tInicio = millis();

  Serial.print("[");
  Serial.print(nombreDia[diaSim]);
  Serial.print(" ");
  imprimirHoraSerial();
  Serial.print("] ALARMA - compartimento ");
  Serial.print(compActual + 1);
  Serial.print(" - ");
  Serial.println(tomas[i].med);

  chatbot("Es hora de tomar ", tomas[i].med);
  mostrarAlarma();
}


void vencimiento() {
  if (activo < 0) return;
  if (millis() - tInicio < MS_VENTANA) return;

  chatbot("SIN CONFIRMAR: ", tomas[activo].med);
  Serial.println(">> La toma no fue confirmada a tiempo");

  compActual = (compActual + 1) % TOTAL_COMP;
  apagarAlarma();
  mensajeBreve("Sin confirmar");
}


void apagarAlarma() {
  noTone(PIN_BUZZER);
  sonando = false;
  activo  = -1;
  ledEstadoPilas();
}


void parpadeoAlarma() {
  if (!sonando) return;

  static unsigned long t = 0;
  static bool on = false;
  if (millis() - t < 500) return;
  t = millis();

  on = !on;
  if (USA_LED_RGB) {
    if (on) ledColor(255, 60, 0);    // naranja de alarma
    else    ledColor(0, 0, 0);
  }
  if (on) tone(PIN_BUZZER, 2000, 200);
}


/* ============================================================
   BOTONES - MODO NORMAL
   ============================================================ */
void botonesNormal() {
  static unsigned long tAmbos = 0;
  static bool ambosAntes = false;
  static unsigned long tUltimo = 0;

  bool bDia  = (digitalRead(PIN_DIA)  == LOW);
  bool bHora = (digitalRead(PIN_HORA) == LOW);
  bool bOk   = (digitalRead(PIN_OK)   == LOW);

  // los dos ocultos juntos: entrar a configuracion
  if (bDia && bHora) {
    if (!ambosAntes) { ambosAntes = true; tAmbos = millis(); }
    else if (millis() - tAmbos > MS_LARGO) {
      entrarConfig();
      ambosAntes = false;
    }
    return;
  }
  ambosAntes = false;

  if (millis() - tUltimo < 250) return;

  if (bOk) {
    tUltimo = millis();
    confirmarToma();
  }
}


void confirmarToma() {
  if (activo < 0) {
    mensajeBreve("Sin pendientes");
    return;
  }

  chatbot("Toma confirmada: ", tomas[activo].med);
  Serial.print(">> Compartimento ");
  Serial.print(compActual + 1);
  Serial.println(" registrado");

  compActual = (compActual + 1) % TOTAL_COMP;
  apagarAlarma();
  mensajeBreve("Toma registrada");
}


/* ============================================================
   MODO CONFIGURACION
   ============================================================ */
void entrarConfig() {
  modo = CONFIG;
  tomaEditando = 0;
  tUltimaAccion = millis();
  apagarAlarma();

  Serial.println();
  Serial.println(">> MODO CONFIGURACION");
  Serial.println("   Boton DIA  : cambia el dia");
  Serial.println("   Boton HORA : avanza media hora");
  Serial.println("   DIA 3s     : siguiente toma");
  Serial.println("   Los dos 3s : guardar y salir");

  if (USA_LED_RGB) ledColor(0, 0, 255);   // azul = configurando

  tone(PIN_BUZZER, 1500, 120); delay(160);
  tone(PIN_BUZZER, 2000, 120); delay(300);

  mostrarConfig();
}


void botonesConfig() {
  static unsigned long tDia = 0, tAmbos = 0, tUltimo = 0;
  static bool diaAntes = false, ambosAntes = false;

  bool bDia  = (digitalRead(PIN_DIA)  == LOW);
  bool bHora = (digitalRead(PIN_HORA) == LOW);

  // los dos juntos: guardar y salir
  if (bDia && bHora) {
    if (!ambosAntes) { ambosAntes = true; tAmbos = millis(); }
    else if (millis() - tAmbos > MS_LARGO) {
      guardarYSalir();
      ambosAntes = false;
      diaAntes   = false;
    }
    return;
  }
  ambosAntes = false;

  // DIA largo: siguiente toma
  if (bDia) {
    if (!diaAntes) { diaAntes = true; tDia = millis(); }
    else if (millis() - tDia > MS_LARGO) {
      siguienteToma();
      diaAntes = false;
      tUltimo  = millis();
    }
    return;
  }

  // DIA corto: cambiar dia
  if (diaAntes) {
    diaAntes = false;
    if (millis() - tUltimo > 250) {
      tUltimo = millis();
      cambiarDia();
    }
    return;
  }

  // HORA corto: media hora
  if (bHora && millis() - tUltimo > 250) {
    tUltimo = millis();
    avanzarMediaHora();
  }
}


void cambiarDia() {
  tomas[tomaEditando].dia = (tomas[tomaEditando].dia + 1) % 8;
  tUltimaAccion = millis();
  tone(PIN_BUZZER, 1800, 50);
  mostrarConfig();

  Serial.print("   Toma ");
  Serial.print(tomaEditando + 1);
  Serial.print(" -> ");
  Serial.println(nombreDia[tomas[tomaEditando].dia]);
}


void avanzarMediaHora() {
  if (tomas[tomaEditando].minuto == 0) {
    tomas[tomaEditando].minuto = 30;
  } else {
    tomas[tomaEditando].minuto = 0;
    tomas[tomaEditando].hora = (tomas[tomaEditando].hora + 1) % 24;
  }
  tUltimaAccion = millis();
  tone(PIN_BUZZER, 2200, 50);
  mostrarConfig();

  Serial.print("   Toma ");
  Serial.print(tomaEditando + 1);
  Serial.print(" -> ");
  if (tomas[tomaEditando].hora < 10) Serial.print('0');
  Serial.print(tomas[tomaEditando].hora);
  Serial.print(':');
  if (tomas[tomaEditando].minuto < 10) Serial.print('0');
  Serial.println(tomas[tomaEditando].minuto);
}


void siguienteToma() {
  tomaEditando = (tomaEditando + 1) % cantTomas;
  tUltimaAccion = millis();
  tone(PIN_BUZZER, 1200, 100);
  mostrarConfig();

  Serial.print("   Editando toma ");
  Serial.println(tomaEditando + 1);
}


void timeoutConfig() {
  if (millis() - tUltimaAccion < MS_TIMEOUT) return;

  Serial.println(">> Salida automatica sin guardar");
  cargarDeMemoria();
  modo = NORMAL;
  ledEstadoPilas();
  mostrarNormal();
}


void guardarYSalir() {
  guardarEnMemoria();
  modo = NORMAL;

  tone(PIN_BUZZER, 2400, 150); delay(200);
  tone(PIN_BUZZER, 2400, 150);

  Serial.println(">> Configuracion guardada");
  Serial.println();

  lcd.clear();
  lcd.setCursor(1, 0); lcd.print("Configuracion");
  lcd.setCursor(4, 1); lcd.print("guardada");
  delay(1500);

  ledEstadoPilas();
  mostrarNormal();
}


/* ============================================================
   PILAS
   ============================================================ */
void controlPilas() {
  if (millis() - tPilas < 30000) return;
  tPilas = millis();

  medirPilas();

  if (porcentaje < 20 && !pilasBajas) {
    pilasBajas = true;
    chatbot("PILAS BAJAS, reemplazar las 3 pilas AA", "");
    Serial.print(">> Pilas bajas: ");
    Serial.print(voltajePilas, 2);
    Serial.println(" V");
  }
  else if (porcentaje >= 30 && pilasBajas) {
    pilasBajas = false;
    Serial.println(">> Pilas reemplazadas");
  }

  if (!sonando && modo == NORMAL) ledEstadoPilas();
}


void medirPilas() {
  const float R1 = 100000.0, R2 = 27000.0;
  int lectura = analogRead(PIN_PILAS);
  float vPin = (lectura / ADC_MAX) * 3.3;
  voltajePilas = vPin * ((R1 + R2) / R2);

  // 3 pilas alcalinas: 4.5 V llenas, 3.0 V agotadas
  porcentaje = (int)(((voltajePilas - 3.0) / 1.5) * 100);
  if (porcentaje > 100) porcentaje = 100;
  if (porcentaje < 0)   porcentaje = 0;
}


void ledEstadoPilas() {
  if (!USA_LED_RGB) return;

  if (porcentaje > 50)      ledColor(0, 255, 0);     // verde
  else if (porcentaje > 20) ledColor(255, 200, 0);   // amarillo
  else                      ledColor(255, 0, 0);     // rojo
}


void ledColor(int r, int g, int b) {
  if (!USA_LED_RGB) return;
  analogWrite(PIN_LED_R, r);
  analogWrite(PIN_LED_G, g);
  analogWrite(PIN_LED_B, b);
}


/* ============================================================
   MEMORIA
   ============================================================ */
void guardarEnMemoria() {
  EEPROM.write(0, 42);
  EEPROM.write(1, cantTomas);
  for (int i = 0; i < MAX_TOMAS; i++) {
    int base = 10 + i * 18;
    EEPROM.write(base,     tomas[i].dia);
    EEPROM.write(base + 1, tomas[i].hora);
    EEPROM.write(base + 2, tomas[i].minuto);
    EEPROM.write(base + 3, tomas[i].activa ? 1 : 0);
    for (int j = 0; j < 12; j++) EEPROM.write(base + 4 + j, tomas[i].med[j]);
  }
  EEPROM.commit();
}


void cargarDeMemoria() {
  if (EEPROM.read(0) != 42) { valoresPorDefecto(); return; }

  cantTomas = EEPROM.read(1);
  if (cantTomas < 1 || cantTomas > MAX_TOMAS) { valoresPorDefecto(); return; }

  for (int i = 0; i < MAX_TOMAS; i++) {
    int base = 10 + i * 18;
    tomas[i].dia    = EEPROM.read(base);
    tomas[i].hora   = EEPROM.read(base + 1);
    tomas[i].minuto = EEPROM.read(base + 2);
    tomas[i].activa = EEPROM.read(base + 3) == 1;
    for (int j = 0; j < 12; j++) tomas[i].med[j] = EEPROM.read(base + 4 + j);
  }
  Serial.println("Configuracion cargada de memoria");
}


void valoresPorDefecto() {
  cantTomas = 3;
  tomas[0] = {TODOS_LOS_DIAS,  8, 0, "Enalapril",  true};
  tomas[1] = {TODOS_LOS_DIAS, 14, 0, "Metformina", true};
  tomas[2] = {TODOS_LOS_DIAS, 20, 0, "Atorvasta",  true};
  for (int i = 3; i < MAX_TOMAS; i++) tomas[i].activa = false;

  Serial.println("Sin configuracion previa, usando valores por defecto");
}


/* ============================================================
   PANTALLA
   ============================================================ */
void mostrarNormal() {
  lcd.clear();

  lcd.setCursor(0, 0);
  imprimirHoraLCD();
  lcd.print(" ");
  lcd.print(nombreDia[diaSim]);
  lcd.setCursor(11, 0);
  lcd.print(porcentaje);
  lcd.print("%");

  lcd.setCursor(0, 1);
  int prox = proximaToma();
  if (prox >= 0) {
    lcd.print("Prox ");
    if (tomas[prox].hora < 10) lcd.print('0');
    lcd.print(tomas[prox].hora);
    lcd.print(':');
    if (tomas[prox].minuto < 10) lcd.print('0');
    lcd.print(tomas[prox].minuto);
    lcd.print(" C");
    lcd.print(compActual + 1);
  } else {
    lcd.print("Sin programar");
  }
}


void mostrarAlarma() {
  lcd.clear();
  lcd.setCursor(0, 0);
  imprimirHoraLCD();
  lcd.setCursor(8, 0);
  lcd.print("COMP ");
  lcd.print(compActual + 1);

  lcd.setCursor(0, 1);
  lcd.print(tomas[activo].med);
}


void mostrarConfig() {
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("CONFIG toma ");
  lcd.print(tomaEditando + 1);
  lcd.print("/");
  lcd.print(cantTomas);

  lcd.setCursor(0, 1);
  lcd.print(nombreDia[tomas[tomaEditando].dia]);
  lcd.print("  ");
  if (tomas[tomaEditando].hora < 10) lcd.print('0');
  lcd.print(tomas[tomaEditando].hora);
  lcd.print(':');
  if (tomas[tomaEditando].minuto < 10) lcd.print('0');
  lcd.print(tomas[tomaEditando].minuto);
}


void mensajeBreve(const char* msg) {
  lcd.clear();
  lcd.setCursor(0, 0);
  imprimirHoraLCD();
  lcd.setCursor(0, 1);
  lcd.print(msg);
  delay(1200);
  mostrarNormal();
}


int proximaToma() {
  int mejor = -1, minDist = 9999;
  int ahora = horaSim * 60 + minSim;

  for (int i = 0; i < cantTomas; i++) {
    if (!tomas[i].activa) continue;
    int t = tomas[i].hora * 60 + tomas[i].minuto;
    int dist = t - ahora;
    if (dist < 0) dist += 1440;
    if (dist < minDist) { minDist = dist; mejor = i; }
  }
  return mejor;
}


void imprimirHoraLCD() {
  if (horaSim < 10) lcd.print('0');
  lcd.print(horaSim);
  lcd.print(':');
  if (minSim < 10) lcd.print('0');
  lcd.print(minSim);
}


void imprimirHoraSerial() {
  if (horaSim < 10) Serial.print('0');
  Serial.print(horaSim);
  Serial.print(':');
  if (minSim < 10) Serial.print('0');
  Serial.print(minSim);
}


/* ============================================================
   CHATBOT
   En el producto real esto es un POST a la API de Telegram.
   ============================================================ */
void chatbot(const char* prefijo, const char* med) {
  Serial.print(">> MENSAJE al cuidador: ");
  Serial.print(prefijo);
  Serial.println(med);
}
```

## diagram.json

```json
{
  "version": 1,
  "author": "Pastiya",
  "editor": "wokwi",
  "parts": [
    { "type": "board-esp32-devkit-c-v4", "id": "esp", "top": 0, "left": 0, "attrs": {} },
    { "type": "wokwi-lcd1602", "id": "lcd", "top": -150, "left": 200,
      "attrs": { "pins": "i2c", "background": "green" } },
    { "type": "wokwi-rgb-led", "id": "rgb", "top": -20, "left": 420, "attrs": { "common": "cathode" } },
    { "type": "wokwi-resistor", "id": "rr", "top": 60, "left": 380, "attrs": { "value": "220" } },
    { "type": "wokwi-resistor", "id": "rg", "top": 60, "left": 430, "attrs": { "value": "220" } },
    { "type": "wokwi-resistor", "id": "rb", "top": 60, "left": 480, "attrs": { "value": "220" } },
    { "type": "wokwi-buzzer", "id": "bz", "top": 150, "left": 180, "attrs": { "volume": "0.1" } },
    { "type": "wokwi-pushbutton", "id": "bOk", "top": 150, "left": 300,
      "attrs": { "color": "green", "label": "CONFIRMAR" } },
    { "type": "wokwi-pushbutton", "id": "bDia", "top": 220, "left": 300,
      "attrs": { "color": "blue", "label": "DIA" } },
    { "type": "wokwi-pushbutton", "id": "bHora", "top": 290, "left": 300,
      "attrs": { "color": "yellow", "label": "HORA" } }
  ],
  "connections": [
    [ "esp:21", "lcd:SDA", "green", [] ],
    [ "esp:22", "lcd:SCL", "green", [] ],
    [ "esp:5V", "lcd:VCC", "red", [] ],
    [ "esp:GND.1", "lcd:GND", "black", [] ],

    [ "esp:27", "rr:1", "red", [] ],
    [ "esp:14", "rg:1", "green", [] ],
    [ "esp:12", "rb:1", "blue", [] ],
    [ "rr:2", "rgb:R", "red", [] ],
    [ "rg:2", "rgb:G", "green", [] ],
    [ "rb:2", "rgb:B", "blue", [] ],
    [ "rgb:COM", "esp:GND.2", "black", [] ],

    [ "esp:33", "bz:1", "purple", [] ],
    [ "bz:2", "esp:GND.2", "black", [] ],

    [ "esp:32", "bOk:1.l", "green", [] ],
    [ "bOk:2.l", "esp:GND.3", "black", [] ],
    [ "esp:25", "bDia:1.l", "blue", [] ],
    [ "bDia:2.l", "esp:GND.3", "black", [] ],
    [ "esp:26", "bHora:1.l", "orange", [] ],
    [ "bHora:2.l", "esp:GND.3", "black", [] ]
  ]
}
```

En este diagrama no hay nada conectado al pin de las pilas (GPIO 34), así que en Wokwi el porcentaje de pilas no refleja nada real. Se puede sumar un potenciómetro a ese pin para simularlo.

## Hora real con NTP

Fragmento sugerido para reemplazar el reloj simulado en el D1 Mini. Para usarlo, `reloj()` tiene que llamar a `obtenerHora()` en vez de sumar minutos.

```cpp
#include <ESP8266WiFi.h>
#include <time.h>

void setup() {
  WiFi.begin("TU_RED", "TU_CLAVE");
  while (WiFi.status() != WL_CONNECTED) delay(500);
  configTime(-3 * 3600, 0, "pool.ntp.org");   // huso horario de Argentina
}

void obtenerHora() {
  time_t ahora = time(nullptr);
  struct tm* t = localtime(&ahora);
  horaSim = t->tm_hour;
  minSim  = t->tm_min;
  diaSim  = (t->tm_wday + 6) % 7;   // convierte domingo=0 a lunes=0
}
```
