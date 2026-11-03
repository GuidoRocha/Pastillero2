// Banco B1: diagnóstico del armado con DEEP SLEEP (plan del 28/10/2026, ADR pendiente).
//
// Mapa (cambia respecto de bench/diag, que es el de light sleep):
//   RST  <- botón CONFIRMAR (a masa) y cable desde D0: CONFIRMAR reinicia/despierta la placa.
//   D0   GPIO16  línea de despertar del deep sleep (unida a RST). Este firmware NUNCA la maneja.
//   D1/D2 GPIO5/4 SCL/SDA del LCD 16x2 I2C (0x27).
//   D3   GPIO0   cátodo común: verde por 220 Ω (pin de arranque: ALTO al arrancar).
//   D4   GPIO2   azul por 220 Ω (pin de arranque: ALTO al arrancar).
//   D5   GPIO14  buzzer activo, + al pin, - a masa. HIGH suena.
//   D6/D7 GPIO12/13 botones DÍA / HORA a masa (INPUT_PULLUP).
//   D8   GPIO15  base del 2N2222A (por resistencia) que conecta la masa del LCD: HIGH = LCD
//                prendido. Con los 10k a masa de la placa queda apagado al arrancar y dormido.
//
// Es seguro también con el cableado anterior a las soldaduras: D0 queda como entrada, D5 (hoy
// CONFIRMAR a masa) en bajo, y D8 (hoy el verde) en alto solo prende el verde. Lo único a evitar
// antes de soldar es `beep`/`alarma` con CONFIRMAR apretado.
//
// Consola a 115200: `help`.
#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <LiquidCrystal_I2C.h>
#include <Wire.h>

#include <stdlib.h>
#include <string.h>

extern "C" {
#include "gpio.h"
#include "user_interface.h"
}

// Lista de os_timers del SDK: con un timer pendiente el light sleep se queda en modem sleep.
extern "C" os_timer_t* timer_list;

