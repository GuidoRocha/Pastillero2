import { Buffer } from 'node:buffer';
import {
  assertButtons,
  assertListRows,
  type ChannelSendError,
  type ChannelAdapter,
  type LinkRef,
  type NormalizedInbound,
  type OutboundButton,
  type OutboundListRow,
  type OutboundTemplate,
  type SendResult,
} from '../adapter.js';

/**
 * Canal `fake` (CLAUDE.md, ADR 0007): graba todo lo que se habria enviado, para
 * tests y desarrollo local sin credenciales. Puede simular fallas.
 */

export interface FakeSentMessage {
  readonly linkId: string;
  readonly externalId: string;
  readonly kind: 'text' | 'buttons' | 'list' | 'template';
  readonly text: string;
  readonly templateName?: string;
  readonly buttons?: readonly OutboundButton[];
  readonly rows?: readonly OutboundListRow[];
  readonly ttlSeconds?: number;
  readonly externalMessageId: string;
}

/** Un mensaje entrante "crudo" del canal fake, con la forma que espera `parseInbound`. */
export interface FakeInboundRaw {
  readonly chatId: string;
  readonly messageId: string;
  readonly text?: string;
  readonly payload?: string;
  readonly kind?: 'text' | 'button' | 'list' | 'audio';
  readonly at?: string;
}

export class FakeChannelAdapter implements ChannelAdapter {
  readonly channel = 'fake' as const;
  readonly sent: FakeSentMessage[] = [];
  /** "escribiendo..." pedidos: por chat, y si ya se corto. */
  readonly typing: Array<{ chatId: string; stopped: boolean }> = [];
  /** Si esta seteado, el proximo envio falla con este error (y se limpia). */
  failNextWith: ChannelSendError | null = null;
  #counter = 0;

  private record(message: Omit<FakeSentMessage, 'externalMessageId'>): SendResult {
    if (this.failNextWith !== null) {
      const error = this.failNextWith;
      this.failNextWith = null;
      throw error;
    }
    this.#counter += 1;
    const externalMessageId = `fake-msg-${this.#counter}`;
    this.sent.push({ ...message, externalMessageId });
    return { externalMessageId };
  }

  async sendText(link: LinkRef, text: string): Promise<SendResult> {
    await Promise.resolve();
    return this.record({ linkId: link.id, externalId: link.externalId, kind: 'text', text });
  }

  async sendButtons(
    link: LinkRef,
    text: string,
    buttons: readonly OutboundButton[],
  ): Promise<SendResult> {
    await Promise.resolve();
    assertButtons(buttons);
    return this.record({
      linkId: link.id,
      externalId: link.externalId,
      kind: 'buttons',
      text,
      buttons,
    });
  }

  async sendList(
    link: LinkRef,
    text: string,
    rows: readonly OutboundListRow[],
  ): Promise<SendResult> {
    await Promise.resolve();
    assertListRows(rows);
    return this.record({ linkId: link.id, externalId: link.externalId, kind: 'list', text, rows });
  }

  async sendTemplate(
    link: LinkRef,
    template: OutboundTemplate,
    ttlSeconds: number,
  ): Promise<SendResult> {
    await Promise.resolve();
    return this.record({
      linkId: link.id,
      externalId: link.externalId,
      kind: 'template',
      text: template.text,
      templateName: template.name,
      ttlSeconds,
    });
  }

  startTyping(message: NormalizedInbound): () => void {
    const entry = { chatId: message.externalChatId, stopped: false };
    this.typing.push(entry);
    return () => {
      entry.stopped = true;
    };
  }

  /** En el canal fake el "archivo" es la referencia misma: lo que diga `text` con `kind: 'audio'`. */
  downloadMedia(mediaRef: string): Promise<Buffer> {
    return Promise.resolve(Buffer.from(mediaRef, 'utf8'));
  }

  parseInbound(rawWebhook: unknown): NormalizedInbound[] {
    const raw = rawWebhook as FakeInboundRaw;
    if (typeof raw?.chatId !== 'string' || typeof raw.messageId !== 'string') return [];
    const kind = raw.kind ?? (raw.payload !== undefined ? 'button' : 'text');
    return [
      {
        channel: 'fake',
        externalChatId: raw.chatId,
        externalMessageId: raw.messageId,
        externalId: raw.chatId,
        kind,
        ...(raw.text !== undefined && kind !== 'audio' ? { text: raw.text } : {}),
        ...(kind === 'audio' ? { mediaRef: raw.text ?? '' } : {}),
        ...(raw.payload !== undefined ? { payload: raw.payload } : {}),
        timestamp: raw.at !== undefined ? new Date(raw.at) : new Date(0),
        raw,
      },
    ];
  }

  /** Mensajes enviados a un link, en orden. */
  sentTo(linkId: string): FakeSentMessage[] {
    return this.sent.filter((message) => message.linkId === linkId);
  }

  clear(): void {
    this.sent.splice(0);
    this.typing.splice(0);
    this.failNextWith = null;
  }
}
