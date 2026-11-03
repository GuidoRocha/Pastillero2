import { ConflictError } from '../../shared/errors.js';

/**
 * Asignacion de `local_id` (ADR 0011): `device.next_local_id` es un contador
 * monotonico y los ids liberados no se reutilizan nunca, para que un evento
 * encolado viejo no apunte a una alarma nueva.
 */

/** Tope del SMALLINT de Postgres. */
export const MAX_LOCAL_ID = 32_767;
export const FIRST_LOCAL_ID = 1;

export class LocalIdExhaustedError extends ConflictError {
  override readonly code = 'local_id_exhausted';

  constructor(nextLocalId: number, count: number) {
    super(`No quedan local_id disponibles (siguiente ${nextLocalId}, se piden ${count})`, {
      nextLocalId,
      count,
    });
  }
}

export interface LocalIdAllocation {
  readonly ids: readonly number[];
  readonly nextLocalId: number;
}

/** Reserva `count` ids consecutivos a partir de `nextLocalId` y devuelve el nuevo contador. */
export function allocateLocalIds(nextLocalId: number, count: number): LocalIdAllocation {
  if (!Number.isInteger(nextLocalId) || nextLocalId < FIRST_LOCAL_ID) {
    throw new RangeError(`next_local_id invalido: ${nextLocalId}`);
  }
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`cantidad invalida: ${count}`);
  }
  if (nextLocalId + count - 1 > MAX_LOCAL_ID) {
    throw new LocalIdExhaustedError(nextLocalId, count);
  }

  const ids = Array.from({ length: count }, (_, index) => nextLocalId + index);
  return { ids, nextLocalId: nextLocalId + count };
}
