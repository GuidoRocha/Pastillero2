import { describe, expect, it } from 'vitest';
import { ALL_DAYS_MASK } from '../../src/modules/alarms/days.js';
import type { Alarm } from '../../src/modules/alarms/types.js';
import { DeepLinkError, telegramDeepLink } from '../../src/modules/channels/telegram/deep-link.js';
import { needsInterpretation, reduce } from '../../src/modules/conversation/reducer.js';
import {
  BUTTON,
  INITIAL_STATE,
  UNLINKED_STATE,
  type ConversationState,
  type ReducerContext,
  type ReducerEvent,
  type Reply,
} from '../../src/modules/conversation/types.js';
import { tagForChat } from '../../src/modules/notifications/outbox.js';
import {
  deviceCodeStartPayload,
  findDeviceCode,
  isDeviceCode,
  normalizeDeviceCode,
  parseDeviceCode,
} from '../../src/shared/ids.js';
import { texts } from '../../src/texts/es-AR.js';

/**
 * ADR 0029: varios pastilleros por chat, codigos mas faciles de escribir, deep link
 * de Telegram y desvincular desde el chat. Todo puro: reducer, parser y prefijo.
 */

const optin = new Date('2026-09-01T00:00:00.000Z');
const A = { id: 'link-a', deviceCode: 'PB-TKW37M' };
const B = { id: 'link-b', deviceCode: 'PB-K7M2X9' };

function ctx(partial: Partial<ReducerContext> = {}): ReducerContext {
  return {
    link: { id: A.id, role: 'primary', optinAt: optin, notificationsEnabled: true },
    chatLinks: [A],
    alarms: [],
    periodCutoffHour: 15,
    llmMinConfidence: 0.6,
    now: new Date('2026-10-28T12:00:00.000Z'),
    ...partial,
  };
}
const two = (partial: Partial<ReducerContext> = {}) => ctx({ chatLinks: [A, B], ...partial });
const say = (text: string): ReducerEvent => ({ kind: 'text', text });
const tap = (payload: string): ReducerEvent => ({ kind: 'button', payload });
const pick = (payload: string): ReducerEvent => ({ kind: 'list', payload });
const textOf = (reply: Reply | undefined): string => reply?.text ?? '';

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

describe('codigo de pastillero tolerante (ADR 0029)', () => {
  it.each([
    ['PB-TKW37M', 'PB-TKW37M'],
    ['pb tkw37m', 'PB-TKW37M'],
    ['TKW37M', 'PB-TKW37M'],
    ['tkw37m', 'PB-TKW37M'],
    ['pbtkw37m', 'PB-TKW37M'],
    ['pb-tkw 37m', 'PB-TKW37M'],
    ['pb.tkw.37m', 'PB-TKW37M'],
    ['tkw-37m', 'PB-TKW37M'],
    ['  Pb - Tkw37m  ', 'PB-TKW37M'],
    ['PB-ZZZZZZ', 'PB-ZZZZZZ'],
  ])('"%s" -> %s', (input, expected) => {
    expect(parseDeviceCode(input)).toBe(expected);
    expect(isDeviceCode(normalizeDeviceCode(input))).toBe(true);
    expect(normalizeDeviceCode(input)).toBe(expected);
  });

  it.each([
    'ayudar', // seis letras del alfabeto, sin numeros: no es un codigo
    'a las 22', // sin separadores serian seis caracteres validos: varias palabras sin PB, no
    'tkw 37m', // sin PB y con espacios: no
    'hola',
    'pb-123',
    'PB-ABC0DE', // 0 fuera del alfabeto
    'PB-ABCIDE', // I fuera del alfabeto
    '222222', // sin letras
    'todos los dias a las 8',
    '',
  ])('"%s" no es un codigo', (input) => {
    expect(parseDeviceCode(input)).toBeNull();
  });

  it('dice si vino con el PB adelante (explicito)', () => {
    expect(findDeviceCode('pb tkw37m')).toEqual({ code: 'PB-TKW37M', explicit: true });
    expect(findDeviceCode('TKW37M')).toEqual({ code: 'PB-TKW37M', explicit: false });
  });

  it('un cuerpo que empieza con PB no pierde esas letras', () => {
    expect(parseDeviceCode('PBK7M2')).toBe('PB-PBK7M2');
    expect(normalizeDeviceCode('PBK7M2')).toBe('PB-PBK7M2');
    expect(parseDeviceCode('PB-PBK7M2')).toBe('PB-PBK7M2');
  });

  it('el payload del deep link es el codigo sin guion', () => {
    expect(deviceCodeStartPayload('PB-TKW37M')).toBe('PBTKW37M');
  });
});

