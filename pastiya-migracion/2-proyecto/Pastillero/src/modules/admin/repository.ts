import { Prisma, type PrismaClient } from '@prisma/client';
import { DAY_MS } from '../../shared/time.js';

/**
 * Consultas del panel de administracion (spec §13) y de la retencion (§10).
 * Unico archivo del modulo con Prisma. Solo lectura salvo la retencion.
 */

export interface DeviceSummary {
  readonly id: string;
  readonly deviceCode: string;
  readonly tz: string;
  readonly alarmsVersion: number;
  readonly lastSeenAt: Date | null;
  readonly batteryMv: number | null;
  readonly fwVersion: string | null;
  readonly links: readonly LinkSummary[];
  readonly activeAlarms: number;
  /** Alguien mando el codigo y falta el boton del pastillero (spec §9); la mas nueva sin vencer. */
  readonly pendingPairing: PendingPairingSummary | null;
}

export interface PendingPairingSummary {
  readonly channel: string;
  readonly externalId: string;
  readonly role: string;
  readonly expiresAt: Date;
}

export interface LinkSummary {
  readonly id: string;
  readonly channel: string;
  readonly externalId: string;
  readonly role: string;
  readonly optinAt: Date | null;
  readonly notificationsEnabled: boolean;
  readonly lastInboundAt: Date | null;
}

export interface AlarmSummary {
  readonly localId: number;
  readonly localTime: string;
  readonly daysOfWeek: number;
  readonly period: string;
  readonly pillLabel: string;
  readonly active: boolean;
  readonly groupId: string | null;
}

export interface OccurrenceSummary {
  readonly scheduledFor: Date;
  readonly state: string;
  readonly alarmLocalId: number;
  readonly pillLabel: string;
  readonly confirmedAt: Date | null;
  readonly missedAt: Date | null;
}

export interface EventSummary {
  readonly eventId: string;
  readonly type: string;
  readonly deviceTs: Date | null;
  readonly receivedAt: Date;
  readonly processedAt: Date | null;
  readonly processError: string | null;
}

export interface NotificationSummary {
  readonly id: string;
  readonly kind: string;
  readonly channel: string;
  readonly linkId: string;
  readonly linkExternalId: string;
  readonly linkRole: string;
  readonly templateName: string | null;
  readonly deliveryStatus: string;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly errorCode: number | null;
  readonly externalMessageId: string | null;
  readonly createdAt: Date;
  readonly sentAt: Date | null;
}

export interface DeviceDetail {
  readonly device: DeviceSummary;
  readonly alarms: readonly AlarmSummary[];
  readonly occurrences: readonly OccurrenceSummary[];
  readonly events: readonly EventSummary[];
  readonly notifications: readonly NotificationSummary[];
}

export interface LookupResult {
  readonly links: readonly (LinkSummary & { readonly deviceCode: string })[];
  readonly notifications: readonly NotificationSummary[];
  readonly lastInbound: readonly {
    readonly receivedAt: Date;
    readonly processedAt: Date | null;
    readonly processError: string | null;
  }[];
}

export interface DeliveryStats {
  readonly windowHours: number;
  readonly byStatus: Readonly<Record<string, number>>;
  readonly total: number;
  readonly failedRate: number;
}

const LIMIT = 30;

export class AdminRepository {
  readonly #db: PrismaClient;

  constructor(db: PrismaClient) {
    this.#db = db;
  }

