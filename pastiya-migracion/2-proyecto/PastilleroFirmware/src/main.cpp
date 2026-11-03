// Firmware del producto, etapa standalone sobre el armado de ADR 0004 con light sleep (ADR
// 0005): sin DS3231 ni backend todavia. Toda la logica vive en app/; aca solo el arranque y el
// loop.
#include <Arduino.h>

#include "app/app.h"
#include "console/console.h"
#include "hal/board.h"

extern "C" {
#include "user_interface.h"
}

namespace {
app::App pastiya;
console::Console serialConsole(pastiya);
}  // namespace

// Corre en user_init, antes de los constructores y de setup(): lo mas temprano que se puede
// apagar el buzzer de D5 (GPIO14). D0 (GPIO16) no se toca: esta unido a RST (47 kOhm).
extern "C" void preinit() { hal::preinitOutputs(); }

// Calibracion completa de la radio en cada arranque (~200 ms) y seguimiento del corrimiento de
// frecuencia del cristal. El core solo recalibra la potencia (phy_init_data[114] = 1) y deja la
// correccion de frecuencia apagada; en este D1 mini clon eso dejaba el portal casi inservible
// (1 de 8 conexiones); con esto, 8 de 8 en el banco bench_ap (28/10). user_rf_pre_init corre
// antes de iniciar la radio solo con el SDK 2.2.x (el de por defecto del core 3.1.2).
RF_PRE_INIT() {
  system_phy_set_powerup_option(3);
  system_phy_freq_trace_enable(true);
}

void setup() { pastiya.begin(); }

void loop() {
  serialConsole.poll();
  pastiya.loop();
  delay(5);  // cede al sistema; nada en el loop bloquea mas de unos ms
}
