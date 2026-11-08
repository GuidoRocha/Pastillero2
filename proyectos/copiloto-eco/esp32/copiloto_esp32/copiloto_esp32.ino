/*
  Copiloto del auto en un "pendrive": ESP32 + ELM327 Bluetooth + tira de 8 LEDs + buzzer + app del celular.
  Para Adriel, noviembre de 2026. Versión firmware 0.1 (sin probar en auto todavía).

  QUÉ HACE
  - Se alimenta del puerto USB de la radio (solo 5 V; no manda datos por USB).
  - Se conecta por Bluetooth clásico (SPP) al adaptador ELM327 enchufado al OBD-II y le pide, unas 5 veces
    por segundo, revoluciones (010C), velocidad (010D) y acelerador (0111); y más despacio carga (0104),
    temperatura del refrigerante (0105) y caudal de aire MAF (0110). SOLO LECTURA: nunca escribe en la ECU.
  - Aplica las reglas del copiloto (las mismas de copiloto.py / reglas.yaml) según el MODO:
      ECO < AHORRO < CIUDAD < SPORT < CARRERA, de menos a más revoluciones.
  - Feedback: tira WS2812 de 8 LEDs como luz de cambio progresiva (verde -> amarillo -> rojo, y parpadea
    cuando hay que cambiar) + buzzer con un patrón distinto por aviso.
  - Un botón: pulsación larga cambia de modo (queda guardado en memoria), corta silencia el buzzer.
  - Servidor BLE (GATT): una característica notifica cada 200 ms un JSON compacto con
    {rpm, kmh, acel, carga, temp, modo, aviso, luz, n, obd} y otra recibe comandos ("modo:SPORT", etc.).
    La app está en ../app/index.html (Web Bluetooth, Chrome en Android).

  RIESGO CONOCIDO: BLUETOOTH CLÁSICO + BLE A LA VEZ
  El ESP32 original puede usar los dos ("dual mode", pila Bluedroid), pero:
    - Gasta mucha memoria: el binario pasa de 1,5 MB (hace falta la partición "Huge APP (3MB No OTA)") y
      la pila Bluetooth se queda con unos 80 KB de RAM. Queda poco margen; por eso acá no hay Wi-Fi ni
      bibliotecas pesadas (ni ArduinoJson: el JSON se arma a mano).
    - Hay reportes de cortes y reinicios cuando el SPP recibe datos mientras BLE notifica, sobre todo con
      clones de ELM327 lentos. Este código mantiene las notificaciones BLE a 5 por segundo y los mensajes
      cortos para bajar ese riesgo, pero no está garantizado.
  PLAN B SI FALLA: poner FUENTE_ELM327 en 0. Entonces el ESP32 no usa Bluetooth clásico: solo es el
  "tablero" (LEDs + buzzer + BLE) y recibe por la característica de comandos las lecturas que le manda el
  celular en JSON ({"rpm":2500,"kmh":50,"acel":30}). Para eso el celular tiene que leer el ELM327 él mismo:
  con un ELM327 BLE (dicen "Bluetooth 4.0 / BLE") la misma app web podría hacerlo en una versión futura; con
  un ELM327 Bluetooth clásico haría falta una app nativa de Android. El protocolo de comandos ya lo acepta.

  SEGURIDAD
  - Solo comandos de lectura (modo 01). Nunca se mandan comandos de escritura ni se borran fallas.
  - El que decide es el que maneja. La luz y el sonido existen para no mirar pantallas.

  PLACA: "ESP32 Dev Module" (ESP32 original con Bluetooth clásico; NO sirve S2/S3/C3: no tienen BT clásico).
  Partition Scheme: "Huge APP (3MB No OTA/1MB SPIFFS)". Biblioteca: Adafruit NeoPixel (gestor de bibliotecas).
  Probado: compila con el núcleo esp32 de Espressif 3.3.12 (ver LEEME.md). Usá un core 3.x: en el 4.0 (todavía en
  prueba) BluetoothSerial deja de venir por defecto, y el 2.0.x no se probó.
*/

#include <Arduino.h>
#include <Preferences.h>
#include <Adafruit_NeoPixel.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <esp_arduino_version.h>

// =====================================================================================================
// CONFIGURACIÓN: esto es lo que se ajusta al armado y al auto. El resto no hace falta tocarlo.
// =====================================================================================================
#ifndef FUENTE_ELM327
#define FUENTE_ELM327 1          // 1 = lee el auto por el ELM327 Bluetooth. 0 = plan B: lecturas por BLE.
#endif

[[maybe_unused]] static const char *ELM_NOMBRE = "OBDII";     // nombre Bluetooth del adaptador: "OBDII", "OBD-II", "V-LINK", "Vgate"...
[[maybe_unused]] static uint8_t ELM_MAC[6] = {0, 0, 0, 0, 0, 0};  // si no es todo cero, se conecta por MAC (más rápido y seguro)
[[maybe_unused]] static const char *ELM_PIN = "1234";          // PIN del ELM327: casi siempre 1234, a veces 0000 o 6789
static const char *NOMBRE_BLE = "Copiloto";   // así aparece en la app del celular

#define PIN_LEDS      13   // DIN de la tira WS2812 (con resistencia de 330 ohm en serie)
#define NUM_LEDS      8
#define PIN_BUZZER    25   // buzzer piezo pasivo (el que suena distinto según la frecuencia)
#define PIN_BOTON     27   // botón a GND; usa la resistencia interna
#define PIN_LED_PLACA 2    // LED azul de la placa: fijo = leyendo el auto; parpadea = buscando
#define BRILLO        40   // 0..255. Con 40 la tira consume menos de 100 mA y de noche no encandila

#define COMBUSTIBLE_DIESEL 0     // 0 = nafta, 1 = diésel (cambia todos los umbrales de rpm)
#define RPM_CORTE  (COMBUSTIBLE_DIESEL ? 4500 : 6300)  // corte de inyección del auto. Verificalo en el manual.

// Calibración del acelerador: el PID 0111 en muchos autos va de ~15 % (suelto) a ~85 % (a fondo). Mirá los
// valores en la app con el contacto puesto y el motor apagado, y cargalos acá para que 0..100 sea real.
#define ACEL_MIN_PCT 0
#define ACEL_MAX_PCT 100

#define SEGUNDOS_SIN_OBD_PARA_AVISAR 20   // si en este tiempo no se conectó al auto, suena el aviso "sin_obd"
#define MS_ENTRE_NOTIFICACIONES_BLE 200
#define ELM_USAR_SUFIJO_RESPUESTAS 1      // agrega "1" al pedido ("010C1"): el ELM contesta sin esperar otras ECU

