#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"
#include "core/json_arena.h"
#include "core/schedule.h"

// El set de alarmas en memoria y en flash (`/alarms.json`, spec §9), el evento
// `local_change` (contrato §7, ADR 0016/0020) y la validacion local que evita mandar un set
// que el servidor rechazaria. Puro.
namespace core {

constexpr char DEFAULT_LABEL[] = "Pastilla";  // ADR 0016: una etiqueta vacia invalida el set

// `v` de un set que nunca se sincronizo con el servidor provisionado (ADR 0006 del firmware): al
// provisionar, el servidor pasa a ser la fuente de verdad y el primer sync trae su set. Se
// guarda asi en /alarms.json; hacia el servidor nunca sale negativa (core/device_api).
constexpr int32_t VERSION_UNSYNCED = -1;

// `/alarms.json` con MAX_ALARMS alarmas y etiquetas de 24: el archivo y la memoria del parseo
// (verificado en native, donde los slots de ArduinoJson son mas grandes que en el chip).
constexpr size_t ALARMS_FILE_MAX = 4096;
constexpr size_t ALARMS_PARSE_ARENA = 12288;  // pico medido en native con 32: ~10,4 KB

struct AlarmSet {
  Alarm alarms[cfg::MAX_ALARMS];
  uint8_t count = 0;
  int32_t version = 0;  // `v` local: base_v del proximo local_change

  int find(uint16_t id) const;  // indice o -1
  bool add(const Alarm& alarm);  // false si esta lleno o el id se repite
  bool remove(uint16_t id);
  bool replace(const Alarm& alarm);  // por id
  // Orden de pantalla: hora, minuto, id.
  void sortByTime();
  uint8_t activeCount() const;
};

// Etiqueta segura para el contrato: ASCII imprimible, <= 24, sin espacios en los bordes; si
// queda vacia, DEFAULT_LABEL. `out` tiene lugar para LABEL_MAX + 1.
void sanitizeLabel(const char* in, char* out);

// Proximo id provisorio libre (ADR 0020): el mayor de `from`, PROVISIONAL_ID_START y el id
// provisorio mas alto del set + 1. Nunca devuelve uno que el set ya usa: un provisorio que el
// servidor todavia no conoce (local_change sin entregar o rechazado) no se reutiliza.
uint16_t freeProvisionalId(const AlarmSet& set, uint16_t from);
// true si el set tiene alguna alarma con id >= PROVISIONAL_ID_START.
bool hasProvisionalIds(const AlarmSet& set);

// Periodo por defecto de una alarma creada en el pastillero: noche de 18 a 05.
uint8_t defaultPeriod(uint8_t hour);

// Dos alarmas activas a la misma hora en dias que se solapan: el servidor rechaza el set
// entero (ADR 0016). `ignoreId` es la alarma que se esta editando.
bool conflictsWith(const AlarmSet& set, const Alarm& candidate, uint16_t ignoreId);

// `{"v":0,"alarms":[{"i":1,"t":"08:00","d":127,"p":0,"n":"rosa","a":1}]}` (solo activas).
size_t writeAlarmsFile(const AlarmSet& set, char* out, size_t cap);

enum class AlarmsParse : uint8_t { Ok, InvalidJson, NoMemory, BadShape };
// Lee `/alarms.json`. Las alarmas con campos invalidos se descartan (no traban el resto).
AlarmsParse parseAlarmsFile(const char* json, size_t len, JsonArena& arena, AlarmSet& out);

// Linea de cola del evento `local_change`: id primero, set completo de activas.
size_t writeLocalChangeEvent(const char* id, uint32_t ts, int32_t baseV, const AlarmSet& set,
                             char* out, size_t cap);

}  // namespace core
