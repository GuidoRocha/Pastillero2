// Banco B0: diagnóstico del armado real según "Pastiya — plano de armado y especificación técnica"
// (el que el dueño soldó en octubre de 2026). Reemplaza al diagnóstico del manual viejo, que tenía
// CONFIRMAR en D3, el buzzer en D5 y LEDs a masa.
//
// Autocontenido a propósito: NO usa bench/common ni src/config.h, que tienen el pinout viejo de
// spec §3 (D7 como salida, que en el armado es el botón HORA a masa). docs/bench.md, B0.
//
// Regla de este firmware: los pines de botón (D5, D6, D7) son siempre entradas. D3 (cátodo rojo,
// LED quemado y sin soldar) también: nunca se maneja.
//
// Al arrancar: apaga el buzzer de D0 en preinit (antes de los constructores y de setup; el pitido
// corto de la ROM y del bootloader no se puede evitar por software), lee el nivel de los pines de
// arranque, apaga los LEDs y la radio, escanea I2C y levanta el LCD. En el loop:
//   LCD línea 1: A0 crudo y tensión estimada de pilas. Línea 2: botones.
//   CONFIRMAR: pulso azul. DÍA: pulso verde. HORA: beep corto.
//   Consola a 115200: `help` lista los comandos.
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

// Lista de os_timers del SDK. Con un timer pendiente antes del final del sueño, el light sleep
// temporizado se queda en modem sleep (LowPowerDemo del core, test 5). Fuera del namespace: es C.
extern "C" os_timer_t* timer_list;

