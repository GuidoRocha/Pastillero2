#pragma once
// Reloj de prueba: el tiempo real (lo que cuenta el DS3231) y millis() desde el arranque,
// que vuelve a cero en cada reinicio del chip.
#include <stdint.h>

#include "core/clock.h"

struct FakeClock final : core::Clock {
  uint64_t wallMs = 0;
  uint32_t bootMs = 0;

  uint32_t nowUtc() const override { return static_cast<uint32_t>(wallMs / 1000u); }
  uint32_t millis() const override { return bootMs; }

  void advance(uint32_t ms) {
    wallMs += ms;
    bootMs += ms;
  }

  // El chip se reinicio: pasaron `downMs` y millis() arranca de nuevo.
  void reboot(uint32_t downMs) {
    wallMs += downMs;
    bootMs = 0;
  }
};
