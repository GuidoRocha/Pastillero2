// Maquina de la alarma (spec §7) y memoria RTC (spec §9): patron 60/60 sin tope, missed a
// los 180 s, boton con antirrebote, reanudacion sin duplicar ids y cortes de energia en
// cualquier punto (ADR 0002).
#include <stdio.h>
#include <string.h>

#include <map>
#include <memory>
#include <string>
#include <vector>

#include <unity.h>

#include "../support/fake_clock.h"
#include "../support/memory_line_store.h"
#include "core/alarm_machine.h"
#include "core/event_id.h"
#include "core/event_json.h"
#include "core/event_queue.h"
#include "core/snapshot_codec.h"

using namespace core;

static const char* const CODE = "PB-K7M2X9";
static const uint32_t T0 = 1790002800u;  // lunes 12:00 en Buenos Aires

void setUp() {}
void tearDown() {}

static NextOccurrence occurrence(uint16_t id = 3, uint8_t dayIndex = 0, uint8_t period = 0) {
  NextOccurrence o;
  o.found = true;
  o.atUtc = T0;
  o.alarmId = id;
  o.dayIndex = dayIndex;
  o.period = period;
  return o;
}

static EventRef ref(uint32_t boot, uint16_t seq) {
  EventRef r;
  r.boot = boot;
  r.seq = seq;
  return r;
}

static bool sameId(const std::string& a, const std::string& b) {
  char ia[EVENT_ID_MAX];
  char ib[EVENT_ID_MAX];
  return lineEventId(a.data(), a.size(), ia, sizeof(ia)) &&
         lineEventId(b.data(), b.size(), ib, sizeof(ib)) && strcmp(ia, ib) == 0;
}

static int countType(const std::vector<std::string>& lines, const char* type) {
  const std::string needle = std::string("\"type\":\"") + type + "\"";
  int n = 0;
  for (const std::string& l : lines) n += l.find(needle) != std::string::npos ? 1 : 0;
  return n;
}

// --- puerto que graba -------------------------------------------------------------------------

struct RecordingPort final : AlarmPort {
  std::vector<std::string> log;
  std::vector<std::string> lines;  // la cola (idempotente por id, como la real)
  std::vector<AlarmSnapshot> history;
  int enqueueFailures = 0;         // cuantas veces fallar antes de aceptar
  int enqueueAttempts = 0;
  bool buzzer = false;
  bool leds = false;

  void setBuzzer(bool on) override {
    buzzer = on;
    log.push_back(on ? "buzzer:on" : "buzzer:off");
  }
  void setSlotLeds(bool on, uint8_t day, uint8_t period) override {
    leds = on;
    log.push_back(std::string(on ? "leds:on:" : "leds:off:") + std::to_string(day) + ":" +
                  std::to_string(period));
  }
  void showConfirmed(uint8_t, uint8_t) override {
    leds = false;
    log.push_back("confirmed-blink");
  }
  void clearWakeFlag() override { log.push_back("clear-a1f"); }
  void persist(const AlarmSnapshot& s) override {
    history.push_back(s);
    log.push_back("persist");
  }
  bool enqueue(const char* line, size_t len) override {
    enqueueAttempts += 1;
    if (enqueueFailures > 0) {
      enqueueFailures -= 1;
      log.push_back("enqueue-fail");
      return false;
    }
    const std::string l(line, len);
    for (const std::string& existing : lines) {
      if (sameId(existing, l)) {
        log.push_back("enqueue-dup");
        return true;
      }
    }
    lines.push_back(l);
    log.push_back("enqueue:" + l);
    return true;
  }
  void flush() override { log.push_back("flush"); }

  const AlarmSnapshot& last() const { return history.back(); }
  int count(const char* type) const { return countType(lines, type); }
};

static void assertLog(const std::vector<std::string>& expected, const std::vector<std::string>& actual) {
  char msg[96];
  snprintf(msg, sizeof(msg), "largo del log: esperado %u, hay %u", static_cast<unsigned>(expected.size()),
           static_cast<unsigned>(actual.size()));
  TEST_ASSERT_EQUAL_UINT32_MESSAGE(expected.size(), actual.size(), msg);
  for (size_t i = 0; i < expected.size(); i += 1) {
    snprintf(msg, sizeof(msg), "paso %u del log", static_cast<unsigned>(i));
    TEST_ASSERT_EQUAL_STRING_MESSAGE(expected[i].c_str(), actual[i].c_str(), msg);
  }
}

// Una alarma recien arrancada, con el reloj en T0 y millis() en 1500.
struct Fixture {
  FakeClock clock;
  EventIdSequence ids;
  RecordingPort port;
  AlarmMachine machine;
  static constexpr uint32_t START_MS = 1500;

  explicit Fixture(const char* code = CODE, uint32_t boot = 42)
      : ids(code, boot), machine(clock, ids, port) {
    clock.wallMs = static_cast<uint64_t>(T0) * 1000u;
    clock.bootMs = START_MS;
  }

