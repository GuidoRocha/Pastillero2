import type { Prisma } from '@prisma/client';
import { sha256Hex } from '../../shared/crypto.js';
import type { Db } from '../../shared/prisma.js';
import { RATE_LIMITED_NOTICE, type UnlinkedWindow } from './spam.js';
import type { ConversationState, Draft, Step } from './types.js';

/**
 * Acceso a datos de la conversacion: `conversation_state`, `pairing`, `channel_link`
 * y el procesamiento de `inbound_message`. Unico archivo del modulo con Prisma.
 */

export type ChannelName = 'telegram' | 'whatsapp' | 'fake';

export interface LinkRow {
  readonly id: string;
  readonly deviceId: string;
  readonly channel: ChannelName;
  readonly externalId: string;
  readonly role: 'primary' | 'caregiver';
  readonly optinAt: Date | null;
  readonly notificationsEnabled: boolean;
  readonly bsuid: string | null;
  /** Ventana de 24 h de WhatsApp (spec §8). */
  readonly lastInboundAt: Date | null;
}

/** Un link del chat con el codigo de su pastillero (ADR 0029). */
export interface ChatLinkRow extends LinkRow {
  readonly deviceCode: string;
  readonly selectedAt: Date | null;
  readonly linkedAt: Date;
}

/** Contadores de costo del dia (spec §9): se reinician cuando cambia `usageDay`. */
export interface UsageCounters {
  readonly usageDay: string | null;
  readonly llmCalls: number;
  readonly audioSeconds: number;
}

export interface PendingPairing {
  readonly id: string;
  readonly deviceId: string;
  readonly channel: ChannelName;
  readonly externalId: string;
  readonly role: 'primary' | 'caregiver';
  readonly expiresAt: Date;
}

export interface InboundRow {
  readonly id: string;
  readonly channel: ChannelName;
  readonly externalChatId: string;
  readonly externalMessageId: string;
  readonly linkId: string | null;
  readonly raw: unknown;
  readonly receivedAt: Date;
  readonly processedAt: Date | null;
}

export interface ConversationRepository {
  /** El link seleccionado del chat (ADR 0029): `selected_at` mas reciente, si no `linked_at`. */
  findLink(channel: ChannelName, externalId: string): Promise<LinkRow | null>;
  /**
   * Resuelve por BSUID cuando viene, con fallback al telefono (spec §8). Con varios
   * pastilleros en el chat devuelve el seleccionado (ADR 0029).
   */
  resolveLink(
    channel: ChannelName,
    externalId: string,
    bsuid: string | undefined,
  ): Promise<LinkRow | null>;
  /** Todos los links del chat, el seleccionado primero (ADR 0029). */
  listChatLinks(channel: ChannelName, externalId: string): Promise<ChatLinkRow[]>;
  findLinkById(linkId: string): Promise<LinkRow | null>;
  /** Marca ese link como el pastillero del que se habla en su chat. */
  selectLink(linkId: string, at: Date): Promise<void>;
  /** Borra un link (en cascada: su estado de conversacion y sus notificaciones). */
  deleteLink(linkId: string): Promise<void>;
  /** Ultimo mensaje y BSUID: valen para el chat entero, no para un pastillero. */
  touchChat(
    channel: ChannelName,
    externalId: string,
    at: Date,
    bsuid: string | undefined,
  ): Promise<void>;
  setBsuid(linkId: string, bsuid: string): Promise<void>;
  loadUsage(linkId: string): Promise<UsageCounters>;
  /** Suma al dia `day` (YYYY-MM-DD); si el dia guardado es otro, arranca de cero. */
  bumpUsage(
    linkId: string,
    day: string,
    delta: { llmCalls?: number; audioSeconds?: number },
    expiresAt: Date,
  ): Promise<void>;
  countLinks(deviceId: string): Promise<{ primary: number; caregiver: number }>;
  createLink(row: {
    deviceId: string;
    channel: ChannelName;
    externalId: string;
    role: 'primary' | 'caregiver';
    at: Date;
  }): Promise<LinkRow>;
  setOptin(linkId: string, optinAt: Date | null, textVersion: string | null): Promise<void>;
  setNotifications(linkId: string, enabled: boolean): Promise<void>;

