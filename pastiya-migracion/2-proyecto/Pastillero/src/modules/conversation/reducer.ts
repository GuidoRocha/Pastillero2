import { findDeviceCode } from '../../shared/ids.js';
import { texts } from '../../texts/es-AR.js';
import { ALL_DAYS_MASK } from '../alarms/days.js';
import type { Alarm } from '../alarms/types.js';
import { findOverlappingAlarm } from '../alarms/validation.js';
import { normalizePhrase } from '../ai/llm/fake.js';
import { resolveReference, withGroup } from './references.js';
import {
  applyInterpretation,
  describeAlarm,
  describeDays,
  describeSpecs,
  dropUnsupportedInterval,
  expandDraft,
  isComplete,
  nextQuestion,
  resolveAmbiguousTime,
  setDays,
  WEEKDAYS_MASK,
} from './slots.js';
import {
  BUTTON,
  INITIAL_STATE,
  type ChatLinkSummary,
  type Command,
  type ConversationState,
  type Draft,
  type LlmOutput,
  type NewAlarmSpec,
  type ReducerContext,
  type ReducerEvent,
  type ReducerResult,
  type Reply,
} from './types.js';

/**
 * Reducer de la conversacion (spec §9): `reduce(ctx, state, event) -> { next, replies, commands }`.
 * Puro. El LLM no se llama desde aca: el orquestador consulta `needsInterpretation`
 * y reentra con la interpretacion dentro del evento.
 *
 * Los comandos con escritura salen solo de `confirming` (Si), de la vinculacion y
 * de BAJA/ALTA. Nada se escribe sin un boton o una palabra explicita de la persona.
 *
 * Re-ask idempotente (ADR 0021): en un paso con pregunta pendiente, una entrada que
 * no se entiende (LLM caido, confianza baja, boton que no corresponde, "?", "hola")
 * vuelve a hacer exactamente la misma pregunta, reconstruida desde el estado.
 */

const OPT_OUT_WORDS = new Set(['baja', 'stop']);
const OPT_IN_WORDS = new Set(['alta']);
const CANCEL_WORDS = new Set(['cancelar', 'cancela', 'dejalo', 'deja', 'olvidalo']);
const ACCEPT_WORDS = new Set(['acepto', 'si acepto', 'ok acepto']);
const HELP_WORDS = new Set(['ayuda', 'help', 'menu']);
const REASK_WORDS = new Set([
  '?',
  'hola',
  'hola?',
  'buenas',
  'buen dia',
  'buenos dias',
  'buenas tardes',
  'buenas noches',
  'que',
  'como',
  'eh',
  // "/start" de Telegram (el boton "Iniciar" al abrir el bot por primera vez): normalizePhrase
  // lo deja en "start". Antes contestaba "codigo invalido" (28/10, para la demo en vivo).
  'start',
]);
// Varios pastilleros por chat (ADR 0029): palabras fijas, nunca el LLM.
const SWITCH_WORDS = new Set([
  'cambiar pastillero',
  'cambiar de pastillero',
  'mis pastilleros',
  'otro pastillero',
  'elegir pastillero',
]);
const UNLINK_WORDS = new Set([
  'desvincular',
  'desvincularme',
  'desvincular pastillero',
  'desvincularme del pastillero',
]);
/** Deep link de Telegram: "/start PBTKW37M" (ADR 0029). */
const START_COMMAND = /^\/start(?:@\w+)?\s+/i;
/** Pasos sin borrador abierto: ahi tambien vale el codigo sin el PB adelante. */
const STEPS_FOR_BARE_CODE = new Set(['idle', 'menu']);

const MAX_LIST_ROWS_PRIMARY = 5;
const MAX_LIST_ROWS_CAREGIVER = 10;

const text = (t: string): Reply => ({ kind: 'text', text: t });
const result = (
  next: ConversationState,
  replies: readonly Reply[],
  commands: readonly Command[] = [],
): ReducerResult => ({ next, replies, commands });

function keyword(raw: string): string {
  return normalizePhrase(raw);
}

function isReask(raw: string): boolean {
  const word = keyword(raw);
  return word === '' || REASK_WORDS.has(word);
}

/** El orquestador llama al LLM solo cuando esto es true. */
export function needsInterpretation(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): boolean {
  if (event.kind !== 'text') return false;
  if (ctx.link === null) return false;
  if (linkTextCommand(ctx, state, event.text) !== null) return false;
  if (ctx.link.optinAt === null) return false;
  const word = keyword(event.text);
  if (
    OPT_OUT_WORDS.has(word) ||
    OPT_IN_WORDS.has(word) ||
    CANCEL_WORDS.has(word) ||
    HELP_WORDS.has(word) ||
    isReask(event.text)
  ) {
    return false;
  }
  if (
    state.step === 'awaiting_button' ||
    state.step === 'awaiting_role' ||
    state.step === 'awaiting_consent' ||
    state.step === 'correcting'
  ) {
    return false;
  }
  return true;
}

