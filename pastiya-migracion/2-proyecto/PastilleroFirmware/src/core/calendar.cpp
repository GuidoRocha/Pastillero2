#include "core/calendar.h"

#include "core/days.h"

namespace core {

CivilTime toCivil(int64_t seconds) {
  CivilTime out;
  out.day = daysSinceEpoch(seconds);
  const int64_t rem = seconds - static_cast<int64_t>(out.day) * 86400;  // 0..86399
  out.hour = static_cast<uint8_t>(rem / 3600);
  out.minute = static_cast<uint8_t>((rem % 3600) / 60);
  out.second = static_cast<uint8_t>(rem % 60);
  out.weekday = weekdayIndex(seconds);
  return out;
}

int32_t daysFromCivil(int32_t year, uint8_t month, uint8_t day) {
  const int32_t y = year - (month <= 2 ? 1 : 0);
  const int32_t era = (y >= 0 ? y : y - 399) / 400;
  const uint32_t yoe = static_cast<uint32_t>(y - era * 400);                 // [0, 399]
  const uint32_t mp = month > 2 ? month - 3u : month + 9u;                   // marzo = 0
  const uint32_t doy = (153u * mp + 2u) / 5u + day - 1u;                     // [0, 365]
  const uint32_t doe = yoe * 365u + yoe / 4u - yoe / 100u + doy;             // [0, 146096]
  return era * 146097 + static_cast<int32_t>(doe) - 719468;
}

CalendarDate civilFromDays(int32_t days) {
  const int32_t z = days + 719468;
  const int32_t era = (z >= 0 ? z : z - 146096) / 146097;
  const uint32_t doe = static_cast<uint32_t>(z - era * 146097);                      // [0, 146096]
  const uint32_t yoe = (doe - doe / 1460u + doe / 36524u - doe / 146096u) / 365u;    // [0, 399]
  const uint32_t doy = doe - (365u * yoe + yoe / 4u - yoe / 100u);                   // [0, 365]
  const uint32_t mp = (5u * doy + 2u) / 153u;                                        // [0, 11]
  CalendarDate out;
  out.day = static_cast<uint8_t>(doy - (153u * mp + 2u) / 5u + 1u);
  out.month = static_cast<uint8_t>(mp < 10u ? mp + 3u : mp - 9u);
  out.year = static_cast<int32_t>(yoe) + era * 400 + (out.month <= 2 ? 1 : 0);
  return out;
}

bool isLeapYear(int32_t year) { return (year % 4 == 0 && year % 100 != 0) || year % 400 == 0; }

uint8_t daysInMonth(int32_t year, uint8_t month) {
  static const uint8_t kDays[12] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
  if (month < 1 || month > 12) return 0;
  return month == 2 && isLeapYear(year) ? 29 : kDays[month - 1];
}

}  // namespace core