namespace {

constexpr uint8_t PIN_SDA = 4;          // D2
constexpr uint8_t PIN_SCL = 5;          // D1
constexpr uint8_t PIN_WAKE = 16;        // D0 -> RST: no se toca
constexpr uint8_t PIN_LED_GREEN = 0;    // D3
constexpr uint8_t PIN_LED_BLUE = 2;     // D4 (y el LED azul de la placa, de 3V3 a GPIO2)
constexpr uint8_t PIN_BUZZER = 14;      // D5
constexpr uint8_t PIN_BTN_DAY = 12;     // D6
constexpr uint8_t PIN_BTN_HOUR = 13;    // D7
constexpr uint8_t PIN_LCD_POWER = 15;   // D8

constexpr uint8_t PWM_RANGE = 100;
constexpr float MV_PER_COUNT_THEORETIC = 10.75f;
constexpr uint8_t ADC_SAMPLES = 16;
constexpr uint32_t DEBOUNCE_MS = 50;
constexpr uint32_t LCD_REFRESH_MS = 250;
constexpr uint32_t LCD_POWER_SETTLE_MS = 60;  // el HD44780 pide >40 ms después de alimentarlo
constexpr uint8_t LED_DUTY_DEFAULT = 30;
constexpr uint32_t LED_MS_DEFAULT = 800;
constexpr uint32_t TEST_MS_MAX = 3000;
constexpr uint32_t BEEP_MS_DEFAULT = 150;
constexpr uint32_t BEEP_MS_MAX = 1000;
constexpr uint32_t DSLEEP_S_DEFAULT = 30;
constexpr uint32_t DSLEEP_S_MAX = 3600;

// Memoria RTC del usuario: bloques de 4 bytes desde el 64. Los primeros 32 los puede pisar el
// core en un OTA (spec §9): este firmware usa desde el 96.
constexpr uint32_t RTC_BLOCK = 96;
constexpr uint32_t RTC_MAGIC = 0x50415331;  // "PAS1"

struct RtcState {
  uint32_t magic;
  uint32_t rtcAtSleep;     // system_get_rtc_time() justo antes de dormir
  uint32_t caliAtSleep;    // system_rtc_clock_cali_proc() en ese momento (µs/ciclo en Q12)
  uint32_t plannedMs;      // cuánto se pidió dormir
  uint32_t sleeps;         // cuántos deep sleep van desde el último arranque en frío
  uint32_t crc;
};

struct Button {
  const char* name;
  uint8_t pin;
  bool pressed;
  bool raw;
  uint32_t changedAtMs;
};

Button buttons[] = {
    {"DIA", PIN_BTN_DAY, false, false, 0},
    {"HORA", PIN_BTN_HOUR, false, false, 0},
};

LiquidCrystal_I2C* lcd = nullptr;
bool lcdPowered = false;
bool lcdBacklight = true;
float mvPerCount = MV_PER_COUNT_THEORETIC;
uint32_t lastLcdMs = 0;
char cmd[64];
size_t cmdLen = 0;
bool cmdOverflow = false;

uint32_t crc32(const uint8_t* data, size_t len) {
  uint32_t c = 0xFFFFFFFFu;
  for (size_t i = 0; i < len; ++i) {
    c ^= data[i];
    for (uint8_t k = 0; k < 8; ++k) c = (c >> 1) ^ (0xEDB88320u & (0u - (c & 1u)));
  }
  return ~c;
}

bool readRtcState(RtcState& s) {
  if (!system_rtc_mem_read(RTC_BLOCK, &s, sizeof(s))) return false;
  return s.magic == RTC_MAGIC && s.crc == crc32(reinterpret_cast<const uint8_t*>(&s), offsetof(RtcState, crc));
}

void writeRtcState(RtcState& s) {
  s.magic = RTC_MAGIC;
  s.crc = crc32(reinterpret_cast<const uint8_t*>(&s), offsetof(RtcState, crc));
  system_rtc_mem_write(RTC_BLOCK, &s, sizeof(s));
}

const char* level(uint8_t pin) { return digitalRead(pin) == HIGH ? "ALTO" : "bajo"; }

// --- Salidas -------------------------------------------------------------------------------

void buzzerOff() {
  digitalWrite(PIN_BUZZER, LOW);  // latch antes que salida: sin pico en alto
  pinMode(PIN_BUZZER, OUTPUT);
}

// Cátodo común a masa: prende con el pin en ALTO. Apagado = entrada en los dos: en bajo, el
// azul (GPIO2) prendería el LED azul de la placa (3V3 -> LED -> GPIO2) y el verde (GPIO0) gastaría
// 0,33 mA en el pull-up de 10k. Como entrada queda un brillo tenue (~0,08 mA): aceptado.
void ledOff(uint8_t pin) {
  pinMode(pin, INPUT);
  digitalWrite(pin, LOW);  // corta el PWM; el latch queda en bajo
}

void ledOn(uint8_t pin) {
  digitalWrite(pin, HIGH);  // latch en alto antes de pasar a salida: sin pico en bajo
  pinMode(pin, OUTPUT);
}

// GPIO0 y GPIO2 tienen que leer ALTO y GPIO15 BAJO al soltar el reset: todo a entrada, con los
// pull-up/pull-down de la placa. GPIO15 en entrada además apaga el transistor del LCD.
void releaseBootStraps() {
  pinMode(PIN_LED_GREEN, INPUT);
  pinMode(PIN_LED_BLUE, INPUT);
  pinMode(PIN_LCD_POWER, INPUT);
}

void quietOutputs() {
  buzzerOff();
  ledOff(PIN_LED_GREEN);
  ledOff(PIN_LED_BLUE);
}

void setupButtons() {
  for (Button& b : buttons) {
    pinMode(b.pin, INPUT_PULLUP);
    b.raw = b.pressed = digitalRead(b.pin) == LOW;
    b.changedAtMs = millis();
  }
}

// --- LCD con alimentación cortada por el transistor --------------------------------------

void printRow(uint8_t row, const char* text) {
  if (lcd == nullptr || !lcdPowered) return;
  char padded[17];
  snprintf(padded, sizeof(padded), "%-16.16s", text);
  lcd->setCursor(0, row);
  lcd->print(padded);
}

uint8_t scanI2c() {
  const uint8_t st = Wire.status();  // destraba el bus si el PCF8574 quedó sosteniendo SDA
  Serial.printf("[i2c] bus %s\n", st == I2C_OK ? "ok" : "con error (se intento destrabar)");
  uint8_t found = 0, candidate = 0;
  for (uint8_t addr = 1; addr < 127; ++addr) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      ++found;
      Serial.printf("[i2c] 0x%02X\n", addr);
      if (candidate == 0 && ((addr >= 0x20 && addr <= 0x27) || (addr >= 0x38 && addr <= 0x3F))) candidate = addr;
    }
    yield();
  }
  Serial.printf("[i2c] %u dispositivo(s)\n", found);
  return candidate;
}

