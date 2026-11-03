// Cola de eventos JSONL (spec §8/§9): encolar idempotente, lotes de 20, compactacion con la
// respuesta del servidor, tope con `dropped` y cortes de energia en medio de una escritura.
#include <stdio.h>
#include <string.h>

#include <string>
#include <vector>

#include <unity.h>

#include "../support/memory_line_store.h"
#include "core/crc32.h"
#include "core/event_id.h"
#include "core/event_json.h"
#include "core/event_queue.h"
#include "core/events_response.h"
#include "core/json_arena.h"

using namespace core;

static const char* const CODE = "PB-K7M2X9";

void setUp() {}
void tearDown() {}

// Linea de alarm_started del boot 7 con el seq dado.
static std::string line(uint16_t seq, uint16_t alarm = 3, uint32_t boot = 7) {
  char id[EVENT_ID_MAX];
  formatEventId(CODE, boot, seq, id, sizeof(id));
  char out[EVENT_LINE_SMALL];
  const size_t len = writeAlarmEvent(EventType::AlarmStarted, id, 1790002800u + seq, alarm, out, sizeof(out));
  return std::string(out, len);
}

static EventRef ref(uint16_t seq, uint32_t boot = 7) {
  EventRef r;
  r.boot = boot;
  r.seq = seq;
  return r;
}

static EnqueueResult push(EventQueue& q, const std::string& l) { return q.enqueue(l.data(), l.size()); }

// --- utilidades ---------------------------------------------------------------------------

void test_crc32_check_value() {
  const char* check = "123456789";
  TEST_ASSERT_EQUAL_HEX32(0xCBF43926u, crc32(reinterpret_cast<const uint8_t*>(check), 9));
}

