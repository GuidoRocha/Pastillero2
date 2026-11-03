import { localTimeToMinutes, type LocalTime } from '../../shared/time.js';
import type { AlarmPeriod } from './types.js';

/**
 * Periodo de una alarma (spec §5): antes de `PERIOD_CUTOFF_HOUR` es `day`,
 * desde esa hora en adelante es `night`. La casilla fisica del pastillero es
 * (dia de la semana, periodo). La persona puede corregirlo al confirmar.
 */

export function periodForTime(localTime: LocalTime, cutoffHour: number): AlarmPeriod {
  if (!Number.isInteger(cutoffHour) || cutoffHour < 0 || cutoffHour > 23) {
    throw new RangeError(`Hora de corte invalida: ${cutoffHour} (se espera 0..23)`);
  }
  return localTimeToMinutes(localTime) < cutoffHour * 60 ? 'day' : 'night';
}

/** Codigo que viaja al pastillero: 0 dia, 1 noche (spec §7). */
export function periodToCode(period: AlarmPeriod): 0 | 1 {
  return period === 'day' ? 0 : 1;
}

export function periodFromCode(code: 0 | 1): AlarmPeriod {
  return code === 0 ? 'day' : 'night';
}
