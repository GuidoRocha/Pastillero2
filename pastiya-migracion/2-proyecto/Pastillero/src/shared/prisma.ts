import { PrismaClient, type Prisma } from '@prisma/client';
import type { Config } from '../config.js';
import type { Logger } from './logger.js';

/**
 * Cliente de Prisma. Es el unico lugar del que se importa (lo fuerza ESLint):
 * los repositorios lo reciben inyectado y Fastify solo lo ve en las rutas.
 */

export interface CreatePrismaOptions {
  readonly config: Config;
  readonly logger?: Logger;
  /** Sobrescribe la URL: lo usan los tests de integracion con TEST_DATABASE_URL. */
  readonly url?: string;
}

export function createPrismaClient({ config, logger, url }: CreatePrismaOptions): PrismaClient {
  const client = new PrismaClient({
    datasources: { db: { url: url ?? config.database.url } },
    log: [
      { emit: 'event', level: 'warn' },
      { emit: 'event', level: 'error' },
    ],
  });

  if (logger !== undefined) {
    client.$on('warn', (event) => {
      logger.warn({ target: event.target }, event.message);
    });
    client.$on('error', (event) => {
      logger.error({ target: event.target }, event.message);
    });
  }

  return client;
}

/** Cliente o transaccion: los repositorios aceptan cualquiera de los dos. */
export type Db = PrismaClient | Prisma.TransactionClient;

/** Lo que pg-boss necesita para encolar dentro de la transaccion (ver shared/jobs.ts). */
export type Tx = Prisma.TransactionClient;

export type { PrismaClient };
