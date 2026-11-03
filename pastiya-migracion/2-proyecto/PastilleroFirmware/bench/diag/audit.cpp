// Auditoría autónoma del armado real (docs/bench.md, B0-A). Ver audit.h.
//
// Seguridad eléctrica (revisada contra el core 3.1.2):
// - D0 (GPIO16) nunca se maneja como salida: con el jumper D0-RST puesto, ponerlo en bajo resetea
//   la placa, y sin la resistencia en D4 no vuelve a arrancar. Su pull-down solo se usa ~1 ms.
// - RX (GPIO3) no se toca: lo maneja el CH340. TX (GPIO1) solo es candidato de I2C con la consola
//   apagada unos segundos.
// - Un pin que leído mientras se lo maneja contradice la salida (unido a VCC o a masa) no se vuelve
//   a manejar contra ese riel en las pruebas de enlace.
// - Antes de cada prueba que sostiene una salida se imprime cuál es: si la placa se reinicia ahí,
//   ese pin está unido a RST o a D0 con el jumper.
// - Después de manejar un pin se deja su latch de salida en 0: el I2C por software del core baja
//   las líneas habilitando la salida y da por hecho que el latch vale 0.
#include "audit.h"

#include <Arduino.h>
#include <Wire.h>

namespace audit {
namespace {

struct Pin {
  uint8_t gpio;
  const char* name;
};

constexpr Pin PINS[] = {{16, "D0"}, {5, "D1"}, {4, "D2"},  {0, "D3"}, {2, "D4"},
                        {14, "D5"}, {12, "D6"}, {13, "D7"}, {15, "D8"}};
constexpr uint8_t PIN_COUNT = sizeof(PINS) / sizeof(PINS[0]);
constexpr uint8_t IDX_D0 = 0;
constexpr uint8_t GPIO_D0 = 16;
constexpr uint8_t GPIO_TX = 1;

// Candidatos de SDA/SCL: todos los manejables salvo D0 (el core no hace I2C en GPIO16) y RX.
constexpr uint8_t I2C_PINS[] = {5, 4, 0, 2, 14, 12, 13, 15};
constexpr uint8_t I2C_PIN_COUNT = sizeof(I2C_PINS) / sizeof(I2C_PINS[0]);
constexpr uint32_t I2C_CLOCK_HZ = 50000;        // lento: tolera cables largos y pull-ups débiles
constexpr uint32_t I2C_STRETCH_LIMIT_US = 2000;  // el core trae 150 ms; el PCF8574 no estira
constexpr uint8_t I2C_ADDR_FIRST = 0x08;
constexpr uint8_t I2C_ADDR_LAST = 0x77;
constexpr uint8_t MAX_ACKS = 6;
constexpr uint8_t ACKS_SDA_STUCK = 8;  // más ACK que esto: SDA no llega a subir, no son dispositivos

constexpr uint16_t NEVER_US = 9999;
constexpr uint16_t EDGE_TIMEOUT_US = 3000;
constexpr uint16_t FAST_US = 50;  // más rápido que esto: hay un pull externo (hasta varios MΩ)
constexpr uint16_t NEVER_CYCLES = 0xFFFF;
constexpr uint32_t PULLUP_WINDOW_CYCLES = 8000;  // 100 µs a 80 MHz
constexpr uint16_t A0_LINK_DELTA = 80;  // cuentas de diferencia para decir que A0 sigue a un pin
constexpr uint8_t CHARACTERIZE_RUNS = 3;

bool isLcdCandidate(uint8_t addr) {
  return (addr >= 0x20 && addr <= 0x27) || (addr >= 0x38 && addr <= 0x3F);  // PCF8574 / 8574A
}

// ---------------------------------------------------------------------------------------------
// Caracterización de un pin

struct Traits {
  int8_t pull;        // con pull-up interno (D0: con pull-down): 1 alto, 0 bajo, -1 cambia
  int8_t flo;         // sin pull interno
  uint16_t riseUs;    // descargado y soltado (sin pull interno): cuánto tarda en leer alto
  uint16_t fallUs;    // cargado y soltado: cuánto tarda en leer bajo
  uint16_t puCycles;  // descargado y con pull-up interno: ciclos de CPU hasta leer alto
  bool tiedHigh;      // manejado en bajo leía alto: unido directo a 5 V / 3V3
  bool tiedLow;       // manejado en alto leía bajo: corto a masa o carga de menos de ~100 Ω
};

int8_t sampleLevel(uint8_t gpio) {
  uint8_t highs = 0;
  for (uint8_t i = 0; i < 32; ++i) {
    highs += digitalRead(gpio) == HIGH ? 1 : 0;
    delayMicroseconds(20);
  }
  return highs == 32 ? 1 : (highs == 0 ? 0 : -1);
}

// Con interrupciones apagadas para que el tiempo sea del pin y no del sistema (como mucho 3 ms).
uint16_t timeUntil(uint8_t gpio, int level) {
  const uint32_t t0 = micros();
  for (;;) {
    const uint32_t dt = micros() - t0;
    if (digitalRead(gpio) == level) return static_cast<uint16_t>(dt);
    if (dt >= EDGE_TIMEOUT_US) return NEVER_US;
  }
}

// Subida con el pull-up interno medida en ciclos (12,5 ns): un pin pelado sube en décimas de µs,
// con un cable de botón tarda más, con un piezo mucho más.
uint16_t pullupCycles(uint8_t gpio) {
  pinMode(gpio, OUTPUT);
  digitalWrite(gpio, LOW);
  delayMicroseconds(5);
  noInterrupts();
  pinMode(gpio, INPUT_PULLUP);
  const uint32_t c0 = ESP.getCycleCount();
  uint32_t dc = 0;
  while ((GPI & (1u << gpio)) == 0) {
    dc = ESP.getCycleCount() - c0;
    if (dc > PULLUP_WINDOW_CYCLES) break;
  }
  interrupts();
  return dc > PULLUP_WINDOW_CYCLES ? NEVER_CYCLES : static_cast<uint16_t>(dc);
}

// Maneja el pin 20 µs al nivel dado y lo suelta; devuelve lo que se leyó mientras se lo manejaba.
int drivePulse(uint8_t gpio, int level) {
  pinMode(gpio, OUTPUT);
  digitalWrite(gpio, level);
  delayMicroseconds(5);
  const int read = digitalRead(gpio);
  delayMicroseconds(15);
  return read;
}

void releasePin(uint8_t gpio) {
  pinMode(gpio, INPUT);
  if (gpio != GPIO_D0) digitalWrite(gpio, LOW);  // solo el latch: el pin ya es entrada
}

void allInput() {
  for (const Pin& p : PINS) releasePin(p.gpio);
}

void allPullup() {
  for (const Pin& p : PINS) {
    if (p.gpio == GPIO_D0) {
      pinMode(p.gpio, INPUT);
    } else {
      pinMode(p.gpio, INPUT_PULLUP);
      digitalWrite(p.gpio, LOW);
    }
  }
}

Traits characterizeOnce(uint8_t gpio) {
  Traits t{};
  if (gpio == GPIO_D0) {
    pinMode(gpio, INPUT_PULLDOWN_16);
    delayMicroseconds(300);
    t.pull = sampleLevel(gpio);
    pinMode(gpio, INPUT);
    delayMicroseconds(300);
    t.flo = sampleLevel(gpio);
    t.riseUs = t.fallUs = NEVER_US;
    t.puCycles = NEVER_CYCLES;
    return t;
  }
  pinMode(gpio, INPUT_PULLUP);
  delayMicroseconds(300);
  t.pull = sampleLevel(gpio);
  pinMode(gpio, INPUT);
  delayMicroseconds(300);
  t.flo = sampleLevel(gpio);

  t.tiedHigh = drivePulse(gpio, LOW) == HIGH;
  noInterrupts();
  pinMode(gpio, INPUT);
  t.riseUs = timeUntil(gpio, HIGH);
  interrupts();

  t.tiedLow = drivePulse(gpio, HIGH) == LOW;
  noInterrupts();
  pinMode(gpio, INPUT);
  t.fallUs = timeUntil(gpio, LOW);
  interrupts();
  digitalWrite(gpio, LOW);

  t.puCycles = pullupCycles(gpio);
  releasePin(gpio);
  return t;
}

template <typename T>
T median3(T a, T b, T c) {
  if (a > b) {
    const T tmp = a;
    a = b;
    b = tmp;
  }
  if (b > c) b = c;
  return a > b ? a : b;
}

int8_t vote(int8_t a, int8_t b, int8_t c) { return (a == b || a == c) ? a : (b == c ? b : -1); }

// Tres corridas: mayoría para los niveles, mediana para los tiempos, cualquiera para las uniones.
Traits characterize(uint8_t gpio) {
  Traits r[CHARACTERIZE_RUNS];
  for (uint8_t i = 0; i < CHARACTERIZE_RUNS; ++i) {
    allInput();
    delayMicroseconds(200);
    r[i] = characterizeOnce(gpio);
  }
  Traits t{};
  t.pull = vote(r[0].pull, r[1].pull, r[2].pull);
  t.flo = vote(r[0].flo, r[1].flo, r[2].flo);
  t.riseUs = median3(r[0].riseUs, r[1].riseUs, r[2].riseUs);
  t.fallUs = median3(r[0].fallUs, r[1].fallUs, r[2].fallUs);
  t.puCycles = median3(r[0].puCycles, r[1].puCycles, r[2].puCycles);
  t.tiedHigh = r[0].tiedHigh || r[1].tiedHigh || r[2].tiedHigh;
  t.tiedLow = r[0].tiedLow || r[1].tiedLow || r[2].tiedLow;
  return t;
}

uint16_t readA0(uint8_t samples) {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < samples; ++i) {
    sum += analogRead(A0);
    delayMicroseconds(200);
  }
  return static_cast<uint16_t>(sum / samples);
}

// Lectura cualitativa, para que el registro se entienda sin la tabla de umbrales.
const char* describe(uint8_t gpio, const Traits& t) {
  if (gpio == GPIO_D0) return t.pull == 1 ? "algo_lo_sube(jumper_D0-RST?)" : "nada_lo_sube(sin_jumper?)";
  if (t.tiedHigh) return "UNIDO_A_VCC(conector_invertido?)";
  if (t.tiedLow) return "CORTO_A_MASA";
  const bool fastRise = t.riseUs < FAST_US;
  const bool fastFall = t.fallUs < FAST_US;
  if (fastRise) return "pull-up_externo(placa/modulo_I2C)";
  if (fastFall) return "carga_a_masa(LED/pull-down/buzzer/boton_apretado)";
  if (t.pull == 0) return "tirado_a_masa_debil";
  if (t.riseUs != NEVER_US || t.fallUs != NEVER_US) return "flotante_con_fuga(cable_al_aire?)";
  return "flotante(nada/boton_abierto)";
}

void printTraits(const Pin& p, const Traits& t) {
  Serial.printf("AUD|pin|%s|gpio=%u|pull=%d|flot=%d|sube_us=%u|baja_us=%u|pu_ciclos=%u|vcc=%d|masa=%d|lectura=%s\n",
                p.name, p.gpio, t.pull, t.flo, t.riseUs, t.fallUs, t.puCycles, t.tiedHigh ? 1 : 0,
                t.tiedLow ? 1 : 0, describe(p.gpio, t));
}

// ---------------------------------------------------------------------------------------------
// Enlaces entre pines y con A0

void appendName(char* buf, size_t size, const char* name) {
  const size_t len = strlen(buf);
  snprintf(buf + len, size - len, "%s%s", len == 0 ? "" : ",", name);
}

// Fuente en bajo contra el resto con pull-up: detecta cualquier pin unido a la fuente.
void linkLow(uint8_t srcIdx, const Traits* traits) {
  const Pin& src = PINS[srcIdx];
  if (traits[srcIdx].tiedHigh) {
    Serial.printf("AUD|enlace|fuente=%s|modo=bajo|salteado=unido_a_VCC\n", src.name);
    return;
  }
  Serial.printf("AUD|probando|fuente=%s|modo=bajo\n", src.name);
  Serial.flush();
  allPullup();
  delay(2);
  int8_t before[PIN_COUNT];
  for (uint8_t i = 0; i < PIN_COUNT; ++i) before[i] = digitalRead(PINS[i].gpio) == HIGH ? 1 : 0;
  const uint16_t a0Before = readA0(8);

  pinMode(src.gpio, OUTPUT);
  digitalWrite(src.gpio, LOW);
  delayMicroseconds(500);
  int8_t during[PIN_COUNT];
  for (uint8_t i = 0; i < PIN_COUNT; ++i) during[i] = digitalRead(PINS[i].gpio) == HIGH ? 1 : 0;
  const uint16_t a0During = readA0(8);
  pinMode(src.gpio, INPUT_PULLUP);
  allInput();

  char changed[64] = "";
  for (uint8_t i = 0; i < PIN_COUNT; ++i) {
    if (i == srcIdx) continue;
    if (before[i] == 1 && during[i] == 0) appendName(changed, sizeof(changed), PINS[i].name);
  }
  const bool a0Linked = a0Before > a0During + A0_LINK_DELTA;
  Serial.printf("AUD|enlace|fuente=%s|modo=bajo|cambian=%s|a0=%u->%u%s\n", src.name, changed, a0Before, a0During,
                a0Linked ? "|a0_sigue=si" : "");
}

// Fuente en alto contra el resto recién descargado: cuenta solo los pines que pasan de 0 a 1, en
// dos repeticiones. Los que tienen pull-up propio leen alto igual y no cuentan.
void linkHigh(uint8_t srcIdx, const Traits* traits) {
  const Pin& src = PINS[srcIdx];
  if (traits[srcIdx].tiedLow) {
    Serial.printf("AUD|enlace|fuente=%s|modo=alto|salteado=corto_a_masa\n", src.name);
    return;
  }
  Serial.printf("AUD|probando|fuente=%s|modo=alto\n", src.name);
  Serial.flush();
  bool linked[PIN_COUNT];
  for (uint8_t i = 0; i < PIN_COUNT; ++i) linked[i] = true;
  uint16_t a0Before = 0, a0During = 0;
  for (uint8_t rep = 0; rep < 2; ++rep) {
    allInput();
    if (rep == 0) a0Before = readA0(8);
    for (uint8_t i = 0; i < PIN_COUNT; ++i) {
      if (i == srcIdx || PINS[i].gpio == GPIO_D0) continue;
      drivePulse(PINS[i].gpio, LOW);
      releasePin(PINS[i].gpio);
    }
    int8_t before[PIN_COUNT];
    for (uint8_t i = 0; i < PIN_COUNT; ++i) before[i] = digitalRead(PINS[i].gpio) == HIGH ? 1 : 0;
    pinMode(src.gpio, OUTPUT);
    digitalWrite(src.gpio, HIGH);
    delayMicroseconds(100);
    int8_t during[PIN_COUNT];
    for (uint8_t i = 0; i < PIN_COUNT; ++i) during[i] = digitalRead(PINS[i].gpio) == HIGH ? 1 : 0;
    if (rep == 0) a0During = readA0(8);
    drivePulse(src.gpio, LOW);
    releasePin(src.gpio);
    for (uint8_t i = 0; i < PIN_COUNT; ++i) linked[i] = linked[i] && before[i] == 0 && during[i] == 1;
  }
  char changed[64] = "";
  for (uint8_t i = 0; i < PIN_COUNT; ++i) {
    if (i != srcIdx && linked[i]) appendName(changed, sizeof(changed), PINS[i].name);
  }
  const bool a0Linked = a0During > a0Before + A0_LINK_DELTA;
  Serial.printf("AUD|enlace|fuente=%s|modo=alto|cambian=%s|a0=%u->%u%s\n", src.name, changed, a0Before, a0During,
                a0Linked ? "|a0_sigue=si" : "");
  (void)traits;
}

// ---------------------------------------------------------------------------------------------
// I2C en todos los pares

struct PairResult {
  uint8_t sda, scl;
  int8_t idleSda, idleScl;
  bool sdaReleased;  // SDA estaba en bajo y se liberó con pulsos de reloj
  uint8_t ackCount;
  uint8_t acks[MAX_ACKS];
};

void prepareBusPin(uint8_t gpio) {
  pinMode(gpio, INPUT_PULLUP);
  digitalWrite(gpio, LOW);  // latch en 0 para que el I2C pueda bajar la línea
}

void scanPair(uint8_t sda, uint8_t scl, PairResult& r) {
  r = PairResult{};
  r.sda = sda;
  r.scl = scl;
  allInput();
  prepareBusPin(sda);
  prepareBusPin(scl);
  delayMicroseconds(300);
  r.idleSda = digitalRead(sda) == HIGH ? 1 : 0;
  r.idleScl = digitalRead(scl) == HIGH ? 1 : 0;
  if (r.idleScl == 0) return;  // reloj en bajo: no hay bus posible
  Wire.begin(sda, scl);
  Wire.setClock(I2C_CLOCK_HZ);
  Wire.setClockStretchLimit(I2C_STRETCH_LIMIT_US);
  if (r.idleSda == 0) {
    // Un esclavo trabado en medio de un byte sostiene SDA: hasta 20 pulsos de reloj lo sueltan.
    Wire.status();
    delayMicroseconds(100);
    r.sdaReleased = digitalRead(sda) == HIGH;
    if (!r.sdaReleased) return;
  }
  for (uint8_t addr = I2C_ADDR_FIRST; addr <= I2C_ADDR_LAST; ++addr) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      if (r.ackCount < MAX_ACKS) r.acks[r.ackCount] = addr;
      if (r.ackCount < 0xFF) ++r.ackCount;
    }
    yield();
  }
}

