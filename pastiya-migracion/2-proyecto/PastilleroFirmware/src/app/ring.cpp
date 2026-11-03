#include "app/ring.h"

#include <Arduino.h>

#include <stdio.h>

#include "config.h"
#include "core/display_text.h"
#include "core/elapsed.h"
#include "core/sleep_plan.h"
#include "hal/board.h"
#include "hal/lcd.h"
#include "hal/rtc_mem.h"

namespace app {

namespace {

constexpr uint32_t GREEN_BLINK_MS = 200;  // 3 parpadeos: 200 prendido / 200 apagado
constexpr uint8_t GREEN_BLINKS = 3;

}  // namespace

void RingPort::setAlarmText(uint32_t scheduledUtc, const char* label, bool test) {
  scheduledUtc_ = scheduledUtc;
  test_ = test;
  snprintf(label_, sizeof(label_), "%s", label != nullptr ? label : "");
}

bool RingPort::confirmedShowing() const {
  return confirming_ && core::elapsedMs(millis(), confirmedAtMs_) < cfg::CONFIRMED_SHOW_MS;
}

void RingPort::setBuzzer(bool on) {
  if (on && !sound_) soundSinceMs_ = millis();
  sound_ = on;
  if (!on) hal::buzzer(false);
  Serial.printf("[alarma] %s\n", on ? "suena" : "silencio");
}

void RingPort::setSlotLeds(bool on, uint8_t, uint8_t) {
  visual_ = on;
  blinkOn_ = on;
  lastBlinkMs_ = millis();
  visualSinceMs_ = lastBlinkMs_;
  if (on) {
    confirming_ = false;
    lcd_.cursor(-1);
    lcd_.backlight(true);
    hal::ledBlue(true);
  } else {
    hal::ledBlue(false);
  }
}

void RingPort::showConfirmed(uint8_t, uint8_t) {
  visual_ = false;
  sound_ = false;
  hal::buzzer(false);
  hal::ledBlue(false);
  confirming_ = true;
  confirmedAtMs_ = millis();
  const uint32_t now = clock_ != nullptr ? clock_->nowUtc() : 0;
  if (now != 0) {
    const core::LocalDateTime t = core::toLocal(now, cfg::TZ_OFFSET_MIN);
    snprintf(confirmedRow_, sizeof(confirmedRow_), "Tomada %02u:%02u", static_cast<unsigned>(t.hour),
             static_cast<unsigned>(t.minute));
  } else {
    snprintf(confirmedRow_, sizeof(confirmedRow_), "Tomada");
  }
  lcd_.backlight(true);
  Serial.printf("[alarma] toma confirmada (%s)\n", confirmedRow_);
}

void RingPort::persist(const core::AlarmSnapshot& snapshot) {
  hal::buzzer(false);  // ver enqueue: el patron lo retoma el proximo tick()
  uint8_t slot[core::SNAPSHOT_SLOT_BYTES];
  const uint8_t index = core::encodeSnapshotSlot(snapshot, cursor_, slot);
  hal::rtcWrite(static_cast<uint8_t>(hal::RTC_BLOCK_SNAPSHOT + index * core::SNAPSHOT_SLOT_BYTES / 4), slot,
                sizeof(slot));
}

bool RingPort::enqueue(const char* line, size_t len) {
  if (queue_ == nullptr) return false;
  // La maquina encola en medio de una rafaga (p. ej. `missed` a los 180 s, con el pin en
  // ALTO). Con la cola llena el enqueue reescribe /queue.jsonl entero y el corte de 1 s del
  // loop no corre mientras tanto: el buzzer (sin transistor) se apaga antes de tocar la flash.
  hal::buzzer(false);
  const core::EnqueueResult r = queue_->enqueue(line, len);
  if (r.dropped > 0) {
    dropped_ += r.dropped;
    droppedDirty_ = true;
  }
  const bool ok = r.status == core::EnqueueStatus::Appended || r.status == core::EnqueueStatus::AlreadyQueued;
  if (r.status == core::EnqueueStatus::Appended && queued_ < cfg::QUEUE_MAX) queued_ += 1;
  Serial.printf("[cola] %.*s -> %s\n", static_cast<int>(len), line, ok ? "encolado" : "ERROR");
  return ok;
}

void RingPort::tick() {
  const uint32_t now = millis();
  // Buzzer: rafagas mientras la maquina esta en la fase sonando.
  hal::buzzer(sound_ && core::ringBuzzerOn(core::elapsedMs(now, soundSinceMs_)));

  if (visual_) {
    char row0[core::ROW_CAP];
    char row1[core::ROW_CAP];
    const uint32_t slot = (now - visualSinceMs_) / cfg::LABEL_PAGE_MS;
    if (scheduledUtc_ != 0 && slot % 2u == 0) {
      core::ringRow0(scheduledUtc_, cfg::TZ_OFFSET_MIN, row0, sizeof(row0));
    } else {
      // Alterna con la hora y el dia de la toma: que la pantalla diga que es el momento (28/10).
      snprintf(row0, sizeof(row0), "Es la hora!");
    }
    if (test_) {
      snprintf(row1, sizeof(row1), missed_ && slot % 2u == 0 ? "NO TOMADA" : "Prueba");
    } else if (label_[0] == '\0') {
      snprintf(row1, sizeof(row1), missed_ && slot % 2u == 0 ? "NO TOMADA" : "TOMAR PASTILLA");
    } else if (missed_) {
      // "NO TOMADA" alterna con el nombre y el color: sigue sonando y hay que saber cual tomar.
      if (slot % 2u == 0) {
        snprintf(row1, sizeof(row1), "NO TOMADA");
      } else {
        core::labelPage(label_, static_cast<uint8_t>((slot / 2u) % 2u), row1, sizeof(row1));
      }
    } else {
      core::labelPage(label_, static_cast<uint8_t>(slot % 2u), row1, sizeof(row1));
    }
    lcd_.show(row0, row1);
    // La luz del LCD queda fija: titilando costaba leer la pantalla (pedido del duenio). Titila
    // solo el LED azul.
    lcd_.backlight(true);
    if (core::elapsedMs(now, lastBlinkMs_) >= cfg::RING_BLINK_MS) {
      lastBlinkMs_ = now;
      blinkOn_ = !blinkOn_;
      hal::ledBlue(blinkOn_);
    }
  } else if (confirming_) {
    lcd_.backlight(true);
    const uint32_t t = core::elapsedMs(now, confirmedAtMs_);
    char row1[core::ROW_CAP];
    if (test_) {
      snprintf(row1, sizeof(row1), "Prueba");
    } else {
      core::labelPage(label_, static_cast<uint8_t>((t / cfg::LABEL_PAGE_MS) % 2u), row1, sizeof(row1));
    }
    lcd_.show(confirmedRow_, row1);
    const bool green = t < GREEN_BLINKS * 2u * GREEN_BLINK_MS && (t / GREEN_BLINK_MS) % 2u == 0;
    hal::ledGreen(green);
    if (t >= cfg::CONFIRMED_SHOW_MS) {
      confirming_ = false;
      hal::ledGreen(false);
    }
  }
}

void RingPort::stopAll() {
  sound_ = false;
  visual_ = false;
  confirming_ = false;
  hal::quietOutputs();
}

}  // namespace app
