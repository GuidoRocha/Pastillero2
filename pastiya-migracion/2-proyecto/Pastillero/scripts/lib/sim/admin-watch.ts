import { z } from 'zod';
import type { SimRegistry } from './registry.js';

/**
 * Lo que el backend sabe de los pastilleros del simulador (ADR 0028): vinculos y la
 * vinculacion pendiente de cada uno, del admin (`GET /admin` en JSON, telefonos
 * enmascarados). Una sola consulta cada pocos segundos para todos: el admin tiene un tope
 * de 60 pedidos por minuto.
 *
 * Con "vincular solo" prendido en un pastillero, cuando alguien manda su codigo al bot
 * (vinculacion pendiente) se aprieta el boton una vez por esa vinculacion. Nunca mientras
 * suena una alarma: ahi el boton confirmaria la toma.
 *
 * Solo consulta si hace falta: con la vista "Todos" abierta (la pide cada 2 s) o con algun
 * pastillero en "vincular solo". Sin eso no le pega al admin ni le llena el log al backend.
 */

export const ADMIN_POLL_MS = 4_000;
const ADMIN_TIMEOUT_MS = 10_000;
/** Cuanto dura el interes de la vista despues de su ultimo pedido. */
const VIEW_INTEREST_MS = 15_000;

const adminList = z.object({
  devices: z.array(
    z.object({
      deviceCode: z.string(),
      lastSeenAt: z.string().nullable(),
      links: z.array(
        z.object({
          channel: z.string(),
          externalId: z.string(),
          role: z.string(),
          optinAt: z.string().nullable(),
          notificationsEnabled: z.boolean(),
        }),
      ),
      // Un backend anterior a ADR 0028 no la manda: se toma como "ninguna".
      pendingPairing: z
        .object({
          channel: z.string(),
          externalId: z.string(),
          role: z.string(),
          expiresAt: z.string(),
        })
        .nullish()
        .transform((p) => p ?? null),
    }),
  ),
});

export interface BackendView {
  readonly lastSeenAt: string | null;
  readonly links: readonly {
    readonly role: string;
    readonly channel: string;
    readonly contact: string;
    readonly consent: boolean;
    readonly notificationsEnabled: boolean;
  }[];
  readonly pendingPairing: {
    readonly role: string;
    readonly channel: string;
    readonly contact: string;
    readonly expiresAt: string;
  } | null;
}

export interface AdminWatcherOptions {
  readonly backendUrl: string;
  readonly adminToken: string | undefined;
  readonly registry: Pick<SimRegistry, 'all'>;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
}

export class AdminWatcher {
  readonly #options: AdminWatcherOptions;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  #devices = new Map<string, BackendView>();
  #fetchedAt: number | null = null;
  #error: string | null = null;
  /** Vinculaciones ya atendidas (codigo + vencimiento): un solo boton por cada una. */
  readonly #handled = new Set<string>();
  /** La consulta en curso: quien pide otra mientras tanto espera esa, no arranca una segunda. */
  #inflight: Promise<void> | null = null;
  #viewedAt: number | null = null;

  constructor(options: AdminWatcherOptions) {
    this.#options = options;
    this.#fetch = options.fetchImpl ?? fetch;
    this.#now = options.now ?? Date.now;
  }

  get enabled(): boolean {
    return this.#options.adminToken !== undefined;
  }

  get fetchedAt(): number | null {
    return this.#fetchedAt;
  }

  get error(): string | null {
    return this.#error;
  }

  view(code: string): BackendView | null {
    return this.#devices.get(code) ?? null;
  }

  /** La vista "Todos" esta abierta: vale la pena seguir consultando. */
  touch(): void {
    this.#viewedAt = this.#now();
  }

  /** Si la proxima vuelta consulta: alguien mira la vista o hay "vincular solo" prendido. */
  get wanted(): boolean {
    const viewed = this.#viewedAt !== null && this.#now() - this.#viewedAt < VIEW_INTEREST_MS;
    return viewed || this.#options.registry.all().some((sim) => sim.autoPair);
  }

  /** Una consulta al admin y, si hace falta, los botones de "vincular solo". */
  poll(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    this.#inflight ??= this.#pollOnce().finally(() => {
      this.#inflight = null;
    });
    return this.#inflight;
  }

  async #pollOnce(): Promise<void> {
    try {
      const response = await this.#fetch(
        `${this.#options.backendUrl.replace(/\/$/, '')}/admin?format=json`,
        {
          headers: {
            authorization: `Bearer ${this.#options.adminToken ?? ''}`,
            accept: 'application/json',
          },
          signal: AbortSignal.timeout(ADMIN_TIMEOUT_MS),
        },
      );
      if (!response.ok) {
        this.#error = `el admin respondio ${response.status}`;
        return;
      }
      const list = adminList.parse(await response.json());
      this.#devices = new Map(
        list.devices.map((d) => [
          d.deviceCode,
          {
            lastSeenAt: d.lastSeenAt,
            links: d.links.map((l) => ({
              role: l.role,
              channel: l.channel,
              contact: l.externalId,
              consent: l.optinAt !== null,
              notificationsEnabled: l.notificationsEnabled,
            })),
            pendingPairing:
              d.pendingPairing === null
                ? null
                : {
                    role: d.pendingPairing.role,
                    channel: d.pendingPairing.channel,
                    contact: d.pendingPairing.externalId,
                    expiresAt: d.pendingPairing.expiresAt,
                  },
          },
        ]),
      );
      this.#fetchedAt = this.#now();
      this.#error = null;
    } catch (error) {
      this.#error = `no se pudo leer el admin: ${error instanceof Error ? error.message : String(error)}`;
      return;
    }
    try {
      await this.#autoPair();
    } catch (error) {
      this.#error = `vincular solo fallo: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  /** Cada `intervalMs`, una consulta si hace falta; devuelve la funcion que lo corta. */
  start(intervalMs = ADMIN_POLL_MS): () => void {
    const round = (): void => {
      if (this.wanted) void this.poll();
    };
    round();
    const timer = setInterval(round, intervalMs);
    timer.unref();
    return () => clearInterval(timer);
  }

  async #autoPair(): Promise<void> {
    for (const sim of this.#options.registry.all()) {
      const pending = this.#devices.get(sim.code)?.pendingPairing;
      if (pending === null || pending === undefined || !sim.autoPair) continue;
      const key = `${sim.code}|${pending.expiresAt}`;
      if (this.#handled.has(key)) continue;
      const result = await sim.pairButton(
        `${pending.contact} mando el codigo (${pending.role === 'caregiver' ? 'cuidador' : 'titular'}): boton apretado`,
      );
      // Si suena una alarma o esta el portal abierto, se reintenta en la proxima consulta.
      if (result === 'button_press') this.#handled.add(key);
    }
  }
}
