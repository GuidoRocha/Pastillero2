#pragma once
#include <stdint.h>

// DIA y HORA en el modo de configuracion con el cableado de deep sleep (ADR 0004), puro:
// CONFIRMAR ya no es un GPIO (va a RST), asi que "elegir / siguiente campo" es DIA+HORA juntos.
// - DIA solo  = Prev, HORA solo = Next: al soltar (un toque) o, sostenido, a los
//   `repeatDelayMs` y despues cada `repeatEveryMs` (autorepeticion). Se espera a soltar para
//   no confundir el primer boton de un acorde con un toque.
// - DIA+HORA  = Select al soltar los DOS (pulsacion corta); sostenidos `holdMs` = Hold (una vez,
//   y soltar despues no genera Select).
// Recibe los niveles ya con antirrebote (core::ButtonTracker::down()).
namespace core {

enum class ChordEvent : uint8_t { None, Prev, Next, Select, Hold };

struct ChordTiming {
  uint32_t repeatDelayMs = 500;
  uint32_t repeatEveryMs = 150;
  uint32_t holdMs = 2000;
};

class ChordInput {
 public:
  explicit ChordInput(ChordTiming timing = ChordTiming()) : timing_(timing) {}
  // Lo que este apretado ahora no cuenta: se espera a soltar todo.
  void reset(bool dayDown, bool hourDown);
  ChordEvent update(bool dayDown, bool hourDown, uint32_t nowMs);
  bool idle() const { return st_ == State::Idle; }

 private:
  enum class State : uint8_t { Idle, Single, Repeating, Chord, WaitRelease };

  ChordTiming timing_;
  State st_ = State::Idle;
  bool singleIsDay_ = false;
  bool holdFired_ = false;
  uint32_t t0_ = 0;
  uint32_t nextRepeatMs_ = 0;
};

}  // namespace core
