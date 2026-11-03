#include "app/settings.h"

#include <Arduino.h>
#include <ArduinoJson.h>

#include <memory>
#include <stdio.h>
#include <string.h>

#include "config.h"
#include "core/canonical.h"
#include "core/json_arena.h"
#include "hal/storage.h"

namespace app {

namespace {

constexpr char COUNTERS_PATH[] = "/counters.json";
constexpr char ADC_PATH[] = "/adc.json";
constexpr char DEVICE_PATH[] = "/device.json";
constexpr char ALARMS_PATH[] = "/alarms.json";
constexpr char HISTORY_PATH[] = "/history.jsonl";
constexpr char SERVER_PATH[] = "/server.json";

// Archivos chicos: un buffer y una arena fijos.
char smallBuf[512];
uint8_t smallArenaMem[1024];
core::JsonArena smallArena(smallArenaMem, sizeof(smallArenaMem));

bool readSmall(const char* path, JsonDocument& doc) {
  size_t len = 0;
  if (!hal::readFile(path, smallBuf, sizeof(smallBuf), len)) return false;
  smallArena.reset();
  return !deserializeJson(doc, smallBuf, len);
}

}  // namespace

bool loadCounters(Counters& out) {
  out = Counters();
  JsonDocument doc(&smallArena);
  if (!readSmall(COUNTERS_PATH, doc)) return false;
  out.boot = doc["boot"] | 0u;
  const uint32_t next = doc["next_provisional_id"] | static_cast<uint32_t>(cfg::PROVISIONAL_ID_START);
  out.nextProvisionalId = next >= cfg::PROVISIONAL_ID_START && next <= 32767
                              ? static_cast<uint16_t>(next)
                              : cfg::PROVISIONAL_ID_START;
  out.dropped = doc["dropped"] | 0u;
  const uint32_t hints = doc["config_hints"] | 0u;
  out.configHints = static_cast<uint8_t>(hints > 255u ? 255u : hints);
  return true;
}

bool saveCounters(const Counters& c) {
  char buf[160];
  const int n = snprintf(buf, sizeof(buf),
                         "{\"boot\":%lu,\"next_provisional_id\":%u,\"dropped\":%lu,\"config_hints\":%u}",
                         static_cast<unsigned long>(c.boot), static_cast<unsigned>(c.nextProvisionalId),
                         static_cast<unsigned long>(c.dropped), static_cast<unsigned>(c.configHints));
  return n > 0 && hal::writeFileAtomic(COUNTERS_PATH, buf, static_cast<size_t>(n));
}

float loadMvPerCount() {
  JsonDocument doc(&smallArena);
  if (!readSmall(ADC_PATH, doc)) return adc::MV_PER_COUNT;
  const float v = doc["mv_per_count"] | adc::MV_PER_COUNT;
  // El mismo rango que acepta `cal`: un valor de antes fuera de rango vuelve al calculo.
  return v >= adc::MV_PER_COUNT_MIN && v <= adc::MV_PER_COUNT_MAX ? v : adc::MV_PER_COUNT;
}

bool saveMvPerCount(float mvPerCount) {
  char buf[64];
  const int n = snprintf(buf, sizeof(buf), "{\"mv_per_count\":%.4f}", static_cast<double>(mvPerCount));
  return n > 0 && hal::writeFileAtomic(ADC_PATH, buf, static_cast<size_t>(n));
}

bool clearMvPerCount() { return hal::removeFile(ADC_PATH); }

static void wipeSmall() {
  // /device.json trae el secreto en hex: no queda en la RAM despues de leerlo.
  memset(smallBuf, 0, sizeof(smallBuf));
  smallArena.reset();
  memset(smallArenaMem, 0, sizeof(smallArenaMem));
}

void loadDeviceCode(uint32_t chipId, char (&out)[core::DEVICE_CODE_LEN + 1], bool& provisioned) {
  provisioned = false;
  {
    JsonDocument doc(&smallArena);
    if (readSmall(DEVICE_PATH, doc)) {
      const char* code = doc["code"] | "";
      const char* secret = doc["secret_hex"] | "";
      uint8_t probe[core::SECRET_BYTES];
      if (core::hasDeviceCodeShape(code) && core::parseSecretHex(secret, probe)) {
        snprintf(out, sizeof(out), "%s", code);
        provisioned = true;
      }
      memset(probe, 0, sizeof(probe));
    }
  }
  wipeSmall();
  if (!provisioned) snprintf(out, sizeof(out), "PB-%06lX", static_cast<unsigned long>(chipId & 0xFFFFFFu));
}

bool loadSecret(uint8_t (&out)[core::SECRET_BYTES]) {
  bool ok = false;
  {
    JsonDocument doc(&smallArena);
    if (readSmall(DEVICE_PATH, doc)) ok = core::parseSecretHex(doc["secret_hex"] | "", out);
  }
  wipeSmall();
  if (!ok) memset(out, 0, sizeof(out));
  return ok;
}

bool hasProvisioningFile() { return hal::fileExists(DEVICE_PATH); }

bool saveProvisioning(const char* code, const uint8_t (&secret)[core::SECRET_BYTES]) {
  char hex[core::SECRET_HEX_LEN + 1];
  char buf[128];
  core::toLowerHex(secret, sizeof(secret), hex, sizeof(hex));
  const int n = snprintf(buf, sizeof(buf), "{\"code\":\"%s\",\"secret_hex\":\"%s\"}", code, hex);
  const bool ok = n > 0 && static_cast<size_t>(n) < sizeof(buf) &&
                  hal::writeFileAtomic(DEVICE_PATH, buf, static_cast<size_t>(n));
  memset(hex, 0, sizeof(hex));
  memset(buf, 0, sizeof(buf));
  return ok;
}

bool clearProvisioning() { return hal::removeFile(DEVICE_PATH); }

bool loadServerUrl(core::ServerUrl& out) {
  out = core::ServerUrl();
  JsonDocument doc(&smallArena);
  if (!readSmall(SERVER_PATH, doc)) return false;
  return core::parseServerUrl(doc["url"] | "", out);
}

bool saveServerUrl(const core::ServerUrl& url) {
  char text[96];
  char buf[128];
  if (core::formatServerUrl(url, text, sizeof(text)) == 0) return false;
  const int n = snprintf(buf, sizeof(buf), "{\"url\":\"%s\"}", text);
  return n > 0 && static_cast<size_t>(n) < sizeof(buf) && hal::writeFileAtomic(SERVER_PATH, buf, static_cast<size_t>(n));
}

bool clearServerUrl() { return hal::removeFile(SERVER_PATH); }

bool loadAlarms(core::AlarmSet& out) {
  out = core::AlarmSet();
  // Solo en el arranque: memoria temporal del heap, se libera al salir (CLAUDE.md: sin new
  // despues del arranque; despues el set vive en RAM y solo se escribe).
  std::unique_ptr<char[]> text(new (std::nothrow) char[core::ALARMS_FILE_MAX]);
  std::unique_ptr<uint8_t[]> mem(new (std::nothrow) uint8_t[core::ALARMS_PARSE_ARENA]);
  if (!text || !mem) {
    Serial.println("[fs] sin memoria para leer /alarms.json");
    return false;
  }
  size_t len = 0;
  if (!hal::readFile(ALARMS_PATH, text.get(), core::ALARMS_FILE_MAX, len)) return false;
  core::JsonArena arena(mem.get(), core::ALARMS_PARSE_ARENA);
  const core::AlarmsParse r = core::parseAlarmsFile(text.get(), len, arena, out);
  if (r != core::AlarmsParse::Ok) {
    Serial.printf("[fs] /alarms.json no se pudo leer (%u): arranco sin alarmas\n", static_cast<unsigned>(r));
    out = core::AlarmSet();
    return false;
  }
  return true;
}

bool saveAlarms(const core::AlarmSet& set, char* scratch, size_t cap) {
  const size_t n = core::writeAlarmsFile(set, scratch, cap);
  return n > 0 && hal::writeFileAtomic(ALARMS_PATH, scratch, n);
}

void loadHistory(core::HistoryLog& out, char* scratch, size_t cap) {
  out.clear();
  size_t len = 0;
  if (!hal::readFile(HISTORY_PATH, scratch, cap, len)) return;
  out.parse(scratch, len);
}

bool saveHistory(const core::HistoryLog& log, char* scratch, size_t cap) {
  const size_t n = log.write(scratch, cap);
  if (n == 0 && log.count() > 0) return false;
  return hal::writeFileAtomic(HISTORY_PATH, scratch, n);
}

}  // namespace app
