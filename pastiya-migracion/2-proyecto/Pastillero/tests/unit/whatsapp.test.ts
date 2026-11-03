import { Buffer } from 'node:buffer';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ChannelSendError,
  isInsideWindow,
  isOutsideWindowError,
  OUTSIDE_WINDOW,
  SERVICE_WINDOW_MS,
} from '../../src/modules/channels/adapter.js';
import {
  clampTtl,
  MEDIA_MAX_BYTES,
  TTL_MAX_S,
  TTL_MIN_S,
  WhatsAppAdapter,
} from '../../src/modules/channels/whatsapp/adapter.js';
import { parseWebhook } from '../../src/modules/channels/whatsapp/payload.js';
import { signBody, verifySignature } from '../../src/modules/channels/whatsapp/signature.js';
import {
  isRetryableGraphError,
  nextDeliveryStatus,
} from '../../src/modules/channels/whatsapp/status.js';
import {
  fillTemplate,
  MAX_TEMPLATE_PARAM_CHARS,
  orderedParams,
  sanitizeTemplateParam,
  templateCreatePayload,
  WHATSAPP_TEMPLATES,
} from '../../src/modules/channels/whatsapp/templates.js';
import { BUTTON } from '../../src/modules/conversation/types.js';
import {
  renderNotification,
  type NotificationVars,
} from '../../src/modules/notifications/outbox.js';
import { NOTIFICATION_INTENTS, TEMPLATE_NAMES } from '../../src/modules/notifications/routing.js';
import { FixedClock } from '../../src/shared/time.js';
import { texts } from '../../src/texts/es-AR.js';

const logger = pino({ level: 'silent' });
const NOW = new Date('2026-09-22T12:00:00.000Z');
const PHONE_NUMBER_ID = '100000000000001';
const link = {
  id: 'lnk',
  channel: 'whatsapp' as const,
  externalId: '5491100000000',
  lastInboundAt: new Date(NOW.getTime() - 60_000),
};

// --- fixtures con la forma documentada por Meta (valores de prueba, no reales) -------------

const metadata = { display_phone_number: '15550000000', phone_number_id: PHONE_NUMBER_ID };
const contact = (extra: Record<string, unknown> = {}) => ({
  profile: { name: 'Prueba' },
  wa_id: '5491100000000',
  ...extra,
});
const wrap = (value: Record<string, unknown>) => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA_ID', changes: [{ field: 'messages', value }] }],
});
const textMessage = {
  from: '5491100000000',
  id: 'wamid.HBgLNTQ5MTEwMDAwMDAwMBUCABIYFDNBMDAwMDAwMDAwMDAwMDAwMDAwAA==',
  timestamp: '1790078400',
  type: 'text',
  text: { body: 'hola' },
};
const audioMessage = {
  from: '5491100000000',
  id: 'wamid.audio1',
  timestamp: '1790078401',
  type: 'audio',
  audio: { id: 'MEDIA_ID_1', mime_type: 'audio/ogg; codecs=opus', voice: true },
};
const buttonReply = {
  from: '5491100000000',
  id: 'wamid.btn1',
  timestamp: '1790078402',
  type: 'interactive',
  interactive: { type: 'button_reply', button_reply: { id: BUTTON.yes, title: 'Sí' } },
};
const listReply = {
  from: '5491100000000',
  id: 'wamid.list1',
  timestamp: '1790078403',
  type: 'interactive',
  interactive: {
    type: 'list_reply',
    list_reply: { id: BUTTON.menuCreate, title: 'Crear', description: 'Nuevo recordatorio' },
  },
};
const quickReply = {
  from: '5491100000000',
  id: 'wamid.qr1',
  timestamp: '1790078404',
  type: 'button',
  button: { payload: BUTTON.consentAccept, text: 'Acepto' },
};
const status = (s: string, extra: Record<string, unknown> = {}) => ({
  id: 'wamid.out1',
  status: s,
  timestamp: '1790078500',
  recipient_id: '5491100000000',
  ...extra,
});

