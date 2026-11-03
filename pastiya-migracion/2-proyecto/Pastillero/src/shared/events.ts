import type { Logger } from './logger.js';
import { describeError } from './errors.js';

/**
 * Bus de eventos de dominio, en proceso.
 *
 * Los modulos que escriben (devices, alarms) publican lo que paso; los que
 * reaccionan (occurrences, notifications, watchdog: etapa 2 en adelante) se
 * suscriben sin que el codigo que publica tenga que conocerlos.
 *
 * Reglas:
 * - Se publica DESPUES de que la transaccion hizo commit. Para eso existe
 *   `collect()`: junta eventos durante la transaccion y los suelta al final.
 * - Un suscriptor que falla se loguea y no afecta ni al request ni a los demas
 *   suscriptores. Lo que necesite garantia de entrega va por pg-boss (etapa 2).
 */

export interface DomainEventMap {
  /** Un pastillero hizo sync. `changed` dice si se le mando el set de alarmas. */
  'device.synced': {
    readonly deviceId: string;
    readonly deviceCode: string;
    readonly alarmsVersion: number;
    readonly batteryMv: number | null;
    readonly reason: string;
    readonly changed: boolean;
    readonly at: Date;
  };
  /** Un evento del pastillero se persistio por primera vez (nunca un duplicado). */
  'device.event.received': {
    readonly deviceId: string;
    readonly deviceCode: string;
    readonly eventId: string;
    readonly type: string;
    readonly known: boolean;
    readonly payload: Readonly<Record<string, unknown>>;
    readonly deviceTs: Date;
    readonly receivedAt: Date;
  };
  /** Una notificacion agoto sus intentos (spec §8: `failed` es de primera clase). */
  'notification.failed': {
    readonly notificationId: string;
    readonly deviceId: string;
    readonly linkId: string;
    readonly kind: string;
    readonly attempts: number;
    readonly error: string;
    readonly at: Date;
  };
  /** El set de alarmas de un pastillero cambio y subio de version. */
  'alarms.changed': {
    readonly deviceId: string;
    readonly deviceCode: string;
    readonly alarmsVersion: number;
    readonly source: 'device' | 'bot' | 'admin';
    readonly created: readonly number[];
    readonly updated: readonly number[];
    readonly deactivated: readonly number[];
    readonly at: Date;
  };
}

export type DomainEventType = keyof DomainEventMap;

export interface DomainEvent<T extends DomainEventType = DomainEventType> {
  readonly type: T;
  readonly data: DomainEventMap[T];
}

export type DomainEventHandler<T extends DomainEventType> = (
  data: DomainEventMap[T],
) => void | Promise<void>;

export interface DomainEventPublisher {
  publish<T extends DomainEventType>(type: T, data: DomainEventMap[T]): Promise<void>;
}

export interface DomainEventBus extends DomainEventPublisher {
  subscribe<T extends DomainEventType>(type: T, handler: DomainEventHandler<T>): () => void;
  /** Un colector para juntar eventos durante una transaccion y publicarlos despues. */
  collect(): EventCollector;
}

export interface EventCollector extends DomainEventPublisher {
  /** Publica en el bus real todo lo juntado, en orden. Se llama despues del commit. */
  flush(): Promise<void>;
  readonly pending: readonly DomainEvent[];
}

export function createDomainEventBus(logger: Logger): DomainEventBus {
  const handlers = new Map<DomainEventType, Set<DomainEventHandler<DomainEventType>>>();

  const bus: DomainEventBus = {
    subscribe(type, handler) {
      const set = handlers.get(type) ?? new Set();
      set.add(handler as DomainEventHandler<DomainEventType>);
      handlers.set(type, set);
      return () => {
        set.delete(handler as DomainEventHandler<DomainEventType>);
      };
    },

    async publish(type, data) {
      const set = handlers.get(type);
      if (set === undefined || set.size === 0) return;

      await Promise.all(
        [...set].map(async (handler) => {
          try {
            await handler(data);
          } catch (error) {
            logger.error(
              { err: error, event_type: type },
              `suscriptor fallo: ${describeError(error)}`,
            );
          }
        }),
      );
    },

    collect() {
      const pending: DomainEvent[] = [];
      return {
        get pending() {
          return pending;
        },
        publish(type, data) {
          pending.push({ type, data });
          return Promise.resolve();
        },
        async flush() {
          const toFlush = pending.splice(0);
          for (const event of toFlush) {
            await bus.publish(event.type, event.data);
          }
        },
      };
    },
  };

  return bus;
}
