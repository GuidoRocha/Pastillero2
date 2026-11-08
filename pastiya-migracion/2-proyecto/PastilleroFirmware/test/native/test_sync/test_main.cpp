// Sync con el backend (F2, ADR 0006): firma HMAC por core::signRequest contra los vectores del
// contrato (docs/contract/hmac-test-vectors.md), cuerpo de POST /sync, parseo y validacion de
// su respuesta, URL del servidor, version "sin sincronizar", campos nuevos de la memoria RTC y
// el planificador de conexiones (core/sync_plan).
#include <stdio.h>
#include <string.h>

#include <string>

#include <unity.h>

#include "../support/sha256.h"
#include "core/alarm_set.h"
#include "core/canonical.h"
#include "core/config_menu.h"
#include "core/device_api.h"
#include "core/event_queue.h"
#include "core/event_id.h"
#include "core/json_arena.h"
#include "core/pill_label.h"
#include "core/sync_plan.h"
#include "core/wake_state.h"

using namespace core;

void setUp() {}
void tearDown() {}

namespace {

struct TestHash final : HashProvider {
  void sha256(const uint8_t* data, size_t len, uint8_t out[32]) const override { testsupport::sha256(data, len, out); }
  void hmacSha256(const uint8_t* key, size_t keyLen, const uint8_t* data, size_t len, uint8_t out[32]) const override {
    testsupport::hmacSha256(key, keyLen, data, len, out);
  }
};

const TestHash HASH;
const char SECRET_HEX[] = "4242424242424242424242424242424242424242424242424242424242424242";

uint8_t arenaMem[SYNC_PARSE_ARENA];

std::string sign(const char* path, uint32_t ts, const char* nonce, const char* body) {
  uint8_t secret[SECRET_BYTES];
  TEST_ASSERT_TRUE(parseSecretHex(SECRET_HEX, secret));
  char sig[SIGNATURE_HEX_LEN + 1];
  TEST_ASSERT_TRUE(signRequest(HASH, secret, "POST", path, ts, nonce, reinterpret_cast<const uint8_t*>(body),
                               strlen(body), sig, sizeof(sig)));
  return sig;
}

SyncParse parse(const char* json, AlarmSet& set, SyncResponse& r) {
  JsonArena arena(arenaMem, sizeof(arenaMem));
  return parseSyncResponse(json, strlen(json), arena, set, r);
}

NetGate readyGate() {
  NetGate g;
  g.configured = true;
  g.wifi = true;
  g.clockValid = true;
  return g;
}

}  // namespace

// --- firma: los tres vectores por la misma funcion que usa el chip ----------------------------------

void test_sign_request_matches_contract_vectors() {
  TEST_ASSERT_EQUAL_STRING("01ca6f5cf80983f0abbcfc1a24cab936e4f6851a64e4aac3658e0cabe7112e04",
                           sign(SYNC_PATH, 1758470400, "00112233445566778899aabbccddeeff",
                                "{\"v\":12,\"batt_mv\":4100,\"boot\":337,\"fw\":\"1.0.0\",\"reason\":\"timer\"}")
                               .c_str());
  TEST_ASSERT_EQUAL_STRING(
      "d9ac2a398e81f251662dd8038e9b8187bda00fe3d37598475a7a6d3090a6da76",
      sign(EVENTS_PATH, 1758470401, "ffeeddccbbaa99887766554433221100",
           "{\"events\":[{\"id\":\"PB-TEST01-1-1\",\"type\":\"button_press\",\"ts\":1758470000}]}")
          .c_str());
  TEST_ASSERT_EQUAL_STRING("218f503b77bf088045ca8ba87c858f10dd9459ab8701066bfb3a53bfea9c3c24",
                           sign(SYNC_PATH, 1758470402, "0123456789abcdef0123456789abcdef", "").c_str());
}

void test_sign_request_rejects_bad_inputs() {
  uint8_t secret[SECRET_BYTES];
  TEST_ASSERT_TRUE(parseSecretHex(SECRET_HEX, secret));
  char sig[SIGNATURE_HEX_LEN + 1];
  const uint8_t body[] = {'{', '}'};
  // Nonce en mayuscula, path con query, buffer chico: nada (el servidor daria 401).
  TEST_ASSERT_FALSE(signRequest(HASH, secret, "POST", SYNC_PATH, 1, "00112233445566778899AABBCCDDEEFF", body, 2, sig,
                                sizeof(sig)));
  TEST_ASSERT_FALSE(signRequest(HASH, secret, "POST", "/api/v1/devices/sync?x=1", 1, "00112233445566778899aabbccddeeff",
                                body, 2, sig, sizeof(sig)));
  TEST_ASSERT_FALSE(
      signRequest(HASH, secret, "POST", SYNC_PATH, 1, "00112233445566778899aabbccddeeff", body, 2, sig, 64));
  TEST_ASSERT_FALSE(
      signRequest(HASH, nullptr, "POST", SYNC_PATH, 1, "00112233445566778899aabbccddeeff", body, 2, sig, sizeof(sig)));
}

void test_secret_hex_is_exactly_32_bytes() {
  uint8_t out[SECRET_BYTES];
  TEST_ASSERT_TRUE(parseSecretHex(SECRET_HEX, out));
  for (uint8_t b : out) TEST_ASSERT_EQUAL_HEX8(0x42, b);
  // Mayusculas tambien (se guarda en minuscula).
  TEST_ASSERT_TRUE(parseSecretHex("ABCDEF0123456789abcdef0123456789ABCDEF0123456789abcdef0123456789", out));
  TEST_ASSERT_EQUAL_HEX8(0xAB, out[0]);
  TEST_ASSERT_EQUAL_HEX8(0x89, out[31]);
  uint8_t keep[SECRET_BYTES];
  memset(keep, 0x11, sizeof(keep));
  TEST_ASSERT_FALSE(parseSecretHex("42", keep));
  TEST_ASSERT_FALSE(parseSecretHex(nullptr, keep));
  TEST_ASSERT_FALSE(parseSecretHex("424242424242424242424242424242424242424242424242424242424242424", keep));  // 63
  TEST_ASSERT_FALSE(parseSecretHex("4242424242424242424242424242424242424242424242424242424242424242a", keep));
  TEST_ASSERT_FALSE(parseSecretHex("g242424242424242424242424242424242424242424242424242424242424242", keep));
  TEST_ASSERT_EQUAL_HEX8(0x11, keep[0]);  // una falla no pisa la salida
}

