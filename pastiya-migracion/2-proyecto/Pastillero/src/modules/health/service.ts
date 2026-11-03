import { performance } from 'node:perf_hooks';
import type { PrismaClient } from '../../shared/prisma.js';
import { describeError } from '../../shared/errors.js';

/**
 * Chequeos de salud (spec §12, corregido por ADR 0008).
 *
 * - `/health` es liveness: responde 200 mientras el proceso este vivo.
 * - `/ready` corre estas sondas y responde 503 si alguna falla. Es la que mira
 *   el healthcheck de docker compose y el monitoreo.
 */

export interface ReadinessProbe {
  readonly name: string;
  check(): Promise<void>;
}

export interface ProbeResult {
  readonly status: 'ok' | 'error';
  readonly durationMs: number;
  readonly error?: string;
}

export interface ReadinessReport {
  readonly ready: boolean;
  readonly checks: Readonly<Record<string, ProbeResult>>;
}

/** Corre todas las sondas en paralelo: una lenta no esconde a las demas. */
export async function runProbes(probes: readonly ReadinessProbe[]): Promise<ReadinessReport> {
  const results = await Promise.all(
    probes.map(async (probe): Promise<readonly [string, ProbeResult]> => {
      const startedAt = performance.now();
      try {
        await probe.check();
        return [probe.name, { status: 'ok', durationMs: elapsedSince(startedAt) }];
      } catch (error) {
        return [
          probe.name,
          { status: 'error', durationMs: elapsedSince(startedAt), error: describeError(error) },
        ];
      }
    }),
  );

  return {
    ready: results.every(([, result]) => result.status === 'ok'),
    checks: Object.fromEntries(results),
  };
}

function elapsedSince(startedAt: number): number {
  return Math.round(performance.now() - startedAt);
}

export function createDatabaseProbe(prisma: PrismaClient): ReadinessProbe {
  return {
    name: 'database',
    async check() {
      await prisma.$queryRaw`SELECT 1`;
    },
  };
}
