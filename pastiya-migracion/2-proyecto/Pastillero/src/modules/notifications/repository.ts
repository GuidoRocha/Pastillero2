import { Prisma } from '@prisma/client';
import type { Db } from '../../shared/prisma.js';
import type { NotificationIntent } from './routing.js';

/**
 * Outbox de notificaciones (spec §8): acceso a datos. Unico archivo del modulo con Prisma.
 */

export type DeliveryStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'expired';

export interface NotificationPayload {
  readonly text: string;
  readonly vars: Readonly<Record<string, string>>;
  /** Botones (hasta 3): consentimiento y flujos guiados que salen por el outbox. */
  readonly buttons?: readonly { readonly id: string; readonly title: string }[];
}

export interface NewNotificationRow {
  readonly dedupeKey: string;
  readonly kind: NotificationIntent | 'consent' | 'welcome';
  readonly deviceId: string;
  readonly linkId: string;
  readonly occurrenceId: string | null;
  readonly channel: 'telegram' | 'whatsapp' | 'fake';
  readonly templateName: string;
  readonly payload: NotificationPayload;
  readonly ttlSeconds: number;
  readonly createdAt: Date;
}

export interface NotificationRow {
  readonly id: string;
  readonly dedupeKey: string;
  /** Incluye `welcome` y `consent` (etapa 3), que no son intents del routing. */
  readonly kind: string;
  readonly deviceId: string;
  readonly linkId: string;
  readonly occurrenceId: string | null;
  readonly channel: 'telegram' | 'whatsapp' | 'fake';
  readonly templateName: string | null;
  readonly payload: NotificationPayload;
  readonly deliveryStatus: DeliveryStatus;
  readonly ttlSeconds: number;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly sentAt: Date | null;
  readonly createdAt: Date;
  readonly link: {
    readonly id: string;
    readonly channel: 'telegram' | 'whatsapp' | 'fake';
    readonly externalId: string;
    /** Ventana de 24 h de WhatsApp (spec §8). */
    readonly lastInboundAt: Date | null;
  };
}

export interface NotificationRepository {
  /**
   * Inserta con ON CONFLICT (dedupe_key) DO NOTHING y devuelve los ids de las que
   * entraron. Un reintento del mismo efecto no encola dos veces.
   */
  insertMany(rows: readonly NewNotificationRow[]): Promise<string[]>;
  findById(id: string): Promise<NotificationRow | null>;
  markSent(id: string, externalMessageId: string | null, at: Date): Promise<void>;
  markAttemptFailed(id: string, attempts: number, error: string, final: boolean): Promise<void>;
  markExpired(id: string, error: string): Promise<void>;
  /** Links que recibieron una notificacion de ese tipo para esa ocurrencia (para `late_confirmed`). */
  recipientsOf(occurrenceId: string, kind: NotificationIntent): Promise<string[]>;
  /** Para los webhooks de estado de WhatsApp (`wamid`). */
  findByExternalMessageId(externalMessageId: string): Promise<NotificationRow | null>;
  updateDeliveryStatus(
    id: string,
    status: DeliveryStatus,
    error: DeliveryError | null,
    errorText: string | null,
  ): Promise<void>;
}

/** Error definitivo que reporto el canal (webhook `failed`). */
export interface DeliveryError {
  readonly code: number;
  readonly subcode: number | null;
  readonly fbtraceId: string | null;
}

const LINK_SELECT = { id: true, channel: true, externalId: true, lastInboundAt: true } as const;

function toRow(
  row: Omit<NotificationRow, 'payload' | 'link'> & {
    payload: unknown;
    link: {
      id: string;
      channel: NotificationRow['channel'];
      externalId: string;
      lastInboundAt: Date | null;
    };
  },
): NotificationRow {
  const payload = row.payload as Partial<NotificationPayload>;
  return {
    ...row,
    payload: {
      text: payload.text ?? '',
      vars: payload.vars ?? {},
      ...(payload.buttons !== undefined ? { buttons: payload.buttons } : {}),
    },
  };
}

