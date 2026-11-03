import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { SlidingWindowRateLimiter } from '../../src/shared/rate-limit.js';
import { provisionDevice } from '../../src/modules/devices/provisioning.js';
import type {
  DeviceRecord,
  DeviceRepository,
  NewDeviceRow,
  AuditEntry,
} from '../../src/modules/devices/repository.js';
import {
  compactAlarmSchema,
  eventPayload,
  eventPayloadSchemas,
  eventsRequestSchema,
  isKnownEventType,
  parseBody,
  syncRequestSchema,
} from '../../src/modules/devices/schemas.js';
import {
  decryptWithKek,
  DecryptionError,
  DEVICE_SECRET_BYTES,
  encryptWithKek,
  generateDeviceSecret,
  sha256Hex,
} from '../../src/shared/crypto.js';
import { ValidationError } from '../../src/shared/errors.js';
import { createDomainEventBus } from '../../src/shared/events.js';
import { FixedClock, minutesToMs } from '../../src/shared/time.js';

const silent = pino({ level: 'silent' });

function testConfig() {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/pastillero?schema=public',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: 'fake',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
  });
}

describe('rate limit por pastillero (60 / 10 min, ventana deslizante)', () => {
  it('deja pasar 60 y frena el 61', () => {
    const clock = new FixedClock('2026-09-21T12:00:00.000Z');
    const limiter = new SlidingWindowRateLimiter(clock);

    for (let i = 0; i < 60; i += 1) expect(limiter.hit('PB-A').allowed).toBe(true);

    const blocked = limiter.hit('PB-A');
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterS).toBeGreaterThan(0);
    expect(blocked.retryAfterS).toBeLessThanOrEqual(600);
  });

  it('cada pastillero tiene su cupo', () => {
    const limiter = new SlidingWindowRateLimiter(new FixedClock('2026-09-21T12:00:00.000Z'));
    for (let i = 0; i < 60; i += 1) limiter.hit('PB-A');

    expect(limiter.hit('PB-A').allowed).toBe(false);
    expect(limiter.hit('PB-B').allowed).toBe(true);
  });

  it('la ventana desliza: a los 10 minutos vuelve a haber cupo', () => {
    const clock = new FixedClock('2026-09-21T12:00:00.000Z');
    const limiter = new SlidingWindowRateLimiter(clock);
    for (let i = 0; i < 60; i += 1) limiter.hit('PB-A');
    expect(limiter.hit('PB-A').allowed).toBe(false);

    clock.advanceBy(minutesToMs(10) + 1);

    expect(limiter.hit('PB-A').allowed).toBe(true);
  });

  it('prune saca las claves sin actividad', () => {
    const clock = new FixedClock('2026-09-21T12:00:00.000Z');
    const limiter = new SlidingWindowRateLimiter(clock);
    limiter.hit('PB-A');
    expect(limiter.size).toBe(1);

    clock.advanceBy(minutesToMs(11));
    limiter.prune();

    expect(limiter.size).toBe(0);
  });
});