  // Avanza hasta `elapsedMs` desde t = 0 de la alarma y hace un tick.
  void at(uint32_t elapsedMs, bool pressed = false) {
    const uint32_t target = START_MS + elapsedMs;
    TEST_ASSERT_TRUE(target >= clock.bootMs);
    clock.advance(target - clock.bootMs);
    machine.tick(pressed);
  }
};

// --- antirrebote -------------------------------------------------------------------------------

void test_debouncer_needs_50ms_stable_and_an_edge() {
  Debouncer d;
  d.reset();
  TEST_ASSERT_FALSE(d.update(false, 0, 50));
  TEST_ASSERT_FALSE(d.update(false, 50, 50));   // referencia: suelto
  TEST_ASSERT_FALSE(d.update(true, 100, 50));   // cambio
  TEST_ASSERT_FALSE(d.update(true, 149, 50));   // 49 ms: todavia no
  TEST_ASSERT_TRUE(d.update(true, 150, 50));    // 50 ms estable: flanco
  TEST_ASSERT_FALSE(d.update(true, 400, 50));   // sostenido: una sola vez
  TEST_ASSERT_FALSE(d.update(false, 500, 50));
  TEST_ASSERT_FALSE(d.update(false, 550, 50));  // soltar no confirma nada
  // Rebotes de menos de 50 ms no cuentan.
  TEST_ASSERT_FALSE(d.update(true, 600, 50));
  TEST_ASSERT_FALSE(d.update(false, 630, 50));
  TEST_ASSERT_FALSE(d.update(true, 640, 50));
  TEST_ASSERT_FALSE(d.update(false, 670, 50));
  TEST_ASSERT_FALSE(d.update(false, 800, 50));
  // Apretado desde antes de empezar (o trabado): es la referencia, no una pulsacion.
  d.reset();
  TEST_ASSERT_FALSE(d.update(true, 1000, 50));
  TEST_ASSERT_FALSE(d.update(true, 1050, 50));
  TEST_ASSERT_FALSE(d.update(true, 5000, 50));
  TEST_ASSERT_FALSE(d.update(false, 5100, 50));
  TEST_ASSERT_FALSE(d.update(false, 5150, 50));
  TEST_ASSERT_FALSE(d.update(true, 5200, 50));
  TEST_ASSERT_TRUE(d.update(true, 5250, 50));   // soltar y volver a apretar si confirma
}

// --- silencio (la red solo se usa ahi, ADR 0006) -------------------------------------------------

void test_silence_left_only_in_the_silent_minute() {
  Fixture f;
  f.machine.start(occurrence());
  TEST_ASSERT_EQUAL_UINT32(0, f.machine.silenceLeftMs());  // suena
  f.at(30000);
  TEST_ASSERT_EQUAL_UINT32(0, f.machine.silenceLeftMs());
  f.at(60000);  // empieza el silencio
  TEST_ASSERT_EQUAL(AlarmPhase::Silent, f.machine.phase());
  TEST_ASSERT_EQUAL_UINT32(60000, f.machine.silenceLeftMs());
  f.at(75000);
  TEST_ASSERT_EQUAL_UINT32(45000, f.machine.silenceLeftMs());
  f.at(120000);  // vuelve a sonar
  TEST_ASSERT_EQUAL(AlarmPhase::Ringing, f.machine.phase());
  TEST_ASSERT_EQUAL_UINT32(0, f.machine.silenceLeftMs());
  f.at(185000);  // segundo silencio (y ya salio `missed`)
  TEST_ASSERT_EQUAL_UINT32(55000, f.machine.silenceLeftMs());
  f.machine.confirmNow();
  TEST_ASSERT_EQUAL_UINT32(0, f.machine.silenceLeftMs());
}

// --- t = 0 ---------------------------------------------------------------------------------------

void test_start_saves_the_id_first_then_rings_clears_a1f_queues_and_sends() {
  Fixture f;
  f.machine.start(occurrence(3, 2, 1));
  assertLog({"persist", "buzzer:on", "leds:on:2:1", "clear-a1f",
             "enqueue:{\"id\":\"PB-K7M2X9-42-1\",\"type\":\"alarm_started\",\"ts\":1790002800,\"alarm\":3}",
             "persist", "flush"},
            f.port.log);
  // La primera escritura ya lleva el id: un reset despues de ella lo reusa.
  TEST_ASSERT_TRUE(f.port.history[0].inProgress);
  TEST_ASSERT_TRUE(f.port.history[0].startedId == ref(42, 1));
  TEST_ASSERT_EQUAL_UINT8(0, f.port.history[0].queued);
  TEST_ASSERT_EQUAL_UINT8(queued::STARTED, f.port.last().queued);
  TEST_ASSERT_EQUAL_UINT32(T0, f.port.last().startedAtUtc);
  TEST_ASSERT_EQUAL(AlarmPhase::Ringing, f.machine.phase());
}

// --- patron y missed ------------------------------------------------------------------------------

