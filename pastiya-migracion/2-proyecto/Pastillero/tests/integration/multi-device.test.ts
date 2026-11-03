import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { passthroughNormalizer } from '../../src/modules/ai/audio.js';
import type { AiClients } from '../../src/modules/ai/index.js';
import { createLlmClient } from '../../src/modules/ai/llm/client.js';
import { FakeLlmProvider } from '../../src/modules/ai/llm/fake.js';
import { createSttClient, FakeSttProvider } from '../../src/modules/ai/stt/client.js';
import {
  FakeChannelAdapter,
  type FakeInboundRaw,
} from '../../src/modules/channels/fake/adapter.js';
import { recordInbound } from '../../src/modules/channels/inbound.js';
import type { ChannelRegistry } from '../../src/modules/channels/registry.js';
import { PrismaConversationRepository } from '../../src/modules/conversation/repository.js';
import {
  confirmPairingOnButton,
  processInboundMessage,
  type ConversationDeps,
} from '../../src/modules/conversation/service.js';
import { BUTTON } from '../../src/modules/conversation/types.js';
import type { EventsDeps } from '../../src/modules/devices/events.js';
import { signRequest } from '../../src/modules/devices/hmac.js';
import { provisionDevice } from '../../src/modules/devices/provisioning.js';
import { PrismaDeviceRepository } from '../../src/modules/devices/repository.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import { sendNotification } from '../../src/modules/notifications/sender.js';
import { PrismaOccurrenceRepository } from '../../src/modules/occurrences/repository.js';
import type { OccurrenceDeps } from '../../src/modules/occurrences/service.js';
import { createDomainEventBus } from '../../src/shared/events.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { maskExternalId } from '../../src/shared/mask.js';
import { SlidingWindowRateLimiter } from '../../src/shared/rate-limit.js';
import { FixedClock } from '../../src/shared/time.js';
import { texts } from '../../src/texts/es-AR.js';
import { alarmData, createTestPrisma } from './helpers.js';

/**
 * ADR 0029 de punta a punta (canal, LLM y STT fake): un chat vincula dos pastilleros
 * (codigo tolerante y deep link), cambia entre ellos, los avisos dicen de cual se
 * trata, y se desvincula de uno y del otro sin tocar las alarmas.
 */