void test_event_lines_match_the_contract() {
  char out[EVENT_LINE_SMALL];
  size_t n = writeAlarmEvent(EventType::AlarmStarted, "PB-K7M2X9-337-1", 1758470400u, 1, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("{\"id\":\"PB-K7M2X9-337-1\",\"type\":\"alarm_started\",\"ts\":1758470400,\"alarm\":1}", out);
  TEST_ASSERT_EQUAL_UINT32(strlen(out), n);
  writeAlarmEvent(EventType::Missed, "PB-K7M2X9-337-2", 1758470580u, 30001, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("{\"id\":\"PB-K7M2X9-337-2\",\"type\":\"missed\",\"ts\":1758470580,\"alarm\":30001}", out);
  writeAlarmEvent(EventType::Confirmed, "PB-K7M2X9-337-3", 1758470700u, 1, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("{\"id\":\"PB-K7M2X9-337-3\",\"type\":\"confirmed\",\"ts\":1758470700,\"alarm\":1}", out);
  writeButtonPressEvent("PB-K7M2X9-337-4", 1758470000u, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("{\"id\":\"PB-K7M2X9-337-4\",\"type\":\"button_press\",\"ts\":1758470000}", out);
  writeBatteryEvent("PB-K7M2X9-337-6", 1758470000u, 3400, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("{\"id\":\"PB-K7M2X9-337-6\",\"type\":\"battery\",\"ts\":1758470000,\"mv\":3400}", out);
  writeBootEvent("PB-K7M2X9-337-7", 1758469990u, "1.0.0", 3, out, sizeof(out));
  TEST_ASSERT_EQUAL_STRING("{\"id\":\"PB-K7M2X9-337-7\",\"type\":\"boot\",\"ts\":1758469990,\"fw\":\"1.0.0\",\"dropped\":3}", out);

  // Lo que el backend rechazaria no se escribe: alarma 0 o > 32767, id raro, version rara.
  TEST_ASSERT_EQUAL_UINT32(0, writeAlarmEvent(EventType::AlarmStarted, "PB-K7M2X9-1-1", 1, 0, out, sizeof(out)));
  TEST_ASSERT_EQUAL_UINT32(0, writeAlarmEvent(EventType::AlarmStarted, "PB-K7M2X9-1-1", 1, 40000, out, sizeof(out)));
  TEST_ASSERT_EQUAL_UINT32(0, writeAlarmEvent(EventType::Battery, "PB-K7M2X9-1-1", 1, 1, out, sizeof(out)));
  TEST_ASSERT_EQUAL_UINT32(0, writeButtonPressEvent("pb-k7m2x9-1-1", 1, out, sizeof(out)));
  TEST_ASSERT_EQUAL_UINT32(0, writeButtonPressEvent("PB-K7M2X9\"-1-1", 1, out, sizeof(out)));
  TEST_ASSERT_EQUAL_UINT32(0, writeBootEvent("PB-K7M2X9-1-1", 1, "1.0 beta", 0, out, sizeof(out)));
  char tiny[20];
  TEST_ASSERT_EQUAL_UINT32(0, writeButtonPressEvent("PB-K7M2X9-1-1", 1, tiny, sizeof(tiny)));
}

void test_line_shape_checks() {
  const std::string ok = line(1);
  char id[EVENT_ID_MAX];
  TEST_ASSERT_TRUE(isWellFormedEventLine(ok.data(), ok.size()));
  TEST_ASSERT_TRUE(lineEventId(ok.data(), ok.size(), id, sizeof(id)));
  TEST_ASSERT_EQUAL_STRING("PB-K7M2X9-7-1", id);
  // Cortada a la mitad, dos pegadas, corchete cruzado, control crudo, sin id al principio.
  TEST_ASSERT_FALSE(isWellFormedEventLine(ok.data(), ok.size() - 5));
  const std::string glued = ok + ok;
  TEST_ASSERT_FALSE(isWellFormedEventLine(glued.data(), glued.size()));
  const char crossed[] = "{\"id\":\"PB-K7M2X9-7-1\",\"a\":[1}]}";
  TEST_ASSERT_FALSE(isWellFormedEventLine(crossed, strlen(crossed)));
  const char control[] = "{\"id\":\"PB-K7M2X9-7-1\",\"n\":\"a\tb\"}";
  TEST_ASSERT_FALSE(isWellFormedEventLine(control, strlen(control)));
  const char noId[] = "{\"type\":\"boot\",\"id\":\"PB-K7M2X9-7-1\"}";
  TEST_ASSERT_FALSE(isWellFormedEventLine(noId, strlen(noId)));
  const char braceInString[] = "{\"id\":\"PB-K7M2X9-7-1\",\"n\":\"}{\\\"\"}";
  TEST_ASSERT_TRUE(isWellFormedEventLine(braceInString, strlen(braceInString)));
}

void test_parse_event_id_is_strict() {
  EventRef r;
  TEST_ASSERT_TRUE(parseEventId("PB-K7M2X9-337-12", 16, CODE, r));
  TEST_ASSERT_EQUAL_UINT32(337, r.boot);
  TEST_ASSERT_EQUAL_UINT16(12, r.seq);
  TEST_ASSERT_TRUE(parseEventId("PB-K7M2X9-0-1", 13, CODE, r));
  TEST_ASSERT_TRUE(parseEventId("PB-K7M2X9-4294967295-65535", 26, CODE, r));
  TEST_ASSERT_FALSE(parseEventId("PB-OTRO22-337-1", 15, CODE, r));    // otro pastillero
  TEST_ASSERT_FALSE(parseEventId("PB-K7M2X9-0337-1", 16, CODE, r));   // cero a la izquierda
  TEST_ASSERT_FALSE(parseEventId("PB-K7M2X9-337-0", 15, CODE, r));    // seq 0 = sin id
  TEST_ASSERT_FALSE(parseEventId("PB-K7M2X9-337-65536", 19, CODE, r));
  TEST_ASSERT_FALSE(parseEventId("PB-K7M2X9-4294967296-1", 22, CODE, r));
  TEST_ASSERT_FALSE(parseEventId("PB-K7M2X9-337-1x", 16, CODE, r));
  TEST_ASSERT_FALSE(parseEventId("PB-K7M2X9-337", 13, CODE, r));
}

// --- encolar ------------------------------------------------------------------------------

void test_enqueue_is_idempotent_by_id_and_keeps_order() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  TEST_ASSERT_EQUAL(EnqueueStatus::Appended, push(queue, line(1)).status);
  TEST_ASSERT_EQUAL(EnqueueStatus::Appended, push(queue, line(2)).status);
  const int appendsBefore = store.appends;
  // El mismo id otra vez (un reset reencola): no escribe nada.
  TEST_ASSERT_EQUAL(EnqueueStatus::AlreadyQueued, push(queue, line(1)).status);
  TEST_ASSERT_EQUAL_INT(appendsBefore, store.appends);
  TEST_ASSERT_EQUAL_STRING((line(1) + "\n" + line(2) + "\n").c_str(), store.content.c_str());
  TEST_ASSERT_TRUE(queue.contains(ref(2)));
  TEST_ASSERT_FALSE(queue.contains(ref(3)));
  // Lo que no es una linea valida de este pastillero no entra.
  TEST_ASSERT_EQUAL(EnqueueStatus::InvalidLine, queue.enqueue("{\"id\":\"x\"}", 10).status);
  const std::string foreign = "{\"id\":\"PB-OTRO22-7-1\",\"type\":\"boot\",\"ts\":1}";
  TEST_ASSERT_EQUAL(EnqueueStatus::InvalidLine, push(queue, foreign).status);
  TEST_ASSERT_EQUAL_UINT16(2, queue.stats().valid);
}

void test_cap_drops_the_oldest_and_reports_dropped() {
  MemoryLineStore store;
  EventQueue queue(store, CODE, 5);
  for (uint16_t seq = 1; seq <= 5; seq += 1) TEST_ASSERT_EQUAL_UINT16(0, push(queue, line(seq)).dropped);
  const EnqueueResult sixth = push(queue, line(6));
  TEST_ASSERT_EQUAL(EnqueueStatus::Appended, sixth.status);
  TEST_ASSERT_EQUAL_UINT16(1, sixth.dropped);
  TEST_ASSERT_EQUAL_UINT16(1, push(queue, line(7)).dropped);
  TEST_ASSERT_EQUAL_UINT16(5, queue.stats().valid);
  TEST_ASSERT_FALSE(queue.contains(ref(1)));
  TEST_ASSERT_FALSE(queue.contains(ref(2)));
  std::string expected;
  for (uint16_t seq = 3; seq <= 7; seq += 1) expected += line(seq) + "\n";
  TEST_ASSERT_EQUAL_STRING(expected.c_str(), store.content.c_str());  // nunca se reordena
}

void test_default_cap_is_200() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  uint16_t dropped = 0;
  for (uint16_t seq = 1; seq <= 205; seq += 1) dropped = static_cast<uint16_t>(dropped + push(queue, line(seq)).dropped);
  TEST_ASSERT_EQUAL_UINT16(200, queue.stats().valid);
  TEST_ASSERT_EQUAL_UINT16(5, dropped);
  TEST_ASSERT_FALSE(queue.contains(ref(5)));
  TEST_ASSERT_TRUE(queue.contains(ref(6)));
}

void test_partial_tail_from_a_cut_append_is_repaired_not_glued() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  push(queue, line(1));
  push(queue, line(2));
  const std::string third = line(3);
  store.content += third.substr(0, 25);  // el corte dejo media linea sin '\n'
  QueueStats stats = queue.stats();
  TEST_ASSERT_TRUE(stats.partialTail);
  TEST_ASSERT_EQUAL_UINT16(2, stats.valid);
  // El resto no cuenta como encolado: el productor lo vuelve a encolar y entra una sola vez.
  TEST_ASSERT_FALSE(queue.contains(ref(3)));
  const EnqueueResult r = push(queue, third);
  TEST_ASSERT_EQUAL(EnqueueStatus::Appended, r.status);
  TEST_ASSERT_EQUAL_UINT16(0, r.dropped);  // no era un evento encolado: no cuenta como perdido
  TEST_ASSERT_EQUAL_STRING((line(1) + "\n" + line(2) + "\n" + third + "\n").c_str(), store.content.c_str());
}

void test_corrupt_lines_are_dropped_and_counted() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  store.content = line(1) + "\n" + "{\"id\":\"PB-K7M2X9-7-2\",\"ty\n" + line(3) + "\n";
  QueueStats stats = queue.stats();
  TEST_ASSERT_EQUAL_UINT16(2, stats.valid);
  TEST_ASSERT_EQUAL_UINT16(1, stats.invalid);
  const EnqueueResult r = push(queue, line(4));
  TEST_ASSERT_EQUAL_UINT16(1, r.dropped);
  TEST_ASSERT_EQUAL_STRING((line(1) + "\n" + line(3) + "\n" + line(4) + "\n").c_str(), store.content.c_str());
}

void test_power_cut_at_every_byte_of_an_append_never_loses_or_duplicates() {
  const std::string first = line(1);
  const std::string second = line(2);
  for (long budget = 0; budget <= static_cast<long>(second.size()) + 1; budget += 1) {
    MemoryLineStore store;
    EventQueue queue(store, CODE);
    push(queue, first);
    Power power;
    power.remaining = budget;
    store.power = &power;
    push(queue, second);  // se corta en algun byte (o no)
    // Reinicio: el productor no sabe si entro y vuelve a encolar el mismo evento.
    store.power = nullptr;
    const EnqueueResult again = push(queue, second);
    TEST_ASSERT_TRUE(again.status == EnqueueStatus::Appended || again.status == EnqueueStatus::AlreadyQueued);
    TEST_ASSERT_EQUAL_STRING((first + "\n" + second + "\n").c_str(), store.content.c_str());
  }
}

// --- lotes y compactacion ---------------------------------------------------------------------

void test_batch_is_the_contract_body_with_up_to_20_events_in_order() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  for (uint16_t seq = 1; seq <= 25; seq += 1) push(queue, line(seq));
  store.content += "{\"id\":\"PB-K7M2";  // basura al final: no se manda
  char body[EVENTS_BODY_MAX];
  const BatchResult batch = queue.buildBatch(body, sizeof(body));
  TEST_ASSERT_EQUAL_UINT8(20, batch.events);
  std::string expected = "{\"events\":[";
  for (uint16_t seq = 1; seq <= 20; seq += 1) expected += (seq > 1 ? "," : "") + line(seq);
  expected += "]}";
  TEST_ASSERT_EQUAL_STRING(expected.c_str(), body);
  TEST_ASSERT_EQUAL_UINT32(expected.size(), batch.length);

  // Buffer chico: entra lo que entra; si ni la primera entra, se avisa.
  char small[200];
  const BatchResult partial = queue.buildBatch(small, sizeof(small));
  TEST_ASSERT_TRUE(partial.events >= 1 && partial.events < 20);
  TEST_ASSERT_EQUAL_UINT32(strlen(small), partial.length);
  char tiny[40];
  const BatchResult none = queue.buildBatch(tiny, sizeof(tiny));
  TEST_ASSERT_EQUAL_UINT8(0, none.events);
  TEST_ASSERT_TRUE(none.headTooLong);
  TEST_ASSERT_EQUAL_STRING("", tiny);

  MemoryLineStore empty;
  EventQueue nothing(empty, CODE);
  TEST_ASSERT_EQUAL_UINT8(0, nothing.buildBatch(body, sizeof(body)).events);
}