// =====================================================================================================
// MODOS Y UMBRALES. Una struct por modo. Los valores iniciales salen de las guías de conducción eficiente
// (ECO/AHORRO), de la experiencia en tráfico (CIUDAD) y del corte del motor (SPORT/CARRERA).
// Se ajustan al auto con los primeros viajes: ver LEEME.md, sección "Ajustar los umbrales".
// =====================================================================================================
enum ModoId : uint8_t { MODO_ECO = 0, MODO_AHORRO, MODO_CIUDAD, MODO_SPORT, MODO_CARRERA, NUM_MODOS };

struct Umbrales {
  const char *nombre;
  uint16_t rpmLuzInicio;   // desde acá la tira empieza a prenderse
  uint16_t rpmSubir;       // tira llena + aviso "subí el cambio". En CARRERA es la luz de cambio, cerca del corte
  uint16_t rpmBajar;       // por debajo de esto con mucho acelerador el motor tironea: "bajá un cambio"
  uint16_t rpmAlto;        // sostenerse por encima con el pedal a fondo: "muchas vueltas" (0 = no avisar)
  uint8_t  acelPocaCarga;  // "subí" solo si el acelerador está por debajo de esto (101 = siempre)
  uint8_t  acelMuchaCarga; // "bajá" solo si el acelerador está por encima de esto
  uint8_t  bruscoPctPorS;  // subida del acelerador más rápida que esto (puntos por segundo) = brusca (0 = no avisar)
  uint16_t ralentiS;       // parado con el motor en marcha más de esto: "apagá el motor" (0 = no avisar)
  uint8_t  velRodarKmh;    // soltar el acelerador por encima de esto se felicita (0 = no)
  uint8_t  repetirS;       // segundos antes de repetir el mismo aviso
  uint8_t  silencioS;      // segundos mínimos entre dos avisos distintos
  uint32_t color;          // color con el que la tira muestra el modo al cambiarlo (0xRRGGBB)
};

#if COMBUSTIBLE_DIESEL
static const Umbrales MODOS[NUM_MODOS] = {
  //  nombre     luzIni subir bajar alto  poca mucha brusco ralenti rodar rep sil  color
  { "ECO",       1100, 1600,  900, 2200,  70,  60,   40,    30,     35,  12,  5,  0x00C800 },
  { "AHORRO",    1300, 2000, 1000, 2600,  70,  60,   60,    60,     40,  12,  5,  0x00C8A0 },
  { "CIUDAD",    1500, 2300, 1000, 2800,  75,  60,   80,    90,      0,  15,  6,  0x0060FF },
  { "SPORT",     2200, 3400, 1400,    0, 101,  70,    0,     0,      0,   2,  1,  0xFF6A00 },
  { "CARRERA",   2300, 4200, 2300,    0, 101,  80,    0,     0,      0,   1,  0,  0xFF0000 },
};
#else
static const Umbrales MODOS[NUM_MODOS] = {
  //  nombre     luzIni subir bajar alto  poca mucha brusco ralenti rodar rep sil  color
  { "ECO",       1500, 2000, 1100, 2800,  70,  60,   40,    30,     35,  12,  5,  0x00C800 },
  { "AHORRO",    1800, 2500, 1200, 3200,  70,  60,   60,    60,     40,  12,  5,  0x00C8A0 },
  { "CIUDAD",    2000, 2800, 1200, 3500,  75,  60,   80,    90,      0,  15,  6,  0x0060FF },
  { "SPORT",     3000, 4500, 1800,    0, 101,  70,    0,     0,      0,   2,  1,  0xFF6A00 },
  { "CARRERA",   3800, 6000, 3000,    0, 101,  80,    0,     0,      0,   1,  0,  0xFF0000 },
};
#endif
// Qué busca cada modo:
//  ECO: máximo ahorro. Cambios muy tempranos, pedal suave, avisa el ralentí a los 30 s, felicita el rodar.
//  AHORRO: los valores de las guías de conducción eficiente (los mismos de reglas.yaml). Equilibrado.
//  CIUDAD: tráfico. Deja estirar un poco más para no quedarse sin fuerza, tolera acelerones para salir, no
//          felicita (sería un loro) y avisa el ralentí recién a los 90 s (semáforos largos).
//  SPORT: la tira es una luz de cambio a 4.500; no juzga el pedal ni el ralentí. Avisa si el motor tironea.
//  CARRERA: objetivo máxima aceleración: la luz de cambio está a 300 rpm del corte, la barra arranca alto
//          para que se lea de reojo, "bajá" si bajás de 3.000 a fondo (fuera del régimen de potencia), y el
//          aviso de CORTE suena en todos los modos a 100 rpm del corte. Parado con el embrague pisado, la
//          barra sirve de tacómetro para la largada.

// =====================================================================================================
// AVISOS. Cada uno tiene un código (el que viaja por BLE y la app convierte en frase y voz) y un sonido.
// =====================================================================================================
enum Aviso : uint8_t {
  AV_NINGUNO = 0, AV_SUBIR, AV_BAJAR, AV_BRUSCO, AV_RODAR, AV_RALENTI, AV_RPM_ALTO, AV_CORTE, AV_FRIO,
  AV_SIN_OBD, AV_OBD_OK, AV_MODO, NUM_AVISOS
};
static const char *AVISO_CODIGO[NUM_AVISOS] = {
  "", "subir_cambio", "bajar_cambio", "brusco", "rodar", "ralenti", "rpm_alto", "corte", "frio",
  "sin_obd", "obd_ok", "modo"
};

struct Paso { uint16_t freq; uint16_t ms; };   // freq 0 = silencio. El último paso tiene ms = 0.
static const Paso PAT_SUBIR[]    = {{1800, 80}, {0, 60}, {1800, 80}, {0, 0}};                     // dos bips agudos
static const Paso PAT_BAJAR[]    = {{600, 150}, {0, 80}, {600, 150}, {0, 0}};                     // dos graves
static const Paso PAT_BRUSCO[]   = {{900, 60}, {0, 40}, {700, 60}, {0, 40}, {500, 80}, {0, 0}};    // bajando
static const Paso PAT_RODAR[]    = {{1200, 70}, {0, 50}, {1600, 90}, {0, 0}};                     // subiendo, alegre
static const Paso PAT_RALENTI[]  = {{700, 300}, {0, 200}, {700, 300}, {0, 0}};                    // dos largos
static const Paso PAT_RPM_ALTO[] = {{1500, 120}, {0, 60}, {1500, 120}, {0, 60}, {1500, 120}, {0, 0}};
static const Paso PAT_CORTE[]    = {{2400, 60}, {0, 30}, {2400, 60}, {0, 30}, {2400, 60}, {0, 30}, {2400, 60}, {0, 0}};
static const Paso PAT_FRIO[]     = {{400, 400}, {0, 0}};
static const Paso PAT_SIN_OBD[]  = {{300, 200}, {0, 100}, {250, 250}, {0, 0}};
static const Paso PAT_OBD_OK[]   = {{1000, 80}, {0, 40}, {1300, 80}, {0, 40}, {1600, 120}, {0, 0}};
static const Paso *PATRONES[NUM_AVISOS] = {
  nullptr, PAT_SUBIR, PAT_BAJAR, PAT_BRUSCO, PAT_RODAR, PAT_RALENTI, PAT_RPM_ALTO, PAT_CORTE, PAT_FRIO,
  PAT_SIN_OBD, PAT_OBD_OK, nullptr  // AV_MODO se arma en el momento: tantos bips como el número de modo
};

