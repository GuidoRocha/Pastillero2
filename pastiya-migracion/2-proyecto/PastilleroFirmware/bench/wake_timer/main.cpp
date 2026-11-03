// bench_wake_timer — despertar por temporizador (docs/bench.md, tabla B2).
//
// Requiere el diodo D0 -> RST (anodo en RST, catodo en D0). Duerme SLEEP_S segundos,
// despierta, suma 1 al contador en memoria RTC, imprime y vuelve a dormir. Se cuentan
// 20 ciclos por consola y se compara el tiempo real entre despertares con SLEEP_S.
//
// Si el chip no despierta: falta el diodo, esta al reves, o D0 no esta cableado a RST.
// Si el USB se queda pegado en "boot mode", desconectar y reconectar: es normal en la
// primera carga con D0 cableado.
#include "../common/bench.h"

constexpr uint32_t SLEEP_S = 30;

void setup() {
  bench::banner("wake_timer");
  const uint32_t wake = bench::rtcWakeCounterNext();
  Serial.printf("[bench] despertar #%lu por temporizador (esperado cada %lu s)\n",
                static_cast<unsigned long>(wake), static_cast<unsigned long>(SLEEP_S));
  if (digitalRead(pin_v0::BUTTON) == LOW) {
    Serial.println("[bench] boton apretado al arrancar: reinicio el contador y espero 3 s");
    bench::rtcWakeCounterReset();
    bench::wait(3000);
  }
  bench::radioOff();
  bench::beep(50);
  bench::wait(500);  // que el mensaje salga por serie antes de dormir
  bench::sleepNow(SLEEP_S);
}

void loop() {}
