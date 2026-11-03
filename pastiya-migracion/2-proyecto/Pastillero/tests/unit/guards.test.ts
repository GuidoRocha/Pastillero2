import { describe, expect, it } from 'vitest';
import type { CommandOutcome } from '../../src/modules/conversation/commands.js';
import { assembleReplies } from '../../src/modules/conversation/service.js';
import {
  decideUnlinkedRate,
  isChatSuffix,
  resetUnlinkedSpam,
  UNLINKED_MAX_PER_HOUR,
  windowStart,
} from '../../src/modules/conversation/spam.js';
import type { Reply } from '../../src/modules/conversation/types.js';
import { isBatteryLow } from '../../src/modules/devices/battery.js';
import { loadConfig } from '../../src/config.js';
import { texts } from '../../src/texts/es-AR.js';

/** ADR 0030: tope de numeros sin vincular, exito antes que el error, y pilas bajas. */

const t = (iso: string) => new Date(iso);

describe('tope de numeros sin vincular (ADR 0030)', () => {
  it('el tope es 8 por hora', () => {
    expect(UNLINKED_MAX_PER_HOUR).toBe(8);
  });

  it('pasan hasta 8 contados; el siguiente recibe el aviso', () => {
    const empty = { counted: 0, oldestCountedAt: null, lastNoticeAt: null };
    expect(decideUnlinkedRate(empty)).toBe('allow');
    expect(
      decideUnlinkedRate({
        counted: 7,
        oldestCountedAt: t('2026-10-28T12:00:00Z'),
        lastNoticeAt: null,
      }),
    ).toBe('allow');
    expect(
      decideUnlinkedRate({
        counted: 8,
        oldestCountedAt: t('2026-10-28T12:00:00Z'),
        lastNoticeAt: null,
      }),
    ).toBe('notice');
  });

  it('despues del aviso, silencio mientras dure la tanda', () => {
    expect(
      decideUnlinkedRate({
        counted: 8,
        oldestCountedAt: t('2026-10-28T12:00:00Z'),
        lastNoticeAt: t('2026-10-28T12:05:00Z'),
      }),
    ).toBe('silent');
  });

  it('un aviso anterior a todos los contados (tanda nueva o reset:spam) no silencia', () => {
    expect(
      decideUnlinkedRate({
        counted: 8,
        oldestCountedAt: t('2026-10-28T12:10:00Z'),
        lastNoticeAt: t('2026-10-28T12:05:00Z'),
      }),
    ).toBe('notice');
  });

  it('acepta otro tope', () => {
    expect(decideUnlinkedRate({ counted: 2, oldestCountedAt: null, lastNoticeAt: null }, 2)).toBe(
      'notice',
    );
  });

  it('la ventana es la ultima hora, o desde el desvincular si fue despues', () => {
    const now = t('2026-10-28T12:00:00Z');
    expect(windowStart(now, null).toISOString()).toBe('2026-10-28T11:00:00.000Z');
    expect(windowStart(now, t('2026-10-28T11:30:00Z')).toISOString()).toBe(
      '2026-10-28T11:30:00.000Z',
    );
    expect(windowStart(now, t('2026-10-28T10:00:00Z')).toISOString()).toBe(
      '2026-10-28T11:00:00.000Z',
    );
  });

  it('el sufijo de reset:spam son 3 o mas digitos', () => {
    expect(isChatSuffix('455')).toBe(true);
    expect(isChatSuffix('5491122334455')).toBe(true);
    expect(isChatSuffix('45')).toBe(false);
    expect(isChatSuffix('')).toBe(false);
    expect(isChatSuffix('12a4')).toBe(false);
    expect(isChatSuffix('-123')).toBe(false);
  });

  describe('resetUnlinkedSpam', () => {
    const now = t('2026-10-28T12:00:00Z');
    const repo = (chats: string[]) => {
      const cleared: string[] = [];
      return {
        cleared,
        listUnlinkedCountedChats: async (_c: string, suffix: string, since: Date) => {
          expect(since.toISOString()).toBe('2026-10-28T11:00:00.000Z');
          return chats.filter((c) => c.endsWith(suffix));
        },
        clearUnlinkedCount: async (_c: string, chat: string) => {
          cleared.push(chat);
          return 9;
        },
      };
    };

    it('sin coincidencias no toca nada', async () => {
      const r = repo(['5491122334455']);
      expect(await resetUnlinkedSpam(r, { channel: 'telegram', suffix: '999', now })).toEqual({
        kind: 'none',
      });
      expect(r.cleared).toEqual([]);
    });

    it('con dos o mas no toca nada y los muestra enmascarados', async () => {
      const r = repo(['111234455', '2224455']);
      const result = await resetUnlinkedSpam(r, { channel: 'telegram', suffix: '4455', now });
      expect(result).toEqual({ kind: 'ambiguous', chats: ['***4455', '***4455'] });
      expect(r.cleared).toEqual([]);
    });

    it('con exactamente uno lo vacia y devuelve solo el id enmascarado', async () => {
      const r = repo(['5491122334455', '777']);
      const result = await resetUnlinkedSpam(r, { channel: 'whatsapp', suffix: '334455', now });
      expect(result).toEqual({ kind: 'cleared', chat: '***4455', messages: 9 });
      expect(r.cleared).toEqual(['5491122334455']);
      expect(JSON.stringify(result)).not.toContain('5491122334455');
    });
  });
});

