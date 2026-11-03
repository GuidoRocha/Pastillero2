import { describe, expect, it } from 'vitest';
import { toCompactSet } from '../../src/modules/alarms/compact.js';
import {
  ALL_DAYS_MASK,
  dayBit,
  dayBitFromIsoNumber,
  daysFromMask,
  daysOverlap,
  isValidDaysMask,
  maskFromDays,
  weekdayFromIsoNumber,
} from '../../src/modules/alarms/days.js';
import { expandEveryHours, UnsupportedIntervalError } from '../../src/modules/alarms/expansion.js';
import {
  deriveFirmwareLabels,
  labelIncludesPill,
  normalizePillLabel,
  pillLabelKey,
  samePill,
  toFirmwareLabel,
} from '../../src/modules/alarms/label.js';
import { reconcileLocalChange } from '../../src/modules/alarms/local-change.js';
import { allocateLocalIds, LocalIdExhaustedError } from '../../src/modules/alarms/local-id.js';
import { periodForTime, periodFromCode, periodToCode } from '../../src/modules/alarms/period.js';
import type { Alarm, CompactAlarm } from '../../src/modules/alarms/types.js';
import {
  AlarmOverlapError,
  AlarmValidationError,
  assertNoOverlap,
  findOverlappingAlarm,
  validateAlarmInput,
} from '../../src/modules/alarms/validation.js';

/** Alarma de servidor con defaults razonables; cada test cambia lo que le importa. */
function alarm(partial: Partial<Alarm> & { localId: number }): Alarm {
  return {
    provisionalId: null,
    groupId: null,
    localTime: '08:00',
    daysOfWeek: ALL_DAYS_MASK,
    frequency: 'weekly',
    anchorDate: null,
    period: 'day',
    pillLabel: 'rosa',
    quantity: null,
    active: true,
    ...partial,
  };
}

function compact(partial: Partial<CompactAlarm> & { i: number }): CompactAlarm {
  return { t: '08:00', d: ALL_DAYS_MASK, p: 0, n: 'rosa', a: 1, ...partial };
}

describe('bitmask de dias (bit 0 = lunes)', () => {
  it('lunes es el bit 0 y domingo el bit 6', () => {
    expect(dayBit('mon')).toBe(0b0000001);
    expect(dayBit('sun')).toBe(0b1000000);
    expect(ALL_DAYS_MASK).toBe(127);
  });

  it('va y vuelve entre lista de dias y bitmask', () => {
    expect(maskFromDays(['mon', 'wed', 'fri'])).toBe(0b0010101);
    expect(daysFromMask(0b0010101)).toEqual(['mon', 'wed', 'fri']);
    expect(daysFromMask(127)).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
    expect(daysFromMask(0)).toEqual([]);
  });

  it('valida el rango 0..127', () => {
    expect(isValidDaysMask(0)).toBe(true);
    expect(isValidDaysMask(127)).toBe(true);
    expect(isValidDaysMask(128)).toBe(false);
    expect(isValidDaysMask(-1)).toBe(false);
    expect(isValidDaysMask(1.5)).toBe(false);
  });

  it('detecta solapamiento por bits compartidos', () => {
    expect(daysOverlap(0b0000001, 0b0000011)).toBe(true);
    expect(daysOverlap(0b0000001, 0b0000010)).toBe(false);
    expect(daysOverlap(0, 127)).toBe(false);
  });

  it('mapea el dia ISO de luxon (1 = lunes, 7 = domingo)', () => {
    expect(weekdayFromIsoNumber(1)).toBe('mon');
    expect(weekdayFromIsoNumber(7)).toBe('sun');
    expect(dayBitFromIsoNumber(7)).toBe(0b1000000);
    expect(() => weekdayFromIsoNumber(0)).toThrow(RangeError);
    expect(() => weekdayFromIsoNumber(8)).toThrow(RangeError);
  });
});

describe('periodo dia/noche', () => {
  it('antes del corte es dia, desde el corte es noche (default 15)', () => {
    expect(periodForTime('00:00', 15)).toBe('day');
    expect(periodForTime('14:59', 15)).toBe('day');
    expect(periodForTime('15:00', 15)).toBe('night');
    expect(periodForTime('23:59', 15)).toBe('night');
  });

  it('respeta un corte distinto', () => {
    expect(periodForTime('13:00', 13)).toBe('night');
    expect(periodForTime('12:59', 13)).toBe('day');
  });

  it('rechaza un corte fuera de 0..23', () => {
    expect(() => periodForTime('08:00', 24)).toThrow(RangeError);
  });

  it('codifica 0 dia / 1 noche para el pastillero', () => {
    expect(periodToCode('day')).toBe(0);
    expect(periodToCode('night')).toBe(1);
    expect(periodFromCode(0)).toBe('day');
    expect(periodFromCode(1)).toBe('night');
  });
});