describe('deep link de Telegram (ADR 0029)', () => {
  it('arma https://t.me/<bot>?start=<codigo sin guion>', () => {
    expect(telegramDeepLink('MiPastilleroBot', 'PB-TKW37M')).toBe(
      'https://t.me/MiPastilleroBot?start=PBTKW37M',
    );
    expect(telegramDeepLink('@MiPastilleroBot', 'pb tkw37m')).toBe(
      'https://t.me/MiPastilleroBot?start=PBTKW37M',
    );
  });

  it('rechaza un usuario de bot o un codigo invalidos', () => {
    expect(() => telegramDeepLink('ab', 'PB-TKW37M')).toThrow(DeepLinkError);
    expect(() => telegramDeepLink('bot/../x', 'PB-TKW37M')).toThrow(DeepLinkError);
    expect(() => telegramDeepLink('MiPastilleroBot', 'ayudar')).toThrow(DeepLinkError);
  });
});

describe('vincular desde un chat sin vincular', () => {
  const unlinked = ctx({ link: null, chatLinks: [] });

  it.each(['pb tkw37m', 'TKW37M', '/start PBTKW37M', '/start PB-TKW37M', '/start@MiBot PBTKW37M'])(
    '"%s" arranca la vinculacion',
    (input) => {
      const r = reduce(unlinked, UNLINKED_STATE, say(input));
      expect(r.commands).toEqual([{ kind: 'start_pairing', code: 'PB-TKW37M', role: null }]);
      expect(r.next.step).toBe('awaiting_button');
    },
  );

  it('"ayudar" no es un codigo: pide el codigo con la forma correcta', () => {
    const r = reduce(unlinked, UNLINKED_STATE, say('ayudar'));
    expect(r.commands).toEqual([]);
    expect(textOf(r.replies[0])).toBe(texts.bot.codeInvalid);
  });

  it('"/start" solo sigue pidiendo el codigo', () => {
    const r = reduce(unlinked, UNLINKED_STATE, say('/start'));
    expect(textOf(r.replies[0])).toBe(texts.bot.askCode);
  });
});

