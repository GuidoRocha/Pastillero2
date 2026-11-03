import { describe, expect, it } from 'vitest';
import {
  DEVICE_CODE_ALPHABET,
  generateDeviceCode,
  isDeviceCode,
  normalizeDeviceCode,
} from '../../src/shared/ids.js';
import { maskExternalId, maskSecret } from '../../src/shared/mask.js';
import {
  dateToLocalTime,
  FixedClock,
  isLocalTime,
  localTimeToDate,
  minutesToMs,
} from '../../src/shared/time.js';

describe('maskExternalId', () => {
  it('deja ver solo los ultimos cuatro caracteres', () => {
    expect(maskExternalId('+5491122334455')).toBe('***4455');
    expect(maskExternalId('987654321')).toBe('***4321');
  });

  it('no filtra nada cuando el valor es corto o no esta', () => {
    expect(maskExternalId('123')).toBe('***');
    expect(maskExternalId('')).toBe('(vacio)');
    expect(maskExternalId(null)).toBe('(sin dato)');
    expect(maskExternalId(undefined)).toBe('(sin dato)');
  });

  it('nunca devuelve el valor completo', () => {
    const phone = '+5491133445566';
    expect(maskExternalId(phone)).not.toContain(phone.slice(0, -4));
  });
});

describe('maskSecret', () => {
  it('confirma que existe sin revelar el contenido', () => {
    const secret = 'a'.repeat(40);
    expect(maskSecret(secret)).toBe('(definido, 40 caracteres)');
    expect(maskSecret(secret)).not.toContain('aaaa');
    expect(maskSecret('')).toBe('(sin definir)');
  });
});

describe('codigo de pastillero', () => {
  it('genera PB- mas seis caracteres del alfabeto sin ambiguedades', () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateDeviceCode();
      expect(code).toMatch(/^PB-.{6}$/);
      expect(isDeviceCode(code)).toBe(true);
    }
  });

  it('nunca usa O, 0, I ni 1 (spec §7)', () => {
    expect(DEVICE_CODE_ALPHABET).not.toMatch(/[O0I1]/);
    expect(isDeviceCode('PB-ABC0DE')).toBe(false);
    expect(isDeviceCode('PB-ABCIDE')).toBe(false);
  });

  it('rechaza codigos mal formados', () => {
    expect(isDeviceCode('PB-ABC')).toBe(false);
    expect(isDeviceCode('ABCDEF')).toBe(false);
    expect(isDeviceCode('pb-abcdef')).toBe(false);
  });

  it('normaliza lo que dicta una persona', () => {
    expect(normalizeDeviceCode(' pb-a2 c3d4 ')).toBe('PB-A2C3D4');
    expect(normalizeDeviceCode('A2C3D4')).toBe('PB-A2C3D4');
  });

  it('usa la fuente de aleatoriedad que se le inyecta', () => {
    expect(generateDeviceCode(() => 0)).toBe(`PB-${DEVICE_CODE_ALPHABET[0]!.repeat(6)}`);
  });
});

describe('hora local de una alarma', () => {
  it('valida el formato HH:MM de 24 horas', () => {
    expect(isLocalTime('08:00')).toBe(true);
    expect(isLocalTime('23:59')).toBe(true);
    expect(isLocalTime('24:00')).toBe(false);
    expect(isLocalTime('8:00')).toBe(false);
    expect(isLocalTime('08:60')).toBe(false);
  });

  it('va y vuelve entre HH:MM y el Date que guarda Postgres', () => {
    for (const value of ['00:00', '08:00', '15:30', '20:00', '23:59']) {
      expect(dateToLocalTime(localTimeToDate(value))).toBe(value);
    }
  });

  it('ancla el TIME al 1970-01-01 en UTC, sin arrastrar la zona del proceso', () => {
    expect(localTimeToDate('08:00').toISOString()).toBe('1970-01-01T08:00:00.000Z');
  });

  it('falla fuerte con una hora invalida', () => {
    expect(() => localTimeToDate('25:00')).toThrow(RangeError);
  });
});

describe('FixedClock', () => {
  it('no se mueve solo', () => {
    const clock = new FixedClock('2026-09-21T12:00:00.000Z');

    expect(clock.now().toISOString()).toBe('2026-09-21T12:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-09-21T12:00:00.000Z');
  });

  it('avanza solo cuando se lo pide', () => {
    const clock = new FixedClock('2026-09-21T12:00:00.000Z');

    clock.advanceBy(minutesToMs(5));

    expect(clock.now().toISOString()).toBe('2026-09-21T12:05:00.000Z');
  });

  it('devuelve copias: mutar el Date de afuera no mueve el reloj', () => {
    const clock = new FixedClock('2026-09-21T12:00:00.000Z');

    clock.now().setUTCFullYear(1999);

    expect(clock.now().toISOString()).toBe('2026-09-21T12:00:00.000Z');
  });
});