  async listDevices(now: Date): Promise<DeviceSummary[]> {
    const rows = await this.#db.device.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        links: { select: linkSelect },
        pairings: pendingPairingQuery(now),
        _count: { select: { alarms: { where: { active: true } } } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      deviceCode: row.deviceCode,
      tz: row.tz,
      alarmsVersion: row.alarmsVersion,
      lastSeenAt: row.lastSeenAt,
      batteryMv: row.batteryMv,
      fwVersion: row.fwVersion,
      links: row.links,
      activeAlarms: row._count.alarms,
      pendingPairing: row.pairings[0] ?? null,
    }));
  }

  async deviceDetail(deviceCode: string, now: Date): Promise<DeviceDetail | null> {
    const row = await this.#db.device.findUnique({
      where: { deviceCode },
      include: {
        links: { select: linkSelect },
        pairings: pendingPairingQuery(now),
        _count: { select: { alarms: { where: { active: true } } } },
      },
    });
    if (row === null) return null;
    const [alarms, occurrences, events, notifications] = await Promise.all([
      this.#db.alarm.findMany({
        where: { deviceId: row.id },
        orderBy: [{ active: 'desc' }, { localTime: 'asc' }],
        select: {
          localId: true,
          localTime: true,
          daysOfWeek: true,
          period: true,
          pillLabel: true,
          active: true,
          groupId: true,
        },
      }),
      this.#db.alarmOccurrence.findMany({
        where: { deviceId: row.id },
        orderBy: { scheduledFor: 'desc' },
        take: LIMIT,
        include: { alarm: { select: { localId: true, pillLabel: true } } },
      }),
      this.#db.deviceEvent.findMany({
        where: { deviceId: row.id },
        orderBy: { receivedAt: 'desc' },
        take: LIMIT,
      }),
      this.#db.notification.findMany({
        where: { deviceId: row.id },
        orderBy: { createdAt: 'desc' },
        take: LIMIT,
        include: { link: { select: { externalId: true, role: true } } },
      }),
    ]);
    return {
      device: {
        id: row.id,
        deviceCode: row.deviceCode,
        tz: row.tz,
        alarmsVersion: row.alarmsVersion,
        lastSeenAt: row.lastSeenAt,
        batteryMv: row.batteryMv,
        fwVersion: row.fwVersion,
        links: row.links,
        activeAlarms: row._count.alarms,
        pendingPairing: row.pairings[0] ?? null,
      },
      alarms: alarms.map((a) => ({ ...a, localTime: timeOf(a.localTime) })),
      occurrences: occurrences.map((o) => ({
        scheduledFor: o.scheduledFor,
        state: o.state,
        alarmLocalId: o.alarm.localId,
        pillLabel: o.alarm.pillLabel,
        confirmedAt: o.confirmedAt,
        missedAt: o.missedAt,
      })),
      events: events.map((e) => ({
        eventId: e.eventId,
        type: e.type,
        deviceTs: e.deviceTs,
        receivedAt: e.receivedAt,
        processedAt: e.processedAt,
        processError: e.processError,
      })),
      notifications: notifications.map(toNotificationSummary),
    };
  }

  /** "No me llego": por numero exacto o por los ultimos digitos (>= 4). */
  async lookupByExternalId(query: string): Promise<LookupResult> {
    const links = await this.#db.channelLink.findMany({
      where: { externalId: { endsWith: query } },
      select: { ...linkSelect, device: { select: { deviceCode: true } } },
      take: 10,
    });
    const linkIds = links.map((l) => l.id);
    const [notifications, lastInbound] = await Promise.all([
      this.#db.notification.findMany({
        where: { linkId: { in: linkIds } },
        orderBy: { createdAt: 'desc' },
        take: LIMIT,
        include: { link: { select: { externalId: true, role: true } } },
      }),
      this.#db.inboundMessage.findMany({
        where: { externalChatId: { endsWith: query } },
        orderBy: { receivedAt: 'desc' },
        take: 10,
        select: { receivedAt: true, processedAt: true, processError: true },
      }),
    ]);
    return {
      links: links.map(({ device, ...link }) => ({ ...link, deviceCode: device.deviceCode })),
      notifications: notifications.map(toNotificationSummary),
      lastInbound,
    };
  }

  async deliveryStats(now: Date, windowHours = 24): Promise<DeliveryStats> {
    const since = new Date(now.getTime() - (windowHours * DAY_MS) / 24);
    const groups = await this.#db.notification.groupBy({
      by: ['deliveryStatus'],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    });
    const byStatus: Record<string, number> = {};
    let total = 0;
    for (const group of groups) {
      byStatus[group.deliveryStatus] = group._count._all;
      total += group._count._all;
    }
    const finished = total - (byStatus['queued'] ?? 0);
    return {
      windowHours,
      byStatus,
      total,
      failedRate: finished === 0 ? 0 : (byStatus['failed'] ?? 0) / finished,
    };
  }

  async eventStats(now: Date, windowHours = 24): Promise<Record<string, number>> {
    const since = new Date(now.getTime() - (windowHours * DAY_MS) / 24);
    const groups = await this.#db.deviceEvent.groupBy({
      by: ['type'],
      where: { receivedAt: { gte: since } },
      _count: { _all: true },
    });
    return Object.fromEntries(groups.map((g) => [g.type, g._count._all]));
  }

  // --- retencion (spec §10) ------------------------------------------------------------------

  async purge(
    now: Date,
    days: {
      readonly events: number;
      readonly occurrences: number;
      readonly inboundRaw: number;
      readonly nonces: number;
    },
  ): Promise<Record<string, number>> {
    const before = (d: number) => new Date(now.getTime() - d * DAY_MS);
    const [events, occurrences, inboundRaw, nonces, pairings] = await Promise.all([
      this.#db.deviceEvent.deleteMany({
        where: { receivedAt: { lt: before(days.events) }, processedAt: { not: null } },
      }),
      this.#db.alarmOccurrence.deleteMany({
        where: {
          scheduledFor: { lt: before(days.occurrences) },
          state: { in: ['confirmed', 'confirmed_late', 'missed', 'unknown'] },
        },
      }),
      this.#db.inboundMessage.updateMany({
        where: {
          receivedAt: { lt: before(days.inboundRaw) },
          NOT: { raw: { equals: Prisma.DbNull } },
        },
        data: { raw: Prisma.DbNull },
      }),
      this.#db.deviceNonce.deleteMany({ where: { seenAt: { lt: before(days.nonces) } } }),
      this.#db.pairing.deleteMany({
        where: { status: { not: 'pending' }, updatedAt: { lt: before(30) } },
      }),
    ]);
    return {
      device_event: events.count,
      alarm_occurrence: occurrences.count,
      inbound_message_raw: inboundRaw.count,
      device_nonce: nonces.count,
      pairing: pairings.count,
    };
  }
}