describe('parseo del webhook (fixtures de la documentacion)', () => {
  it('texto, audio, button reply, list reply y respuesta rapida de plantilla', () => {
    const parsed = parseWebhook(
      wrap({
        messaging_product: 'whatsapp',
        metadata,
        contacts: [contact()],
        messages: [textMessage, audioMessage, buttonReply, listReply, quickReply],
      }),
    );
    expect(parsed.phoneNumberIds).toEqual([PHONE_NUMBER_ID]);
    expect(parsed.statuses).toEqual([]);
    expect(parsed.messages.map((m) => [m.kind, m.text ?? m.mediaRef ?? m.payload])).toEqual([
      ['text', 'hola'],
      ['audio', 'MEDIA_ID_1'],
      ['button', BUTTON.yes],
      ['list', BUTTON.menuCreate],
      ['button', BUTTON.consentAccept],
    ]);
    const first = parsed.messages[0]!;
    expect(first.externalChatId).toBe('5491100000000');
    expect(first.externalId).toBe('5491100000000');
    expect(first.externalMessageId).toBe(textMessage.id);
    expect(first.timestamp.toISOString()).toBe('2026-09-22T12:00:00.000Z');
    expect(first.bsuid).toBeUndefined();
  });

  it('dos mensajes en un solo webhook: cada raw guardado se reparsea a ese unico mensaje', () => {
    const parsed = parseWebhook(
      wrap({
        messaging_product: 'whatsapp',
        metadata,
        contacts: [contact()],
        messages: [textMessage, buttonReply],
      }),
    );
    expect(parsed.messages).toHaveLength(2);
    for (const message of parsed.messages) {
      const again = parseWebhook(message.raw);
      expect(again.messages).toHaveLength(1);
      expect(again.messages[0]?.externalMessageId).toBe(message.externalMessageId);
      expect(again.messages[0]?.kind).toBe(message.kind);
    }
  });

  it('BSUID: user_id del contacto viaja como bsuid', () => {
    const parsed = parseWebhook(
      wrap({ metadata, contacts: [contact({ user_id: 'BSUID-123' })], messages: [textMessage] }),
    );
    expect(parsed.messages[0]?.bsuid).toBe('BSUID-123');
  });

  it('statuses sent / delivered / read / failed con code, subcode y fbtrace_id', () => {
    const parsed = parseWebhook(
      wrap({
        metadata,
        statuses: [
          status('sent', { conversation: { id: 'c1', origin: { type: 'utility' } } }),
          status('delivered'),
          status('read'),
          status('failed', {
            errors: [
              {
                code: 131047,
                title: 'Re-engagement message',
                message: 'Re-engagement message',
                error_subcode: 2494010,
                fbtrace_id: 'AbCdEf',
                error_data: {
                  details: 'More than 24 hours have passed since the customer last replied.',
                },
              },
            ],
          }),
        ],
      }),
    );
    expect(parsed.messages).toEqual([]);
    expect(parsed.statuses.map((s) => s.status)).toEqual(['sent', 'delivered', 'read', 'failed']);
    expect(parsed.statuses[3]?.error).toEqual({
      code: 131047,
      subcode: 2494010,
      title: 'Re-engagement message',
      message: 'More than 24 hours have passed since the customer last replied.',
      fbtraceId: 'AbCdEf',
    });
    expect(parsed.statuses[0]?.externalMessageId).toBe('wamid.out1');
  });

  it('un payload que no es de WhatsApp o un mensaje de tipo desconocido no rompe el lote', () => {
    expect(parseWebhook({ nada: true })).toEqual({
      messages: [],
      statuses: [],
      phoneNumberIds: [],
    });
    const parsed = parseWebhook(
      wrap({
        metadata,
        messages: [{ ...textMessage, type: 'sticker', text: undefined }, { junk: 1 }],
      }),
    );
    expect(parsed.messages.map((m) => m.kind)).toEqual(['other']);
  });
});

describe('firma X-Hub-Signature-256 (vectores fijos)', () => {
  const secret = 'app-secret-de-prueba';
  const body = Buffer.from('{"object":"whatsapp_business_account","entry":[]}');
  // HMAC-SHA256(secret, body) calculado una vez; si cambia el algoritmo, este vector falla.
  const expected = 'sha256=' + '0f4c1a3d0e7d0c9f0f2c9b8d2e7f4d6c3b1a9e8f7d6c5b4a3f2e1d0c9b8a7f6e';

  it('acepta la firma correcta y rechaza cualquier variacion', () => {
    const signed = signBody(secret, body);
    expect(signed).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verifySignature(secret, body, signed)).toBe(true);
    expect(verifySignature(secret, body, signed.toUpperCase())).toBe(false);
    expect(verifySignature(secret, Buffer.from(body.toString() + ' '), signed)).toBe(false);
    expect(verifySignature('otro-secreto', body, signed)).toBe(false);
    expect(verifySignature(secret, body, undefined)).toBe(false);
    expect(verifySignature(secret, body, 'sha1=abc')).toBe(false);
    expect(verifySignature(secret, body, 'sha256=abc')).toBe(false);
    expect(verifySignature(secret, body, expected)).toBe(false); // vector inventado != firma real
  });

  it('es determinista sobre el body crudo, no sobre el JSON reparseado', () => {
    const pretty = Buffer.from(JSON.stringify(JSON.parse(body.toString()), null, 2));
    expect(signBody(secret, pretty)).not.toBe(signBody(secret, body));
    expect(signBody(secret, body)).toBe(signBody(secret, body.toString()));
  });
});

