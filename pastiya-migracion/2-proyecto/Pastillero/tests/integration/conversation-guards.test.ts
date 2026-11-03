import { randomBytes, randomInt } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  processInboundMessage,
  type ConversationDeps,
} from '../../src/modules/conversation/service.js';
import { resetUnlinkedSpam } from '../../src/modules/conversation/spam.js';
import { BUTTON } from '../../src/modules/conversation/types.js';
import { handleEventsBatch, type EventsDeps } from '../../src/modules/devices/events.js';
import { provisionDevice } from '../../src/modules/devices/provisioning.js';
import { PrismaDeviceRepository } from '../../src/modules/devices/repository.js';
import { handleSync } from '../../src/modules/devices/sync.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import type { OccurrenceDeps } from '../../src/modules/occurrences/service.js';
import { createDomainEventBus } from '../../src/shared/events.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { maskExternalId } from '../../src/shared/mask.js';
import { FixedClock, HOUR_MS } from '../../src/shared/time.js';
import { texts } from '../../src/texts/es-AR.js';
import { alarmData, createTestPrisma } from './helpers.js';

/**
 * ADR 0030 contra Postgres real (canal, LLM y STT fake):
 * - D: el tope de un numero sin vincular (8 por hora, aviso una vez, `reset:spam`).
 * - E: si el comando falla, no sale el "Listo..." del reducer, solo el error.
 * - F: el evento `battery` avisa pilas bajas con el mismo dedupe que el sync.
 */
