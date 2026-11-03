import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { maskExternalId } from '../src/shared/mask.js';
import { createPrismaClient } from '../src/shared/prisma.js';
import { systemClock } from '../src/shared/time.js';

/**
 * Vincula a mano un contacto con un pastillero, con rol y consentimiento, para
 * poder probar notificaciones antes de que exista el pairing (etapa 3).
 *
 *   npm run link:contact -- --code PB-XXXXXX --channel telegram --external-id 123456789 --role primary
 *   npm run link:contact -- --code PB-XXXXXX --channel fake --external-id demo --role caregiver --no-optin
 *
 * En Telegram, `external-id` es el chat id numerico (lo muestra @userinfobot, o el
 * log del backend cuando le escribis al bot). Queda en `audit_log` como accion admin.
 */

const USAGE =
  'uso: npm run link:contact -- --code PB-XXXXXX --channel telegram|fake --external-id <id> --role primary|caregiver [--no-optin] [--no-ringing] [--no-confirmed]';

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { values } = parseArgs({
    options: {
      code: { type: 'string' },
      channel: { type: 'string' },
      'external-id': { type: 'string' },
      role: { type: 'string' },
      'no-optin': { type: 'boolean', default: false },
      'no-ringing': { type: 'boolean', default: false },
      'no-confirmed': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  if (values.help) {
    console.log(USAGE);
    return;
  }
  const code = values.code;
  const channel = values.channel;
  const externalId = values['external-id'];
  const role = values.role;
  if (
    code === undefined ||
    externalId === undefined ||
    (channel !== 'telegram' && channel !== 'fake' && channel !== 'whatsapp') ||
    (role !== 'primary' && role !== 'caregiver')
  ) {
    console.error(USAGE);
    process.exit(1);
  }

  const config = loadConfig();
  const prisma = createPrismaClient({
    config,
    logger: createLogger({ ...config, logLevel: 'warn' }),
  });
  const now = systemClock.now();

  try {
    const device = await prisma.device.findUnique({
      where: { deviceCode: code },
      select: { id: true },
    });
    if (device === null) {
      console.error(
        `No existe el pastillero ${code}. Provisionalo primero: npm run provision:device`,
      );
      process.exit(1);
    }

    const existing = await prisma.channelLink.findMany({
      where: { deviceId: device.id },
      select: { role: true },
    });
    if (existing.some((link) => link.role === role)) {
      console.error(`El pastillero ${code} ya tiene un ${role} (ADR 0003: uno por rol).`);
      process.exit(1);
    }
    if (existing.length >= config.behavior.maxLinksPerDevice) {
      console.error(
        `El pastillero ${code} ya tiene ${existing.length} links (MAX_LINKS_PER_DEVICE).`,
      );
      process.exit(1);
    }

    const link = await prisma.$transaction(async (tx) => {
      const created = await tx.channelLink.create({
        data: {
          deviceId: device.id,
          channel,
          externalId,
          role,
          notifyRinging: !values['no-ringing'],
          notifyConfirmed: !values['no-confirmed'],
          optinAt: values['no-optin'] ? null : now,
          optinTextVersion: values['no-optin'] ? null : 'manual-etapa2',
          linkedAt: now,
        },
      });
      await tx.auditLog.create({
        data: {
          deviceId: device.id,
          actor: 'admin',
          action: 'channel_link.manual_link',
          after: {
            linkId: created.id,
            channel,
            role,
            externalId: maskExternalId(externalId),
            optin: !values['no-optin'],
          },
          at: now,
        },
      });
      return created;
    });

    console.log('');
    console.log(`Vinculado: ${code} <-> ${channel} ${maskExternalId(externalId)} como ${role}`);
    console.log(`  link_id:  ${link.id}`);
    console.log(
      `  optin:    ${link.optinAt === null ? 'NO (no va a recibir notificaciones)' : 'si'}`,
    );
    console.log(
      `  ringing:  ${link.notifyRinging ? 'si' : 'no'} · confirmed: ${link.notifyConfirmed ? 'si' : 'no'}`,
    );
    console.log('');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `link-contact fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
