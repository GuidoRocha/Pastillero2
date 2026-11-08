import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import type { Config } from '../../config.js';
import { UnauthorizedError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { maskExternalId } from '../../shared/mask.js';
import { metrics } from '../../shared/metrics.js';
import {
  ipRateLimitHook,
  IP_RATE_LIMIT_WINDOW_MS,
  SlidingWindowRateLimiter,
  WEBHOOK_RATE_LIMIT_MAX,
} from '../../shared/rate-limit.js';
import { recordAndEnqueueInbound, type ConversationDeps } from '../conversation/service.js';
import type { NormalizedInbound } from './adapter.js';
import type { ChannelRegistry } from './registry.js';
import type { TelegramAdapter } from './telegram/adapter.js';

/**
 * Entrada de mensajes (spec §8): el webhook valida, guarda el mensaje deduplicado
 * por (canal, chat, mensaje) y lo encola para la conversacion en la misma
 * transaccion (ADR 0018). Responde 200 enseguida; el worker `inbound-process`
 * hace el resto.
 */

export interface InboundDeps {
  readonly logger: Logger;
  readonly conversation: ConversationDeps;
}

export async function recordInbound(
  deps: InboundDeps,
  message: NormalizedInbound,
): Promise<{ duplicate: boolean }> {
  const result = await recordAndEnqueueInbound(deps.conversation, message);
  deps.logger.info(
    {
      channel: message.channel,
      chat: maskExternalId(message.externalChatId),
      kind: message.kind,
      duplicate: result.duplicate,
    },
    result.duplicate ? 'mensaje entrante repetido' : 'mensaje entrante encolado',
  );
  return { duplicate: result.duplicate };
}

export interface InboundRoutesOptions extends InboundDeps {
  readonly config: Config;
  readonly registry: ChannelRegistry;
}

/**
 * `POST /webhooks/telegram`: valida `X-Telegram-Bot-Api-Secret-Token` (en tiempo
 * constante), registra, encola y responde 200. La ruta existe solo con
 * TELEGRAM_WEBHOOK_SECRET y sin polling (revision del 03/11/2026): antes, sin
 * secreto, cualquiera que llegara al puerto podia hacerse pasar por Telegram.
 */
export const inboundRoutes: FastifyPluginAsync<InboundRoutesOptions> = async (fastify, options) => {
  const telegram = options.config.channel.telegram;
  // Con polling nadie tiene que postear aca; sin secreto, cualquiera que llegue al puerto
  // (tunel o red local) se haria pasar por Telegram. En los dos casos la ruta no existe (404).
  if (telegram.polling) {
    options.logger.info('webhook de Telegram no registrado: TELEGRAM_POLLING=true');
    return;
  }
  if (telegram.webhookSecret === undefined) {
    options.logger.warn(
      'webhook de Telegram no registrado: falta TELEGRAM_WEBHOOK_SECRET (sin secreto seria publico)',
    );
    return;
  }
  const expected = Buffer.from(telegram.webhookSecret);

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

  fastify.post('/webhooks/telegram', { bodyLimit: 256 * 1024 }, async (request, reply) => {
    const header = request.headers['x-telegram-bot-api-secret-token'];
    const received = Buffer.from(typeof header === 'string' ? header : '');
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
      request.log.warn('webhook de Telegram con secret_token invalido');
      throw new UnauthorizedError('No autorizado', { reason: 'bad_webhook_secret' });
    }

    if (!options.registry.has('telegram')) {
      request.log.warn('webhook de Telegram sin adapter configurado (falta TELEGRAM_BOT_TOKEN)');
      return reply.code(200).send({ ok: true });
    }

    metrics.increment('webhooks.telegram');
    for (const message of options.registry.get('telegram').parseInbound(request.body)) {
      await recordInbound(options, message);
    }
    return reply.code(200).send({ ok: true });
  });
};

/**
 * Long polling para desarrollo local sin tunel (TELEGRAM_POLLING=true). Devuelve
 * una funcion para frenarlo. Si Telegram tiene un webhook registrado, getUpdates
 * falla: hay que borrarlo antes (`npm run telegram:webhook -- delete`).
 */
export function startTelegramPolling(deps: InboundDeps, adapter: TelegramAdapter): () => void {
  let stopped = false;
  let offset = 0;

  const loop = async (): Promise<void> => {
    while (!stopped) {
      try {
        const updates = await adapter.getUpdates(offset);
        for (const update of updates) {
          for (const message of adapter.parseInbound(update)) {
            await recordInbound(deps, message);
          }
          // Se da por recibido recien despues de guardarlo: si la base fallo, Telegram lo vuelve
          // a entregar y el dedupe por (canal, chat, mensaje) evita procesarlo dos veces.
          // Antes el offset avanzaba primero y el mensaje se perdia.
          offset = update.update_id + 1;
        }
      } catch (error) {
        deps.logger.warn({ err: error }, 'polling de Telegram fallo; se reintenta en 5 s');
        await new Promise((resolve) => setTimeout(resolve, 5_000));
      }
    }
  };

  void loop();
  return () => {
    stopped = true;
  };
}
