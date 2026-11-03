import { deviceCodeStartPayload, parseDeviceCode } from '../../../shared/ids.js';

/**
 * Deep link de Telegram para vincular un pastillero con un toque (ADR 0029):
 * `https://t.me/<bot>?start=PBTKW37M`. Al abrirlo, Telegram manda "/start PBTKW37M"
 * y el bot arranca la vinculacion directo, sin pedir el codigo. Puro, sin red.
 *
 * El payload de `start` solo admite `[A-Za-z0-9_-]` y hasta 64 caracteres: va el
 * codigo sin guion. El usuario del bot tiene 5 a 32 caracteres `[A-Za-z0-9_]`.
 */

const BOT_USERNAME = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;

export class DeepLinkError extends Error {}

export function telegramDeepLink(bot: string, code: string): string {
  const username = bot.trim().replace(/^@/, '');
  if (!BOT_USERNAME.test(username)) {
    throw new DeepLinkError(`Usuario de bot invalido: "${username}" (5 a 32 letras, numeros o _).`);
  }
  const canonical = parseDeviceCode(code);
  if (canonical === null) {
    throw new DeepLinkError(`Codigo de pastillero invalido: "${code}" (forma PB-XXXXXX).`);
  }
  return `https://t.me/${username}?start=${deviceCodeStartPayload(canonical)}`;
}