// Prende el transistor, espera que el módulo arranque y lo inicializa (cada vez: al cortarle la
// masa pierde todo). Apagado: SDA/SCL como entradas para no alimentarlo por el bus.
void lcdPower(bool on) {
  if (on) {
    digitalWrite(PIN_LCD_POWER, HIGH);
    pinMode(PIN_LCD_POWER, OUTPUT);
    delay(LCD_POWER_SETTLE_MS);
    Wire.begin(PIN_SDA, PIN_SCL);
    const uint8_t addr = scanI2c();
    if (addr == 0) {
      Serial.println("[lcd] no responde con el transistor prendido: revisar C/E del 2N2222A y el GND del LCD");
      lcdPowered = false;
      pinMode(PIN_SDA, INPUT);
      pinMode(PIN_SCL, INPUT);
      digitalWrite(PIN_LCD_POWER, LOW);
      return;
    }
    if (lcd == nullptr) lcd = new LiquidCrystal_I2C(addr, 16, 2);
    lcdPowered = true;
    lcd->init();
    lcdBacklight ? lcd->backlight() : lcd->noBacklight();
    lcd->clear();
    Serial.printf("[lcd] prendido (0x%02X)\n", addr);
  } else {
    if (lcd != nullptr && lcdPowered) lcd->noBacklight();
    lcdPowered = false;
    pinMode(PIN_SDA, INPUT);
    pinMode(PIN_SCL, INPUT);
    digitalWrite(PIN_LCD_POWER, LOW);
    pinMode(PIN_LCD_POWER, OUTPUT);
    Serial.println("[lcd] apagado (transistor cortado)");
  }
}

void setBacklight(bool on) {
  lcdBacklight = on;
  if (lcd != nullptr && lcdPowered) on ? lcd->backlight() : lcd->noBacklight();
}

// --- Medidas y pruebas ---------------------------------------------------------------------

uint16_t readAdc() {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < ADC_SAMPLES; ++i) {
    sum += analogRead(A0);
    delay(2);
  }
  return static_cast<uint16_t>(sum / ADC_SAMPLES);
}

uint32_t batteryMv(uint16_t raw) { return static_cast<uint32_t>(raw * mvPerCount + 0.5f); }

void pulseLed(uint8_t pin, uint8_t dutyPct, uint32_t ms) {
  dutyPct = min<uint8_t>(dutyPct, 100);
  ms = min(ms, TEST_MS_MAX);
  Serial.printf("[led] %s al %u%% durante %lu ms\n", pin == PIN_LED_GREEN ? "verde (D3)" : "azul (D4)", dutyPct,
                static_cast<unsigned long>(ms));
  pinMode(pin, OUTPUT);  // analogWrite solo lo hace la primera vez (analogMap del core)
  analogWrite(pin, dutyPct);
  delay(ms);
  ledOff(pin);
}

void beep(uint32_t ms) {
  ms = min(ms, BEEP_MS_MAX);
  Serial.printf("[bz] D5 en alto %lu ms\n", static_cast<unsigned long>(ms));
  digitalWrite(PIN_BUZZER, HIGH);
  delay(ms);
  digitalWrite(PIN_BUZZER, LOW);
}

