#include "core/config_draft.h"

#include <string.h>

#include "core/crc32.h"

namespace core {

namespace {

constexpr uint32_t DRAFT_MAGIC = 0x31524450u;  // "PDR1"
constexpr size_t HEADER = 24;
constexpr size_t CRC_OFFSET = DRAFT_BYTES - 4;
constexpr uint8_t F_TIME = 0x01;
constexpr uint8_t F_PARTIAL = 0x02;

void put16(uint8_t* p, uint16_t v) {
  p[0] = static_cast<uint8_t>(v);
  p[1] = static_cast<uint8_t>(v >> 8);
}
void put32(uint8_t* p, uint32_t v) {
  for (int i = 0; i < 4; i += 1) p[i] = static_cast<uint8_t>(v >> (8 * i));
}
uint16_t get16(const uint8_t* p) { return static_cast<uint16_t>(p[0] | (p[1] << 8)); }
uint32_t get32(const uint8_t* p) {
  uint32_t v = 0;
  for (int i = 3; i >= 0; i -= 1) v = (v << 8) | p[i];
  return v;
}

}  // namespace

bool sameAlarm(const Alarm& a, const Alarm& b) {
  return a.id == b.id && a.hour == b.hour && a.minute == b.minute && a.days == b.days && a.period == b.period &&
         a.active == b.active && strcmp(a.label, b.label) == 0;
}

bool buildDraft(const AlarmSet& original, const AlarmSet& edited, ConfigDraft& out) {
  out.upsertCount = 0;
  out.deleteCount = 0;
  for (uint8_t i = 0; i < edited.count; i += 1) {
    const Alarm& e = edited.alarms[i];
    const int idx = original.find(e.id);
    if (idx >= 0 && sameAlarm(original.alarms[idx], e)) continue;
    if (out.upsertCount >= DRAFT_MAX_UPSERTS) return false;
    out.upserts[out.upsertCount++] = e;
  }
  for (uint8_t i = 0; i < original.count; i += 1) {
    const uint16_t id = original.alarms[i].id;
    if (edited.find(id) >= 0) continue;
    if (out.deleteCount >= DRAFT_MAX_DELETES) return false;
    out.deletes[out.deleteCount++] = id;
  }
  return true;
}

void applyDraft(const AlarmSet& original, const ConfigDraft& draft, AlarmSet& out) {
  out = original;
  for (uint8_t i = 0; i < draft.deleteCount; i += 1) out.remove(draft.deletes[i]);
  for (uint8_t i = 0; i < draft.upsertCount; i += 1) {
    const Alarm& a = draft.upserts[i];
    if (!out.replace(a)) out.add(a);
  }
  out.sortByTime();
}

// Layout: magia(4) flags(1) altas(1) bajas(1) edicion rechazada(1) proximo id(2) anio(2) mes dia hora
// minuto(4) stagedAtMono(4) enteredUtc(4) | altas: id(2) hora(1) min(1) dias(1) periodo(1) largo(1)
// etiqueta | bajas: id(2) | ... | crc32 de todo lo anterior (ultimos 4 bytes).
bool encodeDraft(const ConfigDraft& d, uint8_t* out) {
  uint8_t buf[DRAFT_BYTES];
  memset(buf, 0, sizeof(buf));
  if (d.upsertCount > DRAFT_MAX_UPSERTS || d.deleteCount > DRAFT_MAX_DELETES) return false;
  put32(buf, DRAFT_MAGIC);
  buf[4] = static_cast<uint8_t>((d.timeStaged ? F_TIME : 0) | (d.partial ? F_PARTIAL : 0));
  buf[5] = d.upsertCount;
  buf[6] = d.deleteCount;
  buf[7] = d.reject;
  put16(buf + 8, d.nextProvisionalId);
  put16(buf + 10, static_cast<uint16_t>(d.time.year));
  buf[12] = d.time.month;
  buf[13] = d.time.day;
  buf[14] = d.time.hour;
  buf[15] = d.time.minute;
  put32(buf + 16, d.stagedAtMonoMs);
  put32(buf + 20, d.enteredUtc);
  size_t pos = HEADER;
  for (uint8_t i = 0; i < d.upsertCount; i += 1) {
    const Alarm& a = d.upserts[i];
    size_t len = 0;
    while (len < cfg::LABEL_MAX && a.label[len] != '\0') len += 1;
    if (pos + 7 + len > CRC_OFFSET) return false;
    put16(buf + pos, a.id);
    buf[pos + 2] = a.hour;
    buf[pos + 3] = a.minute;
    buf[pos + 4] = a.days;
    buf[pos + 5] = static_cast<uint8_t>((a.period & 0x7F) | (a.active ? 0x80 : 0));
    buf[pos + 6] = static_cast<uint8_t>(len);
    memcpy(buf + pos + 7, a.label, len);
    pos += 7 + len;
  }
  for (uint8_t i = 0; i < d.deleteCount; i += 1) {
    if (pos + 2 > CRC_OFFSET) return false;
    put16(buf + pos, d.deletes[i]);
    pos += 2;
  }
  put32(buf + CRC_OFFSET, crc32(buf, CRC_OFFSET));
  memcpy(out, buf, sizeof(buf));
  return true;
}

bool decodeDraft(const uint8_t* in, ConfigDraft& out) {
  out = ConfigDraft();
  if (in == nullptr || get32(in) != DRAFT_MAGIC || get32(in + CRC_OFFSET) != crc32(in, CRC_OFFSET)) return false;
  if (in[5] > DRAFT_MAX_UPSERTS || in[6] > DRAFT_MAX_DELETES) return false;
  out.timeStaged = (in[4] & F_TIME) != 0;
  out.partial = (in[4] & F_PARTIAL) != 0;
  out.reject = in[7];
  out.nextProvisionalId = get16(in + 8);
  out.time.year = static_cast<int32_t>(get16(in + 10));
  out.time.month = in[12];
  out.time.day = in[13];
  out.time.hour = in[14];
  out.time.minute = in[15];
  out.stagedAtMonoMs = get32(in + 16);
  out.enteredUtc = get32(in + 20);
  size_t pos = HEADER;
  for (uint8_t i = 0; i < in[5]; i += 1) {
    if (pos + 7 > CRC_OFFSET) return false;
    const uint8_t len = in[pos + 6];
    if (len > cfg::LABEL_MAX || pos + 7 + len > CRC_OFFSET) return false;
    Alarm a;
    a.id = get16(in + pos);
    a.hour = in[pos + 2];
    a.minute = in[pos + 3];
    a.days = in[pos + 4];
    a.period = static_cast<uint8_t>(in[pos + 5] & 0x7F);
    a.active = (in[pos + 5] & 0x80) != 0;
    memcpy(a.label, in + pos + 7, len);
    a.label[len] = '\0';
    out.upserts[out.upsertCount++] = a;
    pos += 7 + len;
  }
  for (uint8_t i = 0; i < in[6]; i += 1) {
    if (pos + 2 > CRC_OFFSET) return false;
    out.deletes[out.deleteCount++] = get16(in + pos);
    pos += 2;
  }
  return true;
}

}  // namespace core
