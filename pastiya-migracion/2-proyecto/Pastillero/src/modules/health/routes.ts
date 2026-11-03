import type { FastifyPluginAsync } from 'fastify';
import { runProbes, type ReadinessProbe } from './service.js';

export interface HealthRoutesOptions {
  readonly probes: readonly ReadinessProbe[];
}

/**
 * `/health` (liveness) y `/ready` (dependencias). Ver ADR 0008.
 *
 * Ninguna de las dos exige autenticacion: no revelan nada mas que si el proceso
 * y sus dependencias responden.
 */
export const healthRoutes: FastifyPluginAsync<HealthRoutesOptions> = async (fastify, options) => {
  fastify.get('/health', async () => ({
    status: 'ok' as const,
    uptime_s: Math.round(process.uptime()),
  }));

  fastify.get('/ready', async (_request, reply) => {
    const report = await runProbes(options.probes);
    return reply.code(report.ready ? 200 : 503).send({
      status: report.ready ? ('ok' as const) : ('unavailable' as const),
      checks: report.checks,
    });
  });
};