// Aviso aprobado: ráfagas de 3 bips de 120 ms + 600 ms de pausa, LCD titilando y azul titilando.
// Con CONFIRMAR en RST, la confirmación real es un reinicio; acá se corta con DÍA u HORA.
void alarmDemo(uint32_t seconds) {
  seconds = constrain(seconds, 1UL, 120UL);
  if (!lcdPowered) lcdPower(true);
  Serial.printf("[alarma] suena %lu s; DIA u HORA la cortan; CONFIRMAR reinicia la placa\n",
                static_cast<unsigned long>(seconds));
  printRow(0, " TOMAR PASTILLA");
  printRow(1, "Apreta CONFIRMAR");
  const uint32_t cycleMs = 3 * 240 + 600;
  const uint32_t start = millis();
  uint32_t lastBlink = start;
  bool light = true;
  bool stopped = false;
  while (millis() - start < seconds * 1000UL) {
    const uint32_t now = millis();
    const uint32_t t = (now - start) % cycleMs;
    const bool on = t < 3 * 240 && (t % 240) < 120;
    digitalWrite(PIN_BUZZER, on ? HIGH : LOW);
    if (now - lastBlink >= 400) {
      lastBlink = now;
      light = !light;
      setBacklight(light);
      if (light) {
        ledOn(PIN_LED_BLUE);
      } else {
        ledOff(PIN_LED_BLUE);
      }
    }
    if (digitalRead(PIN_BTN_DAY) == LOW || digitalRead(PIN_BTN_HOUR) == LOW) {
      stopped = true;
      break;
    }
    delay(5);
  }
  digitalWrite(PIN_BUZZER, LOW);
  ledOff(PIN_LED_BLUE);
  setBacklight(true);
  Serial.printf("[alarma] %s\n", stopped ? "cortada con DIA/HORA" : "vencio");
  printRow(0, stopped ? "Cortada" : "Vencio");
  printRow(1, "");
  lastLcdMs = millis() + 3000;
  while (digitalRead(PIN_BTN_DAY) == LOW || digitalRead(PIN_BTN_HOUR) == LOW) delay(5);
  setupButtons();
}

// Deep sleep con despertador por D0 -> RST. Antes de dormir guarda en la memoria RTC el contador
// del reloj RTC y el tiempo pedido: al volver se sabe si despertó a tiempo (D0) o antes (CONFIRMAR).
// Variantes de prueba del deep sleep: con D0->RST directo la placa se cuelga al despertar (la ROM
// imprime "rst cause:2, boot mode:(3,6)" y nada más). "rf" despierta con la radio calibrada,
// "inst" usa deepSleepInstant (no espera a que el SDK termine). Por defecto, RF apagada.
enum class SleepVariant : uint8_t { RfOff, RfDefault, Instant };

void deepSleepFor(uint32_t seconds, SleepVariant variant = SleepVariant::RfOff) {
  seconds = constrain(seconds, 1UL, DSLEEP_S_MAX);
  RtcState s{};
  RtcState prev{};
  s.sleeps = readRtcState(prev) ? prev.sleeps + 1 : 1;
  s.plannedMs = seconds * 1000UL;
  s.caliAtSleep = system_rtc_clock_cali_proc();
  Serial.printf("[dsleep] duermo %lu s (deep sleep #%lu). Despierta solo por D0->RST o antes con CONFIRMAR.\n",
                static_cast<unsigned long>(seconds), static_cast<unsigned long>(s.sleeps));
  lcdPower(false);
  quietOutputs();  // buzzer como salida en bajo: suelto, el pin dormido lo hacía zumbar bajito
  releaseBootStraps();
  Serial.printf("[dsleep] variante %s\n", variant == SleepVariant::RfDefault ? "rf"
                                        : variant == SleepVariant::Instant ? "inst"
                                                                           : "rf apagada");
  Serial.flush();
  s.rtcAtSleep = system_get_rtc_time();
  writeRtcState(s);
  const uint64_t us = static_cast<uint64_t>(seconds) * 1000000ULL;
  if (variant == SleepVariant::Instant) {
    ESP.deepSleepInstant(us, WAKE_RF_DISABLED);
  } else {
    ESP.deepSleep(us, variant == SleepVariant::RfDefault ? WAKE_RF_DEFAULT : WAKE_RF_DISABLED);
  }
}

