import { DateTime } from 'luxon';
import { localTimeToMinutes, MINUTE_MS, type LocalTime } from '../../shared/time.js';

/**
 * Matching de eventos con ocurrencias (spec §6): un evento con `alarm = local_id`
 * y `ts` se asocia a la ocurrencia de esa alarma con `scheduled_for` a ±20 min de
 * `ts`. Si no existe (planner atrasado, evento encolado), se crea en el slot mas
 * cercano de esa alarma. Funciones puras.
 */

export const MATCH_WINDOW_MS = 20 * MINUTE_MS;

export interface OccurrenceCandidate {
  readonly id: string;
  readonly scheduledFor: Date;
}

/** La ocurrencia mas cercana a `ts` dentro de la ventana, o `undefined`. */
export function findMatchingOccurrence<T extends OccurrenceCandidate>(
  candidates: readonly T[],
  ts: Date,
): T | undefined {
  let best: T | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    const distance = Math.abs(candidate.scheduledFor.getTime() - ts.getTime());
    if (distance <= MATCH_WINDOW_MS && distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }

  return best;
}

export interface NearestSlot {
  readonly scheduledFor: Date;
  /** Distancia entre el slot y `ts`, en ms. Mas de 20 min es sospechoso (reloj corrido). */
  readonly distanceMs: number;
}

/**
 * El instante en que la alarma de hora `localTime` (en `tz`) suena mas cerca de
 * `ts`: hoy, ayer o mañana en el calendario local de `ts`. Cubre los eventos de
 * 23:58 para una alarma de 00:00 y viceversa.
 */
export function nearestSlot(localTime: LocalTime, tz: string, ts: Date): NearestSlot {
  const minutes = localTimeToMinutes(localTime);
  const local = DateTime.fromJSDate(ts, { zone: tz });

  let best: NearestSlot | undefined;
  for (const dayOffset of [-1, 0, 1]) {
    const slot = local
      .plus({ days: dayOffset })
      .set({ hour: Math.floor(minutes / 60), minute: minutes % 60, second: 0, millisecond: 0 });
    const distanceMs = Math.abs(slot.toMillis() - ts.getTime());
    if (best === undefined || distanceMs < best.distanceMs) {
      best = { scheduledFor: slot.toJSDate(), distanceMs };
    }
  }

  // Siempre hay tres candidatos: `best` nunca queda undefined.
  return best as NearestSlot;
}