export class PrismaNotificationRepository implements NotificationRepository {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  async insertMany(rows: readonly NewNotificationRow[]): Promise<string[]> {
    const ids: string[] = [];
    for (const row of rows) {
      const inserted = await this.#db.$queryRaw<Array<{ id: string }>>`
        INSERT INTO "notification"
          ("id", "dedupe_key", "kind", "device_id", "link_id", "occurrence_id", "channel",
           "template_name", "payload", "delivery_status", "ttl_seconds", "attempts", "created_at", "updated_at")
        VALUES
          (gen_random_uuid(), ${row.dedupeKey}, ${row.kind}::"NotificationKind", ${row.deviceId}::uuid, ${row.linkId}::uuid,
           ${row.occurrenceId}::uuid, ${row.channel}::"Channel", ${row.templateName}, ${JSON.stringify(row.payload)}::jsonb,
           'queued', ${row.ttlSeconds}, 0, ${row.createdAt}, ${row.createdAt})
        ON CONFLICT ("dedupe_key") DO NOTHING
        RETURNING "id"
      `;
      const first = inserted[0];
      if (first !== undefined) ids.push(first.id);
    }
    return ids;
  }

  async findById(id: string): Promise<NotificationRow | null> {
    const row = await this.#db.notification.findUnique({
      where: { id },
      include: { link: { select: LINK_SELECT } },
    });
    return row === null ? null : toRow(row);
  }

  async findByExternalMessageId(externalMessageId: string): Promise<NotificationRow | null> {
    const row = await this.#db.notification.findFirst({
      where: { externalMessageId },
      include: { link: { select: LINK_SELECT } },
    });
    return row === null ? null : toRow(row);
  }

  async updateDeliveryStatus(
    id: string,
    status: DeliveryStatus,
    error: DeliveryError | null,
    errorText: string | null,
  ): Promise<void> {
    await this.#db.notification.update({
      where: { id },
      data: {
        deliveryStatus: status,
        ...(error !== null
          ? {
              errorCode: error.code,
              errorSubcode: error.subcode,
              errorFbtraceId: error.fbtraceId,
              lastError: errorText?.slice(0, 500) ?? null,
            }
          : {}),
      },
    });
  }

  async markSent(id: string, externalMessageId: string | null, at: Date): Promise<void> {
    await this.#db.notification.update({
      where: { id },
      data: {
        deliveryStatus: 'sent',
        externalMessageId,
        sentAt: at,
        attempts: { increment: 1 },
        lastError: null,
      },
    });
  }

  async markAttemptFailed(
    id: string,
    attempts: number,
    error: string,
    final: boolean,
  ): Promise<void> {
    await this.#db.notification.update({
      where: { id },
      data: {
        attempts,
        lastError: error.slice(0, 500),
        ...(final ? { deliveryStatus: 'failed' } : {}),
      },
    });
  }

  async markExpired(id: string, error: string): Promise<void> {
    await this.#db.notification.update({
      where: { id },
      data: { deliveryStatus: 'expired', lastError: error },
    });
  }

  /**
   * ADR 0029: el codigo del pastillero y cuales de esos links estan en un chat con
   * mas de un pastillero (a esos el aviso les dice de cual se trata).
   */
  async chatContext(
    deviceId: string,
    linkIds: readonly string[],
  ): Promise<{ deviceCode: string | null; multiDeviceLinkIds: ReadonlySet<string> }> {
    const device = await this.#db.device.findUnique({
      where: { id: deviceId },
      select: { deviceCode: true },
    });
    const links = await this.#db.channelLink.findMany({
      where: { id: { in: [...linkIds] } },
      select: { id: true, channel: true, externalId: true },
    });
    const multi = new Set<string>();
    for (const link of links) {
      const count = await this.#db.channelLink.count({
        where: { channel: link.channel, externalId: link.externalId },
      });
      if (count > 1) multi.add(link.id);
    }
    return { deviceCode: device?.deviceCode ?? null, multiDeviceLinkIds: multi };
  }

  async recipientsOf(occurrenceId: string, kind: NotificationIntent): Promise<string[]> {
    const rows = await this.#db.notification.findMany({
      where: {
        occurrenceId,
        kind,
        deliveryStatus: { in: ['queued', 'sent', 'delivered', 'read'] },
      },
      select: { linkId: true },
    });
    return rows.map((row) => row.linkId);
  }
}

export { Prisma };
