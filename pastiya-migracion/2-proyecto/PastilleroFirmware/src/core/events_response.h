#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"
#include "core/event_id.h"
#include "core/event_queue.h"
#include "core/json_arena.h"

// Respuesta de POST /api/v1/devices/events (contrato §7 y ADR 0016):
//   { "ok": true, "accepted": [id...], "duplicates": [id...],
//     "rejected": [{ "id": ..., "reason": ... }], "v": 13 }
// Los tres listados salen de la cola; `rejected` ademas se loguea con su motivo (spec §8).
namespace core {

// Memoria del parseo: una respuesta de un lote de 20 entra holgada, en el chip y en native.
constexpr size_t EVENTS_RESPONSE_ARENA = 4096;
constexpr size_t REJECT_REASON_MAX = 40;

struct RejectedEvent {
  EventRef ref;
  char reason[REJECT_REASON_MAX] = {0};
};

struct EventsResponse {
  bool ok = false;
  bool hasVersion = false;
  int32_t version = 0;           // si difiere de la local: sync en el mismo despertar
  AckSet acked;                  // accepted + duplicates + rejected, sin repetir
  RejectedEvent rejected[cfg::EVENTS_BATCH_MAX];
  uint8_t rejectedCount = 0;
  uint8_t ignoredIds = 0;        // de otro codigo o mal formados: no se compactan
};

enum class ResponseStatus : uint8_t { Ok, InvalidJson, NoMemory, NotOk };

// Con cualquier status distinto de Ok no hay que compactar: la cola se reenvia entera y el
// servidor devuelve como duplicado lo que ya tenia.
ResponseStatus parseEventsResponse(const char* body, size_t len, const char* deviceCode,
                                   JsonArena& arena, EventsResponse& out);

}  // namespace core
