import { performance } from 'node:perf_hooks';
import { metrics } from '../../../shared/metrics.js';
import { AppError } from '../../../shared/errors.js';
import type { Logger } from '../../../shared/logger.js';
import { parseLlmOutput, type LlmInterpretation, type LlmOutput } from '../contract.js';
import {
  buildSystemPrompt,
  RETRY_INSTRUCTION,
  type PromptContext,
} from '../prompts/system.es-AR.js';

/**
 * Cliente del modelo de lenguaje (spec §9): `fake`, `gemini` y `openai` detras de
 * la misma interfaz. Solo interpreta: devuelve JSON validado, nunca escribe.
 *
 * Politica comun a todos los proveedores, implementada en `interpretWithRetry`:
 * temperature 0, timeout por intento (`LLM_TIMEOUT_MS`, default 8 s), un reintento si
 * el JSON no valida, y despues `LlmUnavailableError` para que la conversacion caiga al
 * flujo guiado.
 */

/** Default de `LLM_TIMEOUT_MS` (ADR 0021; configurable desde ADR 0025). */
export const LLM_TIMEOUT_MS = 8_000;
export const LLM_MAX_OUTPUT_TOKENS = 400;

export interface LlmRequest {
  readonly text: string;
  readonly context: PromptContext;
}

export interface RawCompletion {
  readonly text: string;
  readonly tokens: {
    readonly input: number | null;
    readonly output: number | null;
    readonly thoughts?: number | null;
    readonly cached?: number | null;
  };
  /** Por que corto el modelo (`STOP`, `MAX_TOKENS`...), si el proveedor lo dice: para diagnosticar. */
  readonly finishReason?: string | null;
}

export interface ChatTurn {
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

/** Lo que implementa cada proveedor: una llamada cruda, sin politica. */
export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  complete(system: string, turns: readonly ChatTurn[], signal: AbortSignal): Promise<RawCompletion>;
}

export interface LlmClient {
  readonly provider: string;
  readonly model: string;
  interpret(request: LlmRequest): Promise<LlmInterpretation>;
}

export class LlmUnavailableError extends AppError {
  override readonly code: string = 'llm_unavailable';
  readonly statusCode = 503;
  override readonly exposeMessage = false;
}

export function createLlmClient(
  provider: LlmProvider,
  logger: Logger,
  options: { readonly timeoutMs?: number } = {},
): LlmClient {
  return {
    provider: provider.name,
    model: provider.model,
    async interpret(request) {
      return interpretWithRetry(provider, logger, request, options.timeoutMs);
    },
  };
}

export async function interpretWithRetry(
  provider: LlmProvider,
  logger: Logger,
  request: LlmRequest,
  timeoutMs: number = LLM_TIMEOUT_MS,
): Promise<LlmInterpretation> {
  const system = buildSystemPrompt(request.context);
  const turns: ChatTurn[] = [{ role: 'user', content: request.text }];
  const startedAt = performance.now();
  let tokensIn = 0;
  let tokensOut = 0;
  let tokensThoughts: number | null = null;
  let tokensCached: number | null = null;
  let lastError = '';

  for (let attempt = 0; attempt <= 1; attempt += 1) {
    let completion: RawCompletion;
    try {
      completion = await provider.complete(system, turns, AbortSignal.timeout(timeoutMs));
    } catch (error) {
      metrics.increment('llm.errors');
      throw new LlmUnavailableError(
        `El modelo no respondio (${provider.name}/${provider.model})`,
        { attempt },
        { cause: error },
      );
    }
    tokensIn += completion.tokens.input ?? 0;
    tokensOut += completion.tokens.output ?? 0;
    if (typeof completion.tokens.thoughts === 'number')
      tokensThoughts = (tokensThoughts ?? 0) + completion.tokens.thoughts;
    if (typeof completion.tokens.cached === 'number')
      tokensCached = (tokensCached ?? 0) + completion.tokens.cached;

    const parsed = parseLlmOutput(completion.text);
    const latencyMs = Math.round(performance.now() - startedAt);
    if (parsed.ok) {
      metrics.increment('llm.calls');
      metrics.increment('llm.tokens_in', tokensIn);
      metrics.increment('llm.tokens_out', tokensOut + (tokensThoughts ?? 0));
      metrics.observeLatency('llm', latencyMs);
      logger.info(
        {
          provider: provider.name,
          model: provider.model,
          latency_ms: latencyMs,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          ...(tokensThoughts !== null ? { tokens_thoughts: tokensThoughts } : {}),
          ...(tokensCached !== null ? { tokens_cached: tokensCached } : {}),
          retries: attempt,
          intencion: parsed.output.intencion,
          confianza: parsed.output.confianza,
        },
        'llm: interpretacion',
      );
      return {
        output: parsed.output,
        provider: provider.name,
        model: provider.model,
        latencyMs,
        tokens: {
          input: tokensIn,
          output: tokensOut,
          ...(tokensThoughts !== null ? { thoughts: tokensThoughts } : {}),
          ...(tokensCached !== null ? { cached: tokensCached } : {}),
        },
        retries: attempt,
      };
    }

    lastError = parsed.error;
    logger.warn(
      {
        provider: provider.name,
        attempt,
        error: parsed.error,
        finish_reason: completion.finishReason ?? null,
      },
      'llm: JSON invalido',
    );
    turns.push(
      { role: 'assistant', content: completion.text },
      { role: 'user', content: RETRY_INSTRUCTION },
    );
  }

  metrics.increment('llm.errors');
  throw new LlmUnavailableError(`El modelo devolvio JSON invalido dos veces: ${lastError}`, {
    provider: provider.name,
  });
}

export type { LlmOutput, LlmInterpretation, PromptContext };