// --- POST /sync -------------------------------------------------------------------------------------

void test_sync_request_is_byte_exact_with_vector_1() {
  char body[SYNC_REQUEST_MAX];
  const size_t n = writeSyncRequest(12, 4100, 337, "1.0.0", SyncReason::Timer, body, sizeof(body));
  TEST_ASSERT_EQUAL_STRING("{\"v\":12,\"batt_mv\":4100,\"boot\":337,\"fw\":\"1.0.0\",\"reason\":\"timer\"}", body);
  TEST_ASSERT_EQUAL_UINT32((uint32_t)(strlen(body)), (uint32_t)n);
  // De punta a punta: el cuerpo que arma el firmware da la firma del vector 1.
  TEST_ASSERT_EQUAL_STRING("01ca6f5cf80983f0abbcfc1a24cab936e4f6851a64e4aac3658e0cabe7112e04",
                           sign(SYNC_PATH, 1758470400, "00112233445566778899aabbccddeeff", body).c_str());
}

void test_sync_request_optional_fields_and_unsynced_version() {
  char body[SYNC_REQUEST_MAX];
  writeSyncRequest(3, 0, 7, "0.0.1", SyncReason::Button, body, sizeof(body));
  TEST_ASSERT_EQUAL_STRING("{\"v\":3,\"boot\":7,\"fw\":\"0.0.1\",\"reason\":\"button\"}", body);  // sin pilas
  writeSyncRequest(3, 3400, 7, "1\"x", SyncReason::Change, body, sizeof(body));
  TEST_ASSERT_EQUAL_STRING("{\"v\":3,\"batt_mv\":3400,\"boot\":7,\"reason\":\"change\"}", body);  // fw raro: fuera
  // Recien provisionado: la `v` local no existe en el servidor y la respuesta trae el set.
  writeSyncRequest(VERSION_UNSYNCED, 4100, 1, "0.0.1", SyncReason::Boot, body, sizeof(body));
  TEST_ASSERT_EQUAL_STRING("{\"v\":2147483647,\"batt_mv\":4100,\"boot\":1,\"fw\":\"0.0.1\",\"reason\":\"boot\"}", body);
  TEST_ASSERT_EQUAL_INT32(0, baseVersion(VERSION_UNSYNCED));
  TEST_ASSERT_EQUAL_INT32(12, baseVersion(12));
  TEST_ASSERT_EQUAL_INT32(12, wireVersion(12));
  TEST_ASSERT_EQUAL_UINT32((uint32_t)(0), (uint32_t)writeSyncRequest(3, 1, 1, "x", SyncReason::Timer, body, 10));
  TEST_ASSERT_EQUAL_STRING("timer", syncReasonName(SyncReason::Timer));
  TEST_ASSERT_EQUAL_STRING("alarm", syncReasonName(SyncReason::Alarm));
}

void test_parse_sync_response_with_set_from_the_spec() {
  AlarmSet set;
  SyncResponse r;
  const SyncParse st = parse(
      "{ \"v\": 13, \"now\": 1758470400, \"next_sync_s\": 3600,"
      "  \"alarms\": [ { \"i\": 1, \"t\": \"08:00\", \"d\": 127, \"p\": 0, \"n\": \"rosa\", \"a\": 1 },"
      "                { \"i\": 2, \"t\": \"20:00\", \"d\": 127, \"p\": 1, \"n\": \"rosa\", \"a\": 1 },"
      "                { \"i\": 3, \"t\": \"12:00\", \"d\": 1, \"p\": 0, \"n\": \"pausada\", \"a\": 0 } ] }",
      set, r);
  TEST_ASSERT_EQUAL(SyncParse::Ok, st);
  TEST_ASSERT_TRUE(r.hasAlarms);
  TEST_ASSERT_EQUAL_INT32(13, r.version);
  TEST_ASSERT_EQUAL_UINT32(1758470400u, r.now);
  TEST_ASSERT_EQUAL_UINT32(3600, r.nextSyncS);
  TEST_ASSERT_EQUAL_INT32(13, set.version);
  TEST_ASSERT_EQUAL_UINT8(2, set.count);  // la inactiva no existe para el firmware (ADR 0016)
  TEST_ASSERT_EQUAL_UINT16(1, set.alarms[0].id);
  TEST_ASSERT_EQUAL_UINT8(8, set.alarms[0].hour);
  TEST_ASSERT_EQUAL_UINT8(0, set.alarms[0].minute);
  TEST_ASSERT_EQUAL_UINT8(127, set.alarms[0].days);
  TEST_ASSERT_EQUAL_UINT8(0, set.alarms[0].period);
  TEST_ASSERT_TRUE(set.alarms[0].active);
  TEST_ASSERT_EQUAL_STRING("rosa", set.alarms[0].label);
  TEST_ASSERT_EQUAL_UINT8(20, set.alarms[1].hour);
  TEST_ASSERT_EQUAL_UINT8(1, set.alarms[1].period);
}

