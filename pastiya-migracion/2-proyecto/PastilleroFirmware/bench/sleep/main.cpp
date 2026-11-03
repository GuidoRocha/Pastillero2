// bench_sleep — consumo en deep sleep (docs/bench.md, tabla B1).
//
// Arranca, muestra que responde por I2C, apaga el radio y se duerme para siempre
// (solo RST lo despierta). La medicion es con el multimetro en serie con las pilas,
// SIN el cable USB conectado: el chip USB-serie del D1 Mini consume por su cuenta.
//
// Variantes que se anotan en la tabla: (a) D1 Mini solo, (b) + DS3231, (c) + DS3231 +
// PCF8574 con los LEDs apagados. Mismo firmware; cambia lo conectado.
#include "../common/bench.h"

void setup() {
  bench::banner("sleep");
  bench::i2cScan();
  bench::radioOff();
  Serial.println("[bench] en 5 s me duermo hasta RST. Desconectar USB y medir mA en serie con las pilas.");
  Serial.println("[bench] criterio spec §4: < 0,30 mA avanzar; > 0,50 mA no avanzar.");
  bench::wait(5000);
  bench::sleepNow(0);
}

void loop() {}
