/**
 * Errores tipados. Cada modulo extiende `AppError` con sus propios codigos;
 * aca viven solo los genericos que necesita la capa HTTP.
 *
 * Reglas (CLAUDE.md): nunca un `catch` vacio, siempre contexto en el log,
 * y el contexto nunca lleva el numero de telefono completo ni secretos.
 */

export type ErrorContext = Readonly<Record<string, unknown>>;

export abstract class AppError extends Error {
  /** Codigo estable, en snake_case, que viaja al cliente y a los logs. */
  abstract readonly code: string;
  /** Status HTTP con el que responde la capa de rutas. */
  abstract readonly statusCode: number;
  /**
   * `true` cuando el mensaje es apto para mostrarse tal cual al cliente.
   * Los errores internos responden con un texto generico.
   */
  readonly exposeMessage: boolean = true;

  readonly context: ErrorContext;

  constructor(message: string, context: ErrorContext = {}, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.context = context;
    Error.captureStackTrace?.(this, new.target);
  }
}

/** Entrada invalida en un borde (webhook, API de dispositivos, admin). */
export class ValidationError extends AppError {
  readonly code: string = 'validation_error';
  readonly statusCode = 400;
}

/** Credenciales ausentes o invalidas. Nunca detalla el motivo (spec §7). */
export class UnauthorizedError extends AppError {
  readonly code: string = 'unauthorized';
  readonly statusCode = 401;
  override readonly exposeMessage = false;
}

export class ForbiddenError extends AppError {
  readonly code: string = 'forbidden';
  readonly statusCode = 403;
}

export class NotFoundError extends AppError {
  readonly code: string = 'not_found';
  readonly statusCode = 404;
}

/** Choca con el estado actual: duplicado, version vieja, transicion invalida. */
export class ConflictError extends AppError {
  readonly code: string = 'conflict';
  readonly statusCode = 409;
}

export class RateLimitedError extends AppError {
  readonly code: string = 'rate_limited';
  readonly statusCode = 429;
}

/** Falla nuestra o de un servicio externo: el cliente ve un texto generico. */
export class InternalError extends AppError {
  readonly code: string = 'internal_error';
  readonly statusCode = 500;
  override readonly exposeMessage = false;
}

/** Una dependencia (base, cola, canal) no esta disponible. */
export class DependencyUnavailableError extends AppError {
  readonly code: string = 'dependency_unavailable';
  readonly statusCode = 503;
  override readonly exposeMessage = false;
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** Mensaje seguro para loguear a partir de cualquier `unknown` de un catch. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return `non-error thrown: ${typeof error}`;
}
