import { randomInt, randomUUID } from 'node:crypto';

/**
 * Generacion de identificadores (spec §7).
 *
 * El codigo del pastillero va impreso en la caja y lo tiene que poder dictar por
 * telefono un adulto mayor: sin O/0/I/1 para no confundir al leerlo.
 */

export const DEVICE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DEVICE_CODE_PREFIX = 'PB-';
export const DEVICE_CODE_BODY_LENGTH = 6;

const DEVICE_CODE_PATTERN = new RegExp(
  `^${DEVICE_CODE_PREFIX}[${DEVICE_CODE_ALPHABET}]{${DEVICE_CODE_BODY_LENGTH}}$`,
);

/** Fuente de aleatoriedad inyectable: devuelve un entero en `[0, max)`. */
export type RandomInt = (max: number) => number;

const cryptoRandomInt: RandomInt = (max) => randomInt(max);

/** `PB-XXXXXX`, con el alfabeto sin caracteres ambiguos. */
export function generateDeviceCode(random: RandomInt = cryptoRandomInt): string {
  let body = '';
  for (let index = 0; index < DEVICE_CODE_BODY_LENGTH; index += 1) {
    body += DEVICE_CODE_ALPHABET[random(DEVICE_CODE_ALPHABET.length)] ?? '';
  }
  return `${DEVICE_CODE_PREFIX}${body}`;
}

/** Forma canonica estricta (`PB-XXXXXX`, mayusculas). Para lo que escribe una persona, `parseDeviceCode`. */
export function isDeviceCode(value: string): boolean {
  return DEVICE_CODE_PATTERN.test(value);
}

const BODY_PATTERN = new RegExp(`^[${DEVICE_CODE_ALPHABET}]{${DEVICE_CODE_BODY_LENGTH}}$`);
/** Separadores que se toleran al dictar o tipear un codigo: espacios, puntos, guiones, guion bajo. */
const SEPARATORS = /[\s._-]/g;

function compact(value: string): string {
  return value.trim().toUpperCase().replace(SEPARATORS, '');
}

/**
 * Normaliza lo que dicta una persona: mayusculas, sin espacios, puntos ni guiones,
 * con el prefijo puesto ("pb tkw37m", "pbtkw37m", "pb-tkw 37m", "TKW37M" ->
 * "PB-TKW37M"). El "PB" de adelante solo se saca si despues quedan exactamente seis
 * caracteres, asi un codigo cuyo cuerpo empieza con PB no se rompe. No mapea
 * caracteres: O/0/I/1 quedan fuera del alfabeto y el resultado no pasa `isDeviceCode`.
 */
export function normalizeDeviceCode(value: string): string {
  const flat = compact(value);
  const body =
    flat.startsWith('PB') && flat.length === 2 + DEVICE_CODE_BODY_LENGTH ? flat.slice(2) : flat;
  return `${DEVICE_CODE_PREFIX}${body}`;
}

/**
 * Busca un codigo de pastillero en un mensaje libre, de forma tolerante pero segura.
 * Devuelve la forma canonica o `null`.
 *
 * - Con prefijo ("PB-TKW37M", "pb tkw37m", "pb-tkw 37m", "pb.tkw.37m"): el mensaje
 *   entero, sin separadores, tiene que ser "PB" + seis caracteres del alfabeto.
 * - Sin prefijo ("TKW37M", "tkw-37m"): solo si el mensaje es UNA palabra (sin espacios),
 *   de seis caracteres del alfabeto, con al menos una letra y al menos un numero. Asi
 *   una palabra suelta como "ayudar" o "a las 22" no se toma por un codigo. Un codigo
 *   sin numeros (pasa en ~18 % de los generados) hay que escribirlo con el PB adelante.
 */
export function parseDeviceCode(text: string): string | null {
  return findDeviceCode(text)?.code ?? null;
}

/**
 * Como `parseDeviceCode`, y ademas dice si vino con el prefijo PB (`explicit`). La
 * forma con prefijo es inequivoca y vale en cualquier paso de la conversacion; la
 * forma sin prefijo, solo cuando no hay un borrador abierto (ADR 0029).
 */
export function findDeviceCode(text: string): { code: string; explicit: boolean } | null {
  const trimmed = text.trim();
  const flat = compact(trimmed);
  if (flat.startsWith('PB') && flat.length === 2 + DEVICE_CODE_BODY_LENGTH) {
    const body = flat.slice(2);
    if (BODY_PATTERN.test(body)) return { code: `${DEVICE_CODE_PREFIX}${body}`, explicit: true };
  }
  if (/\s/.test(trimmed)) return null;
  if (!BODY_PATTERN.test(flat)) return null;
  if (!/[0-9]/.test(flat) || !/[A-Z]/.test(flat)) return null;
  return { code: `${DEVICE_CODE_PREFIX}${flat}`, explicit: false };
}

/** Payload del deep link de Telegram (`/start <payload>`, solo `[A-Za-z0-9_-]`): el codigo sin guion. */
export function deviceCodeStartPayload(code: string): string {
  return code.replace('-', '');
}

/** Id de correlacion de un request o de un job (spec §12). */
export function newRequestId(): string {
  return randomUUID();
}
