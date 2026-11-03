#include "core/event_json.h"

#include <stdio.h>
#include <string.h>

#include "core/event_id.h"

namespace core {

namespace {

const char kIdPrefix[] = "{\"id\":\"";
constexpr size_t kIdPrefixLen = sizeof(kIdPrefix) - 1;

bool isIdChar(char c) { return (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-'; }

bool isSafeId(const char* id) {
  if (id == nullptr) return false;
  const size_t len = strlen(id);
  if (len == 0 || len >= EVENT_ID_MAX) return false;
  for (size_t i = 0; i < len; i += 1) {
    if (!isIdChar(id[i])) return false;
  }
  return true;
}

// La version del firmware viaja como string sin escapar: solo [0-9A-Za-z._+-], 1..32
// (el backend acepta hasta 32).
bool isSafeVersion(const char* fw) {
  if (fw == nullptr) return false;
  const size_t len = strlen(fw);
  if (len == 0 || len > 32) return false;
  for (size_t i = 0; i < len; i += 1) {
    const char c = fw[i];
    const bool ok = (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') ||
                    c == '.' || c == '_' || c == '+' || c == '-';
    if (!ok) return false;
  }
  return true;
}

size_t finish(int written, size_t cap) {
  return written > 0 && static_cast<size_t>(written) < cap ? static_cast<size_t>(written) : 0;
}

}  // namespace

const char* eventTypeName(EventType type) {
  switch (type) {
    case EventType::AlarmStarted:
      return "alarm_started";
    case EventType::Missed:
      return "missed";
    case EventType::Confirmed:
      return "confirmed";
    case EventType::ButtonPress:
      return "button_press";
    case EventType::Battery:
      return "battery";
    case EventType::Boot:
      return "boot";
  }
  return "";
}

size_t writeAlarmEvent(EventType type, const char* id, uint32_t ts, uint16_t alarmId, char* out,
                       size_t cap) {
  const bool alarmType = type == EventType::AlarmStarted || type == EventType::Missed ||
                         type == EventType::Confirmed;
  // El backend exige `alarm` entre 1 y 32767; los provisorios (>= 30000) entran.
  if (!alarmType || !isSafeId(id) || alarmId == 0 || alarmId > 32767 || out == nullptr ||
      cap == 0) {
    return 0;
  }
  return finish(snprintf(out, cap, "{\"id\":\"%s\",\"type\":\"%s\",\"ts\":%lu,\"alarm\":%u}", id,
                         eventTypeName(type), static_cast<unsigned long>(ts),
                         static_cast<unsigned>(alarmId)),
                cap);
}

size_t writeButtonPressEvent(const char* id, uint32_t ts, char* out, size_t cap) {
  if (!isSafeId(id) || out == nullptr || cap == 0) return 0;
  return finish(snprintf(out, cap, "{\"id\":\"%s\",\"type\":\"button_press\",\"ts\":%lu}", id,
                         static_cast<unsigned long>(ts)),
                cap);
}

size_t writeBatteryEvent(const char* id, uint32_t ts, uint16_t mv, char* out, size_t cap) {
  if (!isSafeId(id) || out == nullptr || cap == 0) return 0;
  return finish(snprintf(out, cap, "{\"id\":\"%s\",\"type\":\"battery\",\"ts\":%lu,\"mv\":%u}", id,
                         static_cast<unsigned long>(ts), static_cast<unsigned>(mv)),
                cap);
}

size_t writeBootEvent(const char* id, uint32_t ts, const char* fw, uint32_t dropped, char* out,
                      size_t cap) {
  if (!isSafeId(id) || !isSafeVersion(fw) || out == nullptr || cap == 0) return 0;
  return finish(
      snprintf(out, cap, "{\"id\":\"%s\",\"type\":\"boot\",\"ts\":%lu,\"fw\":\"%s\",\"dropped\":%lu}",
               id, static_cast<unsigned long>(ts), fw, static_cast<unsigned long>(dropped)),
      cap);
}

bool lineEventId(const char* line, size_t len, char* out, size_t cap) {
  if (line == nullptr || out == nullptr || cap == 0 || len <= kIdPrefixLen ||
      memcmp(line, kIdPrefix, kIdPrefixLen) != 0) {
    return false;
  }
  size_t n = 0;
  for (size_t i = kIdPrefixLen; i < len; i += 1) {
    const char c = line[i];
    if (c == '"') {
      if (n == 0) return false;
      out[n] = '\0';
      return true;
    }
    if (!isIdChar(c) || n + 1 >= cap) return false;
    out[n] = c;
    n += 1;
  }
  return false;
}

bool isWellFormedEventLine(const char* line, size_t len) {
  if (line == nullptr || len < kIdPrefixLen + 3 || memcmp(line, kIdPrefix, kIdPrefixLen) != 0 ||
      line[len - 1] != '}') {
    return false;
  }
  char stack[8];
  size_t depth = 0;
  bool inString = false;
  bool escaped = false;
  for (size_t i = 0; i < len; i += 1) {
    const unsigned char c = static_cast<unsigned char>(line[i]);
    if (c < 0x20) return false;  // JSON no admite controles crudos (y '\n' separa lineas)
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (c == '\\') {
        escaped = true;
      } else if (c == '"') {
        inString = false;
      }
      continue;
    }
    if (c == '"') {
      inString = true;
    } else if (c == '{' || c == '[') {
      if (depth == sizeof(stack)) return false;
      stack[depth] = static_cast<char>(c);
      depth += 1;
    } else if (c == '}' || c == ']') {
      if (depth == 0) return false;
      depth -= 1;
      const char open = stack[depth];
      if ((c == '}' && open != '{') || (c == ']' && open != '[')) return false;
      if (depth == 0 && i != len - 1) return false;  // el objeto cerro antes: lineas pegadas
    }
  }
  return depth == 0 && !inString;
}

}  // namespace core
