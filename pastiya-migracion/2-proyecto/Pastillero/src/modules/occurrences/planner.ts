import { DateTime } from 'luxon';
import { dayBitFromIsoNumber } from '../alarms/days.js';
import type { AlarmFrequency } from '../alarms/types.js';
import { HOUR_MS, localTimeToMinutes, type LocalTime } from '../../shared/time.js';

/**
 * Planner de ocurrencias (spec §10): crea las tomas `scheduled` de las proximas
 * 25 h de cada alarma activa. Funcion pura e idempotente: la unicidad
 * (`alarm_id`, `scheduled_for`) la garantiza la base con ON CONFLICT DO NOTHING.
 */

export const PLANNING_HORIZON_MS = 25 * HOUR_MS;

export interface PlannableAlarm {
  readonly id: string;
  readonly localTime: LocalTime;
  /** Bitmask: bit 0 = lunes ... bit 6 = domingo. */
  readonly daysOfWeek: number;
  readonly frequency: AlarmFrequency;
  readonly active: boolean;
}

export interface PlannedOccurrence {
  readonly alarmId: string;
  readonly scheduledFor: Date;
}

/**
 * Ocurrencias que caen en `[from, from + horizon)` para las alarmas dadas, en la
 * zona `tz`. `every_other_day` no se planifica todavia (ADR 0001: el firmware no
 * lo expresa y el bot pide dias fijos); se saltea sin fallar.
 */
export function planOccurrences(
  alarms: readonly PlannableAlarm[],
  from: Date,
  tz: string,
  horizonMs: number = PLANNING_HORIZON_MS,
): PlannedOccurrence[] {
  const start = from.getTime();
  const end = start + horizonMs;
  const localStart = DateTime.fromMillis(start, { zone: tz }).startOf('day');
  const planned: PlannedOccurrence[] = [];

  for (const alarm of alarms) {
    if (!alarm.active || alarm.frequency !== 'weekly') continue;

    const minutes = localTimeToMinutes(alarm.localTime);
    // 25 h desde `from` tocan como mucho tres dias locales distintos.
    for (let dayOffset = 0; dayOffset <= 2; dayOffset += 1) {
      const day = localStart.plus({ days: dayOffset });
      if ((alarm.daysOfWeek & dayBitFromIsoNumber(day.weekday)) === 0) continue;

      const slot = day.set({
        hour: Math.floor(minutes / 60),
        minute: minutes % 60,
        second: 0,
        millisecond: 0,
      });
      const at = slot.toMillis();
      if (at >= start && at < end) {
        planned.push({ alarmId: alarm.id, scheduledFor: slot.toJSDate() });
      }
    }
  }

  return planned.sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime());
}