describe('vincular otro pastillero desde un chat vinculado (ADR 0029)', () => {
  it('un codigo con PB arranca la vinculacion sin tocar la conversacion actual ni llamar al LLM', () => {
    const collecting: ConversationState = {
      ...INITIAL_STATE,
      step: 'collecting',
      draft: { action: 'create', time: '08:00' },
    };
    expect(needsInterpretation(ctx(), collecting, say('PB-K7M2X9'))).toBe(false);
    const r = reduce(ctx(), collecting, say('PB-K7M2X9'));
    expect(r.commands).toEqual([{ kind: 'start_pairing', code: 'PB-K7M2X9', role: null }]);
    expect(r.next).toEqual(collecting);
  });

  it('el deep link tambien vale en un chat vinculado', () => {
    const r = reduce(ctx(), INITIAL_STATE, say('/start PBK7M2X9'));
    expect(r.commands).toEqual([{ kind: 'start_pairing', code: 'PB-K7M2X9', role: null }]);
  });

  it('sin PB adelante vale solo sin borrador abierto: en medio de un borrador va al LLM', () => {
    expect(reduce(ctx(), INITIAL_STATE, say('K7M2X9')).commands).toEqual([
      { kind: 'start_pairing', code: 'PB-K7M2X9', role: null },
    ]);
    const collecting: ConversationState = {
      ...INITIAL_STATE,
      step: 'collecting',
      draft: { action: 'create' },
    };
    expect(needsInterpretation(ctx(), collecting, say('K7M2X9'))).toBe(true);
  });

  it('los botones de rol arrancan la vinculacion con ese rol', () => {
    const r = reduce(ctx(), INITIAL_STATE, tap(`${BUTTON.roleCaregiver}:PB-K7M2X9`));
    expect(r.commands).toEqual([{ kind: 'start_pairing', code: 'PB-K7M2X9', role: 'caregiver' }]);
  });

  it('un link recien vinculado sin consentimiento igual acepta "Acepto"', () => {
    const fresh = two({
      link: { id: B.id, role: 'primary', optinAt: null, notificationsEnabled: true },
      chatLinks: [B, A],
    });
    const r = reduce(
      fresh,
      { ...INITIAL_STATE, step: 'awaiting_consent' },
      tap(BUTTON.consentAccept),
    );
    expect(r.commands).toEqual([{ kind: 'accept_consent' }]);
    // Con dos pastilleros, la bienvenida dice de cual se trata.
    expect(textOf(r.replies[0])).toBe(
      texts.deviceTag({ code: B.deviceCode, text: texts.bot.welcome }),
    );
  });
});

describe('cambiar de pastillero (ADR 0029)', () => {
  it.each(['cambiar pastillero', 'Mis pastilleros', 'otro pastillero', 'cambiar de pastillero'])(
    '"%s" con dos pastilleros muestra la lista, el actual marcado "(este)"',
    (input) => {
      expect(needsInterpretation(two(), INITIAL_STATE, say(input))).toBe(false);
      const r = reduce(two(), INITIAL_STATE, say(input));
      const reply = r.replies[0];
      expect(reply?.kind).toBe('list');
      expect(textOf(reply)).toBe(texts.bot.chooseDevice);
      expect(reply?.kind === 'list' ? reply.rows : []).toEqual([
        {
          id: `${BUTTON.selectLink}${A.id}`,
          title: texts.bot.deviceRowCurrent({ code: A.deviceCode }),
        },
        { id: `${BUTTON.selectLink}${B.id}`, title: B.deviceCode },
      ]);
      expect(r.commands).toEqual([]);
    },
  );

  it('con un solo pastillero explica como sumar otro', () => {
    const r = reduce(ctx(), INITIAL_STATE, say('cambiar pastillero'));
    expect(r.replies.map(textOf)).toEqual([texts.bot.onlyOneDevice({ code: A.deviceCode })]);
  });

  it('elegir el otro lo selecciona y descarta el borrador del anterior', () => {
    const drafting: ConversationState = {
      ...INITIAL_STATE,
      step: 'collecting',
      draft: { action: 'create', time: '08:00' },
    };
    const r = reduce(two(), drafting, pick(`${BUTTON.selectLink}${B.id}`));
    expect(r.commands).toEqual([{ kind: 'select_link', linkId: B.id }]);
    expect(r.next).toEqual(INITIAL_STATE);
    expect(r.replies.map(textOf)).toEqual([texts.bot.switched({ code: B.deviceCode })]);
  });

  it('elegir el actual no escribe nada; uno que no es del chat se rechaza', () => {
    expect(reduce(two(), INITIAL_STATE, pick(`${BUTTON.selectLink}${A.id}`)).commands).toEqual([]);
    const gone = reduce(two(), INITIAL_STATE, pick(`${BUTTON.selectLink}otro-chat`));
    expect(gone.commands).toEqual([]);
    expect(gone.replies.map(textOf)).toEqual([texts.bot.deviceGone]);
  });
});

