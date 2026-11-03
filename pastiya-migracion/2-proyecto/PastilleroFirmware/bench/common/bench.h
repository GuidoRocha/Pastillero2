#pragma once
// Utilidades compartidas por los firmwares de banco (spec §13, F0). No es codigo de
// producto: no entra en src/. Todo sale por serie a 115200 con el prefijo [bench].
#include <Arduino.h>
#include <stdint.h>

#include "config.h"

namespace bench {

// Banner con el nombre del firmware, la version y el estado de los pines de despertar.
void banner(const char* name);

// Escanea el bus I2C e imprime las direcciones que responden (DS3231 en 0x68, PCF8574 en 0x20).
void i2cScan();

// Estado del banco en la memoria RTC con CRC32 (spec §9): sobrevive al deep sleep y al
// reset, se pierde con un corte de energia.
struct RtcState {
  uint32_t wakeCount = 0;
  uint32_t expectedWakeUtc = 0;  // B3: hora de la proxima alarma programada
  uint16_t ok = 0;               // B3: despertares a tiempo (<= 10 s)
  uint16_t fail = 0;             // B3: fallos de despertar
};

// false si no habia nada valido (arranque en frio): `state` queda en cero.
bool rtcLoad(RtcState& state);
void rtcSave(const RtcState& state);

// Contador de despertares: devuelve el numero de este despertar (1 = primero).
uint32_t rtcWakeCounterNext();
void rtcWakeCounterReset();

// Apaga el radio Wi-Fi para que no pese en la medicion.
void radioOff();

// Deep sleep con el radio apagado al despertar. `seconds = 0` = para siempre (hasta RST).
[[noreturn]] void sleepNow(uint32_t seconds);

// Espera `ms` con yield() para no disparar el watchdog.
void wait(uint32_t ms);

// Buzzer por el transistor de D7.
void buzzer(bool on);
void beep(uint16_t ms);

// Lee una linea de la consola sin bloquear; true si hay una completa.
bool readLine(char* buf, size_t cap);

}  // namespace bench