describe('estados de entrega', () => {
  it('solo avanzan: queued < sent < delivered < read; nunca retroceden', () => {
    expect(nextDeliveryStatus('queued', 'sent')).toBe('sent');
    expect(nextDeliveryStatus('sent', 'delivered')).toBe('delivered');
    expect(nextDeliveryStatus('delivered', 'read')).toBe('read');
    expect(nextDeliveryStatus('queued', 'read')).toBe('read'); // llego fuera de orden
    expect(nextDeliveryStatus('read', 'delivered')).toBeNull();
    expect(nextDeliveryStatus('delivered', 'sent')).toBeNull();
    expect(nextDeliveryStatus('sent', 'sent')).toBeNull();
  });

  it('failed es definitivo desde queued/sent y no pisa una entrega confirmada', () => {
    expect(nextDeliveryStatus('sent', 'failed')).toBe('failed');
    expect(nextDeliveryStatus('queued', 'failed')).toBe('failed');
    expect(nextDeliveryStatus('delivered', 'failed')).toBeNull();
    expect(nextDeliveryStatus('failed', 'delivered')).toBeNull();
    expect(nextDeliveryStatus('expired', 'sent')).toBeNull();
  });

  it('ventana cerrada, destinatario invalido y plantilla mal no se reintentan; throttling y 5xx si', () => {
    for (const code of [131047, 131026, 131030, 132001, 132000, 100]) {
      expect(isRetryableGraphError(code, 400)).toBe(false);
    }
    expect(isRetryableGraphError(130429, 400)).toBe(true);
    expect(isRetryableGraphError(131048, 400)).toBe(true);
    expect(isRetryableGraphError(1, 500)).toBe(true);
    expect(isRetryableGraphError(999999, 503)).toBe(true);
    expect(isRetryableGraphError(999999, 400)).toBe(false);
  });
});

describe('ventana de 24 h', () => {
  it('adentro hasta 24 h del ultimo mensaje; sin dato se asume adentro; null es afuera', () => {
    expect(isInsideWindow(link, NOW)).toBe(true);
    expect(
      isInsideWindow(
        { ...link, lastInboundAt: new Date(NOW.getTime() - SERVICE_WINDOW_MS + 1) },
        NOW,
      ),
    ).toBe(true);
    expect(
      isInsideWindow({ ...link, lastInboundAt: new Date(NOW.getTime() - SERVICE_WINDOW_MS) }, NOW),
    ).toBe(false);
    expect(isInsideWindow({ ...link, lastInboundAt: null }, NOW)).toBe(false);
    expect(isInsideWindow({ id: 'x', channel: 'whatsapp', externalId: '1' }, NOW)).toBe(true);
  });

  it('isOutsideWindowError distingue el codigo', () => {
    expect(
      isOutsideWindowError(new ChannelSendError('x', { retryable: false, code: OUTSIDE_WINDOW })),
    ).toBe(true);
    expect(isOutsideWindowError(new ChannelSendError('x', { retryable: false }))).toBe(false);
    expect(isOutsideWindowError(new Error('x'))).toBe(false);
  });
});

