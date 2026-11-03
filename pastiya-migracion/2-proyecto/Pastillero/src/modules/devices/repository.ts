import { Buffer } from 'node:buffer';
import { Prisma, type PrismaClient } from '@prisma/client';
import { dateToLocalTime, localTimeToDate } from '../../shared/time.js';
import type { Alarm, AlarmCreatedBy, AlarmFrequency, AlarmPeriod } from '../alarms/types.js';

/**
 * Acceso a datos de dispositivos y alarmas. Es el unico archivo del modulo que
 * conoce Prisma; los servicios reciben esta interfaz y el dominio ni la ve.
 */

export interface DeviceRecord {
  readonly id: string;
  readonly deviceCode: string;
  /** Secreto HMAC cifrado. Se descifra solo en el momento de verificar una firma. */
  readonly secretEnc: Buffer;
  readonly alarmsVersion: number;
  readonly nextLocalId: number;
  readonly tz: string;
  readonly lastSeenAt: Date | null;
  readonly batteryMv: number | null;
  readonly fwVersion: string | null;
  /** `down_notified_at`, `battery_notified_at` (spec §4). */
  readonly flags: DeviceFlags;
}

export interface DeviceFlags {
  readonly downNotifiedAt?: string;
}

export interface NewDeviceRow {
  readonly deviceCode: string;
  readonly secretEnc: Buffer;
  readonly tz: string;
}

export interface SyncUpdate {
  readonly at: Date;
  readonly batteryMv?: number;
  readonly fwVersion?: string;
}

export interface NewEventRow {
  readonly eventId: string;
  readonly deviceId: string;
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly deviceTs: Date;
  readonly receivedAt: Date;
}

export interface NewAlarmRow {
  readonly localId: number;
  readonly provisionalId: number | null;
  readonly localTime: string;
  readonly daysOfWeek: number;
  readonly period: AlarmPeriod;
  readonly pillLabel: string;
  readonly quantity: number | null;
  readonly groupId: string | null;
  readonly frequency: AlarmFrequency;
  readonly anchorDate: Date | null;
  readonly active: boolean;
  readonly createdBy: AlarmCreatedBy;
}

export interface AlarmPatch {
  readonly localTime?: string;
  readonly daysOfWeek?: number;
  readonly period?: AlarmPeriod;
  readonly pillLabel?: string;
  readonly active?: boolean;
}

export interface AuditEntry {
  readonly deviceId: string;
  readonly actor: 'device' | 'bot' | 'admin' | 'system';
  readonly action: string;
  readonly before?: Readonly<Record<string, unknown>> | null;
  readonly after?: Readonly<Record<string, unknown>> | null;
  readonly at: Date;
}

export interface DeviceRepository {
  findByCode(deviceCode: string): Promise<DeviceRecord | null>;
  findById(id: string): Promise<DeviceRecord | null>;
  createDevice(row: NewDeviceRow): Promise<DeviceRecord>;
  recordSync(deviceId: string, update: SyncUpdate): Promise<void>;
  /** `false` si el nonce ya se vio para ese pastillero (replay). Fuera de transaccion. */
  registerNonce(deviceId: string, nonce: string, seenAt: Date): Promise<boolean>;
  /** Rate limit por Postgres (ADR 0023): cada request autenticado dejo un nonce. */
  countNoncesSince(deviceCode: string, since: Date): Promise<number>;
  oldestNonceSince(deviceCode: string, since: Date): Promise<Date | null>;
  listAlarms(deviceId: string): Promise<Alarm[]>;
  /** `false` si el `event_id` ya existia: ON CONFLICT DO NOTHING. */
  insertEvent(row: NewEventRow): Promise<boolean>;
  createAlarms(deviceId: string, rows: readonly NewAlarmRow[]): Promise<void>;
  updateAlarm(deviceId: string, localId: number, patch: AlarmPatch): Promise<void>;
  deactivateAlarms(deviceId: string, localIds: readonly number[]): Promise<void>;
  /** Libera el alias provisorio (ADR 0027): de esas alarmas, o de todas si no se pasan. */
  clearProvisionalIds(deviceId: string, localIds?: readonly number[]): Promise<void>;
  /** Sube `alarms_version` (y opcionalmente el contador de ids) y devuelve la version nueva. */
  bumpAlarmsVersion(deviceId: string, nextLocalId?: number): Promise<number>;
  updateBattery(deviceId: string, batteryMv: number): Promise<void>;
  updateFirmware(deviceId: string, fwVersion: string): Promise<void>;
  audit(entry: AuditEntry): Promise<void>;
  setFlags(deviceId: string, flags: DeviceFlags): Promise<void>;
  /** Corre `fn` en una transaccion con un repositorio atado a ella. */
  transaction<T>(fn: (repo: DeviceRepository) => Promise<T>): Promise<T>;
}

