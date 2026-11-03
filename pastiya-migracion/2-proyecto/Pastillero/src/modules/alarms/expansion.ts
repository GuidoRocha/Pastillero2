import { ValidationError } from '../../shared/errors.js';
import {
  localTimeToMinutes,
  minutesToLocalTime,
  MINUTES_PER_DAY,
  type LocalTime,
} from '../../shared/time.js';

/**
 * "Cada X horas" (spec §5): si X esta en {6, 8, 12, 24}, se generan 24/X tomas
 * diarias a partir de la primera. Cualquier otro intervalo no se expande: el bot
 * pide las horas explicitas. El pastillero nunca recibe intervalos, solo horas.
 */

export const SUPPORTED_INTERVALS_H = [6, 8, 12, 24] as const;
export type SupportedInterval = (typeof SUPPORTED_INTERVALS_H)[number];

export function isSupportedInterval(hours: number): hours is SupportedInterval {
  return (SUPPORTED_INTERVALS_H as readonly number[]).includes(hours);
}

export class UnsupportedIntervalError extends ValidationError {
  override readonly code = 'unsupported_interval';

  constructor(hours: number) {
    super(`Intervalo de ${hours} h no soportado; se admiten ${SUPPORTED_INTERVALS_H.join(', ')}`, {
      hours,
    });
  }
}

/**
 * Horas de toma para "cada X horas desde `first`", ordenadas por hora del dia.
 * Cruza la medianoche: 23:30 cada 12 h da 11:30 y 23:30.
 */
export function expandEveryHours(first: LocalTime, intervalHours: number): LocalTime[] {
  if (!isSupportedInterval(intervalHours)) {
    throw new UnsupportedIntervalError(intervalHours);
  }

  const count = 24 / intervalHours;
  const start = localTimeToMinutes(first);
  const step = intervalHours * 60;

  const minutes: number[] = [];
  for (let index = 0; index < count; index += 1) {
    minutes.push((start + index * step) % MINUTES_PER_DAY);
  }

  return minutes.sort((a, b) => a - b).map(minutesToLocalTime);
}
