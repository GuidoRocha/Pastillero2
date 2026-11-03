import { describe, expect, it } from 'vitest';
import {
  defaultFakeTable,
  normalizePhrase,
  UNKNOWN_OUTPUT,
} from '../../src/modules/ai/llm/fake.js';
import type { LlmOutput } from '../../src/modules/ai/contract.js';
import { ALL_DAYS_MASK } from '../../src/modules/alarms/days.js';
import type { Alarm } from '../../src/modules/alarms/types.js';
import { needsInterpretation, reduce } from '../../src/modules/conversation/reducer.js';
import { resolveReference, withGroup } from '../../src/modules/conversation/references.js';
import {
  applyInterpretation,
  describeDays,
  expandDraft,
  missingFields,
  nextQuestion,
  resolveAmbiguousTime,
  WEEKDAYS_MASK,
} from '../../src/modules/conversation/slots.js';
import {
  BUTTON,
  INITIAL_STATE,
  UNLINKED_STATE,
  type Command,
  type ConversationState,
  type ReducerContext,
  type ReducerEvent,
  type Reply,
} from '../../src/modules/conversation/types.js';
import { texts } from '../../src/texts/es-AR.js';

const table = defaultFakeTable();
const interpret = (phrase: string): LlmOutput =>
  table.get(normalizePhrase(phrase)) ?? UNKNOWN_OUTPUT;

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

const optin = new Date('2026-09-01T00:00:00.000Z');
function ctx(partial: Partial<ReducerContext> = {}): ReducerContext {
  return {
    link: { id: 'lnk', role: 'primary', optinAt: optin, notificationsEnabled: true },
    alarms: [],
    periodCutoffHour: 15,
    llmMinConfidence: 0.6,
    now: new Date('2026-09-21T12:00:00.000Z'),
    ...partial,
  };
}
const say = (text: string): ReducerEvent => ({
  kind: 'text',
  text,
  interpretation: interpret(text),
});
const tap = (payload: string): ReducerEvent => ({ kind: 'button', payload });
const pick = (payload: string): ReducerEvent => ({ kind: 'list', payload });
const textOf = (reply: Reply | undefined): string => reply?.text ?? '';

/** Corre una secuencia de eventos y devuelve el estado final, el ultimo resultado y todos los comandos. */
function run(
  context: ReducerContext,
  events: readonly ReducerEvent[],
  start: ConversationState = INITIAL_STATE,
) {
  let state = start;
  const commands: Command[] = [];
  let last = reduce(context, state, { kind: 'expired' });
  for (const event of events) {
    last = reduce(context, state, event);
    state = last.next;
    commands.push(...last.commands);
  }
  return { state, last, commands };
}

describe('slot filling (spec §9)', () => {
  it('mezcla la interpretacion en el borrador y detecta lo que falta en orden', () => {
    const draft = applyInterpretation({ action: 'create' }, interpret('poneme una alarma a las 8'));
    expect(draft).toMatchObject({ time: '08:00', timeAmbiguous: true });
    expect(missingFields(draft)).toEqual(['hora', 'dias', 'nombre_o_color']);
  });

  it('la pastilla que devuelve el LLM queda en minuscula (ADR 0025)', () => {
    const output = interpret('a las 9 la rosa');
    const draft = applyInterpretation(
      { action: 'create' },
      { ...output, campos: { ...output.campos, nombre_o_color: 'La  Amarilla' } },
    );
    expect(draft.pill).toBe('la amarilla');
  });

  it('8 vs 20: la ambiguedad se pregunta con botones y se resuelve con el toque', () => {
    const draft = applyInterpretation({ action: 'create' }, interpret('a las 9 la rosa'));
    const question = nextQuestion(draft);
    expect(question?.reply.kind).toBe('buttons');
    expect(textOf(question?.reply)).toBe(texts.bot.askTimeAmbiguous({ hour: 9 }));
    expect(resolveAmbiguousTime(draft, 'pm').time).toBe('21:00');
    expect(resolveAmbiguousTime(draft, 'am').time).toBe('09:00');
  });

  it('"cada 12 horas" pide la primera toma y expande a las dos', () => {
    let draft = applyInterpretation({ action: 'create' }, interpret('la blanca es cada 12 horas'));
    expect(missingFields(draft)).toEqual(['hora_primera_toma']);
    expect(textOf(nextQuestion(draft)?.reply)).toBe(texts.bot.askFirstDose({ hours: 12 }));
    draft = applyInterpretation(draft, interpret('a las 8 de la manana'));
    expect(missingFields(draft)).toEqual([]);
    expect(expandDraft(draft, 15).map((s) => [s.time, s.period])).toEqual([
      ['08:00', 'day'],
      ['20:00', 'night'],
    ]);
  });

  it('describe los dias en palabras', () => {
    expect(describeDays(ALL_DAYS_MASK)).toBe('todos los días');
    expect(describeDays(WEEKDAYS_MASK)).toBe('de lunes a viernes');
    expect(describeDays(0b0001001)).toBe('lunes y jueves');
  });
});

