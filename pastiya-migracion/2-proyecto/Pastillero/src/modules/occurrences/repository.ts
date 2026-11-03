import { Prisma } from '@prisma/client';
import type { Db } from '../../shared/prisma.js';
import { dateToLocalTime, type LocalTime } from '../../shared/time.js';
import type { OutboxLink } from '../notifications/outbox.js';
import type { PlannableAlarm } from './planner.js';
import type { MissedSource, OccurrencePatch, OccurrenceState } from './state-machine.js';

/**
 * Acceso a datos de ocurrencias (spec §6). Unico archivo del modulo con Prisma.
 */

export interface OccurrenceRow {
  readonly id: string;
  readonly alarmId: string;
  readonly deviceId: string;
  readonly scheduledFor: Date;
  readonly state: OccurrenceState;
  readonly alarmStartedAt: Date | null;
  readonly missedAt: Date | null;
  readonly missedSource: MissedSource | null;
  readonly confirmedAt: Date | null;
}

export interface AlarmForOccurrence {
  readonly id: string;
  readonly localId: number;
  readonly localTime: LocalTime;
  readonly pillLabel: string;
  readonly active: boolean;
}

export interface DeviceForOccurrence {
  readonly id: string;
  readonly deviceCode: string;
  readonly tz: string;
}

export interface PlannableDeviceAlarms {
  readonly device: DeviceForOccurrence;
  readonly alarms: readonly PlannableAlarm[];
}

export interface OccurrenceRepository {
  findAlarm(deviceId: string, localId: number): Promise<AlarmForOccurrence | null>;
  findAlarmById(alarmId: string): Promise<AlarmForOccurrence | null>;
  findDevice(deviceId: string): Promise<DeviceForOccurrence | null>;
  /** Ocurrencias de la alarma cerca de `ts` (la ventana de matching la aplica el dominio). */
  listAround(alarmId: string, ts: Date, windowMs: number): Promise<OccurrenceRow[]>;
  /** Crea o devuelve la existente para (alarma, instante): ON CONFLICT DO NOTHING + relectura. */
  ensure(
    alarmId: string,
    deviceId: string,
    scheduledFor: Date,
  ): Promise<{ row: OccurrenceRow; created: boolean }>;
  /** `SELECT ... FOR UPDATE`: quien la procesa la tiene bloqueada hasta el commit. */
  lock(id: string): Promise<OccurrenceRow | null>;
  update(id: string, state: OccurrenceState, patch: OccurrencePatch): Promise<void>;
  /** Inserta las planificadas que no existan y devuelve las nuevas. */
  insertScheduled(
    rows: readonly { alarmId: string; deviceId: string; scheduledFor: Date }[],
  ): Promise<OccurrenceRow[]>;
  /** Borra las `scheduled` futuras del pastillero: se van a replanificar. */
  deleteFutureScheduled(deviceId: string, after: Date): Promise<number>;
  listLinks(deviceId: string): Promise<OutboxLink[]>;
  /** Todos los pastilleros con sus alarmas activas, para el planner. */
  listPlannable(deviceId?: string): Promise<PlannableDeviceAlarms[]>;
}

function toRow(row: {
  id: string;
  alarmId: string;
  deviceId: string;
  scheduledFor: Date;
  state: OccurrenceState;
  alarmStartedAt: Date | null;
  missedAt: Date | null;
  missedSource: MissedSource | null;
  confirmedAt: Date | null;
}): OccurrenceRow {
  return {
    id: row.id,
    alarmId: row.alarmId,
    deviceId: row.deviceId,
    scheduledFor: row.scheduledFor,
    state: row.state,
    alarmStartedAt: row.alarmStartedAt,
    missedAt: row.missedAt,
    missedSource: row.missedSource,
    confirmedAt: row.confirmedAt,
  };
}

interface RawRow {
  id: string;
  alarm_id: string;
  device_id: string;
  scheduled_for: Date;
  state: OccurrenceState;
  alarm_started_at: Date | null;
  missed_at: Date | null;
  missed_source: MissedSource | null;
  confirmed_at: Date | null;
}

function fromRaw(row: RawRow): OccurrenceRow {
  return {
    id: row.id,
    alarmId: row.alarm_id,
    deviceId: row.device_id,
    scheduledFor: row.scheduled_for,
    state: row.state,
    alarmStartedAt: row.alarm_started_at,
    missedAt: row.missed_at,
    missedSource: row.missed_source,
    confirmedAt: row.confirmed_at,
  };
}

const RAW_COLUMNS = Prisma.sql`"id", "alarm_id", "device_id", "scheduled_for", "state", "alarm_started_at", "missed_at", "missed_source", "confirmed_at"`;