void test_rings_60_then_silent_60_without_limit() {
  Fixture f;
  f.machine.start(occurrence());
  for (uint32_t cycle = 0; cycle < 10; cycle += 1) {
    const uint32_t base = cycle * 120000u;
    f.at(base + 59999);
    TEST_ASSERT_TRUE(f.port.buzzer);
    f.at(base + 60000);
    TEST_ASSERT_FALSE(f.port.buzzer);
    TEST_ASSERT_EQUAL(AlarmPhase::Silent, f.machine.phase());
    f.at(base + 119999);
    TEST_ASSERT_FALSE(f.port.buzzer);
    f.at(base + 120000);
    TEST_ASSERT_TRUE(f.port.buzzer);
    TEST_ASSERT_EQUAL(AlarmPhase::Ringing, f.machine.phase());
  }
  TEST_ASSERT_TRUE(f.port.leds);  // el LED de la casilla queda prendido toda la alarma
  TEST_ASSERT_TRUE(f.machine.active());
}

void test_missed_at_exactly_180s_only_once_and_the_pattern_goes_on() {
  Fixture f;
  f.machine.start(occurrence());
  f.at(179999);
  TEST_ASSERT_EQUAL_INT(0, f.port.count("missed"));
  f.at(180000);
  TEST_ASSERT_EQUAL_INT(1, f.port.count("missed"));
  TEST_ASSERT_EQUAL_STRING(
      "{\"id\":\"PB-K7M2X9-42-2\",\"type\":\"missed\",\"ts\":1790002980,\"alarm\":3}",
      f.port.lines.back().c_str());
  TEST_ASSERT_TRUE(f.port.last().missedSent);
  TEST_ASSERT_FALSE(f.port.buzzer);  // 180 s cae en el minuto de silencio: sigue el patron
  for (uint32_t t = 180100; t <= 900000; t += 100) f.at(t);
  TEST_ASSERT_EQUAL_INT(1, f.port.count("missed"));
  TEST_ASSERT_TRUE(f.machine.active());
}

// --- boton ---------------------------------------------------------------------------------------

void test_button_confirms_stops_the_buzzer_and_closes_the_alarm() {
  Fixture f;
  f.machine.start(occurrence(3, 4, 1));
  f.at(1000);
  f.at(1100);  // referencia del boton: suelto
  f.at(30000, true);
  TEST_ASSERT_TRUE(f.port.buzzer);
  f.at(30049, true);
  TEST_ASSERT_TRUE(f.port.buzzer);  // 49 ms: todavia no
  f.port.log.clear();
  f.at(30050, true);
  assertLog({"persist", "buzzer:off", "confirmed-blink",
             "enqueue:{\"id\":\"PB-K7M2X9-42-2\",\"type\":\"confirmed\",\"ts\":1790002830,\"alarm\":3}",
             "persist", "persist", "flush"},
            f.port.log);
  TEST_ASSERT_EQUAL(AlarmPhase::Confirmed, f.machine.phase());
  TEST_ASSERT_FALSE(f.port.last().inProgress);
  TEST_ASSERT_TRUE(f.port.last().confirmed);
  TEST_ASSERT_EQUAL_UINT8(queued::STARTED | queued::CONFIRMED, f.port.last().queued);
  // Despues de confirmar no pasa nada mas: ni missed, ni buzzer.
  f.port.log.clear();
  for (uint32_t t = 30100; t <= 400000; t += 100) f.at(t);
  TEST_ASSERT_EQUAL_UINT32(0, f.port.log.size());
  TEST_ASSERT_EQUAL_INT(0, f.port.count("missed"));
}

void test_bounces_shorter_than_50ms_never_confirm() {
  Fixture f;
  f.machine.start(occurrence());
  f.at(1000);
  f.at(1100);
  for (uint32_t t = 30000; t < 32000; t += 40) f.at(t, (t / 40) % 2 == 0);  // 40 ms arriba, 40 abajo
  TEST_ASSERT_TRUE(f.machine.active());
  TEST_ASSERT_EQUAL_INT(0, f.port.count("confirmed"));
}

void test_a_stuck_button_never_silences_the_alarm() {
  Fixture f;
  f.machine.start(occurrence());
  for (uint32_t t = 0; t <= 400000; t += 100) f.at(t, true);
  TEST_ASSERT_TRUE(f.machine.active());
  TEST_ASSERT_EQUAL_INT(0, f.port.count("confirmed"));
  TEST_ASSERT_EQUAL_INT(1, f.port.count("missed"));  // el cuidador se entera igual
}

// --- reanudacion desde la memoria RTC ----------------------------------------------------------------

static AlarmSnapshot ringingSnapshot(uint32_t startedAtUtc) {
  AlarmSnapshot s;
  s.inProgress = true;
  s.localId = 3;
  s.dayIndex = 2;
  s.period = 1;
  s.scheduledAtUtc = T0;
  s.startedAtUtc = startedAtUtc;
  s.startedId = ref(41, 1);
  s.queued = queued::STARTED;
  return s;
}