describe('referencias', () => {
  const alarms = [
    alarm({ localId: 1, localTime: '08:00', pillLabel: 'rosa' }),
    alarm({ localId: 2, localTime: '16:00', pillLabel: 'la blanca chiquita' }),
    alarm({ localId: 3, localTime: '21:00', pillLabel: 'la del corazón' }),
    alarm({ localId: 4, localTime: '08:00', pillLabel: 'antibiotico', groupId: 'g1' }),
    alarm({ localId: 5, localTime: '20:00', pillLabel: 'antibiotico', groupId: 'g1' }),
  ];

  it('por etiqueta, por franja, por hora y por intervalo', () => {
    expect(resolveReference(alarms, 'la blanca').map((a) => a.localId)).toEqual([2]);
    expect(resolveReference(alarms, 'la de la tarde').map((a) => a.localId)).toEqual([2]);
    expect(resolveReference(alarms, 'la de la noche').map((a) => a.localId)).toEqual([3, 5]);
    expect(resolveReference(alarms, 'la de las 21').map((a) => a.localId)).toEqual([3]);
    expect(resolveReference(alarms, 'la de cada 12 horas').map((a) => a.localId)).toEqual([4, 5]);
    expect(resolveReference(alarms, 'la verde')).toEqual([]);
  });

  it('un grupo "cada X h" se edita y borra junto', () => {
    expect(withGroup(alarms, alarms[3] as Alarm).map((a) => a.localId)).toEqual([4, 5]);
    expect(withGroup(alarms, alarms[0] as Alarm).map((a) => a.localId)).toEqual([1]);
  });
});

describe('reducer: vinculacion', () => {
  const unlinked = ctx({ link: null });

  it('un numero nuevo solo puede mandar el codigo; el LLM no se llama', () => {
    expect(needsInterpretation(unlinked, UNLINKED_STATE, { kind: 'text', text: 'hola' })).toBe(
      false,
    );
    const r = reduce(unlinked, UNLINKED_STATE, { kind: 'text', text: 'hola' });
    expect(textOf(r.replies[0])).toBe(texts.bot.askCode); // un saludo repite la pregunta
    expect(r.commands).toEqual([]);
    const bad = reduce(unlinked, UNLINKED_STATE, { kind: 'text', text: 'pb-123' });
    expect(textOf(bad.replies[0])).toBe(texts.bot.codeInvalid);
  });

  it('el /start de Telegram (boton Iniciar) pide el codigo, no dice "codigo invalido"', () => {
    const r = reduce(unlinked, UNLINKED_STATE, { kind: 'text', text: '/start' });
    expect(textOf(r.replies[0])).toBe(texts.bot.askCode);
    expect(r.commands).toEqual([]);
  });

  it('un codigo con forma valida dispara start_pairing y espera el boton', () => {
    const r = reduce(unlinked, UNLINKED_STATE, { kind: 'text', text: ' pb-k7m2x9 ' });
    expect(r.commands).toEqual([{ kind: 'start_pairing', code: 'PB-K7M2X9', role: null }]);
    expect(r.next.step).toBe('awaiting_button');
  });

  it('el boton de rol lleva el codigo y el rol elegido', () => {
    const r = reduce(unlinked, UNLINKED_STATE, tap(`${BUTTON.roleCaregiver}:PB-K7M2X9`));
    expect(r.commands).toEqual([{ kind: 'start_pairing', code: 'PB-K7M2X9', role: 'caregiver' }]);
  });

  it('sin consentimiento, cualquier cosa vuelve a pedirlo; Acepto lo confirma con un comando', () => {
    const pending = ctx({
      link: { id: 'lnk', role: 'primary', optinAt: null, notificationsEnabled: true },
    });
    const asked = reduce(
      pending,
      { ...INITIAL_STATE, step: 'awaiting_consent' },
      { kind: 'text', text: 'a las 8 la rosa' },
    );
    expect(asked.commands).toEqual([]);
    expect(asked.replies.at(-1)?.kind).toBe('buttons');
    const accepted = reduce(pending, asked.next, tap(BUTTON.consentAccept));
    expect(accepted.commands).toEqual([{ kind: 'accept_consent' }]);
    expect(textOf(accepted.replies[0])).toBe(texts.bot.welcome);
    const rejected = reduce(pending, asked.next, tap(BUTTON.consentReject));
    expect(rejected.commands).toEqual([{ kind: 'reject_consent' }]);
  });
});

