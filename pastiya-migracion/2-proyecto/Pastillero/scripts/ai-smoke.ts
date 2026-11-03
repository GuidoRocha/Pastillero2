import { existsSync, readFileSync } from 'node:fs';
import { ConfigError, loadConfig } from '../src/config.js';
import { createFfmpegNormalizer } from '../src/modules/ai/audio.js';
import { parseLlmOutput } from '../src/modules/ai/contract.js';
import { readJsonBody, redactSecret } from '../src/modules/ai/errors.js';
import { createLlmProvider, createSttProvider } from '../src/modules/ai/index.js';
import { GEMINI_THINKING_LEVEL } from '../src/modules/ai/llm/gemini.js';
import { createLlmClient, LlmUnavailableError } from '../src/modules/ai/llm/client.js';
import { createSttClient } from '../src/modules/ai/stt/client.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { CallLog, formatCall, instrumentLlm, instrumentStt, Pacer } from './lib/ai-harness.js';
import { resolveFfmpeg } from './lib/ffmpeg.js';

/**
 * Humo de la IA real (ADR 0024): con las claves del .env verifica, con una llamada de cada
 * cosa, que el id del modelo exista, que la salida estructurada del LLM llegue como JSON
 * puro del contrato y que el STT transcriba un audio de eval/audio/.
 *
 *   npm run ai:smoke
 *
 * Nunca imprime una clave: solo si esta definida. Los textos de error de las APIs pasan
 * por `redactSecret` antes de mostrarse.
 */

const PHRASE = 'la blanca es cada 12 horas';
const AUDIO = 'eval/audio/tts-mx-cada-12-horas.ogg';

/**
 * `fetch` que anota los encabezados de limites de uso de cada respuesta (no son secretos):
 * Groq informa los topes del plan; Gemini no los informa y el plan se ve en AI Studio.
 */
function limitHeaders(): { readonly seen: Map<string, string>; readonly fetchImpl: typeof fetch } {
  const seen = new Map<string, string>();
  const fetchImpl: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    response.headers.forEach((value, name) => {
      if (/ratelimit|quota|tier|retry-after/i.test(name)) seen.set(name, value);
    });
    return response;
  };
  return { seen, fetchImpl };
}

function formatLimits(seen: ReadonlyMap<string, string>): string {
  return seen.size === 0
    ? 'la respuesta no trae encabezados de limites'
    : [...seen.entries()].map(([name, value]) => `${name}=${value}`).join(' · ');
}

/** Un campo de la respuesta de la API como texto, sin `[object Object]`. */
const str = (value: unknown, fallback = '?'): string =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : fallback;

interface ModelCheck {
  readonly ok: boolean;
  readonly detail: string;
}

async function getJson(
  url: string,
  headers: Record<string, string>,
  secret: string,
): Promise<{ status: number; body: Record<string, unknown> | null; text: string }> {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  const { json, text } = await readJsonBody(response);
  return {
    status: response.status,
    body: typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : null,
    text: redactSecret(text, secret),
  };
}