void test_resume_keeps_the_ids_and_the_timeline_of_the_original_start() {
  FakeClock clock;
  clock.wallMs = (static_cast<uint64_t>(T0) + 130u) * 1000u;  // 130 s despues de t = 0
  clock.bootMs = 300;
  EventIdSequence ids(CODE, 42);
  RecordingPort port;
  AlarmMachine machine(clock, ids, port);
  TEST_ASSERT_TRUE(machine.resume(ringingSnapshot(T0)));
  // 130 s cae en el tercer minuto (sonando). alarm_started ya estaba en la cola: no se reencola.
  assertLog({"buzzer:on", "leds:on:2:1", "clear-a1f"}, port.log);
  TEST_ASSERT_EQUAL(AlarmPhase::Ringing, machine.phase());
  // missed a los 180 s del t = 0 original: 50 s despues de este arranque, con id del boot nuevo.
  clock.advance(49999);
  machine.tick(false);
  TEST_ASSERT_EQUAL_INT(0, port.count("missed"));
  clock.advance(1);
  machine.tick(false);
  TEST_ASSERT_EQUAL_INT(1, port.count("missed"));
  TEST_ASSERT_EQUAL_STRING(
      "{\"id\":\"PB-K7M2X9-42-1\",\"type\":\"missed\",\"ts\":1790002980,\"alarm\":3}",
      port.lines.back().c_str());
  TEST_ASSERT_TRUE(machine.snapshot().startedId == ref(41, 1));
}

void test_resume_in_the_silent_minute_keeps_quiet_but_lights_the_slot() {
  FakeClock clock;
  clock.wallMs = (static_cast<uint64_t>(T0) + 70u) * 1000u;
  EventIdSequence ids(CODE, 42);
  RecordingPort port;
  AlarmMachine machine(clock, ids, port);
  TEST_ASSERT_TRUE(machine.resume(ringingSnapshot(T0)));
  TEST_ASSERT_FALSE(port.buzzer);
  TEST_ASSERT_TRUE(port.leds);
  TEST_ASSERT_EQUAL(AlarmPhase::Silent, machine.phase());
}

void test_resume_after_the_button_never_rings_again_and_finishes() {
  AlarmSnapshot s = ringingSnapshot(T0);
  s.missedSent = true;
  s.missedId = ref(41, 2);
  s.confirmed = true;
  s.confirmedAtUtc = T0 + 200;
  s.confirmedId = ref(41, 3);
  s.queued = queued::STARTED | queued::MISSED;  // el corte fue antes de encolar confirmed
  FakeClock clock;
  clock.wallMs = (static_cast<uint64_t>(T0) + 201u) * 1000u;
  EventIdSequence ids(CODE, 42);
  RecordingPort port;
  AlarmMachine machine(clock, ids, port);
  TEST_ASSERT_TRUE(machine.resume(s));
  assertLog({"buzzer:off", "leds:off:2:1", "clear-a1f",
             "enqueue:{\"id\":\"PB-K7M2X9-41-3\",\"type\":\"confirmed\",\"ts\":1790003000,\"alarm\":3}",
             "persist", "persist", "flush"},
            port.log);
  TEST_ASSERT_FALSE(port.last().inProgress);
  TEST_ASSERT_EQUAL(AlarmPhase::Confirmed, machine.phase());
}

// ADR 0004: CONFIRMAR va a RST. El arranque reanuda la alarma y la confirma enseguida, sin
// pasar por el boton de `tick`: el buzzer no llega a sonar y los eventos salen en orden.
void test_confirm_now_after_resume_from_a_confirmar_reset() {
  FakeClock clock;
  clock.wallMs = (static_cast<uint64_t>(T0) + 200u) * 1000u;  // 200 s: ya paso el missed
  clock.bootMs = 300;
  EventIdSequence ids(CODE, 43);
  RecordingPort port;
  AlarmMachine machine(clock, ids, port);
  TEST_ASSERT_FALSE(machine.confirmNow());  // sin alarma: nada
  TEST_ASSERT_TRUE(machine.resume(ringingSnapshot(T0)));
  TEST_ASSERT_TRUE(machine.confirmNow());
  TEST_ASSERT_FALSE(port.buzzer);
  TEST_ASSERT_EQUAL(AlarmPhase::Confirmed, machine.phase());
  TEST_ASSERT_EQUAL_INT(1, port.count("missed"));
  TEST_ASSERT_EQUAL_INT(1, port.count("confirmed"));
  TEST_ASSERT_TRUE(port.lines.back().find("\"type\":\"confirmed\",\"ts\":1790003000") != std::string::npos);
  TEST_ASSERT_FALSE(port.last().inProgress);
  TEST_ASSERT_FALSE(machine.confirmNow());  // una sola vez
  TEST_ASSERT_EQUAL_INT(1, port.count("confirmed"));
}

// CONFIRMAR a los ~179 s: el arranque tarda y el reloj ya marca 181 s. No es `missed`, y el
// buzzer no llega a prenderse.
void test_confirm_just_before_missed_is_not_missed() {
  FakeClock clock;
  clock.wallMs = (static_cast<uint64_t>(T0) + 181u) * 1000u;
  clock.bootMs = 300;
  EventIdSequence ids(CODE, 43);
  RecordingPort port;
  AlarmMachine machine(clock, ids, port);
  TEST_ASSERT_TRUE(machine.resume(ringingSnapshot(T0), 5000));
  TEST_ASSERT_FALSE(port.buzzer);
  TEST_ASSERT_TRUE(machine.active());
  TEST_ASSERT_TRUE(machine.confirmNow());
  TEST_ASSERT_EQUAL_INT(0, port.count("missed"));
  TEST_ASSERT_EQUAL_INT(1, port.count("confirmed"));
  for (const std::string& l : port.log) TEST_ASSERT_TRUE(l != "buzzer:on");
}