describe('reducer: crear un recordatorio', () => {
  it('pedido completo -> confirmacion -> Si escribe; nada antes', () => {
    const { last, commands, state } = run(ctx(), [
      say('quiero que me avise todos los dias a las 8 de la manana con la pastilla rosa'),
    ]);
    expect(state.step).toBe('confirming');
    expect(last.replies[0]?.kind).toBe('buttons');
    expect(textOf(last.replies[0])).toBe(
      texts.bot.confirmCreate({ summary: '08:00 rosa (todos los días)' }),
    );
    expect(commands).toEqual([]);

    const yes = reduce(ctx(), state, tap(BUTTON.yes));
    expect(yes.commands).toEqual([
      {
        kind: 'create_alarms',
        alarms: [{ time: '08:00', days: 127, period: 'day', pill: 'rosa', quantity: null }],
        grouped: false,
      },
    ]);
    expect(yes.next).toEqual(INITIAL_STATE);
  });

  it('pedido incompleto: una pregunta por turno, en orden hora -> dias -> pastilla', () => {
    const c = ctx();
    let r = reduce(c, INITIAL_STATE, say('poneme una alarma a las 8'));
    expect(textOf(r.replies[0])).toBe(texts.bot.askTimeAmbiguous({ hour: 8 }));
    r = reduce(c, r.next, tap(BUTTON.morning));
    expect(textOf(r.replies[0])).toBe(texts.bot.askDays);
    r = reduce(c, r.next, tap(BUTTON.daysWeekdays));
    expect(textOf(r.replies[0])).toBe(texts.bot.askPill);
    r = reduce(c, r.next, say('la rosa'));
    expect(r.next.step).toBe('confirming');
    expect(textOf(r.replies[0])).toContain('08:00 rosa (de lunes a viernes)');
  });

  it('expresiones relativas piden la hora con ejemplo', () => {
    const r = reduce(ctx(), INITIAL_STATE, say('la de la presion a la noche'));
    expect(textOf(r.replies[0])).toBe(texts.bot.askTimeRelative);
    expect(r.next.step).toBe('collecting');
  });

  it('"cada 12 horas" por audio o texto: primera toma -> lista completa a confirmar -> dos alarmas agrupadas', () => {
    const c = ctx();
    let r = reduce(c, INITIAL_STATE, say('la blanca es cada 12 horas'));
    expect(textOf(r.replies[0])).toBe(texts.bot.askFirstDose({ hours: 12 }));
    r = reduce(c, r.next, say('8 de la manana'));
    expect(r.next.step).toBe('confirming');
    expect(textOf(r.replies[0])).toContain('08:00 y 20:00');
    const yes = reduce(c, r.next, tap(BUTTON.yes));
    expect(yes.commands[0]).toMatchObject({ kind: 'create_alarms', grouped: true });
    expect((yes.commands[0] as unknown as { alarms: unknown[] }).alarms).toHaveLength(2);
  });

  it('un intervalo fuera de {6,8,12,24} pide las horas explicitas', () => {
    const r = reduce(ctx(), INITIAL_STATE, say('cada 5 horas la roja'));
    expect(textOf(r.replies[0])).toBe(texts.bot.unsupportedInterval({ hours: 5 }));
  });

  it('dia por medio no entra en el pastillero: pide dias fijos (ADR 0001)', () => {
    let r = reduce(ctx(), INITIAL_STATE, say('la rosa'));
    r = reduce(ctx(), r.next, say('a las 8 de la manana'));
    r = reduce(ctx(), r.next, say('dia por medio'));
    expect(textOf(r.replies[0])).toBe(texts.bot.everyOtherDayUnsupported);
  });

  it('correccion en la confirmacion: sobrescribe el ultimo campo y vuelve a confirmar', () => {
    const c = ctx();
    let r = reduce(
      c,
      INITIAL_STATE,
      say('quiero que me avise todos los dias a las 8 de la manana con la pastilla rosa'),
    );
    r = reduce(c, r.next, say('no a las 9 de la manana'));
    expect(r.next.step).toBe('confirming');
    expect(textOf(r.replies[0])).toContain('09:00 rosa');
  });

  it('Corregir pregunta que campo con botones y vuelve a preguntar solo ese', () => {
    const c = ctx();
    let r = reduce(
      c,
      INITIAL_STATE,
      say('quiero que me avise todos los dias a las 8 de la manana con la pastilla rosa'),
    );
    r = reduce(c, r.next, tap(BUTTON.fix));
    expect(r.next.step).toBe('correcting');
    expect(r.replies[0]?.kind).toBe('buttons');
    r = reduce(c, r.next, tap(BUTTON.fixPill));
    expect(textOf(r.replies[0])).toBe(texts.bot.askPill);
    expect(r.next.draft).toMatchObject({ time: '08:00', days: 127 });
  });

  it('Cancelar en la confirmacion no escribe nada', () => {
    const c = ctx();
    let r = reduce(
      c,
      INITIAL_STATE,
      say('quiero que me avise todos los dias a las 8 de la manana con la pastilla rosa'),
    );
    r = reduce(c, r.next, tap(BUTTON.cancel));
    expect(r.commands).toEqual([]);
    expect(r.next).toEqual(INITIAL_STATE);
    expect(textOf(r.replies[0])).toBe(texts.bot.cancelled);
  });

  it('solapamiento (ADR 0004): ofrece sumar la pastilla al recordatorio existente', () => {
    const c = ctx({ alarms: [alarm({ localId: 1, localTime: '08:00', pillLabel: 'rosa' })] });
    const r = reduce(c, INITIAL_STATE, say('lunes y jueves a las 9 de la manana la blanca'));
    expect(r.next.step).toBe('confirming'); // 09:00 no choca
    // Misma hora y dias que la rosa: se ofrece sumar.
    const full = interpret(
      'quiero que me avise todos los dias a las 8 de la manana con la pastilla rosa',
    );
    const merge = reduce(c, INITIAL_STATE, {
      kind: 'text',
      text: 'la blanca a las 8',
      interpretation: { ...full, campos: { ...full.campos, nombre_o_color: 'blanca' } },
    });
    expect(textOf(merge.replies[0])).toBe(texts.bot.overlapOffer({ time: '08:00', pill: 'rosa' }));
    const yes = reduce(c, merge.next, tap(BUTTON.merge));
    expect(yes.commands).toEqual([{ kind: 'merge_label', localId: 1, extraPill: 'blanca' }]);
  });
});

