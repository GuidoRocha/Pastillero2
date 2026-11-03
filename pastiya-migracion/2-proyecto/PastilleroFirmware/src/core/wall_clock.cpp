#include "core/wall_clock.h"

#include <string.h>

#include "core/crc32.h"

namespace core {

namespace {

constexpr uint32_t CLOCK_MAGIC = 0x4B4C4350u;  // "PCLK"
constexpr uint8_t CLOCK_VERSION = 1;
// El registro se guarda cada segundo despierto y antes de cada tramo de sueno (<= 60 s): un
// hueco legitimo es de segundos. Con la calibracion real (~6,4 us por tick) un uint32 de ticks
// cubre ~7,6 h, asi que un tope de horas nunca saltaria: 3 min ataja que el contador haya
// vuelto a cero (la resta da la vuelta) o que no lo haya hecho tras el pin RST.
constexpr uint64_t MAX_RESTORE_GAP_MS = 180000ull;
// 2024-01-01: una hora anterior no es real.
constexpr uint64_t MIN_PLAUSIBLE_EPOCH_MS = 1704067200ull * 1000ull;

void put16(uint8_t* p, uint16_t v) {
  p[0] = static_cast<uint8_t>(v);
  p[1] = static_cast<uint8_t>(v >> 8);
}
void put32(uint8_t* p, uint32_t v) {
  for (int i = 0; i < 4; i += 1) p[i] = static_cast<uint8_t>(v >> (8 * i));
}
void put64(uint8_t* p, uint64_t v) {
  for (int i = 0; i < 8; i += 1) p[i] = static_cast<uint8_t>(v >> (8 * i));
}
uint16_t get16(const uint8_t* p) { return static_cast<uint16_t>(p[0] | (p[1] << 8)); }
uint32_t get32(const uint8_t* p) {
  uint32_t v = 0;
  for (int i = 3; i >= 0; i -= 1) v = (v << 8) | p[i];
  return v;
}
uint64_t get64(const uint8_t* p) {
  uint64_t v = 0;
  for (int i = 7; i >= 0; i -= 1) v = (v << 8) | p[i];
  return v;
}

}  // namespace

void WallClock::set(uint64_t epochMs, uint32_t nowMillis) {
  rebase(nowMillis);
  baseMs_ = epochMs;
  valid_ = true;
}

void WallClock::addSleep(uint32_t sleptMs) {
  baseMs_ += sleptMs;
  monoBaseMs_ += sleptMs;
}

void WallClock::rebase(uint32_t nowMillis) {
  const uint32_t awake = nowMillis - anchor_;
  baseMs_ += awake;
  monoBaseMs_ += awake;
  anchor_ = nowMillis;
}

uint64_t WallClock::nowMs(uint32_t nowMillis) const {
  if (!valid_) return 0;
  return baseMs_ + static_cast<uint32_t>(nowMillis - anchor_);
}

uint32_t WallClock::nowUtc(uint32_t nowMillis) const {
  return static_cast<uint32_t>(nowMs(nowMillis) / 1000u);
}

uint64_t WallClock::monotonicMs(uint32_t nowMillis) const {
  return monoBaseMs_ + static_cast<uint32_t>(nowMillis - anchor_);
}

// Layout fijo little endian: magia(4) version(1) flags(1) cursorId(2) epochMs(8)
// rtcTicks(4) cursorUtc(4) reservado(4) crc32(4) = 32 bytes.
void encodeClockRecord(const ClockRecord& record, uint8_t* out) {
  memset(out, 0, CLOCK_RECORD_BYTES);
  put32(out + 0, CLOCK_MAGIC);
  out[4] = CLOCK_VERSION;
  out[5] = record.valid ? 1 : 0;
  put16(out + 6, record.cursorId);
  put64(out + 8, record.epochMs);
  put32(out + 16, record.rtcTicks);
  put32(out + 20, record.cursorUtc);
  put32(out + 28, crc32(out, 28));
}

bool decodeClockRecord(const uint8_t* in, ClockRecord& out) {
  out = ClockRecord();
  if (get32(in + 0) != CLOCK_MAGIC || in[4] != CLOCK_VERSION || (in[5] & ~1u) != 0) return false;
  if (get32(in + 28) != crc32(in, 28)) return false;
  out.valid = in[5] == 1;
  out.cursorId = get16(in + 6);
  out.epochMs = get64(in + 8);
  out.rtcTicks = get32(in + 16);
  out.cursorUtc = get32(in + 20);
  return true;
}

uint64_t restoreEpochMs(const ClockRecord& record, uint32_t rtcNow, uint32_t caliQ12,
                        bool rtcKeptCounting) {
  if (!record.valid || record.epochMs < MIN_PLAUSIBLE_EPOCH_MS || caliQ12 == 0) return 0;
  const uint32_t ticks = rtcKeptCounting ? rtcNow - record.rtcTicks : rtcNow;
  const uint64_t gapMs = rtcTicksToUs(ticks, caliQ12) / 1000u;
  if (gapMs > MAX_RESTORE_GAP_MS) return 0;
  return record.epochMs + gapMs;
}

}  // namespace core
