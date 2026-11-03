// bench_wake_button — despertar por el boton (docs/bench.md, tabla B4).
//
// Cableado bajo prueba (spec §3): boton -> RC (1 k + 1 uF) -> RST a masa, y el mismo
// boton a D6 (INPUT_PULLUP). Al despertar lee D6: si esta en bajo, el despertar fue por
// el boton (la persona todavia lo tiene apretado en los primeros ms). Mide cuanto queda
// apretado: >= 5 s = pulsacion larga (doble beep, como el portal de spec §10).
// 20 pulsaciones seguidas, cada una despierta y se clasifica bien = pasa.
//
// Que mirar: si no despierta, el pulso del RC en RST es muy corto o el boton no llega
// a RST. Si despierta pero D6 dice "alto", el boton se solto antes de que arranque el
// chip (~100 ms): anotar cuantas veces pasa. Si el chip se reinicia mientras se mantiene
// apretado, la constante RC es muy larga.
#include "../common/bench.h"

void setup() {
  bench::banner("wake_button");
  const bool pressedAtBoot = digitalRead(pin_v0::BUTTON) == LOW;
  const uint32_t wake = bench::rtcWakeCounterNext();
  Serial.printf("[bench] despertar #%lu · D6 al arrancar: %s\n", static_cast<unsigned long>(wake),
                pressedAtBoot ? "BAJO -> boton" : "alto -> NO fue el boton (temporizador/ruido/USB)");
  if (pressedAtBoot) {
    const uint32_t start = millis();
    bool longPress = false;
    while (digitalRead(pin_v0::BUTTON) == LOW) {
      if (!longPress && millis() - start >= cfg::LONG_PRESS_MS) {
        longPress = true;
        bench::beep(60);
        bench::wait(80);
        bench::beep(60);
        Serial.println("[bench] pulsacion LARGA (>= 5 s): doble beep");
      }
      delay(10);
      yield();
    }
    const uint32_t held = millis() - start;
    Serial.printf("[bench] boton soltado a los %lu ms -> %s\n", static_cast<unsigned long>(held),
                  longPress ? "larga" : "corta");
    if (!longPress) bench::beep(40);
  }
  bench::radioOff();
  Serial.println("[bench] a dormir hasta el proximo boton (o RST)");
  bench::wait(200);
  bench::sleepNow(0);
}

void loop() {}