void test_nothing_to_resume() {
  FakeClock clock;
  EventIdSequence ids(CODE, 42);
  RecordingPort port;
  AlarmMachine machine(clock, ids, port);
  TEST_ASSERT_FALSE(machine.resume(AlarmSnapshot()));
  TEST_ASSERT_EQUAL_UINT32(0, port.log.size());
  TEST_ASSERT_EQUAL(AlarmPhase::Idle, machine.phase());
}

// --- sin provisionar, eventos no representables, cola que falla ---------------------------------------

void test_an_unprovisioned_box_still_rings_and_confirms() {
  Fixture f("PB-K7M2", 1);  // sin codigo valido: no hay ids ni eventos, pero la alarma suena
  f.machine.start(occurrence());
  assertLog({"persist", "buzzer:on", "leds:on:0:0", "clear-a1f"}, f.port.log);
  f.at(180000);
  f.at(181000);
  f.at(181100);
  f.at(185000, true);
  f.at(185100, true);
  TEST_ASSERT_EQUAL(AlarmPhase::Confirmed, f.machine.phase());
  TEST_ASSERT_FALSE(f.port.buzzer);
  TEST_ASSERT_EQUAL_UINT32(0, f.port.lines.size());
  TEST_ASSERT_FALSE(f.port.last().inProgress);
}

void test_an_unrepresentable_event_never_wedges_the_alarm() {
  Fixture f;
  f.machine.start(occurrence(0));  // alarma 0: el backend no la acepta, se descarta el evento
  TEST_ASSERT_EQUAL_UINT32(0, f.port.lines.size());
  f.at(1000);
  f.at(1100);
  f.at(5000, true);
  f.at(5100, true);
  TEST_ASSERT_EQUAL(AlarmPhase::Confirmed, f.machine.phase());
  TEST_ASSERT_FALSE(f.port.last().inProgress);
}

void test_a_failing_queue_is_retried_once_per_phase_change_and_in_order() {
  Fixture f;
  f.port.enqueueFailures = 1000;
  f.machine.start(occurrence());
  TEST_ASSERT_EQUAL_UINT8(0, f.port.last().queued);
  for (uint32_t t = 10; t <= 200000; t += 10) f.at(t);  // 20.000 ticks
  // Intentos acotados: al arrancar, en cada cambio de fase y al emitir missed; no por tick.
  TEST_ASSERT_TRUE(f.port.enqueueAttempts <= 6);
  TEST_ASSERT_TRUE(f.port.last().missedSent);
  TEST_ASSERT_EQUAL_UINT32(0, f.port.lines.size());
  // Vuelve la flash: en el proximo cambio de fase entran los dos, en orden.
  f.port.enqueueFailures = 0;
  f.at(240000);
  TEST_ASSERT_EQUAL_UINT32(2, f.port.lines.size());
  TEST_ASSERT_TRUE(f.port.lines[0].find("alarm_started") != std::string::npos);
  TEST_ASSERT_TRUE(f.port.lines[1].find("missed") != std::string::npos);
  TEST_ASSERT_EQUAL_UINT8(queued::STARTED | queued::MISSED, f.port.last().queued);
}

// --- memoria RTC: dos ranuras con CRC ------------------------------------------------------------------

static AlarmSnapshot sample(uint8_t v) {
  AlarmSnapshot s;
  s.inProgress = v % 2 == 1;
  s.missedSent = v % 3 == 0;
  s.confirmed = v % 4 == 0;
  s.queued = static_cast<uint8_t>(v & 0x07);
  s.localId = static_cast<uint16_t>(30000 + v);
  s.dayIndex = static_cast<uint8_t>(v % 7);
  s.period = static_cast<uint8_t>(v % 2);
  s.scheduledAtUtc = T0 + v;
  s.startedAtUtc = T0 + v + 1;
  s.confirmedAtUtc = T0 + v + 200;
  s.startedId = ref(4000000000u + v, static_cast<uint16_t>(v + 1));
  s.missedId = ref(7, static_cast<uint16_t>(v + 2));
  s.confirmedId = ref(8, 65535);
  return s;
}

static void write(uint8_t* area, const AlarmSnapshot& s, SnapshotCursor& cursor) {
  uint8_t slot[SNAPSHOT_SLOT_BYTES];
  const uint8_t index = encodeSnapshotSlot(s, cursor, slot);
  memcpy(area + index * SNAPSHOT_SLOT_BYTES, slot, SNAPSHOT_SLOT_BYTES);
}