void test_compact_removes_acknowledged_and_garbage_only() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  for (uint16_t seq = 1; seq <= 4; seq += 1) push(queue, line(seq));
  AckSet none;
  const int rewrites = store.rewrites;
  CompactResult r = queue.compact(none);
  TEST_ASSERT_TRUE(r.ok);
  TEST_ASSERT_EQUAL_INT(rewrites, store.rewrites);  // nada que sacar: no se toca la flash

  AckSet acked;
  acked.add(ref(1));
  acked.add(ref(3));
  acked.add(ref(9));  // un id que no esta: no molesta
  r = queue.compact(acked);
  TEST_ASSERT_EQUAL_UINT16(2, r.removed);
  TEST_ASSERT_EQUAL_UINT16(0, r.dropped);
  TEST_ASSERT_EQUAL_STRING((line(2) + "\n" + line(4) + "\n").c_str(), store.content.c_str());

  store.content += "{\"id\":\"PB-K7M2X9-7-5\",\"t\n";
  r = queue.compact(none);
  TEST_ASSERT_EQUAL_UINT16(1, r.dropped);
  TEST_ASSERT_EQUAL_UINT16(2, queue.stats().valid);
}

// --- respuesta del servidor ---------------------------------------------------------------------

void test_parse_events_response_like_the_backend_sends_it() {
  static uint8_t buffer[EVENTS_RESPONSE_ARENA];
  JsonArena arena(buffer, sizeof(buffer));
  EventsResponse response;
  const char body[] =
      "{\"ok\":true,\"accepted\":[\"PB-K7M2X9-7-1\",\"PB-K7M2X9-7-2\"],"
      "\"duplicates\":[\"PB-K7M2X9-6-9\"],"
      "\"rejected\":[{\"id\":\"PB-K7M2X9-7-2\",\"reason\":\"invalid_payload\"}],\"v\":13}";
  TEST_ASSERT_EQUAL(ResponseStatus::Ok, parseEventsResponse(body, strlen(body), CODE, arena, response));
  TEST_ASSERT_TRUE(response.ok);
  TEST_ASSERT_TRUE(response.hasVersion);
  TEST_ASSERT_EQUAL_INT32(13, response.version);
  TEST_ASSERT_EQUAL_UINT8(3, response.acked.count);  // el rechazado tambien figura en accepted
  TEST_ASSERT_TRUE(response.acked.contains(ref(1)));
  TEST_ASSERT_TRUE(response.acked.contains(ref(2)));
  TEST_ASSERT_TRUE(response.acked.contains(ref(9, 6)));
  TEST_ASSERT_EQUAL_UINT8(1, response.rejectedCount);
  TEST_ASSERT_TRUE(response.rejected[0].ref == ref(2));
  TEST_ASSERT_EQUAL_STRING("invalid_payload", response.rejected[0].reason);
  TEST_ASSERT_EQUAL_UINT8(0, response.ignoredIds);
  TEST_ASSERT_TRUE(arena.peak() <= EVENTS_RESPONSE_ARENA);
}