describe('con dos pastilleros todo lo de alarmas dice de cual (ADR 0029)', () => {
  const alarms = [alarm({ localId: 1 })];

  it('la lista lleva el codigo adelante', () => {
    const r = reduce(two({ alarms }), { ...INITIAL_STATE, step: 'menu' }, pick(BUTTON.menuList));
    expect(textOf(r.replies[0]).startsWith(`${A.deviceCode}: ${texts.bot.listHeader}`)).toBe(true);
  });

  it('con un solo pastillero, sin prefijo (como siempre)', () => {
    const r = reduce(ctx({ alarms }), { ...INITIAL_STATE, step: 'menu' }, pick(BUTTON.menuList));
    expect(textOf(r.replies[0]).startsWith(texts.bot.listHeader)).toBe(true);
  });

  it('la confirmacion y lo que se pregunta tambien', () => {
    const confirming: ConversationState = {
      ...INITIAL_STATE,
      step: 'confirming',
      draft: { action: 'create', time: '08:00', days: ALL_DAYS_MASK, pill: 'rosa' },
    };
    const r = reduce(two(), confirming, tap(BUTTON.yes));
    expect(textOf(r.replies[0])).toBe(
      texts.deviceTag({ code: A.deviceCode, text: texts.bot.saved }),
    );
    expect(r.commands[0]?.kind).toBe('create_alarms');
  });
});

describe('desvincular desde el chat (ADR 0029)', () => {
  it.each(['desvincular', 'Desvincularme'])(
    '"%s" pide confirmacion con Si/No y el codigo',
    (input) => {
      expect(needsInterpretation(ctx(), INITIAL_STATE, say(input))).toBe(false);
      const r = reduce(ctx(), INITIAL_STATE, say(input));
      expect(r.commands).toEqual([]);
      const reply = r.replies[0];
      expect(reply?.kind).toBe('buttons');
      expect(textOf(reply)).toBe(texts.bot.unlinkConfirm({ code: A.deviceCode }));
      expect(reply?.kind === 'buttons' ? reply.buttons.map((b) => b.id) : []).toEqual([
        `${BUTTON.unlinkYes}${A.id}`,
        BUTTON.unlinkNo,
      ]);
    },
  );

  it('"Si" emite el comando (la respuesta la arma el comando); "No" no escribe nada', () => {
    const yes = reduce(ctx(), INITIAL_STATE, tap(`${BUTTON.unlinkYes}${A.id}`));
    expect(yes.commands).toEqual([{ kind: 'unlink', linkId: A.id }]);
    const no = reduce(ctx(), INITIAL_STATE, tap(BUTTON.unlinkNo));
    expect(no.commands).toEqual([]);
    expect(no.replies.map(textOf)).toEqual([texts.bot.unlinkKept({ code: A.deviceCode })]);
  });

  it('un "Si" para un link que no es de este chat no hace nada', () => {
    const r = reduce(ctx(), INITIAL_STATE, tap(`${BUTTON.unlinkYes}ajeno`));
    expect(r.commands).toEqual([]);
    expect(r.replies.map(textOf)).toEqual([texts.bot.deviceGone]);
  });

  it('tambien se puede desvincular un pastillero que todavia no tiene consentimiento', () => {
    const fresh = ctx({
      link: { id: A.id, role: 'primary', optinAt: null, notificationsEnabled: true },
    });
    expect(reduce(fresh, INITIAL_STATE, tap(`${BUTTON.unlinkYes}${A.id}`)).commands).toEqual([
      { kind: 'unlink', linkId: A.id },
    ]);
  });
});

