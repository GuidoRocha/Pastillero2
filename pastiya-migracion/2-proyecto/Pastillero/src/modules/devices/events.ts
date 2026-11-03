import type { PrismaClient } from '@prisma/client';
import type { Config } from '../../config.js';
import { isAppError } from '../../shared/errors.js';
import type { DomainEventBus, EventCollector } from '../../shared/events.js';
import type { Logger } from '../../shared/logger.js';
import { metrics } from '../../shared/metrics.js';
import type { Tx } from '../../shared/prisma.js';
import { fromUnixSeconds, type Clock } from '../../shared/time.js';
import { texts } from '../../texts/es-AR.js';
import { reconcileLocalChange } from '../alarms/local-change.js';
import type { Outbox } from '../notifications/outbox.js';
import { PrismaOccurrenceRepository } from '../occurrences/repository.js';
import { applyDeviceEvent, replanDevice, type OccurrenceDeps } from '../occurrences/service.js';
import { enqueueBatteryLow, isBatteryLow } from './battery.js';
import { PrismaDeviceRepository, type DeviceRecord, type DeviceRepository } from './repository.js';
import {
  eventPayload,
  eventPayloadSchemas,
  isKnownEventType,
  type EventEnvelope,
  type EventPayloads,
  type EventsRequest,
  type EventsResponse,
  type KnownEventType,
  type RejectedEvent,
} from './schemas.js';

/**
 * `POST /api/v1/devices/events` (spec §7) con procesamiento at-least-once (ADR 0018).
 *
 * Por cada evento del lote:
 *   tx1: INSERT ... ON CONFLICT DO NOTHING. Si ya existia -> `duplicates`. Commit:
 *        el pastillero ya puede dar el evento por entregado.
 *   tx2: SELECT ... FOR UPDATE del evento; handler (ocurrencia, outbox, jobs, todo
 *        dentro de la misma transaccion); `processed_at = now()`. Commit.
 *
 * Si tx2 falla por algo inesperado, el evento queda guardado sin `processed_at`
 * y el sweeper (`event-sweeper`, cada minuto) lo reprocesa. Un payload invalido o
 * un `AppError` del handler lo marcan procesado con `process_error`: se guarda,
 * no se aplica, y la respuesta lo lista en `rejected` (ADR 0016).
 *
 * Regla para los handlers: validar antes de escribir, y ser idempotentes. La
 * maquina de estados y el dedupe_key del outbox hacen que reprocesar sea inocuo.
 */

export const SWEEPER_MIN_AGE_MS = 60_000;
export const SWEEPER_BATCH = 100;
export const MAX_PROCESS_ATTEMPTS = 10;

export interface EventsDeps {
  readonly prisma: PrismaClient;
  readonly repo: DeviceRepository;
  readonly config: Config;
  readonly clock: Clock;
  readonly events: DomainEventBus;
  readonly logger: Logger;
  readonly outbox: Outbox;
  readonly occurrences: OccurrenceDeps;
  /** Vinculacion (spec §9): el boton fuera de una alarma confirma el pairing pendiente. */
  readonly pairing?: PairingHook;
}

export interface PairingHook {
  /** Dentro de la transaccion del evento. `true` si habia un pairing pendiente y vinculo. */
  confirmOnButton(tx: Tx, device: DeviceRecord, at: Date): Promise<boolean>;
}

export interface EventContext {
  readonly tx: Tx;
  readonly device: DeviceRecord;
  readonly repo: DeviceRepository;
  readonly now: Date;
  readonly deviceTs: Date;
  readonly eventId: string;
  readonly events: EventCollector;
  readonly logger: Logger;
  readonly deps: EventsDeps;
}

type EventHandler<K extends KnownEventType> = (
  ctx: EventContext,
  payload: EventPayloads[K],
) => Promise<void>;

async function occurrenceEvent(
  ctx: EventContext,
  type: 'alarm_started' | 'missed' | 'confirmed',
  localId: number,
): Promise<void> {
  await applyDeviceEvent(ctx.tx, ctx.deps.occurrences, {
    device: { id: ctx.device.id, deviceCode: ctx.device.deviceCode, tz: ctx.device.tz },
    type,
    localId,
    at: ctx.deviceTs,
  });
}

