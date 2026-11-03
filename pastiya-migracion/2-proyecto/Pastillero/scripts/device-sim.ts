import { parseArgs } from 'node:util';
import { DateTime } from 'luxon';
import { DeviceSimulator } from './lib/sim/device.js';
import { newSimState, readSimState, writeSimState } from './lib/sim/state.js';

/**
 * Simulador de pastillero por consola (spec §14). La logica vive en
 * `scripts/lib/sim/device.ts`, compartida con el simulador web (`npm run sim:web`).
 *
 *   npm run sim:device -- --code PB-XXXXXX --secret <hex> --time-scale 60
 *
 * El estado vive en un JSON local (.device-sim/<codigo>.json). El reloj simulado corre
 * `time-scale` veces mas rapido que el real y decide cuando suena una alarma y el `ts` de
 * los eventos. La firma HMAC usa el reloj REAL, porque el servidor valida el timestamp
 * contra el suyo.
 *
 * Teclas: c o b boton (confirma si suena; si no, button_press) · p mantener 5 s (portal
 * Wi-Fi) · o alternar Wi-Fi · e editar local (+30 min a la primera alarma) · n alarma
 * local nueva · r reenviar el ultimo lote (idempotencia) · s sync ahora · l pilas bajas ·
 * q salir. Con la entrada redirigida (lo usa `npm run e2e:real`) cada caracter es una
 * tecla, y si se cierra la entrada el simulador termina.
 */

const { values: args } = parseArgs({
  options: {
    code: { type: 'string' },
    secret: { type: 'string' },
    'base-url': { type: 'string', default: 'http://localhost:3000' },
    'time-scale': { type: 'string', default: '1' },
    state: { type: 'string' },
    tz: { type: 'string', default: 'America/Argentina/Buenos_Aires' },
    headless: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (args.help || args.code === undefined) {
  console.log(
    'uso: npm run sim:device -- --code PB-XXXXXX [--secret <hex>] [--base-url http://localhost:3000] [--time-scale 60] [--state <ruta>] [--headless]',
  );
  process.exit(args.help ? 0 : 1);
}

const deviceCode: string = args.code;
const timeScale = Number(args['time-scale']);
if (!Number.isFinite(timeScale) || timeScale <= 0) {
  console.error(`--time-scale invalido: ${args['time-scale']}`);
  process.exit(1);
}
const statePath = args.state ?? `.device-sim/${deviceCode}.json`;
const baseUrl = args['base-url'].replace(/\/$/, '');

const loaded = readSimState(statePath);
if (loaded === null && args.secret === undefined) {
  console.error(`No hay estado en ${statePath}: la primera vez hace falta --secret <hex>`);
  process.exit(1);
}
const state = loaded ?? newSimState(deviceCode, args.secret ?? '', args.tz);
if (args.secret !== undefined) state.secretHex = args.secret;

// Reloj simulado: arranca en la hora real y corre `timeScale` veces mas rapido.
const realStartMs = Date.now();
const simNowMs = (): number => realStartMs + (Date.now() - realStartMs) * timeScale;
const simLocal = (): DateTime => DateTime.fromMillis(simNowMs(), { zone: state.tz });

function log(message: string): void {
  console.log(`[${simLocal().toFormat('ccc HH:mm:ss')}] ${message}`);
}

let sim: DeviceSimulator;
try {
  sim = new DeviceSimulator({
    state,
    baseUrl,
    now: simNowMs,
    signNow: Date.now,
    save: (s) => {
      writeSimState(statePath, s);
    },
    log,
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

async function onKey(key: string): Promise<void> {
  switch (key) {
    case 'c':
    case 'b':
      await sim.pressButton();
      return;
    case 'p':
      await sim.holdButton();
      return;
    case 'o':
      await sim.setWifi(state.offline);
      return;
    case 'e': {
      const first = sim.alarms[0];
      if (first === undefined) {
        log('no hay alarmas para editar');
        return;
      }
      const [h, m] = first.t.split(':').map(Number) as [number, number];
      const total = (h * 60 + m + 30) % 1440;
      const t = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
      log(`edicion local: #${first.i} ${first.t} -> ${t} (local_change base_v=${sim.version})`);
      await sim.commitLocalChange(sim.alarms.map((a) => (a.i === first.i ? { ...a, t } : a)));
      return;
    }
    case 'n': {
      const localId = sim.newProvisionalId(); // provisorio: el servidor asigna el definitivo
      log(`alarma creada en el pastillero: #${localId} 12:00 (local_change base_v=${sim.version})`);
      await sim.commitLocalChange([
        ...sim.alarms,
        { i: localId, t: '12:00', d: 127, p: 0, n: 'local', a: 1 },
      ]);
      return;
    }
    case 'r':
      await sim.resendLastBatch();
      return;
    case 's':
      await sim.syncNow();
      return;
    case 'l':
      await sim.setBattery(3300);
      return;
    case 'q':
    case '\u0003':
      writeSimState(statePath, state);
      log('chau');
      process.exit(0);
    // eslint-disable-next-line no-fallthrough
    default:
      return;
  }
}

async function main(): Promise<void> {
  console.log(`pastillero ${state.code} · x${timeScale} · ${baseUrl} · estado en ${statePath}`);
  console.log(
    'teclas: c/b boton · p portal Wi-Fi · o wifi · e editar · n nueva · r reenviar lote · s sync · l pilas · q salir',
  );
  await sim.boot();

  if (!args.headless) {
    // En una terminal, tecla por tecla; con la entrada redirigida (lo usa `npm run e2e:real`),
    // cada caracter es una tecla, en orden.
    const tty = process.stdin.isTTY;
    if (tty) process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    let keys = Promise.resolve();
    if (!tty) {
      // Entrada redirigida: si el proceso que lo lanzo termina (o se corta), el pipe se
      // cierra y el simulador sale; asi nunca queda corriendo huerfano.
      process.stdin.on('end', () => {
        writeSimState(statePath, state);
        log('se cerro la entrada: chau');
        process.exit(0);
      });
    }
    process.stdin.on('data', (chunk: string) => {
      const pressed = tty ? [chunk] : [...chunk].filter((c) => c.trim() !== '');
      for (const key of pressed) {
        keys = keys
          .then(() => onKey(key))
          .catch((error: unknown) =>
            log(`tecla ${key} fallo: ${error instanceof Error ? error.message : String(error)}`),
          );
      }
    });
  }

  const intervalMs = Math.max(100, Math.min(1000, 60_000 / timeScale));
  let ticking = false;
  setInterval(() => {
    if (ticking) return; // un envio lento no acumula ticks en cola
    ticking = true;
    sim
      .tick()
      .catch((error: unknown) =>
        log(`tick fallo: ${error instanceof Error ? error.message : String(error)}`),
      )
      .finally(() => {
        ticking = false;
      });
  }, intervalMs);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
