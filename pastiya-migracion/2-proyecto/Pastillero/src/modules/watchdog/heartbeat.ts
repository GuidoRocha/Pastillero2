import type { PrismaClient } from '@prisma/client';
import type { Config } from '../../config.js';
import type { Logger } from '../../shared/logger.js';
import type { Tx } from '../../shared/prisma.js';
import { DAY_MS, MINUTE_MS, type Clock } from '../../shared/time.js';
import { PrismaDeviceRepository, type DeviceFlags } from '../devices/repository.js';
import type { Outbox } from '../notifications/outbox.js';
import { PrismaOccurrenceRepository } from '../occurrences/repository.js';

/**
 * Heartbeat (spec §10): `last_seen_at` mas viejo que `DEVICE_DOWN_MULTIPLIER x
 * SYNC_INTERVAL_MIN` -> `device_down` una vez, despues diaria; al volver,
 * `device_back`. La decision es pura; la escritura va en una transaccion por
 * pastillero con el outbox.
 */

export type HeartbeatDecision = 'none' | 'down_first' | 'down_again';

export interface HeartbeatInput {
  readonly lastSeenAt: Date | null;
  readonly downNotifiedAt: Date | null;
  readonly now: Date;
  readonly syncIntervalMin: number;
  readonly downMultiplier: number;
}

export function evaluateHeartbeat(input: HeartbeatInput): HeartbeatDecision {
  // Un pastillero que nunca hizo sync no esta "caido": todavia no se instalo.
  if (input.lastSeenAt === null) return 'none';

  const threshold = input.downMultiplier * input.syncIntervalMin * MINUTE_MS;
  if (input.now.getTime() - input.lastSeenAt.getTime() <= threshold) return 'none';

  if (input.downNotifiedAt === null) return 'down_first';
  return input.now.getTime() - input.downNotifiedAt.getTime() >= DAY_MS ? 'down_again' : 'none';
}

export function hoursDown(lastSeenAt: Date, now: Date): number {
  return Math.max(1, Math.round((now.getTime() - lastSeenAt.getTime()) / (60 * MINUTE_MS)));
}

export interface HeartbeatDeps {
  readonly prisma: PrismaClient;
  readonly outbox: Outbox;
  readonly clock: Clock;
  readonly config: Config;
  readonly logger: Logger;
}

/** Job `heartbeat`: un pastillero por transaccion. Devuelve cuantos avisos encolo. */
export async function runHeartbeat(deps: HeartbeatDeps): Promise<number> {
  const now = deps.clock.now();
  const threshold = new Date(
    now.getTime() -
      deps.config.behavior.deviceDownMultiplier * deps.config.behavior.syncIntervalMin * MINUTE_MS,
  );
  const stale = await deps.prisma.device.findMany({
    where: { lastSeenAt: { not: null, lt: threshold } },
    select: { id: true },
  });

  let notified = 0;
  for (const { id } of stale) {
    notified += await deps.prisma.$transaction((tx) => checkDevice(tx, deps, id, now));
  }
  if (notified > 0)
    deps.logger.info({ stale: stale.length, notified }, 'heartbeat: pastilleros sin conexion');
  return notified;
}

async function checkDevice(
  tx: Tx,
  deps: HeartbeatDeps,
  deviceId: string,
  now: Date,
): Promise<number> {
  const devices = new PrismaDeviceRepository(tx);
  const device = await devices.findById(deviceId);
  if (device === null || device.lastSeenAt === null) return 0;

  const downNotifiedAt =
    device.flags.downNotifiedAt !== undefined ? new Date(device.flags.downNotifiedAt) : null;
  const decision = evaluateHeartbeat({
    lastSeenAt: device.lastSeenAt,
    downNotifiedAt,
    now,
    syncIntervalMin: deps.config.behavior.syncIntervalMin,
    downMultiplier: deps.config.behavior.deviceDownMultiplier,
  });
  if (decision === 'none') return 0;

  const links = await new PrismaOccurrenceRepository(tx).listLinks(device.id);
  const ids = await deps.outbox.enqueue(tx, {
    vars: { intent: 'device_down', hours: hoursDown(device.lastSeenAt, now) },
    deviceId: device.id,
    tz: device.tz,
    links,
    now,
    ringingTtlS: deps.config.behavior.ringingTtlS,
  });

  // Se guarda cuando se aviso por ultima vez: `down_again` vuelve a evaluarse recien a las 24 h.
  const flags: DeviceFlags = { ...device.flags, downNotifiedAt: now.toISOString() };
  await devices.setFlags(device.id, flags);
  return ids.length;
}
