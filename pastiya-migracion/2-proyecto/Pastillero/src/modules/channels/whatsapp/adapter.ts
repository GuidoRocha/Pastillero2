import { Buffer } from 'node:buffer';
import type { Clock } from '../../../shared/time.js';
import type { Logger } from '../../../shared/logger.js';
import { maskExternalId } from '../../../shared/mask.js';
import {
  assertButtons,
  assertListRows,
  ChannelSendError,
  isInsideWindow,
  OUTSIDE_WINDOW,
  type ChannelAdapter,
  type LinkRef,
  type NormalizedInbound,
  type OutboundButton,
  type OutboundListRow,
  type OutboundTemplate,
  type SendResult,
} from '../adapter.js';
import { parseWebhook, type StatusUpdate } from './payload.js';
import { describeGraphError, isRetryableGraphError, type GraphError } from './status.js';
import {
  isTemplateName,
  orderedParams,
  TEMPLATE_LANGUAGE,
  WHATSAPP_TEMPLATES,
} from './templates.js';

/**
 * Canal WhatsApp Cloud API (spec §8): Graph API directa con `fetch`, version
 * pinneada por env, sin librerias no oficiales.
 *
 * - Texto, botones y listas solo dentro de la ventana de 24 h: fuera, falla rapido
 *   con `outside_window` (no reintentable) y el outbox cae a plantilla si la hay.
 * - Plantillas: `es_AR`, parametros posicionales del body, `message_send_ttl_seconds`
 *   clampeado al rango que acepta Meta para utility (30 s a 12 h).
 * - El token nunca se loguea ni viaja en URLs de error.
 */

export const GRAPH_BASE_URL = 'https://graph.facebook.com';
export const REQUEST_TIMEOUT_MS = 10_000;
export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
/** Rango documentado de `message_send_ttl_seconds` para plantillas utility. */
export const TTL_MIN_S = 30;
export const TTL_MAX_S = 43_200;

export interface WhatsAppAdapterOptions {
  readonly phoneNumberId: string;
  readonly accessToken: string;
  readonly graphVersion: string;
  readonly logger: Logger;
  readonly clock: Clock;
  /** Para tests: un servidor stub en vez de graph.facebook.com. */
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
}

interface GraphMessageResponse {
  messages?: Array<{ id: string }>;
  contacts?: Array<{ wa_id: string; input?: string }>;
  error?: {
    code?: number;
    error_subcode?: number;
    message?: string;
    type?: string;
    fbtrace_id?: string;
    error_data?: { details?: string };
  };
}

/** Puro: recorta el TTL al rango permitido. */
export function clampTtl(ttlSeconds: number): number {
  return Math.min(TTL_MAX_S, Math.max(TTL_MIN_S, Math.round(ttlSeconds)));
}

export class WhatsAppAdapter implements ChannelAdapter {
  readonly channel = 'whatsapp' as const;
  readonly #phoneNumberId: string;
  readonly #token: string;
  readonly #version: string;
  readonly #baseUrl: string;
  readonly #logger: Logger;
  readonly #clock: Clock;
  readonly #fetch: typeof fetch;

  constructor(options: WhatsAppAdapterOptions) {
    this.#phoneNumberId = options.phoneNumberId;
    this.#token = options.accessToken;
    this.#version = options.graphVersion;
    this.#baseUrl = (options.baseUrl ?? GRAPH_BASE_URL).replace(/\/$/, '');
    this.#logger = options.logger;
    this.#clock = options.clock;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  get phoneNumberId(): string {
    return this.#phoneNumberId;
  }

  async sendText(link: LinkRef, text: string): Promise<SendResult> {
    this.assertWindow(link, 'text');
    return await this.sendMessage(link, { type: 'text', text: { body: text, preview_url: false } });
  }

