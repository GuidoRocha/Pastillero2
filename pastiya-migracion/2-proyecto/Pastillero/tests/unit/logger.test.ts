import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig, type Config } from '../../src/config.js';
import { buildLoggerOptions, isPrettyAvailable } from '../../src/shared/logger.js';

function configWith(nodeEnv: 'development' | 'test' | 'production'): Config {
  return loadConfig({
    NODE_ENV: nodeEnv,
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/pastillero?schema=public',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: nodeEnv === 'production' ? 'telegram' : 'fake',
    TELEGRAM_BOT_TOKEN: 'x'.repeat(20),
    LLM_PROVIDER: nodeEnv === 'production' ? 'gemini' : 'fake',
    LLM_MODEL: 'modelo-de-prueba',
    GEMINI_API_KEY: 'x'.repeat(20),
    STT_PROVIDER: 'fake',
    ADMIN_TOKEN: 'x'.repeat(40),
  });
}

describe('buildLoggerOptions', () => {
  it('redacta secretos y datos de contacto', () => {
    const { redact } = buildLoggerOptions({ config: configWith('production') });
    const paths = Array.isArray(redact) ? redact : (redact?.paths ?? []);

    for (const path of ['secret', 'token', 'externalId', 'authorization', 'password']) {
      expect(paths).toContain(path);
    }
    expect(Array.isArray(redact) ? undefined : redact?.censor).toBe('[redactado]');
  });

  it('en produccion sale JSON, sin transport', () => {
    expect(buildLoggerOptions({ config: configWith('production') }).transport).toBeUndefined();
  });

  it('en tests sale JSON, para no ensuciar la salida de Vitest', () => {
    expect(buildLoggerOptions({ config: configWith('test') }).transport).toBeUndefined();
  });

  it('en desarrollo usa pino-pretty si esta instalado', () => {
    const options = buildLoggerOptions({
      config: configWith('development'),
      prettyAvailable: true,
    });

    expect(options.transport).toMatchObject({ target: 'pino-pretty' });
  });

  it('en desarrollo sin pino-pretty cae a JSON en vez de romper (pasa en docker)', () => {
    const options = buildLoggerOptions({
      config: configWith('development'),
      prettyAvailable: false,
    });

    expect(options.transport).toBeUndefined();
  });

  it('detecta pino-pretty en el repo, donde si es una dependencia de desarrollo', () => {
    expect(isPrettyAvailable()).toBe(true);
  });
});
