import type { PrismaClient } from '@prisma/client';
import type { Config } from '../../config.js';
import { describeError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { captureException } from '../../shared/sentry.js';
import type { Clock } from '../../shared/time.js';
import { texts } from '../../texts/es-AR.js';
import { AdminRepository } from '../admin/repository.js';
import type { ChannelRegistry } from '../channels/registry.js';
import type { WhatsAppAdapter } from '../channels/whatsapp/adapter.js';
import { WHATSAPP_TEMPLATES } from '../channels/whatsapp/templates.js';

/**
 * Jobs de operacion (spec §10 y §12, ADR 0023).
 *
 * - `retention` (diario 04:00, DEFAULT_TZ): purga con los plazos de §10.
 * - `ops-report` (diario 09:00): tasa de `failed` de las ultimas 24 h por encima
 *   de `ALERT_FAILED_RATE`, o una plantilla de WhatsApp PAUSED/DISABLED/REJECTED
 *   -> aviso al contacto de operacion (Telegram o fake), `error` en el log y Sentry.
 */

export interface OpsDeps {
  readonly prisma: PrismaClient;
  readonly config: Config;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly registry: ChannelRegistry;
}

export const INBOUND_RAW_RETENTION_DAYS = 30;
export const NONCE_RETENTION_DAYS = 1;

export async function runRetention(deps: OpsDeps): Promise<Record<string, number>> {
  const purged = await new AdminRepository(deps.prisma).purge(deps.clock.now(), {
    events: deps.config.behavior.retentionEventsDays,
    occurrences: deps.config.behavior.retentionOccurrencesDays,
    inboundRaw: INBOUND_RAW_RETENTION_DAYS,
    nonces: NONCE_RETENTION_DAYS,
  });
  deps.logger.info(purged, 'retention: purga diaria');
  return purged;
}

export interface OpsProblem {
  readonly kind: 'failed_rate' | 'template';
  readonly detail: string;
}

/** Puro: decide si la tasa de fallas amerita alerta. Con pocas notificaciones no se alerta. */
export function failedRateProblem(
  failedRate: number,
  total: number,
  threshold: number,
  minSample = 5,
): OpsProblem | null {
  if (total < minSample || failedRate < threshold) return null;
  return {
    kind: 'failed_rate',
    detail: texts.ops.failedRate({ rate: Math.round(failedRate * 100), total }),
  };
}

export async function runOpsReport(deps: OpsDeps): Promise<OpsProblem[]> {
  const now = deps.clock.now();
  const admin = new AdminRepository(deps.prisma);
  const problems: OpsProblem[] = [];

  const stats = await admin.deliveryStats(now);
  const rate = failedRateProblem(stats.failedRate, stats.total, deps.config.ops.alertFailedRate);
  if (rate !== null) problems.push(rate);

  const wa = deps.config.channel.whatsapp;
  if (deps.registry.has('whatsapp') && wa.wabaId !== undefined) {
    try {
      const adapter = deps.registry.get('whatsapp') as WhatsAppAdapter;
      const remote = await adapter.listTemplates(wa.wabaId);
      for (const name of Object.keys(WHATSAPP_TEMPLATES)) {
        const found = remote.find((t) => t.name === name && t.language === 'es_AR');
        const status = found?.status ?? 'MISSING';
        if (status !== 'APPROVED' && status !== 'PENDING') {
          problems.push({ kind: 'template', detail: texts.ops.template({ name, status }) });
        }
      }
    } catch (error) {
      deps.logger.warn({ err: error }, 'ops-report: no se pudo consultar las plantillas');
    }
  }

  if (problems.length === 0) {
    deps.logger.info(
      { failed_rate: stats.failedRate, total_24h: stats.total },
      'ops-report: sin problemas',
    );
    return problems;
  }

  const summary = texts.ops.alert({ lines: problems.map((p) => p.detail) });
  deps.logger.error({ problems }, 'ops-report: hay problemas de operacion');
  captureException(new Error(summary), { problems });

  const ops = deps.config.ops;
  if (ops.alertChannel !== undefined && ops.alertExternalId !== undefined) {
    if (!deps.registry.has(ops.alertChannel)) {
      deps.logger.error({ channel: ops.alertChannel }, 'ops-report: canal de alerta sin adapter');
      return problems;
    }
    try {
      await deps.registry
        .get(ops.alertChannel)
        .sendText(
          { id: 'ops', channel: ops.alertChannel, externalId: ops.alertExternalId },
          summary,
        );
    } catch (error) {
      deps.logger.error({ err: error }, `ops-report: no se pudo avisar: ${describeError(error)}`);
    }
  }
  return problems;
}
