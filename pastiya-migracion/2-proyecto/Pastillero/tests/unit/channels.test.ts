import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { ChannelSendError, type NormalizedInbound } from '../../src/modules/channels/adapter.js';
import { FakeChannelAdapter } from '../../src/modules/channels/fake/adapter.js';
import { TelegramAdapter, TYPING_RENEW_MS } from '../../src/modules/channels/telegram/adapter.js';

const link = { id: 'lnk', channel: 'telegram' as const, externalId: '123456789' };
const logger = pino({ level: 'silent' });

describe('adapter fake', () => {
  it('graba lo enviado con un id externo propio', async () => {
    const fake = new FakeChannelAdapter();
    const result = await fake.sendTemplate(
      { ...link, channel: 'fake' },
      { name: 'pastillero_sonando', text: 'hola', vars: {} },
      600,
    );

    expect(result.externalMessageId).toMatch(/^fake-msg-/);
    expect(fake.sentTo('lnk')).toEqual([
      expect.objectContaining({
        kind: 'template',
        text: 'hola',
        templateName: 'pastillero_sonando',
        ttlSeconds: 600,
      }),
    ]);
  });

  it('puede simular una falla en el proximo envio', async () => {
    const fake = new FakeChannelAdapter();
    fake.failNextWith = new ChannelSendError('boom', { retryable: true });

    await expect(fake.sendText({ ...link, channel: 'fake' }, 'x')).rejects.toBeInstanceOf(
      ChannelSendError,
    );
    await expect(fake.sendText({ ...link, channel: 'fake' }, 'x')).resolves.toBeDefined();
  });

  it('valida limites de botones y listas (spec §8)', async () => {
    const fake = new FakeChannelAdapter();
    await expect(fake.sendButtons({ ...link, channel: 'fake' }, 'x', [])).rejects.toThrow(
      RangeError,
    );
    await expect(
      fake.sendButtons({ ...link, channel: 'fake' }, 'x', [{ id: 'a', title: 'x'.repeat(21) }]),
    ).rejects.toThrow(RangeError);
    await expect(
      fake.sendList(
        { ...link, channel: 'fake' },
        'x',
        Array.from({ length: 11 }, (_, i) => ({ id: String(i), title: 't' })),
      ),
    ).rejects.toThrow(RangeError);
  });

  it('parsea su propio formato entrante', () => {
    const fake = new FakeChannelAdapter();
    expect(
      fake.parseInbound({
        chatId: 'chat-1',
        messageId: 'm-1',
        text: 'hola',
        at: '2026-09-21T12:00:00.000Z',
      }),
    ).toEqual([
      expect.objectContaining({
        channel: 'fake',
        externalChatId: 'chat-1',
        externalMessageId: 'm-1',
        externalId: 'chat-1',
        kind: 'text',
        text: 'hola',
      }),
    ]);
    expect(fake.parseInbound({ nada: true })).toEqual([]);
  });
});

