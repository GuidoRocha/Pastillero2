- **Título original:** Pastiya — 30 compartimentos con tira WS2812B (archivo `pastiya_30_leds.md`)
- **Fecha:** 14/09/2026
- **Fuente:** Google Drive: pastiya_30_leds.md
- **Por qué es histórico:** variante de 30 compartimentos con tira de LEDs direccionables, descartada.

---

# Pastiya — 30 compartimentos con tira WS2812B

## Por qué una tira direccionable y no 30 LEDs sueltos

|  | **30 LEDs comunes** | **Tira WS2812B** |
| :-: | :-: | :-: |
| Pines necesarios | 30 (imposible) | **1** |
| Resistencias | 30 | 1 |
| Cables a soldar | 60 | 3 |
| Colores | 1 fijo por LED | Cualquiera, por LED |
| Costo aproximado | $4.500 + expansores | ~$12.000 la tira |

La tira sale más cara, pero te ahorra los expansores, las resistencias y dos horas de soldadura. Y te deja mostrar estados por color, que con LEDs comunes no podés.

---

## Qué significa cada color

| Color | Estado del compartimento |
| :-: | :-: |
| Apagado | Vacío o ya pasó el día |
| Verde tenue | Cargado, pendiente para más adelante |
| Rojo parpadeando | **Tomar ahora** |
| Azul | Confirmada hoy |
| Amarillo | Venció sin confirmar |

---

## Componentes

| Componente | Cant. | Notas |
| :-: | :-: | :-: |
| Tira WS2812B de 30 LEDs | 1 | 30 LEDs/metro o 60 LEDs/metro cortada |
| Resistencia 330 Ω | 1 | En la línea de datos, protege el primer LED |
| Capacitor 1000µF 6.3V | 1 | Entre 5V y GND, estabiliza el arranque |
| Transistor MOSFET IRLZ44N | 1 | **Corta la alimentación de la tira cuando duerme** |

Los últimos dos son importantes y se olvidan siempre. Sin el capacitor, el primer LED se puede quemar al encender. Sin el MOSFET, la tira consume ~30 mA las 24 horas aunque esté "apagada".

---

## Conexiones

| Tira WS2812B | Va a |
| :-: | :-: |
| DIN (datos) | GPIO 4 con resistencia de 330 Ω en serie |
| 5V | Drenador del MOSFET (que va a 5V) |
| GND | GND común |

| MOSFET IRLZ44N | Va a |
| :-: | :-: |
| Compuerta (gate) | GPIO 5 |
| Drenador (drain) | 5V de la tira |
| Fuente (source) | GND |

---

## Código

Instalar la librería **Adafruit NeoPixel**.

