#pragma once
#include <stddef.h>
#include <stdint.h>

#include "config.h"
#include "core/alarm_set.h"
#include "core/config_menu.h"
#include "core/elapsed.h"

// Lo que se edito en el modo de configuracion, en la memoria RTC (ADR 0004), puro. CONFIRMAR
// va a RST: "guardar y salir" es un reinicio, asi que lo editado tiene que estar fuera de la
// RAM antes de que lo aprieten. Se guarda en cada cambio la DIFERENCIA con el set de
// /alarms.json (alarmas nuevas o cambiadas completas, ids borrados), la hora fijada y el
// proximo id provisorio. Al arrancar por CONFIRMAR se aplica sobre el set de flash.
namespace core {

constexpr uint8_t DRAFT_MAX_UPSERTS = 10;
constexpr uint8_t DRAFT_MAX_DELETES = cfg::MAX_ALARMS;
constexpr size_t DRAFT_BYTES = 216;  // multiplo de 4: bloques 138..191 de la memoria RTC
// stagedAtMonoMs con este valor: la hora se fijo al guardar (sin tiempo transcurrido).
constexpr uint32_t STAGED_AT_SAVE = UINT32_MAX;

struct ConfigDraft {
  uint16_t nextProvisionalId = 0;
  bool timeStaged = false;
  StagedTime time;
  uint32_t stagedAtMonoMs = STAGED_AT_SAVE;
  uint32_t enteredUtc = 0;  // hora al entrar al menu (0 sin hora): lo de antes no suena
  uint8_t upsertCount = 0;
  Alarm upserts[DRAFT_MAX_UPSERTS];
  uint8_t deleteCount = 0;
  uint16_t deletes[DRAFT_MAX_DELETES] = {0};
  // Lo ultimo no entro en la memoria RTC: este borrador es el anterior (CONFIRMAR guarda parcial).
  bool partial = false;
  // Lo que se estaba editando no valida (core::MenuReject): CONFIRMAR no lo guarda y lo avisa.
  uint8_t reject = 0;

  bool hasAlarmChanges() const { return upsertCount > 0 || deleteCount > 0; }
};

bool sameAlarm(const Alarm& a, const Alarm& b);

// Diferencia entre el set guardado y el editado. false si no entra en el borrador.
bool buildDraft(const AlarmSet& original, const AlarmSet& edited, ConfigDraft& out);
// El set guardado + el borrador (ordenado por hora).
void applyDraft(const AlarmSet& original, const ConfigDraft& draft, AlarmSet& out);

// false si no entra en DRAFT_BYTES (etiquetas largas o demasiados cambios).
bool encodeDraft(const ConfigDraft& draft, uint8_t* out);
bool decodeDraft(const uint8_t* in, ConfigDraft& out);

// Cuanto paso desde que se fijo la hora en el menu hasta ahora, al arrancar por CONFIRMAR:
// lo medido desde el ultimo guardado del estado (wakeElapsedMs) mas lo que va del momento en
// que se fijo la hora al guardado (savedMonoMs - stagedAtMonoMs, los dos uint32 del mismo
// arranque). Si la hora se fijo DESPUES del ultimo guardado (persistState corre cada 1 s y el
// menu no lo llama) la resta sin signo daba ~4,29e9 y el reloj quedaba ~49,7 dias adelantado:
// con core::elapsedMs da 0 (error <= AWAKE_PERSIST_MS, que ya se reporta como errorMs).
inline uint64_t stagedElapsedMs(uint64_t wakeElapsedMs, uint32_t savedMonoMs, uint32_t stagedAtMonoMs) {
  if (stagedAtMonoMs == STAGED_AT_SAVE) return wakeElapsedMs;
  return wakeElapsedMs + elapsedMs(savedMonoMs, stagedAtMonoMs);
}

}  // namespace core