void test_parse_events_response_failures_never_compact() {
  static uint8_t buffer[EVENTS_RESPONSE_ARENA];
  JsonArena arena(buffer, sizeof(buffer));
  EventsResponse response;
  const char notOk[] = "{\"ok\":false,\"accepted\":[\"PB-K7M2X9-7-1\"]}";
  TEST_ASSERT_EQUAL(ResponseStatus::NotOk, parseEventsResponse(notOk, strlen(notOk), CODE, arena, response));
  TEST_ASSERT_EQUAL_UINT8(0, response.acked.count);
  const char broken[] = "{\"ok\":true,\"accepted\":[\"PB-K7M2";
  TEST_ASSERT_EQUAL(ResponseStatus::InvalidJson, parseEventsResponse(broken, strlen(broken), CODE, arena, response));
  const char html[] = "<html>502 Bad Gateway</html>";
  TEST_ASSERT_EQUAL(ResponseStatus::InvalidJson, parseEventsResponse(html, strlen(html), CODE, arena, response));
  const char foreign[] = "{\"ok\":true,\"accepted\":[\"PB-OTRO22-1-1\",\"basura\"],\"duplicates\":[],\"rejected\":[],\"v\":1}";
  TEST_ASSERT_EQUAL(ResponseStatus::Ok, parseEventsResponse(foreign, strlen(foreign), CODE, arena, response));
  TEST_ASSERT_EQUAL_UINT8(0, response.acked.count);
  TEST_ASSERT_EQUAL_UINT8(2, response.ignoredIds);

  // Sin memoria suficiente: NoMemory, no un cuelgue ni un parseo a medias.
  static uint8_t tinyBuffer[96];
  JsonArena tiny(tinyBuffer, sizeof(tinyBuffer));
  std::string big = "{\"ok\":true,\"accepted\":[";
  for (int i = 1; i <= 20; i += 1) big += std::string(i > 1 ? "," : "") + "\"PB-K7M2X9-7-" + std::to_string(i) + "\"";
  big += "],\"duplicates\":[],\"rejected\":[],\"v\":2}";
  TEST_ASSERT_EQUAL(ResponseStatus::NoMemory, parseEventsResponse(big.data(), big.size(), CODE, tiny, response));
  // Y con la arena normal, la misma respuesta entra entera.
  TEST_ASSERT_EQUAL(ResponseStatus::Ok, parseEventsResponse(big.data(), big.size(), CODE, arena, response));
  TEST_ASSERT_EQUAL_UINT8(20, response.acked.count);
}

