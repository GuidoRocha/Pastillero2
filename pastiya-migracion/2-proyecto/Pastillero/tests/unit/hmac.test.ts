import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import {
  canonicalString,
  isTimestampFresh,
  isValidNonce,
  parseAuthHeaders,
  signRequest,
  TIMESTAMP_SKEW_S,
  verifySignature,
} from '../../src/modules/devices/hmac.js';

/**
 * Vectores fijos (spec §7): secreto conocido -> firma conocida. Se calcularon
 * con una implementacion independiente (createHmac/createHash a mano) y estan
 * publicados en docs/hmac-test-vectors.md para que el firmware valide contra
 * los mismos. Si alguien cambia el string canonico, esto se pone en rojo.
 *
 * El secreto es 0x42 repetido 32 veces: obviamente de prueba, no un secreto real.
 */
const SECRET = Buffer.alloc(32, 0x42);

const VECTORS = [
  {
    name: 'sync con body',
    method: 'POST',
    path: '/api/v1/devices/sync',
    timestamp: 1758470400,
    nonce: '00112233445566778899aabbccddeeff',
    body: '{"v":12,"batt_mv":4100,"boot":337,"fw":"1.0.0","reason":"timer"}',
    bodySha256: 'dc0863ecd572d143eef1642526fe8c4114c9c03f5b2cc4200a28465230d5a8dd',
    signature: '01ca6f5cf80983f0abbcfc1a24cab936e4f6851a64e4aac3658e0cabe7112e04',
  },
  {
    name: 'events con un evento',
    method: 'POST',
    path: '/api/v1/devices/events',
    timestamp: 1758470401,
    nonce: 'ffeeddccbbaa99887766554433221100',
    body: '{"events":[{"id":"PB-TEST01-1-1","type":"button_press","ts":1758470000}]}',
    bodySha256: '3f96f6ee21672f7742d6f98aacee3030e6d4bc74e7838e14aac48c1f6e075f49',
    signature: 'd9ac2a398e81f251662dd8038e9b8187bda00fe3d37598475a7a6d3090a6da76',
  },
  {
    name: 'body vacio',
    method: 'POST',
    path: '/api/v1/devices/sync',
    timestamp: 1758470402,
    nonce: '0123456789abcdef0123456789abcdef',
    body: '',
    bodySha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    signature: '218f503b77bf088045ca8ba87c858f10dd9459ab8701066bfb3a53bfea9c3c24',
  },
] as const;

function parts(vector: (typeof VECTORS)[number]) {
  return {
    method: vector.method,
    path: vector.path,
    timestamp: vector.timestamp,
    nonce: vector.nonce,
    body: Buffer.from(vector.body, 'utf8'),
  };
}

describe('string canonico y firma (vectores fijos)', () => {
  it.each(VECTORS)('$name: arma el string canonico exacto de §7', (vector) => {
    expect(canonicalString(parts(vector))).toBe(
      `${vector.method}\n${vector.path}\n${vector.timestamp}\n${vector.nonce}\n${vector.bodySha256}`,
    );
  });

  it.each(VECTORS)('$name: firma igual que la implementacion de referencia', (vector) => {
    expect(signRequest(SECRET, parts(vector))).toBe(vector.signature);
    expect(verifySignature(SECRET, parts(vector), vector.signature)).toBe(true);
  });

  it('el metodo se normaliza a mayusculas', () => {
    const vector = VECTORS[0];
    expect(signRequest(SECRET, { ...parts(vector), method: 'post' })).toBe(vector.signature);
  });
});

