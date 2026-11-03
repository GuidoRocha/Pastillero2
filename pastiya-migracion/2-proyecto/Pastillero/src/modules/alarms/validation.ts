import { ValidationError } from '../../shared/errors.js';
import { isLocalTime, type LocalTime } from '../../shared/time.js';
import { daysOverlap, isValidDaysMask, NO_DAYS_MASK } from './days.js';
import { normalizePillLabel } from './label.js';
import type { AlarmFrequency, AlarmPeriod, AlarmSlot, NewAlarm } from './types.js';

/**
 * Validaciones de §5, siempre en el backend:
 * hora HH:MM valida, al menos un dia (o frecuencia con ancla), etiqueta no vacia
 * de hasta 60 caracteres, cantidad positiva, y sin solapamiento con otra alarma
 * activa a la misma hora (ADR 0004).
 */

export const PILL_LABEL_MAX = 60;

export class AlarmValidationError extends ValidationError {
  override readonly code: string;

  constructor(code: string, message: string, context: Record<string, unknown> = {}) {
    super(message, context);
    this.code = code;
  }
}

export interface AlarmInput {
  readonly localTime: string;
  readonly daysOfWeek: number;
  readonly period: AlarmPeriod;
  readonly pillLabel: string;
  readonly quantity?: number | null;
  readonly groupId?: string | null;
  readonly frequency?: AlarmFrequency;
  readonly anchorDate?: Date | null;
}

export function validateAlarmInput(input: AlarmInput): NewAlarm {
  if (!isLocalTime(input.localTime)) {
    throw new AlarmValidationError('invalid_time', `Hora invalida: "${input.localTime}"`, {
      localTime: input.localTime,
    });
  }

  if (!isValidDaysMask(input.daysOfWeek)) {
    throw new AlarmValidationError(
      'invalid_days',
      `Bitmask de dias invalido: ${input.daysOfWeek}`,
      {
        daysOfWeek: input.daysOfWeek,
      },
    );
  }

  const frequency = input.frequency ?? 'weekly';
  const anchorDate = input.anchorDate ?? null;

  if (frequency === 'weekly') {
    if (input.daysOfWeek === NO_DAYS_MASK) {
      throw new AlarmValidationError('no_days', 'Una alarma semanal necesita al menos un dia');
    }
    if (anchorDate !== null) {
      throw new AlarmValidationError(
        'unexpected_anchor',
        'Una alarma semanal no lleva fecha de anclaje',
      );
    }
  } else if (anchorDate === null) {
    throw new AlarmValidationError('missing_anchor', 'Dia por medio necesita fecha de anclaje');
  }

  const pillLabel = normalizePillLabel(input.pillLabel);
  if (pillLabel === '') {
    throw new AlarmValidationError(
      'empty_label',
      'La etiqueta de la pastilla no puede estar vacia',
    );
  }
  if (pillLabel.length > PILL_LABEL_MAX) {
    throw new AlarmValidationError(
      'label_too_long',
      `La etiqueta no puede superar ${PILL_LABEL_MAX} caracteres`,
      { length: pillLabel.length },
    );
  }

  const quantity = input.quantity ?? null;
  if (quantity !== null && (!Number.isInteger(quantity) || quantity <= 0)) {
    throw new AlarmValidationError('invalid_quantity', `Cantidad invalida: ${quantity}`, {
      quantity,
    });
  }

  return {
    localTime: input.localTime,
    daysOfWeek: input.daysOfWeek,
    period: input.period,
    pillLabel,
    quantity,
    groupId: input.groupId ?? null,
    frequency,
    anchorDate,
  };
}

export interface OverlapCandidate {
  readonly localTime: LocalTime;
  readonly daysOfWeek: number;
  /** Al modificar una alarma, se excluye a si misma de la comparacion. */
  readonly excludeLocalId?: number;
}

/**
 * ADR 0004: la unidad es la toma. Devuelve la primera alarma activa que este a
 * la misma hora y comparta al menos un dia con la candidata, o `undefined`.
 */
export function findOverlappingAlarm(
  existing: readonly AlarmSlot[],
  candidate: OverlapCandidate,
): AlarmSlot | undefined {
  return existing.find(
    (alarm) =>
      alarm.active &&
      alarm.localId !== candidate.excludeLocalId &&
      alarm.localTime === candidate.localTime &&
      daysOverlap(alarm.daysOfWeek, candidate.daysOfWeek),
  );
}

export class AlarmOverlapError extends ValidationError {
  override readonly code = 'alarm_overlap';

  constructor(candidate: OverlapCandidate, conflicting: AlarmSlot) {
    super(`Ya hay un recordatorio a las ${candidate.localTime} en alguno de esos dias`, {
      localTime: candidate.localTime,
      daysOfWeek: candidate.daysOfWeek,
      conflictingLocalId: conflicting.localId,
    });
  }
}

/** Lanza `AlarmOverlapError` si la candidata choca con una alarma activa existente. */
export function assertNoOverlap(existing: readonly AlarmSlot[], candidate: OverlapCandidate): void {
  const conflicting = findOverlappingAlarm(existing, candidate);
  if (conflicting !== undefined) {
    throw new AlarmOverlapError(candidate, conflicting);
  }
}
