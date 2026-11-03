import type { PrismaClient } from '@prisma/client';
import type { DomainEventPublisher } from '../../shared/events.js';
import type { Logger } from '../../shared/logger.js';
import type { Clock } from '../../shared/time.js';
import { metrics } from '../../shared/metrics.js';
import type { StatusUpdate } from '../channels/whatsapp/payload.js';
import { describeGraphError, nextDeliveryStatus } from '../channels/whatsapp/status.js';
import { PrismaNotificationRepository } from './repository.js';

/**
 * Webhooks de estado de WhatsApp -> `notification.delivery_status` (spec §8).
 * Se busca por `external_message_id`; los estados solo avanzan; `failed` guarda
 * codigo, subcodigo y fbtrace_id y se publica como evento de primera clase.
 */

export interface DeliveryDeps {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly events: DomainEventPublisher;
}

export type DeliveryOutcome = 'updated' | 'ignored' | 'unknown';

export async function applyStatusUpdate(
  deps: DeliveryDeps,
  update: StatusUpdate,
): Promise<DeliveryOutcome> {
  const repo = new PrismaNotificationRepository(deps.prisma);
  const notification = await repo.findByExternalMessageId(update.externalMessageId);
  if (notification === null) {
    // Respuestas del bot (no pasan por el outbox) o mensajes de otro proceso: nada que actualizar.
    deps.logger.debug({ status: update.status }, 'status de un mensaje que no es del outbox');
    return 'unknown';
  }
  const next = nextDeliveryStatus(notification.deliveryStatus, update.status);
  if (next === null) return 'ignored';
  metrics.increment(`delivery.${next}`);

  const errorText = update.error === null ? null : describeGraphError(update.error);
  await repo.updateDeliveryStatus(notification.id, next, update.error, errorText);

  const log = deps.logger.child({
    notification_id: notification.id,
    link_id: notification.linkId,
    kind: notification.kind,
  });
  if (next === 'failed') {
    log.error(
      {
        error_code: update.error?.code ?? null,
        error_subcode: update.error?.subcode ?? null,
        fbtrace_id: update.error?.fbtraceId ?? null,
      },
      `notificacion FAILED segun WhatsApp: ${errorText ?? 'sin detalle'}`,
    );
    await deps.events.publish('notification.failed', {
      notificationId: notification.id,
      deviceId: notification.deviceId,
      linkId: notification.linkId,
      kind: notification.kind,
      attempts: notification.attempts,
      error: errorText ?? 'failed',
      at: deps.clock.now(),
    });
  } else {
    log.info({ from: notification.deliveryStatus, to: next }, 'estado de entrega actualizado');
  }
  return 'updated';
}
