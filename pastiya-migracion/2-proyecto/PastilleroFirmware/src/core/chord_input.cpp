#include "core/chord_input.h"

namespace core {

void ChordInput::reset(bool dayDown, bool hourDown) {
  st_ = dayDown || hourDown ? State::WaitRelease : State::Idle;
  holdFired_ = false;
}

ChordEvent ChordInput::update(bool dayDown, bool hourDown, uint32_t nowMs) {
  switch (st_) {
    case State::Idle:
      if (dayDown && hourDown) {
        st_ = State::Chord;
        t0_ = nowMs;
        holdFired_ = false;
      } else if (dayDown || hourDown) {
        st_ = State::Single;
        singleIsDay_ = dayDown;
        t0_ = nowMs;
      }
      return ChordEvent::None;

    case State::Single: {
      const bool mine = singleIsDay_ ? dayDown : hourDown;
      const bool other = singleIsDay_ ? hourDown : dayDown;
      const ChordEvent ev = singleIsDay_ ? ChordEvent::Prev : ChordEvent::Next;
      if (other && !mine) {
        // Solto uno y apreto el otro entre dos lecturas: el toque del primero cuenta.
        singleIsDay_ = !singleIsDay_;
        t0_ = nowMs;
        return ev;
      }
      if (other) {
        // El segundo boton llego antes de soltar o de repetir: es un acorde.
        st_ = State::Chord;
        t0_ = nowMs;
        holdFired_ = false;
        return ChordEvent::None;
      }
      if (!mine) {
        st_ = State::Idle;
        return ev;  // toque
      }
      if (nowMs - t0_ >= timing_.repeatDelayMs) {
        st_ = State::Repeating;
        nextRepeatMs_ = nowMs + timing_.repeatEveryMs;
        return ev;
      }
      return ChordEvent::None;
    }

    case State::Repeating: {
      const bool mine = singleIsDay_ ? dayDown : hourDown;
      const bool other = singleIsDay_ ? hourDown : dayDown;
      if (!mine || other) {
        // Soltar termina la repeticion; el otro boton durante la repeticion no es un acorde.
        st_ = dayDown || hourDown ? State::WaitRelease : State::Idle;
        return ChordEvent::None;
      }
      if (static_cast<int32_t>(nowMs - nextRepeatMs_) >= 0) {
        nextRepeatMs_ = nowMs + timing_.repeatEveryMs;
        return singleIsDay_ ? ChordEvent::Prev : ChordEvent::Next;
      }
      return ChordEvent::None;
    }

    case State::Chord:
      if (!dayDown && !hourDown) {
        st_ = State::Idle;
        return holdFired_ ? ChordEvent::None : ChordEvent::Select;
      }
      if (!holdFired_ && dayDown && hourDown && nowMs - t0_ >= timing_.holdMs) {
        holdFired_ = true;
        return ChordEvent::Hold;
      }
      return ChordEvent::None;

    case State::WaitRelease:
      if (!dayDown && !hourDown) st_ = State::Idle;
      return ChordEvent::None;
  }
  return ChordEvent::None;
}

}  // namespace core
