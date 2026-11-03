import { randomBytes, randomUUID } from 'node:crypto';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { createJobQueue, type JobQueue } from '../../src/shared/jobs.js';
import { createTestPrisma } from './helpers.js';

/**
 * pg-boss real contra Postgres (spec §3): encolar dentro de una transaccion de
 * Prisma, workers que corren, `singletonKey` y `startAfter` con delays cortos.
 */
describe('pg-boss', () => {
  const prisma = createTestPrisma();
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL:
      [process.env['TEST_DATABASE_URL'], process.env['DATABASE_URL']].find(
        (u) => u !== undefined && u.trim() !== '',
      ) ?? 'postgresql://x:x@localhost:5432/x',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: 'fake',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
    WORKER_ENABLED: 'true',
  });
  let jobs: JobQueue;

  beforeAll(async () => {
    await prisma.$connect();
    jobs = createJobQueue(config, pino({ level: 'silent' }));
    await jobs.start();
  });

  afterAll(async () => {
    await jobs.stop();
    await prisma.$disconnect();
  });

  const waitFor = async (predicate: () => boolean, timeoutMs = 15_000): Promise<void> => {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > timeoutMs) throw new Error('timeout esperando al worker');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };

  it('un job encolado en una transaccion que hace rollback no existe; el que commitea, corre', async () => {
    const seen: string[] = [];
    await jobs.work('missed-fallback', async ({ occurrenceId }) => {
      seen.push(occurrenceId);
    });

    const rolledBack = `rb-${randomUUID()}`;
    await prisma
      .$transaction(async (tx) => {
        await jobs.sendInTx(tx, 'missed-fallback', { occurrenceId: rolledBack });
        throw new Error('rollback a proposito');
      })
      .catch(() => undefined);

    const committed = `ok-${randomUUID()}`;
    await prisma.$transaction(async (tx) => {
      await jobs.sendInTx(tx, 'missed-fallback', { occurrenceId: committed });
    });

    await waitFor(() => seen.includes(committed));
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(seen).toContain(committed);
    expect(seen).not.toContain(rolledBack);
  });

  it('singletonKey: el mismo job pendiente no se encola dos veces', async () => {
    const seen: string[] = [];
    await jobs.work('occurrence-watchdog', async ({ occurrenceId }) => {
      seen.push(occurrenceId);
    });

    const key = `occ-${randomUUID()}`;
    await jobs.send(
      'occurrence-watchdog',
      { occurrenceId: key },
      { singletonKey: key, startAfterS: 2 },
    );
    await jobs.send(
      'occurrence-watchdog',
      { occurrenceId: key },
      { singletonKey: key, startAfterS: 2 },
    );

    await waitFor(() => seen.includes(key));
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect(seen.filter((id) => id === key)).toHaveLength(1);
  });

  it('startAfter: un job con delay no corre antes de tiempo', async () => {
    const seenAt: number[] = [];
    await jobs.work('heartbeat', async () => {
      seenAt.push(Date.now());
    });
    const sentAt = Date.now();
    await jobs.send('heartbeat', {}, { startAfterS: 3, singletonKey: `hb-${randomUUID()}` });

    await waitFor(() => seenAt.length > 0);
    expect((seenAt[0] ?? 0) - sentAt).toBeGreaterThanOrEqual(2_500);
  });

  it('un handler que tira se reintenta segun la politica de la cola', async () => {
    let attempts = 0;
    await jobs.work('event-sweeper', async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('primer intento falla');
    });
    await jobs.send('event-sweeper', {}, { singletonKey: `sw-${randomUUID()}` });

    await waitFor(() => attempts >= 2, 30_000);
    expect(attempts).toBeGreaterThanOrEqual(2);
  });
});
