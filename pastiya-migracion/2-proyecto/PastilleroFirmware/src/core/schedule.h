#pragma once
#include <stddef.h>
#include <stdint.h>

#include "core/calendar.h"

// Calculo de la proxima ocurrencia (spec §5): hora local HH:MM + bitmask de dias,
// evaluada en hora local (UTC + TZ_OFFSET_MIN) y devuelta como epoch UTC. La Alarma 1 del
// DS3231 se arma con esa hora en core/ds3231.h. Puro: sin Arduino.h, sin time.h.
namespace core {

struct Alarm {
  uint16_t id = 0;        // `i`: local_id del servidor o provisorio >= 30000
  uint8_t hour = 0;       // `t` HH
  uint8_t minute = 0;     // `t` MM
  uint8_t days = 0;       // `d`: bitmask, bit 0 = lunes
  uint8_t period = 0;     // `p`: 0 dia, 1 noche
  bool active = false;    // `a`
  char label[25] = {0};   // `n`: <= 24 ASCII + terminador
};

struct NextOccurrence {
  bool found = false;
  uint32_t atUtc = 0;      // epoch UTC de la toma
  uint16_t alarmId = 0;
  uint8_t dayIndex = 0;    // dia local de la ocurrencia (0 = lunes): el LED de la casilla
  uint8_t period = 0;      // 0 dia, 1 noche: el LED noche
};

// Proxima ocurrencia estrictamente posterior a `nowUtc` de una alarma activa; false si la
// alarma esta inactiva o sus campos no son validos.
bool nextForAlarm(const Alarm& alarm, uint32_t nowUtc, int32_t tzOffsetMin, NextOccurrence& out);

// La mas cercana de todo el set (solo activas). Orden (hora, id): con empate exacto gana el
// menor `id`; el servidor impide dos alarmas a la misma hora en dias que solapan.
NextOccurrence nextOccurrence(const Alarm* alarms, size_t count, uint32_t nowUtc,
                              int32_t tzOffsetMin);

// La siguiente en orden (hora, id) despues de (afterUtc, afterId). Sirve para encadenar
// (spec §7): al confirmar una alarma programada en `afterUtc`, si la siguiente ya vencio
// (atUtc <= ahora) sono mientras la primera sonaba y arranca de inmediato; si no, se duerme
// hasta ella. No necesita estado extra: sale del set en flash y del snapshot RTC.
NextOccurrence nextOccurrenceAfter(const Alarm* alarms, size_t count, uint32_t afterUtc,
                                   uint16_t afterId, int32_t tzOffsetMin);

// HERENCIA de la spec vieja (deep sleep): src/ de producto NO lo usa (el light sleep se planifica
// con core::planLightSleep, ADR 0005). Queda solo por su test en test_core.
// Cuantos segundos dormir: min(next_sync, segundos hasta la alarma + margen, deepSleepMax).
// Nunca 0: un despertar inmediato en loop gasta bateria; el minimo es 1 s.
uint32_t sleepSeconds(uint32_t nowUtc, uint32_t nextSyncS, const NextOccurrence& next,
                      uint32_t marginS, uint32_t deepSleepMaxS);

}  // namespace core
