/**
 * Enmascarado de datos sensibles para logs (spec §12: nunca el numero completo).
 *
 * Funciones puras: se usan tanto en el logger como en los mensajes de error.
 */

const VISIBLE_TAIL = 4;

/**
 * Deja visibles solo los ultimos 4 caracteres de un identificador externo
 * (telefono E.164 en WhatsApp, chat id en Telegram).
 *
 * `+5491122334455` -> `***4455`
 */
export function maskExternalId(value: string | null | undefined): string {
  if (value === null || value === undefined) return '(sin dato)';

  const trimmed = value.trim();
  if (trimmed === '') return '(vacio)';
  if (trimmed.length <= VISIBLE_TAIL) return '***';

  return `***${trimmed.slice(-VISIBLE_TAIL)}`;
}

/** Marca un secreto como presente sin revelar nada de su contenido. */
export function maskSecret(value: string | null | undefined): string {
  if (value === null || value === undefined || value.trim() === '') return '(sin definir)';
  return `(definido, ${value.length} caracteres)`;
}