namespace {

// Pinout del plano (tabla "Mapa de pines y conexiones"). Solo para este diagnóstico: el del
// producto se fija con un ADR cuando se rehaga src/config.h.
constexpr uint8_t PIN_SDA = 4;           // D2
constexpr uint8_t PIN_SCL = 5;           // D1
constexpr uint8_t PIN_BUZZER = 16;       // D0, buzzer activo: HIGH suena
constexpr uint8_t PIN_RED_UNUSED = 0;    // D3, cátodo rojo quemado y sin soldar: solo entrada
// Azul y verde quedaron soldados al revés que en el plano (lo confirmó el dueño): azul en D4,
// verde en D8.
constexpr uint8_t PIN_LED_BLUE = 2;      // D4, cátodo azul (y el LED azul de la placa)
constexpr uint8_t PIN_BTN_CONFIRM = 14;  // D5
constexpr uint8_t PIN_BTN_DAY = 12;      // D6
constexpr uint8_t PIN_BTN_HOUR = 13;     // D7
constexpr uint8_t PIN_LED_GREEN = 15;    // D8, cátodo verde

// Polaridad del LED RGB. El plano pide ánodo común a 3V3 (cada color prende con su pin en bajo),
// pero el LED soldado no prende así: casi seguro es de cátodo común. Con la pata común movida a
// masa, cada color prende con su pin en alto. `ledpol anodo|catodo` la cambia sin recargar.
// PWM en % (analogWriteRange(100)).
constexpr uint8_t PWM_RANGE = 100;
bool ledCommonCathode = true;

// 100k/47k externo en paralelo con el 220k/100k interno de la placa: ~10,75 mV de pilas por
// cuenta (cálculo, no medido). `cal <mV>` lo reemplaza por el valor real.
constexpr float MV_PER_COUNT_THEORETIC = 10.75f;
constexpr uint8_t ADC_SAMPLES = 16;
constexpr uint32_t DEBOUNCE_MS = 50;
constexpr uint32_t LCD_REFRESH_MS = 250;

constexpr uint8_t LED_DUTY_DEFAULT = 30;
constexpr uint8_t LED_DUTY_MAX = 100;
constexpr uint32_t LED_MS_DEFAULT = 800;
constexpr uint32_t TEST_MS_MAX = 3000;
// El buzzer va directo al GPIO, sin transistor: pulsos cortos, nunca sostenido.
constexpr uint32_t BEEP_MS_DEFAULT = 150;
constexpr uint32_t BEEP_MS_MAX = 1000;
constexpr uint32_t LSLEEP_S_DEFAULT = 30;
constexpr uint32_t LSLEEP_S_MAX = 268;  // wifi_fpm_do_sleep acepta hasta 0xFFFFFFE µs

struct Button {
  const char* name;
  uint8_t pin;
  bool pressed;  // estado estable, true = apretado
  bool raw;
  uint32_t changedAtMs;
};

Button buttons[] = {
    {"CONFIRMAR", PIN_BTN_CONFIRM, false, false, 0},
    {"DIA", PIN_BTN_DAY, false, false, 0},
    {"HORA", PIN_BTN_HOUR, false, false, 0},
};

LiquidCrystal_I2C* lcd = nullptr;
uint8_t lcdAddr = 0;
bool lcdBacklight = true;
float mvPerCount = MV_PER_COUNT_THEORETIC;
uint32_t lastLcdMs = 0;
char cmd[64];
size_t cmdLen = 0;

const char* level(uint8_t pin) { return digitalRead(pin) == HIGH ? "ALTO" : "bajo"; }

void buzzerOff() {
  digitalWrite(PIN_BUZZER, LOW);  // primero el latch, después la salida: sin pico en alto
  pinMode(PIN_BUZZER, OUTPUT);
}

// digitalWrite corta el PWM; latch antes que salida, sin destello.
//   Ánodo común: pin en alto = apagado.
//   Cátodo común: pin en bajo = apagado. Excepción D4: el LED azul de la placa va de 3V3 a GPIO2 y
//   se prendería con el pin en bajo (1-2 mA fijos). Ahí "apagado" es entrada: los 10k de la placa
//   lo levantan hasta lo que deja el azul del RGB (~2,4 V, inferencia), con un brillo mínimo.
void ledOff(uint8_t pin) {
  if (!ledCommonCathode) {
    digitalWrite(pin, HIGH);
    pinMode(pin, OUTPUT);
  } else if (pin == PIN_LED_BLUE) {
    pinMode(pin, INPUT);     // primero entrada: GPIO2 no pasa por bajo
    digitalWrite(pin, LOW);  // corta el PWM; el latch queda en bajo para el próximo pulso
  } else {
    digitalWrite(pin, LOW);
    pinMode(pin, OUTPUT);
  }
}

// Antes de un reinicio o de dormir: D4 y D8 vuelven a entrada, como en el reset (D4 con los 10k a
// 3V3 de la placa, D8 con los 10k a masa), para no depender de que el modo de arranque no se relea.
void releaseBootStraps() {
  pinMode(PIN_LED_BLUE, INPUT);
  pinMode(PIN_LED_GREEN, INPUT);
}

void quietOutputs() {
  buzzerOff();
  ledOff(PIN_LED_GREEN);
  ledOff(PIN_LED_BLUE);
  pinMode(PIN_RED_UNUSED, INPUT);
}

void setupButtons() {
  for (Button& b : buttons) {
    pinMode(b.pin, INPUT_PULLUP);
    b.raw = b.pressed = digitalRead(b.pin) == LOW;  // apretado al arrancar no cuenta como pulsación
    b.changedAtMs = millis();
  }
}

// Antes de configurar nada: los pines de arranque son entradas con el pull-up o pull-down de la
// placa, así que esto muestra lo que el armado les pone encima. Con ánodo común, D3, D4 y D8 ven
// algo de los 3V3 a través del LED; D8 igual tiene que leer bajo para que la placa arranque. Los
// botones todavía no tienen pull-up: se informan en `pins`.
void reportBootLevels() {
  Serial.printf("[diag] pines de arranque: D3=%s (alto) D4=%s (alto) D8=%s (bajo)\n", level(PIN_RED_UNUSED),
                level(PIN_LED_BLUE), level(PIN_LED_GREEN));
}

const char* dName(uint8_t gpio) {
  switch (gpio) {
    case 16: return "D0";
    case 5: return "D1";
    case 4: return "D2";
    case 0: return "D3";
    case 2: return "D4";
    case 14: return "D5";
    case 12: return "D6";
    case 13: return "D7";
    case 15: return "D8";
    default: return "?";
  }
}

bool isLcdCandidate(uint8_t addr) {
  return (addr >= 0x20 && addr <= 0x27) || (addr >= 0x38 && addr <= 0x3F);  // PCF8574 / 8574A
}

// Si la placa se reinicia (carga por USB, RST) a mitad de un byte hacia el LCD, el PCF8574 sigue
// alimentado y puede quedar sosteniendo SDA en bajo: el bus queda mudo hasta cortar la corriente.
// Wire.status() saca hasta 20 bits de reloj para que suelte la línea. Se llama antes de cada scan.
const char* recoverI2c() {
  const bool sdaBefore = digitalRead(PIN_SDA) == HIGH;
  const bool sclBefore = digitalRead(PIN_SCL) == HIGH;
  const uint8_t st = Wire.status();
  const char* text = st == I2C_OK                       ? "ok"
                     : st == I2C_SCL_HELD_LOW            ? "SCL trabado en bajo"
                     : st == I2C_SCL_HELD_LOW_AFTER_READ ? "SCL trabado en bajo al destrabar"
                     : st == I2C_SDA_HELD_LOW            ? "SDA sigue en bajo"
                                                         : "SDA en bajo al iniciar";
  Serial.printf("[i2c] lineas antes: SDA=%s SCL=%s -> bus %s\n", sdaBefore ? "alto" : "BAJO",
                sclBefore ? "alto" : "BAJO", text);
  return text;
}

uint8_t scanI2c() {
  recoverI2c();
  uint8_t found = 0;
  uint8_t candidate = 0;
  for (uint8_t addr = 1; addr < 127; ++addr) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      ++found;
      Serial.printf("[i2c] 0x%02X%s\n", addr, isLcdCandidate(addr) ? "  <- modulo del LCD" : "");
      if (candidate == 0 && isLcdCandidate(addr)) candidate = addr;
    }
    yield();
  }
  Serial.printf("[i2c] %u dispositivo(s)\n", found);
  return candidate;
}

