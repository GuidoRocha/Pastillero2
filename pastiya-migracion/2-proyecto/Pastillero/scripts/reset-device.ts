import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { resetDevice } from '../src/modules/admin/reset.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { isDeviceCode, normalizeDeviceCode } from '../src/shared/ids.js';
import { createLogger } from '../src/shared/logger.js';
import { createPrismaClient } from '../src/shared/prisma.js';
import { systemClock } from '../src/shared/time.js';

/**
 * Reset de un pastillero que se da de baja o cambia de dueño (runbook §15).
 *
 *   npm run reset:device -- --code PB-XXXXXX        # muestra que se haria
 *   npm run reset:device -- --code PB-XXXXXX --yes  # desvincula, desactiva alarmas, sube la version
 *
 * Conserva codigo y secreto (son del hardware): el mismo pastillero se puede volver a
 * vincular con otro numero. Para borrar un numero en particular: npm run forget:link.
 */

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { values } = parseArgs({
    options: { code: { type: 'string' }, yes: { type: 'boolean', default: false } },
  });
  const code = values.code === undefined ? '' : normalizeDeviceCode(values.code);
  if (!isDeviceCode(code)) {
    console.error('uso: npm run reset:device -- --code PB-XXXXXX [--yes]');
    process.exit(1);
  }

  const config = loadConfig();
  const logger = createLogger({ ...config, logLevel: 'warn' });
  const prisma = createPrismaClient({ config, logger });
  try {
    if (!values.yes) {
      const device = await prisma.device.findUnique({
        where: { deviceCode: code },
        select: {
          alarmsVersion: true,
          links: { select: { role: true, channel: true } },
          _count: { select: { alarms: { where: { active: true } } } },
        },
      });
      if (device === null) {
        console.error(`No existe el pastillero ${code}.`);
        process.exit(1);
      }
      console.log(`Pastillero ${code} (version ${device.alarmsVersion}):`);
      console.log(
        `  contactos a desvincular: ${device.links.length}${device.links.map((l) => ` [${l.role} · ${l.channel}]`).join('')}`,
      );
      console.log(`  alarmas activas a desactivar: ${device._count.alarms}`);
      console.log('Para hacerlo de verdad, repetir con --yes.');
      return;
    }
    const result = await resetDevice({ prisma, clock: systemClock, logger }, code);
    console.log(
      `Reseteado ${result.deviceCode}: ${result.links} contacto(s) desvinculados, ${result.pairings} pairing(s), ${result.alarmsDeactivated} alarma(s) desactivadas, ${result.occurrencesDeleted} toma(s) futuras borradas. Version ahora ${result.alarmsVersion}: el pastillero recibe el set vacio en el proximo sync. Codigo y secreto quedan como estaban.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `reset-device fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
