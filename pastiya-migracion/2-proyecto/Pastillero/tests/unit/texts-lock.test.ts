import { describe, expect, it } from 'vitest';
import { texts } from '../../src/texts/es-AR.js';

/**
 * Candado de los textos que explican cuando le llega un cambio al pastillero: no hay push,
 * el pastillero lo pide al apretar CONFIRMAR en reposo o solo, cada SYNC_INTERVAL_MIN
 * (60 por defecto). Si alguien los toca, este test lo frena.
 */
describe('textos de "le llega al pastillero"', () => {
  const botTexts: Record<string, string> = {
    saved: texts.bot.saved,
    savedMany: texts.bot.savedMany({ count: 2 }),
    updated: texts.bot.updated,
    deleted: texts.bot.deleted,
    merged: texts.bot.merged({ time: '08:00', pill: 'rosa y blanca' }),
    help: texts.bot.help,
  };

  it.each(Object.entries(botTexts))('%s nombra CONFIRMAR y "menos de una hora"', (_name, text) => {
    expect(text).toContain('CONFIRMAR');
    expect(text).toContain('menos de una hora');
    expect(text).not.toContain('unos minutos');
  });

  it('savedMany lleva la cantidad', () => {
    expect(texts.bot.savedMany({ count: 2 })).toContain('2 recordatorios');
  });

  it('los avisos del pastillero no llevan esa nota', () => {
    const vars = { pill: 'rosa', time: '08:00' };
    const notifications = [
      texts.notifications.ringing(vars),
      texts.notifications.confirmed(vars),
      texts.notifications.missed(vars),
      texts.notifications.late_confirmed(vars),
      texts.notifications.local_change({ summary: '08:00 rosa' }),
      texts.notifications.device_unreachable(vars),
      texts.notifications.device_down({ hours: 3 }),
      texts.notifications.device_back(),
      texts.notifications.battery_low(),
      texts.notifications.optout_notice(),
      ...Object.values(texts.templates),
    ];
    for (const text of notifications) {
      expect(text).not.toContain('CONFIRMAR');
      expect(text).not.toContain('menos de una hora');
    }
  });
});