describe('expansion "cada X horas"', () => {
  it('12 h desde 08:00 da 08:00 y 20:00 (el ejemplo de la spec)', () => {
    expect(expandEveryHours('08:00', 12)).toEqual(['08:00', '20:00']);
  });

  it('cruza la medianoche: 23:30 cada 12 h da 11:30 y 23:30', () => {
    expect(expandEveryHours('23:30', 12)).toEqual(['11:30', '23:30']);
  });

  it('genera 24/X tomas para 6, 8 y 24', () => {
    expect(expandEveryHours('06:00', 6)).toEqual(['00:00', '06:00', '12:00', '18:00']);
    expect(expandEveryHours('07:00', 8)).toEqual(['07:00', '15:00', '23:00']);
    expect(expandEveryHours('21:00', 24)).toEqual(['21:00']);
  });

  it('rechaza cualquier intervalo fuera de {6, 8, 12, 24}', () => {
    for (const hours of [1, 4, 5, 7, 9, 10, 16, 48, 0, -6]) {
      expect(() => expandEveryHours('08:00', hours)).toThrow(UnsupportedIntervalError);
    }
  });
});

describe('etiqueta corta para el firmware (<= 24 ASCII)', () => {
  it('saca acentos y enies, y deja ASCII imprimible', () => {
    expect(toFirmwareLabel('Ibuprofeno con cafeína')).toBe('Ibuprofeno con cafeina');
    expect(toFirmwareLabel('la pastilla del corazón ñ')).toBe('la pastilla del corazon');
    expect(toFirmwareLabel('  rosa   chiquita ')).toBe('rosa chiquita');
  });

  it('recorta a 24 sin dejar espacio colgando', () => {
    const long = 'Ibuprofeno 400 (la blanca chiquita de la tarde)';
    const short = toFirmwareLabel(long);
    expect(short.length).toBeLessThanOrEqual(24);
    expect(short).toBe('Ibuprofeno 400 (la blanc');
    expect(short.endsWith(' ')).toBe(false);
  });

  it('descarta lo que no es ASCII y cae a un texto fijo si no queda nada', () => {
    expect(toFirmwareLabel('💊💊')).toBe('Pastilla');
    expect(toFirmwareLabel('💊 rosa')).toBe('rosa');
  });

  it('desempata etiquetas que quedan iguales, de forma estable por local_id', () => {
    const labels = deriveFirmwareLabels([
      { localId: 3, pillLabel: 'Ibuprofeno 400 (la blanca chiquita)' },
      { localId: 1, pillLabel: 'Ibuprofeno 400 (la blanca grande)' },
      { localId: 2, pillLabel: 'rosa' },
    ]);

    expect(labels.get(1)).toBe('Ibuprofeno 400 (la blanc');
    expect(labels.get(3)).toBe('Ibuprofeno 400 (la bla 2');
    expect(labels.get(2)).toBe('rosa');
    for (const label of labels.values()) expect(label.length).toBeLessThanOrEqual(24);
  });
});

describe('etiquetas de pastilla (ADR 0025)', () => {
  it('se guardan y se muestran en minuscula, sin espacios de mas, con sus acentos', () => {
    expect(normalizePillLabel('  La   Amarilla ')).toBe('la amarilla');
    expect(normalizePillLabel('La del Corazón')).toBe('la del corazón');
    expect(normalizePillLabel('ENALAPRIL 10')).toBe('enalapril 10');
  });

  it('se comparan sin mayusculas, sin acentos y sin articulo inicial', () => {
    expect(pillLabelKey('La Amarilla')).toBe('amarilla');
    expect(samePill('La Amarilla', 'amarilla')).toBe(true);
    expect(samePill('Corazón', 'corazon')).toBe(true);
    expect(samePill('las del estómago', 'del estomago')).toBe(true);
    expect(samePill('rosa', 'blanca')).toBe(false);
    // El articulo solo cuenta al principio.
    expect(samePill('la de la presion', 'de presion')).toBe(false);
  });

  it('reconoce una pastilla dentro de una etiqueta que junta varias', () => {
    expect(labelIncludesPill('rosa y blanca', 'La Blanca')).toBe(true);
    expect(labelIncludesPill('rosa, blanca y azul', 'azul')).toBe(true);
    expect(labelIncludesPill('rosa', 'rosado')).toBe(false);
  });
});

