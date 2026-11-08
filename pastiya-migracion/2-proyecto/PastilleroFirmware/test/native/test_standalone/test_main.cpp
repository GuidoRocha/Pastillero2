// Tests nativos de la logica pura del modo standalone (ADR 0003): reloj con tiempo dormido,
// memoria RTC del reloj, cuanto dormir, patron del buzzer, tomas tarde, textos del LCD,
// presets de dias, /alarms.json, local_change, parseo de la consola, botones y menu.
#include <stdio.h>
#include <string.h>

#include <string>

#include <unity.h>

#include "config.h"
#include "core/alarm_set.h"
#include "core/button_tracker.h"
#include "core/config_menu.h"
#include "core/days.h"
#include "core/display_text.h"
#include "core/json_arena.h"
#include "core/sleep_plan.h"
#include "core/text_parse.h"
#include "core/wall_clock.h"

using namespace core;

static const int32_t TZ_AR = -180;

void setUp() {}
void tearDown() {}

static uint32_t localUtc(int32_t y, uint8_t mo, uint8_t d, uint8_t h, uint8_t mi) {
  uint32_t utc = 0;
  TEST_ASSERT_TRUE(localToUtc(y, mo, d, h, mi, TZ_AR, utc));
  return utc;
}

static Alarm makeAlarm(uint16_t id, uint8_t h, uint8_t m, uint8_t days, const char* label = "rosa") {
  Alarm a;
  a.id = id;
  a.hour = h;
  a.minute = m;
  a.days = days;
  a.active = true;
  snprintf(a.label, sizeof(a.label), "%s", label);
  return a;
}

// --- reloj ---------------------------------------------------------------------------------

void test_wall_clock_invalid_until_set() {
  WallClock c;
  TEST_ASSERT_FALSE(c.valid());
  TEST_ASSERT_EQUAL_UINT32(0, c.nowUtc(5000));
  c.addSleep(10000);
  TEST_ASSERT_EQUAL_UINT64(15000, c.monotonicMs(5000));  // el monotono cuenta igual
}

void test_wall_clock_adds_awake_and_slept_time() {
  WallClock c;
  c.set(1790002800000ull, 1000);
  TEST_ASSERT_EQUAL_UINT32(1790002800u, c.nowUtc(1000));
  TEST_ASSERT_EQUAL_UINT32(1790002801u, c.nowUtc(2000));
  c.rebase(2000);
  c.addSleep(59000);  // millis quieto mientras dormia
  TEST_ASSERT_EQUAL_UINT32(1790002860u, c.nowUtc(2000));
  TEST_ASSERT_EQUAL_UINT64(1790002860500ull, c.nowMs(2500));
}

void test_wall_clock_survives_millis_wrap() {
  WallClock c;
  c.set(1790002800000ull, 0xFFFFF000u);
  c.rebase(0x00000F00u);  // millis dio la vuelta: 0x1F00 ms despues
  TEST_ASSERT_EQUAL_UINT64(1790002800000ull + 0x1F00u, c.nowMs(0x00000F00u));
  TEST_ASSERT_EQUAL_UINT64(1790002800000ull + 0x1F00u + 100u, c.nowMs(0x00000F00u + 100u));
}

void test_rtc_ticks_to_us() {
  // cali en Q12: 6,25 us por tick -> 6.25 * 4096 = 25600
  TEST_ASSERT_EQUAL_UINT64(6250000ull, rtcTicksToUs(1000000u, 25600u));
  // diferencia en 32 bits a traves del desborde
  const uint32_t before = 0xFFFFFF00u;
  const uint32_t after = 0x00000100u;
  TEST_ASSERT_EQUAL_UINT64(512ull * 25600u >> 12, rtcTicksToUs(after - before, 25600u));
}

void test_clock_record_roundtrip_and_crc() {
  ClockRecord r;
  r.valid = true;
  r.epochMs = 1790002800123ull;
  r.rtcTicks = 0xDEADBEEFu;
  r.cursorUtc = 1790002000u;
  r.cursorId = 30001;
  uint8_t bytes[CLOCK_RECORD_BYTES];
  encodeClockRecord(r, bytes);
  ClockRecord back;
  TEST_ASSERT_TRUE(decodeClockRecord(bytes, back));
  TEST_ASSERT_TRUE(back.valid);
  TEST_ASSERT_EQUAL_UINT64(r.epochMs, back.epochMs);
  TEST_ASSERT_EQUAL_UINT32(r.rtcTicks, back.rtcTicks);
  TEST_ASSERT_EQUAL_UINT32(r.cursorUtc, back.cursorUtc);
  TEST_ASSERT_EQUAL_UINT16(r.cursorId, back.cursorId);
  bytes[10] ^= 0x01;  // un bit cambiado: se descarta
  TEST_ASSERT_FALSE(decodeClockRecord(bytes, back));
  uint8_t zeros[CLOCK_RECORD_BYTES] = {0};
  TEST_ASSERT_FALSE(decodeClockRecord(zeros, back));
}

void test_restore_epoch_after_soft_reset_and_rst_pin() {
  ClockRecord r;
  r.valid = true;
  r.epochMs = 1790002800000ull;
  r.rtcTicks = 1000;
  // cali 4096 = 1 us por tick: 2.000.000 ticks = 2 s
  TEST_ASSERT_EQUAL_UINT64(1790002802000ull, restoreEpochMs(r, 2001000u, 4096u, true));
  // Por el pin RST el contador arranco de cero: solo lo que paso desde el reset.
  TEST_ASSERT_EQUAL_UINT64(1790002800500ull, restoreEpochMs(r, 500000u, 4096u, false));
  // Sin hora valida, absurda o con un hueco de mas de un dia: no se recupera.
  ClockRecord invalid = r;
  invalid.valid = false;
  TEST_ASSERT_EQUAL_UINT64(0, restoreEpochMs(invalid, 2001000u, 4096u, true));
  ClockRecord old = r;
  old.epochMs = 1000;
  TEST_ASSERT_EQUAL_UINT64(0, restoreEpochMs(old, 2001000u, 4096u, true));
  // cali de 1 ms por tick: 90.000.000 ticks = 25 h
  TEST_ASSERT_EQUAL_UINT64(0, restoreEpochMs(r, 1000u + 90000000u, 4096000u, true));
}

void test_restore_epoch_with_real_calibration() {
  // Calibracion real (~6,35 us por tick, Q12 = 26000): un uint32 de ticks cubre ~7,6 h, asi
  // que el tope tiene que ser de minutos para atajar algo.
  const uint32_t cali = 26000u;
  ClockRecord r;
  r.valid = true;
  r.epochMs = 1790002800000ull;
  r.rtcTicks = 5000000u;
  const uint32_t ticks100s = 15753846u;  // 100 s
  const uint64_t got = restoreEpochMs(r, r.rtcTicks + ticks100s, cali, true);
  TEST_ASSERT_TRUE(got >= 1790002899990ull && got <= 1790002900010ull);
  // 200 s: mas que un hueco legitimo (se guarda cada 1 s y antes de cada sueno de <= 60 s)
  TEST_ASSERT_EQUAL_UINT64(0, restoreEpochMs(r, r.rtcTicks + 2u * ticks100s, cali, true));
  // El contador volvio a cero cuando se suponia que seguia: la resta da la vuelta.
  TEST_ASSERT_EQUAL_UINT64(0, restoreEpochMs(r, 1000u, cali, true));
  // Pin RST que NO puso el contador en cero (tiempo desde el encendido, horas): rechazado.
  TEST_ASSERT_EQUAL_UINT64(0, restoreEpochMs(r, 0x80000000u, cali, false));
  // Pin RST con el contador en cero: medio segundo desde el reset.
  TEST_ASSERT_TRUE(restoreEpochMs(r, 78769u, cali, false) >= 1790002800490ull);
}

// --- cuanto dormir ----------------------------------------------------------------------

void test_sleep_until_next_minute() {
  SleepInputs in;
  in.clockValid = true;
  in.nowEpochMs = 1790002800000ull + 15000;  // 15 s pasado el minuto
  in.minuteSlackMs = 20;
  TEST_ASSERT_EQUAL_UINT32(45020, planSleepMs(in));
  in.nowEpochMs = 1790002800000ull;  // justo en el minuto: un tramo entero (tope 60 s)
  TEST_ASSERT_EQUAL_UINT32(60000, planSleepMs(in));
}

