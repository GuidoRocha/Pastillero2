#include "core/events_response.h"

#include <string.h>

#include <ArduinoJson.h>

namespace core {

namespace {

bool refFrom(JsonVariantConst value, const char* deviceCode, EventRef& out) {
  const char* id = value.as<const char*>();
  return id != nullptr && parseEventId(id, strlen(id), deviceCode, out);
}

void noteIgnored(EventsResponse& out) {
  if (out.ignoredIds < 0xFF) out.ignoredIds += 1;
}

void collect(JsonArrayConst ids, const char* deviceCode, EventsResponse& out) {
  for (JsonVariantConst item : ids) {
    EventRef ref;
    if (!refFrom(item, deviceCode, ref) || !out.acked.add(ref)) noteIgnored(out);
  }
}

void copyReason(const char* reason, char* out) {
  size_t n = 0;
  if (reason != nullptr) {
    for (; reason[n] != '\0' && n + 1 < REJECT_REASON_MAX; n += 1) out[n] = reason[n];
  }
  out[n] = '\0';
}

}  // namespace

ResponseStatus parseEventsResponse(const char* body, size_t len, const char* deviceCode,
                                   JsonArena& arena, EventsResponse& out) {
  out = EventsResponse();
  if (body == nullptr || len == 0) return ResponseStatus::InvalidJson;
  arena.reset();

  JsonDocument doc(&arena);
  const DeserializationError error = deserializeJson(doc, body, len);
  if (error == DeserializationError::NoMemory) return ResponseStatus::NoMemory;
  if (error) return ResponseStatus::InvalidJson;

  const JsonObjectConst root = doc.as<JsonObjectConst>();
  if (root.isNull()) return ResponseStatus::InvalidJson;
  if (!root["ok"].is<bool>() || !root["ok"].as<bool>()) return ResponseStatus::NotOk;
  out.ok = true;
  if (root["v"].is<int32_t>()) {
    out.hasVersion = true;
    out.version = root["v"].as<int32_t>();
  }

  collect(root["accepted"].as<JsonArrayConst>(), deviceCode, out);
  collect(root["duplicates"].as<JsonArrayConst>(), deviceCode, out);
  for (JsonVariantConst item : root["rejected"].as<JsonArrayConst>()) {
    EventRef ref;
    if (!refFrom(item["id"], deviceCode, ref) || !out.acked.add(ref)) {
      noteIgnored(out);
      continue;
    }
    if (out.rejectedCount < cfg::EVENTS_BATCH_MAX) {
      RejectedEvent& rejected = out.rejected[out.rejectedCount];
      rejected.ref = ref;
      copyReason(item["reason"].as<const char*>(), rejected.reason);
      out.rejectedCount += 1;
    }
  }
  return ResponseStatus::Ok;
}

}  // namespace core
