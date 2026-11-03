import { Buffer } from 'node:buffer';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { createFfmpegNormalizer, splitCommandLine } from '../../src/modules/ai/audio.js';
import {
  CAMPOS,
  DIAS,
  FRECUENCIAS,
  INTENCIONES,
  LLM_OUTPUT_JSON_SCHEMA,
  llmOutputSchema,
} from '../../src/modules/ai/contract.js';
import {
  AiProviderError,
  googleRetryHints,
  parseProtoDuration,
  parseRetryAfter,
  redactSecret,
} from '../../src/modules/ai/errors.js';
import {
  createLlmClient,
  interpretWithRetry,
  LlmUnavailableError,
  type LlmProvider,
} from '../../src/modules/ai/llm/client.js';
import { UNKNOWN_OUTPUT } from '../../src/modules/ai/llm/fake.js';
import {
  buildGeminiRequest,
  GEMINI_THINKING_LEVEL,
  GeminiProvider,
} from '../../src/modules/ai/llm/gemini.js';
import { OpenAiProvider } from '../../src/modules/ai/llm/openai.js';
import { GroqSttProvider } from '../../src/modules/ai/stt/providers.js';

const logger = pino({ level: 'silent' });
// Clave de mentira, con forma de nada real: solo para ver que no se filtre.
const KEY = 'clave-de-prueba-no-es-real-123456';

interface Captured {
  url: string;
  init: RequestInit;
}

function fakeFetch(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): { fetchImpl: typeof fetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetchImpl = ((url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: url instanceof Request ? url.url : url.toString(), init: init ?? {} });
    return Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers }),
    );
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const signal = () => AbortSignal.timeout(5_000);
const RETRY_BODY = (quotaId: string, delay = '17s') => ({
  error: {
    code: 429,
    message: 'You exceeded your current quota',
    status: 'RESOURCE_EXHAUSTED',
    details: [
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [{ quotaMetric: 'generate_content_free_tier_requests', quotaId }],
      },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay },
    ],
  },
});

