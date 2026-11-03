import { DateTime } from 'luxon';
import { HOUR_MS } from '../../shared/time.js';

/**
 * Ruteo de notificaciones (spec §8): la tabla `notificationRouting` en un solo
 * lugar. Funciones puras: reciben los links y devuelven a quien va cada intent.
 *
 * | intent              | destinatario                                            |
 * | ringing             | titular, si notify_ringing                              |
 * | confirmed           | cuidador si existe, si no titular; respeta notify_confirmed |
 * | missed              | cuidador si existe, si no titular                       |
 * | late_confirmed      | quien recibio el missed                                 |
 * | local_change        | todos                                                   |
 * | device_unreachable  | todos (maximo 1 por pastillero cada 6 h)                |
 * | device_down / back  | todos                                                   |
 * | battery_low         | todos (maximo 1 por dia)                                |
 * | optout_notice       | el cuidador, cuando el titular pidio la baja            |
 *
 * Sin `optin_at` no sale nada; `notifications_enabled = false` (BAJA) tampoco.
 */

export const NOTIFICATION_INTENTS = [
  'ringing',
  'confirmed',
  'missed',
  'late_confirmed',
  'local_change',
  'device_unreachable',
  'device_down',
  'device_back',
  'battery_low',
  'optout_notice',
] as const;
export type NotificationIntent = (typeof NOTIFICATION_INTENTS)[number];

export interface RoutableLink {
  readonly id: string;
  readonly role: 'primary' | 'caregiver';
  readonly notificationsEnabled: boolean;
  readonly notifyRinging: boolean;
  readonly notifyConfirmed: boolean;
  readonly optinAt: Date | null;
}

export interface RoutingInput {
  readonly intent: NotificationIntent;
  readonly links: readonly RoutableLink[];
  /** Para `late_confirmed`: ids de los links que recibieron el `missed`. */
  readonly missedRecipientIds?: readonly string[];
}

/** Puede recibir algo: consintio y no pidio la baja. */
export function isEligible(link: RoutableLink): boolean {
  return link.optinAt !== null && link.notificationsEnabled;
}

export function routeIntent<T extends RoutableLink>(
  input: RoutingInput & { links: readonly T[] },
): T[] {
  const links: readonly T[] = input.links;
  const eligible = links.filter((link) => isEligible(link));
  const primary = eligible.filter((link) => link.role === 'primary');
  const caregiver = eligible.filter((link) => link.role === 'caregiver');
  const caregiverOrPrimary = caregiver.length > 0 ? caregiver : primary;

  switch (input.intent) {
    case 'ringing':
      return primary.filter((link) => link.notifyRinging);
    case 'confirmed':
      return caregiverOrPrimary.filter((link) => link.notifyConfirmed);
    case 'missed':
      return caregiverOrPrimary;
    case 'late_confirmed': {
      const wanted = new Set(input.missedRecipientIds ?? []);
      return eligible.filter((link) => wanted.has(link.id));
    }
    case 'local_change':
    case 'device_unreachable':
    case 'device_down':
    case 'device_back':
    case 'battery_low':
      return eligible;
    case 'optout_notice':
      return caregiver;
  }
}

/** TTL con el que se entrega (spec §8): `ringing` es urgente, el resto vale 12 h. */
export function ttlSecondsFor(intent: NotificationIntent, ringingTtlS: number): number {
  return intent === 'ringing' ? ringingTtlS : 12 * 60 * 60;
}

/** Nombre de plantilla de WhatsApp (spec §8); Telegram y fake las renderizan como texto. */
export const TEMPLATE_NAMES: Readonly<Record<NotificationIntent, string>> = {
  ringing: 'pastillero_sonando',
  confirmed: 'pastillero_confirmada',
  missed: 'pastillero_no_confirmada',
  late_confirmed: 'pastillero_confirmada_tarde',
  local_change: 'pastillero_cambio_local',
  device_unreachable: 'pastillero_sin_noticias',
  device_down: 'pastillero_sin_conexion',
  device_back: 'pastillero_volvio',
  battery_low: 'pastillero_pilas',
  optout_notice: 'pastillero_baja_titular',
};

export interface DedupeKeyParts {
  readonly intent: NotificationIntent;
  readonly deviceId: string;
  readonly linkId: string;
  readonly occurrenceId?: string | null;
  /** Instante de la decision; define el bucket de los intents con tope por tiempo. */
  readonly now: Date;
  /** Zona del pastillero: "la fecha del dia" es la del pastillero (ADR 0013). */
  readonly tz: string;
  /** Para `device_back`: desde cuando estaba caido, asi cada caida tiene su aviso. */
  readonly downSince?: Date | null;
  /** Para `local_change`: el evento que lo origino, asi cada cambio tiene su aviso. */
  readonly discriminator?: string;
}

const UNREACHABLE_BUCKET_MS = 6 * HOUR_MS;

/**
 * `${kind}:${occurrence_id ?? device_id}:${link_id}` (spec §8), mas un sufijo para
 * los intents con tope por tiempo:
 * - `device_down` y `battery_low`: la fecha del dia en la zona del pastillero.
 * - `device_unreachable`: bucket de 6 h por pastillero (spec §6: maximo 1 cada 6 h).
 * - `device_back`: el instante de la caida que termina.
 * - `local_change`: el evento que lo origino.
 */
export function dedupeKeyFor(parts: DedupeKeyParts): string {
  const subject = parts.occurrenceId ?? parts.deviceId;
  const base = `${parts.intent}:${subject}:${parts.linkId}`;

  switch (parts.intent) {
    case 'device_down':
    case 'battery_low':
      return `${base}:${DateTime.fromJSDate(parts.now, { zone: parts.tz }).toISODate() ?? 'sin-fecha'}`;
    case 'device_unreachable':
      return `device_unreachable:${parts.deviceId}:${parts.linkId}:${Math.floor(parts.now.getTime() / UNREACHABLE_BUCKET_MS)}`;
    case 'device_back':
      return `${base}:${parts.downSince?.toISOString() ?? parts.now.toISOString()}`;
    case 'local_change':
    case 'optout_notice':
      return `${base}:${parts.discriminator ?? parts.now.toISOString()}`;
    default:
      return base;
  }
}