const handlers: { readonly [K in KnownEventType]: EventHandler<K> } = {
  alarm_started: (ctx, payload) => occurrenceEvent(ctx, 'alarm_started', payload.alarm),
  missed: (ctx, payload) => occurrenceEvent(ctx, 'missed', payload.alarm),
  confirmed: (ctx, payload) => occurrenceEvent(ctx, 'confirmed', payload.alarm),
  // Boton fuera de una alarma: confirma la vinculacion pendiente, si la hay (spec §9).
  async button_press(ctx) {
    if (ctx.deps.pairing === undefined) return;
    const paired = await ctx.deps.pairing.confirmOnButton(ctx.tx, ctx.device, ctx.now);
    if (!paired) ctx.logger.debug('button_press sin pairing pendiente');
  },

  // Guarda la tension y corre el mismo battery-check que el sync (battery.ts): el firmware
  // lo manda al cruzar su 20 %, asi el aviso no espera al proximo sync. Uno por dia.
  async battery(ctx, payload) {
    await ctx.repo.updateBattery(ctx.device.id, payload.mv);
    if (isBatteryLow(payload.mv, ctx.deps.config.behavior.batteryLowMv)) {
      const created = await enqueueBatteryLow(ctx.tx, ctx.deps.outbox, {
        deviceId: ctx.device.id,
        tz: ctx.device.tz,
        now: ctx.now,
        ringingTtlS: ctx.deps.config.behavior.ringingTtlS,
      });
      ctx.logger.info({ mv: payload.mv, enqueued: created.length }, 'evento de pilas bajas');
    }
  },

  async boot(ctx, payload) {
    if (payload.fw !== undefined) {
      await ctx.repo.updateFirmware(ctx.device.id, payload.fw);
    }
  },

  async local_change(ctx, payload) {
    const fresh = (await ctx.repo.findByCode(ctx.device.deviceCode)) ?? ctx.device;
    const current = await ctx.repo.listAlarms(fresh.id);

    // Valida todo (puede tirar AlarmValidationError) antes de escribir nada.
    const plan = reconcileLocalChange(current, payload.alarms, fresh.nextLocalId);

    if (payload.base_v < fresh.alarmsVersion) {
      ctx.logger.info(
        { device_code: fresh.deviceCode, base_v: payload.base_v, server_v: fresh.alarmsVersion },
        'local_change con version base vieja: gana igual el cambio local (spec §5)',
      );
    }

    // Orden importa (ADR 0016): liberar alias obsoletos (ADR 0027), apagar las que se van y
    // las que se mueven, aplicar, crear.
    await ctx.repo.clearProvisionalIds(fresh.id, plan.clearProvisional);
    await ctx.repo.deactivateAlarms(fresh.id, [
      ...plan.deactivate,
      ...plan.update.map((update) => update.localId),
    ]);
    for (const update of plan.update) {
      const { localId, ...patch } = update;
      await ctx.repo.updateAlarm(fresh.id, localId, patch);
    }
    await ctx.repo.createAlarms(
      fresh.id,
      plan.create.map((alarm) => ({
        ...alarm,
        quantity: null,
        groupId: null,
        frequency: 'weekly' as const,
        anchorDate: null,
        active: true,
        createdBy: 'device' as const,
      })),
    );

    const version = await ctx.repo.bumpAlarmsVersion(fresh.id, plan.nextLocalId);
    const after = await ctx.repo.listAlarms(fresh.id);

    await ctx.repo.audit({
      deviceId: fresh.id,
      actor: 'device',
      action: 'alarms.local_change',
      before: { version: fresh.alarmsVersion, alarms: current },
      after: {
        version,
        eventId: ctx.eventId,
        created: plan.create.map((a) => a.localId),
        updated: plan.update.map((a) => a.localId),
        deactivated: plan.deactivate,
      },
      at: ctx.now,
    });

    // Replanificar las ocurrencias futuras del pastillero, en esta misma transaccion.
    await replanDevice(ctx.tx, ctx.deps.occurrences, fresh.id);

    // Aviso a todos los links (spec §8), en la misma transaccion.
    const summary = after
      .filter((a) => a.active)
      .map((a) => texts.alarmSummary({ time: a.localTime, pill: a.pillLabel }))
      .join(texts.listSeparator);
    await ctx.deps.outbox.enqueue(ctx.tx, {
      vars: { intent: 'local_change', summary },
      deviceId: fresh.id,
      tz: fresh.tz,
      links: await new PrismaOccurrenceRepository(ctx.tx).listLinks(fresh.id),
      // Cada local_change es un aviso distinto: el evento lo discrimina.
      discriminator: ctx.eventId,
      now: ctx.now,
      ringingTtlS: ctx.deps.config.behavior.ringingTtlS,
    });

    await ctx.events.publish('alarms.changed', {
      deviceId: fresh.id,
      deviceCode: fresh.deviceCode,
      alarmsVersion: version,
      source: 'device',
      created: plan.create.map((a) => a.localId),
      updated: plan.update.map((a) => a.localId),
      deactivated: plan.deactivate,
      at: ctx.now,
    });
  },
};