describe('reducer: modificar, eliminar, listar', () => {
  const alarms = [
    alarm({ localId: 1, localTime: '08:00', pillLabel: 'rosa' }),
    alarm({ localId: 2, localTime: '16:00', pillLabel: 'blanca' }),
    alarm({ localId: 3, localTime: '21:00', pillLabel: 'la del corazón' }),
    alarm({ localId: 4, localTime: '23:00', pillLabel: 'azul' }),
  ];

  it('eliminar por referencia unica -> confirmar -> delete_alarms', () => {
    const c = ctx({ alarms });
    const r = reduce(c, INITIAL_STATE, say('saca la de la tarde'));
    expect(r.next.step).toBe('confirming');
    expect(textOf(r.replies[0])).toBe(
      texts.bot.confirmDelete({ summary: '16:00 blanca (todos los días)' }),
    );
    const yes = reduce(c, r.next, tap(BUTTON.yes));
    expect(yes.commands).toEqual([{ kind: 'delete_alarms', localIds: [2] }]);
  });

  it('referencia con varias candidatas -> lista para elegir', () => {
    const c = ctx({
      alarms,
      link: { id: 'lnk', role: 'caregiver', optinAt: optin, notificationsEnabled: true },
    });
    const r = reduce(c, INITIAL_STATE, {
      kind: 'text',
      text: 'saca la de la noche',
      interpretation: {
        ...interpret('saca la de la tarde'),
        campos: { ...interpret('saca la de la tarde').campos, referencia_alarma: 'la de la noche' },
      },
    });
    expect(r.next.step).toBe('choosing_reference');
    expect(r.replies[0]?.kind).toBe('list');
    const chosen = reduce(c, r.next, pick(`${BUTTON.alarm}3`));
    expect(chosen.next.step).toBe('confirming');
    expect(reduce(c, chosen.next, tap(BUTTON.yes)).commands).toEqual([
      { kind: 'delete_alarms', localIds: [3] },
    ]);
  });

  it('modificar la hora: pregunta 8 vs 20 si hace falta y confirma el cambio', () => {
    const c = ctx({ alarms });
    let r = reduce(c, INITIAL_STATE, say('cambia la de la manana a las 9'));
    expect(textOf(r.replies[0])).toBe(texts.bot.askTimeAmbiguous({ hour: 9 }));
    r = reduce(c, r.next, tap(BUTTON.morning));
    expect(r.next.step).toBe('confirming');
    expect(textOf(r.replies[0])).toBe(
      texts.bot.confirmUpdate({ summary: '09:00 rosa (todos los días)' }),
    );
    expect(reduce(c, r.next, tap(BUTTON.yes)).commands).toEqual([
      { kind: 'update_alarm', localIds: [1], patch: { time: '09:00' } },
    ]);
  });

  it('listar responde sin escribir y vuelve a idle', () => {
    const r = reduce(ctx({ alarms }), INITIAL_STATE, say('que recordatorios tengo'));
    expect(textOf(r.replies[0])).toContain('08:00 rosa');
    expect(r.commands).toEqual([]);
    expect(r.next).toEqual(INITIAL_STATE);
  });
});

