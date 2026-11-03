#pragma once
#include <stdint.h>

// Conversiones de calendario puras (gregoriano proleptico, sin zona): instante -> dia,
// hora y dia de la semana; dias <-> fecha civil. Sin time.h: igual en el chip y en native.
namespace core {

struct CivilTime {
  int32_t day = 0;      // dias desde 1970-01-01
  uint8_t hour = 0;
  uint8_t minute = 0;
  uint8_t second = 0;
  uint8_t weekday = 0;  // 0 = lunes (contrato)
};

struct CalendarDate {
  int32_t year = 1970;
  uint8_t month = 1;
  uint8_t day = 1;
};

CivilTime toCivil(int64_t seconds);

// Algoritmos de Howard Hinnant ("chrono-compatible low-level date algorithms").
int32_t daysFromCivil(int32_t year, uint8_t month, uint8_t day);
CalendarDate civilFromDays(int32_t days);

bool isLeapYear(int32_t year);
uint8_t daysInMonth(int32_t year, uint8_t month);  // 0 si el mes no existe

}  // namespace core
