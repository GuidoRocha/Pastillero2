import { maskExternalId } from '../../shared/mask.js';
import { HOUR_MS } from '../../shared/time.js';
import type { ChannelName, ConversationRepository } from './repository.js';

/**
 * Tope por hora de un numero sin vincular (spec §9, ADR 0030).
 *
 * - Cuentan solo los mensajes procesados mientras el chat no tenia ningun link
 *   (`inbound_message.counts_unlinked`, se marca al procesar). Con varios pastilleros
 *   (ADR 0029), un chat con cualquier link esta vinculado y no cuenta.
 * - Hasta UNLINKED_MAX_PER_HOUR por hora pasan; el primero que se pasa recibe un aviso
 *   corto (una vez por hora) y despues hay silencio. Los que se pasan no cuentan: apenas
 *   el mas viejo de los contados cumple una hora, vuelve a pasar uno.
 * - `npm run reset:spam` vacia el contador de un chat (los marca como que no cuentan).
 */

export const UNLINKED_MAX_PER_HOUR = 8;
export const UNLINKED_WINDOW_MS = HOUR_MS;

/** `process_error` de los mensajes cortados por el tope. */
export const RATE_LIMITED = 'rate_limited';
/** El primero cortado de la tanda: a ese se le mando el aviso. */
export const RATE_LIMITED_NOTICE = 'rate_limited_notice';

/** Lo que se sabe del chat en la ventana (sin contar el mensaje que se esta procesando). */
export interface UnlinkedWindow {
  /** Mensajes que cuentan para el tope. */
  readonly counted: number;
  /** El mas viejo de esos. */
  readonly oldestCountedAt: Date | null;
  /** Ultimo aviso de "muchos mensajes" dentro de la ventana. */
  readonly lastNoticeAt: Date | null;
}

export type UnlinkedRateDecision = 'allow' | 'notice' | 'silent';

/**
 * Puro. `allow` si entra en el tope. Si no, `notice` la primera vez de la tanda y
 * `silent` las demas: ya hubo aviso despues del mas viejo de los contados. Despues de
 * un `reset:spam` todos los contados son nuevos, asi que el aviso vuelve a salir.
 */
export function decideUnlinkedRate(
  window: UnlinkedWindow,
  max: number = UNLINKED_MAX_PER_HOUR,
): UnlinkedRateDecision {
  if (window.counted < max) return 'allow';
  if (
    window.lastNoticeAt !== null &&
    window.oldestCountedAt !== null &&
    window.lastNoticeAt.getTime() > window.oldestCountedAt.getTime()
  )
    return 'silent';
  return 'notice';
}

/** Desde cuando se cuenta: la ultima hora, o desde que se desvinculo si fue despues (ADR 0029). */
export function windowStart(now: Date, unlinkedAt: Date | null): Date {
  const hourAgo = new Date(now.getTime() - UNLINKED_WINDOW_MS);
  return unlinkedAt !== null && unlinkedAt.getTime() > hourAgo.getTime() ? unlinkedAt : hourAgo;
}

/** Un sufijo de chat valido para `reset:spam`: al menos 3 digitos. */
export function isChatSuffix(value: string): boolean {
  return /^\d{3,}$/.test(value);
}

export type ResetSpamResult =
  | { readonly kind: 'none' }
  | { readonly kind: 'ambiguous'; readonly chats: readonly string[] }
  | { readonly kind: 'cleared'; readonly chat: string; readonly messages: number };

/**
 * `npm run reset:spam`: busca los chats con contador en la ultima hora cuyo id termina en
 * `suffix`. Con exactamente uno, marca sus mensajes como que no cuentan (no borra filas).
 * Con cero o con dos o mas no toca nada. Los ids salen siempre enmascarados.
 */
export async function resetUnlinkedSpam(
  repo: Pick<ConversationRepository, 'listUnlinkedCountedChats' | 'clearUnlinkedCount'>,
  input: { readonly channel: ChannelName; readonly suffix: string; readonly now: Date },
): Promise<ResetSpamResult> {
  const since = new Date(input.now.getTime() - UNLINKED_WINDOW_MS);
  const chats = await repo.listUnlinkedCountedChats(input.channel, input.suffix, since);
  const [chat] = chats;
  if (chat === undefined) return { kind: 'none' };
  if (chats.length > 1) return { kind: 'ambiguous', chats: chats.map((c) => maskExternalId(c)) };
  const messages = await repo.clearUnlinkedCount(input.channel, chat, since);
  return { kind: 'cleared', chat: maskExternalId(chat), messages };
}