void initLcd(uint8_t addr) {
  if (addr == 0) {
    Serial.println("[lcd] no aparecio en 0x20-0x27 ni 0x38-0x3F: revisar SDA=D2, SCL=D1, VCC=5V");
    return;
  }
  if (lcd == nullptr) {
    lcd = new LiquidCrystal_I2C(addr, 16, 2);  // una sola vez: la librería no tiene destructor virtual
    lcdAddr = addr;
  } else if (addr != lcdAddr) {
    Serial.printf("[lcd] aparecio en 0x%02X pero ya estaba en 0x%02X: reiniciar la placa\n", addr, lcdAddr);
    return;
  }
  lcd->init();
  lcdBacklight ? lcd->backlight() : lcd->noBacklight();
  lcd->clear();
  lcd->setCursor(0, 0);
  lcd->print("Pastiya diag v2");
  lcd->setCursor(0, 1);
  lcd->printf("LCD en 0x%02X", addr);
  Serial.printf("[lcd] iniciado en 0x%02X; si no se ve texto, girar el pote azul (contraste)\n", addr);
}

void setBacklight(bool on) {
  lcdBacklight = on;
  if (lcd != nullptr) on ? lcd->backlight() : lcd->noBacklight();
}

// Modo watch: sin acciones, informa cada cambio de nivel en los botones y en D3 (la pata roja
// suelta: si cambia, está tocando algo).
constexpr uint8_t WATCH_PINS[] = {PIN_BTN_CONFIRM, PIN_BTN_DAY, PIN_BTN_HOUR, PIN_RED_UNUSED};
constexpr uint8_t WATCH_COUNT = sizeof(WATCH_PINS) / sizeof(WATCH_PINS[0]);
bool watching = false;
bool watchStable[WATCH_COUNT];
bool watchRaw[WATCH_COUNT];
uint32_t watchChangedAtMs[WATCH_COUNT];

