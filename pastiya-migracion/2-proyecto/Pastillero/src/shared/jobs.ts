import { PgBoss, type Job } from 'pg-boss';
import { fromPrisma } from 'pg-boss/dist/adapters/prisma.js';
import type { Config } from '../config.js';
import { describeError } from './errors.js';
import { captureException } from './sentry.js';
import type { Logger } from './logger.js';

/**
 * Cola de jobs sobre pg-boss (spec §3 y §10), con nombres y payloads tipados.
 *
 * Todo lo que tiene que pasar si o si se encola con `sendInTx`, dentro de la
 * misma transaccion de Prisma que escribe el efecto (ADR 0018): si la
 * transaccion no commitea, el job tampoco existe.
 */

export const JOB = {
  planOccurrences: 'plan-occurrences',
  occurrenceWatchdog: 'occurrence-watchdog',
  missedFallback: 'missed-fallback',
  heartbeat: 'heartbeat',
  notificationSender: 'notification-sender',
  eventSweeper: 'event-sweeper',
  inboundProcess: 'inbound-process',
  draftExpiry: 'draft-expiry',
  retention: 'retention',
  opsReport: 'ops-report',
} as const;

export type JobName = (typeof JOB)[keyof typeof JOB];

export interface JobPayloads {
  'plan-occurrences': Record<string, never>;
  'occurrence-watchdog': { readonly occurrenceId: string };
  'missed-fallback': { readonly occurrenceId: string };
  heartbeat: Record<string, never>;
  'notification-sender': { readonly notificationId: string };
  'event-sweeper': Record<string, never>;
  /** Un mensaje entrante a procesar por la conversacion (spec §8: encolar y responder 200 rapido). */
  'inbound-process': { readonly inboundMessageId: string };
  'draft-expiry': Record<string, never>;
  /** Purga diaria (spec §10) y reporte de operacion (spec §12), etapa 5. */
  retention: Record<string, never>;
  'ops-report': Record<string, never>;
}

/** Politica de reintentos por cola (spec §10 y §8). */
const QUEUE_OPTIONS: Record<
  JobName,
  { retryLimit: number; retryDelay: number; retryBackoff: boolean; expireInSeconds: number }
> = {
  'plan-occurrences': { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 300 },
  'occurrence-watchdog': { retryLimit: 3, retryDelay: 15, retryBackoff: true, expireInSeconds: 60 },
  'missed-fallback': { retryLimit: 3, retryDelay: 15, retryBackoff: true, expireInSeconds: 60 },
  heartbeat: { retryLimit: 2, retryDelay: 30, retryBackoff: true, expireInSeconds: 300 },
  // 5 intentos en total (1 + 4 reintentos) con backoff: 30 s, 60 s, 120 s, 240 s.
  'notification-sender': { retryLimit: 4, retryDelay: 30, retryBackoff: true, expireInSeconds: 60 },
  'event-sweeper': { retryLimit: 1, retryDelay: 10, retryBackoff: false, expireInSeconds: 120 },
  // El LLM puede tardar hasta 8 s y la transcripcion 20: margen amplio, pocos reintentos.
  'inbound-process': { retryLimit: 2, retryDelay: 10, retryBackoff: true, expireInSeconds: 90 },
  'draft-expiry': { retryLimit: 1, retryDelay: 30, retryBackoff: false, expireInSeconds: 120 },
  retention: { retryLimit: 1, retryDelay: 300, retryBackoff: false, expireInSeconds: 900 },
  'ops-report': { retryLimit: 1, retryDelay: 300, retryBackoff: false, expireInSeconds: 300 },
};

/** Ver `start()`: unico por (cola, singletonKey) mientras el job este pendiente. */
const QUEUE_POLICY = 'short';

export interface SendJobOptions {
  /** Segundos de espera antes de que el job pueda correr. */
  readonly startAfterS?: number;
  /** Con la misma clave no se encola dos veces mientras haya una pendiente. */
  readonly singletonKey?: string;
}

