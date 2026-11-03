import { timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from '../../config.js';
import { NotFoundError, UnauthorizedError, ValidationError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import { metrics } from '../../shared/metrics.js';
import {
  ADMIN_RATE_LIMIT_MAX,
  ipRateLimitHook,
  IP_RATE_LIMIT_WINDOW_MS,
  SlidingWindowRateLimiter,
} from '../../shared/rate-limit.js';
import { ianaZoneExists, type Clock } from '../../shared/time.js';
import { texts } from '../../texts/es-AR.js';
import { provisionDevice } from '../devices/provisioning.js';
import type { DeviceRepository } from '../devices/repository.js';
import type { Outbox } from '../notifications/outbox.js';
import { devicePage, devicesPage, lookupPage, metricsPage, page, provisionPage } from './html.js';
import { AdminRepository } from './repository.js';

/**
 * Panel de administracion (spec §13): HTML server-side y JSON bajo `/admin`,
 * protegido con `Authorization: Bearer ADMIN_TOKEN` (comparacion en tiempo
 * constante) y rate limit por IP. Sin `ADMIN_TOKEN` el plugin no registra nada.
 *
 * Con `Accept: application/json` (o `?format=json`) las vistas devuelven JSON;
 * si no, HTML. Los numeros de telefono se muestran enmascarados.
 */

export interface AdminRoutesOptions {
  readonly config: Config;
  readonly prisma: PrismaClient;
  readonly repo: DeviceRepository;
  readonly outbox: Outbox;
  readonly clock: Clock;
  readonly logger: Logger;
}

export const ADMIN_BODY_LIMIT = 64 * 1024;

function wantsJson(request: FastifyRequest): boolean {
  const query = request.query as { format?: string } | undefined;
  if (query?.format === 'json') return true;
  const accept = request.headers.accept ?? '';
  return accept.includes('application/json') && !accept.includes('text/html');
}

function tokenMatches(expected: string, header: string | undefined): boolean {
  if (header === undefined || !header.startsWith('Bearer ')) return false;
  const given = header.slice('Bearer '.length).trim();
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export const adminRoutes: FastifyPluginAsync<AdminRoutesOptions> = async (fastify, options) => {
  const token = options.config.security.adminToken;
  if (token === undefined) {
    options.logger.warn('ADMIN_TOKEN no definido: el panel /admin no se registra');
    return;
  }
  const admin = new AdminRepository(options.prisma);
  const limiter = new SlidingWindowRateLimiter(
    options.clock,
    ADMIN_RATE_LIMIT_MAX,
    IP_RATE_LIMIT_WINDOW_MS,
  );

  // Los formularios del HTML mandan x-www-form-urlencoded; Fastify solo trae JSON.
  fastify.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string', bodyLimit: ADMIN_BODY_LIMIT },
    (_request, body, done) => {
      done(null, Object.fromEntries(new URLSearchParams(body as string)));
    },
  );

  fastify.addHook('onRequest', ipRateLimitHook(limiter, 'admin'));
  fastify.addHook('onRequest', async (request) => {
    if (!tokenMatches(token, request.headers.authorization)) {
      request.log.warn('admin: token invalido o ausente');
      throw new UnauthorizedError('No autorizado', { reason: 'bad_admin_token' });
    }
  });
  fastify.addHook('onSend', async (_request, reply) => {
    void reply.header('cache-control', 'no-store');
    void reply.header(
      'content-security-policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
    );
  });

  const html = (reply: FastifyReply, title: string, body: string) =>
    reply.type('text/html; charset=utf-8').send(page(title, body));

  fastify.get('/admin', async (request, reply) => {
    const devices = await admin.listDevices(options.clock.now());
    if (wantsJson(request)) return reply.send({ devices: devices.map(maskLinks) });
    return html(reply, texts.admin.navDevices, devicesPage(devices, options.clock.now()));
  });

  fastify.get<{ Params: { code: string }; Querystring: { flash?: string } }>(
    '/admin/devices/:code',
    async (request, reply) => {
      const detail = await admin.deviceDetail(
        request.params.code.toUpperCase(),
        options.clock.now(),
      );
      if (detail === null) throw new NotFoundError(texts.admin.deviceNotFound);
      if (wantsJson(request)) {
        return reply.send({
          ...detail,
          device: maskLinks(detail.device),
          notifications: detail.notifications.map(maskNotification),
        });
      }
      const flash = request.query.flash === 'resent' ? texts.admin.resent : null;
      return html(reply, detail.device.deviceCode, devicePage(detail, options.clock.now(), flash));
    },
  );

  fastify.get<{ Querystring: { phone?: string } }>('/admin/lookup', async (request, reply) => {
    const query = (request.query.phone ?? '').replace(/[^0-9a-zA-Z_-]/g, '');
    const result = query.length >= 4 ? await admin.lookupByExternalId(query) : null;
    if (wantsJson(request)) {
      if (result === null) throw new ValidationError(texts.admin.lookupTooShort);
      return reply.send({
        links: result.links.map((l) => ({ ...l, externalId: mask(l.externalId) })),
        notifications: result.notifications.map(maskNotification),
        lastInbound: result.lastInbound,
      });
    }
    return html(
      reply,
      texts.admin.navLookup,
      lookupPage(query, result, options.config.defaultTz, options.clock.now()),
    );
  });

  fastify.get('/admin/metrics', async (request, reply) => {
    const now = options.clock.now();
    const [delivery, events] = await Promise.all([admin.deliveryStats(now), admin.eventStats(now)]);
    const snapshot = metrics.snapshot();
    if (wantsJson(request)) {
      return reply.send({ delivery, events_24h: events, process: snapshot });
    }
    return html(
      reply,
      texts.admin.navMetrics,
      metricsPage(delivery, events, snapshot.counters, snapshot.latencies, snapshot.startedAt),
    );
  });

  fastify.post<{ Params: { id: string } }>(
    '/admin/notifications/:id/resend',
    { bodyLimit: ADMIN_BODY_LIMIT },
    async (request, reply) => {
      const id = z.string().uuid().safeParse(request.params.id);
      if (!id.success) throw new ValidationError(texts.admin.badId);
      const now = options.clock.now();
      const created = await options.prisma.$transaction((tx) =>
        options.outbox.resend(tx, id.data, now),
      );
      if (created === null) throw new NotFoundError(texts.admin.notificationNotFound);
      request.log.info({ notification_id: id.data, resent_as: created }, 'admin: reenvio');
      if (wantsJson(request)) return reply.code(201).send({ id: created });
      const original = await options.prisma.notification.findUnique({
        where: { id: id.data },
        select: { device: { select: { deviceCode: true } } },
      });
      return reply.redirect(
        `/admin/devices/${original?.device.deviceCode ?? ''}?flash=resent`,
        303,
      );
    },
  );

  fastify.get('/admin/provision', async (_request, reply) =>
    html(reply, texts.admin.navProvision, provisionPage(null, options.config.defaultTz)),
  );

  fastify.post<{ Body: { tz?: string } | undefined }>(
    '/admin/provision',
    { bodyLimit: ADMIN_BODY_LIMIT },
    async (request, reply) => {
      const tz = (request.body?.tz ?? options.config.defaultTz).trim();
      if (!ianaZoneExists(tz)) throw new ValidationError(texts.admin.badTz);
      const result = await provisionDevice(
        { repo: options.repo, config: options.config, clock: options.clock },
        { tz },
      );
      request.log.info({ device_code: result.deviceCode }, 'admin: pastillero provisionado');
      if (wantsJson(request)) {
        return reply
          .code(201)
          .send({ deviceCode: result.deviceCode, secretHex: result.secretHex, tz: result.tz });
      }
      return html(reply, texts.admin.navProvision, provisionPage(result, options.config.defaultTz));
    },
  );
};

function mask(value: string): string {
  return value.length <= 4 ? '***' : `***${value.slice(-4)}`;
}

function maskLinks<
  T extends {
    links: readonly { externalId: string }[];
    pendingPairing: { externalId: string } | null;
  },
>(device: T): T {
  return {
    ...device,
    links: device.links.map((l) => ({ ...l, externalId: mask(l.externalId) })),
    pendingPairing:
      device.pendingPairing === null
        ? null
        : { ...device.pendingPairing, externalId: mask(device.pendingPairing.externalId) },
  };
}

function maskNotification<T extends { linkExternalId: string }>(n: T): T {
  return { ...n, linkExternalId: mask(n.linkExternalId) };
}