describe('asignacion de local_id', () => {
  it('reserva ids consecutivos y mueve el contador', () => {
    expect(allocateLocalIds(1, 3)).toEqual({ ids: [1, 2, 3], nextLocalId: 4 });
    expect(allocateLocalIds(10, 0)).toEqual({ ids: [], nextLocalId: 10 });
  });

  it('nunca supera el SMALLINT', () => {
    expect(allocateLocalIds(32_767, 1)).toEqual({ ids: [32_767], nextLocalId: 32_768 });
    expect(() => allocateLocalIds(32_767, 2)).toThrow(LocalIdExhaustedError);
    expect(() => allocateLocalIds(32_768, 1)).toThrow(LocalIdExhaustedError);
  });

  it('rechaza contadores y cantidades invalidas', () => {
    expect(() => allocateLocalIds(0, 1)).toThrow(RangeError);
    expect(() => allocateLocalIds(1, -1)).toThrow(RangeError);
  });
});

describe('validacion de una alarma (spec §5)', () => {
  const valid = { localTime: '08:00', daysOfWeek: 127, period: 'day' as const, pillLabel: 'rosa' };

  it('guarda la etiqueta en minuscula', () => {
    expect(validateAlarmInput({ ...valid, pillLabel: 'La  Rosa' }).pillLabel).toBe('la rosa');
  });

  it('acepta una alarma completa y normaliza la etiqueta', () => {
    const result = validateAlarmInput({ ...valid, pillLabel: '  rosa ' });
    expect(result).toMatchObject({
      localTime: '08:00',
      daysOfWeek: 127,
      pillLabel: 'rosa',
      frequency: 'weekly',
    });
  });

  it.each([
    ['hora invalida', { localTime: '25:00' }, 'invalid_time'],
    ['hora sin cero', { localTime: '8:00' }, 'invalid_time'],
    ['bitmask 0', { daysOfWeek: 0 }, 'no_days'],
    ['bitmask fuera de rango', { daysOfWeek: 128 }, 'invalid_days'],
    ['etiqueta vacia', { pillLabel: '   ' }, 'empty_label'],
    ['etiqueta de 61', { pillLabel: 'x'.repeat(61) }, 'label_too_long'],
    ['cantidad cero', { quantity: 0 }, 'invalid_quantity'],
    ['cantidad fraccion', { quantity: 1.5 }, 'invalid_quantity'],
    ['dia por medio sin ancla', { frequency: 'every_other_day' as const }, 'missing_anchor'],
    ['semanal con ancla', { anchorDate: new Date('2026-09-21T00:00:00Z') }, 'unexpected_anchor'],
  ])('rechaza %s', (_name, override, code) => {
    let caught: unknown;
    try {
      validateAlarmInput({ ...valid, ...override });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AlarmValidationError);
    expect((caught as AlarmValidationError).code).toBe(code);
  });

  it('acepta 60 caracteres justos y cantidad positiva', () => {
    expect(validateAlarmInput({ ...valid, pillLabel: 'x'.repeat(60), quantity: 2 }).quantity).toBe(
      2,
    );
  });
});