void test_parse_sync_response_without_changes() {
  AlarmSet set;
  SyncResponse r;
  TEST_ASSERT_EQUAL(SyncParse::Ok, parse("{\"v\":12,\"now\":1758470400,\"next_sync_s\":900}", set, r));
  TEST_ASSERT_FALSE(r.hasAlarms);
  TEST_ASSERT_EQUAL_INT32(12, r.version);
  TEST_ASSERT_EQUAL_UINT32(900, r.nextSyncS);
  // next_sync_s acotado; sin el campo, el default.
  TEST_ASSERT_EQUAL(SyncParse::Ok, parse("{\"v\":12,\"now\":1758470400,\"next_sync_s\":0}", set, r));
  TEST_ASSERT_EQUAL_UINT32(NEXT_SYNC_MIN_S, r.nextSyncS);
  TEST_ASSERT_EQUAL(SyncParse::Ok, parse("{\"v\":12,\"now\":1758470400,\"next_sync_s\":9999999}", set, r));
  TEST_ASSERT_EQUAL_UINT32(NEXT_SYNC_MAX_S, r.nextSyncS);
  TEST_ASSERT_EQUAL(SyncParse::Ok, parse("{\"v\":12,\"now\":1758470400}", set, r));
  TEST_ASSERT_EQUAL_UINT32(cfg::DEFAULT_SYNC_S, r.nextSyncS);
  // Un set vacio es valido: el servidor borro todo.
  TEST_ASSERT_EQUAL(SyncParse::Ok, parse("{\"v\":14,\"now\":1758470400,\"alarms\":[]}", set, r));
  TEST_ASSERT_TRUE(r.hasAlarms);
  TEST_ASSERT_EQUAL_UINT8(0, set.count);
  TEST_ASSERT_EQUAL_INT32(14, set.version);
}

void test_parse_sync_response_bad_shape() {
  AlarmSet set;
  SyncResponse r;
  TEST_ASSERT_EQUAL(SyncParse::BadShape, parse("{\"v\":12}", set, r));                       // sin now
  TEST_ASSERT_EQUAL(SyncParse::BadShape, parse("{\"now\":1758470400}", set, r));              // sin v
  TEST_ASSERT_EQUAL(SyncParse::BadShape, parse("{\"v\":-1,\"now\":1758470400}", set, r));     // v negativa
  TEST_ASSERT_EQUAL(SyncParse::BadShape, parse("{\"v\":1,\"now\":1758470400,\"alarms\":{}}", set, r));  // no es lista
  // `now` absurdo (antes de 2024): no se corrige el reloj con eso.
  TEST_ASSERT_EQUAL(SyncParse::BadShape, parse("{\"v\":1,\"now\":0}", set, r));
  TEST_ASSERT_EQUAL(SyncParse::BadShape, parse("{\"v\":1,\"now\":1704067199}", set, r));
  TEST_ASSERT_EQUAL(SyncParse::Ok, parse("{\"v\":1,\"now\":1704067200}", set, r));
  TEST_ASSERT_EQUAL(SyncParse::BadShape, parse("[1,2]", set, r));
  TEST_ASSERT_EQUAL(SyncParse::InvalidJson, parse("{\"v\":1,", set, r));
  TEST_ASSERT_EQUAL(SyncParse::InvalidJson, parse("Unauthorized", set, r));
}

void test_parse_sync_rejects_the_whole_set_if_one_alarm_is_wrong() {
  static const char* const BAD[] = {
      "{\"i\":0,\"t\":\"08:00\",\"d\":127,\"p\":0,\"n\":\"x\",\"a\":1}",       // id 0
      "{\"i\":32768,\"t\":\"08:00\",\"d\":127,\"p\":0,\"n\":\"x\",\"a\":1}",   // id fuera de rango
      "{\"i\":5,\"t\":\"8:00\",\"d\":127,\"p\":0,\"n\":\"x\",\"a\":1}",        // hora sin el cero
      "{\"i\":5,\"t\":\"24:00\",\"d\":127,\"p\":0,\"n\":\"x\",\"a\":1}",
      "{\"i\":5,\"t\":\"08:00\",\"d\":128,\"p\":0,\"n\":\"x\",\"a\":1}",
      "{\"i\":5,\"t\":\"08:00\",\"d\":0,\"p\":0,\"n\":\"x\",\"a\":1}",         // activa sin dias
      "{\"i\":5,\"t\":\"08:00\",\"d\":127,\"p\":2,\"n\":\"x\",\"a\":1}",
      "{\"i\":5,\"t\":\"08:00\",\"d\":127,\"p\":0,\"n\":\"\",\"a\":1}",        // etiqueta vacia
      "{\"i\":5,\"t\":\"08:00\",\"d\":127,\"p\":0,\"a\":1}",                   // sin etiqueta
      "{\"i\":5,\"t\":\"08:00\",\"d\":127,\"p\":0,\"n\":\"x\",\"a\":true}",    // a booleano
      "{\"i\":5,\"t\":\"08:00\",\"d\":127,\"p\":0,\"n\":\"x\",\"a\":1}",       // repetida (con la buena)
      "7",
  };
  for (const char* bad : BAD) {
    const std::string json = std::string("{\"v\":20,\"now\":1758470400,\"next_sync_s\":600,\"alarms\":[") +
                             "{\"i\":5,\"t\":\"07:00\",\"d\":1,\"p\":0,\"n\":\"ok\",\"a\":1}," + bad + "]}";
    AlarmSet set;
    SyncResponse r;
    TEST_ASSERT_EQUAL_MESSAGE(SyncParse::BadSet, parse(json.c_str(), set, r), bad);
    TEST_ASSERT_EQUAL_UINT8(0, set.count);  // no queda nada a medias
    TEST_ASSERT_EQUAL_UINT8_MESSAGE(1, r.badIndex, bad);
    // La hora y el intervalo igual se leyeron (para corregir el reloj).
    TEST_ASSERT_EQUAL_UINT32(1758470400u, r.now);
    TEST_ASSERT_EQUAL_UINT32(600, r.nextSyncS);
  }
  // Mas de MAX_ALARMS activas: tampoco.
  std::string many = "{\"v\":1,\"now\":1758470400,\"alarms\":[";
  for (int i = 1; i <= cfg::MAX_ALARMS + 1; i += 1) {
    char a[96];
    snprintf(a, sizeof(a), "%s{\"i\":%d,\"t\":\"%02d:%02d\",\"d\":127,\"p\":0,\"n\":\"x\",\"a\":1}", i > 1 ? "," : "", i,
             i / 2, (i * 7) % 60);
    many += a;
  }
  many += "]}";
  AlarmSet set;
  SyncResponse r;
  TEST_ASSERT_EQUAL(SyncParse::BadSet, parse(many.c_str(), set, r));
}