describe('reducer: flujo guiado, alcance y baja', () => {
  it('confianza baja, LLM caido o "ayuda" caen al menu por lista', () => {
    const low = reduce(ctx(), INITIAL_STATE, {
      kind: 'text',
      text: 'ehh',
      interpretation: UNKNOWN_OUTPUT,
    });
    expect(low.replies[0]?.kind).toBe('list');
    expect(low.next.step).toBe('menu');
    const down = reduce(ctx(), INITIAL_STATE, {
      kind: 'text',
      text: 'x',
      interpretation: 'unavailable',
    });
    expect(down.next.step).toBe('menu');
    const help = reduce(ctx(), INITIAL_STATE, say('ayuda'));
    expect(help.next.step).toBe('menu');
    expect(needsInterpretation(ctx(), INITIAL_STATE, { kind: 'text', text: 'ayuda' })).toBe(false);
  });

  it('el menu lleva a crear, listar, modificar, borrar o ayuda', () => {
    const c = ctx({ alarms: [alarm({ localId: 1 })] });
    const menu = reduce(c, INITIAL_STATE, {
      kind: 'text',
      text: 'x',
      interpretation: 'unavailable',
    });
    expect(reduce(c, menu.next, pick(BUTTON.menuCreate)).next.step).toBe('collecting');
    expect(reduce(c, menu.next, pick(BUTTON.menuList)).next.step).toBe('idle');
    expect(reduce(c, menu.next, pick(BUTTON.menuDelete)).next.step).toBe('choosing_reference');
    expect(textOf(reduce(c, menu.next, pick(BUTTON.menuHelp)).replies[0])).toBe(texts.bot.help);
  });

  it('una pregunta medica es fuera de alcance: responde y no toca nada', () => {
    const r = reduce(ctx(), INITIAL_STATE, say('puedo tomar el ibuprofeno con la presion'));
    expect(textOf(r.replies[0])).toBe(texts.bot.outOfScope);
    expect(r.commands).toEqual([]);
  });

  it('BAJA / STOP / ALTA cambian las notificaciones sin pasar por el LLM', () => {
    for (const word of ['BAJA', 'stop']) {
      expect(needsInterpretation(ctx(), INITIAL_STATE, { kind: 'text', text: word })).toBe(false);
      expect(reduce(ctx(), INITIAL_STATE, { kind: 'text', text: word }).commands).toEqual([
        { kind: 'set_notifications', enabled: false },
      ]);
    }
    expect(reduce(ctx(), INITIAL_STATE, { kind: 'text', text: 'ALTA' }).commands).toEqual([
      { kind: 'set_notifications', enabled: true },
    ]);
  });

  it('la baja es inmediata y la respuesta trae el deshacer (ALTA)', () => {
    const r = reduce(ctx(), INITIAL_STATE, { kind: 'text', text: 'BAJA' });
    expect(r.commands).toEqual([{ kind: 'set_notifications', enabled: false }]);
    expect(textOf(r.replies[0])).toBe(texts.bot.optedOut);
    expect(textOf(r.replies[0])).toContain('ALTA');
    expect(r.next).toEqual(INITIAL_STATE);
  });

  it('"cancelar" con borrador cancela el borrador; sin borrador muestra el menu (no da de baja)', () => {
    const c = ctx();
    const collecting = reduce(c, INITIAL_STATE, say('poneme una alarma a las 8')).next;
    const cancelled = reduce(c, collecting, { kind: 'text', text: 'cancelar' });
    expect(cancelled.commands).toEqual([]);
    expect(cancelled.next).toEqual(INITIAL_STATE);
    const idle = reduce(c, INITIAL_STATE, { kind: 'text', text: 'cancelar' });
    expect(idle.commands).toEqual([]);
    expect(idle.next.step).toBe('menu');
    expect(idle.replies[0]?.kind).toBe('list');
    expect(needsInterpretation(c, INITIAL_STATE, { kind: 'text', text: 'cancelar' })).toBe(false);
  });

  it('audio fallido pide que escriba; el borrador vencido vuelve a idle', () => {
    expect(textOf(reduce(ctx(), INITIAL_STATE, { kind: 'audio_failed' }).replies[0])).toBe(
      texts.bot.audioFailed,
    );
    const collecting = reduce(ctx(), INITIAL_STATE, say('poneme una alarma a las 8')).next;
    const expired = reduce(ctx(), collecting, { kind: 'expired' });
    expect(expired.next).toEqual(INITIAL_STATE);
    expect(textOf(expired.replies[0])).toBe(texts.bot.expired);
    expect(reduce(ctx(), INITIAL_STATE, { kind: 'expired' }).replies).toEqual([]);
  });

  it('un comando de escritura nunca sale de un paso que no sea confirming, pairing o baja/alta', () => {
    const c = ctx({ alarms: [alarm({ localId: 1 })] });
    const phrases = [
      'quiero que me avise todos los dias a las 8 de la manana con la pastilla rosa',
      'saca la de la tarde',
      'cambia la de la manana a las 9',
      'que recordatorios tengo',
      'ayuda',
      'si',
      'dale',
    ];
    for (const phrase of phrases) {
      const r = reduce(c, INITIAL_STATE, say(phrase));
      expect(r.commands.filter((cmd) => cmd.kind !== 'set_notifications')).toEqual([]);
    }
  });
});