void test_sleep_stops_at_alarm_and_ntp() {
  SleepInputs in;
  in.clockValid = true;
  in.nowEpochMs = 1790002800000ull + 1000;
  in.alarmPending = true;
  in.nextAlarmUtc = 1790002800u + 11;  // en 10 s
  TEST_ASSERT_EQUAL_UINT32(10000, planSleepMs(in));
  in.nowMonoMs = 5000;
  in.ntpDueMonoMs = 8000;  // NTP en 3 s
  TEST_ASSERT_EQUAL_UINT32(3000, planSleepMs(in));
  in.ntpDueMonoMs = 4000;  // vencido
  TEST_ASSERT_EQUAL_UINT32(0, planSleepMs(in));
  in.ntpDueMonoMs = NO_DEADLINE;
  in.nextAlarmUtc = 1790002800u;  // la toma ya vencio
  TEST_ASSERT_EQUAL_UINT32(0, planSleepMs(in));
}

void test_sleep_without_valid_clock_uses_max_chunk() {
  SleepInputs in;
  in.clockValid = false;
  in.alarmPending = true;  // sin hora no cuenta
  in.nextAlarmUtc = 1;
  in.maxMs = 60000;
  TEST_ASSERT_EQUAL_UINT32(60000, planSleepMs(in));
}

// --- patron del buzzer y tomas tarde ------------------------------------------------------

