import type { PrismaClient } from '@prisma/client';
import type { Config } from '../../config.js';
import { describeError } from '../../shared/errors.js';
import type { DomainEventBus } from '../../shared/events.js';
import type { JobQueue } from '../../shared/jobs.js';
import type { Logger } from '../../shared/logger.js';
import { maskExternalId } from '../../shared/mask.js';
import type { Tx } from '../../shared/prisma.js';
import { HOUR_MS, minutesToMs, type Clock } from '../../shared/time.js';
import { CONSENT_TEXT_VERSION, texts } from '../../texts/es-AR.js';
import type { AiClients } from '../ai/index.js';
import { LlmUnavailableError } from '../ai/llm/client.js';
import { STT_MAX_SECONDS } from '../ai/stt/client.js';
import { wavDurationSeconds } from '../ai/audio.js';
import type { PromptContext } from '../ai/prompts/system.es-AR.js';
import { weekdayToDia } from '../ai/contract.js';
import { daysFromMask } from '../alarms/days.js';
import type { Alarm } from '../alarms/types.js';
import {
  isOutsideWindowError,
  type ChannelAdapter,
  type LinkRef,
  type NormalizedInbound,
} from '../channels/adapter.js';
import { localDay } from '../../shared/time.js';
import type { ChannelRegistry } from '../channels/registry.js';
import type { DeviceRecord } from '../devices/repository.js';
import { PrismaDeviceRepository } from '../devices/repository.js';
import { tagForChat, type Outbox } from '../notifications/outbox.js';
import type { OccurrenceDeps } from '../occurrences/service.js';
import { executeCommand, type CommandOutcome } from './commands.js';
import { needsInterpretation, reduce } from './reducer.js';
import { decideUnlinkedRate, RATE_LIMITED, RATE_LIMITED_NOTICE, windowStart } from './spam.js';
import {
  PrismaConversationRepository,
  type ChannelName,
  type ChatLinkRow,
  type LinkRow,
  type UsageCounters,
} from './repository.js';
import {
  BUTTON,
  INITIAL_STATE,
  UNLINKED_STATE,
  type ConversationState,
  type ReducerContext,
  type ReducerEvent,
  type Reply,
} from './types.js';

/**
 * Orquestacion de la conversacion (spec §9), con el mismo patron at-least-once
 * que los eventos de dispositivo (ADR 0018):
 *
 *   webhook  -> tx: guardar inbound_message + encolar `inbound-process`; 200.
 *   worker   -> STT y LLM fuera de transaccion (son I/O lento y no escriben);
 *               tx: lock del mensaje y del link, reducer, comandos, estado,
 *               processed_at; commit; recien entonces se mandan las respuestas.
 *
 * El pairing se confirma desde el handler de `button_press` (misma transaccion
 * que el evento), no por el bus.
 */

export interface ConversationDeps {
  readonly prisma: PrismaClient;
  readonly config: Config;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly events: DomainEventBus;
  readonly jobs: JobQueue;
  readonly registry: ChannelRegistry;
  readonly ai: AiClients;
  readonly occurrences: OccurrenceDeps;
  readonly outbox: Outbox;
}

export const MAX_TEXT_CHARS = 1_000;
/** Numeros sin vincular: solo el flujo del codigo, con tope por hora (spec §9, ADR 0030). */
export { UNLINKED_MAX_PER_HOUR } from './spam.js';

// --- Entrada: guardar y encolar --------------------------------------------------------

