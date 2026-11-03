#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"
#include "core/event_id.h"

// Cola de eventos en flash (spec §8 y §9): `/queue.jsonl`, una linea por evento ya
// serializado con su id. Se agrega antes de intentar enviar; se compacta con la respuesta
// de POST /events; tope de QUEUE_MAX con `dropped`; nunca se reordena. La logica es pura:
// el archivo lo abstrae `LineStore` (LittleFS en el HAL, memoria en los tests).
namespace core {

// Una linea de `local_change` con 32 alarmas y etiquetas escapadas entra holgada (ADR 0002).
constexpr size_t EVENT_LINE_MAX = 3584;
// Cuerpo de POST /events: tiene que entrar al menos una linea del tamano maximo.
constexpr size_t EVENTS_BODY_MAX = 4096;
static_assert(EVENTS_BODY_MAX >= EVENT_LINE_MAX + 16, "el lote tiene que admitir la linea mas larga");

// Recorrido en orden. `terminated` es false solo para un resto final sin '\n': una escritura
// cortada por un reset. Devolver false corta el recorrido (no es un error).
struct LineVisitor {
  virtual bool visit(size_t index, const char* line, size_t len, bool terminated) = 0;

 protected:
  ~LineVisitor() = default;
};

struct LineFilter {
  virtual bool keep(size_t index, const char* line, size_t len, bool terminated) = 0;

 protected:
  ~LineFilter() = default;
};

struct LineStore {
  virtual ~LineStore() = default;
  // false solo si no se pudo leer. Una linea mas larga que el buffer del HAL llega cortada
  // (y la cola la trata como basura).
  virtual bool forEachLine(LineVisitor& visitor) = 0;
  // Agrega bytes al final, tal cual (la cola manda la linea y despues su '\n').
  virtual bool append(const char* data, size_t len) = 0;
  // Reescribe con las lineas que `filter` conserva, en el mismo orden y cada una con su '\n'.
  // Atomica: archivo temporal + rename; si se corta, queda el archivo anterior entero.
  virtual bool rewrite(LineFilter& filter) = 0;
};

// Ids que el servidor ya tiene: accepted + duplicates + rejected de la respuesta.
struct AckSet {
  static constexpr uint8_t CAPACITY = 64;
  EventRef refs[CAPACITY];
  uint8_t count = 0;
  // false si no entra: el evento queda en la cola y el proximo envio vuelve como duplicado.
  bool add(const EventRef& ref);
  bool contains(const EventRef& ref) const;
};

enum class EnqueueStatus : uint8_t { Appended, AlreadyQueued, InvalidLine, StoreError };

struct EnqueueResult {
  EnqueueStatus status = EnqueueStatus::StoreError;
  // Eventos perdidos en esta llamada: los mas viejos por el tope y lineas corruptas. Vale
  // aunque status sea StoreError: quien llama lo suma a `dropped` (counters.json).
  uint16_t dropped = 0;
};

struct QueueStats {
  bool ok = true;
  uint16_t valid = 0;
  uint16_t invalid = 0;
  bool partialTail = false;
};

struct BatchResult {
  uint8_t events = 0;
  size_t length = 0;         // bytes de `{"events":[...]}` sin el '\0'; 0 si no hay nada
  bool headTooLong = false;  // la primera linea no entra ni sola en el buffer
  // Quedaron lineas validas afuera del lote (por el tope de eventos o porque no entraban en
  // `cap`): la cola NO termina con este lote.
  bool more = false;
};

constexpr char LOCAL_CHANGE_TYPE[] = "local_change";

struct CompactResult {
  bool ok = true;
  uint16_t removed = 0;  // confirmados por el servidor
  uint16_t dropped = 0;  // lineas corruptas descartadas
};

class EventQueue {
 public:
  EventQueue(LineStore& store, const char* deviceCode, uint16_t max = cfg::QUEUE_MAX);

  QueueStats stats();
  bool contains(const EventRef& ref);
  // Hay en la cola una linea valida de `type` (p. ej. LOCAL_CHANGE_TYPE)? Con `among`, solo
  // cuentan las de esos ids (p. ej. los rechazados de una respuesta).
  bool containsType(const char* type, const EventRef* among = nullptr, uint8_t amongCount = 0);

  // Idempotente por id: si ya esta, AlreadyQueued y no escribe nada. Antes de agregar saca
  // el resto cortado de una escritura interrumpida (si no, la linea nueva quedaria pegada),
  // las lineas corruptas y, si la cola esta llena, las mas viejas.
  EnqueueResult enqueue(const char* line, size_t len);

  // `{"events":[l1,l2,...]}` con hasta `maxEvents` lineas validas, en orden, sin copiar mas
  // que lo que entra en `cap` (incluido el '\0').
  BatchResult buildBatch(char* out, size_t cap, uint8_t maxEvents = cfg::EVENTS_BATCH_MAX);

  // Saca lo que el servidor confirmo y la basura. Si no hay nada para sacar no escribe.
  CompactResult compact(const AckSet& acked);

  // Una linea cuenta si es completa, bien formada, de este pastillero y de largo valido.
  bool refOf(const char* line, size_t len, EventRef& out) const;

 private:
  LineStore& store_;
  char code_[DEVICE_CODE_LEN + 1];
  uint16_t max_;
};

}  // namespace core
