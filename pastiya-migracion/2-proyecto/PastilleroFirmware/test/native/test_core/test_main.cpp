// Tests nativos de src/core (CLAUDE.md): sin hardware, sin Arduino.h. Corren con
// `pio test -e native` (o scripts/native-test.sh en docker) y en CI.
#include <string.h>

#include <unity.h>

#include "core/canonical.h"
#include "core/days.h"
#include "core/elapsed.h"
#include "core/event_id.h"
#include "core/schedule.h"
#include "sha256.h"

using namespace core;

// 2026-09-21 15:00:00 UTC = lunes 12:00 en Buenos Aires (UTC-3).
static const uint32_t MON_2026_09_21_15UTC = 1790002800;
static const int32_t TZ_AR = -180;

void setUp() {}
void tearDown() {}

// --- days ------------------------------------------------------------------------

void test_days_bitmask_bit0_is_monday() {
  TEST_ASSERT_EQUAL_UINT8(0x01, dayBit(DAY_MON));
  TEST_ASSERT_EQUAL_UINT8(0x40, dayBit(DAY_SUN));
  TEST_ASSERT_TRUE(hasDay(ALL_DAYS_MASK, DAY_SUN));
  TEST_ASSERT_TRUE(hasDay(0b0001001, 0));   // lunes
  TEST_ASSERT_TRUE(hasDay(0b0001001, 3));   // jueves
  TEST_ASSERT_FALSE(hasDay(0b0001001, 1));
  TEST_ASSERT_FALSE(hasDay(ALL_DAYS_MASK, 7));
  TEST_ASSERT_TRUE(isValidDaysMask(127));
  TEST_ASSERT_FALSE(isValidDaysMask(0));
  TEST_ASSERT_FALSE(isValidDaysMask(128));
}

void test_days_weekday_from_epoch() {
  TEST_ASSERT_EQUAL_UINT8(3, weekdayIndex(0));               // 1970-01-01 jueves
  TEST_ASSERT_EQUAL_UINT8(0, weekdayIndex(MON_2026_09_21_15UTC));
  TEST_ASSERT_EQUAL_UINT8(6, weekdayIndex(MON_2026_09_21_15UTC - 86400));  // domingo
  // Con el offset local: lunes 12:00 local sigue siendo lunes; 23:30 local del domingo
  // en UTC ya es lunes 02:30, pero en local es domingo.
  const int64_t sundayLateLocal = static_cast<int64_t>(MON_2026_09_21_15UTC) - 15 * 3600 - 1800;
  TEST_ASSERT_EQUAL_UINT8(6, weekdayIndex(sundayLateLocal));
  TEST_ASSERT_EQUAL_UINT8(1, ds3231DayOfWeek(DAY_MON));
  TEST_ASSERT_EQUAL_UINT8(7, ds3231DayOfWeek(DAY_SUN));
}

void test_days_since_epoch_floor_for_negatives() {
  TEST_ASSERT_EQUAL_INT32(0, daysSinceEpoch(0));
  TEST_ASSERT_EQUAL_INT32(0, daysSinceEpoch(86399));
  TEST_ASSERT_EQUAL_INT32(1, daysSinceEpoch(86400));
  TEST_ASSERT_EQUAL_INT32(-1, daysSinceEpoch(-1));
  TEST_ASSERT_EQUAL_INT32(-1, daysSinceEpoch(-86400));
  TEST_ASSERT_EQUAL_INT32(-2, daysSinceEpoch(-86401));
}

// --- schedule --------------------------------------------------------------------

static Alarm alarmAt(uint16_t id, uint8_t hour, uint8_t minute, uint8_t days, bool active = true) {
  Alarm a;
  a.id = id;
  a.hour = hour;
  a.minute = minute;
  a.days = days;
  a.active = active;
  return a;
}

void test_schedule_civil_time() {
  const CivilTime c = toCivil(static_cast<int64_t>(MON_2026_09_21_15UTC) + TZ_AR * 60);
  TEST_ASSERT_EQUAL_UINT8(12, c.hour);
  TEST_ASSERT_EQUAL_UINT8(0, c.minute);
  TEST_ASSERT_EQUAL_UINT8(0, c.second);
  TEST_ASSERT_EQUAL_UINT8(0, c.weekday);
}