volatile bool lightWoke = false;
void onLightWake() {
  lightWoke = true;
  esp_schedule();
}

// Light sleep forzado con el LCD apagado por el transistor y el buzzer en bajo (los pines se
// mantienen dormido). Despierta por tiempo o con DIA/HORA. Mismo esquema que bench/diag, probado.
void lightSleep(uint32_t seconds) {
  seconds = constrain(seconds, 1UL, 268UL);
  for (const Button& b : buttons) {
    if (digitalRead(b.pin) == LOW) {
      Serial.printf("[lsleep] %s esta apretado: soltalo y repeti\n", b.name);
      return;
    }
  }
  Serial.printf("[lsleep] duermo hasta %lu s, LCD apagado; despiertan DIA u HORA\n", static_cast<unsigned long>(seconds));
  lcdPower(false);
  quietOutputs();  // buzzer OUTPUT LOW, LEDs como entrada
  Serial.flush();

  if (wifi_fpm_get_sleep_type() != NONE_SLEEP_T) {
    wifi_fpm_do_wakeup();
    wifi_fpm_close();
  }
  lightWoke = false;
  wifi_fpm_set_sleep_type(LIGHT_SLEEP_T);
  wifi_fpm_open();
  for (const Button& b : buttons) gpio_pin_wakeup_enable(GPIO_ID_PIN(b.pin), GPIO_PIN_INTR_LOLEVEL);
  wifi_fpm_set_wakeup_cb(onLightWake);
  os_timer_t* const savedTimers = timer_list;
  timer_list = nullptr;
  const uint32_t c0 = system_get_rtc_time();
  const uint32_t m0 = millis();
  const sint8 rc = wifi_fpm_do_sleep(seconds * 1000000UL);
  if (rc == 0) esp_delay(seconds * 1000UL + 1, []() { return !lightWoke; });
  const uint32_t dc = system_get_rtc_time() - c0;
  const uint32_t awakeMs = millis() - m0;
  timer_list = savedTimers;
  const uint32_t rtcMs = static_cast<uint32_t>(((static_cast<uint64_t>(dc) * system_rtc_clock_cali_proc()) >> 12) / 1000);
  gpio_pin_wakeup_disable();
  wifi_fpm_close();
  WiFi.forceSleepBegin();
  delay(1);

  const char* down = "ninguno";
  for (const Button& b : buttons) {
    if (digitalRead(b.pin) == LOW) down = b.name;
  }
  setupButtons();
  lcdPower(true);
  if (rc != 0) {
    Serial.printf("[lsleep] wifi_fpm_do_sleep fallo rc=%d\n", rc);
    return;
  }
  Serial.printf("[lsleep] rtc=%lu ms millis=%lu ms causa=%s boton=%s -> %s\n", static_cast<unsigned long>(rtcMs),
                static_cast<unsigned long>(awakeMs), rtcMs + 500 < seconds * 1000UL ? "boton" : "tiempo", down,
                awakeMs + 500 < rtcMs ? "DURMIO" : "NO durmio");
}

