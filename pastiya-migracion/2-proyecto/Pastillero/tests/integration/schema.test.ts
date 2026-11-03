import { randomBytes, randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateDeviceCode } from '../../src/shared/ids.js';
import { dateToLocalTime, localTimeToDate } from '../../src/shared/time.js';
import {
  alarmData,
  createDevice,
  createTestPrisma,
  expectCheckViolation,
  expectUniqueViolation,
} from './helpers.js';

/**
 * Las reglas del modelo de datos (spec §4) contra una base real.
 *
 * Varias de estas restricciones no estan en schema.prisma sino en el SQL de la
 * migracion (ADR 0014): estos tests son lo que impide que se pierdan sin que
 * nadie se entere.
 */
describe('esquema', () => {
  let prisma: PrismaClient;
  const createdDeviceIds: string[] = [];

  beforeAll(async () => {
    prisma = createTestPrisma();
    await prisma.$connect();
  });

  afterAll(async () => {
    if (createdDeviceIds.length > 0) {
      await prisma.device.deleteMany({ where: { id: { in: createdDeviceIds } } });
    }
    await prisma.$disconnect();
  });

  async function newDevice(): Promise<{ id: string; deviceCode: string }> {
    const device = await createDevice(prisma);
    createdDeviceIds.push(device.id);
    return device;
  }

  it('tiene las migraciones aplicadas', async () => {
    const rows = await prisma.$queryRaw<
      Array<{ migration_name: string; finished_at: Date | null }>
    >`
      SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at
    `;

    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.finished_at !== null)).toBe(true);
  });

  describe('device', () => {
    it('no admite dos pastilleros con el mismo codigo', async () => {
      const device = await newDevice();

      await expectUniqueViolation(
        () =>
          prisma.device.create({
            data: { deviceCode: device.deviceCode, secretEnc: randomBytes(32) },
          }),
        ['device_code'],
      );
    });

    it('rechaza un codigo que no tenga el formato PB-XXXXXX (spec §7)', async () => {
      for (const code of ['PB-ABC0DE', 'pb-abcdef', 'XX-ABCDEF', 'PB-ABCDE']) {
        await expectCheckViolation(
          () => prisma.device.create({ data: { deviceCode: code, secretEnc: randomBytes(32) } }),
          'device_code_format',
        );
      }
    });

    it('arranca con version 0, contador de local_id en 1 y la zona de Buenos Aires', async () => {
      const device = await newDevice();
      const saved = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });

      expect(saved.alarmsVersion).toBe(0);
      expect(saved.nextLocalId).toBe(1);
      expect(saved.tz).toBe('America/Argentina/Buenos_Aires');
      expect(saved.compartments).toBe(7);
      expect(saved.flags).toEqual({});
      expect(saved.lastSeenAt).toBeNull();
    });
  });

  describe('alarm', () => {
    it('no admite dos alarmas con el mismo local_id en un pastillero', async () => {
      const device = await newDevice();
      await prisma.alarm.create({ data: alarmData({ deviceId: device.id, localId: 1 }) });

      await expectUniqueViolation(
        () =>
          prisma.alarm.create({
            data: alarmData({ deviceId: device.id, localId: 1, localTime: '09:00' }),
          }),
        ['device_id', 'local_id'],
      );
    });

    it('no admite dos alarmas activas a la misma hora y los mismos dias (spec §5)', async () => {
      const device = await newDevice();
      await prisma.alarm.create({
        data: alarmData({ deviceId: device.id, localId: 1, localTime: '08:00', daysOfWeek: 127 }),
      });

      await expectUniqueViolation(
        () =>
          prisma.alarm.create({
            data: alarmData({
              deviceId: device.id,
              localId: 2,
              localTime: '08:00',
              daysOfWeek: 127,
              pillLabel: 'azul',
            }),
          }),
        ['device_id', 'local_time', 'days_of_week'],
      );
    });

    it('si la vieja esta desactivada, la misma hora vuelve a estar libre', async () => {
      const device = await newDevice();
      await prisma.alarm.create({
        data: alarmData({ deviceId: device.id, localId: 1, localTime: '08:00', active: false }),
      });

      const reused = await prisma.alarm.create({
        data: alarmData({ deviceId: device.id, localId: 2, localTime: '08:00' }),
      });

      expect(reused.active).toBe(true);
    });

    it('el mismo horario en dos pastilleros distintos no choca', async () => {
      const [one, other] = await Promise.all([newDevice(), newDevice()]);

      await prisma.alarm.create({ data: alarmData({ deviceId: one.id, localId: 1 }) });
      const second = await prisma.alarm.create({
        data: alarmData({ deviceId: other.id, localId: 1 }),
      });

      expect(second.deviceId).toBe(other.id);
    });

    it('guarda y devuelve la hora de pared sin correrla de zona', async () => {
      const device = await newDevice();

      const created = await prisma.alarm.create({
        data: alarmData({ deviceId: device.id, localId: 1, localTime: '20:00', period: 'night' }),
      });

      expect(dateToLocalTime(created.localTime)).toBe('20:00');
    });

    it('rechaza un bitmask de dias fuera de rango', async () => {
      const device = await newDevice();

      await expectCheckViolation(
        () =>
          prisma.alarm.create({
            data: alarmData({ deviceId: device.id, localId: 1, daysOfWeek: 200 }),
          }),
        'alarm_days_of_week_range',
      );
    });

    it('exige fecha de anclaje para dia por medio y la prohibe en semanal (ADR 0001)', async () => {
      const device = await newDevice();

      await expectCheckViolation(
        () =>
          prisma.alarm.create({
            data: alarmData({
              deviceId: device.id,
              localId: 1,
              frequency: 'every_other_day',
              anchorDate: null,
            }),
          }),
        'alarm_frequency_anchor',
      );

      await expectCheckViolation(
        () =>
          prisma.alarm.create({
            data: alarmData({
              deviceId: device.id,
              localId: 2,
              frequency: 'weekly',
              anchorDate: new Date('2026-09-21T00:00:00.000Z'),
            }),
          }),
        'alarm_frequency_anchor',
      );

      const everyOtherDay = await prisma.alarm.create({
        data: alarmData({
          deviceId: device.id,
          localId: 3,
          frequency: 'every_other_day',
          anchorDate: new Date('2026-09-21T00:00:00.000Z'),
        }),
      });
      expect(everyOtherDay.frequency).toBe('every_other_day');
    });

    it('exige al menos un dia cuando la frecuencia es semanal', async () => {
      const device = await newDevice();

      await expectCheckViolation(
        () =>
          prisma.alarm.create({
            data: alarmData({ deviceId: device.id, localId: 1, daysOfWeek: 0 }),
          }),
        'alarm_frequency_anchor',
      );
    });

    it('rechaza una etiqueta vacia y una cantidad no positiva', async () => {
      const device = await newDevice();

      await expectCheckViolation(
        () =>
          prisma.alarm.create({
            data: alarmData({ deviceId: device.id, localId: 1, pillLabel: '   ' }),
          }),
        'alarm_pill_label_not_blank',
      );

      await expectCheckViolation(
        () =>
          prisma.alarm.create({
            data: alarmData({ deviceId: device.id, localId: 2, quantity: 0 }),
          }),
        'alarm_quantity_positive',
      );
    });

    it('se borra en cascada al borrar el pastillero', async () => {
      const device = await createDevice(prisma);
      await prisma.alarm.create({ data: alarmData({ deviceId: device.id, localId: 1 }) });

      await prisma.device.delete({ where: { id: device.id } });

      expect(await prisma.alarm.count({ where: { deviceId: device.id } })).toBe(0);
    });
  });

  describe('device_event', () => {
    it('es idempotente por event_id (spec §7)', async () => {
      const device = await newDevice();
      const eventId = `${device.deviceCode}-1-1`;
      const data = {
        eventId,
        deviceId: device.id,
        type: 'alarm_started',
        payload: { alarm: 1 },
        deviceTs: new Date('2026-09-21T11:00:00.000Z'),
      };

      await prisma.deviceEvent.create({ data });
      await expectUniqueViolation(() => prisma.deviceEvent.create({ data }), ['event_id']);

      // Asi lo usa la ruta de eventos: inserta y sigue si ya estaba.
      const result = await prisma.deviceEvent.createMany({ data: [data], skipDuplicates: true });
      expect(result.count).toBe(0);
    });

    it('acepta un tipo desconocido sin romper (ADR 0005)', async () => {
      const device = await newDevice();

      const event = await prisma.deviceEvent.create({
        data: {
          eventId: `${device.deviceCode}-1-9`,
          deviceId: device.id,
          type: 'algo_que_no_conocemos',
          payload: { raw: true },
          deviceTs: new Date('2026-09-21T11:00:00.000Z'),
        },
      });

      expect(event.type).toBe('algo_que_no_conocemos');
    });
  });

  describe('alarm_occurrence', () => {
    it('no duplica la ocurrencia de una alarma para el mismo horario', async () => {
      const device = await newDevice();
      const alarm = await prisma.alarm.create({
        data: alarmData({ deviceId: device.id, localId: 1 }),
      });
      const scheduledFor = new Date('2026-09-22T11:00:00.000Z');

      await prisma.alarmOccurrence.create({
        data: { alarmId: alarm.id, deviceId: device.id, scheduledFor },
      });

      await expectUniqueViolation(
        () =>
          prisma.alarmOccurrence.create({
            data: { alarmId: alarm.id, deviceId: device.id, scheduledFor },
          }),
        ['alarm_id', 'scheduled_for'],
      );
    });

    it('arranca en scheduled y no permite missed_source sin missed_at', async () => {
      const device = await newDevice();
      const alarm = await prisma.alarm.create({
        data: alarmData({ deviceId: device.id, localId: 1 }),
      });

      const occurrence = await prisma.alarmOccurrence.create({
        data: {
          alarmId: alarm.id,
          deviceId: device.id,
          scheduledFor: new Date('2026-09-22T11:00:00.000Z'),
        },
      });
      expect(occurrence.state).toBe('scheduled');

      await expectCheckViolation(
        () =>
          prisma.alarmOccurrence.update({
            where: { id: occurrence.id },
            data: { state: 'missed', missedSource: 'server' },
          }),
        'alarm_occurrence_missed_source_consistency',
      );
    });
  });

  describe('channel_link y pairing', () => {
    it('un mismo contacto puede tener varios pastilleros, pero un solo link a cada uno (ADR 0029)', async () => {
      const [one, other] = await Promise.all([newDevice(), newDevice()]);
      const externalId = `tg-${randomUUID()}`;

      await prisma.channelLink.create({
        data: { deviceId: one.id, channel: 'telegram', externalId, role: 'primary' },
      });
      // Otro pastillero en el mismo chat: entra.
      await prisma.channelLink.create({
        data: { deviceId: other.id, channel: 'telegram', externalId, role: 'caregiver' },
      });

      await expectUniqueViolation(
        () =>
          prisma.channelLink.create({
            data: { deviceId: one.id, channel: 'telegram', externalId, role: 'caregiver' },
          }),
        ['channel', 'external_id', 'device_id'],
      );
    });

    it('un link nuevo no tiene optin: sin eso no sale ninguna notificacion (spec §8)', async () => {
      const device = await newDevice();

      const link = await prisma.channelLink.create({
        data: {
          deviceId: device.id,
          channel: 'telegram',
          externalId: `tg-${randomUUID()}`,
          role: 'primary',
        },
      });

      expect(link.optinAt).toBeNull();
      expect(link.notificationsEnabled).toBe(true);
    });

    it('admite un solo pairing abierto por pastillero (ADR 0010)', async () => {
      const device = await newDevice();
      const expiresAt = new Date('2026-09-21T12:10:00.000Z');

      await prisma.pairing.create({
        data: {
          deviceId: device.id,
          channel: 'telegram',
          externalId: `tg-${randomUUID()}`,
          role: 'primary',
          expiresAt,
        },
      });

      await expectUniqueViolation(
        () =>
          prisma.pairing.create({
            data: {
              deviceId: device.id,
              channel: 'telegram',
              externalId: `tg-${randomUUID()}`,
              role: 'caregiver',
              expiresAt,
            },
          }),
        ['device_id'],
      );
    });

    it('admite un solo pairing abierto por contacto', async () => {
      const [one, other] = await Promise.all([newDevice(), newDevice()]);
      const externalId = `tg-${randomUUID()}`;
      const expiresAt = new Date('2026-09-21T12:10:00.000Z');

      await prisma.pairing.create({
        data: { deviceId: one.id, channel: 'telegram', externalId, role: 'primary', expiresAt },
      });

      await expectUniqueViolation(
        () =>
          prisma.pairing.create({
            data: {
              deviceId: other.id,
              channel: 'telegram',
              externalId,
              role: 'primary',
              expiresAt,
            },
          }),
        ['channel', 'external_id'],
      );
    });

    it('una vez vencido o confirmado, el pastillero puede volver a vincularse', async () => {
      const device = await newDevice();
      const expiresAt = new Date('2026-09-21T12:10:00.000Z');

      const first = await prisma.pairing.create({
        data: {
          deviceId: device.id,
          channel: 'telegram',
          externalId: `tg-${randomUUID()}`,
          role: 'primary',
          expiresAt,
        },
      });
      await prisma.pairing.update({ where: { id: first.id }, data: { status: 'expired' } });

      const second = await prisma.pairing.create({
        data: {
          deviceId: device.id,
          channel: 'telegram',
          externalId: `tg-${randomUUID()}`,
          role: 'primary',
          expiresAt,
        },
      });

      expect(second.status).toBe('pending');
    });
  });

  describe('inbound_message', () => {
    it('deduplica por (canal, chat, mensaje): el mismo message_id en otro chat no choca (ADR 0015)', async () => {
      const chatA = `chat-${randomUUID()}`;
      const chatB = `chat-${randomUUID()}`;
      const messageId = '12345';

      const first = await prisma.inboundMessage.create({
        data: { channel: 'telegram', externalChatId: chatA, externalMessageId: messageId, raw: {} },
      });
      const otherChat = await prisma.inboundMessage.create({
        data: { channel: 'telegram', externalChatId: chatB, externalMessageId: messageId, raw: {} },
      });
      const otherChannel = await prisma.inboundMessage.create({
        data: { channel: 'fake', externalChatId: chatA, externalMessageId: messageId, raw: {} },
      });

      await expectUniqueViolation(
        () =>
          prisma.inboundMessage.create({
            data: {
              channel: 'telegram',
              externalChatId: chatA,
              externalMessageId: messageId,
              raw: {},
            },
          }),
        ['channel', 'external_chat_id', 'external_message_id'],
      );

      await prisma.inboundMessage.deleteMany({
        where: { id: { in: [first.id, otherChat.id, otherChannel.id] } },
      });
    });
  });

  describe('notification', () => {
    it('es idempotente por dedupe_key (spec §8)', async () => {
      const device = await newDevice();
      const link = await prisma.channelLink.create({
        data: {
          deviceId: device.id,
          channel: 'telegram',
          externalId: `tg-${randomUUID()}`,
          role: 'primary',
        },
      });
      const data = {
        dedupeKey: `ringing:${randomUUID()}:${link.id}`,
        kind: 'ringing' as const,
        deviceId: device.id,
        linkId: link.id,
        channel: 'telegram' as const,
        ttlSeconds: 600,
      };

      const created = await prisma.notification.create({ data });
      expect(created.deliveryStatus).toBe('queued');
      expect(created.attempts).toBe(0);

      await expectUniqueViolation(() => prisma.notification.create({ data }), ['dedupe_key']);
    });
  });

  describe('device_nonce', () => {
    it('no deja repetir un nonce en el mismo pastillero (spec §7)', async () => {
      const device = await newDevice();
      const nonce = randomBytes(16).toString('hex');

      await prisma.deviceNonce.create({ data: { deviceId: device.id, nonce } });

      await expectUniqueViolation(
        () => prisma.deviceNonce.create({ data: { deviceId: device.id, nonce } }),
        ['device_id', 'nonce'],
      );
    });

    it('el mismo nonce en otro pastillero no choca', async () => {
      const [one, other] = await Promise.all([newDevice(), newDevice()]);
      const nonce = randomBytes(16).toString('hex');

      await prisma.deviceNonce.create({ data: { deviceId: one.id, nonce } });
      const reused = await prisma.deviceNonce.create({ data: { deviceId: other.id, nonce } });

      expect(reused.deviceId).toBe(other.id);
    });
  });

  describe('audit_log', () => {
    it('sobrevive al borrado del pastillero, con device_id en null', async () => {
      const device = await createDevice(prisma);
      const entry = await prisma.auditLog.create({
        data: {
          deviceId: device.id,
          actor: 'admin',
          action: 'device.provision',
          after: { ok: true },
        },
      });

      await prisma.device.delete({ where: { id: device.id } });

      const saved = await prisma.auditLog.findUniqueOrThrow({ where: { id: entry.id } });
      expect(saved.deviceId).toBeNull();
      expect(saved.action).toBe('device.provision');

      await prisma.auditLog.delete({ where: { id: entry.id } });
    });
  });

  describe('indices que Prisma no conoce (ADR 0014)', () => {
    it('siguen existiendo en la base', async () => {
      const rows = await prisma.$queryRaw<Array<{ indexname: string }>>`
        SELECT indexname FROM pg_indexes
        WHERE schemaname = 'public'
          AND indexname IN ('alarm_active_slot_key', 'pairing_pending_contact_key', 'pairing_pending_device_key')
      `;

      expect(rows.map((row) => row.indexname).sort()).toEqual([
        'alarm_active_slot_key',
        'pairing_pending_contact_key',
        'pairing_pending_device_key',
      ]);
    });

    it('los CHECK siguen existiendo en la base', async () => {
      const rows = await prisma.$queryRaw<Array<{ conname: string }>>`
        SELECT conname FROM pg_constraint WHERE contype = 'c' AND connamespace = 'public'::regnamespace
      `;
      const names = rows.map((row) => row.conname);

      for (const expected of [
        'alarm_days_of_week_range',
        'alarm_frequency_anchor',
        'alarm_pill_label_not_blank',
        'alarm_quantity_positive',
        'alarm_local_id_positive',
        'device_next_local_id_positive',
        'device_alarms_version_non_negative',
        'device_code_format',
        'alarm_occurrence_missed_source_consistency',
        'notification_attempts_non_negative',
        'notification_ttl_positive',
      ]) {
        expect(names).toContain(expected);
      }
    });
  });

  it('el codigo generado por el dominio entra en la base sin retoques', async () => {
    const code = generateDeviceCode();
    const device = await prisma.device.create({
      data: { deviceCode: code, secretEnc: randomBytes(32) },
    });
    createdDeviceIds.push(device.id);

    expect(device.deviceCode).toBe(code);
    expect(localTimeToDate('08:00').getUTCHours()).toBe(8);
  });
});
