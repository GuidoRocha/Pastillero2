import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { passthroughNormalizer } from '../../src/modules/ai/audio.js';
import type { AiClients } from '../../src/modules/ai/index.js';
import { createLlmClient } from '../../src/modules/ai/llm/client.js';
import { FakeLlmProvider } from '../../src/modules/ai/llm/fake.js';
import { createSttClient, FakeSttProvider } from '../../src/modules/ai/stt/client.js';
import { FakeChannelAdapter } from '../../src/modules/channels/fake/adapter.js';
import type { ChannelRegistry } from '../../src/modules/channels/registry.js';
import { WhatsAppAdapter } from '../../src/modules/channels/whatsapp/adapter.js';
import { signBody } from '../../src/modules/channels/whatsapp/signature.js';
import {
  processInboundMessage,
  type ConversationDeps,
} from '../../src/modules/conversation/service.js';
import { BUTTON } from '../../src/modules/conversation/types.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import { sendNotification } from '../../src/modules/notifications/sender.js';
import type { OccurrenceDeps } from '../../src/modules/occurrences/service.js';
import { createDomainEventBus } from '../../src/shared/events.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { FixedClock } from '../../src/shared/time.js';
import { texts } from '../../src/texts/es-AR.js';
import { createDevice, createTestPrisma } from './helpers.js';

/**
 * Etapa 4 (spec §8 y §15): webhook firmado -> inbound_message + job -> conversacion ->
 * respuesta por la Graph API (stub HTTP); statuses -> notification.delivery_status;
 * BSUID; ventana de 24 h con caida a plantilla; topes de costo.
 */

const PHONE_NUMBER_ID = '100000000000001';
const APP_SECRET = 'app-secret-de-prueba';
const VERIFY_TOKEN = 'verify-de-prueba';

