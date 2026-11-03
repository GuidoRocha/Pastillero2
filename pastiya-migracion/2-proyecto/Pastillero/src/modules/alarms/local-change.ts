import { isLocalTime } from '../../shared/time.js';
import { isValidDaysMask, NO_DAYS_MASK } from './days.js';
import { deriveFirmwareLabels, normalizePillLabel, samePill } from './label.js';
import { allocateLocalIds } from './local-id.js';
import { periodFromCode } from './period.js';
import type { Alarm, AlarmPeriod, CompactAlarm } from './types.js';
import { AlarmValidationError, findOverlappingAlarm, PILL_LABEL_MAX } from './validation.js';

/**
 * Reconciliacion de un `local_change` (spec §5, ADR 0016).
 *
 * El pastillero manda su set completo y la version base. Gana el cambio local
 * siempre (last-write-wins con el servidor como arbitro), aunque la version base
 * sea vieja: el servidor aplica, sube la version y notifica el resultado final.
 *
 * Funcion pura: decide que crear, que actualizar y que desactivar. No toca la base.
 */

export interface LocalChangeResult {
  readonly create: readonly LocalChangeCreate[];
  readonly update: readonly LocalChangeUpdate[];
  readonly deactivate: readonly number[];
  /**
   * Alarmas que el pastillero ya nombra por su id real: su alias provisorio quedo
   * obsoleto y se libera antes de crear, porque el firmware puede reusar ese numero
   * despues de un sync (ADR 0027).
   */
  readonly clearProvisional: readonly number[];
  readonly nextLocalId: number;
}

export interface LocalChangeCreate {
  readonly localId: number;
  /** El `i` con el que el pastillero la creo: se guarda como alias (ADR 0020). */
  readonly provisionalId: number;
  readonly localTime: string;
  readonly daysOfWeek: number;
  readonly period: AlarmPeriod;
  readonly pillLabel: string;
}

export interface LocalChangeUpdate {
  readonly localId: number;
  readonly localTime: string;
  readonly daysOfWeek: number;
  readonly period: AlarmPeriod;
  readonly pillLabel: string;
  readonly active: boolean;
}

/**
 * @param server   alarmas actuales del pastillero en el servidor (activas e inactivas)
 * @param deviceSet set completo que mando el pastillero
 * @param nextLocalId contador actual del device
 */
