#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/device_api.h"

// POST firmado a la API de dispositivos (docs/contract/, ADR 0017) por HTTP plano (sin TLS,
// spec §16) con ESP8266HTTPClient + WiFiClient. La firma usa BearSSL del core (br_sha256,
// br_hmac) a traves de core::signRequest, la misma funcion que los tests nativos validan contra
// los vectores. Bloquea, con tope `timeoutMs` para el pedido entero (cada fase de HTTPClient
// con un cuarto de eso, y la copia del cuerpo cortada al vencer; un header que llega pasado el
// tope da HTTPC_ERROR_READ_TIMEOUT). Un servidor que manda el header byte a byte podria pasarse
// del tope (inactividad por byte): no se cubre. La app solo lo llama
// fuera de las rafagas del buzzer y con margen antes de la proxima toma (core/sync_plan).
namespace net {

// SHA-256 / HMAC-SHA256 de BearSSL (bearssl_hash.h, bearssl_hmac.h del core ESP8266).
class BearHash final : public core::HashProvider {
 public:
  void sha256(const uint8_t* data, size_t len, uint8_t out[32]) const override;
  void hmacSha256(const uint8_t* key, size_t keyLen, const uint8_t* data, size_t len, uint8_t out[32]) const override;
};

struct PostResult {
  int status = 0;          // HTTP (200, 401...) o < 0: error de conexion de HTTPClient
  size_t length = 0;       // bytes del cuerpo de la respuesta en `resp`
  bool truncated = false;  // la respuesta no entraba en `respCap`
  uint32_t ms = 0;
};

// `secret` (32 bytes) solo se usa para firmar. `resp` termina en '\0' (respCap >= 2).
PostResult signedPost(const core::ServerUrl& url, const char* deviceCode, const uint8_t* secret, uint32_t timestamp,
                      const char* path, const char* body, size_t bodyLen, char* resp, size_t respCap,
                      uint32_t timeoutMs);

}  // namespace net