type Db = PrismaClient | Prisma.TransactionClient;

const deviceSelect = {
  id: true,
  deviceCode: true,
  secretEnc: true,
  alarmsVersion: true,
  nextLocalId: true,
  tz: true,
  lastSeenAt: true,
  batteryMv: true,
  fwVersion: true,
  flags: true,
} satisfies Prisma.DeviceSelect;

type DeviceRow = Prisma.DeviceGetPayload<{ select: typeof deviceSelect }>;

function toDeviceRecord(row: DeviceRow): DeviceRecord {
  const flags = (
    row.flags !== null && typeof row.flags === 'object' && !Array.isArray(row.flags)
      ? row.flags
      : {}
  ) as DeviceFlags;
  return { ...row, secretEnc: Buffer.from(row.secretEnc), flags };
}

function toDomainAlarm(row: Prisma.AlarmGetPayload<object>): Alarm {
  return {
    localId: row.localId,
    provisionalId: row.provisionalId,
    groupId: row.groupId,
    localTime: dateToLocalTime(row.localTime),
    daysOfWeek: row.daysOfWeek,
    frequency: row.frequency,
    anchorDate: row.anchorDate,
    period: row.period,
    pillLabel: row.pillLabel,
    quantity: row.quantity,
    active: row.active,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export class PrismaDeviceRepository implements DeviceRepository {
  readonly #db: Db;
  readonly #root: PrismaClient | null;

  constructor(db: PrismaClient | Prisma.TransactionClient, root: PrismaClient | null = null) {
    this.#db = db;
    this.#root = root ?? ('$transaction' in db ? db : null);
  }

  async findByCode(deviceCode: string): Promise<DeviceRecord | null> {
    const row = await this.#db.device.findUnique({ where: { deviceCode }, select: deviceSelect });
    return row === null ? null : toDeviceRecord(row);
  }

  async findById(id: string): Promise<DeviceRecord | null> {
    const row = await this.#db.device.findUnique({ where: { id }, select: deviceSelect });
    return row === null ? null : toDeviceRecord(row);
  }

  async createDevice(row: NewDeviceRow): Promise<DeviceRecord> {
    const created = await this.#db.device.create({
      data: { ...row, secretEnc: new Uint8Array(row.secretEnc) },
      select: deviceSelect,
    });
    return toDeviceRecord(created);
  }

  async recordSync(deviceId: string, update: SyncUpdate): Promise<void> {
    await this.#db.device.update({
      where: { id: deviceId },
      data: {
        lastSeenAt: update.at,
        ...(update.batteryMv !== undefined ? { batteryMv: update.batteryMv } : {}),
        ...(update.fwVersion !== undefined ? { fwVersion: update.fwVersion } : {}),
      },
    });
  }

  async registerNonce(deviceId: string, nonce: string, seenAt: Date): Promise<boolean> {
    try {
      await this.#db.deviceNonce.create({ data: { deviceId, nonce, seenAt } });
      return true;
    } catch (error) {
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }

  async countNoncesSince(deviceCode: string, since: Date): Promise<number> {
    return this.#db.deviceNonce.count({
      where: { device: { deviceCode }, seenAt: { gt: since } },
    });
  }

  async oldestNonceSince(deviceCode: string, since: Date): Promise<Date | null> {
    const row = await this.#db.deviceNonce.findFirst({
      where: { device: { deviceCode }, seenAt: { gt: since } },
      orderBy: { seenAt: 'asc' },
      select: { seenAt: true },
    });
    return row?.seenAt ?? null;
  }

  async listAlarms(deviceId: string): Promise<Alarm[]> {
    const rows = await this.#db.alarm.findMany({
      where: { deviceId },
      orderBy: { localId: 'asc' },
    });
    return rows.map(toDomainAlarm);
  }

  async insertEvent(row: NewEventRow): Promise<boolean> {
    const result = await this.#db.deviceEvent.createMany({
      data: [{ ...row, payload: row.payload as Prisma.InputJsonObject }],
      skipDuplicates: true,
    });
    return result.count === 1;
  }

  async createAlarms(deviceId: string, rows: readonly NewAlarmRow[]): Promise<void> {
    if (rows.length === 0) return;
    await this.#db.alarm.createMany({
      data: rows.map((row) => ({
        deviceId,
        localId: row.localId,
        provisionalId: row.provisionalId,
        localTime: localTimeToDate(row.localTime),
        daysOfWeek: row.daysOfWeek,
        period: row.period,
        pillLabel: row.pillLabel,
        quantity: row.quantity,
        groupId: row.groupId,
        frequency: row.frequency,
        anchorDate: row.anchorDate,
        active: row.active,
        createdBy: row.createdBy,
      })),
    });
  }

  async updateAlarm(deviceId: string, localId: number, patch: AlarmPatch): Promise<void> {
    await this.#db.alarm.update({
      where: { deviceId_localId: { deviceId, localId } },
      data: {
        ...(patch.localTime !== undefined ? { localTime: localTimeToDate(patch.localTime) } : {}),
        ...(patch.daysOfWeek !== undefined ? { daysOfWeek: patch.daysOfWeek } : {}),
        ...(patch.period !== undefined ? { period: patch.period } : {}),
        ...(patch.pillLabel !== undefined ? { pillLabel: patch.pillLabel } : {}),
        ...(patch.active !== undefined ? { active: patch.active } : {}),
      },
    });
  }

  async deactivateAlarms(deviceId: string, localIds: readonly number[]): Promise<void> {
    if (localIds.length === 0) return;
    await this.#db.alarm.updateMany({
      where: { deviceId, localId: { in: [...localIds] } },
      data: { active: false },
    });
  }

  async clearProvisionalIds(deviceId: string, localIds?: readonly number[]): Promise<void> {
    if (localIds !== undefined && localIds.length === 0) return;
    await this.#db.alarm.updateMany({
      where: {
        deviceId,
        provisionalId: { not: null },
        ...(localIds !== undefined ? { localId: { in: [...localIds] } } : {}),
      },
      data: { provisionalId: null },
    });
  }

  async bumpAlarmsVersion(deviceId: string, nextLocalId?: number): Promise<number> {
    const updated = await this.#db.device.update({
      where: { id: deviceId },
      data: {
        alarmsVersion: { increment: 1 },
        ...(nextLocalId !== undefined ? { nextLocalId } : {}),
      },
      select: { alarmsVersion: true },
    });
    return updated.alarmsVersion;
  }

  async updateBattery(deviceId: string, batteryMv: number): Promise<void> {
    await this.#db.device.update({ where: { id: deviceId }, data: { batteryMv } });
  }

  async updateFirmware(deviceId: string, fwVersion: string): Promise<void> {
    await this.#db.device.update({ where: { id: deviceId }, data: { fwVersion } });
  }

  async audit(entry: AuditEntry): Promise<void> {
    await this.#db.auditLog.create({
      data: {
        deviceId: entry.deviceId,
        actor: entry.actor,
        action: entry.action,
        before: (entry.before ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        after: (entry.after ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        at: entry.at,
      },
    });
  }

  async setFlags(deviceId: string, flags: DeviceFlags): Promise<void> {
    await this.#db.device.update({
      where: { id: deviceId },
      data: { flags: flags as Prisma.InputJsonObject },
    });
  }

  async transaction<T>(fn: (repo: DeviceRepository) => Promise<T>): Promise<T> {
    if (this.#root === null) {
      // Ya estamos dentro de una transaccion: se reutiliza.
      return fn(this);
    }
    return this.#root.$transaction((tx) => fn(new PrismaDeviceRepository(tx, null)));
  }
}
