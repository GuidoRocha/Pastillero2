/**
 * Etiqueta corta para el firmware (spec §7, ADR 0012).
 *
 * La base guarda `pill_label` tal como lo escribio la persona (hasta 60
 * caracteres, con acentos). El pastillero recibe una version de hasta 24
 * caracteres ASCII imprimibles, derivada aca y nunca guardada.
 */

export const FIRMWARE_LABEL_MAX = 24;

/**
 * Como se guarda y se muestra una etiqueta (ADR 0025): en minuscula, sin espacios de mas.
 * Los acentos y el articulo quedan como los escribio la persona ("la del corazón").
 */
export function normalizePillLabel(label: string): string {
  return label.normalize('NFC').toLocaleLowerCase('es-AR').replace(/\s+/g, ' ').trim();
}

/**
 * Clave para comparar etiquetas: ademas sin acentos y sin articulo inicial, asi
 * "La Amarilla" y "amarilla" son la misma pastilla.
 */
export function pillLabelKey(label: string): string {
  return normalizePillLabel(label)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/^(?:el|la|los|las)\s+/, '');
}

export function samePill(a: string, b: string): boolean {
  return pillLabelKey(a) === pillLabelKey(b);
}

/** ¿La etiqueta (que puede juntar varias: "rosa y blanca") ya nombra esta pastilla? */
export function labelIncludesPill(label: string, pill: string): boolean {
  return normalizePillLabel(label)
    .split(/\s*,\s*|\s+y\s+/)
    .some((part) => part !== '' && samePill(part, pill));
}

/** Si la etiqueta queda vacia al normalizar (solo emojis, por ejemplo). */
export const FIRMWARE_LABEL_FALLBACK = 'Pastilla';

/**
 * Normaliza a ASCII imprimible: saca acentos y diacriticos (la enie queda como n),
 * descarta lo que no sea ASCII, colapsa espacios y recorta a 24.
 */
export function toFirmwareLabel(label: string): string {
  const ascii = label
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const truncated = truncateLabel(ascii, FIRMWARE_LABEL_MAX);
  return truncated === '' ? FIRMWARE_LABEL_FALLBACK : truncated;
}

function truncateLabel(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max).trimEnd();
}

export interface LabeledAlarm {
  readonly localId: number;
  readonly pillLabel: string;
}

/**
 * Etiquetas cortas para un set de alarmas, sin repetidas: si dos quedan iguales
 * al truncar, la segunda y siguientes llevan un sufijo " 2", " 3"... dentro de
 * los 24 caracteres. Se procesa por `localId` ascendente para que el resultado
 * sea estable entre syncs.
 */
export function deriveFirmwareLabels(alarms: readonly LabeledAlarm[]): Map<number, string> {
  const result = new Map<number, string>();
  const used = new Set<string>();

  for (const alarm of [...alarms].sort((a, b) => a.localId - b.localId)) {
    const base = toFirmwareLabel(alarm.pillLabel);
    let candidate = base;

    for (let suffix = 2; used.has(candidate); suffix += 1) {
      const tail = ` ${suffix}`;
      candidate = `${truncateLabel(base, FIRMWARE_LABEL_MAX - tail.length)}${tail}`;
    }

    used.add(candidate);
    result.set(alarm.localId, candidate);
  }

  return result;
}
