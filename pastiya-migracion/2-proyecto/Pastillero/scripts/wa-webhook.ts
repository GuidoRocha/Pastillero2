import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { WhatsAppAdapter } from '../src/modules/channels/whatsapp/adapter.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { systemClock } from '../src/shared/time.js';

/**
 * Suscripcion de la app a los webhooks de la WABA (runbook §13).
 *
 *   npm run wa:webhook -- subscribe   # POST /{WABA_ID}/subscribed_apps
 *   npm run wa:webhook -- status      # GET  /{WABA_ID}/subscribed_apps
 *
 * La URL del webhook y el verify token se cargan una vez en el panel de la app de
 * Meta (WhatsApp > Configuration): PUBLIC_BASE_URL/webhooks/whatsapp y META_VERIFY_TOKEN.
 */

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { positionals } = parseArgs({ allowPositionals: true });
  const command = positionals[0];
  if (command !== 'subscribe' && command !== 'status') {
    console.error('uso: npm run wa:webhook -- subscribe|status');
    process.exit(1);
  }

  const config = loadConfig();
  const wa = config.channel.whatsapp;
  if (
    wa.phoneNumberId === undefined ||
    wa.accessToken === undefined ||
    wa.graphVersion === undefined ||
    wa.wabaId === undefined
  ) {
    console.error(
      'Faltan META_PHONE_NUMBER_ID, META_WABA_ID, META_ACCESS_TOKEN o META_GRAPH_VERSION en el .env',
    );
    process.exit(1);
  }
  const adapter = new WhatsAppAdapter({
    phoneNumberId: wa.phoneNumberId,
    accessToken: wa.accessToken,
    graphVersion: wa.graphVersion,
    logger: createLogger({ ...config, logLevel: 'warn' }),
    clock: systemClock,
  });

  const base = config.http.publicBaseUrl;
  console.log(
    `URL del webhook para el panel de Meta: ${base !== undefined ? `${base.replace(/\/$/, '')}/webhooks/whatsapp` : '(definir PUBLIC_BASE_URL)'}`,
  );
  if (command === 'subscribe') {
    console.log(`subscribe: ${JSON.stringify(await adapter.subscribeApp(wa.wabaId))}`);
  }
  console.log(JSON.stringify(await adapter.subscribedApps(wa.wabaId), null, 2));
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `wa-webhook fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
