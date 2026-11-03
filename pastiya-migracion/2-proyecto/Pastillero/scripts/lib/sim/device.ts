import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { performance } from 'node:perf_hooks';
import { DateTime } from 'luxon';
import { dayBitFromIsoNumber } from '../../../src/modules/alarms/days.js';
import type { CompactAlarm } from '../../../src/modules/alarms/types.js';
import { signRequest } from '../../../src/modules/devices/hmac.js';
import type { EventsResponse, SyncResponse } from '../../../src/modules/devices/schemas.js';
import type { QueuedEvent, SimState } from './state.js';

/**
 * Nucleo del simulador de pastillero (spec §14): lo usan el CLI (`npm run sim:device`) y
 * la web (`npm run sim:web`). Reproduce el firmware contra la API real (spec del firmware
 * §6–§10): firma con HMAC, sincroniza por version, suena 1 min / calla 1 min sin tope,
 * manda `missed` a los 3 min, confirma con el boton, portal Wi-Fi con 5 s apretado, cola de
 * eventos sin Wi-Fi y `local_change` al salir de la edicion local.
 *
 * El reloj se inyecta: el CLI puede acelerarlo; la web usa el real. La firma usa siempre
 * el reloj real, porque el servidor valida el timestamp contra el suyo.
 *
 * El secreto solo se usa para firmar: no sale en `snapshot()`, en el log ni en el registro
 * de requests (que guarda cuerpos y status, nunca headers).
 */

export const RING_PHASE_MS = 60_000;
export const MISSED_AFTER_MS = 3 * 60_000;
export const DEFAULT_SYNC_S = 3600;
export const FAST_SYNC_S = 60;
export const PORTAL_TIMEOUT_MS = 5 * 60_000;
export const PROVISIONAL_ID_START = 30_000;
export const QUEUE_MAX = 200;
export const BATCH_MAX = 20;
export const TEST_ALARM_LABEL = 'prueba';
const LOG_MAX = 200;
const REQUESTS_MAX = 50;
const OUTCOMES_MAX = 40;
const REQUEST_TIMEOUT_MS = 15_000;

export type OutcomeStatus = 'pending' | 'accepted' | 'duplicate' | 'rejected';

export interface EventOutcome {
  readonly id: string;
  readonly type: string;
  readonly ts: number;
  status: OutcomeStatus;
  reason?: string;
  at: number;
}

export interface RequestRecord {
  readonly at: number;
  readonly method: 'POST';
  readonly path: string;
  status: number | null;
  ms: number;
  readonly request: unknown;
  response: unknown;
  error?: string;
}

export interface LogLine {
  readonly at: number;
  readonly text: string;
}

/** Una alarma que se edita en el modo configuracion; sin `i`, es nueva. */
export interface ConfigAlarm {
  readonly i?: number | undefined;
  readonly t: string;
  readonly d: number;
  readonly p: 0 | 1;
  readonly n: string;
  readonly a: 0 | 1;
}

export interface DeviceSnapshot {
  readonly code: string;
  readonly tz: string;
  readonly nowMs: number;
  readonly v: number;
  readonly alarms: readonly CompactAlarm[];
  readonly batteryMv: number;
  readonly fw: string;
  readonly boot: number;
  readonly wifi: 'online' | 'offline' | 'portal';
  readonly portal: { readonly ssid: string; readonly untilMs: number } | null;
  readonly syncMode: 'server' | 'fast';
  readonly nextSyncAtMs: number;
  readonly lastSyncAtMs: number | null;
  readonly lastSyncOk: boolean | null;
  readonly ringing: {
    readonly localId: number;
    readonly label: string;
    readonly time: string;
    readonly startedAtMs: number;
    readonly missedAtMs: number;
    readonly missedSent: boolean;
    readonly phase: 'on' | 'off';
    readonly weekday: number;
    readonly period: 0 | 1;
  } | null;
  readonly nextAlarm: {
    readonly localId: number;
    readonly time: string;
    readonly label: string;
    readonly atMs: number;
    readonly weekday: number;
    readonly period: 0 | 1;
  } | null;
  readonly queue: readonly { readonly id: string; readonly type: string; readonly ts: number }[];
  readonly outcomes: readonly EventOutcome[];
  readonly requests: readonly RequestRecord[];
  readonly log: readonly LogLine[];
  readonly config: { readonly alarms: readonly CompactAlarm[] } | null;
  readonly display: boolean;
  readonly nickname: string;
  readonly autoPair: boolean;
  /** Tres parpadeos del LED al confirmar: hasta cuando mostrarlos. */
  readonly confirmedBlink: {
    readonly weekday: number;
    readonly period: 0 | 1;
    readonly untilMs: number;
  } | null;
}