async function checkGeminiModel(apiKey: string, model: string): Promise<ModelCheck> {
  const base = 'https://generativelanguage.googleapis.com/v1beta';
  const found = await getJson(`${base}/models/${model}`, { 'x-goog-api-key': apiKey }, apiKey);
  if (found.status === 200 && found.body !== null) {
    const methods = (found.body['supportedGenerationMethods'] as string[] | undefined) ?? [];
    const detail = [
      `${str(found.body['displayName'], model)} (${str(found.body['name'], '')}, version ${str(found.body['version'], '?')})`,
      `entrada ${str(found.body['inputTokenLimit'], '?')} / salida ${str(found.body['outputTokenLimit'], '?')} tokens`,
      `razonamiento: ${found.body['thinking'] === true ? 'si' : 'no informado'}`,
      `generateContent: ${methods.includes('generateContent') ? 'si' : 'NO'}`,
    ].join(' · ');
    return { ok: methods.includes('generateContent'), detail };
  }
  if (found.status !== 404) return { ok: false, detail: `HTTP ${found.status}: ${found.text}` };

  const list = await getJson(`${base}/models?pageSize=1000`, { 'x-goog-api-key': apiKey }, apiKey);
  const models = ((list.body?.['models'] as Array<Record<string, unknown>> | undefined) ?? [])
    .filter(
      (m) =>
        String(m['name']).includes('flash-lite') &&
        ((m['supportedGenerationMethods'] as string[] | undefined) ?? []).includes(
          'generateContent',
        ),
    )
    .map((m) => String(m['name']).replace(/^models\//, ''));
  return {
    ok: false,
    detail: `el modelo ${model} no existe (404). Flash-Lite disponibles para esta clave: ${models.join(', ') || 'ninguno'}`,
  };
}

async function checkOpenAiCompatibleModel(
  baseUrl: string,
  apiKey: string,
  model: string,
): Promise<ModelCheck> {
  const found = await getJson(
    `${baseUrl}/models/${model}`,
    { authorization: `Bearer ${apiKey}` },
    apiKey,
  );
  if (found.status === 200 && found.body !== null) {
    const active = found.body['active'];
    return {
      ok: active !== false,
      detail: `${str(found.body['id'], model)} · de ${str(found.body['owned_by'], '?')}${active === false ? ' · INACTIVO' : ''}`,
    };
  }
  return { ok: false, detail: `HTTP ${found.status}: ${found.text}` };
}

async function main(): Promise<number> {
  loadLocalEnvFile();
  const config = loadConfig();
  const { ai } = config;
  const logger = createLogger({ ...config, logLevel: 'error' });
  const problems: string[] = [];
  const key = (value: string | undefined): string => (value === undefined ? 'FALTA' : 'definida');

  console.log(
    `LLM: ${ai.llmProvider} · modelo ${ai.llmModel ?? '(sin definir)'} · clave ${ai.llmProvider === 'gemini' ? key(ai.geminiApiKey) : ai.llmProvider === 'openai' ? key(ai.openaiApiKey) : 'no hace falta'}`,
  );
  console.log(
    `STT: ${ai.sttProvider} · modelo ${ai.sttModel ?? '(sin definir)'} · clave ${ai.sttProvider === 'groq' ? key(ai.groqApiKey) : ai.sttProvider === 'openai' ? key(ai.openaiApiKey) : 'no hace falta'}`,
  );
  console.log('');

  const log = new CallLog();
  const onWait = (ms: number, why: string): void =>
    console.log(`   ${why}: espero ${Math.round(ms / 1000)} s`);
  // Topes duros: una interpretacion (con su reintento) y una transcripcion, mas margen para 429.
  const llmPacer = new Pacer({ minIntervalMs: 0, maxCalls: 6, onWait });
  const sttPacer = new Pacer({ minIntervalMs: 0, maxCalls: 4, onWait });
  const llmLimits = limitHeaders();
  const sttLimits = limitHeaders();

  // --- LLM: el modelo existe, y una interpretacion con salida estructurada ---------------
  if (ai.llmProvider === 'fake') {
    console.log('LLM fake: no hay nada real que probar');
  } else {
    const model =
      ai.llmProvider === 'gemini'
        ? await checkGeminiModel(ai.geminiApiKey ?? '', ai.llmModel ?? '')
        : await checkOpenAiCompatibleModel(
            'https://api.openai.com/v1',
            ai.openaiApiKey ?? '',
            ai.llmModel ?? '',
          );
    console.log(`modelo LLM: ${model.ok ? 'OK' : 'FALLO'} · ${model.detail}`);
    if (!model.ok) problems.push(`modelo LLM: ${model.detail}`);

    if (ai.llmProvider === 'gemini') {
      console.log(
        `pedido: responseMimeType application/json + responseJsonSchema del contrato · thinkingLevel ${GEMINI_THINKING_LEVEL} · temperature 0`,
      );
    }
    log.label = 'humo';
    const llm = createLlmClient(
      instrumentLlm(createLlmProvider(config, llmLimits.fetchImpl), llmPacer, log, {
        timeoutMs: ai.llmTimeoutMs,
      }),
      logger,
    );
    try {
      const result = await llm.interpret({
        text: PHRASE,
        context: { alarmas: [], rol: 'titular' },
      });
      const call = log.records.filter((r) => r.kind === 'llm').at(-1);
      const raw = call?.raw ?? '';
      let pure = true;
      try {
        JSON.parse(raw);
      } catch {
        // No es JSON puro: queda registrado como problema abajo.
        pure = false;
      }
      console.log(`"${PHRASE}" -> ${raw}`);
      if (call !== undefined) console.log(`   ${formatCall(call)}`);
      const expected =
        result.output.intencion === 'crear_alarma' &&
        result.output.campos.intervalo_horas === 12 &&
        (result.output.campos.nombre_o_color ?? '').toLowerCase().includes('blanca');
      const structured = pure && parseLlmOutput(raw).ok && result.retries === 0;
      console.log(
        `salida estructurada: ${structured ? 'OK (JSON puro del contrato, sin reintento)' : 'FALLO'} · interpretacion: ${expected ? 'OK' : 'FALLO'}`,
      );
      if (!structured)
        problems.push('la salida no llego como JSON puro del contrato en el primer intento');
      if (!expected) problems.push(`interpretacion inesperada de "${PHRASE}"`);
      console.log(`limites (${ai.llmProvider}): ${formatLimits(llmLimits.seen)}`);
      if (ai.llmProvider === 'gemini') {
        console.log(
          'plan de Gemini: se ve en aistudio.google.com, en Projects (columna Billing Tier) o en API keys (Plan). Sin facturacion, "Free": no hay cobro posible, pasado el limite responde 429',
        );
      }
    } catch (error) {
      const cause =
        error instanceof LlmUnavailableError && error.cause instanceof Error
          ? error.cause.message
          : '';
      const message = `${error instanceof Error ? error.message : String(error)}${cause !== '' ? `: ${cause}` : ''}`;
      console.log(`interpretacion: FALLO · ${message}`);
      problems.push(`interpretacion: ${message}`);
    }
  }
  console.log('');

  // --- STT: el modelo existe, y una transcripcion de verdad ------------------------------
  if (ai.sttProvider === 'fake') {
    console.log('STT fake: no hay nada real que probar');
  } else {
    const model = await checkOpenAiCompatibleModel(
      ai.sttProvider === 'groq' ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1',
      (ai.sttProvider === 'groq' ? ai.groqApiKey : ai.openaiApiKey) ?? '',
      ai.sttModel ?? '',
    );
    console.log(`modelo STT: ${model.ok ? 'OK' : 'FALLO'} · ${model.detail}`);
    if (!model.ok) problems.push(`modelo STT: ${model.detail}`);

    if (!existsSync(AUDIO)) {
      problems.push(`no esta ${AUDIO}`);
    } else {
      try {
        const ffmpeg = resolveFfmpeg();
        console.log(`ffmpeg: ${ffmpeg.source}`);
        const wav = await createFfmpegNormalizer(ffmpeg.command).toWav16kMono(readFileSync(AUDIO));
        log.label = 'humo';
        const stt = createSttClient(
          instrumentStt(createSttProvider(config, sttLimits.fetchImpl), sttPacer, log),
          logger,
        );
        const text = (await stt.transcribe(wav)).text.trim();
        const call = log.records.filter((r) => r.kind === 'stt').at(-1);
        console.log(`${AUDIO} -> "${text}"`);
        if (call !== undefined) console.log(`   ${formatCall(call)}`);
        if (text === '') problems.push('la transcripcion vino vacia');
        console.log(`limites (${ai.sttProvider}): ${formatLimits(sttLimits.seen)}`);
      } catch (error) {
        const cause =
          error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : '';
        const message = `${error instanceof Error ? error.message : String(error)}${cause}`;
        console.log(`transcripcion: FALLO · ${message}`);
        problems.push(`transcripcion: ${message}`);
      }
    }
  }

  console.log('');
  if (problems.length === 0) {
    console.log('ai:smoke OK');
    return 0;
  }
  console.log('ai:smoke FALLO:');
  for (const problem of problems) console.log(`- ${problem}`);
  return 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    process.stderr.write(
      `${error instanceof ConfigError ? error.message : `ai-smoke fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
    );
    process.exit(1);
  });