void test_schedule_next_today_when_still_ahead() {
  const Alarm a = alarmAt(1, 20, 0, ALL_DAYS_MASK);
  NextOccurrence next;
  TEST_ASSERT_TRUE(nextForAlarm(a, MON_2026_09_21_15UTC, TZ_AR, next));
  // Lunes 20:00 local = lunes 23:00 UTC = +8 h desde las 15:00 UTC.
  TEST_ASSERT_EQUAL_UINT32(MON_2026_09_21_15UTC + 8 * 3600, next.atUtc);
  TEST_ASSERT_EQUAL_UINT8(0, next.dayIndex);
  TEST_ASSERT_EQUAL_UINT16(1, next.alarmId);
}

void test_schedule_next_tomorrow_when_already_passed() {
  const Alarm a = alarmAt(2, 8, 0, ALL_DAYS_MASK);
  NextOccurrence next;
  TEST_ASSERT_TRUE(nextForAlarm(a, MON_2026_09_21_15UTC, TZ_AR, next));
  // Martes 08:00 local = martes 11:00 UTC = +20 h.
  TEST_ASSERT_EQUAL_UINT32(MON_2026_09_21_15UTC + 20 * 3600, next.atUtc);
  TEST_ASSERT_EQUAL_UINT8(1, next.dayIndex);
}

void test_schedule_exact_now_is_not_next() {
  // Ahora es lunes 12:00 local: una alarma a las 12:00 de todos los dias es la de manana.
  const Alarm a = alarmAt(3, 12, 0, ALL_DAYS_MASK);
  NextOccurrence next;
  TEST_ASSERT_TRUE(nextForAlarm(a, MON_2026_09_21_15UTC, TZ_AR, next));
  TEST_ASSERT_EQUAL_UINT32(MON_2026_09_21_15UTC + 24 * 3600, next.atUtc);
}

void test_schedule_next_on_another_weekday_and_wraps_week() {
  // Solo domingos a las 09:00 local: desde el lunes, 6 dias despues.
  const Alarm sunday = alarmAt(4, 9, 0, dayBit(DAY_SUN));
  NextOccurrence next;
  TEST_ASSERT_TRUE(nextForAlarm(sunday, MON_2026_09_21_15UTC, TZ_AR, next));
  TEST_ASSERT_EQUAL_UINT8(6, next.dayIndex);
  TEST_ASSERT_EQUAL_UINT32(MON_2026_09_21_15UTC + 6 * 86400 - 3 * 3600, next.atUtc);

  // Solo lunes a las 08:00: ya paso hoy, la proxima es en 7 dias exactos.
  const Alarm monday = alarmAt(5, 8, 0, dayBit(DAY_MON));
  TEST_ASSERT_TRUE(nextForAlarm(monday, MON_2026_09_21_15UTC, TZ_AR, next));
  TEST_ASSERT_EQUAL_UINT32(MON_2026_09_21_15UTC + 7 * 86400 - 4 * 3600, next.atUtc);
}

void test_schedule_local_day_boundary_differs_from_utc_day() {
  // Domingo 23:30 local (lunes 02:30 UTC): una alarma "solo domingos" a las 23:45 es hoy.
  const uint32_t sundayLateUtc = MON_2026_09_21_15UTC - 15 * 3600 + 2 * 3600 + 1800;  // lun 02:30 UTC
  TEST_ASSERT_EQUAL_UINT8(0, weekdayIndex(sundayLateUtc));                              // lunes en UTC
  const Alarm a = alarmAt(6, 23, 45, dayBit(DAY_SUN));
  NextOccurrence next;
  TEST_ASSERT_TRUE(nextForAlarm(a, sundayLateUtc, TZ_AR, next));
  TEST_ASSERT_EQUAL_UINT8(6, next.dayIndex);
  TEST_ASSERT_EQUAL_UINT32(sundayLateUtc + 15 * 60, next.atUtc);
}

