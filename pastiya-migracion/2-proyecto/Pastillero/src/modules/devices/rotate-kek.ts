import { Buffer } from 'node:buffer';
import type { PrismaClient } from '@prisma/client';
import { decryptWithKek, encryptWithKek } from '../../shared/crypto.js';
import type { Logger } from '../../shared/logger.js';

/**
 * Rotacion de `DEVICE_SECRET_KEK` (spec §11, runbook): re-cifra el secreto HMAC de
 * cada pastillero con la clave nueva, en una sola transaccion. Los secretos en
 * claro viven solo en memoria del proceso mientras dura la rotacion.
 *
 * Idempotente: una fila que ya descifra con la clave nueva se deja como esta.
 */

export interface RotateResult {
  readonly rotated: number;
  readonly alreadyRotated: number;
}

export async function rotateKek(
  prisma: PrismaClient,
  logger: Logger,
  currentKek: Buffer,
  newKek: Buffer,
): Promise<RotateResult> {
  return prisma.$transaction(async (tx) => {
    const devices = await tx.device.findMany({
      select: { id: true, deviceCode: true, secretEnc: true },
    });
    let rotated = 0;
    let alreadyRotated = 0;
    for (const device of devices) {
      let plain: Buffer;
      try {
        decryptWithKek(newKek, Buffer.from(device.secretEnc));
        alreadyRotated += 1;
        continue;
      } catch {
        plain = decryptWithKek(currentKek, Buffer.from(device.secretEnc));
      }
      await tx.device.update({
        where: { id: device.id },
        data: { secretEnc: new Uint8Array(encryptWithKek(newKek, plain)) },
      });
      plain.fill(0);
      rotated += 1;
    }
    logger.info({ rotated, already_rotated: alreadyRotated }, 'KEK rotada');
    return { rotated, alreadyRotated };
  });
}
