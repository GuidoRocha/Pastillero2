/**
 * Dias de la semana como bitmask (spec §4 y §5): bit 0 = lunes ... bit 6 = domingo.
 * 127 = todos los dias. Funciones puras.
 */

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const ALL_DAYS_MASK = 0b111_1111; // 127
export const NO_DAYS_MASK = 0;

export function dayBit(day: Weekday): number {
  return 1 << WEEKDAYS.indexOf(day);
}

/** Un bitmask valido es un entero entre 0 y 127. Que sea 0 es valido como valor, no como alarma. */
export function isValidDaysMask(mask: number): boolean {
  return Number.isInteger(mask) && mask >= NO_DAYS_MASK && mask <= ALL_DAYS_MASK;
}

export function maskFromDays(days: readonly Weekday[]): number {
  return days.reduce((mask, day) => mask | dayBit(day), NO_DAYS_MASK);
}

export function daysFromMask(mask: number): Weekday[] {
  return WEEKDAYS.filter((day) => (mask & dayBit(day)) !== 0);
}

export function hasDay(mask: number, day: Weekday): boolean {
  return (mask & dayBit(day)) !== 0;
}

/** ADR 0004: dos alarmas a la misma hora chocan si comparten al menos un dia. */
export function daysOverlap(a: number, b: number): boolean {
  return (a & b) !== 0;
}

/**
 * Del numero ISO de dia de semana (1 = lunes ... 7 = domingo, el que usa luxon)
 * al dia del dominio. Sirve para saber si una alarma suena "hoy".
 */
export function weekdayFromIsoNumber(isoWeekday: number): Weekday {
  const day = WEEKDAYS[isoWeekday - 1];
  if (day === undefined) {
    throw new RangeError(`Dia ISO invalido: ${isoWeekday} (se espera 1..7)`);
  }
  return day;
}

/** Bit del dia ISO: `dayBitFromIsoNumber(7)` es el bit de domingo. */
export function dayBitFromIsoNumber(isoWeekday: number): number {
  return dayBit(weekdayFromIsoNumber(isoWeekday));
}
