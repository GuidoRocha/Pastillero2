#include "hal/sleep.h"

#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <coredecls.h>

#include "config.h"
#include "core/wall_clock.h"
#include "hal/board.h"

extern "C" {
#include "gpio.h"
#include "user_interface.h"
}

// Lista de os_timers del SDK: con un timer pendiente antes del final del sueno, el light sleep
// temporizado se queda en modem sleep (LowPowerDemo del core). Fuera del namespace: es C.
extern "C" os_timer_t* timer_list;

namespace hal {

namespace {

constexpr uint8_t WAKE_PINS[2] = {pin::BTN_DAY, pin::BTN_HOUR};
volatile bool woke = false;

void onWake() {
  woke = true;
  esp_schedule();  // que el esp_delay termine ya, sin esperar su timer
}

}  // namespace

uint32_t rtcTicks() { return system_get_rtc_time(); }
uint32_t rtcCali() { return system_rtc_clock_cali_proc(); }

SleepResult lightSleep(uint32_t ms, uint8_t wakeMask) {
  SleepResult r;
  const uint32_t maxMs = cfg::LIGHT_SLEEP_HW_MAX_S * 1000u;
  if (ms < 1) ms = 1;
  if (ms > maxMs) ms = maxMs;

  // Los pines quedan como estan: buzzer OUTPUT LOW, LCD_POWER OUTPUT LOW, LEDs INPUT. Un boton
  // que no despierta (trabado) va sin pull-up mientras dure (NUNCA salida: va a masa).
  for (uint8_t i = 0; i < 2; i += 1) {
    if ((wakeMask & (1u << i)) == 0) pinMode(WAKE_PINS[i], INPUT);
  }
  pauseBuzzerWatchdog();  // el buzzer esta en bajo: sin interrupciones del timer1 dormido

  // La radio esta en forced modem sleep (fpm abierto, hal/net): salir antes de cambiar el tipo.
  if (wifi_fpm_get_sleep_type() != NONE_SLEEP_T) {
    wifi_fpm_do_wakeup();
    wifi_fpm_close();
  }
  woke = false;
  wifi_fpm_set_sleep_type(LIGHT_SLEEP_T);
  wifi_fpm_open();
  for (uint8_t i = 0; i < 2; i += 1) {
    if ((wakeMask & (1u << i)) != 0) gpio_pin_wakeup_enable(GPIO_ID_PIN(WAKE_PINS[i]), GPIO_PIN_INTR_LOLEVEL);
  }
  wifi_fpm_set_wakeup_cb(onWake);

  os_timer_t* const savedTimers = timer_list;
  timer_list = nullptr;  // sin os_timers pendientes (se restauran al volver: millis los necesita)
  const uint32_t c0 = system_get_rtc_time();
  const uint32_t m0 = millis();
  const sint8 rc = wifi_fpm_do_sleep(ms * 1000u);
  if (rc == 0) {
    // Un solo timer, mas largo que el sueno: el chip duerme durante esta espera.
    esp_delay(ms + 1, []() { return !woke; });
  }
  const uint32_t dc = system_get_rtc_time() - c0;  // en 32 bits: sobrevive al desborde
  r.awakeMs = millis() - m0;
  timer_list = savedTimers;
  r.rtcMs = static_cast<uint32_t>(core::rtcTicksToUs(dc, system_rtc_clock_cali_proc()) / 1000u);

  gpio_pin_wakeup_disable();
  wifi_fpm_close();
  WiFi.forceSleepBegin();  // de vuelta al modem sleep con la radio apagada
  delay(1);

  for (uint8_t i = 0; i < 2; i += 1) {
    if ((wakeMask & (1u << i)) == 0) pinMode(WAKE_PINS[i], INPUT_PULLUP);
  }
  resumeBuzzerWatchdog();

  r.slept = rc == 0;
  r.callback = woke;
  r.sleptMs = r.rtcMs > r.awakeMs ? r.rtcMs - r.awakeMs : 0;
  return r;
}

core::ResetKind resetKind() {
  switch (ESP.getResetInfoPtr()->reason) {
    case REASON_EXT_SYS_RST:  // pin RST: CONFIRMAR (medido: 6), el RESET de la placa o el USB
      return core::ResetKind::External;
    case REASON_SOFT_RESTART:
      return core::ResetKind::Software;
    case REASON_WDT_RST:
    case REASON_EXCEPTION_RST:
    case REASON_SOFT_WDT_RST:
      return core::ResetKind::Crash;
    default:
      // Encendido y "deep sleep awake" (5): este firmware no hace deep sleep (ADR 0005), asi
      // que un 5 no es CONFIRMAR conocido: no confirma ni guarda nada.
      return core::ResetKind::PowerOn;
  }
}

const char* resetReasonName() {
  switch (ESP.getResetInfoPtr()->reason) {
    case REASON_DEFAULT_RST: return "encendido";
    case REASON_WDT_RST: return "watchdog";
    case REASON_EXCEPTION_RST: return "excepcion";
    case REASON_SOFT_WDT_RST: return "watchdog de software";
    case REASON_SOFT_RESTART: return "reinicio por software";
    case REASON_DEEP_SLEEP_AWAKE: return "deep sleep (no deberia pasar: este firmware no lo usa)";
    case REASON_EXT_SYS_RST: return "pin RST (CONFIRMAR)";
    default: return "?";
  }
}

unsigned resetReasonRaw() { return static_cast<unsigned>(ESP.getResetInfoPtr()->reason); }

}  // namespace hal
