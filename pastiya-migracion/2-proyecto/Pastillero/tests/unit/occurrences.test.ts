import { describe, expect, it } from 'vitest';
import {
  findMatchingOccurrence,
  MATCH_WINDOW_MS,
  nearestSlot,
} from '../../src/modules/occurrences/matching.js';
import { planOccurrences, PLANNING_HORIZON_MS } from '../../src/modules/occurrences/planner.js';
import {
  isTerminal,
  transition,
  type OccurrenceEvent,
  type OccurrenceState,
} from '../../src/modules/occurrences/state-machine.js';

const at = new Date('2026-09-21T11:00:00.000Z');
const STATES: OccurrenceState[] = [
  'scheduled',
  'ringing',
  'confirmed',
  'missed',
  'confirmed_late',
  'unknown',
];

describe('maquina de estados de una toma (spec §6)', () => {
  it('scheduled + alarm_started -> ringing, avisa y agenda el fallback', () => {
    const result = transition('scheduled', { type: 'alarm_started', at });
    expect(result).toEqual({
      next: 'ringing',
      changed: true,
      patch: { alarmStartedAt: at },
      effects: [{ kind: 'notify', intent: 'ringing' }, { kind: 'schedule_missed_fallback' }],
    });
  });

  it('scheduled + timeout (+10 min sin alarm_started) -> unknown + device_unreachable', () => {
    const result = transition('scheduled', { type: 'timeout', at });
    expect(result.next).toBe('unknown');
    expect(result.effects).toEqual([{ kind: 'notify', intent: 'device_unreachable' }]);
  });

  it('ringing + confirmed -> confirmed', () => {
    const result = transition('ringing', { type: 'confirmed', at });
    expect(result).toMatchObject({
      next: 'confirmed',
      patch: { confirmedAt: at },
      effects: [{ kind: 'notify', intent: 'confirmed' }],
    });
  });

  it('ringing + missed del pastillero (+3 min) -> missed', () => {
    const result = transition('ringing', { type: 'missed', at, source: 'device' });
    expect(result).toMatchObject({
      next: 'missed',
      patch: { missedAt: at, missedSource: 'device' },
      effects: [{ kind: 'notify', intent: 'missed' }],
    });
  });

  it('ringing + fallback del servidor (+5 min) -> missed con source server', () => {
    const result = transition('ringing', { type: 'missed', at, source: 'server' });
    expect(result).toMatchObject({ next: 'missed', patch: { missedSource: 'server' } });
  });

  it('el fallback del servidor solo aplica si sigue ringing', () => {
    for (const state of STATES.filter((s) => s !== 'ringing')) {
      expect(transition(state, { type: 'missed', at, source: 'server' }).changed).toBe(false);
    }
  });

  it('missed + confirmed -> confirmed_late + late_confirmed', () => {
    const result = transition('missed', { type: 'confirmed', at });
    expect(result).toMatchObject({
      next: 'confirmed_late',
      effects: [{ kind: 'notify', intent: 'late_confirmed' }],
    });
  });

  it('eventos tardios: unknown + alarm_started -> ringing; unknown + confirmed -> confirmed', () => {
    expect(transition('unknown', { type: 'alarm_started', at })).toMatchObject({
      next: 'ringing',
      effects: [{ kind: 'notify', intent: 'ringing' }, { kind: 'schedule_missed_fallback' }],
    });
    expect(transition('unknown', { type: 'confirmed', at })).toMatchObject({ next: 'confirmed' });
    expect(transition('unknown', { type: 'missed', at, source: 'device' })).toMatchObject({
      next: 'missed',
    });
  });

  it('confirmed llegando antes que alarm_started (cola desordenada) cierra la toma igual', () => {
    expect(transition('scheduled', { type: 'confirmed', at })).toMatchObject({ next: 'confirmed' });
    expect(transition('scheduled', { type: 'missed', at, source: 'device' })).toMatchObject({
      next: 'missed',
    });
  });

  it('los estados terminales no cambian con nada', () => {
    const events: OccurrenceEvent[] = [
      { type: 'alarm_started', at },
      { type: 'missed', at, source: 'device' },
      { type: 'confirmed', at },
      { type: 'timeout', at },
    ];
    for (const state of ['confirmed', 'confirmed_late'] as const) {
      expect(isTerminal(state)).toBe(true);
      for (const event of events) {
        expect(transition(state, event)).toEqual({
          next: state,
          changed: false,
          patch: {},
          effects: [],
        });
      }
    }
  });

  it('un evento repetido es un no-op (idempotencia al reprocesar)', () => {
    expect(transition('ringing', { type: 'alarm_started', at }).changed).toBe(false);
    expect(transition('missed', { type: 'missed', at, source: 'device' }).changed).toBe(false);
    expect(transition('missed', { type: 'alarm_started', at }).changed).toBe(false);
    expect(transition('ringing', { type: 'timeout', at }).changed).toBe(false);
    expect(transition('unknown', { type: 'timeout', at }).changed).toBe(false);
  });

  it('tabla completa: cada (estado, evento) tiene una decision y nunca tira', () => {
    const events: OccurrenceEvent[] = [
      { type: 'alarm_started', at },
      { type: 'missed', at, source: 'device' },
      { type: 'missed', at, source: 'server' },
      { type: 'confirmed', at },
      { type: 'timeout', at },
    ];
    const table = STATES.flatMap((state) =>
      events.map(
        (event) =>
          `${state} + ${event.type}${'source' in event ? `(${event.source})` : ''} -> ${transition(state, event).next}`,
      ),
    );
    expect(table).toMatchSnapshot();
  });
});

