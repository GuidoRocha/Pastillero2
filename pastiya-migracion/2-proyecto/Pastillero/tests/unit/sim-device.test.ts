import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CompactAlarm } from '../../src/modules/alarms/types.js';
import {
  DeviceSimulator,
  FAST_SYNC_S,
  MISSED_AFTER_MS,
  PORTAL_TIMEOUT_MS,
  PROVISIONAL_ID_START,
  RING_PHASE_MS,
} from '../../scripts/lib/sim/device.js';
import { newSimState, type QueuedEvent, type SimState } from '../../scripts/lib/sim/state.js';
import { AdminWatcher } from '../../scripts/lib/sim/admin-watch.js';

/**
 * Nucleo del simulador (ADR 0026) contra un backend falso: el reloj lo maneja el test,
 * asi que la alarma, el patron 1/1, `missed` y el portal se prueban sin esperar.
 */

// Miercoles 2026-09-23 16:40:00 en Buenos Aires (UTC-3).
const START = Date.parse('2026-09-23T19:40:00.000Z');

interface Sent {
  readonly path: string;
  readonly body: { events?: QueuedEvent[]; v?: number; reason?: string };
  readonly headers: Record<string, string>;
}

function fakeBackend() {
  const sent: Sent[] = [];
  const server = {
    v: 0,
    alarms: [] as CompactAlarm[],
    nextId: 1,
    /** Si esta en true, /events contesta sin sacar nada de la cola (servidor roto). */
    swallow: false,
  };
  const fetchImpl = ((url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url)
      .pathname;
    const body = JSON.parse(init?.body as string) as Sent['body'];
    sent.push({ path, body, headers: init?.headers as Record<string, string> });
    if (path.endsWith('/sync')) {
      const changed = body.v !== server.v;
      return Promise.resolve(
        Response.json({
          v: server.v,
          now: Math.floor(START / 1000),
          next_sync_s: 3600,
          ...(changed ? { alarms: server.alarms } : {}),
        }),
      );
    }
    const events = body.events ?? [];
    for (const event of events) {
      if (event.type === 'local_change') {
        const set = event['alarms'] as CompactAlarm[];
        server.alarms = set.map((a) =>
          a.i >= PROVISIONAL_ID_START ? { ...a, i: server.nextId++ } : a,
        );
        server.v += 1;
      }
    }
    return Promise.resolve(
      Response.json({
        ok: true,
        accepted: server.swallow ? [] : events.map((e) => e.id),
        duplicates: [],
        rejected: [],
        v: server.v,
      }),
    );
  }) as typeof fetch;
  return { sent, server, fetchImpl };
}

function simulator(partial: Partial<SimState> = {}) {
  const backend = fakeBackend();
  const clock = { now: START };
  const secretHex = randomBytes(32).toString('hex');
  const state = {
    ...newSimState('PB-TESTAB', secretHex, 'America/Argentina/Buenos_Aires'),
    ...partial,
  };
  const sim = new DeviceSimulator({
    state,
    baseUrl: 'http://backend.test',
    now: () => clock.now,
    signNow: () => clock.now,
    save: () => undefined,
    fetchImpl: backend.fetchImpl,
  });
  const events = (type?: string) =>
    backend.sent
      .filter((s) => s.path.endsWith('/events'))
      .flatMap((s) => s.body.events ?? [])
      .filter((e) => type === undefined || e.type === type);
  return { sim, state, clock, backend, secretHex, events };
}

