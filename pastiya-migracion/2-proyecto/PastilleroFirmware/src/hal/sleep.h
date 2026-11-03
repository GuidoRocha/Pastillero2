#pragma once
#include <stdint.h>

#include "core/wake_state.h"

// Light sleep forzado (ADR 0005), el de la version 1 (copiado de lightSleep() de bench/diag,
// medido en esta placa): la CPU se para, RAM y pines se mantienen (el buzzer como OUTPUT LOW
// queda callado, el LCD sigue sin alimentar); despierta por tiempo (<= 268 s por llamada) o por
// nivel bajo en DIA/HORA. millis() no avanza dormido: el tiempo dormido se mide con el RTC del
// chip. Nunca deep sleep: con D0 unido a RST por 47 kOhm el despertador ya no llega, y con el
// cable directo el despertar por timer colgaba la placa (ADR 0005).
namespace hal {

struct SleepResult {
  bool slept = false;       // false: wifi_fpm_do_sleep fallo, no durmio
  uint32_t rtcMs = 0;       // lo que paso segun el RTC
  uint32_t awakeMs = 0;     // lo que avanzo millis durante la llamada
  uint32_t sleptMs = 0;     // rtcMs - awakeMs: lo que hay que sumarle al reloj
  bool callback = false;    // desperto el SDK (tiempo o boton)
};

// Bits de `wakeMask`: que botones despiertan (un boton trabado se excluye para que no despierte
// en bucle; dormido queda sin pull-up para no gastar en el y vuelve a INPUT_PULLUP al volver).
constexpr uint8_t WAKE_DAY = 0x01;
constexpr uint8_t WAKE_HOUR = 0x02;

// `ms` se recorta a [1, cfg::LIGHT_SLEEP_HW_MAX_S]. Quien llama deja antes el LCD sin alimentar
// y el buzzer y los LEDs apagados. El watchdog del buzzer (timer1) se pausa mientras dura.
SleepResult lightSleep(uint32_t ms, uint8_t wakeMask);

// RTC del chip: ticks y calibracion (us por tick en Q12).
uint32_t rtcTicks();
uint32_t rtcCali();

// Motivo del reset reducido (core::ResetKind) y su nombre para los logs.
core::ResetKind resetKind();
const char* resetReasonName();
unsigned resetReasonRaw();  // rst_info.reason tal cual (para el log [wake])

}  // namespace hal