export async function recordAndEnqueueInbound(
  deps: ConversationDeps,
  message: NormalizedInbound,
): Promise<{ duplicate: boolean; id: string | null }> {
  const now = deps.clock.now();
  return deps.prisma.$transaction(async (tx) => {
    const repo = new PrismaConversationRepository(tx);
    const link = await repo.resolveLink(message.channel, message.externalId, message.bsuid);
    const inserted = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "inbound_message" ("id", "channel", "external_chat_id", "external_message_id", "link_id", "raw", "received_at")
      VALUES (gen_random_uuid(), ${message.channel}::"Channel", ${message.externalChatId}, ${message.externalMessageId}, ${link?.id ?? null}::uuid, ${JSON.stringify(message.raw)}::jsonb, ${now})
      ON CONFLICT ("channel", "external_chat_id", "external_message_id") DO NOTHING
      RETURNING "id"
    `;
    const row = inserted[0];
    if (row === undefined) return { duplicate: true, id: null };

    if (link !== null) {
      // Ventana de 24 h y BSUID (spec §8): son del chat, valen para todos sus pastilleros (ADR 0029).
      await repo.touchChat(
        link.channel,
        link.externalId,
        now,
        message.bsuid !== undefined && message.bsuid !== link.bsuid ? message.bsuid : undefined,
      );
    }
    await deps.jobs.sendInTx(
      tx,
      'inbound-process',
      { inboundMessageId: row.id },
      { singletonKey: `inbound:${row.id}` },
    );
    return { duplicate: false, id: row.id };
  });
}

// --- Worker: procesar un mensaje ---------------------------------------------------------

export type ProcessResult = 'processed' | 'already_processed' | 'ignored';

export async function processInboundMessage(
  deps: ConversationDeps,
  inboundMessageId: string,
): Promise<ProcessResult> {
  const now = deps.clock.now();
  const peek = await deps.prisma.inboundMessage.findUnique({ where: { id: inboundMessageId } });
  if (peek === null || peek.processedAt !== null) return 'already_processed';

  const adapter = deps.registry.get(peek.channel);
  const message = adapter.parseInbound(peek.raw)[0];
  if (message === undefined) {
    await new PrismaConversationRepository(deps.prisma).markInboundProcessed(
      inboundMessageId,
      now,
      'unparseable',
    );
    return 'ignored';
  }

  const repo = new PrismaConversationRepository(deps.prisma);
  const link = await repo.resolveLink(message.channel, message.externalId, message.bsuid);
  const log = deps.logger.child({
    channel: message.channel,
    chat: maskExternalId(message.externalChatId),
    link_id: link?.id ?? null,
  });

  // Tope para numeros sin vincular (ADR 0030): cuentan solo los mensajes procesados sin
  // ningun link. El primero que se pasa recibe un aviso corto; despues, silencio.
  if (link === null) {
    // Si se desvinculo hace menos de una hora, se cuenta desde ahi (ADR 0029).
    const hourAgo = new Date(now.getTime() - HOUR_MS);
    const unlinkedAt = await repo.lastUnlinkAt(message.channel, message.externalId, hourAgo);
    const window = await repo.unlinkedWindow(
      message.channel,
      message.externalChatId,
      windowStart(now, unlinkedAt),
    );
    const decision = decideUnlinkedRate(window);
    if (decision !== 'allow') {
      log.warn(
        { counted: window.counted, notice: decision === 'notice' },
        'contacto sin vincular supero el tope por hora',
      );
      await repo.markInboundProcessed(
        inboundMessageId,
        now,
        decision === 'notice' ? RATE_LIMITED_NOTICE : RATE_LIMITED,
      );
      if (decision === 'notice') {
        await sendReplies(
          adapter,
          {
            id: 'unlinked',
            channel: message.channel,
            externalId: message.externalChatId,
            lastInboundAt: now,
          },
          [{ kind: 'text', text: texts.bot.tooManyMessages }],
          log,
        );
      }
      return 'ignored';
    }
  }

  // Fuera de la transaccion: transcripcion e interpretacion (I/O lento, sin escritura).
  const preState =
    link === null
      ? await unlinkedState(repo, message, now)
      : ((await repo.loadState(link.id)) ?? INITIAL_STATE);
  const alarms =
    link === null ? [] : await new PrismaDeviceRepository(deps.prisma).listAlarms(link.deviceId);
  const chatLinks = link === null ? [] : await repo.listChatLinks(link.channel, link.externalId);
  const ctx = buildContext(deps, link, alarms, now, chatLinks);
  const day = localDay(now, deps.config.defaultTz);
  const usage: Usage = {
    day,
    counters: link === null ? EMPTY_USAGE : await repo.loadUsage(link.id),
    llmCalls: 0,
    audioSeconds: 0,
    capped: false,
  };
  // Leido + "escribiendo..." mientras se transcribe o interpreta: la persona sabe que algo pasa.
  const slow =
    message.kind === 'audio' ||
    (message.kind === 'text' &&
      needsInterpretation(ctx, preState, { kind: 'text', text: message.text ?? '' }));
  await adapter.acknowledge?.(message, { typing: slow });
  // Telegram: "escribiendo..." renovado mientras dura la espera (ADR 0025).
  const stopTyping = slow ? adapter.startTyping?.(message) : undefined;
  let enriched: ReducerEvent;
  try {
    const event = await toReducerEvent(deps, adapter, message, usage, log);
    enriched = await enrich(deps, ctx, preState, event, alarms, usage, log);
  } finally {
    stopTyping?.();
  }

  // Transaccion: lock, reducir, ejecutar comandos, guardar estado, marcar procesado.
  const collector = deps.events.collect();
  let replies: Reply[] = [];
  let notices: NonNullable<CommandOutcome['notices']> = [];
  try {
    const outcome = await deps.prisma.$transaction(async (tx) => {
      const txRepo = new PrismaConversationRepository(tx);
      const locked = await txRepo.lockInbound(inboundMessageId);
      if (locked === null || locked.processedAt !== null) return 'already_processed' as const;
      if (link !== null)
        await tx.$executeRaw`SELECT "id" FROM "channel_link" WHERE "id" = ${link.id}::uuid FOR UPDATE`;

      const state = link === null ? preState : ((await txRepo.loadState(link.id)) ?? INITIAL_STATE);
      // El MISMO link que se bloqueo y del que se cargaron estado y alarmas: si en el medio se
      // selecciono otro pastillero del chat, este mensaje sigue siendo del que estaba (ADR 0029).
      const freshLink = link === null ? null : await txRepo.findLinkById(link.id);
      const freshChatLinks =
        freshLink === null
          ? []
          : await txRepo.listChatLinks(freshLink.channel, freshLink.externalId);
      const result = reduce(
        buildContext(deps, freshLink, alarms, now, freshChatLinks),
        state,
        enriched,
      );

      let next = result.next;
      let deletedLinkId: string | undefined;
      const pendingNotices: NonNullable<CommandOutcome['notices']>[number][] = [];
      const outcomes: CommandOutcome[] = [];
      for (const command of result.commands) {
        const executed = await executeCommand(
          {
            config: deps.config,
            clock: deps.clock,
            logger: log,
            occurrences: deps.occurrences,
            outbox: deps.outbox,
          },
          {
            tx,
            events: collector,
            link: freshLink,
            channel: message.channel,
            externalId: message.externalId,
          },
          command,
        );
        outcomes.push(executed);
        if (executed.step !== undefined) next = { ...next, step: executed.step };
        // Un comando rechazado no sigue con los demas: su error es la unica respuesta.
        if (executed.failed === true) break;
        if (executed.deletedLinkId !== undefined) deletedLinkId = executed.deletedLinkId;
        pendingNotices.push(...(executed.notices ?? []));
      }
      const out = assembleReplies(result.replies, outcomes, usage.capped);

      // Desvincular borro este link: no se le guarda estado ni consumo (ADR 0029).
      if (freshLink !== null && freshLink.id !== deletedLinkId) {
        const expiresAt = new Date(
          now.getTime() + minutesToMs(deps.config.behavior.draftExpiryMin),
        );
        await txRepo.saveState(freshLink.id, next, expiresAt);
        if (usage.llmCalls > 0 || usage.audioSeconds > 0) {
          await txRepo.bumpUsage(
            freshLink.id,
            usage.day,
            { llmCalls: usage.llmCalls, audioSeconds: usage.audioSeconds },
            expiresAt,
          );
        }
      }
      // Sin ningun link en el chat, este mensaje cuenta para el tope por hora (ADR 0030).
      await txRepo.markInboundProcessed(inboundMessageId, now, null, link === null);
      replies = out;
      notices = pendingNotices;
      return 'processed' as const;
    });
    if (outcome === 'already_processed') return outcome;
  } catch (error) {
    await repo.noteInboundFailure(inboundMessageId, describeError(error));
    throw error;
  }

  await collector.flush();
  await sendReplies(
    adapter,
    link !== null
      ? { id: link.id, channel: link.channel, externalId: link.externalId, lastInboundAt: now }
      : {
          id: 'unlinked',
          channel: message.channel,
          externalId: message.externalChatId,
          lastInboundAt: now,
        },
    replies,
    log,
  );
  // Avisos de cortesia a otros chats (ADR 0029): despues del commit, como las respuestas.
  for (const notice of notices) {
    if (!deps.registry.has(notice.link.channel)) continue;
    await sendReplies(
      deps.registry.get(notice.link.channel),
      notice.link,
      [{ kind: 'text', text: notice.text }],
      log,
    );
  }
  return 'processed';
}

/**
 * Puro (ADR 0030). El reducer arma el "Listo..." antes de que corra el comando: si un
 * comando falla (AppError), se descarta todo eso y la persona recibe solo el error. Si no,
 * el aviso del tope de IA (si se bloqueo una llamada), las respuestas del reducer y las
 * de los comandos, en ese orden.
 */
export function assembleReplies(
  reducerReplies: readonly Reply[],
  outcomes: readonly CommandOutcome[],
  aiCapped: boolean,
): Reply[] {
  const failed = outcomes.find((o) => o.failed === true);
  if (failed !== undefined) return [...failed.replies];
  return [
    ...(aiCapped ? [{ kind: 'text', text: texts.bot.aiCapReached } as Reply] : []),
    ...reducerReplies,
    ...outcomes.flatMap((o) => o.replies),
  ];
}

// --- Topes de costo (spec §9) ----------------------------------------------------------------

const EMPTY_USAGE: UsageCounters = { usageDay: null, llmCalls: 0, audioSeconds: 0 };

/** Lo consumido hoy antes de este mensaje, y lo que suma este mensaje. */
interface Usage {
  readonly day: string;
  readonly counters: UsageCounters;
  llmCalls: number;
  audioSeconds: number;
  /** Algun tope bloqueo una llamada en este mensaje. */
  capped: boolean;
}

function usedToday(usage: Usage): { llmCalls: number; audioSeconds: number } {
  const sameDay = usage.counters.usageDay === usage.day;
  return {
    llmCalls: (sameDay ? usage.counters.llmCalls : 0) + usage.llmCalls,
    audioSeconds: (sameDay ? usage.counters.audioSeconds : 0) + usage.audioSeconds,
  };
}

/** Puro: ¿esta llamada entra en el tope? Devuelve false y marca `capped` si no. */
export function allowLlmCall(usage: Usage, cap: number): boolean {
  if (usedToday(usage).llmCalls >= cap) {
    usage.capped = true;
    return false;
  }
  usage.llmCalls += 1;
  return true;
}

export function allowAudio(usage: Usage, seconds: number, capMinutes: number): boolean {
  if (usedToday(usage).audioSeconds + seconds > capMinutes * 60) {
    usage.capped = true;
    return false;
  }
  usage.audioSeconds += seconds;
  return true;
}

async function unlinkedState(
  repo: PrismaConversationRepository,
  message: NormalizedInbound,
  now: Date,
): Promise<ConversationState> {
  const pending = await repo.findPendingPairingByContact(message.channel, message.externalId, now);
  return pending === null ? UNLINKED_STATE : { ...UNLINKED_STATE, step: 'awaiting_button' };
}

function buildContext(
  deps: ConversationDeps,
  link: LinkRow | null,
  alarms: readonly Alarm[],
  now: Date,
  chatLinks: readonly ChatLinkRow[] = [],
): ReducerContext {
  return {
    chatLinks: chatLinks.map((l) => ({ id: l.id, deviceCode: l.deviceCode })),
    link:
      link === null
        ? null
        : {
            id: link.id,
            role: link.role,
            optinAt: link.optinAt,
            notificationsEnabled: link.notificationsEnabled,
          },
    alarms,
    periodCutoffHour: deps.config.behavior.periodCutoffHour,
    llmMinConfidence: deps.config.ai.llmMinConfidence,
    now,
  };
}

/** Normaliza el mensaje: texto (tope 1.000, sin controles), boton, lista o audio transcripto. */
async function toReducerEvent(
  deps: ConversationDeps,
  adapter: ChannelAdapter,
  message: NormalizedInbound,
  usage: Usage,
  log: Logger,
): Promise<ReducerEvent> {
  switch (message.kind) {
    case 'button':
      return { kind: 'button', payload: message.payload ?? '' };
    case 'list':
      return { kind: 'list', payload: message.payload ?? '' };
    case 'audio': {
      try {
        if (message.mediaRef === undefined) throw new Error('audio sin mediaRef');
        const raw = await adapter.downloadMedia(message.mediaRef);
        const wav = await deps.ai.audio.toWav16kMono(raw);
        const seconds = Math.ceil(wavDurationSeconds(wav));
        if (seconds > STT_MAX_SECONDS)
          throw new Error(`audio de ${seconds} s, tope ${STT_MAX_SECONDS}`);
        if (!allowAudio(usage, seconds, deps.config.ai.audioDailyMinutesCap)) {
          log.warn({ seconds }, 'tope diario de audio superado: no se transcribe');
          return { kind: 'text', text: '', interpretation: 'unavailable' };
        }
        const transcription = await deps.ai.stt.transcribe(wav);
        return { kind: 'text', text: sanitizeText(transcription.text) };
      } catch (error) {
        log.warn({ err: error }, 'audio no transcribible: se pide que escriba');
        return { kind: 'audio_failed' };
      }
    }
    case 'text':
      return { kind: 'text', text: sanitizeText(message.text ?? '') };
    default:
      return { kind: 'text', text: '' };
  }
}

export function sanitizeText(text: string): string {
  // Sin caracteres de control (categoria Unicode Cc); un salto de linea vale como espacio.
  return text
    .replace(/\p{Cc}/gu, (c) => (c === '\n' ? ' ' : ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_CHARS + 1);
}

/** Si el reducer va a necesitar al LLM, se llama aca; a dos fallos, `'unavailable'` (flujo guiado). */
async function enrich(
  deps: ConversationDeps,
  ctx: ReducerContext,
  state: ConversationState,
  event: ReducerEvent,
  alarms: readonly Alarm[],
  usage: Usage,
  log: Logger,
): Promise<ReducerEvent> {
  if (event.kind !== 'text') return event;
  if (event.interpretation !== undefined) return event;
  if (event.text.length > MAX_TEXT_CHARS)
    return {
      kind: 'text',
      text: event.text.slice(0, MAX_TEXT_CHARS),
      interpretation: 'unavailable',
    };
  if (!needsInterpretation(ctx, state, event)) return event;
  if (!allowLlmCall(usage, deps.config.ai.llmDailyCap)) {
    log.warn('tope diario de llamadas al LLM superado: flujo guiado');
    return { ...event, interpretation: 'unavailable' };
  }

  const promptContext: PromptContext = {
    alarmas: alarms
      .filter((a) => a.active)
      .map((a) => ({
        id: a.localId,
        hora: a.localTime,
        dias: daysFromMask(a.daysOfWeek).map(weekdayToDia),
        pastilla: a.pillLabel,
        periodo: a.period === 'day' ? 'dia' : 'noche',
      })),
    rol: ctx.link?.role === 'caregiver' ? 'cuidador' : 'titular',
    ...(state.draft !== null
      ? { borrador: state.draft as unknown as Record<string, unknown> }
      : {}),
    ultimoCampo: state.lastField,
  };
  try {
    const interpretation = await deps.ai.llm.interpret({
      text: event.text,
      context: promptContext,
    });
    return { ...event, interpretation: interpretation.output };
  } catch (error) {
    if (error instanceof LlmUnavailableError) {
      log.warn({ err: error }, 'llm no disponible: flujo guiado');
      return { ...event, interpretation: 'unavailable' };
    }
    throw error;
  }
}

async function sendReplies(
  adapter: ChannelAdapter,
  link: LinkRef,
  replies: readonly Reply[],
  log: Logger,
): Promise<void> {
  for (const reply of replies) {
    try {
      if (reply.kind === 'text') await adapter.sendText(link, reply.text);
      else if (reply.kind === 'buttons') await adapter.sendButtons(link, reply.text, reply.buttons);
      else await adapter.sendList(link, reply.text, reply.rows);
    } catch (error) {
      if (isOutsideWindowError(error)) {
        // Fuera de las 24 h no hay texto ni botones; la respuesta se pierde y se deja registro.
        log.warn({ kind: reply.kind, link_id: link.id }, 'respuesta fuera de ventana: no se manda');
        continue;
      }
      // El estado ya esta commiteado: la persona vuelve a escribir y sigue desde donde quedo.
      log.error(
        { err: error, kind: reply.kind },
        `no se pudo mandar la respuesta: ${describeError(error)}`,
      );
    }
  }
}

// --- Pairing: confirmar con el boton (en la transaccion del evento) --------------------------

/**
 * Llamado por el handler de `button_press` (devices/events.ts) dentro de su
 * transaccion. Si hay un pairing pendiente del pastillero, crea el link, lo
 * confirma y encola el pedido de consentimiento por el outbox. `true` si vinculo.
 */
export async function confirmPairingOnButton(
  deps: ConversationDeps,
  tx: Tx,
  device: DeviceRecord,
  at: Date,
): Promise<boolean> {
  const repo = new PrismaConversationRepository(tx);
  await repo.expirePairings(device.id, at);
  const pending = await repo.lockPendingPairingByDevice(device.id, at);
  if (pending === null) return false;

  // El chat ya tenia un link a este pastillero (carrera entre dos pedidos): se confirma y
  // se selecciona, sin crear otro (unico por canal, contacto y pastillero, ADR 0029).
  const existing = (await repo.listChatLinks(pending.channel, pending.externalId)).find(
    (l) => l.deviceId === device.id,
  );
  if (existing !== undefined) {
    await repo.confirmPairing(pending.id);
    await repo.selectLink(existing.id, at);
    return true;
  }

  const link = await repo.createLink({
    deviceId: device.id,
    channel: pending.channel,
    externalId: pending.externalId,
    role: pending.role,
    at,
  });
  await repo.confirmPairing(pending.id);
  await repo.saveState(
    link.id,
    { ...INITIAL_STATE, step: 'awaiting_consent' },
    new Date(at.getTime() + minutesToMs(deps.config.behavior.draftExpiryMin)),
  );
  await new PrismaDeviceRepository(tx).audit({
    deviceId: device.id,
    actor: 'device',
    action: 'channel_link.paired',
    after: { linkId: link.id, role: link.role, channel: link.channel },
    at,
  });

  // El consentimiento sale por el outbox (misma transaccion), sin exigir optin: todavia no lo hay.
  // Es por link: un chat que suma otro pastillero lo acepta de nuevo para ese. Si el chat ya
  // tiene otro, el texto dice de cual se trata (fuera de WhatsApp, cuya plantilla es fija).
  const chatLinks = await repo.listChatLinks(link.channel, link.externalId);
  const consentText = tagForChat(texts.bot.consent, {
    channel: link.channel,
    deviceCode: device.deviceCode,
    multiDevice: chatLinks.length > 1,
  });
  await deps.outbox.enqueueDirect(tx, {
    kind: 'consent',
    link: { id: link.id, channel: link.channel, deviceId: device.id },
    dedupeKey: `consent:${device.id}:${link.id}:${CONSENT_TEXT_VERSION}`,
    text: consentText,
    buttons: [
      { id: BUTTON.consentAccept, title: texts.bot.consentAccept },
      { id: BUTTON.consentReject, title: texts.bot.consentReject },
    ],
    ttlSeconds: 12 * 60 * 60,
    now: at,
  });
  deps.logger.info(
    { device_code: device.deviceCode, link_id: link.id, role: link.role },
    'pastillero vinculado por boton',
  );
  return true;
}

// --- Job draft-expiry (spec §10) ---------------------------------------------------------------

export async function expireDrafts(deps: ConversationDeps): Promise<number> {
  const now = deps.clock.now();
  const repo = new PrismaConversationRepository(deps.prisma);
  const linkIds = await repo.listExpired(now);
  let expired = 0;
  for (const linkId of linkIds) {
    const link = await deps.prisma.channelLink.findUnique({
      where: { id: linkId },
      select: {
        id: true,
        channel: true,
        externalId: true,
        role: true,
        optinAt: true,
        notificationsEnabled: true,
        deviceId: true,
        bsuid: true,
        lastInboundAt: true,
      },
    });
    if (link === null) continue;
    const result = reduce(
      buildContext(deps, link, [], now),
      (await repo.loadState(linkId)) ?? INITIAL_STATE,
      { kind: 'expired' },
    );
    await repo.saveState(
      linkId,
      result.next,
      new Date(now.getTime() + minutesToMs(deps.config.behavior.draftExpiryMin)),
    );
    if (deps.registry.has(link.channel)) {
      await sendReplies(
        deps.registry.get(link.channel),
        {
          id: link.id,
          channel: link.channel,
          externalId: link.externalId,
          lastInboundAt: link.lastInboundAt,
        },
        result.replies,
        deps.logger,
      );
    }
    expired += 1;
  }
  if (expired > 0) deps.logger.info({ expired }, 'borradores vencidos');
  return expired;
}

export type { ChannelName };
