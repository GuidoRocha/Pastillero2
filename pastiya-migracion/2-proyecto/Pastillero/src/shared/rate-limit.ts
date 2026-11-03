import type { FastifyRequest } from 'fastify';
import { RateLimitedError } from './errors.js';
import type { Clock } from './time.js';

/**
 * Rate limit de ventana deslizante.
 *
 * - Pastilleros (spec §7): 60 requests cada 10 minutos por `device_code`, en
 *   Postgres, contando los nonces que la autenticacion ya guarda (ADR 0017 / 0023):
 *   cero tablas nuevas y vale con varias replicas.
 * - Webhooks y admin (spec §11): por IP, en memoria del proceso; protege de un
 *   cliente en loop, no de un ataque distribuido.
 */

export const DEVICE_RATE_LIMIT_MAX = 60;
export const DEVICE_RATE_LIMIT_WINDOW_MS = 10 * 60_000;
export const WEBHOOK_RATE_LIMIT_MAX = 300;
export const ADMIN_RATE_LIMIT_MAX = 60;
export const IP_RATE_LIMIT_WINDOW_MS = 60_000;

export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly remaining: number;
  /** Segundos hasta que vuelva a haber cupo; 0 si `allowed`. */
  readonly retryAfterS: number;
}

export interface RateLimiter {
  hit(key: string): Promise<RateLimitDecision> | RateLimitDecision;
}

export class SlidingWindowRateLimiter implements RateLimiter {
  readonly #hits = new Map<string, number[]>();
  readonly #max: number;
  readonly #windowMs: number;
  readonly #clock: Clock;

  constructor(clock: Clock, max = DEVICE_RATE_LIMIT_MAX, windowMs = DEVICE_RATE_LIMIT_WINDOW_MS) {
    this.#clock = clock;
    this.#max = max;
    this.#windowMs = windowMs;
  }

  hit(key: string): RateLimitDecision {
    const now = this.#clock.now().getTime();
    const cutoff = now - this.#windowMs;

    const recent = (this.#hits.get(key) ?? []).filter((at) => at > cutoff);

    if (recent.length >= this.#max) {
      const oldest = recent[0] ?? now;
      this.#hits.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        retryAfterS: Math.max(1, Math.ceil((oldest + this.#windowMs - now) / 1000)),
      };
    }

    recent.push(now);
    this.#hits.set(key, recent);
    return { allowed: true, remaining: this.#max - recent.length, retryAfterS: 0 };
  }

  /** Saca las claves sin actividad en la ventana. Para que el mapa no crezca sin tope. */
  prune(): void {
    const cutoff = this.#clock.now().getTime() - this.#windowMs;
    for (const [key, hits] of this.#hits) {
      if (hits.every((at) => at <= cutoff)) this.#hits.delete(key);
    }
  }

  get size(): number {
    return this.#hits.size;
  }
}

/** Lo que el limitador por Postgres necesita saber: cuantos requests autenticados hubo. */
export interface RequestCounter {
  /** Requests (nonces) del pastillero desde `since`, incluido el actual. */
  countSince(key: string, since: Date): Promise<number>;
  /** Instante del request mas viejo dentro de la ventana, para calcular `Retry-After`. */
  oldestSince(key: string, since: Date): Promise<Date | null>;
}

/**
 * Decision pura: con `count` requests en la ventana (incluido el actual) y el mas
 * viejo en `oldest`, ¿pasa?
 */
export function decide(
  count: number,
  oldest: Date | null,
  now: Date,
  max: number,
  windowMs: number,
): RateLimitDecision {
  if (count <= max) return { allowed: true, remaining: max - count, retryAfterS: 0 };
  const oldestMs = oldest?.getTime() ?? now.getTime();
  return {
    allowed: false,
    remaining: 0,
    retryAfterS: Math.max(1, Math.ceil((oldestMs + windowMs - now.getTime()) / 1000)),
  };
}

export class PostgresRateLimiter implements RateLimiter {
  readonly #counter: RequestCounter;
  readonly #clock: Clock;
  readonly #max: number;
  readonly #windowMs: number;

  constructor(
    counter: RequestCounter,
    clock: Clock,
    max = DEVICE_RATE_LIMIT_MAX,
    windowMs = DEVICE_RATE_LIMIT_WINDOW_MS,
  ) {
    this.#counter = counter;
    this.#clock = clock;
    this.#max = max;
    this.#windowMs = windowMs;
  }

  async hit(key: string): Promise<RateLimitDecision> {
    const now = this.#clock.now();
    const since = new Date(now.getTime() - this.#windowMs);
    const count = await this.#counter.countSince(key, since);
    const oldest = count > this.#max ? await this.#counter.oldestSince(key, since) : null;
    return decide(count, oldest, now, this.#max, this.#windowMs);
  }
}

/** Hook `onRequest` de Fastify: rate limit por IP para webhooks y admin. */
export function ipRateLimitHook(limiter: RateLimiter, scope: string) {
  return async (request: FastifyRequest): Promise<void> => {
    const decision = await limiter.hit(`${scope}:${request.ip}`);
    if (decision.allowed) return;
    request.log.warn({ scope, retry_after_s: decision.retryAfterS }, 'rate limit por IP');
    throw new RateLimitedError('Demasiados requests', { retryAfterS: decision.retryAfterS });
  };
}