describe('guardas de la conversacion y pilas (ADR 0030)', () => {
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
  const ai: AiClients = {
    llm: createLlmClient(new FakeLlmProvider(), logger),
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
  };

  const run = randomBytes(3).toString('hex');
  /** Sufijo numerico propio de esta corrida: ningun otro chat de la base termina asi. */
  const digits = String(randomInt(1_000_000, 9_999_999));
  const chats: string[] = [];
  const devices: string[] = [];
  const chat = (name: string, suffix = digits): string => {
    const id = `guard-${run}-${name}-${suffix}`;
    chats.push(id);
    return id;
  };
  let messageSeq = 0;

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.inboundMessage.deleteMany({ where: { externalChatId: { in: chats } } });
    await prisma.device.deleteMany({ where: { id: { in: devices } } });
    await prisma.$disconnect();
  });

  async function person(
    chatId: string,
    raw: Omit<FakeInboundRaw, 'chatId' | 'messageId'>,
  ): Promise<string[]> {
    clock.advanceBy(1000);
    messageSeq += 1;
    const before = fake.sent.length;
    await recordInbound(
      { logger, conversation },
      fake.parseInbound({
        chatId,
        messageId: `g-${messageSeq}`,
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
    return fake.sent.slice(before).map((m) => m.text);
  }
  const says = (chatId: string, text: string) => person(chatId, { text });
  const taps = (chatId: string, payload: string) => person(chatId, { payload, kind: 'button' });
  const picks = (chatId: string, payload: string) => person(chatId, { payload, kind: 'list' });

  async function newDevice(): Promise<{ id: string; deviceCode: string }> {
    const p = await provisionDevice({ repo, config, clock });
    devices.push(p.id);
    return { id: p.id, deviceCode: p.deviceCode };
  }

  async function linkedChat(name: string, role: 'primary' | 'caregiver' = 'primary') {
    const device = await newDevice();
    const chatId = chat(name);
    const link = await prisma.channelLink.create({
      data: {
        deviceId: device.id,
        channel: 'fake',
        externalId: chatId,
        role,
        optinAt: clock.now(),
        optinTextVersion: 'test',
      },
    });
    return { device, chatId, link };
  }

  const counted = (chatId: string) =>
    prisma.inboundMessage.count({ where: { externalChatId: chatId, countsUnlinked: true } });

  describe('D. tope de un numero sin vincular', () => {
    it('8 por hora; el 9 recibe un aviso; despues silencio; al pasar la hora vuelve a contestar', async () => {
      const spammer = chat('spam');
      for (let i = 1; i <= 8; i += 1) {
        const replies = await says(spammer, `hola ${i}`);
        expect(replies).toHaveLength(1);
        expect(replies[0]).not.toBe(texts.bot.tooManyMessages);
      }
      expect(await counted(spammer)).toBe(8);

      expect(await says(spammer, 'hola 9')).toEqual([texts.bot.tooManyMessages]);
      expect(await says(spammer, 'hola 10')).toEqual([]);
      expect(await says(spammer, 'PB-TKW37M')).toEqual([]);
      // Los cortados no cuentan y quedan marcados con el motivo.
      expect(await counted(spammer)).toBe(8);
      const errors = await prisma.inboundMessage.findMany({
        where: { externalChatId: spammer, processError: { not: null } },
        orderBy: { receivedAt: 'asc' },
        select: { processError: true, processedAt: true },
      });
      expect(errors.map((e) => e.processError)).toEqual([
        'rate_limited_notice',
        'rate_limited',
        'rate_limited',
      ]);
      expect(errors.every((e) => e.processedAt !== null)).toBe(true);

      // Cuando los primeros cumplen una hora dejan de contar y vuelve a contestar.
      clock.advanceBy(HOUR_MS - 10_000);
      expect(await says(spammer, 'hola')).toEqual([texts.bot.askCode]);
    });

    it('los mensajes mandados mientras el chat estaba vinculado no cuentan', async () => {
      const { chatId, link } = await linkedChat('was-linked');
      for (let i = 0; i < 10; i += 1) await says(chatId, 'menu');
      expect(await counted(chatId)).toBe(0);
      // Se borra el link sin pasar por "desvincular" (sin auditoria): no hay atajo del ADR 0029.
      await prisma.channelLink.delete({ where: { id: link.id } });
      expect(await says(chatId, 'hola')).toEqual([texts.bot.askCode]);
      expect(await counted(chatId)).toBe(1);
    });

    it('reset:spam vacia el contador de exactamente un chat, sin borrar filas', async () => {
      const spammer = chat('reset');
      for (let i = 1; i <= 9; i += 1) await says(spammer, `hola ${i}`);
      expect(await says(spammer, 'hola 10')).toEqual([]);
      const rows = await prisma.inboundMessage.count({ where: { externalChatId: spammer } });

      const conv = new PrismaConversationRepository(prisma);
      // El sufijo de esta corrida lo comparten "spam" y "reset" (y "was-linked"): ambiguo.
      const ambiguous = await resetUnlinkedSpam(conv, {
        channel: 'fake',
        suffix: digits,
        now: clock.now(),
      });
      expect(ambiguous.kind).toBe('ambiguous');
      if (ambiguous.kind === 'ambiguous') {
        expect(ambiguous.chats.every((c) => c === maskExternalId(spammer))).toBe(true);
        expect(ambiguous.chats.length).toBeGreaterThanOrEqual(2);
      }
      expect(await counted(spammer)).toBe(8);

      // Ningun chat con contador termina en esto.
      expect(
        await resetUnlinkedSpam(conv, {
          channel: 'fake',
          suffix: '000000000000',
          now: clock.now(),
        }),
      ).toEqual({ kind: 'none' });

      // Un chat con un sufijo propio: se vacia solo ese.
      const own = String(randomInt(1_000_000, 9_999_999));
      const alone = chat('alone', own);
      for (let i = 1; i <= 9; i += 1) await says(alone, `hola ${i}`);
      expect(await says(alone, 'hola 10')).toEqual([]);
      const aloneRows = await prisma.inboundMessage.count({ where: { externalChatId: alone } });
      const cleared = await resetUnlinkedSpam(conv, {
        channel: 'fake',
        suffix: own,
        now: clock.now(),
      });
      expect(cleared).toEqual({ kind: 'cleared', chat: maskExternalId(alone), messages: 8 });
      expect(await counted(alone)).toBe(0);
      expect(await prisma.inboundMessage.count({ where: { externalChatId: alone } })).toBe(
        aloneRows,
      );
      // Vuelve a contestar enseguida, y el aviso podria volver a salir en una tanda nueva.
      expect(await says(alone, 'hola')).toEqual([texts.bot.askCode]);
      // El otro chat no se toco.
      expect(await counted(spammer)).toBe(8);
      expect(await prisma.inboundMessage.count({ where: { externalChatId: spammer } })).toBe(rows);
    });
  });

  describe('E. el exito no sale antes que el error', () => {
    async function toDeleteConfirmation(chatId: string): Promise<void> {
      await says(chatId, 'menu');
      await picks(chatId, BUTTON.menuDelete);
      const confirm = await picks(chatId, `${BUTTON.alarm}1`);
      expect(confirm[0]).toContain('Borro este recordatorio');
    }

    it('borrar anda: sale el "Listo, ya lo borré" y nada mas', async () => {
      const { device, chatId } = await linkedChat('delete-ok');
      await prisma.alarm.create({ data: alarmData({ deviceId: device.id, localId: 1 }) });
      await toDeleteConfirmation(chatId);
      expect(await taps(chatId, BUTTON.yes)).toEqual([texts.bot.deleted]);
      const alarm = await prisma.alarm.findFirstOrThrow({ where: { deviceId: device.id } });
      expect(alarm.active).toBe(false);
    });

    it('si el comando falla (la alarma ya no esta), sale solo el error, sin "Listo"', async () => {
      const { device, chatId, link } = await linkedChat('delete-fails');
      await prisma.alarm.create({ data: alarmData({ deviceId: device.id, localId: 1 }) });
      await toDeleteConfirmation(chatId);
      const before = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
      // Mientras tanto la borraron desde otro lado (el cuidador, el pastillero).
      await prisma.alarm.updateMany({ where: { deviceId: device.id }, data: { active: false } });

      const replies = await taps(chatId, BUTTON.yes);
      expect(replies).toEqual([texts.bot.noAlarms]);
      expect(replies.some((r) => r.startsWith('Listo'))).toBe(false);
      // No hubo escritura: la version no subio y la conversacion quedo en idle.
      const after = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
      expect(after.alarmsVersion).toBe(before.alarmsVersion);
      expect((await new PrismaConversationRepository(prisma).loadState(link.id))?.step).toBe(
        'idle',
      );
    });
  });

  describe('F. evento battery', () => {
    let eventSeq = 0;
    const battery = async (deviceCode: string, mv: number) => {
      eventSeq += 1;
      const device = (await repo.findByCode(deviceCode))!;
      return handleEventsBatch(eventsDeps, device, {
        events: [
          {
            id: `${deviceCode}-BATT-${run}-${eventSeq}`,
            type: 'battery',
            ts: Math.floor(clock.now().getTime() / 1000),
            mv,
          },
        ],
      });
    };
    const lowNotifications = (deviceId: string) =>
      prisma.notification.findMany({
        where: { deviceId, kind: 'battery_low' },
        select: { linkId: true, dedupeKey: true, payload: true },
      });

    it('por debajo del umbral avisa a todos los links, una vez por dia, compartido con el sync', async () => {
      const { device, link } = await linkedChat('batt-primary');
      const caregiver = await prisma.channelLink.create({
        data: {
          deviceId: device.id,
          channel: 'fake',
          externalId: chat('batt-caregiver'),
          role: 'caregiver',
          optinAt: clock.now(),
          optinTextVersion: 'test',
        },
      });

      const response = await battery(device.deviceCode, 3700);
      expect(response.rejected).toEqual([]);
      expect((await prisma.device.findUniqueOrThrow({ where: { id: device.id } })).batteryMv).toBe(
        3700,
      );
      let sent = await lowNotifications(device.id);
      expect(sent.map((n) => n.linkId).sort()).toEqual([link.id, caregiver.id].sort());
      expect(
        sent.every(
          (n) => (n.payload as { text: string }).text === texts.notifications.battery_low(),
        ),
      ).toBe(true);

      // Otro evento y un sync con pilas bajas el mismo dia: nada nuevo (mismo dedupe_key).
      await battery(device.deviceCode, 3650);
      const record = (await repo.findByCode(device.deviceCode))!;
      await handleSync({ prisma, config, clock, events, outbox, logger }, record, {
        v: record.alarmsVersion,
        batt_mv: 3600,
        reason: 'timer',
      });
      sent = await lowNotifications(device.id);
      expect(sent).toHaveLength(2);

      // Al dia siguiente (en la zona del pastillero) vuelve a avisar.
      clock.advanceBy(24 * HOUR_MS);
      await battery(device.deviceCode, 3600);
      expect(await lowNotifications(device.id)).toHaveLength(4);
    });

    it('en el umbral o arriba solo guarda la tension', async () => {
      const { device } = await linkedChat('batt-ok');
      await battery(device.deviceCode, 3755);
      await battery(device.deviceCode, 4100);
      expect(await lowNotifications(device.id)).toEqual([]);
      expect((await prisma.device.findUniqueOrThrow({ where: { id: device.id } })).batteryMv).toBe(
        4100,
      );
    });

    it('si el sync ya aviso hoy, el evento no duplica', async () => {
      const { device } = await linkedChat('batt-sync-first');
      const record = (await repo.findByCode(device.deviceCode))!;
      await handleSync({ prisma, config, clock, events, outbox, logger }, record, {
        v: record.alarmsVersion,
        batt_mv: 3500,
        reason: 'timer',
      });
      expect(await lowNotifications(device.id)).toHaveLength(1);
      await battery(device.deviceCode, 3500);
      expect(await lowNotifications(device.id)).toHaveLength(1);
    });
  });
});