export function reconcileLocalChange(
  server: readonly Alarm[],
  deviceSet: readonly CompactAlarm[],
  nextLocalId: number,
): LocalChangeResult {
  validateDeviceSet(deviceSet);

  const byLocalId = new Map(server.map((alarm) => [alarm.localId, alarm]));
  // Un `i` que no es local_id puede ser el provisorio de una alarma creada sin Wi-Fi
  // que el pastillero todavia no sincronizo (ADR 0020).
  // Si el set trae el id real de una alarma, el pastillero ya lo adopto: su alias no
  // cuenta, y el mismo numero puede ser el provisorio de una alarma nueva (ADR 0027).
  const direct = new Set(deviceSet.filter((entry) => byLocalId.has(entry.i)).map((e) => e.i));
  const byProvisionalId = new Map(
    server
      .filter((alarm) => alarm.active && alarm.provisionalId !== null && !direct.has(alarm.localId))
      .map((alarm) => [alarm.provisionalId, alarm]),
  );
  const clearProvisional = server
    .filter((alarm) => alarm.provisionalId !== null && direct.has(alarm.localId))
    .map((alarm) => alarm.localId);
  const firmwareLabels = deriveFirmwareLabels(server);

  const update: LocalChangeUpdate[] = [];
  const toCreate: Omit<LocalChangeCreate, 'localId'>[] = [];
  const seen = new Set<number>();

  for (const entry of deviceSet) {
    const existing = byLocalId.get(entry.i) ?? byProvisionalId.get(entry.i);

    if (existing !== undefined) {
      seen.add(existing.localId);
      update.push({
        localId: existing.localId,
        localTime: entry.t,
        daysOfWeek: entry.d,
        period: periodFromCode(entry.p),
        // Si la etiqueta corta no cambio (sin contar mayusculas, acentos ni articulo), se
        // conserva la larga que escribio la persona (ADR 0012, ADR 0025).
        pillLabel: samePill(entry.n, firmwareLabels.get(existing.localId) ?? '')
          ? existing.pillLabel
          : normalizePillLabel(entry.n),
        active: entry.a === 1,
      });
      continue;
    }

    // Un id que el servidor no conoce: alarma creada en el pastillero. Recibe un id
    // fresco; el pastillero converge en el proximo sync porque la version sube.
    if (entry.a === 1) {
      toCreate.push({
        provisionalId: entry.i,
        localTime: entry.t,
        daysOfWeek: entry.d,
        period: periodFromCode(entry.p),
        pillLabel: normalizePillLabel(entry.n),
      });
    }
  }

  // Lo que el pastillero ya no tiene, se desactiva. Nunca se borra: los ids no se reusan.
  const deactivate = server
    .filter((alarm) => alarm.active && !seen.has(alarm.localId))
    .map((alarm) => alarm.localId);

  const allocation = allocateLocalIds(nextLocalId, toCreate.length);
  const create = toCreate.map((alarm, index) => ({
    ...alarm,
    localId: allocation.ids[index] ?? nextLocalId + index,
  }));

  return { create, update, deactivate, clearProvisional, nextLocalId: allocation.nextLocalId };
}

/**
 * El set del pastillero tiene que ser coherente por si solo: horas validas,
 * bitmask valido, etiqueta no vacia, ids sin repetir y sin dos alarmas activas
 * solapadas a la misma hora. Si falla, el evento se guarda pero no se aplica.
 */
function validateDeviceSet(deviceSet: readonly CompactAlarm[]): void {
  const ids = new Set<number>();
  const activeSlots: { localId: number; localTime: string; daysOfWeek: number; active: boolean }[] =
    [];

  for (const entry of deviceSet) {
    if (!Number.isInteger(entry.i) || entry.i < 0) {
      throw new AlarmValidationError('invalid_local_id', `local_id invalido: ${entry.i}`);
    }
    if (ids.has(entry.i)) {
      throw new AlarmValidationError(
        'duplicate_local_id',
        `local_id repetido en el set: ${entry.i}`,
      );
    }
    ids.add(entry.i);

    if (!isLocalTime(entry.t)) {
      throw new AlarmValidationError('invalid_time', `Hora invalida en el set: "${entry.t}"`, {
        localId: entry.i,
      });
    }
    if (!isValidDaysMask(entry.d)) {
      throw new AlarmValidationError('invalid_days', `Bitmask invalido en el set: ${entry.d}`, {
        localId: entry.i,
      });
    }
    if (entry.a === 1 && entry.d === NO_DAYS_MASK) {
      throw new AlarmValidationError('no_days', `Alarma activa sin dias: local_id ${entry.i}`);
    }
    const label = entry.n.trim();
    if (label === '' || label.length > PILL_LABEL_MAX) {
      throw new AlarmValidationError(
        'invalid_label',
        `Etiqueta invalida en el set: local_id ${entry.i}`,
      );
    }

    if (entry.a === 1) {
      const candidate = { localTime: entry.t, daysOfWeek: entry.d };
      const conflicting = findOverlappingAlarm(activeSlots, candidate);
      if (conflicting !== undefined) {
        throw new AlarmValidationError(
          'alarm_overlap',
          `El set trae dos alarmas activas solapadas a las ${entry.t}`,
          { localId: entry.i, conflictingLocalId: conflicting.localId },
        );
      }
      activeSlots.push({ localId: entry.i, ...candidate, active: true });
    }
  }
}
