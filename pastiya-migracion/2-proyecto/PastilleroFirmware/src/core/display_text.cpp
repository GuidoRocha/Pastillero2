#include "core/display_text.h"

#include <stdio.h>
#include <string.h>

#include "core/days.h"
#include "core/pill_label.h"

namespace core {

namespace {

const char* const DAY_ABBR[7] = {"Lu", "Ma", "Mi", "Ju", "Vi", "Sa", "Do"};
const char DAY_LETTER[7] = {'L', 'M', 'X', 'J', 'V', 'S', 'D'};

void copyRow(const char* text, char* out, size_t cap) {
  if (out == nullptr || cap == 0) return;
  snprintf(out, cap, "%.16s", text);
}

}  // namespace

const char* dayAbbr(uint8_t dayIndex) { return dayIndex <= DAY_SUN ? DAY_ABBR[dayIndex] : "??"; }

char dayLetter(uint8_t dayIndex) { return dayIndex <= DAY_SUN ? DAY_LETTER[dayIndex] : '?'; }

DaysPreset presetOf(uint8_t mask) {
  if (mask == ALL_DAYS_MASK) return DaysPreset::All;
  if (mask == WEEKDAYS_MASK) return DaysPreset::Weekdays;
  if (mask == WEEKEND_MASK) return DaysPreset::Weekend;
  return DaysPreset::Custom;
}

uint8_t maskOf(DaysPreset preset, uint8_t customMask) {
  switch (preset) {
    case DaysPreset::All:
      return ALL_DAYS_MASK;
    case DaysPreset::Weekdays:
      return WEEKDAYS_MASK;
    case DaysPreset::Weekend:
      return WEEKEND_MASK;
    case DaysPreset::Custom:
      break;
  }
  return static_cast<uint8_t>(customMask & ALL_DAYS_MASK);
}

const char* presetName(DaysPreset preset) {
  switch (preset) {
    case DaysPreset::All:
      return "Todos los dias";
    case DaysPreset::Weekdays:
      return "Lu a Vi";
    case DaysPreset::Weekend:
      return "Sa y Do";
    case DaysPreset::Custom:
      break;
  }
  return "Elegir dias";
}

void daysPattern(uint8_t mask, char* out, size_t cap) {
  if (out == nullptr || cap == 0) return;
  char buf[8];
  for (uint8_t d = 0; d <= DAY_SUN; d += 1) buf[d] = hasDay(mask, d) ? DAY_LETTER[d] : '-';
  buf[7] = '\0';
  snprintf(out, cap, "%s", buf);
}

bool daysShort(uint8_t mask, char* out, size_t cap) {
  if (out == nullptr || cap == 0) return false;
  out[0] = '\0';
  mask = static_cast<uint8_t>(mask & ALL_DAYS_MASK);
  if (mask == 0) return false;
  if (mask == ALL_DAYS_MASK) {
    snprintf(out, cap, "Todos");
    return true;
  }
  // Un solo tramo de dias consecutivos (sin dar la vuelta de domingo a lunes).
  int first = -1;
  int last = -1;
  for (int d = 0; d <= DAY_SUN; d += 1) {
    if (hasDay(mask, static_cast<uint8_t>(d))) {
      if (first < 0) first = d;
      last = d;
    }
  }
  for (int d = first; d <= last; d += 1) {
    if (!hasDay(mask, static_cast<uint8_t>(d))) return false;  // salteados
  }
  if (first == last) {
    snprintf(out, cap, "%s", DAY_ABBR[first]);
  } else {
    snprintf(out, cap, "%s-%s", DAY_ABBR[first], DAY_ABBR[last]);
  }
  return true;
}

void daysLabel(uint8_t mask, char* out, size_t cap) {
  if (!daysShort(mask, out, cap)) daysPattern(mask, out, cap);
}

void formatHhMm(uint8_t hour, uint8_t minute, char* out, size_t cap) {
  if (out == nullptr || cap == 0) return;
  snprintf(out, cap, "%02u:%02u", static_cast<unsigned>(hour % 24), static_cast<unsigned>(minute % 60));
}

LocalDateTime toLocal(uint32_t utc, int32_t tzOffsetMin) {
  const int64_t local = static_cast<int64_t>(utc) + static_cast<int64_t>(tzOffsetMin) * 60;
  const CivilTime civil = toCivil(local);
  LocalDateTime out;
  out.date = civilFromDays(civil.day);
  out.hour = civil.hour;
  out.minute = civil.minute;
  out.second = civil.second;
  out.weekday = civil.weekday;
  return out;
}

bool localToUtc(int32_t year, uint8_t month, uint8_t day, uint8_t hour, uint8_t minute,
                int32_t tzOffsetMin, uint32_t& outUtc) {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month) || hour > 23 ||
      minute > 59) {
    return false;
  }
  const int64_t local = static_cast<int64_t>(daysFromCivil(year, month, day)) * 86400 +
                        static_cast<int64_t>(hour) * 3600 + static_cast<int64_t>(minute) * 60;
  const int64_t utc = local - static_cast<int64_t>(tzOffsetMin) * 60;
  if (utc < 0 || utc > static_cast<int64_t>(UINT32_MAX)) return false;
  outUtc = static_cast<uint32_t>(utc);
  return true;
}

