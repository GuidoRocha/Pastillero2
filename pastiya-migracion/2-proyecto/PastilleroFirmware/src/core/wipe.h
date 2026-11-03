#pragma once
#include <stddef.h>
#include <stdint.h>

namespace core {

// Borra un secreto (clave de Wi-Fi, secreto del pastillero). Un memset justo antes de que el
// buffer salga de alcance el compilador lo puede sacar (dead store); con volatile no.
inline void secureWipe(void* p, size_t n) {
  volatile uint8_t* v = static_cast<volatile uint8_t*>(p);
  while (n-- > 0) *v++ = 0;
}

}  // namespace core
