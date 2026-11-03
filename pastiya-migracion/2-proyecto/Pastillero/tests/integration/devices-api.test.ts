import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import { signRequest } from '../../src/modules/devices/hmac.js';
import { provisionDevice } from '../../src/modules/devices/provisioning.js';
import { SlidingWindowRateLimiter } from '../../src/shared/rate-limit.js';
import { PrismaDeviceRepository } from '../../src/modules/devices/repository.js';
import type { EventsResponse, SyncResponse } from '../../src/modules/devices/schemas.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import type { OccurrenceDeps } from '../../src/modules/occurrences/service.js';
import { createDomainEventBus, type DomainEventBus } from '../../src/shared/events.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { FixedClock } from '../../src/shared/time.js';
import { texts } from '../../src/texts/es-AR.js';
import { createTestPrisma } from './helpers.js';

/**
 * Recorrido completo de la etapa 1 por HTTP contra Postgres real (spec §15):
 * provisioning -> sync firmado -> lote de eventos -> el MISMO lote de nuevo no
 * duplica nada; mas los rechazos de HMAC (401), el replay de nonce y el 429.
 */
describe('API de dispositivos', () => {
  const prisma = createTestPrisma();
  const clock = new FixedClock('2026-09-21T15:00:00.000Z');
  const config: Config = loadConfig({
    NODE_ENV: 'test',
    // Una variable vacia cuenta como ausente (igual que en src/config.ts).
    DATABASE_URL:
      [process.env['TEST_DATABASE_URL'], process.env['DATABASE_URL']].find(
        (url) => url !== undefined && url.trim() !== '',
      ) ?? 'postgresql://sin-base:x@localhost:5432/x',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: 'fake',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
  });
  const logger = pino({ level: 'silent' });
  const repo = new PrismaDeviceRepository(prisma);
  let events: DomainEventBus;
  let app: App;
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
  const deps = () => ({ prisma, repo, config, clock, events, logger, outbox, occurrences });
  let deviceCode: string;
  let secret: Buffer;
  const createdCodes: string[] = [];

  beforeAll(async () => {
    await prisma.$connect();
    events = createDomainEventBus(logger);
    app = await buildApp({
      config,
      logger,
      probes: [],
      devices: { ...deps(), rateLimiter: new SlidingWindowRateLimiter(clock) },
    });
    const provisioned = await provisionDevice({ repo, config, clock });
    deviceCode = provisioned.deviceCode;
    secret = Buffer.from(provisioned.secretHex, 'hex');
    createdCodes.push(deviceCode);
  });

  afterAll(async () => {
    await app.close();
    await prisma.device.deleteMany({ where: { deviceCode: { in: createdCodes } } });
    await prisma.$disconnect();
  });

  interface SignOptions {
    code?: string;
    key?: Buffer;
    timestamp?: number;
    nonce?: string;
    signature?: string;
  }

  function signed(path: string, body: unknown, options: SignOptions = {}) {
    const raw = Buffer.from(JSON.stringify(body), 'utf8');
    const timestamp = options.timestamp ?? Math.floor(clock.now().getTime() / 1000);
    const nonce = options.nonce ?? randomBytes(16).toString('hex');
    const signature =
      options.signature ??
      signRequest(options.key ?? secret, { method: 'POST', path, timestamp, nonce, body: raw });
    return app.inject({
      method: 'POST',
      url: path,
      headers: {
        'content-type': 'application/json',
        'x-device-id': options.code ?? deviceCode,
        'x-timestamp': String(timestamp),
        'x-nonce': nonce,
        'x-signature': signature,
      },
      payload: raw,
    });
  }

  const sync = (body: unknown, options?: SignOptions) =>
    signed('/api/v1/devices/sync', body, options);
  const events_ = (body: unknown, options?: SignOptions) =>
    signed('/api/v1/devices/events', body, options);

  describe('autenticacion HMAC (spec §7)', () => {
    it('sin headers responde 401 sin detalle', async () => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/sync',
        payload: { v: 0, reason: 'timer' },
      });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ error: 'unauthorized', message: texts.errors.unexpected });
      expect(JSON.stringify(response.json())).not.toMatch(/missing|header|firma|signature/i);
    });

    it('firma con otro secreto responde 401', async () => {
      const response = await sync({ v: 0, reason: 'timer' }, { key: randomBytes(32) });
      expect(response.statusCode).toBe(401);
    });

    it('pastillero desconocido responde 401, igual que una firma mala', async () => {
      const response = await sync({ v: 0, reason: 'timer' }, { code: 'PB-ZZZZZZ' });
      expect(response.statusCode).toBe(401);
    });

    it('timestamp fuera de la ventana de 300 s responde 401', async () => {
      const now = Math.floor(clock.now().getTime() / 1000);
      expect((await sync({ v: 0, reason: 'timer' }, { timestamp: now - 301 })).statusCode).toBe(
        401,
      );
      expect((await sync({ v: 0, reason: 'timer' }, { timestamp: now + 301 })).statusCode).toBe(
        401,
      );
      expect((await sync({ v: 0, reason: 'timer' }, { timestamp: now - 300 })).statusCode).toBe(
        200,
      );
    });

    it('un nonce repetido es replay: la segunda vez responde 401', async () => {
      const nonce = randomBytes(16).toString('hex');
      expect((await sync({ v: 0, reason: 'timer' }, { nonce })).statusCode).toBe(200);
      expect((await sync({ v: 0, reason: 'timer' }, { nonce })).statusCode).toBe(401);
    });

    it('el body firmado tiene que ser el que llega: cambiarlo invalida la firma', async () => {
      const raw = Buffer.from(JSON.stringify({ v: 0, reason: 'timer' }));
      const timestamp = Math.floor(clock.now().getTime() / 1000);
      const nonce = randomBytes(16).toString('hex');
      const signature = signRequest(secret, {
        method: 'POST',
        path: '/api/v1/devices/sync',
        timestamp,
        nonce,
        body: raw,
      });

      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/devices/sync',
        headers: {
          'content-type': 'application/json',
          'x-device-id': deviceCode,
          'x-timestamp': String(timestamp),
          'x-nonce': nonce,
          'x-signature': signature,
        },
        payload: JSON.stringify({ v: 1, reason: 'timer' }),
      });

      expect(response.statusCode).toBe(401);
    });
  });

  describe('sync', () => {
    it('responde now, next_sync_s y el set cuando la version difiere; actualiza el estado del pastillero', async () => {
      const response = await sync({
        v: 99,
        batt_mv: 4100,
        boot: 1,
        fw: 'test-1.0',
        reason: 'boot',
      });

      expect(response.statusCode).toBe(200);
      const body = response.json<SyncResponse>();
      expect(body).toEqual({ v: 0, now: 1790002800, next_sync_s: 3600, alarms: [] });

      const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode } });
      expect(device.lastSeenAt?.toISOString()).toBe('2026-09-21T15:00:00.000Z');
      expect(device.batteryMv).toBe(4100);
      expect(device.fwVersion).toBe('test-1.0');
    });

    it('con la misma version no manda el set', async () => {
      const body = (await sync({ v: 0, reason: 'timer' })).json<SyncResponse>();
      expect(body.alarms).toBeUndefined();
    });

    it('body invalido responde 400 (ya autenticado)', async () => {
      const response = await sync({ v: 'doce', reason: 'timer' });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: 'validation_error' });
    });
  });

  describe('events: lote idempotente', () => {
    const batch = {
      events: [
        { id: 'BATCH-1-1', type: 'boot', ts: 1758466000, fw: 'test-1.1' },
        { id: 'BATCH-1-2', type: 'alarm_started', ts: 1758466100, alarm: 1 },
        { id: 'BATCH-1-3', type: 'battery', ts: 1758466200, mv: 3400 },
        { id: 'BATCH-1-4', type: 'telemetria_futura', ts: 1758466300, x: 1 },
        { id: 'BATCH-1-5', type: 'battery', ts: 1758466400 },
      ],
    };

    it('acepta el lote, aplica efectos, guarda los desconocidos y rechaza payload invalido y alarma inexistente', async () => {
      const response = await events_(batch);

      expect(response.statusCode).toBe(200);
      expect(response.json<EventsResponse>()).toEqual({
        ok: true,
        accepted: ['BATCH-1-1', 'BATCH-1-2', 'BATCH-1-3', 'BATCH-1-4', 'BATCH-1-5'],
        duplicates: [],
        rejected: [
          { id: 'BATCH-1-2', reason: 'unknown_alarm' },
          { id: 'BATCH-1-5', reason: 'invalid_payload' },
        ],
        v: 0,
      });

      const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode } });
      expect(device.batteryMv).toBe(3400);
      expect(device.fwVersion).toBe('test-1.1');

      const stored = await prisma.deviceEvent.findMany({
        where: { deviceId: device.id },
        orderBy: { deviceTs: 'asc' },
      });
      expect(stored.map((e) => e.type)).toEqual([
        'boot',
        'alarm_started',
        'battery',
        'telemetria_futura',
        'battery',
      ]);
      expect(stored[3]?.payload).toEqual({ x: 1 });
    });

    it('reenviar el mismo lote devuelve todo en duplicates y no cambia nada (spec §15)', async () => {
      const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode } });
      const eventsBefore = await prisma.deviceEvent.count({ where: { deviceId: device.id } });
      const auditsBefore = await prisma.auditLog.count({ where: { deviceId: device.id } });

      const response = await events_(batch);

      expect(response.json<EventsResponse>()).toEqual({
        ok: true,
        accepted: [],
        duplicates: ['BATCH-1-1', 'BATCH-1-2', 'BATCH-1-3', 'BATCH-1-4', 'BATCH-1-5'],
        rejected: [],
        v: 0,
      });
      expect(await prisma.deviceEvent.count({ where: { deviceId: device.id } })).toBe(eventsBefore);
      expect(await prisma.auditLog.count({ where: { deviceId: device.id } })).toBe(auditsBefore);
    });

    it('un lote mixto separa lo nuevo de lo repetido', async () => {
      const response = await events_({
        events: [
          { id: 'BATCH-1-2', type: 'alarm_started', ts: 1758466100, alarm: 1 },
          { id: 'BATCH-2-1', type: 'button_press', ts: 1758466500 },
        ],
      });
      expect(response.json<EventsResponse>()).toMatchObject({
        accepted: ['BATCH-2-1'],
        duplicates: ['BATCH-1-2'],
      });
    });

    it('publica device.event.received solo para los nuevos', async () => {
      const received: string[] = [];
      const off = events.subscribe('device.event.received', (data) => {
        received.push(data.eventId);
      });
      await events_({
        events: [
          { id: 'BATCH-2-1', type: 'button_press', ts: 1758466500 },
          { id: 'BATCH-3-1', type: 'button_press', ts: 1758466600 },
        ],
      });
      off();
      expect(received).toEqual(['BATCH-3-1']);
    });
  });

  describe('events: local_change (LWW)', () => {
    it('crea alarmas nuevas con id fresco, sube la version, audita y el proximo sync manda el set', async () => {
      const changed: number[] = [];
      const off = events.subscribe('alarms.changed', (data) => {
        changed.push(data.alarmsVersion);
      });

      const response = await events_({
        events: [
          {
            id: 'LC-1',
            type: 'local_change',
            ts: 1758467000,
            base_v: 0,
            alarms: [
              { i: 30001, t: '08:00', d: 127, p: 0, n: 'rosa', a: 1 },
              { i: 30002, t: '20:00', d: 127, p: 1, n: 'rosa', a: 1 },
            ],
          },
        ],
      });
      off();

      expect(response.json<EventsResponse>()).toMatchObject({
        accepted: ['LC-1'],
        rejected: [],
        v: 1,
      });
      expect(changed).toEqual([1]);

      const synced = (await sync({ v: 0, reason: 'change' })).json<SyncResponse>();
      expect(synced.v).toBe(1);
      expect(synced.alarms).toEqual([
        { i: 1, t: '08:00', d: 127, p: 0, n: 'rosa', a: 1 },
        { i: 2, t: '20:00', d: 127, p: 1, n: 'rosa 2', a: 1 },
      ]);

      const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode } });
      expect(device.nextLocalId).toBe(3);
      const audit = await prisma.auditLog.findFirst({
        where: { deviceId: device.id, action: 'alarms.local_change' },
      });
      expect(audit?.actor).toBe('device');
    });

    it('con version base vieja gana igual: mueve una, desactiva otra, y no duplica ids', async () => {
      const response = await events_({
        events: [
          {
            id: 'LC-2',
            type: 'local_change',
            ts: 1758467100,
            base_v: 0,
            alarms: [{ i: 1, t: '08:30', d: 127, p: 0, n: 'rosa', a: 1 }],
          },
        ],
      });
      expect(response.json<EventsResponse>()).toMatchObject({
        accepted: ['LC-2'],
        rejected: [],
        v: 2,
      });

      const synced = (await sync({ v: 1, reason: 'change' })).json<SyncResponse>();
      expect(synced.alarms).toEqual([{ i: 1, t: '08:30', d: 127, p: 0, n: 'rosa', a: 1 }]);

      const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode } });
      const rows = await prisma.alarm.findMany({
        where: { deviceId: device.id },
        orderBy: { localId: 'asc' },
      });
      expect(rows.map((r) => [r.localId, r.active])).toEqual([
        [1, true],
        [2, false],
      ]);
    });

    it('mover una alarma al horario de otra que se desactiva no choca con el indice parcial', async () => {
      // Estado: #1 activa 08:30. Se crea #3 a las 09:00 y se mueve #1 a 09:00 mientras #3 se desactiva: swap.
      await events_({
        events: [
          {
            id: 'LC-3',
            type: 'local_change',
            ts: 1758467200,
            base_v: 2,
            alarms: [
              { i: 1, t: '08:30', d: 127, p: 0, n: 'rosa', a: 1 },
              { i: 30003, t: '09:00', d: 127, p: 0, n: 'azul', a: 1 },
            ],
          },
        ],
      });
      const response = await events_({
        events: [
          {
            id: 'LC-4',
            type: 'local_change',
            ts: 1758467300,
            base_v: 3,
            alarms: [{ i: 1, t: '09:00', d: 127, p: 0, n: 'rosa', a: 1 }],
          },
        ],
      });

      expect(response.json<EventsResponse>()).toMatchObject({
        accepted: ['LC-4'],
        rejected: [],
        v: 4,
      });
      const synced = (await sync({ v: 0, reason: 'change' })).json<SyncResponse>();
      expect(synced.alarms).toEqual([{ i: 1, t: '09:00', d: 127, p: 0, n: 'rosa', a: 1 }]);
    });

    it('un set invalido se guarda como evento pero no se aplica ni sube la version', async () => {
      const response = await events_({
        events: [
          {
            id: 'LC-5',
            type: 'local_change',
            ts: 1758467400,
            base_v: 4,
            alarms: [
              { i: 1, t: '09:00', d: 127, p: 0, n: 'rosa', a: 1 },
              { i: 30004, t: '09:00', d: 1, p: 0, n: 'choca', a: 1 },
            ],
          },
        ],
      });

      expect(response.json<EventsResponse>()).toMatchObject({
        accepted: ['LC-5'],
        rejected: [{ id: 'LC-5', reason: 'alarm_overlap' }],
        v: 4,
      });
      expect(await prisma.deviceEvent.count({ where: { eventId: 'LC-5' } })).toBe(1);
    });
  });

  describe('rate limit (60 / 10 min)', () => {
    it('el request 61 en la ventana responde 429 con Retry-After', async () => {
      const limited = new SlidingWindowRateLimiter(clock, 3);
      const smallApp = await buildApp({
        config,
        logger,
        probes: [],
        devices: { ...deps(), rateLimiter: limited },
      });
      const call = () => {
        const raw = Buffer.from(JSON.stringify({ v: 0, reason: 'timer' }));
        const timestamp = Math.floor(clock.now().getTime() / 1000);
        const nonce = randomBytes(16).toString('hex');
        return smallApp.inject({
          method: 'POST',
          url: '/api/v1/devices/sync',
          headers: {
            'content-type': 'application/json',
            'x-device-id': deviceCode,
            'x-timestamp': String(timestamp),
            'x-nonce': nonce,
            'x-signature': signRequest(secret, {
              method: 'POST',
              path: '/api/v1/devices/sync',
              timestamp,
              nonce,
              body: raw,
            }),
          },
          payload: raw,
        });
      };

      for (let i = 0; i < 3; i += 1) expect((await call()).statusCode).toBe(200);
      const blocked = await call();
      expect(blocked.statusCode).toBe(429);
      expect(blocked.json()).toMatchObject({ error: 'rate_limited' });
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

      await smallApp.close();
    });
  });
});
