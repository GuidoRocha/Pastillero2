import { Buffer } from 'node:buffer';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { Config } from '../../config.js';
import { decryptWithKek, DecryptionError } from '../../shared/crypto.js';
import { RateLimitedError, UnauthorizedError, ValidationError } from '../../shared/errors.js';
import type { Clock } from '../../shared/time.js';
import { isTimestampFresh, parseAuthHeaders, verifySignature } from './hmac.js';
import type { RateLimiter } from '../../shared/rate-limit.js';
import type { DeviceRecord, DeviceRepository } from './repository.js';

/**
 * Autenticacion HMAC para todas las rutas `/api/v1/devices/*` (spec §7, ADR 0017).
 *
 * Es un plugin encapsulado: el parser de body y el hook aplican solo a las rutas
 * registradas dentro del mismo contexto. Toda falla responde 401 sin detalle;
 * el motivo se loguea con `device_code`.
 */

declare module 'fastify' {
  interface FastifyRequest {
    /** Body crudo, tal como llego: la firma se calcula sobre estos bytes. */
    rawBody?: Buffer;
    /** Pastillero autenticado. Solo existe en rutas de dispositivos. */
    device?: DeviceRecord;
  }
}

export interface DeviceAuthOptions {
  readonly repo: DeviceRepository;
  readonly config: Config;
  readonly clock: Clock;
  readonly rateLimiter: RateLimiter;
}

export const deviceAuthPlugin: FastifyPluginAsync<DeviceAuthOptions> = async (fastify, options) => {
  fastify.addContentTypeParser('application/json', { parseAs: 'buffer' }, (request, body, done) => {
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(body);
    request.rawBody = raw;
    if (raw.length === 0) {
      done(null, undefined);
      return;
    }
    try {
      done(null, JSON.parse(raw.toString('utf8')));
    } catch (error) {
      done(new ValidationError('El body no es JSON valido', {}, { cause: error }), undefined);
    }
  });

  fastify.addHook('preHandler', async (request) => {
    request.device = await authenticate(request, options);
  });
};

async function authenticate(
  request: FastifyRequest,
  options: DeviceAuthOptions,
): Promise<DeviceRecord> {
  const reject = (reason: string, deviceCode?: string): never => {
    request.log.warn(
      { reason, ...(deviceCode !== undefined ? { device_code: deviceCode } : {}) },
      'auth de dispositivo rechazada',
    );
    throw new UnauthorizedError('No autorizado', { reason });
  };

  const parsed = parseAuthHeaders(request.headers);
  if (!parsed.ok) return reject(parsed.reason);
  const { deviceCode, timestamp, nonce, signature } = parsed.value;

  const now = options.clock.now();
  if (!isTimestampFresh(timestamp, Math.floor(now.getTime() / 1000))) {
    return reject('timestamp_out_of_window', deviceCode);
  }

  const device = await options.repo.findByCode(deviceCode);
  if (device === null) return reject('unknown_device', deviceCode);

  let secret: Buffer;
  try {
    secret = decryptWithKek(options.config.security.deviceSecretKek, device.secretEnc);
  } catch (error) {
    if (error instanceof DecryptionError) {
      // No es culpa del pastillero: la KEK cambio o la fila esta corrupta. Igual 401, y a gritar en el log.
      request.log.error(
        { device_code: deviceCode },
        'no se pudo descifrar el secreto del pastillero',
      );
      return reject('secret_undecryptable', deviceCode);
    }
    throw error;
  }

  const valid = verifySignature(
    secret,
    {
      method: request.method,
      path: request.url.split('?')[0] ?? request.url,
      timestamp,
      nonce,
      body: request.rawBody ?? Buffer.alloc(0),
    },
    signature,
  );
  secret.fill(0);
  if (!valid) return reject('bad_signature', deviceCode);

  // Fuera de la transaccion del request: un insert que falla por unicidad abortaria la transaccion.
  const firstTime = await options.repo.registerNonce(device.id, nonce, now);
  if (!firstTime) return reject('nonce_replayed', deviceCode);

  // Despues de autenticar: nadie puede agotar el cupo de un pastillero ajeno solo con su codigo.
  const decision = await options.rateLimiter.hit(deviceCode);
  if (!decision.allowed) {
    request.log.warn(
      { device_code: deviceCode, retry_after_s: decision.retryAfterS },
      'rate limit',
    );
    throw new RateLimitedError('Demasiados requests', { retryAfterS: decision.retryAfterS });
  }

  return device;
}