void test_parse_sync_with_32_alarms_and_long_labels_fits() {
  std::string json = "{\"v\":99,\"now\":1758470400,\"next_sync_s\":3600,\"alarms\":[";
  for (int i = 1; i <= cfg::MAX_ALARMS; i += 1) {
    char a[128];
    snprintf(a, sizeof(a),
             "%s{\"i\":%d,\"t\":\"%02d:%02d\",\"d\":127,\"p\":%d,\"n\":\"ABCDEFGHIJKL MNOPQR Blanca\",\"a\":1}",
             i > 1 ? "," : "", i, (i * 5) / 7, (i * 13) % 60, i % 2);
    json += a;
  }
  json += "]}";
  TEST_ASSERT_TRUE(json.size() < SYNC_RESPONSE_MAX);  // entra en el buffer de la respuesta
  JsonArena arena(arenaMem, sizeof(arenaMem));
  AlarmSet set;
  SyncResponse r;
  TEST_ASSERT_EQUAL(SyncParse::Ok, parseSyncResponse(json.data(), json.size(), arena, set, r));
  TEST_ASSERT_EQUAL_UINT8(cfg::MAX_ALARMS, set.count);
  TEST_ASSERT_TRUE(arena.peak() < SYNC_PARSE_ARENA);
  // Etiqueta saneada a 24 (como /alarms.json).
  TEST_ASSERT_EQUAL_UINT32((uint32_t)(cfg::LABEL_MAX), (uint32_t)strlen(set.alarms[0].label));
}

void test_server_label_keeps_name_and_color_for_the_screen() {
  AlarmSet set;
  SyncResponse r;
  TEST_ASSERT_EQUAL(SyncParse::Ok,
                    parse("{\"v\":2,\"now\":1758470400,\"alarms\":["
                          "{\"i\":4,\"t\":\"09:15\",\"d\":31,\"p\":0,\"n\":\"ENALAPRIL Blanca\",\"a\":1},"
                          "{\"i\":6,\"t\":\"21:00\",\"d\":96,\"p\":1,\"n\":\"la rosa chiquita\",\"a\":1}]}",
                          set, r));
  char name[cfg::LABEL_MAX + 1];
  uint8_t color = COLOR_COUNT;
  splitLabel(set.alarms[0].label, name, sizeof(name), color);
  TEST_ASSERT_EQUAL_STRING("ENALAPRIL", name);
  TEST_ASSERT_EQUAL_STRING("Blanca", colorName(color));
  splitLabel(set.alarms[1].label, name, sizeof(name), color);  // texto libre del bot: todo nombre
  TEST_ASSERT_EQUAL_STRING("la rosa chiquita", name);
  TEST_ASSERT_EQUAL_UINT8(COLOR_NONE, color);
}

void test_unsynced_version_survives_alarms_file() {
  AlarmSet set;
  set.version = VERSION_UNSYNCED;
  Alarm a;
  a.id = 30000;
  a.hour = 8;
  a.days = 127;
  a.active = true;
  snprintf(a.label, sizeof(a.label), "ENALAPRIL Blanca");
  set.add(a);
  char text[ALARMS_FILE_MAX];
  const size_t n = writeAlarmsFile(set, text, sizeof(text));
  TEST_ASSERT_TRUE(n > 0);
  TEST_ASSERT_EQUAL_INT(0, strncmp(text, "{\"v\":-1,", 8));
  AlarmSet back;
  JsonArena arena(arenaMem, sizeof(arenaMem));
  TEST_ASSERT_EQUAL(AlarmsParse::Ok, parseAlarmsFile(text, n, arena, back));
  TEST_ASSERT_EQUAL_INT32(VERSION_UNSYNCED, back.version);
  TEST_ASSERT_EQUAL_UINT8(1, back.count);
  // El local_change de ese set sale con base_v 0, nunca negativa.
  char line[EVENT_LINE_MAX];
  TEST_ASSERT_TRUE(writeLocalChangeEvent("PB-K7M2X9-3-1", 1758470900, baseVersion(back.version), back, line,
                                         sizeof(line)) > 0);
  TEST_ASSERT_NOT_NULL(strstr(line, "\"base_v\":0,"));
}

// --- URL del servidor ----------------------------------------------------------------------------------

void test_server_url_parse_and_format() {
  ServerUrl u;
  char text[96];
  TEST_ASSERT_TRUE(parseServerUrl("http://192.168.0.10:3000", u));
  TEST_ASSERT_EQUAL_STRING("192.168.0.10", u.host);
  TEST_ASSERT_EQUAL_UINT16(3000, u.port);
  formatServerUrl(u, text, sizeof(text));
  TEST_ASSERT_EQUAL_STRING("http://192.168.0.10:3000", text);
  TEST_ASSERT_TRUE(parseServerUrl("HTTP://pastiya.local/", u));
  TEST_ASSERT_EQUAL_STRING("pastiya.local", u.host);
  TEST_ASSERT_EQUAL_UINT16(80, u.port);
  formatServerUrl(u, text, sizeof(text));
  TEST_ASSERT_EQUAL_STRING("http://pastiya.local", text);
  static const char* const BAD[] = {
      "https://pastiya.example:443",  // sin TLS en el prototipo
      "http://host:3000/api",         // con path: el PATH firmado no cerraria
      "http://host:3000/?x=1",
      "http://:3000",
      "http://host:0",
      "http://host:70000",
      "http://host:",
      "http://ho st",
      "http://",
      "host:3000",
      "",
  };
  for (const char* bad : BAD) {
    TEST_ASSERT_FALSE_MESSAGE(parseServerUrl(bad, u), bad);
    TEST_ASSERT_FALSE(u.valid());
  }
  TEST_ASSERT_FALSE(parseServerUrl(nullptr, u));
}

// --- memoria RTC ---------------------------------------------------------------------------------------

