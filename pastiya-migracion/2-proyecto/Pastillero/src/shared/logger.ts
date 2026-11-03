import { createRequire } from 'node:module';
import { pino, type Logger, type LoggerOptions } from 'pino';
import type { Config } from '../config.js';

/**
 * Logger JSON (spec §12). Un `request_id` por request y por job.
 *
 * Secretos y numeros de telefono no se loguean: lo que no se puede redactar por
 * path se enmascara a mano con `maskExternalId` (src/shared/mask.ts) antes de loguear.
 */

/** Campos que nunca salen en un log, aunque alguien los pase por error. */
const REDACTED_PATHS = [
  'secret',
  'secretEnc',
  'secret_enc',
  'token',
  'apiKey',
  'api_key',
  'password',
  'authorization',
  'externalId',
  'external_id',
  'phone',
  'req.headers.authorization',
  'req.headers["x-signature"]',
  'req.headers["x-hub-signature-256"]',
  'req.headers.cookie',
  '*.secret',
  '*.token',
  '*.externalId',
  '*.external_id',
];

/**
 * `pino-pretty` es dependencia de desarrollo y no viaja en la imagen de docker.
 * Si alguien corre el contenedor con NODE_ENV=development, se cae a JSON en vez
 * de romper el arranque.
 */
export function isPrettyAvailable(): boolean {
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return true;
  } catch {
    // No esta instalado: se usa la salida JSON de siempre.
    return false;
  }
}

export interface LoggerOptionsInput {
  readonly config: Config;
  readonly prettyAvailable?: boolean;
}

export function buildLoggerOptions({ config, prettyAvailable }: LoggerOptionsInput): LoggerOptions {
  const options: LoggerOptions = {
    level: config.logLevel,
    redact: { paths: REDACTED_PATHS, censor: '[redactado]' },
    base: { service: 'pastillero-backend', env: config.nodeEnv },
    formatters: {
      level: (label) => ({ level: label }),
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  };

  const usePretty = (prettyAvailable ?? isPrettyAvailable()) && config.nodeEnv === 'development';
  if (!usePretty) return options;

  return {
    ...options,
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname,service,env' },
    },
  };
}

export function createLogger(config: Config): Logger {
  const prettyAvailable = isPrettyAvailable();
  const logger = pino(buildLoggerOptions({ config, prettyAvailable }));

  if (config.nodeEnv === 'development' && !prettyAvailable) {
    logger.debug('pino-pretty no esta instalado: los logs salen en JSON');
  }

  return logger;
}

export type { Logger };
