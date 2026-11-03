#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"
#include "core/device_api.h"
#include "core/wake_state.h"

// Cuando prender la radio para hablar con el backend (ADR 0006), puro. El reloj es el monotono
// del firmware (ms, incluye el light sleep). Reglas:
// - Eventos en cuanto ocurren; un sync forzado (boton, cambio local, arranque) tambien.
// - Sync periodico cada `next_sync_s` del servidor (default 3600).
// - Nunca con el buzzer en una rafaga, ni en el menu: sonando, solo eventos y solo en el minuto
//   de silencio si queda tiempo para el tope de la conexion; el sync espera a que termine.
// - Nada si una toma vence antes de que la conexion pueda terminar.
// - Falla: reintentos a 1, 5, 15 y 60 min (y despues cada 60). Un pedido nuevo no salta la
//   espera, salvo el boton (la vinculacion la esta haciendo alguien).
// - 401 (firma u hora): sin reintentos en bucle; espera al proximo NTP bueno o al proximo sync
//   periodico.
namespace core {

// Lo que hace el equipo ahora, visto desde la red.
enum class NetActivity : uint8_t {
  Idle,           // reposo o dormido
  RingingSilent,  // sonando, en el minuto de silencio
  Busy,           // sonando con rafagas, mostrando la confirmacion o en el menu
};

struct NetGate {
  bool configured = false;  // codigo + secreto + URL del servidor
  bool wifi = false;        // red guardada
  bool clockValid = false;  // sin hora no hay X-Timestamp
  bool radioBusy = false;   // NTP, portal o una conexion en curso
  NetActivity activity = NetActivity::Idle;
  uint32_t silenceLeftMs = 0;   // con RingingSilent
  uint32_t doseInMs = NO_TARGET;  // hasta la proxima toma
  bool queueHasEvents = false;
};

struct SessionPlan {
  bool start = false;
  bool events = false;  // POST /events con lo que haya en la cola
  bool sync = false;    // POST /sync despues
  SyncReason reason = SyncReason::Timer;
  uint32_t budgetMs = 0;  // tope de la conexion entera (radio prendida)
};

enum class SessionOutcome : uint8_t {
  Ok,            // todo lo planeado salio (o los eventos, si el sync no tocaba)
  NetError,      // sin Wi-Fi, sin conexion, timeout
  ServerError,   // 4xx (menos 401/429), 5xx o respuesta ilegible
  RateLimited,   // 429
  Unauthorized,  // 401: firma u hora
  Aborted,       // cortada por una toma o el menu: no cuenta como falla
};
const char* sessionOutcomeName(SessionOutcome outcome);

// Lo que sobrevive a CONFIRMAR (memoria RTC, core/wake_state).
struct SyncPersist {
  uint32_t dueInMs = NO_TARGET;
  uint8_t flags = 0;
};

constexpr uint8_t BACKOFF_STEPS = 4;
constexpr uint32_t BACKOFF_MS[BACKOFF_STEPS] = {60000u, 300000u, 900000u, 3600000u};
// Una toma que vence antes de esto no deja empezar una conexion (el tope + margen).
constexpr uint32_t DOSE_GUARD_MS = cfg::AWAKE_BUDGET_MS + 5000u;
// Sonando: minimo de silencio que tiene que quedar, y margen antes de la proxima rafaga.
constexpr uint32_t SILENCE_MARGIN_MS = 3000u;
constexpr uint32_t SILENCE_MIN_MS = 8000u;

class SyncScheduler {
 public:
  void restore(const SyncPersist& persisted, uint64_t nowMs);
  SyncPersist save(uint64_t nowMs) const;

  void requestEvents() { events_ = true; }
  void requestSync(SyncReason reason);
  // Consola `sync`: limpia la espera, el bloqueo por 401 y el backoff; sync ya.
  void forceNow(uint64_t nowMs);
  // NTP bueno: si estaba bloqueado por un 401, se intenta de nuevo ya.
  void onClockFixed(uint64_t nowMs);
  void setNextSyncS(uint32_t s);

  SessionPlan plan(uint64_t nowMs, const NetGate& gate) const;
  // Para el plan de sueno: ms hasta el proximo intento (0 = ya), NO_TARGET si no hay nada
  // agendado o si lo que espera depende de otra cosa (la red, la hora, una toma).
  uint32_t msUntilAttempt(uint64_t nowMs, const NetGate& gate) const;
  // `planned`: lo que se planeo; `syncDone` / `eventsDone`: lo que salio bien.
  void onSessionDone(uint64_t nowMs, const SessionPlan& planned, SessionOutcome outcome, bool eventsDone,
                     bool syncDone);

  // Para `net` y los tests.
  bool authBlocked() const { return auth_; }
  bool waiting() const { return waiting_; }
  uint8_t backoffStep() const { return step_; }
  bool syncPending() const { return syncPending_; }
  bool eventsPending() const { return events_; }
  SyncReason pendingReason() const { return reason_; }
  uint32_t nextSyncS() const { return nextSyncS_; }
  // ms hasta dueAt (0 si ya paso); NO_TARGET si no hay nada agendado.
  uint32_t dueInMs(uint64_t nowMs) const;

 private:
  bool reached(uint64_t nowMs) const { return hasDue_ && nowMs >= dueAtMs_; }

  bool hasDue_ = false;
  uint64_t dueAtMs_ = 0;  // sync periodico o, con waiting_/auth_, fin de la espera
  bool waiting_ = false;  // espera de un reintento tras una falla
  bool auth_ = false;     // bloqueado por un 401
  uint8_t step_ = 0;      // proximo escalon de BACKOFF_MS
  bool events_ = false;   // hay eventos nuevos desde la ultima conexion buena
  bool syncPending_ = false;
  SyncReason reason_ = SyncReason::Timer;
  uint32_t nextSyncS_ = cfg::DEFAULT_SYNC_S;
};

}  // namespace core
