import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { AdminWatcher } from './admin-watch.js';
import type { DeviceSimulator } from './device.js';
import type { SimRegistry } from './registry.js';

/**
 * Servidor del simulador web (`npm run sim:web`, ADR 0026). Solo desarrollo:
 *
 * - escucha solo en 127.0.0.1 y rechaza cualquier `Host` u `Origin` que no sea el propio
 *   (defensa contra DNS rebinding y contra que otra pagina le mande acciones);
 * - el proceso Node guarda los secretos y firma; el navegador recibe snapshots por SSE y
 *   manda acciones por POST. Un snapshot nunca trae el secreto;
 * - "Nuevo pastillero" y "lo que le llego a los contactos" usan el admin del backend con
 *   `ADMIN_TOKEN`, que tampoco sale de este proceso.
 */

const PUBLIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'sim-web');
const BODY_LIMIT = 64 * 1024;
const SSE_THROTTLE_MS = 250;
const SSE_PING_MS = 15_000;
const BACKEND_TIMEOUT_MS = 15_000;
const CONTACT_NOTIFICATIONS = 15;

const STATIC: Readonly<Record<string, { readonly file: string; readonly type: string }>> = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
  '/style.css': { file: 'style.css', type: 'text/css; charset=utf-8' },
};

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// --- contrato de las acciones (zod en el borde) --------------------------------------------

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'hora HH:MM');
const bit = z.union([z.literal(0), z.literal(1)]);
const empty = z.object({}).strict();

const configAlarm = z
  .object({
    i: z.number().int().min(1).max(32_767).optional(),
    t: hhmm,
    d: z.number().int().min(1).max(127),
    p: bit,
    n: z.string().trim().min(1).max(24),
    a: bit,
  })
  .strict();

const ACTIONS = {
  button: empty,
  'button-hold': empty,
  'portal-save': empty,
  sync: empty,
  'power-cut': empty,
  'config-enter': empty,
  'config-cancel': empty,
  wifi: z.object({ on: z.boolean() }).strict(),
  battery: z.object({ mv: z.number().int().min(2_500).max(5_000) }).strict(),
  'sync-mode': z.object({ mode: z.enum(['server', 'fast']) }).strict(),
  'test-alarm': z.object({ minutes: z.number().int().min(1).max(60).optional() }).strict(),
  'config-exit': z.object({ alarms: z.array(configAlarm).max(32) }).strict(),
  display: z.object({ on: z.boolean() }).strict(),
  nickname: z.object({ name: z.string().trim().max(40) }).strict(),
  'auto-pair': z.object({ on: z.boolean() }).strict(),
} as const;

/** "Nuevo pastillero": uno o varios de una vez, con apodo y "vincular solo". */
const createRequest = z
  .object({
    count: z.number().int().min(1).max(10).default(1),
    names: z.array(z.string().trim().max(40)).max(10).default([]),
    autoPair: z.boolean().default(false),
  })
  .strict();

type ActionName = keyof typeof ACTIONS;

async function runAction(sim: DeviceSimulator, name: ActionName, body: unknown): Promise<unknown> {
  switch (name) {
    case 'button':
      return { result: await sim.pressButton() };
    case 'button-hold':
      return { result: await sim.holdButton() };
    case 'portal-save':
      return sim.savePortal();
    case 'sync':
      return sim.syncNow();
    case 'power-cut':
      return sim.powerCut();
    case 'config-enter':
      return sim.enterConfig();
    case 'config-cancel':
      return sim.cancelConfig();
    case 'wifi':
      return sim.setWifi(ACTIONS.wifi.parse(body).on);
    case 'battery':
      return sim.setBattery(ACTIONS.battery.parse(body).mv);
    case 'sync-mode':
      return sim.setSyncMode(ACTIONS['sync-mode'].parse(body).mode);
    case 'test-alarm':
      return { alarm: await sim.addTestAlarm(ACTIONS['test-alarm'].parse(body).minutes ?? 2) };
    case 'config-exit':
      return sim.exitConfig(ACTIONS['config-exit'].parse(body).alarms);
    case 'display':
      return sim.setDisplay(ACTIONS.display.parse(body).on);
    case 'nickname':
      return sim.setPreferences({ nickname: ACTIONS.nickname.parse(body).name });
    case 'auto-pair':
      return sim.setPreferences({ autoPair: ACTIONS['auto-pair'].parse(body).on });
  }
}