void test_wake_state_keeps_net_fields() {
  WakeState s;
  s.mode = DeviceMode::Idle;
  s.clockValid = true;
  s.epochMs = 1790002800000ull;
  s.netFlags = 0xB5;
  s.netDueInMs = 123456;
  const uint8_t bssid[6] = {0x10, 0x20, 0x30, 0x40, 0x50, 0x60};
  memcpy(s.apBssid, bssid, 6);
  s.apChannel = 11;
  s.apSsidHash = 0x5A;
  uint8_t bytes[WAKE_STATE_BYTES];
  encodeWakeState(s, bytes);
  WakeState back;
  TEST_ASSERT_TRUE(decodeWakeState(bytes, back));
  TEST_ASSERT_EQUAL_HEX8(0xB5, back.netFlags);
  TEST_ASSERT_EQUAL_UINT32(123456, back.netDueInMs);
  TEST_ASSERT_EQUAL_HEX8_ARRAY(bssid, back.apBssid, 6);
  TEST_ASSERT_EQUAL_UINT8(11, back.apChannel);
  TEST_ASSERT_EQUAL_HEX8(0x5A, back.apSsidHash);
  bytes[62] ^= 0x01;  // el BSSID tambien entra en el CRC
  TEST_ASSERT_FALSE(decodeWakeState(bytes, back));
  TEST_ASSERT_EQUAL(0u, WAKE_STATE_BYTES % 4u);
}

// ADR 0009: la radio prendida al guardar viaja en el byte de flags (bit 0x80, el ultimo libre) y un
// registro de la misma version sin el bit se sigue leyendo (false): no cambia WAKE_VERSION.
void test_wake_state_keeps_radio_was_on_flag() {
  WakeState s;
  s.mode = DeviceMode::Idle;
  s.clockValid = true;
  s.radioWasOn = true;
  uint8_t bytes[WAKE_STATE_BYTES];
  encodeWakeState(s, bytes);
  TEST_ASSERT_EQUAL_HEX8(0x80, bytes[6] & 0x80);
  WakeState back;
  TEST_ASSERT_TRUE(decodeWakeState(bytes, back));
  TEST_ASSERT_TRUE(back.radioWasOn);
  TEST_ASSERT_TRUE(back.clockValid);  // los otros bits no se mezclan
  TEST_ASSERT_FALSE(back.portalRunning);
  s.radioWasOn = false;
  encodeWakeState(s, bytes);
  TEST_ASSERT_EQUAL_HEX8(0x00, bytes[6] & 0x80);
  TEST_ASSERT_TRUE(decodeWakeState(bytes, back));
  TEST_ASSERT_FALSE(back.radioWasOn);
}

// ADR 0009: CONFIRMAR deja `confirmed` en la cola y un sync "button" pendiente; la conexion arranca
// y el chip se reinicia con la radio prendida (brownout con pilas al limite, watchdog). Al arrancar,
// restoreState recupera el planificador de la memoria RTC y, como el registro traia radioWasOn y el
// reset no fue externo, lo cierra como una falla de red con un plan vacio: entra la espera de 1, 5,
// 15 y 60 min sin perder el sync pendiente ni su motivo. Sin eso, reconectaria en el primer loop.
void test_reboot_with_the_radio_on_waits_before_reconnecting_and_keeps_the_pending_sync() {
  SyncScheduler s;
  NetGate g = readyGate();
  g.queueHasEvents = true;
  s.requestEvents();
  s.requestSync(SyncReason::Button);
  SessionPlan p = s.plan(1000, g);
  TEST_ASSERT_TRUE(p.start && p.events && p.sync);
  // startSession guarda la memoria RTC con la radio prendida; onSessionDone nunca corre.
  const SyncPersist saved = s.save(1000);
  SyncScheduler r;  // la RAM se perdio en el reinicio
  r.restore(saved, 5000);
  TEST_ASSERT_TRUE(r.plan(5000, g).start);  // asi quedaba antes: la radio otra vez, ya
  r.onSessionDone(5000, SessionPlan{}, SessionOutcome::NetError, false, false);
  TEST_ASSERT_TRUE(r.waiting());
  TEST_ASSERT_TRUE(r.syncPending());
  TEST_ASSERT_EQUAL(SyncReason::Button, r.pendingReason());
  TEST_ASSERT_EQUAL_UINT32(60000u, r.dueInMs(5000));
  TEST_ASSERT_FALSE(r.plan(5000, g).start);
  TEST_ASSERT_FALSE(r.plan(5000 + 59999, g).start);
  TEST_ASSERT_EQUAL_UINT32(1, r.msUntilAttempt(5000 + 59999, g));  // el sueno despierta para esto
  p = r.plan(5000 + 60000, g);
  TEST_ASSERT_TRUE(p.start && p.events && p.sync);
  TEST_ASSERT_EQUAL(SyncReason::Button, p.reason);
  // Si vuelve a pasar, el escalon siguiente (5 min); si sale bien, todo vuelve a cero.
  r.onSessionDone(65000, SessionPlan{}, SessionOutcome::NetError, false, false);
  TEST_ASSERT_EQUAL_UINT32(300000u, r.dueInMs(65000));
  r.onSessionDone(365000, p, SessionOutcome::Ok, true, true);
  TEST_ASSERT_FALSE(r.waiting());
  TEST_ASSERT_FALSE(r.syncPending());
  TEST_ASSERT_EQUAL_UINT8(0, r.backoffStep());
  // Sin nada pendiente (la radio era del NTP): tambien espera, y no inventa un sync periodico distinto
  // del que el arranque pide de todas formas.
  SyncScheduler n;
  n.onSessionDone(0, SessionPlan{}, SessionOutcome::NetError, false, false);
  TEST_ASSERT_TRUE(n.waiting());
  TEST_ASSERT_FALSE(n.syncPending());
  TEST_ASSERT_FALSE(n.plan(0, g).start);
  TEST_ASSERT_TRUE(n.plan(60000, g).start);
}

// --- planificador -----------------------------------------------------------------------------------

