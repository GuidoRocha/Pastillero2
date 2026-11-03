// Registros del DS3231 y dia de la semana (ADR 0001): lo que escribe el reloj y lo que
// escribe la Alarma 1 tienen que coincidir siempre, y coincidir con lo que haria RTClib.
#include <stdio.h>

#include <unity.h>

#include "core/calendar.h"
#include "core/days.h"
#include "core/ds3231.h"

using namespace core;

// 2026-09-21 00:00:00 UTC, lunes.
static const uint32_t MON_2026_09_21_00UTC = 1789948800u;

void setUp() {}
void tearDown() {}

// Replica literal de RTClib 2.1.4, para dejar escrito que su convencion es la misma:
// DateTime::dayOfTheWeek() = (dias desde 2000-01-01 + 6) % 7 con 0 = domingo (RTClib.cpp:553)
// y dowToDS3231(d) = d == 0 ? 7 : d (RTClib.h:398), que usan adjust() y setAlarm1().
static uint8_t rtclibDs3231Dow(uint32_t epochUtc) {
  const uint32_t daysSince2000 = (epochUtc - 946684800u) / 86400u;
  const uint8_t dayOfTheWeek = static_cast<uint8_t>((daysSince2000 + 6u) % 7u);
  return dayOfTheWeek == 0 ? 7 : dayOfTheWeek;
}

// --- calendario ---------------------------------------------------------------------

void test_calendar_known_dates_and_round_trip() {
  TEST_ASSERT_EQUAL_INT32(0, daysFromCivil(1970, 1, 1));
  TEST_ASSERT_EQUAL_INT32(10957, daysFromCivil(2000, 1, 1));
  TEST_ASSERT_EQUAL_INT32(20717, daysFromCivil(2026, 9, 21));
  TEST_ASSERT_EQUAL_INT32(21243, daysFromCivil(2028, 2, 29));
  for (int32_t days = -800; days <= 60000; days += 1) {
    const CalendarDate d = civilFromDays(days);
    TEST_ASSERT_EQUAL_INT32(days, daysFromCivil(d.year, d.month, d.day));
  }
  TEST_ASSERT_EQUAL_UINT8(29, daysInMonth(2028, 2));
  TEST_ASSERT_EQUAL_UINT8(28, daysInMonth(2100, 2));
  TEST_ASSERT_EQUAL_UINT8(29, daysInMonth(2000, 2));
  TEST_ASSERT_EQUAL_UINT8(0, daysInMonth(2026, 13));
}

void test_bcd_round_trip() {
  for (uint8_t v = 0; v <= 99; v += 1) TEST_ASSERT_EQUAL_UINT8(v, fromBcd(toBcd(v)));
  TEST_ASSERT_EQUAL_HEX8(0x59, toBcd(59));
  TEST_ASSERT_EQUAL_HEX8(0x07, toBcd(7));
}

// --- el pedido: reloj y Alarma 1 escriben el mismo dia -------------------------------------

void test_clock_and_alarm1_write_the_same_day_for_all_seven_days() {
  static const uint8_t expected[7] = {1, 2, 3, 4, 5, 6, 7};  // lunes .. domingo
  static const uint32_t timesOfDay[3] = {0u, 12u * 3600u + 34u * 60u + 56u, 86399u};
  char msg[64];
  for (uint8_t day = 0; day < 7; day += 1) {
    for (uint32_t tod : timesOfDay) {
      const uint32_t t = MON_2026_09_21_00UTC + day * 86400u + tod;
      uint8_t clock[ds3231::TIME_LEN];
      uint8_t alarm[ds3231::ALARM1_LEN];
      TEST_ASSERT_TRUE(encodeTimeRegisters(t, clock));
      encodeAlarm1Registers(t, alarm);
      snprintf(msg, sizeof(msg), "dia %u, segundo %lu del dia", day, static_cast<unsigned long>(tod));
      // 0x03 del reloj == bits 2..0 de 0x0A de la Alarma 1.
      TEST_ASSERT_EQUAL_UINT8_MESSAGE(expected[day], clock[3], msg);
      TEST_ASSERT_EQUAL_UINT8_MESSAGE(clock[3], alarm[3] & 0x07, msg);
      // 0x0A compara dia de la semana (DY/DT = 1) y no esta enmascarado (A1M4 = 0).
      TEST_ASSERT_EQUAL_HEX8_MESSAGE(ds3231::ALARM_DY_DT, alarm[3] & 0xC0, msg);
      // Y es lo mismo que escribiria RTClib con adjust() / setAlarm1(DS3231_A1_Day).
      TEST_ASSERT_EQUAL_UINT8_MESSAGE(rtclibDs3231Dow(t), clock[3], msg);
      TEST_ASSERT_EQUAL_UINT8_MESSAGE(day, dayIndexFromDs3231(clock[3]), msg);
    }
  }
}

