import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DeviceSimulator } from './device.js';
import { newSimState, readSimState, writeSimState, type SimState } from './state.js';

/**
 * Los pastilleros del simulador web: uno por archivo `<codigo>.json` en la carpeta de
 * estado (fuera de git). Todos corren a la vez, como pastilleros reales encendidos; la
 * vista muestra el que se elige.
 */

const STATE_FILE = /^PB-[A-Z0-9]{6}\.json$/;

export interface SimRegistryOptions {
  readonly storeDir: string;
  readonly baseUrl: string;
  readonly now?: () => number;
  readonly fetchImpl?: typeof fetch;
  /** Cada linea del log de un pastillero (nunca trae secretos). */
  readonly onLog?: (code: string, text: string) => void;
}

export interface DeviceListItem {
  readonly code: string;
  readonly nickname: string;
  readonly v: number;
  readonly alarms: number;
  readonly wifi: 'online' | 'offline' | 'portal';
  readonly ringing: boolean;
}

export class SimRegistry {
  readonly #options: SimRegistryOptions;
  readonly #devices = new Map<string, DeviceSimulator>();
  readonly #ticking = new Set<string>();

  constructor(options: SimRegistryOptions) {
    this.#options = options;
  }

  /** Levanta cada pastillero guardado: arranque en frio, como al ponerle pilas. */
  async loadAll(): Promise<void> {
    if (!existsSync(this.#options.storeDir)) return;
    const files = readdirSync(this.#options.storeDir).filter((f) => STATE_FILE.test(f));
    for (const file of files) {
      const state = readSimState(join(this.#options.storeDir, file));
      if (state !== null && !this.#devices.has(state.code)) await this.#start(state).boot();
    }
  }

  list(): DeviceListItem[] {
    return [...this.#devices.values()]
      .map((sim) => {
        const snap = sim.snapshot();
        return {
          code: snap.code,
          nickname: snap.nickname,
          v: snap.v,
          alarms: snap.alarms.length,
          wifi: snap.wifi,
          ringing: snap.ringing !== null,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  get(code: string): DeviceSimulator | undefined {
    return this.#devices.get(code);
  }

  all(): DeviceSimulator[] {
    return [...this.#devices.values()].sort((a, b) => a.code.localeCompare(b.code));
  }

  /** Un pastillero recien provisionado: se guarda su estado (con el apodo) y arranca. */
  async create(
    code: string,
    secretHex: string,
    tz: string,
    prefs: { readonly nickname?: string; readonly autoPair?: boolean } = {},
  ): Promise<DeviceSimulator> {
    const state = newSimState(code, secretHex, tz);
    if (prefs.nickname !== undefined && prefs.nickname.trim() !== '') {
      state.nickname = prefs.nickname.trim();
    }
    if (prefs.autoPair !== undefined) state.autoPair = prefs.autoPair;
    const sim = this.#start(state);
    await sim.boot();
    return sim;
  }

  /** Un segundo para todos; si uno esta ocupado (un envio lento), ese se saltea. */
  async tickAll(): Promise<void> {
    await Promise.all(
      [...this.#devices.values()].map(async (sim) => {
        if (this.#ticking.has(sim.code)) return;
        this.#ticking.add(sim.code);
        try {
          await sim.tick();
        } finally {
          this.#ticking.delete(sim.code);
        }
      }),
    );
  }

  #start(state: SimState): DeviceSimulator {
    const path = join(this.#options.storeDir, `${state.code}.json`);
    const sim = new DeviceSimulator({
      state,
      baseUrl: this.#options.baseUrl,
      now: this.#options.now ?? Date.now,
      save: (s) => {
        writeSimState(path, s);
      },
      log: (text) => this.#options.onLog?.(state.code, text),
      ...(this.#options.fetchImpl !== undefined ? { fetchImpl: this.#options.fetchImpl } : {}),
    });
    writeSimState(path, state);
    this.#devices.set(state.code, sim);
    return sim;
  }
}