describe('verificacion', () => {
  const vector = VECTORS[0];

  it('rechaza una firma de otro secreto', () => {
    expect(verifySignature(Buffer.alloc(32, 0x43), parts(vector), vector.signature)).toBe(false);
  });

  it('rechaza si cambia cualquier parte firmada', () => {
    expect(
      verifySignature(
        SECRET,
        { ...parts(vector), path: '/api/v1/devices/events' },
        vector.signature,
      ),
    ).toBe(false);
    expect(
      verifySignature(
        SECRET,
        { ...parts(vector), timestamp: vector.timestamp + 1 },
        vector.signature,
      ),
    ).toBe(false);
    expect(
      verifySignature(SECRET, { ...parts(vector), nonce: VECTORS[1].nonce }, vector.signature),
    ).toBe(false);
    expect(
      verifySignature(
        SECRET,
        { ...parts(vector), body: Buffer.from('{"v":13}') },
        vector.signature,
      ),
    ).toBe(false);
  });

  it('rechaza firmas mal formadas sin romper', () => {
    expect(verifySignature(SECRET, parts(vector), '')).toBe(false);
    expect(verifySignature(SECRET, parts(vector), 'zz'.repeat(32))).toBe(false);
    expect(verifySignature(SECRET, parts(vector), vector.signature.slice(0, 63))).toBe(false);
    expect(verifySignature(SECRET, parts(vector), vector.signature.toUpperCase())).toBe(false);
  });
});

describe('ventana de tiempo (300 s)', () => {
  const now = 1_758_470_400;

  it('acepta hasta 300 s de diferencia en cualquier sentido', () => {
    expect(isTimestampFresh(now, now)).toBe(true);
    expect(isTimestampFresh(now - TIMESTAMP_SKEW_S, now)).toBe(true);
    expect(isTimestampFresh(now + TIMESTAMP_SKEW_S, now)).toBe(true);
  });

  it('rechaza 301 s y valores no enteros', () => {
    expect(isTimestampFresh(now - 301, now)).toBe(false);
    expect(isTimestampFresh(now + 301, now)).toBe(false);
    expect(isTimestampFresh(now + 0.5, now)).toBe(false);
    expect(isTimestampFresh(Number.NaN, now)).toBe(false);
  });
});

describe('nonce', () => {
  it('son exactamente 16 bytes en hex minuscula', () => {
    expect(isValidNonce('00112233445566778899aabbccddeeff')).toBe(true);
    expect(isValidNonce('00112233445566778899AABBCCDDEEFF')).toBe(false);
    expect(isValidNonce('0011223344556677')).toBe(false);
    expect(isValidNonce('00112233445566778899aabbccddeeff00')).toBe(false);
    expect(isValidNonce('')).toBe(false);
  });
});

describe('headers', () => {
  const good = {
    'x-device-id': 'PB-ABC234',
    'x-timestamp': '1758470400',
    'x-nonce': '00112233445566778899aabbccddeeff',
    'x-signature': VECTORS[0].signature,
  };

  it('parsea los cuatro headers', () => {
    expect(parseAuthHeaders(good)).toEqual({
      ok: true,
      value: {
        deviceCode: 'PB-ABC234',
        timestamp: 1758470400,
        nonce: '00112233445566778899aabbccddeeff',
        signature: VECTORS[0].signature,
      },
    });
  });

  it.each([
    ['sin device id', { 'x-device-id': undefined }, 'missing_device_id'],
    ['sin timestamp', { 'x-timestamp': undefined }, 'missing_timestamp'],
    ['sin nonce', { 'x-nonce': undefined }, 'missing_nonce'],
    ['sin firma', { 'x-signature': undefined }, 'missing_signature'],
    ['timestamp no numerico', { 'x-timestamp': '17584704e0' }, 'malformed_timestamp'],
    ['timestamp negativo', { 'x-timestamp': '-1' }, 'malformed_timestamp'],
    ['nonce corto', { 'x-nonce': 'abcd' }, 'malformed_nonce'],
    ['firma corta', { 'x-signature': 'abcd' }, 'malformed_signature'],
    ['header repetido', { 'x-nonce': ['a'.repeat(32), 'b'.repeat(32)] }, 'missing_nonce'],
  ])('rechaza %s con un motivo solo para el log', (_name, override, reason) => {
    expect(parseAuthHeaders({ ...good, ...override })).toEqual({ ok: false, reason });
  });
});