// =====================================================================================================
// ESTADO GLOBAL
// =====================================================================================================
struct Lectura {
  uint32_t ms = 0;
  float rpm = 0, kmh = 0, acel = 0, carga = 0, temp = -40, maf = 0;
  bool valida = false;
};
static Lectura lectura;
static bool nuevaLectura = false;

static uint8_t modoActual = MODO_AHORRO;
static bool silenciado = false;
static bool obdOk = false;          // hay lecturas frescas del auto (o del plan B)
static uint32_t msUltimaLectura = 0;
static bool banco = false;          // true: acepta lecturas por BLE/serie aunque haya ELM327 (prueba de banco)
static bool bancoPorBle = false;    // el banco lo prendió el celular: se apaga solo si el BLE se corta o deja de mandar
static uint32_t msUltimaExterna = 0;   // última lectura externa (JSON) recibida; sirve para ese apagado automático
static bool simInterna = false;     // true: genera rpm de mentira para probar la tira sin nada conectado

static Aviso ultimoAviso = AV_NINGUNO;
static uint32_t msUltimoAviso = 0;
static uint16_t numAviso = 0;       // contador: la app lo usa para hablar cada aviso una sola vez

static Preferences prefs;
static Adafruit_NeoPixel tira(NUM_LEDS, PIN_LEDS, NEO_GRB + NEO_KHZ800);

// Comandos que llegan desde BLE (en otra tarea) se guardan acá y se procesan en loop(), para no tocar
// la tira, el buzzer ni la memoria desde la tarea de Bluetooth.
static char comandoPendiente[200];
static volatile bool hayComando = false;

static void logSerie(const char *fmt, ...) {
  char buf[200];
  va_list ap; va_start(ap, fmt); vsnprintf(buf, sizeof buf, fmt, ap); va_end(ap);
  Serial.printf("[%8lu] %s\n", (unsigned long)millis(), buf);
}

// =====================================================================================================
// SONIDO: patrones sin bloquear. tone()/noTone() vienen con el núcleo ESP32.
// =====================================================================================================
static const Paso *patronActual = nullptr;
static uint8_t pasoActual = 0;
static uint32_t msInicioPaso = 0;
static Paso pasosModo[2 * NUM_MODOS + 1];

static void sonar(const Paso *patron) {
  if (silenciado || !patron) return;
  patronActual = patron; pasoActual = 0; msInicioPaso = millis();
  if (patron[0].ms) { if (patron[0].freq) tone(PIN_BUZZER, patron[0].freq); else noTone(PIN_BUZZER); }
}

static void sonarModo(uint8_t modo) {   // modo 0 = 1 bip ... modo 4 = 5 bips
  uint8_t i = 0;
  for (uint8_t k = 0; k <= modo && i < 2 * NUM_MODOS; k++) {
    pasosModo[i++] = {1000, 60};
    pasosModo[i++] = {0, 70};
  }
  pasosModo[i] = {0, 0};
  sonar(pasosModo);
}

static void sonidoLoop() {
  if (!patronActual) return;
  const Paso &p = patronActual[pasoActual];
  if (p.ms == 0) { noTone(PIN_BUZZER); patronActual = nullptr; return; }
  if (millis() - msInicioPaso >= p.ms) {
    pasoActual++; msInicioPaso = millis();
    const Paso &q = patronActual[pasoActual];
    if (q.ms == 0) { noTone(PIN_BUZZER); patronActual = nullptr; return; }
    if (q.freq) tone(PIN_BUZZER, q.freq); else noTone(PIN_BUZZER);
  }
}

// =====================================================================================================
// LEDS: luz de cambio progresiva. Verde abajo, rojo arriba; llena a rpmSubir; parpadea por encima.
// =====================================================================================================
static uint32_t msMostrarModoHasta = 0;   // tras cambiar de modo, la tira muestra su color 1,5 s
static uint32_t msUltimoRefrescoLeds = 0;

static uint32_t colorPosicion(uint8_t i) {   // i = 0 (verde) .. NUM_LEDS-1 (rojo)
  uint16_t hue = (uint16_t)(21845UL - (21845UL * i) / (NUM_LEDS - 1));   // 21845 = verde en escala 0..65535
  return tira.gamma32(tira.ColorHSV(hue, 255, 255));
}

// 0..100: cuánto de la barra está prendida. También viaja por BLE para que la app dibuje lo mismo que la tira.
static uint8_t porcentajeLuz() {
  const Umbrales &u = MODOS[modoActual];
  if (lectura.rpm <= u.rpmLuzInicio) return 0;
  if (lectura.rpm >= u.rpmSubir) return 100;
  return (uint8_t)(100.0f * (lectura.rpm - u.rpmLuzInicio) / (float)(u.rpmSubir - u.rpmLuzInicio));
}

static void ledsLoop() {
  uint32_t ahora = millis();
  if (ahora - msUltimoRefrescoLeds < 25) return;
  msUltimoRefrescoLeds = ahora;
  tira.clear();

  if (ahora < msMostrarModoHasta) {                      // color del modo, entero
    for (uint8_t i = 0; i < NUM_LEDS; i++) tira.setPixelColor(i, MODOS[modoActual].color);
    tira.show(); return;
  }
  if (!obdOk) {                                          // buscando: un punto azul que va y viene
    uint8_t pos = (ahora / 120) % (2 * NUM_LEDS - 2);
    if (pos >= NUM_LEDS) pos = 2 * NUM_LEDS - 2 - pos;
    tira.setPixelColor(pos, 0x0020A0);
    tira.show(); return;
  }
  const Umbrales &u = MODOS[modoActual];
  if (lectura.rpm >= u.rpmSubir) {                       // hay que cambiar: todo parpadea rápido
    bool on = (ahora / 60) % 2 == 0;
    uint32_t c = (lectura.rpm >= RPM_CORTE - 100) ? 0xFFFFFF : (modoActual >= MODO_SPORT ? 0x2040FF : 0xFF0000);
    if (on) for (uint8_t i = 0; i < NUM_LEDS; i++) tira.setPixelColor(i, c);
  } else {
    uint8_t n = (uint8_t)((porcentajeLuz() * NUM_LEDS + 50) / 100);
    for (uint8_t i = 0; i < n && i < NUM_LEDS; i++) tira.setPixelColor(i, colorPosicion(i));
    // avisos recientes se superponen un instante para que se vean de reojo
    uint32_t desde = ahora - msUltimoAviso;
    if (desde < 900 && ultimoAviso == AV_BAJAR && (ahora / 150) % 2 == 0) {
      tira.setPixelColor(0, 0x0000FF); tira.setPixelColor(1, 0x0000FF);
    }
    if (desde < 600 && ultimoAviso == AV_BRUSCO && (ahora / 100) % 2 == 0) {
      for (uint8_t i = 0; i < NUM_LEDS; i++) tira.setPixelColor(i, 0xFF5000);
    }
    if (desde < 700 && ultimoAviso == AV_RODAR) tira.setPixelColor(NUM_LEDS - 1, 0x00FF60);
  }
  tira.show();
}

