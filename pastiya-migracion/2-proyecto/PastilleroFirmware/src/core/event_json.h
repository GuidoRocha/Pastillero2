#pragma once
#include <stddef.h>
#include <stdint.h>

// Lineas de la cola de eventos (spec §8): un evento por linea, JSON compacto sin '\n', con
// exactamente los campos del contrato (docs/contract/spec-s7-api-de-dispositivos.md) y el
// `id` siempre primero, asi la cola lo lee sin parsear el resto. Puro.
namespace core {

enum class EventType : uint8_t { AlarmStarted, Missed, Confirmed, ButtonPress, Battery, Boot };

const char* eventTypeName(EventType type);

// Tamano de linea de cualquier evento salvo `local_change` (que llega con la edicion local).
constexpr size_t EVENT_LINE_SMALL = 128;

// Devuelven el largo escrito, o 0 si no entra o un dato no es valido para el contrato
// (id con caracteres fuera de [A-Z0-9-], alarma fuera de 1..32767, version rara).
size_t writeAlarmEvent(EventType type, const char* id, uint32_t ts, uint16_t alarmId, char* out,
                       size_t cap);
size_t writeButtonPressEvent(const char* id, uint32_t ts, char* out, size_t cap);
size_t writeBatteryEvent(const char* id, uint32_t ts, uint16_t mv, char* out, size_t cap);
// `dropped`: eventos descartados por el tope de la cola (spec §8), viaja en el `boot`.
size_t writeBootEvent(const char* id, uint32_t ts, const char* fw, uint32_t dropped, char* out,
                      size_t cap);

// Id de una linea: lo que hay entre `{"id":"` y la comilla siguiente.
bool lineEventId(const char* line, size_t len, char* out, size_t cap);

// Chequeo estructural barato: empieza con `{"id":"`, termina en `}`, sin caracteres de
// control, llaves y corchetes balanceados fuera de strings y cerrando recien al final. Una
// linea cortada (escritura interrumpida) o dos pegadas no pasan.
bool isWellFormedEventLine(const char* line, size_t len);

}  // namespace core