void test_ring_pattern_three_beeps_and_pause() {
  TEST_ASSERT_EQUAL_UINT32(1320, ringCycleMs());
  TEST_ASSERT_TRUE(ringBuzzerOn(0));
  TEST_ASSERT_TRUE(ringBuzzerOn(119));
  TEST_ASSERT_FALSE(ringBuzzerOn(120));
  TEST_ASSERT_TRUE(ringBuzzerOn(240));
  TEST_ASSERT_TRUE(ringBuzzerOn(480));
  TEST_ASSERT_FALSE(ringBuzzerOn(600));
  TEST_ASSERT_FALSE(ringBuzzerOn(719));
  TEST_ASSERT_FALSE(ringBuzzerOn(1319));
  TEST_ASSERT_TRUE(ringBuzzerOn(1320));
  uint32_t on = 0;
  uint32_t longest = 0;
  uint32_t run = 0;
  for (uint32_t ms = 0; ms < 1320; ms += 1) {
    if (ringBuzzerOn(ms)) {
      on += 1;
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }
  TEST_ASSERT_EQUAL_UINT32(360, on);       // ~27 %
  TEST_ASSERT_LESS_THAN_UINT32(1000, longest);  // nunca prendido 1 s seguido
}

void test_late_ring_policy() {
  const uint32_t now = 1790002800u;
  TEST_ASSERT_TRUE(shouldRingLate(now, now, 300, 0, 0));
  TEST_ASSERT_TRUE(shouldRingLate(now - 300, now, 300, 0, 0));
  TEST_ASSERT_FALSE(shouldRingLate(now - 301, now, 300, 0, 0));
  TEST_ASSERT_FALSE(shouldRingLate(now + 1, now, 300, 0, 0));
  // vencio mientras sonaba otra (o en configuracion): suena aunque pasaron 20 min
  TEST_ASSERT_TRUE(shouldRingLate(now - 1200, now, 300, now - 1500, now - 10));
  TEST_ASSERT_FALSE(shouldRingLate(now - 1600, now, 300, now - 1500, now - 10));
  // ...pero nunca con mas de BUSY_LATE_MAX_S (1 h) de atraso, aunque este dentro del tramo:
  // con mas, NO TOMADA (dos pastillas seguidas no).
  TEST_ASSERT_TRUE(shouldRingLate(now - cfg::BUSY_LATE_MAX_S, now, 300, now - 20000, now - 10));
  TEST_ASSERT_FALSE(shouldRingLate(now - cfg::BUSY_LATE_MAX_S - 1, now, 300, now - 20000, now - 10));
}

// --- tomas vencidas: cursor y tramo ocupado ------------------------------------------------

static const uint32_t BIG_JUMP = 2u * 86400u;

static DueStep due(const Alarm* set, uint8_t n, uint32_t now, AlarmCursor& c, BusyWindow& b) {
  return nextDueStep(set, n, now, TZ_AR, 300, BIG_JUMP, c, b);
}

void test_chained_alarms_all_ring() {
  // A 08:00, B 08:01 y C 08:05. A se confirma a las 08:10:05 y B a las 08:10:35: C (vencida
  // hace 335 s, mas que la gracia) tiene que sonar igual. Antes, startRing de B pisaba el
  // comienzo del tramo y C se salteaba.
  Alarm set[3] = {makeAlarm(1, 8, 0, ALL_DAYS_MASK), makeAlarm(2, 8, 1, ALL_DAYS_MASK),
                  makeAlarm(3, 8, 5, ALL_DAYS_MASK)};
  const uint32_t t0 = localUtc(2026, 10, 28, 8, 0);
  AlarmCursor c;
  c.atUtc = t0 - 60;
  BusyWindow b;
  DueStep s = due(set, 3, t0, c, b);
  TEST_ASSERT_EQUAL(DueAction::Ring, s.action);
  TEST_ASSERT_EQUAL_UINT16(1, s.occ.alarmId);
  b.open(t0);  // startRing
  uint32_t now = t0 + 605;
  b.close(now);  // finishRing
  s = due(set, 3, now, c, b);
  TEST_ASSERT_EQUAL(DueAction::Ring, s.action);
  TEST_ASSERT_EQUAL_UINT16(2, s.occ.alarmId);
  b.open(now);
  TEST_ASSERT_EQUAL_UINT32(t0, b.fromUtc);  // se extiende, no se pisa
  now = t0 + 635;
  b.close(now);
  s = due(set, 3, now, c, b);
  TEST_ASSERT_EQUAL(DueAction::Ring, s.action);
  TEST_ASSERT_EQUAL_UINT16(3, s.occ.alarmId);
  b.open(now);
  now += 20;
  b.close(now);
  s = due(set, 3, now, c, b);
  TEST_ASSERT_EQUAL(DueAction::None, s.action);
  TEST_ASSERT_EQUAL_UINT32(0, b.fromUtc);  // ya no queda nada vencido: el tramo se borra
  // Sin tramo, una toma vieja se saltea.
  c.atUtc = t0 - 60;
  c.id = 0;
  s = due(set, 3, t0 + 1000, c, b);
  TEST_ASSERT_EQUAL(DueAction::Skip, s.action);
}

void test_dose_overdue_more_than_an_hour_while_ringing_is_skipped() {
  // Revision del 03/11: la de las 08:00 suena y nadie la confirma hasta las 21:30; la de las
  // 20:00 vencio mientras tanto. Antes, al confirmar la de las 8 arrancaba enseguida la de las
  // 20 (dos pastillas seguidas). Ahora la de las 20 (90 min de atraso, mas que
  // BUSY_LATE_MAX_S) queda NO TOMADA, y la de las 21:00 (30 min, dentro del tope) si suena.
  Alarm set[3] = {makeAlarm(1, 8, 0, ALL_DAYS_MASK), makeAlarm(2, 20, 0, ALL_DAYS_MASK),
                  makeAlarm(3, 21, 0, ALL_DAYS_MASK)};
  const uint32_t t8 = localUtc(2026, 10, 28, 8, 0);
  const uint32_t t2130 = localUtc(2026, 10, 28, 21, 30);
  AlarmCursor c;
  c.atUtc = t8 - 60;
  BusyWindow b;
  DueStep s = due(set, 3, t8, c, b);
  TEST_ASSERT_EQUAL(DueAction::Ring, s.action);
  TEST_ASSERT_EQUAL_UINT16(1, s.occ.alarmId);
  b.open(t8);      // startRing: suena desde las 08:00...
  b.close(t2130);  // ...hasta CONFIRMAR a las 21:30
  s = due(set, 3, t2130, c, b);
  TEST_ASSERT_EQUAL(DueAction::Skip, s.action);  // la de las 20: NO TOMADA
  TEST_ASSERT_EQUAL_UINT16(2, s.occ.alarmId);
  s = due(set, 3, t2130, c, b);
  TEST_ASSERT_EQUAL(DueAction::Ring, s.action);  // la de las 21: suena
  TEST_ASSERT_EQUAL_UINT16(3, s.occ.alarmId);
  b.open(t2130);
  b.close(t2130 + 20);
  TEST_ASSERT_EQUAL(DueAction::None, due(set, 3, t2130 + 20, c, b).action);
  TEST_ASSERT_EQUAL_UINT32(0, b.fromUtc);  // nada vencido: el tramo se borra
}

void test_ntp_jump_window_rings_every_dose_in_it() {
  Alarm set[3] = {makeAlarm(1, 8, 0, ALL_DAYS_MASK), makeAlarm(2, 8, 1, ALL_DAYS_MASK),
                  makeAlarm(3, 8, 5, ALL_DAYS_MASK)};
  const uint32_t before = localUtc(2026, 10, 28, 7, 59);
  const uint32_t after = localUtc(2026, 10, 28, 8, 20);
  AlarmCursor c;
  c.atUtc = before;
  BusyWindow b;
  b.open(before);  // pollNet: salto de NTP de 21 min
  b.close(after);
  uint32_t now = after;
  for (uint16_t id = 1; id <= 3; id += 1) {
    const DueStep s = due(set, 3, now, c, b);
    TEST_ASSERT_EQUAL(DueAction::Ring, s.action);
    TEST_ASSERT_EQUAL_UINT16(id, s.occ.alarmId);
    b.open(now);
    now += 30;  // la confirman enseguida
    b.close(now);
  }
  TEST_ASSERT_EQUAL(DueAction::None, due(set, 3, now, c, b).action);
}

void test_cursor_follows_clock_going_back() {
  Alarm set[2] = {makeAlarm(1, 8, 0, ALL_DAYS_MASK), makeAlarm(2, 8, 1, ALL_DAYS_MASK)};
  const uint32_t t0 = localUtc(2026, 10, 28, 8, 0);
  BusyWindow b;
  // Atraso chico (<= gracia): se respeta el cursor, la toma confirmada no se repite.
  AlarmCursor c;
  c.atUtc = t0;
  c.id = 1;
  TEST_ASSERT_EQUAL(DueAction::None, due(set, 2, t0 - 100, c, b).action);
  TEST_ASSERT_EQUAL_UINT32(t0, c.atUtc);
  TEST_ASSERT_EQUAL(DueAction::None, due(set, 2, t0 + 30, c, b).action);
  // Oscilador RC adelantado 20 min: la toma de las t0 sono (y se confirmo) a las t0 - 20 min
  // reales; NTP atrasa el reloj 20 min. No tiene que volver a sonar a las t0 (doble dosis).
  c.atUtc = t0;
  c.id = 1;
  TEST_ASSERT_EQUAL(DueAction::None, due(set, 2, t0 - 1200, c, b).action);
  TEST_ASSERT_EQUAL_UINT32(t0, c.atUtc);
  TEST_ASSERT_EQUAL_UINT16(1, c.id);
  DueStep later = due(set, 2, t0 + 1, c, b);
  TEST_ASSERT_EQUAL(DueAction::None, later.action);  // la 1 no se repite
  later = due(set, 2, t0 + 60, c, b);
  TEST_ASSERT_EQUAL(DueAction::Ring, later.action);  // la 2 (08:01) si suena
  TEST_ASSERT_EQUAL_UINT16(2, later.occ.alarmId);
  // Atraso enorme (el reloj estaba un dia adelantado y NTP lo corrige): el cursor vuelve a
  // ahora y las tomas suenan a su hora real (antes quedaban "atendidas" hasta manana).
  c.atUtc = t0 + 86400u;
  c.id = 1;
  TEST_ASSERT_EQUAL(DueAction::None, due(set, 2, t0 - 3600, c, b).action);
  TEST_ASSERT_EQUAL_UINT32(t0 - 3600, c.atUtc);
  const DueStep s = due(set, 2, t0, c, b);
  TEST_ASSERT_EQUAL(DueAction::Ring, s.action);
  TEST_ASSERT_EQUAL_UINT16(1, s.occ.alarmId);
  // Salto enorme hacia adelante: no se recorren dias viejos, queda la gracia.
  AlarmCursor old;
  old.atUtc = t0 - 3u * 86400u;
  TEST_ASSERT_EQUAL(DueAction::None, due(set, 2, t0 - 600, old, b).action);
  TEST_ASSERT_EQUAL_UINT32(t0 - 600 - 301, old.atUtc);
}

void test_cursor_after_manual_clock_set() {
  const uint32_t t0 = 1790002800u;
  AlarmCursor old;
  old.atUtc = t0;
  old.id = 7;
  // Toma de las t0 ya confirmada y la hora se fija a t0 (HH:MM:00): no se repite.
  AlarmCursor c = cursorAfterClockSet(old, true, t0, 300);
  TEST_ASSERT_EQUAL_UINT32(t0, c.atUtc);
  TEST_ASSERT_EQUAL_UINT16(7, c.id);
  c = cursorAfterClockSet(old, true, t0 - 200, 300);
  TEST_ASSERT_EQUAL_UINT16(7, c.id);
  // Adelante: lo del medio no suena.
  c = cursorAfterClockSet(old, true, t0 + 1, 300);
  TEST_ASSERT_EQUAL_UINT32(t0 + 1, c.atUtc);
  TEST_ASSERT_EQUAL_UINT16(0, c.id);
  // Para atras hasta 12 h (corregir un reloj adelantado): se conserva, no repite la toma.
  c = cursorAfterClockSet(old, true, t0 - 1000, 300);
  TEST_ASSERT_EQUAL_UINT32(t0, c.atUtc);
  TEST_ASSERT_EQUAL_UINT16(7, c.id);
  // Mucho mas para atras, o sin hora antes: a ahora.
  c = cursorAfterClockSet(old, true, t0 - 13u * 3600u, 300);
  TEST_ASSERT_EQUAL_UINT32(t0 - 13u * 3600u, c.atUtc);
  TEST_ASSERT_EQUAL_UINT16(0, c.id);
  c = cursorAfterClockSet(old, false, t0, 300);
  TEST_ASSERT_EQUAL_UINT16(0, c.id);
}

void test_busy_window_open_close() {
  BusyWindow b;
  b.open(0);  // sin hora: no hay tramo
  TEST_ASSERT_EQUAL_UINT32(0, b.fromUtc);
  b.close(100);
  TEST_ASSERT_EQUAL_UINT32(0, b.toUtc);
  b.open(1000);
  TEST_ASSERT_TRUE(b.isOpen());
  b.close(1100);
  TEST_ASSERT_FALSE(b.isOpen());
  b.open(1200);
  TEST_ASSERT_EQUAL_UINT32(1000, b.fromUtc);
  b.open(900);
  TEST_ASSERT_EQUAL_UINT32(900, b.fromUtc);
}

// --- textos del LCD ---------------------------------------------------------------------

void test_idle_row0_format() {
  char row[ROW_CAP];
  idleRow0(localUtc(2026, 10, 28, 8, 5), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("08:05  Mi 28/10", row);  // 2026-10-28 es miercoles
  idleRow0(localUtc(2026, 9, 21, 23, 59), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("23:59  Lu 21/09", row);
}

void test_idle_row1_next_alarm() {
  char row[ROW_CAP];
  idleRow1(nullptr, 0, localUtc(2026, 10, 28, 8, 5), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Sin alarmas", row);
  Alarm set[2] = {makeAlarm(1, 8, 0, WEEKDAYS_MASK), makeAlarm(2, 21, 30, ALL_DAYS_MASK)};
  idleRow1(set, 2, localUtc(2026, 10, 28, 7, 0), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Prox 08:00 Lu-Vi", row);
  idleRow1(set, 2, localUtc(2026, 10, 28, 9, 0), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Prox 21:30 Todos", row);
  // Dias salteados (Lu, Mi, Vi): el dia de la proxima toma.
  Alarm odd[1] = {makeAlarm(3, 8, 0, 0x15)};
  idleRow1(odd, 1, localUtc(2026, 10, 28, 9, 0), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("Prox Vi 08:00", row);
}

void test_days_texts_and_presets() {
  char out[16];
  TEST_ASSERT_TRUE(daysShort(ALL_DAYS_MASK, out, sizeof(out)));
  TEST_ASSERT_EQUAL_STRING("Todos", out);
  TEST_ASSERT_TRUE(daysShort(WEEKDAYS_MASK, out, sizeof(out)));
  TEST_ASSERT_EQUAL_STRING("Lu-Vi", out);
  TEST_ASSERT_TRUE(daysShort(WEEKEND_MASK, out, sizeof(out)));
  TEST_ASSERT_EQUAL_STRING("Sa-Do", out);
  TEST_ASSERT_TRUE(daysShort(0x02, out, sizeof(out)));
  TEST_ASSERT_EQUAL_STRING("Ma", out);
  TEST_ASSERT_TRUE(daysShort(0x07, out, sizeof(out)));
  TEST_ASSERT_EQUAL_STRING("Lu-Mi", out);
  TEST_ASSERT_FALSE(daysShort(0x15, out, sizeof(out)));
  daysPattern(0x15, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("L-X-V--", out);
  daysLabel(0x41, out, sizeof(out));  // lunes y domingo: no es un tramo
  TEST_ASSERT_EQUAL_STRING("L-----D", out);

  TEST_ASSERT_EQUAL(DaysPreset::All, presetOf(127));
  TEST_ASSERT_EQUAL(DaysPreset::Weekdays, presetOf(0x1F));
  TEST_ASSERT_EQUAL(DaysPreset::Weekend, presetOf(0x60));
  TEST_ASSERT_EQUAL(DaysPreset::Custom, presetOf(0x15));
  TEST_ASSERT_EQUAL_UINT8(127, maskOf(DaysPreset::All, 3));
  TEST_ASSERT_EQUAL_UINT8(0x1F, maskOf(DaysPreset::Weekdays, 3));
  TEST_ASSERT_EQUAL_UINT8(0x60, maskOf(DaysPreset::Weekend, 3));
  TEST_ASSERT_EQUAL_UINT8(3, maskOf(DaysPreset::Custom, 3));
  TEST_ASSERT_EQUAL_STRING("Todos los dias", presetName(DaysPreset::All));
}

void test_list_and_ring_rows() {
  char row[ROW_CAP];
  alarmListRow(1, makeAlarm(1, 8, 0, WEEKDAYS_MASK), row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("1 08:00 Lu-Vi", row);
  alarmListRow(10, makeAlarm(2, 20, 30, 0x15), row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("10 20:30 L-X-V--", row);
  TEST_ASSERT_EQUAL_UINT32(16, strlen(row));
  const Alarm a = makeAlarm(1, 8, 0, 127, "una etiqueta muy larga de veras");
  ringRow1(&a, 0, TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("08:00 una etique", row);
  ringRow1(nullptr, localUtc(2026, 10, 28, 21, 15), TZ_AR, row, sizeof(row));
  TEST_ASSERT_EQUAL_STRING("21:15", row);
}

void test_local_to_utc_rejects_bad_dates() {
  uint32_t utc = 0;
  TEST_ASSERT_FALSE(localToUtc(2026, 2, 29, 0, 0, TZ_AR, utc));
  TEST_ASSERT_TRUE(localToUtc(2028, 2, 29, 0, 0, TZ_AR, utc));
  TEST_ASSERT_FALSE(localToUtc(2026, 13, 1, 0, 0, TZ_AR, utc));
  TEST_ASSERT_FALSE(localToUtc(2026, 1, 1, 24, 0, TZ_AR, utc));
  // lunes 12:00 en Buenos Aires = 15:00 UTC
  TEST_ASSERT_TRUE(localToUtc(2026, 9, 21, 12, 0, TZ_AR, utc));
  TEST_ASSERT_EQUAL_UINT32(1790002800u, utc);
}

// --- /alarms.json y local_change -----------------------------------------------------------

void test_alarms_file_roundtrip() {
  AlarmSet set;
  set.version = 12;
  set.add(makeAlarm(1, 8, 0, 127, "rosa"));
  set.add(makeAlarm(30000, 21, 30, 0x1F, "di \"ok\" \\"));
  char buf[ALARMS_FILE_MAX];
  const size_t n = writeAlarmsFile(set, buf, sizeof(buf));
  TEST_ASSERT_TRUE(n > 0);
  TEST_ASSERT_EQUAL_STRING(
      "{\"v\":12,\"alarms\":[{\"i\":1,\"t\":\"08:00\",\"d\":127,\"p\":0,\"n\":\"rosa\",\"a\":1},"
      "{\"i\":30000,\"t\":\"21:30\",\"d\":31,\"p\":0,\"n\":\"di \\\"ok\\\" \\\\\",\"a\":1}]}",
      buf);
  static uint8_t mem[ALARMS_PARSE_ARENA];
  JsonArena arena(mem, sizeof(mem));
  AlarmSet back;
  TEST_ASSERT_EQUAL(AlarmsParse::Ok, parseAlarmsFile(buf, n, arena, back));
  TEST_ASSERT_EQUAL_INT32(12, back.version);
  TEST_ASSERT_EQUAL_UINT8(2, back.count);
  TEST_ASSERT_EQUAL_UINT16(30000, back.alarms[1].id);
  TEST_ASSERT_EQUAL_UINT8(21, back.alarms[1].hour);
  TEST_ASSERT_EQUAL_UINT8(30, back.alarms[1].minute);
  TEST_ASSERT_EQUAL_STRING("di \"ok\" \\", back.alarms[1].label);
}

void test_alarms_file_full_set_fits() {
  AlarmSet set;
  for (uint16_t i = 0; i < cfg::MAX_ALARMS; i += 1) {
    set.add(makeAlarm(static_cast<uint16_t>(30000 + i), static_cast<uint8_t>(i % 24),
                      static_cast<uint8_t>(i), 127, "\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\"\""));
  }
  static char buf[ALARMS_FILE_MAX];
  const size_t n = writeAlarmsFile(set, buf, sizeof(buf));
  TEST_ASSERT_TRUE(n > 0);
  static uint8_t mem[ALARMS_PARSE_ARENA];
  JsonArena arena(mem, sizeof(mem));
  AlarmSet back;
  TEST_ASSERT_EQUAL(AlarmsParse::Ok, parseAlarmsFile(buf, n, arena, back));
  TEST_ASSERT_EQUAL_UINT8(cfg::MAX_ALARMS, back.count);
}

void test_alarms_parse_without_memory_fails_cleanly() {
  AlarmSet set;
  for (uint16_t i = 0; i < 8; i += 1) set.add(makeAlarm(static_cast<uint16_t>(i + 1), 8, static_cast<uint8_t>(i), 127));
  char buf[ALARMS_FILE_MAX];
  const size_t n = writeAlarmsFile(set, buf, sizeof(buf));
  static uint8_t mem[512];
  JsonArena arena(mem, sizeof(mem));
  AlarmSet back;
  TEST_ASSERT_EQUAL(AlarmsParse::NoMemory, parseAlarmsFile(buf, n, arena, back));
  TEST_ASSERT_EQUAL_UINT8(0, back.count);
}

void test_alarms_file_skips_bad_entries() {
  const char* json =
      "{\"v\":3,\"alarms\":[{\"i\":1,\"t\":\"25:00\",\"d\":127,\"p\":0,\"n\":\"x\",\"a\":1},"
      "{\"i\":2,\"t\":\"07:15\",\"d\":0,\"p\":0,\"n\":\"x\",\"a\":1},"
      "{\"i\":3,\"t\":\"07:15\",\"d\":3,\"p\":1,\"n\":\"\",\"a\":1}]}";
  static uint8_t mem[ALARMS_PARSE_ARENA];
  JsonArena arena(mem, sizeof(mem));
  AlarmSet back;
  TEST_ASSERT_EQUAL(AlarmsParse::Ok, parseAlarmsFile(json, strlen(json), arena, back));
  TEST_ASSERT_EQUAL_UINT8(1, back.count);
  TEST_ASSERT_EQUAL_UINT16(3, back.alarms[0].id);
  TEST_ASSERT_EQUAL_STRING(DEFAULT_LABEL, back.alarms[0].label);  // vacia -> por defecto
  TEST_ASSERT_EQUAL(AlarmsParse::InvalidJson, parseAlarmsFile("{nope", 5, arena, back));
  TEST_ASSERT_EQUAL(AlarmsParse::BadShape, parseAlarmsFile("{\"x\":1}", 7, arena, back));
}

void test_local_change_event_line() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 30, 127, "rosa"));
  Alarm off = makeAlarm(2, 9, 0, 127, "azul");
  off.active = false;  // las inactivas no viajan (ADR 0016)
  set.add(off);
  set.add(makeAlarm(30001, 20, 0, 0x60, ""));
  char line[512];
  const size_t n = writeLocalChangeEvent("PB-K7M2X9-337-5", 1758470900u, 12, set, line, sizeof(line));
  TEST_ASSERT_EQUAL_STRING(
      "{\"id\":\"PB-K7M2X9-337-5\",\"type\":\"local_change\",\"ts\":1758470900,\"base_v\":12,"
      "\"alarms\":[{\"i\":1,\"t\":\"08:30\",\"d\":127,\"p\":0,\"n\":\"rosa\",\"a\":1},"
      "{\"i\":30001,\"t\":\"20:00\",\"d\":96,\"p\":0,\"n\":\"Pastilla\",\"a\":1}]}",
      line);
  TEST_ASSERT_EQUAL_UINT32(strlen(line), n);
  TEST_ASSERT_EQUAL_UINT32(0, writeLocalChangeEvent("pb-x", 1, 0, set, line, sizeof(line)));
  char tiny[40];
  TEST_ASSERT_EQUAL_UINT32(0, writeLocalChangeEvent("PB-K7M2X9-1-1", 1, 0, set, tiny, sizeof(tiny)));
}

void test_label_sanitize_and_conflicts() {
  char out[cfg::LABEL_MAX + 1];
  sanitizeLabel("  hola\x01 mundo  ", out);
  TEST_ASSERT_EQUAL_STRING("hola mundo", out);
  sanitizeLabel("123456789012345678901234567890", out);
  TEST_ASSERT_EQUAL_STRING("123456789012345678901234", out);
  sanitizeLabel(nullptr, out);
  TEST_ASSERT_EQUAL_STRING("Pastilla", out);

  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, WEEKDAYS_MASK));
  TEST_ASSERT_TRUE(conflictsWith(set, makeAlarm(2, 8, 0, 0x01), 0));
  TEST_ASSERT_FALSE(conflictsWith(set, makeAlarm(2, 8, 0, WEEKEND_MASK), 0));
  TEST_ASSERT_FALSE(conflictsWith(set, makeAlarm(1, 8, 0, 0x01), 1));  // la misma, editada
  TEST_ASSERT_FALSE(conflictsWith(set, makeAlarm(2, 8, 1, 0x01), 0));
}

void test_alarm_set_ops_and_sort() {
  AlarmSet set;
  TEST_ASSERT_TRUE(set.add(makeAlarm(5, 21, 0, 127)));
  TEST_ASSERT_TRUE(set.add(makeAlarm(3, 8, 0, 127)));
  TEST_ASSERT_TRUE(set.add(makeAlarm(4, 8, 0, 0x60)));
  TEST_ASSERT_FALSE(set.add(makeAlarm(4, 9, 0, 127)));  // id repetido
  set.sortByTime();
  TEST_ASSERT_EQUAL_UINT16(3, set.alarms[0].id);
  TEST_ASSERT_EQUAL_UINT16(4, set.alarms[1].id);
  TEST_ASSERT_EQUAL_UINT16(5, set.alarms[2].id);
  TEST_ASSERT_TRUE(set.remove(4));
  TEST_ASSERT_EQUAL_UINT8(2, set.count);
  TEST_ASSERT_EQUAL_INT(-1, set.find(4));
  TEST_ASSERT_EQUAL_UINT8(1, defaultPeriod(20));
  TEST_ASSERT_EQUAL_UINT8(0, defaultPeriod(8));
}

// --- consola -------------------------------------------------------------------------------

void test_console_parsers() {
  uint8_t h = 0;
  uint8_t m = 0;
  TEST_ASSERT_TRUE(parseHhMm("08:30", h, m));
  TEST_ASSERT_EQUAL_UINT8(8, h);
  TEST_ASSERT_EQUAL_UINT8(30, m);
  TEST_ASSERT_TRUE(parseHhMm("7:05", h, m));
  TEST_ASSERT_FALSE(parseHhMm("24:00", h, m));
  TEST_ASSERT_FALSE(parseHhMm("08:3", h, m));
  TEST_ASSERT_FALSE(parseHhMm("0830", h, m));
  uint8_t mask = 0;
  TEST_ASSERT_TRUE(parseDaysArg("todos", mask));
  TEST_ASSERT_EQUAL_UINT8(127, mask);
  TEST_ASSERT_TRUE(parseDaysArg("lv", mask));
  TEST_ASSERT_EQUAL_UINT8(0x1F, mask);
  TEST_ASSERT_TRUE(parseDaysArg("sd", mask));
  TEST_ASSERT_EQUAL_UINT8(0x60, mask);
  TEST_ASSERT_TRUE(parseDaysArg("21", mask));
  TEST_ASSERT_EQUAL_UINT8(21, mask);
  TEST_ASSERT_FALSE(parseDaysArg("0", mask));
  TEST_ASSERT_FALSE(parseDaysArg("128", mask));
  TEST_ASSERT_FALSE(parseDaysArg("x", mask));
  int32_t y = 0;
  uint8_t mo = 0;
  uint8_t d = 0;
  TEST_ASSERT_TRUE(parseDate("2026-10-28", y, mo, d));
  TEST_ASSERT_EQUAL_INT32(2026, y);
  TEST_ASSERT_EQUAL_UINT8(10, mo);
  TEST_ASSERT_EQUAL_UINT8(28, d);
  TEST_ASSERT_FALSE(parseDate("2026-02-30", y, mo, d));
  TEST_ASSERT_FALSE(parseDate("26-10-28", y, mo, d));
  uint32_t v = 0;
  TEST_ASSERT_TRUE(parseUint("4100", 100000, v));
  TEST_ASSERT_EQUAL_UINT32(4100, v);
  TEST_ASSERT_FALSE(parseUint("41a", 100000, v));
  TEST_ASSERT_FALSE(parseUint("200001", 200000, v));
}

// --- botones -------------------------------------------------------------------------------

void test_button_debounce_edges_and_hold() {
  ButtonTracker b;
  b.reset(false, 0);
  b.update(true, 10, 50);
  TEST_ASSERT_FALSE(b.down());
  b.update(false, 20, 50);  // rebote
  b.update(true, 30, 50);
  b.update(true, 79, 50);
  TEST_ASSERT_FALSE(b.pressedEdge());
  b.update(true, 80, 50);
  TEST_ASSERT_TRUE(b.pressedEdge());
  TEST_ASSERT_TRUE(b.down());
  b.update(true, 90, 50);
  TEST_ASSERT_FALSE(b.pressedEdge());
  TEST_ASSERT_EQUAL_UINT32(3000, b.heldMs(3080));
  b.update(false, 3100, 50);
  b.update(false, 3150, 50);
  TEST_ASSERT_TRUE(b.releasedEdge());
  TEST_ASSERT_EQUAL_UINT32(3070, b.lastPressMs());
}

void test_button_repeat_and_held_at_reset() {
  ButtonTracker b;
  b.reset(false, 0);
  b.update(true, 0, 50);
  b.update(true, 50, 50);
  TEST_ASSERT_TRUE(b.repeatTick(50, 500, 150));
  TEST_ASSERT_FALSE(b.repeatTick(60, 500, 150));
  b.update(true, 549, 50);
  TEST_ASSERT_FALSE(b.repeatTick(549, 500, 150));
  b.update(true, 550, 50);
  TEST_ASSERT_TRUE(b.repeatTick(550, 500, 150));
  b.update(true, 700, 50);
  TEST_ASSERT_TRUE(b.repeatTick(700, 500, 150));

  // Apretado desde antes (el boton que desperto, o DIA+HORA al entrar al menu): no repite
  // ni genera accion hasta soltarlo y volver a apretar.
  ButtonTracker held;
  held.reset(true, 0);
  held.update(true, 100, 50);
  TEST_ASSERT_TRUE(held.down());
  TEST_ASSERT_FALSE(held.repeatTick(100, 500, 150));
  TEST_ASSERT_TRUE(held.consumed());
  held.update(false, 200, 50);
  held.update(false, 250, 50);
  TEST_ASSERT_TRUE(held.releasedEdge());
  held.update(true, 300, 50);
  held.update(true, 350, 50);
  TEST_ASSERT_FALSE(held.consumed());
  TEST_ASSERT_TRUE(held.repeatTick(350, 500, 150));
}

// --- menu de configuracion --------------------------------------------------------------

static void press(ConfigMenu& m, MenuInput in, int times = 1) {
  for (int i = 0; i < times; i += 1) m.input(in);
}

void test_menu_create_alarm_and_save() {
  AlarmSet set;
  set.version = 4;
  set.add(makeAlarm(1, 8, 0, 127));
  ConfigMenu m;
  m.begin(set, localUtc(2026, 10, 28, 10, 0), TZ_AR, 30000, 10);
  MenuScreen s;
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Configuracion", s.row0);
  TEST_ASSERT_EQUAL_STRING("> Alarmas", s.row1);
  press(m, MenuInput::Select);  // -> lista
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Alarmas (1)", s.row0);
  TEST_ASSERT_EQUAL_STRING("1 08:00 Todos", s.row1);
  press(m, MenuInput::Next);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("+ Nueva", s.row1);
  press(m, MenuInput::Select);  // nueva: 08:00 todos
  press(m, MenuInput::Next, 12);  // hora 20
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Hora de la toma", s.row0);
  TEST_ASSERT_EQUAL_STRING("20:00  Todos", s.row1);
  TEST_ASSERT_EQUAL_INT8(1, s.cursorCol);
  press(m, MenuInput::Select);
  press(m, MenuInput::Prev, 30);  // minutos 30 (0 -> 59 -> ... -> 30)
  press(m, MenuInput::Select);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Todos los dias", s.row1);
  press(m, MenuInput::Next);  // Lu a Vi
  press(m, MenuInput::Select);
  press(m, MenuInput::Select);  // nombre: "fin" en la primera letra (sin nombre)
  press(m, MenuInput::Select);  // color: "Sin color"
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Nueva 20:30", s.row0);
  TEST_ASSERT_EQUAL_STRING("> Guardar", s.row1);
  press(m, MenuInput::Select);
  TEST_ASSERT_TRUE(m.alarmsDirty());
  TEST_ASSERT_EQUAL_UINT8(2, m.alarms().count);
  TEST_ASSERT_EQUAL_UINT16(30001, m.nextProvisionalId());
  const int idx = m.alarms().find(30000);
  TEST_ASSERT_TRUE(idx >= 0);
  TEST_ASSERT_EQUAL_UINT8(20, m.alarms().alarms[idx].hour);
  TEST_ASSERT_EQUAL_UINT8(30, m.alarms().alarms[idx].minute);
  TEST_ASSERT_EQUAL_UINT8(WEEKDAYS_MASK, m.alarms().alarms[idx].days);
  TEST_ASSERT_EQUAL_UINT8(1, m.alarms().alarms[idx].period);
  TEST_ASSERT_EQUAL_STRING("Pastilla", m.alarms().alarms[idx].label);
  TEST_ASSERT_EQUAL(MenuResult::ExitSave, m.input(MenuInput::SaveExit));
}

void test_menu_custom_days_and_conflict() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, 0x01));  // lunes 08:00
  ConfigMenu m;
  m.begin(set, 0, TZ_AR, 30000, 10);
  press(m, MenuInput::Select);             // lista
  press(m, MenuInput::Next);               // + Nueva
  press(m, MenuInput::Select);             // 08:00
  press(m, MenuInput::Select);             // -> minutos
  press(m, MenuInput::Select);             // -> dias
  press(m, MenuInput::Prev);               // Elegir dias
  press(m, MenuInput::Select);
  MenuScreen s;
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Lu: SI", s.row0);  // sin "H=si D=no": las teclas van en el manual
  TEST_ASSERT_EQUAL_STRING("Dias LMXJVSD", s.row1);
  TEST_ASSERT_EQUAL_INT8(5, s.cursorCol);
  // Dejar solo lunes: D en todos menos el lunes.
  press(m, MenuInput::Select);
  for (int d = 1; d < 7; d += 1) {
    press(m, MenuInput::Prev);
    press(m, MenuInput::Select);
  }
  press(m, MenuInput::Select, 2);  // nombre y color sin tocar
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Guardar", s.row1);
  press(m, MenuInput::Select);  // conflicto con la del lunes 08:00
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Ya hay otra", s.row0);
  TEST_ASSERT_FALSE(m.alarmsDirty());
  press(m, MenuInput::Select);  // vuelve a la hora
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Hora de la toma", s.row0);
  press(m, MenuInput::Next);  // 09:00 ya no choca
  TEST_ASSERT_EQUAL(MenuResult::ExitSave, m.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL_UINT8(2, m.alarms().count);
}

void test_menu_delete_time_and_exit_paths() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, 127));
  ConfigMenu m;
  m.begin(set, localUtc(2026, 10, 28, 10, 5), TZ_AR, 30000, 10);
  // Sin cambios, "Salir" sale sin preguntar.
  press(m, MenuInput::Prev);  // Salir
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, m.input(MenuInput::Select));
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, m.input(MenuInput::SaveExit));

  m.begin(set, localUtc(2026, 10, 28, 10, 5), TZ_AR, 30000, 10);
  press(m, MenuInput::Select);  // lista
  press(m, MenuInput::Select);  // editar la 1
  press(m, MenuInput::Select, 3);  // hora, minutos, dias -> nombre
  press(m, MenuInput::Finish);     // nombre (DIA+HORA 2 s) -> color
  press(m, MenuInput::Select);     // color -> accion
  press(m, MenuInput::Next);    // Borrar
  MenuScreen s;
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Borrar", s.row1);
  press(m, MenuInput::Select);
  TEST_ASSERT_EQUAL_UINT8(0, m.alarms().count);
  TEST_ASSERT_TRUE(m.alarmsDirty());
  press(m, MenuInput::Prev);    // "< Volver"
  press(m, MenuInput::Select);  // menu principal

  // Ajustar hora: arranca en la hora actual.
  press(m, MenuInput::Next);    // Ajustar hora
  press(m, MenuInput::Select);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Ajustar la hora", s.row0);
  TEST_ASSERT_EQUAL_STRING("10:05 28/10/2026", s.row1);
  const uint32_t seq = m.timeStagedSeq();
  press(m, MenuInput::Next);    // 11
  press(m, MenuInput::Select, 5);
  TEST_ASSERT_TRUE(m.timeDirty());
  TEST_ASSERT_EQUAL_UINT32(seq + 1, m.timeStagedSeq());
  TEST_ASSERT_EQUAL_UINT8(11, m.stagedTime().hour);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Hora ajustada", s.row0);
  TEST_ASSERT_EQUAL_STRING("", s.row1);  // sin "CONF=guardar"

  // Con cambios, "Salir" pregunta.
  press(m, MenuInput::Select);  // cierra el mensaje "Hora ajustada"
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Configuracion", s.row0);
  TEST_ASSERT_EQUAL_STRING("> Ajustar hora", s.row1);
  press(m, MenuInput::Next, 3); // Salir (Ajustar hora -> Wi-Fi -> Mi codigo -> Salir; sin Historial)
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Salir", s.row1);
  press(m, MenuInput::Select);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Guardar cambios?", s.row0);
  TEST_ASSERT_EQUAL_STRING("> Si", s.row1);
  press(m, MenuInput::Next);
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, m.input(MenuInput::Select));
}

