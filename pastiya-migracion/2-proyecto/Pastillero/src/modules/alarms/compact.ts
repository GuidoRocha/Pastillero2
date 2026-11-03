import { deriveFirmwareLabels } from './label.js';
import { periodToCode } from './period.js';
import type { Alarm, CompactAlarm } from './types.js';

/**
 * Set compacto que viaja al pastillero en el sync (spec §7, ADR 0016).
 *
 * Solo alarmas activas: una desactivada ya no existe para el firmware, y como
 * los ids no se reusan, mandarlas haria crecer el payload para siempre. `a` se
 * mantiene en el contrato (siempre 1 por ahora) para una futura "pausa".
 */
export function toCompactSet(alarms: readonly Alarm[]): CompactAlarm[] {
  const active = alarms.filter((alarm) => alarm.active);
  const labels = deriveFirmwareLabels(active);

  return active
    .slice()
    .sort((a, b) => a.localId - b.localId)
    .map((alarm) => ({
      i: alarm.localId,
      t: alarm.localTime,
      d: alarm.daysOfWeek,
      p: periodToCode(alarm.period),
      n: labels.get(alarm.localId) ?? '',
      a: 1,
    }));
}
