import type { Buffer } from 'node:buffer';
import { AppError } from '../../shared/errors.js';

/**
 * Contrato del canal conversacional (spec §8). Misma interfaz para Telegram,
 * WhatsApp y `fake`; el resto del sistema no sabe con cual habla.
 */

export type Channel = 'telegram' | 'whatsapp' | 'fake';

/** Lo que un adapter necesita de un `channel_link` para mandar algo. */
export interface LinkRef {
  readonly id: string;
  readonly channel: Channel;
  /** E.164 en WhatsApp, chat id en Telegram. Nunca se loguea completo. */
  readonly externalId: string;
  /**
   * Ultimo mensaje de la persona (`channel_link.last_inbound_at`): WhatsApp solo
   * permite texto, botones y listas dentro de las 24 h siguientes (spec §8).
   * `undefined` = no se sabe (no se controla); `null` = nunca escribio.
   */
  readonly lastInboundAt?: Date | null;
}

export interface OutboundButton {
  readonly id: string;
  /** Hasta 20 caracteres (limite de WhatsApp). */
  readonly title: string;
}

export interface OutboundListRow {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
}

/**
 * Una plantilla de WhatsApp con su texto ya renderizado: Telegram y fake mandan
 * `text`; WhatsApp manda `name` + `vars` (spec §8: "Telegram no tiene plantillas").
 */
export interface OutboundTemplate {
  readonly name: string;
  readonly text: string;
  readonly vars: Readonly<Record<string, string>>;
  /** Respuestas rapidas de la plantilla (consentimiento fuera de ventana). */
  readonly buttons?: readonly OutboundButton[];
}

export interface SendResult {
  readonly externalMessageId: string | null;
}

export type InboundKind = 'text' | 'audio' | 'button' | 'list' | 'other';

export interface NormalizedInbound {
  readonly channel: Channel;
  /** Chat de origen: clave de dedupe junto con `externalMessageId` (ADR 0015). */
  readonly externalChatId: string;
  readonly externalMessageId: string;
  /** Identidad del contacto: coincide con `channel_link.external_id`. */
  readonly externalId: string;
  readonly bsuid?: string;
  readonly kind: InboundKind;
  readonly text?: string;
  readonly mediaRef?: string;
  readonly payload?: string;
  readonly timestamp: Date;
  readonly raw: unknown;
}

export const MAX_BUTTONS = 3;
export const MAX_BUTTON_TITLE = 20;
export const MAX_LIST_ROWS = 10;
/** Ventana de servicio de WhatsApp: 24 h desde el ultimo mensaje de la persona. */
export const SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Puro: ¿el link esta dentro de la ventana de 24 h? Sin dato (`undefined`) se asume que si. */
export function isInsideWindow(link: LinkRef, now: Date): boolean {
  if (link.lastInboundAt === undefined) return true;
  if (link.lastInboundAt === null) return false;
  return now.getTime() - link.lastInboundAt.getTime() < SERVICE_WINDOW_MS;
}

/** Falla al enviar. `retryable` decide si el outbox reintenta o marca `failed`. */
export class ChannelSendError extends AppError {
  override readonly code: string;
  readonly statusCode = 502;
  override readonly exposeMessage = false;
  readonly retryable: boolean;
  readonly retryAfterS: number | undefined;

  constructor(
    message: string,
    options: {
      retryable: boolean;
      retryAfterS?: number;
      /** `outside_window`: fuera de las 24 h; el outbox cae a plantilla si la hay. */
      code?: string;
      context?: Record<string, unknown>;
      cause?: unknown;
    },
  ) {
    super(message, options.context ?? {}, { cause: options.cause });
    this.code = options.code ?? 'channel_send_failed';
    this.retryable = options.retryable;
    this.retryAfterS = options.retryAfterS;
  }
}

export const OUTSIDE_WINDOW = 'outside_window';

export function isOutsideWindowError(error: unknown): boolean {
  return error instanceof ChannelSendError && error.code === OUTSIDE_WINDOW;
}

export interface ChannelAdapter {
  readonly channel: Channel;
  sendText(link: LinkRef, text: string): Promise<SendResult>;
  sendButtons(link: LinkRef, text: string, buttons: readonly OutboundButton[]): Promise<SendResult>;
  sendList(link: LinkRef, text: string, rows: readonly OutboundListRow[]): Promise<SendResult>;
  sendTemplate(link: LinkRef, template: OutboundTemplate, ttlSeconds: number): Promise<SendResult>;
  downloadMedia(mediaRef: string): Promise<Buffer>;
  parseInbound(rawWebhook: unknown): NormalizedInbound[];
  /**
   * Opcional: marca el mensaje como leido y, si `typing`, muestra "escribiendo..."
   * mientras se transcribe o interpreta (WhatsApp). Nunca falla: es cosmetico.
   */
  acknowledge?(message: NormalizedInbound, options: { typing: boolean }): Promise<void>;
  /**
   * Opcional: muestra "escribiendo..." y lo renueva hasta que se llame a la funcion que
   * devuelve (Telegram lo muestra solo 5 s por llamada). Nunca falla: es cosmetico.
   */
  startTyping?(message: NormalizedInbound): () => void;
}

export function assertButtons(buttons: readonly OutboundButton[]): void {
  if (buttons.length === 0 || buttons.length > MAX_BUTTONS) {
    throw new RangeError(`Se admiten entre 1 y ${MAX_BUTTONS} botones, llegaron ${buttons.length}`);
  }
  for (const button of buttons) {
    if (button.title.length > MAX_BUTTON_TITLE) {
      throw new RangeError(
        `Titulo de boton de mas de ${MAX_BUTTON_TITLE} caracteres: "${button.title}"`,
      );
    }
  }
}

export function assertListRows(rows: readonly OutboundListRow[]): void {
  if (rows.length === 0 || rows.length > MAX_LIST_ROWS) {
    throw new RangeError(`Se admiten entre 1 y ${MAX_LIST_ROWS} filas, llegaron ${rows.length}`);
  }
}