void test_menu_portal_and_list_limit() {
  AlarmSet set;
  for (uint16_t i = 0; i < 10; i += 1) set.add(makeAlarm(static_cast<uint16_t>(i + 1), static_cast<uint8_t>(i), 0, 127));
  ConfigMenu m;
  m.begin(set, 0, TZ_AR, 30000, 10);
  press(m, MenuInput::Select);
  press(m, MenuInput::Prev);  // con 10 no hay "+ Nueva": la ultima es "< Volver"
  MenuScreen s;
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("< Volver", s.row1);
  press(m, MenuInput::Select);
  press(m, MenuInput::Next, 2);  // Wi-Fi (Alarmas -> Ajustar hora -> Wi-Fi)
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Wi-Fi", s.row1);
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Select));  // submenu Wi-Fi
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Elegir red", s.row1);
  press(m, MenuInput::Next);  // Desde celular
  TEST_ASSERT_EQUAL(MenuResult::StartPortal, m.input(MenuInput::Select));
  TEST_ASSERT_TRUE(m.inPortal());
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Red: PastiYa", s.row0);
  TEST_ASSERT_EQUAL_STRING("> Volver", s.row1);  // DIA+HORA vuelve (pedido del dueno)
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Next));
  TEST_ASSERT_EQUAL(MenuResult::StopPortal, m.input(MenuInput::Select));
  m.portalDone();
  TEST_ASSERT_FALSE(m.inPortal());
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Desde celular", s.row1);  // de vuelta al submenu
}