describe('adapter Telegram', () => {
  function withFetch(
    handler: (url: string, init: RequestInit | undefined) => Response | Promise<Response>,
  ) {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
      return handler(url, init);
    };
    return {
      adapter: new TelegramAdapter({ botToken: 'token-de-prueba', logger, fetchImpl }),
      calls,
    };
  }

  const ok = (result: unknown) =>
    new Response(JSON.stringify({ ok: true, result }), { status: 200 });

  it('"escribiendo..." se renueva cada 4 s hasta que se corta; un error no rompe nada', async () => {
    vi.useFakeTimers();
    try {
      let fail = false;
      const { adapter, calls } = withFetch(() =>
        fail
          ? new Response(JSON.stringify({ ok: false, error_code: 500, description: 'caido' }), {
              status: 500,
            })
          : ok(true),
      );
      const inbound: NormalizedInbound = {
        channel: 'telegram',
        externalChatId: '123456789',
        externalMessageId: '7',
        externalId: '123456789',
        kind: 'audio',
        mediaRef: 'file-id',
        timestamp: new Date(0),
        raw: {},
      };

      const stop = adapter.startTyping(inbound);
      await vi.advanceTimersByTimeAsync(0);
      expect(calls).toEqual([
        {
          url: 'https://api.telegram.org/bottoken-de-prueba/sendChatAction',
          body: { chat_id: '123456789', action: 'typing' },
        },
      ]);
      await vi.advanceTimersByTimeAsync(TYPING_RENEW_MS);
      fail = true; // Telegram falla: se loguea y sigue renovando
      await vi.advanceTimersByTimeAsync(TYPING_RENEW_MS);
      expect(calls).toHaveLength(3);

      stop();
      await vi.advanceTimersByTimeAsync(TYPING_RENEW_MS * 3);
      expect(calls).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sendTemplate manda texto plano con sendMessage y devuelve el message_id', async () => {
    const { adapter, calls } = withFetch(() =>
      ok({ message_id: 42, date: 0, chat: { id: 123456789, type: 'private' } }),
    );

    const result = await adapter.sendTemplate(
      link,
      { name: 'pastillero_sonando', text: 'Está sonando', vars: {} },
      600,
    );

    expect(result).toEqual({ externalMessageId: '42' });
    expect(calls[0]?.url).toBe('https://api.telegram.org/bottoken-de-prueba/sendMessage');
    expect(calls[0]?.body).toEqual({ chat_id: '123456789', text: 'Está sonando' });
  });

  it('botones y listas van como teclado inline con el id en callback_data', async () => {
    const { adapter, calls } = withFetch(() =>
      ok({ message_id: 1, date: 0, chat: { id: 1, type: 'private' } }),
    );
    await adapter.sendButtons(link, '¿Confirmás?', [
      { id: 'yes', title: 'Sí' },
      { id: 'no', title: 'Cancelar' },
    ]);
    expect(calls[0]?.body).toMatchObject({
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'Sí', callback_data: 'yes' },
            { text: 'Cancelar', callback_data: 'no' },
          ],
        ],
      },
    });
  });

  it('429 y 5xx son reintentables (con retry_after); 400 y 403 no', async () => {
    const respond = (status: number, extra: Record<string, unknown> = {}) =>
      new Response(JSON.stringify({ ok: false, error_code: status, description: 'x', ...extra }), {
        status,
      });

    const tooMany = withFetch(() => respond(429, { parameters: { retry_after: 7 } }));
    await expect(tooMany.adapter.sendText(link, 'x')).rejects.toMatchObject({
      retryable: true,
      retryAfterS: 7,
    });

    const blocked = withFetch(() => respond(403));
    await expect(blocked.adapter.sendText(link, 'x')).rejects.toMatchObject({ retryable: false });

    const bad = withFetch(() => respond(400));
    await expect(bad.adapter.sendText(link, 'x')).rejects.toMatchObject({ retryable: false });

    const down = withFetch(() => respond(502));
    await expect(down.adapter.sendText(link, 'x')).rejects.toMatchObject({ retryable: true });
  });

  it('una falla de red es reintentable y el mensaje no incluye el token', async () => {
    const { adapter } = withFetch(() => {
      throw new Error('ECONNRESET');
    });
    let caught: unknown;
    try {
      await adapter.sendText(link, 'x');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ChannelSendError);
    expect((caught as ChannelSendError).retryable).toBe(true);
    expect((caught as Error).message).not.toContain('token-de-prueba');
  });

  it('parseInbound normaliza mensajes de texto, audio y callbacks; ignora bots', () => {
    const { adapter } = withFetch(() => ok(true));
    const base = {
      update_id: 1,
      message: {
        message_id: 10,
        date: 1758470400,
        chat: { id: 555, type: 'private' },
        from: { id: 555, is_bot: false },
        text: 'hola',
      },
    };

    expect(adapter.parseInbound(base)).toEqual([
      expect.objectContaining({
        channel: 'telegram',
        externalChatId: '555',
        externalMessageId: '10',
        externalId: '555',
        kind: 'text',
        text: 'hola',
      }),
    ]);
    expect(adapter.parseInbound(base)[0]?.timestamp.toISOString()).toBe('2025-09-21T16:00:00.000Z');

    const voice = {
      update_id: 2,
      message: { ...base.message, text: undefined, voice: { file_id: 'f1' } },
    };
    expect(adapter.parseInbound(voice)[0]).toMatchObject({ kind: 'audio', mediaRef: 'f1' });

    const callback = {
      update_id: 3,
      callback_query: { id: 'cb9', from: { id: 555 }, data: 'yes', message: base.message },
    };
    expect(adapter.parseInbound(callback)[0]).toMatchObject({
      kind: 'button',
      payload: 'yes',
      externalMessageId: 'cb:cb9',
      externalChatId: '555',
    });

    const fromBot = { update_id: 4, message: { ...base.message, from: { id: 1, is_bot: true } } };
    expect(adapter.parseInbound(fromBot)).toEqual([]);
    expect(adapter.parseInbound({})).toEqual([]);
  });
});