describe('varios pastilleros en un chat (ADR 0029)', () => {
  const prisma = createTestPrisma();
  const clock = new FixedClock('2026-10-28T12:00:00.000Z');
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
  // Algo que pasa "mientras el LLM interpreta" (fuera de la transaccion): una sola vez.
  let duringLlm: (() => Promise<void>) | null = null;
  const fakeLlm = createLlmClient(new FakeLlmProvider(), logger);
  const ai: AiClients = {
    llm: {
      provider: fakeLlm.provider,
      model: fakeLlm.model,
      async interpret(request) {
        const hook = duringLlm;
        duringLlm = null;
        if (hook !== null) await hook();
        return fakeLlm.interpret(request);
      },
    },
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

  interface TestDevice {
    id: string;
    code: string;
    secret: Buffer;
  }
  let app: App;
  let a: TestDevice;
  let b: TestDevice;
  const chatId = `multi-${randomBytes(4).toString('hex')}`;
  const otherChat = `other-${randomBytes(4).toString('hex')}`;
  const roleChats = ['p1', 'p2', 'p3'].map((p) => `${p}-${randomBytes(4).toString('hex')}`);
  const extraDevices: TestDevice[] = [];
  let messageSeq = 0;
  let eventSeq = 0;

  beforeAll(async () => {
    await prisma.$connect();
    app = await buildApp({
      config,
      logger,
      probes: [],
      devices: { ...eventsDeps, rateLimiter: new SlidingWindowRateLimiter(clock, 10_000) },
    });
    const provision = async (): Promise<TestDevice> => {
      const p = await provisionDevice({ repo, config, clock });
      return { id: p.id, code: p.deviceCode, secret: Buffer.from(p.secretHex, 'hex') };
    };
    a = await provision();
    b = await provision();
    extraDevices.push(await provision());
  });

  afterAll(async () => {
    await app.close();
    await prisma.inboundMessage.deleteMany({
      where: { externalChatId: { in: [chatId, otherChat, ...roleChats] } },
    });
    await prisma.pairing.deleteMany({ where: { externalId: { in: roleChats } } });
    await prisma.device.deleteMany({
      where: { id: { in: [a.id, b.id, ...extraDevices.map((d) => d.id)] } },
    });
    await prisma.$disconnect();
  });

  async function person(
    raw: Omit<FakeInboundRaw, 'chatId' | 'messageId'>,
    chat = chatId,
  ): Promise<string[]> {
    // Un segundo entre mensajes: "el seleccionado" es el selected_at mas reciente.
    clock.advanceBy(1000);
    messageSeq += 1;
    const before = fake.sent.length;
    await recordInbound(
      { logger, conversation },
      fake.parseInbound({
        chatId: chat,
        messageId: `m-${messageSeq}`,
        at: clock.now().toISOString(),
        ...raw,
      })[0]!,
    );
    const job = jobs.sent.find((j) => j.name === 'inbound-process')!;
    jobs.sent.splice(jobs.sent.indexOf(job), 1);
    await processInboundMessage(
      conversation,
      (job.data as { inboundMessageId: string }).inboundMessageId,
    );
    await deliverOutbox();
    return fake.sent.slice(before).map((m) => m.text);
  }
  const says = (text: string) => person({ text });
  const taps = (payload: string) => person({ payload, kind: 'button' });
  const picks = (payload: string) => person({ payload, kind: 'list' });

  async function deliverOutbox(): Promise<void> {
    for (const job of jobs.sent.filter((j) => j.name === 'notification-sender')) {
      jobs.sent.splice(jobs.sent.indexOf(job), 1);
      await sendNotification(
        { prisma, registry, clock, logger, events },
        (job.data as { notificationId: string }).notificationId,
      );
    }
  }

  async function pressButton(device: TestDevice): Promise<void> {
    clock.advanceBy(1000);
    eventSeq += 1;
    const path = '/api/v1/devices/events';
    const raw = Buffer.from(
      JSON.stringify({
        events: [
          {
            id: `${device.code}-MULTI-${eventSeq}`,
            type: 'button_press',
            ts: Math.floor(clock.now().getTime() / 1000),
          },
        ],
      }),
    );
    const timestamp = Math.floor(clock.now().getTime() / 1000);
    const nonce = randomBytes(16).toString('hex');
    const response = await app.inject({
      method: 'POST',
      url: path,
      headers: {
        'content-type': 'application/json',
        'x-device-id': device.code,
        'x-timestamp': String(timestamp),
        'x-nonce': nonce,
        'x-signature': signRequest(device.secret, {
          method: 'POST',
          path,
          timestamp,
          nonce,
          body: raw,
        }),
      },
      payload: raw,
    });
    expect(response.statusCode).toBe(200);
    await deliverOutbox();
  }

  const conv = () => new PrismaConversationRepository(prisma);
  const selectedCode = async (): Promise<string | undefined> =>
    (await conv().listChatLinks('fake', chatId))[0]?.deviceCode;
  const bare = (code: string) => code.slice(3).toLowerCase();

  it('1. vincula el primer pastillero con el codigo escrito a la ligera', async () => {
    expect(await says(`pb ${bare(a.code)}`)).toEqual([texts.bot.askButton({ code: a.code })]);
    await pressButton(a);
    expect(fake.sent.at(-1)?.text).toBe(texts.bot.consent); // uno solo: sin prefijo
    expect(await taps(BUTTON.consentAccept)).toEqual([texts.bot.welcome]);
    await prisma.alarm.create({ data: alarmData({ deviceId: a.id, localId: 1 }) });
  });

  it('2. con un solo pastillero, "cambiar pastillero" explica como sumar otro', async () => {
    expect(await says('cambiar pastillero')).toEqual([texts.bot.onlyOneDevice({ code: a.code })]);
  });

  it('3. el deep link de Telegram en un chat vinculado arranca la vinculacion del segundo', async () => {
    expect(await says(`/start ${b.code.replace('-', '')}`)).toEqual([
      texts.bot.askButton({ code: b.code }),
    ]);
    // La conversacion del primero no queda esperando nada.
    const linkA = (await conv().listChatLinks('fake', chatId))[0]!;
    expect((await conv().loadState(linkA.id))?.step).toBe('idle');
    expect(
      await prisma.pairing.count({
        where: { deviceId: b.id, externalId: chatId, status: 'pending' },
      }),
    ).toBe(1);
  });

  it('4. el boton del segundo lo vincula, lo selecciona y pide su consentimiento con el codigo', async () => {
    await pressButton(b);
    expect(fake.sent.at(-1)?.text).toBe(texts.deviceTag({ code: b.code, text: texts.bot.consent }));
    expect(await selectedCode()).toBe(b.code);
    expect(await taps(BUTTON.consentAccept)).toEqual([
      texts.deviceTag({ code: b.code, text: texts.bot.welcome }),
    ]);
    const links = await conv().listChatLinks('fake', chatId);
    expect(links.map((l) => [l.deviceCode, l.optinAt !== null])).toEqual([
      [b.code, true],
      [a.code, true],
    ]);
  });

  it('5. "mis pastilleros" muestra la lista y elegir uno lo selecciona', async () => {
    const replies = await says('mis pastilleros');
    expect(replies).toEqual([texts.bot.chooseDevice]);
    const list = fake.sent.at(-1);
    expect(list?.kind).toBe('list');
    const links = await conv().listChatLinks('fake', chatId);
    const linkA = links.find((l) => l.deviceId === a.id)!;
    expect(await picks(`${BUTTON.selectLink}${linkA.id}`)).toEqual([
      texts.bot.switched({ code: a.code }),
    ]);
    expect(await selectedCode()).toBe(a.code);
    // La lista de recordatorios dice de que pastillero es.
    await says('menu');
    const listed = await picks(BUTTON.menuList);
    expect(listed[0]?.startsWith(`${a.code}: ${texts.bot.listHeader}`)).toBe(true);
  });

  it('6. mandar el codigo de uno que ya tiene lo selecciona sin vincular de nuevo', async () => {
    expect(await says(b.code)).toEqual([texts.bot.alreadyLinked({ code: b.code })]);
    expect(await selectedCode()).toBe(b.code);
    expect(await prisma.channelLink.count({ where: { externalId: chatId } })).toBe(2);
    // Vuelve al primero para lo que sigue.
    expect(await says(a.code)).toEqual([texts.bot.alreadyLinked({ code: a.code })]);
  });

  it('6b. si se selecciona otro pastillero mientras se interpreta, el borrador queda en el que estaba', async () => {
    const links = await conv().listChatLinks('fake', chatId);
    const linkA = links.find((l) => l.deviceId === a.id)!;
    const linkB = links.find((l) => l.deviceId === b.id)!;
    expect(links[0]?.id).toBe(linkA.id);
    // Un "select:B" (u otro pastillero vinculado) entra entre la carga y la transaccion.
    duringLlm = async () => {
      await conv().selectLink(linkB.id, new Date(clock.now().getTime() + 1));
    };
    const replies = await says('la rosa');
    expect(duringLlm).toBeNull(); // el LLM se llamo
    expect(replies.length).toBeGreaterThan(0);
    for (const reply of replies) expect(reply.startsWith(`${a.code}: `)).toBe(true);
    const stateA = await conv().loadState(linkA.id);
    expect(stateA?.step).toBe('collecting');
    expect(stateA?.draft).toMatchObject({ pill: 'rosa' });
    expect((await conv().loadState(linkB.id))?.draft ?? null).toBeNull();
    expect(await selectedCode()).toBe(b.code);
    // Vuelve al primero, sin borrador, para lo que sigue.
    expect(await says(a.code)).toEqual([texts.bot.alreadyLinked({ code: a.code })]);
    await says('cancelar');
    expect((await conv().loadState(linkA.id))?.draft ?? null).toBeNull();
  });

  it('7. los avisos del pastillero dicen cual es si el chat tiene varios', async () => {
    const other = await prisma.channelLink.create({
      data: {
        deviceId: a.id,
        channel: 'fake',
        externalId: otherChat,
        role: 'caregiver',
        optinAt: clock.now(),
        optinTextVersion: 'test',
      },
    });
    await prisma.$transaction(async (tx) => {
      await outbox.enqueue(tx, {
        vars: { intent: 'device_back' },
        deviceId: a.id,
        tz: 'America/Argentina/Buenos_Aires',
        links: await new PrismaOccurrenceRepository(tx).listLinks(a.id),
        downSince: clock.now(),
        now: clock.now(),
        ringingTtlS: 600,
      });
    });
    const sent = await prisma.notification.findMany({
      where: { deviceId: a.id, kind: 'device_back' },
      include: { link: { select: { externalId: true } } },
    });
    const byChat = new Map(
      sent.map((n) => [n.link.externalId, (n.payload as { text: string }).text]),
    );
    // El chat con dos pastilleros lleva el codigo; el del cuidador (uno solo), no.
    expect(byChat.get(chatId)).toBe(
      texts.deviceTag({ code: a.code, text: texts.notifications.device_back() }),
    );
    expect(byChat.get(otherChat)).toBe(texts.notifications.device_back());
    expect(other.id).toBeDefined();
    // Y asi le llega a cada chat por el canal.
    const before = fake.sent.length;
    await deliverOutbox();
    expect(
      fake.sent
        .slice(before)
        .map((m) => [m.externalId, m.text])
        .sort(),
    ).toEqual(
      [
        [chatId, texts.deviceTag({ code: a.code, text: texts.notifications.device_back() })],
        [otherChat, texts.notifications.device_back()],
      ].sort(),
    );
  });

  it('8. desvincular pide confirmacion; con No no cambia nada', async () => {
    expect(await says('desvincular')).toEqual([texts.bot.unlinkConfirm({ code: a.code })]);
    expect(await taps(BUTTON.unlinkNo)).toEqual([texts.bot.unlinkKept({ code: a.code })]);
    expect(await prisma.channelLink.count({ where: { externalId: chatId } })).toBe(2);
  });

  it('9. con Si borra solo este link, avisa a la otra persona, deja las alarmas y selecciona el otro', async () => {
    await says('desvincularme');
    const linkA = (await conv().listChatLinks('fake', chatId)).find((l) => l.deviceId === a.id)!;
    const before = fake.sent.length;
    expect(await taps(`${BUTTON.unlinkYes}${linkA.id}`)).toEqual([
      texts.bot.unlinked({ code: a.code }),
      texts.bot.switched({ code: b.code }),
      texts.bot.unlinkNotice({ code: a.code }),
    ]);
    expect(fake.sent.slice(before).at(-1)?.externalId).toBe(otherChat);

    expect(await prisma.channelLink.findUnique({ where: { id: linkA.id } })).toBeNull();
    expect(await prisma.conversationState.findUnique({ where: { linkId: linkA.id } })).toBeNull();
    expect(await prisma.channelLink.count({ where: { deviceId: a.id } })).toBe(1); // el cuidador
    expect(
      (await prisma.alarm.findMany({ where: { deviceId: a.id } })).map((x) => x.active),
    ).toEqual([true]);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { deviceId: a.id, action: 'channel_link.unlinked' },
    });
    expect(audit.before).toMatchObject({ linkId: linkA.id, external_id: maskExternalId(chatId) });
    expect(JSON.stringify(audit.before)).not.toContain(chatId);
    expect(await selectedCode()).toBe(b.code);
    // Repetir el "Si" viejo no rompe nada.
    expect(await taps(`${BUTTON.unlinkYes}${linkA.id}`)).toEqual([texts.bot.deviceGone]);
  });

  it('10. desvincular el ultimo deja el chat sin vincular: vuelve a pedir el codigo', async () => {
    const linkB = (await conv().listChatLinks('fake', chatId))[0]!;
    await says('desvincular');
    expect(await taps(`${BUTTON.unlinkYes}${linkB.id}`)).toEqual([
      texts.bot.unlinked({ code: b.code }),
    ]);
    expect(await prisma.channelLink.count({ where: { externalId: chatId } })).toBe(0);
    // El tope por hora sin vincular no cuenta lo que mando mientras estaba vinculado (ADR 0029
    // y 0030): este chat mando muchos mensajes en la ultima hora.
    expect(await says('hola')).toEqual([texts.bot.askCode]);
    // Y se puede volver a vincular con el codigo sin PB (si tiene letras y numeros).
    const body = b.code.slice(3);
    expect(await says(body.toLowerCase())).toEqual(
      /[2-9]/.test(body) && /[A-Z]/.test(body)
        ? [texts.bot.askButton({ code: b.code })]
        : [texts.bot.codeInvalid],
    );
  });

  it('11. rol ocupado y vinculacion en curso no se explican como "pastillero lleno"', async () => {
    const c = extraDevices[0]!;
    const [p1, p2, p3] = roleChats as [string, string, string];
    const sayIn = (chat: string, text: string) => person({ text }, chat);
    const tapIn = (chat: string, payload: string) => person({ payload, kind: 'button' }, chat);
    // El titular se vincula.
    expect(await sayIn(p1, c.code)).toEqual([texts.bot.askButton({ code: c.code })]);
    await pressButton(c);
    expect(await tapIn(p1, BUTTON.consentAccept)).toEqual([texts.bot.welcome]);
    // Otra persona elige "Tomo las pastillas": el titular ya esta, queda el lugar de cuidador.
    expect(await sayIn(p2, c.code)).toEqual([texts.bot.askRole]);
    expect(await tapIn(p2, `${BUTTON.rolePrimary}:${c.code}`)).toEqual([texts.bot.roleTaken]);
    // Una tercera arranca la vinculacion como cuidador...
    expect(await sayIn(p3, c.code)).toEqual([texts.bot.askRole]);
    expect(await tapIn(p3, `${BUTTON.roleCaregiver}:${c.code}`)).toEqual([
      texts.bot.askButton({ code: c.code }),
    ]);
    // ...y mientras tanto la segunda no ve "dos personas vinculadas" sino que alguien esta vinculando.
    expect(await sayIn(p2, c.code)).toEqual([texts.bot.askRole]);
    expect(await tapIn(p2, `${BUTTON.roleCaregiver}:${c.code}`)).toEqual([texts.bot.pairingBusy]);
    expect(await prisma.channelLink.count({ where: { deviceId: c.id } })).toBe(1);
  });
});
