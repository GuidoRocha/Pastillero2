#include "hal/rtc_mem.h"

#include <Arduino.h>

#include <string.h>

#include "core/config_draft.h"
#include "core/snapshot_codec.h"
#include "core/wake_state.h"

extern "C" {
#include "user_interface.h"
}

namespace hal {

static_assert(core::SNAPSHOT_AREA_BYTES % 4 == 0 && core::WAKE_STATE_BYTES % 4 == 0 &&
                  core::DRAFT_BYTES % 4 == 0,
              "la memoria RTC va por palabras");
static_assert(RTC_BLOCK_SNAPSHOT + core::SNAPSHOT_AREA_BYTES / 4 <= RTC_BLOCK_WAKE,
              "la alarma en curso pisaria el estado");
static_assert(RTC_BLOCK_WAKE + core::WAKE_STATE_BYTES / 4 <= RTC_BLOCK_DRAFT, "el estado pisaria el borrador");
static_assert(RTC_BLOCK_DRAFT + core::DRAFT_BYTES / 4 <= 192, "fuera de la memoria RTC");

namespace {
// El SDK copia por palabras: buffer alineado a 4, del tamano del area mas grande.
uint32_t scratch[core::DRAFT_BYTES / 4];
static_assert(sizeof(scratch) >= core::SNAPSHOT_AREA_BYTES && sizeof(scratch) >= core::WAKE_STATE_BYTES,
              "el buffer tiene que alcanzar para todas las areas");
}  // namespace

bool rtcRead(uint8_t block, void* out, size_t len) {
  if (len % 4 != 0 || len > sizeof(scratch)) return false;
  if (!system_rtc_mem_read(block, scratch, static_cast<uint16>(len))) return false;
  memcpy(out, scratch, len);
  return true;
}

bool rtcWrite(uint8_t block, const void* in, size_t len) {
  if (len % 4 != 0 || len > sizeof(scratch)) return false;
  memcpy(scratch, in, len);
  return system_rtc_mem_write(block, scratch, static_cast<uint16>(len));
}

}  // namespace hal