void test_snapshot_round_trip_alternating_slots() {
  uint8_t area[SNAPSHOT_AREA_BYTES];
  memset(area, 0, sizeof(area));
  AlarmSnapshot decoded;
  SnapshotCursor read;
  TEST_ASSERT_FALSE(decodeSnapshotArea(area, decoded, read));  // arranque en frio
  memset(area, 0xA5, sizeof(area));
  TEST_ASSERT_FALSE(decodeSnapshotArea(area, decoded, read));  // basura tras un corte

  SnapshotCursor cursor;
  for (uint8_t v = 1; v <= 6; v += 1) {
    write(area, sample(v), cursor);
    TEST_ASSERT_TRUE(decodeSnapshotArea(area, decoded, read));
    TEST_ASSERT_TRUE(decoded == sample(v));
    TEST_ASSERT_EQUAL_UINT32(v, read.generation);
    TEST_ASSERT_EQUAL_UINT8((v - 1) % 2, read.activeSlot);  // 0, 1, 0, 1...
  }
}

void test_a_torn_write_falls_back_to_the_previous_complete_state() {
  uint8_t base[SNAPSHOT_AREA_BYTES];
  memset(base, 0, sizeof(base));
  SnapshotCursor cursor;
  write(base, sample(1), cursor);
  write(base, sample(2), cursor);  // estado actual: sample(2) en la ranura 1
  SnapshotCursor next = cursor;
  uint8_t slot[SNAPSHOT_SLOT_BYTES];
  const uint8_t index = encodeSnapshotSlot(sample(3), next, slot);
  TEST_ASSERT_EQUAL_UINT8(0, index);  // pisa la ranura mas vieja, nunca la vigente
  for (size_t written = 0; written <= SNAPSHOT_SLOT_BYTES; written += 1) {
    uint8_t area[SNAPSHOT_AREA_BYTES];
    memcpy(area, base, sizeof(area));
    memcpy(area + index * SNAPSHOT_SLOT_BYTES, slot, written);  // corte a mitad de escritura
    AlarmSnapshot decoded;
    SnapshotCursor read;
    TEST_ASSERT_TRUE(decodeSnapshotArea(area, decoded, read));
    TEST_ASSERT_TRUE(decoded == (written == SNAPSHOT_SLOT_BYTES ? sample(3) : sample(2)));
  }
}

// --- cortes de energia en cualquier punto -------------------------------------------------------------

// Lo que recibio el servidor: idempotente por id, como el backend.
struct Server {
  std::map<std::string, std::string> byId;
  int duplicates = 0;
  bool mismatch = false;  // mismo id con otro contenido: nunca deberia pasar

  void receive(const std::string& line) {
    char id[EVENT_ID_MAX];
    if (!lineEventId(line.data(), line.size(), id, sizeof(id))) {
      mismatch = true;
      return;
    }
    const auto it = byId.find(id);
    if (it == byId.end()) {
      byId.emplace(id, line);
    } else {
      duplicates += 1;
      if (it->second != line) mismatch = true;
    }
  }
  int count(const char* type) const {
    std::vector<std::string> lines;
    for (const auto& kv : byId) lines.push_back(kv.second);
    return countType(lines, type);
  }
  std::string idOf(const char* type) const {
    const std::string needle = std::string("\"type\":\"") + type + "\"";
    for (const auto& kv : byId) {
      if (kv.second.find(needle) != std::string::npos) return kv.first;
    }
    return "";
  }
};

// `{"events":[a,b,c]}` -> lineas (los eventos de la alarma no tienen llaves dentro de strings).
static std::vector<std::string> splitBatch(const char* body, size_t len) {
  std::vector<std::string> out;
  const std::string s(body, len);
  const size_t open = strlen("{\"events\":[");
  int depth = 0;
  size_t begin = open;
  for (size_t i = open; i + 2 < s.size(); i += 1) {
    if (s[i] == '{') {
      if (depth == 0) begin = i;
      depth += 1;
    } else if (s[i] == '}') {
      depth -= 1;
      if (depth == 0) out.push_back(s.substr(begin, i - begin + 1));
    }
  }
  return out;
}

// El pastillero entero para la maquina: memoria RTC (sobrevive al reset), flash con la cola
// real, bandera A1F del DS3231 (a pila: sobrevive a todo) y el servidor. Cada efecto gasta
// energia; cuando se corta, nada de lo que sigue ocurre.
struct Rig final : AlarmPort {
  Power& power;
  Server& server;
  MemoryLineStore store;
  EventQueue queue;
  uint8_t rtc[SNAPSHOT_AREA_BYTES];
  SnapshotCursor cursor;
  bool a1f = true;
  bool buzzer = false;

  Rig(Power& p, Server& s) : power(p), server(s), queue(store, CODE) {
    store.power = &p;
    memset(rtc, 0, sizeof(rtc));
  }

