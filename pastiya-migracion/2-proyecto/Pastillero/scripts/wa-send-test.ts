import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { WhatsAppAdapter } from '../src/modules/channels/whatsapp/adapter.js';
import {
  fillTemplate,
  isTemplateName,
  WHATSAPP_TEMPLATES,
} from '../src/modules/channels/whatsapp/templates.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { maskExternalId } from '../src/shared/mask.js';
import { systemClock } from '../src/shared/time.js';

/**
 * Manda una plantilla a un numero de prueba (runbook §13).
 *
 *   npm run wa:send-test -- --to 5491122334455 --template pastillero_pilas
 *   npm run wa:send-test -- --to 5491122334455 --template pastillero_sonando --params "la rosa,08:00"
 *
 * `--to` sin `+` (formato que usa la Cloud API). Con un numero de prueba de Meta el
 * destinatario tiene que estar en la lista de numeros permitidos de la app.
 */

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { values } = parseArgs({
    options: {
      to: { type: 'string' },
      template: { type: 'string' },
      params: { type: 'string' },
    },
  });
  const to = values.to?.replace(/^\+/, '');
  const name = values.template;
  if (to === undefined || name === undefined || !isTemplateName(name)) {
    console.error(
      `uso: npm run wa:send-test -- --to <E.164 sin +> --template <${Object.keys(WHATSAPP_TEMPLATES).join('|')}> [--params "a,b"]`,
    );
    process.exit(1);
  }

  const config = loadConfig();
  const wa = config.channel.whatsapp;
  if (
    wa.phoneNumberId === undefined ||
    wa.accessToken === undefined ||
    wa.graphVersion === undefined
  ) {
    console.error('Faltan META_PHONE_NUMBER_ID, META_ACCESS_TOKEN o META_GRAPH_VERSION en el .env');
    process.exit(1);
  }
  const adapter = new WhatsAppAdapter({
    phoneNumberId: wa.phoneNumberId,
    accessToken: wa.accessToken,
    graphVersion: wa.graphVersion,
    logger: createLogger({ ...config, logLevel: 'warn' }),
    clock: systemClock,
  });

  const template = WHATSAPP_TEMPLATES[name];
  const given = values.params === undefined ? [] : values.params.split(',').map((p) => p.trim());
  const params = template.params.map(
    (_key, index) => given[index] ?? template.example[index] ?? '',
  );
  const vars = Object.fromEntries(template.params.map((key, index) => [key, params[index] ?? '']));

  const result = await adapter.sendTemplate(
    { id: 'wa-send-test', channel: 'whatsapp', externalId: to },
    { name, text: fillTemplate(template.body, params), vars },
    600,
  );
  console.log(`enviada a ${maskExternalId(to)}: wamid ${result.externalMessageId ?? '(sin id)'}`);
  console.log(`texto: ${fillTemplate(template.body, params)}`);
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `wa-send-test fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