void test_plan_needs_config_wifi_clock_and_a_free_radio() {
  SyncScheduler s;
  s.requestSync(SyncReason::Button);
  s.requestEvents();
  NetGate g = readyGate();
  g.queueHasEvents = true;
  TEST_ASSERT_TRUE(s.plan(0, g).start);
  NetGate off = g;
  off.configured = false;
  TEST_ASSERT_FALSE(s.plan(0, off).start);
  TEST_ASSERT_EQUAL_UINT32(NO_TARGET, s.msUntilAttempt(0, off));  // sin provisioning: duerme tranquilo
  off = g;
  off.wifi = false;
  TEST_ASSERT_FALSE(s.plan(0, off).start);
  off = g;
  off.clockValid = false;
  TEST_ASSERT_FALSE(s.plan(0, off).start);
  off = g;
  off.radioBusy = true;
  TEST_ASSERT_FALSE(s.plan(0, off).start);
  off = g;
  off.activity = NetActivity::Busy;  // rafaga, "Tomada" o menu
  TEST_ASSERT_FALSE(s.plan(0, off).start);
}

void test_plan_events_as_they_occur_then_sync_when_asked() {
  SyncScheduler s;
  NetGate g = readyGate();
  TEST_ASSERT_FALSE(s.plan(0, g).start);  // nada pendiente
  s.requestEvents();
  TEST_ASSERT_FALSE(s.plan(0, g).start);  // pedido sin nada en la cola: no conecta
  g.queueHasEvents = true;
  SessionPlan p = s.plan(0, g);
  TEST_ASSERT_TRUE(p.start && p.events);
  TEST_ASSERT_FALSE(p.sync);
  TEST_ASSERT_EQUAL_UINT32(cfg::AWAKE_BUDGET_MS, p.budgetMs);
  s.onSessionDone(1000, p, SessionOutcome::Ok, true, false);
  TEST_ASSERT_FALSE(s.plan(2000, g).start);  // lo que quedo en la cola espera al proximo motivo
  s.requestSync(SyncReason::Button);
  p = s.plan(2000, g);
  TEST_ASSERT_TRUE(p.start && p.events && p.sync);
  TEST_ASSERT_EQUAL(SyncReason::Button, p.reason);
  s.onSessionDone(3000, p, SessionOutcome::Ok, true, true);
  TEST_ASSERT_FALSE(s.syncPending());
  TEST_ASSERT_EQUAL_UINT32(3600000u, s.dueInMs(3000));
}

void test_plan_periodic_sync_follows_next_sync_s() {
  SyncScheduler s;
  NetGate g = readyGate();
  s.requestSync(SyncReason::Boot);
  SessionPlan p = s.plan(0, g);
  TEST_ASSERT_TRUE(p.sync);
  TEST_ASSERT_EQUAL(SyncReason::Boot, p.reason);
  s.setNextSyncS(900);
  s.onSessionDone(0, p, SessionOutcome::Ok, false, true);
  TEST_ASSERT_FALSE(s.plan(899999, g).start);
  TEST_ASSERT_EQUAL_UINT32(1, s.msUntilAttempt(899999, g));  // el sueno despierta para esto
  p = s.plan(900000, g);
  TEST_ASSERT_TRUE(p.start && p.sync);
  TEST_ASSERT_EQUAL(SyncReason::Timer, p.reason);
  TEST_ASSERT_FALSE(p.events);  // cola vacia
  s.setNextSyncS(5);
  TEST_ASSERT_EQUAL_UINT32(NEXT_SYNC_MIN_S, s.nextSyncS());
}

void test_plan_while_ringing_only_events_in_the_silence() {
  SyncScheduler s;
  s.requestEvents();
  s.requestSync(SyncReason::Button);
  NetGate g = readyGate();
  g.queueHasEvents = true;
  g.activity = NetActivity::RingingSilent;
  g.silenceLeftMs = 50000;
  SessionPlan p = s.plan(0, g);
  TEST_ASSERT_TRUE(p.start && p.events);
  TEST_ASSERT_FALSE(p.sync);  // el sync (y aplicar un set) al terminar de sonar
  TEST_ASSERT_TRUE(p.budgetMs <= 50000 - SILENCE_MARGIN_MS);
  g.silenceLeftMs = 9000;
  p = s.plan(0, g);
  TEST_ASSERT_TRUE(p.start);
  TEST_ASSERT_EQUAL_UINT32(9000 - SILENCE_MARGIN_MS, p.budgetMs);  // termina antes de la rafaga
  g.silenceLeftMs = SILENCE_MIN_MS - 1;
  TEST_ASSERT_FALSE(s.plan(0, g).start);
  g.silenceLeftMs = 50000;
  g.queueHasEvents = false;
  TEST_ASSERT_FALSE(s.plan(0, g).start);  // sonando, sin eventos: nada (el sync espera)
  // Mandados los eventos en el silencio, el sync queda para despues de confirmar.
  g.queueHasEvents = true;
  p = s.plan(0, g);
  s.onSessionDone(5000, p, SessionOutcome::Ok, true, false);
  TEST_ASSERT_TRUE(s.syncPending());
  NetGate idle = readyGate();
  p = s.plan(6000, idle);
  TEST_ASSERT_TRUE(p.start && p.sync);
  TEST_ASSERT_EQUAL(SyncReason::Button, p.reason);
}

void test_plan_waits_if_a_dose_is_about_to_ring() {
  SyncScheduler s;
  s.requestSync(SyncReason::Timer);
  NetGate g = readyGate();
  g.doseInMs = DOSE_GUARD_MS - 1;
  TEST_ASSERT_FALSE(s.plan(0, g).start);
  TEST_ASSERT_EQUAL_UINT32(NO_TARGET, s.msUntilAttempt(0, g));  // despierta la toma, no la red
  g.doseInMs = DOSE_GUARD_MS;
  TEST_ASSERT_TRUE(s.plan(0, g).start);
}