void startWatch() {
  delay(5);
  Serial.print("[watch] activo. Niveles:");
  for (uint8_t i = 0; i < WATCH_COUNT; ++i) {
    watchRaw[i] = watchStable[i] = digitalRead(WATCH_PINS[i]) == HIGH;
    watchChangedAtMs[i] = millis();
    Serial.printf(" %s=%s", dName(WATCH_PINS[i]), watchStable[i] ? "alto" : "bajo");
  }
  Serial.println();
  watching = true;
}

void stopWatch() {
  watching = false;
  setupButtons();
  Serial.println("[watch] apagado");
}

void updateWatch() {
  const uint32_t now = millis();
  for (uint8_t i = 0; i < WATCH_COUNT; ++i) {
    const bool raw = digitalRead(WATCH_PINS[i]) == HIGH;
    if (raw != watchRaw[i]) {
      watchRaw[i] = raw;
      watchChangedAtMs[i] = now;
    } else if (raw != watchStable[i] && now - watchChangedAtMs[i] >= DEBOUNCE_MS) {
      watchStable[i] = raw;
      Serial.printf("[watch] %6lu ms  %s (GPIO%u) -> %s\n", static_cast<unsigned long>(now),
                    dName(WATCH_PINS[i]), WATCH_PINS[i], raw ? "alto (suelto)" : "BAJO (apretado)");
    }
  }
}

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
  dutyPct = min(dutyPct, LED_DUTY_MAX);
  ms = min(ms, TEST_MS_MAX);
  Serial.printf("[led] %s (%s) al %u%% durante %lu ms\n", pin == PIN_LED_GREEN ? "verde" : "azul", dName(pin),
                dutyPct, static_cast<unsigned long>(ms));
  // analogWrite solo pone el pin como salida la primera vez que lo usa (analogMap del core), y
  // ledOff puede haberlo dejado como entrada: salida explícita en cada pulso.
  pinMode(pin, OUTPUT);
  analogWrite(pin, ledCommonCathode ? dutyPct : PWM_RANGE - dutyPct);
  delay(ms);
  ledOff(pin);
}

void beep(uint32_t ms) {
  ms = min(ms, BEEP_MS_MAX);
  Serial.printf("[bz] D0 en alto %lu ms\n", static_cast<unsigned long>(ms));
  digitalWrite(PIN_BUZZER, HIGH);
  delay(ms);
  digitalWrite(PIN_BUZZER, LOW);
}

void reportPins() {
  for (const Button& b : buttons) {
    Serial.printf("[pins] %-9s %s GPIO%-2u %s\n", b.name, dName(b.pin), b.pin, b.pressed ? "APRETADO" : "suelto");
  }
  Serial.printf("[pins] D3 (rojo suelto) %s\n", level(PIN_RED_UNUSED));
  const uint16_t raw = readAdc();
  Serial.printf("[pins] A0 crudo=%u  pilas~%lu mV (%.2f mV/cuenta)\n", raw,
                static_cast<unsigned long>(batteryMv(raw)), mvPerCount);
}

