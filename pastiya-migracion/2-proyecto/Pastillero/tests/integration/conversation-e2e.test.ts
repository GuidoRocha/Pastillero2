import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { passthroughNormalizer, type AudioNormalizer } from '../../src/modules/ai/audio.js';
import type { AiClients } from '../../src/modules/ai/index.js';
import { createLlmClient } from '../../src/modules/ai/llm/client.js';
import { FakeLlmProvider } from '../../src/modules/ai/llm/fake.js';
import {
  createSttClient,
  FakeSttProvider,
  type SttProvider,
} from '../../src/modules/ai/stt/client.js';
import {
  FakeChannelAdapter,
  type FakeInboundRaw,
} from '../../src/modules/channels/fake/adapter.js';
import { recordInbound } from '../../src/modules/channels/inbound.js';
import type { ChannelRegistry } from '../../src/modules/channels/registry.js';
import {
  confirmPairingOnButton,
  processInboundMessage,
  type ConversationDeps,
} from '../../src/modules/conversation/service.js';
import { BUTTON } from '../../src/modules/conversation/types.js';
import type { EventsDeps } from '../../src/modules/devices/events.js';
import { signRequest } from '../../src/modules/devices/hmac.js';
import { provisionDevice } from '../../src/modules/devices/provisioning.js';
import { SlidingWindowRateLimiter } from '../../src/shared/rate-limit.js';
import { PrismaDeviceRepository } from '../../src/modules/devices/repository.js';
import type { EventsResponse, SyncResponse } from '../../src/modules/devices/schemas.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import { sendNotification } from '../../src/modules/notifications/sender.js';
import type { OccurrenceDeps } from '../../src/modules/occurrences/service.js';
import { createDomainEventBus } from '../../src/shared/events.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { FixedClock, localDay } from '../../src/shared/time.js';
import { CONSENT_TEXT_VERSION, texts } from '../../src/texts/es-AR.js';
import { createTestPrisma } from './helpers.js';

/**
 * Criterio de aceptacion de la etapa 3 (spec §15) con canal, LLM y STT fake:
 * un numero nuevo se vincula, acepta, pide "cada 12 horas" por audio, confirma,
 * y el simulador (HTTP firmado) recibe las dos alarmas por version.
 *
 * Y la regla dura: nada se escribe sin "Si". Se prueba explicitamente.
 */
