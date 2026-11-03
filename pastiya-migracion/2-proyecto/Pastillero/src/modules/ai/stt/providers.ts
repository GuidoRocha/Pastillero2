import type { Buffer } from 'node:buffer';
import { AiProviderError, parseRetryAfter, readJsonBody, redactSecret } from '../errors.js';
import { STT_LANGUAGE, type SttProvider } from './client.js';

/**
 * Proveedores de transcripcion (spec §9): Groq (whisper-large-v3-turbo) y OpenAI
 * (gpt-4o-mini-transcribe). Los dos exponen el mismo endpoint compatible
 * `/audio/transcriptions` con multipart; solo cambian la base y la clave.
 */

interface TranscriptionResponse {
  text?: string;
  error?: { message?: string };
}

async function transcribeMultipart(
  fetchImpl: typeof fetch,
  provider: string,
  baseUrl: string,
  apiKey: string,
  model: string,
  wav: Buffer,
  signal: AbortSignal,
): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'audio.wav');
  form.append('model', model);
  form.append('language', STT_LANGUAGE);
  form.append('response_format', 'json');

  const response = await fetchImpl(`${baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}` },
    body: form,
    signal,
  });
  const { json, text: rawBody } = await readJsonBody(response);
  const body = (json ?? {}) as TranscriptionResponse;
  if (!response.ok || typeof body.text !== 'string') {
    throw new AiProviderError(
      `${provider} transcripcion HTTP ${response.status}: ${redactSecret(body.error?.message ?? (response.ok ? 'sin texto' : rawBody), apiKey)}`,
      {
        provider,
        status: response.status,
        retryAfterMs: parseRetryAfter(
          response.headers.get('retry-after'),
          response.headers.get('date'),
        ),
      },
    );
  }
  return body.text;
}

export class GroqSttProvider implements SttProvider {
  readonly name = 'groq';
  readonly model: string;
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;

  constructor(options: { apiKey: string; model: string; fetchImpl?: typeof fetch }) {
    this.#apiKey = options.apiKey;
    this.model = options.model;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  transcribe(wav: Buffer, signal: AbortSignal): Promise<string> {
    return transcribeMultipart(
      this.#fetch,
      this.name,
      'https://api.groq.com/openai/v1',
      this.#apiKey,
      this.model,
      wav,
      signal,
    );
  }
}

export class OpenAiSttProvider implements SttProvider {
  readonly name = 'openai';
  readonly model: string;
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;

  constructor(options: { apiKey: string; model: string; fetchImpl?: typeof fetch }) {
    this.#apiKey = options.apiKey;
    this.model = options.model;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  transcribe(wav: Buffer, signal: AbortSignal): Promise<string> {
    return transcribeMultipart(
      this.#fetch,
      this.name,
      'https://api.openai.com/v1',
      this.#apiKey,
      this.model,
      wav,
      signal,
    );
  }
}
