import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { TelegramAdapter } from '../src/modules/channels/telegram/adapter.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';

/**
 * Administra el webhook del bot de Telegram.
 *
 *   npm run telegram:webhook -- set      # registra PUBLIC_BASE_URL/webhooks/telegram con TELEGRAM_WEBHOOK_SECRET
 *   npm run telegram:webhook -- info     # muestra lo que Telegram tiene registrado
 *   npm run telegram:webhook -- delete   # lo borra (necesario antes de usar TELEGRAM_POLLING=true)
 */

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { positionals } = parseArgs({ allowPositionals: true });
  const command = positionals[0];
  if (command !== 'set' && command !== 'info' && command !== 'delete') {
    console.error('uso: npm run telegram:webhook -- set|info|delete');
    process.exit(1);
  }

  const config = loadConfig();
  const token = config.channel.telegram.botToken;
  if (token === undefined) {
    console.error('Falta TELEGRAM_BOT_TOKEN en el .env');
    process.exit(1);
  }
  const adapter = new TelegramAdapter({
    botToken: token,
    logger: createLogger({ ...config, logLevel: 'warn' }),
  });

  if (command === 'set') {
    const base = config.http.publicBaseUrl;
    if (base === undefined) {
      console.error('Falta PUBLIC_BASE_URL en el .env (la URL publica del tunel o del VPS)');
      process.exit(1);
    }
    const url = `${base.replace(/\/$/, '')}/webhooks/telegram`;
    await adapter.setWebhook(url, config.channel.telegram.webhookSecret);
    console.log(
      `Webhook registrado: ${url}${config.channel.telegram.webhookSecret !== undefined ? ' (con secret_token)' : ' (SIN secret_token: definir TELEGRAM_WEBHOOK_SECRET)'}`,
    );
  } else if (command === 'delete') {
    await adapter.deleteWebhook();
    console.log('Webhook borrado. Ahora se puede usar TELEGRAM_POLLING=true.');
  }

  console.log(JSON.stringify(await adapter.getWebhookInfo(), null, 2));
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `telegram-webhook fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