void test_wifi_list_dedups_sorts_and_caps() {
  WifiList l;
  l.add("", -40);            // oculta: no
  l.add("Casa", -70);
  l.add("Vecino", -50);
  l.add("Casa", -45);        // el mismo AP mas fuerte: sube
  l.add("Casa", -90);        // otro AP mas debil: no cambia
  TEST_ASSERT_EQUAL_UINT8(2, l.count);
  TEST_ASSERT_EQUAL_STRING("Casa", l.ssid[0]);
  TEST_ASSERT_EQUAL_INT8(-45, l.rssi[0]);
  TEST_ASSERT_EQUAL_STRING("Vecino", l.ssid[1]);
  char name[8];
  for (int i = 0; i < 10; i += 1) {
    snprintf(name, sizeof(name), "R%d", i);
    l.add(name, -60 - i);
  }
  TEST_ASSERT_EQUAL_UINT8(WifiList::MAX, l.count);
  TEST_ASSERT_EQUAL_STRING("Casa", l.ssid[0]);
  TEST_ASSERT_EQUAL_STRING("R5", l.ssid[WifiList::MAX - 1]);  // las mas debiles quedan afuera
  for (uint8_t i = 1; i < l.count; i += 1) TEST_ASSERT_TRUE(l.rssi[i - 1] >= l.rssi[i]);
}

