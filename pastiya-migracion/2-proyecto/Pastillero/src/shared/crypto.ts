import { Buffer } from 'node:buffer';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

/**
 * Primitivas criptograficas del sistema (spec §7 y §11).
 *
 * - El secreto HMAC de cada pastillero se guarda cifrado con AES-256-GCM bajo la
 *   clave maestra `DEVICE_SECRET_KEK`.
 * - Las firmas de la API de dispositivos son HMAC-SHA256 en hex.
 *
 * Todo lo que recibe un secreto lo recibe como `Buffer`; nada de aca loguea.
 */

export const DEVICE_SECRET_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;

/** Secreto nuevo para un pastillero: 32 bytes de aleatoriedad criptografica. */
export function generateDeviceSecret(): Buffer {
  return randomBytes(DEVICE_SECRET_BYTES);
}

/**
 * Cifra con AES-256-GCM. Salida: `iv (12) || tag (16) || ciphertext`.
 * El IV es aleatorio por llamada: cifrar dos veces lo mismo da blobs distintos.
 */
export function encryptWithKek(kek: Buffer, plaintext: Buffer): Buffer {
  const iv = randomBytes(GCM_IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', kek, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
}

export class DecryptionError extends Error {
  override readonly name = 'DecryptionError';
}

/** Inversa de `encryptWithKek`. Falla con `DecryptionError` si el blob fue alterado o la KEK no es la misma. */
export function decryptWithKek(kek: Buffer, blob: Buffer): Buffer {
  if (blob.length < GCM_IV_BYTES + GCM_TAG_BYTES) {
    throw new DecryptionError('blob demasiado corto para ser AES-256-GCM');
  }
  const iv = blob.subarray(0, GCM_IV_BYTES);
  const tag = blob.subarray(GCM_IV_BYTES, GCM_IV_BYTES + GCM_TAG_BYTES);
  const ciphertext = blob.subarray(GCM_IV_BYTES + GCM_TAG_BYTES);

  const decipher = createDecipheriv('aes-256-gcm', kek, iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch (error) {
    throw new DecryptionError('el blob no se pudo descifrar: alterado o KEK distinta', {
      cause: error,
    });
  }
}

export function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

export function hmacSha256Hex(key: Buffer, data: Buffer | string): string {
  return createHmac('sha256', key).update(data).digest('hex');
}
