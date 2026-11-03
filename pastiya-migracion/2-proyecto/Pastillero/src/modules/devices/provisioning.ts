import type { Config } from '../../config.js';
import { encryptWithKek, generateDeviceSecret } from '../../shared/crypto.js';
import { ConflictError } from '../../shared/errors.js';
import { generateDeviceCode, isDeviceCode, type RandomInt } from '../../shared/ids.js';
import type { Clock } from '../../shared/time.js';
import type { DeviceRepository } from './repository.js';

/**
 * Provisioning de un pastillero (spec §7): genera `device_code` y un secreto de
 * 32 bytes, guarda el secreto cifrado con la KEK y devuelve el secreto en claro
 * UNA sola vez, para imprimirlo. Nunca se loguea ni se vuelve a mostrar.
 */

export interface ProvisioningDeps {
  readonly repo: DeviceRepository;
  readonly config: Config;
  readonly clock: Clock;
  readonly random?: RandomInt;
}

export interface ProvisionOptions {
  readonly tz?: string;
  /** Para reimprimir una caja con un codigo ya asignado fuera del sistema. */
  readonly deviceCode?: string;
}

export interface ProvisionResult {
  readonly id: string;
  readonly deviceCode: string;
  /** Secreto HMAC en hex (64 caracteres). Se muestra una vez y no se guarda en claro. */
  readonly secretHex: string;
  readonly tz: string;
}

const CODE_COLLISION_RETRIES = 5;

export async function provisionDevice(
  deps: ProvisioningDeps,
  options: ProvisionOptions = {},
): Promise<ProvisionResult> {
  const tz = options.tz ?? deps.config.defaultTz;
  const secret = generateDeviceSecret();
  const secretEnc = encryptWithKek(deps.config.security.deviceSecretKek, secret);

  if (options.deviceCode !== undefined) {
    if (!isDeviceCode(options.deviceCode)) {
      throw new ConflictError(`Codigo invalido: ${options.deviceCode}`, {
        deviceCode: options.deviceCode,
      });
    }
    if ((await deps.repo.findByCode(options.deviceCode)) !== null) {
      throw new ConflictError(`El codigo ${options.deviceCode} ya esta provisionado`, {
        deviceCode: options.deviceCode,
      });
    }
  }

  for (let attempt = 0; attempt < CODE_COLLISION_RETRIES; attempt += 1) {
    const deviceCode = options.deviceCode ?? generateDeviceCode(deps.random);
    if (options.deviceCode === undefined && (await deps.repo.findByCode(deviceCode)) !== null) {
      continue;
    }

    const device = await deps.repo.createDevice({ deviceCode, secretEnc, tz });
    await deps.repo.audit({
      deviceId: device.id,
      actor: 'admin',
      action: 'device.provision',
      after: { deviceCode, tz },
      at: deps.clock.now(),
    });

    return { id: device.id, deviceCode, secretHex: secret.toString('hex'), tz };
  }

  throw new ConflictError('No se pudo generar un codigo libre; reintentar');
}
