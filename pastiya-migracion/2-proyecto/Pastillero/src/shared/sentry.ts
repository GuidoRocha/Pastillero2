import type { Config } from '../config.js';
import type { Logger } from './logger.js';

/**
 * Sentry (spec §12): solo si `SENTRY_DSN` esta definido. El SDK se carga de forma
 * perezosa para que un proceso sin DSN ni lo importe. `captureException` es
 * inofensivo cuando no esta inicializado.
 */

interface SentryLike {
  init(options: { dsn: string; environment: string; release?: string }): void;
  captureException(error: unknown, context?: { extra?: Record<string, unknown> }): void;
  flush(timeoutMs: number): Promise<boolean>;
}

let sentry: SentryLike | null = null;

export async function initSentry(config: Config, logger: Logger): Promise<boolean> {
  if (config.observability.sentryDsn === undefined) return false;
  const sdk = (await import('@sentry/node')) as unknown as SentryLike;
  sdk.init({ dsn: config.observability.sentryDsn, environment: config.nodeEnv });
  sentry = sdk;
  logger.info('Sentry inicializado');
  return true;
}

export function captureException(error: unknown, extra: Record<string, unknown> = {}): void {
  sentry?.captureException(error, { extra });
}

export async function flushSentry(): Promise<void> {
  await sentry?.flush(2_000);
}

/** Para tests: inyecta un doble en vez del SDK. */
export function setSentryForTests(fake: SentryLike | null): void {
  sentry = fake;
}
