import type { Campo, LlmOutput } from '../ai/contract.js';
import type { Alarm, AlarmPeriod } from '../alarms/types.js';
import type { OutboundButton, OutboundListRow } from '../channels/adapter.js';

/**
 * Tipos de la conversacion (spec §9). El reducer es puro: recibe estado + evento
 * y devuelve estado nuevo, respuestas y comandos. Nada de aca toca la base.
 */

export const STEPS = [
  'idle',
  'awaiting_code',
  'awaiting_role',
  'awaiting_button',
  'awaiting_consent',
  'collecting',
  'confirming',
  'correcting',
  'choosing_reference',
  'menu',
] as const;
export type Step = (typeof STEPS)[number];

export type DraftAction = 'create' | 'update' | 'delete';

/** Borrador de alarma en construccion. Campos en ingles; el LLM habla en español y se mapea. */
export interface Draft {
  readonly action: DraftAction;
  /** Para update/delete: las alarmas elegidas (todas las de un grupo "cada X h"). */
  readonly targetLocalIds?: readonly number[];
  readonly time?: string;
  /** "a las 8" sin mañana/noche: hay que preguntar (spec §9). */
  readonly timeAmbiguous?: boolean;
  /** Bitmask bit 0 = lunes. */
  readonly days?: number;
  readonly frequency?: 'diario' | 'dia_por_medio' | 'semanal' | 'personalizado';
  readonly intervalHours?: number;
  readonly firstDoseTime?: string;
  readonly pill?: string;
  readonly quantity?: number;
  /** Solapamiento (ADR 0004): la persona acepto sumar la pastilla a este recordatorio. */
  readonly mergeIntoLocalId?: number;
  /** Candidatas cuando una referencia da mas de una alarma. */
  readonly candidateLocalIds?: readonly number[];
  /** Codigo del pastillero mientras se pregunta el rol (pairing). */
  readonly pairingCode?: string;
  /** Variante de la ultima pregunta, para poder repetirla igual (re-ask, ADR 0021). */
  readonly hint?: 'relative_time' | 'days_other';
}

export interface ConversationState {
  readonly step: Step;
  readonly draft: Draft | null;
  readonly lastField: Campo | 'role' | null;
  /** JSON invalido seguido: a las dos veces se cae al flujo guiado (spec §9). */
  readonly invalidCount: number;
}

export const INITIAL_STATE: ConversationState = {
  step: 'idle',
  draft: null,
  lastField: null,
  invalidCount: 0,
};
export const UNLINKED_STATE: ConversationState = {
  step: 'awaiting_code',
  draft: null,
  lastField: null,
  invalidCount: 0,
};

/** Un pastillero vinculado a este chat (ADR 0029). */
export interface ChatLinkSummary {
  readonly id: string;
  readonly deviceCode: string;
}

/** Lo que el reducer sabe del que escribe. `link` es null para un numero sin vincular. */
export interface ReducerContext {
  readonly link: {
    readonly id: string;
    readonly role: 'primary' | 'caregiver';
    readonly optinAt: Date | null;
    readonly notificationsEnabled: boolean;
  } | null;
  /**
   * Todos los links de este chat, el seleccionado primero (ADR 0029). Vacio o ausente
   * equivale a uno solo: sin prefijo de codigo y sin lista para cambiar.
   */
  readonly chatLinks?: readonly ChatLinkSummary[];
  readonly alarms: readonly Alarm[];
  readonly periodCutoffHour: number;
  readonly llmMinConfidence: number;
  readonly now: Date;
}

export type ReducerEvent =
  | {
      readonly kind: 'text';
      readonly text: string;
      /** Presente cuando `needsInterpretation` lo pidio; `'unavailable'` si el LLM fallo dos veces. */
      readonly interpretation?: LlmOutput | 'unavailable';
    }
  | { readonly kind: 'button'; readonly payload: string }
  | { readonly kind: 'list'; readonly payload: string }
  /** El audio no se pudo transcribir: se pide que escriba. */
  | { readonly kind: 'audio_failed' }
  /** Vencio el borrador (job draft-expiry). */
  | { readonly kind: 'expired' };

export type Reply =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'buttons'; readonly text: string; readonly buttons: readonly OutboundButton[] }
  | { readonly kind: 'list'; readonly text: string; readonly rows: readonly OutboundListRow[] };

export interface NewAlarmSpec {
  readonly time: string;
  readonly days: number;
  readonly period: AlarmPeriod;
  readonly pill: string;
  readonly quantity: number | null;
}

/**
 * Efectos con escritura. Solo salen de `confirming` o de los pasos del pairing, y
 * el orquestador los ejecuta en una transaccion (mismo patron que occurrences).
 */
export type Command =
  | {
      readonly kind: 'start_pairing';
      readonly code: string;
      readonly role: 'primary' | 'caregiver' | null;
    }
  | { readonly kind: 'accept_consent' }
  | { readonly kind: 'reject_consent' }
  | {
      readonly kind: 'create_alarms';
      readonly alarms: readonly NewAlarmSpec[];
      readonly grouped: boolean;
    }
  | { readonly kind: 'merge_label'; readonly localId: number; readonly extraPill: string }
  | {
      readonly kind: 'update_alarm';
      readonly localIds: readonly number[];
      readonly patch: Partial<NewAlarmSpec>;
    }
  | { readonly kind: 'delete_alarms'; readonly localIds: readonly number[] }
  | { readonly kind: 'set_notifications'; readonly enabled: boolean }
  /** Cambiar de pastillero en un chat con varios (ADR 0029). */
  | { readonly kind: 'select_link'; readonly linkId: string }
  /** Borra solo el link de este chat a ese pastillero, tras el "Sí" (ADR 0029). */
  | { readonly kind: 'unlink'; readonly linkId: string };

export interface ReducerResult {
  readonly next: ConversationState;
  readonly replies: readonly Reply[];
  readonly commands: readonly Command[];
}

/** Ids de botones y filas de lista que el reducer entiende. */
export const BUTTON = {
  yes: 'yes',
  fix: 'fix',
  cancel: 'cancel',
  fixTime: 'fix:time',
  fixDays: 'fix:days',
  fixPill: 'fix:pill',
  morning: 'am',
  night: 'pm',
  daysAll: 'days:all',
  daysWeekdays: 'days:weekdays',
  daysOther: 'days:other',
  merge: 'merge',
  consentAccept: 'consent:yes',
  consentReject: 'consent:no',
  rolePrimary: 'role:primary',
  roleCaregiver: 'role:caregiver',
  menuCreate: 'menu:create',
  menuList: 'menu:list',
  menuUpdate: 'menu:update',
  menuDelete: 'menu:delete',
  menuHelp: 'menu:help',
  /** Prefijo de una fila que elige una alarma: `alarm:<localId>`. */
  alarm: 'alarm:',
  /** Prefijo de una fila que elige el pastillero del chat: `select:<linkId>` (ADR 0029). */
  selectLink: 'select:',
  /** Prefijo del "Sí" de desvincular: `unlink:yes:<linkId>`. */
  unlinkYes: 'unlink:yes:',
  unlinkNo: 'unlink:no',
} as const;

export type { Campo, LlmOutput };
