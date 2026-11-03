import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { CompactAlarm } from '../../../src/modules/alarms/types.js';

/**
 * Estado persistido de un pastillero simulado: lo que el firmware guarda en flash
 * (spec del firmware §9). Un JSON por pastillero en `.device-sim/<codigo>.json`, fuera de
 * git. Lo comparten el CLI (`sim:device`) y la web (`sim:web`): no correr los dos con el
 * mismo pastillero a la vez.
 *
 * `secretHex` solo se usa para firmar: nunca sale en un snapshot, un log ni una respuesta.
 */

export interface QueuedEvent {
  readonly id: string;
  readonly type: string;
  readonly ts: number;
  readonly [key: string]: unknown;
}

export interface SimState {
  code: string;
  secretHex: string;
  tz: string;
  v: number;
  alarms: CompactAlarm[];
  boot: number;
  seq: number;
  batteryMv: number;
  fw: string;
  queue: QueuedEvent[];
  offline: boolean;
  lastBatch: QueuedEvent[];
  /** Proximo id provisorio para una alarma creada en el pastillero (ADR 0020). */
  nextProvisionalId?: number;
  /** Eventos que se descartaron por el tope de la cola; viajan en el proximo `boot`. */
  dropped?: number;
  /** Intervalo de sync: el que manda el servidor o 1 minuto (solo simulador). */
  syncMode?: 'server' | 'fast';
  /** Si la vista muestra la pantalla OLED (solo simulador). */
  display?: boolean;
  /** Apodo para saber de que tester es (solo en esta PC; nunca va al backend). */
  nickname?: string;
  /** "Vincular solo": aprieta el boton cuando alguien manda el codigo (solo simulador). */
  autoPair?: boolean;
}

export function newSimState(code: string, secretHex: string, tz: string): SimState {
  return {
    code,
    secretHex,
    tz,
    v: 0,
    alarms: [],
    boot: 0,
    seq: 0,
    batteryMv: 4100,
    fw: 'sim-1.0.0',
    queue: [],
    offline: false,
    lastBatch: [],
  };
}

/** `null` si el archivo no existe o no es un estado de pastillero. */
export function readSimState(path: string): SimState | null {
  if (!existsSync(path)) return null;
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<SimState>;
  if (typeof parsed.code !== 'string' || typeof parsed.secretHex !== 'string') return null;
  return parsed as SimState;
}

/** Escritura atomica (temporal + rename): un corte a mitad no deja el JSON roto. */
export function writeSimState(path: string, state: SimState): void {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, JSON.stringify(state, null, 2));
  renameSync(temporary, path);
}