  loadState(linkId: string): Promise<ConversationState | null>;
  saveState(linkId: string, state: ConversationState, expiresAt: Date): Promise<void>;
  /** Borradores vencidos (job draft-expiry): links con un paso distinto de idle y `expires_at` pasado. */
  listExpired(now: Date): Promise<string[]>;

  findPendingPairingByContact(
    channel: ChannelName,
    externalId: string,
    now: Date,
  ): Promise<PendingPairing | null>;
  /** Con `FOR UPDATE`: lo usa el handler de button_press dentro de su transaccion. */
  lockPendingPairingByDevice(deviceId: string, now: Date): Promise<PendingPairing | null>;
  expirePairings(deviceId: string, now: Date): Promise<number>;
  /** Cierra el pairing abierto de un contacto (uno solo por contacto, ADR 0010) antes de abrir otro. */
  expireContactPairings(channel: ChannelName, externalId: string): Promise<number>;
  createPairing(row: {
    deviceId: string;
    channel: ChannelName;
    externalId: string;
    role: 'primary' | 'caregiver';
    expiresAt: Date;
  }): Promise<PendingPairing>;
  confirmPairing(id: string): Promise<void>;

  /**
   * Tope de un numero sin vincular (ADR 0030): cuantos mensajes del chat cuentan desde
   * `since` (procesados sin ningun link), el mas viejo de esos y el ultimo aviso del tope.
   */
  unlinkedWindow(
    channel: ChannelName,
    externalChatId: string,
    since: Date,
  ): Promise<UnlinkedWindow>;
  /** Chats con mensajes que cuentan desde `since` cuyo id termina en `suffix` (reset:spam). */
  listUnlinkedCountedChats(channel: ChannelName, suffix: string, since: Date): Promise<string[]>;
  /** Marca como que no cuentan los mensajes de ese chat desde `since`. No borra filas. */
  clearUnlinkedCount(channel: ChannelName, externalChatId: string, since: Date): Promise<number>;
  /** Cuando se desvinculo este contacto por ultima vez despues de `since` (ADR 0029). */
  lastUnlinkAt(channel: ChannelName, externalId: string, since: Date): Promise<Date | null>;
  lockInbound(id: string): Promise<InboundRow | null>;
  /** `countsUnlinked`: se proceso sin ningun link en el chat, cuenta para el tope (ADR 0030). */
  markInboundProcessed(
    id: string,
    at: Date,
    error: string | null,
    countsUnlinked?: boolean,
  ): Promise<void>;
  noteInboundFailure(id: string, error: string): Promise<void>;
}

const linkSelect = {
  id: true,
  deviceId: true,
  channel: true,
  externalId: true,
  role: true,
  optinAt: true,
  notificationsEnabled: true,
  bsuid: true,
  lastInboundAt: true,
} satisfies Prisma.ChannelLinkSelect;

/** El seleccionado primero: `selected_at` mas reciente, despues el vinculado mas reciente. */
const SELECTED_FIRST = [
  { selectedAt: { sort: 'desc', nulls: 'last' } },
  { linkedAt: 'desc' },
  { id: 'asc' },
] satisfies Prisma.ChannelLinkOrderByWithRelationInput[];

function toState(row: {
  step: string;
  draft: unknown;
  lastField: string | null;
}): ConversationState {
  const draft =
    row.draft !== null && typeof row.draft === 'object' && Object.keys(row.draft).length > 0
      ? (row.draft as Draft)
      : null;
  return {
    step: row.step as Step,
    draft,
    lastField: row.lastField as ConversationState['lastField'],
    invalidCount: 0,
  };
}