export function reduce(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  if (event.kind === 'audio_failed') return result(state, [text(texts.bot.audioFailed)]);
  if (event.kind === 'expired') {
    return state.draft === null
      ? result(state, [])
      : result(INITIAL_STATE, [text(texts.bot.expired)]);
  }

  if (ctx.link === null) return reduceUnlinked(state, event);

  // Vincular otro, cambiar, desvincular y BAJA/ALTA (ADR 0029): sin prefijo de codigo.
  const managed = reduceLinkManagement(ctx, state, event);
  if (managed !== null) return managed;

  // Con varios pastilleros, todo lo que habla de alarmas dice de cual (ADR 0029).
  return tagWithDevice(ctx, reduceForLink(ctx, state, event));
}

function reduceForLink(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  if (ctx.link === null) return reduceUnlinked(state, event);
  if (ctx.link.optinAt === null) return reduceConsent(ctx, state, event);

  // Palabras clave que valen en cualquier paso. BAJA / STOP / ALTA (spec §8) ya se
  // atendieron en reduceLinkManagement.
  if (event.kind === 'text') {
    const word = keyword(event.text);
    if (CANCEL_WORDS.has(word)) {
      // "Cancelar" cancela el borrador abierto; sin borrador, muestra el menu. La baja es solo BAJA/STOP.
      return state.draft !== null
        ? result(INITIAL_STATE, [text(texts.bot.cancelled)])
        : showMenu(state, texts.bot.menu);
    }
    if (HELP_WORDS.has(word)) return showMenu(state, texts.bot.help);
    if (isReask(event.text)) {
      const again = repeatQuestion(ctx, state);
      return again !== null ? result(state, [again]) : showMenu(state, texts.bot.help);
    }
  }

  switch (state.step) {
    case 'menu':
      return reduceMenu(ctx, state, event);
    case 'collecting':
      return reduceCollecting(ctx, state, event);
    case 'confirming':
      return reduceConfirming(ctx, state, event);
    case 'correcting':
      return reduceCorrecting(ctx, state, event);
    case 'choosing_reference':
      return reduceChoosing(ctx, state, event);
    default:
      return reduceIdle(ctx, state, event);
  }
}

// --- re-ask idempotente -----------------------------------------------------------

/**
 * La pregunta pendiente del paso actual, reconstruida desde el estado. Si la
 * respuesta anterior se perdio (el proceso se cayo despues del commit), cualquier
 * entrada que no se entienda vuelve a hacer exactamente la misma pregunta.
 */
export function repeatQuestion(ctx: ReducerContext, state: ConversationState): Reply | null {
  const draft = state.draft;
  switch (state.step) {
    case 'collecting': {
      const question = nextQuestion(draft ?? { action: 'create' });
      if (question === null) return null;
      if (question.field === 'hora' && draft?.hint === 'relative_time') {
        return text(texts.bot.askTimeRelative);
      }
      if (question.field === 'dias' && draft?.hint === 'days_other') {
        return text(texts.bot.askDaysOther);
      }
      return question.reply;
    }
    case 'correcting':
      return correctingReply();
    case 'menu':
      return menuReply(texts.bot.menu);
    case 'awaiting_consent':
      return consentReply();
    case 'awaiting_code':
      return text(texts.bot.askCode);
    case 'awaiting_button':
      return text(texts.bot.askButtonAgain);
    case 'awaiting_role':
      return draft?.pairingCode !== undefined
        ? roleReply(draft.pairingCode)
        : text(texts.bot.askCode);
    case 'choosing_reference': {
      if (draft === null) return null;
      const pool = ctx.alarms.filter(
        (a) => a.active && (draft.candidateLocalIds?.includes(a.localId) ?? true),
      );
      return chooseAlarm(ctx, state, draft, texts.bot.chooseWhich, pool).replies[0] ?? null;
    }
    case 'confirming': {
      if (draft === null) return null;
      if (draft.mergeIntoLocalId !== undefined) {
        const existing = ctx.alarms.find((a) => a.localId === draft.mergeIntoLocalId);
        return mergeOffer(existing?.localTime ?? '', existing?.pillLabel ?? '');
      }
      if (draft.action === 'create') {
        const summary = describeSpecs(expandDraft(draft, ctx.periodCutoffHour));
        return confirm(state, texts.bot.confirmCreate({ summary })).replies[0] ?? null;
      }
      if (draft.action === 'delete') {
        const targets = ctx.alarms.filter((a) => draft.targetLocalIds?.includes(a.localId));
        const summary = targets.map(describeAlarm).join(texts.listSeparator);
        const question =
          targets.length === 1
            ? texts.bot.confirmDelete({ summary })
            : texts.bot.confirmDeleteMany({ count: targets.length, summary });
        return confirm(state, question).replies[0] ?? null;
      }
      return confirmUpdate(ctx, state, draft).replies[0] ?? null;
    }
    default:
      return null;
  }
}