void test_schedule_inactive_or_invalid_never_fires() {
  NextOccurrence next;
  TEST_ASSERT_FALSE(nextForAlarm(alarmAt(7, 8, 0, ALL_DAYS_MASK, false), MON_2026_09_21_15UTC, TZ_AR, next));
  TEST_ASSERT_FALSE(nextForAlarm(alarmAt(8, 8, 0, 0), MON_2026_09_21_15UTC, TZ_AR, next));
  TEST_ASSERT_FALSE(nextForAlarm(alarmAt(9, 24, 0, ALL_DAYS_MASK), MON_2026_09_21_15UTC, TZ_AR, next));
  TEST_ASSERT_FALSE(next.found);
}

void test_schedule_picks_nearest_of_set_and_lowest_id_on_tie() {
  Alarm set[4] = {
      alarmAt(10, 8, 0, ALL_DAYS_MASK),     // manana 08:00
      alarmAt(11, 20, 0, ALL_DAYS_MASK),    // hoy 20:00 <- la mas cercana
      alarmAt(12, 13, 0, ALL_DAYS_MASK, false),
      alarmAt(13, 20, 0, dayBit(DAY_MON)),  // tambien hoy 20:00: empate, gana el id menor
  };
  const NextOccurrence next = nextOccurrence(set, 4, MON_2026_09_21_15UTC, TZ_AR);
  TEST_ASSERT_TRUE(next.found);
  TEST_ASSERT_EQUAL_UINT16(11, next.alarmId);
  TEST_ASSERT_EQUAL_UINT32(MON_2026_09_21_15UTC + 8 * 3600, next.atUtc);
  TEST_ASSERT_FALSE(nextOccurrence(set, 0, MON_2026_09_21_15UTC, TZ_AR).found);
}

void test_schedule_next_after_orders_by_time_then_id() {
  // Tres alarmas: dos a las 20:00 (ids 7 y 3) y una a las 20:02 (id 5).
  Alarm set[3] = {alarmAt(7, 20, 0, ALL_DAYS_MASK), alarmAt(3, 20, 0, ALL_DAYS_MASK),
                  alarmAt(5, 20, 2, ALL_DAYS_MASK)};
  set[0].period = 1;
  const uint32_t at2000 = MON_2026_09_21_15UTC + 8 * 3600;  // lunes 20:00 local
  const NextOccurrence first = nextOccurrence(set, 3, MON_2026_09_21_15UTC, TZ_AR);
  TEST_ASSERT_EQUAL_UINT16(3, first.alarmId);
  TEST_ASSERT_EQUAL_UINT32(at2000, first.atUtc);
  // Empate exacto: despues de (20:00, 3) viene (20:00, 7), con su periodo para el LED.
  const NextOccurrence second = nextOccurrenceAfter(set, 3, at2000, 3, TZ_AR);
  TEST_ASSERT_EQUAL_UINT16(7, second.alarmId);
  TEST_ASSERT_EQUAL_UINT32(at2000, second.atUtc);
  TEST_ASSERT_EQUAL_UINT8(1, second.period);
  const NextOccurrence third = nextOccurrenceAfter(set, 3, at2000, 7, TZ_AR);
  TEST_ASSERT_EQUAL_UINT16(5, third.alarmId);
  TEST_ASSERT_EQUAL_UINT32(at2000 + 120, third.atUtc);
  // Despues de la ultima del dia, la primera del dia siguiente.
  const NextOccurrence fourth = nextOccurrenceAfter(set, 3, at2000 + 120, 5, TZ_AR);
  TEST_ASSERT_EQUAL_UINT16(3, fourth.alarmId);
  TEST_ASSERT_EQUAL_UINT32(at2000 + 86400, fourth.atUtc);
}