describe('matching de eventos con ocurrencias (±20 min)', () => {
  const candidates = [
    { id: 'a', scheduledFor: new Date('2026-09-21T11:00:00.000Z') },
    { id: 'b', scheduledFor: new Date('2026-09-21T23:00:00.000Z') },
  ];

  it('elige la mas cercana dentro de la ventana', () => {
    expect(findMatchingOccurrence(candidates, new Date('2026-09-21T11:07:00.000Z'))?.id).toBe('a');
    expect(findMatchingOccurrence(candidates, new Date('2026-09-21T10:41:00.000Z'))?.id).toBe('a');
    expect(findMatchingOccurrence(candidates, new Date('2026-09-21T11:20:00.000Z'))?.id).toBe('a');
  });

  it('a 21 minutos ya no matchea', () => {
    expect(
      findMatchingOccurrence(candidates, new Date('2026-09-21T11:21:00.000Z')),
    ).toBeUndefined();
    expect(MATCH_WINDOW_MS).toBe(20 * 60_000);
  });

  it('el slot mas cercano respeta la zona del pastillero y cruza la medianoche', () => {
    // 08:00 en Buenos Aires (UTC-3) = 11:00Z. Un evento a las 11:05Z cae en el slot de hoy.
    const today = nearestSlot(
      '08:00',
      'America/Argentina/Buenos_Aires',
      new Date('2026-09-21T11:05:00.000Z'),
    );
    expect(today.scheduledFor.toISOString()).toBe('2026-09-21T11:00:00.000Z');
    expect(today.distanceMs).toBe(5 * 60_000);

    // Alarma de 00:00 local (03:00Z) y un evento a las 23:58 local del dia anterior: el slot es el de mañana.
    const midnight = nearestSlot(
      '00:00',
      'America/Argentina/Buenos_Aires',
      new Date('2026-09-22T02:58:00.000Z'),
    );
    expect(midnight.scheduledFor.toISOString()).toBe('2026-09-22T03:00:00.000Z');
    expect(midnight.distanceMs).toBe(2 * 60_000);
  });

  it('un evento lejos de todo slot igual devuelve el mas cercano, con la distancia para avisar', () => {
    const slot = nearestSlot(
      '08:00',
      'America/Argentina/Buenos_Aires',
      new Date('2026-09-21T17:00:00.000Z'),
    );
    expect(slot.scheduledFor.toISOString()).toBe('2026-09-21T11:00:00.000Z');
    expect(slot.distanceMs).toBeGreaterThan(MATCH_WINDOW_MS);
  });
});

describe('planner (25 h, spec §10)', () => {
  const tz = 'America/Argentina/Buenos_Aires';
  const alarm = (id: string, localTime: string, daysOfWeek = 127) => ({
    id,
    localTime,
    daysOfWeek,
    frequency: 'weekly' as const,
    active: true,
  });

  it('planifica las tomas de las proximas 25 h en la zona del pastillero, ordenadas', () => {
    // Lunes 2026-09-21 09:00 local (12:00Z).
    const from = new Date('2026-09-21T12:00:00.000Z');
    const planned = planOccurrences([alarm('a', '08:00'), alarm('b', '20:00')], from, tz);

    expect(planned.map((p) => `${p.alarmId}@${p.scheduledFor.toISOString()}`)).toEqual([
      'b@2026-09-21T23:00:00.000Z', // hoy 20:00
      'a@2026-09-22T11:00:00.000Z', // mañana 08:00
    ]);
    expect(PLANNING_HORIZON_MS).toBe(25 * 3_600_000);
  });

  it('incluye el borde: una toma exactamente en `from` entra, una en `from + 25 h` no', () => {
    const from = new Date('2026-09-21T11:00:00.000Z'); // 08:00 local
    const planned = planOccurrences([alarm('a', '08:00'), alarm('b', '09:00')], from, tz);
    expect(planned.map((p) => p.scheduledFor.toISOString())).toEqual([
      '2026-09-21T11:00:00.000Z',
      '2026-09-21T12:00:00.000Z',
      '2026-09-22T11:00:00.000Z',
    ]);
  });

  it('respeta el bitmask: domingo es el bit 6', () => {
    // Sabado 2026-09-26 12:00Z. Solo domingo (bit 6 = 64).
    const planned = planOccurrences(
      [alarm('a', '08:00', 0b1000000)],
      new Date('2026-09-26T12:00:00.000Z'),
      tz,
    );
    expect(planned.map((p) => p.scheduledFor.toISOString())).toEqual(['2026-09-27T11:00:00.000Z']);

    // Solo lunes (bit 0): desde el sabado no cae nada en 25 h.
    expect(
      planOccurrences([alarm('a', '08:00', 0b0000001)], new Date('2026-09-26T12:00:00.000Z'), tz),
    ).toEqual([]);
  });

  it('ignora inactivas y dia por medio (ADR 0001)', () => {
    const from = new Date('2026-09-21T12:00:00.000Z');
    expect(planOccurrences([{ ...alarm('a', '20:00'), active: false }], from, tz)).toEqual([]);
    expect(
      planOccurrences([{ ...alarm('a', '20:00'), frequency: 'every_other_day' }], from, tz),
    ).toEqual([]);
  });

  it('es determinista: planificar dos veces da lo mismo (la base deduplica por clave)', () => {
    const from = new Date('2026-09-21T12:00:00.000Z');
    const alarms = [alarm('a', '08:00'), alarm('b', '20:00')];
    expect(planOccurrences(alarms, from, tz)).toEqual(planOccurrences(alarms, from, tz));
  });
});
