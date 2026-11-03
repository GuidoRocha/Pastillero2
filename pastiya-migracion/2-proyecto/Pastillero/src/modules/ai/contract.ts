import { z } from 'zod';
import { maskFromDays, type Weekday } from '../alarms/days.js';

/**
 * Contrato de salida del LLM (spec §9). Se mantiene en español porque es el
 * contrato con el modelo; el backend lo mapea a tipos del dominio en ingles.
 *
 * El modelo solo interpreta: nunca escribe en la base ni decide solo (CLAUDE.md).
 */

export const INTENCIONES = [
  'crear_alarma',
  'modificar_alarma',
  'eliminar_alarma',
  'listar_alarmas',
  'confirmar',
  'cancelar',
  'ayuda',
  'fuera_de_alcance',
] as const;
export type Intencion = (typeof INTENCIONES)[number];

export const DIAS = ['lu', 'ma', 'mi', 'ju', 'vi', 'sa', 'do'] as const;
export type Dia = (typeof DIAS)[number];

export const FRECUENCIAS = ['diario', 'dia_por_medio', 'semanal', 'personalizado'] as const;

export const CAMPOS = [
  'hora',
  'dias',
  'frecuencia',
  'intervalo_horas',
  'hora_primera_toma',
  'nombre_o_color',
  'cantidad',
  'referencia_alarma',
] as const;
export type Campo = (typeof CAMPOS)[number];

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

const horaSchema = z.string().regex(HORA).nullable();

/** Tolerante con lo que un modelo suele hacer: strings numericos, null en vez de ausente. */
export const llmOutputSchema = z.object({
  intencion: z.enum(INTENCIONES),
  campos: z
    .object({
      hora: horaSchema.default(null),
      hora_ambigua: z.boolean().default(false),
      dias: z.array(z.enum(DIAS)).nullable().default(null),
      frecuencia: z.enum(FRECUENCIAS).nullable().default(null),
      intervalo_horas: z.coerce.number().int().positive().nullable().default(null),
      hora_primera_toma: horaSchema.default(null),
      nombre_o_color: z.string().trim().min(1).max(60).nullable().default(null),
      cantidad: z.coerce.number().int().positive().nullable().default(null),
      referencia_alarma: z.string().trim().min(1).max(120).nullable().default(null),
    })
    .prefault({}),
  faltantes: z.array(z.enum(CAMPOS)).default([]),
  confianza: z.coerce.number().min(0).max(1),
});

export type LlmOutput = z.infer<typeof llmOutputSchema>;

const nullable = (schema: Readonly<Record<string, unknown>>) => ({
  anyOf: [schema, { type: 'null' }],
});
const HORA_JSON = { type: 'string', description: 'HH:MM en 24 horas' } as const;

/**
 * El mismo contrato como JSON Schema, para la salida estructurada del proveedor
 * (`responseJsonSchema` de Gemini, ADR 0024). Solo guia al modelo: zod sigue validando
 * todo. Sale de las mismas listas que `llmOutputSchema`, asi no se desincronizan.
 */
export const LLM_OUTPUT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    intencion: { type: 'string', enum: [...INTENCIONES] },
    campos: {
      type: 'object',
      properties: {
        hora: nullable(HORA_JSON),
        hora_ambigua: { type: 'boolean' },
        dias: nullable({ type: 'array', items: { type: 'string', enum: [...DIAS] } }),
        frecuencia: nullable({ type: 'string', enum: [...FRECUENCIAS] }),
        intervalo_horas: nullable({ type: 'integer', minimum: 1 }),
        hora_primera_toma: nullable(HORA_JSON),
        nombre_o_color: nullable({ type: 'string' }),
        cantidad: nullable({ type: 'integer', minimum: 1 }),
        referencia_alarma: nullable({ type: 'string' }),
      },
      required: [
        'hora',
        'hora_ambigua',
        'dias',
        'frecuencia',
        'intervalo_horas',
        'hora_primera_toma',
        'nombre_o_color',
        'cantidad',
        'referencia_alarma',
      ],
    },
    faltantes: { type: 'array', items: { type: 'string', enum: [...CAMPOS] } },
    confianza: { type: 'number', minimum: 0, maximum: 1 },
  },
  required: ['intencion', 'campos', 'faltantes', 'confianza'],
} as const;

/** Tokens de una interpretacion; `thoughts` y `cached` solo si el proveedor los informa. */
export interface LlmTokens {
  readonly input: number | null;
  readonly output: number | null;
  /** Tokens de razonamiento (Gemini): se cobran como salida. */
  readonly thoughts?: number;
  /** Parte de la entrada que salio de cache implicita: se cobra mas barata. */
  readonly cached?: number;
}

/** Lo que el orquestador necesita: el JSON validado mas metadatos de la llamada. */
export interface LlmInterpretation {
  readonly output: LlmOutput;
  readonly provider: string;
  readonly model: string;
  readonly latencyMs: number;
  readonly tokens: LlmTokens;
  /** Cuantas veces hubo que pedirle al modelo que corrija un JSON invalido. */
  readonly retries: number;
}

const DIA_TO_WEEKDAY: Readonly<Record<Dia, Weekday>> = {
  lu: 'mon',
  ma: 'tue',
  mi: 'wed',
  ju: 'thu',
  vi: 'fri',
  sa: 'sat',
  do: 'sun',
};

const WEEKDAY_TO_DIA: Readonly<Record<Weekday, Dia>> = {
  mon: 'lu',
  tue: 'ma',
  wed: 'mi',
  thu: 'ju',
  fri: 'vi',
  sat: 'sa',
  sun: 'do',
};

export function diasToMask(dias: readonly Dia[]): number {
  return maskFromDays(dias.map((dia) => DIA_TO_WEEKDAY[dia]));
}

export function weekdayToDia(day: Weekday): Dia {
  return WEEKDAY_TO_DIA[day];
}

/**
 * Parsea el texto crudo del modelo. Acepta un bloque ```json ... ``` alrededor,
 * que algunos proveedores agregan aunque se les pida JSON puro.
 */
export function parseLlmOutput(
  raw: string,
): { ok: true; output: LlmOutput } | { ok: false; error: string } {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const candidate = fenced?.[1] ?? trimmed;

  let json: unknown;
  try {
    json = JSON.parse(candidate);
  } catch (error) {
    return {
      ok: false,
      error: `no es JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const parsed = llmOutputSchema.safeParse(json);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    };
  }
  return { ok: true, output: parsed.data };
}