describe('Gemini (salida estructurada, ADR 0024)', () => {
  it('pide JSON con el esquema del contrato, razonamiento minimo y temperature 0', () => {
    const request = buildGeminiRequest('sistema', [
      { role: 'user', content: 'hola' },
      { role: 'assistant', content: '{}' },
    ]) as {
      systemInstruction: unknown;
      contents: Array<{ role: string }>;
      generationConfig: Record<string, unknown>;
    };
    expect(request.systemInstruction).toEqual({ parts: [{ text: 'sistema' }] });
    expect(request.contents.map((c) => c.role)).toEqual(['user', 'model']);
    expect(request.generationConfig).toEqual({
      temperature: 0,
      maxOutputTokens: 400,
      responseMimeType: 'application/json',
      responseJsonSchema: LLM_OUTPUT_JSON_SCHEMA,
      thinkingConfig: { thinkingLevel: GEMINI_THINKING_LEVEL },
    });
    expect(GEMINI_THINKING_LEVEL).toBe('minimal');
  });

  it('la clave va en el header, nunca en la URL; lee texto, tokens y motivo de corte', async () => {
    const { fetchImpl, calls } = fakeFetch(200, {
      candidates: [
        {
          content: {
            parts: [{ text: 'pensando', thought: true }, { text: '{"a":' }, { text: '1}' }],
          },
          finishReason: 'STOP',
        },
      ],
      usageMetadata: {
        promptTokenCount: 1900,
        candidatesTokenCount: 120,
        thoughtsTokenCount: 30,
        cachedContentTokenCount: 1024,
      },
    });
    const provider = new GeminiProvider({ apiKey: KEY, model: 'gemini-3.5-flash-lite', fetchImpl });
    const completion = await provider.complete('s', [{ role: 'user', content: 'x' }], signal());

    expect(calls[0]?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    );
    expect(calls[0]?.url).not.toContain(KEY);
    expect((calls[0]?.init.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY);
    expect(completion).toEqual({
      text: '{"a":1}',
      finishReason: 'STOP',
      tokens: { input: 1900, output: 120, thoughts: 30, cached: 1024 },
    });
  });

  it('un 429 por minuto es reintentable y trae cuanto esperar; el de la cuota diaria no', async () => {
    const perMinute = new GeminiProvider({
      apiKey: KEY,
      model: 'm',
      fetchImpl: fakeFetch(429, RETRY_BODY('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'))
        .fetchImpl,
    });
    const minute = await perMinute.complete('s', [], signal()).catch((e: unknown) => e);
    expect(minute).toBeInstanceOf(AiProviderError);
    expect(minute).toMatchObject({ status: 429, retryAfterMs: 17_000, dailyQuota: false });
    expect((minute as AiProviderError).retryable).toBe(true);
    expect((minute as AiProviderError).message).toContain('429 RESOURCE_EXHAUSTED');

    const perDay = new GeminiProvider({
      apiKey: KEY,
      model: 'm',
      fetchImpl: fakeFetch(429, RETRY_BODY('GenerateRequestsPerDayPerProjectPerModel-FreeTier'))
        .fetchImpl,
    });
    const day = (await perDay
      .complete('s', [], signal())
      .catch((e: unknown) => e)) as AiProviderError;
    expect(day.dailyQuota).toBe(true);
    expect(day.retryable).toBe(false);
  });

  it('redacta la clave si la API la devuelve y tolera un cuerpo que no es JSON', async () => {
    const echoed = new GeminiProvider({
      apiKey: KEY,
      model: 'm',
      fetchImpl: fakeFetch(400, {
        error: { message: `API key ${KEY} not valid`, status: 'INVALID_ARGUMENT' },
      }).fetchImpl,
    });
    const error = (await echoed.complete('s', [], signal()).catch((e: unknown) => e)) as Error;
    expect(error.message).not.toContain(KEY);
    expect(error.message).toContain('[redactado]');
    expect((error as AiProviderError).retryable).toBe(false);

    const proxy = new GeminiProvider({
      apiKey: KEY,
      model: 'm',
      fetchImpl: fakeFetch(502, '<html>Bad Gateway</html>').fetchImpl,
    });
    const bad = (await proxy
      .complete('s', [], signal())
      .catch((e: unknown) => e)) as AiProviderError;
    expect(bad).toMatchObject({ status: 502, retryAfterMs: null });
    expect(bad.retryable).toBe(true);
    expect(bad.message).toContain('Bad Gateway');
  });
});

describe('OpenAI y Groq: errores tipados', () => {
  it('OpenAI: 429 con retry-after en segundos', async () => {
    const provider = new OpenAiProvider({
      apiKey: KEY,
      model: 'm',
      fetchImpl: fakeFetch(429, { error: { message: 'Rate limit' } }, { 'retry-after': '3' })
        .fetchImpl,
    });
    const error = (await provider
      .complete('s', [], signal())
      .catch((e: unknown) => e)) as AiProviderError;
    expect(error).toBeInstanceOf(AiProviderError);
    expect(error).toMatchObject({ provider: 'openai', status: 429, retryAfterMs: 3_000 });
  });

  it('Groq: la clave va por Bearer y un error trae status y espera', async () => {
    const ok = fakeFetch(200, { text: ' La blanca es cada 12 horas.' });
    const groq = new GroqSttProvider({
      apiKey: KEY,
      model: 'whisper-large-v3-turbo',
      fetchImpl: ok.fetchImpl,
    });
    expect(await groq.transcribe(Buffer.from('wav'), signal())).toBe(
      ' La blanca es cada 12 horas.',
    );
    expect(ok.calls[0]?.url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect((ok.calls[0]?.init.headers as Record<string, string>)['authorization']).toBe(
      `Bearer ${KEY}`,
    );
    const form = ok.calls[0]?.init.body as FormData;
    expect(form.get('model')).toBe('whisper-large-v3-turbo');
    expect(form.get('language')).toBe('es');

    const limited = new GroqSttProvider({
      apiKey: KEY,
      model: 'm',
      fetchImpl: fakeFetch(
        429,
        { error: { message: 'Rate limit reached' } },
        { 'retry-after': '7' },
      ).fetchImpl,
    });
    const error = (await limited
      .transcribe(Buffer.from('x'), signal())
      .catch((e: unknown) => e)) as AiProviderError;
    expect(error).toMatchObject({ provider: 'groq', status: 429, retryAfterMs: 7_000 });
  });

  it('interpreta retry-after como fecha HTTP contra el reloj del servidor', () => {
    expect(parseRetryAfter('Wed, 23 Sep 2026 12:00:30 GMT', 'Wed, 23 Sep 2026 12:00:00 GMT')).toBe(
      30_000,
    );
    expect(parseRetryAfter('Wed, 23 Sep 2026 12:00:30 GMT', null)).toBeNull();
    expect(parseRetryAfter(null, null)).toBeNull();
    expect(parseProtoDuration('0.5s')).toBe(500);
    expect(parseProtoDuration('ayer')).toBeNull();
    expect(googleRetryHints(undefined)).toEqual({ retryAfterMs: null, dailyQuota: false });
    expect(redactSecret('x'.repeat(400), KEY)).toHaveLength(301);
  });
});

describe('esquema JSON del contrato', () => {
  it('tiene los mismos campos y valores que el esquema zod', () => {
    const defaults = llmOutputSchema.parse({ intencion: 'ayuda', confianza: 1 });
    const schema = LLM_OUTPUT_JSON_SCHEMA;
    expect(Object.keys(schema.properties).sort()).toEqual(Object.keys(defaults).sort());
    expect([...schema.required].sort()).toEqual(Object.keys(defaults).sort());
    expect(Object.keys(schema.properties.campos.properties).sort()).toEqual(
      Object.keys(defaults.campos).sort(),
    );
    expect([...schema.properties.campos.required].sort()).toEqual(
      Object.keys(defaults.campos).sort(),
    );
    expect(schema.properties.intencion.enum).toEqual([...INTENCIONES]);
    expect(schema.properties.faltantes.items.enum).toEqual([...CAMPOS]);
    expect(schema.properties.campos.properties.frecuencia.anyOf[0]).toEqual({
      type: 'string',
      enum: [...FRECUENCIAS],
    });
    expect(schema.properties.campos.properties.dias.anyOf[0]).toEqual({
      type: 'array',
      items: { type: 'string', enum: [...DIAS] },
    });
  });
});

describe('politica del cliente con tokens de razonamiento y cache', () => {
  it('los suma entre intentos y solo aparecen si el proveedor los informa', async () => {
    let calls = 0;
    const provider: LlmProvider = {
      name: 'test',
      model: 'test',
      complete: () => {
        calls += 1;
        return Promise.resolve({
          text: calls === 1 ? 'nope' : JSON.stringify(UNKNOWN_OUTPUT),
          tokens: { input: 100, output: 10, thoughts: 5, cached: 64 },
          finishReason: calls === 1 ? 'MAX_TOKENS' : 'STOP',
        });
      },
    };
    const r = await interpretWithRetry(provider, logger, {
      text: 'x',
      context: { alarmas: [], rol: 'titular' },
    });
    expect(r.tokens).toEqual({ input: 200, output: 20, thoughts: 10, cached: 128 });
  });
});

describe('timeout del LLM configurable (LLM_TIMEOUT_MS, ADR 0025)', () => {
  it('el cliente corta cada intento en el timeout que se le configura', async () => {
    // Un proveedor que solo termina cuando le cortan la senal.
    const hanging: LlmProvider = {
      name: 'lento',
      model: 'x',
      complete: (_system, _turns, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason as Error));
        }),
    };
    const started = Date.now();
    const error = await createLlmClient(hanging, logger, { timeoutMs: 50 })
      .interpret({ text: 'x', context: { alarmas: [], rol: 'titular' } })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LlmUnavailableError);
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe('ffmpeg configurable (FFMPEG_CMD)', () => {
  it('separa el comando respetando comillas dobles', () => {
    expect(splitCommandLine('ffmpeg')).toEqual(['ffmpeg']);
    expect(splitCommandLine('docker run --rm -i --entrypoint ffmpeg pastillero-app')).toEqual([
      'docker',
      'run',
      '--rm',
      '-i',
      '--entrypoint',
      'ffmpeg',
      'pastillero-app',
    ]);
    expect(splitCommandLine('"C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe"  -nostdin')).toEqual([
      'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
      '-nostdin',
    ]);
  });

  it('el prefijo va antes de los argumentos de ffmpeg y el audio viaja por stdin/stdout', async () => {
    // Un "ffmpeg" que devuelve lo que recibe: prueba el armado sin tener ffmpeg instalado.
    const echo = createFfmpegNormalizer([
      process.execPath,
      '-e',
      'process.stdin.pipe(process.stdout)',
      '--', // lo que sigue (los argumentos de ffmpeg) es para el script, no para node
    ]);
    const input = Buffer.from([0, 1, 2, 250, 255]);
    expect(await echo.toWav16kMono(input)).toEqual(input);
  });
});