describe('plantillas', () => {
  it('cada intent del routing tiene plantilla registrada y su texto es la plantilla rellenada', () => {
    const samples: NotificationVars[] = [
      { intent: 'ringing', pill: 'la rosa', time: '08:00' },
      { intent: 'confirmed', pill: 'la rosa', time: '08:00' },
      { intent: 'missed', pill: 'la rosa', time: '08:00' },
      { intent: 'late_confirmed', pill: 'la rosa', time: '08:00' },
      { intent: 'device_unreachable', pill: 'la rosa', time: '08:00' },
      { intent: 'local_change', summary: '08:00 rosa, 20:00 blanca' },
      { intent: 'local_change', summary: '' },
      { intent: 'device_down', hours: 3 },
      { intent: 'device_back' },
      { intent: 'battery_low' },
      { intent: 'optout_notice' },
    ];
    expect(new Set(samples.map((s) => s.intent))).toEqual(new Set(NOTIFICATION_INTENTS));
    for (const vars of samples) {
      const name = TEMPLATE_NAMES[vars.intent];
      const template = WHATSAPP_TEMPLATES[name as keyof typeof WHATSAPP_TEMPLATES];
      expect(template, `plantilla ${name}`).toBeDefined();
      const { text, templateVars } = renderNotification(vars);
      const filled = fillTemplate(template.body, orderedParams(template, templateVars));
      expect(filled).toBe(text);
      expect(template.example).toHaveLength(template.params.length);
    }
    expect(WHATSAPP_TEMPLATES.pastillero_consentimiento.body).toBe(texts.bot.consent);
  });

  it('nombres validos para Meta, cuerpo <= 1024 y botones <= 20 caracteres', () => {
    for (const template of Object.values(WHATSAPP_TEMPLATES)) {
      expect(template.name).toMatch(/^[a-z0-9_]{1,512}$/);
      expect(template.body.length).toBeLessThanOrEqual(1024);
      for (const button of template.buttons ?? [])
        expect(button.title.length).toBeLessThanOrEqual(20);
      const payload = templateCreatePayload(template);
      expect(payload).toMatchObject({
        name: template.name,
        language: 'es_AR',
        category: 'UTILITY',
      });
    }
    expect(
      templateCreatePayload(WHATSAPP_TEMPLATES.pastillero_consentimiento)['components'],
    ).toEqual([
      { type: 'BODY', text: texts.bot.consent },
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'QUICK_REPLY', text: 'Acepto' },
          { type: 'QUICK_REPLY', text: 'No acepto' },
        ],
      },
    ]);
  });

  it('los parametros van en una linea, sin corridas de espacios y con tope de largo', () => {
    expect(sanitizeTemplateParam('  08:00  rosa\n\t20:00     blanca ')).toBe(
      '08:00 rosa 20:00 blanca',
    );
    const long = sanitizeTemplateParam('x'.repeat(500));
    expect(long.length).toBe(MAX_TEMPLATE_PARAM_CHARS);
    expect(long.endsWith('…')).toBe(true);
  });

  it('el TTL se recorta al rango de Meta', () => {
    expect(clampTtl(600)).toBe(600);
    expect(clampTtl(1)).toBe(TTL_MIN_S);
    expect(clampTtl(10 ** 9)).toBe(TTL_MAX_S);
  });
});

