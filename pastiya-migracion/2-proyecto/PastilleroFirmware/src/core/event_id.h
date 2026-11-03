#pragma once
#include <stddef.h>
#include <stdint.h>

// Ids de evento del contrato (spec §7/§8): `${device_code}-${boot}-${seq}`. `boot` es un
// contador persistido en flash que sube una vez por arranque; `seq` arranca en 1 en cada
// boot. Unico aunque se corte la energia. Puro.
namespace core {

constexpr size_t DEVICE_CODE_LEN = 9;   // "PB-XXXXXX"
constexpr size_t EVENT_ID_MAX = 32;     // "PB-XXXXXX-4294967295-65535" + '\0' entra holgado

// `PB-` y seis caracteres del alfabeto sin O/0/I/1 (spec §7): lo que se acepta al
// provisionar. Los ejemplos de la documentacion (PB-0001A2, PB-TEST01) no lo cumplen.
bool isValidDeviceCode(const char* code);

// Forma minima para armar ids: `PB-` y seis alfanumericos. Es lo que exige `formatEventId`.
bool hasDeviceCodeShape(const char* code);

// Escribe el id en `out` (capacidad `cap`); false si no entra o el codigo es invalido.
bool formatEventId(const char* deviceCode, uint32_t boot, uint16_t seq, char* out, size_t cap);

// Id compacto (boot, seq): el codigo es fijo por pastillero, asi que alcanza para
// reconstruir el id y ocupa 6 bytes en la memoria RTC (ADR 0002). seq 0 = sin id.
struct EventRef {
  uint32_t boot = 0;
  uint16_t seq = 0;
  bool empty() const { return seq == 0; }
};

inline bool operator==(const EventRef& a, const EventRef& b) {
  return a.boot == b.boot && a.seq == b.seq;
}
inline bool operator!=(const EventRef& a, const EventRef& b) { return !(a == b); }

// "PB-XXXXXX-<boot>-<seq>" de `len` bytes, del codigo `deviceCode` y en forma canonica
// (decimal sin ceros a la izquierda, seq >= 1). Cualquier otra cosa: false.
bool parseEventId(const char* id, size_t len, const char* deviceCode, EventRef& out);

// Generador por boot: el primer id es seq 1. Sin estado escondido: `boot` viene de flash.
class EventIdSequence {
 public:
  EventIdSequence(const char* deviceCode, uint32_t boot);
  // Reserva el siguiente (boot, seq). false si el codigo no tiene forma o se agoto seq.
  bool nextRef(EventRef& out);
  // Reserva y formatea. Incrementa seq solo si emitio.
  bool next(char* out, size_t cap);
  // Formatea cualquier ref (tambien de un boot anterior, guardada en la memoria RTC).
  bool format(const EventRef& ref, char* out, size_t cap) const;
  const char* code() const { return code_; }
  bool valid() const { return valid_; }
  uint16_t lastSeq() const { return seq_; }
  uint32_t boot() const { return boot_; }

 private:
  char code_[DEVICE_CODE_LEN + 1];
  uint32_t boot_;
  uint16_t seq_ = 0;
  bool valid_;
};

}  // namespace core