  void setBuzzer(bool on) override {
    if (power.spend()) buzzer = on;
  }
  void setSlotLeds(bool, uint8_t, uint8_t) override { power.spend(); }
  void showConfirmed(uint8_t, uint8_t) override { power.spend(); }
  void clearWakeFlag() override {
    if (power.spend()) a1f = false;
  }
  void persist(const AlarmSnapshot& snapshot) override {
    uint8_t slot[SNAPSHOT_SLOT_BYTES];
    const uint8_t index = encodeSnapshotSlot(snapshot, cursor, slot);
    for (size_t i = 0; i < SNAPSHOT_SLOT_BYTES; i += 1) {  // byte a byte: el corte la deja a medias
      if (!power.spend()) return;
      rtc[index * SNAPSHOT_SLOT_BYTES + i] = slot[i];
    }
  }
  bool enqueue(const char* line, size_t len) override {
    const EnqueueResult r = queue.enqueue(line, len);
    return r.status == EnqueueStatus::Appended || r.status == EnqueueStatus::AlreadyQueued;
  }
  void flush() override {
    if (!power.spend()) return;  // prender la radio
    char body[EVENTS_BODY_MAX];
    for (int round = 0; round < 20; round += 1) {
      const BatchResult batch = queue.buildBatch(body, sizeof(body));
      if (batch.events == 0) return;
      if (!power.spend()) return;  // el lote llega entero al servidor o no llega
      AckSet acked;
      for (const std::string& l : splitBatch(body, batch.length)) {
        server.receive(l);
        char id[EVENT_ID_MAX];
        EventRef r;
        if (lineEventId(l.data(), l.size(), id, sizeof(id)) && parseEventId(id, strlen(id), CODE, r)) {
          acked.add(r);
        }
      }
      if (!queue.compact(acked).ok) return;
    }
  }
};

struct Run {
  Server server;
  bool lost = false;  // al volver no habia snapshot en curso ni A1F: la alarma local se perdio
  bool ringingAtEnd = false;
  bool buzzerAtEnd = false;
  bool a1fAtEnd = false;
  uint16_t queuedAtEnd = 0;
  long units = 0;
};

// La persona aprieta a los 200 s; si un corte se llevo esa pulsacion, vuelve a apretar cada
// 5 s mientras suene.
static bool pressedAt(uint64_t msSinceT0, bool ringing) {
  if (msSinceT0 >= 200000 && msSinceT0 < 200300) return true;
  return ringing && msSinceT0 >= 205000 && (msSinceT0 - 205000) % 5000 < 300;
}

static Run runWithPowerCut(long budget, bool rtcSurvives) {
  Run run;
  Power power;
  power.remaining = budget;
  FakeClock clock;
  clock.wallMs = static_cast<uint64_t>(T0) * 1000u;
  clock.bootMs = 1200;
  Rig rig(power, run.server);
  uint32_t boot = 41;
  std::unique_ptr<EventIdSequence> ids(new EventIdSequence(CODE, boot));
  std::unique_ptr<AlarmMachine> machine(new AlarmMachine(clock, *ids, rig));
  bool rebooted = false;

  auto reboot = [&]() {
    rebooted = true;
    power.dead = false;
    power.remaining = -1;
    clock.reboot(700);
    rig.buzzer = false;  // el reset apaga los GPIO
    if (!rtcSurvives) memset(rig.rtc, 0xA5, sizeof(rig.rtc));
    boot += 1;
    ids.reset(new EventIdSequence(CODE, boot));
    machine.reset(new AlarmMachine(clock, *ids, rig));
    // Decision de causa (spec §6): memoria RTC con alarma en curso > A1F > nada.
    AlarmSnapshot snapshot;
    const bool decoded = decodeSnapshotArea(rig.rtc, snapshot, rig.cursor);
    if (decoded && snapshot.inProgress) {
      machine->resume(snapshot);
    } else if (rig.a1f) {
      machine->start(occurrence());
    } else {
      run.lost = !(decoded && snapshot.confirmed);
    }
  };
  auto runUntil = [&](uint64_t endMs) {
    while (clock.wallMs < endMs) {
      if (power.dead && !rebooted) reboot();
      clock.advance(100);
      machine->tick(pressedAt(clock.wallMs - static_cast<uint64_t>(T0) * 1000u, machine->active()));
    }
  };

  machine->start(occurrence());
  runUntil((static_cast<uint64_t>(T0) + 260u) * 1000u);
  rig.flush();  // un despertar posterior manda lo que haya quedado en la cola
  if (power.dead && !rebooted) {  // el corte cayo al final: reinicio y otra vuelta
    reboot();
    runUntil(clock.wallMs + 20000u);
    rig.flush();
  }
  run.ringingAtEnd = machine->active();
  run.buzzerAtEnd = rig.buzzer;
  run.a1fAtEnd = rig.a1f;
  run.queuedAtEnd = rig.queue.stats().valid;
  run.units = power.used;
  return run;
}

void test_a_reset_right_after_saving_the_started_id_reuses_it() {
  // Corte justo despues de la primera escritura completa de la memoria RTC: alarm_started
  // todavia no esta en la cola, pero su id del boot 41 si esta guardado y se reusa.
  const Run run = runWithPowerCut(static_cast<long>(SNAPSHOT_SLOT_BYTES), true);
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-41-1", run.server.idOf("alarm_started").c_str());
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-42-1", run.server.idOf("missed").c_str());
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-42-2", run.server.idOf("confirmed").c_str());
}

