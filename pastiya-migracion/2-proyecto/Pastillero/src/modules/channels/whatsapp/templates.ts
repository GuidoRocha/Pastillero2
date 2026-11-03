import { texts } from '../../../texts/es-AR.js';
import { BUTTON } from '../../conversation/types.js';
import { TEMPLATE_NAMES } from '../../notifications/routing.js';

/**
 * Registro de las plantillas de WhatsApp (spec §8, docs/plantillas.md): lo que se
 * crea en la WABA por API y lo que se manda. Los cuerpos viven en `texts.templates`;
 * aca va el orden de las variables, el ejemplo para la aprobacion y los botones.
 *
 * Reglas de Meta que se aplican al rellenar parametros: sin saltos de linea, sin
 * tabs, sin mas de 4 espacios seguidos. El tope de largo por parametro (128) es una
 * decision propia (ADR 0022): la documentacion no lo especifica.
 */

export const TEMPLATE_LANGUAGE = 'es_AR';
export const TEMPLATE_CATEGORY = 'UTILITY';
export const MAX_TEMPLATE_PARAM_CHARS = 128;

export type TemplateName = keyof typeof texts.templates;

export interface TemplateDefinition {
  readonly name: TemplateName;
  readonly body: string;
  /** Claves de `vars` en el orden de `{{1}}`, `{{2}}`, ... */
  readonly params: readonly string[];
  /** Un valor por variable, para la aprobacion. */
  readonly example: readonly string[];
  /** Respuestas rapidas: `id` es el payload que vuelve como boton (`BUTTON.*`). */
  readonly buttons?: readonly { readonly id: string; readonly title: string }[];
}

const PILL_TIME = ['pill', 'time'] as const;
const PILL_TIME_EXAMPLE = ['la rosa', '08:00'] as const;

export const WHATSAPP_TEMPLATES: Readonly<Record<TemplateName, TemplateDefinition>> = {
  pastillero_sonando: {
    name: 'pastillero_sonando',
    body: texts.templates.pastillero_sonando,
    params: PILL_TIME,
    example: PILL_TIME_EXAMPLE,
  },
  pastillero_confirmada: {
    name: 'pastillero_confirmada',
    body: texts.templates.pastillero_confirmada,
    params: PILL_TIME,
    example: PILL_TIME_EXAMPLE,
  },
  pastillero_no_confirmada: {
    name: 'pastillero_no_confirmada',
    body: texts.templates.pastillero_no_confirmada,
    params: PILL_TIME,
    example: PILL_TIME_EXAMPLE,
  },
  pastillero_confirmada_tarde: {
    name: 'pastillero_confirmada_tarde',
    body: texts.templates.pastillero_confirmada_tarde,
    params: PILL_TIME,
    example: PILL_TIME_EXAMPLE,
  },
  pastillero_cambio_local: {
    name: 'pastillero_cambio_local',
    body: texts.templates.pastillero_cambio_local,
    params: ['summary'],
    example: ['08:00 rosa, 20:00 blanca'],
  },
  pastillero_sin_noticias: {
    name: 'pastillero_sin_noticias',
    body: texts.templates.pastillero_sin_noticias,
    params: PILL_TIME,
    example: PILL_TIME_EXAMPLE,
  },
  pastillero_sin_conexion: {
    name: 'pastillero_sin_conexion',
    body: texts.templates.pastillero_sin_conexion,
    params: ['hours'],
    example: ['3'],
  },
  pastillero_volvio: {
    name: 'pastillero_volvio',
    body: texts.templates.pastillero_volvio,
    params: [],
    example: [],
  },
  pastillero_pilas: {
    name: 'pastillero_pilas',
    body: texts.templates.pastillero_pilas,
    params: [],
    example: [],
  },
  pastillero_baja_titular: {
    name: 'pastillero_baja_titular',
    body: texts.templates.pastillero_baja_titular,
    params: [],
    example: [],
  },
  pastillero_consentimiento: {
    name: 'pastillero_consentimiento',
    body: texts.templates.pastillero_consentimiento,
    params: [],
    example: [],
    buttons: [
      { id: BUTTON.consentAccept, title: texts.bot.consentAccept },
      { id: BUTTON.consentReject, title: texts.bot.consentReject },
    ],
  },
};

export function isTemplateName(name: string): name is TemplateName {
  return Object.hasOwn(WHATSAPP_TEMPLATES, name);
}

/** Cada intent del routing tiene su plantilla registrada (test unitario). */
export const INTENT_TEMPLATES: Readonly<Record<string, string>> = TEMPLATE_NAMES;

/**
 * Un parametro apto para Meta: una sola linea, sin corridas de espacios, con tope
 * de largo. Puro.
 */
export function sanitizeTemplateParam(value: string): string {
  const flat = value.replace(/\s+/g, ' ').trim();
  if (flat.length <= MAX_TEMPLATE_PARAM_CHARS) return flat;
  return `${flat.slice(0, MAX_TEMPLATE_PARAM_CHARS - 1)}…`;
}

/** Los valores posicionales de `vars`, en el orden que exige la plantilla. */
export function orderedParams(
  template: TemplateDefinition,
  vars: Readonly<Record<string, string>>,
): string[] {
  return template.params.map((key) => sanitizeTemplateParam(vars[key] ?? ''));
}

/** Rellena `{{n}}` con los parametros: sirve para comparar con el texto renderizado. */
export function fillTemplate(body: string, params: readonly string[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_m, index: string) => params[Number(index) - 1] ?? '');
}

/** Componentes con los que se crea la plantilla en la WABA (Business Management API). */
export function templateCreatePayload(template: TemplateDefinition): Record<string, unknown> {
  const components: Record<string, unknown>[] = [
    {
      type: 'BODY',
      text: template.body,
      ...(template.params.length > 0 ? { example: { body_text: [template.example] } } : {}),
    },
  ];
  if (template.buttons !== undefined) {
    components.push({
      type: 'BUTTONS',
      buttons: template.buttons.map((b) => ({ type: 'QUICK_REPLY', text: b.title })),
    });
  }
  return {
    name: template.name,
    language: TEMPLATE_LANGUAGE,
    category: TEMPLATE_CATEGORY,
    components,
  };
}
