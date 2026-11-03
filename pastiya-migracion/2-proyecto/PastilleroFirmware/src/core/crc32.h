#pragma once
#include <stddef.h>
#include <stdint.h>

// CRC-32 IEEE (el de zip/Ethernet: polinomio reflejado 0xEDB88320, inicio y final
// invertidos). Bit a bit, sin tabla: los datos son chicos (memoria RTC) y ahorra 1 KB de
// flash. Valor de control: crc32("123456789") = 0xCBF43926.
namespace core {

inline uint32_t crc32(const uint8_t* data, size_t len) {
  uint32_t crc = 0xFFFFFFFFu;
  for (size_t i = 0; i < len; i += 1) {
    crc ^= data[i];
    for (int bit = 0; bit < 8; bit += 1) crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
  }
  return ~crc;
}

}  // namespace core
