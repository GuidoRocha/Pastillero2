#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/alarm_set.h"
#include "core/device_api.h"
#include "core/event_id.h"
#include "core/history_log.h"

// Lo que vive en LittleFS (spec §9, ADR 0003): contadores, calibracion del ADC, codigo del
// pastillero y el set de alarmas. Cada archivo se escribe solo cuando cambia.
namespace app {

constexpr char QUEUE_PATH[] = "/queue.jsonl";  // cola de eventos (core/event_queue)

struct Counters {
  uint32_t boot = 0;
  uint16_t nextProvisionalId = cfg::PROVISIONAL_ID_START;
  uint32_t dropped = 0;
  // Sin uso: era el contador del aviso de teclas de las primeras entradas al menu, que se saco
  // (la configuracion es secreta). Se sigue leyendo y escribiendo en /counters.json tal cual.
  uint8_t configHints = 0;
};

bool loadCounters(Counters& out);  // false si no existe o esta roto (quedan los valores por defecto)
bool saveCounters(const Counters& c);

// mV de pilas por cuenta de A0 (`cal <mV>`); adc::MV_PER_COUNT si no hay archivo.
// Fuera de [adc::MV_PER_COUNT_MIN, adc::MV_PER_COUNT_MAX] tambien vuelve al calculo.
float loadMvPerCount();
bool saveMvPerCount(float mvPerCount);
// `cal reset`: borra /adc.json (true tambien si no estaba).
bool clearMvPerCount();

// Codigo del pastillero: el de /device.json si hay provisioning (codigo con forma y secreto de
// 64 hex; el secreto nunca se loguea ni queda en la RAM), si no "PB-" + chip id en hex (6
// caracteres): alcanza para los ids de evento.
void loadDeviceCode(uint32_t chipId, char (&out)[core::DEVICE_CODE_LEN + 1], bool& provisioned);
// Secreto HMAC (32 bytes) de /device.json, solo para la conexion: quien llama lo borra despues.
bool loadSecret(uint8_t (&out)[core::SECRET_BYTES]);
bool hasProvisioningFile();
// /device.json = {"code","secret_hex"} (ADR 0006). Una escritura por provisioning.
bool saveProvisioning(const char* code, const uint8_t (&secret)[core::SECRET_BYTES]);
bool clearProvisioning();

// URL del backend en /server.json (consola `server`).
bool loadServerUrl(core::ServerUrl& out);
bool saveServerUrl(const core::ServerUrl& url);
bool clearServerUrl();

bool loadAlarms(core::AlarmSet& out);
// Una sola escritura de /alarms.json; `scratch` (>= ALARMS_FILE_MAX) es memoria de trabajo.
bool saveAlarms(const core::AlarmSet& set, char* scratch, size_t cap);

// /history.jsonl (ADR 0004): se lee al arrancar; se reescribe entero solo cuando cambia.
// `scratch` (>= HISTORY_FILE_MAX) es memoria de trabajo.
void loadHistory(core::HistoryLog& out, char* scratch, size_t cap);
bool saveHistory(const core::HistoryLog& log, char* scratch, size_t cap);

}  // namespace app
