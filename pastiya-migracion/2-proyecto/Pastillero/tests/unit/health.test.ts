import { randomBytes } from 'node:crypto';
import { pino } from 'pino';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import { runProbes, type ReadinessProbe } from '../../src/modules/health/service.js';

function testConfig(): Config {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/pastillero?schema=public',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: 'fake',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
  });
}

const silentLogger = pino({ level: 'silent' });

function okProbe(name: string): ReadinessProbe {
  return { name, check: () => Promise.resolve() };
}

function failingProbe(name: string, message: string): ReadinessProbe {
  return { name, check: () => Promise.reject(new Error(message)) };
}

describe('runProbes', () => {
  it('esta listo cuando todas las sondas pasan', async () => {
    const report = await runProbes([okProbe('database'), okProbe('queue')]);

    expect(report.ready).toBe(true);
    expect(report.checks['database']?.status).toBe('ok');
    expect(report.checks['queue']?.status).toBe('ok');
  });

  it('no esta listo si falla una, y dice cual', async () => {
    const report = await runProbes([okProbe('queue'), failingProbe('database', 'sin conexion')]);

    expect(report.ready).toBe(false);
    expect(report.checks['queue']?.status).toBe('ok');
    expect(report.checks['database']?.status).toBe('error');
    expect(report.checks['database']?.error).toContain('sin conexion');
  });

  it('esta listo cuando no hay ninguna sonda que correr', async () => {
    await expect(runProbes([])).resolves.toEqual({ ready: true, checks: {} });
  });
});

describe('rutas de salud', () => {
  const apps: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  async function build(probes: readonly ReadinessProbe[]) {
    const app = await buildApp({ config: testConfig(), logger: silentLogger, probes });
    apps.push(app);
    return app;
  }

  it('GET /health responde 200 aunque las dependencias esten caidas (ADR 0008)', async () => {
    const app = await build([failingProbe('database', 'sin conexion')]);

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok' });
  });

  it('GET /ready responde 200 con las dependencias sanas', async () => {
    const app = await build([okProbe('database')]);

    const response = await app.inject({ method: 'GET', url: '/ready' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'ok',
      checks: { database: { status: 'ok' } },
    });
  });

  it('GET /ready responde 503 si la base no contesta', async () => {
    const app = await build([failingProbe('database', 'connection refused')]);

    const response = await app.inject({ method: 'GET', url: '/ready' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      status: 'unavailable',
      checks: { database: { status: 'error' } },
    });
  });

  it('una ruta que no existe responde 404 con texto en castellano', async () => {
    const app = await build([okProbe('database')]);

    const response = await app.inject({ method: 'GET', url: '/no-existe' });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: 'not_found' });
  });

  it('devuelve el request_id que mando el cliente', async () => {
    const app = await build([okProbe('database')]);

    const response = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'req-de-prueba' },
    });

    expect(response.headers['x-request-id']).toBe('req-de-prueba');
  });
});
