#include "core/canonical.h"

#include <stdio.h>
#include <string.h>

namespace core {

static bool isLowerHexChar(char c) { return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'); }

bool isLowerHex(const char* value, size_t expectedLen) {
  if (value == nullptr || strlen(value) != expectedLen) return false;
  for (size_t i = 0; i < expectedLen; i += 1) {
    if (!isLowerHexChar(value[i])) return false;
  }
  return true;
}

bool isValidNonceHex(const char* nonce) { return isLowerHex(nonce, NONCE_HEX_LEN); }

bool toLowerHex(const uint8_t* bytes, size_t len, char* out, size_t cap) {
  if (bytes == nullptr || out == nullptr || cap < len * 2 + 1) return false;
  static const char digits[] = "0123456789abcdef";
  for (size_t i = 0; i < len; i += 1) {
    out[i * 2] = digits[bytes[i] >> 4];
    out[i * 2 + 1] = digits[bytes[i] & 0x0F];
  }
  out[len * 2] = '\0';
  return true;
}

bool nonceFromBytes(const uint8_t* bytes16, char* out, size_t cap) {
  return toLowerHex(bytes16, 16, out, cap);
}

static bool isUpperMethod(const char* method) {
  if (method == nullptr || *method == '\0' || strlen(method) > 8) return false;
  for (const char* p = method; *p != '\0'; p += 1) {
    if (*p < 'A' || *p > 'Z') return false;
  }
  return true;
}

bool buildCanonical(const char* method, const char* path, uint32_t timestamp, const char* nonceHex,
                    const char* bodySha256Hex, char* out, size_t cap) {
  if (!isUpperMethod(method) || path == nullptr || path[0] != '/' || strchr(path, '?') != nullptr ||
      strchr(path, '#') != nullptr || strlen(path) > 64) {
    return false;
  }
  if (!isValidNonceHex(nonceHex) || !isLowerHex(bodySha256Hex, SHA256_HEX_LEN) || out == nullptr) {
    return false;
  }
  const int written = snprintf(out, cap, "%s\n%s\n%lu\n%s\n%s", method, path,
                               static_cast<unsigned long>(timestamp), nonceHex, bodySha256Hex);
  return written > 0 && static_cast<size_t>(written) < cap;
}

}  // namespace core
