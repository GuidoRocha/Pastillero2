import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import type { NormalizedInbound } from '../../src/modules/channels/adapter.js';
import { startTelegramPolling } from '../../src/modules/channels/inbound.js';
import { createChannelRegistry } from '../../src/modules/channels/registry.js';
import type { TelegramAdapter } from '../../src/modules/channels/telegram/adapter.js';
import type { ConversationDeps } from '../../src/modules/conversation/service.js';
import { systemClock } from '../../src/shared/time.js';

/**
 * Arreglos de prioridad alta de la revision del 03/11/2026 (entrada de Telegram):
 * el webhook solo existe con secreto y sin polling, y el polling no da por
 * recibido un mensaje hasta guardarlo.
 */

const silent = pino({ level: 'silent' });

function config(env: NodeJS.ProcessEnv = {}): Config {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/pastillero?schema=public',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: 'fake',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
    ...env,
  });
}

async function appWith(cfg: Config) {
  return buildApp({
    config: cfg,
    logger: silent,
    probes: [],
    inbound: {
      logger: silent,
      config: cfg,
      registry: createChannelRegistry(cfg, silent, systemClock),
      conversation: { clock: systemClock } as unknown as ConversationDeps,
    },
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('webhook de Telegram', () => {
  it('con polling o sin secreto la ruta no existe (404)', async () => {
    for (const env of [{ TELEGRAM_POLLING: 'true', TELEGRAM_WEBHOOK_SECRET: 'abc' }, {}]) {
      const app = await appWith(config(env));
      const res = await app.inject({
        method: 'POST',
        url: '/webhooks/telegram',
        headers: { 'x-telegram-bot-api-secret-token': 'abc' },
        payload: {},
      });
      expect(res.statusCode).toBe(404);
      await app.close();
    }
  });

  it('con secreto: sin header o con header malo 401, con el header bueno pasa', async () => {
    const app = await appWith(config({ TELEGRAM_WEBHOOK_SECRET: 'secreto-de-prueba' }));
    const missing = await app.inject({ method: 'POST', url: '/webhooks/telegram', payload: {} });
    expect(missing.statusCode).toBe(401);
    const bad = await app.inject({
      method: 'POST',
      url: '/webhooks/telegram',
      headers: { 'x-telegram-bot-api-secret-token': 'otro' },
      payload: {},
    });
    expect(bad.statusCode).toBe(401);
    // Mismo largo, distinto contenido: tampoco (la comparacion es byte a byte, en tiempo constante).
    const sameLength = await app.inject({
      method: 'POST',
      url: '/webhooks/telegram',
      headers: { 'x-telegram-bot-api-secret-token': 'secreto-de-pruebb' },
      payload: {},
    });
    expect(sameLength.statusCode).toBe(401);
    const good = await app.inject({
      method: 'POST',
      url: '/webhooks/telegram',
      headers: { 'x-telegram-bot-api-secret-token': 'secreto-de-prueba' },
      payload: {},
    });
    expect(good.statusCode).toBe(200);
    await app.close();
  });
});

describe('polling de Telegram', () => {
  it('no avanza el offset hasta guardar el mensaje: si la base falla, se reintenta', async () => {
    vi.useFakeTimers();
    const offsets: number[] = [];
    let stop: () => void = () => undefined;
    const update = { update_id: 10 };
    const message: NormalizedInbound = {
      channel: 'telegram',
      externalChatId: '1',
      externalMessageId: '5',
      externalId: '1',
      kind: 'text',
      text: 'hola',
      timestamp: new Date(0),
      raw: update,
    };
    const adapter = {
      getUpdates: (offset: number) => {
        offsets.push(offset);
        if (offsets.length >= 3) {
          stop();
          return Promise.resolve([]);
        }
        return Promise.resolve([update]);
      },
      parseInbound: () => [message],
    } as unknown as TelegramAdapter;
    const transaction = vi
      .fn()
      .mockRejectedValueOnce(new Error('base caida'))
      .mockResolvedValue({ duplicate: false, id: 'x' });
    stop = startTelegramPolling(
      {
        logger: silent,
        conversation: {
          prisma: { $transaction: transaction },
          clock: systemClock,
        } as unknown as ConversationDeps,
      },
      adapter,
    );
    await vi.advanceTimersByTimeAsync(6_000);
    // 1) pide desde 0, la base falla; 2) a los 5 s vuelve a pedir desde 0 (el mismo mensaje);
    // 3) guardado, recien ahi pide desde 11.
    expect(offsets).toEqual([0, 0, 11]);
    expect(transaction).toHaveBeenCalledTimes(2);
  });
});
