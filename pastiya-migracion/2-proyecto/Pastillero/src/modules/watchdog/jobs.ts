import type { PrismaClient } from '@prisma/client';
import type { Config } from '../../config.js';
import type { DomainEventBus } from '../../shared/events.js';
import type { JobQueue } from '../../shared/jobs.js';
import type { Logger } from '../../shared/logger.js';
import type { Clock } from '../../shared/time.js';
import type { ChannelRegistry } from '../channels/registry.js';
import { sweepUnprocessedEvents, type EventsDeps } from '../devices/events.js';
import type { Outbox } from '../notifications/outbox.js';
import { sendNotification } from '../notifications/sender.js';
import {
  planAll,
  runMissedFallback,
  runOccurrenceWatchdog,
  type OccurrenceDeps,
} from '../occurrences/service.js';
import {
  expireDrafts,
  processInboundMessage,
  type ConversationDeps,
} from '../conversation/service.js';
import { runHeartbeat } from './heartbeat.js';
import { runOpsReport, runRetention } from './ops.js';

/**
 * Jobs y watchdogs (spec §10) sobre pg-boss. `registerWorkers` engancha los
 * handlers; `scheduleRecurring` programa los crons. Solo corre en procesos con
 * WORKER_ENABLED=true.
 *
 * | Job                  | Disparo                      | singletonKey        |
 * | plan-occurrences     | cada hora (+ al arrancar)    | nombre              |
 * | occurrence-watchdog  | scheduled_for + 10 min       | occurrence_id       |
 * | missed-fallback      | alarm_started + 5 min        | occurrence_id       |
 * | heartbeat            | cada 15 min                  | nombre              |
 * | notification-sender  | cola                         | notification_id     |
 * | event-sweeper        | cada minuto                  | nombre              |
 *
 * `battery-check` no es un job: corre en cada sync, en su transaccion (sync.ts).
 * `retention` (04:00) y `ops-report` (09:00) corren en DEFAULT_TZ (etapa 5, ADR 0023).
 */

export interface WorkerDeps {
  readonly prisma: PrismaClient;
  readonly jobs: JobQueue;
  readonly config: Config;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly events: DomainEventBus;
  readonly outbox: Outbox;
  readonly registry: ChannelRegistry;
  readonly occurrences: OccurrenceDeps;
  readonly eventsDeps: EventsDeps;
  readonly conversation: ConversationDeps;
}

export async function registerWorkers(deps: WorkerDeps): Promise<void> {
  const { jobs, prisma, logger } = deps;

  await jobs.work('plan-occurrences', async () => {
    await planAll(prisma, deps.occurrences);
  });

  await jobs.work('occurrence-watchdog', async ({ occurrenceId }) => {
    await runOccurrenceWatchdog(prisma, deps.occurrences, occurrenceId);
  });

  await jobs.work('missed-fallback', async ({ occurrenceId }) => {
    await runMissedFallback(prisma, deps.occurrences, occurrenceId);
  });

  await jobs.work('heartbeat', async () => {
    await runHeartbeat({
      prisma,
      outbox: deps.outbox,
      clock: deps.clock,
      config: deps.config,
      logger,
    });
  });

  await jobs.work('notification-sender', async ({ notificationId }) => {
    await sendNotification(
      { prisma, registry: deps.registry, clock: deps.clock, logger, events: deps.events },
      notificationId,
    );
  });

  await jobs.work('event-sweeper', async () => {
    await sweepUnprocessedEvents(deps.eventsDeps);
  });

  await jobs.work('inbound-process', async ({ inboundMessageId }) => {
    await processInboundMessage(deps.conversation, inboundMessageId);
  });

  await jobs.work('draft-expiry', async () => {
    await expireDrafts(deps.conversation);
  });

  const ops = {
    prisma,
    config: deps.config,
    clock: deps.clock,
    logger,
    registry: deps.registry,
  };
  await jobs.work('retention', async () => {
    await runRetention(ops);
  });
  await jobs.work('ops-report', async () => {
    await runOpsReport(ops);
  });

  logger.info('workers de pg-boss registrados');
}

export const CRONS = {
  'plan-occurrences': '0 * * * *',
  heartbeat: '*/15 * * * *',
  'event-sweeper': '* * * * *',
  'draft-expiry': '*/10 * * * *',
} as const;

/** Crons "de calendario": corren en la zona de operacion, no en UTC. */
export const LOCAL_CRONS = {
  retention: '0 4 * * *',
  'ops-report': '0 9 * * *',
} as const;

export async function scheduleRecurring(deps: WorkerDeps): Promise<void> {
  for (const [name, cron] of Object.entries(CRONS) as Array<[keyof typeof CRONS, string]>) {
    await deps.jobs.schedule(name, cron);
  }
  for (const [name, cron] of Object.entries(LOCAL_CRONS) as Array<
    [keyof typeof LOCAL_CRONS, string]
  >) {
    await deps.jobs.schedule(name, cron, deps.config.defaultTz);
  }
  // Que un sistema recien levantado tenga ocurrencias sin esperar a la proxima hora en punto.
  await deps.jobs.send('plan-occurrences', {}, { singletonKey: 'plan-occurrences:boot' });
  deps.logger.info(CRONS, 'crons programados');
}
