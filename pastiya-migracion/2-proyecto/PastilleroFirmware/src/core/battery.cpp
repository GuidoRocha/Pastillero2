#include "core/battery.h"

#include <stdio.h>

namespace core {

namespace {

struct Point {
  uint16_t cellMv;
  uint8_t percent;
};

// De mayor a menor tension (3 AA alcalinas, descarga lenta; ADR 0005).
constexpr Point TABLE[] = {
    {1550, 100}, {1500, 90}, {1450, 80}, {1400, 65}, {1350, 50},
    {1300, 35},  {1250, 20}, {1200, 10}, {1150, 5},  {1100, 0},
};
constexpr size_t POINTS = sizeof(TABLE) / sizeof(TABLE[0]);
constexpr uint32_t CELLS = 3;

}  // namespace

uint8_t batteryPercent(uint16_t packMv) {
  // En mV del paquete (x3) para no perder el resto de dividir por 3.
  const uint32_t mv = packMv;
  if (mv >= TABLE[0].cellMv * CELLS) return TABLE[0].percent;
  for (size_t i = 1; i < POINTS; i += 1) {
    const uint32_t lo = TABLE[i].cellMv * CELLS;
    if (mv < lo) continue;
    const uint32_t hi = TABLE[i - 1].cellMv * CELLS;
    const uint32_t pLo = TABLE[i].percent;
    const uint32_t pHi = TABLE[i - 1].percent;
    // Redondeo al entero mas cercano.
    const uint32_t num = (mv - lo) * (pHi - pLo);
    const uint32_t den = hi - lo;
    return static_cast<uint8_t>(pLo + (num + den / 2) / den);
  }
  return 0;
}

BatteryState batteryState(uint16_t packMv, uint16_t usbMv, uint8_t lowPercent) {
  return batteryState(packMv, usbMv, usbMv, false, lowPercent);
}

BatteryState batteryState(uint16_t packMv, uint16_t usbMv, uint16_t usbExitMv, bool wasUsb, uint8_t lowPercent) {
  if (packMv < BATTERY_MIN_VALID_MV) return BatteryState::Unknown;
  // Ya enchufado: sigue asi mientras no baje de usbExitMv. Si no: entra solo pasando usbMv.
  const bool usb = wasUsb ? packMv >= usbExitMv : packMv > usbMv;
  if (usb) return BatteryState::Usb;
  return batteryPercent(packMv) <= lowPercent ? BatteryState::Low : BatteryState::Ok;
}

bool batteryRow(uint16_t packMv, uint16_t usbMv, uint8_t lowPercent, char* out, size_t cap) {
  return batteryRow(packMv, usbMv, usbMv, false, lowPercent, out, cap);
}

bool calibrationFactor(uint32_t realMv, uint16_t raw, float minFactor, float maxFactor, float& out) {
  if (raw == 0 || realMv == 0) return false;
  const float f = static_cast<float>(realMv) / static_cast<float>(raw);
  if (!(f >= minFactor && f <= maxFactor)) return false;
  out = f;
  return true;
}

bool batteryRow(uint16_t packMv, uint16_t usbMv, uint16_t usbExitMv, bool wasUsb, uint8_t lowPercent, char* out,
                size_t cap) {
  if (out == nullptr || cap == 0) return false;
  out[0] = '\0';
  switch (batteryState(packMv, usbMv, usbExitMv, wasUsb, lowPercent)) {
    case BatteryState::Unknown:
      return false;
    case BatteryState::Usb:
      snprintf(out, cap, "Enchufado");
      return true;
    case BatteryState::Low:
      snprintf(out, cap, "PILAS BAJAS %u%%", static_cast<unsigned>(batteryPercent(packMv)));
      return true;
    case BatteryState::Ok:
      snprintf(out, cap, "Pilas %u%%", static_cast<unsigned>(batteryPercent(packMv)));
      return true;
  }
  return false;
}

}  // namespace core
