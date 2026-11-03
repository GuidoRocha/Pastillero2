import type { DeliveryStatus } from '../../notifications/repository.js';

/**
 * Estados de entrega y errores de la Cloud API (spec §8). Funciones puras.
 */

export type WhatsAppStatus = 'sent' | 'delivered' | 'read' | 'failed';

export interface GraphError {
  readonly code: number;
  readonly subcode: number | null;
  readonly title: string;
  readonly message: string;
  readonly fbtraceId: string | null;
}

/**
 * Los estados solo avanzan (`queued < sent < delivered < read`), nunca retroceden:
 * Meta puede entregar los webhooks fuera de orden. `failed` es definitivo pero no
 * pisa una entrega ya confirmada; `expired` y `failed` locales no se tocan.
 */
const RANK: Readonly<Record<DeliveryStatus, number>> = {
  queued: 0,
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4,
  expired: 4,
};

export function nextDeliveryStatus(
  current: DeliveryStatus,
  incoming: WhatsAppStatus,
): DeliveryStatus | null {
  if (current === 'failed' || current === 'expired') return null;
  if (incoming === 'failed') return current === 'queued' || current === 'sent' ? 'failed' : null;
  return RANK[incoming] > RANK[current] ? incoming : null;
}

/**
 * Codigos que no tiene sentido reintentar (documentacion de errores de la Cloud API):
 * ventana cerrada, destinatario invalido o no permitido, parametros o plantilla mal.
 */
const NON_RETRYABLE = new Set<number>([
  100, // parametro invalido
  131_000, // generic user error
  131_005, // access denied
  131_008, // parametro requerido ausente
  131_009, // parametro invalido
  131_021, // no se puede mandar al propio numero
  131_026, // mensaje no entregable (destinatario invalido / no acepta mensajes)
  131_030, // destinatario fuera de la lista de prueba
  131_031, // cuenta bloqueada
  131_047, // fuera de la ventana de 24 h: hace falta plantilla
  131_051, // tipo de mensaje no soportado
  131_053, // media invalida
  132_000, // cantidad de parametros no coincide con la plantilla
  132_001, // plantilla inexistente o no aprobada
  132_005, // texto de plantilla demasiado largo
  132_007, // formato de plantilla invalido
  132_012, // parametro de plantilla invalido
  132_015, // plantilla pausada
  132_016, // plantilla deshabilitada
  133_010, // numero no registrado
]);

export const OUTSIDE_WINDOW_CODE = 131_047;

export function isRetryableGraphError(code: number, httpStatus: number): boolean {
  if (NON_RETRYABLE.has(code)) return false;
  if (httpStatus >= 500) return true;
  // 1 y 2: error temporal de la API; 4 / 80007 / 130429 / 131048 / 131056: throttling.
  return [1, 2, 4, 80_007, 130_429, 131_048, 131_056, 131_057].includes(code) || httpStatus === 429;
}

export function describeGraphError(error: GraphError): string {
  const parts = [`${error.code}${error.subcode !== null ? `/${error.subcode}` : ''}`, error.title];
  if (error.message !== '' && error.message !== error.title) parts.push(error.message);
  return parts.join(': ');
}
