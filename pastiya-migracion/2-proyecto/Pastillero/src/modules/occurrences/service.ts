import type { PrismaClient } from '@prisma/client';
import { ValidationError } from '../../shared/errors.js';
import type { JobQueue } from '../../shared/jobs.js';
import type { Logger } from '../../shared/logger.js';
import type { Db, Tx } from '../../shared/prisma.js';
import type { Clock } from '../../shared/time.js';
import type { Outbox } from '../notifications/outbox.js';
import { PrismaNotificationRepository } from '../notifications/repository.js';
import { findMatchingOccurrence, MATCH_WINDOW_MS, nearestSlot } from './matching.js';
import { planOccurrences } from './planner.js';
import {
  PrismaOccurrenceRepository,
  type AlarmForOccurrence,
  type DeviceForOccurrence,
  type OccurrenceRow,
} from './repository.js';
import { transition, type Effect, type OccurrenceEvent } from './state-machine.js';

/**
 * Ciclo de una toma (spec §6) y planner (spec §10), sobre la maquina de estados pura.
 *
 * Todo lo que escribe (ocurrencia, outbox, job) pasa por la transaccion que
 * recibe: la garantia at-least-once viene de que el evento de dispositivo se
 * marca procesado en esa misma transaccion (ADR 0018).
 */

export interface OccurrenceTimings {
  /** Fallback del servidor si no llega `missed` (spec §6: 5 min). */
  readonly missedFallbackS: number;
  /** Ocurrencia sin `alarm_started` -> `unknown` (spec §6: 10 min). */
  readonly unreachableAfterS: number;
}

export interface OccurrenceDeps {
  readonly jobs: JobQueue;
  readonly outbox: Outbox;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly timings: OccurrenceTimings;
  readonly ringingTtlS: number;
}

export interface DeviceEventInput {
  readonly device: DeviceForOccurrence;
  readonly type: 'alarm_started' | 'missed' | 'confirmed';
  readonly localId: number;
  /** `ts` del evento, en instante. */
  readonly at: Date;
}

export class UnknownAlarmError extends ValidationError {
  override readonly code = 'unknown_alarm';
}

/** Un evento de toma del pastillero: matching + transicion + efectos. */
export async function applyDeviceEvent(
  tx: Tx,
  deps: OccurrenceDeps,
  input: DeviceEventInput,
): Promise<{ occurrenceId: string; changed: boolean }> {
  const repo = new PrismaOccurrenceRepository(tx);
  const alarm = await repo.findAlarm(input.device.id, input.localId);
  if (alarm === null) {
    throw new UnknownAlarmError(`El pastillero reporta la alarma ${input.localId}, que no existe`, {
      localId: input.localId,
      device_code: input.device.deviceCode,
    });
  }

  const candidates = await repo.listAround(alarm.id, input.at, MATCH_WINDOW_MS);
  const matched = findMatchingOccurrence(candidates, input.at);

  let occurrence: OccurrenceRow;
  if (matched !== undefined) {
    occurrence = (await repo.lock(matched.id)) ?? matched;
  } else {
    const slot = nearestSlot(alarm.localTime, input.device.tz, input.at);
    if (slot.distanceMs > MATCH_WINDOW_MS) {
      deps.logger.warn(
        {
          device_code: input.device.deviceCode,
          local_id: input.localId,
          distance_min: Math.round(slot.distanceMs / 60_000),
        },
        'evento lejos de cualquier slot de la alarma: reloj del pastillero corrido?',
      );
    }
    const ensured = await repo.ensure(alarm.id, input.device.id, slot.scheduledFor);
    occurrence = ensured.row;
  }

  const event: OccurrenceEvent =
    input.type === 'missed'
      ? { type: 'missed', at: input.at, source: 'device' }
      : { type: input.type, at: input.at };

  const changed = await applyTransition(tx, deps, {
    occurrence,
    alarm,
    device: input.device,
    event,
  });
  return { occurrenceId: occurrence.id, changed };
}

/** Job `missed-fallback` (spec §6): a +5 min de `alarm_started`, si sigue `ringing` -> `missed` del servidor. */
export async function runMissedFallback(
  prisma: PrismaClient,
  deps: OccurrenceDeps,
  occurrenceId: string,
): Promise<boolean> {
  return prisma.$transaction((tx) =>
    applyServerEvent(tx, deps, occurrenceId, (at) => ({ type: 'missed', at, source: 'server' })),
  );
}

/** Job `occurrence-watchdog` (spec §10): a `scheduled_for + 10 min`, si sigue `scheduled` -> `unknown`. */
export async function runOccurrenceWatchdog(
  prisma: PrismaClient,
  deps: OccurrenceDeps,
  occurrenceId: string,
): Promise<boolean> {
  return prisma.$transaction((tx) =>
    applyServerEvent(tx, deps, occurrenceId, (at) => ({ type: 'timeout', at })),
  );
}

async function applyServerEvent(
  tx: Tx,
  deps: OccurrenceDeps,
  occurrenceId: string,
  makeEvent: (at: Date) => OccurrenceEvent,
): Promise<boolean> {
  const repo = new PrismaOccurrenceRepository(tx);
  const occurrence = await repo.lock(occurrenceId);
  if (occurrence === null) {
    // Replanificada o borrada: el job que quedo encolado ya no tiene sobre que actuar.
    return false;
  }
  const [alarm, device] = await Promise.all([
    repo.findAlarmById(occurrence.alarmId),
    repo.findDevice(occurrence.deviceId),
  ]);
  if (alarm === null || device === null) return false;

  return applyTransition(tx, deps, {
    occurrence,
    alarm,
    device,
    event: makeEvent(deps.clock.now()),
  });
}

