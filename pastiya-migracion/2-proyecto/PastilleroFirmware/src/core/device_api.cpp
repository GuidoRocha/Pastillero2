#include "core/device_api.h"

#include <stdio.h>
#include <string.h>

#include <ArduinoJson.h>

#include "config.h"
#include "core/canonical.h"
#include "core/days.h"

namespace core {

namespace {

int hexValue(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

// `fw` del sync: version corta, sin comillas ni nada que haya que escapar (schemas.ts: 1..32).
bool safeFw(const char* fw) {
  if (fw == nullptr || fw[0] == '\0' || strlen(fw) > 32) return false;
  for (const char* p = fw; *p != '\0'; p += 1) {
    const char c = *p;
    const bool ok = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '.' ||
                    c == '-' || c == '_' || c == '+';
    if (!ok) return false;
  }
  return true;
}

bool strictHhMm(const char* t, uint8_t& h, uint8_t& m) {
  if (t == nullptr || strlen(t) != 5 || t[2] != ':') return false;
  for (int i : {0, 1, 3, 4}) {
    if (t[i] < '0' || t[i] > '9') return false;
  }
  const int hh = (t[0] - '0') * 10 + (t[1] - '0');
  const int mm = (t[3] - '0') * 10 + (t[4] - '0');
  if (hh > 23 || mm > 59) return false;
  h = static_cast<uint8_t>(hh);
  m = static_cast<uint8_t>(mm);
  return true;
}

// Entero JSON en [lo, hi] (sin booleanos ni decimales).
bool intIn(JsonVariantConst v, int32_t lo, int32_t hi, int32_t& out) {
  if (!v.is<int32_t>()) return false;
  const int32_t x = v.as<int32_t>();
  if (x < lo || x > hi) return false;
  out = x;
  return true;
}

SyncParse clearSet(AlarmSet& set) {
  set.count = 0;
  set.version = 0;
  return SyncParse::BadSet;
}

bool hostChar(char c) {
  return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '.' || c == '-';
}

}  // namespace

bool parseSecretHex(const char* hex, uint8_t* out) {
  if (hex == nullptr || out == nullptr || strlen(hex) != SECRET_HEX_LEN) return false;
  uint8_t tmp[SECRET_BYTES];
  for (size_t i = 0; i < SECRET_BYTES; i += 1) {
    const int hi = hexValue(hex[i * 2]);
    const int lo = hexValue(hex[i * 2 + 1]);
    if (hi < 0 || lo < 0) {
      memset(tmp, 0, sizeof(tmp));
      return false;
    }
    tmp[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  memcpy(out, tmp, sizeof(tmp));
  memset(tmp, 0, sizeof(tmp));
  return true;
}

bool signRequest(const HashProvider& hash, const uint8_t* secret, const char* method, const char* path,
                 uint32_t timestamp, const char* nonceHex, const uint8_t* body, size_t bodyLen, char* out,
                 size_t cap) {
  if (secret == nullptr || out == nullptr || cap < SIGNATURE_HEX_LEN + 1 || (body == nullptr && bodyLen > 0)) {
    return false;
  }
  uint8_t digest[32];
  static const uint8_t EMPTY = 0;
  hash.sha256(body != nullptr ? body : &EMPTY, bodyLen, digest);
  char bodyHex[SHA256_HEX_LEN + 1];
  toLowerHex(digest, sizeof(digest), bodyHex, sizeof(bodyHex));
  char canonical[CANONICAL_MAX];
  if (!buildCanonical(method, path, timestamp, nonceHex, bodyHex, canonical, sizeof(canonical))) return false;
  uint8_t mac[32];
  hash.hmacSha256(secret, SECRET_BYTES, reinterpret_cast<const uint8_t*>(canonical), strlen(canonical), mac);
  const bool ok = toLowerHex(mac, sizeof(mac), out, cap);
  memset(mac, 0, sizeof(mac));
  return ok;
}

const char* syncReasonName(SyncReason reason) {
  switch (reason) {
    case SyncReason::Timer: return "timer";
    case SyncReason::Alarm: return "alarm";
    case SyncReason::Button: return "button";
    case SyncReason::Change: return "change";
    case SyncReason::Boot: return "boot";
  }
  return "timer";
}

int32_t wireVersion(int32_t localVersion) { return localVersion < 0 ? UNSYNCED_WIRE_VERSION : localVersion; }

int32_t baseVersion(int32_t localVersion) { return localVersion < 0 ? 0 : localVersion; }

size_t writeSyncRequest(int32_t localVersion, uint16_t battMv, uint32_t boot, const char* fw, SyncReason reason,
                        char* out, size_t cap) {
  if (out == nullptr || cap == 0) return 0;
  char batt[24] = "";
  if (battMv > 0) snprintf(batt, sizeof(batt), ",\"batt_mv\":%u", static_cast<unsigned>(battMv));
  char fwPart[48] = "";
  if (safeFw(fw)) snprintf(fwPart, sizeof(fwPart), ",\"fw\":\"%s\"", fw);
  const int n = snprintf(out, cap, "{\"v\":%ld%s,\"boot\":%lu%s,\"reason\":\"%s\"}",
                         static_cast<long>(wireVersion(localVersion)), batt, static_cast<unsigned long>(boot), fwPart,
                         syncReasonName(reason));
  if (n <= 0 || static_cast<size_t>(n) >= cap) {
    out[0] = '\0';
    return 0;
  }
  return static_cast<size_t>(n);
}

const char* syncParseName(SyncParse status) {
  switch (status) {
    case SyncParse::Ok: return "ok";
    case SyncParse::InvalidJson: return "JSON invalido";
    case SyncParse::NoMemory: return "sin memoria para el parseo";
    case SyncParse::BadShape: return "respuesta sin v/now";
    case SyncParse::BadSet: return "set de alarmas invalido";
  }
  return "?";
}

SyncParse parseSyncResponse(const char* body, size_t len, JsonArena& arena, AlarmSet& set, SyncResponse& out) {
  out = SyncResponse();
  set.count = 0;
  set.version = 0;
  if (body == nullptr || len == 0) return SyncParse::InvalidJson;
  arena.reset();
  JsonDocument doc(&arena);
  const DeserializationError err = deserializeJson(doc, body, len);
  if (err == DeserializationError::NoMemory) return SyncParse::NoMemory;
  if (err) return SyncParse::InvalidJson;
  const JsonObjectConst root = doc.as<JsonObjectConst>();
  if (root.isNull()) return SyncParse::BadShape;

  int32_t v = 0;
  if (!intIn(root["v"], 0, INT32_MAX, v) || !root["now"].is<uint32_t>()) return SyncParse::BadShape;
  out.version = v;
  out.now = root["now"].as<uint32_t>();
  // Un `now` de antes de 2024 no es una hora real (igual que el NTP, hal/net): no se corrige el
  // reloj con eso ni se aplica el resto.
  if (out.now < SERVER_NOW_MIN_UTC) return SyncParse::BadShape;
  uint32_t next = cfg::DEFAULT_SYNC_S;
  if (root["next_sync_s"].is<uint32_t>()) next = root["next_sync_s"].as<uint32_t>();
  out.nextSyncS = next < NEXT_SYNC_MIN_S ? NEXT_SYNC_MIN_S : next > NEXT_SYNC_MAX_S ? NEXT_SYNC_MAX_S : next;

  const JsonVariantConst alarms = root["alarms"];
  if (alarms.isNull()) return SyncParse::Ok;
  if (!alarms.is<JsonArrayConst>()) return SyncParse::BadShape;
  out.hasAlarms = true;

  // Directo sobre `set` (sin una copia de ~1 KB en la pila del chip); si algo no valida, vacio.
  AlarmSet& nextSet = set;
  nextSet.version = v;
  uint8_t index = 0;
  for (JsonVariantConst item : alarms.as<JsonArrayConst>()) {
    out.badIndex = index;
    if (!item.is<JsonObjectConst>()) return clearSet(set);
    int32_t i = 0;
    int32_t d = 0;
    int32_t p = 0;
    int32_t a = 0;
    Alarm alarm;
    const char* n = item["n"].as<const char*>();
    if (!intIn(item["i"], 1, 32767, i) || !intIn(item["d"], 0, ALL_DAYS_MASK, d) || !intIn(item["p"], 0, 1, p) ||
        !intIn(item["a"], 0, 1, a) || !strictHhMm(item["t"].as<const char*>(), alarm.hour, alarm.minute) ||
        n == nullptr || n[0] == '\0') {
      return clearSet(set);
    }
    index = static_cast<uint8_t>(index < 254 ? index + 1 : 254);
    if (a == 0) continue;  // inactiva: para el firmware no existe (ADR 0016)
    if (!isValidDaysMask(static_cast<uint8_t>(d))) return clearSet(set);  // activa sin dias
    alarm.id = static_cast<uint16_t>(i);
    alarm.days = static_cast<uint8_t>(d);
    alarm.period = static_cast<uint8_t>(p);
    alarm.active = true;
    sanitizeLabel(n, alarm.label);
    if (nextSet.find(alarm.id) >= 0 || !nextSet.add(alarm)) return clearSet(set);  // repetida o lleno
  }
  out.badIndex = 0xFF;
  return SyncParse::Ok;
}

bool parseServerUrl(const char* text, ServerUrl& out) {
  out = ServerUrl();
  static const char SCHEME[] = "http://";
  const size_t k = sizeof(SCHEME) - 1;
  if (text == nullptr || strlen(text) <= k) return false;
  for (size_t i = 0; i < k; i += 1) {
    const char c = text[i] >= 'A' && text[i] <= 'Z' ? static_cast<char>(text[i] - 'A' + 'a') : text[i];
    if (c != SCHEME[i]) return false;
  }
  const char* p = text + k;
  size_t h = 0;
  while (p[h] != '\0' && p[h] != ':' && p[h] != '/') {
    if (!hostChar(p[h]) || h >= HOST_MAX) return false;
    h += 1;
  }
  if (h == 0 || p[0] == '.' || p[0] == '-') return false;
  ServerUrl url;
  memcpy(url.host, p, h);
  url.host[h] = '\0';
  p += h;
  if (*p == ':') {
    p += 1;
    uint32_t port = 0;
    size_t digits = 0;
    while (*p >= '0' && *p <= '9' && digits < 6) {
      port = port * 10u + static_cast<uint32_t>(*p - '0');
      p += 1;
      digits += 1;
    }
    if (digits == 0 || port == 0 || port > 65535) return false;
    url.port = static_cast<uint16_t>(port);
  }
  if (*p == '/') p += 1;  // la barra final se tolera; un path no
  if (*p != '\0') return false;
  out = url;
  return true;
}

size_t formatServerUrl(const ServerUrl& url, char* out, size_t cap) {
  if (out == nullptr || cap == 0 || !url.valid()) return 0;
  const int n = url.port == 80 ? snprintf(out, cap, "http://%s", url.host)
                               : snprintf(out, cap, "http://%s:%u", url.host, static_cast<unsigned>(url.port));
  if (n <= 0 || static_cast<size_t>(n) >= cap) {
    out[0] = '\0';
    return 0;
  }
  return static_cast<size_t>(n);
}

}  // namespace core