void test_round_trip_send_20_compact_send_the_rest() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  for (uint16_t seq = 1; seq <= 25; seq += 1) push(queue, line(seq));
  static uint8_t buffer[EVENTS_RESPONSE_ARENA];
  JsonArena arena(buffer, sizeof(buffer));
  char body[EVENTS_BODY_MAX];

  // El servidor acepta el primer lote entero.
  BatchResult batch = queue.buildBatch(body, sizeof(body));
  TEST_ASSERT_EQUAL_UINT8(20, batch.events);
  TEST_ASSERT_TRUE(batch.more);  // quedan 5: la cola no termino
  std::string reply = "{\"ok\":true,\"accepted\":[";
  for (uint16_t seq = 1; seq <= 20; seq += 1) reply += std::string(seq > 1 ? "," : "") + "\"PB-K7M2X9-7-" + std::to_string(seq) + "\"";
  reply += "],\"duplicates\":[],\"rejected\":[],\"v\":5}";
  EventsResponse response;
  TEST_ASSERT_EQUAL(ResponseStatus::Ok, parseEventsResponse(reply.data(), reply.size(), CODE, arena, response));
  const CompactResult compacted = queue.compact(response.acked);
  TEST_ASSERT_EQUAL_UINT16(20, compacted.removed);

  batch = queue.buildBatch(body, sizeof(body));
  TEST_ASSERT_EQUAL_UINT8(5, batch.events);
  TEST_ASSERT_FALSE(batch.more);
  std::string rest = "{\"events\":[";
  for (uint16_t seq = 21; seq <= 25; seq += 1) rest += (seq > 21 ? "," : "") + line(seq);
  rest += "]}";
  TEST_ASSERT_EQUAL_STRING(rest.c_str(), body);
}