void test_power_cut_anywhere_with_rtc_memory_kept_never_duplicates_nor_loses() {
  const Run clean = runWithPowerCut(-1, true);
  TEST_ASSERT_EQUAL_INT(1, clean.server.count("alarm_started"));
  TEST_ASSERT_EQUAL_INT(1, clean.server.count("missed"));
  TEST_ASSERT_EQUAL_INT(1, clean.server.count("confirmed"));
  TEST_ASSERT_EQUAL_INT(0, clean.server.duplicates);
  TEST_ASSERT_TRUE(clean.units > 300);  // que haya puntos de corte de sobra para recorrer
  char msg[80];
  for (long cut = 0; cut < clean.units; cut += 1) {
    const Run run = runWithPowerCut(cut, true);
    snprintf(msg, sizeof(msg), "corte en la unidad %ld de %ld", cut, clean.units);
    TEST_ASSERT_FALSE_MESSAGE(run.lost, msg);
    TEST_ASSERT_EQUAL_INT_MESSAGE(1, run.server.count("alarm_started"), msg);
    TEST_ASSERT_EQUAL_INT_MESSAGE(1, run.server.count("missed"), msg);
    TEST_ASSERT_EQUAL_INT_MESSAGE(1, run.server.count("confirmed"), msg);
    TEST_ASSERT_FALSE_MESSAGE(run.server.mismatch, msg);  // mismo id => misma linea
    TEST_ASSERT_EQUAL_UINT16_MESSAGE(0, run.queuedAtEnd, msg);
    TEST_ASSERT_FALSE_MESSAGE(run.ringingAtEnd, msg);
    TEST_ASSERT_FALSE_MESSAGE(run.buzzerAtEnd, msg);
    TEST_ASSERT_FALSE_MESSAGE(run.a1fAtEnd, msg);
  }
}

void test_power_cut_with_rtc_memory_lost_never_duplicates() {
  // Corte total: la memoria RTC se pierde (spec §9). A1F y la flash sobreviven. No hay
  // duplicados nunca; la alarma local se pierde solo si el corte cae despues de limpiar A1F
  // (el servidor igual avisa por `unknown`/`device_unreachable`, ADR 0002).
  const Run clean = runWithPowerCut(-1, false);
  char msg[80];
  int lostRuns = 0;
  for (long cut = 0; cut < clean.units; cut += 1) {
    const Run run = runWithPowerCut(cut, false);
    snprintf(msg, sizeof(msg), "corte en la unidad %ld de %ld", cut, clean.units);
    TEST_ASSERT_FALSE_MESSAGE(run.server.mismatch, msg);
    TEST_ASSERT_TRUE_MESSAGE(run.server.count("alarm_started") <= 1, msg);
    TEST_ASSERT_TRUE_MESSAGE(run.server.count("missed") <= 1, msg);
    TEST_ASSERT_TRUE_MESSAGE(run.server.count("confirmed") <= 1, msg);
    TEST_ASSERT_FALSE_MESSAGE(run.buzzerAtEnd, msg);
    if (run.lost) {
      lostRuns += 1;
      continue;
    }
    TEST_ASSERT_EQUAL_INT_MESSAGE(1, run.server.count("alarm_started"), msg);
    TEST_ASSERT_EQUAL_INT_MESSAGE(1, run.server.count("missed"), msg);
    TEST_ASSERT_EQUAL_INT_MESSAGE(1, run.server.count("confirmed"), msg);
  }
  TEST_ASSERT_TRUE(lostRuns > 0);  // el hueco existe y queda documentado, no escondido
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_debouncer_needs_50ms_stable_and_an_edge);
  RUN_TEST(test_start_saves_the_id_first_then_rings_clears_a1f_queues_and_sends);
  RUN_TEST(test_rings_60_then_silent_60_without_limit);
  RUN_TEST(test_missed_at_exactly_180s_only_once_and_the_pattern_goes_on);
  RUN_TEST(test_button_confirms_stops_the_buzzer_and_closes_the_alarm);
  RUN_TEST(test_bounces_shorter_than_50ms_never_confirm);
  RUN_TEST(test_a_stuck_button_never_silences_the_alarm);
  RUN_TEST(test_resume_keeps_the_ids_and_the_timeline_of_the_original_start);
  RUN_TEST(test_resume_in_the_silent_minute_keeps_quiet_but_lights_the_slot);
  RUN_TEST(test_resume_after_the_button_never_rings_again_and_finishes);
  RUN_TEST(test_confirm_now_after_resume_from_a_confirmar_reset);
  RUN_TEST(test_confirm_just_before_missed_is_not_missed);
  RUN_TEST(test_nothing_to_resume);
  RUN_TEST(test_an_unprovisioned_box_still_rings_and_confirms);
  RUN_TEST(test_an_unrepresentable_event_never_wedges_the_alarm);
  RUN_TEST(test_a_failing_queue_is_retried_once_per_phase_change_and_in_order);
  RUN_TEST(test_silence_left_only_in_the_silent_minute);
  RUN_TEST(test_snapshot_round_trip_alternating_slots);
  RUN_TEST(test_a_torn_write_falls_back_to_the_previous_complete_state);
  RUN_TEST(test_a_reset_right_after_saving_the_started_id_reuses_it);
  RUN_TEST(test_power_cut_anywhere_with_rtc_memory_kept_never_duplicates_nor_loses);
  RUN_TEST(test_power_cut_with_rtc_memory_lost_never_duplicates);
  return UNITY_END();
}