const char* gpioName(uint8_t gpio) {
  if (gpio == GPIO_TX) return "TX";
  for (const Pin& p : PINS) {
    if (p.gpio == gpio) return p.name;
  }
  return "?";
}

// Primera dirección que parece el módulo del LCD, o 0. Un par con demasiados ACK no cuenta.
uint8_t lcdAddressOf(const PairResult& r) {
  if (r.ackCount == 0 || r.ackCount > ACKS_SDA_STUCK) return 0;
  for (uint8_t i = 0; i < r.ackCount && i < MAX_ACKS; ++i) {
    if (isLcdCandidate(r.acks[i])) return r.acks[i];
  }
  return 0;
}

void printPair(const char* kind, const PairResult& r) {
  char acks[48] = "";
  for (uint8_t i = 0; i < r.ackCount && i < MAX_ACKS; ++i) {
    const size_t len = strlen(acks);
    snprintf(acks + len, sizeof(acks) - len, "%s0x%02X", i == 0 ? "" : ",", r.acks[i]);
  }
  const char* note = "";
  if (r.idleScl == 0) {
    note = "|nota=scl_en_bajo";
  } else if (r.idleSda == 0) {
    note = r.sdaReleased ? "|nota=sda_trabada_liberada" : "|nota=sda_en_bajo";
  } else if (r.ackCount > ACKS_SDA_STUCK) {
    note = "|nota=sda_no_sube";
  }
  Serial.printf("AUD|%s|sda=%s|scl=%s|reposo=sda%d,scl%d|n=%u|acks=%s%s\n", kind, gpioName(r.sda), gpioName(r.scl),
                r.idleSda, r.idleScl, r.ackCount, acks, note);
}

