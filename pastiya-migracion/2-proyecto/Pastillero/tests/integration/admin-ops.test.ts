import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { forgetContact } from '../../src/modules/admin/forget.js';
import { resetDevice } from '../../src/modules/admin/reset.js';
import { FakeChannelAdapter } from '../../src/modules/channels/fake/adapter.js';
import type { ChannelRegistry } from '../../src/modules/channels/registry.js';
import { provisionDevice } from '../../src/modules/devices/provisioning.js';
import { PrismaDeviceRepository } from '../../src/modules/devices/repository.js';
import { rotateKek } from '../../src/modules/devices/rotate-kek.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import { runOpsReport, runRetention } from '../../src/modules/watchdog/ops.js';
import { decryptWithKek } from '../../src/shared/crypto.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { PostgresRateLimiter } from '../../src/shared/rate-limit.js';
import { setSentryForTests } from '../../src/shared/sentry.js';
import { DAY_MS, FixedClock } from '../../src/shared/time.js';
import { texts } from '../../src/texts/es-AR.js';
import { createTestPrisma } from './helpers.js';

/**
 * Etapa 5 (spec §11-§13): admin con ADMIN_TOKEN, "no me llego", reenvio, provisioning,
 * metricas; olvido de un contacto con auditoria; retencion; reporte de operacion;
 * rotacion de la KEK; rate limit de dispositivos por Postgres.
 */

const ADMIN_TOKEN = 'token-de-admin-de-prueba-con-32-caracteres!';