void test_schedule_chain_starts_the_next_only_if_it_already_fell_due() {
  // Spec §7: una alarma que vence mientras otra suena espera y arranca al confirmar.
  Alarm set[2] = {alarmAt(1, 20, 0, ALL_DAYS_MASK), alarmAt(2, 20, 2, ALL_DAYS_MASK)};
  const uint32_t at2000 = MON_2026_09_21_15UTC + 8 * 3600;
  const NextOccurrence next = nextOccurrenceAfter(set, 2, at2000, 1, TZ_AR);
  TEST_ASSERT_EQUAL_UINT16(2, next.alarmId);
  const uint32_t confirmedLate = at2000 + 5 * 60;   // se confirmo 20:05: la de 20:02 ya vencio
  const uint32_t confirmedEarly = at2000 + 60;      // se confirmo 20:01: todavia no
  TEST_ASSERT_TRUE(next.atUtc <= confirmedLate);
  TEST_ASSERT_FALSE(next.atUtc <= confirmedEarly);
}

void test_schedule_sleep_seconds() {
  NextOccurrence none;
  TEST_ASSERT_EQUAL_UINT32(3600, sleepSeconds(1000, 3600, none, 2, 12600));
  NextOccurrence soon;
  soon.found = true;
  soon.atUtc = 1000 + 600;
  TEST_ASSERT_EQUAL_UINT32(602, sleepSeconds(1000, 3600, soon, 2, 12600));
  TEST_ASSERT_EQUAL_UINT32(12600, sleepSeconds(1000, 99999, none, 2, 12600));  // deepSleepMax
  NextOccurrence past;
  past.found = true;
  past.atUtc = 900;
  TEST_ASSERT_EQUAL_UINT32(3600, sleepSeconds(1000, 3600, past, 2, 12600));   // ya paso: ignorar
  TEST_ASSERT_EQUAL_UINT32(1, sleepSeconds(1000, 0, none, 0, 12600));          // nunca 0
}

// --- event ids ---------------------------------------------------------------------

void test_event_id_format_and_code_validation() {
  char out[EVENT_ID_MAX];
  TEST_ASSERT_TRUE(formatEventId("PB-0001A2", 337, 1, out, sizeof(out)));
  // El ejemplo literal del contrato (spec §7).
  TEST_ASSERT_EQUAL_STRING("PB-0001A2-337-1", out);
  TEST_ASSERT_TRUE(formatEventId("PB-TEST01", 1, 1, out, sizeof(out)));
  TEST_ASSERT_EQUAL_STRING("PB-TEST01-1-1", out);
  TEST_ASSERT_TRUE(formatEventId("PB-K7M2X9", 4294967295u, 65535, out, sizeof(out)));
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-4294967295-65535", out);

  TEST_ASSERT_TRUE(isValidDeviceCode("PB-K7M2X9"));
  TEST_ASSERT_FALSE(isValidDeviceCode("PB-K7M2X"));      // corto
  TEST_ASSERT_FALSE(isValidDeviceCode("pb-K7M2X9"));     // minuscula
  TEST_ASSERT_FALSE(isValidDeviceCode("PB-K7M2XO"));     // O prohibida
  TEST_ASSERT_FALSE(isValidDeviceCode("PB-K7M2X0"));     // 0 prohibido
  TEST_ASSERT_FALSE(isValidDeviceCode("XX-K7M2X9"));
  TEST_ASSERT_FALSE(isValidDeviceCode(nullptr));
  // Forma minima para los ids: los ejemplos del contrato pasan; un codigo roto no.
  TEST_ASSERT_TRUE(hasDeviceCodeShape("PB-0001A2"));
  TEST_ASSERT_FALSE(hasDeviceCodeShape("PB-K7M2"));
  TEST_ASSERT_FALSE(hasDeviceCodeShape("PB-k7m2x9"));
  char tiny[8];
  TEST_ASSERT_FALSE(formatEventId("PB-K7M2X9", 1, 1, tiny, sizeof(tiny)));
  TEST_ASSERT_FALSE(formatEventId("PB-K7M2", 1, 1, out, sizeof(out)));
}