interface TransitionContext {
  readonly occurrence: OccurrenceRow;
  readonly alarm: AlarmForOccurrence;
  readonly device: DeviceForOccurrence;
  readonly event: OccurrenceEvent;
}

async function applyTransition(
  tx: Tx,
  deps: OccurrenceDeps,
  ctx: TransitionContext,
): Promise<boolean> {
  const repo = new PrismaOccurrenceRepository(tx);
  const result = transition(ctx.occurrence.state, ctx.event);
  if (!result.changed) return false;

  await repo.update(ctx.occurrence.id, result.next, result.patch);
  deps.logger.info(
    {
      device_code: ctx.device.deviceCode,
      occurrence_id: ctx.occurrence.id,
      from: ctx.occurrence.state,
      to: result.next,
      event: ctx.event.type,
    },
    'ocurrencia cambio de estado',
  );

  for (const effect of result.effects) {
    await applyEffect(tx, deps, ctx, effect);
  }
  return true;
}

async function applyEffect(
  tx: Tx,
  deps: OccurrenceDeps,
  ctx: TransitionContext,
  effect: Effect,
): Promise<void> {
  switch (effect.kind) {
    case 'schedule_missed_fallback':
      await deps.jobs.sendInTx(
        tx,
        'missed-fallback',
        { occurrenceId: ctx.occurrence.id },
        {
          startAfterS: deps.timings.missedFallbackS,
          singletonKey: `missed-fallback:${ctx.occurrence.id}`,
        },
      );
      return;

    case 'notify': {
      const repo = new PrismaOccurrenceRepository(tx);
      const links = await repo.listLinks(ctx.device.id);
      const missedRecipientIds =
        effect.intent === 'late_confirmed'
          ? await new PrismaNotificationRepository(tx).recipientsOf(ctx.occurrence.id, 'missed')
          : undefined;

      await deps.outbox.enqueue(tx, {
        vars: { intent: effect.intent, pill: ctx.alarm.pillLabel, time: ctx.alarm.localTime },
        deviceId: ctx.device.id,
        tz: ctx.device.tz,
        links,
        occurrenceId: ctx.occurrence.id,
        ...(missedRecipientIds !== undefined ? { missedRecipientIds } : {}),
        now: deps.clock.now(),
        ringingTtlS: deps.ringingTtlS,
      });
      return;
    }
  }
}

// --- Planner ------------------------------------------------------------------

export interface PlanResult {
  readonly created: number;
}

/**
 * Crea las ocurrencias `scheduled` de las proximas 25 h (spec §10) y agenda el
 * watchdog de cada una. Idempotente: lo que ya existe no se toca.
 */
export async function planDevice(
  tx: Tx,
  deps: OccurrenceDeps,
  deviceId: string,
): Promise<PlanResult> {
  const repo = new PrismaOccurrenceRepository(tx);
  const now = deps.clock.now();
  let created = 0;

  for (const { device, alarms } of await repo.listPlannable(deviceId)) {
    const planned = planOccurrences(alarms, now, device.tz);
    const rows = await repo.insertScheduled(
      planned.map((p) => ({
        alarmId: p.alarmId,
        deviceId: device.id,
        scheduledFor: p.scheduledFor,
      })),
    );
    created += rows.length;

    for (const row of rows) {
      const delayS =
        Math.max(0, Math.ceil((row.scheduledFor.getTime() - now.getTime()) / 1000)) +
        deps.timings.unreachableAfterS;
      await deps.jobs.sendInTx(
        tx,
        'occurrence-watchdog',
        { occurrenceId: row.id },
        { startAfterS: delayS, singletonKey: `occurrence-watchdog:${row.id}` },
      );
    }
  }

  return { created };
}

/** Job `plan-occurrences`: todos los pastilleros, uno por transaccion. */
export async function planAll(prisma: PrismaClient, deps: OccurrenceDeps): Promise<PlanResult> {
  const devices = await prisma.device.findMany({ select: { id: true } });
  let created = 0;
  for (const device of devices) {
    const result = await prisma.$transaction((tx) => planDevice(tx, deps, device.id));
    created += result.created;
  }
  deps.logger.info({ devices: devices.length, created }, 'planner corrido');
  return { created };
}

/**
 * Cuando cambia el set de alarmas de un pastillero (`alarms.changed`): se borran
 * las `scheduled` futuras del pastillero y se replanifica todo. Las pasadas y las
 * que ya sonaron quedan como historial. Los watchdogs de las borradas quedan
 * encolados y no encuentran nada: no-op.
 */
export async function replanDevice(
  tx: Tx,
  deps: OccurrenceDeps,
  deviceId: string,
): Promise<PlanResult> {
  const repo = new PrismaOccurrenceRepository(tx);
  const deleted = await repo.deleteFutureScheduled(deviceId, deps.clock.now());
  const result = await planDevice(tx, deps, deviceId);
  deps.logger.info(
    { device_id: deviceId, deleted, created: result.created },
    'ocurrencias replanificadas',
  );
  return result;
}

export type { Db };
