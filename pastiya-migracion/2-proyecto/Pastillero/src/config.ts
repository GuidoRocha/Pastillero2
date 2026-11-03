import { Buffer } from 'node:buffer';
import { IANAZone } from 'luxon';
import { z } from 'zod';

/**
 * Configuracion tipada del backend (docs/spec.md §16 + ADR 0006).
 *
 * Se valida una sola vez al arrancar: si falta algo o esta mal, el proceso no levanta.
 * Las variables se agrupan en tres bloques (infraestructura, canal, IA) mas los
 * defaults de comportamiento de la spec.
 */

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Configuracion invalida:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.issues = issues;
  }
}

/** Una variable presente pero vacia (`FOO=` en el .env) vale lo mismo que ausente. */
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const env = <T extends z.ZodType>(schema: T) => z.preprocess(emptyToUndefined, schema);

const nonEmpty = z.string().trim().min(1);

const KEK_BYTES = 32;

const kek = nonEmpty.refine(
  (value) => {
    const decoded = Buffer.from(value, 'base64');
    return decoded.length === KEK_BYTES && decoded.toString('base64') === value;
  },
  { message: `tiene que ser ${KEK_BYTES} bytes en base64 (openssl rand -base64 32)` },
);

const postgresUrl = nonEmpty.refine(
  (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
  { message: 'tiene que ser una URL de PostgreSQL' },
);

const httpUrl = nonEmpty.refine(
  (value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  },
  { message: 'tiene que ser una URL http(s) valida' },
);

const ianaZone = nonEmpty.refine((value) => IANAZone.isValidZone(value), {
  message: 'no es una zona horaria IANA valida',
});

const envSchema = z.object({
  // --- 1. Infraestructura ---------------------------------------------------
  NODE_ENV: env(z.enum(['development', 'test', 'production']).default('development')),
  PORT: env(z.coerce.number().int().min(1).max(65_535).default(3000)),
  HOST: env(nonEmpty.default('0.0.0.0')),
  LOG_LEVEL: env(z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info')),
  DATABASE_URL: env(postgresUrl),
  TEST_DATABASE_URL: env(postgresUrl.optional()),
  PUBLIC_BASE_URL: env(httpUrl.optional()),
  DEFAULT_TZ: env(ianaZone.default('America/Argentina/Buenos_Aires')),
  ADMIN_TOKEN: env(z.string().trim().min(32, 'tiene que tener al menos 32 caracteres').optional()),
  DEVICE_SECRET_KEK: env(kek),
  SENTRY_DSN: env(nonEmpty.optional()),
  /** Si es false, el proceso atiende HTTP pero no corre jobs de pg-boss (worker separado). */
  WORKER_ENABLED: env(z.enum(['true', 'false']).default('true')),
  /** Contacto de operacion para las alertas del job `ops-report` (spec §12). WhatsApp no: exigiria plantilla. */
  OPS_ALERT_CHANNEL: env(z.enum(['telegram', 'fake']).optional()),
  OPS_ALERT_EXTERNAL_ID: env(nonEmpty.optional()),
  /** Tasa de `failed` sobre las notificaciones terminadas de 24 h a partir de la cual se alerta. */
  ALERT_FAILED_RATE: env(z.coerce.number().min(0).max(1).default(0.2)),

  // --- 2. Canal -------------------------------------------------------------
  CHANNEL: env(z.enum(['telegram', 'whatsapp', 'fake']).default('telegram')),
  TELEGRAM_BOT_TOKEN: env(nonEmpty.optional()),
  TELEGRAM_WEBHOOK_SECRET: env(nonEmpty.optional()),
  /** Desarrollo local sin tunel: el bot lee updates con getUpdates en vez de webhook. */
  TELEGRAM_POLLING: env(z.enum(['true', 'false']).default('false')),
  /** WhatsApp Cloud API (spec §8): todas obligatorias con CHANNEL=whatsapp. */
  META_PHONE_NUMBER_ID: env(nonEmpty.optional()),
  META_WABA_ID: env(nonEmpty.optional()),
  META_ACCESS_TOKEN: env(nonEmpty.optional()),
  META_APP_SECRET: env(nonEmpty.optional()),
  META_VERIFY_TOKEN: env(nonEmpty.optional()),
  /** Version de la Graph API pinneada por env, sin default: se sube a proposito. */
  META_GRAPH_VERSION: env(
    z
      .string()
      .trim()
      .regex(/^v\d+\.\d+$/, 'tiene que tener la forma vNN.N (ej: v23.0)')
      .optional(),
  ),

  // --- 3. IA ----------------------------------------------------------------
  LLM_PROVIDER: env(z.enum(['gemini', 'openai', 'fake']).default('gemini')),
  LLM_MODEL: env(nonEmpty.optional()),
  LLM_MIN_CONFIDENCE: env(z.coerce.number().min(0).max(1).default(0.6)),
  /**
   * Cuanto se espera al LLM por intento (ADR 0025). Tope 30 s: dos intentos mas el audio
   * tienen que entrar en los 90 s de vida del job `inbound-process`, o se procesaria dos veces.
   */
  LLM_TIMEOUT_MS: env(z.coerce.number().int().min(1_000).max(30_000).default(8_000)),
  STT_PROVIDER: env(z.enum(['groq', 'openai', 'fake']).default('groq')),
  STT_MODEL: env(nonEmpty.optional()),
  GEMINI_API_KEY: env(nonEmpty.optional()),
  OPENAI_API_KEY: env(nonEmpty.optional()),
  GROQ_API_KEY: env(nonEmpty.optional()),
  /** Topes de costo por link y por dia (spec §9): llamadas al LLM y minutos de audio. */
  AI_LLM_DAILY_CAP: env(z.coerce.number().int().min(0).default(40)),
  AI_AUDIO_DAILY_MINUTES_CAP: env(z.coerce.number().int().min(0).default(10)),
  /** Comando de ffmpeg para normalizar audios; puede llevar prefijo, ej. `docker run ...` (ADR 0024). */
  FFMPEG_CMD: env(nonEmpty.default('ffmpeg')),

  // --- 4. Comportamiento (docs/spec.md §16) --------------------------------
  PERIOD_CUTOFF_HOUR: env(z.coerce.number().int().min(0).max(23).default(15)),
  SYNC_INTERVAL_MIN: env(z.coerce.number().int().min(1).default(60)),
  MISSED_FALLBACK_MIN: env(z.coerce.number().int().min(1).default(5)),
  UNREACHABLE_AFTER_MIN: env(z.coerce.number().int().min(1).default(10)),
  DEVICE_DOWN_MULTIPLIER: env(z.coerce.number().int().min(1).default(3)),
  // 3755: coincide con el 20 % del firmware (3 AA, ~1,25 V por pila): por debajo, "pilas bajas".
  BATTERY_LOW_MV: env(z.coerce.number().int().min(0).default(3755)),
  RINGING_TTL_S: env(z.coerce.number().int().min(1).default(600)),
  MAX_LINKS_PER_DEVICE: env(z.coerce.number().int().min(1).max(2).default(2)),
  DRAFT_EXPIRY_MIN: env(z.coerce.number().int().min(1).default(60)),
  RETENTION_EVENTS_DAYS: env(z.coerce.number().int().min(1).default(90)),
  RETENTION_OCCURRENCES_DAYS: env(z.coerce.number().int().min(1).default(180)),
});

type RawEnv = z.infer<typeof envSchema>;

/** Cada proveedor real exige su clave; `fake` no exige ninguna (ADR 0007). */
function checkProviderCredentials(parsed: RawEnv, issues: string[]): void {
  const require = (name: keyof RawEnv, why: string): void => {
    if (parsed[name] === undefined) issues.push(`${name}: es obligatorio ${why}`);
  };

  if (parsed.CHANNEL === 'telegram') {
    require('TELEGRAM_BOT_TOKEN', 'cuando CHANNEL=telegram');
  }
  if (parsed.OPS_ALERT_CHANNEL === 'telegram') {
    require('TELEGRAM_BOT_TOKEN', 'cuando OPS_ALERT_CHANNEL=telegram');
    require('OPS_ALERT_EXTERNAL_ID', 'cuando OPS_ALERT_CHANNEL esta definido');
  }
  if (parsed.OPS_ALERT_CHANNEL === 'fake') {
    require('OPS_ALERT_EXTERNAL_ID', 'cuando OPS_ALERT_CHANNEL esta definido');
  }

  if (parsed.CHANNEL === 'whatsapp') {
    require('META_PHONE_NUMBER_ID', 'cuando CHANNEL=whatsapp');
    require('META_WABA_ID', 'cuando CHANNEL=whatsapp');
    require('META_ACCESS_TOKEN', 'cuando CHANNEL=whatsapp');
    require('META_APP_SECRET', 'cuando CHANNEL=whatsapp');
    require('META_VERIFY_TOKEN', 'cuando CHANNEL=whatsapp');
    require('META_GRAPH_VERSION', 'cuando CHANNEL=whatsapp');
  }

  if (parsed.LLM_PROVIDER !== 'fake') {
    require('LLM_MODEL', `cuando LLM_PROVIDER=${parsed.LLM_PROVIDER}`);
  }
  if (parsed.LLM_PROVIDER === 'gemini') {
    require('GEMINI_API_KEY', 'cuando LLM_PROVIDER=gemini');
  }
  if (parsed.LLM_PROVIDER === 'openai') {
    require('OPENAI_API_KEY', 'cuando LLM_PROVIDER=openai');
  }

  if (parsed.STT_PROVIDER !== 'fake') {
    require('STT_MODEL', `cuando STT_PROVIDER=${parsed.STT_PROVIDER}`);
  }
  if (parsed.STT_PROVIDER === 'groq') {
    require('GROQ_API_KEY', 'cuando STT_PROVIDER=groq');
  }
  if (parsed.STT_PROVIDER === 'openai') {
    require('OPENAI_API_KEY', 'cuando STT_PROVIDER=openai');
  }

  if (parsed.NODE_ENV === 'production') {
    require('ADMIN_TOKEN', 'en produccion (spec §11)');
    if (parsed.CHANNEL === 'fake') {
      issues.push('CHANNEL: `fake` es solo para tests y desarrollo, no para produccion');
    }
    if (parsed.LLM_PROVIDER === 'fake') {
      issues.push('LLM_PROVIDER: `fake` es solo para tests y desarrollo, no para produccion');
    }
    if (parsed.TELEGRAM_POLLING === 'true') {
      issues.push('TELEGRAM_POLLING: solo para desarrollo local; en produccion se usa el webhook');
    }
  }
}

export interface Config {
  readonly nodeEnv: RawEnv['NODE_ENV'];
  readonly isProduction: boolean;
  readonly logLevel: RawEnv['LOG_LEVEL'];
  readonly http: {
    readonly host: string;
    readonly port: number;
    readonly publicBaseUrl: string | undefined;
  };
  readonly database: {
    readonly url: string;
    readonly testUrl: string | undefined;
  };
  readonly defaultTz: string;
  readonly security: {
    readonly adminToken: string | undefined;
    /** Clave maestra ya decodificada. Nunca se loguea ni se serializa. */
    readonly deviceSecretKek: Buffer;
  };
  readonly observability: {
    readonly sentryDsn: string | undefined;
  };
  readonly workerEnabled: boolean;
  readonly ops: {
    readonly alertChannel: 'telegram' | 'fake' | undefined;
    readonly alertExternalId: string | undefined;
    readonly alertFailedRate: number;
  };
  readonly channel: {
    readonly active: RawEnv['CHANNEL'];
    readonly telegram: {
      readonly botToken: string | undefined;
      readonly webhookSecret: string | undefined;
      readonly polling: boolean;
    };
    readonly whatsapp: {
      readonly phoneNumberId: string | undefined;
      readonly wabaId: string | undefined;
      readonly accessToken: string | undefined;
      readonly appSecret: string | undefined;
      readonly verifyToken: string | undefined;
      readonly graphVersion: string | undefined;
    };
  };
  readonly ai: {
    readonly llmProvider: RawEnv['LLM_PROVIDER'];
    readonly llmModel: string | undefined;
    readonly llmMinConfidence: number;
    readonly llmTimeoutMs: number;
    readonly sttProvider: RawEnv['STT_PROVIDER'];
    readonly sttModel: string | undefined;
    readonly geminiApiKey: string | undefined;
    readonly openaiApiKey: string | undefined;
    readonly groqApiKey: string | undefined;
    readonly llmDailyCap: number;
    readonly audioDailyMinutesCap: number;
    /** Tal cual la variable; `ai/audio.ts` la separa en argumentos. */
    readonly ffmpegCommand: string;
  };
  readonly behavior: {
    readonly periodCutoffHour: number;
    readonly syncIntervalMin: number;
    readonly missedFallbackMin: number;
    readonly unreachableAfterMin: number;
    readonly deviceDownMultiplier: number;
    readonly batteryLowMv: number;
    readonly ringingTtlS: number;
    readonly maxLinksPerDevice: number;
    readonly draftExpiryMin: number;
    readonly retentionEventsDays: number;
    readonly retentionOccurrencesDays: number;
  };
}

function toConfig(parsed: RawEnv): Config {
  return {
    nodeEnv: parsed.NODE_ENV,
    isProduction: parsed.NODE_ENV === 'production',
    logLevel: parsed.LOG_LEVEL,
    http: {
      host: parsed.HOST,
      port: parsed.PORT,
      publicBaseUrl: parsed.PUBLIC_BASE_URL,
    },
    database: {
      url: parsed.DATABASE_URL,
      testUrl: parsed.TEST_DATABASE_URL,
    },
    defaultTz: parsed.DEFAULT_TZ,
    security: {
      adminToken: parsed.ADMIN_TOKEN,
      deviceSecretKek: Buffer.from(parsed.DEVICE_SECRET_KEK, 'base64'),
    },
    observability: {
      sentryDsn: parsed.SENTRY_DSN,
    },
    workerEnabled: parsed.WORKER_ENABLED === 'true',
    ops: {
      alertChannel: parsed.OPS_ALERT_CHANNEL,
      alertExternalId: parsed.OPS_ALERT_EXTERNAL_ID,
      alertFailedRate: parsed.ALERT_FAILED_RATE,
    },
    channel: {
      active: parsed.CHANNEL,
      telegram: {
        botToken: parsed.TELEGRAM_BOT_TOKEN,
        webhookSecret: parsed.TELEGRAM_WEBHOOK_SECRET,
        polling: parsed.TELEGRAM_POLLING === 'true',
      },
      whatsapp: {
        phoneNumberId: parsed.META_PHONE_NUMBER_ID,
        wabaId: parsed.META_WABA_ID,
        accessToken: parsed.META_ACCESS_TOKEN,
        appSecret: parsed.META_APP_SECRET,
        verifyToken: parsed.META_VERIFY_TOKEN,
        graphVersion: parsed.META_GRAPH_VERSION,
      },
    },
    ai: {
      llmProvider: parsed.LLM_PROVIDER,
      llmModel: parsed.LLM_MODEL,
      llmMinConfidence: parsed.LLM_MIN_CONFIDENCE,
      llmTimeoutMs: parsed.LLM_TIMEOUT_MS,
      sttProvider: parsed.STT_PROVIDER,
      sttModel: parsed.STT_MODEL,
      geminiApiKey: parsed.GEMINI_API_KEY,
      openaiApiKey: parsed.OPENAI_API_KEY,
      groqApiKey: parsed.GROQ_API_KEY,
      llmDailyCap: parsed.AI_LLM_DAILY_CAP,
      audioDailyMinutesCap: parsed.AI_AUDIO_DAILY_MINUTES_CAP,
      ffmpegCommand: parsed.FFMPEG_CMD,
    },
    behavior: {
      periodCutoffHour: parsed.PERIOD_CUTOFF_HOUR,
      syncIntervalMin: parsed.SYNC_INTERVAL_MIN,
      missedFallbackMin: parsed.MISSED_FALLBACK_MIN,
      unreachableAfterMin: parsed.UNREACHABLE_AFTER_MIN,
      deviceDownMultiplier: parsed.DEVICE_DOWN_MULTIPLIER,
      batteryLowMv: parsed.BATTERY_LOW_MV,
      ringingTtlS: parsed.RINGING_TTL_S,
      maxLinksPerDevice: parsed.MAX_LINKS_PER_DEVICE,
      draftExpiryMin: parsed.DRAFT_EXPIRY_MIN,
      retentionEventsDays: parsed.RETENTION_EVENTS_DAYS,
      retentionOccurrencesDays: parsed.RETENTION_OCCURRENCES_DAYS,
    },
  };
}

/**
 * Parsea y valida el entorno. Lanza `ConfigError` con la lista completa de problemas
 * (no solo el primero) para que arreglar el `.env` lleve un solo intento.
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`),
    );
  }

  const issues: string[] = [];
  checkProviderCredentials(parsed.data, issues);
  if (issues.length > 0) {
    throw new ConfigError(issues);
  }

  return toConfig(parsed.data);
}

let cached: Config | undefined;

/** Config del proceso. Se parsea una sola vez; los tests usan `loadConfig` directamente. */
export function getConfig(): Config {
  cached ??= loadConfig();
  return cached;
}
