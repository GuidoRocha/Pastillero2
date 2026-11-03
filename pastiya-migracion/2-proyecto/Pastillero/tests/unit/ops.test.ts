import { describe, expect, it } from 'vitest';
import { esc, page } from '../../src/modules/admin/html.js';
import { failedRateProblem } from '../../src/modules/watchdog/ops.js';
import { MetricsRegistry } from '../../src/shared/metrics.js';
import {
  decide,
  DEVICE_RATE_LIMIT_MAX,
  DEVICE_RATE_LIMIT_WINDOW_MS,
  PostgresRateLimiter,
  SlidingWindowRateLimiter,
  type RequestCounter,
} from '../../src/shared/rate-limit.js';
import { FixedClock } from '../../src/shared/time.js';

const NOW = new Date('2026-09-24T12:00:00.000Z');

describe('rate limit por Postgres (ADR 0023)', () => {
  it('decide: pasa hasta el maximo incluido; despues 429 con Retry-After desde el mas viejo', () => {
    expect(decide(60, null, NOW, 60, 600_000)).toEqual({
      allowed: true,
      remaining: 0,
      retryAfterS: 0,
    });
    expect(decide(1, null, NOW, 60, 600_000).remaining).toBe(59);
    const oldest = new Date(NOW.getTime() - 500_000);
    expect(decide(61, oldest, NOW, 60, 600_000)).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterS: 100,
    });
    expect(decide(61, null, NOW, 60, 600_000).retryAfterS).toBe(600);
  });

  it('cuenta los nonces de la ventana del pastillero, no de otros', async () => {
    const seen = new Map<string, Date[]>();
    const counter: RequestCounter = {
      countSince: (key, since) =>
        Promise.resolve((seen.get(key) ?? []).filter((d) => d > since).length),
      oldestSince: (key, since) =>
        Promise.resolve((seen.get(key) ?? []).filter((d) => d > since)[0] ?? null),
    };
    const clock = new FixedClock(NOW.toISOString());
    const limiter = new PostgresRateLimiter(counter, clock, 3, 60_000);
    const hit = async (key: string) => {
      seen.set(key, [...(seen.get(key) ?? []), clock.now()]);
      return limiter.hit(key);
    };
    expect((await hit('PB-A')).allowed).toBe(true);
    expect((await hit('PB-A')).allowed).toBe(true);
    expect((await hit('PB-A')).allowed).toBe(true);
    expect((await hit('PB-B')).allowed).toBe(true);
    const fourth = await hit('PB-A');
    expect(fourth.allowed).toBe(false);
    expect(fourth.retryAfterS).toBe(60);
    clock.advanceBy(61_000);
    expect((await hit('PB-A')).allowed).toBe(true);
    expect(DEVICE_RATE_LIMIT_MAX).toBe(60);
    expect(DEVICE_RATE_LIMIT_WINDOW_MS).toBe(600_000);
  });

  it('la ventana deslizante en memoria sigue valiendo para IPs', () => {
    const limiter = new SlidingWindowRateLimiter(new FixedClock(NOW.toISOString()), 2, 1_000);
    expect(limiter.hit('ip:1').allowed).toBe(true);
    expect(limiter.hit('ip:1').allowed).toBe(true);
    expect(limiter.hit('ip:1').allowed).toBe(false);
    expect(limiter.hit('ip:2').allowed).toBe(true);
  });
});

describe('metricas', () => {
  it('cuenta, promedia latencias y devuelve un snapshot ordenado', () => {
    const registry = new MetricsRegistry(NOW);
    registry.increment('b');
    registry.increment('a', 2);
    registry.increment('a');
    registry.observeLatency('llm', 100);
    registry.observeLatency('llm', 300);
    const snapshot = registry.snapshot();
    expect(Object.keys(snapshot.counters)).toEqual(['a', 'b']);
    expect(snapshot.counters).toEqual({ a: 3, b: 1 });
    expect(snapshot.latencies['llm']).toEqual({ count: 2, avgMs: 200, maxMs: 300 });
    expect(snapshot.startedAt).toBe(NOW.toISOString());
    registry.reset();
    expect(registry.snapshot().counters).toEqual({});
  });
});

describe('reporte de operacion', () => {
  it('alerta por tasa de failed solo con muestra suficiente', () => {
    expect(failedRateProblem(0.5, 3, 0.2)).toBeNull();
    expect(failedRateProblem(0.1, 100, 0.2)).toBeNull();
    const problem = failedRateProblem(0.25, 40, 0.2);
    expect(problem?.kind).toBe('failed_rate');
    expect(problem?.detail).toContain('25 %');
    expect(problem?.detail).toContain('40');
  });
});

describe('admin html', () => {
  it('escapa todo lo que viene de la base', () => {
    expect(esc(`<script>alert("x")</script> & 'y'`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;',
    );
    expect(esc(null)).toBe('');
    expect(esc(3)).toBe('3');
    const html = page('T<i>tulo', '<p>ok</p>');
    expect(html).toContain('T&lt;i&gt;tulo');
    expect(html).toContain('<p>ok</p>');
    expect(html).not.toContain('<script');
  });
});
