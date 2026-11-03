#pragma once
#include <stdint.h>

// Bitmask de dias de la semana del contrato (spec §7): bit 0 = lunes ... bit 6 = domingo;
// 127 = todos. Puro, sin Arduino.h.
namespace core {

constexpr uint8_t DAY_MON = 0;
constexpr uint8_t DAY_SUN = 6;
constexpr uint8_t ALL_DAYS_MASK = 0x7F;

constexpr uint8_t dayBit(uint8_t dayIndex) { return static_cast<uint8_t>(1u << dayIndex); }

constexpr bool isValidDaysMask(uint8_t mask) { return mask != 0 && mask <= ALL_DAYS_MASK; }

constexpr bool hasDay(uint8_t mask, uint8_t dayIndex) {
  return dayIndex <= DAY_SUN && (mask & dayBit(dayIndex)) != 0;
}

// Dias enteros desde 1970-01-01 (division con piso, tambien para valores negativos).
constexpr int32_t daysSinceEpoch(int64_t epochSeconds) {
  return static_cast<int32_t>(epochSeconds >= 0 ? epochSeconds / 86400
                                                : -((-epochSeconds + 86399) / 86400));
}

// Indice de dia de semana del contrato (0 = lunes) para un instante en segundos.
// 1970-01-01 fue jueves (indice 3).
constexpr uint8_t weekdayIndex(int64_t localSeconds) {
  int32_t days = daysSinceEpoch(localSeconds);
  int32_t idx = (days + 3) % 7;
  if (idx < 0) idx += 7;
  return static_cast<uint8_t>(idx);
}

// Dia de la semana en los registros del DS3231 (0x03 del reloj y 0x0A de la Alarma 1):
// 1 = lunes ... 7 = domingo. El chip no fija que dia es el 1; solo exige que reloj y alarma
// usen el mismo valor, y lo incrementa 7 -> 1 a medianoche. Es tambien lo que escribe
// RTClib 2.1.4 (`dowToDS3231(d) { return d == 0 ? 7 : d; }` sobre `dayOfTheWeek()` con
// 0 = domingo, en `adjust()` y en `setAlarm1()`). Esta es la UNICA funcion que expresa la
// convencion: ds3231.cpp la usa para el reloj y para la alarma (ADR 0001).
constexpr uint8_t ds3231DayOfWeek(uint8_t dayIndex) { return static_cast<uint8_t>(dayIndex + 1); }

// Inversa: registro 1..7 -> indice del contrato (0 = lunes); 0xFF si el valor no es valido.
constexpr uint8_t dayIndexFromDs3231(uint8_t reg) {
  return reg >= 1 && reg <= 7 ? static_cast<uint8_t>(reg - 1) : static_cast<uint8_t>(0xFF);
}

}  // namespace core