describe('BAJA / ALTA con varios pastilleros', () => {
  it('BAJA va sin prefijo (vale para el chat entero)', () => {
    const r = reduce(two(), INITIAL_STATE, say('BAJA'));
    expect(r.commands).toEqual([{ kind: 'set_notifications', enabled: false }]);
    expect(r.replies.map(textOf)).toEqual([texts.bot.optedOut]);
  });

  it('se respeta aunque el seleccionado todavia no tenga consentimiento, si hay otros', () => {
    const fresh = two({
      link: { id: A.id, role: 'primary', optinAt: null, notificationsEnabled: true },
    });
    expect(reduce(fresh, INITIAL_STATE, say('STOP')).commands).toEqual([
      { kind: 'set_notifications', enabled: false },
    ]);
  });

  it('con uno solo y sin consentimiento, sigue pidiendo el consentimiento (como siempre)', () => {
    const fresh = ctx({
      link: { id: A.id, role: 'primary', optinAt: null, notificationsEnabled: true },
    });
    const r = reduce(fresh, INITIAL_STATE, say('BAJA'));
    expect(r.commands).toEqual([]);
    expect(textOf(r.replies[0])).toBe(texts.bot.pendingConsent);
  });
});

describe('consentimiento del segundo pastillero: se dice como volver al otro', () => {
  const noConsent = {
    id: B.id,
    role: 'primary' as const,
    optinAt: null,
    notificationsEnabled: true,
  };

  it('pendiente: lleva "cambiar pastillero" y el prefijo del pastillero', () => {
    const r = reduce(two({ link: noConsent }), INITIAL_STATE, say('la rosa a las 8'));
    expect(r.commands).toEqual([]);
    expect(textOf(r.replies[0])).toBe(
      texts.deviceTag({ code: B.deviceCode, text: texts.bot.pendingConsentMulti }),
    );
    expect(texts.bot.pendingConsentMulti).toContain('cambiar pastillero');
    expect(r.replies[1]?.kind).toBe('buttons');
  });

  it('"No acepto": rechaza y explica como volver al otro', () => {
    const r = reduce(two({ link: noConsent }), INITIAL_STATE, tap(BUTTON.consentReject));
    expect(r.commands).toEqual([{ kind: 'reject_consent' }]);
    expect(textOf(r.replies[0])).toBe(
      texts.deviceTag({ code: B.deviceCode, text: texts.bot.consentRejectedMulti }),
    );
    expect(texts.bot.consentRejectedMulti).toContain('cambiar pastillero');
  });

  it('con un solo pastillero, los textos de siempre', () => {
    const single = ctx({ link: { ...noConsent, id: A.id } });
    expect(textOf(reduce(single, INITIAL_STATE, tap(BUTTON.consentReject)).replies[0])).toBe(
      texts.bot.consentRejected,
    );
  });

  it('"cambiar pastillero" funciona aunque falte el consentimiento', () => {
    const r = reduce(two({ link: noConsent }), INITIAL_STATE, say('cambiar pastillero'));
    expect(r.replies[0]?.kind).toBe('list');
  });
});

describe('avisos con el codigo cuando el chat tiene varios pastilleros (ADR 0029)', () => {
  const text = texts.notifications.ringing({ pill: 'rosa', time: '08:00' });

  it('Telegram y fake: prefijo solo si el chat tiene mas de uno', () => {
    expect(
      tagForChat(text, { channel: 'telegram', deviceCode: 'PB-TKW37M', multiDevice: true }),
    ).toBe(`PB-TKW37M: ${text}`);
    expect(
      tagForChat(text, { channel: 'telegram', deviceCode: 'PB-TKW37M', multiDevice: false }),
    ).toBe(text);
    expect(tagForChat(text, { channel: 'fake', deviceCode: 'PB-TKW37M', multiDevice: true })).toBe(
      `PB-TKW37M: ${text}`,
    );
  });

  it('WhatsApp nunca: la plantilla aprobada sale igual', () => {
    expect(
      tagForChat(text, { channel: 'whatsapp', deviceCode: 'PB-TKW37M', multiDevice: true }),
    ).toBe(text);
  });
});