describe('solapamiento (ADR 0004: la unidad es la toma)', () => {
  const existing = [
    alarm({ localId: 1, localTime: '08:00', daysOfWeek: 0b0000001 }), // lunes
    alarm({ localId: 2, localTime: '20:00', daysOfWeek: 127 }),
    alarm({ localId: 3, localTime: '08:00', daysOfWeek: 0b1000000, active: false }), // domingo, inactiva
  ];

  it('misma hora con un dia en comun choca', () => {
    expect(
      findOverlappingAlarm(existing, { localTime: '08:00', daysOfWeek: 0b0000011 })?.localId,
    ).toBe(1);
  });

  it('misma hora, dias disjuntos, no choca', () => {
    expect(
      findOverlappingAlarm(existing, { localTime: '08:00', daysOfWeek: 0b0000010 }),
    ).toBeUndefined();
  });

  it('domingo a las 08:00 esta libre porque la existente esta inactiva', () => {
    expect(
      findOverlappingAlarm(existing, { localTime: '08:00', daysOfWeek: 0b1000000 }),
    ).toBeUndefined();
  });

  it('otra hora nunca choca aunque los dias coincidan', () => {
    expect(findOverlappingAlarm(existing, { localTime: '08:01', daysOfWeek: 127 })).toBeUndefined();
  });

  it('al modificar, la alarma no choca consigo misma', () => {
    expect(
      findOverlappingAlarm(existing, { localTime: '20:00', daysOfWeek: 127, excludeLocalId: 2 }),
    ).toBeUndefined();
  });

  it('assertNoOverlap tira un error con contexto util para el bot', () => {
    expect(() => assertNoOverlap(existing, { localTime: '20:00', daysOfWeek: 0b0000100 })).toThrow(
      AlarmOverlapError,
    );
    try {
      assertNoOverlap(existing, { localTime: '20:00', daysOfWeek: 0b0000100 });
    } catch (error) {
      expect((error as AlarmOverlapError).context).toMatchObject({ conflictingLocalId: 2 });
    }
  });
});

