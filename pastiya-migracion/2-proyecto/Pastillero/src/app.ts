import Fastify, { LogController, type FastifyError } from 'fastify';
import type { Config } from './config.js';
import { inboundRoutes, type InboundRoutesOptions } from './modules/channels/inbound.js';
import { whatsappRoutes } from './modules/channels/whatsapp/routes.js';
import { adminRoutes, type AdminRoutesOptions } from './modules/admin/routes.js';
import { devicesRoutes, type DevicesRoutesOptions } from './modules/devices/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import type { ReadinessProbe } from './modules/health/service.js';
import { describeError, isAppError } from './shared/errors.js';
import { newRequestId } from './shared/ids.js';
import type { Logger } from './shared/logger.js';
import { captureException } from './shared/sentry.js';
import { texts } from './texts/es-AR.js';

export interface BuildAppOptions {
  readonly config: Config;
  readonly logger: Logger;
  /** Sondas de `/ready`. El server inyecta la base; los tests, lo que necesiten. */
  readonly probes: readonly ReadinessProbe[];
  /** Dependencias de la API de dispositivos. Si falta, esas rutas no se registran. */
  readonly devices?: DevicesRoutesOptions;
  /** Dependencias de los webhooks de canal. Si falta, esas rutas no se registran. */
  readonly inbound?: InboundRoutesOptions;
  /** Panel de administracion (spec §13). Sin ADMIN_TOKEN no se registra. */
  readonly admin?: AdminRoutesOptions;
}

/**
 * Arma la instancia de Fastify. No abre puertos ni toca la base: eso es del
 * server (src/server.ts), asi que los tests pueden usar `app.inject()`.
 */
export async function buildApp({
  config,
  logger,
  probes,
  devices,
  inbound,
  admin,
}: BuildAppOptions) {
  const app = Fastify({
    loggerInstance: logger,
    // Spec §12: un `request_id` por request. En los tests no se loguea cada
    // request, para que la salida de Vitest sea legible.
    logController: new LogController({
      requestIdLogLabel: 'request_id',
      disableRequestLogging: config.nodeEnv === 'test',
    }),
    genReqId: () => newRequestId(),
    requestIdHeader: 'x-request-id',
    // El webhook de WhatsApp valida la firma sobre el body crudo (spec §8): su plugin
    // registra un parser propio, encapsulado, sin tocar el resto de las rutas.
    bodyLimit: 1_048_576,
    trustProxy: true,
  });

  // El request_id viaja tambien en la respuesta: sirve para correlacionar un
  // reclamo ("no me llego") con los logs sin tener que adivinar (spec §12).
  const hsts = config.http.publicBaseUrl?.startsWith('https://') === true;
  app.addHook('onSend', (request, reply, payload, done) => {
    void reply.header('x-request-id', request.id);
    // Cabeceras de seguridad (spec §11): nada de esto se sirve para embeber ni cachear.
    void reply.header('x-content-type-options', 'nosniff');
    void reply.header('x-frame-options', 'DENY');
    void reply.header('referrer-policy', 'no-referrer');
    if (hsts) void reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    done(null, payload);
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (isAppError(error)) {
      const level = error.statusCode >= 500 ? 'error' : 'warn';
      request.log[level]({ code: error.code, ...error.context }, error.message);
      if (error.statusCode >= 500) captureException(error, { request_id: request.id });

      if (error.code === 'rate_limited' && typeof error.context['retryAfterS'] === 'number') {
        void reply.header('retry-after', String(error.context['retryAfterS']));
      }

      return reply.code(error.statusCode).send({
        error: error.code,
        message: error.exposeMessage ? error.message : texts.errors.unexpected,
      });
    }

    // Errores de validacion de Fastify y cualquier otra cosa inesperada.
    const statusCode = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (statusCode >= 500) {
      request.log.error({ err: error }, describeError(error));
      captureException(error, { request_id: request.id });
      return reply.code(500).send({ error: 'internal_error', message: texts.errors.unexpected });
    }

    request.log.warn({ code: error.code }, describeError(error));
    return reply
      .code(statusCode)
      .send({ error: error.code ?? 'bad_request', message: error.message });
  });

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({ error: 'not_found', message: texts.errors.notFound }),
  );

  await app.register(healthRoutes, { probes });

  if (devices !== undefined) {
    await app.register(devicesRoutes, { ...devices, prefix: '/api/v1/devices' });
  }

  if (inbound !== undefined) {
    await app.register(inboundRoutes, inbound);
    await app.register(whatsappRoutes, inbound);
  }

  if (admin !== undefined) {
    await app.register(adminRoutes, admin);
  }

  return app;
}

/** Instancia armada por `buildApp`, con el logger de pino ya inyectado. */
export type App = Awaited<ReturnType<typeof buildApp>>;
