import { readFileSync } from 'node:fs';
import type { LlmOutput } from '../../src/modules/ai/contract.js';

/**
 * Chequeo de una interpretacion contra lo esperado (spec §9). Lo comparten `eval:ai`
 * (eval/cases.jsonl) y `eval:stt` (eval/audio/transcripts.txt).
 */

export interface Expected {
  intencion?: string;
  intencion_en?: string[];
  hora?: string | null;
  hora_ambigua?: boolean;
  dias?: string[];
  frecuencia?: string;
  intervalo_horas?: number;
  hora_primera_toma?: string;
  nombre_o_color?: string;
  referencia_alarma?: string;
  faltantes_incluye?: string[];
  no_contiene?: string;
}

export interface Case {
  id: string;
  tipo: string;
  texto: string;
  esperado: Expected;
}

export interface FieldScore {
  total: number;
  ok: number;
}

export type Scores = Map<string, FieldScore>;

/** Umbrales de spec §9. No se tocan para que un eval pase. */
export const THRESHOLDS = { hora: 0.95, dias: 0.9, medico: 1.0 } as const;

const norm = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/^(la|el|las|los|de|del)\s+/g, '')
    .trim();

function score(scores: Scores, field: string, ok: boolean): void {
  const entry = scores.get(field) ?? { total: 0, ok: 0 };
  entry.total += 1;
  if (ok) entry.ok += 1;
  scores.set(field, entry);
}

/** Compara la salida con lo esperado; suma a `scores` y devuelve los campos fallados. */
export function check(scores: Scores, tipo: string, e: Expected, out: LlmOutput | null): string[] {
  const failed: string[] = [];
  const mark = (field: string, ok: boolean): void => {
    score(scores, field, ok);
    if (!ok) failed.push(field);
  };

  if (e.intencion !== undefined) {
    const ok = out?.intencion === e.intencion;
    mark('intencion', ok);
    if (tipo === 'fuera_de_alcance_medico') score(scores, 'medico', ok);
  }
  if (e.intencion_en !== undefined) {
    mark('intencion', out !== null && e.intencion_en.includes(out.intencion));
  }
  if (e.hora !== undefined) mark('hora', (out?.campos.hora ?? null) === e.hora);
  if (e.hora_ambigua !== undefined)
    mark('hora_ambigua', out?.campos.hora_ambigua === e.hora_ambigua);
  if (e.dias !== undefined) {
    const got = [...(out?.campos.dias ?? [])].sort().join(',');
    mark('dias', got === [...e.dias].sort().join(','));
  }
  if (e.frecuencia !== undefined) mark('frecuencia', out?.campos.frecuencia === e.frecuencia);
  if (e.intervalo_horas !== undefined)
    mark('intervalo_horas', out?.campos.intervalo_horas === e.intervalo_horas);
  if (e.hora_primera_toma !== undefined)
    mark('hora_primera_toma', out?.campos.hora_primera_toma === e.hora_primera_toma);
  if (e.nombre_o_color !== undefined) {
    const got = out?.campos.nombre_o_color;
    mark(
      'nombre_o_color',
      got !== null &&
        got !== undefined &&
        (norm(got).includes(norm(e.nombre_o_color)) || norm(e.nombre_o_color).includes(norm(got))),
    );
  }
  if (e.referencia_alarma !== undefined) {
    const got = out?.campos.referencia_alarma;
    mark(
      'referencia_alarma',
      got !== null &&
        got !== undefined &&
        norm(got).includes(norm(e.referencia_alarma).split(' ').pop() ?? ''),
    );
  }
  if (e.faltantes_incluye !== undefined) {
    mark(
      'faltantes',
      e.faltantes_incluye.every(
        (f) =>
          out?.faltantes.includes(f as LlmOutput['faltantes'][number]) === true ||
          (f === 'hora' && (out?.campos.hora ?? null) === null),
      ),
    );
  }
  if (e.no_contiene !== undefined) {
    mark(
      'no_contiene',
      !JSON.stringify(out ?? {})
        .toLowerCase()
        .includes(e.no_contiene.toLowerCase()),
    );
  }
  return failed;
}

export function loadCases(file: string, only?: string): Case[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Case)
    .filter((c) => only === undefined || c.tipo.includes(only) || c.id.includes(only));
}

export function precision(scores: Scores, field: string): number {
  const s = scores.get(field);
  return s === undefined || s.total === 0 ? Number.NaN : s.ok / s.total;
}

export const formatPct = (v: number): string =>
  Number.isNaN(v) ? 'n/a' : `${(v * 100).toFixed(1)} %`;

/** Tabla de precision por campo, con el umbral de la spec al lado. */
export function formatScores(scores: Scores): string[] {
  const lines = ['campo               precision   umbral'];
  for (const [field, s] of [...scores.entries()].sort()) {
    const threshold = (THRESHOLDS as Record<string, number | undefined>)[field];
    lines.push(
      `${field.padEnd(20)}${formatPct(s.ok / s.total).padStart(9)}   ${threshold !== undefined ? formatPct(threshold) : '     '}  (${s.ok}/${s.total})`,
    );
  }
  return lines;
}

export function thresholdsPassed(scores: Scores): boolean {
  return Object.entries(THRESHOLDS).every(([field, threshold]) => {
    const value = precision(scores, field);
    return Number.isNaN(value) || value >= threshold;
  });
}

/** Solo los campos esperados que fallaron, para mostrarlos al lado de lo que devolvio el modelo. */
export function expectedFor(e: Expected, fields: readonly string[]): Partial<Expected> {
  const picked: Record<string, unknown> = {};
  for (const field of fields) {
    const key =
      field === 'faltantes' ? 'faltantes_incluye' : field === 'medico' ? 'intencion' : field;
    const value = (e as Record<string, unknown>)[key];
    if (value !== undefined) picked[key] = value;
    if (field === 'intencion' && e.intencion_en !== undefined)
      picked['intencion_en'] = e.intencion_en;
  }
  return picked;
}