```cpp
/* ============================================================
   PASTIYA - 30 compartimentos con tira WS2812B
   ============================================================ */

#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <Adafruit_NeoPixel.h>

#define PIN_TIRA      4
#define PIN_ENERGIA   5     // MOSFET que alimenta la tira
#define CANT_LEDS     30

Adafruit_NeoPixel tira(CANT_LEDS, PIN_TIRA, NEO_GRB + NEO_KHZ800);
LiquidCrystal_I2C lcd(0x27, 16, 2);

const int PIN_BUZZER = 33;
const int PIN_OK     = 32;
const int PIN_SIL    = 35;

const unsigned long MS_VENTANA = 15000;
const uint8_t BRILLO = 40;          // de 0 a 255, bajo para ahorrar bateria

// --- ESTADOS ---
enum Estado { VACIO, CARGADO, AHORA, TOMADA, VENCIDA };

struct Compartimento {
  int    hora;
  int    minuto;
  char   med[16];
  Estado estado;
};

Compartimento comp[CANT_LEDS];

int  activo  = -1;
bool sonando = false;
unsigned long tInicio = 0;

int horaSim = 7, minSim = 58;
int ultimoMin = -1;
unsigned long tTick = 0;
const unsigned long MS_POR_MINUTO = 400;


void setup() {
  Serial.begin(115200);
  delay(300);

  pinMode(PIN_ENERGIA, OUTPUT);
  digitalWrite(PIN_ENERGIA, HIGH);      // enciende la tira

  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_OK,  INPUT_PULLUP);
  pinMode(PIN_SIL, INPUT_PULLUP);

  tira.begin();
  tira.setBrightness(BRILLO);
  tira.clear();
  tira.show();

  lcd.init();
  lcd.backlight();

  cargarEjemplo();
  pintarTira();

  Serial.println();
  Serial.println("=== PASTIYA 30 compartimentos ===");
  mostrar("Sin pendientes");
}


void cargarEjemplo() {
  // Todos vacios por defecto
  for (int i = 0; i < CANT_LEDS; i++) {
    comp[i].estado = VACIO;
    comp[i].hora = -1;
  }

  // Ejemplo: 3 tomas por dia durante 10 dias
  const char* meds[3] = {"Enalapril", "Metformina", "Atorvastatina"};
  int horas[3] = {8, 14, 20};

  int idx = 0;
  for (int dia = 0; dia < 10 && idx < CANT_LEDS; dia++) {
    for (int t = 0; t < 3 && idx < CANT_LEDS; t++) {
      comp[idx].hora   = horas[t];
      comp[idx].minuto = 0;
      strncpy(comp[idx].med, meds[t], 15);
      comp[idx].estado = CARGADO;
      idx++;
    }
  }
}


void loop() {
  reloj();
  chequearAlarmas();
  botones();
  vencimiento();
  parpadeo();
}


void reloj() {
  if (millis() - tTick < MS_POR_MINUTO) return;
  tTick = millis();

  minSim++;
  if (minSim >= 60) { minSim = 0; horaSim++; }
  if (horaSim >= 24) {
    horaSim = 0;
    Serial.println(">> Nuevo dia");
  }

  if (minSim != ultimoMin) {
    ultimoMin = minSim;
    if (activo < 0) mostrar("Sin pendientes");
  }
}


void chequearAlarmas() {
  if (activo >= 0) return;
  for (int i = 0; i < CANT_LEDS; i++) {
    if (comp[i].estado == CARGADO && comp[i].hora == horaSim && comp[i].minuto == minSim) {
      disparar(i);
      return;
    }
  }
}


void disparar(int i) {
  activo  = i;
  sonando = true;
  tInicio = millis();
  comp[i].estado = AHORA;

  hora();
  Serial.print("ALARMA - compartimento ");
  Serial.print(i + 1);
  Serial.print(" - ");
  Serial.println(comp[i].med);

  chatbot("Es hora de tomar ", comp[i].med);
  mostrar(comp[i].med);
  pintarTira();
}


void botones() {
  static unsigned long t = 0;
  if (millis() - t < 250) return;

  if (digitalRead(PIN_OK) == LOW)  { t = millis(); confirmar(); }
  else if (digitalRead(PIN_SIL) == LOW) { t = millis(); silenciar(); }
}


void confirmar() {
  if (activo < 0) { mostrar("Sin pendientes"); return; }

  comp[activo].estado = TOMADA;
  chatbot("Toma confirmada: ", comp[activo].med);

  noTone(PIN_BUZZER);
  sonando = false;
  activo  = -1;

  pintarTira();
  mostrar("Toma registrada");
}


void silenciar() {
  if (!sonando) return;
  sonando = false;
  noTone(PIN_BUZZER);
  pintarTira();
  hora();
  Serial.println("Alarma silenciada, el LED sigue en rojo");
}


void vencimiento() {
  if (activo < 0) return;
  if (millis() - tInicio < MS_VENTANA) return;

  comp[activo].estado = VENCIDA;
  chatbot("SIN CONFIRMAR: ", comp[activo].med);
  hora();
  Serial.println("La toma no fue confirmada a tiempo");

  noTone(PIN_BUZZER);
  sonando = false;
  activo  = -1;

  pintarTira();
  mostrar("Sin confirmar");
}


/* ---------- TIRA DE LEDS ---------- */
void pintarTira() {
  for (int i = 0; i < CANT_LEDS; i++) {
    uint32_t color;
    switch (comp[i].estado) {
      case CARGADO: color = tira.Color(0, 40, 0);    break;   // verde tenue
      case AHORA:   color = tira.Color(255, 0, 0);   break;   // rojo
      case TOMADA:  color = tira.Color(0, 0, 120);   break;   // azul
      case VENCIDA: color = tira.Color(255, 140, 0); break;   // amarillo
      default:      color = 0;                       break;   // apagado
    }
    tira.setPixelColor(i, color);
  }
  tira.show();
}


void parpadeo() {
  if (!sonando || activo < 0) return;

  static unsigned long t = 0;
  static bool on = false;
  if (millis() - t < 500) return;
  t = millis();

  on = !on;
  tira.setPixelColor(activo, on ? tira.Color(255, 0, 0) : 0);
  tira.show();

  if (on) tone(PIN_BUZZER, 2000, 200);
}


/* ---------- PANTALLA ---------- */
void mostrar(const char* msg) {
  lcd.clear();
  lcd.setCursor(0, 0);
  if (horaSim < 10) lcd.print('0');
  lcd.print(horaSim);
  lcd.print(':');
  if (minSim < 10) lcd.print('0');
  lcd.print(minSim);

  if (activo >= 0) {
    lcd.print("  COMP ");
    lcd.print(activo + 1);
  }

  lcd.setCursor(0, 1);
  lcd.print(msg);
}


void hora() {
  Serial.print("[");
  if (horaSim < 10) Serial.print('0');
  Serial.print(horaSim);
  Serial.print(':');
  if (minSim < 10) Serial.print('0');
  Serial.print(minSim);
  Serial.print("] ");
}


void chatbot(const char* prefijo, const char* med) {
  hora();
  Serial.print(">> MENSAJE al cuidador: ");
  Serial.print(prefijo);
  Serial.println(med);
}
```

