#pragma once
#include <stddef.h>
#include <stdint.h>

// Memoria RTC del chip (512 bytes en bloques de 4; sobrevive a los reinicios por software,
// watchdog y pin RST, no a un corte de energia). Bloques del SDK: 0..63 son del sistema;
// 64..191 del usuario. Los primeros 32 de usuario (64..95, 128 bytes) los usa eboot para el
// comando de OTA (cores/esp8266/eboot_command.h, struct de 32 palabras): no se tocan. Mapa
// (ADR 0004 y 0005):
//   96..119  alarma en curso: dos ranuras de core/snapshot_codec (96 bytes)
//   120..137 estado y causa del arranque: core/wake_state (72 bytes, version 3 = light sleep +
//            sync y reconexion rapida, ADR 0006)
//   138..191 borrador del modo de configuracion: core/config_draft (216 bytes)
namespace hal {

constexpr uint8_t RTC_BLOCK_SNAPSHOT = 96;
constexpr uint8_t RTC_BLOCK_WAKE = 120;
constexpr uint8_t RTC_BLOCK_DRAFT = 138;

bool rtcRead(uint8_t block, void* out, size_t len);    // len multiplo de 4
bool rtcWrite(uint8_t block, const void* in, size_t len);

}  // namespace hal