void test_backoff_1_5_15_60_minutes_without_loops() {
  SyncScheduler s;
  NetGate g = readyGate();
  g.queueHasEvents = true;
  s.requestEvents();
  uint64_t now = 0;
  const uint32_t expected[] = {60000u, 300000u, 900000u, 3600000u, 3600000u};
  for (uint32_t wait : expected) {
    const SessionPlan p = s.plan(now, g);
    TEST_ASSERT_TRUE(p.start);
    TEST_ASSERT_TRUE(p.events);
    s.onSessionDone(now, p, SessionOutcome::NetError, false, false);
    TEST_ASSERT_TRUE(s.waiting());
    TEST_ASSERT_EQUAL_UINT32(wait, s.dueInMs(now));
    s.requestEvents();                               // un evento nuevo no salta la espera
    s.requestSync(SyncReason::Change);
    TEST_ASSERT_FALSE(s.plan(now + wait - 1, g).start);
    TEST_ASSERT_EQUAL_UINT32(1, s.msUntilAttempt(now + wait - 1, g));
    now += wait;
  }
  // Al reintento va todo lo pendiente; si sale bien, el backoff vuelve a cero.
  SessionPlan p = s.plan(now, g);
  TEST_ASSERT_TRUE(p.start && p.events && p.sync);
  s.onSessionDone(now, p, SessionOutcome::Ok, true, true);
  TEST_ASSERT_EQUAL_UINT8(0, s.backoffStep());
  TEST_ASSERT_FALSE(s.waiting());
  // 429 y errores del servidor tambien esperan.
  s.requestSync(SyncReason::Timer);
  p = s.plan(now, g);
  s.onSessionDone(now, p, SessionOutcome::RateLimited, false, false);
  TEST_ASSERT_EQUAL_UINT32(60000u, s.dueInMs(now));
}

void test_the_button_skips_the_retry_wait() {
  SyncScheduler s;
  NetGate g = readyGate();
  s.requestSync(SyncReason::Timer);
  SessionPlan p = s.plan(0, g);
  s.onSessionDone(0, p, SessionOutcome::NetError, false, false);
  s.onSessionDone(0, p, SessionOutcome::NetError, false, false);
  TEST_ASSERT_FALSE(s.plan(1000, g).start);
  s.requestSync(SyncReason::Button);  // alguien esta vinculando desde el bot
  p = s.plan(1000, g);
  TEST_ASSERT_TRUE(p.start && p.sync);
  TEST_ASSERT_EQUAL(SyncReason::Button, p.reason);
}

void test_unauthorized_waits_for_ntp_or_the_next_sync() {
  SyncScheduler s;
  NetGate g = readyGate();
  g.queueHasEvents = true;
  s.requestEvents();
  s.requestSync(SyncReason::Timer);
  SessionPlan p = s.plan(0, g);
  s.onSessionDone(0, p, SessionOutcome::Unauthorized, false, false);
  TEST_ASSERT_TRUE(s.authBlocked());
  s.requestEvents();
  s.requestSync(SyncReason::Button);  // ni el boton: fallaria igual
  TEST_ASSERT_FALSE(s.plan(1000, g).start);
  TEST_ASSERT_FALSE(s.plan(3599999, g).start);
  TEST_ASSERT_TRUE(s.plan(3600000, g).start);  // proximo sync periodico: un intento
  // O antes, con un NTP bueno.
  SyncScheduler t;
  t.requestSync(SyncReason::Timer);
  p = t.plan(0, g);
  t.onSessionDone(0, p, SessionOutcome::Unauthorized, false, false);
  TEST_ASSERT_FALSE(t.plan(5000, g).start);
  t.onClockFixed(5000);
  TEST_ASSERT_FALSE(t.authBlocked());
  p = t.plan(5000, g);
  TEST_ASSERT_TRUE(p.start && p.sync);
  // Y la consola `sync` lo levanta tambien.
  SyncScheduler c;
  c.requestSync(SyncReason::Timer);
  p = c.plan(0, g);
  c.onSessionDone(0, p, SessionOutcome::Unauthorized, false, false);
  c.forceNow(10);
  TEST_ASSERT_TRUE(c.plan(10, g).start);
}

void test_aborted_session_keeps_everything_pending() {
  SyncScheduler s;
  NetGate g = readyGate();
  g.queueHasEvents = true;
  s.requestEvents();
  s.requestSync(SyncReason::Change);
  const SessionPlan p = s.plan(0, g);
  s.onSessionDone(100, p, SessionOutcome::Aborted, false, false);
  TEST_ASSERT_FALSE(s.waiting());
  TEST_ASSERT_EQUAL_UINT8(0, s.backoffStep());
  TEST_ASSERT_TRUE(s.syncPending() && s.eventsPending());
  TEST_ASSERT_TRUE(s.plan(200, g).start);
}

void test_reason_keeps_the_most_specific() {
  SyncScheduler s;
  s.requestSync(SyncReason::Timer);
  s.requestSync(SyncReason::Change);
  TEST_ASSERT_EQUAL(SyncReason::Change, s.pendingReason());
  s.requestSync(SyncReason::Button);
  s.requestSync(SyncReason::Alarm);
  TEST_ASSERT_EQUAL(SyncReason::Button, s.pendingReason());
  s.requestSync(SyncReason::Boot);
  TEST_ASSERT_EQUAL(SyncReason::Boot, s.pendingReason());
}

