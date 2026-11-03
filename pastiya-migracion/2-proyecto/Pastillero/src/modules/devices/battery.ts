import type { Tx } from '../../shared/prisma.js';
import type { Outbox } from '../notifications/outbox.js';
import { PrismaOccurrenceRepository } from '../occurrences/repository.js';

/**
 * `battery-check` (spec §10): lo corren el sync (`batt_mv`) y el evento `battery`, con la
 * misma regla y el mismo aviso. El firmware manda `battery` cuando cruza su propio 20 %
 * (BATTERY_LOW_MV = 3755 por defecto es ese mismo 20 %): asi el aviso sale aunque falte
 * para el proximo sync. Maximo uno por dia: lo garantiza el dedupe_key de `battery_low`
 * (fecha del pastillero), compartido por los dos caminos, asi que no se duplica.
 */

/** Puro: la misma comparacion en los dos caminos. */
export function isBatteryLow(mv: number | undefined, thresholdMv: number): boolean {
  return mv !== undefined && mv < thresholdMv;
}

export interface BatteryLowInput {
  readonly deviceId: string;
  readonly tz: string;
  readonly now: Date;
  readonly ringingTtlS: number;
  /** Si el que llama ya los tiene (sync); si no, se leen en la transaccion. */
  readonly links?: Awaited<ReturnType<PrismaOccurrenceRepository['listLinks']>>;
}

/** Encola `battery_low` a todos los links (en la transaccion del que llama). Ids nuevos. */
export async function enqueueBatteryLow(
  tx: Tx,
  outbox: Outbox,
  input: BatteryLowInput,
): Promise<string[]> {
  const links = input.links ?? (await new PrismaOccurrenceRepository(tx).listLinks(input.deviceId));
  return outbox.enqueue(tx, {
    vars: { intent: 'battery_low' },
    deviceId: input.deviceId,
    tz: input.tz,
    links,
    now: input.now,
    ringingTtlS: input.ringingTtlS,
  });
}
