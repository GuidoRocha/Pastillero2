import type { Config } from '../../config.js';
import { sha256Hex } from '../../shared/crypto.js';
import { ConflictError, isAppError } from '../../shared/errors.js';
import type { EventCollector } from '../../shared/events.js';
import { randomUUID } from 'node:crypto';
import { isDeviceCode } from '../../shared/ids.js';
import type { Logger } from '../../shared/logger.js';
import { maskExternalId } from '../../shared/mask.js';
import type { Tx } from '../../shared/prisma.js';
import { minutesToMs, type Clock } from '../../shared/time.js';
import { CONSENT_TEXT_VERSION, texts } from '../../texts/es-AR.js';
import { labelIncludesPill } from '../alarms/label.js';
import { allocateLocalIds } from '../alarms/local-id.js';
import { periodForTime } from '../alarms/period.js';
import type { Alarm } from '../alarms/types.js';
import { assertNoOverlap, validateAlarmInput } from '../alarms/validation.js';
import { PrismaDeviceRepository } from '../devices/repository.js';
import type { Outbox } from '../notifications/outbox.js';
import { PrismaOccurrenceRepository } from '../occurrences/repository.js';
import { replanDevice, type OccurrenceDeps } from '../occurrences/service.js';
import type { LinkRef } from '../channels/adapter.js';
import { PrismaConversationRepository, type ChatLinkRow, type LinkRow } from './repository.js';
import { BUTTON, type Command, type ConversationState, type Reply } from './types.js';

/**
 * Ejecucion de los comandos del reducer, en una transaccion (spec §9, CLAUDE.md:
 * nada se escribe sin confirmacion; el LLM nunca escribe). Cada comando sube la
 * version de alarmas igual que un `local_change`, audita y replanifica.
 *
 * Devuelve respuestas adicionales (resultado de la vinculacion, errores de negocio)
 * y, cuando corresponde, el paso al que hay que ir.
 */

export interface CommandDeps {
  readonly config: Config;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly occurrences: OccurrenceDeps;
  readonly outbox: Outbox;
}

export interface CommandContext {
  readonly tx: Tx;
  readonly events: EventCollector;
  /** Null cuando escribe un numero sin vincular (solo `start_pairing`). */
  readonly link: LinkRow | null;
  readonly channel: 'telegram' | 'whatsapp' | 'fake';
  readonly externalId: string;
}

export interface CommandOutcome {
  readonly replies: readonly Reply[];
  /** Si el comando decide el paso siguiente (pairing), pisa al del reducer. */
  readonly step?: ConversationState['step'];
  /** Link que el comando borro (desvincular): no se le guarda estado (ADR 0029). */
  readonly deletedLinkId?: string;
  /**
   * Textos para otros chats, que se mandan despues del commit, como las respuestas
   * (aviso de cortesia al desvincular, ADR 0029). Solo a links con consentimiento y sin BAJA.
   */
  readonly notices?: readonly { readonly link: LinkRef; readonly text: string }[];
  /**
   * El comando se rechazo (AppError) y `replies` trae el error. El orquestador descarta
   * entonces las respuestas de exito que ya habia armado el reducer (ADR 0030).
   */
  readonly failed?: true;
}

export const PAIRING_TTL_MIN = 10;

export async function executeCommand(
  deps: CommandDeps,
  ctx: CommandContext,
  command: Command,
): Promise<CommandOutcome> {
  try {
    switch (command.kind) {
      case 'start_pairing':
        return await startPairing(deps, ctx, command.code, command.role);
      case 'accept_consent':
        return await setConsent(deps, ctx, true);
      case 'reject_consent':
        return await setConsent(deps, ctx, false);
      case 'set_notifications':
        return await setNotifications(deps, ctx, command.enabled);
      case 'create_alarms':
        return await createAlarms(deps, ctx, command.alarms, command.grouped);
      case 'merge_label':
        return await mergeLabel(deps, ctx, command.localId, command.extraPill);
      case 'update_alarm':
        return await updateAlarm(deps, ctx, command.localIds, command.patch);
      case 'delete_alarms':
        return await deleteAlarms(deps, ctx, command.localIds);
      case 'select_link':
        return await selectLink(deps, ctx, command.linkId);
      case 'unlink':
        return await unlink(deps, ctx, command.linkId);
    }
  } catch (error) {
    if (!isAppError(error)) throw error;
    deps.logger.warn(
      { code: error.code, ...error.context, link_id: ctx.link?.id },
      `comando rechazado: ${error.message}`,
    );
    return {
      replies: [
        { kind: 'text', text: error.exposeMessage ? error.message : texts.errors.unexpected },
      ],
      step: 'idle',
      failed: true,
    };
  }
}