void onPress(const Button& b) {
  Serial.printf("[btn] %s apretado\n", b.name);
  if (b.pin == PIN_BTN_CONFIRM) {
    pulseLed(PIN_LED_BLUE, LED_DUTY_DEFAULT, LED_MS_DEFAULT);
  } else if (b.pin == PIN_BTN_DAY) {
    pulseLed(PIN_LED_GREEN, LED_DUTY_DEFAULT, LED_MS_DEFAULT);
  } else {
    beep(BEEP_MS_DEFAULT);
  }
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

// Escribe la fila completa, rellenando con espacios hasta 16, para no dejar restos del texto anterior.
void printRow(uint8_t row, const char* text) {
  char padded[17];
  snprintf(padded, sizeof(padded), "%-16.16s", text);
  lcd->setCursor(0, row);
  lcd->print(padded);
}

void refreshLcd() {
  if (lcd == nullptr) return;
  const uint16_t raw = readAdc();
  const uint32_t mv = batteryMv(raw);
  char text[32];
  snprintf(text, sizeof(text), "A0 %4u %lu.%02luV", raw, static_cast<unsigned long>(mv / 1000),
           static_cast<unsigned long>((mv % 1000) / 10));
  printRow(0, text);
  if (watching) {
    printRow(1, "WATCH (consola)");
    return;
  }
  snprintf(text, sizeof(text), "C%c D%c H%c", buttons[0].pressed ? '*' : '-', buttons[1].pressed ? '*' : '-',
           buttons[2].pressed ? '*' : '-');
  printRow(1, text);
}

// --- Demo del aviso de alarma ------------------------------------------------------------------

// Sin LED que funcione, el aviso visual es el LCD: texto fijo y la luz de fondo titilando. El
// buzzer va en ráfagas de 3 bips (360 ms prendido cada 1320 ms, ~27%): nunca fijo, porque está
// directo en el GPIO. Termina con CONFIRMAR (estable 50 ms) o al vencer el tiempo.
constexpr uint32_t ALARM_S_DEFAULT = 30;
constexpr uint32_t ALARM_S_MAX = 120;
constexpr uint32_t ALARM_BEEP_MS = 120;
constexpr uint32_t ALARM_GAP_MS = 120;
constexpr uint8_t ALARM_BEEPS = 3;
constexpr uint32_t ALARM_PAUSE_MS = 600;
constexpr uint32_t ALARM_BLINK_MS = 400;

void alarmDemo(uint32_t seconds) {
  seconds = constrain(seconds, 1UL, ALARM_S_MAX);
  if (watching) stopWatch();
  Serial.printf("[alarma] suena hasta %lu s o hasta CONFIRMAR\n", static_cast<unsigned long>(seconds));
  if (lcd != nullptr) {
    lcd->clear();
    printRow(0, " TOMAR PASTILLA");
    printRow(1, "Apreta CONFIRMAR");
  }
  const uint32_t cycleMs = ALARM_BEEPS * (ALARM_BEEP_MS + ALARM_GAP_MS) + ALARM_PAUSE_MS;
  const uint32_t start = millis();
  uint32_t lowSince = 0;
  bool confirmed = false;
  bool light = true;
  uint32_t lastBlink = start;
  while (millis() - start < seconds * 1000UL) {
    const uint32_t now = millis();
    // Patrón del buzzer, por posición dentro del ciclo.
    const uint32_t t = (now - start) % cycleMs;
    const bool inBeeps = t < ALARM_BEEPS * (ALARM_BEEP_MS + ALARM_GAP_MS);
    const bool on = inBeeps && (t % (ALARM_BEEP_MS + ALARM_GAP_MS)) < ALARM_BEEP_MS;
    digitalWrite(PIN_BUZZER, on ? HIGH : LOW);
    // Luz de fondo titilando.
    if (lcd != nullptr && now - lastBlink >= ALARM_BLINK_MS) {
      lastBlink = now;
      light = !light;
      light ? lcd->backlight() : lcd->noBacklight();
    }
    // CONFIRMAR con antirrebote.
    if (digitalRead(PIN_BTN_CONFIRM) == LOW) {
      if (lowSince == 0) lowSince = now == 0 ? 1 : now;
      if (now - lowSince >= DEBOUNCE_MS) {
        confirmed = true;
        break;
      }
    } else {
      lowSince = 0;
    }
    delay(5);
  }
  digitalWrite(PIN_BUZZER, LOW);
  setBacklight(true);
  const uint32_t tookMs = millis() - start;
  Serial.printf("[alarma] %s a los %lu ms\n", confirmed ? "CONFIRMADA" : "sin confirmar (vencio)",
                static_cast<unsigned long>(tookMs));
  if (lcd != nullptr) {
    printRow(0, confirmed ? "Toma confirmada" : "No confirmada");
    printRow(1, "");
    lastLcdMs = millis() + 3000;  // que se lea 3 s antes del refresco
  }
  if (confirmed) {
    while (digitalRead(PIN_BTN_CONFIRM) == LOW) delay(5);  // que soltarlo no cuente como pulsación
    setupButtons();
  }
}

// --- Pruebas de sueño --------------------------------------------------------------------------

volatile bool lightWoke = false;
void onLightWake() {
  lightWoke = true;
  esp_schedule();  // que el esp_delay de lightSleep termine ya, sin esperar su timer
}

// Light sleep forzado: la CPU se para, la RAM y los pines se mantienen. Despierta por tiempo o por
// cualquier botón (nivel bajo). Es lo que se puede hacer sin cablear nada a RST.
// Para saber si durmió de verdad se comparan dos relojes: el RTC del chip sigue contando dormido
// y millis() no. Si los dos dan casi lo mismo, el chip se quedó despierto (o en modem sleep).
void lightSleep(uint32_t seconds) {
  seconds = constrain(seconds, 1UL, LSLEEP_S_MAX);
  for (const Button& b : buttons) {
    if (digitalRead(b.pin) == LOW) {
      Serial.printf("[lsleep] %s esta apretado: soltalo y repeti\n", b.name);
      return;
    }
  }
  Serial.printf("[lsleep] duermo hasta %lu s o hasta que se apriete un boton. La luz del LCD se apaga y la\n"
                "[lsleep] consola no lo despierta (lo que se tipee mientras duerme se pierde).\n",
                static_cast<unsigned long>(seconds));
  if (lcd != nullptr) printRow(1, "lsleep...");
  Serial.flush();
  const bool backlightWas = lcdBacklight;
  setBacklight(false);
  quietOutputs();

  // setup() dejó la radio en forced modem sleep (fpm abierto): hay que salir antes de cambiar el tipo.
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
  timer_list = nullptr;  // sin os_timers pendientes (se restauran al volver: millis los necesita)
  const uint32_t c0 = system_get_rtc_time();
  const uint32_t m0 = millis();
  const sint8 rc = wifi_fpm_do_sleep(seconds * 1000000UL);
  if (rc == 0) {
    // Un solo timer, más largo que el sueño: el chip duerme durante esta espera.
    esp_delay(seconds * 1000UL + 1, []() { return !lightWoke; });
  }
  const uint32_t dc = system_get_rtc_time() - c0;  // en 32 bits: sobrevive al desborde
  const uint32_t awakeMs = millis() - m0;
  timer_list = savedTimers;
  const uint32_t rtcMs = static_cast<uint32_t>(((static_cast<uint64_t>(dc) * system_rtc_clock_cali_proc()) >> 12) / 1000);

  gpio_pin_wakeup_disable();
  wifi_fpm_close();
  WiFi.forceSleepBegin();  // de vuelta al modem sleep del arranque
  delay(1);

  const char* buttonDown = "ninguno";
  for (const Button& b : buttons) {
    if (digitalRead(b.pin) == LOW) buttonDown = b.name;
  }
  setupButtons();
  setBacklight(backlightWas);
  if (rc != 0) {
    Serial.printf("[lsleep] wifi_fpm_do_sleep fallo rc=%d: no durmio\n", rc);
    return;
  }
  const bool early = rtcMs + 500 < seconds * 1000UL;
  Serial.printf("[lsleep] rtc=%lu ms  millis=%lu ms  callback=%s  causa=%s  boton abajo al volver=%s\n",
                static_cast<unsigned long>(rtcMs), static_cast<unsigned long>(awakeMs), lightWoke ? "si" : "no",
                early ? "boton (antes de tiempo)" : "tiempo", buttonDown);
  Serial.printf("[lsleep] %s\n", awakeMs + 500 < rtcMs ? "DURMIO de verdad (millis se freno)"
                                                       : "NO durmio: millis avanzo igual que el RTC");
}

// Deep sleep sin despertador: D0 no va a RST, así que solo vuelve con el botón RST de la placa o
// desenchufando. Sirve para ver qué hace el buzzer de D0 mientras el chip duerme: el SDK toma
// GPIO16 y puede dejarlo en alto, con el buzzer sonando fijo desde el pin. Por eso pide confirmación.
void deepSleepForever(const char* confirm) {
  if (confirm == nullptr || strcmp(confirm, "si") != 0) {
    Serial.println("[dsleep] OJO: durante el deep sleep D0 puede quedar en alto y el buzzer sonar FIJO.\n"
                   "[dsleep] Si suena, apreta RST de la placa enseguida (o desenchufa). Para seguir: dsleep si");
    return;
  }
  Serial.println("[dsleep] deep sleep sin despertador. Volver con el boton RST de la placa o desenchufando.");
  Serial.println("[dsleep] Anotar: suena el buzzer mientras duerme? se apaga el LED azul de la placa?");
  Serial.flush();
  setBacklight(false);
  quietOutputs();
  releaseBootStraps();
  ESP.deepSleep(0);
}

// --- Consola -----------------------------------------------------------------------------------

void printHelp() {
  Serial.println(F("[diag] comandos:\n"
                   "  pins               botones, D3 y A0\n"
                   "  scan               escaneo I2C y reinicia el LCD\n"
                   "  watch on|off       informa cambios en los botones y en D3, sin acciones\n"
                   "  bl on|off          luz de fondo del LCD\n"
                   "  lcd <texto>        escribe en la linea 1 del LCD\n"
                   "  verde [duty%] [ms] pulso del verde (D8)\n"
                   "  azul [duty%] [ms]  pulso del azul (D4; tambien prende el LED de la placa)\n"
                   "  ledpol [anodo|catodo]  polaridad del LED RGB (sin argumento la muestra)\n"
                   "  beep [ms]          buzzer de D0 en alto (max 1000 ms)\n"
                   "  alarma [s]         demo del aviso: LCD titilando + bips, hasta CONFIRMAR (max 120 s)\n"
                   "  adc                promedio de A0\n"
                   "  cal <mV>           calibra A0 con la tension real de las pilas\n"
                   "  lsleep [s]         light sleep (1-268 s): despierta por tiempo o por un boton\n"
                   "  dsleep si          deep sleep sin despertador (volver con RST; el buzzer puede sonar)\n"
                   "  reset              reinicia por software"));
}

long argOr(long fallback) {
  const char* tok = strtok(nullptr, " ");
  return tok != nullptr ? strtol(tok, nullptr, 10) : fallback;
}

void handleCommand(char* line) {
  const char* name = strtok(line, " ");
  if (name == nullptr) return;
  if (strcmp(name, "help") == 0) {
    printHelp();
  } else if (strcmp(name, "pins") == 0) {
    reportPins();
  } else if (strcmp(name, "scan") == 0) {
    initLcd(scanI2c());
  } else if (strcmp(name, "watch") == 0) {
    const char* arg = strtok(nullptr, " ");
    if (arg != nullptr && strcmp(arg, "off") == 0) {
      stopWatch();
    } else if (arg == nullptr || strcmp(arg, "on") == 0) {
      startWatch();
    } else {
      Serial.println("[watch] uso: watch on|off");
    }
  } else if (strcmp(name, "bl") == 0) {
    const char* arg = strtok(nullptr, " ");
    setBacklight(arg == nullptr || strcmp(arg, "off") != 0);
    Serial.printf("[lcd] luz de fondo %s\n", lcdBacklight ? "prendida" : "apagada");
  } else if (strcmp(name, "lcd") == 0) {
    const char* text = strtok(nullptr, "");
    while (text != nullptr && *text == ' ') ++text;
    if (lcd != nullptr) {
      printRow(0, text != nullptr ? text : "");
      lastLcdMs = millis() + 5000;  // que el refresco no lo pise durante 5 s
    }
  } else if (strcmp(name, "verde") == 0 || strcmp(name, "azul") == 0) {
    const uint8_t pin = name[0] == 'v' ? PIN_LED_GREEN : PIN_LED_BLUE;
    const long duty = argOr(LED_DUTY_DEFAULT);
    const long ms = argOr(LED_MS_DEFAULT);
    pulseLed(pin, static_cast<uint8_t>(constrain(duty, 0L, 100L)), static_cast<uint32_t>(max(ms, 0L)));
  } else if (strcmp(name, "ledpol") == 0) {
    const char* arg = strtok(nullptr, " ");
    if (arg != nullptr && (strcmp(arg, "anodo") == 0 || strcmp(arg, "catodo") == 0)) {
      ledCommonCathode = arg[0] == 'c';
      quietOutputs();
    } else if (arg != nullptr) {
      Serial.println("[led] uso: ledpol anodo|catodo");
    }
    Serial.printf("[led] polaridad: %s comun (prende con el pin en %s)\n", ledCommonCathode ? "catodo" : "anodo",
                  ledCommonCathode ? "alto" : "bajo");
  } else if (strcmp(name, "beep") == 0) {
    beep(static_cast<uint32_t>(max(argOr(BEEP_MS_DEFAULT), 0L)));
  } else if (strcmp(name, "alarma") == 0) {
    alarmDemo(static_cast<uint32_t>(max(argOr(ALARM_S_DEFAULT), 1L)));
  } else if (strcmp(name, "adc") == 0) {
    const uint16_t raw = readAdc();
    Serial.printf("[adc] crudo=%u  pilas~%lu mV\n", raw, static_cast<unsigned long>(batteryMv(raw)));
  } else if (strcmp(name, "cal") == 0) {
    const long mv = argOr(0);
    const uint16_t raw = readAdc();
    if (mv <= 0 || raw == 0) {
      Serial.println("[adc] uso: cal <mV reales de las pilas>, con A0 leyendo algo");
    } else {
      mvPerCount = static_cast<float>(mv) / raw;
      Serial.printf("[adc] crudo=%u  %ld mV  ->  %.3f mV/cuenta (anotar en docs/bench.md, B0)\n", raw, mv,
                    mvPerCount);
    }
  } else if (strcmp(name, "lsleep") == 0) {
    if (watching) stopWatch();
    lightSleep(static_cast<uint32_t>(max(argOr(LSLEEP_S_DEFAULT), 1L)));
  } else if (strcmp(name, "dsleep") == 0) {
    deepSleepForever(strtok(nullptr, " "));
  } else if (strcmp(name, "reset") == 0) {
    Serial.println("[diag] reinicio");
    Serial.flush();
    quietOutputs();
    releaseBootStraps();
    ESP.restart();
  } else {
    Serial.printf("[diag] no conozco '%s'; probar help\n", name);
  }
}

bool cmdOverflow = false;

// '\r' o '\n' terminan la línea (las líneas vacías se ignoran). Una línea de más de 63 caracteres
// se descarta entera en vez de ejecutarse cortada.
void pollSerial() {
  while (Serial.available() > 0) {
    const char c = static_cast<char>(Serial.read());
    if (c == '\r' || c == '\n') {
      if (cmdOverflow) {
        Serial.printf("[diag] linea muy larga (max %u): no se ejecuta\n", static_cast<unsigned>(sizeof(cmd) - 1));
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

// Corre en user_init, después de init() (que deja D0 como entrada) y antes de los constructores y
// de setup(): es lo más temprano que puede apagar el buzzer un sketch. El pitido de la ROM y del
// bootloader, antes de esto, no se puede evitar por software.
extern "C" void preinit() {
  digitalWrite(PIN_BUZZER, LOW);
  pinMode(PIN_BUZZER, OUTPUT);
}

void setup() {
  buzzerOff();
  Serial.begin(115200);
  delay(100);
  Serial.println();
  Serial.println("[diag] Pastiya: diagnostico del armado del plano (B0 v2)");
  reportBootLevels();

  analogWriteRange(PWM_RANGE);  // duty directo en %
  quietOutputs();
  setupButtons();

  WiFi.mode(WIFI_OFF);
  WiFi.forceSleepBegin();
  delay(1);

  Serial.printf("[diag] reset: %s | chip %06X | flash %u KB\n", ESP.getResetReason().c_str(), ESP.getChipId(),
                ESP.getFlashChipRealSize() / 1024);

  Wire.begin(PIN_SDA, PIN_SCL);
  initLcd(scanI2c());
  reportPins();
  printHelp();
}

void loop() {
  pollSerial();
  watching ? updateWatch() : updateButtons();
  if (static_cast<int32_t>(millis() - lastLcdMs) >= static_cast<int32_t>(LCD_REFRESH_MS)) {
    lastLcdMs = millis();
    refreshLcd();
  }
  delay(5);
}