/** Repite la pregunta pendiente con un "no te entendi" adelante; si no hay pregunta, menu. */
function reask(ctx: ReducerContext, state: ConversationState): ReducerResult {
  const again = repeatQuestion(ctx, state);
  if (again === null) return showMenu(state, texts.bot.didntUnderstand);
  return result(state, [text(texts.bot.didntUnderstandRepeat), again]);
}

function consentReply(): Reply {
  return {
    kind: 'buttons',
    text: texts.bot.consent,
    buttons: [
      { id: BUTTON.consentAccept, title: texts.bot.consentAccept },
      { id: BUTTON.consentReject, title: texts.bot.consentReject },
    ],
  };
}

function roleReply(code: string): Reply {
  return {
    kind: 'buttons',
    text: texts.bot.askRole,
    buttons: [
      { id: `${BUTTON.rolePrimary}:${code}`, title: texts.bot.rolePrimary },
      { id: `${BUTTON.roleCaregiver}:${code}`, title: texts.bot.roleCaregiver },
    ],
  };
}

function mergeOffer(time: string, pill: string): Reply {
  return {
    kind: 'buttons',
    text: texts.bot.overlapOffer({ time, pill }),
    buttons: [
      { id: BUTTON.merge, title: texts.bot.mergeYes },
      { id: BUTTON.cancel, title: texts.bot.cancel },
    ],
  };
}

// --- vinculacion ---------------------------------------------------------------

function reduceUnlinked(state: ConversationState, event: ReducerEvent): ReducerResult {
  if (
    event.kind === 'button' &&
    (event.payload.startsWith(`${BUTTON.rolePrimary}:`) ||
      event.payload.startsWith(`${BUTTON.roleCaregiver}:`))
  ) {
    const [, role, code] = event.payload.split(':') as [string, 'primary' | 'caregiver', string];
    return result(
      { ...state, step: 'awaiting_button' },
      [],
      [{ kind: 'start_pairing', code, role }],
    );
  }
  if (event.kind !== 'text') {
    return result(state, [
      state.step === 'awaiting_button' ? text(texts.bot.askButtonAgain) : text(texts.bot.askCode),
    ]);
  }
  if (isReask(event.text)) {
    return result(state, [
      state.step === 'awaiting_button' ? text(texts.bot.askButtonAgain) : text(texts.bot.askCode),
    ]);
  }

  // Codigo tolerante: "pb tkw37m", "TKW37M", "/start PBTKW37M" (ADR 0029).
  const found = codeInText(event.text);
  if (found === null) {
    return state.step === 'awaiting_button'
      ? result(state, [text(texts.bot.askButtonAgain)])
      : result({ ...state, step: 'awaiting_code' }, [text(texts.bot.codeInvalid)]);
  }
  // El resultado real (codigo desconocido, pastillero lleno, preguntar rol) lo decide el comando.
  return result(
    { ...state, step: 'awaiting_button' },
    [],
    [{ kind: 'start_pairing', code: found.code, role: null }],
  );
}

/** El codigo de pastillero de un mensaje, si lo hay. El deep link de Telegram cuenta como explicito. */
function codeInText(raw: string): { code: string; explicit: boolean } | null {
  const start = START_COMMAND.exec(raw.trim());
  if (start === null) return findDeviceCode(raw);
  const found = findDeviceCode(raw.trim().slice(start[0].length));
  return found === null ? null : { code: found.code, explicit: true };
}

// --- varios pastilleros por chat y desvincular (ADR 0029) ----------------------------

type LinkTextCommand = 'switch' | 'unlink' | 'opt_out' | 'opt_in' | 'code';

function chatLinksOf(ctx: ReducerContext): readonly ChatLinkSummary[] {
  return ctx.chatLinks ?? [];
}

/** El codigo del pastillero del que se esta hablando; null si el contexto no trae los links del chat. */
function currentCode(ctx: ReducerContext): string | null {
  const id = ctx.link?.id;
  return chatLinksOf(ctx).find((l) => l.id === id)?.deviceCode ?? null;
}

/**
 * Texto de un chat vinculado que no pasa por el LLM: palabras fijas y codigos. Lo usa
 * tambien `needsInterpretation`, asi el LLM nunca se llama para esto.
 */
