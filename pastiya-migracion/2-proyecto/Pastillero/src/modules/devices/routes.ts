import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { InternalError } from '../../shared/errors.js';
import { deviceAuthPlugin } from './auth-plugin.js';
import { handleEventsBatch, type EventsDeps } from './events.js';
import type { RateLimiter } from '../../shared/rate-limit.js';
import type { DeviceRecord } from './repository.js';
import { eventsRequestSchema, parseBody, syncRequestSchema } from './schemas.js';
import { handleSync } from './sync.js';

/**
 * Rutas de la API de dispositivos (spec §7). Se registran con prefijo
 * `/api/v1/devices`; todas pasan por la autenticacion HMAC.
 */

export interface DevicesRoutesOptions extends EventsDeps {
  readonly rateLimiter: RateLimiter;
}

function authenticatedDevice(request: FastifyRequest): DeviceRecord {
  if (request.device === undefined) {
    throw new InternalError('Ruta de dispositivo sin autenticacion: falta el plugin de auth');
  }
  return request.device;
}

export const devicesRoutes: FastifyPluginAsync<DevicesRoutesOptions> = async (fastify, options) => {
  // Se invoca directo, no con `register`, para que el parser y el hook queden en
  // este mismo contexto y cubran las rutas de abajo.
  await deviceAuthPlugin(fastify, options);

  fastify.post('/sync', async (request) => {
    const body = parseBody(syncRequestSchema, request.body);
    return handleSync(options, authenticatedDevice(request), body);
  });

  fastify.post('/events', async (request) => {
    const body = parseBody(eventsRequestSchema, request.body);
    return handleEventsBatch(options, authenticatedDevice(request), body);
  });
};
