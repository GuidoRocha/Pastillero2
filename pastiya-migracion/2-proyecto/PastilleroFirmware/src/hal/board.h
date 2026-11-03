#pragma once
#include <stdint.h>

// Pines del armado de ADR 0004 (sueno de ADR 0005): botones DIA/HORA, buzzer, LED RGB,
// transistor del LCD y A0. Patrones copiados de bench/diag_ds/main.cpp. GPIO16 (D0, unido a RST
// por 47 kOhm) no se toca nunca.
namespace hal {

// En preinit(): buzzer (GPIO14) en LOW lo antes posible.
void preinitOutputs();
// En setup(): botones con pull-up, LEDs apagados (entrada), LCD sin alimentar, PWM en %.
void initPins();

// true = apretado (nivel bajo). Solo DIA y HORA: CONFIRMAR va a RST.
bool buttonRaw(uint8_t pin);
#ifdef TEST_HOOKS
// Entorno de prueba: simula DIA y/o HORA apretados durante `ms`.
void injectButtons(bool day, bool hour, uint32_t ms);
#endif
bool anyButtonRaw();

// Niveles de GPIO0, GPIO2 y GPIO15 al arrancar (antes de initPins): diagnostico de los pines
// de arranque cargados por los LEDs (ADR 0004, sin medir).
struct StrapLevels {
  bool gpio0 = true;
  bool gpio2 = true;
  bool gpio15 = false;
};
StrapLevels readStraps();

// Buzzer activo directo al GPIO: nunca prendido mas de cfg::BUZZER_MAX_ON_MS seguidos
// (`buzzerSafetyTick` lo corta si alguien se olvida).
void buzzer(bool on);
bool buzzerIsOn();
void buzzerSafetyTick();
// Corte independiente del loop: una interrupcion del timer1 cada 100 ms baja GPIO14 si lleva
// mas de ~1,1 s en alto seguido (corre aunque el loop este colgado; no en el volcado de una
// excepcion, que lo cubre custom_crash_callback, ni en un watchdog de hardware).
void startBuzzerWatchdog();
// Light sleep: el timer1 se para antes de dormir (con el buzzer en bajo) y vuelve al despertar.
void pauseBuzzerWatchdog();
void resumeBuzzerWatchdog();

void ledBlue(bool on);
void ledGreen(bool on);
// Buzzer en bajo y LEDs apagados (entrada).
void quietOutputs();
// Transistor del LCD (D8): true = modulo alimentado. Apagado = salida en bajo (tambien dormido).
void lcdSupply(bool on);
// Antes de ESP.restart o del modo carga: buzzer OUTPUT LOW (como entrada queda suelto y zumba
// bajito; GPIO14 no es pin de arranque), LEDs y pines de arranque (GPIO0, GPIO2 y GPIO15) como
// entrada, con los pull-up/pull-down de la placa. NO antes del light sleep: ahi el LCD queda
// OUTPUT LOW (el transistor cortado).
void releaseForReset();

// A0 promediado (cfg: adc::SAMPLES lecturas, ~2 ms cada una).
uint16_t readBatteryRaw();

}  // namespace hal