// =====================================================================================================
// MODO Y MEMORIA
// =====================================================================================================
static void guardarPreferencias() {
  prefs.putUChar("modo", modoActual);
  prefs.putBool("mute", silenciado);
}

static void anunciarAviso(Aviso av);

static void setModo(uint8_t m, bool avisar) {
  if (m >= NUM_MODOS) return;
  modoActual = m;
  guardarPreferencias();
  msMostrarModoHasta = millis() + 1500;
  logSerie("modo: %s", MODOS[m].nombre);
  if (avisar) { sonarModo(m); anunciarAviso(AV_MODO); }
}

static int buscarModo(const String &s) {   // acepta "SPORT", "sport", "3"
  if (s.length() == 1 && isDigit(s[0])) { int i = s[0] - '0'; return i < NUM_MODOS ? i : -1; }
  for (int i = 0; i < NUM_MODOS; i++) if (s.equalsIgnoreCase(MODOS[i].nombre)) return i;
  return -1;
}

// =====================================================================================================
// REGLAS (traducción de la clase Reglas de copiloto.py, con umbrales por modo)
// =====================================================================================================
static uint32_t msAvisoPorTipo[NUM_AVISOS];   // último momento (ms) de cada aviso; 0 = nunca
static uint32_t msCualquierAviso = 0;
static bool tengoPrevia = false;
static float acelPrevia = 0; static uint32_t msPrevia = 0;
static bool parado = false; static uint32_t msParadoDesde = 0;

static bool puede(Aviso av, uint32_t ahora) {
  const Umbrales &u = MODOS[modoActual];
  if (av != AV_CORTE && ahora - msCualquierAviso < (uint32_t)u.silencioS * 1000) return false;
  uint32_t repetir = (av == AV_CORTE) ? 1000 : (av == AV_FRIO ? 60000 : (uint32_t)u.repetirS * 1000);
  if (msAvisoPorTipo[av] > 0 && ahora - msAvisoPorTipo[av] < repetir) return false;
  return true;
}

static void anunciarAviso(Aviso av) {
  uint32_t ahora = millis();
  msAvisoPorTipo[av] = ahora; msCualquierAviso = ahora;
  ultimoAviso = av; msUltimoAviso = ahora; numAviso++;
  if (av == AV_MODO) return;   // el sonido del modo ya se disparó en setModo
  sonar(PATRONES[av]);
  logSerie("aviso: %s (rpm %.0f, %.0f km/h, acel %.0f%%)", AVISO_CODIGO[av], lectura.rpm, lectura.kmh, lectura.acel);
}

static Aviso evaluarReglas(const Lectura &l) {
  const Umbrales &u = MODOS[modoActual];
  uint32_t ahora = l.ms;
  Aviso av = AV_NINGUNO;
  float rpm = l.rpm, kmh = l.kmh, acel = l.acel;

  // 0) corte: en todos los modos, protege el motor
  if (rpm >= RPM_CORTE - 100 && puede(AV_CORTE, ahora)) av = AV_CORTE;
  // 1) aceleración brusca: subida del acelerador por segundo
  if (av == AV_NINGUNO && u.bruscoPctPorS && tengoPrevia && ahora > msPrevia) {
    float tasa = (acel - acelPrevia) * 1000.0f / (float)(ahora - msPrevia);
    if (tasa > u.bruscoPctPorS && acel > 50 && puede(AV_BRUSCO, ahora)) av = AV_BRUSCO;
  }
  // 2) subir el cambio
  if (av == AV_NINGUNO && rpm > u.rpmSubir && acel < u.acelPocaCarga && kmh > 10 && puede(AV_SUBIR, ahora)) av = AV_SUBIR;
  // 3) bajar un cambio: pocas vueltas con mucho pedal, el motor tironea
  if (av == AV_NINGUNO && kmh > 5 && rpm < u.rpmBajar && acel > u.acelMuchaCarga && puede(AV_BAJAR, ahora)) av = AV_BAJAR;
  // 4) muchas vueltas sostenidas con el pedal a fondo
  if (av == AV_NINGUNO && u.rpmAlto && rpm > u.rpmAlto && acel >= u.acelPocaCarga && puede(AV_RPM_ALTO, ahora)) av = AV_RPM_ALTO;
  // 5) dejar rodar: soltó el acelerador a velocidad
  if (av == AV_NINGUNO && u.velRodarKmh && tengoPrevia && acelPrevia > 15 && acel < 3 && kmh > u.velRodarKmh && puede(AV_RODAR, ahora)) av = AV_RODAR;
  // 6) ralentí: detenido con el motor en marcha
  if (kmh < 2 && rpm > 300) {
    if (!parado) { parado = true; msParadoDesde = ahora; }
    else if (u.ralentiS && ahora - msParadoDesde > (uint32_t)u.ralentiS * 1000 && av == AV_NINGUNO && puede(AV_RALENTI, ahora)) av = AV_RALENTI;
  } else parado = false;
  // 7) motor frío exigido (la temperatura llega más despacio; -40 = todavía no se leyó)
  if (av == AV_NINGUNO && l.temp > -40 && l.temp < 60 && rpm > 3500 && puede(AV_FRIO, ahora)) av = AV_FRIO;

  tengoPrevia = true; acelPrevia = acel; msPrevia = ahora;
  return av;
}

[[maybe_unused]] static float normalizarAcel(float cruda) {
  float v = (cruda - ACEL_MIN_PCT) * 100.0f / (float)(ACEL_MAX_PCT - ACEL_MIN_PCT);
  return v < 0 ? 0 : (v > 100 ? 100 : v);
}

// =====================================================================================================
// OBD por ELM327 (Bluetooth clásico)
// =====================================================================================================
#if FUENTE_ELM327
#include <BluetoothSerial.h>
static BluetoothSerial SerialBT;
static bool btIniciado = false;

enum EstadoObd : uint8_t { OBD_SIN_BT, OBD_CONECTANDO, OBD_INICIANDO, OBD_LEYENDO };
static EstadoObd estadoObd = OBD_SIN_BT;
static uint32_t msProximoIntento = 0;
static uint8_t erroresSeguidos = 0;
static bool usarSufijo = ELM_USAR_SUFIJO_RESPUESTAS;