void test_alarm_days_ahead_match_what_the_chip_counts_by_itself() {
  // El reloj se pone en hora una vez y el chip avanza 0x03 solo a cada medianoche (7 -> 1).
  // Una alarma programada k dias adelante tiene que llevar ese mismo valor.
  for (uint8_t start = 0; start < 7; start += 1) {
    const uint32_t setAt = MON_2026_09_21_00UTC + start * 86400u + 3600u;
    uint8_t clock[ds3231::TIME_LEN];
    TEST_ASSERT_TRUE(encodeTimeRegisters(setAt, clock));
    for (uint32_t k = 0; k <= 14; k += 1) {
      const uint8_t chipDay = static_cast<uint8_t>((clock[3] - 1u + k) % 7u + 1u);
      uint8_t alarm[ds3231::ALARM1_LEN];
      encodeAlarm1Registers(setAt + k * 86400u + 7200u, alarm);
      TEST_ASSERT_EQUAL_UINT8(chipDay, alarm[3] & 0x07);
    }
  }
}

// --- bytes exactos -----------------------------------------------------------------------

void test_time_registers_exact_bytes() {
  uint8_t regs[ds3231::TIME_LEN];
  // 2026-09-21 15:00:00 UTC, lunes.
  TEST_ASSERT_TRUE(encodeTimeRegisters(1790002800u, regs));
  const uint8_t monday[7] = {0x00, 0x00, 0x15, 0x01, 0x21, 0x09, 0x26};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(monday, regs, 7);
  // 2028-02-29 23:59:59 UTC, martes (bisiesto).
  TEST_ASSERT_TRUE(encodeTimeRegisters(1835481599u, regs));
  const uint8_t leap[7] = {0x59, 0x59, 0x23, 0x02, 0x29, 0x02, 0x28};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(leap, regs, 7);
  // Bordes del rango del chip: 2000-01-01 (sabado) y 2099-12-31 (jueves).
  TEST_ASSERT_TRUE(encodeTimeRegisters(ds3231::EPOCH_MIN, regs));
  const uint8_t first[7] = {0x00, 0x00, 0x00, 0x06, 0x01, 0x01, 0x00};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(first, regs, 7);
  TEST_ASSERT_TRUE(encodeTimeRegisters(ds3231::EPOCH_MAX, regs));
  const uint8_t last[7] = {0x59, 0x59, 0x23, 0x04, 0x31, 0x12, 0x99};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(last, regs, 7);
  TEST_ASSERT_FALSE(encodeTimeRegisters(ds3231::EPOCH_MIN - 1u, regs));
  TEST_ASSERT_FALSE(encodeTimeRegisters(ds3231::EPOCH_MAX + 1u, regs));
}

void test_alarm1_registers_are_utc_with_day_of_week_match() {
  // Lunes 20:00 en Buenos Aires = lunes 23:00:00 UTC.
  uint8_t regs[ds3231::ALARM1_LEN];
  encodeAlarm1Registers(1790002800u + 8u * 3600u, regs);
  const uint8_t monday2300[4] = {0x00, 0x00, 0x23, 0x41};
  TEST_ASSERT_EQUAL_HEX8_ARRAY(monday2300, regs, 4);
  // Domingo 23:45 local = lunes 02:45 UTC: el registro lleva el dia UTC (lunes).
  const Ds3231AlarmFields f = alarmFieldsFor(MON_2026_09_21_00UTC + 2u * 3600u + 45u * 60u);
  TEST_ASSERT_EQUAL_UINT8(1, f.dayOfWeek);
  TEST_ASSERT_EQUAL_UINT8(2, f.hour);
  TEST_ASSERT_EQUAL_UINT8(45, f.minute);
  TEST_ASSERT_EQUAL_UINT8(0, f.second);
}

// --- lectura -------------------------------------------------------------------------------

