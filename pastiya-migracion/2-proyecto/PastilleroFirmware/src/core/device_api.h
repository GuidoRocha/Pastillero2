#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/alarm_set.h"
#include "core/json_arena.h"

// API de dispositivos del backend (docs/contract/spec-s7-api-de-dispositivos.md, ADR 0016,
// 0017 y 0020), pura: firma HMAC sobre una primitiva inyectada (BearSSL en el chip, una
// implementacion portable en los tests), cuerpo de POST /sync, parseo y validacion de su
// respuesta y URL del servidor. El cuerpo de POST /events lo arma core/event_queue (buildBatch)
// y su respuesta la lee core/events_response. Sin Arduino.h.
namespace core {

constexpr char SYNC_PATH[] = "/api/v1/devices/sync";
constexpr char EVENTS_PATH[] = "/api/v1/devices/events";

constexpr size_t SECRET_BYTES = 32;    // la clave del HMAC son los 32 bytes crudos (ADR 0017)
constexpr size_t SECRET_HEX_LEN = 64;  // se entrega en hex

// VERSION_UNSYNCED (core/alarm_set.h): el set local nunca se sincronizo con el servidor
// provisionado. Hacia afuera nunca sale negativa.
// `v` del POST /sync mientras la version local es VERSION_UNSYNCED: el contrato admite cualquier
// entero >= 0 y el servidor manda el set completo cuando difiere de la suya (sync.ts:
// `changed = body.v !== device.alarmsVersion`). Ningun servidor llega a esta version.
constexpr int32_t UNSYNCED_WIRE_VERSION = 2147483647;

constexpr size_t SYNC_REQUEST_MAX = 128;
// Respuesta de /sync con 32 alarmas y etiquetas de 24 (~2 KB) y holgura.
constexpr size_t SYNC_RESPONSE_MAX = 3072;
// Respuesta de /events de un lote de 20 (ids de ~22 caracteres) y algun `rejected`.
constexpr size_t EVENTS_RESPONSE_MAX = 2048;
// El parseo del set usa la misma memoria que el de /alarms.json (ALARMS_PARSE_ARENA).
constexpr size_t SYNC_PARSE_ARENA = ALARMS_PARSE_ARENA;

// `next_sync_s` del servidor, acotado: ni un sync por minuto ni uno por mas de un dia.
constexpr uint32_t NEXT_SYNC_MIN_S = 60;
// `now` del servidor por debajo de esto (2024-01-01) es una respuesta rota: BadShape.
constexpr uint32_t SERVER_NOW_MIN_UTC = 1704067200u;
constexpr uint32_t NEXT_SYNC_MAX_S = 86400;

// SHA-256 y HMAC-SHA256 (salida de 32 bytes).
struct HashProvider {
  virtual void sha256(const uint8_t* data, size_t len, uint8_t out[32]) const = 0;
  virtual void hmacSha256(const uint8_t* key, size_t keyLen, const uint8_t* data, size_t len,
                          uint8_t out[32]) const = 0;

 protected:
  ~HashProvider() = default;
};

// 64 caracteres hex (mayuscula o minuscula) -> 32 bytes. false con cualquier otra cosa.
bool parseSecretHex(const char* hex, uint8_t* out);

// X-Signature = hex(HMAC-SHA256(secreto, METHOD\nPATH\nTS\nNONCE\nsha256hex(body))), en
// minuscula (64 + '\0' en `out`). false si el string canonico no se puede armar (nonce o path
// mal formados) o `cap` < 65.
bool signRequest(const HashProvider& hash, const uint8_t* secret, const char* method, const char* path,
                 uint32_t timestamp, const char* nonceHex, const uint8_t* body, size_t bodyLen, char* out,
                 size_t cap);

// `reason` del POST /sync (schemas.ts SYNC_REASONS).
enum class SyncReason : uint8_t { Timer = 0, Alarm = 1, Button = 2, Change = 3, Boot = 4 };
constexpr uint8_t SYNC_REASON_COUNT = 5;
const char* syncReasonName(SyncReason reason);

// `v` que viaja en el POST /sync y `base_v` del local_change: nunca negativos.
int32_t wireVersion(int32_t localVersion);
int32_t baseVersion(int32_t localVersion);

// `{"v":12,"batt_mv":4100,"boot":337,"fw":"1.0.0","reason":"timer"}`, en ese orden (el del
// vector 1 de docs/contract/hmac-test-vectors.md). `batt_mv` se omite si es 0 (sin lectura) y
// `fw` si no es un texto corto y seguro. Devuelve el largo o 0 si no entra.
size_t writeSyncRequest(int32_t localVersion, uint16_t battMv, uint32_t boot, const char* fw, SyncReason reason,
                        char* out, size_t cap);

enum class SyncParse : uint8_t {
  Ok,           // v, now y next_sync_s leidos; si vino `alarms`, `set` es el set nuevo y valido
  InvalidJson,
  NoMemory,
  BadShape,     // falta v o now, o `alarms` no es una lista
  BadSet,       // `alarms` vino pero alguna alarma no cumple el contrato: no se aplica nada
};
const char* syncParseName(SyncParse status);

struct SyncResponse {
  int32_t version = 0;
  uint32_t now = 0;              // epoch UTC del servidor (segundos)
  uint32_t nextSyncS = 0;        // ya acotado a [NEXT_SYNC_MIN_S, NEXT_SYNC_MAX_S]
  bool hasAlarms = false;        // la respuesta trajo `alarms` (la version difiere)
  uint8_t badIndex = 0xFF;       // BadSet: posicion de la alarma que no valida
};

// Valida TODO el set antes de devolverlo (ADR 0016: el set compacto trae solo activas; una con
// `a: 0` se ignora): ids 1..32767 sin repetir, `t` HH:MM, `d` 1..127, `p` 0|1, `n` no vacia
// (se sanea a ASCII imprimible de hasta 24, como core/alarm_set), hasta MAX_ALARMS. `set` solo
// vale con Ok y hasAlarms; su `version` es la `v` de la respuesta. Con BadSet igual quedan
// `now` y `next_sync_s` (la hora se puede corregir).
SyncParse parseSyncResponse(const char* body, size_t len, JsonArena& arena, AlarmSet& set, SyncResponse& out);

// URL del backend: `http://host[:puerto][/]`. Sin TLS (spec §16), sin path ni query: el PATH
// firmado es el pathname exacto y el servidor no tiene prefijo (ADR 0017).
constexpr size_t HOST_MAX = 63;
struct ServerUrl {
  char host[HOST_MAX + 1] = {0};
  uint16_t port = 80;
  bool valid() const { return host[0] != '\0'; }
};
bool parseServerUrl(const char* text, ServerUrl& out);
// "http://host:puerto" (sin el puerto si es 80). Devuelve el largo o 0 si no entra.
size_t formatServerUrl(const ServerUrl& url, char* out, size_t cap);

}  // namespace core
