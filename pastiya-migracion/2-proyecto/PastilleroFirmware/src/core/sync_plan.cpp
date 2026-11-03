#include "core/sync_plan.h"

namespace core {

namespace {

constexpr uint8_t F_STEP = 0x03;
constexpr uint8_t F_WAITING = 0x04;
constexpr uint8_t F_AUTH = 0x08;
constexpr uint8_t F_SYNC = 0x10;
constexpr uint8_t REASON_SHIFT = 5;

// Si se juntan varios pedidos, el `reason` mas especifico (es informativo para el servidor).
uint8_t priority(SyncReason r) {
  switch (r) {
    case SyncReason::Timer: return 0;
    case SyncReason::Alarm: return 1;
    case SyncReason::Change: return 2;
    case SyncReason::Button: return 3;
    case SyncReason::Boot: return 4;
  }
  return 0;
}

uint32_t clampMs(uint64_t ms) { return ms >= NO_TARGET ? NO_TARGET - 1 : static_cast<uint32_t>(ms); }

}  // namespace

const char* sessionOutcomeName(SessionOutcome outcome) {
  switch (outcome) {
    case SessionOutcome::Ok: return "ok";
    case SessionOutcome::NetError: return "sin conexion";
    case SessionOutcome::ServerError: return "error del servidor";
    case SessionOutcome::RateLimited: return "demasiados pedidos (429)";
    case SessionOutcome::Unauthorized: return "no autorizado (401: firma u hora)";
    case SessionOutcome::Aborted: return "cortada (toma o menu)";
  }
  return "?";
}

void SyncScheduler::restore(const SyncPersist& p, uint64_t nowMs) {
  hasDue_ = p.dueInMs != NO_TARGET;
  dueAtMs_ = hasDue_ ? nowMs + p.dueInMs : 0;
  step_ = static_cast<uint8_t>(p.flags & F_STEP);
  waiting_ = (p.flags & F_WAITING) != 0;
  auth_ = (p.flags & F_AUTH) != 0;
  syncPending_ = (p.flags & F_SYNC) != 0;
  const uint8_t r = static_cast<uint8_t>(p.flags >> REASON_SHIFT);
  reason_ = r < SYNC_REASON_COUNT ? static_cast<SyncReason>(r) : SyncReason::Timer;
  if (!hasDue_) {
    waiting_ = false;  // una espera sin fin no existe
    auth_ = false;
  }
}

SyncPersist SyncScheduler::save(uint64_t nowMs) const {
  SyncPersist p;
  p.dueInMs = dueInMs(nowMs);
  p.flags = static_cast<uint8_t>((step_ & F_STEP) | (waiting_ ? F_WAITING : 0) | (auth_ ? F_AUTH : 0) |
                                 (syncPending_ ? F_SYNC : 0) |
                                 (static_cast<uint8_t>(reason_) << REASON_SHIFT));
  return p;
}

uint32_t SyncScheduler::dueInMs(uint64_t nowMs) const {
  if (!hasDue_) return NO_TARGET;
  return dueAtMs_ > nowMs ? clampMs(dueAtMs_ - nowMs) : 0;
}

void SyncScheduler::requestSync(SyncReason reason) {
  if (!syncPending_ || priority(reason) > priority(reason_)) reason_ = reason;
  syncPending_ = true;
  // El boton lo aprieta alguien que esta vinculando desde el bot: no espera el reintento (el
  // bloqueo por 401 si, porque fallaria igual).
  if (reason == SyncReason::Button) waiting_ = false;
}

void SyncScheduler::forceNow(uint64_t nowMs) {
  waiting_ = false;
  auth_ = false;
  step_ = 0;
  events_ = true;
  requestSync(SyncReason::Timer);
  if (hasDue_ && dueAtMs_ > nowMs) dueAtMs_ = nowMs;
}

void SyncScheduler::onClockFixed(uint64_t nowMs) {
  if (!auth_) return;
  auth_ = false;
  hasDue_ = true;
  dueAtMs_ = nowMs;
}

void SyncScheduler::setNextSyncS(uint32_t s) {
  nextSyncS_ = s < NEXT_SYNC_MIN_S ? NEXT_SYNC_MIN_S : s > NEXT_SYNC_MAX_S ? NEXT_SYNC_MAX_S : s;
}

SessionPlan SyncScheduler::plan(uint64_t nowMs, const NetGate& gate) const {
  SessionPlan p;
  if (!gate.configured || !gate.wifi || !gate.clockValid || gate.radioBusy) return p;
  if (gate.activity == NetActivity::Busy) return p;
  const bool due = reached(nowMs);
  if ((waiting_ || auth_) && !due) return p;  // espera tras una falla
  // `due` es el sync periodico o el fin de la espera: en los dos casos toca sincronizar.
  const bool wantSync = syncPending_ || due;
  // Con la radio prendida para un sync, primero sale lo que haya en la cola (un local_change
  // antes que el set del servidor, ADR 0006). Sonando no hay sync: solo los eventos nuevos.
  const bool ringing = gate.activity == NetActivity::RingingSilent;
  const bool wantEvents = gate.queueHasEvents && (events_ || due || (wantSync && !ringing));
  if (!wantSync && !wantEvents) return p;
  if (gate.doseInMs != NO_TARGET && gate.doseInMs < DOSE_GUARD_MS) return p;  // despues de la toma
  p.reason = syncPending_ ? reason_ : SyncReason::Timer;
  p.budgetMs = cfg::AWAKE_BUDGET_MS;
  if (ringing) {
    // Sonando: solo eventos, solo si el silencio alcanza; el sync (y aplicar un set) al terminar.
    if (!wantEvents || gate.silenceLeftMs < SILENCE_MIN_MS) return p;
    const uint32_t room = gate.silenceLeftMs - SILENCE_MARGIN_MS;
    if (room < p.budgetMs) p.budgetMs = room;
    p.events = true;
    p.sync = false;
  } else {
    p.events = wantEvents;
    p.sync = wantSync;
  }
  p.start = true;
  return p;
}

uint32_t SyncScheduler::msUntilAttempt(uint64_t nowMs, const NetGate& gate) const {
  if (!gate.configured || !gate.wifi || !gate.clockValid || gate.radioBusy) return NO_TARGET;
  if (plan(nowMs, gate).start) return 0;
  // Vencido pero frenado por otra cosa (una toma encima, sonando): lo despierta la toma.
  if (!hasDue_ || reached(nowMs)) return NO_TARGET;
  return clampMs(dueAtMs_ - nowMs);
}

void SyncScheduler::onSessionDone(uint64_t nowMs, const SessionPlan& planned, SessionOutcome outcome,
                                  bool eventsDone, bool syncDone) {
  if (outcome == SessionOutcome::Aborted) {
    if (eventsDone) events_ = false;
    if (syncDone) {
      syncPending_ = false;
      reason_ = SyncReason::Timer;
      hasDue_ = true;
      dueAtMs_ = nowMs + static_cast<uint64_t>(nextSyncS_) * 1000u;
    }
    return;
  }
  if (eventsDone) events_ = false;
  if (syncDone) {
    syncPending_ = false;
    reason_ = SyncReason::Timer;
  } else if (planned.sync && !syncPending_) {
    // Era el periodico (o el fin de una espera): queda pendiente para el reintento.
    syncPending_ = true;
    reason_ = planned.reason;
  }
  switch (outcome) {
    case SessionOutcome::Ok:
      waiting_ = false;
      auth_ = false;
      step_ = 0;
      if (syncDone) {
        hasDue_ = true;
        dueAtMs_ = nowMs + static_cast<uint64_t>(nextSyncS_) * 1000u;
      }
      break;
    case SessionOutcome::Unauthorized:
      // Sin bucle: hasta el proximo NTP (onClockFixed) o el proximo sync periodico.
      auth_ = true;
      waiting_ = false;
      hasDue_ = true;
      dueAtMs_ = nowMs + static_cast<uint64_t>(nextSyncS_) * 1000u;
      break;
    default:
      waiting_ = true;
      hasDue_ = true;
      dueAtMs_ = nowMs + BACKOFF_MS[step_];
      if (step_ + 1 < BACKOFF_STEPS) step_ += 1;
      break;
  }
}

}  // namespace core