struct CmdInit { const char *cmd; uint16_t timeoutMs; };
// ATZ reinicia; ATE0 sin eco; ATL0 sin saltos de línea; ATS0 sin espacios; ATH0 sin cabeceras;
// ATSP0 protocolo automático; ATAT1 tiempos adaptativos; 0100 fuerza la búsqueda de protocolo (tarda).
static const CmdInit INIT[] = {
  {"ATZ", 3000}, {"ATE0", 1500}, {"ATL0", 1500}, {"ATS0", 1500}, {"ATH0", 1500}, {"ATSP0", 1500},
  {"ATAT1", 1500}, {"0100", 15000}
};
static const uint8_t NUM_INIT = sizeof(INIT) / sizeof(INIT[0]);
static uint8_t initIdx = 0;

// PIDs. Los "rápidos" se piden en cada ronda; de los "lentos" uno por ronda, rotando.
static const uint8_t PIDS_RAPIDOS[] = {0x0C, 0x0D, 0x11};
static const uint8_t PIDS_LENTOS[]  = {0x04, 0x05, 0x10};
static uint8_t idxRapido = 0, idxLento = 0;
static uint8_t pidEnCurso = 0;
static bool enRonda = false;

// recepción sin bloquear
static char rx[320]; static size_t rxLen = 0;
static uint32_t msEnvio = 0; static uint16_t timeoutActual = 0;
static bool esperando = false;

static void elmEnviar(const char *cmd, uint16_t timeoutMs) {
  while (SerialBT.available()) SerialBT.read();   // descarta basura anterior
  SerialBT.print(cmd); SerialBT.print('\r');
  rxLen = 0; rx[0] = 0; msEnvio = millis(); timeoutActual = timeoutMs; esperando = true;
}

// 0 = esperando, 1 = llegó el prompt '>', -1 = se venció el tiempo (lo que haya en rx igual se analiza)
static int elmPoll() {
  while (SerialBT.available()) {
    char c = (char)SerialBT.read();
    if (c == '>') { rx[rxLen] = 0; esperando = false; return 1; }
    if (c != 0 && rxLen < sizeof(rx) - 1) rx[rxLen++] = c;
  }
  if (millis() - msEnvio > timeoutActual) { rx[rxLen] = 0; esperando = false; return -1; }
  return 0;
}

static void limpiarLinea(const char *src, size_t n, char *dst, size_t cap) {   // sin espacios, en mayúsculas
  size_t j = 0;
  for (size_t i = 0; i < n && j < cap - 1; i++) {
    char c = src[i];
    if (c == ' ' || c == '\t') continue;
    dst[j++] = (char)toupper((unsigned char)c);
  }
  dst[j] = 0;
}

static bool contiene(const char *resp, const char *texto) {   // ignora espacios y mayúsculas
  char limpio[320]; limpiarLinea(resp, strlen(resp), limpio, sizeof limpio);
  char buscado[64]; limpiarLinea(texto, strlen(texto), buscado, sizeof buscado);
  return strstr(limpio, buscado) != nullptr;
}

// Busca en la respuesta una línea con "41" + PID y devuelve los bytes de datos que le siguen.
// Tolera espacios, varias líneas ("SEARCHING...", eco del pedido, cabeceras si ATH0 falló) y mensajes
// como "NO DATA", "STOPPED", "CAN ERROR", "UNABLE TO CONNECT", "?".
static int parsearPid(const char *resp, uint8_t pid, uint8_t *datos, uint8_t maxDatos) {
  char esperado[5]; snprintf(esperado, sizeof esperado, "41%02X", pid);
  const char *p = resp;
  while (*p) {
    const char *fin = p;
    while (*fin && *fin != '\r' && *fin != '\n') fin++;
    char linea[160]; limpiarLinea(p, (size_t)(fin - p), linea, sizeof linea);
    if (linea[0]) {
      const char *pos = strstr(linea, esperado);
      if (pos) {
        pos += 4;
        int n = 0;
        while (pos[0] && pos[1] && n < maxDatos && isxdigit((unsigned char)pos[0]) && isxdigit((unsigned char)pos[1])) {
          char par[3] = {pos[0], pos[1], 0};
          datos[n++] = (uint8_t)strtoul(par, nullptr, 16);
          pos += 2;
        }
        if (n > 0) return n;
      }
    }
    while (*fin == '\r' || *fin == '\n') fin++;
    p = fin;
  }
  return 0;
}

static void aplicarPid(uint8_t pid, const uint8_t *d, int n) {
  switch (pid) {
    case 0x0C: if (n >= 2) lectura.rpm = ((d[0] << 8) | d[1]) / 4.0f; break;
    case 0x0D: if (n >= 1) lectura.kmh = d[0]; break;
    case 0x11: if (n >= 1) lectura.acel = normalizarAcel(d[0] * 100.0f / 255.0f); break;
    case 0x04: if (n >= 1) lectura.carga = d[0] * 100.0f / 255.0f; break;
    case 0x05: if (n >= 1) lectura.temp = (float)d[0] - 40.0f; break;
    case 0x10: if (n >= 2) lectura.maf = ((d[0] << 8) | d[1]) / 100.0f; break;
  }
}

static bool macConfigurada() {
  for (int i = 0; i < 6; i++) if (ELM_MAC[i]) return true;
  return false;
}

static bool conectarBt() {
  if (!btIniciado) {
    if (!SerialBT.begin(NOMBRE_BLE, true)) { logSerie("No pude iniciar Bluetooth clásico"); return false; }
#if ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)
    SerialBT.setPin(ELM_PIN, (uint8_t)strlen(ELM_PIN));
#else
    SerialBT.setPin(ELM_PIN);
#endif
    btIniciado = true;
  }
  logSerie("Buscando ELM327 %s...", macConfigurada() ? "por MAC" : ELM_NOMBRE);
  // Esta llamada BLOQUEA mientras el adaptador no aparece: hasta 32 s por nombre (inquiry de Bluedroid, SCAN_TIMEOUT)
  // o 10 s por MAC (READY_TIMEOUT), y connected(3000) suma hasta 3 s más. Por eso conectarBt() corre en
  // tareaConectar() y no en loop(): configurar ELM_MAC acorta la espera, pero no saca el bloqueo.
  bool ok = macConfigurada() ? SerialBT.connect(ELM_MAC) : SerialBT.connect(String(ELM_NOMBRE));
  if (!ok || !SerialBT.connected(3000)) { SerialBT.disconnect(); logSerie("No se conectó al ELM327"); return false; }
  logSerie("Conectado al ELM327 por Bluetooth");
  return true;
}

// conectarBt() bloquea hasta ~35 s cuando el adaptador no aparece. Corre en una tarea aparte (misma pila de 8 KB que
// loopTask, donde corría antes) para que loop() siga refrescando la tira, el buzzer, el botón y las notificaciones
// BLE mientras tanto. Un solo escritor por variable: la tarea escribe resultadoConexion y tareaBtViva; loop() los lee.
static volatile int8_t resultadoConexion = 0;   // 0 = en curso, 1 = conectó, -1 = falló
static volatile bool tareaBtViva = false;        // true mientras la tarea existe: nunca se crean dos a la vez
static uint32_t msConectandoDesde = 0;
#define MS_TOPE_CONECTANDO 60000                 // tope defensivo por si la tarea no vuelve (lo normal es <= 35 s)

