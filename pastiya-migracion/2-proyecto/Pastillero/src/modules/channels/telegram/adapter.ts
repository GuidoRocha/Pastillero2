import { Buffer } from 'node:buffer';
import type { Logger } from '../../../shared/logger.js';
import { maskExternalId } from '../../../shared/mask.js';
import {
  assertButtons,
  assertListRows,
  ChannelSendError,
  type ChannelAdapter,
  type LinkRef,
  type NormalizedInbound,
  type OutboundButton,
  type OutboundListRow,
  type OutboundTemplate,
  type SendResult,
} from '../adapter.js';

/**
 * Canal Telegram (spec §3 y §8): Bot API directa con `fetch`, sin librerias.
 *
 * - Sin plantillas ni ventana de 24 h: `sendTemplate` manda el texto renderizado.
 * - Botones y listas van como teclado inline; el callback_data es el `id`.
 * - El token nunca se loguea: la URL con el token no sale en ningun error.
 */

const API_BASE = 'https://api.telegram.org';
const REQUEST_TIMEOUT_MS = 10_000;

export interface TelegramAdapterOptions {
  readonly botToken: string;
  readonly logger: Logger;
  /** Para tests: reemplaza `fetch` global. */
  readonly fetchImpl?: typeof fetch;
}

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

interface TelegramMessage {
  message_id: number;
  date: number;
  chat: { id: number; type: string };
  from?: { id: number; is_bot: boolean };
  text?: string;
  voice?: { file_id: string; mime_type?: string };
  audio?: { file_id: string };
}

interface TelegramCallbackQuery {
  id: string;
  from: { id: number };
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

/** Telegram muestra la accion 5 s: se renueva un poco antes. */
export const TYPING_RENEW_MS = 4_000;

export class TelegramAdapter implements ChannelAdapter {
  readonly channel = 'telegram' as const;
  readonly #token: string;
  readonly #logger: Logger;
  readonly #fetch: typeof fetch;

  constructor(options: TelegramAdapterOptions) {
    this.#token = options.botToken;
    this.#logger = options.logger;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async sendText(link: LinkRef, text: string): Promise<SendResult> {
    const message = await this.call<TelegramMessage>(
      'sendMessage',
      { chat_id: link.externalId, text },
      link,
    );
    return { externalMessageId: String(message.message_id) };
  }

  async sendButtons(
    link: LinkRef,
    text: string,
    buttons: readonly OutboundButton[],
  ): Promise<SendResult> {
    assertButtons(buttons);
    const message = await this.call<TelegramMessage>(
      'sendMessage',
      {
        chat_id: link.externalId,
        text,
        reply_markup: {
          inline_keyboard: [buttons.map((b) => ({ text: b.title, callback_data: b.id }))],
        },
      },
      link,
    );
    return { externalMessageId: String(message.message_id) };
  }

  async sendList(
    link: LinkRef,
    text: string,
    rows: readonly OutboundListRow[],
  ): Promise<SendResult> {
    assertListRows(rows);
    const message = await this.call<TelegramMessage>(
      'sendMessage',
      {
        chat_id: link.externalId,
        text,
        reply_markup: {
          inline_keyboard: rows.map((row) => [{ text: row.title, callback_data: row.id }]),
        },
      },
      link,
    );
    return { externalMessageId: String(message.message_id) };
  }

  sendTemplate(
    link: LinkRef,
    template: OutboundTemplate,
    _ttlSeconds: number,
  ): Promise<SendResult> {
    return this.sendText(link, template.text);
  }