export class PrismaConversationRepository implements ConversationRepository {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  async findLink(channel: ChannelName, externalId: string): Promise<LinkRow | null> {
    return this.#db.channelLink.findFirst({
      where: { channel, externalId },
      orderBy: SELECTED_FIRST,
      select: linkSelect,
    });
  }

  async resolveLink(
    channel: ChannelName,
    externalId: string,
    bsuid: string | undefined,
  ): Promise<LinkRow | null> {
    if (bsuid !== undefined) {
      const byBsuid = await this.#db.channelLink.findFirst({
        where: { channel, bsuid },
        orderBy: SELECTED_FIRST,
        select: linkSelect,
      });
      if (byBsuid !== null) {
        // El chat de ese BSUID puede tener otros pastilleros (con o sin BSUID guardado).
        return this.#db.channelLink.findFirst({
          where: { channel, OR: [{ bsuid }, { externalId: byBsuid.externalId }] },
          orderBy: SELECTED_FIRST,
          select: linkSelect,
        });
      }
    }
    return this.findLink(channel, externalId);
  }

  async listChatLinks(channel: ChannelName, externalId: string): Promise<ChatLinkRow[]> {
    const rows = await this.#db.channelLink.findMany({
      where: { channel, externalId },
      orderBy: SELECTED_FIRST,
      select: {
        ...linkSelect,
        selectedAt: true,
        linkedAt: true,
        device: { select: { deviceCode: true } },
      },
    });
    return rows.map(({ device, ...row }) => ({ ...row, deviceCode: device.deviceCode }));
  }

  async findLinkById(linkId: string): Promise<LinkRow | null> {
    return this.#db.channelLink.findUnique({ where: { id: linkId }, select: linkSelect });
  }

  async selectLink(linkId: string, at: Date): Promise<void> {
    await this.#db.channelLink.update({ where: { id: linkId }, data: { selectedAt: at } });
  }

  async deleteLink(linkId: string): Promise<void> {
    await this.#db.channelLink.delete({ where: { id: linkId } });
  }

  async touchChat(
    channel: ChannelName,
    externalId: string,
    at: Date,
    bsuid: string | undefined,
  ): Promise<void> {
    await this.#db.channelLink.updateMany({
      where: { channel, externalId },
      data: { lastInboundAt: at, ...(bsuid !== undefined ? { bsuid } : {}) },
    });
  }

  async setBsuid(linkId: string, bsuid: string): Promise<void> {
    await this.#db.channelLink.update({ where: { id: linkId }, data: { bsuid } });
  }

  async loadUsage(linkId: string): Promise<UsageCounters> {
    const row = await this.#db.conversationState.findUnique({
      where: { linkId },
      select: { usageDay: true, llmCallsToday: true, audioSecondsToday: true },
    });
    if (row === null) return { usageDay: null, llmCalls: 0, audioSeconds: 0 };
    return {
      usageDay: row.usageDay === null ? null : row.usageDay.toISOString().slice(0, 10),
      llmCalls: row.llmCallsToday,
      audioSeconds: row.audioSecondsToday,
    };
  }

  async bumpUsage(
    linkId: string,
    day: string,
    delta: { llmCalls?: number; audioSeconds?: number },
    expiresAt: Date,
  ): Promise<void> {
    const current = await this.loadUsage(linkId);
    const sameDay = current.usageDay === day;
    const data = {
      usageDay: new Date(`${day}T00:00:00.000Z`),
      llmCallsToday: (sameDay ? current.llmCalls : 0) + (delta.llmCalls ?? 0),
      audioSecondsToday: (sameDay ? current.audioSeconds : 0) + (delta.audioSeconds ?? 0),
    };
    await this.#db.conversationState.upsert({
      where: { linkId },
      create: {
        linkId,
        step: 'idle',
        draft: {},
        pendingFields: [],
        lastField: null,
        expiresAt,
        ...data,
      },
      update: data,
    });
  }

  async countLinks(deviceId: string): Promise<{ primary: number; caregiver: number }> {
    const rows = await this.#db.channelLink.findMany({
      where: { deviceId },
      select: { role: true },
    });
    return {
      primary: rows.filter((r) => r.role === 'primary').length,
      caregiver: rows.filter((r) => r.role === 'caregiver').length,
    };
  }

  async createLink(row: {
    deviceId: string;
    channel: ChannelName;
    externalId: string;
    role: 'primary' | 'caregiver';
    at: Date;
  }): Promise<LinkRow> {
    return this.#db.channelLink.create({
      data: {
        deviceId: row.deviceId,
        channel: row.channel,
        externalId: row.externalId,
        role: row.role,
        linkedAt: row.at,
        lastInboundAt: row.at,
        // Vincular un pastillero lo selecciona (ADR 0029).
        selectedAt: row.at,
      },
      select: linkSelect,
    });
  }

  async setOptin(linkId: string, optinAt: Date | null, textVersion: string | null): Promise<void> {
    await this.#db.channelLink.update({
      where: { id: linkId },
      data: { optinAt, optinTextVersion: textVersion },
    });
  }

  async setNotifications(linkId: string, enabled: boolean): Promise<void> {
    await this.#db.channelLink.update({
      where: { id: linkId },
      data: { notificationsEnabled: enabled },
    });
  }

  async loadState(linkId: string): Promise<ConversationState | null> {
    const row = await this.#db.conversationState.findUnique({
      where: { linkId },
      select: { step: true, draft: true, lastField: true },
    });
    return row === null ? null : toState(row);
  }

  async saveState(linkId: string, state: ConversationState, expiresAt: Date): Promise<void> {
    const draft = (state.draft ?? {}) as Prisma.InputJsonObject;
    const pendingFields: string[] = [];
    await this.#db.conversationState.upsert({
      where: { linkId },
      create: {
        linkId,
        step: state.step,
        draft,
        pendingFields,
        lastField: state.lastField,
        expiresAt,
      },
      update: { step: state.step, draft, pendingFields, lastField: state.lastField, expiresAt },
    });
  }

  async listExpired(now: Date): Promise<string[]> {
    const rows = await this.#db.conversationState.findMany({
      where: { step: { not: 'idle' }, expiresAt: { lt: now } },
      select: { linkId: true },
    });
    return rows.map((r) => r.linkId);
  }

  async findPendingPairingByContact(
    channel: ChannelName,
    externalId: string,
    now: Date,
  ): Promise<PendingPairing | null> {
    return this.#db.pairing.findFirst({
      where: { channel, externalId, status: 'pending', expiresAt: { gt: now } },
      select: {
        id: true,
        deviceId: true,
        channel: true,
        externalId: true,
        role: true,
        expiresAt: true,
      },
    });
  }

  async lockPendingPairingByDevice(deviceId: string, now: Date): Promise<PendingPairing | null> {
    const rows = await this.#db.$queryRaw<
      Array<{
        id: string;
        device_id: string;
        channel: ChannelName;
        external_id: string;
        role: 'primary' | 'caregiver';
        expires_at: Date;
      }>
    >`
      SELECT "id", "device_id", "channel", "external_id", "role", "expires_at" FROM "pairing"
      WHERE "device_id" = ${deviceId}::uuid AND "status" = 'pending' AND "expires_at" > ${now}
      FOR UPDATE
    `;
    const row = rows[0];
    return row === undefined
      ? null
      : {
          id: row.id,
          deviceId: row.device_id,
          channel: row.channel,
          externalId: row.external_id,
          role: row.role,
          expiresAt: row.expires_at,
        };
  }

  async expirePairings(deviceId: string, now: Date): Promise<number> {
    const result = await this.#db.pairing.updateMany({
      where: { deviceId, status: 'pending', expiresAt: { lte: now } },
      data: { status: 'expired' },
    });
    return result.count;
  }

  async expireContactPairings(channel: ChannelName, externalId: string): Promise<number> {
    const result = await this.#db.pairing.updateMany({
      where: { channel, externalId, status: 'pending' },
      data: { status: 'expired' },
    });
    return result.count;
  }

  async createPairing(row: {
    deviceId: string;
    channel: ChannelName;
    externalId: string;
    role: 'primary' | 'caregiver';
    expiresAt: Date;
  }): Promise<PendingPairing> {
    return this.#db.pairing.create({
      data: row,
      select: {
        id: true,
        deviceId: true,
        channel: true,
        externalId: true,
        role: true,
        expiresAt: true,
      },
    });
  }

  async confirmPairing(id: string): Promise<void> {
    await this.#db.pairing.update({ where: { id }, data: { status: 'confirmed' } });
  }

  async unlinkedWindow(
    channel: ChannelName,
    externalChatId: string,
    since: Date,
  ): Promise<UnlinkedWindow> {
    const where = { channel, externalChatId, receivedAt: { gt: since } };
    const counted = await this.#db.inboundMessage.aggregate({
      where: { ...where, countsUnlinked: true },
      _count: { _all: true },
      _min: { receivedAt: true },
    });
    const notice = await this.#db.inboundMessage.findFirst({
      where: { ...where, processError: RATE_LIMITED_NOTICE },
      orderBy: { receivedAt: 'desc' },
      select: { receivedAt: true },
    });
    return {
      counted: counted._count._all,
      oldestCountedAt: counted._min.receivedAt,
      lastNoticeAt: notice?.receivedAt ?? null,
    };
  }

  async listUnlinkedCountedChats(
    channel: ChannelName,
    suffix: string,
    since: Date,
  ): Promise<string[]> {
    const rows = await this.#db.inboundMessage.findMany({
      where: {
        channel,
        countsUnlinked: true,
        receivedAt: { gt: since },
        externalChatId: { endsWith: suffix },
      },
      distinct: ['externalChatId'],
      select: { externalChatId: true },
      orderBy: { externalChatId: 'asc' },
    });
    return rows.map((r) => r.externalChatId);
  }

  async clearUnlinkedCount(
    channel: ChannelName,
    externalChatId: string,
    since: Date,
  ): Promise<number> {
    const result = await this.#db.inboundMessage.updateMany({
      where: { channel, externalChatId, countsUnlinked: true, receivedAt: { gt: since } },
      data: { countsUnlinked: false },
    });
    return result.count;
  }

  async lastUnlinkAt(channel: ChannelName, externalId: string, since: Date): Promise<Date | null> {
    // La auditoria guarda el contacto enmascarado y su hash, nunca el numero (ADR 0029).
    const row = await this.#db.auditLog.findFirst({
      where: {
        action: 'channel_link.unlinked',
        at: { gt: since },
        AND: [
          { before: { path: ['channel'], equals: channel } },
          { before: { path: ['sha256'], equals: sha256Hex(externalId) } },
        ],
      },
      orderBy: { at: 'desc' },
      select: { at: true },
    });
    return row?.at ?? null;
  }

  async lockInbound(id: string): Promise<InboundRow | null> {
    const rows = await this.#db.$queryRaw<
      Array<{
        id: string;
        channel: ChannelName;
        external_chat_id: string;
        external_message_id: string;
        link_id: string | null;
        raw: unknown;
        received_at: Date;
        processed_at: Date | null;
      }>
    >`
      SELECT "id", "channel", "external_chat_id", "external_message_id", "link_id", "raw", "received_at", "processed_at"
      FROM "inbound_message" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    const row = rows[0];
    return row === undefined
      ? null
      : {
          id: row.id,
          channel: row.channel,
          externalChatId: row.external_chat_id,
          externalMessageId: row.external_message_id,
          linkId: row.link_id,
          raw: row.raw,
          receivedAt: row.received_at,
          processedAt: row.processed_at,
        };
  }

  async markInboundProcessed(
    id: string,
    at: Date,
    error: string | null,
    countsUnlinked = false,
  ): Promise<void> {
    await this.#db.inboundMessage.update({
      where: { id },
      data: {
        processedAt: at,
        processError: error,
        processAttempts: { increment: 1 },
        countsUnlinked,
      },
    });
  }

  async noteInboundFailure(id: string, error: string): Promise<void> {
    await this.#db.inboundMessage.update({
      where: { id },
      data: { processAttempts: { increment: 1 }, processError: error.slice(0, 200) },
    });
  }
}