void test_scheduler_survives_confirmar_via_rtc() {
  SyncScheduler s;
  NetGate g = readyGate();
  s.requestSync(SyncReason::Change);
  SessionPlan p = s.plan(0, g);
  s.onSessionDone(0, p, SessionOutcome::NetError, false, false);
  s.onSessionDone(0, p, SessionOutcome::NetError, false, false);  // segunda falla: 5 min
  s.requestSync(SyncReason::Button);  // salta la espera...
  s.onSessionDone(0, s.plan(0, g), SessionOutcome::Unauthorized, false, false);  // ...y da 401
  const SyncPersist saved = s.save(1000);
  SyncScheduler r;  // RAM perdida (CONFIRMAR es un reset); la memoria RTC trae esto
  r.restore(saved, 50000);
  TEST_ASSERT_TRUE(r.authBlocked());
  TEST_ASSERT_EQUAL_UINT8(s.backoffStep(), r.backoffStep());
  TEST_ASSERT_TRUE(r.syncPending());
  TEST_ASSERT_EQUAL(SyncReason::Button, r.pendingReason());
  TEST_ASSERT_EQUAL_UINT32(s.dueInMs(1000), r.dueInMs(50000));
  // Sin nada agendado: nada que esperar.
  SyncScheduler empty;
  SyncScheduler e2;
  e2.restore(empty.save(0), 0);
  TEST_ASSERT_EQUAL_UINT32(NO_TARGET, e2.dueInMs(0));
  TEST_ASSERT_FALSE(e2.waiting() || e2.authBlocked() || e2.syncPending());
}

// ADR 0020: un sync sin set no libera un provisorio que el set local todavia usa (local_change
// sin entregar o rechazado). La alta siguiente usa el 30001, no choca con el 30000.
void test_provisional_ids_never_reuse_one_still_in_the_set() {
  AlarmSet set;
  TEST_ASSERT_EQUAL_UINT16(30000, freeProvisionalId(set, 30000));
  TEST_ASSERT_EQUAL_UINT16(30000, freeProvisionalId(set, 0));
  TEST_ASSERT_FALSE(hasProvisionalIds(set));
  Alarm a;
  a.id = 5;  // id real del servidor
  a.hour = 8;
  a.days = 127;
  a.active = true;
  TEST_ASSERT_TRUE(set.add(a));
  TEST_ASSERT_FALSE(hasProvisionalIds(set));
  TEST_ASSERT_EQUAL_UINT16(30000, freeProvisionalId(set, 30000));
  a.id = 30000;
  a.hour = 9;
  TEST_ASSERT_TRUE(set.add(a));
  TEST_ASSERT_TRUE(hasProvisionalIds(set));
  // El "reset" a 30000 del sync sin set: sigue en 30001.
  TEST_ASSERT_EQUAL_UINT16(30001, freeProvisionalId(set, 30000));
  TEST_ASSERT_EQUAL_UINT16(30007, freeProvisionalId(set, 30007));  // el contador ya iba mas adelante
  a.id = 30004;
  a.hour = 10;
  TEST_ASSERT_TRUE(set.add(a));
  TEST_ASSERT_EQUAL_UINT16(30005, freeProvisionalId(set, 30001));
  // El menu tambien arranca en uno libre.
  ConfigMenu menu;
  menu.begin(set, 1790000000u, -180, 30000, cfg::MAX_ALARMS);
  TEST_ASSERT_EQUAL_UINT16(30005, menu.nextProvisionalId());
}

void test_wake_state_keeps_battery_and_portal_flags() {
  WakeState s;
  s.mode = DeviceMode::Idle;
  s.batteryLowSent = true;
  s.portalRunning = true;
  s.localChangePending = true;
  uint8_t bytes[WAKE_STATE_BYTES];
  encodeWakeState(s, bytes);
  WakeState r;
  TEST_ASSERT_TRUE(decodeWakeState(bytes, r));
  TEST_ASSERT_TRUE(r.batteryLowSent);
  TEST_ASSERT_TRUE(r.portalRunning);
  TEST_ASSERT_TRUE(r.localChangePending);
  s.batteryLowSent = false;
  s.portalRunning = false;
  encodeWakeState(s, bytes);
  TEST_ASSERT_TRUE(decodeWakeState(bytes, r));
  TEST_ASSERT_FALSE(r.batteryLowSent);
  TEST_ASSERT_FALSE(r.portalRunning);
}

int main(int, char**) {
  UNITY_BEGIN();
  RUN_TEST(test_provisional_ids_never_reuse_one_still_in_the_set);
  RUN_TEST(test_wake_state_keeps_battery_and_portal_flags);
  RUN_TEST(test_sign_request_matches_contract_vectors);
  RUN_TEST(test_sign_request_rejects_bad_inputs);
  RUN_TEST(test_secret_hex_is_exactly_32_bytes);
  RUN_TEST(test_sync_request_is_byte_exact_with_vector_1);
  RUN_TEST(test_sync_request_optional_fields_and_unsynced_version);
  RUN_TEST(test_parse_sync_response_with_set_from_the_spec);
  RUN_TEST(test_parse_sync_response_without_changes);
  RUN_TEST(test_parse_sync_response_bad_shape);
  RUN_TEST(test_parse_sync_rejects_the_whole_set_if_one_alarm_is_wrong);
  RUN_TEST(test_parse_sync_with_32_alarms_and_long_labels_fits);
  RUN_TEST(test_server_label_keeps_name_and_color_for_the_screen);
  RUN_TEST(test_unsynced_version_survives_alarms_file);
  RUN_TEST(test_server_url_parse_and_format);
  RUN_TEST(test_wake_state_keeps_net_fields);
  RUN_TEST(test_wake_state_keeps_radio_was_on_flag);
  RUN_TEST(test_reboot_with_the_radio_on_waits_before_reconnecting_and_keeps_the_pending_sync);
  RUN_TEST(test_plan_needs_config_wifi_clock_and_a_free_radio);
  RUN_TEST(test_plan_events_as_they_occur_then_sync_when_asked);
  RUN_TEST(test_plan_periodic_sync_follows_next_sync_s);
  RUN_TEST(test_plan_while_ringing_only_events_in_the_silence);
  RUN_TEST(test_plan_waits_if_a_dose_is_about_to_ring);
  RUN_TEST(test_backoff_1_5_15_60_minutes_without_loops);
  RUN_TEST(test_the_button_skips_the_retry_wait);
  RUN_TEST(test_unauthorized_waits_for_ntp_or_the_next_sync);
  RUN_TEST(test_aborted_session_keeps_everything_pending);
  RUN_TEST(test_reason_keeps_the_most_specific);
  RUN_TEST(test_scheduler_survives_confirmar_via_rtc);
  return UNITY_END();
}
