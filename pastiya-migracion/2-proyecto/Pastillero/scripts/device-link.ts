import { parseArgs } from 'node:util';
import { DeepLinkError, telegramDeepLink } from '../src/modules/channels/telegram/deep-link.js';

/**
 * Imprime el deep link de Telegram que vincula un pastillero con un toque (ADR 0029).
 * No lee el .env, no toca la base ni la red: solo arma el link.
 *
 *   npm run link:device -- --code PB-XXXXXX --bot MiBotDelPastillero
 *
 * Al abrirlo, Telegram manda "/start PBXXXXXX" y el bot pide directo el boton del
 * pastillero. Sirve para imprimirlo como QR en la caja.
 */

const USAGE = 'uso: npm run link:device -- --code PB-XXXXXX --bot <usuario_del_bot>';

function main(): void {
  const { values } = parseArgs({
    options: {
      code: { type: 'string' },
      bot: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  if (values.code === undefined || values.bot === undefined) {
    console.error(USAGE);
    process.exit(1);
  }
  try {
    console.log(telegramDeepLink(values.bot, values.code));
  } catch (error) {
    if (!(error instanceof DeepLinkError)) throw error;
    console.error(`${error.message}\n${USAGE}`);
    process.exit(1);
  }
}

main();
