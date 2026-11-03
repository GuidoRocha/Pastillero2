import { localTimeToMinutes } from '../../shared/time.js';
import { normalizePhrase } from '../ai/llm/fake.js';
import type { Alarm } from '../alarms/types.js';

/**
 * Resolucion de referencias (spec §9): "sacá la de la tarde", "la blanca",
 * "la de las 8", "la de cada 12 horas". Puro: recibe las alarmas activas y
 * devuelve candidatas. Mas de una -> el bot ofrece elegir con una lista.
 *
 * Criterios, en orden: etiqueta (tokens en comun), hora explicita, franja del dia
 * (mañana / mediodia / tarde / noche), intervalo ("cada 12 horas" = grupo con
 * 24/12 tomas). Si nada matchea, devuelve vacio y el bot muestra todas.
 */

const STOPWORDS = new Set([
  'la',
  'el',
  'las',
  'los',
  'de',
  'del',
  'a',
  'que',
  'esa',
  'ese',
  'una',
  'un',
  'pastilla',
  'remedio',
  'alarma',
  'recordatorio',
  'y',
]);

function tokens(text: string): string[] {
  return normalizePhrase(text)
    .split(' ')
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

type Slot = 'morning' | 'noon' | 'afternoon' | 'night';

const SLOT_WORDS: ReadonlyArray<readonly [Slot, readonly string[]]> = [
  ['morning', ['manana', 'temprano', 'desayuno']],
  ['noon', ['mediodia', 'almuerzo']],
  ['afternoon', ['tarde', 'merienda']],
  ['night', ['noche', 'cena', 'dormir', 'acostarse']],
];

function slotOf(minutes: number): Slot {
  if (minutes < 12 * 60) return 'morning';
  if (minutes < 14 * 60) return 'noon';
  if (minutes < 19 * 60) return 'afternoon';
  return 'night';
}

/** "las 8", "8 de la noche", "20", "20:30" dentro de la referencia. */
function explicitMinutes(normalized: string): number | null {
  const match =
    /(?:^|\s)(?:las\s+)?(\d{1,2})(?::(\d{2}))?(?:\s*(?:de la|dela)?\s*(manana|tarde|noche))?(?:\s|$)/.exec(
      normalized,
    );
  if (match === null) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  if (hour > 23 || minute > 59) return null;
  const qualifier = match[3];
  if ((qualifier === 'tarde' || qualifier === 'noche') && hour < 12) hour += 12;
  if (qualifier === 'manana' && hour === 12) hour = 0;
  return hour * 60 + minute;
}

function intervalOf(normalized: string): number | null {
  const match = /cada\s+(\d{1,2})\s*(?:h|hs|hora|horas)/.exec(normalized);
  return match === null ? null : Number(match[1]);
}

export function resolveReference(alarms: readonly Alarm[], reference: string): Alarm[] {
  const active = alarms.filter((a) => a.active);
  const normalized = normalizePhrase(reference);
  const refTokens = tokens(reference);

  // 1. Etiqueta: cualquier token de la referencia dentro de la etiqueta (o al reves).
  const byLabel = active.filter((alarm) => {
    const labelTokens = tokens(alarm.pillLabel);
    return refTokens.some((t) => labelTokens.some((l) => l.includes(t) || t.includes(l)));
  });
  if (byLabel.length > 0) return byLabel;

  // 2. Intervalo: "cada 12 horas" -> grupos con 24/12 tomas.
  const interval = intervalOf(normalized);
  if (interval !== null && interval > 0) {
    const expected = 24 / interval;
    const groups = new Map<string, Alarm[]>();
    for (const alarm of active) {
      if (alarm.groupId === null) continue;
      groups.set(alarm.groupId, [...(groups.get(alarm.groupId) ?? []), alarm]);
    }
    const matching = [...groups.values()].filter((group) => group.length === expected).flat();
    if (matching.length > 0) return matching;
  }

  // 3. Hora explicita, con tolerancia de 30 min.
  const minutes = explicitMinutes(normalized);
  if (minutes !== null) {
    const byTime = active.filter(
      (alarm) => Math.abs(localTimeToMinutes(alarm.localTime) - minutes) <= 30,
    );
    if (byTime.length > 0) return byTime;
  }

  // 4. Franja del dia.
  const slot = SLOT_WORDS.find(([, words]) => words.some((w) => normalized.includes(w)))?.[0];
  if (slot !== undefined) {
    const bySlot = active.filter((alarm) => slotOf(localTimeToMinutes(alarm.localTime)) === slot);
    if (bySlot.length > 0) return bySlot;
  }

  return [];
}

/** Todas las alarmas del mismo grupo "cada X h" que la elegida (spec §5: se editan y borran juntas). */
export function withGroup(alarms: readonly Alarm[], chosen: Alarm): Alarm[] {
  if (chosen.groupId === null) return [chosen];
  return alarms.filter((a) => a.active && a.groupId === chosen.groupId);
}