describe('etapa 3 de punta a punta (fake)', () => {
  const prisma = createTestPrisma();
  const clock = new FixedClock('2026-09-21T12:00:00.000Z');
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL:
      [process.env['TEST_DATABASE_URL'], process.env['DATABASE_URL']].find(
        (u) => u !== undefined && u.trim() !== '',
      ) ?? 'postgresql://x:x@localhost:5432/x',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: 'fake',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
  });
  const logger = pino({ level: 'silent' });
  const events = createDomainEventBus(logger);
  const jobs = createInMemoryJobQueue();
  const outbox = createOutbox(jobs);
  const fake = new FakeChannelAdapter();
  const registry: ChannelRegistry = { active: 'fake', get: () => fake, has: (c) => c === 'fake' };
  const occurrences: OccurrenceDeps = {
    jobs,
    outbox,
    clock,
    logger,
    timings: { missedFallbackS: 300, unreachableAfterS: 600 },
    ringingTtlS: 600,
  };
  const llm = new FakeLlmProvider();
  const ai: AiClients = {
    llm: createLlmClient(llm, logger),
    stt: createSttClient(new FakeSttProvider(), logger),
    audio: passthroughNormalizer,
  };
  const conversation: ConversationDeps = {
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
  const repo = new PrismaDeviceRepository(prisma);
  const eventsDeps: EventsDeps = {
    prisma,
    repo,
    config,
    clock,
    events,
    logger,
    outbox,
    occurrences,
    pairing: {
      confirmOnButton: (tx, device, at) => confirmPairingOnButton(conversation, tx, device, at),
    },
  };

  let app: App;
  let deviceCode: string;
  let deviceId: string;
  let secret: Buffer;
  const chatId = `chat-${randomBytes(4).toString('hex')}`;
  let messageSeq = 0;

  beforeAll(async () => {
    await prisma.$connect();
    app = await buildApp({
      config,
      logger,
      probes: [],
      devices: { ...eventsDeps, rateLimiter: new SlidingWindowRateLimiter(clock, 10_000) },
    });
    const provisioned = await provisionDevice({ repo, config, clock });
    deviceCode = provisioned.deviceCode;
    deviceId = provisioned.id;
    secret = Buffer.from(provisioned.secretHex, 'hex');
  });

  afterAll(async () => {
    await app.close();
    await prisma.inboundMessage.deleteMany({ where: { externalChatId: chatId } });
    await prisma.device.deleteMany({ where: { id: deviceId } });
    await prisma.$disconnect();
  });

  // --- helpers: la persona escribe / toca; el worker procesa; se leen las respuestas -------

  async function person(raw: Omit<FakeInboundRaw, 'chatId' | 'messageId'>): Promise<string[]> {
    messageSeq += 1;
    const before = fake.sent.length;
    const recorded = await recordInbound(
      { logger, conversation },
      fake.parseInbound({
        chatId,
        messageId: `m-${messageSeq}`,
        at: clock.now().toISOString(),
        ...raw,
      })[0]!,
    );
    expect(recorded.duplicate).toBe(false);
    // El webhook encolo `inbound-process` en la transaccion; el worker lo corre.
    const job = jobs.sent.find((j) => j.name === 'inbound-process');
    expect(job?.inTx).toBe(true);
    jobs.sent.splice(jobs.sent.indexOf(job!), 1);
    await processInboundMessage(
      conversation,
      (job!.data as { inboundMessageId: string }).inboundMessageId,
    );
    await deliverOutbox();
    return fake.sent.slice(before).map((m) => m.text);
  }
  const says = (text: string) => person({ text });
  const taps = (payload: string) => person({ payload, kind: 'button' });
  const picks = (payload: string) => person({ payload, kind: 'list' });
  const speaks = (text: string) => person({ kind: 'audio', text: `fake-audio:${text}` });

  async function deliverOutbox(): Promise<void> {
    for (const job of jobs.sent.filter((j) => j.name === 'notification-sender')) {
      jobs.sent.splice(jobs.sent.indexOf(job), 1);
      await sendNotification(
        { prisma, registry, clock, logger, events },
        (job.data as { notificationId: string }).notificationId,
      );
    }
  }

  function signed(path: string, body: unknown) {
    const raw = Buffer.from(JSON.stringify(body));
    const timestamp = Math.floor(clock.now().getTime() / 1000);
    const nonce = randomBytes(16).toString('hex');
    return app.inject({
      method: 'POST',
      url: path,
      headers: {
        'content-type': 'application/json',
        'x-device-id': deviceCode,
        'x-timestamp': String(timestamp),
        'x-nonce': nonce,
        'x-signature': signRequest(secret, { method: 'POST', path, timestamp, nonce, body: raw }),
      },
      payload: raw,
    });
  }
  const alarmsInDb = () =>
    prisma.alarm.findMany({ where: { deviceId }, orderBy: { localId: 'asc' } });

  // --- el recorrido de §15 ----------------------------------------------------------------

  it('1. un numero nuevo recibe el pedido de codigo; un codigo desconocido se rechaza', async () => {
    expect(await says('hola')).toEqual([texts.bot.askCode]); // un saludo repite la pregunta
    expect(await says('pb-123')).toEqual([texts.bot.codeInvalid]);
    expect(await says('PB-ZZZZZZ')).toEqual([texts.bot.codeUnknown]);
    expect(llm.calls).toEqual([]); // sin vincular, el LLM no se llama
  });

  it('2. el codigo correcto abre el pairing y pide el boton', async () => {
    expect(await says(deviceCode.toLowerCase())).toEqual([
      texts.bot.askButton({ code: deviceCode }),
    ]);
    const pairing = await prisma.pairing.findFirstOrThrow({
      where: { deviceId, status: 'pending' },
    });
    expect(pairing.role).toBe('primary');
    expect(pairing.externalId).toBe(chatId);
  });

  it('3. el boton del pastillero vincula (misma transaccion que el evento) y manda el consentimiento por el outbox', async () => {
    const response = await signed('/api/v1/devices/events', {
      events: [
        { id: 'PAIR-BTN-1', type: 'button_press', ts: Math.floor(clock.now().getTime() / 1000) },
      ],
    });
    expect(response.json<EventsResponse>()).toMatchObject({
      accepted: ['PAIR-BTN-1'],
      rejected: [],
    });

    const link = await prisma.channelLink.findFirstOrThrow({ where: { deviceId } });
    expect(link).toMatchObject({
      channel: 'fake',
      externalId: chatId,
      role: 'primary',
      optinAt: null,
    });
    expect((await prisma.pairing.findFirstOrThrow({ where: { deviceId } })).status).toBe(
      'confirmed',
    );

    await deliverOutbox();
    const consent = fake.sent.at(-1);
    expect(consent).toMatchObject({ kind: 'buttons', text: texts.bot.consent });
    expect(consent?.buttons?.map((b) => b.id)).toEqual([
      BUTTON.consentAccept,
      BUTTON.consentReject,
    ]);
    expect(
      (await prisma.notification.findFirstOrThrow({ where: { linkId: link.id, kind: 'consent' } }))
        .deliveryStatus,
    ).toBe('sent');
  });

  it('4. sin aceptar no hay alarmas ni notificaciones; Acepto guarda la version del texto y da la bienvenida', async () => {
    const replies = await says('todos los dias a las 8 de la manana la rosa');
    expect(replies[0]).toBe(texts.bot.pendingConsent);
    expect(await alarmsInDb()).toEqual([]);

    expect(await taps(BUTTON.consentAccept)).toEqual([texts.bot.welcome]);
    const link = await prisma.channelLink.findFirstOrThrow({ where: { deviceId } });
    expect(link.optinAt).not.toBeNull();
    expect(link.optinTextVersion).toBe(CONSENT_TEXT_VERSION);
  });

  it('5. "cada 12 horas" por audio: pide la primera toma, arma la lista y confirma; nada se escribe hasta el Si', async () => {
    expect(await speaks('la blanca es cada 12 horas')).toEqual([
      texts.bot.askFirstDose({ hours: 12 }),
    ]);
    // Mientras se transcribia e interpretaba hubo "escribiendo...", y se corto (ADR 0025).
    expect(fake.typing.at(-1)).toEqual({ chatId, stopped: true });
    expect(await speaks('a las 8 de la manana')).toEqual([
      expect.stringContaining('08:00 y 20:00'),
    ]);

    // Regla dura: en confirming todavia no hay nada escrito.
    expect(await alarmsInDb()).toEqual([]);
    expect((await prisma.device.findUniqueOrThrow({ where: { id: deviceId } })).alarmsVersion).toBe(
      0,
    );

    expect(await taps(BUTTON.yes)).toEqual([texts.bot.savedMany({ count: 2 })]);
    const alarms = await alarmsInDb();
    expect(alarms.map((a) => [a.localId, a.pillLabel, a.period, a.createdBy])).toEqual([
      [1, 'blanca', 'day', 'bot'],
      [2, 'blanca', 'night', 'bot'],
    ]);
    expect(alarms[0]?.groupId).not.toBeNull();
    expect(alarms[0]?.groupId).toBe(alarms[1]?.groupId);
    expect((await prisma.device.findUniqueOrThrow({ where: { id: deviceId } })).alarmsVersion).toBe(
      1,
    );
    expect(
      await prisma.auditLog.count({ where: { deviceId, action: 'alarms.create', actor: 'bot' } }),
    ).toBe(1);
  });

  it('6. el simulador recibe las dos alarmas por version (spec §15)', async () => {
    const synced = (
      await signed('/api/v1/devices/sync', { v: 0, reason: 'timer' })
    ).json<SyncResponse>();
    expect(synced.v).toBe(1);
    expect(synced.alarms).toEqual([
      { i: 1, t: '08:00', d: 127, p: 0, n: 'blanca', a: 1 },
      { i: 2, t: '20:00', d: 127, p: 1, n: 'blanca 2', a: 1 },
    ]);
    // Y el planner ya dejo ocurrencias para las proximas 25 h.
    expect(
      await prisma.alarmOccurrence.count({ where: { deviceId, state: 'scheduled' } }),
    ).toBeGreaterThan(0);
  });

  it('7. Cancelar y Corregir no escriben; una correccion sobrescribe el campo', async () => {
    await says('quiero que me avise todos los dias a las 8 de la manana con la pastilla rosa');
    expect(await taps(BUTTON.cancel)).toEqual([texts.bot.cancelled]);
    expect((await alarmsInDb()).length).toBe(2);

    await says('lunes y jueves a las 9 de la manana la blanca');
    const replies = await says('perdon la azul');
    expect(replies[0]).toContain('09:00 azul');
    expect((await alarmsInDb()).length).toBe(2);
    expect(await taps(BUTTON.yes)).toEqual([texts.bot.saved]);
    expect((await alarmsInDb()).map((a) => a.pillLabel)).toEqual(['blanca', 'blanca', 'azul']);
  });

  it('8. sacar "la de cada 12 horas" borra el grupo entero, con confirmacion', async () => {
    const replies = await says('saca la de cada 12 horas');
    expect(replies[0]).toContain('Borro estos 2');
    await taps(BUTTON.yes);
    const alarms = await alarmsInDb();
    expect(alarms.map((a) => [a.localId, a.active])).toEqual([
      [1, false],
      [2, false],
      [3, true],
    ]);
    expect((await prisma.device.findUniqueOrThrow({ where: { id: deviceId } })).alarmsVersion).toBe(
      3,
    );
  });

  it('9. fuera de alcance, flujo guiado y BAJA/ALTA', async () => {
    expect(await says('puedo tomar el ibuprofeno con la presion')).toEqual([texts.bot.outOfScope]);

    llm.learn('ehh no se', {
      ...(await ai.llm.interpret({ text: 'qwerty', context: { alarmas: [], rol: 'titular' } }))
        .output,
    });
    const menu = await says('ehh no se');
    expect(fake.sent.at(-1)?.kind).toBe('list');
    expect(menu[0]).toBe(texts.bot.didntUnderstand);
    expect(await picks(BUTTON.menuList)).toEqual([expect.stringContaining('09:00 azul')]);

    // "cancelar" sin borrador no da de baja: menu.
    expect((await says('cancelar'))[0]).toBe(texts.bot.menu);
    expect(fake.sent.at(-1)?.kind).toBe('list');

    // Un cuidador vinculado y con consentimiento: se entera de la baja del titular.
    const caregiver = await prisma.channelLink.create({
      data: {
        deviceId,
        channel: 'fake',
        externalId: 'caregiver-chat',
        role: 'caregiver',
        optinAt: clock.now(),
        optinTextVersion: 'test',
      },
    });

    // El titular recibe el deshacer; el cuidador, el aviso por el outbox (misma transaccion).
    expect(await says('BAJA')).toEqual([texts.bot.optedOut, texts.notifications.optout_notice()]);
    expect(
      (await prisma.channelLink.findFirstOrThrow({ where: { deviceId, role: 'primary' } }))
        .notificationsEnabled,
    ).toBe(false);
    const notices = await prisma.notification.findMany({ where: { kind: 'optout_notice' } });
    expect(notices.map((n) => n.linkId)).toEqual([caregiver.id]);
    expect(notices[0]?.templateName).toBe('pastillero_baja_titular');

    // Repetir BAJA no duplica el aviso (dedupe por link del titular).
    expect(await says('STOP')).toEqual([texts.bot.optedOut]);
    expect(await prisma.notification.count({ where: { kind: 'optout_notice' } })).toBe(1);

    expect(await says('ALTA')).toEqual([texts.bot.optedIn]);
    await prisma.channelLink.delete({ where: { id: caregiver.id } });
  });

  it('10. un mensaje repetido no se procesa dos veces y todos quedaron procesados (ADR 0018)', async () => {
    const duplicate = await recordInbound(
      { logger, conversation },
      fake.parseInbound({ chatId, messageId: 'm-1', text: 'hola' })[0]!,
    );
    expect(duplicate.duplicate).toBe(true);
    expect(
      await prisma.inboundMessage.count({ where: { externalChatId: chatId, processedAt: null } }),
    ).toBe(0);
  });

  it('11. un audio que no se puede transcribir pide que escriba', async () => {
    const stt = ai.stt;
    void stt;
    const failing = new FakeSttProvider();
    failing.failNext = true;
    const flaky: ConversationDeps = {
      ...conversation,
      ai: { ...ai, stt: createSttClient(failing, logger) },
    };
    messageSeq += 1;
    const recorded = await recordInbound(
      { logger, conversation: flaky },
      fake.parseInbound({ chatId, messageId: `m-${messageSeq}`, kind: 'audio', text: 'x' })[0]!,
    );
    const job = jobs.sent.find((j) => j.name === 'inbound-process')!;
    jobs.sent.splice(jobs.sent.indexOf(job), 1);
    expect(recorded.duplicate).toBe(false);
    await processInboundMessage(flaky, (job.data as { inboundMessageId: string }).inboundMessageId);
    expect(fake.sent.at(-1)?.text).toBe(texts.bot.audioFailed);
  });

  it('12. tope diario de audio: no transcribe, avisa una vez y sigue con el menu; con lugar, transcribe y cuenta', async () => {
    // Un audio de 5 s (WAV 16 kHz mono) y un STT que cuenta las llamadas.
    const transcribed: number[] = [];
    const counting: SttProvider = {
      name: 'fake',
      model: 'contador',
      transcribe: (wav) => {
        transcribed.push(wav.length);
        return Promise.resolve('la blanca es cada 12 horas');
      },
    };
    const fiveSeconds: AudioNormalizer = {
      toWav16kMono: () => Promise.resolve(Buffer.alloc(44 + 32_000 * 5)),
    };
    const capped: ConversationDeps = {
      ...conversation,
      config: { ...config, ai: { ...config.ai, audioDailyMinutesCap: 1 } },
      ai: { ...ai, stt: createSttClient(counting, logger), audio: fiveSeconds },
    };
    const link = await prisma.channelLink.findFirstOrThrow({
      where: { deviceId, role: 'primary' },
    });
    const usageDay = new Date(`${localDay(clock.now(), config.defaultTz)}T00:00:00.000Z`);
    const speakWith = async (): Promise<string[]> => {
      messageSeq += 1;
      const before = fake.sent.length;
      await recordInbound(
        { logger, conversation: capped },
        fake.parseInbound({ chatId, messageId: `m-${messageSeq}`, kind: 'audio', text: 'x' })[0]!,
      );
      const job = jobs.sent.find((j) => j.name === 'inbound-process')!;
      jobs.sent.splice(jobs.sent.indexOf(job), 1);
      await processInboundMessage(
        capped,
        (job.data as { inboundMessageId: string }).inboundMessageId,
      );
      return fake.sent.slice(before).map((m) => m.text);
    };
    const audioToday = async () =>
      (await prisma.conversationState.findUniqueOrThrow({ where: { linkId: link.id } }))
        .audioSecondsToday;

    // Hoy ya van 58 s de un tope de 60: 5 s mas no entran.
    await prisma.conversationState.update({
      where: { linkId: link.id },
      data: { usageDay, llmCallsToday: 0, audioSecondsToday: 58 },
    });
    const replies = await speakWith();
    expect(replies[0]).toBe(texts.bot.aiCapReached);
    expect(fake.sent.at(-1)?.kind).toBe('list');
    expect(transcribed).toEqual([]);
    expect(await audioToday()).toBe(58);

    // Con lugar, el mismo audio se transcribe y suma sus 5 s.
    await prisma.conversationState.update({
      where: { linkId: link.id },
      data: { audioSecondsToday: 0 },
    });
    expect(await speakWith()).toEqual([texts.bot.askFirstDose({ hours: 12 })]);
    expect(transcribed).toHaveLength(1);
    expect(await audioToday()).toBe(5);
  });
});