static void tareaConectar(void *) {
  int8_t r = conectarBt() ? 1 : -1;
  tareaBtViva = false;
  resultadoConexion = r;
  vTaskDelete(nullptr);
}

static void pedirSiguientePid() {
  if (!enRonda) { enRonda = true; idxRapido = 0; }
  if (idxRapido < sizeof(PIDS_RAPIDOS)) pidEnCurso = PIDS_RAPIDOS[idxRapido];
  else pidEnCurso = PIDS_LENTOS[idxLento];
  char cmd[8]; snprintf(cmd, sizeof cmd, usarSufijo ? "01%02X1" : "01%02X", pidEnCurso);
  elmEnviar(cmd, 1000);
}

static void cerrarRonda() {
  enRonda = false;
  idxLento = (idxLento + 1) % sizeof(PIDS_LENTOS);
  lectura.ms = millis(); lectura.valida = true;
  msUltimaLectura = lectura.ms;
  if (!banco && !simInterna) nuevaLectura = true;
}

static void reiniciarObd(const char *motivo) {
  logSerie("Reinicio OBD: %s", motivo);
  obdOk = false; esperando = false; enRonda = false; erroresSeguidos = 0;
  estadoObd = OBD_INICIANDO; initIdx = 0; msProximoIntento = millis() + 500;
}

static void obdLoop() {
  uint32_t ahora = millis();
  if (estadoObd != OBD_SIN_BT && estadoObd != OBD_CONECTANDO && btIniciado && !SerialBT.connected()) {
    logSerie("Se cortó el Bluetooth con el ELM327");
    obdOk = false; esperando = false; enRonda = false;
    estadoObd = OBD_SIN_BT; msProximoIntento = ahora + 3000;
  }
  switch (estadoObd) {
    case OBD_SIN_BT:
      if (ahora < msProximoIntento) return;
      if (tareaBtViva) { msProximoIntento = ahora + 5000; return; }   // la tarea anterior sigue colgada: no se crea otra
      resultadoConexion = 0; tareaBtViva = true; msConectandoDesde = ahora;
      if (xTaskCreatePinnedToCore(tareaConectar, "btconn", 8192, nullptr, 1, nullptr, 0) == pdPASS) estadoObd = OBD_CONECTANDO;
      else { tareaBtViva = false; logSerie("No pude crear la tarea de conexión Bluetooth"); msProximoIntento = ahora + 5000; }
      return;

    case OBD_CONECTANDO:   // la tarea está buscando; la tira, el botón, el buzzer y el BLE siguen vivos
      if (resultadoConexion == 0) {
        if (ahora - msConectandoDesde > MS_TOPE_CONECTANDO) {
          logSerie("La conexión Bluetooth no responde hace %u s; vuelvo a esperar", (unsigned)(MS_TOPE_CONECTANDO / 1000));
          estadoObd = OBD_SIN_BT; msProximoIntento = ahora + 5000;
        }
        return;
      }
      if (resultadoConexion > 0) { estadoObd = OBD_INICIANDO; initIdx = 0; msProximoIntento = 0; }
      else { estadoObd = OBD_SIN_BT; msProximoIntento = ahora + 5000; }
      return;

    case OBD_INICIANDO:
      if (!esperando) {
        if (ahora < msProximoIntento) return;
        elmEnviar(INIT[initIdx].cmd, INIT[initIdx].timeoutMs);
        return;
      }
      {
        int r = elmPoll();
        if (r == 0) return;
        const char *cmd = INIT[initIdx].cmd;
        logSerie("%s -> %s", cmd, rx[0] ? rx : (r < 0 ? "(sin respuesta)" : "(vacío)"));
        if (strcmp(cmd, "0100") == 0) {
          if (contiene(rx, "4100")) {
            logSerie("Auto respondiendo. Empiezo a leer.");
            estadoObd = OBD_LEYENDO; erroresSeguidos = 0; enRonda = false;
            obdOk = true; msUltimaLectura = millis();
            anunciarAviso(AV_OBD_OK);
          } else {
            // "UNABLE TO CONNECT" = contacto apagado o protocolo no encontrado. Reintento en 4 s sin repetir ATZ.
            msProximoIntento = millis() + 4000;
          }
        } else if (r < 0 && initIdx == 0) {
          msProximoIntento = millis() + 1000;   // ATZ sin respuesta: el adaptador se está despertando; repito
        } else {
          initIdx++;
          msProximoIntento = millis() + 100;
        }
      }
      return;

    case OBD_LEYENDO:
      if (!esperando) { pedirSiguientePid(); return; }
      {
        int r = elmPoll();
        if (r == 0) return;
        uint8_t d[8];
        int n = parsearPid(rx, pidEnCurso, d, sizeof d);
        if (n > 0) {
          if (!banco && !simInterna) aplicarPid(pidEnCurso, d, n);   // en prueba de banco mandan las lecturas externas
          erroresSeguidos = 0;
          obdOk = true;
        } else {
          erroresSeguidos++;
          if (usarSufijo && contiene(rx, "?")) { usarSufijo = false; logSerie("El adaptador no acepta el sufijo de respuestas; sigo sin él"); }
          if (contiene(rx, "UNABLE") || contiene(rx, "STOPPED") || contiene(rx, "BUS INIT") || contiene(rx, "CAN ERROR") || erroresSeguidos > 12) {
            reiniciarObd(rx[0] ? rx : "muchos errores seguidos");
            return;
          }
          // "NO DATA" en un PID puntual: ese dato no existe en este auto; se sigue con el resto
        }
        // ronda: los 3 rápidos y después un lento; cuando idxRapido llega a 3, pedirSiguientePid() manda el lento
        if (idxRapido < sizeof(PIDS_RAPIDOS)) idxRapido++;
        else cerrarRonda();
      }
      return;
  }
}
#else   // FUENTE_ELM327 == 0: plan B, las lecturas llegan por BLE
static void obdLoop() {}
#endif

// =====================================================================================================
// LECTURAS EXTERNAS (plan B por BLE, prueba de banco) Y SIMULACIÓN INTERNA
// =====================================================================================================
static bool extraerNumero(const char *json, const char *clave, float &out) {
  char patron[24]; snprintf(patron, sizeof patron, "\"%s\"", clave);
  const char *p = strstr(json, patron);
  if (!p) return false;
  p = strchr(p + strlen(patron), ':');
  if (!p) return false;
  out = (float)atof(p + 1);
  return true;
}

