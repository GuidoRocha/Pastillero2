import { performance } from 'node:perf_hooks';
import { metrics } from '../../../shared/metrics.js';
import type { Buffer } from 'node:buffer';
import { AppError } from '../../../shared/errors.js';
import type { Logger } from '../../../shared/logger.js';

/**
 * Cliente de transcripcion (spec §9): `fake`, `groq` y `openai` detras de la misma
 * interfaz. Recibe audio ya normalizado a WAV 16 kHz mono (ver ../audio.ts).
 *
 * Limites de entrada (spec §9): 2 minutos y 5 MB. Si algo falla, la conversacion
 * pide que escriba.
 */

export const STT_MAX_BYTES = 5 * 1024 * 1024;
export const STT_MAX_SECONDS = 120;
export const STT_TIMEOUT_MS = 20_000;
export const STT_LANGUAGE = 'es';

export interface Transcription {
  readonly text: string;
  readonly provider: string;
  readonly model: string;
  readonly latencyMs: number;
}

export interface SttProvider {
  readonly name: string;
  readonly model: string;
  /** `wav` ya normalizado. Devuelve el texto crudo. */
  transcribe(wav: Buffer, signal: AbortSignal): Promise<string>;
}

export interface SttClient {
  readonly provider: string;
  readonly model: string;
  transcribe(wav: Buffer): Promise<Transcription>;
}

export class SttUnavailableError extends AppError {
  override readonly code: string = 'stt_unavailable';
  readonly statusCode = 503;
  override readonly exposeMessage = false;
}

export function createSttClient(provider: SttProvider, logger: Logger): SttClient {
  return {
    provider: provider.name,
    model: provider.model,
    async transcribe(wav) {
      if (wav.length > STT_MAX_BYTES) {
        throw new SttUnavailableError('Audio demasiado grande', { bytes: wav.length });
      }
      const startedAt = performance.now();
      try {
        const text = await provider.transcribe(wav, AbortSignal.timeout(STT_TIMEOUT_MS));
        const latencyMs = Math.round(performance.now() - startedAt);
        metrics.increment('stt.calls');
        metrics.observeLatency('stt', latencyMs);
        logger.info(
          {
            provider: provider.name,
            model: provider.model,
            latency_ms: latencyMs,
            chars: text.length,
          },
          'stt: transcripcion',
        );
        return { text, provider: provider.name, model: provider.model, latencyMs };
      } catch (error) {
        metrics.increment('stt.errors');
        if (error instanceof SttUnavailableError) throw error;
        throw new SttUnavailableError(
          `La transcripcion fallo (${provider.name})`,
          {},
          { cause: error },
        );
      }
    },
  };
}

/**
 * STT `fake`: el "audio" es el texto en UTF-8 dentro del buffer, con un prefijo
 * opcional `fake-audio:`. Asi el e2e puede "hablar" sin ffmpeg ni proveedor.
 */
export class FakeSttProvider implements SttProvider {
  readonly name = 'fake';
  readonly model = 'fake-passthrough';
  readonly calls: number[] = [];
  /** Si esta seteado, la proxima transcripcion falla (prueba el "escribime"). */
  failNext = false;

  transcribe(wav: Buffer): Promise<string> {
    this.calls.push(wav.length);
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new Error('fake stt: falla simulada'));
    }
    const text = wav.toString('utf8');
    return Promise.resolve(
      text.startsWith('fake-audio:') ? text.slice('fake-audio:'.length) : text,
    );
  }
}
