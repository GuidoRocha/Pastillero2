/**
 * Ciclo de una toma (spec §6) como funcion pura: estado + evento -> estado nuevo,
 * campos a escribir y efectos a disparar. Ni base, ni reloj, ni cola.
 *
 *   scheduled --alarm_started--> ringing
 *   scheduled --timeout(+10)---> unknown              (+ device_unreachable)
 *   ringing   --confirmed------> confirmed
 *   ringing   --missed---------> missed               (device +3 min, o servidor +5 min)
 *   missed    --confirmed------> confirmed_late       (+ late_confirmed)
 *   unknown   --alarm_started--> ringing              (evento tardio)
 *   unknown   --confirmed------> confirmed            (evento tardio)
 *
 * Todo lo que no esta en la tabla es un no-op: un evento repetido o fuera de
 * orden no rompe nada, que es lo que hace idempotente reprocesarlo.
 */

export type OccurrenceState =
  'scheduled' | 'ringing' | 'confirmed' | 'missed' | 'confirmed_late' | 'unknown';

export type MissedSource = 'device' | 'server';

export type OccurrenceEvent =
  | { readonly type: 'alarm_started'; readonly at: Date }
  | { readonly type: 'missed'; readonly at: Date; readonly source: MissedSource }
  | { readonly type: 'confirmed'; readonly at: Date }
  /** Watchdog: paso `UNREACHABLE_AFTER_MIN` desde `scheduled_for` sin `alarm_started`. */
  | { readonly type: 'timeout'; readonly at: Date };

export type NotificationIntentFromOccurrence =
  'ringing' | 'confirmed' | 'missed' | 'late_confirmed' | 'device_unreachable';

export type Effect =
  | { readonly kind: 'notify'; readonly intent: NotificationIntentFromOccurrence }
  /** Agendar el fallback del servidor a +MISSED_FALLBACK_MIN (spec §6). */
  | { readonly kind: 'schedule_missed_fallback' };

export interface OccurrencePatch {
  readonly alarmStartedAt?: Date;
  readonly missedAt?: Date;
  readonly missedSource?: MissedSource;
  readonly confirmedAt?: Date;
}

export interface TransitionResult {
  readonly next: OccurrenceState;
  /** `false` cuando el evento no cambia nada (duplicado, tardio sin efecto). */
  readonly changed: boolean;
  readonly patch: OccurrencePatch;
  readonly effects: readonly Effect[];
}

const noop = (state: OccurrenceState): TransitionResult => ({
  next: state,
  changed: false,
  patch: {},
  effects: [],
});

export function transition(state: OccurrenceState, event: OccurrenceEvent): TransitionResult {
  switch (event.type) {
    case 'alarm_started':
      if (state === 'scheduled' || state === 'unknown') {
        return {
          next: 'ringing',
          changed: true,
          patch: { alarmStartedAt: event.at },
          effects: [{ kind: 'notify', intent: 'ringing' }, { kind: 'schedule_missed_fallback' }],
        };
      }
      return noop(state);

    case 'missed':
      // El fallback del servidor solo aplica si sigue sonando sin respuesta.
      if (event.source === 'server' && state !== 'ringing') return noop(state);
      if (state === 'ringing' || state === 'scheduled' || state === 'unknown') {
        return {
          next: 'missed',
          changed: true,
          patch: { missedAt: event.at, missedSource: event.source },
          effects: [{ kind: 'notify', intent: 'missed' }],
        };
      }
      return noop(state);

    case 'confirmed':
      if (state === 'missed') {
        return {
          next: 'confirmed_late',
          changed: true,
          patch: { confirmedAt: event.at },
          effects: [{ kind: 'notify', intent: 'late_confirmed' }],
        };
      }
      if (state === 'ringing' || state === 'scheduled' || state === 'unknown') {
        return {
          next: 'confirmed',
          changed: true,
          patch: { confirmedAt: event.at },
          effects: [{ kind: 'notify', intent: 'confirmed' }],
        };
      }
      return noop(state);

    case 'timeout':
      if (state === 'scheduled') {
        return {
          next: 'unknown',
          changed: true,
          patch: {},
          effects: [{ kind: 'notify', intent: 'device_unreachable' }],
        };
      }
      return noop(state);
  }
}

export const TERMINAL_STATES: ReadonlySet<OccurrenceState> = new Set([
  'confirmed',
  'confirmed_late',
]);

export function isTerminal(state: OccurrenceState): boolean {
  return TERMINAL_STATES.has(state);
}
