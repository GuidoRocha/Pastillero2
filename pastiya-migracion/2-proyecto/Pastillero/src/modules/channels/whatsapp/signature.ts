import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Buffer } from 'node:buffer';

/**
 * Firma del webhook de Meta (spec §8): `X-Hub-Signature-256: sha256=<hex>` es el
 * HMAC-SHA256 del body crudo con el app secret. Comparacion en tiempo constante.
 * Puro: sin acceso a config ni a red.
 */

const PREFIX = 'sha256=';

export function signBody(appSecret: string, rawBody: Buffer | string): string {
  return `${PREFIX}${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
}

export function verifySignature(
  appSecret: string,
  rawBody: Buffer | string,
  header: string | string[] | undefined,
): boolean {
  if (typeof header !== 'string' || !header.startsWith(PREFIX)) return false;
  const expected = signBody(appSecret, rawBody);
  if (expected.length !== header.length) return false;
  // Longitud igual: timingSafeEqual exige buffers del mismo tamano.
  return timingSafeEqual(new TextEncoder().encode(expected), new TextEncoder().encode(header));
}
