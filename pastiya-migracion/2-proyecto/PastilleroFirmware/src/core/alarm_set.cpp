#include "core/alarm_set.h"

#include <stdio.h>
#include <string.h>

#include <ArduinoJson.h>

#include "core/days.h"

namespace core {

namespace {

// Escritor acotado: si algo no entra, `ok` queda en false y el resultado es 0.
struct Writer {
  char* out;
  size_t cap;
  size_t len = 0;
  bool ok = true;

  Writer(char* o, size_t c) : out(o), cap(c) {
    if (out == nullptr || cap == 0) ok = false;
  }
  void raw(const char* s) {
    if (!ok) return;
    const size_t n = strlen(s);
    if (len + n + 1 > cap) {
      ok = false;
      return;
    }
    memcpy(out + len, s, n);
    len += n;
    out[len] = '\0';
  }
  void fmt(const char* f, unsigned long a) {
    char buf[64];
    const int n = snprintf(buf, sizeof(buf), f, a);
    if (n < 0 || static_cast<size_t>(n) >= sizeof(buf)) {
      ok = false;
      return;
    }
    raw(buf);
  }
  void str(const char* s) {  // string JSON escapado (las etiquetas ya son ASCII imprimible)
    raw("\"");
    for (const char* p = s; ok && *p != '\0'; p += 1) {
      char esc[3] = {*p, '\0', '\0'};
      if (*p == '"' || *p == '\\') {
        esc[0] = '\\';
        esc[1] = *p;
      }
      raw(esc);
    }
    raw("\"");
  }
  size_t done() const { return ok ? len : 0; }
};

bool validAlarm(const Alarm& a) {
  return a.id >= 1 && a.id <= 32767 && a.hour <= 23 && a.minute <= 59 && isValidDaysMask(a.days) &&
         a.period <= 1;
}

void writeAlarmArray(Writer& w, const AlarmSet& set) {
  w.raw("[");
  bool first = true;
  for (uint8_t i = 0; i < set.count; i += 1) {
    const Alarm& a = set.alarms[i];
    if (!a.active || !validAlarm(a)) continue;
    if (!first) w.raw(",");
    first = false;
    char hhmm[8];
    snprintf(hhmm, sizeof(hhmm), "%02u:%02u", static_cast<unsigned>(a.hour), static_cast<unsigned>(a.minute));
    w.fmt("{\"i\":%lu,\"t\":\"", a.id);
    w.raw(hhmm);
    w.fmt("\",\"d\":%lu", a.days);
    w.fmt(",\"p\":%lu,\"n\":", a.period);
    char label[cfg::LABEL_MAX + 1];
    sanitizeLabel(a.label, label);
    w.str(label);
    w.raw(",\"a\":1}");
  }
  w.raw("]");
}

bool parseHhMmField(const char* t, uint8_t& h, uint8_t& m) {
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

}  // namespace

int AlarmSet::find(uint16_t id) const {
  for (uint8_t i = 0; i < count; i += 1) {
    if (alarms[i].id == id) return i;
  }
  return -1;
}

bool AlarmSet::add(const Alarm& alarm) {
  if (count >= cfg::MAX_ALARMS || find(alarm.id) >= 0) return false;
  alarms[count] = alarm;
  count += 1;
  return true;
}

bool AlarmSet::remove(uint16_t id) {
  const int idx = find(id);
  if (idx < 0) return false;
  for (uint8_t i = static_cast<uint8_t>(idx); i + 1 < count; i += 1) alarms[i] = alarms[i + 1];
  count -= 1;
  alarms[count] = Alarm();
  return true;
}

bool AlarmSet::replace(const Alarm& alarm) {
  const int idx = find(alarm.id);
  if (idx < 0) return false;
  alarms[idx] = alarm;
  return true;
}

void AlarmSet::sortByTime() {
  // Insercion: a lo sumo 32 elementos.
  for (uint8_t i = 1; i < count; i += 1) {
    const Alarm key = alarms[i];
    const uint32_t k = static_cast<uint32_t>(key.hour) * 60u + key.minute;
    int j = static_cast<int>(i) - 1;
    while (j >= 0) {
      const Alarm& o = alarms[j];
      const uint32_t ko = static_cast<uint32_t>(o.hour) * 60u + o.minute;
      if (ko < k || (ko == k && o.id <= key.id)) break;
      alarms[j + 1] = alarms[j];
      j -= 1;
    }
    alarms[j + 1] = key;
  }
}

uint8_t AlarmSet::activeCount() const {
  uint8_t n = 0;
  for (uint8_t i = 0; i < count; i += 1) {
    if (alarms[i].active) n += 1;
  }
  return n;
}

void sanitizeLabel(const char* in, char* out) {
  size_t n = 0;
  if (in != nullptr) {
    // Sin espacios al principio.
    while (*in == ' ') in += 1;
    for (const char* p = in; *p != '\0' && n < cfg::LABEL_MAX; p += 1) {
      const unsigned char c = static_cast<unsigned char>(*p);
      if (c >= 0x20 && c <= 0x7E) out[n++] = static_cast<char>(c);
    }
  }
  while (n > 0 && out[n - 1] == ' ') n -= 1;
  out[n] = '\0';
  if (n == 0) {
    memcpy(out, DEFAULT_LABEL, sizeof(DEFAULT_LABEL));
  }
}

uint8_t defaultPeriod(uint8_t hour) { return hour >= 18 || hour < 5 ? 1 : 0; }

uint16_t freeProvisionalId(const AlarmSet& set, uint16_t from) {
  uint32_t next = from < cfg::PROVISIONAL_ID_START ? cfg::PROVISIONAL_ID_START : from;
  for (uint8_t i = 0; i < set.count; i += 1) {
    const uint16_t id = set.alarms[i].id;
    if (id >= cfg::PROVISIONAL_ID_START && id + 1u > next) next = id + 1u;
  }
  return next > 65535u ? 65535u : static_cast<uint16_t>(next);
}

bool hasProvisionalIds(const AlarmSet& set) {
  for (uint8_t i = 0; i < set.count; i += 1) {
    if (set.alarms[i].id >= cfg::PROVISIONAL_ID_START) return true;
  }
  return false;
}

bool conflictsWith(const AlarmSet& set, const Alarm& candidate, uint16_t ignoreId) {
  if (!candidate.active) return false;
  for (uint8_t i = 0; i < set.count; i += 1) {
    const Alarm& a = set.alarms[i];
    if (a.id == ignoreId || !a.active) continue;
    if (a.hour == candidate.hour && a.minute == candidate.minute && (a.days & candidate.days) != 0) {
      return true;
    }
  }
  return false;
}

size_t writeAlarmsFile(const AlarmSet& set, char* out, size_t cap) {
  Writer w(out, cap);
  if (set.version == VERSION_UNSYNCED) {
    w.raw("{\"v\":-1,\"alarms\":");
  } else {
    w.fmt("{\"v\":%lu,\"alarms\":", static_cast<unsigned long>(set.version > 0 ? set.version : 0));
  }
  writeAlarmArray(w, set);
  w.raw("}");
  return w.done();
}

AlarmsParse parseAlarmsFile(const char* json, size_t len, JsonArena& arena, AlarmSet& out) {
  out = AlarmSet();
  arena.reset();
  JsonDocument doc(&arena);
  const DeserializationError err = deserializeJson(doc, json, len);
  if (err == DeserializationError::NoMemory) return AlarmsParse::NoMemory;
  if (err) return AlarmsParse::InvalidJson;
  if (!doc["v"].is<int32_t>() || !doc["alarms"].is<JsonArrayConst>()) return AlarmsParse::BadShape;
  out.version = doc["v"].as<int32_t>();
  for (JsonObjectConst o : doc["alarms"].as<JsonArrayConst>()) {
    Alarm a;
    if (!o["i"].is<uint16_t>() || !o["d"].is<uint8_t>()) continue;
    a.id = o["i"].as<uint16_t>();
    a.days = o["d"].as<uint8_t>();
    a.period = o["p"].is<uint8_t>() ? o["p"].as<uint8_t>() : 0;
    a.active = !o["a"].is<int>() || o["a"].as<int>() != 0;
    if (!parseHhMmField(o["t"].as<const char*>(), a.hour, a.minute)) continue;
    sanitizeLabel(o["n"].as<const char*>(), a.label);
    if (!a.active || !validAlarm(a)) continue;
    if (!out.add(a)) break;  // lleno: el resto no entra
  }
  return AlarmsParse::Ok;
}

size_t writeLocalChangeEvent(const char* id, uint32_t ts, int32_t baseV, const AlarmSet& set,
                             char* out, size_t cap) {
  if (id == nullptr || id[0] == '\0') return 0;
  for (const char* p = id; *p != '\0'; p += 1) {
    const bool okChar = (*p >= 'A' && *p <= 'Z') || (*p >= '0' && *p <= '9') || *p == '-';
    if (!okChar) return 0;
  }
  if (baseV < 0) return 0;
  Writer w(out, cap);
  w.raw("{\"id\":\"");
  w.raw(id);
  w.fmt("\",\"type\":\"local_change\",\"ts\":%lu", ts);
  w.fmt(",\"base_v\":%lu,\"alarms\":", static_cast<unsigned long>(baseV));
  writeAlarmArray(w, set);
  w.raw("}");
  return w.done();
}

}  // namespace core
