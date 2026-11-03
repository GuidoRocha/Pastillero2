#pragma once
#include <stdint.h>

// Auditoría autónoma del armado (docs/bench.md, B0-A). Imprime líneas `AUD|...` para que un script
// de la PC las registre sin intervención: características eléctricas de cada pin, enlaces entre
// pines y con A0, búsqueda del LCD en todos los pares de pines y monitoreo de falsos contactos.
namespace audit {

void run();
void monitorStart(uint32_t periodS);
void monitorStop();
bool monitoring();
void monitorLoop();  // llamar en cada loop() mientras monitoring()

}  // namespace audit

// Los da main.cpp: dejar los pines como los usa el diagnóstico, y avisar que el LCD respondió.
void restoreDiagPins();
void onLcdFound(uint8_t sda, uint8_t scl, uint8_t addr);