// --- vinculacion --------------------------------------------------------------------

async function startPairing(
  deps: CommandDeps,
  ctx: CommandContext,
  code: string,
  role: 'primary' | 'caregiver' | null,
): Promise<CommandOutcome> {
  const repo = new PrismaConversationRepository(ctx.tx);
  const devices = new PrismaDeviceRepository(ctx.tx);
  const now = deps.clock.now();
  // Un chat ya vinculado que vincula otro pastillero (ADR 0029) no cambia el paso de su
  // conversacion actual: la vinculacion nueva vive en `pairing` hasta el boton.
  const step = (value: ConversationState['step']): { step?: ConversationState['step'] } =>
    ctx.link === null ? { step: value } : {};

  if (!isDeviceCode(code))
    return { replies: [{ kind: 'text', text: texts.bot.codeInvalid }], ...step('awaiting_code') };
  const device = await devices.findByCode(code);
  if (device === null)
    return { replies: [{ kind: 'text', text: texts.bot.codeUnknown }], ...step('awaiting_code') };

  // Ya vinculado a ese pastillero: se selecciona y listo (ADR 0029).
  if (ctx.link !== null) {
    const mine = (await repo.listChatLinks(ctx.link.channel, ctx.link.externalId)).find(
      (l) => l.deviceId === device.id,
    );
    if (mine !== undefined) {
      await repo.selectLink(mine.id, now);
      return { replies: [{ kind: 'text', text: texts.bot.alreadyLinked({ code }) }] };
    }
  }

  const counts = await repo.countLinks(device.id);
  if (counts.primary + counts.caregiver >= deps.config.behavior.maxLinksPerDevice) {
    return { replies: [{ kind: 'text', text: texts.bot.deviceFull }], ...step('awaiting_code') };
  }

  // Segundo numero: cuidador. Si ya hay titular y todavia no se eligio rol, se pregunta (spec §9).
  let chosen = role;
  if (chosen === null) {
    if (counts.primary === 0) chosen = 'primary';
    else if (counts.caregiver > 0) chosen = 'primary';
    else {
      return {
        replies: [
          {
            kind: 'buttons',
            text: texts.bot.askRole,
            buttons: [
              { id: `${BUTTON.rolePrimary}:${code}`, title: texts.bot.rolePrimary },
              { id: `${BUTTON.roleCaregiver}:${code}`, title: texts.bot.roleCaregiver },
            ],
          },
        ],
        ...step('awaiting_role'),
      };
    }
  }
  // Rol ocupado con el otro libre: no esta lleno, se explica cual queda (no deviceFull).
  if (chosen === 'primary' && counts.primary > 0) {
    return { replies: [{ kind: 'text', text: texts.bot.roleTaken }], ...step('awaiting_code') };
  }
  if (chosen === 'caregiver' && counts.caregiver > 0) {
    return { replies: [{ kind: 'text', text: texts.bot.deviceFull }], ...step('awaiting_code') };
  }

  // Un solo pairing abierto por pastillero (ADR 0010): los vencidos se cierran, uno vigente bloquea.
  await repo.expirePairings(device.id, now);
  const open = await repo.lockPendingPairingByDevice(device.id, now);
  if (open !== null && !(open.channel === ctx.channel && open.externalId === ctx.externalId)) {
    return { replies: [{ kind: 'text', text: texts.bot.pairingBusy }], ...step('awaiting_code') };
  }
  if (open === null) {
    // Y uno solo por contacto (indice parcial): el de otro pastillero, si quedo abierto, se cierra.
    await repo.expireContactPairings(ctx.channel, ctx.externalId);
    await repo.createPairing({
      deviceId: device.id,
      channel: ctx.channel,
      externalId: ctx.externalId,
      role: chosen,
      expiresAt: new Date(now.getTime() + minutesToMs(PAIRING_TTL_MIN)),
    });
  }
  return {
    replies: [{ kind: 'text', text: texts.bot.askButton({ code }) }],
    ...step('awaiting_button'),
  };
}