void test_decode_round_trip_over_the_whole_range() {
  for (uint32_t t = ds3231::EPOCH_MIN; t <= ds3231::EPOCH_MAX - 3200000u; t += 3197021u) {
    uint8_t regs[ds3231::TIME_LEN];
    TEST_ASSERT_TRUE(encodeTimeRegisters(t, regs));
    uint32_t back = 0;
    bool dayOk = false;
    TEST_ASSERT_TRUE(decodeTimeRegisters(regs, back, &dayOk));
    TEST_ASSERT_EQUAL_UINT32(t, back);
    TEST_ASSERT_TRUE(dayOk);
  }
}

void test_decode_accepts_12h_mode() {
  // 2026-09-21 23:45:30 en modo 12 h (11 PM) y 00:10:00 (12 AM).
  const uint8_t pm[7] = {0x30, 0x45, 0x40 | 0x20 | 0x11, 0x01, 0x21, 0x09, 0x26};
  uint32_t t = 0;
  TEST_ASSERT_TRUE(decodeTimeRegisters(pm, t));
  TEST_ASSERT_EQUAL_UINT32(MON_2026_09_21_00UTC + 23u * 3600u + 45u * 60u + 30u, t);
  const uint8_t midnight[7] = {0x00, 0x10, 0x40 | 0x12, 0x01, 0x21, 0x09, 0x26};
  TEST_ASSERT_TRUE(decodeTimeRegisters(midnight, t));
  TEST_ASSERT_EQUAL_UINT32(MON_2026_09_21_00UTC + 10u * 60u, t);
}

void test_decode_rejects_impossible_clocks() {
  uint32_t t = 0;
  const uint8_t badMonth[7] = {0x00, 0x00, 0x12, 0x01, 0x01, 0x13, 0x26};
  const uint8_t feb30[7] = {0x00, 0x00, 0x12, 0x01, 0x30, 0x02, 0x26};
  const uint8_t badBcd[7] = {0x1A, 0x00, 0x12, 0x01, 0x01, 0x01, 0x26};
  const uint8_t century[7] = {0x00, 0x00, 0x12, 0x01, 0x01, 0x81, 0x00};
  const uint8_t hour24[7] = {0x00, 0x00, 0x24, 0x01, 0x01, 0x01, 0x26};
  TEST_ASSERT_FALSE(decodeTimeRegisters(badMonth, t));
  TEST_ASSERT_FALSE(decodeTimeRegisters(feb30, t));
  TEST_ASSERT_FALSE(decodeTimeRegisters(badBcd, t));
  TEST_ASSERT_FALSE(decodeTimeRegisters(century, t));
  TEST_ASSERT_FALSE(decodeTimeRegisters(hour24, t));
}

void test_decode_flags_a_day_register_in_another_convention() {
  // Un lunes guardado con domingo = 1 (lunes = 2), como lo deja otro programa: la hora vale,
  // pero la Alarma 1 caeria un dia corrido. El HAL reescribe el reloj cuando ve esto.
  const uint8_t sundayIsOne[7] = {0x00, 0x00, 0x15, 0x02, 0x21, 0x09, 0x26};
  uint32_t t = 0;
  bool dayOk = true;
  TEST_ASSERT_TRUE(decodeTimeRegisters(sundayIsOne, t, &dayOk));
  TEST_ASSERT_EQUAL_UINT32(1790002800u, t);
  TEST_ASSERT_FALSE(dayOk);
  const uint8_t zeroDay[7] = {0x00, 0x00, 0x15, 0x00, 0x21, 0x09, 0x26};
  TEST_ASSERT_TRUE(decodeTimeRegisters(zeroDay, t, &dayOk));
  TEST_ASSERT_FALSE(dayOk);
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_calendar_known_dates_and_round_trip);
  RUN_TEST(test_bcd_round_trip);
  RUN_TEST(test_clock_and_alarm1_write_the_same_day_for_all_seven_days);
  RUN_TEST(test_alarm_days_ahead_match_what_the_chip_counts_by_itself);
  RUN_TEST(test_time_registers_exact_bytes);
  RUN_TEST(test_alarm1_registers_are_utc_with_day_of_week_match);
  RUN_TEST(test_decode_round_trip_over_the_whole_range);
  RUN_TEST(test_decode_accepts_12h_mode);
  RUN_TEST(test_decode_rejects_impossible_clocks);
  RUN_TEST(test_decode_flags_a_day_register_in_another_convention);
  return UNITY_END();
}
