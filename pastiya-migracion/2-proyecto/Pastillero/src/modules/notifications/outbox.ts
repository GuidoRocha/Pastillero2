import type { JobQueue, TransactionLike } from '../../shared/jobs.js';
import type { Db } from '../../shared/prisma.js';
import { sha256Hex } from '../../shared/crypto.js';
import { texts } from '../../texts/es-AR.js';
import { PrismaNotificationRepository, type NewNotificationRow } from './repository.js';
import {
  dedupeKeyFor,
  routeIntent,
  TEMPLATE_NAMES,
  ttlSecondsFor,
  type NotificationIntent,
  type RoutableLink,
} from './routing.js';

/**
 * Escritura en el outbox (spec §8, ADR 0018): siempre dentro de la transaccion
 * que produce el efecto, nunca desde el bus. Rutea, deduplica, congela el texto
 * y encola el job de envio con la misma transaccion.
 */

export interface OutboxLink extends RoutableLink {
  readonly channel: 'telegram' | 'whatsapp' | 'fake';
}

export type NotificationVars =
  | {
      readonly intent: 'ringing' | 'confirmed' | 'missed' | 'late_confirmed' | 'device_unreachable';
      readonly pill: string;
      readonly time: string;
    }
  | { readonly intent: 'local_change'; readonly summary: string }
  | { readonly intent: 'device_down'; readonly hours: number }
  | { readonly intent: 'device_back' }
  | { readonly intent: 'battery_low' }
  | { readonly intent: 'optout_notice' };

export interface EnqueueInput {
  readonly vars: NotificationVars;
  readonly deviceId: string;
  readonly tz: string;
  readonly links: readonly OutboxLink[];
  readonly occurrenceId?: string | null;
  readonly missedRecipientIds?: readonly string[];
  readonly downSince?: Date | null;
  readonly discriminator?: string;
  readonly now: Date;
  readonly ringingTtlS: number;
}

export function renderNotification(vars: NotificationVars): {
  text: string;
  templateVars: Record<string, string>;
} {
  switch (vars.intent) {
    case 'ringing':
    case 'confirmed':
    case 'missed':
    case 'late_confirmed':
    case 'device_unreachable':
      return {
        text: texts.notifications[vars.intent]({ pill: vars.pill, time: vars.time }),
        templateVars: { pill: vars.pill, time: vars.time },
      };
    case 'local_change':
      return {
        text: texts.notifications.local_change({ summary: vars.summary }),
        // Sin recordatorios la plantilla dice lo mismo que el texto: "ninguno".
        templateVars: { summary: vars.summary === '' ? texts.notifications.none : vars.summary },
      };
    case 'device_down':
      return {
        text: texts.notifications.device_down({ hours: vars.hours }),
        templateVars: { hours: String(vars.hours) },
      };
    case 'device_back':
      return { text: texts.notifications.device_back(), templateVars: {} };
    case 'battery_low':
      return { text: texts.notifications.battery_low(), templateVars: {} };
    case 'optout_notice':
      return { text: texts.notifications.optout_notice(), templateVars: {} };
  }
}

/**
 * ADR 0029, puro: si el chat que recibe tiene mas de un pastillero, el texto dice de
 * cual ("PB-TKW37M: Está sonando..."). Solo en Telegram y fake, que mandan el texto
 * congelado; en WhatsApp sale la plantilla aprobada con sus variables, sin cambios.
 */
export function tagForChat(
  text: string,
  recipient: {
    readonly channel: 'telegram' | 'whatsapp' | 'fake';
    readonly deviceCode: string | null;
    readonly multiDevice: boolean;
  },
): string {
  if (!recipient.multiDevice || recipient.deviceCode === null || recipient.channel === 'whatsapp')
    return text;
  return texts.deviceTag({ code: recipient.deviceCode, text });
}

export interface DirectInput {
  readonly kind: 'consent' | 'welcome';
  readonly link: {
    readonly id: string;
    readonly channel: 'telegram' | 'whatsapp' | 'fake';
    readonly deviceId: string;
  };
  readonly dedupeKey: string;
  readonly text: string;
  readonly buttons?: readonly { readonly id: string; readonly title: string }[];
  readonly ttlSeconds: number;
  readonly now: Date;
}

