import type { Buffer } from 'node:buffer';
import type { FastifyPluginAsync } from 'fastify';
import { ForbiddenError, UnauthorizedError } from '../../../shared/errors.js';
import { applyStatusUpdate } from '../../notifications/delivery.js';
import { recordInbound, type InboundRoutesOptions } from '../inbound.js';
import type { WhatsAppAdapter } from './adapter.js';
import { parseWebhook } from './payload.js';
import { verifySignature } from './signature.js';
import { metrics } from '../../../shared/metrics.js';
import {
  ipRateLimitHook,
  IP_RATE_LIMIT_WINDOW_MS,
  SlidingWindowRateLimiter,
  WEBHOOK_RATE_LIMIT_MAX,
} from '../../../shared/rate-limit.js';

/** Un webhook de Meta no pasa de unos KB; 256 KiB deja margen para lotes grandes. */
export const WEBHOOK_BODY_LIMIT = 256 * 1024;

/**
 * Webhook de WhatsApp Cloud API (spec §8).
 *
 * - `GET /webhooks/whatsapp`: verificacion de Meta; devuelve `hub.challenge` en crudo.
 * - `POST /webhooks/whatsapp`: `X-Hub-Signature-256` sobre el body crudo (este plugin
 *   registra un parser que deja el JSON sin parsear, solo para estas rutas), 200 en
 *   cuanto los mensajes quedan guardados y encolados (at-least-once, ADR 0018) y los
 *   estados aplicados; nunca se espera a la conversacion.
 */

interface VerifyQuery {
  'hub.mode'?: string;
  'hub.verify_token'?: string;
  'hub.challenge'?: string;
}

export const whatsappRoutes: FastifyPluginAsync<InboundRoutesOptions> = async (
  fastify,
  options,
) => {
  // Scope del plugin: el body llega como Buffer para poder firmarlo tal cual vino.
  fastify.removeContentTypeParser('application/json');
  fastify.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer', bodyLimit: WEBHOOK_BODY_LIMIT },
    (_req, body, done) => {
      done(null, body);
    },
  );
  fastify.addHook(
    'onRequest',
    ipRateLimitHook(
      new SlidingWindowRateLimiter(
        options.conversation.clock,
        WEBHOOK_RATE_LIMIT_MAX,
        IP_RATE_LIMIT_WINDOW_MS,
      ),
      'webhook',
    ),
  );

  fastify.get<{ Querystring: VerifyQuery }>('/webhooks/whatsapp', async (request, reply) => {
    const expected = options.config.channel.whatsapp.verifyToken;
    const query = request.query;
    if (
      expected === undefined ||
      query['hub.mode'] !== 'subscribe' ||
      query['hub.verify_token'] !== expected ||
      query['hub.challenge'] === undefined
    ) {
      request.log.warn('verificacion del webhook de WhatsApp rechazada');
      throw new ForbiddenError('Verificacion invalida', { reason: 'bad_verify_token' });
    }
    return reply.code(200).type('text/plain').send(query['hub.challenge']);
  });

  fastify.post('/webhooks/whatsapp', async (request, reply) => {
    const appSecret = options.config.channel.whatsapp.appSecret;
    const raw = request.body as Buffer | undefined;
    if (appSecret === undefined || raw === undefined) {
      request.log.warn('webhook de WhatsApp sin META_APP_SECRET o sin body');
      throw new UnauthorizedError('No autorizado', { reason: 'missing_secret_or_body' });
    }
    if (!verifySignature(appSecret, raw, request.headers['x-hub-signature-256'])) {
      metrics.increment('webhooks.whatsapp_bad_signature');
      request.log.warn('webhook de WhatsApp con firma invalida');
      throw new UnauthorizedError('No autorizado', { reason: 'bad_signature' });
    }

    let payload: unknown;
    try {
      payload = JSON.parse(raw.toString('utf8'));
    } catch {
      request.log.warn('webhook de WhatsApp con JSON invalido');
      return reply.code(200).send({ ok: true });
    }

    const parsed = parseWebhook(payload);
    metrics.increment('webhooks.whatsapp');
    if (!options.registry.has('whatsapp')) {
      request.log.warn('webhook de WhatsApp sin adapter configurado');
      return reply.code(200).send({ ok: true });
    }
    const adapter = options.registry.get('whatsapp') as WhatsAppAdapter;
    const foreign = parsed.phoneNumberIds.filter((id) => id !== adapter.phoneNumberId);
    if (foreign.length > 0) {
      request.log.warn({ phone_number_ids: foreign }, 'webhook de otro numero emisor: se ignora');
      return reply.code(200).send({ ok: true });
    }

    for (const message of parsed.messages) {
      await recordInbound(options, message);
    }
    const { prisma, clock, logger, events } = options.conversation;
    for (const status of parsed.statuses) {
      await applyStatusUpdate({ prisma, clock, logger, events }, status);
    }
    request.log.info(
      { messages: parsed.messages.length, statuses: parsed.statuses.length },
      'webhook de WhatsApp procesado',
    );
    return reply.code(200).send({ ok: true });
  });
};
