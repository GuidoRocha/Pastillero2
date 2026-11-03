import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { FakeChannelAdapter } from '../../src/modules/channels/fake/adapter.js';
import type { ChannelRegistry } from '../../src/modules/channels/registry.js';
import {
  confirmPairingOnButton,
  type ConversationDeps,
} from '../../src/modules/conversation/service.js';
import type { AiClients } from '../../src/modules/ai/index.js';
import type { EventsDeps } from '../../src/modules/devices/events.js';
import { PrismaDeviceRepository } from '../../src/modules/devices/repository.js';
import { createOutbox } from '../../src/modules/notifications/outbox.js';
import type { OccurrenceDeps } from '../../src/modules/occurrences/service.js';
import { createDomainEventBus } from '../../src/shared/events.js';
import { createInMemoryJobQueue } from '../../src/shared/jobs-memory.js';
import { SlidingWindowRateLimiter } from '../../src/shared/rate-limit.js';
import { systemClock } from '../../src/shared/time.js';
import { AdminWatcher } from '../../scripts/lib/sim/admin-watch.js';
import { SimRegistry } from '../../scripts/lib/sim/registry.js';
import { createSimWebServer } from '../../scripts/lib/sim/web-server.js';
import type { DeviceSnapshot } from '../../scripts/lib/sim/device.js';
import { createTestPrisma } from './helpers.js';

/**
 * Simulador web (ADR 0026) manejado por su API contra el backend real: provisioning por el
 * admin, snapshot y SSE, acciones del pastillero, lo que le llego a los contactos, varios
 * pastilleros para varios testers ("Todos" y "vincular solo"), y que ni el secreto ni el
 * ADMIN_TOKEN salgan del proceso. Reloj real: la firma HMAC lo exige.
 */

const ADMIN_TOKEN = 'token-de-admin-de-prueba-con-32-caracteres!';

interface Overview {
  readonly admin: boolean;
  readonly devices: readonly {
    readonly code: string;
    readonly nickname: string;
    readonly autoPair: boolean;
    readonly wifi: string;
    readonly backend: unknown;
  }[];
}

