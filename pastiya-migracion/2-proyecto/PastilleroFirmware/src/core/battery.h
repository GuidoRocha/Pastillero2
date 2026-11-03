#pragma once
#include <stddef.h>
#include <stdint.h>

// Pilas en la pantalla (ADR 0005), puro: porcentaje de 3 AA alcalinas en serie a partir de la
// tension medida en A0, y los textos de la fila 1 del reposo.
namespace core {

// Debajo de esto la lectura no es real (A0 sin divisor, sin calibrar): no se muestra nada.
constexpr uint16_t BATTERY_MIN_VALID_MV = 1000;

// Porcentaje (0..100) por la tabla por celda (tension / 3), interpolando entre puntos:
// 1,55 V = 100 %, 1,50 = 90, 1,45 = 80, 1,40 = 65, 1,35 = 50, 1,30 = 35, 1,25 = 20, 1,20 = 10,
// 1,15 = 5, <= 1,10 = 0. Por encima de 1,55 V, 100.
uint8_t batteryPercent(uint16_t packMv);

enum class BatteryState : uint8_t {
  Unknown,  // sin lectura (< BATTERY_MIN_VALID_MV)
  Usb,      // > usbMv: alimentado por el cable, el porcentaje no significa nada
  Ok,
  Low,      // porcentaje <= lowPercent
};

// Sin histeresis: Usb con packMv > usbMv (equivale a la de abajo con wasUsb = false).
BatteryState batteryState(uint16_t packMv, uint16_t usbMv, uint8_t lowPercent);

// Con histeresis para el "Enchufado" (28/10: cerca de 4,9 V la pantalla saltaba entre
// "Enchufado" y "Pilas 100%"): entra en Usb con packMv > usbMv y sale recien con
// packMv < usbExitMv; entre los dos queda como estaba (`wasUsb`, lo guarda quien llama). Una
// lectura invalida siempre es Unknown.
BatteryState batteryState(uint16_t packMv, uint16_t usbMv, uint16_t usbExitMv, bool wasUsb, uint8_t lowPercent);

// Fila del reposo: "Pilas 85%", "Enchufado" o "PILAS BAJAS 15%". false (y `out` vacio) sin
// lectura: la rotacion no la incluye.
bool batteryRow(uint16_t packMv, uint16_t usbMv, uint8_t lowPercent, char* out, size_t cap);
// Igual, con la histeresis del "Enchufado" (ver batteryState).
bool batteryRow(uint16_t packMv, uint16_t usbMv, uint16_t usbExitMv, bool wasUsb, uint8_t lowPercent, char* out,
                size_t cap);

// `cal <mV>`: factor (mV por cuenta de A0) = realMv / raw. false (y `out` sin tocar) si raw o
// realMv son 0 o el factor queda fuera de [minFactor, maxFactor] (una medicion equivocada).
bool calibrationFactor(uint32_t realMv, uint16_t raw, float minFactor, float maxFactor, float& out);

}  // namespace core
