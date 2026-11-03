import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import { FakeChannelAdapter } from '../../src/modules/channels/fake/adapter.js';
import type { ChannelRegistry } from '../../src/modules/channels/registry.js';
import type { EventsDeps } from '../../src/modules/devices/events.js';
import { signRequest } from '../../src/modules/devices/hmac.js';
import { provisionDevice } from '../../src/modules/devices/provisioning.js';
import { SlidingWindowRateLimiter } from '../../src/shared/rate-limit.js';
import { PrismaDeviceRepository } from '../../src/modules/devices/repository.js';
import type { EventsResponse } from '../../src/modules/devices/schemas.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import { sendNotification } from '../../src/modules/notifications/sender.js';
import {
  planAll,
  runMissedFallback,
  runOccurrenceWatchdog,
  type OccurrenceDeps,
} from '../../src/modules/occurrences/service.js';
import { runHeartbeat } from '../../src/modules/watchdog/heartbeat.js';
import { createDomainEventBus } from '../../src/shared/events.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { FixedClock, minutesToMs } from '../../src/shared/time.js';
import { createTestPrisma } from './helpers.js';

/**
 * Criterio de aceptacion de la etapa 2 (spec §15) de punta a punta, por HTTP
 * firmado como lo hace el simulador, con el canal `fake` y la cola en memoria
 * (los jobs se disparan a mano en el orden en que pg-boss los correria). El reloj
 * es fijo y se avanza a mano.
 *
 * Recorrido: ringing -> missed (fallback del servidor) -> confirmed_late;
 * device_unreachable; device_down y device_back; battery_low; y el reenvio de
 * todos los lotes sin que se duplique una sola notificacion.
 */