static void openWifiPick(ConfigMenu& m) {
  press(m, MenuInput::Next, 2);  // Wi-Fi
  press(m, MenuInput::Select);   // submenu
  TEST_ASSERT_EQUAL(MenuResult::StartScan, m.input(MenuInput::Select));  // Elegir red
}

void test_menu_wifi_pick_network_and_type_password() {
  AlarmSet set;
  ConfigMenu m;
  m.begin(set, 0, TZ_AR, 30000, 10);
  openWifiPick(m);
  TEST_ASSERT_TRUE(m.wifiBusy());
  MenuScreen s;
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Buscando redes", s.row0);
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Select));  // buscando: no hace nada
  WifiList found;
  found.add("RedCasaX WiFi000 2.4GHz", -50);
  found.add("Otra", -80);
  m.wifiScanDone(found);
  m.setUiMs(0);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Redes Wi-Fi (2)", s.row0);
  TEST_ASSERT_EQUAL_STRING("> RedCasaX WiFi0", s.row1);
  m.setUiMs(cfg::LABEL_PAGE_MS);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("..00 2.4GHz", s.row1);  // el resto del nombre largo
  press(m, MenuInput::Select);
  m.setUiMs(0);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Clave RedCasaX W", s.row0);
  m.setUiMs(cfg::LABEL_PAGE_MS);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Letra: DIA/HORA", s.row0);  // la ayuda rota
  m.setUiMs(0);
  TEST_ASSERT_EQUAL_STRING("a", s.row1);
  press(m, MenuInput::Select);       // "a" escrita, la siguiente arranca en 'a'
  press(m, MenuInput::Next);         // b
  press(m, MenuInput::Select);       // "ab"
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("abb", s.row1);  // escritas + la que se elige
  TEST_ASSERT_EQUAL_INT8(2, s.cursorCol);
  // Borrar: DIA+HORA 2 s abre las opciones (la letra elegida no se agrega).
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Finish));
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Clave: 2 letras", s.row0);
  TEST_ASSERT_EQUAL_STRING("> Probar clave", s.row1);
  press(m, MenuInput::Next);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Borrar letra", s.row1);
  press(m, MenuInput::Select);       // borra la b: queda elegida para cambiarla
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("ab", s.row1);
  TEST_ASSERT_EQUAL_INT8(1, s.cursorCol);
  for (int i = 0; i < 6; i += 1) press(m, MenuInput::Select);  // abbbbbb (7)
  press(m, MenuInput::Finish);       // opciones
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::Select));  // Probar: 7 es muy corta
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Clave muy corta", s.row0);
  press(m, MenuInput::Select);       // cierra el aviso: de vuelta a la clave
  press(m, MenuInput::Select);       // la octava b
  press(m, MenuInput::Finish);
  TEST_ASSERT_EQUAL(MenuResult::ConnectWifi, m.input(MenuInput::Select));
  TEST_ASSERT_EQUAL_STRING("RedCasaX WiFi000 2.4GHz", m.wifiSsid());
  TEST_ASSERT_EQUAL_STRING("abbbbbbb", m.wifiPass());
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Conectando...", s.row0);
  // Clave incorrecta: vuelve a las opciones, con la clave escrita, para reintentar o corregir.
  m.wifiJoinDone(WifiJoinResult::WrongPassword);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Clave incorrecta", s.row0);
  press(m, MenuInput::Select);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Clave: 8 letras", s.row0);
  TEST_ASSERT_EQUAL(MenuResult::ConnectWifi, m.input(MenuInput::Select));
  m.wifiJoinDone(WifiJoinResult::Ok);
  TEST_ASSERT_EQUAL_STRING("", m.wifiPass());  // borrada
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Wi-Fi conectado!", s.row0);
  TEST_ASSERT_EQUAL_STRING("RedCasaX WiFi000", s.row1);
  press(m, MenuInput::Select);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Configuracion", s.row0);
  TEST_ASSERT_FALSE(m.dirty());  // el Wi-Fi no es un cambio de alarmas ni de hora
}