describe('reconciliacion de local_change (LWW, ADR 0016)', () => {
  const server = [
    alarm({ localId: 1, localTime: '08:00', pillLabel: 'Ibuprofeno 400 (la blanca chiquita)' }),
    alarm({ localId: 2, localTime: '20:00', period: 'night', pillLabel: 'rosa' }),
    alarm({ localId: 3, localTime: '12:00', active: false }),
  ];

  it('un id conocido se actualiza con lo que manda el pastillero', () => {
    const plan = reconcileLocalChange(
      server,
      [
        compact({ i: 1, t: '08:30', n: 'Ibuprofeno 400 (la blanc' }),
        compact({ i: 2, t: '20:00', p: 1 }),
      ],
      4,
    );

    expect(plan.update).toEqual([
      expect.objectContaining({ localId: 1, localTime: '08:30', active: true }),
      expect.objectContaining({ localId: 2, localTime: '20:00', period: 'night', active: true }),
    ]);
    expect(plan.create).toEqual([]);
    expect(plan.deactivate).toEqual([]);
    expect(plan.nextLocalId).toBe(4);
  });

  it('si la etiqueta corta no cambio, conserva la larga que escribio la persona', () => {
    const plan = reconcileLocalChange(
      server,
      [compact({ i: 1, n: 'Ibuprofeno 400 (la blanc' }), compact({ i: 2, t: '20:00' })],
      4,
    );
    expect(plan.update[0]?.pillLabel).toBe('Ibuprofeno 400 (la blanca chiquita)');
  });

  it('si la etiqueta cambio en el pastillero, gana la del pastillero', () => {
    const plan = reconcileLocalChange(
      server,
      [compact({ i: 1, n: 'blanca' }), compact({ i: 2, t: '20:00' })],
      4,
    );
    expect(plan.update[0]?.pillLabel).toBe('blanca');
  });

  it('con el id real en el set, el provisorio reusado es una alarma nueva (ADR 0027)', () => {
    const adopted = [alarm({ localId: 1, provisionalId: 30_000, localTime: '08:00' })];
    const plan = reconcileLocalChange(
      adopted,
      [compact({ i: 1, t: '08:30' }), compact({ i: 30_000, t: '21:00', p: 1, n: 'azul' })],
      2,
    );
    expect(plan.update).toEqual([expect.objectContaining({ localId: 1, localTime: '08:30' })]);
    expect(plan.create).toEqual([
      expect.objectContaining({ localId: 2, provisionalId: 30_000, localTime: '21:00' }),
    ]);
    expect(plan.clearProvisional).toEqual([1]);

    // Sin el id real en el set, el provisorio sigue siendo el alias (todavia no sincronizo).
    const pending = reconcileLocalChange(adopted, [compact({ i: 30_000, t: '09:00' })], 2);
    expect(pending.update).toEqual([expect.objectContaining({ localId: 1, localTime: '09:00' })]);
    expect(pending.create).toEqual([]);
    expect(pending.clearProvisional).toEqual([]);
  });

  it('mayusculas, acentos o articulo distintos no son un cambio de etiqueta', () => {
    const labeled = [alarm({ localId: 1, pillLabel: 'la blanca' })];
    expect(
      reconcileLocalChange(labeled, [compact({ i: 1, n: 'La Blanca' })], 2).update[0]?.pillLabel,
    ).toBe('la blanca');
    expect(
      reconcileLocalChange(labeled, [compact({ i: 1, n: 'Azul' })], 2).update[0]?.pillLabel,
    ).toBe('azul');
    expect(
      reconcileLocalChange(
        labeled,
        [compact({ i: 1 }), compact({ i: 30_001, t: '09:00', n: 'Prueba' })],
        2,
      ).create[0]?.pillLabel,
    ).toBe('prueba');
  });

  it('un id desconocido y activo se crea con un id fresco del contador', () => {
    const plan = reconcileLocalChange(
      server,
      [
        compact({ i: 1 }),
        compact({ i: 2, t: '20:00' }),
        compact({ i: 30_001, t: '12:00', n: 'local' }),
      ],
      4,
    );

    expect(plan.create).toEqual([
      expect.objectContaining({
        localId: 4,
        provisionalId: 30_001,
        localTime: '12:00',
        pillLabel: 'local',
      }),
    ]);
    expect(plan.nextLocalId).toBe(5);
  });

  it('un id desconocido e inactivo se ignora', () => {
    const plan = reconcileLocalChange(
      server,
      [compact({ i: 1 }), compact({ i: 2, t: '20:00' }), compact({ i: 99, a: 0 })],
      4,
    );
    expect(plan.create).toEqual([]);
    expect(plan.nextLocalId).toBe(4);
  });

  it('lo que el pastillero ya no manda se desactiva; lo ya inactivo no se toca', () => {
    const plan = reconcileLocalChange(server, [compact({ i: 1 })], 4);
    expect(plan.deactivate).toEqual([2]);
  });

  it('un set vacio desactiva todo lo activo', () => {
    expect(reconcileLocalChange(server, [], 4).deactivate).toEqual([1, 2]);
  });

  it('a=0 sobre un id conocido lo desactiva via update', () => {
    const plan = reconcileLocalChange(
      server,
      [compact({ i: 1, a: 0 }), compact({ i: 2, t: '20:00' })],
      4,
    );
    expect(plan.update[0]).toMatchObject({ localId: 1, active: false });
  });

  it.each([
    ['ids repetidos', [compact({ i: 1 }), compact({ i: 1, t: '09:00' })], 'duplicate_local_id'],
    ['hora invalida', [compact({ i: 1, t: '24:00' })], 'invalid_time'],
    ['bitmask fuera de rango', [compact({ i: 1, d: 200 })], 'invalid_days'],
    ['activa sin dias', [compact({ i: 1, d: 0 })], 'no_days'],
    ['etiqueta vacia', [compact({ i: 1, n: ' ' })], 'invalid_label'],
    [
      'dos activas solapadas a la misma hora (domingo en comun)',
      [compact({ i: 1, d: 0b1000000 }), compact({ i: 2, d: 0b1000001 })],
      'alarm_overlap',
    ],
  ])('rechaza un set con %s sin planear nada', (_name, deviceSet, code) => {
    let caught: unknown;
    try {
      reconcileLocalChange(server, deviceSet, 4);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AlarmValidationError);
    expect((caught as AlarmValidationError).code).toBe(code);
  });

  it('dos activas a la misma hora en dias disjuntos son validas', () => {
    const plan = reconcileLocalChange(
      server,
      [compact({ i: 1, d: 0b0000001 }), compact({ i: 2, d: 0b0000010 })],
      4,
    );
    expect(plan.update).toHaveLength(2);
  });
});

describe('set compacto para el pastillero', () => {
  it('solo manda activas, ordenadas por local_id, con etiqueta corta y periodo codificado', () => {
    const set = toCompactSet([
      alarm({ localId: 2, localTime: '20:00', period: 'night', pillLabel: 'la del corazón' }),
      alarm({ localId: 1, localTime: '08:00', pillLabel: 'rosa' }),
      alarm({ localId: 3, active: false }),
    ]);

    expect(set).toEqual([
      { i: 1, t: '08:00', d: 127, p: 0, n: 'rosa', a: 1 },
      { i: 2, t: '20:00', d: 127, p: 1, n: 'la del corazon', a: 1 },
    ]);
  });

  it('un pastillero sin alarmas recibe un set vacio', () => {
    expect(toCompactSet([])).toEqual([]);
  });
});