describe('reducer: re-ask idempotente (ADR 0021)', () => {
  const unavailable = (text: string): ReducerEvent => ({
    kind: 'text',
    text,
    interpretation: 'unavailable',
  });
  const c = () =>
    ctx({
      alarms: [
        alarm({ localId: 1 }),
        alarm({ localId: 2, localTime: '20:00', pillLabel: 'la del corazón' }),
      ],
    });

  const rowsOf = (reply: Reply | undefined) => (reply?.kind === 'list' ? reply.rows : undefined);

  /** La pregunta pendiente de un estado: lo que el bot mando la ultima vez. */
  function pendingIn(context: ReducerContext, events: readonly ReducerEvent[]) {
    const { state, last } = run(context, events);
    return { state, question: last.replies[last.replies.length - 1] };
  }

  const cases: ReadonlyArray<[string, readonly ReducerEvent[]]> = [
    ['collecting: hora', [say('quiero una alarma para la rosa')]],
    ['collecting: dias', [say('a las 15 la blanca')]],
    ['collecting: 8 vs 20', [say('a las 8 la rosa todos los dias')]],
    ['confirming: crear', [say('todos los dias 8 pm la roja')]],
    ['choosing_reference: sin match', [say('saca la de la tarde')]],
    ['confirming: borrar', [say('ya no tomo mas la del corazon sacala')]],
    ['confirming: modificar', [say('cambia la de la manana a las 9')]],
    ['correcting', [say('todos los dias 8 pm la roja'), tap(BUTTON.fix)]],
    ['choosing_reference', [say('ayuda'), pick(BUTTON.menuDelete)]],
    ['collecting: dias (otros)', [say('a las 15 la blanca'), tap(BUTTON.daysOther)]],
  ];

  for (const [name, events] of cases) {
    it(`${name}: lo que no se entiende, "?" y "hola" repiten la misma pregunta`, () => {
      const context = c();
      const { state, question } = pendingIn(context, events);
      expect(question).toBeDefined();
      for (const event of [unavailable('asdf qwer'), say('?'), say('hola'), say('buenas')]) {
        const r = reduce(context, state, event);
        expect(r.commands).toEqual([]);
        expect(r.next).toEqual(state);
        const again = r.replies[r.replies.length - 1];
        // Una lista se repite con las mismas filas; el texto de arriba puede ser el generico.
        if (question?.kind === 'list') expect(rowsOf(again)).toEqual(question.rows);
        else expect(again).toEqual(question);
      }
    });
  }

  it('en el menu, lo que no se entiende vuelve a mostrar las mismas opciones', () => {
    const context = c();
    const { state, question } = pendingIn(context, [say('ayuda')]);
    for (const event of [unavailable('asdf'), say('?'), tap('nope')]) {
      const r = reduce(context, state, event);
      expect(r.next.step).toBe('menu');
      expect(r.replies[r.replies.length - 1]?.kind).toBe('list');
      expect(rowsOf(r.replies[r.replies.length - 1])).toEqual(rowsOf(question));
    }
  });

  it('un boton que no corresponde al paso tambien repite la pregunta', () => {
    const context = c();
    const { state, question } = pendingIn(context, [say('todos los dias 8 pm la roja')]);
    const r = reduce(context, state, tap(BUTTON.menuCreate));
    expect(r.commands).toEqual([]);
    expect(r.replies[r.replies.length - 1]).toEqual(question);
    expect(r.replies.length).toBeGreaterThan(1);
  });

  it('"?" y "hola" no pasan por el LLM; sin pregunta pendiente caen al menu', () => {
    for (const word of ['?', 'hola', 'Hola!', 'buenas', '']) {
      expect(needsInterpretation(ctx(), INITIAL_STATE, { kind: 'text', text: word })).toBe(false);
    }
    const r = reduce(ctx(), INITIAL_STATE, { kind: 'text', text: 'hola' });
    expect(r.next.step).toBe('menu');
    expect(r.replies[0]?.kind).toBe('list');
  });

  it('sin vincular y sin consentimiento tambien se repite la pregunta', () => {
    const unlinked = ctx({ link: null });
    expect(textOf(reduce(unlinked, UNLINKED_STATE, say('hola')).replies[0])).toBe(
      texts.bot.askCode,
    );
    const waiting = reduce(unlinked, UNLINKED_STATE, say('PB-ABCDEF')).next;
    expect(textOf(reduce(unlinked, waiting, say('?')).replies[0])).toBe(texts.bot.askButtonAgain);
    // Esperando el boton, "ya lo apreté" no es un codigo: se recuerda el boton, no se pide el codigo.
    for (const said of ['ya lo apreté', 'listo']) {
      const r = reduce(unlinked, waiting, say(said));
      expect(r.replies.map(textOf)).toEqual([texts.bot.askButtonAgain]);
      expect(r.next.step).toBe('awaiting_button');
      expect(r.commands).toEqual([]);
    }
    const noConsent = ctx({
      link: { id: 'lnk', role: 'primary', optinAt: null, notificationsEnabled: true },
    });
    const r = reduce(noConsent, INITIAL_STATE, say('hola'));
    expect(r.replies[r.replies.length - 1]?.kind).toBe('buttons');
    expect(r.commands).toEqual([]);
  });
});