void test_event_id_sequence_starts_at_1_per_boot_and_never_repeats() {
  EventIdSequence seq("PB-K7M2X9", 42);
  char a[EVENT_ID_MAX];
  char b[EVENT_ID_MAX];
  TEST_ASSERT_TRUE(seq.next(a, sizeof(a)));
  TEST_ASSERT_TRUE(seq.next(b, sizeof(b)));
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-42-1", a);
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-42-2", b);
  TEST_ASSERT_EQUAL_UINT16(2, seq.lastSeq());
  // Otro boot: los ids no chocan con los del anterior aunque seq arranque de nuevo en 1.
  EventIdSequence nextBoot("PB-K7M2X9", 43);
  TEST_ASSERT_TRUE(nextBoot.next(a, sizeof(a)));
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-43-1", a);
  // Codigo sin forma: nunca emite.
  EventIdSequence bad("PB-K7M2", 1);
  TEST_ASSERT_FALSE(bad.next(a, sizeof(a)));
  TEST_ASSERT_EQUAL_UINT16(0, bad.lastSeq());
}

void test_event_ref_formats_like_the_string_and_survives_another_boot() {
  EventIdSequence previous("PB-K7M2X9", 41);
  EventRef ref;
  TEST_ASSERT_TRUE(previous.nextRef(ref));
  TEST_ASSERT_EQUAL_UINT32(41, ref.boot);
  TEST_ASSERT_EQUAL_UINT16(1, ref.seq);
  // Despues de un reset, la secuencia nueva formatea el id viejo tal cual (boot 41).
  EventIdSequence current("PB-K7M2X9", 42);
  char id[EVENT_ID_MAX];
  TEST_ASSERT_TRUE(current.format(ref, id, sizeof(id)));
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-41-1", id);
  EventRef back;
  TEST_ASSERT_TRUE(parseEventId(id, strlen(id), "PB-K7M2X9", back));
  TEST_ASSERT_TRUE(back == ref);
  TEST_ASSERT_FALSE(current.format(EventRef(), id, sizeof(id)));  // seq 0 = sin id
  EventIdSequence unprovisioned("PB-K7M2", 1);
  TEST_ASSERT_FALSE(unprovisioned.nextRef(ref));
}

// --- string canonico y vectores HMAC del contrato -----------------------------------------

static const uint8_t SECRET[32] = {0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42,
                                   0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42,
                                   0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42, 0x42};

// Firma de punta a punta como lo hara src/net en F2: sha256(body) -> canonico -> HMAC.
static void signLikeFirmware(const char* method, const char* path, uint32_t timestamp,
                             const char* nonce, const char* body, char bodyHashOut[65],
                             char canonicalOut[CANONICAL_MAX], char signatureOut[65]) {
  uint8_t bodyHash[32];
  testsupport::sha256(reinterpret_cast<const uint8_t*>(body), strlen(body), bodyHash);
  TEST_ASSERT_TRUE(toLowerHex(bodyHash, 32, bodyHashOut, 65));
  TEST_ASSERT_TRUE(buildCanonical(method, path, timestamp, nonce, bodyHashOut, canonicalOut, CANONICAL_MAX));
  uint8_t mac[32];
  testsupport::hmacSha256(SECRET, sizeof(SECRET), reinterpret_cast<const uint8_t*>(canonicalOut),
                          strlen(canonicalOut), mac);
  TEST_ASSERT_TRUE(toLowerHex(mac, 32, signatureOut, 65));
}

void test_hmac_vector_1_sync_with_body() {
  char bodyHash[65], canonical[CANONICAL_MAX], signature[65];
  signLikeFirmware("POST", "/api/v1/devices/sync", 1758470400, "00112233445566778899aabbccddeeff",
                   "{\"v\":12,\"batt_mv\":4100,\"boot\":337,\"fw\":\"1.0.0\",\"reason\":\"timer\"}",
                   bodyHash, canonical, signature);
  TEST_ASSERT_EQUAL_STRING("dc0863ecd572d143eef1642526fe8c4114c9c03f5b2cc4200a28465230d5a8dd", bodyHash);
  TEST_ASSERT_EQUAL_STRING(
      "POST\n/api/v1/devices/sync\n1758470400\n00112233445566778899aabbccddeeff\n"
      "dc0863ecd572d143eef1642526fe8c4114c9c03f5b2cc4200a28465230d5a8dd",
      canonical);
  TEST_ASSERT_EQUAL_STRING("01ca6f5cf80983f0abbcfc1a24cab936e4f6851a64e4aac3658e0cabe7112e04", signature);
}

