import type { PrismaClient } from '@prisma/client';
import type { Config } from '../../config.js';
import type { DomainEventPublisher } from '../../shared/events.js';
import type { Logger } from '../../shared/logger.js';
import type { Clock } from '../../shared/time.js';
import { toCompactSet } from '../alarms/compact.js';
import type { Outbox } from '../notifications/outbox.js';
import { PrismaOccurrenceRepository } from '../occurrences/repository.js';
import { enqueueBatteryLow, isBatteryLow } from './battery.js';
import { PrismaDeviceRepository, type DeviceRecord } from './repository.js';
import type { SyncRequest, SyncResponse } from './schemas.js';

/**
 * `POST /api/v1/devices/sync` (spec §7).
 *
 * El pastillero manda su version; si difiere de la del servidor recibe el set
 * completo compacto. `now` le permite corregir el DS3231. Cada sync actualiza
 * `last_seen_at`, `battery_mv` y `fw_version`.
 *
 * En la misma transaccion (ADR 0018), y no por el bus:
 * - `battery-check` (spec §10): `battery_mv < BATTERY_LOW_MV` -> `battery_low`,
 *   maximo uno por dia (lo garantiza el dedupe_key con la fecha del pastillero).
 * - `device_back` (spec §10): si el heartbeat lo habia dado por caido, avisa que volvio.
 */

export interface SyncDeps {
  readonly prisma: PrismaClient;
  readonly config: Config;
  readonly clock: Clock;
  readonly events: DomainEventPublisher;
  readonly outbox: Outbox;
  readonly logger: Logger;
}

export async function handleSync(
  deps: SyncDeps,
  device: DeviceRecord,
  body: SyncRequest,
): Promise<SyncResponse> {
  const now = deps.clock.now();
  const changed = body.v !== device.alarmsVersion;

  const alarms = await deps.prisma.$transaction(async (tx) => {
    const repo = new PrismaDeviceRepository(tx);
    await repo.recordSync(device.id, {
      at: now,
      ...(body.batt_mv !== undefined ? { batteryMv: body.batt_mv } : {}),
      ...(body.fw !== undefined ? { fwVersion: body.fw } : {}),
    });
    // Con la version al dia, el pastillero ya usa los ids reales: los alias provisorios
    // se liberan y el firmware puede volver a usar esos numeros (ADR 0027).
    if (!changed) await repo.clearProvisionalIds(device.id);

    const downSince =
      device.flags.downNotifiedAt !== undefined ? new Date(device.flags.downNotifiedAt) : null;
    const lowBattery = isBatteryLow(body.batt_mv, deps.config.behavior.batteryLowMv);

    if (downSince !== null || lowBattery) {
      const links = await new PrismaOccurrenceRepository(tx).listLinks(device.id);
      const common = {
        deviceId: device.id,
        tz: device.tz,
        links,
        now,
        ringingTtlS: deps.config.behavior.ringingTtlS,
      };

      if (downSince !== null) {
        await deps.outbox.enqueue(tx, { ...common, vars: { intent: 'device_back' }, downSince });
        const { downNotifiedAt: _cleared, ...rest } = device.flags;
        await repo.setFlags(device.id, rest);
        deps.logger.info(
          { device_code: device.deviceCode, down_since: downSince.toISOString() },
          'el pastillero volvio',
        );
      }
      if (lowBattery) {
        // Mismo aviso y mismo dedupe que el evento `battery` (battery.ts): uno por dia.
        await enqueueBatteryLow(tx, deps.outbox, common);
      }
    }

    return changed ? toCompactSet(await repo.listAlarms(device.id)) : undefined;
  });

  await deps.events.publish('device.synced', {
    deviceId: device.id,
    deviceCode: device.deviceCode,
    alarmsVersion: device.alarmsVersion,
    batteryMv: body.batt_mv ?? device.batteryMv,
    reason: body.reason,
    changed,
    at: now,
  });

  return {
    v: device.alarmsVersion,
    now: Math.floor(now.getTime() / 1000),
    next_sync_s: deps.config.behavior.syncIntervalMin * 60,
    ...(alarms !== undefined ? { alarms } : {}),
  };
}
