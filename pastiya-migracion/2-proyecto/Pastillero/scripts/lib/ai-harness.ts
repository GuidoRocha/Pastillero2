import type { Buffer } from 'node:buffer';
import { performance } from 'node:perf_hooks';
import { wavDurationSeconds } from '../../src/modules/ai/audio.js';
import { AiProviderError } from '../../src/modules/ai/errors.js';
import {
  LLM_TIMEOUT_MS,
  type ChatTurn,
  type LlmProvider,
  type RawCompletion,
} from '../../src/modules/ai/llm/client.js';
import { STT_TIMEOUT_MS, type SttProvider } from '../../src/modules/ai/stt/client.js';

/**
 * Arnes para verificar la IA contra los proveedores reales sin pasarse de los topes del
 * plan gratuito (ADR 0024). Lo usan solo los scripts (ai:smoke, eval:ai, eval:stt,
 * e2e:real): en produccion un 429 no se reintenta, cae al flujo guiado (spec §9).
 *
 * - `Pacer`: pausa minima entre llamadas y reintento ante 429/5xx, esperando lo que pida
 *   el proveedor (`RetryInfo` de Google, `retry-after` de Groq/OpenAI) o con backoff; tras
 *   un 429 espacia mas las llamadas. Una cuota diaria agotada corta con `DailyQuotaError`.
 * - Tope duro de pedidos HTTP por corrida (`maxCalls`, reintentos incluidos): pase lo que
 *   pase, un script no puede hacer mas llamadas que esas (`CallBudgetError`).
 * - `instrumentLlm` / `instrumentStt`: envuelven al proveedor crudo y registran cada
 *   llamada: latencia, tokens, segundos de audio y el texto exacto que devolvio.
 */

/** Cortes que terminan la corrida entera: seguir no sirve o no esta permitido. */
export class RunStop extends Error {}

export class DailyQuotaError extends RunStop {
  override readonly name = 'DailyQuotaError';
}

export class CallBudgetError extends RunStop {
  override readonly name = 'CallBudgetError';
}

export interface PacerOptions {
  /** Pausa minima entre el comienzo de dos llamadas. */
  readonly minIntervalMs: number;
  /** Reintentos por llamada ante 429 o 5xx. */
  readonly maxRetries?: number;
  /** Espera si el proveedor no dice cuanto: se duplica en cada reintento. */
  readonly backoffMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
  /** Para avisar en consola que se esta esperando y por que. */
  readonly onWait?: (ms: number, why: string) => void;
  /** Tope de pedidos HTTP de esta corrida, reintentos incluidos (default: sin tope). */
  readonly maxCalls?: number;
}

