import { localTimeToMinutes, type LocalTime } from '../../shared/time.js';
import { texts } from '../../texts/es-AR.js';
import { diasToMask, type Campo, type LlmOutput } from '../ai/contract.js';
import { ALL_DAYS_MASK, daysFromMask, maskFromDays } from '../alarms/days.js';
import { expandEveryHours, isSupportedInterval } from '../alarms/expansion.js';
import { normalizePillLabel } from '../alarms/label.js';
import { periodForTime } from '../alarms/period.js';
import type { Alarm } from '../alarms/types.js';
import { BUTTON, type Draft, type NewAlarmSpec, type Reply } from './types.js';

/**
 * Slot filling (spec §9), puro: una pregunta por turno en el orden
 * hora -> dias/frecuencia -> pastilla. "Cada X horas" pide la hora de la primera
 * toma y arma la lista completa. Las correcciones sobrescriben el ultimo campo.
 */

export const WEEKDAYS_MASK = maskFromDays(['mon', 'tue', 'wed', 'thu', 'fri']);

/** Mezcla lo que devolvio el modelo en el borrador. Solo pisa lo que vino con valor. */
export function applyInterpretation(draft: Draft, output: LlmOutput): Draft {
  const c = output.campos;
  let next: Draft = { ...draft };

  if (c.intervalo_horas !== null) next = { ...next, intervalHours: c.intervalo_horas };
  if (c.hora_primera_toma !== null)
    next = { ...next, firstDoseTime: c.hora_primera_toma, timeAmbiguous: false };

  if (c.hora !== null) {
    // Con intervalo, una hora suelta es la primera toma.
    if (next.intervalHours !== undefined && next.firstDoseTime === undefined) {
      next = { ...next, firstDoseTime: c.hora, timeAmbiguous: c.hora_ambigua };
    } else {
      next = { ...next, time: c.hora, timeAmbiguous: c.hora_ambigua };
    }
  }

  if (c.frecuencia !== null) next = { ...next, frequency: c.frecuencia };
  if (c.dias !== null && c.dias.length > 0) next = { ...next, days: diasToMask(c.dias) };
  else if (c.frecuencia === 'diario') next = { ...next, days: ALL_DAYS_MASK };
  if (next.intervalHours !== undefined && next.days === undefined)
    next = { ...next, days: ALL_DAYS_MASK, frequency: 'diario' };

  if (c.nombre_o_color !== null) next = { ...next, pill: normalizePillLabel(c.nombre_o_color) };
  if (c.cantidad !== null) next = { ...next, quantity: c.cantidad };

  return next;
}

