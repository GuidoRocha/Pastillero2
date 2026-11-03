import { LLM_OUTPUT_JSON_SCHEMA } from '../contract.js';
import { AiProviderError, googleRetryHints, readJsonBody, redactSecret } from '../errors.js';
import {
  LLM_MAX_OUTPUT_TOKENS,
  type ChatTurn,
  type LlmProvider,
  type RawCompletion,
} from './client.js';

/**
 * Proveedor Gemini (spec §9): API REST `generateContent` con `fetch`, temperature 0 y
 * salida estructurada: `responseMimeType: application/json` mas `responseJsonSchema` con
 * el contrato (ADR 0024). El modelo lo fija `LLM_MODEL` (Flash-Lite vigente al
 * 2026-09-23: gemini-3.5-flash-lite, estable).
 *
 * La clave va en el header `x-goog-api-key`, nunca en la URL, y se redacta de cualquier
 * texto de error que devuelva la API.
 */

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * Nivel de razonamiento: `minimal` es el default de la linea Flash-Lite 3.x; va explicito
 * para que latencia y costo no cambien si Google mueve el default. Un modelo que no lo
 * admita responde 400 y `npm run ai:smoke` lo muestra (ADR 0024).
 */
export const GEMINI_THINKING_LEVEL = 'minimal';

interface GeminiPart {
  readonly text?: string;
  readonly thought?: boolean;
}

interface GeminiResponse {
  readonly candidates?: ReadonlyArray<{
    readonly content?: { readonly parts?: readonly GeminiPart[] };
    readonly finishReason?: string;
  }>;
  readonly usageMetadata?: {
    readonly promptTokenCount?: number;
    readonly candidatesTokenCount?: number;
    readonly thoughtsTokenCount?: number;
    readonly cachedContentTokenCount?: number;
  };
  readonly error?: {
    readonly message?: string;
    readonly status?: string;
    readonly details?: unknown;
  };
}

/** El cuerpo del pedido, aparte para poder testearlo sin red. */
export function buildGeminiRequest(system: string, turns: readonly ChatTurn[]): unknown {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: turns.map((turn) => ({
      role: turn.role === 'user' ? 'user' : 'model',
      parts: [{ text: turn.content }],
    })),
    generationConfig: {
      temperature: 0,
      maxOutputTokens: LLM_MAX_OUTPUT_TOKENS,
      responseMimeType: 'application/json',
      responseJsonSchema: LLM_OUTPUT_JSON_SCHEMA,
      thinkingConfig: { thinkingLevel: GEMINI_THINKING_LEVEL },
    },
  };
}

export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  readonly model: string;
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;

  constructor(options: { apiKey: string; model: string; fetchImpl?: typeof fetch }) {
    this.#apiKey = options.apiKey;
    this.model = options.model;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async complete(
    system: string,
    turns: readonly ChatTurn[],
    signal: AbortSignal,
  ): Promise<RawCompletion> {
    const response = await this.#fetch(`${API_BASE}/models/${this.model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.#apiKey },
      body: JSON.stringify(buildGeminiRequest(system, turns)),
      signal,
    });

    const { json, text: rawBody } = await readJsonBody(response);
    const body = (json ?? {}) as GeminiResponse;
    if (!response.ok) {
      const status = body.error?.status !== undefined ? ` ${body.error.status}` : '';
      throw new AiProviderError(
        `Gemini respondio ${response.status}${status}: ${redactSecret(body.error?.message ?? rawBody, this.#apiKey)}`,
        { provider: this.name, status: response.status, ...googleRetryHints(body.error?.details) },
      );
    }

    const candidate = body.candidates?.[0];
    const text =
      candidate?.content?.parts
        ?.filter((part) => part.thought !== true)
        .map((part) => part.text ?? '')
        .join('') ?? '';
    const usage = body.usageMetadata;
    return {
      text,
      finishReason: candidate?.finishReason ?? null,
      tokens: {
        input: usage?.promptTokenCount ?? null,
        output: usage?.candidatesTokenCount ?? null,
        thoughts: usage?.thoughtsTokenCount ?? null,
        cached: usage?.cachedContentTokenCount ?? null,
      },
    };
  }
}