static void lecturaExterna(const char *json) {
  float v;
  bool algo = false;
  if (extraerNumero(json, "rpm", v)) { lectura.rpm = v; algo = true; }
  if (extraerNumero(json, "kmh", v)) { lectura.kmh = v; algo = true; }
  if (extraerNumero(json, "acel", v)) { lectura.acel = v; algo = true; }
  if (extraerNumero(json, "carga", v)) lectura.carga = v;
  if (extraerNumero(json, "temp", v)) lectura.temp = v;
  if (!algo) return;
  lectura.ms = millis(); lectura.valida = true; msUltimaLectura = lectura.ms; msUltimaExterna = lectura.ms;
  obdOk = true; nuevaLectura = true;
}

static void simulacionLoop() {   // barrido de rpm para probar la tira y el buzzer sin auto ni celular
  static uint32_t msUltima = 0;
  uint32_t ahora = millis();
  if (ahora - msUltima < 200) return;
  msUltima = ahora;
  float fase = (ahora % 9000) / 9000.0f;                     // 9 s por ciclo
  float rpm = fase < 0.7f ? 900 + (RPM_CORTE - 900) * (fase / 0.7f) : RPM_CORTE - (RPM_CORTE - 1500) * ((fase - 0.7f) / 0.3f);
  lectura.rpm = rpm; lectura.kmh = 15 + rpm / 60.0f; lectura.acel = fase < 0.7f ? 45 : 0;
  lectura.carga = 40; lectura.temp = 85;
  lectura.ms = ahora; lectura.valida = true; msUltimaLectura = ahora;
  obdOk = true; nuevaLectura = true;
}

// =====================================================================================================
// BLE (GATT): servicio del copiloto con estado (JSON), estado corto (15 caracteres hex de ancho fijo) y comandos.
// =====================================================================================================
#define UUID_SERVICIO "c0b1a000-7e5e-4a2c-9d6b-0b1a7e5e0001"
#define UUID_ESTADO   "c0b1a000-7e5e-4a2c-9d6b-0b1a7e5e0002"   // notify + read: JSON
#define UUID_CORTO    "c0b1a000-7e5e-4a2c-9d6b-0b1a7e5e0003"   // notify: 15 chars hex "RRRRKKAAMVLLNNF" = rpm, kmh, acel, modo, aviso, luz, n%256, banderas (1 obd, 2 mute)
#define UUID_COMANDO  "c0b1a000-7e5e-4a2c-9d6b-0b1a7e5e0004"   // write: "modo:SPORT" | "mute:1" | "banco:1" | {"rpm":..}

static BLEServer *servidorBle = nullptr;
static BLECharacteristic *carEstado = nullptr, *carCorto = nullptr, *carComando = nullptr;
static volatile bool clienteBle = false;
static uint32_t msUltimaNotificacion = 0;

class CbServidor : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { clienteBle = true; }
  void onDisconnect(BLEServer *) override { clienteBle = false; BLEDevice::startAdvertising(); }
};

class CbComando : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    if (hayComando) return;   // todavía no se procesó el anterior; este se pierde (la app reintenta)
    String v = String(c->getValue().c_str());
    strncpy(comandoPendiente, v.c_str(), sizeof comandoPendiente - 1);
    comandoPendiente[sizeof comandoPendiente - 1] = 0;
    hayComando = true;
  }
};