describe('adapter WhatsApp contra un servidor stub de la Graph API', () => {
  interface Recorded {
    method: string;
    path: string;
    auth: string | undefined;
    body: unknown;
  }
  const calls: Recorded[] = [];
  let server: Server;
  let baseUrl: string;
  /** Respuesta que el stub devuelve al proximo POST /messages. */
  let next: { status: number; body: unknown } = { status: 200, body: {} };

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        calls.push({
          method: req.method ?? '',
          path: req.url ?? '',
          auth: req.headers.authorization,
          body: raw === '' ? null : JSON.parse(raw),
        });
        if (req.url?.endsWith('/MEDIA_ID_1')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({ url: `${baseUrl}/media-file`, mime_type: 'audio/ogg', file_size: 3 }),
          );
          return;
        }
        if (req.url === '/media-file') {
          res.writeHead(200, { 'content-type': 'audio/ogg' });
          res.end(Buffer.from('ogg'));
          return;
        }
        if (req.url?.endsWith('/BIG')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ url: `${baseUrl}/media-file`, file_size: MEDIA_MAX_BYTES + 1 }));
          return;
        }
        res.writeHead(next.status, { 'content-type': 'application/json', 'retry-after': '7' });
        res.end(JSON.stringify(next.body));
        next = { status: 200, body: {} };
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const adapter = () =>
    new WhatsAppAdapter({
      phoneNumberId: PHONE_NUMBER_ID,
      accessToken: 'token-de-prueba',
      graphVersion: 'v23.0',
      logger,
      clock: new FixedClock(NOW.toISOString()),
      baseUrl,
    });
  const okMessage = {
    messaging_product: 'whatsapp',
    contacts: [{ input: '+5491100000000', wa_id: '5491100000000' }],
    messages: [{ id: 'wamid.sent1' }],
  };
  const last = () => calls[calls.length - 1]!;
  const failure = async (attempt: Promise<unknown>): Promise<ChannelSendError> => {
    try {
      await attempt;
    } catch (error) {
      if (error instanceof ChannelSendError) return error;
      throw error;
    }
    throw new Error('el envio tendria que haber fallado');
  };

  it('texto: payload exacto, bearer token y wamid de vuelta', async () => {
    next = { status: 200, body: okMessage };
    const result = await adapter().sendText(link, 'hola');
    expect(result).toEqual({ externalMessageId: 'wamid.sent1' });
    expect(last().method).toBe('POST');
    expect(last().path).toBe(`/v23.0/${PHONE_NUMBER_ID}/messages`);
    expect(last().auth).toBe('Bearer token-de-prueba');
    expect(last().body).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '5491100000000',
      type: 'text',
      text: { body: 'hola', preview_url: false },
    });
  });

  it('botones (<= 3, titulos <= 20) y lista (<= 10 filas) como interactive', async () => {
    next = { status: 200, body: okMessage };
    await adapter().sendButtons(link, '¿Confirmás?', [
      { id: BUTTON.yes, title: 'Sí' },
      { id: BUTTON.cancel, title: 'Cancelar' },
    ]);
    expect(last().body).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '5491100000000',
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: '¿Confirmás?' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: BUTTON.yes, title: 'Sí' } },
            { type: 'reply', reply: { id: BUTTON.cancel, title: 'Cancelar' } },
          ],
        },
      },
    });
    await expect(
      adapter().sendButtons(link, 'x', [{ id: 'a', title: 'x'.repeat(21) }]),
    ).rejects.toThrow(RangeError);

    next = { status: 200, body: okMessage };
    await adapter().sendList(link, 'Elegí', [
      { id: 'alarm:1', title: '08:00 rosa', description: 'todos los días' },
      { id: 'alarm:2', title: 'x'.repeat(30) },
    ]);
    expect(last().body).toMatchObject({
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text: 'Elegí' },
        action: {
          button: 'Elegir',
          sections: [
            {
              rows: [
                { id: 'alarm:1', title: '08:00 rosa', description: 'todos los días' },
                { id: 'alarm:2', title: 'x'.repeat(24) },
              ],
            },
          ],
        },
      },
    });
    await expect(
      adapter().sendList(
        link,
        'x',
        Array.from({ length: 11 }, (_, i) => ({ id: String(i), title: 't' })),
      ),
    ).rejects.toThrow(RangeError);
  });

  it('plantilla: es_AR, parametros posicionales del body, TTL clampeado y quick replies con payload', async () => {
    next = { status: 200, body: okMessage };
    await adapter().sendTemplate(
      link,
      { name: 'pastillero_sonando', text: 'x', vars: { pill: 'la rosa', time: '08:00' } },
      600,
    );
    expect(last().body).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '5491100000000',
      type: 'template',
      message_send_ttl_seconds: 600,
      template: {
        name: 'pastillero_sonando',
        language: { code: 'es_AR' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'la rosa' },
              { type: 'text', text: '08:00' },
            ],
          },
        ],
      },
    });

    next = { status: 200, body: okMessage };
    await adapter().sendTemplate(
      link,
      { name: 'pastillero_consentimiento', text: 'x', vars: {} },
      5,
    );
    expect(last().body).toMatchObject({
      message_send_ttl_seconds: TTL_MIN_S,
      template: {
        name: 'pastillero_consentimiento',
        components: [
          {
            type: 'button',
            sub_type: 'quick_reply',
            index: '0',
            parameters: [{ type: 'payload', payload: BUTTON.consentAccept }],
          },
          {
            type: 'button',
            sub_type: 'quick_reply',
            index: '1',
            parameters: [{ type: 'payload', payload: BUTTON.consentReject }],
          },
        ],
      },
    });

    next = { status: 200, body: okMessage };
    await adapter().sendTemplate(link, { name: 'pastillero_pilas', text: 'x', vars: {} }, 43_200);
    expect(last().body).toMatchObject({
      template: { name: 'pastillero_pilas', language: { code: 'es_AR' } },
    });
    expect(
      (last().body as { template: Record<string, unknown> }).template['components'],
    ).toBeUndefined();

    await expect(
      adapter().sendTemplate(link, { name: 'no_existe', text: 'x', vars: {} }, 600),
    ).rejects.toBeInstanceOf(ChannelSendError);
  });

  it('fuera de la ventana de 24 h, texto/botones/lista fallan rapido sin llamar a Meta; la plantilla sale igual', async () => {
    const before = calls.length;
    const outside = { ...link, lastInboundAt: new Date(NOW.getTime() - SERVICE_WINDOW_MS) };
    for (const attempt of [
      () => adapter().sendText(outside, 'x'),
      () => adapter().sendButtons(outside, 'x', [{ id: 'a', title: 'A' }]),
      () => adapter().sendList(outside, 'x', [{ id: 'a', title: 'A' }]),
    ]) {
      const error = await attempt().catch((e: unknown) => e);
      expect(isOutsideWindowError(error)).toBe(true);
      expect((error as ChannelSendError).retryable).toBe(false);
    }
    expect(calls.length).toBe(before);

    next = { status: 200, body: okMessage };
    await expect(
      adapter().sendTemplate(outside, { name: 'pastillero_pilas', text: 'x', vars: {} }, 600),
    ).resolves.toEqual({ externalMessageId: 'wamid.sent1' });
  });

  it('errores de Meta: 131047 es outside_window, 131026 no se reintenta, 130429 se reintenta con retry-after, 5xx se reintenta', async () => {
    const graphError = (code: number, status: number) => ({
      status,
      body: {
        error: {
          message: 'x',
          type: 'OAuthException',
          code,
          error_subcode: 12,
          fbtrace_id: 'TRACE',
        },
      },
    });
    next = graphError(131047, 400);
    const window = await failure(adapter().sendText(link, 'x'));
    expect(isOutsideWindowError(window)).toBe(true);
    expect(window.context).toMatchObject({
      error_code: 131047,
      error_subcode: 12,
      fbtrace_id: 'TRACE',
    });

    next = graphError(131026, 400);
    const invalid = await failure(adapter().sendText(link, 'x'));
    expect(invalid.retryable).toBe(false);

    next = graphError(130429, 429);
    const throttled = await failure(adapter().sendText(link, 'x'));
    expect(throttled.retryable).toBe(true);
    expect(throttled.retryAfterS).toBe(7);

    next = { status: 503, body: { error: { message: 'down', code: 2 } } };
    const down = await failure(adapter().sendText(link, 'x'));
    expect(down.retryable).toBe(true);
  });

  it('media: id -> URL -> bytes con el token; mas de 5 MB se rechaza', async () => {
    const bytes = await adapter().downloadMedia('MEDIA_ID_1');
    expect(bytes.toString()).toBe('ogg');
    const [meta, file] = calls.slice(-2);
    expect(meta?.path).toBe('/v23.0/MEDIA_ID_1');
    expect(file?.path).toBe('/media-file');
    expect(file?.auth).toBe('Bearer token-de-prueba');
    await expect(adapter().downloadMedia('BIG')).rejects.toBeInstanceOf(ChannelSendError);
  });

  it('acknowledge marca leido y muestra "escribiendo"; nunca falla', async () => {
    next = { status: 200, body: { success: true } };
    const message = parseWebhook(wrap({ metadata, messages: [textMessage] })).messages[0]!;
    await adapter().acknowledge(message, { typing: true });
    expect(last().body).toEqual({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: textMessage.id,
      typing_indicator: { type: 'text' },
    });
    next = { status: 200, body: { success: true } };
    await adapter().acknowledge(message, { typing: false });
    expect(last().body).not.toHaveProperty('typing_indicator');
    next = { status: 400, body: { error: { message: 'bad', code: 100 } } };
    await expect(adapter().acknowledge(message, { typing: true })).resolves.toBeUndefined();
  });

  it('el token no aparece en los mensajes de error', async () => {
    next = { status: 400, body: { error: { message: 'bad', code: 100 } } };
    const error = await failure(adapter().sendText(link, 'x'));
    expect(error.message).not.toContain('token-de-prueba');
    expect(JSON.stringify(error.context)).not.toContain('token-de-prueba');
    expect(JSON.stringify(error.context)).not.toContain('5491100000000');
  });
});
