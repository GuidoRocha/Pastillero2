import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../../src/config.js';

/**
 * El entorno minimo con el que el backend tiene que levantar en local:
 * sin ninguna credencial de servicio externo (CLAUDE.md: `CHANNEL=fake` y
 * `LLM_PROVIDER=fake` andan sin claves).
 *
 * El KEK se genera en cada corrida: no hay secretos fijos en los tests.
 */
function baseEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/pastillero?schema=public',
    DEVICE_SECRET_KEK: randomBytes(32).toString('base64'),
    CHANNEL: 'fake',
    LLM_PROVIDER: 'fake',
    STT_PROVIDER: 'fake',
    ...overrides,
  };
}

function expectIssues(env: NodeJS.ProcessEnv): readonly string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.issues;
    throw error;
  }
  throw new Error('se esperaba un ConfigError y la configuracion resulto valida');
}

describe('loadConfig', () => {
  it('levanta en local sin ninguna credencial externa', () => {
    const config = loadConfig(baseEnv());

    expect(config.channel.active).toBe('fake');
    expect(config.ai.llmProvider).toBe('fake');
    expect(config.ai.sttProvider).toBe('fake');
    expect(config.nodeEnv).toBe('development');
    expect(config.security.deviceSecretKek).toHaveLength(32);
  });

  it('aplica los defaults de comportamiento de la spec §16', () => {
    const config = loadConfig(baseEnv());

    expect(config.behavior).toEqual({
      periodCutoffHour: 15,
      syncIntervalMin: 60,
      missedFallbackMin: 5,
      unreachableAfterMin: 10,
      deviceDownMultiplier: 3,
      batteryLowMv: 3755, // el 20 % del firmware (3 AA)
      ringingTtlS: 600,
      maxLinksPerDevice: 2,
      draftExpiryMin: 60,
      retentionEventsDays: 90,
      retentionOccurrencesDays: 180,
    });
    expect(config.ai.llmMinConfidence).toBe(0.6);
    expect(config.http.port).toBe(3000);
    expect(config.defaultTz).toBe('America/Argentina/Buenos_Aires');
  });

  it('LLM_TIMEOUT_MS: 8 s por defecto, configurable entre 1 y 30 s (ADR 0025)', () => {
    expect(loadConfig(baseEnv()).ai.llmTimeoutMs).toBe(8_000);
    expect(loadConfig(baseEnv({ LLM_TIMEOUT_MS: '20000' })).ai.llmTimeoutMs).toBe(20_000);
    expect(expectIssues(baseEnv({ LLM_TIMEOUT_MS: '500' }))[0]).toContain('LLM_TIMEOUT_MS');
    expect(expectIssues(baseEnv({ LLM_TIMEOUT_MS: '45000' }))[0]).toContain('LLM_TIMEOUT_MS');
  });

  it('deja sobrescribir los defaults por variable de entorno', () => {
    const config = loadConfig(baseEnv({ PERIOD_CUTOFF_HOUR: '13', BATTERY_LOW_MV: '3200' }));

    expect(config.behavior.periodCutoffHour).toBe(13);
    expect(config.behavior.batteryLowMv).toBe(3200);
  });

  it('trata una variable vacia igual que una ausente', () => {
    const config = loadConfig(baseEnv({ PORT: '', SENTRY_DSN: '', PERIOD_CUTOFF_HOUR: '' }));

    expect(config.http.port).toBe(3000);
    expect(config.observability.sentryDsn).toBeUndefined();
    expect(config.behavior.periodCutoffHour).toBe(15);
  });

  it('exige DATABASE_URL y que sea de PostgreSQL', () => {
    expect(expectIssues({ ...baseEnv(), DATABASE_URL: undefined })).toContainEqual(
      expect.stringContaining('DATABASE_URL'),
    );
    expect(expectIssues(baseEnv({ DATABASE_URL: 'mysql://localhost/x' }))).toContainEqual(
      expect.stringContaining('URL de PostgreSQL'),
    );
  });

  it('exige que DEVICE_SECRET_KEK sean 32 bytes en base64', () => {
    expect(expectIssues({ ...baseEnv(), DEVICE_SECRET_KEK: undefined })).toContainEqual(
      expect.stringContaining('DEVICE_SECRET_KEK'),
    );
    expect(
      expectIssues(baseEnv({ DEVICE_SECRET_KEK: randomBytes(16).toString('base64') })),
    ).toContainEqual(expect.stringContaining('32 bytes en base64'));
  });

  it('rechaza una zona horaria que no existe', () => {
    expect(expectIssues(baseEnv({ DEFAULT_TZ: 'America/Nowhere' }))).toContainEqual(
      expect.stringContaining('zona horaria IANA'),
    );
  });

  it('pide el token del bot cuando el canal es telegram', () => {
    expect(expectIssues(baseEnv({ CHANNEL: 'telegram' }))).toContainEqual(
      expect.stringContaining('TELEGRAM_BOT_TOKEN'),
    );

    const config = loadConfig(baseEnv({ CHANNEL: 'telegram', TELEGRAM_BOT_TOKEN: 'x'.repeat(20) }));
    expect(config.channel.active).toBe('telegram');
  });

  it('pide las seis variables de Meta cuando el canal es whatsapp', () => {
    const issues = expectIssues(baseEnv({ CHANNEL: 'whatsapp' }));

    for (const name of [
      'META_PHONE_NUMBER_ID',
      'META_WABA_ID',
      'META_ACCESS_TOKEN',
      'META_APP_SECRET',
      'META_VERIFY_TOKEN',
      'META_GRAPH_VERSION',
    ]) {
      expect(issues).toContainEqual(expect.stringContaining(name));
    }
  });

  it('valida el formato de la version de la Graph API', () => {
    expect(expectIssues(baseEnv({ META_GRAPH_VERSION: '23.0' }))).toContainEqual(
      expect.stringContaining('vNN.N'),
    );
  });

  it('pide la clave y el modelo de cada proveedor de IA real', () => {
    const gemini = expectIssues(baseEnv({ LLM_PROVIDER: 'gemini' }));
    expect(gemini).toContainEqual(expect.stringContaining('GEMINI_API_KEY'));
    expect(gemini).toContainEqual(expect.stringContaining('LLM_MODEL'));

    expect(expectIssues(baseEnv({ STT_PROVIDER: 'groq', STT_MODEL: 'x' }))).toContainEqual(
      expect.stringContaining('GROQ_API_KEY'),
    );
    expect(expectIssues(baseEnv({ STT_PROVIDER: 'openai', STT_MODEL: 'x' }))).toContainEqual(
      expect.stringContaining('OPENAI_API_KEY'),
    );
  });

  it('no admite proveedores fake ni ADMIN_TOKEN ausente en produccion', () => {
    const issues = expectIssues(baseEnv({ NODE_ENV: 'production' }));

    expect(issues).toContainEqual(expect.stringContaining('ADMIN_TOKEN'));
    expect(issues).toContainEqual(expect.stringContaining('CHANNEL'));
    expect(issues).toContainEqual(expect.stringContaining('LLM_PROVIDER'));
  });

  it('exige un ADMIN_TOKEN de al menos 32 caracteres', () => {
    expect(expectIssues(baseEnv({ ADMIN_TOKEN: 'corto' }))).toContainEqual(
      expect.stringContaining('32 caracteres'),
    );
  });

  it('junta todos los problemas de formato en un solo error, no solo el primero', () => {
    const issues = expectIssues({ CHANNEL: 'whatsapp', LLM_PROVIDER: 'openai' });

    expect(issues).toHaveLength(2);
    expect(issues).toContainEqual(expect.stringContaining('DATABASE_URL'));
    expect(issues).toContainEqual(expect.stringContaining('DEVICE_SECRET_KEK'));
  });

  it('junta tambien todas las credenciales que faltan', () => {
    const issues = expectIssues(baseEnv({ CHANNEL: 'whatsapp', LLM_PROVIDER: 'openai' }));

    // Las seis de Meta, mas LLM_MODEL y OPENAI_API_KEY.
    expect(issues).toHaveLength(8);
  });
});