const MAX_INTERVAL_MS = 60_000;
const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export class Pacer {
  readonly #sleep: (ms: number) => Promise<void>;
  readonly #now: () => number;
  readonly #maxRetries: number;
  readonly #backoffMs: number;
  readonly #onWait: ((ms: number, why: string) => void) | undefined;
  readonly #maxCalls: number;
  #intervalMs: number;
  #lastStart = Number.NEGATIVE_INFINITY;
  /** Pedidos HTTP hechos en esta corrida, reintentos incluidos. */
  calls = 0;
  /** Reintentos de la ultima llamada (tambien si termino en error). */
  lastRetries = 0;

  constructor(options: PacerOptions) {
    this.#intervalMs = options.minIntervalMs;
    this.#maxRetries = options.maxRetries ?? 5;
    this.#backoffMs = options.backoffMs ?? 5_000;
    this.#sleep = options.sleep ?? defaultSleep;
    this.#now = options.now ?? Date.now;
    this.#onWait = options.onWait;
    this.#maxCalls = options.maxCalls ?? Number.POSITIVE_INFINITY;
  }

  get intervalMs(): number {
    return this.#intervalMs;
  }

  /** Corre `attempt` respetando la pausa; devuelve el valor y la latencia del intento que salio. */
  async run<T>(attempt: () => Promise<T>): Promise<{ value: T; latencyMs: number }> {
    this.lastRetries = 0;
    for (;;) {
      const wait = this.#lastStart + this.#intervalMs - this.#now();
      if (wait > 0) await this.#sleep(wait);
      if (this.calls >= this.#maxCalls) {
        throw new CallBudgetError(
          `tope de ${this.#maxCalls} pedidos por corrida alcanzado: se corta para no seguir consumiendo`,
        );
      }
      this.calls += 1;
      this.#lastStart = this.#now();
      const startedAt = performance.now();
      try {
        const value = await attempt();
        return { value, latencyMs: Math.round(performance.now() - startedAt) };
      } catch (error) {
        if (!(error instanceof AiProviderError)) throw error;
        if (error.dailyQuota) {
          throw new DailyQuotaError(`${error.provider}: cuota diaria agotada (${error.message})`, {
            cause: error,
          });
        }
        if (!error.retryable || this.lastRetries >= this.#maxRetries) throw error;
        this.lastRetries += 1;
        if (error.status === 429) {
          this.#intervalMs = Math.min(MAX_INTERVAL_MS, Math.max(1_000, this.#intervalMs * 1.5));
        }
        const delay = (error.retryAfterMs ?? this.#backoffMs * 2 ** (this.lastRetries - 1)) + 250;
        this.#onWait?.(delay, `${error.status ?? 'error'} de ${error.provider}`);
        await this.#sleep(delay);
      }
    }
  }
}

// --- registro de llamadas -------------------------------------------------------------------

export interface CallRecord {
  readonly kind: 'llm' | 'stt';
  /** Para que fue: id del caso, paso del recorrido. */
  readonly label: string;
  readonly provider: string;
  readonly model: string;
  readonly ok: boolean;
  /** Del intento que salio bien, sin contar esperas. */
  readonly latencyMs: number | null;
  readonly retries: number;
  readonly error?: string;
  /** LLM: el texto exacto que devolvio el modelo. */
  readonly raw?: string;
  readonly finishReason?: string | null;
  readonly tokens?: RawCompletion['tokens'];
  /** STT: duracion del audio y lo que transcribio. */
  readonly audioSeconds?: number;
  readonly transcript?: string;
}

export class CallLog {
  readonly records: CallRecord[] = [];
  label = '';

  /** Las llamadas registradas desde `mark()`. */
  since(mark: number): CallRecord[] {
    return this.records.slice(mark);
  }

  mark(): number {
    return this.records.length;
  }
}

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Envuelve un `LlmProvider`: cada intento lleva su propio timeout, no el que arma
 * `interpretWithRetry` antes de una posible espera por 429. Por defecto es el de
 * produccion (8 s); los evals usan uno largo para medir la interpretacion aparte de la
 * latencia, y el reporte cuenta cuantas llamadas pasaron los 8 s.
 */
export function instrumentLlm(
  provider: LlmProvider,
  pacer: Pacer,
  log: CallLog,
  options: { readonly timeoutMs?: number } = {},
): LlmProvider {
  const timeoutMs = options.timeoutMs ?? LLM_TIMEOUT_MS;
  return {
    name: provider.name,
    model: provider.model,
    async complete(system: string, turns: readonly ChatTurn[]): Promise<RawCompletion> {
      const base = {
        kind: 'llm' as const,
        label: log.label,
        provider: provider.name,
        model: provider.model,
      };
      try {
        const { value, latencyMs } = await pacer.run(() =>
          provider.complete(system, turns, AbortSignal.timeout(timeoutMs)),
        );
        log.records.push({
          ...base,
          ok: true,
          latencyMs,
          retries: pacer.lastRetries,
          raw: value.text,
          finishReason: value.finishReason ?? null,
          tokens: value.tokens,
        });
        return value;
      } catch (error) {
        log.records.push({
          ...base,
          ok: false,
          latencyMs: null,
          retries: pacer.lastRetries,
          error: describe(error),
        });
        throw error;
      }
    },
  };
}

export function instrumentStt(provider: SttProvider, pacer: Pacer, log: CallLog): SttProvider {
  return {
    name: provider.name,
    model: provider.model,
    async transcribe(wav: Buffer): Promise<string> {
      const base = {
        kind: 'stt' as const,
        label: log.label,
        provider: provider.name,
        model: provider.model,
        audioSeconds: wavDurationSeconds(wav),
      };
      try {
        const { value, latencyMs } = await pacer.run(() =>
          provider.transcribe(wav, AbortSignal.timeout(STT_TIMEOUT_MS)),
        );
        log.records.push({
          ...base,
          ok: true,
          latencyMs,
          retries: pacer.lastRetries,
          transcript: value,
        });
        return value;
      } catch (error) {
        log.records.push({
          ...base,
          ok: false,
          latencyMs: null,
          retries: pacer.lastRetries,
          error: describe(error),
        });
        throw error;
      }
    },
  };
}

// --- precios y costo ------------------------------------------------------------------------

/**
 * Precios del plan pago estandar en USD, verificados en la documentacion de cada proveedor
 * (ai.google.dev/gemini-api/docs/pricing, console.groq.com/docs/speech-to-text). El plan
 * gratuito no cobra: el costo estimado es lo que saldria con facturacion activa.
 */
export const PRICES_CHECKED_AT = '2026-09-23';

interface LlmPrice {
  readonly inputPerM: number;
  readonly outputPerM: number;
  readonly cachedInputPerM: number;
}

interface SttPrice {
  readonly perHour: number;
  readonly minBilledSeconds: number;
}

const LLM_PRICES: Readonly<Record<string, LlmPrice>> = {
  'gemini-3.5-flash-lite': { inputPerM: 0.3, outputPerM: 2.5, cachedInputPerM: 0.03 },
  'gemini-3.1-flash-lite': { inputPerM: 0.25, outputPerM: 1.5, cachedInputPerM: 0.025 },
};

const STT_PRICES: Readonly<Record<string, SttPrice>> = {
  'whisper-large-v3-turbo': { perHour: 0.04, minBilledSeconds: 10 },
  'whisper-large-v3': { perHour: 0.111, minBilledSeconds: 10 },
};

/** Costo de una llamada; `null` si el modelo no esta en la tabla. Las fallidas no se cobran. */
export function callCostUsd(record: CallRecord): number | null {
  if (record.kind === 'llm') {
    const price = LLM_PRICES[record.model];
    if (price === undefined) return null;
    if (!record.ok || record.tokens === undefined) return 0;
    const input = record.tokens.input ?? 0;
    const cached = Math.min(input, record.tokens.cached ?? 0);
    const output = (record.tokens.output ?? 0) + (record.tokens.thoughts ?? 0);
    return (
      ((input - cached) * price.inputPerM +
        cached * price.cachedInputPerM +
        output * price.outputPerM) /
      1_000_000
    );
  }
  const price = STT_PRICES[record.model];
  if (price === undefined) return null;
  if (!record.ok) return 0;
  const billed = Math.max(price.minBilledSeconds, record.audioSeconds ?? 0);
  return (billed / 3600) * price.perHour;
}

export interface CallSummary {
  readonly calls: number;
  readonly failed: number;
  readonly retries: number;
  readonly latency: { readonly p50: number; readonly p95: number; readonly max: number } | null;
  readonly tokens: {
    readonly input: number;
    readonly output: number;
    readonly thoughts: number;
    readonly cached: number;
  };
  readonly audioSeconds: number;
  /** Timeout de produccion contra el que se cuenta `overProductionTimeout` (`LLM_TIMEOUT_MS`). */
  readonly productionTimeoutMs: number;
  /** Llamadas al LLM que tardaron mas que el timeout de produccion: ahi la persona veria el menu. */
  readonly overProductionTimeout: number;
  /** `null` si algun modelo no tiene precio en la tabla. */
  readonly costUsd: number | null;
}

export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

export function summarize(
  records: readonly CallRecord[],
  productionTimeoutMs: number = LLM_TIMEOUT_MS,
): CallSummary {
  const latencies = records
    .map((r) => r.latencyMs)
    .filter((l): l is number => l !== null)
    .sort((a, b) => a - b);
  let costUsd: number | null = 0;
  for (const record of records) {
    const cost = callCostUsd(record);
    costUsd = cost === null || costUsd === null ? null : costUsd + cost;
  }
  const sum = (pick: (r: CallRecord) => number | null | undefined): number =>
    records.reduce((total, r) => total + (pick(r) ?? 0), 0);
  return {
    calls: records.length,
    failed: records.filter((r) => !r.ok).length,
    retries: sum((r) => r.retries),
    latency:
      latencies.length === 0
        ? null
        : {
            p50: percentile(latencies, 50),
            p95: percentile(latencies, 95),
            max: latencies.at(-1) ?? 0,
          },
    tokens: {
      input: sum((r) => r.tokens?.input),
      output: sum((r) => r.tokens?.output),
      thoughts: sum((r) => r.tokens?.thoughts),
      cached: sum((r) => r.tokens?.cached),
    },
    audioSeconds: sum((r) => r.audioSeconds),
    productionTimeoutMs,
    overProductionTimeout: records.filter(
      (r) => r.kind === 'llm' && r.latencyMs !== null && r.latencyMs > productionTimeoutMs,
    ).length,
    costUsd,
  };
}

export function formatUsd(value: number | null): string {
  if (value === null) return 'sin precio en la tabla';
  return `US$ ${value < 0.01 ? value.toFixed(6) : value.toFixed(4)}`;
}

export function formatTokens(tokens: RawCompletion['tokens'] | undefined): string {
  if (tokens === undefined) return '-';
  const extra = [
    typeof tokens.thoughts === 'number' ? `razon. ${tokens.thoughts}` : null,
    typeof tokens.cached === 'number' ? `cache ${tokens.cached}` : null,
  ].filter((part) => part !== null);
  return `${tokens.input ?? '?'} -> ${tokens.output ?? '?'}${extra.length > 0 ? ` (${extra.join(', ')})` : ''}`;
}

/** Una linea por llamada, para los reportes. */
export function formatCall(record: CallRecord): string {
  const what =
    record.kind === 'llm'
      ? `tokens ${formatTokens(record.tokens)}`
      : `audio ${(record.audioSeconds ?? 0).toFixed(1)} s`;
  const status = record.ok ? '' : ` FALLO: ${record.error ?? ''}`;
  const retries = record.retries > 0 ? ` · ${record.retries} reintento(s) por 429/5xx` : '';
  return `${record.kind.toUpperCase()} ${record.label} · ${record.model} · ${record.latencyMs ?? '-'} ms · ${what} · ${formatUsd(callCostUsd(record))}${retries}${status}`;
}

export function formatSummary(title: string, summary: CallSummary): string {
  const lat =
    summary.latency === null
      ? 'sin llamadas exitosas'
      : `latencia p50 ${summary.latency.p50} ms · p95 ${summary.latency.p95} ms · max ${summary.latency.max} ms`;
  const tokens =
    summary.tokens.input + summary.tokens.output > 0
      ? ` · tokens ${summary.tokens.input} entrada / ${summary.tokens.output} salida / ${summary.tokens.thoughts} razonamiento / ${summary.tokens.cached} de cache`
      : '';
  const audio = summary.audioSeconds > 0 ? ` · ${summary.audioSeconds.toFixed(1)} s de audio` : '';
  const slow =
    summary.overProductionTimeout > 0
      ? ` · ${summary.overProductionTimeout} tardaron mas de ${summary.productionTimeoutMs / 1000} s (en produccion, menu en vez de interpretacion)`
      : '';
  return `${title}: ${summary.calls} llamadas (${summary.failed} fallidas, ${summary.retries} reintentos por 429/5xx) · ${lat}${tokens}${audio}${slow} · costo ${formatUsd(summary.costUsd)}`;
}
