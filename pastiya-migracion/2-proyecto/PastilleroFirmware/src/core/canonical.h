#pragma once
#include <stddef.h>
#include <stdint.h>

// String canonico de la firma HMAC (docs/contract/0017-detalles-de-hmac.md):
//   METHOD "\n" PATH "\n" TIMESTAMP "\n" NONCE "\n" sha256hex(BODY)
// Aca no hay criptografia: solo el armado exacto del string y las validaciones de
// formato. El SHA-256/HMAC lo hace BearSSL en el chip (src/net, F2) y una
// implementacion portable en los tests nativos, ambos contra los mismos vectores.
namespace core {

constexpr size_t NONCE_HEX_LEN = 32;   // 16 bytes en hex minuscula
constexpr size_t SHA256_HEX_LEN = 64;
constexpr size_t SIGNATURE_HEX_LEN = 64;
constexpr size_t CANONICAL_MAX = 8 + 1 + 64 + 1 + 10 + 1 + NONCE_HEX_LEN + 1 + SHA256_HEX_LEN + 1;

// Exactamente 32 caracteres [0-9a-f] (ADR 0017): cualquier otra cosa es 401.
bool isValidNonceHex(const char* nonce);
bool isLowerHex(const char* value, size_t expectedLen);

// 16 bytes aleatorios -> 32 hex minuscula en `out` (cap >= 33).
bool nonceFromBytes(const uint8_t* bytes16, char* out, size_t cap);

// Arma el string canonico. `timestamp` se escribe en decimal sin ceros a la izquierda.
// false si el buffer no alcanza, el nonce o el sha256 no tienen la forma exacta, o el
// path no empieza con '/' o trae query string.
bool buildCanonical(const char* method, const char* path, uint32_t timestamp, const char* nonceHex,
                    const char* bodySha256Hex, char* out, size_t cap);

// Hex minuscula de `len` bytes; cap >= 2*len + 1.
bool toLowerHex(const uint8_t* bytes, size_t len, char* out, size_t cap);

}  // namespace core