export interface DeviceSimulatorOptions {
  readonly state: SimState;
  readonly baseUrl: string;
  /** Reloj del pastillero (DS3231): real en la web, acelerable en el CLI. */
  readonly now: () => number;
  /** Reloj para firmar: siempre el real. */
  readonly signNow?: () => number;
  readonly save: (state: SimState) => void;
  readonly log?: (text: string) => void;
  readonly fetchImpl?: typeof fetch;
}

interface Ringing {
  readonly alarm: CompactAlarm;
  readonly startedAtMs: number;
  missedSent: boolean;
  phase: 'on' | 'off' | null;
}

const describe = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

function periodFor(time: string): 0 | 1 {
  return Number(time.slice(0, 2)) < 15 ? 0 : 1;
}

export class DeviceSimulator extends EventEmitter {
  readonly #state: SimState;
  readonly #secret: Buffer;
  readonly #baseUrl: string;
  readonly #now: () => number;
  readonly #signNow: () => number;
  readonly #save: (state: SimState) => void;
  readonly #print: ((text: string) => void) | undefined;
  readonly #fetch: typeof fetch;

  // Memoria RTC: se pierde con un corte de energia.
  #ringing: Ringing | null = null;
  #portalUntilMs: number | null = null;
  #config: { alarms: CompactAlarm[] } | null = null;
  #confirmedBlink: DeviceSnapshot['confirmedBlink'] = null;

  // Cosas del proceso: disparos ya hechos, proximo sync y lo que muestra la vista.
  readonly #firedToday = new Set<string>();
  #lastMinuteKey = '';
  #nextSyncS = DEFAULT_SYNC_S;
  #nextSyncAtMs = 0;
  #lastSyncAtMs: number | null = null;
  #lastSyncOk: boolean | null = null;
  readonly #requests: RequestRecord[] = [];
  readonly #outcomes: EventOutcome[] = [];
  readonly #lines: LogLine[] = [];
  #chain: Promise<unknown> = Promise.resolve();

  constructor(options: DeviceSimulatorOptions) {
    super();
    this.#state = options.state;
    this.#secret = Buffer.from(options.state.secretHex, 'hex');
    if (this.#secret.length !== 32) {
      throw new Error('El secreto tiene que ser 32 bytes en hex (64 caracteres)');
    }
    this.#baseUrl = options.baseUrl.replace(/\/$/, '');
    this.#now = options.now;
    this.#signNow = options.signNow ?? Date.now;
    this.#save = options.save;
    this.#print = options.log;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  get code(): string {
    return this.#state.code;
  }

  // --- acciones (una por vez: nunca dos envios en paralelo) --------------------------------