async function setConsent(
  deps: CommandDeps,
  ctx: CommandContext,
  accepted: boolean,
): Promise<CommandOutcome> {
  const link = requireLink(ctx);
  const repo = new PrismaConversationRepository(ctx.tx);
  const now = deps.clock.now();
  await repo.setOptin(link.id, accepted ? now : null, accepted ? CONSENT_TEXT_VERSION : null);
  await new PrismaDeviceRepository(ctx.tx).audit({
    deviceId: link.deviceId,
    actor: 'bot',
    action: accepted ? 'channel_link.consent_accepted' : 'channel_link.consent_rejected',
    after: { linkId: link.id, textVersion: CONSENT_TEXT_VERSION },
    at: now,
  });
  return { replies: [] };
}

async function setNotifications(
  deps: CommandDeps,
  ctx: CommandContext,
  enabled: boolean,
): Promise<CommandOutcome> {
  const current = requireLink(ctx);
  const repo = new PrismaConversationRepository(ctx.tx);
  // BAJA / ALTA valen para el chat entero: todos sus pastilleros (spec §8, ADR 0029).
  const chatLinks = await repo.listChatLinks(current.channel, current.externalId);
  const targets = chatLinks.length > 0 ? chatLinks : [current];
  for (const link of targets) {
    await repo.setNotifications(link.id, enabled);
    await new PrismaDeviceRepository(ctx.tx).audit({
      deviceId: link.deviceId,
      actor: 'bot',
      action: enabled ? 'channel_link.opt_in' : 'channel_link.opt_out',
      after: { linkId: link.id },
      at: deps.clock.now(),
    });
    // Si el titular se dio de baja, el cuidador se entera (intent `optout_notice`, todos los
    // canales). El titular ya no recibe nada: el routing lo excluye por notifications_enabled.
    if (!enabled && link.role === 'primary') {
      const device = await new PrismaDeviceRepository(ctx.tx).findById(link.deviceId);
      if (device !== null) {
        const links = await new PrismaOccurrenceRepository(ctx.tx).listLinks(link.deviceId);
        await deps.outbox.enqueue(ctx.tx, {
          vars: { intent: 'optout_notice' },
          deviceId: link.deviceId,
          tz: device.tz,
          links: links.filter((l) => l.id !== link.id),
          discriminator: link.id,
          now: deps.clock.now(),
          ringingTtlS: deps.config.behavior.ringingTtlS,
        });
      }
    }
  }
  return { replies: [] };
}

// --- varios pastilleros por chat y desvincular (ADR 0029) --------------------------------

/** El link tiene que ser de este mismo chat: el payload de un boton no se toma a ciegas. */
async function ownLink(ctx: CommandContext, linkId: string): Promise<ChatLinkRow | null> {
  const current = requireLink(ctx);
  const links = await new PrismaConversationRepository(ctx.tx).listChatLinks(
    current.channel,
    current.externalId,
  );
  return links.find((l) => l.id === linkId) ?? null;
}

async function selectLink(
  deps: CommandDeps,
  ctx: CommandContext,
  linkId: string,
): Promise<CommandOutcome> {
  const target = await ownLink(ctx, linkId);
  if (target === null) throw new ConflictError(texts.bot.deviceGone);
  await new PrismaConversationRepository(ctx.tx).selectLink(target.id, deps.clock.now());
  return { replies: [] };
}

/**
 * Borra SOLO el link de este chat a ese pastillero (y, en cascada, su estado de
 * conversacion y sus notificaciones; los mensajes entrantes quedan con link_id null,
 * igual que hoy). Las alarmas del pastillero no se tocan: la otra persona lo puede
 * seguir usando, y si era el ultimo link quedan como estaban (para borrar todo esta
 * `npm run reset:device`). Avisa a la otra persona vinculada y, si al chat le quedan
 * otros pastilleros, selecciona el mas reciente.
 */
