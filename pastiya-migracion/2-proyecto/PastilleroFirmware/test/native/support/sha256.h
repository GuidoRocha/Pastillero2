#pragma once
// SHA-256 y HMAC-SHA256 portables, SOLO para los tests nativos (header-only: lo usan test_core y
// test_sync): verifican los vectores del contrato de punta a punta sin BearSSL. En el chip la
// firma la hace BearSSL (src/net/device_client.cpp) con la misma core::signRequest.
#include <stddef.h>
#include <stdint.h>

#include <string.h>

// Implementacion compacta y directa de FIPS 180-4 (SHA-256) y RFC 2104 (HMAC), solo para
// los tests nativos. Sin optimizaciones: claridad antes que velocidad.
namespace testsupport {

namespace detail {

constexpr uint32_t K[64] = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};

inline uint32_t rotr(uint32_t x, uint32_t n) { return (x >> n) | (x << (32 - n)); }

struct State {
  uint32_t h[8];
  uint8_t block[64];
  size_t blockLen;
  uint64_t totalLen;
};

inline void init(State& s) {
  const uint32_t iv[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                          0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
  memcpy(s.h, iv, sizeof(iv));
  s.blockLen = 0;
  s.totalLen = 0;
}

inline void compress(State& s) {
  uint32_t w[64];
  for (int i = 0; i < 16; i += 1) {
    w[i] = (static_cast<uint32_t>(s.block[i * 4]) << 24) |
           (static_cast<uint32_t>(s.block[i * 4 + 1]) << 16) |
           (static_cast<uint32_t>(s.block[i * 4 + 2]) << 8) | s.block[i * 4 + 3];
  }
  for (int i = 16; i < 64; i += 1) {
    const uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
    const uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
    w[i] = w[i - 16] + s0 + w[i - 7] + s1;
  }
  uint32_t a = s.h[0], b = s.h[1], c = s.h[2], d = s.h[3];
  uint32_t e = s.h[4], f = s.h[5], g = s.h[6], h = s.h[7];
  for (int i = 0; i < 64; i += 1) {
    const uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const uint32_t ch = (e & f) ^ (~e & g);
    const uint32_t t1 = h + S1 + ch + K[i] + w[i];
    const uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
    const uint32_t t2 = S0 + maj;
    h = g;
    g = f;
    f = e;
    e = d + t1;
    d = c;
    c = b;
    b = a;
    a = t1 + t2;
  }
  s.h[0] += a; s.h[1] += b; s.h[2] += c; s.h[3] += d;
  s.h[4] += e; s.h[5] += f; s.h[6] += g; s.h[7] += h;
}

inline void update(State& s, const uint8_t* data, size_t len) {
  for (size_t i = 0; i < len; i += 1) {
    s.block[s.blockLen++] = data[i];
    if (s.blockLen == 64) {
      compress(s);
      s.blockLen = 0;
    }
  }
  s.totalLen += len;
}

inline void finish(State& s, uint8_t out[32]) {
  const uint64_t bits = s.totalLen * 8;
  const uint8_t pad = 0x80;
  update(s, &pad, 1);
  const uint8_t zero = 0;
  while (s.blockLen != 56) update(s, &zero, 1);
  uint8_t lenBytes[8];
  for (int i = 0; i < 8; i += 1) lenBytes[i] = static_cast<uint8_t>(bits >> (56 - i * 8));
  // update() ya conto los bytes del padding: no importa, totalLen no se vuelve a usar.
  for (int i = 0; i < 8; i += 1) {
    s.block[s.blockLen++] = lenBytes[i];
  }
  compress(s);
  for (int i = 0; i < 8; i += 1) {
    out[i * 4] = static_cast<uint8_t>(s.h[i] >> 24);
    out[i * 4 + 1] = static_cast<uint8_t>(s.h[i] >> 16);
    out[i * 4 + 2] = static_cast<uint8_t>(s.h[i] >> 8);
    out[i * 4 + 3] = static_cast<uint8_t>(s.h[i]);
  }
}

}  // namespace detail

using namespace detail;

inline void sha256(const uint8_t* data, size_t len, uint8_t out[32]) {
  State s;
  init(s);
  update(s, data, len);
  finish(s, out);
}

inline void hmacSha256(const uint8_t* key, size_t keyLen, const uint8_t* data, size_t len,
                uint8_t out[32]) {
  uint8_t k[64];
  memset(k, 0, sizeof(k));
  if (keyLen > 64) {
    sha256(key, keyLen, k);
  } else {
    memcpy(k, key, keyLen);
  }
  uint8_t ipad[64];
  uint8_t opad[64];
  for (int i = 0; i < 64; i += 1) {
    ipad[i] = static_cast<uint8_t>(k[i] ^ 0x36);
    opad[i] = static_cast<uint8_t>(k[i] ^ 0x5c);
  }
  State inner;
  init(inner);
  update(inner, ipad, 64);
  update(inner, data, len);
  uint8_t innerHash[32];
  finish(inner, innerHash);

  State outer;
  init(outer);
  update(outer, opad, 64);
  update(outer, innerHash, 32);
  finish(outer, out);
}

}  // namespace testsupport
