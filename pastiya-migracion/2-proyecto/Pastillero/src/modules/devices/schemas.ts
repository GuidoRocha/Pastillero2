import { z } from 'zod';
import { ValidationError } from '../../shared/errors.js';
import { ALL_DAYS_MASK } from '../alarms/days.js';
import { PILL_LABEL_MAX } from '../alarms/validation.js';

/**
 * Contratos de la API de dispositivos (spec §7), validados con zod en el borde.
 */

const LOCAL_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const SYNC_REASONS = ['timer', 'alarm', 'button', 'change', 'boot'] as const;

export const syncRequestSchema = z.object({
  v: z.number().int().min(0),
  batt_mv: z.number().int().min(0).max(65_535).optional(),
  boot: z.number().int().min(0).optional(),
  fw: z.string().trim().min(1).max(32).optional(),
  reason: z.enum(SYNC_REASONS),
});
export type SyncRequest = z.infer<typeof syncRequestSchema>;

export const compactAlarmSchema = z.object({
  i: z.number().int().min(0).max(32_767),
  t: z.string().regex(LOCAL_TIME, 'hora HH:MM'),
  d: z.number().int().min(0).max(ALL_DAYS_MASK),
  p: z.union([z.literal(0), z.literal(1)]),
  n: z.string().min(1).max(PILL_LABEL_MAX),
  a: z.union([z.literal(0), z.literal(1)]),
});
export type CompactAlarmInput = z.infer<typeof compactAlarmSchema>;

/** Tope de alarmas por pastillero: 7 compartimentos x 2 periodos y algo de margen. */
export const MAX_ALARMS_PER_DEVICE = 32;

// --- Eventos ----------------------------------------------------------------

export const KNOWN_EVENT_TYPES = [
  'alarm_started',
  'missed',
  'confirmed',
  'button_press',
  'local_change',
  'battery',
  'boot',
] as const;
export type KnownEventType = (typeof KNOWN_EVENT_TYPES)[number];

export function isKnownEventType(type: string): type is KnownEventType {
  return (KNOWN_EVENT_TYPES as readonly string[]).includes(type);
}

/** Lo que todo evento trae; el resto del objeto se conserva como payload. */
export const eventEnvelopeSchema = z
  .object({
    id: z.string().min(1).max(128),
    type: z.string().min(1).max(32),
    ts: z.number().int().min(0),
  })
  .passthrough();
export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;

export const EVENTS_MAX_BATCH = 100;

export const eventsRequestSchema = z.object({
  events: z.array(eventEnvelopeSchema).min(1).max(EVENTS_MAX_BATCH),
});
export type EventsRequest = z.infer<typeof eventsRequestSchema>;

const alarmRef = z.object({ alarm: z.number().int().min(1).max(32_767) });

/** Payload esperado por tipo conocido. Un tipo desconocido no pasa por aca. */
export const eventPayloadSchemas = {
  alarm_started: alarmRef,
  missed: alarmRef,
  confirmed: alarmRef,
  button_press: z.object({}),
  local_change: z.object({
    base_v: z.number().int().min(0),
    alarms: z.array(compactAlarmSchema).max(MAX_ALARMS_PER_DEVICE),
  }),
  battery: z.object({ mv: z.number().int().min(0).max(65_535) }),
  boot: z.object({ fw: z.string().trim().min(1).max(32).optional() }),
} as const satisfies Record<KnownEventType, z.ZodType>;

export type EventPayloads = {
  [K in KnownEventType]: z.infer<(typeof eventPayloadSchemas)[K]>;
};

/** Saca el sobre y devuelve solo los campos propios del evento. */
export function eventPayload(event: EventEnvelope): Record<string, unknown> {
  const { id: _id, type: _type, ts: _ts, ...rest } = event;
  return rest;
}

// --- Respuestas --------------------------------------------------------------

export interface SyncResponse {
  readonly v: number;
  readonly now: number;
  readonly next_sync_s: number;
  readonly alarms?: readonly CompactAlarmInput[];
}

export interface RejectedEvent {
  readonly id: string;
  readonly reason: string;
}

export interface EventsResponse {
  readonly ok: true;
  readonly accepted: readonly string[];
  readonly duplicates: readonly string[];
  /** Aditivo respecto de §7 (ADR 0016): guardados pero sin efecto por payload invalido. */
  readonly rejected: readonly RejectedEvent[];
  readonly v: number;
}

// --- Helper de borde ---------------------------------------------------------

/** Valida un body con zod y traduce el fallo a un `ValidationError` del sistema. */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;

  const issues = result.error.issues.map(
    (issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`,
  );
  throw new ValidationError(`Body invalido: ${issues.join('; ')}`, { issues });
}
