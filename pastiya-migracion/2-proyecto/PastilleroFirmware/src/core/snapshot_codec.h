#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/alarm_machine.h"

// La alarma en curso en la memoria RTC (spec §9): dos ranuras alternadas, cada una con
// generacion y CRC32. Una escritura cortada por un reset solo puede romper la ranura que se
// estaba escribiendo; la otra conserva el estado anterior, asi que la reanudacion nunca lee
// basura: lee el ultimo estado completo (ADR 0002). El HAL solo copia bytes.
namespace core {

// Multiplo de 4: la memoria RTC va por palabras. 48 desde ADR 0006 (antes 52 con 4 bytes
// reservados): esa palabra por ranura paso al estado de arranque (reconexion rapida).
constexpr size_t SNAPSHOT_SLOT_BYTES = 48;
constexpr size_t SNAPSHOT_AREA_BYTES = 2 * SNAPSHOT_SLOT_BYTES;

struct SnapshotCursor {
  uint32_t generation = 0;  // la ultima escrita o leida
  uint8_t activeSlot = 1;   // la proxima escritura va a la otra ranura
};

// Lee el area (SNAPSHOT_AREA_BYTES) y devuelve la ranura valida mas nueva. false si ninguna
// sirve (arranque en frio o memoria RTC perdida): `out` queda vacio y `cursor` en cero.
bool decodeSnapshotArea(const uint8_t* area, AlarmSnapshot& out, SnapshotCursor& cursor);

// Codifica en la ranura que no esta activa y avanza el cursor. Devuelve la ranura (0 o 1):
// el HAL escribe `slotBytes` (SNAPSHOT_SLOT_BYTES) en area + ranura * SNAPSHOT_SLOT_BYTES.
uint8_t encodeSnapshotSlot(const AlarmSnapshot& snapshot, SnapshotCursor& cursor,
                           uint8_t* slotBytes);

}  // namespace core
