import { AppError } from '../../shared/errors.js';

/**
 * Error HTTP de un proveedor de IA (Gemini, OpenAI, Groq). Lleva lo necesario para
 * decidir sin parsear el texto: el status, cuanto pide esperar el proveedor (429) y si
 * lo que se agoto es la cuota del dia (reintentar no sirve hasta que se renueve).
 *
 * El mensaje nunca lleva la clave: los proveedores la mandan por header, y aun asi se
 * redacta el texto que devuelve la API antes de armar el error (`redactSecret`).
 */
export class AiProviderError extends AppError {
  override readonly code: string = 'ai_provider_error';
  readonly statusCode = 502;
  override readonly exposeMessage = false;
  readonly provider: string;
  readonly status: number | null;
  readonly retryAfterMs: number | null;
  readonly dailyQuota: boolean;

  constructor(
    message: string,
    details: {
      readonly provider: string;
      readonly status: number | null;
      readonly retryAfterMs?: number | null;
      readonly dailyQuota?: boolean;
    },
    options?: { cause?: unknown },
  ) {
    super(message, { provider: details.provider, status: details.status }, options);
    this.provider = details.provider;
    this.status = details.status;
    this.retryAfterMs = details.retryAfterMs ?? null;
    this.dailyQuota = details.dailyQuota ?? false;
  }

  /** 429 o 5xx: tiene sentido reintentar (salvo cuota diaria agotada). */
  get retryable(): boolean {
    if (this.dailyQuota) return false;
    return this.status === 429 || (this.status !== null && this.status >= 500);
  }
}

const MAX_MESSAGE_CHARS = 300;

/** Saca la clave de un texto que viene de afuera (por las dudas) y lo acota. */
export function redactSecret(text: string, secret: string): string {
  const clean = secret.length >= 8 ? text.split(secret).join('[redactado]') : text;
  return clean.length > MAX_MESSAGE_CHARS ? `${clean.slice(0, MAX_MESSAGE_CHARS)}…` : clean;
}

/** Duracion de protobuf ("43s", "0.5s") a milisegundos. */
export function parseProtoDuration(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value.trim());
  return match === null ? null : Math.round(Number(match[1]) * 1000);
}

/**
 * Header `retry-after` a milisegundos: segundos, o una fecha HTTP que se mide contra el
 * header `date` de la misma respuesta (el reloj del servidor, no el nuestro).
 */
export function parseRetryAfter(value: string | null, serverDate: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000));
  const at = Date.parse(value);
  const now = serverDate === null ? Number.NaN : Date.parse(serverDate);
  return Number.isNaN(at) || Number.isNaN(now) ? null : Math.max(0, at - now);
}

interface GoogleErrorDetail {
  readonly '@type'?: string;
  readonly retryDelay?: unknown;
  readonly violations?: ReadonlyArray<{ readonly quotaId?: unknown }>;
}

/**
 * Lee `error.details` de una respuesta de error de Google: `RetryInfo.retryDelay` dice
 * cuanto esperar y `QuotaFailure` que cuota se agoto (`...PerDay...` = la del dia).
 */
export function googleRetryHints(details: unknown): {
  retryAfterMs: number | null;
  dailyQuota: boolean;
} {
  if (!Array.isArray(details)) return { retryAfterMs: null, dailyQuota: false };
  let retryAfterMs: number | null = null;
  let dailyQuota = false;
  for (const detail of details as GoogleErrorDetail[]) {
    const type = detail['@type'] ?? '';
    if (type.endsWith('google.rpc.RetryInfo')) retryAfterMs = parseProtoDuration(detail.retryDelay);
    if (type.endsWith('google.rpc.QuotaFailure')) {
      dailyQuota ||= (detail.violations ?? []).some(
        (v) => typeof v.quotaId === 'string' && /PerDay/i.test(v.quotaId),
      );
    }
  }
  return { retryAfterMs, dailyQuota };
}

/** Lee el cuerpo de una respuesta sin reventar si no es JSON (un 502 de un proxy, por ejemplo). */
export async function readJsonBody(response: Response): Promise<{ json: unknown; text: string }> {
  const text = await response.text();
  try {
    return { json: JSON.parse(text) as unknown, text };
  } catch {
    // No es JSON: se devuelve el texto crudo para el mensaje de error.
    return { json: null, text };
  }
}
