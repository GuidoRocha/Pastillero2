#include "hal/board.h"

#include <Arduino.h>

#include "config.h"
#include "core/elapsed.h"

namespace hal {

namespace {

constexpr uint8_t PWM_RANGE = 100;
constexpr uint8_t BUTTONS[] = {pin::BTN_DAY, pin::BTN_HOUR};

bool buzzerOn = false;
bool buzzerOutput = false;  // el pin del buzzer ya es salida (preinitOutputs)
uint32_t buzzerOnSinceMs = 0;

// Watchdog del buzzer en el timer1: 312,5 kHz (DIV256) -> 31250 cuentas = 100 ms.
constexpr uint32_t WD_PERIOD_TICKS = 31250;
constexpr uint8_t WD_MAX_TICKS = static_cast<uint8_t>(cfg::BUZZER_MAX_ON_MS / 100u + 1u);  // ~1,1 s
volatile uint8_t wdHighTicks = 0;
volatile bool wdCut = false;

void IRAM_ATTR buzzerWatchdogIsr() {
  if ((GPO & (1u << pin::BUZZER)) == 0) {
    wdHighTicks = 0;
    return;
  }
  if (wdHighTicks < 255) wdHighTicks = static_cast<uint8_t>(wdHighTicks + 1);
  if (wdHighTicks > WD_MAX_TICKS) {
    GPOC = (1u << pin::BUZZER);  // latch en bajo (el pin sigue de salida: queda callado)
    wdCut = true;
  }
}

// Catodo comun a masa: prende con el pin en ALTO. Primero el latch y despues la salida: sin
// un instante en bajo (en GPIO2 prenderia el LED azul de la placa).
void ledOn(uint8_t p) {
  digitalWrite(p, HIGH);
  pinMode(p, OUTPUT);
}

// Apagado:
//   azul (GPIO2) = entrada, con el brillo tenue aceptado: en bajo prenderia el LED de la placa.
//   verde (GPIO0) = salida en bajo. Como entrada, el pull-up de 10k de la placa lo dejaba con un
//   brillo que se ve fuerte (el ojo es muy sensible al verde) y el duenio lo confundia con un
//   indicador; en bajo queda apagado del todo a cambio de ~0,33 mA en ese pull-up. GPIO0 es pin de
//   arranque: releaseForReset y el crash callback lo vuelven a entrada antes de reiniciar.
void ledOff(uint8_t p) {
  if (p == pin::LED_GREEN) {
    digitalWrite(p, LOW);  // latch en bajo antes de la salida (y corta un PWM)
    pinMode(p, OUTPUT);
    return;
  }
  pinMode(p, INPUT);
  digitalWrite(p, LOW);  // latch en bajo para la proxima vez (y corta un PWM)
}

}  // namespace

void preinitOutputs() {
  digitalWrite(pin::BUZZER, LOW);  // primero el latch, despues la salida: sin pico en alto
  pinMode(pin::BUZZER, OUTPUT);
  buzzerOutput = true;
}

void initPins() {
  preinitOutputs();
  analogWriteRange(PWM_RANGE);
  for (uint8_t p : BUTTONS) pinMode(p, INPUT_PULLUP);  // NUNCA salida: los botones van a masa
  ledOff(pin::LED_GREEN);
  ledOff(pin::LED_BLUE);
  lcdSupply(false);
}

StrapLevels readStraps() {
  StrapLevels s;
  s.gpio0 = digitalRead(pin::LED_GREEN) == HIGH;
  s.gpio2 = digitalRead(pin::LED_BLUE) == HIGH;
  s.gpio15 = digitalRead(pin::LCD_POWER) == HIGH;
  return s;
}

void startBuzzerWatchdog() {
  timer1_isr_init();
  timer1_attachInterrupt(buzzerWatchdogIsr);
  timer1_enable(TIM_DIV256, TIM_EDGE, TIM_LOOP);
  timer1_write(WD_PERIOD_TICKS);
}

#ifdef TEST_HOOKS
// Solo en el entorno de prueba (d1mini_test): botones simulados por consola (`press`).
namespace {
bool injDay = false;
bool injHour = false;
uint32_t injUntilMs = 0;
}  // namespace

void injectButtons(bool day, bool hour, uint32_t ms) {
  injDay = day;
  injHour = hour;
  injUntilMs = millis() + ms;
}

bool buttonRaw(uint8_t p) {
  if (static_cast<int32_t>(injUntilMs - millis()) > 0 && ((p == pin::BTN_DAY && injDay) || (p == pin::BTN_HOUR && injHour))) {
    return true;
  }
  return digitalRead(p) == LOW;
}
#else
bool buttonRaw(uint8_t p) { return digitalRead(p) == LOW; }
#endif

bool anyButtonRaw() {
  for (uint8_t p : BUTTONS) {
    if (buttonRaw(p)) return true;
  }
  return false;
}

void buzzer(bool on) {
  if (on && !buzzerOn) buzzerOnSinceMs = millis();
  buzzerOn = on;
#ifdef TEST_MUTE
  // Entorno de prueba nocturno: la lógica cree que suena, el pin nunca sube.
  digitalWrite(pin::BUZZER, LOW);
#else
  digitalWrite(pin::BUZZER, on ? HIGH : LOW);
#endif
  if (!buzzerOutput) {
    pinMode(pin::BUZZER, OUTPUT);
    buzzerOutput = true;
  }
}

bool buzzerIsOn() { return buzzerOn; }

void buzzerSafetyTick() {
  if (wdCut) {
    wdCut = false;
    buzzer(false);
    Serial.println("[bz] corte de seguridad del timer1: el buzzer estuvo prendido mas de 1 s (loop trabado?)");
    return;
  }
  if (buzzerOn && core::elapsedMs(millis(), buzzerOnSinceMs) >= cfg::BUZZER_MAX_ON_MS) {
    buzzer(false);
    Serial.println("[bz] corte de seguridad: el buzzer estuvo prendido 1 s seguido");
  }
}

void ledBlue(bool on) { on ? ledOn(pin::LED_BLUE) : ledOff(pin::LED_BLUE); }

void ledGreen(bool on) { on ? ledOn(pin::LED_GREEN) : ledOff(pin::LED_GREEN); }

void quietOutputs() {
  buzzer(false);
  ledGreen(false);
  ledBlue(false);
}

void lcdSupply(bool on) {
  digitalWrite(pin::LCD_POWER, on ? HIGH : LOW);
  pinMode(pin::LCD_POWER, OUTPUT);
}

void releaseForReset() {
  // El buzzer queda OUTPUT LOW: GPIO14 no es pin de arranque, y como entrada queda suelto y
  // zumba bajito. rebootIntoUartDownloadMode (`flash`) no toca los GPIO: asi queda callado toda
  // la carga. (Con RST abajo o en los primeros ms del arranque el chip lo suelta igual: eso solo
  // lo calla un pull-down en hardware.)
  buzzer(false);
  pinMode(pin::LED_GREEN, INPUT);
  pinMode(pin::LED_BLUE, INPUT);
  pinMode(pin::LCD_POWER, INPUT);  // el 10k a masa de la placa: LCD apagado y strap en bajo
}

void pauseBuzzerWatchdog() {
  buzzer(false);  // en bajo antes de quedarse sin el corte del timer1
  timer1_disable();
  wdHighTicks = 0;
}

void resumeBuzzerWatchdog() {
  wdHighTicks = 0;
  timer1_enable(TIM_DIV256, TIM_EDGE, TIM_LOOP);
  timer1_write(WD_PERIOD_TICKS);
}

uint16_t readBatteryRaw() {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < adc::SAMPLES; i += 1) {
    sum += analogRead(A0);
    delay(2);
  }
  return static_cast<uint16_t>(sum / adc::SAMPLES);
}

}  // namespace hal

// Excepcion o watchdog de software: el core imprime el panico y la pila (bloqueante, a 115200)
// y RECIEN AL FINAL llama a este callback antes de reiniciar. Hasta ahi el buzzer (sin
// transistor) sigue como estaba: lo acota el watchdog del timer1 (startBuzzerWatchdog) si las
// interrupciones siguen andando. En un watchdog de hardware no hay callback. Aca, con los
// registros directo: buzzer OUTPUT LOW (suelto zumba bajito; GPIO14 no es pin de arranque) y
// como entrada los pines de arranque (LEDs en GPIO0/GPIO2 y el transistor del LCD en GPIO15),
// por si el reinicio vuelve a leerlos. No toca GPIO16.
extern "C" void custom_crash_callback(struct rst_info*, uint32_t, uint32_t) {
  GPOC = (1u << pin::BUZZER);  // latch en bajo
  GPES = (1u << pin::BUZZER);  // y salida
  GPEC = (1u << pin::LED_GREEN) | (1u << pin::LED_BLUE) | (1u << pin::LCD_POWER);
}
