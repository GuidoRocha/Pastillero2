#include "core/sleep_plan.h"

#include "config.h"

namespace core {

namespace {

uint32_t clampMs(uint64_t value, uint32_t current) {
  return value < current ? static_cast<uint32_t>(value) : current;
}

}  // namespace

uint32_t planSleepMs(const SleepInputs& in) {
  uint32_t ms = in.maxMs;
  if (in.clockValid) {
    const uint64_t intoMinute = in.nowEpochMs % 60000u;
    ms = clampMs(60000u - intoMinute + in.minuteSlackMs, ms);
    if (in.alarmPending) {
      const uint64_t atMs = static_cast<uint64_t>(in.nextAlarmUtc) * 1000u;
      ms = clampMs(atMs > in.nowEpochMs ? atMs - in.nowEpochMs : 0, ms);
    }
  }
  if (in.ntpDueMonoMs != NO_DEADLINE) {
    ms = clampMs(in.ntpDueMonoMs > in.nowMonoMs ? in.ntpDueMonoMs - in.nowMonoMs : 0, ms);
  }
  return ms;
}

uint32_t ringCycleMs() {
  return cfg::RING_BEEPS * (cfg::RING_BEEP_MS + cfg::RING_GAP_MS) + cfg::RING_PAUSE_MS;
}

bool ringBuzzerOn(uint32_t ms) {
  const uint32_t t = ms % ringCycleMs();
  const uint32_t beepSlot = cfg::RING_BEEP_MS + cfg::RING_GAP_MS;
  if (t >= cfg::RING_BEEPS * beepSlot) return false;
  return t % beepSlot < cfg::RING_BEEP_MS;
}

bool shouldRingLate(uint32_t atUtc, uint32_t nowUtc, uint32_t graceS, uint32_t busyFromUtc,
                    uint32_t busyToUtc) {
  if (atUtc > nowUtc) return false;  // todavia no vencio: no es tarde
  if (nowUtc - atUtc <= graceS) return true;
  if (nowUtc - atUtc > cfg::BUSY_LATE_MAX_S) return false;  // muy atrasada: NO TOMADA
  return busyFromUtc != 0 && atUtc >= busyFromUtc && atUtc <= busyToUtc;
}

DueStep nextDueStep(const Alarm* alarms, size_t count, uint32_t nowUtc, int32_t tzOffsetMin,
                    uint32_t graceS, uint32_t bigJumpS, AlarmCursor& cursor, BusyWindow& busy) {
  if (cursor.atUtc == 0) {
    cursor.atUtc = nowUtc;
    cursor.id = 0;
  } else if (nowUtc > cursor.atUtc && nowUtc - cursor.atUtc > bigJumpS) {
    cursor.atUtc = nowUtc - graceS - 1;
    cursor.id = 0;
  } else if (cursor.atUtc > nowUtc && cursor.atUtc - nowUtc > CLOCK_BACK_KEEP_S) {
    // El reloj volvio para atras mas de 12 h (estaba muy corrido): el cursor no tiene sentido.
    // Con un atraso menor se conserva: el cursor esta en tiempo absoluto y una toma que ya
    // sono (con el reloj adelantado) no vuelve a sonar (doble dosis).
    (void)graceS;
    cursor.atUtc = nowUtc;
    cursor.id = 0;
  }
  DueStep step;
  step.occ = nextOccurrenceAfter(alarms, count, cursor.atUtc, cursor.id, tzOffsetMin);
  if (!step.occ.found || step.occ.atUtc > nowUtc) {
    if (!busy.isOpen()) busy.clear();  // todo lo vencido ya se atendio
    step.action = DueAction::None;
    return step;
  }
  cursor.atUtc = step.occ.atUtc;
  cursor.id = step.occ.alarmId;
  step.action = shouldRingLate(step.occ.atUtc, nowUtc, graceS, busy.fromUtc, busy.toUtc) ? DueAction::Ring
                                                                                         : DueAction::Skip;
  return step;
}

AlarmCursor cursorAfterClockSet(const AlarmCursor& old, bool wasValid, uint32_t newNowUtc,
                                uint32_t graceS) {
  (void)graceS;
  if (wasValid && old.atUtc >= newNowUtc && old.atUtc - newNowUtc <= CLOCK_BACK_KEEP_S) return old;
  AlarmCursor c;
  c.atUtc = newNowUtc;
  c.id = 0;
  return c;
}

}  // namespace core