export interface Outbox {
  /** Devuelve los ids de las notificaciones nuevas (las deduplicadas no cuentan). */
  enqueue(tx: Db & TransactionLike, input: EnqueueInput): Promise<string[]>;
  /**
   * A un link concreto, sin routing ni `optin_at`: el pedido de consentimiento sale
   * antes de que exista el consentimiento. Mismo dedupe y mismo job.
   */
  enqueueDirect(tx: Db & TransactionLike, input: DirectInput): Promise<string | null>;
  /**
   * Reenvio desde el admin (spec §13): copia la fila (mismo payload congelado, mismo
   * link) con un `dedupe_key` nuevo y encola el job. `null` si no existe.
   */
  resend(tx: Db & TransactionLike, notificationId: string, now: Date): Promise<string | null>;
}

export function createOutbox(jobs: JobQueue): Outbox {
  return {
    async enqueue(tx, input) {
      const intent: NotificationIntent = input.vars.intent;
      const recipients = routeIntent({
        intent,
        links: input.links,
        ...(input.missedRecipientIds !== undefined
          ? { missedRecipientIds: input.missedRecipientIds }
          : {}),
      });
      if (recipients.length === 0) return [];

      const { text, templateVars } = renderNotification(input.vars);
      const repo = new PrismaNotificationRepository(tx);
      const chat = await repo.chatContext(
        input.deviceId,
        recipients.map((link) => link.id),
      );
      const rows: NewNotificationRow[] = recipients.map((link) => ({
        dedupeKey: dedupeKeyFor({
          intent,
          deviceId: input.deviceId,
          linkId: link.id,
          occurrenceId: input.occurrenceId ?? null,
          now: input.now,
          tz: input.tz,
          downSince: input.downSince ?? null,
          ...(input.discriminator !== undefined ? { discriminator: input.discriminator } : {}),
        }),
        kind: intent,
        deviceId: input.deviceId,
        linkId: link.id,
        occurrenceId: input.occurrenceId ?? null,
        channel: link.channel,
        templateName: TEMPLATE_NAMES[intent],
        payload: {
          text: tagForChat(text, {
            channel: link.channel,
            deviceCode: chat.deviceCode,
            multiDevice: chat.multiDeviceLinkIds.has(link.id),
          }),
          vars: templateVars,
        },
        ttlSeconds: ttlSecondsFor(intent, input.ringingTtlS),
        createdAt: input.now,
      }));

      const ids = await repo.insertMany(rows);
      for (const id of ids) {
        await jobs.sendInTx(
          tx,
          'notification-sender',
          { notificationId: id },
          { singletonKey: `notification:${id}` },
        );
      }
      return ids;
    },

    async resend(tx, notificationId, now) {
      const repo = new PrismaNotificationRepository(tx);
      const original = await repo.findById(notificationId);
      if (original === null) return null;
      const ids = await repo.insertMany([
        {
          dedupeKey: `resend:${sha256Hex(original.dedupeKey).slice(0, 24)}:${now.getTime()}`,
          kind: original.kind as NewNotificationRow['kind'],
          deviceId: original.deviceId,
          linkId: original.linkId,
          occurrenceId: original.occurrenceId,
          channel: original.channel,
          templateName: original.templateName ?? original.kind,
          payload: original.payload,
          ttlSeconds: original.ttlSeconds,
          createdAt: now,
        },
      ]);
      const id = ids[0];
      if (id !== undefined) {
        await jobs.sendInTx(
          tx,
          'notification-sender',
          { notificationId: id },
          { singletonKey: `notification:${id}` },
        );
      }
      return id ?? null;
    },

    async enqueueDirect(tx, input) {
      const ids = await new PrismaNotificationRepository(tx).insertMany([
        {
          dedupeKey: input.dedupeKey,
          kind: input.kind,
          deviceId: input.link.deviceId,
          linkId: input.link.id,
          occurrenceId: null,
          channel: input.link.channel,
          templateName:
            input.kind === 'consent' ? 'pastillero_consentimiento' : 'pastillero_bienvenida',
          payload: {
            text: input.text,
            vars: {},
            ...(input.buttons !== undefined ? { buttons: input.buttons } : {}),
          },
          ttlSeconds: input.ttlSeconds,
          createdAt: input.now,
        },
      ]);
      const id = ids[0];
      if (id !== undefined) {
        await jobs.sendInTx(
          tx,
          'notification-sender',
          { notificationId: id },
          { singletonKey: `notification:${id}` },
        );
      }
      return id ?? null;
    },
  };
}