void test_hmac_vector_2_events_with_one_event() {
  char bodyHash[65], canonical[CANONICAL_MAX], signature[65];
  signLikeFirmware("POST", "/api/v1/devices/events", 1758470401, "ffeeddccbbaa99887766554433221100",
                   "{\"events\":[{\"id\":\"PB-TEST01-1-1\",\"type\":\"button_press\",\"ts\":1758470000}]}",
                   bodyHash, canonical, signature);
  TEST_ASSERT_EQUAL_STRING("3f96f6ee21672f7742d6f98aacee3030e6d4bc74e7838e14aac48c1f6e075f49", bodyHash);
  TEST_ASSERT_EQUAL_STRING("d9ac2a398e81f251662dd8038e9b8187bda00fe3d37598475a7a6d3090a6da76", signature);
}

void test_hmac_vector_3_empty_body() {
  char bodyHash[65], canonical[CANONICAL_MAX], signature[65];
  signLikeFirmware("POST", "/api/v1/devices/sync", 1758470402, "0123456789abcdef0123456789abcdef", "",
                   bodyHash, canonical, signature);
  TEST_ASSERT_EQUAL_STRING("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", bodyHash);
  TEST_ASSERT_EQUAL_STRING("218f503b77bf088045ca8ba87c858f10dd9459ab8701066bfb3a53bfea9c3c24", signature);
}

void test_canonical_rejects_bad_inputs() {
  char out[CANONICAL_MAX];
  const char* sha = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const char* nonce = "0123456789abcdef0123456789abcdef";
  TEST_ASSERT_TRUE(buildCanonical("POST", "/api/v1/devices/sync", 1, nonce, sha, out, sizeof(out)));
  TEST_ASSERT_FALSE(buildCanonical("post", "/api/v1/devices/sync", 1, nonce, sha, out, sizeof(out)));
  TEST_ASSERT_FALSE(buildCanonical("POST", "/api/v1/devices/sync?x=1", 1, nonce, sha, out, sizeof(out)));
  TEST_ASSERT_FALSE(buildCanonical("POST", "api/v1/devices/sync", 1, nonce, sha, out, sizeof(out)));
  TEST_ASSERT_FALSE(buildCanonical("POST", "/api/v1/devices/sync", 1, "0123456789ABCDEF0123456789ABCDEF", sha, out, sizeof(out)));
  TEST_ASSERT_FALSE(buildCanonical("POST", "/api/v1/devices/sync", 1, "0123", sha, out, sizeof(out)));
  TEST_ASSERT_FALSE(buildCanonical("POST", "/api/v1/devices/sync", 1, nonce, "abc", out, sizeof(out)));
  char tiny[16];
  TEST_ASSERT_FALSE(buildCanonical("POST", "/api/v1/devices/sync", 1, nonce, sha, tiny, sizeof(tiny)));
  // Timestamp decimal sin ceros a la izquierda, tal cual va en X-Timestamp.
  TEST_ASSERT_TRUE(buildCanonical("POST", "/x", 7, nonce, sha, out, sizeof(out)));
  TEST_ASSERT_EQUAL_STRING_LEN("POST\n/x\n7\n", out, 10);
}

void test_nonce_from_bytes_is_lower_hex_32() {
  const uint8_t bytes[16] = {0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77,
                             0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff};
  char nonce[33];
  TEST_ASSERT_TRUE(nonceFromBytes(bytes, nonce, sizeof(nonce)));
  TEST_ASSERT_EQUAL_STRING("00112233445566778899aabbccddeeff", nonce);
  TEST_ASSERT_TRUE(isValidNonceHex(nonce));
  char small[32];
  TEST_ASSERT_FALSE(nonceFromBytes(bytes, small, sizeof(small)));
}

// --- elapsed ---------------------------------------------------------------------

void test_elapsed_normal_and_zero() {
  TEST_ASSERT_EQUAL_UINT32(0, elapsedMs(0, 0));
  TEST_ASSERT_EQUAL_UINT32(0, elapsedMs(5000, 5000));
  TEST_ASSERT_EQUAL_UINT32(60000, elapsedMs(70000, 10000));
  TEST_ASSERT_EQUAL_UINT32(1, elapsedMs(1, 0));
}