  async downloadMedia(mediaRef: string): Promise<Buffer> {
    const file = await this.call<{ file_path?: string }>('getFile', { file_id: mediaRef });
    if (file.file_path === undefined) {
      throw new ChannelSendError('Telegram no devolvio file_path', { retryable: false });
    }
    const response = await this.#fetch(`${API_BASE}/file/bot${this.#token}/${file.file_path}`, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new ChannelSendError(`Descarga de media fallo con HTTP ${response.status}`, {
        retryable: response.status >= 500,
      });
    }
    return Buffer.from(await response.arrayBuffer());
  }

  parseInbound(rawWebhook: unknown): NormalizedInbound[] {
    const update = rawWebhook as TelegramUpdate | undefined;
    if (update === undefined || typeof update.update_id !== 'number') return [];

    if (update.callback_query?.message !== undefined) {
      const query = update.callback_query;
      const message = query.message as TelegramMessage;
      return [
        {
          channel: 'telegram',
          externalChatId: String(message.chat.id),
          externalMessageId: `cb:${query.id}`,
          externalId: String(query.from.id),
          kind: 'button',
          ...(query.data !== undefined ? { payload: query.data } : {}),
          timestamp: new Date(message.date * 1000),
          raw: update,
        },
      ];
    }

    const message = update.message;
    if (message === undefined || message.from === undefined || message.from.is_bot) return [];

    const media = message.voice ?? message.audio;
    return [
      {
        channel: 'telegram',
        externalChatId: String(message.chat.id),
        externalMessageId: String(message.message_id),
        externalId: String(message.from.id),
        kind: media !== undefined ? 'audio' : message.text !== undefined ? 'text' : 'other',
        ...(message.text !== undefined ? { text: message.text } : {}),
        ...(media !== undefined ? { mediaRef: media.file_id } : {}),
        timestamp: new Date(message.date * 1000),
        raw: update,
      },
    ];
  }

  /** Registra el webhook en Telegram. `secretToken` viaja despues en cada POST. */
  /**
   * "escribiendo..." mientras se transcribe o interpreta: Telegram lo muestra 5 s por
   * `sendChatAction`, asi que se renueva cada 4 s hasta que se llame a la funcion que
   * devuelve. Un error solo se loguea: la respuesta sale igual.
   */
  startTyping(message: NormalizedInbound): () => void {
    const send = (): void => {
      this.call<boolean>('sendChatAction', {
        chat_id: message.externalChatId,
        action: 'typing',
      }).catch((error: unknown) => {
        this.#logger.debug({ err: error }, 'no se pudo mostrar "escribiendo"');
      });
    };
    send();
    const timer = setInterval(send, TYPING_RENEW_MS);
    timer.unref();
    return () => {
      clearInterval(timer);
    };
  }

  async setWebhook(url: string, secretToken: string | undefined): Promise<void> {
    await this.call<boolean>('setWebhook', {
      url,
      ...(secretToken !== undefined ? { secret_token: secretToken } : {}),
      allowed_updates: ['message', 'callback_query'],
    });
  }

  async deleteWebhook(): Promise<void> {
    await this.call<boolean>('deleteWebhook', { drop_pending_updates: false });
  }

  async getWebhookInfo(): Promise<Record<string, unknown>> {
    return this.call<Record<string, unknown>>('getWebhookInfo', {});
  }

  /** Long polling para desarrollo local (TELEGRAM_POLLING=true). */
  async getUpdates(offset: number, timeoutS = 25): Promise<TelegramUpdate[]> {
    return this.call<TelegramUpdate[]>(
      'getUpdates',
      { offset, timeout: timeoutS, allowed_updates: ['message', 'callback_query'] },
      undefined,
      (timeoutS + 5) * 1000,
    );
  }

  private async call<T>(
    method: string,
    body: Record<string, unknown>,
    link?: LinkRef,
    timeoutMs = REQUEST_TIMEOUT_MS,
  ): Promise<T> {
    const context = {
      method,
      ...(link !== undefined ? { link_id: link.id, chat: maskExternalId(link.externalId) } : {}),
    };

    let response: Response;
    try {
      response = await this.#fetch(`${API_BASE}/bot${this.#token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new ChannelSendError(`Telegram no responde (${method})`, {
        retryable: true,
        context,
        cause: error,
      });
    }

    let parsed: TelegramResponse<T>;
    try {
      parsed = (await response.json()) as TelegramResponse<T>;
    } catch (error) {
      throw new ChannelSendError(
        `Telegram devolvio algo que no es JSON (HTTP ${response.status})`,
        {
          retryable: response.status >= 500,
          context,
          cause: error,
        },
      );
    }

    if (parsed.ok && parsed.result !== undefined) return parsed.result;

    const code = parsed.error_code ?? response.status;
    const retryAfterS = parsed.parameters?.retry_after;
    // 429 y 5xx se reintentan; 400 (chat inexistente) y 403 (bot bloqueado) no.
    const retryable = code === 429 || code >= 500;
    this.#logger.warn(
      { ...context, error_code: code, description: parsed.description },
      'Telegram rechazo el envio',
    );
    throw new ChannelSendError(
      `Telegram ${method} fallo: ${code} ${parsed.description ?? ''}`.trim(),
      {
        retryable,
        ...(retryAfterS !== undefined ? { retryAfterS } : {}),
        context: { ...context, error_code: code },
      },
    );
  }
}
