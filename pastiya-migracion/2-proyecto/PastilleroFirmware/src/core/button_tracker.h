#pragma once
#include <stdint.h>

// Un boton con antirrebote (estable `debounceMs`), flancos, tiempo sostenido y
// autorepeticion (ADR 0003). Puro: el nivel crudo y millis los pasa quien llama.
namespace core {

class ButtonTracker {
 public:
  // Estado inicial. Si ya esta apretado (p. ej. el boton que desperto al chip) cuenta como
  // apretado desde `nowMs`, sin flanco: no dispara acciones de "pulsacion".
  void reset(bool rawPressed, uint32_t nowMs);
  // Llamar seguido (cada vuelta del loop). Actualiza los flancos de esta vuelta.
  void update(bool rawPressed, uint32_t nowMs, uint32_t debounceMs);

  bool down() const { return stable_; }
  bool pressedEdge() const { return pressedEdge_; }
  bool releasedEdge() const { return releasedEdge_; }
  // Cuanto lleva apretado (estable); 0 si esta suelto.
  uint32_t heldMs(uint32_t nowMs) const { return stable_ ? nowMs - downSinceMs_ : 0; }
  // Duracion de la ultima pulsacion, valida en el flanco de soltar.
  uint32_t lastPressMs() const { return lastPressMs_; }
  // true en el flanco de apretar y despues, sostenido, a los `delayMs` y cada `everyMs`.
  bool repeatTick(uint32_t nowMs, uint32_t delayMs, uint32_t everyMs);
  // Marca la pulsacion actual como usada: soltarla no genera accion (ver `consumed`).
  void consume() { consumed_ = true; }
  bool consumed() const { return consumed_; }

 private:
  bool raw_ = false;
  bool stable_ = false;
  bool pressedEdge_ = false;
  bool releasedEdge_ = false;
  bool consumed_ = false;
  uint32_t rawSinceMs_ = 0;
  uint32_t downSinceMs_ = 0;
  uint32_t lastPressMs_ = 0;
  uint32_t nextRepeatMs_ = 0;
  uint32_t repeats_ = 0;
};

}  // namespace core
