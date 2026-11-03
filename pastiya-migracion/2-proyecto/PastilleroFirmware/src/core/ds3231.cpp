#include "core/ds3231.h"

#include "core/calendar.h"
#include "core/days.h"

namespace core {

namespace {

bool isBcd(uint8_t value) { return (value & 0x0F) <= 9 && (value >> 4) <= 9; }

}  // namespace

uint8_t toBcd(uint8_t value) { return static_cast<uint8_t>(((value / 10) << 4) | (value % 10)); }

uint8_t fromBcd(uint8_t bcd) { return static_cast<uint8_t>((bcd >> 4) * 10 + (bcd & 0x0F)); }

bool clockFieldsFor(uint32_t epochUtc, Ds3231Time& out) {
  if (epochUtc < ds3231::EPOCH_MIN || epochUtc > ds3231::EPOCH_MAX) return false;
  const CivilTime civil = toCivil(static_cast<int64_t>(epochUtc));
  const CalendarDate date = civilFromDays(civil.day);
  out.year = static_cast<uint16_t>(date.year);
  out.month = date.month;
  out.day = date.day;
  out.hour = civil.hour;
  out.minute = civil.minute;
  out.second = civil.second;
  out.dayOfWeek = ds3231DayOfWeek(civil.weekday);
  return true;
}

Ds3231AlarmFields alarmFieldsFor(uint32_t atUtc) {
  const CivilTime civil = toCivil(static_cast<int64_t>(atUtc));
  Ds3231AlarmFields fields;
  fields.dayOfWeek = ds3231DayOfWeek(civil.weekday);
  fields.hour = civil.hour;
  fields.minute = civil.minute;
  fields.second = civil.second;
  return fields;
}

bool encodeTimeRegisters(uint32_t epochUtc, uint8_t* out) {
  Ds3231Time time;
  if (out == nullptr || !clockFieldsFor(epochUtc, time)) return false;
  out[0] = toBcd(time.second);
  out[1] = toBcd(time.minute);
  out[2] = toBcd(time.hour);  // bit 6 en 0: modo 24 h
  out[3] = time.dayOfWeek;
  out[4] = toBcd(time.day);
  out[5] = toBcd(time.month);  // siglo en 0: 2000..2099
  out[6] = toBcd(static_cast<uint8_t>(time.year - 2000));
  return true;
}

void encodeAlarm1Registers(uint32_t atUtc, uint8_t* out) {
  if (out == nullptr) return;
  const Ds3231AlarmFields fields = alarmFieldsFor(atUtc);
  out[0] = toBcd(fields.second);                     // A1M1 = 0
  out[1] = toBcd(fields.minute);                     // A1M2 = 0
  out[2] = toBcd(fields.hour);                       // A1M3 = 0, 24 h
  out[3] = static_cast<uint8_t>(ds3231::ALARM_DY_DT | fields.dayOfWeek);  // A1M4 = 0
}

bool decodeTimeRegisters(const uint8_t* in, uint32_t& epochUtc, bool* dayOfWeekOk) {
  if (in == nullptr) return false;
  const uint8_t secReg = in[0] & 0x7F;
  const uint8_t minReg = in[1] & 0x7F;
  const uint8_t dateReg = in[4] & 0x3F;
  const uint8_t monthReg = in[5] & 0x1F;
  if (!isBcd(secReg) || !isBcd(minReg) || !isBcd(dateReg) || !isBcd(monthReg) || !isBcd(in[6])) {
    return false;
  }
  if ((in[5] & ds3231::MONTH_CENTURY) != 0) return false;  // 2100 en adelante: fuera de rango

  uint8_t hour = 0;
  if ((in[2] & ds3231::HOUR_12H) != 0) {
    const uint8_t h12Reg = in[2] & 0x1F;
    if (!isBcd(h12Reg)) return false;
    const uint8_t h12 = fromBcd(h12Reg);
    if (h12 < 1 || h12 > 12) return false;
    const bool pm = (in[2] & 0x20) != 0;
    hour = static_cast<uint8_t>(h12 % 12 + (pm ? 12 : 0));
  } else {
    const uint8_t h24Reg = in[2] & 0x3F;
    if (!isBcd(h24Reg)) return false;
    hour = fromBcd(h24Reg);
    if (hour > 23) return false;
  }

  const uint8_t second = fromBcd(secReg);
  const uint8_t minute = fromBcd(minReg);
  const uint8_t day = fromBcd(dateReg);
  const uint8_t month = fromBcd(monthReg);
  const int32_t year = 2000 + fromBcd(in[6]);
  if (second > 59 || minute > 59 || month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(year, month)) return false;

  const int64_t seconds = static_cast<int64_t>(daysFromCivil(year, month, day)) * 86400 +
                          static_cast<int64_t>(hour) * 3600 + minute * 60 + second;
  epochUtc = static_cast<uint32_t>(seconds);
  if (dayOfWeekOk != nullptr) {
    *dayOfWeekOk = (in[3] & 0x07) == ds3231DayOfWeek(weekdayIndex(seconds));
  }
  return true;
}

}  // namespace core