struct BusHit {
  uint8_t sda = 0, scl = 0, addr = 0;
};

uint16_t scanAllPairs(bool printAll, BusHit& hit) {
  uint16_t pairsWithAck = 0;
  PairResult r;
  for (uint8_t sda : I2C_PINS) {
    for (uint8_t scl : I2C_PINS) {
      if (sda == scl) continue;
      scanPair(sda, scl, r);
      if (printAll || r.ackCount > 0) printPair("i2c", r);
      if (r.ackCount > 0) ++pairsWithAck;
      const uint8_t addr = lcdAddressOf(r);
      if (addr != 0 && hit.addr == 0) {
        hit.sda = sda;
        hit.scl = scl;
        hit.addr = addr;
      }
    }
  }
  allInput();
  return pairsWithAck;
}

// Pares con TX: la consola se apaga mientras tanto y los resultados se imprimen al volver. La PC
// recibe basura durante unos segundos (el tráfico I2C sale por TX).
void scanTxPairs(BusHit& hit) {
  constexpr uint8_t COUNT = I2C_PIN_COUNT * 2;
  PairResult results[COUNT];
  Serial.println("AUD|tx|consola_apagada_unos_segundos");
  Serial.flush();
  delay(20);
  Serial.end();
  uint8_t n = 0;
  for (uint8_t other : I2C_PINS) {
    scanPair(GPIO_TX, other, results[n++]);
    scanPair(other, GPIO_TX, results[n++]);
  }
  allInput();
  pinMode(GPIO_TX, INPUT_PULLUP);
  Serial.begin(115200);
  delay(50);
  Serial.println();
  for (uint8_t i = 0; i < n; ++i) {
    printPair("i2c_tx", results[i]);
    const uint8_t addr = lcdAddressOf(results[i]);
    if (addr != 0 && hit.addr == 0) {
      // Un LCD en TX no se puede usar con la consola prendida: solo se informa.
      Serial.printf("AUD|lcd_en_tx|sda=%s|scl=%s|addr=0x%02X\n", gpioName(results[i].sda), gpioName(results[i].scl),
                    addr);
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Monitoreo de falsos contactos

// Entre rondas: pull-up interno en los pines de botones y del bus (un corto intermitente a masa
// cambia el nivel). D4 no: con el LED queda en ~1,7 V, en la zona donde la lectura es al azar. D5
// queda en bajo: con pull-up el buzzer daría un pitido leve toda la noche.
constexpr uint8_t GLITCH_PINS[] = {0, 4, 5, 12, 13};
constexpr uint8_t GLITCH_COUNT = sizeof(GLITCH_PINS) / sizeof(GLITCH_PINS[0]);
constexpr uint8_t FULL_I2C_EVERY = 10;  // rondas
constexpr uint32_t PULLUP_CHECK_MS = 20;

bool monOn = false;
uint32_t monPeriodMs = 60000;
uint32_t monNextMs = 0;
uint32_t monRound = 0;
uint32_t monStartMs = 0;
bool haveReference = false;
Traits reference[PIN_COUNT];
uint16_t a0Min = 0xFFFF, a0Max = 0;
uint32_t a0Sum = 0, a0Count = 0;
uint32_t a0NextMs = 0;
bool glitchLast[GLITCH_COUNT];
uint16_t glitchCount[GLITCH_COUNT];
uint8_t pairSda = 4, pairScl = 5;  // par que se prueba en cada ronda: el del manual o donde apareció
uint32_t pullupNextMs = 0;
uint16_t pullupFails[PIN_COUNT];

bool sameClass(const Traits& a, const Traits& b) {
  return a.pull == b.pull && a.flo == b.flo && (a.riseUs < FAST_US) == (b.riseUs < FAST_US) &&
         (a.fallUs < FAST_US) == (b.fallUs < FAST_US) && a.tiedHigh == b.tiedHigh && a.tiedLow == b.tiedLow;
}

void classString(const Traits& t, char* out, size_t size) {
  snprintf(out, size, "%d%d%c%c%s", t.pull, t.flo, t.riseUs < FAST_US ? 'S' : 's', t.fallUs < FAST_US ? 'B' : 'b',
           t.tiedHigh ? "V" : (t.tiedLow ? "M" : ""));
}

void armGlitchWatch() {
  restoreDiagPins();
  for (uint8_t i = 0; i < GLITCH_COUNT; ++i) {
    const uint8_t gpio = GLITCH_PINS[i];
    pinMode(gpio, INPUT_PULLUP);
    digitalWrite(gpio, LOW);
    glitchLast[i] = digitalRead(gpio) == HIGH;
  }
}

bool isGlitchPin(uint8_t gpio) {
  for (uint8_t g : GLITCH_PINS) {
    if (g == gpio) return true;
  }
  return false;
}

// Los pines que en la referencia tenían pull-up externo (D3 y, si están, las líneas del LCD): una
// descarga de 2 µs tiene que volver a alto enseguida. Si no vuelve, el pull-up se cortó un momento.
void checkExternalPullups() {
  if (!haveReference) return;
  for (uint8_t i = 0; i < PIN_COUNT; ++i) {
    const uint8_t gpio = PINS[i].gpio;
    // Solo pines que entre rondas quedan con pull-up (así se los devuelve igual que estaban).
    if (!isGlitchPin(gpio) || reference[i].riseUs >= FAST_US) continue;
    pinMode(gpio, OUTPUT);
    digitalWrite(gpio, LOW);
    delayMicroseconds(2);
    noInterrupts();
    pinMode(gpio, INPUT);
    const uint16_t us = timeUntil(gpio, HIGH);
    interrupts();
    if (us >= FAST_US && pullupFails[i] < 0xFFFF) ++pullupFails[i];
    pinMode(gpio, INPUT_PULLUP);
    digitalWrite(gpio, LOW);
  }
}

void monitorRound() {
  ++monRound;
  Traits now[PIN_COUNT];
  for (uint8_t i = 0; i < PIN_COUNT; ++i) now[i] = characterize(PINS[i].gpio);
  allInput();

  char changes[256] = "";
  if (!haveReference) {
    memcpy(reference, now, sizeof(reference));
    haveReference = true;
  } else {
    for (uint8_t i = 0; i < PIN_COUNT; ++i) {
      if (sameClass(reference[i], now[i])) continue;
      char a[16], b[16];
      classString(reference[i], a, sizeof(a));
      classString(now[i], b, sizeof(b));
      const size_t len = strlen(changes);
      snprintf(changes + len, sizeof(changes) - len, "%s%s:%s>%s", len == 0 ? "" : ",", PINS[i].name, a, b);
    }
  }

  // En cada ronda el par donde se espera el LCD; todos los pares cada FULL_I2C_EVERY rondas.
  BusHit hit;
  uint16_t pairsWithAck = 0;
  PairResult r;
  scanPair(pairSda, pairScl, r);
  const uint8_t pairAcks = r.ackCount;
  if (r.ackCount > 0) printPair("mon_i2c", r);
  const uint8_t pairAddr = lcdAddressOf(r);
  if (pairAddr != 0) {
    hit.sda = pairSda;
    hit.scl = pairScl;
    hit.addr = pairAddr;
  }
  if (monRound % FULL_I2C_EVERY == 1) {
    pairsWithAck = scanAllPairs(false, hit);
    if (hit.addr != 0) {
      pairSda = hit.sda;
      pairScl = hit.scl;
    }
  }

  char glitches[64] = "";
  for (uint8_t i = 0; i < GLITCH_COUNT; ++i) {
    appendName(glitches, sizeof(glitches), gpioName(GLITCH_PINS[i]));
    const size_t len = strlen(glitches);
    snprintf(glitches + len, sizeof(glitches) - len, ":%u", glitchCount[i]);
    glitchCount[i] = 0;
  }
  char pullups[64] = "";
  for (uint8_t i = 0; i < PIN_COUNT; ++i) {
    if (pullupFails[i] == 0) continue;
    appendName(pullups, sizeof(pullups), PINS[i].name);
    const size_t len = strlen(pullups);
    snprintf(pullups + len, sizeof(pullups) - len, ":%u", pullupFails[i]);
    pullupFails[i] = 0;
  }
  const uint32_t avg = a0Count > 0 ? a0Sum / a0Count : 0;
  Serial.printf(
      "AUD|mon|ronda=%lu|t_s=%lu|a0=%u/%lu/%u|par=%s/%s:%u|pares_con_ack=%u|cambios=%s|glitches=%s|pullup_cortes=%s\n",
      static_cast<unsigned long>(monRound), static_cast<unsigned long>((millis() - monStartMs) / 1000),
      a0Count > 0 ? a0Min : 0, static_cast<unsigned long>(avg), a0Max, gpioName(pairSda), gpioName(pairScl), pairAcks,
      pairsWithAck, changes, glitches, pullups);
  a0Min = 0xFFFF;
  a0Max = 0;
  a0Sum = a0Count = 0;

  // El LCD antes de armar la vigilancia: su tráfico de inicio no tiene que contar como glitch.
  if (hit.addr != 0) onLcdFound(hit.sda, hit.scl, hit.addr);
  armGlitchWatch();
}

}  // namespace

void run() {
  const uint32_t t0 = millis();
  Serial.printf("AUD|inicio|chip=%06X|reset=%s|t_ms=%lu\n", ESP.getChipId(), ESP.getResetReason().c_str(),
                static_cast<unsigned long>(t0));

  // 1. Características de cada pin, con todos los demás sueltos.
  Traits traits[PIN_COUNT];
  for (uint8_t i = 0; i < PIN_COUNT; ++i) {
    traits[i] = characterize(PINS[i].gpio);
    printTraits(PINS[i], traits[i]);
    yield();
  }
  allInput();
  delay(2);
  const uint16_t a0Free = readA0(16);
  allPullup();
  delay(2);
  const uint16_t a0Pullups = readA0(16);
  allInput();
  Serial.printf("AUD|a0|todos_sueltos=%u|todos_con_pullup=%u\n", a0Free, a0Pullups);

  // 2. LCD en todos los pares (antes que los enlaces: maneja los pines menos tiempo).
  BusHit hit;
  const uint16_t pairsWithAck = scanAllPairs(true, hit);
  Serial.printf("AUD|i2c_resumen|pares_con_ack=%u|lcd=%s\n", pairsWithAck, hit.addr != 0 ? "si" : "no");
  scanTxPairs(hit);

  // 3. Enlaces: cada pin en bajo y en alto contra el resto. Lo último porque sostiene salidas
  //    cientos de microsegundos.
  for (uint8_t i = 0; i < PIN_COUNT; ++i) {
    if (i == IDX_D0) continue;
    linkLow(i, traits);
    linkHigh(i, traits);
    yield();
  }
  Serial.printf("AUD|d0|pull_down=%d|suelto=%d|%s\n", traits[IDX_D0].pull, traits[IDX_D0].flo,
                describe(GPIO_D0, traits[IDX_D0]));

  allInput();
  restoreDiagPins();
  if (hit.addr != 0) {
    pairSda = hit.sda;
    pairScl = hit.scl;
    onLcdFound(hit.sda, hit.scl, hit.addr);
  }
  Serial.printf("AUD|fin|dur_ms=%lu\n", static_cast<unsigned long>(millis() - t0));
}

void monitorStart(uint32_t periodS) {
  monPeriodMs = (periodS < 10 ? 10 : periodS) * 1000UL;
  monOn = true;
  monRound = 0;
  monStartMs = millis();
  monNextMs = millis();
  haveReference = false;
  a0Min = 0xFFFF;
  a0Max = 0;
  a0Sum = a0Count = 0;
  for (uint8_t i = 0; i < GLITCH_COUNT; ++i) glitchCount[i] = 0;
  for (uint8_t i = 0; i < PIN_COUNT; ++i) pullupFails[i] = 0;
  armGlitchWatch();
  Serial.printf("AUD|mon_inicio|periodo_s=%lu\n", static_cast<unsigned long>(monPeriodMs / 1000));
}

void monitorStop() {
  monOn = false;
  restoreDiagPins();
  Serial.println("AUD|mon_fin");
}

bool monitoring() { return monOn; }

void monitorLoop() {
  for (uint8_t i = 0; i < GLITCH_COUNT; ++i) {
    const bool level = digitalRead(GLITCH_PINS[i]) == HIGH;
    if (level != glitchLast[i]) {
      glitchLast[i] = level;
      if (glitchCount[i] < 0xFFFF) ++glitchCount[i];
    }
  }
  const uint32_t now = millis();
  if (static_cast<int32_t>(now - pullupNextMs) >= 0) {
    pullupNextMs = now + PULLUP_CHECK_MS;
    checkExternalPullups();
  }
  if (static_cast<int32_t>(now - a0NextMs) >= 0) {
    a0NextMs = now + 1000;
    const uint16_t v = readA0(4);
    a0Min = v < a0Min ? v : a0Min;
    a0Max = v > a0Max ? v : a0Max;
    a0Sum += v;
    ++a0Count;
  }
  if (static_cast<int32_t>(now - monNextMs) >= 0) {
    monNextMs = now + monPeriodMs;
    monitorRound();
  }
}

}  // namespace audit
