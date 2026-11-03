#include "core/button_tracker.h"

namespace core {

void ButtonTracker::reset(bool rawPressed, uint32_t nowMs) {
  raw_ = rawPressed;
  stable_ = rawPressed;
  pressedEdge_ = false;
  releasedEdge_ = false;
  // Apretado desde antes: la pulsacion ya esta "usada" (soltarla no hace nada).
  consumed_ = rawPressed;
  rawSinceMs_ = nowMs;
  downSinceMs_ = nowMs;
  lastPressMs_ = 0;
  nextRepeatMs_ = nowMs;
  repeats_ = 0;
}

void ButtonTracker::update(bool rawPressed, uint32_t nowMs, uint32_t debounceMs) {
  pressedEdge_ = false;
  releasedEdge_ = false;
  if (rawPressed != raw_) {
    raw_ = rawPressed;
    rawSinceMs_ = nowMs;
  }
  if (raw_ == stable_ || nowMs - rawSinceMs_ < debounceMs) return;
  stable_ = raw_;
  if (stable_) {
    pressedEdge_ = true;
    consumed_ = false;
    downSinceMs_ = nowMs;
    nextRepeatMs_ = nowMs;
    repeats_ = 0;
  } else {
    releasedEdge_ = true;
    lastPressMs_ = nowMs - downSinceMs_;
  }
}

bool ButtonTracker::repeatTick(uint32_t nowMs, uint32_t delayMs, uint32_t everyMs) {
  if (!stable_ || consumed_) return false;
  if (static_cast<int32_t>(nowMs - nextRepeatMs_) < 0) return false;
  // La primera (en el flanco) espera `delayMs` para la siguiente; despues, cada `everyMs`.
  nextRepeatMs_ = nowMs + (repeats_ == 0 ? delayMs : everyMs);
  repeats_ += 1;
  return true;
}

}  // namespace core
