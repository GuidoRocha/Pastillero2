import type { LocalTime } from '../../shared/time.js';

/**
 * Tipos del dominio de alarmas (spec §5). Independientes de Prisma a proposito:
 * el dominio no sabe de base de datos y los repositorios traducen.
 */

export type AlarmPeriod = 'day' | 'night';

export type AlarmFrequency = 'weekly' | 'every_other_day';

export type AlarmCreatedBy = 'bot' | 'device' | 'admin';

/** Una alarma tal como la conoce el servidor. */
export interface Alarm {
  readonly localId: number;
  /** Id provisorio del pastillero hasta que adopte el real (ADR 0020). */
  readonly provisionalId: number | null;
  readonly groupId: string | null;
  readonly localTime: LocalTime;
  /** Bitmask: bit 0 = lunes ... bit 6 = domingo. */
  readonly daysOfWeek: number;
  readonly frequency: AlarmFrequency;
  readonly anchorDate: Date | null;
  readonly period: AlarmPeriod;
  readonly pillLabel: string;
  readonly quantity: number | null;
  readonly active: boolean;
}

/** Lo minimo que hace falta para decidir si dos alarmas chocan. */
export interface AlarmSlot {
  readonly localId: number;
  readonly localTime: LocalTime;
  readonly daysOfWeek: number;
  readonly active: boolean;
}

/**
 * Una alarma en el formato compacto que viaja al pastillero (spec §7):
 * `i` local_id, `t` hora local, `d` bitmask, `p` periodo (0 dia, 1 noche),
 * `n` etiqueta corta ASCII, `a` activa.
 */
export interface CompactAlarm {
  readonly i: number;
  readonly t: LocalTime;
  readonly d: number;
  readonly p: 0 | 1;
  readonly n: string;
  readonly a: 0 | 1;
}

/** Datos para crear una alarma nueva, ya validados. */
export interface NewAlarm {
  readonly provisionalId?: number | null;
  readonly localTime: LocalTime;
  readonly daysOfWeek: number;
  readonly period: AlarmPeriod;
  readonly pillLabel: string;
  readonly quantity: number | null;
  readonly groupId: string | null;
  readonly frequency: AlarmFrequency;
  readonly anchorDate: Date | null;
}
