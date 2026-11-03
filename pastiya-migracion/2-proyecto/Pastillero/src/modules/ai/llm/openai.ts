import { AiProviderError, parseRetryAfter, readJsonBody, redactSecret } from '../errors.js';
import {
  LLM_MAX_OUTPUT_TOKENS,
  type ChatTurn,
  type LlmProvider,
  type RawCompletion,
} from './client.js';

/**
 * Proveedor OpenAI (spec §9): Chat Completions con `response_format: json_object`
 * y temperature 0. El modelo lo fija `LLM_MODEL` sin default: al escribir esto la
 * documentacion de OpenAI no lista ningun `gpt-5-nano` vigente.
 */

const API_BASE = 'https://api.openai.com/v1';

interface OpenAiChatResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

export class OpenAiProvider implements LlmProvider {
  readonly name = 'openai';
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
    const response = await this.#fetch(`${API_BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.#apiKey}` },
      body: JSON.stringify({
        model: this.model,
        temperature: 0,
        max_completion_tokens: LLM_MAX_OUTPUT_TOKENS,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          ...turns.map((turn) => ({ role: turn.role, content: turn.content })),
        ],
      }),
      signal,
    });

    const { json, text: rawBody } = await readJsonBody(response);
    const body = (json ?? {}) as OpenAiChatResponse;
    if (!response.ok) {
      throw new AiProviderError(
        `OpenAI respondio ${response.status}: ${redactSecret(body.error?.message ?? rawBody, this.#apiKey)}`,
        {
          provider: this.name,
          status: response.status,
          retryAfterMs: parseRetryAfter(
            response.headers.get('retry-after'),
            response.headers.get('date'),
          ),
        },
      );
    }
    return {
      text: body.choices?.[0]?.message?.content ?? '',
      tokens: {
        input: body.usage?.prompt_tokens ?? null,
        output: body.usage?.completion_tokens ?? null,
      },
    };
  }
}
