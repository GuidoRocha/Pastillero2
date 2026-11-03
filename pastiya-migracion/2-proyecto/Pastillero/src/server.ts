import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { createAiClients } from './modules/ai/index.js';
import { startTelegramPolling } from './modules/channels/inbound.js';
import { confirmPairingOnButton, type ConversationDeps } from './modules/conversation/service.js';
import { createChannelRegistry } from './modules/channels/registry.js';
import type { TelegramAdapter } from './modules/channels/telegram/adapter.js';
import type { EventsDeps } from './modules/devices/events.js';
import { PostgresRateLimiter } from './shared/rate-limit.js';
import { PrismaDeviceRepository } from './modules/devices/repository.js';
import { createDatabaseProbe, type ReadinessProbe } from './modules/health/service.js';
import { createOutbox } from './modules/notifications/outbox.js';
import type { OccurrenceDeps } from './modules/occurrences/service.js';
import { registerWorkers, scheduleRecurring } from './modules/watchdog/jobs.js';
import { loadLocalEnvFile } from './shared/env-file.js';
import { describeError } from './shared/errors.js';
import { createDomainEventBus } from './shared/events.js';
import { createJobQueue } from './shared/jobs.js';
import { createLogger } from './shared/logger.js';
import { flushSentry, initSentry } from './shared/sentry.js';
import { createPrismaClient } from './shared/prisma.js';
import { systemClock } from './shared/time.js';

/**
 * Punto de entrada del proceso: carga la config, abre la base, levanta Fastify y
 * cierra todo en orden cuando llega una señal.
 */
async function main(): Promise<void> {
  // Comodidad de desarrollo: en docker y en produccion no hay `.env` y no hace nada.
  loadLocalEnvFile();

  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      // Sin logger todavia: esto tiene que ser legible en el arranque de un contenedor.
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const logger = createLogger(config);
  await initSentry(config, logger);
  const prisma = createPrismaClient({ config, logger });
  const clock = systemClock;
  const events = createDomainEventBus(logger);
  const jobs = createJobQueue(config, logger);
  const outbox = createOutbox(jobs);
  const registry = createChannelRegistry(config, logger, clock);

  const occurrences: OccurrenceDeps = {
    jobs,
    outbox,
    clock,
    logger,
    timings: {
      missedFallbackS: config.behavior.missedFallbackMin * 60,
      unreachableAfterS: config.behavior.unreachableAfterMin * 60,
    },
    ringingTtlS: config.behavior.ringingTtlS,
  };
  const ai = createAiClients(config, logger);
  const conversation: ConversationDeps = {
    prisma,
    config,
    clock,
    logger,
    events,
    jobs,
    registry,
    ai,
    occurrences,
    outbox,
  };
  const repo = new PrismaDeviceRepository(prisma);
  const eventsDeps: EventsDeps = {
    prisma,
    repo,
    config,
    clock,
    events,
    logger,
    outbox,
    occurrences,
    pairing: {
      confirmOnButton: (tx, device, at) => confirmPairingOnButton(conversation, tx, device, at),
    },
  };

  const jobsProbe: ReadinessProbe = { name: 'jobs', check: () => jobs.isHealthy() };
  const app = await buildApp({
    config,
    logger,
    probes: [createDatabaseProbe(prisma), jobsProbe],
    devices: {
      ...eventsDeps,
      // Por Postgres, contando los nonces de la ventana (ADR 0023): vale con varias replicas.
      rateLimiter: new PostgresRateLimiter(
        {
          countSince: (k, s) => repo.countNoncesSince(k, s),
          oldestSince: (k, s) => repo.oldestNonceSince(k, s),
        },
        clock,
      ),
    },
    inbound: { logger, config, registry, conversation },
    admin: { config, prisma, repo, outbox, clock, logger },
  });

  let stopPolling: (() => void) | undefined;

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'apagando');

    void (async () => {
      try {
        stopPolling?.();
        await app.close();
        await jobs.stop();
        await prisma.$disconnect();
        await flushSentry();
        logger.info('apagado limpio');
        process.exit(0);
      } catch (error) {
        logger.error({ err: error }, `error al apagar: ${describeError(error)}`);
        process.exit(1);
      }
    })();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  try {
    await prisma.$connect();
    await jobs.start();
    if (config.workerEnabled) {
      const workerDeps = {
        prisma,
        jobs,
        config,
        clock,
        logger,
        events,
        outbox,
        registry,
        occurrences,
        eventsDeps,
        conversation,
      };
      await registerWorkers(workerDeps);
      await scheduleRecurring(workerDeps);
    }
    if (config.channel.telegram.polling && registry.has('telegram')) {
      stopPolling = startTelegramPolling(
        { logger, conversation },
        registry.get('telegram') as TelegramAdapter,
      );
      logger.info('Telegram en modo polling (solo desarrollo)');
    }
    await app.listen({ host: config.http.host, port: config.http.port });
    logger.info(
      { host: config.http.host, port: config.http.port, channel: config.channel.active },
      'backend escuchando',
    );
  } catch (error) {
    logger.fatal({ err: error }, `no se pudo arrancar: ${describeError(error)}`);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  }
}

await main();
