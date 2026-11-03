import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { PrismaConversationRepository } from '../src/modules/conversation/repository.js';
import { isChatSuffix, resetUnlinkedSpam } from '../src/modules/conversation/spam.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { createPrismaClient } from '../src/shared/prisma.js';
import { systemClock } from '../src/shared/time.js';

/**
 * Vacia el contador de mensajes por hora de UN chat sin vincular (ADR 0030), por ejemplo
 * si alguien probo muchos codigos seguidos y el bot ya no le contesta:
 *
 *   npm run reset:spam -- --chat-suffix 4455
 *   npm run reset:spam -- --chat-suffix 4455 --channel whatsapp
 *
 * Busca los chats con contador en la ultima hora cuyo id termina en esos digitos. Con
 * exactamente uno, marca sus mensajes como que no cuentan (no borra nada). Con cero o con
 * dos o mas no toca nada. Nunca imprime el id completo.
 */

const USAGE =
  'uso: npm run reset:spam -- --chat-suffix <ultimos 3 o mas digitos> [--channel telegram|whatsapp|fake]';

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { values } = parseArgs({
    options: {
      'chat-suffix': { type: 'string' },
      channel: { type: 'string', default: 'telegram' },
    },
  });
  const suffix = values['chat-suffix']?.trim();
  const channel = values.channel;
  if (
    suffix === undefined ||
    !isChatSuffix(suffix) ||
    (channel !== 'telegram' && channel !== 'fake' && channel !== 'whatsapp')
  ) {
    console.error(USAGE);
    process.exit(1);
  }

  const config = loadConfig();
  const logger = createLogger({ ...config, logLevel: 'warn' });
  const prisma = createPrismaClient({ config, logger });

  try {
    const result = await resetUnlinkedSpam(new PrismaConversationRepository(prisma), {
      channel,
      suffix,
      now: systemClock.now(),
    });
    switch (result.kind) {
      case 'none':
        console.error(
          `Ningun chat de ${channel} con contador en la ultima hora termina en ${suffix}. No se toco nada.`,
        );
        process.exitCode = 1;
        break;
      case 'ambiguous':
        console.error(
          `Hay ${result.chats.length} chats que terminan en ${suffix} (${result.chats.join(', ')}). Pasa mas digitos. No se toco nada.`,
        );
        process.exitCode = 1;
        break;
      case 'cleared':
        console.log(
          `Listo: contador vaciado para ${result.chat} (${channel}), ${result.messages} mensaje(s) dejaron de contar. Ya puede mandar el codigo.`,
        );
        break;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `reset-spam fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