export class PrismaOccurrenceRepository implements OccurrenceRepository {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  /** Por `local_id` o, si el pastillero todavia no sincronizo, por el provisorio (ADR 0020). */
  async findAlarm(deviceId: string, localId: number): Promise<AlarmForOccurrence | null> {
    const select = { id: true, localId: true, localTime: true, pillLabel: true, active: true };
    const row =
      (await this.#db.alarm.findUnique({
        where: { deviceId_localId: { deviceId, localId } },
        select,
      })) ??
      (await this.#db.alarm.findFirst({
        where: { deviceId, provisionalId: localId, active: true },
        select,
      }));
    return row === null ? null : { ...row, localTime: dateToLocalTime(row.localTime) };
  }

  async findAlarmById(alarmId: string): Promise<AlarmForOccurrence | null> {
    const row = await this.#db.alarm.findUnique({
      where: { id: alarmId },
      select: { id: true, localId: true, localTime: true, pillLabel: true, active: true },
    });
    return row === null ? null : { ...row, localTime: dateToLocalTime(row.localTime) };
  }

  async findDevice(deviceId: string): Promise<DeviceForOccurrence | null> {
    return this.#db.device.findUnique({
      where: { id: deviceId },
      select: { id: true, deviceCode: true, tz: true },
    });
  }

  async listAround(alarmId: string, ts: Date, windowMs: number): Promise<OccurrenceRow[]> {
    const rows = await this.#db.alarmOccurrence.findMany({
      where: {
        alarmId,
        scheduledFor: {
          gte: new Date(ts.getTime() - windowMs),
          lte: new Date(ts.getTime() + windowMs),
        },
      },
    });
    return rows.map(toRow);
  }

  async ensure(
    alarmId: string,
    deviceId: string,
    scheduledFor: Date,
  ): Promise<{ row: OccurrenceRow; created: boolean }> {
    const inserted = await this.#db.$queryRaw<RawRow[]>`
      INSERT INTO "alarm_occurrence" ("id", "alarm_id", "device_id", "scheduled_for", "state", "created_at", "updated_at")
      VALUES (gen_random_uuid(), ${alarmId}::uuid, ${deviceId}::uuid, ${scheduledFor}, 'scheduled', now(), now())
      ON CONFLICT ("alarm_id", "scheduled_for") DO NOTHING
      RETURNING ${RAW_COLUMNS}
    `;
    const first = inserted[0];
    if (first !== undefined) return { row: fromRaw(first), created: true };

    const existing = await this.#db.$queryRaw<RawRow[]>`
      SELECT ${RAW_COLUMNS} FROM "alarm_occurrence"
      WHERE "alarm_id" = ${alarmId}::uuid AND "scheduled_for" = ${scheduledFor}
      FOR UPDATE
    `;
    const row = existing[0];
    if (row === undefined) throw new Error('ensure: la ocurrencia no se pudo ni crear ni leer');
    return { row: fromRaw(row), created: false };
  }

  async lock(id: string): Promise<OccurrenceRow | null> {
    const rows = await this.#db.$queryRaw<RawRow[]>`
      SELECT ${RAW_COLUMNS} FROM "alarm_occurrence" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    const row = rows[0];
    return row === undefined ? null : fromRaw(row);
  }

  async update(id: string, state: OccurrenceState, patch: OccurrencePatch): Promise<void> {
    await this.#db.alarmOccurrence.update({
      where: { id },
      data: {
        state,
        ...(patch.alarmStartedAt !== undefined ? { alarmStartedAt: patch.alarmStartedAt } : {}),
        ...(patch.missedAt !== undefined ? { missedAt: patch.missedAt } : {}),
        ...(patch.missedSource !== undefined ? { missedSource: patch.missedSource } : {}),
        ...(patch.confirmedAt !== undefined ? { confirmedAt: patch.confirmedAt } : {}),
      },
    });
  }

  async insertScheduled(
    rows: readonly { alarmId: string; deviceId: string; scheduledFor: Date }[],
  ): Promise<OccurrenceRow[]> {
    const created: OccurrenceRow[] = [];
    for (const row of rows) {
      const inserted = await this.#db.$queryRaw<RawRow[]>`
        INSERT INTO "alarm_occurrence" ("id", "alarm_id", "device_id", "scheduled_for", "state", "created_at", "updated_at")
        VALUES (gen_random_uuid(), ${row.alarmId}::uuid, ${row.deviceId}::uuid, ${row.scheduledFor}, 'scheduled', now(), now())
        ON CONFLICT ("alarm_id", "scheduled_for") DO NOTHING
        RETURNING ${RAW_COLUMNS}
      `;
      const first = inserted[0];
      if (first !== undefined) created.push(fromRaw(first));
    }
    return created;
  }

  async deleteFutureScheduled(deviceId: string, after: Date): Promise<number> {
    const result = await this.#db.alarmOccurrence.deleteMany({
      where: { deviceId, state: 'scheduled', scheduledFor: { gt: after } },
    });
    return result.count;
  }

  async listLinks(deviceId: string): Promise<OutboxLink[]> {
    return this.#db.channelLink.findMany({
      where: { deviceId },
      select: {
        id: true,
        role: true,
        channel: true,
        notificationsEnabled: true,
        notifyRinging: true,
        notifyConfirmed: true,
        optinAt: true,
      },
    });
  }

  async listPlannable(deviceId?: string): Promise<PlannableDeviceAlarms[]> {
    const devices = await this.#db.device.findMany({
      where: deviceId !== undefined ? { id: deviceId } : {},
      select: {
        id: true,
        deviceCode: true,
        tz: true,
        alarms: {
          where: { active: true },
          select: { id: true, localTime: true, daysOfWeek: true, frequency: true, active: true },
        },
      },
    });
    return devices.map((device) => ({
      device: { id: device.id, deviceCode: device.deviceCode, tz: device.tz },
      alarms: device.alarms.map((alarm) => ({
        ...alarm,
        localTime: dateToLocalTime(alarm.localTime),
      })),
    }));
  }
}
