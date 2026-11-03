/**
 * Contadores minimos en memoria (spec §12): se exponen en `/admin/metrics` y se
 * reinician con el proceso. Lo que necesita historia (notificaciones por estado
 * en 24 h, tasa de fallas) se calcula sobre la base en el momento de consultar.
 *
 * Un registro global es deliberado: son contadores de proceso, no de dominio, y
 * asi no hay que enhebrar una dependencia mas por cada modulo que cuenta algo.
 */

export interface LatencySummary {
  readonly count: number;
  readonly avgMs: number;
  readonly maxMs: number;
}

export interface MetricsSnapshot {
  readonly startedAt: string;
  readonly counters: Readonly<Record<string, number>>;
  readonly latencies: Readonly<Record<string, LatencySummary>>;
}

interface LatencyAccumulator {
  count: number;
  totalMs: number;
  maxMs: number;
}

export class MetricsRegistry {
  readonly #counters = new Map<string, number>();
  readonly #latencies = new Map<string, LatencyAccumulator>();
  readonly #startedAt: Date;

  constructor(startedAt: Date) {
    this.#startedAt = startedAt;
  }

  /** `name` con etiquetas como sufijo: `notifications.sent`, `device_events.confirmed`. */
  increment(name: string, by = 1): void {
    this.#counters.set(name, (this.#counters.get(name) ?? 0) + by);
  }

  observeLatency(name: string, ms: number): void {
    const acc = this.#latencies.get(name) ?? { count: 0, totalMs: 0, maxMs: 0 };
    acc.count += 1;
    acc.totalMs += ms;
    acc.maxMs = Math.max(acc.maxMs, ms);
    this.#latencies.set(name, acc);
  }

  snapshot(): MetricsSnapshot {
    const counters: Record<string, number> = {};
    for (const [name, value] of [...this.#counters].sort(([a], [b]) => a.localeCompare(b))) {
      counters[name] = value;
    }
    const latencies: Record<string, LatencySummary> = {};
    for (const [name, acc] of [...this.#latencies].sort(([a], [b]) => a.localeCompare(b))) {
      latencies[name] = {
        count: acc.count,
        avgMs: acc.count === 0 ? 0 : Math.round(acc.totalMs / acc.count),
        maxMs: acc.maxMs,
      };
    }
    return { startedAt: this.#startedAt.toISOString(), counters, latencies };
  }

  reset(): void {
    this.#counters.clear();
    this.#latencies.clear();
  }
}

/** Registro del proceso. Los tests que cuentan pueden llamar `metrics.reset()`. */
export const metrics = new MetricsRegistry(new Date());