// --- respuestas del admin del backend (solo lo que se usa) ----------------------------------

const provisionResponse = z.object({
  deviceCode: z.string().regex(/^PB-[A-Z0-9]{6}$/),
  secretHex: z.string().regex(/^[0-9a-f]{64}$/),
  tz: z.string().min(1),
});

const adminDetail = z.object({
  device: z.object({
    alarmsVersion: z.number(),
    lastSeenAt: z.string().nullable(),
    links: z.array(
      z.object({
        channel: z.string(),
        externalId: z.string(),
        role: z.string(),
        optinAt: z.string().nullable(),
        notificationsEnabled: z.boolean(),
        lastInboundAt: z.string().nullable(),
      }),
    ),
  }),
  notifications: z.array(
    z.object({
      kind: z.string(),
      channel: z.string(),
      linkRole: z.string(),
      linkExternalId: z.string(),
      deliveryStatus: z.string(),
      attempts: z.number(),
      lastError: z.string().nullable(),
      createdAt: z.string(),
      sentAt: z.string().nullable(),
    }),
  ),
});

export interface SimWebServerOptions {
  readonly registry: SimRegistry;
  readonly backendUrl: string;
  readonly adminToken: string | undefined;
  readonly defaultTz: string;
  /** Vinculos y vinculaciones pendientes del admin, y "vincular solo". */
  readonly watcher?: AdminWatcher;
  readonly fetchImpl?: typeof fetch;
  /** Linea para la consola del proceso (sin secretos). */
  readonly log?: (line: string) => void;
}