describe('webhook de WhatsApp de punta a punta (Graph API stub)', () => {
  const prisma = createTestPrisma();
  const clock = new FixedClock('2026-09-22T12:00:00.000Z');
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL:
      [process.env['TEST_DATABASE_URL'], process.env['DATABASE_URL']].find(
        (u) => u !== undefined && u.trim() !== '',
      ) ?? 'postgresql://x:x@localhost:5432/x',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: 'whatsapp',
    META_PHONE_NUMBER_ID: PHONE_NUMBER_ID,
    META_WABA_ID: '200000000000002',
    META_ACCESS_TOKEN: 'token-de-prueba',
    META_APP_SECRET: APP_SECRET,
    META_VERIFY_TOKEN: VERIFY_TOKEN,
    META_GRAPH_VERSION: 'v23.0',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
    AI_LLM_DAILY_CAP: '1',
  });
  const logger = pino({ level: 'silent' });
  const events = createDomainEventBus(logger);
  const jobs = createInMemoryJobQueue();
  const outbox = createOutbox(jobs);
  const failed: string[] = [];
  events.subscribe('notification.failed', (event) => {
    failed.push(event.notificationId);
    return Promise.resolve();
  });

  // Stub de la Graph API: graba cada llamada y responde un wamid.
  const graphCalls: Array<{ path: string; body: Record<string, unknown> }> = [];
  let server: Server;
  let adapter: WhatsAppAdapter;
  let registry: ChannelRegistry;
  let conversation: ConversationDeps;
  let app: App;
  let deviceId: string;
  let outSeq = 0;
  const phone = `54911${randomBytes(4).readUInt32BE(0).toString().padStart(8, '0').slice(0, 8)}`;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        graphCalls.push({
          path: req.url ?? '',
          body: raw === '' ? {} : (JSON.parse(raw) as Record<string, unknown>),
        });
        outSeq += 1;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            messaging_product: 'whatsapp',
            messages: [{ id: `wamid.out${outSeq}` }],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    adapter = new WhatsAppAdapter({
      phoneNumberId: PHONE_NUMBER_ID,
      accessToken: 'token-de-prueba',
      graphVersion: 'v23.0',
      logger,
      clock,
      baseUrl,
    });
    const fake = new FakeChannelAdapter();
    registry = {
      active: 'whatsapp',
      get: (c) => (c === 'whatsapp' ? adapter : fake),
      has: (c) => c === 'whatsapp' || c === 'fake',
    };
    const occurrences: OccurrenceDeps = {
      jobs,
      outbox,
      clock,
      logger,
      timings: { missedFallbackS: 300, unreachableAfterS: 600 },
      ringingTtlS: 600,
    };
    const ai: AiClients = {
      llm: createLlmClient(new FakeLlmProvider(), logger),
      stt: createSttClient(new FakeSttProvider(), logger),
      audio: passthroughNormalizer,
    };
    conversation = {
      prisma,
      config,
      clock,
      logger,
      events,
      jobs,
      registry,
      ai,
      occurrences,
      outbox,
    };

    await prisma.$connect();
    app = await buildApp({
      config,
      logger,
      probes: [],
      inbound: { logger, config, registry, conversation },
    });
    deviceId = (await createDevice(prisma)).id;
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.inboundMessage.deleteMany({
      where: { channel: 'whatsapp', externalChatId: { startsWith: '54911' } },
    });
    await prisma.device.deleteMany({ where: { id: deviceId } });
    await prisma.$disconnect();
  });

  // --- helpers ------------------------------------------------------------------------------

  const wrap = (value: Record<string, unknown>) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              ...value,
            },
          },
        ],
      },
    ],
  });
  let inSeq = 0;
  const text = (body: string, from = phone) => {
    inSeq += 1;
    return {
      from,
      id: `wamid.in${inSeq}`,
      timestamp: String(Math.floor(clock.now().getTime() / 1000)),
      type: 'text',
      text: { body },
    };
  };
  const post = (payload: unknown, secret = APP_SECRET, signedHeader?: string) => {
    const raw = Buffer.from(JSON.stringify(payload));
    return app.inject({
      method: 'POST',
      url: '/webhooks/whatsapp',
      headers: {
        'content-type': 'application/json',
        ...(signedHeader !== undefined
          ? { 'x-hub-signature-256': signedHeader }
          : { 'x-hub-signature-256': signBody(secret, raw) }),
      },
      payload: raw,
    });
  };
  /** Corre los jobs `inbound-process` encolados por el webhook. */
  async function runInbound(): Promise<number> {
    const pending = jobs.sent.filter((j) => j.name === 'inbound-process');
    for (const job of pending) {
      jobs.sent.splice(jobs.sent.indexOf(job), 1);
      await processInboundMessage(
        conversation,
        (job.data as { inboundMessageId: string }).inboundMessageId,
      );
    }
    return pending.length;
  }
  const lastGraph = () => graphCalls[graphCalls.length - 1]!;

  // --- verificacion y firma -----------------------------------------------------------------

  it('GET de verificacion devuelve hub.challenge en crudo; token equivocado -> 403', async () => {
    const ok = await app.inject({
      method: 'GET',
      url: `/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1158201444`,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe('1158201444');
    expect(ok.headers['content-type']).toMatch(/^text\/plain/);

    const bad = await app.inject({
      method: 'GET',
      url: '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=1',
    });
    expect(bad.statusCode).toBe(403);
  });

  it('POST sin firma o con firma de otro secreto -> 401 y nada guardado', async () => {
    const payload = wrap({ messages: [text('hola')] });
    expect((await post(payload, 'otro-secreto')).statusCode).toBe(401);
    expect((await post(payload, APP_SECRET, 'sha256=00')).statusCode).toBe(401);
    const unsigned = await app.inject({
      method: 'POST',
      url: '/webhooks/whatsapp',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify(payload),
    });
    expect(unsigned.statusCode).toBe(401);
    expect(await prisma.inboundMessage.count({ where: { externalChatId: phone } })).toBe(0);
  });

  // --- mensajes: webhook firmado -> inbound-process -> respuesta ------------------------------

  it('un texto firmado queda guardado y encolado; el worker responde por la Graph API', async () => {
    const message = text('hola');
    const response = await post(wrap({ messages: [message] }));
    expect(response.statusCode).toBe(200);
    const stored = await prisma.inboundMessage.findMany({ where: { externalChatId: phone } });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.externalMessageId).toBe(message.id);
    expect(stored[0]?.processedAt).toBeNull();

    expect(await runInbound()).toBe(1);
    // Numero sin vincular: pide el codigo, por texto, al mismo telefono.
    expect(lastGraph().path).toBe(`/v23.0/${PHONE_NUMBER_ID}/messages`);
    expect(lastGraph().body).toMatchObject({
      to: phone,
      type: 'text',
      text: { body: texts.bot.askCode },
    });
    expect(
      (await prisma.inboundMessage.findFirst({ where: { externalChatId: phone } }))?.processedAt,
    ).not.toBeNull();
  });

  it('el mismo webhook dos veces no duplica ni reencola (ADR 0015 / 0018)', async () => {
    const payload = wrap({ messages: [text('hola de nuevo')] });
    expect((await post(payload)).statusCode).toBe(200);
    expect((await post(payload)).statusCode).toBe(200);
    expect(await prisma.inboundMessage.count({ where: { externalChatId: phone } })).toBe(2);
    expect(await runInbound()).toBe(1);
  });

  it('dos mensajes en un solo webhook son dos filas y dos jobs', async () => {
    const before = await prisma.inboundMessage.count({ where: { externalChatId: phone } });
    expect((await post(wrap({ messages: [text('uno'), text('dos')] }))).statusCode).toBe(200);
    expect(await prisma.inboundMessage.count({ where: { externalChatId: phone } })).toBe(
      before + 2,
    );
    expect(await runInbound()).toBe(2);
  });

  // --- link vinculado: BSUID, ventana, topes -----------------------------------------------------

  let linkId: string;
  it('BSUID: se guarda cuando viene y resuelve el link aunque cambie el telefono', async () => {
    const link = await prisma.channelLink.create({
      data: {
        deviceId,
        channel: 'whatsapp',
        externalId: phone,
        role: 'primary',
        optinAt: clock.now(),
        optinTextVersion: 'test',
        lastInboundAt: clock.now(),
      },
    });
    linkId = link.id;
    await post(
      wrap({
        contacts: [{ wa_id: phone, user_id: 'BSUID-TEST-1', profile: { name: 'P' } }],
        messages: [text('ayuda')],
      }),
    );
    await runInbound();
    expect((await prisma.channelLink.findUniqueOrThrow({ where: { id: linkId } })).bsuid).toBe(
      'BSUID-TEST-1',
    );

    const otherPhone = `${phone.slice(0, -1)}${phone.endsWith('9') ? '0' : '9'}`;
    await post(
      wrap({
        contacts: [{ wa_id: otherPhone, user_id: 'BSUID-TEST-1', profile: { name: 'P' } }],
        messages: [text('ayuda', otherPhone)],
      }),
    );
    const stored = await prisma.inboundMessage.findFirst({ where: { externalChatId: otherPhone } });
    expect(stored?.linkId).toBe(linkId);
    await runInbound();
    await prisma.inboundMessage.deleteMany({ where: { externalChatId: otherPhone } });
  });

  it('tope diario de LLM: la segunda frase libre del dia va sin IA, con el aviso corto', async () => {
    // El "ayuda" anterior no consume LLM (palabra clave). Primera frase libre: entra.
    await post(
      wrap({
        messages: [
          text('quiero que me avise todos los dias a las 8 de la manana con la pastilla rosa'),
        ],
      }),
    );
    await runInbound();
    expect(lastGraph().body).toMatchObject({
      type: 'interactive',
      interactive: { type: 'button' },
    });
    const state = await prisma.conversationState.findUniqueOrThrow({ where: { linkId } });
    expect(state.llmCallsToday).toBe(1);
    expect(state.usageDay?.toISOString().slice(0, 10)).toBe('2026-09-22');

    // Cancela y manda otra frase libre: tope de 1 superado -> aviso + flujo guiado (menu).
    await post(wrap({ messages: [text('cancelar')] }));
    await runInbound();
    const before = graphCalls.length;
    await post(wrap({ messages: [text('saca la de la tarde')] }));
    await runInbound();
    const sent = graphCalls.slice(before).map((c) => c.body);
    // Primero el leido + "escribiendo..." (la frase iba a necesitar el LLM), despues las respuestas.
    expect(sent[0]).toMatchObject({ status: 'read', typing_indicator: { type: 'text' } });
    expect(sent[1]).toMatchObject({ type: 'text', text: { body: texts.bot.aiCapReached } });
    expect(sent[2]).toMatchObject({ type: 'interactive', interactive: { type: 'list' } });
    expect(
      (await prisma.conversationState.findUniqueOrThrow({ where: { linkId } })).llmCallsToday,
    ).toBe(1);
  });

  it('fuera de la ventana de 24 h el consentimiento sale como plantilla con respuestas rapidas', async () => {
    await prisma.channelLink.update({
      where: { id: linkId },
      data: { lastInboundAt: new Date(clock.now().getTime() - 2 * 24 * 60 * 60 * 1000) },
    });
    const notificationId = await prisma.$transaction((tx) =>
      outbox.enqueueDirect(tx, {
        kind: 'consent',
        link: { id: linkId, channel: 'whatsapp', deviceId },
        dedupeKey: `consent:test:${linkId}`,
        text: texts.bot.consent,
        buttons: [
          { id: BUTTON.consentAccept, title: texts.bot.consentAccept },
          { id: BUTTON.consentReject, title: texts.bot.consentReject },
        ],
        ttlSeconds: 12 * 60 * 60,
        now: clock.now(),
      }),
    );
    expect(notificationId).not.toBeNull();
    const outcome = await sendNotification(
      { prisma, registry, clock, logger, events },
      notificationId!,
    );
    expect(outcome).toBe('sent');
    expect(lastGraph().body).toMatchObject({
      type: 'template',
      message_send_ttl_seconds: 12 * 60 * 60,
      template: {
        name: 'pastillero_consentimiento',
        language: { code: 'es_AR' },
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
    const row = await prisma.notification.findUniqueOrThrow({ where: { id: notificationId! } });
    expect(row.deliveryStatus).toBe('sent');
    expect(row.externalMessageId).toMatch(/^wamid\.out/);

    // La respuesta rapida vuelve como boton de plantilla y acepta el consentimiento.
    inSeq += 1;
    await post(
      wrap({
        messages: [
          {
            from: phone,
            id: `wamid.in${inSeq}`,
            timestamp: '1790078400',
            type: 'button',
            button: { payload: BUTTON.consentAccept, text: 'Acepto' },
          },
        ],
      }),
    );
    await runInbound();
    expect(
      (
        await prisma.channelLink.findUniqueOrThrow({ where: { id: linkId } })
      ).lastInboundAt?.toISOString(),
    ).toBe(clock.now().toISOString());
  });

  // --- statuses -> notification.delivery_status ---------------------------------------------------

  it('los estados avanzan sent -> delivered -> read y nunca retroceden; failed guarda code, subcode y fbtrace_id', async () => {
    const sentRow = await prisma.notification.findFirstOrThrow({
      where: { linkId, deliveryStatus: 'sent' },
    });
    const wamid = sentRow.externalMessageId!;
    const statusPayload = (status: string, extra: Record<string, unknown> = {}) =>
      wrap({
        statuses: [{ id: wamid, status, timestamp: '1790078500', recipient_id: phone, ...extra }],
      });

    expect((await post(statusPayload('delivered'))).statusCode).toBe(200);
    expect(
      (await prisma.notification.findUniqueOrThrow({ where: { id: sentRow.id } })).deliveryStatus,
    ).toBe('delivered');
    await post(statusPayload('read'));
    expect(
      (await prisma.notification.findUniqueOrThrow({ where: { id: sentRow.id } })).deliveryStatus,
    ).toBe('read');
    await post(statusPayload('delivered'));
    await post(statusPayload('sent'));
    await post(statusPayload('failed', { errors: [{ code: 131047, title: 'x' }] }));
    expect(
      (await prisma.notification.findUniqueOrThrow({ where: { id: sentRow.id } })).deliveryStatus,
    ).toBe('read');

    // Otra notificacion enviada que Meta reporta como fallida.
    const other = await prisma.notification.create({
      data: {
        dedupeKey: `test:failed:${linkId}`,
        kind: 'battery_low',
        deviceId,
        linkId,
        channel: 'whatsapp',
        templateName: 'pastillero_pilas',
        payload: { text: 'x', vars: {} },
        deliveryStatus: 'sent',
        externalMessageId: 'wamid.out-failed',
        ttlSeconds: 600,
      },
    });
    await post(
      wrap({
        statuses: [
          {
            id: 'wamid.out-failed',
            status: 'failed',
            timestamp: '1790078500',
            recipient_id: phone,
            errors: [
              {
                code: 131026,
                title: 'Message undeliverable',
                error_subcode: 2494002,
                fbtrace_id: 'TRACE-1',
                error_data: { details: 'Unable to deliver message.' },
              },
            ],
          },
        ],
      }),
    );
    const failedRow = await prisma.notification.findUniqueOrThrow({ where: { id: other.id } });
    expect(failedRow.deliveryStatus).toBe('failed');
    expect(failedRow.errorCode).toBe(131026);
    expect(failedRow.errorSubcode).toBe(2494002);
    expect(failedRow.errorFbtraceId).toBe('TRACE-1');
    expect(failedRow.lastError).toContain('Unable to deliver message.');
    expect(failed).toContain(other.id);

    // Un status de un wamid desconocido no rompe nada.
    expect(
      (await post(wrap({ statuses: [{ id: 'wamid.nadie', status: 'delivered', timestamp: '1' }] })))
        .statusCode,
    ).toBe(200);
  });

  it('un webhook de otro numero emisor se ignora con 200', async () => {
    const before = await prisma.inboundMessage.count({ where: { externalChatId: phone } });
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'WABA',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { phone_number_id: 'otro' },
                messages: [text('x')],
              },
            },
          ],
        },
      ],
    };
    expect((await post(payload)).statusCode).toBe(200);
    expect(await prisma.inboundMessage.count({ where: { externalChatId: phone } })).toBe(before);
  });
});