  async sendButtons(
    link: LinkRef,
    text: string,
    buttons: readonly OutboundButton[],
  ): Promise<SendResult> {
    assertButtons(buttons);
    this.assertWindow(link, 'buttons');
    return await this.sendMessage(link, {
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text },
        action: {
          buttons: buttons.map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title } })),
        },
      },
    });
  }

  async sendList(
    link: LinkRef,
    text: string,
    rows: readonly OutboundListRow[],
  ): Promise<SendResult> {
    assertListRows(rows);
    this.assertWindow(link, 'list');
    return await this.sendMessage(link, {
      type: 'interactive',
      interactive: {
        type: 'list',
        body: { text },
        action: {
          button: 'Elegir',
          sections: [
            {
              rows: rows.map((r) => ({
                id: r.id,
                title: r.title.slice(0, 24),
                ...(r.description !== undefined ? { description: r.description.slice(0, 72) } : {}),
              })),
            },
          ],
        },
      },
    });
  }

  async sendTemplate(
    link: LinkRef,
    template: OutboundTemplate,
    ttlSeconds: number,
  ): Promise<SendResult> {
    if (!isTemplateName(template.name)) {
      throw new ChannelSendError(`Plantilla desconocida: ${template.name}`, {
        retryable: false,
        context: { template: template.name },
      });
    }
    const definition = WHATSAPP_TEMPLATES[template.name];
    const params = orderedParams(definition, template.vars);
    const components: Record<string, unknown>[] = [];
    if (params.length > 0) {
      components.push({
        type: 'body',
        parameters: params.map((text) => ({ type: 'text', text })),
      });
    }
    // Respuestas rapidas: el payload que vuelve es el id del boton (BUTTON.*).
    const buttons = template.buttons ?? definition.buttons ?? [];
    buttons.forEach((button, index) => {
      components.push({
        type: 'button',
        sub_type: 'quick_reply',
        index: String(index),
        parameters: [{ type: 'payload', payload: button.id }],
      });
    });
    return await this.sendMessage(link, {
      type: 'template',
      message_send_ttl_seconds: clampTtl(ttlSeconds),
      template: {
        name: template.name,
        language: { code: TEMPLATE_LANGUAGE },
        ...(components.length > 0 ? { components } : {}),
      },
    });
  }

  /** Media: id -> URL firmada -> bytes, siempre con el token (spec §8). Tope 5 MB. */
  async downloadMedia(mediaRef: string): Promise<Buffer> {
    const meta = await this.graph<{ url?: string; mime_type?: string; file_size?: number }>(
      'GET',
      `/${this.#version}/${encodeURIComponent(mediaRef)}`,
    );
    if (meta.url === undefined) {
      throw new ChannelSendError('Meta no devolvio la URL del media', {
        retryable: false,
        context: { media_id: mediaRef },
      });
    }
    if (meta.file_size !== undefined && meta.file_size > MEDIA_MAX_BYTES) {
      throw new ChannelSendError('Audio de mas de 5 MB', {
        retryable: false,
        context: { media_id: mediaRef, bytes: meta.file_size },
      });
    }
    const response = await this.rawFetch(meta.url, { method: 'GET' });
    if (!response.ok) {
      throw new ChannelSendError(`Descarga de media fallo con HTTP ${response.status}`, {
        retryable: response.status >= 500,
        context: { media_id: mediaRef, status: response.status },
      });
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > MEDIA_MAX_BYTES) {
      throw new ChannelSendError('Audio de mas de 5 MB', {
        retryable: false,
        context: { media_id: mediaRef, bytes: bytes.length },
      });
    }
    return bytes;
  }

  parseInbound(rawWebhook: unknown): NormalizedInbound[] {
    return parseWebhook(rawWebhook).messages;
  }

  parseStatuses(rawWebhook: unknown): StatusUpdate[] {
    return parseWebhook(rawWebhook).statuses;
  }

  /**
   * Marca el mensaje como leido (tildes azules) y, si `typing`, muestra el indicador
   * "escribiendo..." hasta que llegue la respuesta (o 25 s). Falla en silencio.
   */
  async acknowledge(message: NormalizedInbound, options: { typing: boolean }): Promise<void> {
    try {
      await this.graph('POST', `/${this.#version}/${this.#phoneNumberId}/messages`, {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: message.externalMessageId,
        ...(options.typing ? { typing_indicator: { type: 'text' } } : {}),
      });
    } catch (error) {
      this.#logger.debug({ err: error }, 'no se pudo marcar como leido');
    }
  }

  // --- Business Management API (scripts) --------------------------------------------------

  async createTemplate(wabaId: string, payload: Record<string, unknown>): Promise<unknown> {
    return this.graph('POST', `/${this.#version}/${wabaId}/message_templates`, payload);
  }

  async listTemplates(wabaId: string): Promise<
    Array<{
      name: string;
      status: string;
      language: string;
      category: string;
      components?: unknown[];
    }>
  > {
    const result = await this.graph<{
      data?: Array<{
        name: string;
        status: string;
        language: string;
        category: string;
        components?: unknown[];
      }>;
    }>(
      'GET',
      `/${this.#version}/${wabaId}/message_templates?fields=name,status,language,category,components&limit=100`,
    );
    return result.data ?? [];
  }

  async subscribeApp(wabaId: string): Promise<unknown> {
    return this.graph('POST', `/${this.#version}/${wabaId}/subscribed_apps`, {});
  }

  async subscribedApps(wabaId: string): Promise<unknown> {
    return this.graph('GET', `/${this.#version}/${wabaId}/subscribed_apps`);
  }

  // --- interno -----------------------------------------------------------------------

  private assertWindow(link: LinkRef, kind: string): void {
    if (isInsideWindow(link, this.#clock.now())) return;
    throw new ChannelSendError('Fuera de la ventana de 24 h: solo plantillas', {
      retryable: false,
      code: OUTSIDE_WINDOW,
      context: { link_id: link.id, kind },
    });
  }

  private async sendMessage(link: LinkRef, message: Record<string, unknown>): Promise<SendResult> {
    const body = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: link.externalId,
      ...message,
    };
    const context = {
      link_id: link.id,
      to: maskExternalId(link.externalId),
      type: message['type'],
    };
    const result = await this.graph<GraphMessageResponse>(
      'POST',
      `/${this.#version}/${this.#phoneNumberId}/messages`,
      body,
      context,
    );
    return { externalMessageId: result.messages?.[0]?.id ?? null };
  }

  private async rawFetch(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.#fetch(url, {
        ...init,
        headers: { ...(init.headers ?? {}), authorization: `Bearer ${this.#token}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new ChannelSendError('Meta no responde', { retryable: true, cause: error });
    }
  }

  private async graph<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    context: Record<string, unknown> = {},
  ): Promise<T> {
    const response = await this.rawFetch(`${this.#baseUrl}${path}`, {
      method,
      ...(body !== undefined
        ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    });

    let parsed: GraphMessageResponse & T;
    try {
      parsed = (await response.json()) as GraphMessageResponse & T;
    } catch (error) {
      throw new ChannelSendError(`Meta devolvio algo que no es JSON (HTTP ${response.status})`, {
        retryable: response.status >= 500,
        context: { ...context, status: response.status },
        cause: error,
      });
    }

    if (response.ok && parsed.error === undefined) return parsed;

    const error: GraphError = {
      code: parsed.error?.code ?? response.status,
      subcode: parsed.error?.error_subcode ?? null,
      title: parsed.error?.message ?? `HTTP ${response.status}`,
      message: parsed.error?.error_data?.details ?? '',
      fbtraceId: parsed.error?.fbtrace_id ?? null,
    };
    const retryable = isRetryableGraphError(error.code, response.status);
    const retryAfter = Number(response.headers.get('retry-after'));
    this.#logger.warn(
      {
        ...context,
        error_code: error.code,
        error_subcode: error.subcode,
        fbtrace_id: error.fbtraceId,
      },
      `Meta rechazo la llamada: ${describeGraphError(error)}`,
    );
    throw new ChannelSendError(
      `Meta ${method} ${path.split('/').at(-1) ?? ''} fallo: ${describeGraphError(error)}`,
      {
        retryable,
        ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfterS: retryAfter } : {}),
        ...(error.code === 131_047 ? { code: OUTSIDE_WINDOW } : {}),
        context: {
          ...context,
          error_code: error.code,
          error_subcode: error.subcode,
          fbtrace_id: error.fbtraceId,
        },
      },
    );
  }
}