static void bleIniciar() {
  BLEDevice::init(NOMBRE_BLE);
  BLEDevice::setMTU(185);   // Chrome en Android pide un MTU grande; con 23 el JSON se cortaría (por eso existe "corto")
  servidorBle = BLEDevice::createServer();
  servidorBle->setCallbacks(new CbServidor());
  BLEService *svc = servidorBle->createService(UUID_SERVICIO);
  carEstado = svc->createCharacteristic(UUID_ESTADO, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  carEstado->addDescriptor(new BLE2902());
  carCorto = svc->createCharacteristic(UUID_CORTO, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  carCorto->addDescriptor(new BLE2902());
  carComando = svc->createCharacteristic(UUID_COMANDO, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  carComando->setCallbacks(new CbComando());
  svc->start();
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(UUID_SERVICIO);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
  logSerie("BLE anunciando como %s", NOMBRE_BLE);
}

static size_t armarJson(char *buf, size_t cap) {
  // El aviso viaja 1,5 s después de ocurrir (varias notificaciones) con su número, así la app no pierde ninguno
  bool avisoVigente = ultimoAviso != AV_NINGUNO && millis() - msUltimoAviso < 1500;
  return (size_t)snprintf(buf, cap,
    "{\"rpm\":%d,\"kmh\":%d,\"acel\":%d,\"carga\":%d,\"temp\":%d,\"modo\":\"%s\",\"aviso\":\"%s\",\"luz\":%d,\"n\":%u,\"obd\":%d,\"mute\":%d}",
    (int)lectura.rpm, (int)lectura.kmh, (int)lectura.acel, (int)lectura.carga, (int)lectura.temp,
    MODOS[modoActual].nombre, avisoVigente ? AVISO_CODIGO[ultimoAviso] : "", porcentajeLuz(), numAviso, obdOk ? 1 : 0, silenciado ? 1 : 0);
}

static void bleLoop() {
  if (!clienteBle) return;
  uint32_t ahora = millis();
  if (ahora - msUltimaNotificacion < MS_ENTRE_NOTIFICACIONES_BLE) return;
  msUltimaNotificacion = ahora;
  char json[200];
  size_t n = armarJson(json, sizeof json);
  carEstado->setValue((uint8_t *)json, n);
  carEstado->notify();
  // Formato corto para celulares con MTU de 23 (20 bytes útiles): hex de ancho fijo, SIEMPRE 15 caracteres.
  // RRRR KK AA M V LL NN F = rpm (4), km/h (2), acelerador (2), modo (1), aviso (1), luz (2), n%256 (2), banderas (1:
  // obd, 2: buzzer silenciado). Antes era CSV cortado a 20 bytes y con rpm de 4 cifras + luz 100 perdía la última
  // cifra de n: la app leía dos números distintos para el mismo aviso y lo hablaba dos veces.
  char corto[16];
  bool avisoVigente = ultimoAviso != AV_NINGUNO && ahora - msUltimoAviso < 1500;
  auto tope = [](float v, unsigned maxi) -> unsigned { return v < 0 ? 0u : (v > maxi ? maxi : (unsigned)v); };
  int m = snprintf(corto, sizeof corto, "%04X%02X%02X%X%X%02X%02X%X", tope(lectura.rpm, 0xFFFF), tope(lectura.kmh, 0xFF),
                   tope(lectura.acel, 100), (unsigned)modoActual, avisoVigente ? (unsigned)ultimoAviso : 0u,
                   (unsigned)porcentajeLuz(), (unsigned)(numAviso % 256), (obdOk ? 1u : 0u) | (silenciado ? 2u : 0u));
  if (m < 0 || m >= (int)sizeof corto) m = sizeof corto - 1;
  carCorto->setValue((uint8_t *)corto, (size_t)m);
  carCorto->notify();
}

// =====================================================================================================
// COMANDOS (desde BLE o desde el monitor serie)
// =====================================================================================================
static void imprimirEstado() {
  char json[200]; armarJson(json, sizeof json);
  Serial.println(json);
}

static void procesarComando(const char *cmdCrudo, const char *origen) {
  String cmd = String(cmdCrudo); cmd.trim();
  if (cmd.length() == 0) return;
  if (cmd[0] == '{') {
#if FUENTE_ELM327
    if (!banco) { logSerie("Lectura por %s ignorada: mandá 'banco:1' para usarla", origen); return; }
#endif
    lecturaExterna(cmd.c_str());
    return;
  }
  int sep = cmd.indexOf(':');
  String clave = sep > 0 ? cmd.substring(0, sep) : cmd;
  String valor = sep > 0 ? cmd.substring(sep + 1) : "";
  clave.toLowerCase(); valor.trim();
  if (clave == "modo") {
    int m = buscarModo(valor);
    if (m >= 0) setModo((uint8_t)m, true); else logSerie("modo desconocido: %s", valor.c_str());
  } else if (clave == "mute") {
    silenciado = valor == "1" || valor.equalsIgnoreCase("si");
    if (silenciado) { noTone(PIN_BUZZER); patronActual = nullptr; }
    guardarPreferencias(); logSerie("buzzer %s", silenciado ? "silenciado" : "activo");
  } else if (clave == "banco") {
    banco = valor == "1"; if (!banco) obdOk = false;
    bancoPorBle = banco && strcmp(origen, "ble") == 0;   // prendido desde el celular: se apaga solo si el BLE se cae
    msUltimaExterna = millis();
    logSerie("modo banco %s", banco ? "ON: acepto lecturas por BLE/serie" : "OFF");
  } else if (clave == "sim") {
    simInterna = valor != "0"; if (!simInterna) obdOk = false;
    logSerie("simulación interna %s", simInterna ? "ON" : "OFF");
  } else if (clave == "estado") {
    imprimirEstado();
  } else if (clave == "ayuda" || clave == "?") {
    Serial.println("comandos: modo:ECO|AHORRO|CIUDAD|SPORT|CARRERA|0-4  mute:0|1  banco:0|1  sim:0|1  estado  {\"rpm\":2500,\"kmh\":50,\"acel\":30}");
  } else {
    logSerie("comando desconocido (%s): %s", origen, cmd.c_str());
  }
}

static void serialLoop() {
  static char linea[200]; static size_t n = 0;
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') { if (n) { linea[n] = 0; procesarComando(linea, "serie"); n = 0; } }
    else if (n < sizeof linea - 1) linea[n++] = c;
  }
}

// =====================================================================================================
// BOTÓN: corto = silenciar/activar buzzer; largo (0,8 s) = siguiente modo
// =====================================================================================================
static void botonLoop() {
  static bool apretado = false; static uint32_t msApretado = 0; static bool largoHecho = false;
  static uint32_t msUltimoCambio = 0;
  bool ahoraApretado = digitalRead(PIN_BOTON) == LOW;
  uint32_t ahora = millis();
  if (ahoraApretado != apretado && ahora - msUltimoCambio > 40) {   // antirrebote
    apretado = ahoraApretado; msUltimoCambio = ahora;
    if (apretado) { msApretado = ahora; largoHecho = false; }
    else if (!largoHecho) {
      silenciado = !silenciado;
      if (silenciado) { noTone(PIN_BUZZER); patronActual = nullptr; }
      else { sonar(PAT_RODAR); }
      guardarPreferencias(); logSerie("buzzer %s", silenciado ? "silenciado" : "activo");
    }
  }
  if (apretado && !largoHecho && ahora - msApretado > 800) {
    largoHecho = true;
    setModo((modoActual + 1) % NUM_MODOS, true);
  }
}

// =====================================================================================================
// SETUP Y LOOP
// =====================================================================================================
void setup() {
  Serial.begin(115200);
  delay(200);
  pinMode(PIN_BOTON, INPUT_PULLUP);
  pinMode(PIN_LED_PLACA, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  tira.begin(); tira.setBrightness(BRILLO); tira.clear(); tira.show();

  prefs.begin("copiloto", false);
  modoActual = prefs.getUChar("modo", MODO_AHORRO);
  if (modoActual >= NUM_MODOS) modoActual = MODO_AHORRO;
  silenciado = prefs.getBool("mute", false);

  logSerie("Copiloto ESP32 v0.1. Modo %s. Buzzer %s. Fuente: %s. Corte %d rpm.", MODOS[modoActual].nombre,
      silenciado ? "silenciado" : "activo", FUENTE_ELM327 ? "ELM327 Bluetooth" : "BLE (plan B)", RPM_CORTE);

  for (uint8_t i = 0; i < NUM_LEDS; i++) { tira.setPixelColor(i, colorPosicion(i)); tira.show(); delay(40); }   // autotest
  delay(200); tira.clear(); tira.show();
  msMostrarModoHasta = millis() + 1000;
  sonarModo(modoActual);

  bleIniciar();
  Serial.println("Escribí 'ayuda' en el monitor serie para ver los comandos.");
}

void loop() {
  uint32_t ahora = millis();
  botonLoop();
  serialLoop();
  if (hayComando) { procesarComando(comandoPendiente, "ble"); hayComando = false; }
  // El banco prendido desde el celular se apaga solo si el BLE se corta o si la app deja de mandar lecturas 3 s
  // (pantalla bloqueada, Chrome cerrado): si no, el ESP32 seguiría ignorando el auto real hasta reiniciarlo.
  // El banco prendido por el monitor serie no se toca: ahí nunca hay celular.
  if (banco && bancoPorBle && (!clienteBle || ahora - msUltimaExterna > 3000)) {
    banco = false; bancoPorBle = false; obdOk = false;
    logSerie("modo banco OFF: %s", clienteBle ? "la app dejó de mandar lecturas" : "se cortó el BLE");
  }

  if (simInterna) simulacionLoop();
  else obdLoop();

  // sin lecturas frescas: se apaga la barra y, una vez, suena el aviso
  if (obdOk && ahora - msUltimaLectura > 5000) { obdOk = false; logSerie("Sin lecturas hace 5 s"); }
  static bool avisadoSinObd = false;
  if (!obdOk && !avisadoSinObd && ahora > (uint32_t)SEGUNDOS_SIN_OBD_PARA_AVISAR * 1000) { avisadoSinObd = true; anunciarAviso(AV_SIN_OBD); }
  if (obdOk) avisadoSinObd = false;

  if (nuevaLectura) {
    nuevaLectura = false;
    Aviso av = evaluarReglas(lectura);
    if (av != AV_NINGUNO) anunciarAviso(av);
  }

  ledsLoop();
  sonidoLoop();
  bleLoop();
  digitalWrite(PIN_LED_PLACA, obdOk ? HIGH : ((ahora / 500) % 2));
  delay(1);
}