describe('admin y operacion (etapa 5)', () => {
  const prisma = createTestPrisma();
  const clock = new FixedClock('2026-09-24T12:00:00.000Z');
  const kek = randomBytes(32);
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL:
      [process.env['TEST_DATABASE_URL'], process.env['DATABASE_URL']].find(
        (u) => u !== undefined && u.trim() !== '',
      ) ?? 'postgresql://x:x@localhost:5432/x',
    DEVICE_SECRET_KEK: kek.toString('base64'),
    ADMIN_TOKEN,
    CHANNEL: 'fake',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
    OPS_ALERT_CHANNEL: 'fake',
    OPS_ALERT_EXTERNAL_ID: 'ops-chat',
    ALERT_FAILED_RATE: '0.2',
    RETENTION_EVENTS_DAYS: '90',
  });
  const logger = pino({ level: 'silent' });
  const jobs = createInMemoryJobQueue();
  const outbox = createOutbox(jobs);
  const fake = new FakeChannelAdapter();
  const registry: ChannelRegistry = { active: 'fake', get: () => fake, has: (c) => c === 'fake' };
  const repo = new PrismaDeviceRepository(prisma);
  const captured: unknown[] = [];

  let app: App;
  let deviceId: string;
  let deviceCode: string;
  let linkId: string;
  const phone = `54911${String(randomBytes(4).readUInt32BE(0)).padStart(8, '0').slice(0, 8)}`;

  beforeAll(async () => {
    await prisma.$connect();
    setSentryForTests({
      init: () => undefined,
      captureException: (error) => {
        captured.push(error);
      },
      flush: () => Promise.resolve(true),
    });
    app = await buildApp({
      config,
      logger,
      probes: [],
      admin: { config, prisma, repo, outbox, clock, logger },
    });
    const provisioned = await provisionDevice({ repo, config, clock });
    deviceId = provisioned.id;
    deviceCode = provisioned.deviceCode;
    const link = await prisma.channelLink.create({
      data: {
        deviceId,
        channel: 'fake',
        externalId: phone,
        role: 'primary',
        optinAt: clock.now(),
        lastInboundAt: clock.now(),
      },
    });
    linkId = link.id;
    await prisma.alarm.create({
      data: {
        deviceId,
        localId: 1,
        localTime: new Date('1970-01-01T08:00:00.000Z'),
        daysOfWeek: 127,
        period: 'day',
        pillLabel: 'la rosa',
        createdBy: 'admin',
      },
    });
    await prisma.notification.createMany({
      data: [
        {
          dedupeKey: `t:${linkId}:sent`,
          kind: 'ringing',
          deviceId,
          linkId,
          channel: 'fake',
          templateName: 'pastillero_sonando',
          payload: {
            text: 'Está sonando el pastillero: la rosa, 08:00.',
            vars: { pill: 'la rosa', time: '08:00' },
          },
          deliveryStatus: 'sent',
          ttlSeconds: 600,
          createdAt: clock.now(),
        },
        {
          dedupeKey: `t:${linkId}:failed`,
          kind: 'missed',
          deviceId,
          linkId,
          channel: 'fake',
          templateName: 'pastillero_no_confirmada',
          payload: { text: 'x', vars: {} },
          deliveryStatus: 'failed',
          lastError: '131026: Message undeliverable',
          errorCode: 131026,
          ttlSeconds: 600,
          createdAt: clock.now(),
        },
      ],
    });
  });

  afterAll(async () => {
    setSentryForTests(null);
    await app.close();
    await prisma.device.deleteMany({ where: { id: deviceId } });
    await prisma.$disconnect();
  });

  const get = (url: string, headers: Record<string, string> = {}) =>
    app.inject({
      method: 'GET',
      url,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, ...headers },
    });

  it('sin token o con token equivocado: 401 y nada de contenido', async () => {
    expect((await app.inject({ method: 'GET', url: '/admin' })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/admin',
          headers: { authorization: 'Bearer nope' },
        })
      ).statusCode,
    ).toBe(401);
    const almost = `${ADMIN_TOKEN.slice(0, -1)}X`;
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/admin',
          headers: { authorization: `Bearer ${almost}` },
        })
      ).statusCode,
    ).toBe(401);
  });

  it('lista y detalle en HTML (numeros enmascarados) y en JSON', async () => {
    const list = await get('/admin');
    expect(list.statusCode).toBe(200);
    expect(list.headers['content-type']).toMatch(/text\/html/);
    expect(list.headers['content-security-policy']).toContain("default-src 'none'");
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.headers['x-frame-options']).toBe('DENY');
    expect(list.body).toContain(deviceCode);
    expect(list.body).not.toContain(phone);
    expect(list.body).toContain(`***${phone.slice(-4)}`);

    const json = await get('/admin?format=json');
    const devices = json.json<{
      devices: Array<{ deviceCode: string; links: Array<{ externalId: string }> }>;
    }>().devices;
    const mine = devices.find((d) => d.deviceCode === deviceCode);
    expect(mine?.links[0]?.externalId).toBe(`***${phone.slice(-4)}`);

    const detail = await get(`/admin/devices/${deviceCode.toLowerCase()}`, {
      accept: 'application/json',
    });
    expect(detail.statusCode).toBe(200);
    const body = detail.json<{
      alarms: Array<{ localTime: string; pillLabel: string }>;
      notifications: Array<{ deliveryStatus: string; errorCode: number | null }>;
    }>();
    expect(body.alarms).toEqual([
      expect.objectContaining({ localTime: '08:00', pillLabel: 'la rosa' }),
    ]);
    expect(body.notifications.map((n) => n.deliveryStatus).sort()).toEqual(['failed', 'sent']);
    expect(body.notifications.find((n) => n.deliveryStatus === 'failed')?.errorCode).toBe(131026);

    const html = await get(`/admin/devices/${deviceCode}`);
    expect(html.body).toContain('131026');
    expect(html.body).toContain(texts.admin.resend);
    expect((await get('/admin/devices/PB-NOPE99')).statusCode).toBe(404);
  });

  it('una vinculacion pendiente (falta el boton) se ve en la lista y en el detalle, enmascarada', async () => {
    const pendingPhone = `${phone.slice(0, -4)}9876`;
    const listed = async () =>
      (await get('/admin?format=json'))
        .json<{
          devices: Array<{ deviceCode: string; pendingPairing: Record<string, unknown> | null }>;
        }>()
        .devices.find((d) => d.deviceCode === deviceCode)?.pendingPairing;
    try {
      // Vencida (pasaron los 10 min sin boton): no cuenta, aunque siga en estado pending.
      await prisma.pairing.create({
        data: {
          deviceId,
          channel: 'fake',
          externalId: pendingPhone,
          role: 'caregiver',
          expiresAt: new Date(clock.now().getTime() - 1_000),
        },
      });
      expect(await listed()).toBeNull();
      await prisma.pairing.deleteMany({ where: { deviceId } });

      const pairing = await prisma.pairing.create({
        data: {
          deviceId,
          channel: 'fake',
          externalId: pendingPhone,
          role: 'caregiver',
          expiresAt: new Date(clock.now().getTime() + 10 * 60_000),
        },
      });
      const pending = await listed();
      expect(pending).toEqual({
        channel: 'fake',
        externalId: '***9876',
        role: 'caregiver',
        expiresAt: pairing.expiresAt.toISOString(),
      });
      expect((await get('/admin?format=json')).body).not.toContain(pendingPhone);
      const detail = await get(`/admin/devices/${deviceCode}`, { accept: 'application/json' });
      expect(detail.json<{ device: { pendingPairing: unknown } }>().device.pendingPairing).toEqual(
        pending,
      );
      expect((await get('/admin')).body).toContain(texts.admin.pairingPending);
      const detailHtml = (await get(`/admin/devices/${deviceCode}`)).body;
      expect(detailHtml).toContain(texts.admin.pairingPending);
      expect(detailHtml).toContain('***9876');
      expect(detailHtml).not.toContain(pendingPhone);
    } finally {
      await prisma.pairing.deleteMany({ where: { deviceId } });
    }
  });

  it('"no me llego": por los ultimos digitos muestra links, notificaciones y mensajes', async () => {
    const page = await get(`/admin/lookup?phone=${phone.slice(-6)}`);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(deviceCode);
    expect(page.body).toContain('131026');
    expect(page.body).not.toContain(phone);
    const json = await get(`/admin/lookup?phone=${phone}&format=json`);
    expect(json.json<{ notifications: unknown[] }>().notifications).toHaveLength(2);
    expect((await get('/admin/lookup?phone=12&format=json')).statusCode).toBe(400);
    expect((await get('/admin/lookup')).statusCode).toBe(200);
  });

  it('reenviar crea una notificacion nueva con el mismo payload y encola el job', async () => {
    const failed = await prisma.notification.findFirstOrThrow({
      where: { linkId, deliveryStatus: 'failed' },
    });
    jobs.clear();
    const response = await app.inject({
      method: 'POST',
      url: `/admin/notifications/${failed.id}/resend`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: '',
    });
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe(`/admin/devices/${deviceCode}?flash=resent`);
    const copies = await prisma.notification.findMany({
      where: { linkId, kind: 'missed' },
      orderBy: { createdAt: 'asc' },
    });
    expect(copies).toHaveLength(2);
    expect(copies[1]?.deliveryStatus).toBe('queued');
    expect(copies[1]?.payload).toEqual(failed.payload);
    expect(copies[1]?.dedupeKey).toMatch(/^resend:/);
    expect(jobs.sent.some((j) => j.name === 'notification-sender')).toBe(true);

    // Mismo instante = misma dedupe_key: un doble click no duplica. Con el reloj corrido, si.
    clock.advanceBy(1_000);
    const json = await app.inject({
      method: 'POST',
      url: `/admin/notifications/${failed.id}/resend`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, accept: 'application/json' },
    });
    expect(json.statusCode).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/admin/notifications/${randomUUID()}/resend`,
          headers: { authorization: `Bearer ${ADMIN_TOKEN}`, accept: 'application/json' },
        })
      ).statusCode,
    ).toBe(404);
  });

  it('provisioning desde el admin devuelve el secreto una sola vez', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/admin/provision',
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      payload: { tz: 'America/Argentina/Cordoba' },
    });
    expect(response.statusCode).toBe(201);
    const body = response.json<{ deviceCode: string; secretHex: string; tz: string }>();
    expect(body.deviceCode).toMatch(/^PB-[A-Z0-9]{6}$/);
    expect(body.secretHex).toMatch(/^[0-9a-f]{64}$/);
    expect(body.tz).toBe('America/Argentina/Cordoba');
    const stored = await prisma.device.findUniqueOrThrow({
      where: { deviceCode: body.deviceCode },
    });
    expect(decryptWithKek(kek, Buffer.from(stored.secretEnc)).toString('hex')).toBe(body.secretHex);
    await prisma.device.delete({ where: { id: stored.id } });

    const form = await app.inject({
      method: 'POST',
      url: '/admin/provision',
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      payload: 'tz=Marte%2FOlympus',
    });
    expect(form.statusCode).toBe(400);
  });

  it('metricas: agregados de base y contadores del proceso', async () => {
    const response = await get('/admin/metrics?format=json');
    expect(response.statusCode).toBe(200);
    const body = response.json<{
      delivery: { byStatus: Record<string, number>; failedRate: number; total: number };
      process: { counters: Record<string, number> };
    }>();
    expect(body.delivery.byStatus['failed']).toBeGreaterThanOrEqual(1);
    expect(body.delivery.failedRate).toBeGreaterThan(0);
    expect(body.process.counters).toBeDefined();
    expect((await get('/admin/metrics')).body).toContain('failed_rate');
  });

  it('el reporte de operacion alerta al contacto de operacion cuando la tasa de failed supera el umbral', async () => {
    // Muestra suficiente: 5 fallidas mas para superar el 20 %.
    await prisma.notification.createMany({
      data: Array.from({ length: 5 }, (_, i) => ({
        dedupeKey: `t:${linkId}:failed:${i}`,
        kind: 'missed' as const,
        deviceId,
        linkId,
        channel: 'fake' as const,
        payload: { text: 'x', vars: {} },
        deliveryStatus: 'failed' as const,
        ttlSeconds: 600,
        createdAt: clock.now(),
      })),
    });
    fake.clear();
    captured.length = 0;
    const problems = await runOpsReport({ prisma, config, clock, logger, registry });
    expect(problems.map((p) => p.kind)).toContain('failed_rate');
    expect(fake.sent.at(-1)?.externalId).toBe('ops-chat');
    expect(fake.sent.at(-1)?.text).toContain('Pastillero, reporte de operación');
    expect(captured).toHaveLength(1);
  });

  it('retencion: purga eventos, ocurrencias y raw viejos, no lo reciente', async () => {
    const old = new Date(clock.now().getTime() - 100 * DAY_MS);
    await prisma.deviceEvent.createMany({
      data: [
        {
          eventId: `ret-old-${deviceId}`,
          deviceId,
          type: 'boot',
          payload: {},
          deviceTs: old,
          receivedAt: old,
          processedAt: old,
        },
        {
          eventId: `ret-new-${deviceId}`,
          deviceId,
          type: 'boot',
          payload: {},
          deviceTs: clock.now(),
          receivedAt: clock.now(),
          processedAt: clock.now(),
        },
      ],
    });
    await prisma.inboundMessage.create({
      data: {
        channel: 'fake',
        externalChatId: phone,
        externalMessageId: `ret-${randomUUID()}`,
        linkId,
        raw: { hola: 1 },
        receivedAt: new Date(clock.now().getTime() - 40 * DAY_MS),
        processedAt: old,
      },
    });
    const purged = await runRetention({ prisma, config, clock, logger, registry });
    expect(purged['device_event']).toBeGreaterThanOrEqual(1);
    expect(purged['inbound_message_raw']).toBeGreaterThanOrEqual(1);
    const remaining = await prisma.deviceEvent.findMany({
      where: { deviceId },
      select: { eventId: true },
    });
    expect(remaining.map((e) => e.eventId)).toEqual([`ret-new-${deviceId}`]);
    const message = await prisma.inboundMessage.findFirstOrThrow({ where: { linkId } });
    expect(message.raw).toBeNull();
  });

  it('olvidar un contacto borra link, notificaciones, mensajes y pairings, y deja auditoria sin el numero', async () => {
    await prisma.pairing.create({
      data: {
        deviceId,
        channel: 'fake',
        externalId: phone,
        role: 'caregiver',
        status: 'expired',
        expiresAt: clock.now(),
      },
    });
    const result = await forgetContact({ prisma, clock, logger }, 'fake', phone);
    expect(result.links).toBe(1);
    expect(result.notifications).toBeGreaterThanOrEqual(7);
    expect(result.pairings).toBe(1);
    expect(result.deviceCodes).toEqual([deviceCode]);
    expect(await prisma.channelLink.count({ where: { externalId: phone } })).toBe(0);
    expect(await prisma.notification.count({ where: { deviceId } })).toBe(0);
    expect(await prisma.inboundMessage.count({ where: { externalChatId: phone } })).toBe(0);
    expect(await prisma.alarm.count({ where: { deviceId } })).toBe(1); // las alarmas quedan
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { deviceId, action: 'channel_link.forgotten' },
    });
    expect(JSON.stringify(audit.before)).not.toContain(phone);
    expect(JSON.stringify(audit.before)).toContain(`***${phone.slice(-4)}`);
    expect(JSON.stringify(audit.before)).toContain('sha256');
  });

  it('reset de un pastillero: desvincula, desactiva alarmas, sube la version y conserva el secreto', async () => {
    const before = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    const other = await prisma.channelLink.create({
      data: {
        deviceId,
        channel: 'fake',
        externalId: `reset-${randomUUID()}`,
        role: 'caregiver',
        optinAt: clock.now(),
      },
    });
    await prisma.pairing.create({
      data: {
        deviceId,
        channel: 'fake',
        externalId: 'reset-pending',
        role: 'primary',
        status: 'pending',
        expiresAt: new Date(clock.now().getTime() + 600_000),
      },
    });
    const alarm = await prisma.alarm.findFirstOrThrow({ where: { deviceId } });
    await prisma.alarmOccurrence.createMany({
      data: [
        {
          alarmId: alarm.id,
          deviceId,
          scheduledFor: new Date(clock.now().getTime() + 3_600_000),
          state: 'scheduled',
        },
        {
          alarmId: alarm.id,
          deviceId,
          scheduledFor: new Date(clock.now().getTime() - 3_600_000),
          state: 'confirmed',
        },
      ],
    });

    const result = await resetDevice({ prisma, clock, logger }, deviceCode);
    expect(result).toMatchObject({
      links: 1,
      pairings: 1,
      alarmsDeactivated: 1,
      occurrencesDeleted: 1,
    });
    expect(result.alarmsVersion).toBe(before.alarmsVersion + 1);

    const after = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    expect(after.deviceCode).toBe(deviceCode);
    expect(Buffer.from(after.secretEnc).equals(Buffer.from(before.secretEnc))).toBe(true);
    expect(after.flags).toEqual({});
    expect(await prisma.channelLink.count({ where: { deviceId } })).toBe(0);
    expect(await prisma.channelLink.findUnique({ where: { id: other.id } })).toBeNull();
    expect(await prisma.pairing.count({ where: { deviceId } })).toBe(0);
    expect(await prisma.alarm.count({ where: { deviceId, active: true } })).toBe(0);
    expect(await prisma.alarm.count({ where: { deviceId } })).toBe(1); // desactivada, no borrada
    expect(await prisma.alarmOccurrence.count({ where: { deviceId } })).toBe(1); // la confirmada queda
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { deviceId, action: 'device.reset' },
    });
    expect(JSON.stringify(audit.before)).not.toContain(other.externalId);
    expect(audit.after).toMatchObject({ alarmsVersion: result.alarmsVersion, links: [] });
    await expect(resetDevice({ prisma, clock, logger }, 'PB-NOPE99')).rejects.toThrow(/No existe/);
  });

  it('rotar la KEK re-cifra los secretos y es idempotente', async () => {
    const before = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    const secret = decryptWithKek(kek, Buffer.from(before.secretEnc));
    const newKek = randomBytes(32);
    const first = await rotateKek(prisma, logger, kek, newKek);
    expect(first.rotated).toBeGreaterThanOrEqual(1);
    const after = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    expect(decryptWithKek(newKek, Buffer.from(after.secretEnc)).equals(secret)).toBe(true);
    expect(() => decryptWithKek(kek, Buffer.from(after.secretEnc))).toThrow();
    const second = await rotateKek(prisma, logger, kek, newKek);
    expect(second.rotated).toBe(0);
    expect(second.alreadyRotated).toBe(first.rotated + first.alreadyRotated);
    // Volver a la KEK original para que el resto del sistema de tests no se entere.
    await rotateKek(prisma, logger, newKek, kek);
  });

  it('el rate limit por Postgres cuenta los nonces reales del pastillero', async () => {
    const limiter = new PostgresRateLimiter(
      {
        countSince: (k, s) => repo.countNoncesSince(k, s),
        oldestSince: (k, s) => repo.oldestNonceSince(k, s),
      },
      clock,
      3,
      60_000,
    );
    for (let i = 0; i < 3; i += 1) {
      await repo.registerNonce(deviceId, `rl-${i}-${randomUUID()}`, clock.now());
      expect((await limiter.hit(deviceCode)).allowed).toBe(true);
    }
    await repo.registerNonce(deviceId, `rl-4-${randomUUID()}`, clock.now());
    const blocked = await limiter.hit(deviceCode);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterS).toBeGreaterThan(0);
    clock.advanceBy(61_000);
    await repo.registerNonce(deviceId, `rl-5-${randomUUID()}`, clock.now());
    expect((await limiter.hit(deviceCode)).allowed).toBe(true);
  });
});
