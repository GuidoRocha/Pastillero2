import { Buffer } from 'node:buffer';
import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { rotateKek } from '../src/modules/devices/rotate-kek.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { createPrismaClient } from '../src/shared/prisma.js';

/**
 * Rota DEVICE_SECRET_KEK (runbook §6): re-cifra el secreto de cada pastillero con la
 * clave nueva. Despues hay que poner la clave nueva en el .env y reiniciar la app.
 *
 *   NEW_KEK=$(openssl rand -base64 32) npm run rotate:kek
 *   # o
 *   npm run rotate:kek -- --new-kek <base64 de 32 bytes>
 *
 * Es idempotente: si se corta a la mitad, se vuelve a correr con las mismas claves.
 * Mientras la app siga con la KEK vieja, los pastilleros ya rotados dan 401: hacerlo
 * con la app parada o cambiar el .env y reiniciar inmediatamente despues.
 */

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { values } = parseArgs({ options: { 'new-kek': { type: 'string' } } });
  const raw = values['new-kek'] ?? process.env['NEW_KEK'];
  if (raw === undefined || raw.trim() === '') {
    console.error('uso: NEW_KEK=<base64 32 bytes> npm run rotate:kek  (o --new-kek <base64>)');
    process.exit(1);
  }
  const newKek = Buffer.from(raw.trim(), 'base64');
  if (newKek.length !== 32) {
    console.error('La KEK nueva tiene que ser 32 bytes en base64 (openssl rand -base64 32).');
    process.exit(1);
  }

  const config = loadConfig();
  const logger = createLogger({ ...config, logLevel: 'warn' });
  const prisma = createPrismaClient({ config, logger });
  try {
    const result = await rotateKek(prisma, logger, config.security.deviceSecretKek, newKek);
    console.log(
      `KEK rotada: ${result.rotated} pastillero(s) re-cifrados, ${result.alreadyRotated} ya estaban con la clave nueva.`,
    );
    console.log('Ahora: DEVICE_SECRET_KEK=<la clave nueva> en el .env y reiniciar la app.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `rotate-kek fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
