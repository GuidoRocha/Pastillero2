/**
 * Tasa de error por palabra (WER) entre el texto real de un audio y su transcripcion.
 * Antes de comparar se normaliza lo que no cambia el sentido: mayusculas, acentos,
 * puntuacion, numeros en letras ("doce" = "12") y "8:00" = "8".
 */

const NUMBER_WORDS: Readonly<Record<string, string>> = {
  cero: '0',
  un: '1',
  uno: '1',
  una: '1',
  dos: '2',
  tres: '3',
  cuatro: '4',
  cinco: '5',
  seis: '6',
  siete: '7',
  ocho: '8',
  nueve: '9',
  diez: '10',
  once: '11',
  doce: '12',
  trece: '13',
  catorce: '14',
  quince: '15',
  dieciseis: '16',
  diecisiete: '17',
  dieciocho: '18',
  diecinueve: '19',
  veinte: '20',
  veintiuno: '21',
  veintiuna: '21',
  veintidos: '22',
  veintitres: '23',
  veinticuatro: '24',
  treinta: '30',
};

export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\b(\d{1,2}):00\b/g, '$1')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word !== '')
    .map((word) => NUMBER_WORDS[word] ?? word);
}

export interface WerResult {
  /** Errores / palabras del texto real (0 = identico; puede pasar de 1). */
  readonly wer: number;
  readonly errors: number;
  readonly words: number;
}

/** Distancia de edicion por palabras (sustituciones + inserciones + borrados). */
export function wordErrorRate(reference: string, hypothesis: string): WerResult {
  const ref = normalizeWords(reference);
  const hyp = normalizeWords(hypothesis);
  let previous = Array.from({ length: hyp.length + 1 }, (_, j) => j);
  for (let i = 1; i <= ref.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= hyp.length; j += 1) {
      const substitution = (previous[j - 1] ?? 0) + (ref[i - 1] === hyp[j - 1] ? 0 : 1);
      current.push(Math.min(substitution, (previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1));
    }
    previous = current;
  }
  const errors = previous[hyp.length] ?? 0;
  return {
    wer: ref.length === 0 ? (hyp.length === 0 ? 0 : 1) : errors / ref.length,
    errors,
    words: ref.length,
  };
}