export function createSimWebServer(options: SimWebServerOptions): Server {
  const backend = options.backendUrl.replace(/\/$/, '');
  const fetchImpl = options.fetchImpl ?? fetch;

  const admin = async (path: string, init: RequestInit = {}): Promise<Response> => {
    if (options.adminToken === undefined) {
      throw new HttpError(
        503,
        'Falta ADMIN_TOKEN en el .env: el simulador lo usa para el admin del backend',
      );
    }
    try {
      return await fetchImpl(`${backend}${path}`, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string> | undefined),
          authorization: `Bearer ${options.adminToken}`,
          accept: 'application/json',
        },
        signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
      });
    } catch {
      // El detalle de un error de red no ayuda en la vista: alcanza con decir que no responde.
      throw new HttpError(502, `El backend no responde en ${backend}`);
    }
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const status =
        error instanceof HttpError ? error.status : error instanceof z.ZodError ? 400 : 500;
      const message =
        error instanceof z.ZodError
          ? `Datos invalidos: ${error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`
          : error instanceof Error
            ? error.message
            : String(error);
      if (status >= 500)
        options.log?.(`error ${request.method ?? ''} ${request.url ?? ''}: ${message}`);
      if (!response.headersSent) sendJson(response, status, { error: message });
      else response.end();
    });
  });

  const port = (): number => (server.address() as AddressInfo | null)?.port ?? 0;

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // Solo este origen: nada de DNS rebinding ni de otra pagina mandando acciones.
    const allowedHosts = [`127.0.0.1:${port()}`, `localhost:${port()}`];
    if (!allowedHosts.includes(request.headers.host ?? '')) {
      throw new HttpError(403, 'Host no permitido');
    }
    const origin = request.headers.origin;
    if (origin !== undefined && !allowedHosts.some((h) => origin === `http://${h}`)) {
      throw new HttpError(403, 'Origen no permitido');
    }

    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    const method = request.method ?? 'GET';
    const path = url.pathname;

    const asset = STATIC[path];
    if (method === 'GET' && asset !== undefined) {
      response.writeHead(200, { ...SECURITY_HEADERS, 'content-type': asset.type });
      response.end(readFileSync(join(PUBLIC_DIR, asset.file)));
      return;
    }

    if (method === 'GET' && path === '/api/info') {
      sendJson(response, 200, {
        backendUrl: backend,
        admin: options.adminToken !== undefined,
        defaultTz: options.defaultTz,
      });
      return;
    }

    if (path === '/api/devices') {
      if (method === 'GET') {
        sendJson(response, 200, { devices: options.registry.list() });
        return;
      }
      if (method === 'POST') {
        const wanted = createRequest.parse(await readJson(request));
        const codes: string[] = [];
        try {
          // De a uno: cada alta es un pedido al admin, que tiene tope de 60 por minuto.
          for (let i = 0; i < wanted.count; i += 1) {
            codes.push(
              await provision({ nickname: wanted.names[i] ?? '', autoPair: wanted.autoPair }),
            );
          }
        } catch (error) {
          if (codes.length === 0) throw error;
          const reason = error instanceof Error ? error.message : String(error);
          throw new HttpError(
            502,
            `Se crearon ${codes.length} de ${wanted.count} (${codes.join(', ')}): ${reason}`,
          );
        } finally {
          // Una sola consulta al admin para todo el lote, no una por pastillero.
          if (codes.length > 0) void options.watcher?.poll();
        }
        sendJson(response, 201, { codes });
        return;
      }
    }

    if (method === 'GET' && path === '/api/overview') {
      const watcher = options.watcher;
      if (watcher !== undefined) {
        // Si nadie miraba, los datos pueden ser viejos: una consulta ya, sin esperar la vuelta.
        const stale = !watcher.wanted;
        watcher.touch();
        if (stale) void watcher.poll();
      }
      sendJson(response, 200, overview());
      return;
    }

    const deviceMatch = /^\/api\/devices\/(PB-[A-Z0-9]{6})(\/.*)?$/.exec(path);
    if (deviceMatch !== null) {
      const code = deviceMatch[1] ?? '';
      const rest = deviceMatch[2] ?? '';
      const sim = options.registry.get(code);
      if (sim === undefined)
        throw new HttpError(404, `No hay un pastillero ${code} en el simulador`);

      if (method === 'GET' && rest === '') {
        sendJson(response, 200, sim.snapshot());
        return;
      }
      if (method === 'GET' && rest === '/stream') {
        stream(request, response, sim);
        return;
      }
      if (method === 'GET' && rest === '/contacts') {
        sendJson(response, 200, await contacts(code));
        return;
      }
      const action = /^\/actions\/([a-z-]+)$/.exec(rest)?.[1];
      if (method === 'POST' && action !== undefined) {
        if (!(action in ACTIONS)) throw new HttpError(404, `Accion desconocida: ${action}`);
        const name = action as ActionName;
        const body = ACTIONS[name].parse(await readJson(request));
        const result = await runAction(sim, name, body);
        // El boton pudo cerrar una vinculacion: la vista se entera sin esperar la vuelta.
        if (name === 'button') void options.watcher?.poll();
        sendJson(response, 200, { ok: true, result: result ?? null, snapshot: sim.snapshot() });
        return;
      }
    }

    throw new HttpError(404, 'No existe');
  }

  /** Todos los pastilleros con lo que sabe el backend: para atender a varios testers a la vez. */
  function overview(): unknown {
    const watcher = options.watcher;
    return {
      nowMs: Date.now(),
      admin: watcher?.enabled ?? false,
      adminError: watcher?.error ?? null,
      adminFetchedAt: watcher?.fetchedAt ?? null,
      devices: options.registry.all().map((sim) => {
        const snap = sim.snapshot();
        return {
          code: snap.code,
          nickname: snap.nickname,
          autoPair: snap.autoPair,
          v: snap.v,
          alarms: snap.alarms.length,
          wifi: snap.wifi,
          ringing:
            snap.ringing === null
              ? null
              : {
                  time: snap.ringing.time,
                  label: snap.ringing.label,
                  startedAtMs: snap.ringing.startedAtMs,
                  missedAtMs: snap.ringing.missedAtMs,
                  missedSent: snap.ringing.missedSent,
                },
          nextAlarm:
            snap.nextAlarm === null
              ? null
              : {
                  time: snap.nextAlarm.time,
                  label: snap.nextAlarm.label,
                  atMs: snap.nextAlarm.atMs,
                },
          backend: watcher?.view(snap.code) ?? null,
        };
      }),
    };
  }

  /** Mismo provisioning que el script y el admin (spec §7): el secreto queda en este proceso. */
  async function provision(prefs: { nickname: string; autoPair: boolean }): Promise<string> {
    const res = await admin('/admin/provision', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tz: options.defaultTz }),
    });
    if (res.status !== 201) {
      throw new HttpError(
        502,
        `El backend respondio ${res.status} al provisionar (¿ADMIN_TOKEN correcto?)`,
      );
    }
    const created = provisionResponse.parse(await res.json());
    await options.registry.create(created.deviceCode, created.secretHex, created.tz, prefs);
    options.log?.(`pastillero ${created.deviceCode} provisionado y encendido`);
    return created.deviceCode;
  }

  /** Vinculos y ultimas notificaciones del pastillero, del admin (telefonos enmascarados). */
  async function contacts(code: string): Promise<unknown> {
    const res = await admin(`/admin/devices/${code}`);
    if (res.status === 404) return { links: [], notifications: [], known: false };
    if (!res.ok) throw new HttpError(502, `El admin respondio ${res.status}`);
    const detail = adminDetail.parse(await res.json());
    return {
      known: true,
      alarmsVersion: detail.device.alarmsVersion,
      lastSeenAt: detail.device.lastSeenAt,
      links: detail.device.links.map((l) => ({
        role: l.role,
        channel: l.channel,
        contact: l.externalId,
        consent: l.optinAt !== null,
        notificationsEnabled: l.notificationsEnabled,
        lastInboundAt: l.lastInboundAt,
      })),
      notifications: detail.notifications.slice(0, CONTACT_NOTIFICATIONS).map((n) => ({
        kind: n.kind,
        channel: n.channel,
        role: n.linkRole,
        contact: n.linkExternalId,
        status: n.deliveryStatus,
        attempts: n.attempts,
        error: n.lastError,
        createdAt: n.createdAt,
        sentAt: n.sentAt,
      })),
    };
  }

  return server;
}