// Un local_change grande (~3,2 KB) detras de 15 eventos chicos: no entra en el primer lote. El
// lote tiene que decir que quedo algo (`more`): si no, el sync salia antes que el local_change.
static std::string bigLocalChange(uint16_t seq) {
  char id[EVENT_ID_MAX];
  formatEventId(CODE, 7, seq, id, sizeof(id));
  std::string l = std::string("{\"id\":\"") + id + "\",\"type\":\"local_change\",\"ts\":1790003000,\"base_v\":3,\"alarms\":[";
  for (int i = 0; i < 45; i += 1) {
    l += std::string(i > 0 ? "," : "") + "{\"i\":" + std::to_string(30000 + i) +
         ",\"t\":\"08:00\",\"d\":127,\"p\":0,\"n\":\"AAAAAAAAAAAAAAAAAAAAAAAA\",\"a\":1}";
  }
  l += "]}";
  return l;
}

void test_batch_reports_more_when_a_big_line_does_not_fit() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  for (uint16_t seq = 1; seq <= 15; seq += 1) push(queue, line(seq));
  const std::string lc = bigLocalChange(16);
  TEST_ASSERT_TRUE(lc.size() > 3000 && lc.size() <= EVENT_LINE_MAX);
  TEST_ASSERT_EQUAL(EnqueueStatus::Appended, push(queue, lc).status);
  TEST_ASSERT_TRUE(queue.containsType(LOCAL_CHANGE_TYPE));

  char body[EVENTS_BODY_MAX];
  BatchResult batch = queue.buildBatch(body, sizeof(body));
  TEST_ASSERT_EQUAL_UINT8(15, batch.events);  // menos de 20, pero la cola NO termino
  TEST_ASSERT_TRUE(batch.more);
  TEST_ASSERT_FALSE(batch.headTooLong);

  AckSet acked;
  for (uint16_t seq = 1; seq <= 15; seq += 1) acked.add(ref(seq));
  TEST_ASSERT_EQUAL_UINT16(15, queue.compact(acked).removed);
  batch = queue.buildBatch(body, sizeof(body));
  TEST_ASSERT_EQUAL_UINT8(1, batch.events);  // el local_change solo
  TEST_ASSERT_FALSE(batch.more);
  TEST_ASSERT_EQUAL_STRING(("{\"events\":[" + lc + "]}").c_str(), body);
}

