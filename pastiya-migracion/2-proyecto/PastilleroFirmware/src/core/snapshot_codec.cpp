#include "core/snapshot_codec.h"

#include <string.h>

#include "core/crc32.h"

namespace core {

namespace {

// Layout fijo, little endian (no un memcpy del struct: el padding cambia entre compiladores).
//  0 magic 'PBA1' | 4 generacion | 8 flags | 9 queued | 10 localId | 12 dia | 13 periodo
// 14 scheduledAt | 18 startedAt | 22 confirmedAt | 26 startedId | 32 missedId
// 38 confirmedId | 44 crc32 de los bytes 0..43. 'PBA2': la ranura de 52 bytes ('PBA1', con
// 4 reservados) no se lee (ADR 0006).
const uint8_t kMagic[4] = {'P', 'B', 'A', '2'};
constexpr size_t kCrcOffset = SNAPSHOT_SLOT_BYTES - 4;
constexpr uint8_t kInProgress = 0x01;
constexpr uint8_t kMissedSent = 0x02;
constexpr uint8_t kConfirmed = 0x04;

void put16(uint8_t* p, uint16_t v) {
  p[0] = static_cast<uint8_t>(v);
  p[1] = static_cast<uint8_t>(v >> 8);
}

void put32(uint8_t* p, uint32_t v) {
  for (int i = 0; i < 4; i += 1) p[i] = static_cast<uint8_t>(v >> (8 * i));
}

uint16_t get16(const uint8_t* p) { return static_cast<uint16_t>(p[0] | (p[1] << 8)); }

uint32_t get32(const uint8_t* p) {
  return static_cast<uint32_t>(p[0]) | (static_cast<uint32_t>(p[1]) << 8) |
         (static_cast<uint32_t>(p[2]) << 16) | (static_cast<uint32_t>(p[3]) << 24);
}

void putRef(uint8_t* p, const EventRef& ref) {
  put32(p, ref.boot);
  put16(p + 4, ref.seq);
}

EventRef getRef(const uint8_t* p) {
  EventRef ref;
  ref.boot = get32(p);
  ref.seq = get16(p + 4);
  return ref;
}

bool decodeSlot(const uint8_t* slot, AlarmSnapshot& out, uint32_t& generation) {
  if (memcmp(slot, kMagic, sizeof(kMagic)) != 0) return false;
  if (crc32(slot, kCrcOffset) != get32(slot + kCrcOffset)) return false;
  generation = get32(slot + 4);
  AlarmSnapshot s;
  const uint8_t flags = slot[8];
  s.inProgress = (flags & kInProgress) != 0;
  s.missedSent = (flags & kMissedSent) != 0;
  s.confirmed = (flags & kConfirmed) != 0;
  s.queued = slot[9];
  s.localId = get16(slot + 10);
  s.dayIndex = slot[12];
  s.period = slot[13];
  s.scheduledAtUtc = get32(slot + 14);
  s.startedAtUtc = get32(slot + 18);
  s.confirmedAtUtc = get32(slot + 22);
  s.startedId = getRef(slot + 26);
  s.missedId = getRef(slot + 32);
  s.confirmedId = getRef(slot + 38);
  out = s;
  return true;
}

}  // namespace

bool decodeSnapshotArea(const uint8_t* area, AlarmSnapshot& out, SnapshotCursor& cursor) {
  out = AlarmSnapshot();
  cursor = SnapshotCursor();
  if (area == nullptr) return false;
  AlarmSnapshot a;
  AlarmSnapshot b;
  uint32_t genA = 0;
  uint32_t genB = 0;
  const bool okA = decodeSlot(area, a, genA);
  const bool okB = decodeSlot(area + SNAPSHOT_SLOT_BYTES, b, genB);
  if (!okA && !okB) return false;
  if (okA && (!okB || genA > genB)) {
    out = a;
    cursor.generation = genA;
    cursor.activeSlot = 0;
  } else {
    out = b;
    cursor.generation = genB;
    cursor.activeSlot = 1;
  }
  return true;
}

uint8_t encodeSnapshotSlot(const AlarmSnapshot& snapshot, SnapshotCursor& cursor,
                           uint8_t* slotBytes) {
  cursor.generation += 1;
  cursor.activeSlot = cursor.activeSlot == 0 ? 1 : 0;
  uint8_t* s = slotBytes;
  memset(s, 0, SNAPSHOT_SLOT_BYTES);
  memcpy(s, kMagic, sizeof(kMagic));
  put32(s + 4, cursor.generation);
  s[8] = static_cast<uint8_t>((snapshot.inProgress ? kInProgress : 0) |
                              (snapshot.missedSent ? kMissedSent : 0) |
                              (snapshot.confirmed ? kConfirmed : 0));
  s[9] = snapshot.queued;
  put16(s + 10, snapshot.localId);
  s[12] = snapshot.dayIndex;
  s[13] = snapshot.period;
  put32(s + 14, snapshot.scheduledAtUtc);
  put32(s + 18, snapshot.startedAtUtc);
  put32(s + 22, snapshot.confirmedAtUtc);
  putRef(s + 26, snapshot.startedId);
  putRef(s + 32, snapshot.missedId);
  putRef(s + 38, snapshot.confirmedId);
  put32(s + kCrcOffset, crc32(s, kCrcOffset));
  return cursor.activeSlot;
}

}  // namespace core