void test_menu_wifi_scan_empty_and_long_password_window() {
  AlarmSet set;
  ConfigMenu m;
  m.begin(set, 0, TZ_AR, 30000, 10);
  openWifiPick(m);
  m.wifiScanDone(WifiList());
  MenuScreen s;
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("No encontre", s.row0);
  press(m, MenuInput::Select);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Elegir red", s.row1);
  TEST_ASSERT_EQUAL(MenuResult::StartScan, m.input(MenuInput::Select));
  WifiList one;
  one.add("Casa", -40);
  m.wifiScanDone(one);
  press(m, MenuInput::Select);
  for (int i = 0; i < 14; i += 1) press(m, MenuInput::Select);  // 14 'a'
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("aaaaaaaaaaaaaaa", s.row1);  // 14 + la que se elige
  TEST_ASSERT_EQUAL_INT8(14, s.cursorCol);
  press(m, MenuInput::Select, 2);  // 16: la ventana corre (las ultimas 15 + la elegida)
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("aaaaaaaaaaaaaaaa", s.row1);
  TEST_ASSERT_EQUAL_INT8(15, s.cursorCol);
  press(m, MenuInput::Finish);
  TEST_ASSERT_EQUAL(MenuResult::ConnectWifi, m.input(MenuInput::Select));
  m.wifiJoinDone(WifiJoinResult::NoNetwork);
  TEST_ASSERT_EQUAL_STRING("aaaaaaaaaaaaaaaa", m.wifiPass());  // queda para reintentar
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("No encuentro", s.row0);
  press(m, MenuInput::Select);
  press(m, MenuInput::Prev);  // de "Probar clave" a "Salir"
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("> Salir", s.row1);
  press(m, MenuInput::Select);
  TEST_ASSERT_EQUAL_STRING("", m.wifiPass());
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Redes Wi-Fi (1)", s.row0);
  // CONFIRMAR en cualquier pantalla de Wi-Fi: salir (sin cambios de alarmas).
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, m.input(MenuInput::SaveExit));
}

void test_menu_wifi_password_cap_and_abort() {
  AlarmSet set;
  ConfigMenu m;
  m.begin(set, 0, TZ_AR, 30000, 10);
  openWifiPick(m);
  WifiList one;
  one.add("Casa", -40);
  m.wifiScanDone(one);
  press(m, MenuInput::Select);
  for (int i = 0; i < 63; i += 1) press(m, MenuInput::Select);
  TEST_ASSERT_EQUAL_UINT32(63, strlen(m.wifiPass()));
  MenuScreen s;
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("aaaaaaaaaaaaaaa", s.row1);  // en 63 no hay letra para elegir
  press(m, MenuInput::Select);  // una mas: aviso, no se agrega
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Clave muy larga", s.row0);
  TEST_ASSERT_EQUAL_UINT32(63, strlen(m.wifiPass()));
  press(m, MenuInput::Select);
  press(m, MenuInput::Finish);
  TEST_ASSERT_EQUAL(MenuResult::ConnectWifi, m.input(MenuInput::Select));
  m.wifiAbort();  // una toma: al menu principal, sin clave
  TEST_ASSERT_EQUAL_STRING("", m.wifiPass());
  TEST_ASSERT_FALSE(m.wifiBusy());
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Configuracion", s.row0);
}

void test_menu_portal_saved_shows_connecting() {
  AlarmSet set;
  ConfigMenu m;
  m.begin(set, 0, TZ_AR, 30000, 10);
  press(m, MenuInput::Next, 2);
  press(m, MenuInput::Select);
  press(m, MenuInput::Next);
  TEST_ASSERT_EQUAL(MenuResult::StartPortal, m.input(MenuInput::Select));
  m.portalSaved("Casa");
  TEST_ASSERT_FALSE(m.inPortal());
  TEST_ASSERT_TRUE(m.wifiBusy());
  MenuScreen s;
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Conectando...", s.row0);
  TEST_ASSERT_EQUAL_STRING("Casa", s.row1);
  m.wifiJoinDone(WifiJoinResult::Failed);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("No se pudo", s.row0);
}