async function unlink(
  deps: CommandDeps,
  ctx: CommandContext,
  linkId: string,
): Promise<CommandOutcome> {
  const target = await ownLink(ctx, linkId);
  if (target === null) throw new ConflictError(texts.bot.deviceGone);
  const repo = new PrismaConversationRepository(ctx.tx);
  const now = deps.clock.now();

  const others = (await new PrismaOccurrenceRepository(ctx.tx).listLinks(target.deviceId)).filter(
    (l) => l.id !== target.id,
  );
  await repo.deleteLink(target.id);
  await new PrismaDeviceRepository(ctx.tx).audit({
    deviceId: target.deviceId,
    actor: 'bot',
    action: 'channel_link.unlinked',
    before: {
      linkId: target.id,
      role: target.role,
      channel: target.channel,
      external_id: maskExternalId(target.externalId),
      sha256: sha256Hex(target.externalId),
    },
    at: now,
  });

  const replies: Reply[] = [
    { kind: 'text', text: texts.bot.unlinked({ code: target.deviceCode }) },
  ];
  const remaining = (await repo.listChatLinks(target.channel, target.externalId))[0];
  if (remaining !== undefined) {
    await repo.selectLink(remaining.id, now);
    replies.push({ kind: 'text', text: texts.bot.switched({ code: remaining.deviceCode }) });
  }

  // Aviso de cortesia a la otra persona: solo con consentimiento y sin BAJA (spec §8).
  const notices: { link: LinkRef; text: string }[] = [];
  for (const other of others) {
    if (other.optinAt === null || !other.notificationsEnabled) continue;
    const row = await repo.findLinkById(other.id);
    if (row === null) continue;
    notices.push({
      link: {
        id: row.id,
        channel: row.channel,
        externalId: row.externalId,
        lastInboundAt: row.lastInboundAt,
      },
      text: texts.bot.unlinkNotice({ code: target.deviceCode }),
    });
  }
  deps.logger.info(
    { device_code: target.deviceCode, link_id: target.id, notices: notices.length },
    'link desvinculado desde el chat',
  );
  return { replies, deletedLinkId: target.id, notices };
}

// --- alarmas ----------------------------------------------------------------------------

interface AlarmWrite {
  readonly time: string;
  readonly days: number;
  readonly pill: string;
  readonly quantity: number | null;
}

async function createAlarms(
  deps: CommandDeps,
  ctx: CommandContext,
  specs: readonly AlarmWrite[],
  grouped: boolean,
): Promise<CommandOutcome> {
  const link = requireLink(ctx);
  const devices = new PrismaDeviceRepository(ctx.tx);
  const device = await devices.findById(link.deviceId);
  if (device === null) throw new ConflictError('El pastillero ya no existe');
  const existing = await devices.listAlarms(device.id);

  // Validar TODO antes de escribir (ADR 0016).
  const validated = specs.map((spec) =>
    validateAlarmInput({
      localTime: spec.time,
      daysOfWeek: spec.days,
      period: periodForTime(spec.time, deps.config.behavior.periodCutoffHour),
      pillLabel: spec.pill,
      quantity: spec.quantity,
    }),
  );
  for (const alarm of validated)
    assertNoOverlap(existing, { localTime: alarm.localTime, daysOfWeek: alarm.daysOfWeek });

  const allocation = allocateLocalIds(device.nextLocalId, validated.length);
  const groupId = grouped && validated.length > 1 ? randomUUID() : null;
  await devices.createAlarms(
    device.id,
    validated.map((alarm, index) => ({
      ...alarm,
      provisionalId: null,
      localId: allocation.ids[index] ?? device.nextLocalId + index,
      groupId,
      active: true,
      createdBy: 'bot' as const,
    })),
  );
  await finishAlarmChange(
    deps,
    ctx,
    device.id,
    device.deviceCode,
    allocation.nextLocalId,
    'alarms.create',
    { before: existing, created: allocation.ids },
  );
  return { replies: [] };
}

async function mergeLabel(
  deps: CommandDeps,
  ctx: CommandContext,
  localId: number,
  extraPill: string,
): Promise<CommandOutcome> {
  const link = requireLink(ctx);
  const devices = new PrismaDeviceRepository(ctx.tx);
  const device = await devices.findById(link.deviceId);
  if (device === null) throw new ConflictError('El pastillero ya no existe');
  const existing = await devices.listAlarms(device.id);
  const target = existing.find((a) => a.localId === localId && a.active);
  if (target === undefined) throw new ConflictError(texts.bot.noAlarms);

  const pillLabel = validateAlarmInput({
    ...toInput(target),
    pillLabel: labelIncludesPill(target.pillLabel, extraPill)
      ? target.pillLabel
      : texts.bot.joinPills({ existing: target.pillLabel, extra: extraPill }),
  }).pillLabel;
  await devices.updateAlarm(device.id, localId, { pillLabel });
  await finishAlarmChange(
    deps,
    ctx,
    device.id,
    device.deviceCode,
    undefined,
    'alarms.merge_label',
    { before: existing, updated: [localId] },
  );
  return { replies: [] };
}

