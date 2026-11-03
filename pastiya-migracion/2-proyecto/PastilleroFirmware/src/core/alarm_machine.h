#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"
#include "core/clock.h"
#include "core/event_id.h"
#include "core/schedule.h"

// Maquina de estados de una alarma sonando (spec §7): 60 s sonando / 60 s en silencio sin
// tope, `missed` a los 180 s, confirmacion con el boton (estable 50 ms) y reanudacion desde
// la memoria RTC sin duplicar ni perder eventos. Tiempo por `Clock` (millis para el patron,
// epoch para los `ts`); todo el hardware detras de `AlarmPort` (ADR 0002).
namespace core {

// Lo que se guarda en la memoria RTC mientras dura la alarma (spec §9). Los ids se guardan
// compactos (boot, seq) y se generan una sola vez: al reanudar se reusan.
struct AlarmSnapshot {
  bool inProgress = false;
  bool missedSent = false;      // ya paso la marca de los 180 s
  bool confirmed = false;       // ya se apreto el boton
  uint8_t queued = 0;           // bits `queued::*`: que eventos ya estan en la cola de flash
  uint16_t localId = 0;
  uint8_t dayIndex = 0;         // dia local de la casilla (0 = lunes)
  uint8_t period = 0;           // 0 dia, 1 noche
  uint32_t scheduledAtUtc = 0;  // la ocurrencia: base para encadenar la siguiente
  uint32_t startedAtUtc = 0;    // t = 0 del patron y del conteo de `missed`
  uint32_t confirmedAtUtc = 0;
  EventRef startedId;
  EventRef missedId;
  EventRef confirmedId;
};

bool operator==(const AlarmSnapshot& a, const AlarmSnapshot& b);

namespace queued {
constexpr uint8_t STARTED = 0x01;
constexpr uint8_t MISSED = 0x02;
constexpr uint8_t CONFIRMED = 0x04;
}  // namespace queued

struct AlarmTiming {
  uint32_t ringOnMs = cfg::RING_ON_S * 1000u;
  uint32_t ringOffMs = cfg::RING_OFF_S * 1000u;
  uint32_t missedAfterMs = cfg::MISSED_AFTER_S * 1000u;
  uint32_t debounceMs = cfg::DEBOUNCE_MS;
};

// El hardware, visto desde la maquina. El orden de las llamadas es parte del contrato:
// `persist` va siempre antes del efecto que depende de ese estado, y `enqueue` antes de
// `flush` (CLAUDE.md: todo evento a la cola de flash antes de intentar enviarlo).
struct AlarmPort {
  virtual ~AlarmPort() = default;
  virtual void setBuzzer(bool on) = 0;
  virtual void setSlotLeds(bool on, uint8_t dayIndex, uint8_t period) = 0;
  virtual void showConfirmed(uint8_t dayIndex, uint8_t period) = 0;  // tres parpadeos y apagado
  virtual void clearWakeFlag() = 0;                                  // A1F del DS3231 (spec §6)
  virtual void persist(const AlarmSnapshot& snapshot) = 0;           // memoria RTC
  // Agrega la linea a la cola de flash. Idempotente por id: si ya estaba, devuelve true.
  virtual bool enqueue(const char* line, size_t len) = 0;
  virtual void flush() = 0;  // radio, POST /events con lo que haya en la cola, radio apagado
};

// Antirrebote por software: un cambio cuenta cuando se sostiene `stableMs`. Solo el flanco
// estable a "apretado" confirma: un boton ya apretado al empezar (o trabado) nunca confirma.
class Debouncer {
 public:
  void reset();
  bool update(bool raw, uint32_t nowMs, uint32_t stableMs);

 private:
  bool hasRaw_ = false;
  bool hasBaseline_ = false;
  bool lastRaw_ = false;
  bool stable_ = false;
  uint32_t lastChangeMs_ = 0;
};

enum class AlarmPhase : uint8_t { Idle, Ringing, Silent, Confirmed };

class AlarmMachine {
 public:
  AlarmMachine(const Clock& clock, EventIdSequence& ids, AlarmPort& port,
               AlarmTiming timing = AlarmTiming());

  // t = 0 de una ocurrencia (despertar por A1F).
  void start(const NextOccurrence& occurrence);
  // Spec §6, paso 1: el chip se reinicio con una alarma en curso. false si no hay nada que
  // reanudar. Si ya se habia confirmado, no vuelve a sonar: solo termina lo pendiente.
  // `confirmSlackMs` > 0: se reanuda para confirmar enseguida (CONFIRMAR va a RST, ADR 0004):
  // no prende el buzzer y el `missed` sale solo si ya habia pasado su hora por mas que esto
  // (el arranque tarda; una toma confirmada a los 179 s no es `missed`).
  bool resume(const AlarmSnapshot& snapshot, uint32_t confirmSlackMs = 0);
  // Llamar seguido (cada ~10 ms) con el nivel crudo del boton (D6 en bajo = true).
  void tick(bool buttonPressed);
  // Confirmacion que no pasa por `tick`: con el cableado de deep sleep (ADR 0004) CONFIRMAR va
  // a RST, asi que la pulsacion es el reinicio mismo y se confirma despues de `resume`. false
  // si no habia una alarma activa.
  bool confirmNow();

  AlarmPhase phase() const { return phase_; }
  bool active() const { return phase_ == AlarmPhase::Ringing || phase_ == AlarmPhase::Silent; }
  const AlarmSnapshot& snapshot() const { return snap_; }
  // En el minuto de silencio: cuanto falta para la proxima rafaga (0 si suena o no hay alarma).
  // La red solo se usa en ese hueco (ADR 0006).
  uint32_t silenceLeftMs() const;

 private:
  enum class EnqueueOutcome : uint8_t { Queued, Failed, Skipped };

  uint32_t elapsedMs() const;
  bool buzzerWanted(uint32_t elapsed) const;
  void emitMissed();
  void confirm();
  void finish();
  const EventRef& refFor(uint8_t bit) const;
  bool hasPending() const;
  uint8_t drainPending();
  EnqueueOutcome enqueueEvent(uint8_t bit);

  const Clock& clock_;
  EventIdSequence& ids_;
  AlarmPort& port_;
  AlarmTiming timing_;
  AlarmSnapshot snap_;
  AlarmPhase phase_ = AlarmPhase::Idle;
  uint32_t t0Ms_ = 0;
  bool buzzerOn_ = false;
  Debouncer button_;
};

}  // namespace core
