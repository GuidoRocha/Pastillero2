import { randomBytes } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { generateDeviceCode } from '../../src/shared/ids.js';
import { localTimeToDate, type LocalTime } from '../../src/shared/time.js';

/**
 * Utilidades para los tests de integracion (`npm run test:int`).
 *
 * Corren contra una base real con las migraciones ya aplicadas: la de
 * `docker compose up -d postgres` en local, o el servicio de Postgres en CI.
 */

function databaseUrl(): string {
  // Una variable vacia cuenta como ausente, igual que en src/config.ts.
  const url = [process.env['TEST_DATABASE_URL'], process.env['DATABASE_URL']].find(
    (candidate) => candidate !== undefined && candidate.trim() !== '',
  );

  if (url === undefined) {
    throw new Error(
      'Los tests de integracion necesitan TEST_DATABASE_URL o DATABASE_URL.\n' +
        'En local: docker compose up -d postgres && npm run db:deploy',
    );
  }
  return url;
}

export function createTestPrisma(): PrismaClient {
  return new PrismaClient({ datasources: { db: { url: databaseUrl() } } });
}

/** Un pastillero nuevo con codigo valido. El secreto no se usa en estos tests. */
export async function createDevice(
  prisma: PrismaClient,
): Promise<{ id: string; deviceCode: string }> {
  return prisma.device.create({
    data: { deviceCode: generateDeviceCode(), secretEnc: randomBytes(48) },
    select: { id: true, deviceCode: true },
  });
}

export interface AlarmInput {
  readonly deviceId: string;
  readonly localId: number;
  readonly localTime?: LocalTime;
  readonly daysOfWeek?: number;
  readonly period?: 'day' | 'night';
  readonly pillLabel?: string;
  readonly active?: boolean;
  readonly frequency?: 'weekly' | 'every_other_day';
  readonly anchorDate?: Date | null;
  readonly quantity?: number | null;
}

export function alarmData(input: AlarmInput) {
  return {
    deviceId: input.deviceId,
    localId: input.localId,
    localTime: localTimeToDate(input.localTime ?? '08:00'),
    daysOfWeek: input.daysOfWeek ?? 127,
    period: input.period ?? ('day' as const),
    pillLabel: input.pillLabel ?? 'rosa',
    active: input.active ?? true,
    frequency: input.frequency ?? ('weekly' as const),
    anchorDate: input.anchorDate ?? null,
    quantity: input.quantity ?? null,
    createdBy: 'bot' as const,
  };
}

/**
 * Violacion de unicidad. Prisma la traduce a P2002 y dice que columnas la causaron,
 * asi que se puede afirmar exactamente que indice salto.
 */
export async function expectUniqueViolation(
  operation: () => Promise<unknown>,
  target: readonly string[],
): Promise<void> {
  try {
    await operation();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
      throw new Error(`Se esperaba una violacion de unicidad y llego: ${String(error)}`);
    }
    const actual = (error.meta?.['target'] as string[] | undefined) ?? [];
    if (actual.join(',') !== target.join(',')) {
      throw new Error(
        `Se esperaba que chocara contra [${target.join(', ')}] y choco contra [${actual.join(', ')}]`,
      );
    }
    return;
  }
  throw new Error(`La operacion no fallo: se esperaba unicidad sobre [${target.join(', ')}]`);
}

/**
 * Violacion de un CHECK. Prisma no la tipa, pero el SQLSTATE 23514 y el nombre de
 * la restriccion vienen en el mensaje, que es lo que hace util el assert.
 */
export async function expectCheckViolation(
  operation: () => Promise<unknown>,
  constraint: string,
): Promise<void> {
  try {
    await operation();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.includes('23514') || !message.includes(constraint)) {
      throw new Error(`Se esperaba que violara el CHECK "${constraint}" y llego: ${message}`);
    }
    return;
  }
  throw new Error(`La operacion no fallo: se esperaba que violara el CHECK "${constraint}"`);
}