describe('etapa 2 de punta a punta (fake)', () => {
  const prisma = createTestPrisma();
  const clock = new FixedClock('2026-09-21T11:30:00.000Z'); // lunes 08:30 en Buenos Aires
  const config: Config = loadConfig({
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

  let app: App;
  let deviceCode: string;
  let deviceId: string;
  let secret: Buffer;
  let primaryLinkId: string;
  let caregiverLinkId: string;
  const failed: string[] = [];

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

    const primary = await prisma.channelLink.create({
      data: {
        deviceId,
        channel: 'fake',
        externalId: `titular-${randomUUID()}`,
        role: 'primary',
        optinAt: clock.now(),
      },
    });
    const caregiver = await prisma.channelLink.create({
      data: {
        deviceId,
        channel: 'fake',
        externalId: `cuidador-${randomUUID()}`,
        role: 'caregiver',
        optinAt: clock.now(),
      },
    });
    primaryLinkId = primary.id;
    caregiverLinkId = caregiver.id;
    events.subscribe('notification.failed', (data) => {
      failed.push(data.notificationId);
    });
  });

  afterAll(async () => {
    await app.close();
    await prisma.device.deleteMany({ where: { id: deviceId } });
    await prisma.$disconnect();
  });

  // --- helpers ------------------------------------------------------------------

  function post(path: string, body: unknown) {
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
  const sendEvents = async (batch: unknown[]) =>
    (await post('/api/v1/devices/events', { events: batch })).json<EventsResponse>();
  const sync = (v: number, battMv = 4100) =>
    post('/api/v1/devices/sync', { v, batt_mv: battMv, reason: 'timer' });
  const ts = () => Math.floor(clock.now().getTime() / 1000);

  /** Manda todo lo que haya en el outbox por el canal fake, como haria el worker. */
  async function deliverAll(): Promise<number> {
    let count = 0;
    while (jobs.sent.some((j) => j.name === 'notification-sender')) {
      const pending = jobs.sent.filter((j) => j.name === 'notification-sender');
      for (const job of pending) {
        jobs.sent.splice(jobs.sent.indexOf(job), 1);
        await sendNotification(
          { prisma, registry, clock, logger, events },
          (job.data as { notificationId: string }).notificationId,
        );
        count += 1;
      }
    }
    return count;
  }
  const kindsSent = () => fake.sent.map((m) => m.templateName);
  const notificationRows = () =>
    prisma.notification.findMany({ where: { deviceId }, orderBy: { createdAt: 'asc' } });
  const today = () =>
    prisma.alarmOccurrence.findFirstOrThrow({
      where: { deviceId, scheduledFor: new Date('2026-09-21T12:00:00.000Z') },
    });

  const batches: unknown[][] = [];
  async function device(batch: unknown[]): Promise<EventsResponse> {
    batches.push(batch);
    return sendEvents(batch);
  }

  // --- el recorrido ---------------------------------------------------------------

  it('1. el pastillero crea una alarma; el planner crea la ocurrencia y agenda su watchdog', async () => {
    const response = await device([
      {
        id: 'E2E-LC-1',
        type: 'local_change',
        ts: ts(),
        base_v: 0,
        alarms: [{ i: 30001, t: '09:00', d: 127, p: 0, n: 'la rosa', a: 1 }],
      },
    ]);
    expect(response).toMatchObject({ accepted: ['E2E-LC-1'], rejected: [], v: 1 });

    // local_change avisa a todos los links, en la misma transaccion.
    expect(await deliverAll()).toBe(2);
    expect(kindsSent()).toEqual(['pastillero_cambio_local', 'pastillero_cambio_local']);
    expect(fake.sent[0]?.text).toContain('09:00 la rosa');

    // 25 h desde las 08:30 de hoy: la de hoy a las 09:00 y la de mañana.
    const planned = await prisma.alarmOccurrence.findMany({
      where: { deviceId },
      orderBy: { scheduledFor: 'asc' },
    });
    expect(planned.map((o) => [o.state, o.scheduledFor.toISOString()])).toEqual([
      ['scheduled', '2026-09-21T12:00:00.000Z'],
      ['scheduled', '2026-09-22T12:00:00.000Z'],
    ]);
    expect(jobs.sent.filter((j) => j.name === 'occurrence-watchdog')).toHaveLength(2);
  });

  it('2. alarm_started -> ringing: aviso al titular y fallback agendado', async () => {
    clock.set('2026-09-21T12:00:30.000Z');
    fake.clear();
    const response = await device([{ id: 'E2E-AS-1', type: 'alarm_started', ts: ts(), alarm: 1 }]);
    expect(response.rejected).toEqual([]);

    expect(await deliverAll()).toBe(1);
    expect(fake.sent[0]).toMatchObject({
      linkId: primaryLinkId,
      templateName: 'pastillero_sonando',
    });
    expect(fake.sent[0]?.text).toContain('la rosa');
    expect(fake.sent[0]?.ttlSeconds).toBe(600);
    expect((await today()).state).toBe('ringing');
    expect(jobs.sent.filter((j) => j.name === 'missed-fallback')).toHaveLength(1);
  });

  it('3. sin missed del pastillero, el fallback del servidor a +5 min marca missed y avisa al cuidador', async () => {
    clock.advanceBy(minutesToMs(5));
    fake.clear();
    const job = jobs.sent.find((j) => j.name === 'missed-fallback');
    expect(job?.inTx).toBe(true);
    expect(job?.options.startAfterS).toBe(300);
    expect(
      await runMissedFallback(
        prisma,
        occurrences,
        (job?.data as { occurrenceId: string }).occurrenceId,
      ),
    ).toBe(true);

    expect(await today()).toMatchObject({ state: 'missed', missedSource: 'server' });
    expect(await deliverAll()).toBe(1);
    expect(fake.sent[0]).toMatchObject({
      linkId: caregiverLinkId,
      templateName: 'pastillero_no_confirmada',
    });
  });

  it('4. el missed tardio del pastillero (cola sin Wi-Fi) no cambia nada ni duplica el aviso', async () => {
    fake.clear();
    const response = await device([{ id: 'E2E-MI-1', type: 'missed', ts: ts() - 120, alarm: 1 }]);
    expect(response).toMatchObject({ accepted: ['E2E-MI-1'], rejected: [] });
    expect(await deliverAll()).toBe(0);
    expect((await today()).state).toBe('missed');
  });

  it('5. confirmed despues de missed -> confirmed_late, avisa a quien recibio el missed', async () => {
    clock.advanceBy(minutesToMs(3));
    fake.clear();
    await device([{ id: 'E2E-CF-1', type: 'confirmed', ts: ts(), alarm: 1 }]);

    expect((await today()).state).toBe('confirmed_late');
    expect(await deliverAll()).toBe(1);
    expect(fake.sent[0]).toMatchObject({
      linkId: caregiverLinkId,
      templateName: 'pastillero_confirmada_tarde',
    });
  });

  it('6. una toma sin alarm_started a +10 min queda unknown y avisa device_unreachable a todos', async () => {
    // La de hoy (martes) ya la creo el planner en el paso 1: planAll no la duplica,
    // solo agrega la del miercoles, que ahora entra en las 25 h.
    clock.set('2026-09-22T11:30:00.000Z');
    expect((await planAll(prisma, occurrences)).created).toBe(1);
    const tomorrow = await prisma.alarmOccurrence.findFirstOrThrow({
      where: { deviceId, state: 'scheduled' },
    });
    expect(tomorrow.scheduledFor.toISOString()).toBe('2026-09-22T12:00:00.000Z');

    clock.set('2026-09-22T12:10:00.000Z');
    fake.clear();
    expect(await runOccurrenceWatchdog(prisma, occurrences, tomorrow.id)).toBe(true);
    expect(
      (await prisma.alarmOccurrence.findUniqueOrThrow({ where: { id: tomorrow.id } })).state,
    ).toBe('unknown');
    expect(await deliverAll()).toBe(2);
    expect(kindsSent()).toEqual(['pastillero_sin_noticias', 'pastillero_sin_noticias']);

    // Un segundo watchdog en la misma ventana de 6 h no repite el aviso.
    expect(await runOccurrenceWatchdog(prisma, occurrences, tomorrow.id)).toBe(false);
    expect(await deliverAll()).toBe(0);
  });

  it('7. la confirmacion tardia de una unknown la cierra como confirmed', async () => {
    fake.clear();
    await device([{ id: 'E2E-CF-2', type: 'confirmed', ts: ts(), alarm: 1 }]);
    const unknown = await prisma.alarmOccurrence.findFirstOrThrow({
      where: { deviceId, scheduledFor: new Date('2026-09-22T12:00:00.000Z') },
    });
    expect(unknown.state).toBe('confirmed');
    expect(await deliverAll()).toBe(1);
    expect(fake.sent[0]).toMatchObject({
      linkId: caregiverLinkId,
      templateName: 'pastillero_confirmada',
    });
  });

  it('8. heartbeat: 3 intervalos sin sync -> device_down una vez; al volver, device_back; pilas bajas 1 por dia', async () => {
    await sync(1);
    clock.advanceBy(minutesToMs(3 * 60 + 1));
    fake.clear();

    expect(await runHeartbeat({ prisma, outbox, clock, config, logger })).toBe(2);
    expect(await runHeartbeat({ prisma, outbox, clock, config, logger })).toBe(0); // hasta mañana, nada
    expect(await deliverAll()).toBe(2);
    expect(kindsSent()).toEqual(['pastillero_sin_conexion', 'pastillero_sin_conexion']);
    expect(fake.sent[0]?.text).toContain('horas');

    fake.clear();
    await sync(1, 3300); // vuelve, y con pilas bajas
    expect(await deliverAll()).toBe(4);
    expect(kindsSent().sort()).toEqual([
      'pastillero_pilas',
      'pastillero_pilas',
      'pastillero_volvio',
      'pastillero_volvio',
    ]);
    expect(fake.sent.find((m) => m.templateName === 'pastillero_volvio')?.text).toContain('volvió');

    fake.clear();
    await sync(1, 3300); // mismo dia: battery_low no se repite
    expect(await deliverAll()).toBe(0);
  });

  it('9. reenviar todos los lotes no duplica ni eventos ni notificaciones', async () => {
    const notificationsBefore = await notificationRows();
    const eventsBefore = await prisma.deviceEvent.count({ where: { deviceId } });
    fake.clear();

    for (const batch of batches) {
      const response = await sendEvents(batch);
      expect(response.accepted).toEqual([]);
      expect(response.duplicates).toHaveLength(batch.length);
    }

    expect(await deliverAll()).toBe(0);
    expect(await prisma.deviceEvent.count({ where: { deviceId } })).toBe(eventsBefore);
    expect((await notificationRows()).map((n) => n.dedupeKey)).toEqual(
      notificationsBefore.map((n) => n.dedupeKey),
    );
    expect(failed).toEqual([]);
  });

  it('10. todos los eventos quedaron procesados en la misma transaccion que sus efectos (ADR 0018)', async () => {
    const unprocessed = await prisma.deviceEvent.count({ where: { deviceId, processedAt: null } });
    expect(unprocessed).toBe(0);
    const all = await notificationRows();
    expect(all.every((n) => n.deliveryStatus === 'sent')).toBe(true);
    expect(all.map((n) => n.kind).sort()).toEqual([
      'battery_low',
      'battery_low',
      'confirmed',
      'device_back',
      'device_back',
      'device_down',
      'device_down',
      'device_unreachable',
      'device_unreachable',
      'late_confirmed',
      'local_change',
      'local_change',
      'missed',
      'ringing',
    ]);
  });
});