void test_menu_quick_save_in_time_needs_a_change() {
  AlarmSet set;
  ConfigMenu m;
  MenuScreen s;
  // Con hora valida: entrar a "Ajustar hora" y guardar sin tocar nada no fija la hora.
  m.begin(set, localUtc(2026, 10, 28, 10, 5), TZ_AR, 30000, 10);
  m.setNow(localUtc(2026, 10, 28, 10, 7));  // paso un rato en el menu
  press(m, MenuInput::Next);
  press(m, MenuInput::Select);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("10:07 28/10/2026", s.row1);  // la hora de ahora, no la de entrar
  TEST_ASSERT_EQUAL(MenuResult::ExitDiscard, m.input(MenuInput::SaveExit));
  TEST_ASSERT_FALSE(m.timeDirty());
  // Recorrer los cinco campos sin cambiar nada tampoco.
  m.begin(set, localUtc(2026, 10, 28, 10, 5), TZ_AR, 30000, 10);
  press(m, MenuInput::Next);
  press(m, MenuInput::Select);
  press(m, MenuInput::Select, 5);
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Hora sin cambios", s.row0);
  TEST_ASSERT_FALSE(m.timeDirty());
  // Tocando un campo, si.
  m.begin(set, localUtc(2026, 10, 28, 10, 5), TZ_AR, 30000, 10);
  press(m, MenuInput::Next);
  press(m, MenuInput::Select);
  press(m, MenuInput::Next);  // 11
  TEST_ASSERT_EQUAL(MenuResult::ExitSave, m.input(MenuInput::SaveExit));
  TEST_ASSERT_TRUE(m.timeDirty());
  TEST_ASSERT_EQUAL_UINT8(11, m.stagedTime().hour);
}

void test_menu_without_clock_requires_the_date() {
  AlarmSet set;
  ConfigMenu m;
  MenuScreen s;
  m.begin(set, 0, TZ_AR, 30000, 10);
  press(m, MenuInput::Next);
  press(m, MenuInput::Select);
  press(m, MenuInput::Next, 9);  // 09:00 del 01/01/2026: la fecha nunca se vio
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::SaveExit));
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Falta la fecha", s.row0);
  TEST_ASSERT_EQUAL_STRING("", s.row1);  // sin "D+H = seguir"
  TEST_ASSERT_FALSE(m.timeDirty());
  // Otro guardado rapido desde el aviso vuelve a la fecha (no sale descartando la hora).
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::SaveExit));
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Ajustar la fecha", s.row0);
  press(m, MenuInput::Next, 27);  // dia 28
  TEST_ASSERT_EQUAL(MenuResult::ExitSave, m.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL_UINT8(28, m.stagedTime().day);
  TEST_ASSERT_EQUAL_UINT8(9, m.stagedTime().hour);
}

void test_menu_quick_save_after_conflict_returns_to_edit() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK));
  ConfigMenu m;
  MenuScreen s;
  m.begin(set, 0, TZ_AR, 30000, 10);
  press(m, MenuInput::Select);  // lista
  press(m, MenuInput::Next);    // + Nueva (08:00 todos: choca)
  press(m, MenuInput::Select);
  press(m, MenuInput::Select);  // -> minutos (una nueva sin tocar no se guarda: aca ya se toco)
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::SaveExit));
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Ya hay otra", s.row0);
  // Antes, este segundo guardado salia y perdia la alarma nueva en silencio.
  TEST_ASSERT_EQUAL(MenuResult::None, m.input(MenuInput::SaveExit));
  m.render(s);
  TEST_ASSERT_EQUAL_STRING("Hora de la toma", s.row0);
  press(m, MenuInput::Next);  // 09:00
  TEST_ASSERT_EQUAL(MenuResult::ExitSave, m.input(MenuInput::SaveExit));
  TEST_ASSERT_EQUAL_UINT8(2, m.alarms().count);
}

void test_menu_exit_question_fits_16_columns() {
  AlarmSet set;
  set.add(makeAlarm(1, 8, 0, ALL_DAYS_MASK));
  ConfigMenu m;
  MenuScreen s;
  m.begin(set, 0, TZ_AR, 30000, 10);
  press(m, MenuInput::Select);  // lista
  press(m, MenuInput::Select);  // editar
  press(m, MenuInput::Select, 3);
  press(m, MenuInput::Finish);  // nombre
  press(m, MenuInput::Select);  // color
  press(m, MenuInput::Next);    // Borrar
  press(m, MenuInput::Select);
  press(m, MenuInput::Prev);    // < Volver
  press(m, MenuInput::Select);
  press(m, MenuInput::Prev);    // Salir
  press(m, MenuInput::Select);
  const char* expected[3] = {"> Si", "> No", "> Volver al menu"};
  for (int i = 0; i < 3; i += 1) {
    m.render(s);
    TEST_ASSERT_EQUAL_STRING("Guardar cambios?", s.row0);
    TEST_ASSERT_EQUAL_STRING(expected[i], s.row1);
    TEST_ASSERT_TRUE(strlen(s.row0) <= 16 && strlen(s.row1) <= 16);
    press(m, MenuInput::Next);
  }
}

void test_buttons_held_since_reset_stay_consumed() {
  // DIA+HORA trabados: al salir del menu se hace reset con los botones abajo. Quedan
  // "usados" mientras sigan apretados, asi que la entrada al menu (que exige !consumed) no
  // se repite cada 60 s; vuelve a estar disponible recien al soltar y apretar de nuevo.
  ButtonTracker day;
  ButtonTracker hour;
  day.reset(true, 1000);
  hour.reset(true, 1000);
  for (uint32_t t = 1000; t < 200000; t += 1000) {
    day.update(true, t, 50);
    hour.update(true, t, 50);
    TEST_ASSERT_TRUE(day.consumed() && hour.consumed());
  }
  day.update(false, 200000, 50);
  day.update(false, 200100, 50);
  day.update(true, 200200, 50);
  day.update(true, 200300, 50);
  TEST_ASSERT_FALSE(day.consumed());
  TEST_ASSERT_TRUE(hour.consumed());
}

int main() {
  UNITY_BEGIN();
  RUN_TEST(test_wall_clock_invalid_until_set);
  RUN_TEST(test_wall_clock_adds_awake_and_slept_time);
  RUN_TEST(test_wall_clock_survives_millis_wrap);
  RUN_TEST(test_rtc_ticks_to_us);
  RUN_TEST(test_clock_record_roundtrip_and_crc);
  RUN_TEST(test_restore_epoch_after_soft_reset_and_rst_pin);
  RUN_TEST(test_restore_epoch_with_real_calibration);
  RUN_TEST(test_sleep_until_next_minute);
  RUN_TEST(test_sleep_stops_at_alarm_and_ntp);
  RUN_TEST(test_sleep_without_valid_clock_uses_max_chunk);
  RUN_TEST(test_ring_pattern_three_beeps_and_pause);
  RUN_TEST(test_late_ring_policy);
  RUN_TEST(test_chained_alarms_all_ring);
  RUN_TEST(test_dose_overdue_more_than_an_hour_while_ringing_is_skipped);
  RUN_TEST(test_ntp_jump_window_rings_every_dose_in_it);
  RUN_TEST(test_cursor_follows_clock_going_back);
  RUN_TEST(test_cursor_after_manual_clock_set);
  RUN_TEST(test_busy_window_open_close);
  RUN_TEST(test_idle_row0_format);
  RUN_TEST(test_idle_row1_next_alarm);
  RUN_TEST(test_days_texts_and_presets);
  RUN_TEST(test_list_and_ring_rows);
  RUN_TEST(test_local_to_utc_rejects_bad_dates);
  RUN_TEST(test_alarms_file_roundtrip);
  RUN_TEST(test_alarms_file_full_set_fits);
  RUN_TEST(test_alarms_parse_without_memory_fails_cleanly);
  RUN_TEST(test_alarms_file_skips_bad_entries);
  RUN_TEST(test_local_change_event_line);
  RUN_TEST(test_label_sanitize_and_conflicts);
  RUN_TEST(test_alarm_set_ops_and_sort);
  RUN_TEST(test_console_parsers);
  RUN_TEST(test_button_debounce_edges_and_hold);
  RUN_TEST(test_button_repeat_and_held_at_reset);
  RUN_TEST(test_menu_create_alarm_and_save);
  RUN_TEST(test_menu_custom_days_and_conflict);
  RUN_TEST(test_menu_delete_time_and_exit_paths);
  RUN_TEST(test_menu_portal_and_list_limit);
  RUN_TEST(test_wifi_list_dedups_sorts_and_caps);
  RUN_TEST(test_menu_wifi_pick_network_and_type_password);
  RUN_TEST(test_menu_wifi_scan_empty_and_long_password_window);
  RUN_TEST(test_menu_portal_saved_shows_connecting);
  RUN_TEST(test_menu_wifi_password_cap_and_abort);
  RUN_TEST(test_menu_quick_save_in_time_needs_a_change);
  RUN_TEST(test_menu_without_clock_requires_the_date);
  RUN_TEST(test_menu_quick_save_after_conflict_returns_to_edit);
  RUN_TEST(test_menu_exit_question_fits_16_columns);
  RUN_TEST(test_buttons_held_since_reset_stay_consumed);
  return UNITY_END();
}