async function updateAlarm(
  deps: CommandDeps,
  ctx: CommandContext,
  localIds: readonly number[],
  patch: { time?: string; days?: number; pill?: string },
): Promise<CommandOutcome> {
  const link = requireLink(ctx);
  const devices = new PrismaDeviceRepository(ctx.tx);
  const device = await devices.findById(link.deviceId);
  if (device === null) throw new ConflictError('El pastillero ya no existe');
  const existing = await devices.listAlarms(device.id);
  const targets = existing.filter((a) => localIds.includes(a.localId) && a.active);
  if (targets.length === 0) throw new ConflictError(texts.bot.noAlarms);

  // Validar todo antes de escribir: cada resultado contra las demas alarmas (sin las que se editan).
  const others = existing.filter((a) => !localIds.includes(a.localId));
  const results = targets.map((target) => {
    const merged = {
      ...toInput(target),
      localTime: patch.time ?? target.localTime,
      daysOfWeek: patch.days ?? target.daysOfWeek,
      pillLabel: patch.pill ?? target.pillLabel,
    };
    const validated = validateAlarmInput({
      ...merged,
      period: periodForTime(merged.localTime, deps.config.behavior.periodCutoffHour),
    });
    assertNoOverlap(others, { localTime: validated.localTime, daysOfWeek: validated.daysOfWeek });
    return { localId: target.localId, validated };
  });

  // Apagar, cambiar, prender: el indice parcial no ve el estado final (ADR 0016).
  await devices.deactivateAlarms(
    device.id,
    targets.map((t) => t.localId),
  );
  for (const { localId, validated } of results) {
    await devices.updateAlarm(device.id, localId, {
      localTime: validated.localTime,
      daysOfWeek: validated.daysOfWeek,
      period: validated.period,
      pillLabel: validated.pillLabel,
      active: true,
    });
  }
  await finishAlarmChange(deps, ctx, device.id, device.deviceCode, undefined, 'alarms.update', {
    before: existing,
    updated: results.map((r) => r.localId),
  });
  return { replies: [] };
}

async function deleteAlarms(
  deps: CommandDeps,
  ctx: CommandContext,
  localIds: readonly number[],
): Promise<CommandOutcome> {
  const link = requireLink(ctx);
  const devices = new PrismaDeviceRepository(ctx.tx);
  const device = await devices.findById(link.deviceId);
  if (device === null) throw new ConflictError('El pastillero ya no existe');
  const existing = await devices.listAlarms(device.id);
  const targets = existing
    .filter((a) => localIds.includes(a.localId) && a.active)
    .map((a) => a.localId);
  if (targets.length === 0) throw new ConflictError(texts.bot.noAlarms);

  await devices.deactivateAlarms(device.id, targets);
  await finishAlarmChange(deps, ctx, device.id, device.deviceCode, undefined, 'alarms.delete', {
    before: existing,
    deactivated: targets,
  });
  return { replies: [] };
}

/** Lo comun a todo cambio de alarmas: version, auditoria, replanificacion y evento de dominio. */
async function finishAlarmChange(
  deps: CommandDeps,
  ctx: CommandContext,
  deviceId: string,
  deviceCode: string,
  nextLocalId: number | undefined,
  action: string,
  detail: {
    before: readonly Alarm[];
    created?: readonly number[];
    updated?: readonly number[];
    deactivated?: readonly number[];
  },
): Promise<void> {
  const devices = new PrismaDeviceRepository(ctx.tx);
  const now = deps.clock.now();
  const version = await devices.bumpAlarmsVersion(deviceId, nextLocalId);
  await devices.audit({
    deviceId,
    actor: 'bot',
    action,
    before: { alarms: detail.before },
    after: {
      version,
      linkId: ctx.link?.id,
      created: detail.created ?? [],
      updated: detail.updated ?? [],
      deactivated: detail.deactivated ?? [],
    },
    at: now,
  });
  await replanDevice(ctx.tx, deps.occurrences, deviceId);
  await ctx.events.publish('alarms.changed', {
    deviceId,
    deviceCode,
    alarmsVersion: version,
    source: 'bot',
    created: detail.created ?? [],
    updated: detail.updated ?? [],
    deactivated: detail.deactivated ?? [],
    at: now,
  });
}

function toInput(alarm: Alarm) {
  return {
    localTime: alarm.localTime,
    daysOfWeek: alarm.daysOfWeek,
    period: alarm.period,
    pillLabel: alarm.pillLabel,
    quantity: alarm.quantity,
    groupId: alarm.groupId,
    frequency: alarm.frequency,
    anchorDate: alarm.anchorDate,
  };
}

function requireLink(ctx: CommandContext): LinkRow {
  if (ctx.link === null) throw new ConflictError(texts.bot.unlinkedHint);
  return ctx.link;
}