---

## diagram.json para Wokwi

```json
{
  "version": 1,
  "author": "Pastiya",
  "editor": "wokwi",
  "parts": [
    { "type": "board-esp32-devkit-c-v4", "id": "esp", "top": 0, "left": 0, "attrs": {} },
    { "type": "wokwi-neopixel-canvas", "id": "tira", "top": -180, "left": 180,
      "attrs": { "rows": "5", "cols": "6", "pixelSize": "16" } },
    { "type": "wokwi-lcd1602", "id": "lcd", "top": 150, "left": 200,
      "attrs": { "pins": "i2c", "background": "green" } },
    { "type": "wokwi-buzzer", "id": "bz", "top": 280, "left": 180, "attrs": { "volume": "0.1" } },
    { "type": "wokwi-pushbutton", "id": "btnOk", "top": 280, "left": 320,
      "attrs": { "color": "green", "label": "CONFIRMAR" } },
    { "type": "wokwi-pushbutton", "id": "btnSil", "top": 340, "left": 320,
      "attrs": { "color": "red", "label": "SILENCIAR" } }
  ],
  "connections": [
    [ "esp:4", "tira:DIN", "green", [] ],
    [ "esp:5V", "tira:VDD", "red", [] ],
    [ "esp:GND.1", "tira:VSS", "black", [] ],

    [ "esp:21", "lcd:SDA", "green", [] ],
    [ "esp:22", "lcd:SCL", "green", [] ],
    [ "esp:5V", "lcd:VCC", "red", [] ],
    [ "esp:GND.1", "lcd:GND", "black", [] ],

    [ "esp:33", "bz:1", "purple", [] ],
    [ "bz:2", "esp:GND.2", "black", [] ],

    [ "esp:32", "btnOk:1.l", "blue", [] ],
    [ "btnOk:2.l", "esp:GND.2", "black", [] ],
    [ "esp:35", "btnSil:1.l", "red", [] ],
    [ "btnSil:2.l", "esp:GND.3", "black", [] ]
  ]
}
```

En Wokwi el componente se llama **NeoPixel Matrix**. Configurado en 5 filas × 6 columnas te da los 30 LEDs en una grilla, que se ve como el pastillero real.

---

## ⚠️ El problema de consumo

Una tira WS2812B consume:

| Situación | Consumo |
| :-: | :-: |
| 30 LEDs en blanco al 100% | **1.800 mA** |
| 30 LEDs en verde tenue (brillo 40) | ~90 mA |
| 1 LED en rojo, resto apagado | ~20 mA |
| "Apagada" pero alimentada | **~30 mA** |

Ese último número es el peligroso: la tira consume 1 mA por LED aunque estén todos apagados, **las 24 horas**. En una batería de 2500 mAh eso son 3 días de autonomía tirados a la basura.

**Por eso va el MOSFET.** El código lo controla con PIN_ENERGIA: antes de dormir, digitalWrite(PIN_ENERGIA, LOW) corta la alimentación de la tira por completo.

**Y el brillo va bajo.** La constante BRILLO = 40 (de 255) es suficiente para ver los colores en interiores y reduce el consumo a una sexta parte. Un adulto mayor no necesita 30 LEDs a máxima potencia en la mesa de luz.

---

## Qué ganás con 30 compartimentos

Con 3 tomas diarias, 30 compartimentos son **10 días de medicación cargados de una sola vez**. Eso es un argumento comercial fuerte: el familiar carga el pastillero cada diez días en vez de todos los días.

Y con los colores, de un vistazo se ve el estado completo del tratamiento: cuántas tomas quedan, cuáles se hicieron y cuáles se saltearon.