// --- Request: tx1 por evento, luego tx2 inline --------------------------------

export async function handleEventsBatch(
  deps: EventsDeps,
  device: DeviceRecord,
  body: EventsRequest,
): Promise<EventsResponse> {
  const accepted: string[] = [];
  const duplicates: string[] = [];
  const rejected: RejectedEvent[] = [];

  for (const event of body.events) {
    const inserted = await deps.repo.insertEvent({
      eventId: event.id,
      deviceId: device.id,
      type: event.type,
      payload: eventPayload(event),
      deviceTs: fromUnixSeconds(event.ts),
      receivedAt: deps.clock.now(),
    });
    if (!inserted) {
      metrics.increment('device_events.duplicate');
      duplicates.push(event.id);
      continue;
    }
    metrics.increment(`device_events.${event.type}`);
    accepted.push(event.id);

    try {
      const outcome = await processStoredEvent(deps, event.id);
      if (outcome.kind === 'rejected') rejected.push({ id: event.id, reason: outcome.reason });
    } catch (error) {
      // Queda guardado sin processed_at: lo retoma el sweeper. El pastillero no reintenta.
      deps.logger.error(
        { err: error, device_code: device.deviceCode, event_id: event.id },
        'procesamiento fallo; lo retoma el sweeper',
      );
    }
  }

  const fresh = await deps.repo.findByCode(device.deviceCode);
  return {
    ok: true,
    accepted,
    duplicates,
    rejected,
    v: fresh?.alarmsVersion ?? device.alarmsVersion,
  };
}

// --- tx2: procesar un evento ya guardado ---------------------------------------

export type ProcessOutcome =
  { kind: 'applied' } | { kind: 'already_processed' } | { kind: 'rejected'; reason: string };

interface StoredEventRow {
  id: string;
  event_id: string;
  device_id: string;
  type: string;
  payload: Record<string, unknown>;
  device_ts: Date;
  received_at: Date;
  processed_at: Date | null;
  process_attempts: number;
}

/**
 * Procesa un evento por `event_id` en su propia transaccion, con la fila
 * bloqueada. Lo usan el request (inline) y el sweeper (por lotes).
 */