/** Resuelve la ambiguedad 8 vs 20 con el boton que toco la persona. */
export function resolveAmbiguousTime(draft: Draft, choice: 'am' | 'pm'): Draft {
  const source = draft.intervalHours !== undefined ? draft.firstDoseTime : draft.time;
  if (source === undefined) return draft;
  const [h, m] = source.split(':').map(Number) as [number, number];
  const hour = choice === 'pm' && h < 12 ? h + 12 : choice === 'am' && h >= 12 ? h - 12 : h;
  const time = `${String(hour).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return draft.intervalHours !== undefined
    ? { ...draft, firstDoseTime: time, timeAmbiguous: false }
    : { ...draft, time, timeAmbiguous: false };
}

export function setDays(draft: Draft, days: number): Draft {
  return { ...draft, days, frequency: days === ALL_DAYS_MASK ? 'diario' : 'personalizado' };
}

/** Que le falta al borrador, en el orden en que se pregunta. */
export function missingFields(draft: Draft): Campo[] {
  const missing: Campo[] = [];
  if (draft.intervalHours !== undefined) {
    if (draft.firstDoseTime === undefined || draft.timeAmbiguous === true)
      missing.push('hora_primera_toma');
  } else if (draft.time === undefined || draft.timeAmbiguous === true) {
    missing.push('hora');
  }
  if (draft.days === undefined || draft.days === 0) missing.push('dias');
  if (draft.pill === undefined) missing.push('nombre_o_color');
  return missing;
}

export function isComplete(draft: Draft): boolean {
  return missingFields(draft).length === 0;
}

/** Con intervalo no soportado ({6,8,12,24}) se piden horas explicitas: se descarta el intervalo. */
export function dropUnsupportedInterval(draft: Draft): {
  draft: Draft;
  unsupported: number | null;
} {
  if (draft.intervalHours !== undefined && !isSupportedInterval(draft.intervalHours)) {
    const { intervalHours: _dropped, firstDoseTime: _first, time: _time, ...rest } = draft;
    return { draft: rest, unsupported: draft.intervalHours };
  }
  return { draft, unsupported: null };
}

function hourOf(time: string): number {
  return Math.floor(localTimeToMinutes(time) / 60);
}

/** La proxima pregunta, una sola, con botones cuando la respuesta es cerrada. */
export function nextQuestion(draft: Draft): { reply: Reply; field: Campo } | null {
  const missing = missingFields(draft);
  const field = missing[0];
  if (field === undefined) return null;

  const ambiguousSource = draft.intervalHours !== undefined ? draft.firstDoseTime : draft.time;
  if (
    (field === 'hora' || field === 'hora_primera_toma') &&
    draft.timeAmbiguous === true &&
    ambiguousSource !== undefined
  ) {
    const hour = hourOf(ambiguousSource) % 12;
    return {
      field,
      reply: {
        kind: 'buttons',
        text: texts.bot.askTimeAmbiguous({ hour }),
        buttons: [
          { id: BUTTON.morning, title: texts.bot.morning({ hour }) },
          { id: BUTTON.night, title: texts.bot.night({ hour }) },
        ],
      },
    };
  }

  switch (field) {
    case 'hora_primera_toma':
      return {
        field,
        reply: { kind: 'text', text: texts.bot.askFirstDose({ hours: draft.intervalHours ?? 0 }) },
      };
    case 'hora':
      return { field, reply: { kind: 'text', text: texts.bot.askTime } };
    case 'dias':
      return {
        field,
        reply: {
          kind: 'buttons',
          text: texts.bot.askDays,
          buttons: [
            { id: BUTTON.daysAll, title: texts.bot.daysAll },
            { id: BUTTON.daysWeekdays, title: texts.bot.daysWeekdays },
            { id: BUTTON.daysOther, title: texts.bot.daysOther },
          ],
        },
      };
    default:
      return { field, reply: { kind: 'text', text: texts.bot.askPill } };
  }
}

/** Las alarmas concretas que representa un borrador completo (1 o 24/X). */
export function expandDraft(draft: Draft, periodCutoffHour: number): NewAlarmSpec[] {
  const pill = draft.pill ?? '';
  const days = draft.days ?? ALL_DAYS_MASK;
  const quantity = draft.quantity ?? null;
  const times: LocalTime[] =
    draft.intervalHours !== undefined && draft.firstDoseTime !== undefined
      ? expandEveryHours(draft.firstDoseTime, draft.intervalHours)
      : draft.time !== undefined
        ? [draft.time]
        : [];
  return times.map((time) => ({
    time,
    days,
    period: periodForTime(time, periodCutoffHour),
    pill,
    quantity,
  }));
}

/** Dias en palabras: "todos los días", "de lunes a viernes", "lunes y jueves". */
export function describeDays(mask: number): string {
  if (mask === ALL_DAYS_MASK) return texts.bot.everyDay;
  if (mask === WEEKDAYS_MASK) return texts.bot.weekdays;
  const names = daysFromMask(mask).map((day) => texts.bot.dayNames[day]);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')}${texts.bot.andSeparator}${names[names.length - 1] ?? ''}`;
}

export function describeAlarm(
  alarm: Pick<Alarm, 'localTime' | 'pillLabel' | 'daysOfWeek'>,
): string {
  return texts.bot.alarmRow({
    time: alarm.localTime,
    pill: alarm.pillLabel,
    days: describeDays(alarm.daysOfWeek),
  });
}

/** Resumen en lenguaje llano para la confirmacion. */
export function describeSpecs(specs: readonly NewAlarmSpec[]): string {
  const first = specs[0];
  if (first === undefined) return '';
  if (specs.length === 1)
    return texts.bot.alarmRow({
      time: first.time,
      pill: first.pill,
      days: describeDays(first.days),
    });
  return `${first.pill}, ${describeDays(first.days)}, a las ${specs.map((s) => s.time).join(texts.bot.andSeparator)}`;
}