describe('cifrado del secreto con la KEK (AES-256-GCM)', () => {
  const kek = randomBytes(32);

  it('va y vuelve', () => {
    const secret = generateDeviceSecret();
    expect(secret).toHaveLength(DEVICE_SECRET_BYTES);
    expect(decryptWithKek(kek, encryptWithKek(kek, secret)).equals(secret)).toBe(true);
  });

  it('el mismo secreto cifra distinto cada vez (IV aleatorio)', () => {
    const secret = generateDeviceSecret();
    expect(encryptWithKek(kek, secret).equals(encryptWithKek(kek, secret))).toBe(false);
  });

  it('detecta un blob alterado y una KEK distinta', () => {
    const blob = encryptWithKek(kek, generateDeviceSecret());
    const tampered = Buffer.from(blob);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;

    expect(() => decryptWithKek(kek, tampered)).toThrow(DecryptionError);
    expect(() => decryptWithKek(randomBytes(32), blob)).toThrow(DecryptionError);
    expect(() => decryptWithKek(kek, Buffer.alloc(5))).toThrow(DecryptionError);
  });

  it('sha256 de vacio es el valor conocido', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('bus de eventos de dominio', () => {
  it('entrega a todos los suscriptores y un fallo no frena a los demas', async () => {
    const bus = createDomainEventBus(silent);
    const ok = vi.fn();
    bus.subscribe('device.synced', () => {
      throw new Error('boom');
    });
    bus.subscribe('device.synced', ok);

    await bus.publish('device.synced', {
      deviceId: 'd',
      deviceCode: 'PB-A',
      alarmsVersion: 1,
      batteryMv: null,
      reason: 'timer',
      changed: false,
      at: new Date(0),
    });

    expect(ok).toHaveBeenCalledTimes(1);
  });

  it('el colector no publica hasta el flush (despues del commit)', async () => {
    const bus = createDomainEventBus(silent);
    const handler = vi.fn();
    bus.subscribe('alarms.changed', handler);
    const collector = bus.collect();

    await collector.publish('alarms.changed', {
      deviceId: 'd',
      deviceCode: 'PB-A',
      alarmsVersion: 2,
      source: 'device',
      created: [],
      updated: [1],
      deactivated: [],
      at: new Date(0),
    });
    expect(handler).not.toHaveBeenCalled();
    expect(collector.pending).toHaveLength(1);

    await collector.flush();

    expect(handler).toHaveBeenCalledTimes(1);
    expect(collector.pending).toHaveLength(0);
  });

  it('unsubscribe deja de entregar', async () => {
    const bus = createDomainEventBus(silent);
    const handler = vi.fn();
    const off = bus.subscribe('device.event.received', handler);
    off();

    await bus.publish('device.event.received', {
      deviceId: 'd',
      deviceCode: 'PB-A',
      eventId: 'e',
      type: 'boot',
      known: true,
      payload: {},
      deviceTs: new Date(0),
      receivedAt: new Date(0),
    });

    expect(handler).not.toHaveBeenCalled();
  });
});

describe('contratos de la API de dispositivos (zod)', () => {
  it('sync acepta el ejemplo de la spec y rechaza un reason desconocido', () => {
    expect(
      syncRequestSchema.parse({ v: 12, batt_mv: 4100, boot: 337, fw: '1.0.0', reason: 'timer' }),
    ).toMatchObject({ v: 12 });
    expect(syncRequestSchema.safeParse({ v: 12, reason: 'siesta' }).success).toBe(false);
    expect(syncRequestSchema.safeParse({ v: -1, reason: 'timer' }).success).toBe(false);
  });

  it('el set compacto valida hora, bitmask, periodo y etiqueta', () => {
    expect(
      compactAlarmSchema.safeParse({ i: 1, t: '08:00', d: 127, p: 0, n: 'rosa', a: 1 }).success,
    ).toBe(true);
    expect(
      compactAlarmSchema.safeParse({ i: 1, t: '8:00', d: 127, p: 0, n: 'rosa', a: 1 }).success,
    ).toBe(false);
    expect(
      compactAlarmSchema.safeParse({ i: 1, t: '08:00', d: 128, p: 0, n: 'rosa', a: 1 }).success,
    ).toBe(false);
    expect(
      compactAlarmSchema.safeParse({ i: 1, t: '08:00', d: 127, p: 2, n: 'rosa', a: 1 }).success,
    ).toBe(false);
    expect(
      compactAlarmSchema.safeParse({ i: 1, t: '08:00', d: 127, p: 0, n: '', a: 1 }).success,
    ).toBe(false);
  });

  it('el lote exige entre 1 y 100 eventos con sobre completo, y conserva el payload', () => {
    expect(eventsRequestSchema.safeParse({ events: [] }).success).toBe(false);
    const parsed = eventsRequestSchema.parse({
      events: [{ id: 'PB-A-1-1', type: 'alarm_started', ts: 1758470400, alarm: 1, extra: true }],
    });
    expect(eventPayload(parsed.events[0]!)).toEqual({ alarm: 1, extra: true });
  });

  it('cada tipo conocido tiene su schema de payload', () => {
    expect(isKnownEventType('alarm_started')).toBe(true);
    expect(isKnownEventType('algo_raro')).toBe(false);
    expect(eventPayloadSchemas.alarm_started.safeParse({ alarm: 0 }).success).toBe(false);
    expect(eventPayloadSchemas.battery.safeParse({ mv: 3400 }).success).toBe(true);
    expect(eventPayloadSchemas.local_change.safeParse({ base_v: 12, alarms: [] }).success).toBe(
      true,
    );
    expect(eventPayloadSchemas.local_change.safeParse({ alarms: [] }).success).toBe(false);
  });

  it('parseBody traduce el fallo a ValidationError con los paths', () => {
    expect(() => parseBody(syncRequestSchema, { v: 'doce' })).toThrow(ValidationError);
    try {
      parseBody(syncRequestSchema, { v: 'doce' });
    } catch (error) {
      expect((error as ValidationError).context['issues']).toEqual(
        expect.arrayContaining([expect.stringContaining('v:'), expect.stringContaining('reason:')]),
      );
    }
  });
});

/** Repositorio en memoria: suficiente para probar provisioning y sync sin base. */
function fakeRepo(initial: DeviceRecord[] = []) {
  const devices = new Map(initial.map((d) => [d.deviceCode, d]));
  const audits: AuditEntry[] = [];
  const syncs: unknown[] = [];
  const repo: DeviceRepository = {
    findByCode: (code) => Promise.resolve(devices.get(code) ?? null),
    findById: (id) => Promise.resolve([...devices.values()].find((d) => d.id === id) ?? null),
    setFlags: () => Promise.resolve(),
    countNoncesSince: () => Promise.resolve(0),
    oldestNonceSince: () => Promise.resolve(null),
    createDevice: (row: NewDeviceRow) => {
      const record: DeviceRecord = {
        id: `id-${row.deviceCode}`,
        deviceCode: row.deviceCode,
        secretEnc: row.secretEnc,
        alarmsVersion: 0,
        nextLocalId: 1,
        tz: row.tz,
        lastSeenAt: null,
        batteryMv: null,
        fwVersion: null,
        flags: {},
      };
      devices.set(row.deviceCode, record);
      return Promise.resolve(record);
    },
    recordSync: (_id, update) => {
      syncs.push(update);
      return Promise.resolve();
    },
    registerNonce: () => Promise.resolve(true),
    listAlarms: () => Promise.resolve([]),
    insertEvent: () => Promise.resolve(true),
    createAlarms: () => Promise.resolve(),
    updateAlarm: () => Promise.resolve(),
    deactivateAlarms: () => Promise.resolve(),
    clearProvisionalIds: () => Promise.resolve(),
    bumpAlarmsVersion: () => Promise.resolve(1),
    updateBattery: () => Promise.resolve(),
    updateFirmware: () => Promise.resolve(),
    audit: (entry) => {
      audits.push(entry);
      return Promise.resolve();
    },
    transaction: (fn) => fn(repo),
  };
  return { repo, devices, audits, syncs };
}

describe('provisioning', () => {
  it('genera codigo valido, guarda el secreto cifrado y lo devuelve en hex una vez', async () => {
    const config = testConfig();
    const { repo, devices, audits } = fakeRepo();

    const result = await provisionDevice({
      repo,
      config,
      clock: new FixedClock('2026-09-21T12:00:00.000Z'),
    });

    expect(result.deviceCode).toMatch(/^PB-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(result.secretHex).toMatch(/^[0-9a-f]{64}$/);
    expect(result.tz).toBe('America/Argentina/Buenos_Aires');

    const stored = devices.get(result.deviceCode)!;
    expect(decryptWithKek(config.security.deviceSecretKek, stored.secretEnc).toString('hex')).toBe(
      result.secretHex,
    );
    expect(stored.secretEnc.toString('hex')).not.toContain(result.secretHex);

    expect(audits).toEqual([
      expect.objectContaining({ actor: 'admin', action: 'device.provision' }),
    ]);
    expect(JSON.stringify(audits)).not.toContain(result.secretHex);
  });

  it('reintenta si el codigo generado ya existe', async () => {
    const config = testConfig();
    const { repo } = fakeRepo();
    const first = await provisionDevice({
      repo,
      config,
      clock: new FixedClock('2026-09-21T12:00:00.000Z'),
      random: () => 0,
    });

    let calls = 0;
    const second = await provisionDevice({
      repo,
      config,
      clock: new FixedClock('2026-09-21T12:00:00.000Z'),
      random: () => (calls++ < 6 ? 0 : 1),
    });

    expect(first.deviceCode).toBe('PB-AAAAAA');
    expect(second.deviceCode).not.toBe(first.deviceCode);
  });

  it('acepta un codigo fijo y rechaza uno invalido o ya usado', async () => {
    const config = testConfig();
    const { repo } = fakeRepo();
    const clock = new FixedClock('2026-09-21T12:00:00.000Z');

    const fixed = await provisionDevice(
      { repo, config, clock },
      { deviceCode: 'PB-ABC234', tz: 'UTC' },
    );
    expect(fixed).toMatchObject({ deviceCode: 'PB-ABC234', tz: 'UTC' });

    await expect(
      provisionDevice({ repo, config, clock }, { deviceCode: 'PB-ABC234' }),
    ).rejects.toThrow(/ya esta provisionado/);
    await expect(
      provisionDevice({ repo, config, clock }, { deviceCode: 'PB-0OI1XX' }),
    ).rejects.toThrow(/invalido/);
  });
});