describe('respuestas cuando falla un comando (ADR 0030)', () => {
  const saved: Reply = { kind: 'text', text: texts.bot.saved };
  const error: Reply = { kind: 'text', text: texts.bot.noAlarms };

  it('sin fallas: aviso de IA, reducer y comandos, en orden', () => {
    const extra: Reply = { kind: 'text', text: texts.bot.switched({ code: 'PB-AAAAAA' }) };
    expect(assembleReplies([saved], [{ replies: [extra] }], true)).toEqual([
      { kind: 'text', text: texts.bot.aiCapReached },
      saved,
      extra,
    ]);
    expect(assembleReplies([saved], [{ replies: [] }], false)).toEqual([saved]);
  });

  it('si un comando falla, se descarta el "Listo..." y sale solo el error', () => {
    const failed: CommandOutcome = { replies: [error], step: 'idle', failed: true };
    for (const success of [
      texts.bot.saved,
      texts.bot.savedMany({ count: 2 }),
      texts.bot.updated,
      texts.bot.deleted,
      texts.bot.merged({ time: '08:00', pill: 'rosa y blanca' }),
      texts.bot.unlinked({ code: 'PB-AAAAAA' }),
    ]) {
      expect(assembleReplies([{ kind: 'text', text: success }], [failed], true)).toEqual([error]);
    }
  });

  it('el error de un comando sigue saliendo aunque otro anterior haya andado', () => {
    const ok: CommandOutcome = { replies: [{ kind: 'text', text: 'otro' }] };
    const failed: CommandOutcome = { replies: [error], failed: true };
    expect(assembleReplies([saved], [ok, failed], false)).toEqual([error]);
  });
});

describe('pilas bajas (battery-check)', () => {
  it('3755 mV por defecto: el 20 % del firmware (3 AA, 1,25 V por pila)', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://x:x@localhost:5432/x',
      DEVICE_SECRET_KEK: Buffer.alloc(32, 1).toString('base64'),
      CHANNEL: 'fake',
      LLM_PROVIDER: 'fake',
      STT_PROVIDER: 'fake',
    });
    expect(config.behavior.batteryLowMv).toBe(3755);
  });

  it('la misma comparacion para el sync y el evento: estrictamente menor', () => {
    expect(isBatteryLow(3754, 3755)).toBe(true);
    expect(isBatteryLow(3755, 3755)).toBe(false);
    expect(isBatteryLow(4100, 3755)).toBe(false);
    expect(isBatteryLow(undefined, 3755)).toBe(false);
  });
});
