#include "net/device_client.h"

#include <Arduino.h>
#include <ESP8266HTTPClient.h>
#include <ESP8266WiFi.h>
#include <bearssl/bearssl_hash.h>
#include <bearssl/bearssl_hmac.h>

#include <stdio.h>
#include <string.h>

#include "core/canonical.h"
#include "core/elapsed.h"

namespace net {

namespace {

// Destino de tamano fijo para el cuerpo de la respuesta (HTTPClient::writeToStream decodifica
// chunked). Lleno, o vencido el tope del pedido: availableForWrite() = 0 y outputCanTimeout() =
// false cortan la copia.
class FixedSink final : public Stream {
 public:
  FixedSink(char* buf, size_t cap, uint32_t deadlineMs) : buf_(buf), cap_(cap), deadline_(deadlineMs) {
    if (cap_ > 0) buf_[0] = '\0';
  }
  bool expired() {
    if (!timedOut_ && static_cast<int32_t>(millis() - deadline_) >= 0) timedOut_ = true;
    return timedOut_;
  }
  bool timedOut() const { return timedOut_; }
  size_t write(uint8_t c) override { return write(&c, 1); }
  size_t write(const uint8_t* data, size_t size) override {
    if (expired()) return 0;
    size_t room = cap_ > len_ + 1 ? cap_ - len_ - 1 : 0;
    if (size > room) {
      overflow_ = true;
      size = room;
    }
    memcpy(buf_ + len_, data, size);
    len_ += size;
    buf_[len_] = '\0';
    return size;
  }
  int availableForWrite() override {
    if (expired()) return 0;
    const size_t room = cap_ > len_ + 1 ? cap_ - len_ - 1 : 0;
    if (room == 0) overflow_ = true;
    return static_cast<int>(room);
  }
  bool outputCanTimeout() override { return false; }
  int available() override { return 0; }
  int read() override { return -1; }
  int peek() override { return -1; }
  size_t length() const { return len_; }
  bool overflow() const { return overflow_; }

 private:
  char* buf_;
  size_t cap_;
  uint32_t deadline_;
  size_t len_ = 0;
  bool overflow_ = false;
  bool timedOut_ = false;
};

}  // namespace

void BearHash::sha256(const uint8_t* data, size_t len, uint8_t out[32]) const {
  br_sha256_context ctx;
  br_sha256_init(&ctx);
  br_sha256_update(&ctx, data, len);
  br_sha256_out(&ctx, out);
}

void BearHash::hmacSha256(const uint8_t* key, size_t keyLen, const uint8_t* data, size_t len, uint8_t out[32]) const {
  br_hmac_key_context kc;
  br_hmac_key_init(&kc, &br_sha256_vtable, key, keyLen);
  br_hmac_context ctx;
  br_hmac_init(&ctx, &kc, 0);
  br_hmac_update(&ctx, data, len);
  br_hmac_out(&ctx, out);
  memset(&kc, 0, sizeof(kc));  // la clave derivada no queda en la pila
  memset(&ctx, 0, sizeof(ctx));
}

PostResult signedPost(const core::ServerUrl& url, const char* deviceCode, const uint8_t* secret, uint32_t timestamp,
                      const char* path, const char* body, size_t bodyLen, char* resp, size_t respCap,
                      uint32_t timeoutMs) {
  PostResult r;
  const uint32_t t0 = millis();
  // Tope del pedido entero. Los timeouts de HTTPClient son por fase y por inactividad (conectar,
  // escribir, header, cuerpo): la fase se acota a un cuarto del tope y la copia del cuerpo se
  // corta al vencerlo. Asi un servidor lento no se come el margen antes de la proxima toma.
  const uint32_t deadline = t0 + timeoutMs;
  uint32_t phaseMs = timeoutMs / 4u;
  if (phaseMs < 250u) phaseMs = 250u;
  if (resp == nullptr || respCap < 2 || !url.valid()) {
    r.status = HTTPC_ERROR_CONNECTION_FAILED;
    return r;
  }
  resp[0] = '\0';

  // Nonce: 16 bytes del generador por hardware (con la radio prendida es aleatorio de verdad).
  uint8_t raw[16];
  ESP.random(raw, sizeof(raw));
  char nonce[core::NONCE_HEX_LEN + 1];
  core::nonceFromBytes(raw, nonce, sizeof(nonce));
  char signature[core::SIGNATURE_HEX_LEN + 1];
  static const BearHash HASH;
  if (!core::signRequest(HASH, secret, "POST", path, timestamp, nonce, reinterpret_cast<const uint8_t*>(body),
                         bodyLen, signature, sizeof(signature))) {
    r.status = HTTPC_ERROR_CONNECTION_FAILED;
    return r;
  }
  char ts[12];
  snprintf(ts, sizeof(ts), "%lu", static_cast<unsigned long>(timestamp));

  WiFiClient client;
  HTTPClient http;
  http.setReuse(false);
  http.setTimeout(static_cast<uint16_t>(phaseMs > 60000u ? 60000u : phaseMs));
  if (!http.begin(client, String(url.host), url.port, String(path), false)) {
    r.status = HTTPC_ERROR_CONNECTION_FAILED;
    return r;
  }
  http.setUserAgent("Pastiya/" FW_VERSION);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Id", deviceCode);
  http.addHeader("X-Timestamp", ts);
  http.addHeader("X-Nonce", nonce);
  http.addHeader("X-Signature", signature);
  r.status = http.POST(reinterpret_cast<const uint8_t*>(body), bodyLen);
  if (r.status > 0 && static_cast<int32_t>(millis() - deadline) >= 0) {
    r.status = HTTPC_ERROR_READ_TIMEOUT;  // el header llego tarde: el cuerpo ya no se lee
  } else if (r.status > 0) {
    const int size = http.getSize();
    if (size > 0 && static_cast<size_t>(size) >= respCap) {
      r.truncated = true;  // no se lee: no entra
    } else if (size != 0) {
      FixedSink sink(resp, respCap, deadline);
      http.writeToStream(&sink);
      r.length = sink.length();
      if (sink.timedOut()) {
        r.status = HTTPC_ERROR_READ_TIMEOUT;  // cuenta como falla de red (core: NetError)
      } else {
        r.truncated = sink.overflow();
      }
    }
  }
  http.end();
  r.ms = core::elapsedMs(millis(), t0);
  return r;
}

}  // namespace net
