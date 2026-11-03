#pragma once
#include <stdint.h>

// Fuentes de tiempo y aleatoriedad inyectadas (CLAUDE.md): nada en src/core llama a
// millis(), time() ni random(). En el chip las implementa src/hal; en native, los tests.
namespace core {

struct Clock {
  virtual ~Clock() = default;
  // Epoch UTC en segundos (del DS3231).
  virtual uint32_t nowUtc() const = 0;
  // Milisegundos desde el arranque, para maquinas de estado por tiempo.
  virtual uint32_t millis() const = 0;
};

struct Rng {
  virtual ~Rng() = default;
  virtual uint32_t next() = 0;
};

}  // namespace core