export async function processStoredEvent(
  deps: EventsDeps,
  eventId: string,
): Promise<ProcessOutcome> {
  const collector = deps.events.collect();

  try {
    const outcome = await deps.prisma.$transaction(async (tx): Promise<ProcessOutcome> => {
      const rows = await tx.$queryRaw<StoredEventRow[]>`
        SELECT "id", "event_id", "device_id", "type", "payload", "device_ts", "received_at", "processed_at", "process_attempts"
        FROM "device_event" WHERE "event_id" = ${eventId} FOR UPDATE
      `;
      const row = rows[0];
      if (row === undefined || row.processed_at !== null) return { kind: 'already_processed' };

      const repo = new PrismaDeviceRepository(tx);
      const device = await repo.findById(row.device_id);
      if (device === null) return { kind: 'already_processed' };

      const now = deps.clock.now();
      const log = deps.logger.child({
        device_code: device.deviceCode,
        event_id: row.event_id,
        event_type: row.type,
      });
      const known = isKnownEventType(row.type);

      await collector.publish('device.event.received', {
        deviceId: device.id,
        deviceCode: device.deviceCode,
        eventId: row.event_id,
        type: row.type,
        known,
        payload: row.payload,
        deviceTs: row.device_ts,
        receivedAt: row.received_at,
      });

      if (!known) {
        log.warn('tipo de evento desconocido: guardado sin efecto (spec §7)');
        await markProcessed(tx, row.id, now, null);
        return { kind: 'applied' };
      }

      const type = row.type as KnownEventType;
      const parsed = eventPayloadSchemas[type].safeParse(row.payload);
      if (!parsed.success) {
        log.warn(
          { issues: parsed.error.issues.map((i) => i.message) },
          'payload invalido: guardado sin efecto',
        );
        await markProcessed(tx, row.id, now, 'invalid_payload');
        return { kind: 'rejected', reason: 'invalid_payload' };
      }

      const ctx: EventContext = {
        tx,
        device,
        repo,
        now,
        deviceTs: row.device_ts,
        eventId: row.event_id,
        events: collector,
        logger: log,
        deps,
      };

      try {
        await (handlers[type] as EventHandler<KnownEventType>)(ctx, parsed.data);
      } catch (error) {
        if (!isAppError(error)) throw error;
        // Rechazo de negocio: se marca procesado con el motivo para no reintentar basura.
        // Los handlers validan antes de escribir, asi que no hay efectos parciales que deshacer.
        log.warn({ code: error.code, ...error.context }, `evento rechazado: ${error.message}`);
        await markProcessed(tx, row.id, now, error.code);
        return { kind: 'rejected', reason: error.code };
      }

      await markProcessed(tx, row.id, now, null);
      return { kind: 'applied' };
    });

    // Recien con el commit hecho se entera el resto del sistema.
    await collector.flush();
    return outcome;
  } catch (error) {
    // La transaccion ya hizo rollback: el intento se anota fuera de ella.
    await deps.prisma.deviceEvent.updateMany({
      where: { eventId },
      data: {
        processAttempts: { increment: 1 },
        processError: (error instanceof Error ? error.message : String(error)).slice(0, 200),
      },
    });
    throw error;
  }
}

async function markProcessed(tx: Tx, id: string, at: Date, error: string | null): Promise<void> {
  await tx.deviceEvent.update({
    where: { id },
    data: { processedAt: at, processError: error, processAttempts: { increment: 1 } },
  });
}

// --- Sweeper -------------------------------------------------------------------

/**
 * Job `event-sweeper` (ADR 0018): eventos sin `processed_at` mas viejos de 60 s y
 * con menos de 10 intentos. Cada uno se procesa en su transaccion; si un request
 * lo tiene bloqueado en ese momento, `processStoredEvent` espera el lock y lo
 * encuentra ya procesado.
 */
export async function sweepUnprocessedEvents(
  deps: EventsDeps,
): Promise<{ processed: number; failed: number }> {
  const cutoff = new Date(deps.clock.now().getTime() - SWEEPER_MIN_AGE_MS);
  const rows = await deps.prisma.deviceEvent.findMany({
    where: {
      processedAt: null,
      receivedAt: { lt: cutoff },
      processAttempts: { lt: MAX_PROCESS_ATTEMPTS },
    },
    orderBy: { receivedAt: 'asc' },
    take: SWEEPER_BATCH,
    select: { eventId: true, processAttempts: true },
  });

  let processed = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await processStoredEvent(deps, row.eventId);
      processed += 1;
    } catch (error) {
      failed += 1;
      const attempts = row.processAttempts + 1;
      if (attempts >= MAX_PROCESS_ATTEMPTS) {
        deps.logger.error(
          { err: error, event_id: row.eventId, attempts },
          'evento agoto los reintentos: requiere intervencion',
        );
      } else {
        deps.logger.warn(
          { err: error, event_id: row.eventId, attempts },
          'sweeper: reprocesar fallo',
        );
      }
    }
  }
  if (rows.length > 0)
    deps.logger.info({ found: rows.length, processed, failed }, 'sweeper de eventos');
  return { processed, failed };
}

/** Eventos sin procesar que ya agotaron los intentos: lo que el admin tiene que mirar. */
export async function countStuckEvents(prisma: PrismaClient): Promise<number> {
  return prisma.deviceEvent.count({
    where: { processedAt: null, processAttempts: { gte: MAX_PROCESS_ATTEMPTS } },
  });
}

export type { EventEnvelope };
