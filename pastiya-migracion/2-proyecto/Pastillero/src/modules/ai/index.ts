import type { Config } from '../../config.js';
import { InternalError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import {
  createFfmpegNormalizer,
  passthroughNormalizer,
  splitCommandLine,
  type AudioNormalizer,
} from './audio.js';
import { createLlmClient, type LlmClient, type LlmProvider } from './llm/client.js';
import { FakeLlmProvider } from './llm/fake.js';
import { GeminiProvider } from './llm/gemini.js';
import { OpenAiProvider } from './llm/openai.js';
import {
  createSttClient,
  FakeSttProvider,
  type SttClient,
  type SttProvider,
} from './stt/client.js';
import { GroqSttProvider, OpenAiSttProvider } from './stt/providers.js';

/**
 * Fabrica de clientes de IA segun `LLM_PROVIDER` / `STT_PROVIDER` (spec §9, §16).
 * `config.ts` ya garantiza que las claves y los ids de modelo esten cuando el
 * proveedor es real; aca solo se arma.
 */

export interface AiClients {
  readonly llm: LlmClient;
  readonly stt: SttClient;
  readonly audio: AudioNormalizer;
}

export function createAiClients(config: Config, logger: Logger): AiClients {
  return {
    llm: createLlmClient(createLlmProvider(config), logger, { timeoutMs: config.ai.llmTimeoutMs }),
    stt: createSttClient(createSttProvider(config), logger),
    audio: createAudioNormalizer(config),
  };
}

/**
 * El proveedor crudo, sin politica: los scripts de verificacion lo envuelven (pausas, 429)
 * y pueden pasar su propio `fetch` (ai:smoke lo usa para leer los encabezados de limites).
 */
export function createLlmProvider(config: Config, fetchImpl?: typeof fetch): LlmProvider {
  const { ai } = config;
  switch (ai.llmProvider) {
    case 'fake':
      return new FakeLlmProvider();
    case 'gemini':
      return new GeminiProvider({
        apiKey: required(ai.geminiApiKey, 'GEMINI_API_KEY'),
        model: required(ai.llmModel, 'LLM_MODEL'),
        ...(fetchImpl !== undefined ? { fetchImpl } : {}),
      });
    case 'openai':
      return new OpenAiProvider({
        apiKey: required(ai.openaiApiKey, 'OPENAI_API_KEY'),
        model: required(ai.llmModel, 'LLM_MODEL'),
        ...(fetchImpl !== undefined ? { fetchImpl } : {}),
      });
  }
}

export function createSttProvider(config: Config, fetchImpl?: typeof fetch): SttProvider {
  const { ai } = config;
  switch (ai.sttProvider) {
    case 'fake':
      return new FakeSttProvider();
    case 'groq':
      return new GroqSttProvider({
        apiKey: required(ai.groqApiKey, 'GROQ_API_KEY'),
        model: required(ai.sttModel, 'STT_MODEL'),
        ...(fetchImpl !== undefined ? { fetchImpl } : {}),
      });
    case 'openai':
      return new OpenAiSttProvider({
        apiKey: required(ai.openaiApiKey, 'OPENAI_API_KEY'),
        model: required(ai.sttModel, 'STT_MODEL'),
        ...(fetchImpl !== undefined ? { fetchImpl } : {}),
      });
  }
}

/** Con STT `fake` el "audio" ya es texto; con uno real, ffmpeg segun `FFMPEG_CMD`. */
export function createAudioNormalizer(config: Config): AudioNormalizer {
  return config.ai.sttProvider === 'fake'
    ? passthroughNormalizer
    : createFfmpegNormalizer(splitCommandLine(config.ai.ffmpegCommand));
}

function required(value: string | undefined, name: string): string {
  if (value === undefined)
    throw new InternalError(`Falta ${name} (config.ts deberia haberlo exigido)`);
  return value;
}
