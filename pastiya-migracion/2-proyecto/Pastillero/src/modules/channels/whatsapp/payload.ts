import { z } from 'zod';
import { fromUnixSeconds } from '../../../shared/time.js';
import type { NormalizedInbound } from '../adapter.js';
import type { GraphError, WhatsAppStatus } from './status.js';

/**
 * Parseo del webhook de WhatsApp (spec §8): un mismo POST trae `messages` y/o
 * `statuses`, y puede traer varios de cada uno. Todo lo que no se reconoce se
 * ignora sin romper el lote. Puro.
 */

const contactSchema = z.object({
  wa_id: z.string().min(1),
  user_id: z.string().min(1).optional(),
  profile: z.object({ name: z.string().optional() }).optional(),
});

const messageSchema = z.object({
  from: z.string().min(1),
  id: z.string().min(1),
  timestamp: z.coerce.number(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  audio: z.object({ id: z.string(), mime_type: z.string().optional() }).optional(),
  interactive: z
    .object({
      type: z.string(),
      button_reply: z.object({ id: z.string(), title: z.string() }).optional(),
      list_reply: z
        .object({ id: z.string(), title: z.string(), description: z.string().optional() })
        .optional(),
    })
    .optional(),
  /** Respuesta rapida de una plantilla. */
  button: z.object({ payload: z.string().optional(), text: z.string().optional() }).optional(),
});

const statusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['sent', 'delivered', 'read', 'failed']),
  timestamp: z.coerce.number(),
  recipient_id: z.string().optional(),
  errors: z
    .array(
      z.object({
        code: z.number(),
        title: z.string().optional(),
        message: z.string().optional(),
        error_subcode: z.number().optional(),
        fbtrace_id: z.string().optional(),
        error_data: z.object({ details: z.string().optional() }).optional(),
      }),
    )
    .optional(),
});

const valueSchema = z.object({
  messaging_product: z.literal('whatsapp').optional(),
  metadata: z
    .object({ phone_number_id: z.string().optional(), display_phone_number: z.string().optional() })
    .optional(),
  contacts: z.array(contactSchema).optional(),
  messages: z.array(z.unknown()).optional(),
  statuses: z.array(z.unknown()).optional(),
});

export const webhookSchema = z.object({
  object: z.string().optional(),
  entry: z.array(
    z.object({
      id: z.string().optional(),
      changes: z.array(z.object({ field: z.string().optional(), value: z.unknown() })),
    }),
  ),
});

export interface StatusUpdate {
  readonly externalMessageId: string;
  readonly status: WhatsAppStatus;
  readonly recipientId: string | null;
  readonly timestamp: Date;
  readonly error: GraphError | null;
}

export interface ParsedWebhook {
  readonly messages: NormalizedInbound[];
  readonly statuses: StatusUpdate[];
  /** Ids de numero emisor que aparecieron (para descartar webhooks de otro numero). */
  readonly phoneNumberIds: string[];
}

export function parseWebhook(raw: unknown): ParsedWebhook {
  const parsed = webhookSchema.safeParse(raw);
  const out: { messages: NormalizedInbound[]; statuses: StatusUpdate[]; phoneNumberIds: string[] } =
    { messages: [], statuses: [], phoneNumberIds: [] };
  if (!parsed.success) return out;

  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      const value = valueSchema.safeParse(change.value);
      if (!value.success) continue;
      const phoneNumberId = value.data.metadata?.phone_number_id;
      if (phoneNumberId !== undefined && !out.phoneNumberIds.includes(phoneNumberId)) {
        out.phoneNumberIds.push(phoneNumberId);
      }
      const bsuidByPhone = new Map<string, string>();
      for (const contact of value.data.contacts ?? []) {
        if (contact.user_id !== undefined) bsuidByPhone.set(contact.wa_id, contact.user_id);
      }
      for (const rawMessage of value.data.messages ?? []) {
        const message = normalizeMessage(rawMessage, bsuidByPhone, change.value);
        if (message !== null) out.messages.push(message);
      }
      for (const rawStatus of value.data.statuses ?? []) {
        const status = normalizeStatus(rawStatus);
        if (status !== null) out.statuses.push(status);
      }
    }
  }
  return out;
}

function normalizeMessage(
  raw: unknown,
  bsuidByPhone: ReadonlyMap<string, string>,
  rawValue: unknown,
): NormalizedInbound | null {
  const parsed = messageSchema.safeParse(raw);
  if (!parsed.success) return null;
  const m = parsed.data;
  const base = {
    channel: 'whatsapp' as const,
    externalChatId: m.from,
    externalMessageId: m.id,
    externalId: m.from,
    ...(bsuidByPhone.has(m.from) ? { bsuid: bsuidByPhone.get(m.from) as string } : {}),
    timestamp: fromUnixSeconds(m.timestamp),
    // Solo este mensaje: el worker reparsea `raw` y toma el primero (ADR 0018).
    raw: singleMessageValue(rawValue, raw),
  };

  switch (m.type) {
    case 'text':
      return { ...base, kind: 'text', text: m.text?.body ?? '' };
    case 'audio':
      return m.audio === undefined
        ? { ...base, kind: 'other' }
        : { ...base, kind: 'audio', mediaRef: m.audio.id };
    case 'interactive': {
      if (m.interactive?.button_reply !== undefined) {
        return { ...base, kind: 'button', payload: m.interactive.button_reply.id };
      }
      if (m.interactive?.list_reply !== undefined) {
        return { ...base, kind: 'list', payload: m.interactive.list_reply.id };
      }
      return { ...base, kind: 'other' };
    }
    case 'button':
      // Respuesta rapida de plantilla: el payload es el id del boton (BUTTON.*).
      return { ...base, kind: 'button', payload: m.button?.payload ?? m.button?.text ?? '' };
    default:
      return { ...base, kind: 'other' };
  }
}

/**
 * Reconstruye un `value` de webhook con un solo mensaje, para que `inbound_message.raw`
 * sea autocontenido y `parseInbound(raw)[0]` devuelva exactamente ese mensaje.
 */
function singleMessageValue(rawValue: unknown, rawMessage: unknown): unknown {
  const value = rawValue as Record<string, unknown>;
  const { statuses: _s, messages: _m, ...rest } = value;
  return {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { ...rest, messages: [rawMessage] } }] }],
  };
}

function normalizeStatus(raw: unknown): StatusUpdate | null {
  const parsed = statusSchema.safeParse(raw);
  if (!parsed.success) return null;
  const s = parsed.data;
  const first = s.errors?.[0];
  return {
    externalMessageId: s.id,
    status: s.status,
    recipientId: s.recipient_id ?? null,
    timestamp: fromUnixSeconds(s.timestamp),
    error:
      first === undefined
        ? null
        : {
            code: first.code,
            subcode: first.error_subcode ?? null,
            title: first.title ?? '',
            message: first.error_data?.details ?? first.message ?? '',
            fbtraceId: first.fbtrace_id ?? null,
          },
  };
}
