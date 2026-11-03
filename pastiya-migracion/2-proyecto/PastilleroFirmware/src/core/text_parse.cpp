#include "core/text_parse.h"

#include <string.h>

#include "core/calendar.h"
#include "core/days.h"

namespace core {

namespace {

bool isDigit(char c) { return c >= '0' && c <= '9'; }

// Lee exactamente `n` digitos.
bool digits(const char* s, int n, uint32_t& out) {
  out = 0;
  for (int i = 0; i < n; i += 1) {
    if (!isDigit(s[i])) return false;
    out = out * 10u + static_cast<uint32_t>(s[i] - '0');
  }
  return true;
}

}  // namespace

bool parseUint(const char* text, uint32_t max, uint32_t& out) {
  if (text == nullptr || *text == '\0') return false;
  uint64_t v = 0;
  for (const char* p = text; *p != '\0'; p += 1) {
    if (!isDigit(*p)) return false;
    v = v * 10u + static_cast<uint64_t>(*p - '0');
    if (v > max) return false;
  }
  out = static_cast<uint32_t>(v);
  return true;
}

bool parseHhMm(const char* text, uint8_t& hour, uint8_t& minute) {
  if (text == nullptr) return false;
  const char* colon = strchr(text, ':');
  if (colon == nullptr) return false;
  const int hLen = static_cast<int>(colon - text);
  if (hLen < 1 || hLen > 2 || strlen(colon + 1) != 2) return false;
  uint32_t h = 0;
  uint32_t m = 0;
  if (!digits(text, hLen, h) || !digits(colon + 1, 2, m) || h > 23 || m > 59) return false;
  hour = static_cast<uint8_t>(h);
  minute = static_cast<uint8_t>(m);
  return true;
}

bool parseDaysArg(const char* text, uint8_t& mask) {
  if (text == nullptr) return false;
  if (strcmp(text, "todos") == 0) {
    mask = ALL_DAYS_MASK;
    return true;
  }
  if (strcmp(text, "lv") == 0) {
    mask = 0x1F;
    return true;
  }
  if (strcmp(text, "sd") == 0) {
    mask = 0x60;
    return true;
  }
  uint32_t v = 0;
  if (!parseUint(text, ALL_DAYS_MASK, v) || v == 0) return false;
  mask = static_cast<uint8_t>(v);
  return true;
}

bool parseDate(const char* text, int32_t& year, uint8_t& month, uint8_t& day) {
  if (text == nullptr || strlen(text) != 10 || text[4] != '-' || text[7] != '-') return false;
  uint32_t y = 0;
  uint32_t m = 0;
  uint32_t d = 0;
  if (!digits(text, 4, y) || !digits(text + 5, 2, m) || !digits(text + 8, 2, d)) return false;
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(static_cast<int32_t>(y), static_cast<uint8_t>(m))) {
    return false;
  }
  year = static_cast<int32_t>(y);
  month = static_cast<uint8_t>(m);
  day = static_cast<uint8_t>(d);
  return true;
}

}  // namespace core
