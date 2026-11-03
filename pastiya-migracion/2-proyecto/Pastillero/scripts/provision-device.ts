import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { PrismaDeviceRepository } from '../src/modules/devices/repository.js';
import { provisionDevice } from '../src/modules/devices/provisioning.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { createPrismaClient } from '../src/shared/prisma.js';
import { systemClock } from '../src/shared/time.js';

/**
 * Provisiona un pastillero (spec §7): genera el codigo y el secreto, guarda el
 * secreto cifrado y los imprime UNA sola vez.
 *
 *   npm run provision:device -- [--tz America/Argentina/Buenos_Aires] [--code PB-XXXXXX] [--json]
 *
 * `--json` imprime solo un objeto {deviceCode, secretHex, tz} para pasarselo al simulador.
 */

const USAGE = `uso: npm run provision:device -- [--tz <zona IANA>] [--code PB-XXXXXX] [--json]`;

async function main(): Promise<void> {
  loadLocalEnvFile();

  const { values } = parseArgs({
    options: {
      tz: { type: 'string' },
      code: { type: 'string' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }

  const config = loadConfig();
  const logger = createLogger({ ...config, logLevel: 'warn' });
  const prisma = createPrismaClient({ config, logger });

  try {
    const result = await provisionDevice(
      { repo: new PrismaDeviceRepository(prisma), config, clock: systemClock },
      {
        ...(values.tz !== undefined ? { tz: values.tz } : {}),
        ...(values.code !== undefined ? { deviceCode: values.code } : {}),
      },
    );

    if (values.json) {
      console.log(
        JSON.stringify({
          deviceCode: result.deviceCode,
          secretHex: result.secretHex,
          tz: result.tz,
        }),
      );
      return;
    }

    console.log('');
    console.log('Pastillero provisionado. Anota el secreto AHORA: no se vuelve a mostrar.');
    console.log('');
    console.log(`  Codigo (impreso en la caja):  ${result.deviceCode}`);
    console.log(`  Secreto HMAC (hex, 32 bytes): ${result.secretHex}`);
    console.log(`  Zona horaria:                 ${result.tz}`);
    console.log('');
    console.log('Para probarlo con el simulador:');
    console.log(
      `  npm run sim:device -- --code ${result.deviceCode} --secret ${result.secretHex} --time-scale 60`,
    );
    console.log('');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    process.stderr.write(`${error.message}\n`);
  } else {
    process.stderr.write(
      `provision-device fallo: ${error instanceof Error ? error.message : String(error)}\n`,
    );
  }
  process.exit(1);
});
