import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { forgetContact } from '../src/modules/admin/forget.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { maskExternalId } from '../src/shared/mask.js';
import { createPrismaClient } from '../src/shared/prisma.js';
import { systemClock } from '../src/shared/time.js';

/**
 * Derecho de borrado (spec §11): borra un numero y todos sus datos, con auditoria.
 *
 *   npm run forget:link -- --channel whatsapp --external-id 5491122334455
 *   npm run forget:link -- --channel telegram --external-id 123456789 --yes
 *
 * Sin `--yes` muestra que se borraria y termina. Las alarmas del pastillero quedan.
 */

const USAGE =
  'uso: npm run forget:link -- --channel whatsapp|telegram|fake --external-id <id> [--yes]';

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { values } = parseArgs({
    options: {
      channel: { type: 'string' },
      'external-id': { type: 'string' },
      yes: { type: 'boolean', default: false },
    },
  });
  const channel = values.channel;
  const externalId = values['external-id'];
  if (
    externalId === undefined ||
    (channel !== 'telegram' && channel !== 'fake' && channel !== 'whatsapp')
  ) {
    console.error(USAGE);
    process.exit(1);
  }

  const config = loadConfig();
  const logger = createLogger({ ...config, logLevel: 'warn' });
  const prisma = createPrismaClient({ config, logger });

  try {
    if (!values.yes) {
      const links = await prisma.channelLink.findMany({
        where: { channel, externalId },
        select: { role: true, device: { select: { deviceCode: true } } },
      });
      const messages = await prisma.inboundMessage.count({
        where: { channel, externalChatId: externalId },
      });
      console.log(`Contacto ${maskExternalId(externalId)} (${channel}):`);
      console.log(
        `  links: ${links.length}${links.map((l) => ` [${l.role} de ${l.device.deviceCode}]`).join('')}`,
      );
      console.log(`  mensajes entrantes: ${messages}`);
      console.log('Para borrar de verdad, repetir con --yes.');
      return;
    }
    const result = await forgetContact({ prisma, clock: systemClock, logger }, channel, externalId);
    console.log(
      `Borrado: ${result.links} link(s), ${result.notifications} notificacion(es), ${result.inboundMessages} mensaje(s), ${result.pairings} pairing(s). Pastilleros: ${result.deviceCodes.join(', ') || '(ninguno)'}. Queda el rastro en audit_log.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `forget-link fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