// Al arrancar: por qué arrancó y, si venía de un deep sleep, cuánto durmió según el RTC.
void reportWake() {
  const rst_info* ri = ESP.getResetInfoPtr();
  Serial.printf("[wake] motivo: %s (%lu)\n", ESP.getResetReason().c_str(), static_cast<unsigned long>(ri->reason));
  RtcState s{};
  if (!readRtcState(s)) {
    Serial.println("[wake] memoria RTC sin datos validos (arranque en frio o nunca durmio)");
    return;
  }
  if (s.plannedMs == 0) {
    Serial.println("[wake] memoria RTC valida, sin deep sleep pendiente");
    return;
  }
  // No está verificado si el contador RTC sobrevive a un reset por RST: se imprimen los valores
  // crudos y se descarta lo imposible (un contador reiniciado da un delta gigante por la vuelta).
  const uint32_t nowTicks = system_get_rtc_time();
  const uint32_t dc = nowTicks - s.rtcAtSleep;
  const uint64_t sleptMs64 = ((static_cast<uint64_t>(dc) * s.caliAtSleep) >> 12) / 1000;
  const uint32_t sleptMs = static_cast<uint32_t>(min<uint64_t>(sleptMs64, 0xFFFFFFFFull));
  Serial.printf("[wake] rtc crudo: al dormir=%lu ahora=%lu cali=%lu\n", static_cast<unsigned long>(s.rtcAtSleep),
                static_cast<unsigned long>(nowTicks), static_cast<unsigned long>(s.caliAtSleep));
  const bool plausible = sleptMs64 <= s.plannedMs + 10000ull;
  const bool early = sleptMs + 1000 < s.plannedMs;
  // La causa se decide por la memoria RTC y el tiempo, no por el motivo del reset (spec §6).
  Serial.printf("[wake] deep sleep #%lu: pedido %lu ms, RTC dice %lu ms -> %s\n", static_cast<unsigned long>(s.sleeps),
                static_cast<unsigned long>(s.plannedMs), static_cast<unsigned long>(sleptMs),
                !plausible ? "contador RTC reiniciado o no confiable: no se puede clasificar"
                : early    ? "desperto ANTES: CONFIRMAR"
                           : "desperto a tiempo: D0->RST");
  s.plannedMs = 0;  // ya se informó; un reset posterior no lo repite
  writeRtcState(s);
}

void reportPins() {
  for (const Button& b : buttons) {
    Serial.printf("[pins] %-4s GPIO%-2u %s\n", b.name, b.pin, b.pressed ? "APRETADO" : "suelto");
  }
  const uint16_t raw = readAdc();
  Serial.printf("[pins] A0 crudo=%u  pilas~%lu mV (%.2f mV/cuenta)  LCD %s\n", raw,
                static_cast<unsigned long>(batteryMv(raw)), mvPerCount, lcdPowered ? "prendido" : "apagado");
}

void onPress(const Button& b) {
  Serial.printf("[btn] %s apretado\n", b.name);
  pulseLed(b.pin == PIN_BTN_DAY ? PIN_LED_GREEN : PIN_LED_BLUE, LED_DUTY_DEFAULT, LED_MS_DEFAULT);
}

void updateButtons() {
  const uint32_t now = millis();
  for (Button& b : buttons) {
    const bool raw = digitalRead(b.pin) == LOW;
    if (raw != b.raw) {
      b.raw = raw;
      b.changedAtMs = now;
    } else if (raw != b.pressed && now - b.changedAtMs >= DEBOUNCE_MS) {
      b.pressed = raw;
      if (raw) {
        onPress(b);
      } else {
        Serial.printf("[btn] %s suelto\n", b.name);
      }
    }
  }
}

void refreshLcd() {
  if (lcd == nullptr || !lcdPowered) return;
  const uint16_t raw = readAdc();
  const uint32_t mv = batteryMv(raw);
  char text[32];
  snprintf(text, sizeof(text), "A0 %4u %lu.%02luV", raw, static_cast<unsigned long>(mv / 1000),
           static_cast<unsigned long>((mv % 1000) / 10));
  printRow(0, text);
  snprintf(text, sizeof(text), "D%c H%c  diag DS", buttons[0].pressed ? '*' : '-', buttons[1].pressed ? '*' : '-');
  printRow(1, text);
}

void printHelp() {
  Serial.println(F("[diag-ds] comandos:\n"
                   "  pins               DIA, HORA, A0 y estado del LCD\n"
                   "  lcdpower on|off    prende/apaga el LCD con el transistor de D8\n"
                   "  scan               escaneo I2C\n"
                   "  bl on|off          luz de fondo\n"
                   "  lcd <texto>        escribe en la linea 1\n"
                   "  verde [duty%] [ms] verde (D3)\n"
                   "  azul [duty%] [ms]  azul (D4)\n"
                   "  beep [ms]          buzzer de D5 (max 1000 ms)\n"
                   "  alarma [s]         aviso completo (lo cortan DIA/HORA)\n"
                   "  adc / cal <mV>     A0 / calibracion\n"
                   "  dsleep [s]         deep sleep con despertador D0->RST (1-3600 s)\n"
                   "  reset              reinicio por software\n"
                   "  flash              reinicia en modo carga (para subir firmware sin tocar D3)"));
}

