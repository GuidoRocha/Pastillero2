#include "core/event_id.h"

#include <stdio.h>
#include <string.h>

namespace core {

namespace {

bool isCodeChar(char c) {
  // Alfabeto de spec §7: mayusculas y digitos sin O, 0, I, 1.
  if (c >= 'A' && c <= 'Z') return c != 'O' && c != 'I';
  if (c >= '2' && c <= '9') return true;
  return false;
}

// Entero decimal canonico en s[pos..): sin ceros a la izquierda (salvo "0"), <= max.
// Si `stop` no es '\0' tiene que seguir ese caracter; si es '\0', tiene que terminar el id.
bool readNumber(const char* s, size_t len, size_t& pos, char stop, uint64_t max, uint64_t& value) {
  const size_t begin = pos;
  value = 0;
  while (pos < len && s[pos] >= '0' && s[pos] <= '9') {
    value = value * 10u + static_cast<uint64_t>(s[pos] - '0');
    if (value > max) return false;
    pos += 1;
  }
  const size_t digits = pos - begin;
  if (digits == 0 || (digits > 1 && s[begin] == '0')) return false;
  if (stop == '\0') return pos == len;
  if (pos >= len || s[pos] != stop) return false;
  pos += 1;
  return true;
}

}  // namespace

bool isValidDeviceCode(const char* code) {
  if (code == nullptr || strlen(code) != DEVICE_CODE_LEN) return false;
  if (code[0] != 'P' || code[1] != 'B' || code[2] != '-') return false;
  for (size_t i = 3; i < DEVICE_CODE_LEN; i += 1) {
    if (!isCodeChar(code[i])) return false;
  }
  return true;
}

bool hasDeviceCodeShape(const char* code) {
  if (code == nullptr || strlen(code) != DEVICE_CODE_LEN) return false;
  if (code[0] != 'P' || code[1] != 'B' || code[2] != '-') return false;
  for (size_t i = 3; i < DEVICE_CODE_LEN; i += 1) {
    const char c = code[i];
    const bool alnum = (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9');
    if (!alnum) return false;
  }
  return true;
}

bool formatEventId(const char* deviceCode, uint32_t boot, uint16_t seq, char* out, size_t cap) {
  if (!hasDeviceCodeShape(deviceCode) || out == nullptr || cap == 0) return false;
  const int written = snprintf(out, cap, "%s-%lu-%u", deviceCode, static_cast<unsigned long>(boot),
                               static_cast<unsigned>(seq));
  return written > 0 && static_cast<size_t>(written) < cap;
}

bool parseEventId(const char* id, size_t len, const char* deviceCode, EventRef& out) {
  if (id == nullptr || !hasDeviceCodeShape(deviceCode)) return false;
  if (len <= DEVICE_CODE_LEN + 1 || memcmp(id, deviceCode, DEVICE_CODE_LEN) != 0 ||
      id[DEVICE_CODE_LEN] != '-') {
    return false;
  }
  size_t pos = DEVICE_CODE_LEN + 1;
  uint64_t boot = 0;
  uint64_t seq = 0;
  if (!readNumber(id, len, pos, '-', 0xFFFFFFFFull, boot)) return false;
  if (!readNumber(id, len, pos, '\0', 0xFFFFull, seq) || seq == 0) return false;
  out.boot = static_cast<uint32_t>(boot);
  out.seq = static_cast<uint16_t>(seq);
  return true;
}

EventIdSequence::EventIdSequence(const char* deviceCode, uint32_t boot)
    : boot_(boot), valid_(hasDeviceCodeShape(deviceCode)) {
  memset(code_, 0, sizeof(code_));
  if (valid_) memcpy(code_, deviceCode, DEVICE_CODE_LEN);
}

bool EventIdSequence::nextRef(EventRef& out) {
  if (!valid_ || seq_ == 0xFFFF) return false;
  seq_ = static_cast<uint16_t>(seq_ + 1);
  out.boot = boot_;
  out.seq = seq_;
  return true;
}

bool EventIdSequence::next(char* out, size_t cap) {
  EventRef ref;
  if (!nextRef(ref)) return false;
  if (!format(ref, out, cap)) {
    seq_ = static_cast<uint16_t>(seq_ - 1);
    return false;
  }
  return true;
}

bool EventIdSequence::format(const EventRef& ref, char* out, size_t cap) const {
  if (!valid_ || ref.empty()) return false;
  return formatEventId(code_, ref.boot, ref.seq, out, cap);
}

}  // namespace core
