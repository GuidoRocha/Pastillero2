import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import type { EventsDeps } from '../../src/modules/devices/events.js';
import { signRequest } from '../../src/modules/devices/hmac.js';
import { provisionDevice } from '../../src/modules/devices/provisioning.js';
import { SlidingWindowRateLimiter } from '../../src/shared/rate-limit.js';
import { PrismaDeviceRepository } from '../../src/modules/devices/repository.js';
import type { EventsResponse, SyncResponse } from '../../src/modules/devices/schemas.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import type { OccurrenceDeps } from '../../src/modules/occurrences/service.js';
import { createDomainEventBus } from '../../src/shared/events.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { FixedClock } from '../../src/shared/time.js';
import { createTestPrisma } from './helpers.js';

/**
 * ADR 0020: el pastillero crea una alarma sin Wi-Fi y suena antes de sincronizar.
 * El lote encolado trae el `local_change` con el id provisorio y despues el
 * `alarm_started` con ese mismo id: la toma no se puede perder.
 */
describe('alias del id provisorio (ADR 0020)', () => {
  const prisma = createTestPrisma();
  const clock = new FixedClock('2026-09-21T11:30:00.000Z'); // lunes 08:30 en Buenos Aires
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
  const jobs = createInMemoryJobQueue();
  const outbox = createOutbox(jobs);
  const occurrences: OccurrenceDeps = {
    jobs,
    outbox,
    clock,
    logger,
    timings: { missedFallbackS: 300, unreachableAfterS: 600 },
    ringingTtlS: 600,
  };
  const repo = new PrismaDeviceRepository(prisma);
  const deps: EventsDeps = {
    prisma,
    repo,
    config,
    clock,
    events: createDomainEventBus(logger),
    logger,
    outbox,
    occurrences,
  };

  let app: App;
  let deviceCode: string;
  let deviceId: string;
  let secret: Buffer;

  beforeAll(async () => {
    await prisma.$connect();
    app = await buildApp({
      config,
      logger,
      probes: [],
      devices: { ...deps, rateLimiter: new SlidingWindowRateLimiter(clock) },
    });
    const provisioned = await provisionDevice({ repo, config, clock });
    deviceCode = provisioned.deviceCode;
    deviceId = provisioned.id;
    secret = Buffer.from(provisioned.secretHex, 'hex');
  });

  afterAll(async () => {
    await app.close();
    await prisma.device.deleteMany({ where: { id: deviceId } });
    await prisma.$disconnect();
  });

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
  const ts = () => Math.floor(clock.now().getTime() / 1000);

  it('el lote exacto [local_change i=30001, alarm_started alarm=30001] crea la alarma y deja la toma ringing', async () => {
    clock.set('2026-09-21T12:00:30.000Z'); // 09:00:30 local: la alarma de las 09:00 acaba de sonar
    const batch = {
      events: [
        {
          id: 'OFFLINE-1',
          type: 'local_change',
          ts: ts() - 600,
          base_v: 0,
          alarms: [{ i: 30001, t: '09:00', d: 127, p: 0, n: 'la rosa', a: 1 }],
        },
        { id: 'OFFLINE-2', type: 'alarm_started', ts: ts(), alarm: 30001 },
      ],
    };

    const response = (await post('/api/v1/devices/events', batch)).json<EventsResponse>();
    expect(response).toMatchObject({
      accepted: ['OFFLINE-1', 'OFFLINE-2'],
      duplicates: [],
      rejected: [],
      v: 1,
    });

    const alarm = await prisma.alarm.findFirstOrThrow({ where: { deviceId } });
    expect(alarm).toMatchObject({ localId: 1, provisionalId: 30001, active: true });

    const occurrence = await prisma.alarmOccurrence.findFirstOrThrow({
      where: { alarmId: alarm.id, state: 'ringing' },
    });
    expect(occurrence.scheduledFor.toISOString()).toBe('2026-09-21T12:00:00.000Z');

    // Reenviar el lote: nada se duplica.
    const again = (await post('/api/v1/devices/events', batch)).json<EventsResponse>();
    expect(again).toMatchObject({ accepted: [], duplicates: ['OFFLINE-1', 'OFFLINE-2'] });
  });

  it('una edicion posterior con el provisorio (aun sin sync) modifica la misma alarma, y el sync manda solo el id real', async () => {
    const response = (
      await post('/api/v1/devices/events', {
        events: [
          {
            id: 'OFFLINE-3',
            type: 'local_change',
            ts: ts(),
            base_v: 0,
            alarms: [{ i: 30001, t: '09:30', d: 127, p: 0, n: 'la rosa', a: 1 }],
          },
        ],
      })
    ).json<EventsResponse>();
    expect(response).toMatchObject({ accepted: ['OFFLINE-3'], rejected: [], v: 2 });

    const alarms = await prisma.alarm.findMany({ where: { deviceId } });
    expect(alarms).toHaveLength(1);
    expect(alarms[0]).toMatchObject({ localId: 1, provisionalId: 30001 });

    const synced = (
      await post('/api/v1/devices/sync', { v: 0, reason: 'change' })
    ).json<SyncResponse>();
    expect(synced.alarms).toEqual([{ i: 1, t: '09:30', d: 127, p: 0, n: 'la rosa', a: 1 }]);
  });

  it('con la alarma desactivada, el provisorio queda libre para otra', async () => {
    await post('/api/v1/devices/events', {
      events: [{ id: 'OFFLINE-4', type: 'local_change', ts: ts(), base_v: 2, alarms: [] }],
    });
    const response = (
      await post('/api/v1/devices/events', {
        events: [
          {
            id: 'OFFLINE-5',
            type: 'local_change',
            ts: ts(),
            base_v: 3,
            alarms: [{ i: 30001, t: '20:00', d: 127, p: 1, n: 'azul', a: 1 }],
          },
        ],
      })
    ).json<EventsResponse>();
    expect(response).toMatchObject({ rejected: [] });

    const alarms = await prisma.alarm.findMany({
      where: { deviceId },
      orderBy: { localId: 'asc' },
    });
    expect(alarms.map((a) => [a.localId, a.provisionalId, a.active])).toEqual([
      [1, 30001, false],
      [2, 30001, true],
    ]);
  });

  it('si el set trae el id real, el mismo provisorio es una alarma nueva y no pisa la vieja (ADR 0027)', async () => {
    const { alarmsVersion } = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    const response = (
      await post('/api/v1/devices/events', {
        events: [
          {
            id: 'OFFLINE-6',
            type: 'local_change',
            ts: ts(),
            base_v: alarmsVersion,
            alarms: [
              { i: 2, t: '20:00', d: 127, p: 1, n: 'azul', a: 1 },
              { i: 30001, t: '07:00', d: 127, p: 0, n: 'verde', a: 1 },
            ],
          },
        ],
      })
    ).json<EventsResponse>();
    expect(response).toMatchObject({ rejected: [] });

    const alarms = await prisma.alarm.findMany({
      where: { deviceId, active: true },
      orderBy: { localId: 'asc' },
    });
    expect(alarms.map((a) => [a.localId, a.provisionalId, a.pillLabel])).toEqual([
      [2, null, 'azul'],
      [3, 30001, 'verde'],
    ]);
  });

  it('un sync con la version al dia libera los alias: el pastillero ya usa los ids reales (ADR 0027)', async () => {
    const { alarmsVersion } = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    const synced = (
      await post('/api/v1/devices/sync', { v: alarmsVersion, reason: 'timer' })
    ).json<SyncResponse>();
    expect(synced.alarms).toBeUndefined();
    expect(await prisma.alarm.count({ where: { deviceId, provisionalId: { not: null } } })).toBe(0);
  });
});