long argOr(long fallback) {
  const char* tok = strtok(nullptr, " ");
  return tok != nullptr ? strtol(tok, nullptr, 10) : fallback;
}

bool onOffArg(bool fallback) {
  const char* arg = strtok(nullptr, " ");
  if (arg == nullptr) return fallback;
  return strcmp(arg, "off") != 0;
}

void handleCommand(char* line) {
  const char* name = strtok(line, " ");
  if (name == nullptr) return;
  if (strcmp(name, "help") == 0) {
    printHelp();
  } else if (strcmp(name, "pins") == 0) {
    reportPins();
  } else if (strcmp(name, "lcdpower") == 0) {
    lcdPower(onOffArg(true));
  } else if (strcmp(name, "scan") == 0) {
    if (lcdPowered) scanI2c(); else Serial.println("[i2c] LCD apagado: lcdpower on");
  } else if (strcmp(name, "bl") == 0) {
    setBacklight(onOffArg(true));
  } else if (strcmp(name, "lcd") == 0) {
    const char* text = strtok(nullptr, "");
    while (text != nullptr && *text == ' ') ++text;
    printRow(0, text != nullptr ? text : "");
    lastLcdMs = millis() + 5000;
  } else if (strcmp(name, "verde") == 0 || strcmp(name, "azul") == 0) {
    const long duty = argOr(LED_DUTY_DEFAULT);
    const long ms = argOr(LED_MS_DEFAULT);
    pulseLed(name[0] == 'v' ? PIN_LED_GREEN : PIN_LED_BLUE, static_cast<uint8_t>(constrain(duty, 0L, 100L)),
             static_cast<uint32_t>(max(ms, 0L)));
  } else if (strcmp(name, "beep") == 0) {
    beep(static_cast<uint32_t>(max(argOr(BEEP_MS_DEFAULT), 0L)));
  } else if (strcmp(name, "alarma") == 0) {
    alarmDemo(static_cast<uint32_t>(max(argOr(30), 1L)));
  } else if (strcmp(name, "adc") == 0) {
    const uint16_t raw = readAdc();
    Serial.printf("[adc] crudo=%u  pilas~%lu mV\n", raw, static_cast<unsigned long>(batteryMv(raw)));
  } else if (strcmp(name, "cal") == 0) {
    const long mv = argOr(0);
    const uint16_t raw = readAdc();
    if (mv <= 0 || raw == 0) {
      Serial.println("[adc] uso: cal <mV reales de las pilas>");
    } else {
      mvPerCount = static_cast<float>(mv) / raw;
      Serial.printf("[adc] %.3f mV/cuenta\n", mvPerCount);
    }
  } else if (strcmp(name, "dsleep") == 0) {
    const uint32_t s = static_cast<uint32_t>(max(argOr(DSLEEP_S_DEFAULT), 1L));
    const char* v = strtok(nullptr, " ");
    deepSleepFor(s, v == nullptr             ? SleepVariant::RfOff
                    : strcmp(v, "rf") == 0   ? SleepVariant::RfDefault
                    : strcmp(v, "inst") == 0 ? SleepVariant::Instant
                                             : SleepVariant::RfOff);
  } else if (strcmp(name, "g0low") == 0) {
    // ¿El verde queda prendido por el pull-up de GPIO0 o por un cable a 3V3? D3 en bajo unos
    // segundos: si se apaga, es el pull-up (se arregla por firmware). Después vuelve a entrada.
    const uint32_t ms = static_cast<uint32_t>(constrain(argOr(5000), 100L, 10000L));
    Serial.printf("[g0low] D3 en bajo %lu ms\n", static_cast<unsigned long>(ms));
    digitalWrite(PIN_LED_GREEN, LOW);
    pinMode(PIN_LED_GREEN, OUTPUT);
    delay(ms);
    pinMode(PIN_LED_GREEN, INPUT);
    Serial.printf("[g0low] D3 suelto (entrada); leido=%s\n", level(PIN_LED_GREEN));
  } else if (strcmp(name, "lsleep") == 0) {
    lightSleep(static_cast<uint32_t>(max(argOr(20), 1L)));
  } else if (strcmp(name, "d0test") == 0) {
    // ¿D0 está unido a RST? Con el pull-down interno de GPIO16 activo, si el cable está, el pull-up
    // de 10k de RST gana y se lee ALTO; si el cable está cortado, se lee bajo. Nunca es salida.
    pinMode(PIN_WAKE, INPUT_PULLDOWN_16);
    delay(5);
    const bool high = digitalRead(PIN_WAKE) == HIGH;
    pinMode(PIN_WAKE, INPUT);
    Serial.printf("[d0test] GPIO16 con pull-down lee %s -> %s\n", high ? "ALTO" : "bajo",
                  high ? "D0 unido a RST (bien)" : "D0 NO llega a RST (revisar la soldadura)");
  } else if (strcmp(name, "flash") == 0) {
    // Con D0 unido a RST, el auto-reset del USB no llega a poner GPIO0 en bajo a tiempo: la carga
    // se hace pidiéndole al chip que reinicie él mismo en modo carga (esptool --before no_reset).
    Serial.println("[diag-ds] reinicio en modo carga: subir con esptool --before no_reset");
    Serial.flush();
    lcdPower(false);
    quietOutputs();
    ESP.rebootIntoUartDownloadMode();
  } else if (strcmp(name, "reset") == 0) {
    Serial.println("[diag-ds] reinicio");
    Serial.flush();
    quietOutputs();
    releaseBootStraps();
    ESP.restart();
  } else {
    Serial.printf("[diag-ds] no conozco '%s'; probar help\n", name);
  }
}