  /** Arranque en frio: sube `boot`, manda `boot` y sincroniza (spec del firmware §11). */
  boot(): Promise<void> {
    return this.#exclusive(async () => {
      this.#state.boot += 1;
      this.#state.seq = 0;
      const dropped = this.#state.dropped ?? 0;
      this.#state.dropped = 0;
      this.#enqueue('boot', { fw: this.#state.fw, dropped });
      await this.#flush();
      await this.#sync('boot');
    });
  }

  /** Un segundo del firmware: alarmas a la hora, patron 1/1, `missed`, portal y sync. */
  tick(): Promise<void> {
    return this.#exclusive(() => this.#tick());
  }

  /** Pulsacion corta: confirma si suena; si no, `button_press` (sirve para vincular). */
  pressButton(): Promise<'confirmed' | 'button_press' | 'ignored'> {
    return this.#exclusive(async () => {
      if (this.#portalUntilMs !== null) {
        this.#log('boton: el portal Wi-Fi esta abierto, se ignora');
        return 'ignored';
      }
      if (this.#ringing !== null) {
        await this.#confirm();
        return 'confirmed';
      }
      this.#log('boton apretado fuera de una alarma (button_press)');
      this.#enqueue('button_press');
      await this.#flush();
      await this.#sync('button');
      return 'button_press';
    });
  }

  /** 5 s apretado: si suena confirma (cuenta el flanco); si no, portal Wi-Fi por 5 min. */
  holdButton(): Promise<'confirmed' | 'portal'> {
    return this.#exclusive(async () => {
      if (this.#ringing !== null) {
        await this.#confirm();
        return 'confirmed';
      }
      this.#portalUntilMs = this.#now() + PORTAL_TIMEOUT_MS;
      this.#log(
        `doble beep: portal Wi-Fi ${this.#ssid()} abierto por 5 min (sin conexion al servidor)`,
      );
      return 'portal';
    });
  }

  /** En el portal se guardaron las credenciales: se cierra y vuelve a conectar. */
  savePortal(): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#portalUntilMs === null) return;
      this.#portalUntilMs = null;
      this.#log('portal Wi-Fi: credenciales guardadas, vuelve a conectar');
      await this.#flush();
      await this.#sync('timer');
    });
  }

  setWifi(on: boolean): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#state.offline === !on) return;
      this.#state.offline = !on;
      this.#persist();
      this.#log(
        on
          ? `Wi-Fi ENCENDIDO: enviando ${this.#state.queue.length} encolados`
          : 'Wi-Fi APAGADO: los eventos se encolan',
      );
      if (on) {
        await this.#flush();
        await this.#sync('timer');
      }
    });
  }

  setBattery(mv: number): Promise<void> {
    return this.#exclusive(async () => {
      this.#state.batteryMv = mv;
      this.#log(`pilas: ${mv} mV`);
      this.#enqueue('battery', { mv });
      await this.#flush();
      await this.#sync('timer');
    });
  }

  syncNow(): Promise<void> {
    return this.#exclusive(() => this.#sync('timer'));
  }

  setSyncMode(mode: 'server' | 'fast'): Promise<void> {
    return this.#exclusive(async () => {
      this.#state.syncMode = mode;
      this.#persist();
      this.#nextSyncAtMs = Math.min(this.#nextSyncAtMs, this.#now() + this.#syncIntervalS() * 1000);
      this.#log(
        mode === 'fast' ? 'sync cada 1 min (solo simulador)' : 'sync con el intervalo del servidor',
      );
      await Promise.resolve();
    });
  }

  setDisplay(on: boolean): Promise<void> {
    return this.#exclusive(async () => {
      this.#state.display = on;
      this.#persist();
      await Promise.resolve();
    });
  }

  /** Apodo y "vincular solo": preferencias del simulador, solo en el archivo local. */
  setPreferences(prefs: {
    readonly nickname?: string;
    readonly autoPair?: boolean;
  }): Promise<void> {
    return this.#exclusive(async () => {
      if (prefs.nickname !== undefined) this.#state.nickname = prefs.nickname.trim();
      if (prefs.autoPair !== undefined) {
        this.#state.autoPair = prefs.autoPair;
        this.#log(
          prefs.autoPair
            ? 'vincular solo: el boton se aprieta cuando alguien mande el codigo'
            : 'vincular solo: apagado',
        );
      }
      this.#persist();
      await Promise.resolve();
    });
  }

  /**
   * El boton para cerrar una vinculacion pendiente: solo si no suena una alarma (ahi el
   * boton confirmaria la toma) y si no esta abierto el portal.
   */
  pairButton(reason: string): Promise<'button_press' | 'ringing' | 'portal'> {
    return this.#exclusive(async () => {
      if (this.#ringing !== null) return 'ringing';
      if (this.#portalUntilMs !== null) return 'portal';
      this.#log(`vincular solo: ${reason}`);
      this.#enqueue('button_press');
      await this.#flush();
      await this.#sync('button');
      return 'button_press';
    });
  }

  /**
   * Alarma de prueba hoy, en `minutes` minutos redondeando al minuto siguiente, creada como
   * en el pastillero: id provisorio y `local_change` con el set completo.
   */
  addTestAlarm(minutes = 2): Promise<CompactAlarm> {
    return this.#exclusive(async () => {
      let at = DateTime.fromMillis(this.#now(), { zone: this.#state.tz }).plus({ minutes });
      if (at.second > 0 || at.millisecond > 0) at = at.startOf('minute').plus({ minutes: 1 });
      // Nunca a la misma hora que otra del mismo dia: el servidor rechazaria el set entero.
      while (
        this.#state.alarms.some(
          (a) =>
            a.a === 1 &&
            a.t === at.toFormat('HH:mm') &&
            (a.d & dayBitFromIsoNumber(at.weekday)) !== 0,
        )
      ) {
        at = at.plus({ minutes: 1 });
      }
      const alarm: CompactAlarm = {
        i: this.#nextProvisionalId(),
        t: at.toFormat('HH:mm'),
        d: dayBitFromIsoNumber(at.weekday),
        p: periodFor(at.toFormat('HH:mm')),
        n: TEST_ALARM_LABEL,
        a: 1,
      };
      this.#log(
        `alarma de prueba en el pastillero: #${alarm.i} ${alarm.t} (local_change base_v=${this.#state.v})`,
      );
      await this.#commitLocalChange([...this.#state.alarms, alarm]);
      return alarm;
    });
  }

  /** Corte de energia: se pierde la memoria RTC; la flash (cola, alarmas, `boot`) queda. */
  powerCut(): Promise<void> {
    return this.#exclusive(async () => {
      const lost = this.#ringing;
      this.#ringing = null;
      this.#portalUntilMs = null;
      this.#config = null;
      this.#confirmedBlink = null;
      this.#log(
        lost === null
          ? 'corte de energia: se pierde la memoria RTC'
          : `corte de energia: se pierde la memoria RTC y la alarma #${lost.alarm.i} que sonaba no se retoma (limite conocido, ADR 0002 del firmware)`,
      );
      this.#state.boot += 1;
      this.#state.seq = 0;
      const dropped = this.#state.dropped ?? 0;
      this.#state.dropped = 0;
      this.#enqueue('boot', { fw: this.#state.fw, dropped });
      await this.#flush();
      await this.#sync('boot');
    });
  }

  enterConfig(): Promise<void> {
    return this.#exclusive(async () => {
      this.#config = { alarms: this.#state.alarms.map((a) => ({ ...a })) };
      this.#log('modo configuracion: editando las alarmas en el pastillero');
      this.#changed();
      await Promise.resolve();
    });
  }

  cancelConfig(): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#config === null) return;
      this.#config = null;
      this.#log('modo configuracion: cancelado, sin cambios');
      await Promise.resolve();
    });
  }

  /** Salir del modo configuracion: un solo `local_change` con el set completo (ADR 0016). */
  exitConfig(alarms: readonly ConfigAlarm[]): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#config === null) throw new Error('El pastillero no esta en modo configuracion');
      this.#config = null;
      const set = alarms.map((a): CompactAlarm => ({
        i: a.i ?? this.#nextProvisionalId(),
        t: a.t,
        d: a.d,
        p: a.p,
        n: a.n,
        a: a.a,
      }));
      this.#log(
        `modo configuracion: sale con ${set.length} alarmas (local_change base_v=${this.#state.v})`,
      );
      await this.#commitLocalChange(set);
    });
  }

  /** Edicion local directa (teclas `e` y `n` del CLI). */
  commitLocalChange(alarms: readonly CompactAlarm[]): Promise<void> {
    return this.#exclusive(() => this.#commitLocalChange(alarms));
  }

  /** Reenvia el ultimo lote: tiene que volver como duplicado (idempotencia). */
  resendLastBatch(): Promise<void> {
    return this.#exclusive(async () => {
      if (this.#state.lastBatch.length === 0) {
        this.#log('no hay un lote previo para reenviar');
        return;
      }
      this.#log(
        `reenviando el ultimo lote (${this.#state.lastBatch.length} eventos): deberian volver como duplicados`,
      );
      await this.#flush(this.#state.lastBatch);
    });
  }

  newProvisionalId(): number {
    return this.#nextProvisionalId();
  }

  get alarms(): readonly CompactAlarm[] {
    return this.#state.alarms;
  }

  get version(): number {
    return this.#state.v;
  }

  get autoPair(): boolean {
    return this.#state.autoPair ?? false;
  }

  // --- vista ---------------------------------------------------------------------------------

  snapshot(): DeviceSnapshot {
    const nowMs = this.#now();
    const ringing = this.#ringing;
    const tz = this.#state.tz;
    return {
      code: this.#state.code,
      tz,
      nowMs,
      v: this.#state.v,
      alarms: this.#state.alarms.map((a) => ({ ...a })),
      batteryMv: this.#state.batteryMv,
      fw: this.#state.fw,
      boot: this.#state.boot,
      wifi: this.#portalUntilMs !== null ? 'portal' : this.#state.offline ? 'offline' : 'online',
      portal:
        this.#portalUntilMs === null ? null : { ssid: this.#ssid(), untilMs: this.#portalUntilMs },
      syncMode: this.#state.syncMode ?? 'server',
      nextSyncAtMs: this.#nextSyncAtMs,
      lastSyncAtMs: this.#lastSyncAtMs,
      lastSyncOk: this.#lastSyncOk,
      ringing:
        ringing === null
          ? null
          : {
              localId: ringing.alarm.i,
              label: ringing.alarm.n,
              time: ringing.alarm.t,
              startedAtMs: ringing.startedAtMs,
              missedAtMs: ringing.startedAtMs + MISSED_AFTER_MS,
              missedSent: ringing.missedSent,
              phase: this.#phaseAt(ringing, nowMs),
              weekday: DateTime.fromMillis(ringing.startedAtMs, { zone: tz }).weekday,
              period: ringing.alarm.p === 1 ? 1 : 0,
            },
      nextAlarm: this.#nextAlarm(nowMs),
      queue: this.#state.queue.map((e) => ({ id: e.id, type: e.type, ts: e.ts })),
      outcomes: this.#outcomes.map((o) => ({ ...o })),
      requests: this.#requests.map((r) => ({ ...r })),
      log: [...this.#lines],
      config: this.#config === null ? null : { alarms: this.#config.alarms.map((a) => ({ ...a })) },
      display: this.#state.display ?? false,
      nickname: this.#state.nickname ?? '',
      autoPair: this.#state.autoPair ?? false,
      confirmedBlink:
        this.#confirmedBlink !== null && this.#confirmedBlink.untilMs > nowMs
          ? this.#confirmedBlink
          : null,
    };
  }

  // --- internos --------------------------------------------------------------------------------

  #exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.#chain.then(operation, operation);
    this.#chain = run.catch((error: unknown) => {
      this.#log(`operacion fallo: ${describe(error)}`);
    });
    return run;
  }

  #changed(): void {
    this.emit('change');
  }

  #log(text: string): void {
    this.#lines.push({ at: this.#now(), text });
    if (this.#lines.length > LOG_MAX) this.#lines.splice(0, this.#lines.length - LOG_MAX);
    this.#print?.(text);
    this.#changed();
  }

  #persist(): void {
    this.#save(this.#state);
    this.#changed();
  }

  #ssid(): string {
    return `Pastillero-${this.#state.code.slice(-4)}`;
  }

  #offline(): boolean {
    return this.#state.offline || this.#portalUntilMs !== null;
  }

  #syncIntervalS(): number {
    return this.#state.syncMode === 'fast' ? FAST_SYNC_S : this.#nextSyncS;
  }

  #nextProvisionalId(): number {
    const id = this.#state.nextProvisionalId ?? PROVISIONAL_ID_START;
    this.#state.nextProvisionalId = id + 1;
    return id;
  }

  #phaseAt(ringing: Ringing, nowMs: number): 'on' | 'off' {
    return Math.floor((nowMs - ringing.startedAtMs) / RING_PHASE_MS) % 2 === 0 ? 'on' : 'off';
  }

  #nextAlarm(nowMs: number): DeviceSnapshot['nextAlarm'] {
    const now = DateTime.fromMillis(nowMs, { zone: this.#state.tz });
    let best: DeviceSnapshot['nextAlarm'] = null;
    for (let offset = 0; offset <= 7; offset += 1) {
      const day = now.plus({ days: offset });
      const bit = dayBitFromIsoNumber(day.weekday);
      for (const alarm of this.#state.alarms) {
        if (alarm.a !== 1 || (alarm.d & bit) === 0) continue;
        const [hour, minute] = alarm.t.split(':').map(Number) as [number, number];
        const at = day.set({ hour, minute, second: 0, millisecond: 0 });
        if (at.toMillis() <= nowMs || this.#firedToday.has(`${alarm.i}:${at.toISODate() ?? ''}`)) {
          continue;
        }
        if (best === null || at.toMillis() < best.atMs) {
          best = {
            localId: alarm.i,
            time: alarm.t,
            label: alarm.n,
            atMs: at.toMillis(),
            weekday: at.weekday,
            period: alarm.p === 1 ? 1 : 0,
          };
        }
      }
      if (best !== null) return best;
    }
    return best;
  }

  async #tick(): Promise<void> {
    const nowMs = this.#now();
    const local = DateTime.fromMillis(nowMs, { zone: this.#state.tz });

    if (this.#portalUntilMs !== null && nowMs >= this.#portalUntilMs) {
      this.#portalUntilMs = null;
      this.#log('portal Wi-Fi: vencieron los 5 min sin guardar, vuelve a conectar');
      await this.#flush();
      await this.#sync('timer');
    }

    const minuteKey = local.toFormat('yyyy-LL-dd HH:mm');
    if (minuteKey !== this.#lastMinuteKey) {
      this.#lastMinuteKey = minuteKey;
      if (local.toFormat('HH:mm') === '00:00') this.#firedToday.clear();
      if (this.#ringing === null) {
        const todayBit = dayBitFromIsoNumber(local.weekday);
        const due = this.#state.alarms.find(
          (alarm) =>
            alarm.a === 1 &&
            alarm.t === local.toFormat('HH:mm') &&
            (alarm.d & todayBit) !== 0 &&
            !this.#firedToday.has(`${alarm.i}:${local.toISODate() ?? ''}`),
        );
        if (due !== undefined) {
          this.#firedToday.add(`${due.i}:${local.toISODate() ?? ''}`);
          this.#ringing = { alarm: due, startedAtMs: nowMs, missedSent: false, phase: null };
          this.#log(`ALARMA #${due.i} "${due.n}": suena hasta que se apriete el boton`);
          this.#enqueue('alarm_started', { alarm: due.i });
          await this.#flush();
          await this.#sync('alarm');
        }
      }
    }

    const ringing = this.#ringing;
    if (ringing !== null) {
      const phase = this.#phaseAt(ringing, nowMs);
      if (phase !== ringing.phase) {
        ringing.phase = phase;
        this.#log(phase === 'on' ? '   BZZZZ (suena 1 min)' : '   ... (calla 1 min)');
      }
      if (!ringing.missedSent && nowMs - ringing.startedAtMs >= MISSED_AFTER_MS) {
        ringing.missedSent = true;
        this.#log('   3 min sin boton: missed (sigue sonando)');
        this.#enqueue('missed', { alarm: ringing.alarm.i });
        await this.#flush();
      }
    }

    if (nowMs >= this.#nextSyncAtMs) await this.#sync('timer');
  }

  async #confirm(): Promise<void> {
    const ringing = this.#ringing;
    if (ringing === null) return;
    this.#ringing = null;
    const local = DateTime.fromMillis(ringing.startedAtMs, { zone: this.#state.tz });
    this.#confirmedBlink = {
      weekday: local.weekday,
      period: ringing.alarm.p === 1 ? 1 : 0,
      untilMs: this.#now() + 1_500,
    };
    this.#log(`confirmada #${ringing.alarm.i}: buzzer apagado, tres parpadeos`);
    this.#enqueue('confirmed', { alarm: ringing.alarm.i });
    await this.#flush();
    await this.#sync('button');
  }

  async #commitLocalChange(alarms: readonly CompactAlarm[]): Promise<void> {
    // El pastillero adopta su set enseguida (suena aunque no haya Wi-Fi) y manda un solo
    // `local_change` con las activas; despues, sync obligatorio (spec del firmware §8).
    const active = alarms.filter((a) => a.a === 1).map((a) => ({ ...a }));
    this.#state.alarms = active;
    this.#enqueue('local_change', { base_v: this.#state.v, alarms: active });
    const { synced } = await this.#flush();
    if (!synced) await this.#sync('change');
  }

  #outcome(event: QueuedEvent, status: OutcomeStatus, reason?: string): void {
    const existing = this.#outcomes.find((o) => o.id === event.id);
    if (existing !== undefined) {
      existing.status = status;
      existing.at = this.#now();
      if (reason !== undefined) existing.reason = reason;
      return;
    }
    this.#outcomes.unshift({
      id: event.id,
      type: event.type,
      ts: event.ts,
      status,
      at: this.#now(),
      ...(reason !== undefined ? { reason } : {}),
    });
    if (this.#outcomes.length > OUTCOMES_MAX) this.#outcomes.length = OUTCOMES_MAX;
  }

  #enqueue(type: string, extra: Record<string, unknown> = {}): void {
    this.#state.seq += 1;
    const event: QueuedEvent = {
      id: `${this.#state.code}-${this.#state.boot}-${this.#state.seq}`,
      type,
      ts: Math.floor(this.#now() / 1000),
      ...extra,
    };
    this.#state.queue.push(event);
    if (this.#state.queue.length > QUEUE_MAX) {
      const dropped = this.#state.queue.splice(0, this.#state.queue.length - QUEUE_MAX);
      this.#state.dropped = (this.#state.dropped ?? 0) + dropped.length;
    }
    this.#outcome(event, 'pending');
    this.#persist();
    this.#log(`evento ${type} ${event.id}${this.#offline() ? ' (encolado, sin Wi-Fi)' : ''}`);
  }

  async #post<T>(path: string, body: unknown): Promise<T> {
    const raw = Buffer.from(JSON.stringify(body), 'utf8');
    const timestamp = Math.floor(this.#signNow() / 1000);
    const nonce = randomBytes(16).toString('hex');
    const signature = signRequest(this.#secret, {
      method: 'POST',
      path,
      timestamp,
      nonce,
      body: raw,
    });
    const record: RequestRecord = {
      at: this.#now(),
      method: 'POST',
      path,
      status: null,
      ms: 0,
      request: body,
      response: null,
    };
    this.#requests.unshift(record);
    if (this.#requests.length > REQUESTS_MAX) this.#requests.length = REQUESTS_MAX;
    const startedAt = performance.now();
    try {
      const response = await this.#fetch(`${this.#baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-device-id': this.#state.code,
          'x-timestamp': String(timestamp),
          'x-nonce': nonce,
          'x-signature': signature,
        },
        body: raw,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      record.status = response.status;
      record.response = parseMaybeJson(text);
      if (!response.ok) throw new Error(`${path} -> HTTP ${response.status}: ${text}`);
      return JSON.parse(text) as T;
    } catch (error) {
      record.error = describe(error);
      throw error;
    } finally {
      record.ms = Math.round(performance.now() - startedAt);
      this.#changed();
    }
  }

  async #sync(reason: 'timer' | 'alarm' | 'button' | 'change' | 'boot'): Promise<void> {
    this.#nextSyncAtMs = this.#now() + this.#syncIntervalS() * 1000;
    if (this.#offline()) {
      this.#log(`sync (${reason}) omitido: sin Wi-Fi`);
      return;
    }
    try {
      const result = await this.#post<SyncResponse>('/api/v1/devices/sync', {
        v: this.#state.v,
        batt_mv: this.#state.batteryMv,
        boot: this.#state.boot,
        fw: this.#state.fw,
        reason,
      });
      this.#nextSyncS = result.next_sync_s;
      this.#nextSyncAtMs = this.#now() + this.#syncIntervalS() * 1000;
      this.#lastSyncAtMs = this.#now();
      this.#lastSyncOk = true;
      if (result.alarms !== undefined) {
        this.#state.alarms = [...result.alarms];
        this.#state.v = result.v;
        this.#state.nextProvisionalId = PROVISIONAL_ID_START;
        this.#log(
          `sync (${reason}): set nuevo v=${result.v}, ${this.#state.alarms.length} alarmas`,
        );
        for (const alarm of this.#state.alarms) {
          this.#log(
            `   #${alarm.i} ${alarm.t} d=${alarm.d.toString(2).padStart(7, '0')} ${alarm.p === 0 ? 'dia' : 'noche'} "${alarm.n}"`,
          );
        }
      } else {
        this.#log(
          `sync (${reason}): sin cambios, v=${result.v}, proximo en ${result.next_sync_s}s`,
        );
      }
      const drift = result.now - Math.floor(this.#signNow() / 1000);
      if (Math.abs(drift) > 5) this.#log(`   reloj corregido: el servidor esta ${drift}s adelante`);
      this.#persist();
    } catch (error) {
      this.#lastSyncOk = false;
      this.#log(`sync fallo: ${describe(error)}`);
    }
  }

  async #flush(batch?: readonly QueuedEvent[]): Promise<{ synced: boolean }> {
    const events = (batch ?? this.#state.queue).slice(0, BATCH_MAX);
    if (this.#offline() || events.length === 0) return { synced: false };
    try {
      const result = await this.#post<EventsResponse>('/api/v1/devices/events', { events });
      this.#state.lastBatch = [...events];
      const rejected = new Map(result.rejected.map((r) => [r.id, r.reason]));
      const duplicates = new Set(result.duplicates);
      const done = new Set([...result.accepted, ...result.duplicates, ...rejected.keys()]);
      const before = this.#state.queue.length;
      this.#state.queue = this.#state.queue.filter((event) => !done.has(event.id));
      for (const event of events) {
        if (rejected.has(event.id)) this.#outcome(event, 'rejected', rejected.get(event.id));
        else if (duplicates.has(event.id)) this.#outcome(event, 'duplicate');
        else if (done.has(event.id)) this.#outcome(event, 'accepted');
      }
      this.#log(
        `lote enviado: ${result.accepted.length} aceptados, ${result.duplicates.length} duplicados, ${result.rejected.length} rechazados, v=${result.v}`,
      );
      for (const [id, reason] of rejected) this.#log(`   rechazado ${id}: ${reason}`);
      this.#persist();
      if (result.v !== this.#state.v) {
        this.#log(
          `   la version del servidor (${result.v}) difiere de la local (${this.#state.v}): sync`,
        );
        await this.#sync('change');
        return { synced: true };
      }
      // Quedan mas eventos que un lote: sigue en el mismo despertar, solo si la cola se
      // achico (si el servidor no saco nada, se corta aca en vez de insistir en bucle).
      if (
        batch === undefined &&
        events.length === BATCH_MAX &&
        this.#state.queue.length > 0 &&
        this.#state.queue.length < before
      ) {
        return await this.#flush();
      }
      return { synced: false };
    } catch (error) {
      this.#log(
        `envio de eventos fallo, quedan ${this.#state.queue.length} en cola: ${describe(error)}`,
      );
      return { synced: false };
    }
  }
}

function parseMaybeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // No es JSON (un error de un proxy, por ejemplo): se guarda el texto tal cual.
    return text;
  }
}
