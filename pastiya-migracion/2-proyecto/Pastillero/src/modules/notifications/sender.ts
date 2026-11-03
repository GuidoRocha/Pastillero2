import type { PrismaClient } from '@prisma/client';
import type { DomainEventPublisher } from '../../shared/events.js';
import type { Logger } from '../../shared/logger.js';
import type { Clock } from '../../shared/time.js';
import { metrics } from '../../shared/metrics.js';
import {
  ChannelSendError,
  isOutsideWindowError,
  type ChannelAdapter,
} from '../channels/adapter.js';
import type { ChannelRegistry } from '../channels/registry.js';
import { PrismaNotificationRepository, type NotificationRow } from './repository.js';
import type { OutboundTemplate, SendResult } from '../channels/adapter.js';

/**
 * Job `notification-sender` (spec §8 y §10): saca una fila del outbox y la manda
 * por el adapter de su canal. Reintenta con backoff hasta 5 intentos y despues
 * marca `failed`, que es un evento de primera clase: se loguea a nivel `error` y
 * se publica en el bus para metricas y alertas.
 */

export const MAX_SEND_ATTEMPTS = 5;

export interface SenderDeps {
  readonly prisma: PrismaClient;
  readonly registry: ChannelRegistry;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly events: DomainEventPublisher;
}

export type SendOutcome = 'sent' | 'skipped' | 'expired' | 'retry' | 'failed';

/** Decision pura: ¿este intento fue el ultimo? */
export function isFinalAttempt(attempts: number, retryable: boolean): boolean {
  return !retryable || attempts >= MAX_SEND_ATTEMPTS;
}

export async function sendNotification(
  deps: SenderDeps,
  notificationId: string,
): Promise<SendOutcome> {
  const repo = new PrismaNotificationRepository(deps.prisma);
  const notification = await repo.findById(notificationId);
  const log = deps.logger.child({ notification_id: notificationId });

  if (notification === null) {
    log.warn('notification-sender: la fila no existe');
    return 'skipped';
  }
  if (notification.deliveryStatus !== 'queued') {
    return 'skipped';
  }

  const now = deps.clock.now();
  const expiresAt = notification.createdAt.getTime() + notification.ttlSeconds * 1000;
  if (now.getTime() > expiresAt) {
    await repo.markExpired(notificationId, 'vencio el TTL antes de poder enviarse');
    log.warn(
      { kind: notification.kind, ttl_s: notification.ttlSeconds },
      'notificacion vencida sin enviar',
    );
    metrics.increment('notifications.expired');
    return 'expired';
  }

  const attempts = notification.attempts + 1;
  try {
    const adapter = deps.registry.get(notification.link.channel);
    const result = await deliver(adapter, notification, log);
    await repo.markSent(notificationId, result.externalMessageId, deps.clock.now());
    log.info(
      {
        kind: notification.kind,
        link_id: notification.linkId,
        channel: notification.link.channel,
        attempts,
      },
      'notificacion enviada',
    );
    metrics.increment('notifications.sent');
    return 'sent';
  } catch (error) {
    const retryable = error instanceof ChannelSendError ? error.retryable : true;
    const message = error instanceof Error ? error.message : String(error);
    const final = isFinalAttempt(attempts, retryable);

    await repo.markAttemptFailed(notificationId, attempts, message, final);

    if (final) {
      log.error(
        { err: error, kind: notification.kind, link_id: notification.linkId, attempts },
        'notificacion FAILED: se agotaron los intentos',
      );
      await deps.events.publish('notification.failed', {
        notificationId,
        deviceId: notification.deviceId,
        linkId: notification.linkId,
        kind: notification.kind,
        attempts,
        error: message,
        at: deps.clock.now(),
      });
      metrics.increment('notifications.failed');
      return 'failed';
    }

    log.warn({ kind: notification.kind, attempts }, `envio fallo, pg-boss reintenta: ${message}`);
    metrics.increment('notifications.retry');
    // Se relanza para que pg-boss aplique su backoff y lo vuelva a intentar.
    throw error;
  }
}

/**
 * Con botones (consentimiento) se intenta el mensaje interactivo; fuera de la
 * ventana de 24 h (spec §8) se cae a la version plantilla con respuestas rapidas.
 * Sin botones va siempre por plantilla (Telegram y fake la renderizan como texto).
 */
async function deliver(
  adapter: ChannelAdapter,
  notification: NotificationRow,
  log: Logger,
): Promise<SendResult> {
  const template: OutboundTemplate = {
    name: notification.templateName ?? notification.kind,
    text: notification.payload.text,
    vars: notification.payload.vars,
    ...(notification.payload.buttons !== undefined
      ? { buttons: notification.payload.buttons }
      : {}),
  };
  const buttons = notification.payload.buttons;
  if (buttons === undefined || buttons.length === 0) {
    return adapter.sendTemplate(notification.link, template, notification.ttlSeconds);
  }
  try {
    return await adapter.sendButtons(notification.link, notification.payload.text, buttons);
  } catch (error) {
    if (!isOutsideWindowError(error)) throw error;
    log.info({ kind: notification.kind }, 'fuera de ventana: va por plantilla con botones');
    return adapter.sendTemplate(notification.link, template, notification.ttlSeconds);
  }
}