function stream(request: IncomingMessage, response: ServerResponse, sim: DeviceSimulator): void {
  response.writeHead(200, {
    ...SECURITY_HEADERS,
    'content-type': 'text/event-stream; charset=utf-8',
    connection: 'keep-alive',
  });
  const send = (): void => {
    response.write(`event: snapshot\ndata: ${JSON.stringify(sim.snapshot())}\n\n`);
  };
  let pending: NodeJS.Timeout | null = null;
  const onChange = (): void => {
    if (pending !== null) return;
    pending = setTimeout(() => {
      pending = null;
      send();
    }, SSE_THROTTLE_MS);
  };
  send();
  sim.on('change', onChange);
  const ping = setInterval(() => response.write(': ping\n\n'), SSE_PING_MS);
  request.on('close', () => {
    sim.off('change', onChange);
    clearInterval(ping);
    if (pending !== null) clearTimeout(pending);
  });
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const type = request.headers['content-type'] ?? '';
  if (!type.startsWith('application/json')) {
    throw new HttpError(415, 'Las acciones van con Content-Type: application/json');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const piece = chunk as Buffer;
    size += piece.length;
    if (size > BODY_LIMIT) throw new HttpError(413, 'Cuerpo demasiado grande');
    chunks.push(piece);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // El cuerpo no es JSON: se responde 400 con un mensaje claro.
    throw new HttpError(400, 'El cuerpo no es JSON');
  }
}
