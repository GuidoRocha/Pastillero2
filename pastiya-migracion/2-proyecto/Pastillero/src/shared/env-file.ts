import { existsSync } from 'node:fs';

/**
 * Carga un `.env` local si existe.
 *
 * Es comodidad de desarrollo, no un mecanismo de configuracion: en docker y en
 * produccion las variables llegan por el entorno y este archivo no existe, asi
 * que la llamada no hace nada. Las variables ya definidas en el entorno mandan.
 */
export function loadLocalEnvFile(path = '.env'): boolean {
  if (!existsSync(path)) return false;

  // Se conservan solo los valores reales: una variable vacia cuenta como ausente,
  // igual que en src/config.ts. Vitest, por ejemplo, predefine varias en vacio.
  const before = Object.entries(process.env).filter(
    ([, value]) => value !== undefined && value.trim() !== '',
  );

  process.loadEnvFile(path);

  // El entorno real gana sobre el archivo: util cuando compose o CI pisan un valor.
  for (const [key, value] of before) {
    process.env[key] = value;
  }

  return true;
}
