import { parseArgs } from 'node:util';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { AdminWatcher } from './lib/sim/admin-watch.js';
import { SimRegistry } from './lib/sim/registry.js';
import { createSimWebServer } from './lib/sim/web-server.js';

/**
 * Simulador web del pastillero (ADR 0026): el mismo nucleo que `sim:device`, con una
 * vista para probar con Telegram real y mostrarselo al cliente.
 *
 *   npm run sim:web                                  # http://127.0.0.1:4100
 *   npm run sim:web -- --backend http://localhost:3000 --port 4100 --store .device-sim
 *
 * Solo desarrollo: escucha en 127.0.0.1, no esta en la imagen de docker ni pasa por el
 * tunel, y no arranca con NODE_ENV=production. Usa ADMIN_TOKEN del .env para provisionar y
 * para ver lo que les llego a los contactos; el token y los secretos no salen de aca.
 */

loadLocalEnvFile();

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '4100' },
    backend: { type: 'string', default: 'http://localhost:3000' },
    store: { type: 'string', default: '.device-sim' },
  },
});

if (process.env['NODE_ENV'] === 'production') {
  console.error('sim:web es solo para desarrollo: no arranca con NODE_ENV=production');
  process.exit(1);
}

const port = Number(values.port);
const adminToken = process.env['ADMIN_TOKEN']?.trim() || undefined;
const defaultTz = process.env['DEFAULT_TZ']?.trim() || 'America/Argentina/Buenos_Aires';

const stamp = (): string =>
  new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());

const registry = new SimRegistry({
  storeDir: values.store,
  baseUrl: values.backend,
  onLog: (code, text) => console.log(`${stamp()} ${code} ${text}`),
});

const watcher = new AdminWatcher({ backendUrl: values.backend, adminToken, registry });

const server = createSimWebServer({
  registry,
  backendUrl: values.backend,
  adminToken,
  defaultTz,
  watcher,
  log: (line) => console.log(`${stamp()} ${line}`),
});

async function main(): Promise<void> {
  await registry.loadAll();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
  console.log(
    `simulador web en http://127.0.0.1:${port} · backend ${values.backend} · estado en ${values.store}`,
  );
  if (adminToken === undefined) {
    console.log(
      'sin ADMIN_TOKEN: no se pueden crear pastilleros ni ver lo que les llego a los contactos',
    );
  }
  // Vinculos y vinculaciones pendientes del admin: la vista "Todos" y "vincular solo".
  watcher.start();
  let ticking = false;
  setInterval(() => {
    if (ticking) return;
    ticking = true;
    registry
      .tickAll()
      .catch((error: unknown) =>
        console.error(`tick fallo: ${error instanceof Error ? error.message : String(error)}`),
      )
      .finally(() => {
        ticking = false;
      });
  }, 1_000);
}

main().catch((error: unknown) => {
  console.error(`sim-web fallo: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
