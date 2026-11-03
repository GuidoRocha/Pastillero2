import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { AiProviderError } from '../../src/modules/ai/errors.js';
import type { LlmProvider } from '../../src/modules/ai/llm/client.js';
import type { SttProvider } from '../../src/modules/ai/stt/client.js';
import {
  CallBudgetError,
  CallLog,
  callCostUsd,
  DailyQuotaError,
  instrumentLlm,
  instrumentStt,
  Pacer,
  percentile,
  summarize,
  type CallRecord,
} from '../../scripts/lib/ai-harness.js';
import { check, expectedFor, thresholdsPassed, type Scores } from '../../scripts/lib/eval-check.js';
import { parseTranscripts } from '../../scripts/lib/transcripts.js';
import { normalizeWords, wordErrorRate } from '../../scripts/lib/wer.js';

/** Reloj y espera de mentira: el pacer no duerme de verdad en los tests. */
function fakeTime() {
  let now = 1_000_000;
  const waits: number[] = [];
  return {
    waits,
    now: () => now,
    sleep: (ms: number) => {
      waits.push(ms);
      now += ms;
      return Promise.resolve();
    },
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const tooMany = (retryAfterMs: number | null, dailyQuota = false) =>
  new AiProviderError('429', { provider: 'gemini', status: 429, retryAfterMs, dailyQuota });

describe('Pacer: pausas y 429 del plan gratuito', () => {
  it('respeta la pausa minima entre llamadas', async () => {
    const time = fakeTime();
    const pacer = new Pacer({ minIntervalMs: 4_500, sleep: time.sleep, now: time.now });
    await pacer.run(() => Promise.resolve(1));
    time.advance(1_000);
    await pacer.run(() => Promise.resolve(2));
    expect(time.waits).toEqual([3_500]);
  });

  it('ante un 429 espera lo que pide el proveedor, reintenta y espacia mas las llamadas', async () => {
    const time = fakeTime();
    const waited: string[] = [];
    const pacer = new Pacer({
      minIntervalMs: 2_000,
      sleep: time.sleep,
      now: time.now,
      onWait: (ms, why) => waited.push(`${why} ${ms}`),
    });
    let attempts = 0;
    const result = await pacer.run(() => {
      attempts += 1;
      return attempts === 1 ? Promise.reject(tooMany(17_000)) : Promise.resolve('ok');
    });
    expect(result.value).toBe('ok');
    expect(pacer.lastRetries).toBe(1);
    expect(waited).toEqual(['429 de gemini 17250']);
    expect(pacer.intervalMs).toBe(3_000);
  });

  it('sin indicacion del proveedor usa backoff; se rinde despues del maximo', async () => {
    const time = fakeTime();
    const pacer = new Pacer({
      minIntervalMs: 0,
      maxRetries: 2,
      backoffMs: 1_000,
      sleep: time.sleep,
      now: time.now,
    });
    const error = await pacer.run(() => Promise.reject(tooMany(null))).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiProviderError);
    expect(time.waits).toEqual([1_250, 2_250]);
  });

  it('tope duro por corrida: cuenta cada pedido, reintentos incluidos, y despues no llama mas', async () => {
    const time = fakeTime();
    const pacer = new Pacer({ minIntervalMs: 0, maxCalls: 3, sleep: time.sleep, now: time.now });
    let attempts = 0;
    const flaky = () => {
      attempts += 1;
      return attempts === 1 ? Promise.reject(tooMany(1_000)) : Promise.resolve(attempts);
    };
    await pacer.run(flaky); // 429 + reintento: 2 pedidos
    await pacer.run(flaky); // 3er pedido
    await expect(pacer.run(flaky)).rejects.toBeInstanceOf(CallBudgetError);
    expect(attempts).toBe(3);
    expect(pacer.calls).toBe(3);
  });

  it('la cuota diaria agotada corta en seco; un 400 no se reintenta', async () => {
    const time = fakeTime();
    const pacer = new Pacer({ minIntervalMs: 0, sleep: time.sleep, now: time.now });
    await expect(pacer.run(() => Promise.reject(tooMany(5_000, true)))).rejects.toBeInstanceOf(
      DailyQuotaError,
    );
    const bad = new AiProviderError('400', { provider: 'gemini', status: 400 });
    await expect(pacer.run(() => Promise.reject(bad))).rejects.toBe(bad);
    expect(time.waits).toEqual([]);
  });
});

describe('registro de llamadas y costo', () => {
  it('instrumentLlm guarda el texto exacto, tokens y latencia; tambien las fallidas', async () => {
    const log = new CallLog();
    log.label = 'caso-1';
    let fail = false;
    const inner: LlmProvider = {
      name: 'gemini',
      model: 'gemini-3.5-flash-lite',
      complete: () =>
        fail
          ? Promise.reject(new AiProviderError('400', { provider: 'gemini', status: 400 }))
          : Promise.resolve({
              text: '{"x":1}',
              tokens: { input: 10, output: 2 },
              finishReason: 'STOP',
            }),
    };
    const provider = instrumentLlm(inner, new Pacer({ minIntervalMs: 0 }), log);
    await provider.complete('s', [], AbortSignal.timeout(1_000));
    fail = true;
    await expect(provider.complete('s', [], AbortSignal.timeout(1_000))).rejects.toThrow('400');
    expect(log.records).toMatchObject([
      { kind: 'llm', label: 'caso-1', ok: true, raw: '{"x":1}', finishReason: 'STOP', retries: 0 },
      { kind: 'llm', label: 'caso-1', ok: false, latencyMs: null, error: '400' },
    ]);
    expect(log.records[0]?.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('instrumentStt mide los segundos del WAV normalizado', async () => {
    const log = new CallLog();
    const inner: SttProvider = {
      name: 'groq',
      model: 'whisper-large-v3-turbo',
      transcribe: () => Promise.resolve('hola'),
    };
    const stt = instrumentStt(inner, new Pacer({ minIntervalMs: 0 }), log);
    await stt.transcribe(Buffer.alloc(44 + 32_000 * 3), AbortSignal.timeout(1_000));
    expect(log.records[0]).toMatchObject({ kind: 'stt', audioSeconds: 3, transcript: 'hola' });
  });

  it('calcula el costo con los precios del plan pago y marca los modelos sin precio', () => {
    const llm: CallRecord = {
      kind: 'llm',
      label: '',
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      ok: true,
      latencyMs: 500,
      retries: 0,
      tokens: { input: 2_000, output: 100, thoughts: 50, cached: 1_000 },
    };
    // (1000 x 0,30 + 1000 x 0,03 + 150 x 2,50) / 1e6
    expect(callCostUsd(llm)).toBeCloseTo(0.000705, 9);
    const stt: CallRecord = {
      kind: 'stt',
      label: '',
      provider: 'groq',
      model: 'whisper-large-v3-turbo',
      ok: true,
      latencyMs: 300,
      retries: 0,
      audioSeconds: 2.6,
    };
    // Groq cobra minimo 10 s por pedido.
    expect(callCostUsd(stt)).toBeCloseTo((10 / 3600) * 0.04, 9);
    expect(callCostUsd({ ...llm, model: 'otro' })).toBeNull();
    expect(callCostUsd({ ...llm, ok: false })).toBe(0);

    const summary = summarize([llm, stt]);
    expect(summary.calls).toBe(2);
    expect(summary.latency).toEqual({ p50: 300, p95: 500, max: 500 });
    expect(summary.tokens).toEqual({ input: 2_000, output: 100, thoughts: 50, cached: 1_000 });
    expect(summary.costUsd).toBeCloseTo(0.000705 + (10 / 3600) * 0.04, 9);
    expect(summarize([{ ...llm, model: 'otro' }]).costUsd).toBeNull();
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
  });
});

describe('WER', () => {
  it('normaliza mayusculas, acentos, puntuacion, numeros en letras y "8:00"', () => {
    expect(normalizeWords('¿La blanca es cada DOCE horas?')).toEqual([
      'la',
      'blanca',
      'es',
      'cada',
      '12',
      'horas',
    ]);
    expect(normalizeWords('A las 8:00 de la mañana')).toEqual(
      normalizeWords('a las ocho de la manana'),
    );
  });

  it('cuenta sustituciones, inserciones y borrados sobre las palabras reales', () => {
    expect(wordErrorRate('La blanca es cada 12 horas.', 'la blanca es cada doce horas')).toEqual({
      wer: 0,
      errors: 0,
      words: 6,
    });
    expect(wordErrorRate('saca la de la tarde', 'saca la de la tarta')).toMatchObject({
      errors: 1,
    });
    expect(wordErrorRate('a las 8', 'a las 8 y media')).toMatchObject({ errors: 2, words: 3 });
    expect(wordErrorRate('', '').wer).toBe(0);
  });
});

describe('transcripts.txt y chequeo de casos', () => {
  it('lee archivo | texto | esperado, con comentarios y lineas vacias', () => {
    const lines = parseTranscripts(
      [
        '# comentario',
        '',
        'a.ogg | La blanca es cada 12 horas. | {"intencion":"crear_alarma","intervalo_horas":12}',
        'b.ogg | ¿Qué recordatorios tengo?',
      ].join('\n'),
    );
    expect(lines).toEqual([
      {
        file: 'a.ogg',
        text: 'La blanca es cada 12 horas.',
        expected: { intencion: 'crear_alarma', intervalo_horas: 12 },
      },
      { file: 'b.ogg', text: '¿Qué recordatorios tengo?', expected: null },
    ]);
    expect(() => parseTranscripts('solo-archivo.ogg')).toThrow('linea invalida');
  });

  it('check marca los campos fallados y expectedFor muestra lo esperado de esos campos', () => {
    const scores: Scores = new Map();
    const failed = check(
      scores,
      'fuera_de_alcance_medico',
      { intencion: 'fuera_de_alcance', hora: null },
      {
        intencion: 'crear_alarma',
        campos: {
          hora: '08:00',
          hora_ambigua: false,
          dias: null,
          frecuencia: null,
          intervalo_horas: null,
          hora_primera_toma: null,
          nombre_o_color: null,
          cantidad: null,
          referencia_alarma: null,
        },
        faltantes: [],
        confianza: 0.9,
      },
    );
    expect(failed).toEqual(['intencion', 'hora']);
    expect(expectedFor({ intencion: 'fuera_de_alcance', hora: null }, failed)).toEqual({
      intencion: 'fuera_de_alcance',
      hora: null,
    });
    expect(thresholdsPassed(scores)).toBe(false); // medico 0 %
  });
});
