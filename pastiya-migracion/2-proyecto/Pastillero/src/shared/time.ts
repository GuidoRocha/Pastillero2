/**
 * Tiempo del sistema (spec §3 y §4).
 *
 * - Los instantes son UTC.
 * - La hora de una alarma es hora de pared local (`TIME`) + `device.tz`.
 * - El dominio nunca llama a `new Date()`: recibe un `Clock` inyectado, para que
 *   los tests puedan fijar el reloj (lo fuerza una regla de ESLint).
 */

import { DateTime, IANAZone } from 'luxon';

export interface Clock {
  /** Instante actual en UTC. */
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

/** Reloj de test: arranca en un instante fijo y solo avanza cuando se lo pide. */
export class FixedClock implements Clock {
  #current: Date;

  constructor(start: Date | string) {
    this.#current = typeof start === 'string' ? new Date(start) : new Date(start.getTime());
  }

  now(): Date {
    return new Date(this.#current.getTime());
  }

  advanceBy(milliseconds: number): void {
    this.#current = new Date(this.#current.getTime() + milliseconds);
  }

  set(instant: Date | string): void {
    this.#current = typeof instant === 'string' ? new Date(instant) : new Date(instant.getTime());
  }
}

/** Hora de pared local en formato `HH:MM`, sin zona y sin fecha. */
export type LocalTime = string;

const LOCAL_TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isLocalTime(value: string): boolean {
  return LOCAL_TIME_PATTERN.test(value);
}

/**
 * Convierte `HH:MM` al `Date` que espera una columna `TIME` de Postgres.
 *
 * Prisma representa `TIME` como un `Date` anclado al 1970-01-01 en UTC: la parte
 * de fecha no significa nada y no se debe leer con getters locales.
 */
export function localTimeToDate(value: LocalTime): Date {
  const match = LOCAL_TIME_PATTERN.exec(value);
  if (match === null) {
    throw new RangeError(`Hora local invalida: "${value}" (se espera HH:MM entre 00:00 y 23:59)`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return new Date(Date.UTC(1970, 0, 1, hours, minutes, 0, 0));
}

/** Inversa de `localTimeToDate`. Lee siempre en UTC, nunca en hora local del proceso. */
export function dateToLocalTime(value: Date): LocalTime {
  const hours = String(value.getUTCHours()).padStart(2, '0');
  const minutes = String(value.getUTCMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** De segundos unix (lo que manda el pastillero en `ts`) a instante. No es "ahora": no pasa por el Clock. */
export function fromUnixSeconds(seconds: number): Date {
  return new Date(seconds * 1000);
}

export const MINUTES_PER_DAY = 24 * 60;

/** Minutos desde la medianoche de una hora de pared `HH:MM`. */
export function localTimeToMinutes(value: LocalTime): number {
  const match = LOCAL_TIME_PATTERN.exec(value);
  if (match === null) {
    throw new RangeError(`Hora local invalida: "${value}" (se espera HH:MM entre 00:00 y 23:59)`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Inversa de `localTimeToMinutes`; acepta cualquier entero y lo reduce modulo un dia. */
export function minutesToLocalTime(minutes: number): LocalTime {
  if (!Number.isInteger(minutes)) {
    throw new RangeError(`Minutos invalidos: ${minutes}`);
  }
  const normalized = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mins = String(normalized % 60).padStart(2, '0');
  return `${hours}:${mins}`;
}

export function ianaZoneExists(tz: string): boolean {
  return IANAZone.isValidZone(tz);
}

/** Fecha calendario (YYYY-MM-DD) de un instante en una zona IANA: topes y dedupe "por dia". */
export function localDay(instant: Date, tz: string): string {
  const iso = DateTime.fromJSDate(instant, { zone: 'utc' }).setZone(tz).toISODate();
  return iso ?? instant.toISOString().slice(0, 10);
}

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export function minutesToMs(minutes: number): number {
  return minutes * MINUTE_MS;
}

export function secondsToMs(seconds: number): number {
  return seconds * 1_000;
}
