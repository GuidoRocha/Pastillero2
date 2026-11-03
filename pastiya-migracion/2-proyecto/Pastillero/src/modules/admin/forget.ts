import { Prisma, type PrismaClient } from '@prisma/client';
import { sha256Hex } from '../../shared/crypto.js';
import type { Logger } from '../../shared/logger.js';
import { maskExternalId } from '../../shared/mask.js';
import type { Clock } from '../../shared/time.js';

/**
 * Derecho de baja y borrado (spec §11): borra un numero y todo lo suyo, dejando
 * en `audit_log` un rastro que no contiene el numero (enmascarado + hash).
 *
 * Se va: el `channel_link` (en cascada: notificaciones, mensajes entrantes y
 * estado de conversacion), los pairings de ese contacto y los mensajes que mando
 * sin estar vinculado. Se queda: el pastillero y sus alarmas, que son del
 * pastillero y no del numero (ADR 0023). Todo en una transaccion.
 */

export interface ForgetDeps {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly logger: Logger;
}

export interface ForgetResult {
  readonly links: number;
  readonly notifications: number;
  readonly inboundMessages: number;
  readonly pairings: number;
  readonly deviceCodes: readonly string[];
}

export async function forgetContact(
  deps: ForgetDeps,
  channel: 'telegram' | 'whatsapp' | 'fake',
  externalId: string,
): Promise<ForgetResult> {
  const now = deps.clock.now();
  const fingerprint = { external_id: maskExternalId(externalId), sha256: sha256Hex(externalId) };

  const result = await deps.prisma.$transaction(async (tx) => {
    const links = await tx.channelLink.findMany({
      where: { channel, externalId },
      select: { id: true, deviceId: true, role: true, device: { select: { deviceCode: true } } },
    });
    const linkIds = links.map((l) => l.id);

    const notifications = await tx.notification.count({ where: { linkId: { in: linkIds } } });
    const inboundByLink = await tx.inboundMessage.deleteMany({
      where: { OR: [{ linkId: { in: linkIds } }, { channel, externalChatId: externalId }] },
    });
    const pairings = await tx.pairing.deleteMany({ where: { channel, externalId } });
    await tx.channelLink.deleteMany({ where: { id: { in: linkIds } } });

    for (const link of links) {
      await tx.auditLog.create({
        data: {
          deviceId: link.deviceId,
          actor: 'admin',
          action: 'channel_link.forgotten',
          before: { linkId: link.id, role: link.role, channel, ...fingerprint },
          after: Prisma.DbNull,
          at: now,
        },
      });
    }
    if (links.length === 0) {
      // Sin link igual queda rastro: alguien pidio el borrado de un numero que solo escribio.
      await tx.auditLog.create({
        data: {
          deviceId: null,
          actor: 'admin',
          action: 'contact.forgotten',
          before: { channel, ...fingerprint },
          after: Prisma.DbNull,
          at: now,
        },
      });
    }

    return {
      links: links.length,
      notifications,
      inboundMessages: inboundByLink.count,
      pairings: pairings.count,
      deviceCodes: links.map((l) => l.device.deviceCode),
    };
  });

  deps.logger.info(
    { channel, contact: fingerprint.external_id, ...result },
    'contacto olvidado (spec §11)',
  );
  return result;
}
