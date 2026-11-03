#pragma once
#include <stdint.h>

// Tiempo transcurrido entre dos lecturas de millis() (o de cualquier contador uint32 de ms).
//
// `now - since` sin signo funciona a traves del desborde de millis() (cada ~49,7 dias), pero si
// `since` es POSTERIOR a `now` (un campo anotado con millis() fresco y comparado contra un `now`
// leido antes en la misma vuelta) la resta da ~4e9 y cualquier `>= umbral` se cumple al toque
// (medido en la placa: el menu salia a los 11 s con "60 s sin tocar"). Aca, si `since` esta
// adelante de `now` segun la resta con signo, el tiempo transcurrido es 0.
//
// Limite: solo sirve si el tiempo real transcurrido es < 2^31 ms (~24,8 dias). Mas que eso se
// lee como "since en el futuro" y da 0. No usarlo con marcas que pueden quedar viejas sin tope
// (p. ej. la ultima actividad de la consola o un boton trabado): ahi la resta sin signo es mejor.
namespace core {

inline uint32_t elapsedMs(uint32_t now, uint32_t since) {
  const uint32_t d = now - since;
  return static_cast<int32_t>(d) < 0 ? 0u : d;
}

}  // namespace core
