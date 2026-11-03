#include "core/history_log.h"

#include <stdio.h>
#include <string.h>

#include "core/alarm_set.h"
#include "core/display_text.h"

namespace core {

namespace {

// Busca `"key":` dentro de [line, line+len) y devuelve el puntero al valor.
const char* findKey(const char* line, size_t len, const char* key) {
  char pattern[8];
  snprintf(pattern, sizeof(pattern), "\"%s\":", key);
  const size_t k = strlen(pattern);
  for (size_t i = 0; i + k <= len; i += 1) {
    if (memcmp(line + i, pattern, k) == 0) return line + i + k;
  }
  return nullptr;
}

bool readUint(const char* p, const char* end, uint32_t& out) {
  if (p == nullptr || p >= end || *p < '0' || *p > '9') return false;
  uint64_t v = 0;
  while (p < end && *p >= '0' && *p <= '9') {
    v = v * 10u + static_cast<uint64_t>(*p - '0');
    if (v > UINT32_MAX) return false;
    p += 1;
  }
  out = static_cast<uint32_t>(v);
  return true;
}

bool readString(const char* p, const char* end, char* out, size_t cap) {
  if (p == nullptr || p >= end || *p != '"') return false;
  p += 1;
  size_t n = 0;
  while (p < end && *p != '"') {
    char c = *p;
    if (c == '\\') {
      p += 1;
      if (p >= end) return false;
      c = *p;
    }
    if (n + 1 < cap) out[n++] = c;
    p += 1;
  }
  if (p >= end) return false;  // sin comilla de cierre: linea cortada
  out[n] = '\0';
  return true;
}

void dayTime(uint32_t utc, int32_t tz, char* out, size_t cap) {
  const LocalDateTime t = toLocal(utc, tz);
  snprintf(out, cap, "%s %02u:%02u", dayAbbr(t.weekday), static_cast<unsigned>(t.hour),
           static_cast<unsigned>(t.minute));
}

}  // namespace

const HistoryEntry& HistoryLog::newest(uint8_t index) const {
  static const HistoryEntry EMPTY;
  if (index >= count_) return EMPTY;
  return items_[count_ - 1 - index];
}

bool HistoryLog::record(const HistoryEntry& entry) {
  for (uint8_t i = 0; i < count_; i += 1) {
    HistoryEntry& e = items_[i];
    if (e.scheduledUtc != entry.scheduledUtc || e.alarmId != entry.alarmId) continue;
    if (e.takenUtc == entry.takenUtc && strcmp(e.label, entry.label) == 0) return false;
    // Una toma ya confirmada no vuelve a "no tomada" (p. ej. un reinicio que reanuda).
    if (e.taken() && !entry.taken()) return false;
    e = entry;
    return true;
  }
  if (count_ == HISTORY_MAX) {
    for (uint8_t i = 1; i < HISTORY_MAX; i += 1) items_[i - 1] = items_[i];
    count_ -= 1;
  }
  items_[count_] = entry;
  count_ += 1;
  return true;
}

size_t HistoryLog::write(char* out, size_t cap) const {
  if (out == nullptr || cap == 0) return 0;
  size_t len = 0;
  out[0] = '\0';
  for (uint8_t i = 0; i < count_; i += 1) {
    char line[HISTORY_LINE_MAX];
    const size_t n = historyLine(items_[i], line, sizeof(line));
    if (n == 0) continue;
    if (len + n + 2 > cap) return 0;
    memcpy(out + len, line, n);
    len += n;
    out[len++] = '\n';
    out[len] = '\0';
  }
  return len;
}

void HistoryLog::parse(const char* text, size_t len) {
  clear();
  if (text == nullptr) return;
  size_t start = 0;
  for (size_t i = 0; i <= len; i += 1) {
    if (i < len && text[i] != '\n') continue;
    HistoryEntry e;
    if (i > start && parseHistoryLine(text + start, i - start, e)) record(e);
    start = i + 1;
  }
}

size_t historyLine(const HistoryEntry& entry, char* out, size_t cap) {
  if (out == nullptr || cap == 0 || entry.scheduledUtc == 0) return 0;
  char label[cfg::LABEL_MAX + 1];
  sanitizeLabel(entry.label, label);
  char escaped[2 * cfg::LABEL_MAX + 1];
  size_t n = 0;
  for (const char* p = label; *p != '\0'; p += 1) {
    if (*p == '"' || *p == '\\') escaped[n++] = '\\';
    escaped[n++] = *p;
  }
  escaped[n] = '\0';
  const int w = snprintf(out, cap, "{\"s\":%lu,\"t\":%lu,\"i\":%u,\"n\":\"%s\"}",
                         static_cast<unsigned long>(entry.scheduledUtc), static_cast<unsigned long>(entry.takenUtc),
                         static_cast<unsigned>(entry.alarmId), escaped);
  if (w <= 0 || static_cast<size_t>(w) >= cap) return 0;
  return static_cast<size_t>(w);
}

bool parseHistoryLine(const char* line, size_t len, HistoryEntry& out) {
  out = HistoryEntry();
  if (line == nullptr || len < 2 || line[0] != '{') return false;
  const char* end = line + len;
  uint32_t s = 0;
  uint32_t t = 0;
  uint32_t id = 0;
  if (!readUint(findKey(line, len, "s"), end, s) || s == 0) return false;
  if (!readUint(findKey(line, len, "t"), end, t)) return false;
  if (!readUint(findKey(line, len, "i"), end, id) || id > 65535) return false;
  char label[cfg::LABEL_MAX + 1];
  if (!readString(findKey(line, len, "n"), end, label, sizeof(label))) return false;
  out.scheduledUtc = s;
  out.takenUtc = t;
  out.alarmId = static_cast<uint16_t>(id);
  sanitizeLabel(label, out.label);
  return true;
}

void historyRows(const HistoryEntry& entry, int32_t tz, char* row0, char* row1, size_t cap) {
  const LocalDateTime at = toLocal(entry.scheduledUtc, tz);
  char buf[48];
  snprintf(buf, sizeof(buf), "%s %02u/%02u %02u:%02u", dayAbbr(at.weekday), static_cast<unsigned>(at.date.day),
           static_cast<unsigned>(at.date.month), static_cast<unsigned>(at.hour), static_cast<unsigned>(at.minute));
  snprintf(row0, cap, "%.16s", buf);
  if (entry.taken()) {
    const LocalDateTime tk = toLocal(entry.takenUtc, tz);
    snprintf(buf, sizeof(buf), "OK %02u:%02u %s", static_cast<unsigned>(tk.hour), static_cast<unsigned>(tk.minute),
             entry.label);
  } else {
    snprintf(buf, sizeof(buf), entry.label[0] != '\0' ? "NO TOMADA %s" : "NO TOMADA", entry.label);
  }
  snprintf(row1, cap, "%.16s", buf);
}

void lastDoseRow(const HistoryEntry& entry, int32_t tz, char* out, size_t cap) {
  char dt[16];
  dayTime(entry.taken() ? entry.takenUtc : entry.scheduledUtc, tz, dt, sizeof(dt));
  char buf[32];
  // "Tomo Mi 08:03" (hora real) / "No tomo Mi 08:00" (programada): sin abreviaturas (28/10).
  snprintf(buf, sizeof(buf), "%s %s", entry.taken() ? "Tomo" : "No tomo", dt);
  snprintf(out, cap, "%.16s", buf);
}

}  // namespace core
