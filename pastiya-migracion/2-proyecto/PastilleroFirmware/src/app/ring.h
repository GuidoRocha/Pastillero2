#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"
#include "core/alarm_machine.h"
#include "core/clock.h"
#include "core/event_queue.h"
#include "core/snapshot_codec.h"
#include "core/sync_plan.h"

namespace hal {
class Lcd;
}

// AlarmPort del armado con deep sleep (ADR 0004): no hay LED de casilla ni DS3231. "Suena" =
// rafagas de 3 bips; "LED de casilla" = LCD con la toma programada ("08:00 Mi 28/10") y el
// nombre + color (alternando cada 2 s si no entran), con la luz de fondo y el LED azul
// titilando cada 400 ms ("NO TOMADA" despues de los 180 s); confirmacion = 3 parpadeos
// verdes + "Tomada HH:MM" 5 s. Todo por millis: nada bloquea, `tick()` lo avanza.
namespace app {

class RingPort final : public core::AlarmPort {
 public:
  RingPort(hal::Lcd& lcd, core::EventQueue*& queue, uint32_t& dropped, bool& droppedDirty)
      : lcd_(lcd), queue_(queue), dropped_(dropped), droppedDirty_(droppedDirty) {}

  // La toma que suena: hora programada y etiqueta (nombre + color); `test` = `ring` de consola.
  void setAlarmText(uint32_t scheduledUtc, const char* label, bool test);
  void setMissed(bool missed) { missed_ = missed; }
  // Para "Tomada HH:MM" (hora local de la confirmacion).
  void setClock(const core::Clock* clock) { clock_ = clock; }
  // Estado de la memoria RTC al arrancar (para seguir alternando las ranuras).
  void setSnapshotCursor(const core::SnapshotCursor& c) { cursor_ = c; }

  void tick();
  bool visualActive() const { return visual_; }
  bool confirmedShowing() const;
  void stopAll();  // todo apagado (al salir del modo alarma)

  // AlarmPort
  void setBuzzer(bool on) override;
  void setSlotLeds(bool on, uint8_t dayIndex, uint8_t period) override;
  void showConfirmed(uint8_t dayIndex, uint8_t period) override;
  void clearWakeFlag() override {}  // sin DS3231: no hay A1F
  void persist(const core::AlarmSnapshot& snapshot) override;
  bool enqueue(const char* line, size_t len) override;
  // No prende la radio aca (la maquina lo llama en plena rafaga): avisa al planificador, que
  // manda en el minuto de silencio o al terminar (core/sync_plan, ADR 0006).
  void flush() override {
    if (sync_ != nullptr) sync_->requestEvents();
  }
  void setScheduler(core::SyncScheduler* sync) { sync_ = sync; }
  // Eventos en la cola (aproximado: sube con cada linea nueva; la app lo corrige al arrancar y
  // despues de compactar). Para no leer /queue.jsonl en cada vuelta del loop.
  uint16_t queued() const { return queued_; }
  void setQueued(uint16_t n) { queued_ = n; }

 private:
  core::SyncScheduler* sync_ = nullptr;
  uint16_t queued_ = 0;
  hal::Lcd& lcd_;
  core::EventQueue*& queue_;
  uint32_t& dropped_;
  bool& droppedDirty_;
  const core::Clock* clock_ = nullptr;
  core::SnapshotCursor cursor_;
  bool sound_ = false;
  uint32_t soundSinceMs_ = 0;
  bool visual_ = false;
  bool blinkOn_ = false;
  uint32_t lastBlinkMs_ = 0;
  uint32_t visualSinceMs_ = 0;
  bool missed_ = false;
  bool test_ = false;
  uint32_t scheduledUtc_ = 0;
  char label_[cfg::LABEL_MAX + 1] = {0};
  char confirmedRow_[17] = {0};
  bool confirming_ = false;
  uint32_t confirmedAtMs_ = 0;
};

}  // namespace app
