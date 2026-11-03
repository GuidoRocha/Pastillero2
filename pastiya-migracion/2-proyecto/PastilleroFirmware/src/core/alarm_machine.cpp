#include "core/alarm_machine.h"

#include "core/event_json.h"

namespace core {

namespace {

// Una alarma no suena 30 dias (las pilas no llegan); el tope evita desbordar los ms.
constexpr uint32_t MAX_RESUME_ELAPSED_S = 30u * 86400u;

// Orden en que los eventos entran a la cola: nunca se reordena (spec §8).
constexpr uint8_t PENDING_ORDER[3] = {queued::STARTED, queued::MISSED, queued::CONFIRMED};

}  // namespace

bool operator==(const AlarmSnapshot& a, const AlarmSnapshot& b) {
  return a.inProgress == b.inProgress && a.missedSent == b.missedSent &&
         a.confirmed == b.confirmed && a.queued == b.queued && a.localId == b.localId &&
         a.dayIndex == b.dayIndex && a.period == b.period &&
         a.scheduledAtUtc == b.scheduledAtUtc && a.startedAtUtc == b.startedAtUtc &&
         a.confirmedAtUtc == b.confirmedAtUtc && a.startedId == b.startedId &&
         a.missedId == b.missedId && a.confirmedId == b.confirmedId;
}

// --- Debouncer ------------------------------------------------------------------------

void Debouncer::reset() {
  hasRaw_ = false;
  hasBaseline_ = false;
  lastRaw_ = false;
  stable_ = false;
  lastChangeMs_ = 0;
}

bool Debouncer::update(bool raw, uint32_t nowMs, uint32_t stableMs) {
  if (!hasRaw_ || raw != lastRaw_) {
    hasRaw_ = true;
    lastRaw_ = raw;
    lastChangeMs_ = nowMs;
  }
  if (nowMs - lastChangeMs_ < stableMs) return false;
  if (!hasBaseline_) {
    // La primera lectura estable es la referencia: si ya estaba apretado no es una pulsacion.
    hasBaseline_ = true;
    stable_ = raw;
    return false;
  }
  if (raw == stable_) return false;
  stable_ = raw;
  return stable_;
}

// --- AlarmMachine ------------------------------------------------------------------------

AlarmMachine::AlarmMachine(const Clock& clock, EventIdSequence& ids, AlarmPort& port,
                           AlarmTiming timing)
    : clock_(clock), ids_(ids), port_(port), timing_(timing) {}

void AlarmMachine::start(const NextOccurrence& occurrence) {
  snap_ = AlarmSnapshot();
  snap_.inProgress = true;
  snap_.localId = occurrence.alarmId;
  snap_.dayIndex = occurrence.dayIndex;
  snap_.period = occurrence.period;
  snap_.scheduledAtUtc = occurrence.atUtc;
  snap_.startedAtUtc = clock_.nowUtc();
  // Sin provisionar no hay id: igual suena (la alarma no depende de la red ni del servidor).
  ids_.nextRef(snap_.startedId);
  port_.persist(snap_);  // 1. el estado antes que cualquier efecto

  t0Ms_ = clock_.millis();
  button_.reset();
  buzzerOn_ = true;
  phase_ = AlarmPhase::Ringing;
  port_.setBuzzer(true);  // 2. suena ya
  port_.setSlotLeds(true, snap_.dayIndex, snap_.period);
  port_.clearWakeFlag();  // 3. spec §6: A1F recien despues de arrancar el buzzer

  if (drainPending() > 0) port_.flush();  // 4. alarm_started a la cola y al servidor
}

bool AlarmMachine::resume(const AlarmSnapshot& snapshot, uint32_t confirmSlackMs) {
  if (!snapshot.inProgress) return false;
  snap_ = snapshot;
  const uint32_t now = clock_.nowUtc();
  uint32_t elapsedS = now > snap_.startedAtUtc ? now - snap_.startedAtUtc : 0;
  if (elapsedS > MAX_RESUME_ELAPSED_S) elapsedS = MAX_RESUME_ELAPSED_S;
  // El patron y el `missed` se cuentan desde `startedAtUtc`, no desde este arranque.
  t0Ms_ = clock_.millis() - elapsedS * 1000u;
  button_.reset();

  if (snap_.confirmed) {
    // Se reinicio despues del boton: no vuelve a sonar, solo termina lo que faltaba.
    buzzerOn_ = false;
    phase_ = AlarmPhase::Confirmed;
    port_.setBuzzer(false);
    port_.setSlotLeds(false, snap_.dayIndex, snap_.period);
    port_.clearWakeFlag();
    finish();
    return true;
  }

  const bool confirming = confirmSlackMs > 0;
  buzzerOn_ = !confirming && buzzerWanted(elapsedMs());
  phase_ = buzzerOn_ || confirming ? AlarmPhase::Ringing : AlarmPhase::Silent;
  port_.setBuzzer(buzzerOn_);
  port_.setSlotLeds(true, snap_.dayIndex, snap_.period);
  port_.clearWakeFlag();  // por si el corte fue antes de limpiarla: la proxima alarma la necesita
  if (drainPending() > 0) port_.flush();
  const uint64_t missedAt = static_cast<uint64_t>(timing_.missedAfterMs) + confirmSlackMs;
  if (!snap_.missedSent && elapsedMs() >= missedAt) emitMissed();
  return true;
}

void AlarmMachine::tick(bool buttonPressed) {
  if (!active()) return;
  const uint32_t nowMs = clock_.millis();
  if (button_.update(buttonPressed, nowMs, timing_.debounceMs)) {
    confirm();
    return;
  }
  const uint32_t elapsed = nowMs - t0Ms_;
  if (!snap_.missedSent && elapsed >= timing_.missedAfterMs) emitMissed();

  const bool want = buzzerWanted(elapsed);
  if (want == buzzerOn_) return;
  buzzerOn_ = want;
  phase_ = want ? AlarmPhase::Ringing : AlarmPhase::Silent;
  port_.setBuzzer(want);
  // Reintento acotado de lo que no entro a la cola: una vez por cambio de fase (~1 por
  // minuto), nunca en cada tick (CLAUDE.md: ninguna escritura a flash en bucle).
  if (hasPending() && drainPending() > 0) port_.flush();
}

bool AlarmMachine::confirmNow() {
  if (!active()) return false;
  confirm();
  return true;
}

uint32_t AlarmMachine::elapsedMs() const { return clock_.millis() - t0Ms_; }

uint32_t AlarmMachine::silenceLeftMs() const {
  if (phase_ != AlarmPhase::Silent) return 0;
  const uint32_t cycle = timing_.ringOnMs + timing_.ringOffMs;
  if (cycle == 0 || timing_.ringOffMs == 0) return 0;
  const uint32_t inCycle = elapsedMs() % cycle;
  return inCycle >= timing_.ringOnMs ? cycle - inCycle : 0;
}

bool AlarmMachine::buzzerWanted(uint32_t elapsed) const {
  const uint32_t cycle = timing_.ringOnMs + timing_.ringOffMs;
  if (cycle == 0 || timing_.ringOffMs == 0) return true;
  return elapsed % cycle < timing_.ringOnMs;
}

void AlarmMachine::emitMissed() {
  snap_.missedSent = true;
  ids_.nextRef(snap_.missedId);
  port_.persist(snap_);  // el id queda guardado antes de encolar: un reset lo reusa
  if (drainPending() > 0) port_.flush();
}

void AlarmMachine::confirm() {
  snap_.confirmed = true;
  snap_.confirmedAtUtc = clock_.nowUtc();
  ids_.nextRef(snap_.confirmedId);
  port_.persist(snap_);  // antes de apagar: si el corte cae aca, al volver no suena de nuevo
  buzzerOn_ = false;
  phase_ = AlarmPhase::Confirmed;
  port_.setBuzzer(false);
  port_.showConfirmed(snap_.dayIndex, snap_.period);
  finish();
}

void AlarmMachine::finish() {
  const uint8_t added = drainPending();
  if (!hasPending()) {
    // Todo en la cola de flash: la alarma deja de estar en curso para la memoria RTC.
    snap_.inProgress = false;
    port_.persist(snap_);
  }
  if (added > 0) port_.flush();
}

const EventRef& AlarmMachine::refFor(uint8_t bit) const {
  if (bit == queued::MISSED) return snap_.missedId;
  if (bit == queued::CONFIRMED) return snap_.confirmedId;
  return snap_.startedId;
}

bool AlarmMachine::hasPending() const {
  for (uint8_t bit : PENDING_ORDER) {
    if (!refFor(bit).empty() && (snap_.queued & bit) == 0) return true;
  }
  return false;
}

uint8_t AlarmMachine::drainPending() {
  uint8_t changed = 0;
  uint8_t added = 0;
  for (uint8_t bit : PENDING_ORDER) {
    if (refFor(bit).empty() || (snap_.queued & bit) != 0) continue;
    const EnqueueOutcome outcome = enqueueEvent(bit);
    if (outcome == EnqueueOutcome::Failed) break;  // en orden: los siguientes esperan
    snap_.queued = static_cast<uint8_t>(snap_.queued | bit);
    changed += 1;
    if (outcome == EnqueueOutcome::Queued) added += 1;
  }
  if (changed > 0) port_.persist(snap_);  // recien ahora: si el corte fue antes, se reencola
  return added;
}

AlarmMachine::EnqueueOutcome AlarmMachine::enqueueEvent(uint8_t bit) {
  EventType type = EventType::AlarmStarted;
  uint32_t ts = snap_.startedAtUtc;
  if (bit == queued::MISSED) {
    type = EventType::Missed;
    // Determinista: el mismo `ts` aunque se reencole despues de un reset.
    ts = snap_.startedAtUtc + timing_.missedAfterMs / 1000u;
  } else if (bit == queued::CONFIRMED) {
    type = EventType::Confirmed;
    ts = snap_.confirmedAtUtc;
  }
  char id[EVENT_ID_MAX];
  char line[EVENT_LINE_SMALL];
  // Un evento que no se puede representar en el contrato (p. ej. alarma 0) se descarta en
  // vez de trabar la alarma para siempre.
  if (!ids_.format(refFor(bit), id, sizeof(id))) return EnqueueOutcome::Skipped;
  const size_t len = writeAlarmEvent(type, id, ts, snap_.localId, line, sizeof(line));
  if (len == 0) return EnqueueOutcome::Skipped;
  return port_.enqueue(line, len) ? EnqueueOutcome::Queued : EnqueueOutcome::Failed;
}

}  // namespace core
