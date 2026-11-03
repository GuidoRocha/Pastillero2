import { Prisma, type PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPrisma } from './helpers.js';

/**
 * Deriva entre `schema.prisma` y las migraciones.
 *
 * `prisma migrate diff` no sirve de guardia aca: el SQL de la migracion tiene
 * indices parciales y CHECK que Prisma no sabe expresar (ADR 0014), asi que
 * siempre reportaria diferencias. Esto compara lo contrario, que es lo que
 * importa: que todo lo que declara el schema exista de verdad en la base.
 *
 * Si alguien agrega un campo o un modelo y se olvida de la migracion, falla aca.
 */
describe('deriva de esquema', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = createTestPrisma();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('cada modelo y cada columna de schema.prisma existe en la base', async () => {
    const rows = await prisma.$queryRaw<Array<{ table_name: string; column_name: string }>>`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
    `;

    const columnsByTable = new Map<string, Set<string>>();
    for (const row of rows) {
      const columns = columnsByTable.get(row.table_name) ?? new Set<string>();
      columns.add(row.column_name);
      columnsByTable.set(row.table_name, columns);
    }

    const missing: string[] = [];

    for (const model of Prisma.dmmf.datamodel.models) {
      const table = model.dbName ?? model.name;
      const columns = columnsByTable.get(table);

      if (columns === undefined) {
        missing.push(`tabla ${table} (modelo ${model.name})`);
        continue;
      }

      for (const field of model.fields) {
        // Las relaciones no son columnas: la columna es la clave foranea escalar.
        if (field.kind === 'object') continue;
        const column = field.dbName ?? field.name;
        if (!columns.has(column)) missing.push(`${table}.${column} (modelo ${model.name})`);
      }
    }

    expect(missing).toEqual([]);
  });

  it('el schema declara los modelos de la spec §4', () => {
    const tables = Prisma.dmmf.datamodel.models.map((model) => model.dbName ?? model.name).sort();

    expect(tables).toEqual([
      'alarm',
      'alarm_occurrence',
      'audit_log',
      'channel_link',
      'conversation_state',
      'device',
      'device_event',
      'device_nonce',
      'inbound_message',
      'notification',
      'pairing',
    ]);
  });
});