void test_elapsed_since_after_now_is_zero() {
  // El caso medido en la placa: el campo se anoto 1 ms despues del `now` de la vuelta.
  TEST_ASSERT_EQUAL_UINT32(0, elapsedMs(11000, 11001));
  TEST_ASSERT_EQUAL_UINT32(0, elapsedMs(0, 1));
  TEST_ASSERT_EQUAL_UINT32(0, elapsedMs(100, 100000));
  TEST_ASSERT_FALSE(elapsedMs(11000, 11001) >= 60000u);
}

void test_elapsed_across_millis_wrap_49_days() {
  // millis() da la vuelta a los 2^32 ms (~49,7 dias): la resta sin signo sigue valiendo.
  TEST_ASSERT_EQUAL_UINT32(20, elapsedMs(10, 0xFFFFFFF6u));
  TEST_ASSERT_EQUAL_UINT32(60000, elapsedMs(59999, 0xFFFFFFFFu));
  TEST_ASSERT_EQUAL_UINT32(1, elapsedMs(0, 0xFFFFFFFFu));
  // Y el "since" posterior tambien a traves de la vuelta.
  TEST_ASSERT_EQUAL_UINT32(0, elapsedMs(0xFFFFFFFFu, 5));
  TEST_ASSERT_EQUAL_UINT32(0, elapsedMs(0xFFFFFFF0u, 0xFFFFFFFFu));
}

void test_elapsed_limit_is_2_31_ms() {
  TEST_ASSERT_EQUAL_UINT32(0x7FFFFFFFu, elapsedMs(0x7FFFFFFFu, 0));
  TEST_ASSERT_EQUAL_UINT32(0x7FFFFFFFu, elapsedMs(0x7FFFFFFFu + 100u, 100));
  // Desde 2^31 ms (~24,8 dias) se lee como "since en el futuro": 0.
  TEST_ASSERT_EQUAL_UINT32(0, elapsedMs(0x80000000u, 0));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_elapsed_normal_and_zero);
  RUN_TEST(test_elapsed_since_after_now_is_zero);
  RUN_TEST(test_elapsed_across_millis_wrap_49_days);
  RUN_TEST(test_elapsed_limit_is_2_31_ms);
  RUN_TEST(test_days_bitmask_bit0_is_monday);
  RUN_TEST(test_days_weekday_from_epoch);
  RUN_TEST(test_days_since_epoch_floor_for_negatives);
  RUN_TEST(test_schedule_civil_time);
  RUN_TEST(test_schedule_next_today_when_still_ahead);
  RUN_TEST(test_schedule_next_tomorrow_when_already_passed);
  RUN_TEST(test_schedule_exact_now_is_not_next);
  RUN_TEST(test_schedule_next_on_another_weekday_and_wraps_week);
  RUN_TEST(test_schedule_local_day_boundary_differs_from_utc_day);
  RUN_TEST(test_schedule_inactive_or_invalid_never_fires);
  RUN_TEST(test_schedule_picks_nearest_of_set_and_lowest_id_on_tie);
  RUN_TEST(test_schedule_next_after_orders_by_time_then_id);
  RUN_TEST(test_schedule_chain_starts_the_next_only_if_it_already_fell_due);
  RUN_TEST(test_schedule_sleep_seconds);
  RUN_TEST(test_event_id_format_and_code_validation);
  RUN_TEST(test_event_id_sequence_starts_at_1_per_boot_and_never_repeats);
  RUN_TEST(test_event_ref_formats_like_the_string_and_survives_another_boot);
  RUN_TEST(test_hmac_vector_1_sync_with_body);
  RUN_TEST(test_hmac_vector_2_events_with_one_event);
  RUN_TEST(test_hmac_vector_3_empty_body);
  RUN_TEST(test_canonical_rejects_bad_inputs);
  RUN_TEST(test_nonce_from_bytes_is_lower_hex_32);
  return UNITY_END();
}