void test_contains_type_finds_local_change_among_rejected_ids() {
  MemoryLineStore store;
  EventQueue queue(store, CODE);
  push(queue, line(1));
  TEST_ASSERT_FALSE(queue.containsType(LOCAL_CHANGE_TYPE));
  TEST_ASSERT_TRUE(queue.containsType("alarm_started"));
  TEST_ASSERT_FALSE(queue.containsType("alarm"));  // tipo entero, no un prefijo
  push(queue, bigLocalChange(2));
  push(queue, line(3));
  const EventRef onlyOthers[] = {ref(1), ref(3)};
  const EventRef withLc[] = {ref(3), ref(2)};
  TEST_ASSERT_FALSE(queue.containsType(LOCAL_CHANGE_TYPE, onlyOthers, 2));
  TEST_ASSERT_TRUE(queue.containsType(LOCAL_CHANGE_TYPE, withLc, 2));
  TEST_ASSERT_FALSE(queue.containsType(LOCAL_CHANGE_TYPE, withLc, 0));
  // Una etiqueta que dice "local_change" no es un local_change.
  MemoryLineStore other;
  EventQueue q2(other, CODE);
  const std::string tricky = "{\"id\":\"PB-K7M2X9-7-9\",\"type\":\"boot\",\"ts\":1790003000,\"fw\":\"local_change\"}";
  push(q2, tricky);
  TEST_ASSERT_FALSE(q2.containsType(LOCAL_CHANGE_TYPE));
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_batch_reports_more_when_a_big_line_does_not_fit);
  RUN_TEST(test_contains_type_finds_local_change_among_rejected_ids);
  RUN_TEST(test_crc32_check_value);
  RUN_TEST(test_event_lines_match_the_contract);
  RUN_TEST(test_line_shape_checks);
  RUN_TEST(test_parse_event_id_is_strict);
  RUN_TEST(test_enqueue_is_idempotent_by_id_and_keeps_order);
  RUN_TEST(test_cap_drops_the_oldest_and_reports_dropped);
  RUN_TEST(test_default_cap_is_200);
  RUN_TEST(test_partial_tail_from_a_cut_append_is_repaired_not_glued);
  RUN_TEST(test_corrupt_lines_are_dropped_and_counted);
  RUN_TEST(test_power_cut_at_every_byte_of_an_append_never_loses_or_duplicates);
  RUN_TEST(test_batch_is_the_contract_body_with_up_to_20_events_in_order);
  RUN_TEST(test_compact_removes_acknowledged_and_garbage_only);
  RUN_TEST(test_parse_events_response_like_the_backend_sends_it);
  RUN_TEST(test_parse_events_response_failures_never_compact);
  RUN_TEST(test_round_trip_send_20_compact_send_the_rest);
  return UNITY_END();
}
