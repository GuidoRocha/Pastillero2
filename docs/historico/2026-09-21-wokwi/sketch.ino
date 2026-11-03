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
