import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import { hmacSha256Hex, sha256Hex } from '../../shared/crypto.js';

/**
 * Autenticacion HMAC de la API de dispositivos (spec §7, ADR 0017). Funciones puras.
 *
 * X-Signature = hex(HMAC-SHA256(secret, method + "\n" + path + "\n" + timestamp + "\n" + nonce + "\n" + sha256hex(body)))
 *
 * - `path` es el pathname sin query string, tal como lo firma el firmware.
 * - `timestamp` en segundos unix, entero.
 * - `nonce` son 16 bytes en hex: exactamente 32 caracteres [0-9a-f].
 * - Se rechaza si |now - timestamp| > 300 s, si el nonce ya se vio para ese
 *   pastillero, o si la firma no coincide (comparacion en tiempo constante).
 */

export const TIMESTAMP_SKEW_S = 300;
export const NONCE_BYTES = 16;
export const NONCE_HEX_LENGTH = NONCE_BYTES * 2;
/** Los nonces se recuerdan al menos este tiempo; con el skew de 300 s alcanza y sobra. */
export const NONCE_WINDOW_MIN = 10;

export const HEADER_DEVICE_ID = 'x-device-id';
export const HEADER_TIMESTAMP = 'x-timestamp';
export const HEADER_NONCE = 'x-nonce';
export const HEADER_SIGNATURE = 'x-signature';

const NONCE_PATTERN = /^[0-9a-f]{32}$/;
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;

export interface SignedRequestParts {
  readonly method: string;
  readonly path: string;
  readonly timestamp: number;
  readonly nonce: string;
  readonly body: Buffer;
}

export function canonicalString(parts: SignedRequestParts): string {
  return [
    parts.method.toUpperCase(),
    parts.path,
    String(parts.timestamp),
    parts.nonce,
    sha256Hex(parts.body),
  ].join('\n');
}

export function signRequest(secret: Buffer, parts: SignedRequestParts): string {
  return hmacSha256Hex(secret, canonicalString(parts));
}

/** Comparacion en tiempo constante. Un largo distinto es un rechazo inmediato, y esta bien. */
export function verifySignature(
  secret: Buffer,
  parts: SignedRequestParts,
  signatureHex: string,
): boolean {
  if (!SIGNATURE_PATTERN.test(signatureHex)) return false;
  const expected = Buffer.from(signRequest(secret, parts), 'hex');
  const received = Buffer.from(signatureHex, 'hex');
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function isTimestampFresh(
  timestamp: number,
  nowUnixS: number,
  skewS: number = TIMESTAMP_SKEW_S,
): boolean {
  return Number.isInteger(timestamp) && Math.abs(nowUnixS - timestamp) <= skewS;
}

export function isValidNonce(nonce: string): boolean {
  return NONCE_PATTERN.test(nonce);
}

export interface DeviceAuthHeaders {
  readonly deviceCode: string;
  readonly timestamp: number;
  readonly nonce: string;
  readonly signature: string;
}

type HeaderValue = string | readonly string[] | undefined;

function single(value: HeaderValue): string | undefined {
  if (typeof value === 'string') return value;
  if (value === undefined) return undefined;
  return value.length === 1 ? value[0] : undefined;
}

/**
 * Lee los cuatro headers. Devuelve `null` si falta alguno o tiene un formato
 * imposible; el motivo no se le dice al cliente (401 sin detalle), solo se loguea.
 */
export function parseAuthHeaders(
  headers: Readonly<Record<string, HeaderValue>>,
): { ok: true; value: DeviceAuthHeaders } | { ok: false; reason: string } {
  const deviceCode = single(headers[HEADER_DEVICE_ID]);
  const timestampRaw = single(headers[HEADER_TIMESTAMP]);
  const nonce = single(headers[HEADER_NONCE]);
  const signature = single(headers[HEADER_SIGNATURE]);

  if (deviceCode === undefined || deviceCode === '')
    return { ok: false, reason: 'missing_device_id' };
  if (timestampRaw === undefined) return { ok: false, reason: 'missing_timestamp' };
  if (nonce === undefined) return { ok: false, reason: 'missing_nonce' };
  if (signature === undefined) return { ok: false, reason: 'missing_signature' };

  if (!/^\d{1,12}$/.test(timestampRaw)) return { ok: false, reason: 'malformed_timestamp' };
  if (!isValidNonce(nonce)) return { ok: false, reason: 'malformed_nonce' };
  if (!SIGNATURE_PATTERN.test(signature)) return { ok: false, reason: 'malformed_signature' };

  return {
    ok: true,
    value: { deviceCode, timestamp: Number(timestampRaw), nonce, signature },
  };
}