/** Lo minimo que pg-boss necesita de una transaccion de Prisma. */
export interface TransactionLike {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
}

export type JobHandler<N extends JobName> = (
  data: JobPayloads[N],
  job: { id: string },
) => Promise<void>;

export interface JobQueue {
  /** Encola dentro de una transaccion de Prisma: el job existe solo si la transaccion commitea. */
  sendInTx<N extends JobName>(
    tx: TransactionLike,
    name: N,
    data: JobPayloads[N],
    options?: SendJobOptions,
  ): Promise<void>;
  /** Encola fuera de transaccion. Solo para jobs que no son la garantia de nada. */
  send<N extends JobName>(name: N, data: JobPayloads[N], options?: SendJobOptions): Promise<void>;
  work<N extends JobName>(name: N, handler: JobHandler<N>): Promise<void>;
  /** Programa un job recurrente (cron, en UTC). Singleton por nombre. */
  /** `tz`: zona IANA del cron; UTC si no se indica. */
  schedule(name: JobName, cron: string, tz?: string): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  isHealthy(): Promise<void>;
}

export function createJobQueue(config: Config, logger: Logger): JobQueue {
  const boss = new PgBoss({
    connectionString: config.database.url,
    application_name: 'pastillero-jobs',
    max: 5,
    // El mantenimiento y los crons los corre el worker; un proceso solo-HTTP no supervisa.
    supervise: config.workerEnabled,
    schedule: config.workerEnabled,
  });

  boss.on('error', (error) => {
    logger.error({ err: error }, `pg-boss: ${describeError(error)}`);
  });

  const toOptions = (options: SendJobOptions | undefined) => ({
    ...(options?.startAfterS !== undefined ? { startAfter: options.startAfterS } : {}),
    ...(options?.singletonKey !== undefined ? { singletonKey: options.singletonKey } : {}),
  });

  return {
    async start() {
      await boss.start();
      for (const [name, options] of Object.entries(QUEUE_OPTIONS)) {
        // `short`: un solo job por (cola, singletonKey) en estado `created`. Es lo que
        // hace idempotente reencolar el fallback o el watchdog de la misma ocurrencia.
        const existing = await boss.getQueue(name);
        if (existing === null) {
          await boss.createQueue(name, { ...options, policy: QUEUE_POLICY });
        } else if (existing.policy !== QUEUE_POLICY) {
          // La politica no se puede cambiar en caliente: hay que borrar y recrear la cola
          // (runbook §12). No se hace solo porque descarta los jobs pendientes.
          logger.error(
            { queue: name, policy: existing.policy, expected: QUEUE_POLICY },
            'cola de pg-boss con politica distinta a la esperada',
          );
        } else {
          await boss.updateQueue(name, options);
        }
      }
      logger.info({ worker: config.workerEnabled }, 'pg-boss listo');
    },

    async stop() {
      await boss.stop({ graceful: true, timeout: 10_000 });
    },

    async isHealthy() {
      // Si la base o el schema de pg-boss no responden, esto tira.
      await boss.getQueue(JOB.heartbeat);
    },

    async sendInTx(tx, name, data, options) {
      await boss.send(name, data, { ...toOptions(options), db: fromPrisma(tx) });
    },

    async send(name, data, options) {
      await boss.send(name, data, toOptions(options));
    },

    async work(name, handler) {
      await boss.work<JobPayloads[typeof name]>(
        name,
        { batchSize: 1 },
        async (jobs: Job<JobPayloads[typeof name]>[]) => {
          for (const job of jobs) {
            const log = logger.child({ job: name, job_id: job.id });
            try {
              await handler(job.data, { id: job.id });
            } catch (error) {
              log.error({ err: error }, `job fallo: ${describeError(error)}`);
              captureException(error, { job: name, job_id: job.id });
              throw error;
            }
          }
        },
      );
    },

    async schedule(name, cron, tz = 'UTC') {
      await boss.schedule(name, cron, {}, { tz });
    },
  };
}