void pollSerial() {
  while (Serial.available() > 0) {
    const char c = static_cast<char>(Serial.read());
    if (c == '\r' || c == '\n') {
      if (cmdOverflow) {
        Serial.println("[diag-ds] linea muy larga: no se ejecuta");
      } else if (cmdLen > 0) {
        cmd[cmdLen] = '\0';
        handleCommand(cmd);
      }
      cmdLen = 0;
      cmdOverflow = false;
    } else if (cmdLen < sizeof(cmd) - 1) {
      cmd[cmdLen++] = c;
    } else {
      cmdOverflow = true;
    }
  }
}

}  // namespace

// Antes de los constructores y de setup(): buzzer (D5) en bajo. D0 no se toca: está unido a RST.
extern "C" void preinit() {
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_BUZZER, OUTPUT);
}

void setup() {
  buzzerOff();
  Serial.begin(115200);
  delay(100);
  Serial.println();
  Serial.println("[diag-ds] Pastiya: diagnostico del armado con deep sleep (B1)");
  Serial.printf("[diag-ds] pines de arranque: D3=%s (alto) D4=%s (alto) D8=%s (bajo)\n", level(PIN_LED_GREEN),
                level(PIN_LED_BLUE), level(PIN_LCD_POWER));
  reportWake();

  analogWriteRange(PWM_RANGE);
  quietOutputs();
  setupButtons();
  WiFi.mode(WIFI_OFF);
  WiFi.forceSleepBegin();
  delay(1);

  Serial.printf("[diag-ds] chip %06X | flash %u KB\n", ESP.getChipId(), ESP.getFlashChipRealSize() / 1024);
  lcdPower(true);
  printRow(0, "Pastiya diag DS");
  reportPins();
  printHelp();
}

void loop() {
  pollSerial();
  updateButtons();
  if (static_cast<int32_t>(millis() - lastLcdMs) >= static_cast<int32_t>(LCD_REFRESH_MS)) {
    lastLcdMs = millis();
    refreshLcd();
  }
  delay(5);
}