describe('simulador web por su API (sim:web)', () => {
  const prisma = createTestPrisma();
  const clock = systemClock;
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL:
      [process.env['TEST_DATABASE_URL'], process.env['DATABASE_URL']].find(
        (u) => u !== undefined && u.trim() !== '',
      ) ?? 'postgresql://x:x@localhost:5432/x',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    ADMIN_TOKEN,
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
  const conversation = {
    prisma,
    config,
    clock,
    logger,
    events,
    jobs,
    registry,
    ai: {} as AiClients, // el simulador no conversa: nunca se usa
    occurrences,
    outbox,
  } satisfies ConversationDeps;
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

  const storeDir = mkdtempSync(join(tmpdir(), 'sim-web-test-'));
  const seen: string[] = []; // todo lo que devolvio el simulador, para buscar secretos
  const sentToBackend: string[] = []; // cuerpos que el simulador le mando al backend
  const created: string[] = []; // pastilleros creados, para limpiar
  let backend: App;
  let sim: Server;
  let simUrl: string;
  let watcher: AdminWatcher;
  let code: string;
  let batch: [string, string];

  /** fetch real que ademas anota cada cuerpo enviado (para ver que el apodo no viaja). */
  const recordingFetch: typeof fetch = (input, init) => {
    if (typeof init?.body === 'string') sentToBackend.push(init.body);
    return fetch(input, init);
  };

  beforeAll(async () => {
    await prisma.$connect();
    backend = await buildApp({
      config,
      logger,
      probes: [],
      devices: { ...eventsDeps, rateLimiter: new SlidingWindowRateLimiter(clock, 10_000) },
      admin: { config, prisma, repo, outbox, clock, logger },
    });
    await backend.listen({ host: '127.0.0.1', port: 0 });
    const backendUrl = `http://127.0.0.1:${(backend.server.address() as AddressInfo).port}`;
    const simRegistry = new SimRegistry({
      storeDir,
      baseUrl: backendUrl,
      fetchImpl: recordingFetch,
    });
    // Sin start(): el test decide cuando consulta al admin.
    watcher = new AdminWatcher({
      backendUrl,
      adminToken: ADMIN_TOKEN,
      registry: simRegistry,
      fetchImpl: recordingFetch,
    });
    sim = createSimWebServer({
      registry: simRegistry,
      backendUrl,
      adminToken: ADMIN_TOKEN,
      defaultTz: 'America/Argentina/Buenos_Aires',
      watcher,
      fetchImpl: recordingFetch,
    });
    await new Promise<void>((resolve) => sim.listen(0, '127.0.0.1', () => resolve()));
    simUrl = `http://127.0.0.1:${(sim.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => sim.close(() => resolve()));
    await backend.close();
    for (const deviceCode of created) {
      const device = await prisma.device.findUnique({ where: { deviceCode } });
      if (device !== null) {
        await prisma.auditLog.deleteMany({ where: { deviceId: device.id } });
        await prisma.device.delete({ where: { id: device.id } });
      }
    }
    await prisma.$disconnect();
    rmSync(storeDir, { recursive: true, force: true });
  });

  async function call<T>(path: string, body?: unknown): Promise<{ status: number; json: T }> {
    const response = await fetch(`${simUrl}${path}`, {
      ...(body !== undefined
        ? {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const text = await response.text();
    seen.push(text);
    return { status: response.status, json: JSON.parse(text) as T };
  }
  const action = (name: string, body: unknown = {}) =>
    call<{ ok: boolean; result: unknown; snapshot: DeviceSnapshot }>(
      `/api/devices/${code}/actions/${name}`,
      body,
    );

  /** Un pedido con Host u Origin arbitrarios (fetch no deja tocar Host). */
  function raw(options: { path: string; host: string; origin?: string }): Promise<number> {
    const { port } = sim.address() as AddressInfo;
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port,
          path: options.path,
          method: options.origin === undefined ? 'GET' : 'POST',
          headers: {
            host: options.host,
            ...(options.origin !== undefined
              ? { origin: options.origin, 'content-type': 'application/json' }
              : {}),
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on('error', reject);
      req.end(options.origin === undefined ? undefined : '{}');
    });
  }

  it('sirve la pagina y arranca sin pastilleros', async () => {
    const page = await fetch(`${simUrl}/`);
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(await page.text()).toContain('Simulador de pastillero');
    expect((await call<{ devices: unknown[] }>('/api/devices')).json.devices).toEqual([]);
    expect((await call<{ admin: boolean }>('/api/info')).json.admin).toBe(true);
  });

  it('"Nuevo pastillero" provisiona por el admin, lo enciende y el secreto queda en el proceso', async () => {
    const one = await call<{ codes: string[] }>('/api/devices', {});
    expect(one.status).toBe(201);
    expect(Object.keys(one.json)).toEqual(['codes']);
    expect(one.json.codes).toHaveLength(1);
    code = one.json.codes[0] ?? '';
    created.push(code);
    expect(code).toMatch(/^PB-[A-Z0-9]{6}$/);

    const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode: code } });
    expect(device.lastSeenAt).not.toBeNull(); // arranco y sincronizo
    const snap = (await call<DeviceSnapshot>(`/api/devices/${code}`)).json;
    expect(snap).toMatchObject({ code, v: 0, boot: 1, wifi: 'online', alarms: [] });
    expect(snap.outcomes[0]).toMatchObject({ type: 'boot', status: 'accepted' });
  });

  it('el estado se transmite por SSE', async () => {
    const { port } = sim.address() as AddressInfo;
    const { type, chunk } = await new Promise<{ type: string; chunk: string }>(
      (resolve, reject) => {
        const req = httpRequest(
          { host: '127.0.0.1', port, path: `/api/devices/${code}/stream` },
          (res) => {
            res.setEncoding('utf8');
            res.once('data', (data: string) => {
              resolve({ type: res.headers['content-type'] ?? '', chunk: data });
              req.destroy();
            });
          },
        );
        req.on('error', reject);
        req.end();
      },
    );
    seen.push(chunk);
    expect(type).toContain('text/event-stream');
    expect(chunk.startsWith('event: snapshot')).toBe(true);
    expect(chunk).toContain('data: {');
    expect(chunk).toContain(`"code":"${code}"`);
  });

  it('el boton manda button_press; sin Wi-Fi se encola y al volver se envia', async () => {
    const pressed = await action('button');
    expect(pressed.json.result).toEqual({ result: 'button_press' });
    expect(
      await prisma.deviceEvent.count({
        where: { device: { deviceCode: code }, type: 'button_press' },
      }),
    ).toBe(1);

    await action('wifi', { on: false });
    const queued = await action('button');
    expect(queued.json.snapshot.queue.map((e) => e.type)).toEqual(['button_press']);
    const back = await action('wifi', { on: true });
    expect(back.json.snapshot.queue).toEqual([]);
    expect(
      await prisma.deviceEvent.count({
        where: { device: { deviceCode: code }, type: 'button_press' },
      }),
    ).toBe(2);
  });

  it('alarma de prueba: local_change, version nueva y aviso a los contactos', async () => {
    const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode: code } });
    await prisma.channelLink.create({
      data: {
        deviceId: device.id,
        channel: 'fake',
        externalId: 'chat-de-prueba-sim',
        role: 'primary',
        optinAt: clock.now(),
      },
    });
    const test = await action('test-alarm', { minutes: 2 });
    expect(test.status).toBe(200);
    expect(test.json.snapshot.v).toBe(1);
    expect(test.json.snapshot.alarms).toEqual([
      expect.objectContaining({ i: 1, n: 'prueba', a: 1 }),
    ]);
    const stored = await prisma.alarm.findMany({ where: { deviceId: device.id } });
    expect(stored.map((a) => [a.localId, a.pillLabel, a.createdBy])).toEqual([
      [1, 'prueba', 'device'],
    ]);

    const contacts = await call<{
      links: Array<{ role: string; contact: string; consent: boolean }>;
      notifications: Array<{ kind: string; role: string }>;
    }>(`/api/devices/${code}/contacts`);
    expect(contacts.json.links).toEqual([
      expect.objectContaining({ role: 'primary', contact: '***-sim', consent: true }),
    ]);
    expect(contacts.json.notifications).toEqual([
      expect.objectContaining({ kind: 'local_change', role: 'primary' }),
    ]);
  });

  it('modo configuracion: un solo local_change al salir, con las activas', async () => {
    await action('config-enter');
    const exit = await action('config-exit', {
      alarms: [
        { i: 1, t: '09:15', d: 127, p: 0, n: 'rosa', a: 1 },
        { t: '21:00', d: 31, p: 1, n: 'azul', a: 1 },
      ],
    });
    expect(exit.json.snapshot.config).toBeNull();
    expect(exit.json.snapshot.v).toBe(2);
    expect(exit.json.snapshot.alarms.map((a) => [a.t, a.n])).toEqual([
      ['09:15', 'rosa'],
      ['21:00', 'azul'],
    ]);
  });

  it('pilas, intervalo de sync, pantalla y corte de energia', async () => {
    expect((await action('battery', { mv: 3300 })).json.snapshot.batteryMv).toBe(3300);
    const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode: code } });
    expect(device.batteryMv).toBe(3300);
    expect((await action('sync-mode', { mode: 'fast' })).json.snapshot.syncMode).toBe('fast');
    expect((await action('display', { on: true })).json.snapshot.display).toBe(true);
    const cut = await action('power-cut');
    expect(cut.json.snapshot.boot).toBe(2);
    expect(cut.json.snapshot.outcomes[0]).toMatchObject({ type: 'boot', status: 'accepted' });
  });

  it('5 s apretado abre el portal y guardar lo cierra', async () => {
    expect((await action('button-hold')).json.snapshot.wifi).toBe('portal');
    expect((await action('portal-save')).json.snapshot.wifi).toBe('online');
  });

  it('valida cada accion y rechaza lo que no corresponde', async () => {
    expect((await action('battery', { mv: 99 })).status).toBe(400);
    expect((await action('battery', { mv: 3300, extra: true })).status).toBe(400);
    expect((await action('volar')).status).toBe(404);
    expect((await call('/api/devices/PB-ZZZZZZ')).status).toBe(404);
    const noJson = await fetch(`${simUrl}/api/devices/${code}/actions/button`, {
      method: 'POST',
      body: 'x',
    });
    expect(noJson.status).toBe(415);
  });

  it('solo atiende a su propio origen (DNS rebinding, otras paginas)', async () => {
    expect(await raw({ path: '/api/devices', host: 'evil.example:4100' })).toBe(403);
    const { port } = sim.address() as AddressInfo;
    expect(
      await raw({
        path: `/api/devices/${code}/actions/button`,
        host: `127.0.0.1:${port}`,
        origin: 'http://evil.example',
      }),
    ).toBe(403);
  });

  it('varios de una vez: cada uno con su apodo (solo local) y "vincular solo"', async () => {
    const two = await call<{ codes: string[] }>('/api/devices', {
      count: 2,
      names: ['Tester A'],
      autoPair: true,
    });
    expect(two.status).toBe(201);
    expect(two.json.codes).toHaveLength(2);
    created.push(...two.json.codes);
    batch = two.json.codes as [string, string];
    expect(new Set([code, ...batch]).size).toBe(3);

    const overview = await call<Overview>('/api/overview');
    const [first, second] = batch.map((c) => overview.json.devices.find((d) => d.code === c));
    expect(first).toMatchObject({ nickname: 'Tester A', autoPair: true, wifi: 'online' });
    expect(second).toMatchObject({ nickname: '', autoPair: true });
    expect(overview.json.admin).toBe(true);
    // El apodo no viaja al backend: ni en el provisioning ni en los pedidos del pastillero.
    expect(sentToBackend.join('\n')).not.toContain('Tester A');

    expect((await call('/api/devices', { count: 11 })).status).toBe(400);
    expect((await call('/api/devices', { names: ['x'.repeat(41)] })).status).toBe(400);
    expect((await call('/api/devices', { count: 1, extra: true })).status).toBe(400);
  });

  it('"Todos" muestra quien espera el boton y "vincular solo" lo aprieta una sola vez', async () => {
    const [first] = batch;
    await watcher.poll(); // espera la consulta que disparo el alta
    const device = await prisma.device.findUniqueOrThrow({ where: { deviceCode: first } });
    const pairing = await prisma.pairing.create({
      data: {
        deviceId: device.id,
        channel: 'fake',
        externalId: 'chat-tester-lote-1',
        role: 'primary',
        expiresAt: new Date(clock.now().getTime() + 10 * 60_000),
      },
    });
    const buttons = () =>
      prisma.deviceEvent.count({ where: { deviceId: device.id, type: 'button_press' } });
    expect(await buttons()).toBe(0);

    await watcher.poll();
    expect(await buttons()).toBe(1);
    expect(await prisma.pairing.findUniqueOrThrow({ where: { id: pairing.id } })).toMatchObject({
      status: 'confirmed',
    });
    expect(
      await prisma.channelLink.findFirstOrThrow({ where: { deviceId: device.id } }),
    ).toMatchObject({ externalId: 'chat-tester-lote-1', role: 'primary', optinAt: null });

    await watcher.poll(); // ya no hay vinculacion pendiente: no se aprieta de nuevo
    expect(await buttons()).toBe(1);
    const overview = await call<Overview>('/api/overview');
    expect(overview.json.devices.find((d) => d.code === first)?.backend).toEqual({
      lastSeenAt: expect.any(String) as unknown,
      links: [
        {
          role: 'primary',
          channel: 'fake',
          contact: '***te-1',
          consent: false,
          notificationsEnabled: true,
        },
      ],
      pendingPairing: null,
    });
    expect(JSON.stringify(overview.json)).not.toContain('chat-tester-lote-1');
  });

  it('ni el secreto ni el ADMIN_TOKEN aparecieron en ninguna respuesta', () => {
    const everything = seen.join('\n');
    expect(everything).not.toContain(ADMIN_TOKEN);
    for (const deviceCode of created) {
      const state = JSON.parse(readFileSync(join(storeDir, `${deviceCode}.json`), 'utf8')) as {
        secretHex: string;
      };
      expect(state.secretHex).toMatch(/^[0-9a-f]{64}$/);
      expect(everything).not.toContain(state.secretHex);
    }
  });
});
