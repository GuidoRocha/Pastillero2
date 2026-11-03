#include "core/schedule.h"

#include "core/days.h"

namespace core {

namespace {

// Orden total de las ocurrencias: primero la hora, despues el id (desempate determinista).
bool isBefore(const NextOccurrence& a, const NextOccurrence& b) {
  if (!a.found) return false;
  if (!b.found) return true;
  return a.atUtc < b.atUtc || (a.atUtc == b.atUtc && a.alarmId < b.alarmId);
}

}  // namespace

bool nextForAlarm(const Alarm& alarm, uint32_t nowUtc, int32_t tzOffsetMin,
                  NextOccurrence& out) {
  if (!alarm.active || !isValidDaysMask(alarm.days) || alarm.hour > 23 || alarm.minute > 59) {
    return false;
  }
  const int64_t offset = static_cast<int64_t>(tzOffsetMin) * 60;
  const int64_t nowLocal = static_cast<int64_t>(nowUtc) + offset;
  const CivilTime today = toCivil(nowLocal);
  const int64_t hhmm =
      static_cast<int64_t>(alarm.hour) * 3600 + static_cast<int64_t>(alarm.minute) * 60;

  // Hoy si todavia no paso (estrictamente futuro), si no en los proximos 7 dias.
  for (int32_t add = 0; add <= 7; add += 1) {
    const int32_t day = today.day + add;
    const uint8_t weekday = static_cast<uint8_t>((today.weekday + add) % 7);
    if (!hasDay(alarm.days, weekday)) continue;
    const int64_t atLocal = static_cast<int64_t>(day) * 86400 + hhmm;
    if (atLocal <= nowLocal) continue;
    out.found = true;
    out.atUtc = static_cast<uint32_t>(atLocal - offset);
    out.alarmId = alarm.id;
    out.dayIndex = weekday;
    out.period = alarm.period;
    return true;
  }
  return false;
}

NextOccurrence nextOccurrence(const Alarm* alarms, size_t count, uint32_t nowUtc,
                              int32_t tzOffsetMin) {
  NextOccurrence best;
  for (size_t i = 0; i < count; i += 1) {
    NextOccurrence candidate;
    if (nextForAlarm(alarms[i], nowUtc, tzOffsetMin, candidate) && isBefore(candidate, best)) {
      best = candidate;
    }
  }
  return best;
}

NextOccurrence nextOccurrenceAfter(const Alarm* alarms, size_t count, uint32_t afterUtc,
                                   uint16_t afterId, int32_t tzOffsetMin) {
  NextOccurrence best;
  for (size_t i = 0; i < count; i += 1) {
    const Alarm& alarm = alarms[i];
    // Con id mayor, la misma hora todavia viene "despues" en el orden (hora, id): se busca
    // desde un segundo antes. Con id menor o igual, estrictamente despues.
    const bool sameInstantCounts = alarm.id > afterId && afterUtc > 0;
    const uint32_t from = sameInstantCounts ? afterUtc - 1 : afterUtc;
    NextOccurrence candidate;
    if (nextForAlarm(alarm, from, tzOffsetMin, candidate) && isBefore(candidate, best)) {
      best = candidate;
    }
  }
  return best;
}

uint32_t sleepSeconds(uint32_t nowUtc, uint32_t nextSyncS, const NextOccurrence& next,
                      uint32_t marginS, uint32_t deepSleepMaxS) {
  uint32_t seconds = nextSyncS;
  if (next.found && next.atUtc > nowUtc) {
    const uint32_t untilAlarm = next.atUtc - nowUtc + marginS;
    if (untilAlarm < seconds) seconds = untilAlarm;
  }
  if (seconds > deepSleepMaxS) seconds = deepSleepMaxS;
  if (seconds == 0) seconds = 1;
  return seconds;
}

}  // namespace core
