#pragma once
#include <stddef.h>
#include <stdint.h>

// Reloj de pared sin DS3231 (ADR 0003): epoch UTC = base + tiempo despierto (millis) + suma
// de los tramos dormidos medidos con el RTC del chip (millis no avanza en light sleep). La
// hora es valida solo despues de NTP o de un ajuste manual. Puro: millis y los ticks del RTC
// los pasa quien llama.
namespace core {

class WallClock {
 public:
  // Hora valida desde ahora: `epochMs` (UTC, en ms) corresponde al instante `nowMillis`.
  void set(uint64_t epochMs, uint32_t nowMillis);
  void invalidate() { valid_ = false; }
  bool valid() const { return valid_; }

  // Suma un tramo dormido: millis() no avanzo durante el sueno, el reloj si.
  void addSleep(uint32_t sleptMs);
  // Pliega el tiempo despierto en la base. Llamarlo seguido (cada segundo alcanza): asi la
  // resta de millis nunca desborda aunque el equipo este despierto meses.
  void rebase(uint32_t nowMillis);

  uint64_t nowMs(uint32_t nowMillis) const;       // 0 si no hay hora valida
  uint32_t nowUtc(uint32_t nowMillis) const;      // segundos; 0 si no hay hora valida
  // Despierto + dormido desde el arranque, haya hora o no: para plazos (NTP, luz de fondo).
  uint64_t monotonicMs(uint32_t nowMillis) const;

 private:
  bool valid_ = false;
  uint64_t baseMs_ = 0;
  uint64_t monoBaseMs_ = 0;
  uint32_t anchor_ = 0;
};

// Ticks del RTC del chip -> microsegundos, con la calibracion de
// system_rtc_clock_cali_proc() (us por tick en Q12). `ticks` es una diferencia en 32 bits.
inline uint64_t rtcTicksToUs(uint32_t ticks, uint32_t caliQ12) {
  return (static_cast<uint64_t>(ticks) * caliQ12) >> 12;
}

// Lo que sobrevive en la memoria RTC a un reinicio por software o por watchdog (no a un
// corte de energia): la hora, los ticks del RTC en ese momento y hasta donde ya se
// atendieron las tomas (para no repetir una alarma despues del reinicio).
struct ClockRecord {
  bool valid = false;           // habia hora valida al guardar
  uint64_t epochMs = 0;         // hora al guardar
  uint32_t rtcTicks = 0;        // system_get_rtc_time() al guardar
  uint32_t cursorUtc = 0;       // ultima ocurrencia atendida (sono o se salteo)
  uint16_t cursorId = 0;
};

constexpr size_t CLOCK_RECORD_BYTES = 32;  // multiplo de 4: la memoria RTC va por palabras

void encodeClockRecord(const ClockRecord& record, uint8_t* out);
// false si la magia, la version o el CRC no cierran (arranque en frio o basura).
bool decodeClockRecord(const uint8_t* in, ClockRecord& out);

// Hora recuperada al arrancar. `rtcKeptCounting`: el reinicio fue por software, watchdog o
// excepcion (el RTC sigue contando); si fue por el pin RST el contador volvio a cero y solo
// se suma lo que paso desde el reset (el hueco entre el ultimo guardado y el reset se pierde:
// se guarda cada segundo despierto y antes de cada sueno: si el reset llega dormido, la hora
// atrasa hasta ~1 min). 0 si no se puede recuperar, incluido un hueco de mas de 3 min, que
// solo puede salir de un supuesto equivocado sobre el contador (dio la vuelta o no volvio a
// cero): sin hora es mejor que una hora corrida horas.
uint64_t restoreEpochMs(const ClockRecord& record, uint32_t rtcNow, uint32_t caliQ12,
                        bool rtcKeptCounting);

}  // namespace core