describe('simulador: arranque, firma y secreto', () => {
  it('arranca en frio: sube boot, reinicia seq, manda boot y sincroniza', async () => {
    const { sim, state, backend, events } = simulator({ boot: 3, seq: 9 });
    await sim.boot();
    expect(state.boot).toBe(4);
    expect(events('boot')).toEqual([
      expect.objectContaining({ id: 'PB-TESTAB-4-1', fw: 'sim-1.0.0' }),
    ]);
    expect(backend.sent.map((s) => s.path)).toEqual([
      '/api/v1/devices/events',
      '/api/v1/devices/sync',
    ]);
    expect(backend.sent[1]?.body.reason).toBe('boot');
    expect(backend.sent[0]?.headers['x-device-id']).toBe('PB-TESTAB');
    expect(backend.sent[0]?.headers['x-signature']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('el secreto no aparece en el snapshot, ni en el log ni en el registro de requests', async () => {
    const { sim, secretHex } = simulator();
    await sim.boot();
    await sim.pressButton();
    expect(JSON.stringify(sim.snapshot())).not.toContain(secretHex);
    expect(JSON.stringify(sim.snapshot().requests)).not.toContain('x-signature');
  });
});

describe('simulador: la alarma (spec del firmware §7)', () => {
  async function ringingAt1644() {
    const t = simulator();
    t.backend.server.v = 1;
    t.backend.server.alarms = [{ i: 1, t: '16:44', d: 127, p: 1, n: 'blanca', a: 1 }];
    await t.sim.boot();
    t.clock.now = Date.parse('2026-09-23T19:44:00.000Z');
    await t.sim.tick();
    return t;
  }

  it('suena a la hora, prende la casilla del dia y periodo, y manda alarm_started', async () => {
    const { sim, events } = await ringingAt1644();
    const snap = sim.snapshot();
    expect(snap.ringing).toMatchObject({
      localId: 1,
      label: 'blanca',
      weekday: 3,
      period: 1,
      phase: 'on',
    });
    expect(events('alarm_started')).toEqual([expect.objectContaining({ alarm: 1 })]);
  });

  it('patron 1 min / 1 min sin tope y missed una sola vez a los 3 min', async () => {
    const { sim, clock, events } = await ringingAt1644();
    const started = clock.now;
    clock.now = started + RING_PHASE_MS + 1_000;
    await sim.tick();
    expect(sim.snapshot().ringing?.phase).toBe('off');
    clock.now = started + MISSED_AFTER_MS;
    await sim.tick();
    clock.now = started + MISSED_AFTER_MS + 30_000;
    await sim.tick();
    expect(events('missed')).toHaveLength(1);
    expect(sim.snapshot().ringing?.missedSent).toBe(true);
    clock.now = started + 10 * RING_PHASE_MS;
    await sim.tick();
    expect(sim.snapshot().ringing).not.toBeNull(); // sigue sonando hasta el boton
  });

  it('el boton confirma: confirmed, se apaga y parpadea la casilla', async () => {
    const { sim, events } = await ringingAt1644();
    expect(await sim.pressButton()).toBe('confirmed');
    const snap = sim.snapshot();
    expect(snap.ringing).toBeNull();
    expect(snap.confirmedBlink).toMatchObject({ weekday: 3, period: 1 });
    expect(events('confirmed')).toEqual([expect.objectContaining({ alarm: 1 })]);
  });

  it('un corte de energia pierde la alarma en curso (memoria RTC) pero no la cola', async () => {
    const { sim, state, events } = await ringingAt1644();
    await sim.setWifi(false);
    await sim.powerCut(); // corta mientras suena y sin Wi-Fi
    expect(sim.snapshot().ringing).toBeNull(); // la alarma no se retoma (ADR 0002 del firmware)
    expect(state.boot).toBe(2);
    expect(state.queue.map((e) => e.type)).toEqual(['boot']); // la cola sigue en flash
    await sim.setWifi(true);
    expect(state.queue).toEqual([]);
    expect(events('boot')).toHaveLength(2);
    expect(events('confirmed')).toEqual([]);
  });
});

describe('simulador: Wi-Fi, portal y sync', () => {
  it('sin Wi-Fi encola sin llamar al servidor y al volver manda todo', async () => {
    const { sim, backend, events } = simulator();
    await sim.boot();
    const before = backend.sent.length;
    await sim.setWifi(false);
    await sim.pressButton();
    expect(backend.sent.length).toBe(before);
    expect(sim.snapshot().queue.map((e) => e.type)).toEqual(['button_press']);
    expect(sim.snapshot().outcomes[0]).toMatchObject({ type: 'button_press', status: 'pending' });
    await sim.setWifi(true);
    expect(events('button_press')).toHaveLength(1);
    expect(sim.snapshot().outcomes[0]).toMatchObject({ type: 'button_press', status: 'accepted' });
  });

  it('5 s apretado abre el portal: sin conexion hasta guardar o 5 min', async () => {
    const { sim, clock, backend } = simulator();
    await sim.boot();
    expect(await sim.holdButton()).toBe('portal');
    expect(sim.snapshot()).toMatchObject({ wifi: 'portal', portal: { ssid: 'Pastillero-STAB' } });
    const before = backend.sent.length;
    await sim.syncNow();
    expect(backend.sent.length).toBe(before); // en el portal no hay servidor
    clock.now += PORTAL_TIMEOUT_MS;
    await sim.tick();
    expect(sim.snapshot().wifi).toBe('online');
    expect(backend.sent.at(-1)?.path).toBe('/api/v1/devices/sync');
  });

  it('el intervalo de sync puede ser de 1 min (solo simulador)', async () => {
    const { sim, clock } = simulator();
    await sim.boot();
    await sim.setSyncMode('fast');
    expect(sim.snapshot().nextSyncAtMs).toBeLessThanOrEqual(clock.now + FAST_SYNC_S * 1000);
  });

  it('si el servidor no saca nada de la cola, no insiste en bucle', async () => {
    const { sim, backend } = simulator();
    await sim.setWifi(false);
    for (let i = 0; i < 25; i += 1) await sim.pressButton();
    backend.server.swallow = true;
    await sim.setWifi(true);
    expect(backend.sent.filter((s) => s.path.endsWith('/events'))).toHaveLength(1);
  });
});

describe('simulador: cambios hechos en el pastillero', () => {
  it('alarma de prueba: hoy, redondeada al minuto, id provisorio y un local_change', async () => {
    const { sim, clock, events, backend } = simulator();
    await sim.boot();
    clock.now = Date.parse('2026-09-23T19:41:30.000Z'); // 16:41:30
    const alarm = await sim.addTestAlarm(2);
    expect(alarm).toEqual({ i: PROVISIONAL_ID_START, t: '16:44', d: 4, p: 1, n: 'prueba', a: 1 });
    expect(events('local_change')).toEqual([
      expect.objectContaining({ base_v: 0, alarms: [alarm] }),
    ]);
    // El servidor asigna el id definitivo y el pastillero lo adopta en el sync.
    expect(sim.snapshot()).toMatchObject({ v: 1, alarms: [{ i: 1, t: '16:44' }] });
    expect(backend.sent.at(-1)?.path).toBe('/api/v1/devices/sync');
  });

  it('la alarma de prueba no pisa otra del mismo minuto', async () => {
    const { sim, clock, backend } = simulator();
    backend.server.v = 1;
    backend.server.alarms = [{ i: 1, t: '16:44', d: 4, p: 1, n: 'blanca', a: 1 }];
    await sim.boot();
    clock.now = Date.parse('2026-09-23T19:41:30.000Z');
    expect((await sim.addTestAlarm(2)).t).toBe('16:45');
  });

  it('modo configuracion: al salir, un solo local_change con las activas y ids nuevos', async () => {
    const { sim, events, backend } = simulator();
    backend.server.v = 1;
    backend.server.alarms = [{ i: 1, t: '08:00', d: 127, p: 0, n: 'rosa', a: 1 }];
    await sim.boot();
    await sim.enterConfig();
    expect(sim.snapshot().config?.alarms).toHaveLength(1);
    await sim.exitConfig([
      { i: 1, t: '08:30', d: 127, p: 0, n: 'rosa', a: 1 },
      { t: '21:00', d: 31, p: 1, n: 'azul', a: 1 },
      { t: '12:00', d: 127, p: 0, n: 'apagada', a: 0 },
    ]);
    const [change] = events('local_change');
    expect(change?.['alarms']).toEqual([
      { i: 1, t: '08:30', d: 127, p: 0, n: 'rosa', a: 1 },
      { i: PROVISIONAL_ID_START, t: '21:00', d: 31, p: 1, n: 'azul', a: 1 },
    ]);
    expect(sim.snapshot().config).toBeNull();
    expect(events('local_change')).toHaveLength(1);
  });
});

describe('simulador: varios testers (apodo y "vincular solo")', () => {
  const ADMIN_TOKEN = 'token-de-admin-de-prueba-con-32-caracteres!';
  const CODE = 'PB-TESTAB';

  async function ringing(partial: Partial<SimState> = {}) {
    const t = simulator(partial);
    t.backend.server.v = 1;
    t.backend.server.alarms = [{ i: 1, t: '16:44', d: 127, p: 1, n: 'blanca', a: 1 }];
    await t.sim.boot();
    t.clock.now = Date.parse('2026-09-23T19:44:00.000Z');
    await t.sim.tick();
    return t;
  }

  /** El admin del backend (GET /admin en JSON) con la lista que arma cada test. */
  function fakeAdmin() {
    const calls: { url: string; auth: string | undefined }[] = [];
    const admin = { status: 200, devices: [] as unknown[], fail: false };
    const fetchImpl = ((url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
        auth: (init?.headers as Record<string, string> | undefined)?.['authorization'],
      });
      if (admin.fail) return Promise.reject(new Error('ECONNREFUSED'));
      return Promise.resolve(
        admin.status === 200
          ? Response.json({ devices: admin.devices })
          : new Response('', { status: admin.status }),
      );
    }) as typeof fetch;
    return { calls, admin, fetchImpl };
  }

  const pendingFor = (expiresAt: string) => ({
    deviceCode: CODE,
    lastSeenAt: null,
    links: [],
    pendingPairing: { channel: 'telegram', externalId: '***6789', role: 'primary', expiresAt },
  });

  function watcherFor(
    t: ReturnType<typeof simulator>,
    admin: ReturnType<typeof fakeAdmin>,
    withToken = true,
  ) {
    return new AdminWatcher({
      backendUrl: 'http://backend.test/',
      adminToken: withToken ? ADMIN_TOKEN : undefined,
      registry: { all: () => [t.sim] },
      fetchImpl: admin.fetchImpl,
      now: () => t.clock.now,
    });
  }

  it('el apodo y "vincular solo" quedan en el estado local y en el snapshot', async () => {
    const { sim, state } = simulator();
    await sim.setPreferences({ nickname: '  Tester A  ', autoPair: true });
    expect(state).toMatchObject({ nickname: 'Tester A', autoPair: true });
    expect(sim.snapshot()).toMatchObject({ nickname: 'Tester A', autoPair: true });
    expect(sim.autoPair).toBe(true);
  });

  it('el boton de vincular no se aprieta mientras suena ni con el portal abierto', async () => {
    const { sim, events } = await ringing();
    expect(await sim.pairButton('prueba')).toBe('ringing');
    expect(events('button_press')).toEqual([]);
    expect(events('confirmed')).toEqual([]); // no confirmo la toma por su cuenta
    await sim.pressButton(); // la persona confirma
    expect(await sim.pairButton('prueba')).toBe('button_press');
    expect(events('button_press')).toHaveLength(1);
    expect(await sim.holdButton()).toBe('portal');
    expect(await sim.pairButton('prueba')).toBe('portal');
    expect(events('button_press')).toHaveLength(1);
  });

  it('con "vincular solo", una vinculacion pendiente aprieta el boton una sola vez', async () => {
    const t = simulator({ autoPair: true });
    await t.sim.boot();
    const admin = fakeAdmin();
    admin.admin.devices = [pendingFor('2026-09-23T19:50:00.000Z')];
    const watcher = watcherFor(t, admin);
    await watcher.poll();
    expect(t.events('button_press')).toHaveLength(1);
    expect(admin.calls[0]).toEqual({
      url: 'http://backend.test/admin?format=json',
      auth: `Bearer ${ADMIN_TOKEN}`,
    });
    expect(watcher.view(CODE)?.pendingPairing).toEqual({
      role: 'primary',
      channel: 'telegram',
      contact: '***6789',
      expiresAt: '2026-09-23T19:50:00.000Z',
    });
    await watcher.poll(); // el backend todavia no la cerro: no se aprieta de nuevo
    expect(t.events('button_press')).toHaveLength(1);
    admin.admin.devices = [pendingFor('2026-09-23T19:58:00.000Z')]; // otra vinculacion
    await watcher.poll();
    expect(t.events('button_press')).toHaveLength(2);
  });

  it('sin "vincular solo" no aprieta nada', async () => {
    const t = simulator();
    await t.sim.boot();
    const admin = fakeAdmin();
    admin.admin.devices = [pendingFor('2026-09-23T19:50:00.000Z')];
    await watcherFor(t, admin).poll();
    expect(t.events('button_press')).toEqual([]);
  });

  it('si suena una alarma, espera a que termine y recien ahi aprieta', async () => {
    const t = await ringing({ autoPair: true });
    const admin = fakeAdmin();
    admin.admin.devices = [pendingFor('2026-09-23T19:54:00.000Z')];
    const watcher = watcherFor(t, admin);
    await watcher.poll();
    expect(t.events('button_press')).toEqual([]);
    expect(t.sim.snapshot().ringing).not.toBeNull();
    await t.sim.pressButton();
    await watcher.poll();
    expect(t.events('button_press')).toHaveLength(1);
    expect(t.events('confirmed')).toHaveLength(1);
  });

  it('sin ADMIN_TOKEN no consulta; un admin caido queda como error', async () => {
    const t = simulator({ autoPair: true });
    const admin = fakeAdmin();
    const off = watcherFor(t, admin, false);
    await off.poll();
    expect(off.enabled).toBe(false);
    expect(admin.calls).toEqual([]);

    const watcher = watcherFor(t, admin);
    admin.admin.status = 429;
    await watcher.poll();
    expect(watcher.error).toBe('el admin respondio 429');
    admin.admin.fail = true;
    await watcher.poll();
    expect(watcher.error).toContain('no se pudo leer el admin');
    expect(watcher.error).not.toContain(ADMIN_TOKEN);
  });

  it('dos pedidos a la vez comparten la consulta', async () => {
    const t = simulator();
    const admin = fakeAdmin();
    const watcher = watcherFor(t, admin);
    await Promise.all([watcher.poll(), watcher.poll()]);
    expect(admin.calls).toHaveLength(1);
    await watcher.poll();
    expect(admin.calls).toHaveLength(2);
  });

  it('solo consulta si alguien mira la vista o hay "vincular solo" prendido', async () => {
    const t = simulator();
    const watcher = watcherFor(t, fakeAdmin());
    expect(watcher.wanted).toBe(false);
    watcher.touch();
    expect(watcher.wanted).toBe(true);
    t.clock.now += 15_000;
    expect(watcher.wanted).toBe(false);
    await t.sim.setPreferences({ autoPair: true });
    expect(watcher.wanted).toBe(true);
  });
});