/** La vinculacion pendiente mas nueva que no vencio (spec §9: 10 min para el boton). */
function pendingPairingQuery(now: Date) {
  return {
    where: { status: 'pending' as const, expiresAt: { gt: now } },
    orderBy: { createdAt: 'desc' as const },
    take: 1,
    select: { channel: true, externalId: true, role: true, expiresAt: true },
  };
}

const linkSelect = {
  id: true,
  channel: true,
  externalId: true,
  role: true,
  optinAt: true,
  notificationsEnabled: true,
  lastInboundAt: true,
} as const;

function timeOf(value: Date): string {
  return value.toISOString().slice(11, 16);
}

function toNotificationSummary(n: {
  id: string;
  kind: string;
  channel: string;
  linkId: string;
  templateName: string | null;
  deliveryStatus: string;
  attempts: number;
  lastError: string | null;
  errorCode: number | null;
  externalMessageId: string | null;
  createdAt: Date;
  sentAt: Date | null;
  link: { externalId: string; role: string };
}): NotificationSummary {
  return {
    id: n.id,
    kind: n.kind,
    channel: n.channel,
    linkId: n.linkId,
    linkExternalId: n.link.externalId,
    linkRole: n.link.role,
    templateName: n.templateName,
    deliveryStatus: n.deliveryStatus,
    attempts: n.attempts,
    lastError: n.lastError,
    errorCode: n.errorCode,
    externalMessageId: n.externalMessageId,
    createdAt: n.createdAt,
    sentAt: n.sentAt,
  };
}