void idleRow0(uint32_t nowUtc, int32_t tzOffsetMin, char* out, size_t cap) {
  const LocalDateTime t = toLocal(nowUtc, tzOffsetMin);
  char row[32];
  snprintf(row, sizeof(row), "%02u:%02u  %s %02u/%02u", static_cast<unsigned>(t.hour),
           static_cast<unsigned>(t.minute), dayAbbr(t.weekday), static_cast<unsigned>(t.date.day),
           static_cast<unsigned>(t.date.month));
  copyRow(row, out, cap);
}

void idleRow1(const Alarm* alarms, size_t count, uint32_t nowUtc, int32_t tzOffsetMin, char* out,
              size_t cap) {
  const NextOccurrence next = nextOccurrence(alarms, count, nowUtc, tzOffsetMin);
  if (!next.found) {
    copyRow("Sin alarmas", out, cap);
    return;
  }
  const Alarm* alarm = nullptr;
  for (size_t i = 0; i < count; i += 1) {
    if (alarms[i].id == next.alarmId) {
      alarm = &alarms[i];
      break;
    }
  }
  const LocalDateTime at = toLocal(next.atUtc, tzOffsetMin);
  char hhmm[8];
  formatHhMm(at.hour, at.minute, hhmm, sizeof(hhmm));
  char days[8];
  char row[32];
  if (alarm != nullptr && daysShort(alarm->days, days, sizeof(days))) {
    snprintf(row, sizeof(row), "Prox %s %s", hhmm, days);
  } else {
    snprintf(row, sizeof(row), "Prox %s %s", dayAbbr(at.weekday), hhmm);
  }
  copyRow(row, out, cap);
}

void countdownText(uint32_t seconds, char* out, size_t cap) {
  if (out == nullptr || cap == 0) return;
  uint32_t minutes = seconds / 60u + (seconds % 60u != 0 ? 1u : 0u);
  if (minutes == 0) minutes = 1;
  if (minutes < 60) {
    snprintf(out, cap, "%lum", static_cast<unsigned long>(minutes));
  } else if (minutes < 24u * 60u) {
    snprintf(out, cap, "%luh%02lum", static_cast<unsigned long>(minutes / 60u),
             static_cast<unsigned long>(minutes % 60u));
  } else {
    snprintf(out, cap, "%lud %luh", static_cast<unsigned long>(minutes / 1440u),
             static_cast<unsigned long>((minutes % 1440u) / 60u));
  }
}

