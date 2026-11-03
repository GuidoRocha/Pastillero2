import type { PrismaClient } from '@prisma/client';
import { NotFoundError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { maskExternalId } from '../../shared/mask.js';
import type { Clock } from '../../shared/time.js';

/**
 * Reset de un pastillero que se da de baja o cambia de dueño (spec §11, ADR 0023):
 * desvincula todos los numeros (en cascada: notificaciones, mensajes y estado de
 * conversacion), borra sus pairings, desactiva las alarmas, borra las ocurrencias
 * futuras, sube `alarms_version` (el pastillero recibe el set vacio en el proximo
 * sync) y deja auditoria. Conserva codigo y secreto: son del hardware.
 *
 * Complementa `forgetContact`, que es por numero. Todo en una transaccion.
 */

export interface ResetDeps {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface ResetResult {
  readonly deviceCode: string;
  readonly links: number;
  readonly pairings: number;
  readonly alarmsDeactivated: number;
  readonly occurrencesDeleted: number;
  readonly alarmsVersion: number;
}

export async function resetDevice(deps: ResetDeps, deviceCode: string): Promise<ResetResult> {
  const now = deps.clock.now();
  const result = await deps.prisma.$transaction(async (tx) => {
    const device = await tx.device.findUnique({
      where: { deviceCode },
      select: { id: true, alarmsVersion: true },
    });
    if (device === null) throw new NotFoundError(`No existe el pastillero ${deviceCode}`);
    await tx.$executeRaw`SELECT "id" FROM "device" WHERE "id" = ${device.id}::uuid FOR UPDATE`;

    const links = await tx.channelLink.findMany({
      where: { deviceId: device.id },
      select: { id: true, channel: true, externalId: true, role: true },
    });
    await tx.channelLink.deleteMany({ where: { deviceId: device.id } });
    const pairings = await tx.pairing.deleteMany({ where: { deviceId: device.id } });
    const alarms = await tx.alarm.updateMany({
      where: { deviceId: device.id, active: true },
      data: { active: false, updatedAt: now },
    });
    const occurrences = await tx.alarmOccurrence.deleteMany({
      where: { deviceId: device.id, state: 'scheduled', scheduledFor: { gt: now } },
    });
    const updated = await tx.device.update({
      where: { id: device.id },
      data: { alarmsVersion: { increment: 1 }, flags: {} },
      select: { alarmsVersion: true },
    });
    await tx.auditLog.create({
      data: {
        deviceId: device.id,
        actor: 'admin',
        action: 'device.reset',
        before: {
          alarmsVersion: device.alarmsVersion,
          activeAlarms: alarms.count,
          links: links.map((l) => ({
            role: l.role,
            channel: l.channel,
            external_id: maskExternalId(l.externalId),
          })),
        },
        after: { alarmsVersion: updated.alarmsVersion, activeAlarms: 0, links: [] },
        at: now,
      },
    });
    return {
      deviceCode,
      links: links.length,
      pairings: pairings.count,
      alarmsDeactivated: alarms.count,
      occurrencesDeleted: occurrences.count,
      alarmsVersion: updated.alarmsVersion,
    };
  });
  deps.logger.info({ device_code: deviceCode, ...result }, 'pastillero reseteado');
  return result;
}
