import { parseArgs } from 'node:util';
import { ConfigError, loadConfig } from '../src/config.js';
import { WhatsAppAdapter } from '../src/modules/channels/whatsapp/adapter.js';
import {
  templateCreatePayload,
  WHATSAPP_TEMPLATES,
  type TemplateDefinition,
} from '../src/modules/channels/whatsapp/templates.js';
import { loadLocalEnvFile } from '../src/shared/env-file.js';
import { createLogger } from '../src/shared/logger.js';
import { systemClock } from '../src/shared/time.js';

/**
 * Plantillas de WhatsApp en la WABA (docs/plantillas.md).
 *
 *   npm run wa:templates -- create   # crea por API las que falten (idempotente: salta las que ya existen)
 *   npm run wa:templates -- status   # lista nombre, estado (APPROVED / PENDING / REJECTED / PAUSED) e idioma
 *   npm run wa:templates -- check    # exit 1 si falta alguna, no esta APPROVED o su cuerpo difiere de texts/es-AR.ts
 */

interface RemoteTemplate {
  name: string;
  status: string;
  language: string;
  category: string;
  components?: unknown[];
}

function bodyOf(remote: RemoteTemplate): string | null {
  for (const component of remote.components ?? []) {
    const c = component as { type?: string; text?: string };
    if (c.type?.toUpperCase() === 'BODY' && typeof c.text === 'string') return c.text;
  }
  return null;
}

function buttonsOf(remote: RemoteTemplate): string[] {
  for (const component of remote.components ?? []) {
    const c = component as { type?: string; buttons?: Array<{ text?: string }> };
    if (c.type?.toUpperCase() === 'BUTTONS') return (c.buttons ?? []).map((b) => b.text ?? '');
  }
  return [];
}

function compare(local: TemplateDefinition, remote: RemoteTemplate): string[] {
  const problems: string[] = [];
  if (remote.status !== 'APPROVED') problems.push(`estado ${remote.status}`);
  if (remote.language !== 'es_AR') problems.push(`idioma ${remote.language}`);
  if (remote.category.toUpperCase() !== 'UTILITY') problems.push(`categoria ${remote.category}`);
  const body = bodyOf(remote);
  if (body !== local.body) problems.push('el cuerpo aprobado no coincide con texts/es-AR.ts');
  const expectedButtons = (local.buttons ?? []).map((b) => b.title);
  const remoteButtons = buttonsOf(remote);
  if (JSON.stringify(expectedButtons) !== JSON.stringify(remoteButtons)) {
    problems.push(`botones ${JSON.stringify(remoteButtons)} != ${JSON.stringify(expectedButtons)}`);
  }
  return problems;
}

async function main(): Promise<void> {
  loadLocalEnvFile();
  const { positionals } = parseArgs({ allowPositionals: true });
  const command = positionals[0];
  if (command !== 'create' && command !== 'status' && command !== 'check') {
    console.error('uso: npm run wa:templates -- create|status|check');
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
  const wabaId = wa.wabaId;

  const remote = (await adapter.listTemplates(wabaId)).filter((t) => t.language === 'es_AR');
  const byName = new Map(remote.map((t) => [t.name, t]));

  if (command === 'create') {
    for (const template of Object.values(WHATSAPP_TEMPLATES)) {
      if (byName.has(template.name)) {
        console.log(`= ${template.name}: ya existe (${byName.get(template.name)?.status})`);
        continue;
      }
      const result = await adapter.createTemplate(wabaId, templateCreatePayload(template));
      console.log(`+ ${template.name}: creada -> ${JSON.stringify(result)}`);
    }
    console.log('Listo. La aprobacion suele tardar minutos; ver con `status`.');
    return;
  }

  let failures = 0;
  for (const template of Object.values(WHATSAPP_TEMPLATES)) {
    const found = byName.get(template.name);
    if (found === undefined) {
      console.log(`? ${template.name}: NO EXISTE en la WABA (correr create)`);
      failures += 1;
      continue;
    }
    const problems = command === 'check' ? compare(template, found) : [];
    const mark = problems.length === 0 ? 'ok' : 'X ';
    console.log(
      `${mark} ${template.name}: ${found.status}${problems.length > 0 ? ` -> ${problems.join('; ')}` : ''}`,
    );
    if (problems.length > 0) failures += 1;
  }
  if (command === 'check' && failures > 0) {
    console.error(`${failures} plantilla(s) con problemas`);
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof ConfigError ? error.message : `wa-templates fallo: ${error instanceof Error ? error.message : String(error)}`}\n`,
  );
  process.exit(1);
});