void idleNextRow(const Alarm* alarms, size_t count, uint32_t nowUtc, int32_t tzOffsetMin, char* out,
                 size_t cap) {
  idleNextRow(alarms, count, nowUtc, 0, 0, tzOffsetMin, out, cap);
}

void idleNextRow(const Alarm* alarms, size_t count, uint32_t nowUtc, uint32_t cursorUtc, uint16_t cursorId,
                 int32_t tzOffsetMin, char* out, size_t cap) {
  const NextOccurrence next = cursorUtc >= nowUtc && cursorUtc != 0
                                  ? nextOccurrenceAfter(alarms, count, cursorUtc, cursorId, tzOffsetMin)
                                  : nextOccurrence(alarms, count, nowUtc, tzOffsetMin);
  if (!next.found) {
    copyRow("Sin alarmas", out, cap);
    return;
  }
  const LocalDateTime at = toLocal(next.atUtc, tzOffsetMin);
  char hhmm[8];
  formatHhMm(at.hour, at.minute, hhmm, sizeof(hhmm));
  char cd[16];
  countdownText(next.atUtc > nowUtc ? next.atUtc - nowUtc : 0, cd, sizeof(cd));
  char row[40];
  // Siempre igual (antes el "en" aparecia y desaparecia segun el largo, minuto a minuto).
  snprintf(row, sizeof(row), "Prox %s %s", hhmm, cd);
  if (strlen(row) > LCD_COLS) snprintf(row, sizeof(row), "%s en %s", hhmm, cd);
  copyRow(row, out, cap);
}

void ringRow0(uint32_t scheduledUtc, int32_t tzOffsetMin, char* out, size_t cap) {
  const LocalDateTime t = toLocal(scheduledUtc, tzOffsetMin);
  char row[32];
  snprintf(row, sizeof(row), "%02u:%02u %s %02u/%02u", static_cast<unsigned>(t.hour), static_cast<unsigned>(t.minute),
           dayAbbr(t.weekday), static_cast<unsigned>(t.date.day), static_cast<unsigned>(t.date.month));
  copyRow(row, out, cap);
}

uint8_t labelPage(const char* label, uint8_t page, char* out, size_t cap) {
  const char* text = label != nullptr ? label : "";
  if (strlen(text) <= LCD_COLS) {
    copyRow(text, out, cap);
    return 1;
  }
  char name[32];
  uint8_t color = COLOR_NONE;
  splitLabel(text, name, sizeof(name), color);
  if (color == COLOR_NONE) {
    copyRow(text, out, cap);  // sin color que separar: recortada
    return 1;
  }
  copyRow(page % 2u == 0 ? name : colorName(color), out, cap);
  return 2;
}

void ringRow1(const Alarm* alarm, uint32_t scheduledUtc, int32_t tzOffsetMin, char* out,
              size_t cap) {
  char hhmm[8];
  if (alarm != nullptr) {
    formatHhMm(alarm->hour, alarm->minute, hhmm, sizeof(hhmm));
  } else {
    const LocalDateTime at = toLocal(scheduledUtc, tzOffsetMin);
    formatHhMm(at.hour, at.minute, hhmm, sizeof(hhmm));
  }
  char row[48];
  if (alarm != nullptr && alarm->label[0] != '\0') {
    snprintf(row, sizeof(row), "%s %s", hhmm, alarm->label);
  } else {
    snprintf(row, sizeof(row), "%s", hhmm);
  }
  copyRow(row, out, cap);
}

void alarmListRow(uint8_t number, const Alarm& alarm, char* out, size_t cap) {
  char hhmm[8];
  formatHhMm(alarm.hour, alarm.minute, hhmm, sizeof(hhmm));
  char days[8];
  daysLabel(alarm.days, days, sizeof(days));
  char row[32];
  snprintf(row, sizeof(row), "%u %s %s", static_cast<unsigned>(number), hhmm, days);
  copyRow(row, out, cap);
}

}  // namespace core