function linkTextCommand(
  ctx: ReducerContext,
  state: ConversationState,
  raw: string,
): LinkTextCommand | null {
  if (ctx.link === null) return null;
  const word = keyword(raw);
  const multi = chatLinksOf(ctx).length > 1;
  // BAJA/ALTA: como siempre con consentimiento; sin el, solo si hay otros pastilleros en el chat
  // (esos si mandan avisos, y la baja se respeta siempre).
  if (ctx.link.optinAt !== null || multi) {
    if (OPT_OUT_WORDS.has(word)) return 'opt_out';
    if (OPT_IN_WORDS.has(word)) return 'opt_in';
  }
  if (currentCode(ctx) !== null) {
    if (SWITCH_WORDS.has(word)) return 'switch';
    if (UNLINK_WORDS.has(word)) return 'unlink';
  }
  const found = codeInText(raw);
  if (found !== null && (found.explicit || STEPS_FOR_BARE_CODE.has(state.step))) return 'code';
  return null;
}

function reduceLinkManagement(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult | null {
  if (ctx.link === null) return null;
  const links = chatLinksOf(ctx);
  const code = currentCode(ctx);

  if (event.kind === 'button' || event.kind === 'list') {
    const payload = event.payload;
    // Rol al vincular otro pastillero desde un chat que ya tiene uno.
    if (
      payload.startsWith(`${BUTTON.rolePrimary}:`) ||
      payload.startsWith(`${BUTTON.roleCaregiver}:`)
    ) {
      const [, role, pairingCode] = payload.split(':') as [string, 'primary' | 'caregiver', string];
      return result(state, [], [{ kind: 'start_pairing', code: pairingCode, role }]);
    }
    if (payload.startsWith(BUTTON.selectLink)) {
      const target = links.find((l) => l.id === payload.slice(BUTTON.selectLink.length));
      if (target === undefined) return result(state, [text(texts.bot.deviceGone)]);
      const reply = text(texts.bot.switched({ code: target.deviceCode }));
      if (target.id === ctx.link.id) return result(state, [reply]);
      // El borrador del pastillero anterior se descarta: el estado se guarda en ese link.
      return result(INITIAL_STATE, [reply], [{ kind: 'select_link', linkId: target.id }]);
    }
    if (payload.startsWith(BUTTON.unlinkYes)) {
      const target = links.find((l) => l.id === payload.slice(BUTTON.unlinkYes.length));
      if (target === undefined) return result(state, [text(texts.bot.deviceGone)]);
      // La respuesta la arma el comando: sabe que links le quedan al chat.
      return result(INITIAL_STATE, [], [{ kind: 'unlink', linkId: target.id }]);
    }
    if (payload === BUTTON.unlinkNo && code !== null) {
      return result(state, [text(texts.bot.unlinkKept({ code }))]);
    }
    return null;
  }
  if (event.kind !== 'text') return null;

  switch (linkTextCommand(ctx, state, event.text)) {
    case 'opt_out':
      return result(
        INITIAL_STATE,
        [text(texts.bot.optedOut)],
        [{ kind: 'set_notifications', enabled: false }],
      );
    case 'opt_in':
      return result(
        INITIAL_STATE,
        [text(texts.bot.optedIn)],
        [{ kind: 'set_notifications', enabled: true }],
      );
    case 'switch': {
      if (code === null) return null;
      if (links.length < 2) return result(state, [text(texts.bot.onlyOneDevice({ code }))]);
      return result(state, [
        {
          kind: 'list',
          text: texts.bot.chooseDevice,
          rows: links.slice(0, MAX_LIST_ROWS_CAREGIVER).map((l) => ({
            id: `${BUTTON.selectLink}${l.id}`,
            title:
              l.id === ctx.link?.id
                ? texts.bot.deviceRowCurrent({ code: l.deviceCode })
                : l.deviceCode,
          })),
        },
      ]);
    }
    case 'unlink':
      if (code === null) return null;
      return result(state, [
        {
          kind: 'buttons',
          text: texts.bot.unlinkConfirm({ code }),
          buttons: [
            { id: `${BUTTON.unlinkYes}${ctx.link.id}`, title: texts.bot.unlinkYes },
            { id: BUTTON.unlinkNo, title: texts.bot.unlinkNo },
          ],
        },
      ]);
    case 'code': {
      const found = codeInText(event.text);
      if (found === null) return null;
      // Mismo camino que un chat sin vincular: boton del pastillero en 10 minutos (spec §9).
      // El estado de este link no cambia: la vinculacion nueva vive en `pairing`.
      return result(state, [], [{ kind: 'start_pairing', code: found.code, role: null }]);
    }
    case null:
      return null;
  }
}

/** Prefijo "PB-XXXXXX: " en cada respuesta cuando el chat tiene mas de un pastillero. */
function tagWithDevice(ctx: ReducerContext, outcome: ReducerResult): ReducerResult {
  const code = currentCode(ctx);
  if (code === null || chatLinksOf(ctx).length < 2) return outcome;
  return {
    ...outcome,
    replies: outcome.replies.map((reply) => ({
      ...reply,
      text: texts.deviceTag({ code, text: reply.text }),
    })),
  };
}

function reduceConsent(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  // Con otro pastillero en el chat, se dice como volver a el (ADR 0029).
  const multi = chatLinksOf(ctx).length > 1;
  if (event.kind === 'button' && event.payload === BUTTON.consentAccept) {
    return result(INITIAL_STATE, [text(texts.bot.welcome)], [{ kind: 'accept_consent' }]);
  }
  if (event.kind === 'button' && event.payload === BUTTON.consentReject) {
    return result(
      INITIAL_STATE,
      [text(multi ? texts.bot.consentRejectedMulti : texts.bot.consentRejected)],
      [{ kind: 'reject_consent' }],
    );
  }
  if (event.kind === 'text' && ACCEPT_WORDS.has(keyword(event.text))) {
    return result(INITIAL_STATE, [text(texts.bot.welcome)], [{ kind: 'accept_consent' }]);
  }
  return result({ ...state, step: 'awaiting_consent' }, [
    text(multi ? texts.bot.pendingConsentMulti : texts.bot.pendingConsent),
    consentReply(),
  ]);
}

// --- menu y fallback ------------------------------------------------------------

function menuReply(intro: string): Reply {
  return {
    kind: 'list',
    text: intro,
    rows: [
      { id: BUTTON.menuCreate, title: texts.bot.menuCreate },
      { id: BUTTON.menuList, title: texts.bot.menuList },
      { id: BUTTON.menuUpdate, title: texts.bot.menuUpdate },
      { id: BUTTON.menuDelete, title: texts.bot.menuDelete },
      { id: BUTTON.menuHelp, title: texts.bot.menuHelp },
    ],
  };
}

function showMenu(state: ConversationState, intro: string): ReducerResult {
  return result({ ...state, step: 'menu', draft: null, lastField: null, invalidCount: 0 }, [
    menuReply(intro),
  ]);
}

function reduceMenu(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  const payload = event.kind === 'list' || event.kind === 'button' ? event.payload : null;
  switch (payload) {
    case BUTTON.menuCreate:
      return askNext({ ...state, draft: { action: 'create' } });
    case BUTTON.menuList:
      return result(INITIAL_STATE, [listReply(ctx.alarms)]);
    case BUTTON.menuUpdate:
      return chooseAlarm(ctx, state, { action: 'update' }, texts.bot.chooseWhich);
    case BUTTON.menuDelete:
      return chooseAlarm(ctx, state, { action: 'delete' }, texts.bot.chooseWhich);
    case BUTTON.menuHelp:
      return result(INITIAL_STATE, [text(texts.bot.help)]);
    default:
      // Texto libre en el menu: se interpreta igual que en idle.
      return event.kind === 'text'
        ? reduceIdle(ctx, { ...state, step: 'idle' }, event)
        : reask(ctx, state);
  }
}

function listReply(alarms: readonly Alarm[]): Reply {
  const active = alarms
    .filter((a) => a.active)
    .sort((a, b) => a.localTime.localeCompare(b.localTime));
  if (active.length === 0) return text(texts.bot.noAlarms);
  const lines = active.map((a) =>
    texts.bot.listLine({ time: a.localTime, pill: a.pillLabel, days: describeDays(a.daysOfWeek) }),
  );
  return text(`${texts.bot.listHeader}\n${lines.join('\n')}`);
}

// --- idle: interpretar ------------------------------------------------------------

function reduceIdle(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  if (event.kind === 'list' || event.kind === 'button') {
    return result(state, [text(texts.bot.nothingPending)]);
  }
  if (event.kind !== 'text') return result(state, []);
  const output = event.interpretation;
  if (output === undefined || output === 'unavailable')
    return showMenu(state, texts.bot.didntUnderstand);
  if (output.confianza < ctx.llmMinConfidence) return showMenu(state, texts.bot.didntUnderstand);

  switch (output.intencion) {
    case 'crear_alarma':
      return proceed(
        ctx,
        { ...state, draft: applyInterpretation({ action: 'create' }, output) },
        output,
      );
    case 'listar_alarmas':
      return result(INITIAL_STATE, [listReply(ctx.alarms)]);
    case 'ayuda':
      return showMenu(state, texts.bot.help);
    case 'fuera_de_alcance':
      return result(INITIAL_STATE, [text(texts.bot.outOfScope)]);
    case 'confirmar':
    case 'cancelar':
      return result(INITIAL_STATE, [text(texts.bot.nothingPending)]);
    case 'modificar_alarma':
    case 'eliminar_alarma': {
      const action = output.intencion === 'modificar_alarma' ? 'update' : 'delete';
      const base: Draft = applyInterpretation({ action }, output);
      const reference = output.campos.referencia_alarma;
      const candidates = reference === null ? [] : resolveReference(ctx.alarms, reference);
      // Una sola alarma, o un grupo "cada X h" entero (se edita y borra junto, spec §5): sin elegir.
      const firstGroup = candidates[0]?.groupId ?? null;
      const sameGroup = firstGroup !== null && candidates.every((a) => a.groupId === firstGroup);
      if (candidates.length === 1 || sameGroup) {
        const chosen = candidates[0] as Alarm;
        return withTarget(ctx, state, base, withGroup(ctx.alarms, chosen));
      }
      return chooseAlarm(
        ctx,
        state,
        base,
        candidates.length === 0 ? texts.bot.noMatch : texts.bot.chooseWhich,
        candidates,
      );
    }
  }
}

function chooseAlarm(
  ctx: ReducerContext,
  state: ConversationState,
  draft: Draft,
  intro: string,
  candidates?: readonly Alarm[],
): ReducerResult {
  const source: readonly Alarm[] =
    candidates !== undefined && candidates.length > 0
      ? candidates
      : ctx.alarms.filter((a) => a.active);
  const pool = [...source].sort((a, b) => a.localTime.localeCompare(b.localTime));
  if (pool.length === 0) return result(INITIAL_STATE, [text(texts.bot.noAlarms)]);
  const max = ctx.link?.role === 'caregiver' ? MAX_LIST_ROWS_CAREGIVER : MAX_LIST_ROWS_PRIMARY;
  // Un grupo "cada X h" se muestra una vez, por su primera toma.
  const seenGroups = new Set<string>();
  const rows = pool
    .filter((a) => {
      if (a.groupId === null) return true;
      if (seenGroups.has(a.groupId)) return false;
      seenGroups.add(a.groupId);
      return true;
    })
    .slice(0, max)
    .map((a) => ({
      id: `${BUTTON.alarm}${a.localId}`,
      title: `${a.localTime} ${a.pillLabel}`.slice(0, 24),
      description: describeDays(a.daysOfWeek),
    }));
  return result(
    {
      ...state,
      step: 'choosing_reference',
      draft: { ...draft, candidateLocalIds: pool.map((a) => a.localId) },
    },
    [{ kind: 'list', text: intro, rows }],
  );
}

function reduceChoosing(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  const payload = event.kind === 'list' || event.kind === 'button' ? event.payload : null;
  if (payload === null || !payload.startsWith(BUTTON.alarm) || state.draft === null) {
    const output = event.kind === 'text' ? event.interpretation : undefined;
    const usable =
      output !== undefined && output !== 'unavailable' && output.confianza >= ctx.llmMinConfidence;
    // Texto que se entiende: la persona cambio de idea, se interpreta desde cero.
    if (event.kind === 'text' && usable) {
      return reduceIdle(ctx, { ...state, step: 'idle', draft: null }, event);
    }
    return reask(ctx, state);
  }
  const localId = Number(payload.slice(BUTTON.alarm.length));
  const chosen = ctx.alarms.find((a) => a.localId === localId && a.active);
  if (chosen === undefined) return result(INITIAL_STATE, [text(texts.bot.noAlarms)]);
  return withTarget(ctx, state, state.draft, withGroup(ctx.alarms, chosen));
}

/** Ya se sabe sobre que alarma(s) se actua: confirmar el borrado, o completar/confirmar el cambio. */
function withTarget(
  ctx: ReducerContext,
  state: ConversationState,
  draft: Draft,
  targets: readonly Alarm[],
): ReducerResult {
  const targetLocalIds = targets.map((a) => a.localId);
  const next: Draft = { ...draft, targetLocalIds };
  if (draft.action === 'delete') {
    const summary = targets.map(describeAlarm).join(texts.listSeparator);
    return confirm(
      { ...state, draft: next },
      targets.length === 1
        ? texts.bot.confirmDelete({ summary })
        : texts.bot.confirmDeleteMany({ count: targets.length, summary }),
    );
  }
  // update: si ya trae algun campo, se confirma; si no, se pregunta la hora.
  if (next.time !== undefined || next.days !== undefined || next.pill !== undefined) {
    if (next.timeAmbiguous === true) return askNext({ ...state, draft: next });
    return confirmUpdate(ctx, state, next);
  }
  return askNext({ ...state, draft: next });
}

function confirmUpdate(ctx: ReducerContext, state: ConversationState, draft: Draft): ReducerResult {
  const targets = ctx.alarms.filter((a) => draft.targetLocalIds?.includes(a.localId));
  const first = targets[0];
  if (first === undefined) return result(INITIAL_STATE, [text(texts.bot.noAlarms)]);
  const preview = {
    localTime: draft.time ?? first.localTime,
    pillLabel: draft.pill ?? first.pillLabel,
    daysOfWeek: draft.days ?? first.daysOfWeek,
  };
  return confirm({ ...state, draft }, texts.bot.confirmUpdate({ summary: describeAlarm(preview) }));
}

// --- collecting: slot filling -----------------------------------------------------------

function reduceCollecting(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  const draft = state.draft ?? { action: 'create' as const };
  if (event.kind === 'button') {
    if (event.payload === BUTTON.morning || event.payload === BUTTON.night) {
      return proceed(ctx, {
        ...state,
        draft: resolveAmbiguousTime(draft, event.payload === BUTTON.morning ? 'am' : 'pm'),
      });
    }
    if (event.payload === BUTTON.daysAll)
      return proceed(ctx, { ...state, draft: setDays(draft, ALL_DAYS_MASK) });
    if (event.payload === BUTTON.daysWeekdays) {
      return proceed(ctx, { ...state, draft: setDays(draft, WEEKDAYS_MASK) });
    }
    if (event.payload === BUTTON.daysOther) {
      return result({ ...state, draft: { ...draft, hint: 'days_other' }, lastField: 'dias' }, [
        text(texts.bot.askDaysOther),
      ]);
    }
    if (event.payload === BUTTON.cancel) return result(INITIAL_STATE, [text(texts.bot.cancelled)]);
    return reask(ctx, state);
  }
  if (event.kind === 'list') return reask(ctx, state);
  if (event.kind !== 'text') return result(state, []);

  const output = event.interpretation;
  if (output === undefined || output === 'unavailable' || output.confianza < ctx.llmMinConfidence) {
    return reask(ctx, state);
  }
  if (output.intencion === 'cancelar') return result(INITIAL_STATE, [text(texts.bot.cancelled)]);
  if (output.intencion === 'fuera_de_alcance') {
    const question = nextQuestion(draft);
    return result(state, [
      text(texts.bot.outOfScope),
      ...(question !== null ? [question.reply] : []),
    ]);
  }
  return proceed(ctx, { ...state, draft: applyInterpretation(draft, output) }, output);
}

/** Con el borrador actualizado: pedir lo que falta o pasar a confirmar. */
function proceed(ctx: ReducerContext, state: ConversationState, output?: LlmOutput): ReducerResult {
  let draft = state.draft ?? { action: 'create' as const };

  const dropped = dropUnsupportedInterval(draft);
  if (dropped.unsupported !== null) {
    return result({ ...state, step: 'collecting', draft: dropped.draft, lastField: 'hora' }, [
      text(texts.bot.unsupportedInterval({ hours: dropped.unsupported })),
    ]);
  }
  draft = dropped.draft;

  if (draft.frequency === 'dia_por_medio') {
    const { frequency: _f, days: _d, ...rest } = draft;
    return result({ ...state, step: 'collecting', draft: rest, lastField: 'dias' }, [
      text(texts.bot.everyOtherDayUnsupported),
    ]);
  }

  // "a la noche" / "despues del almuerzo": el modelo marca hora como faltante sin valor.
  const relative =
    output?.faltantes.includes('hora') === true &&
    draft.time === undefined &&
    draft.intervalHours === undefined;
  if (relative && draft.action === 'create') {
    return result(
      {
        ...state,
        step: 'collecting',
        draft: { ...draft, hint: 'relative_time' },
        lastField: 'hora',
      },
      [text(texts.bot.askTimeRelative)],
    );
  }

  if (draft.action !== 'create') {
    if (draft.targetLocalIds === undefined) return askNext({ ...state, draft });
    if (draft.timeAmbiguous === true) return askNext({ ...state, draft });
    return confirmUpdate(ctx, state, draft);
  }

  if (!isComplete(draft)) return askNext({ ...state, draft });

  const specs = expandDraft(draft, ctx.periodCutoffHour);
  const overlap = specs
    .map((spec) =>
      findOverlappingAlarm(ctx.alarms, { localTime: spec.time, daysOfWeek: spec.days }),
    )
    .find((a) => a !== undefined);
  if (overlap !== undefined && draft.mergeIntoLocalId === undefined) {
    const existing = ctx.alarms.find((a) => a.localId === overlap.localId);
    return result(
      { ...state, step: 'confirming', draft: { ...draft, mergeIntoLocalId: overlap.localId } },
      [mergeOffer(existing?.localTime ?? '', existing?.pillLabel ?? '')],
    );
  }

  return confirm({ ...state, draft }, texts.bot.confirmCreate({ summary: describeSpecs(specs) }));
}

function askNext(state: ConversationState): ReducerResult {
  const draft = state.draft ?? { action: 'create' as const };
  const question = nextQuestion(draft);
  if (question === null) return result({ ...state, step: 'collecting', draft }, []);
  return result({ ...state, step: 'collecting', draft, lastField: question.field }, [
    question.reply,
  ]);
}

function confirm(state: ConversationState, summary: string): ReducerResult {
  return result({ ...state, step: 'confirming', lastField: null }, [
    {
      kind: 'buttons',
      text: summary,
      buttons: [
        { id: BUTTON.yes, title: texts.bot.yes },
        { id: BUTTON.fix, title: texts.bot.fix },
        { id: BUTTON.cancel, title: texts.bot.cancel },
      ],
    },
  ]);
}

// --- confirming / correcting ------------------------------------------------------------

function reduceConfirming(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  const draft = state.draft;
  if (draft === null) return result(INITIAL_STATE, [text(texts.bot.nothingPending)]);

  const interpretation = event.kind === 'text' ? event.interpretation : undefined;
  const decision =
    event.kind === 'button' || event.kind === 'list'
      ? event.payload
      : interpretation !== undefined && interpretation !== 'unavailable'
        ? interpretation.intencion === 'confirmar'
          ? BUTTON.yes
          : interpretation.intencion === 'cancelar'
            ? BUTTON.cancel
            : null
        : null;

  if (decision === BUTTON.cancel) return result(INITIAL_STATE, [text(texts.bot.cancelled)]);
  if (decision === BUTTON.fix) return result({ ...state, step: 'correcting' }, [correctingReply()]);

  if (decision === BUTTON.merge && draft.mergeIntoLocalId !== undefined) {
    const existing = ctx.alarms.find((a) => a.localId === draft.mergeIntoLocalId);
    const merged = texts.bot.joinPills({
      existing: existing?.pillLabel ?? '',
      extra: draft.pill ?? '',
    });
    return result(
      INITIAL_STATE,
      [text(texts.bot.merged({ time: existing?.localTime ?? '', pill: merged }))],
      [{ kind: 'merge_label', localId: draft.mergeIntoLocalId, extraPill: draft.pill ?? '' }],
    );
  }

  if (decision === BUTTON.yes) {
    if (draft.mergeIntoLocalId !== undefined) {
      // "Si" sobre la oferta de sumar equivale a sumar.
      return reduceConfirming(ctx, state, { kind: 'button', payload: BUTTON.merge });
    }
    return commit(ctx, draft);
  }

  // Texto libre en la confirmacion: es una correccion. Se aplica y se vuelve a confirmar.
  if (
    event.kind === 'text' &&
    interpretation !== undefined &&
    interpretation !== 'unavailable' &&
    interpretation.confianza >= ctx.llmMinConfidence
  ) {
    const { mergeIntoLocalId: _m, ...rest } = draft;
    return proceed(
      ctx,
      { ...state, draft: applyInterpretation(rest, interpretation) },
      interpretation,
    );
  }
  return reask(ctx, state);
}

function commit(ctx: ReducerContext, draft: Draft): ReducerResult {
  switch (draft.action) {
    case 'create': {
      const specs: NewAlarmSpec[] = expandDraft(draft, ctx.periodCutoffHour);
      const reply =
        specs.length > 1 ? texts.bot.savedMany({ count: specs.length }) : texts.bot.saved;
      return result(
        INITIAL_STATE,
        [text(reply)],
        [{ kind: 'create_alarms', alarms: specs, grouped: specs.length > 1 }],
      );
    }
    case 'delete':
      return result(
        INITIAL_STATE,
        [text(texts.bot.deleted)],
        [{ kind: 'delete_alarms', localIds: draft.targetLocalIds ?? [] }],
      );
    case 'update': {
      const patch: Partial<NewAlarmSpec> = {
        ...(draft.time !== undefined ? { time: draft.time } : {}),
        ...(draft.days !== undefined ? { days: draft.days } : {}),
        ...(draft.pill !== undefined ? { pill: draft.pill } : {}),
      };
      return result(
        INITIAL_STATE,
        [text(texts.bot.updated)],
        [{ kind: 'update_alarm', localIds: draft.targetLocalIds ?? [], patch }],
      );
    }
  }
}

function correctingReply(): Reply {
  return {
    kind: 'buttons',
    text: texts.bot.correctWhich,
    buttons: [
      { id: BUTTON.fixTime, title: texts.bot.fixTime },
      { id: BUTTON.fixDays, title: texts.bot.fixDays },
      { id: BUTTON.fixPill, title: texts.bot.fixPill },
    ],
  };
}

function reduceCorrecting(
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
): ReducerResult {
  const draft = state.draft;
  if (draft === null) return result(INITIAL_STATE, [text(texts.bot.nothingPending)]);
  const payload = event.kind === 'button' || event.kind === 'list' ? event.payload : null;
  const { mergeIntoLocalId: _m, ...base } = draft;
  switch (payload) {
    case BUTTON.fixTime: {
      const { time: _t, firstDoseTime: _f, timeAmbiguous: _a, ...rest } = base;
      return askNext({ ...state, draft: rest });
    }
    case BUTTON.fixDays: {
      const { days: _d, ...rest } = base;
      return askNext({ ...state, draft: rest });
    }
    case BUTTON.fixPill: {
      const { pill: _p, ...rest } = base;
      return askNext({ ...state, draft: rest });
    }
    case BUTTON.cancel:
      return result(INITIAL_STATE, [text(texts.bot.cancelled)]);
    default:
      return reask(ctx, state);
  }
}
