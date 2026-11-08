#!/usr/bin/env node
/**
 * Plantillas de WhatsApp de PastiYa, sin dependencias (Node 22 solo).
 *
 * Lee las 11 plantillas desde el codigo y arma los payloads JSON con los que se crean en
 * la Graph API de Meta (Business Management API, `POST /{WABA_ID}/message_templates`).
 * Por defecto NO toca la red: solo imprime. Guia: docs/whatsapp-listo-para-usar.md.
 *
 *   node scripts/whatsapp-plantillas.mjs                     # dry-run: resumen + payloads
 *   node scripts/whatsapp-plantillas.mjs --json              # solo el JSON (para guardar o pipear)
 *   node scripts/whatsapp-plantillas.mjs --solo pastillero_pilas
 *   node scripts/whatsapp-plantillas.mjs --estado            # GET: como esta cada una en la WABA
 *   node scripts/whatsapp-plantillas.mjs --enviar            # POST: crea las que faltan (pide confirmacion)
 *   node scripts/whatsapp-plantillas.mjs --enviar --si       # sin pregunta (para una terminal sin teclado)
 *   node scripts/whatsapp-plantillas.mjs --enviar --permitir-cambio-categoria
 *
 * De donde salen los textos (en este orden; la primera linea, por stderr, dice cual se uso):
 *   1. `dist/modules/channels/whatsapp/templates.js`, si corriste `npm run build` y `dist/` no
 *      quedo mas viejo que `src/` (se comparan fechas de modificacion): se importa el modulo
 *      compilado y se usa su `templateCreatePayload`, asi el payload es identico al del servidor.
 *   2. Si no hay `dist/` o quedo viejo, se leen los cuerpos de `src/texts/es-AR.ts` (bloque `templates`) y los
 *      titulos de los botones (`bot.consentAccept` / `bot.consentReject`) directo del archivo.
 *      El orden de variables, los ejemplos y que plantilla lleva botones se replican abajo en
 *      `METADATOS`, espejo de `src/modules/channels/whatsapp/templates.ts`.
 *
 * Variables de entorno (solo con --estado y --enviar; aca van los NOMBRES, nunca valores):
 *   META_WABA_ID          id de la cuenta de WhatsApp Business (WABA)
 *   META_ACCESS_TOKEN     token permanente del usuario del sistema
 *   META_GRAPH_VERSION    version de la Graph API, forma vNN.N (ej: v23.0)
 * Si existe un `.env` en la raiz del backend se carga; lo que ya esta en el entorno gana.
 * El token no se imprime nunca, ni siquiera en los errores.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const IDIOMA = 'es_AR';
const CATEGORIA = 'UTILITY';
/** Limites de Meta para plantillas (documentacion de la Cloud API). */
const MAX_CUERPO = 1024;
const MAX_TITULO_BOTON = 25;
const MAX_NOMBRE = 512;
const GRAPH_BASE_URL = process.env['WHATSAPP_PLANTILLAS_BASE_URL'] ?? 'https://graph.facebook.com';
const TIMEOUT_MS = 15_000;

/**
 * Espejo de WHATSAPP_TEMPLATES (src/modules/channels/whatsapp/templates.ts): orden de las
 * variables, ejemplo para la aprobacion y si lleva botones. Los cuerpos NO estan aca: se
 * leen del codigo. Si alguien agrega una plantilla en el codigo y no aca, el script falla.
 */
const PASTILLA_HORA = { params: ['pill', 'time'], example: ['la rosa', '08:00'] };
const METADATOS = {
  pastillero_sonando: PASTILLA_HORA,
  pastillero_confirmada: PASTILLA_HORA,
  pastillero_no_confirmada: PASTILLA_HORA,
  pastillero_confirmada_tarde: PASTILLA_HORA,
  pastillero_cambio_local: { params: ['summary'], example: ['08:00 rosa, 20:00 blanca'] },
  pastillero_sin_noticias: PASTILLA_HORA,
  pastillero_sin_conexion: { params: ['hours'], example: ['3'] },
  pastillero_volvio: { params: [], example: [] },
  pastillero_pilas: { params: [], example: [] },
  pastillero_baja_titular: { params: [], example: [] },
  pastillero_consentimiento: {
    params: [],
    example: [],
    botones: ['consentAccept', 'consentReject'],
  },
};

// --- lectura del codigo ---------------------------------------------------------------------

/** Deshace los escapes de un literal de cadena de TypeScript con comillas simples. */
function desescapar(literal) {
  return literal.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g, (_m, e) => {
    if (e.startsWith('u{')) return String.fromCodePoint(parseInt(e.slice(2, -1), 16));
    if (e.startsWith('u') || e.startsWith('x'))
      return String.fromCharCode(parseInt(e.slice(1), 16));
    return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }[e] ?? e;
  });
}

/**
 * Devuelve el texto entre la llave que abre despues de `clave:` y la que la cierra, saltando
 * cadenas y comentarios (los cuerpos tienen `{{1}}` adentro de las comillas).
 */
function bloque(fuente, clave) {
  const inicio = fuente.search(new RegExp(`^\\s*${clave}:\\s*\\{`, 'm'));
  if (inicio < 0) throw new Error(`no encontre el bloque "${clave}" en el archivo de textos`);
  let i = fuente.indexOf('{', inicio);
  const desde = i + 1;
  let nivel = 0;
  let cadena = null;
  for (; i < fuente.length; i += 1) {
    const c = fuente[i];
    if (cadena !== null) {
      if (c === '\\') i += 1;
      else if (c === cadena) cadena = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') cadena = c;
    else if (c === '/' && fuente[i + 1] === '/') i = fuente.indexOf('\n', i);
    else if (c === '/' && fuente[i + 1] === '*') i = fuente.indexOf('*/', i) + 1;
    else if (c === '{') nivel += 1;
    else if (c === '}') {
      nivel -= 1;
      if (nivel === 0) return fuente.slice(desde, i);
    }
  }
  throw new Error(`el bloque "${clave}" no cierra`);
}

/** Pares `clave: 'cadena'` de un bloque (la cadena puede estar en la linea siguiente). */
function entradas(texto) {
  const out = new Map();
  for (const m of texto.matchAll(/([A-Za-z_][A-Za-z0-9_]*):\s*'((?:[^'\\]|\\.)*)'/g)) {
    out.set(m[1], desescapar(m[2]));
  }
  return out;
}

/** Plantillas leidas de src/texts/es-AR.ts + METADATOS, con la forma de TemplateDefinition. */
function leerDesdeFuente() {
  const ruta = join(RAIZ, 'src', 'texts', 'es-AR.ts');
  const fuente = readFileSync(ruta, 'utf8');
  const cuerpos = entradas(bloque(fuente, 'templates'));
  const bot = entradas(bloque(fuente, 'bot'));

  const enCodigo = [...cuerpos.keys()].sort();
  const enScript = Object.keys(METADATOS).sort();
  if (JSON.stringify(enCodigo) !== JSON.stringify(enScript)) {
    throw new Error(
      `las plantillas de ${ruta} (${enCodigo.join(', ')}) no coinciden con METADATOS del script (${enScript.join(', ')}): actualizar el script`,
    );
  }
  const plantillas = {};
  for (const [name, body] of cuerpos) {
    const meta = METADATOS[name];
    const botones = meta.botones?.map((clave) => {
      const title = bot.get(clave);
      if (title === undefined) throw new Error(`no encontre bot.${clave} en ${ruta}`);
      return { id: clave, title };
    });
    plantillas[name] = {
      name,
      body,
      params: meta.params,
      example: meta.example,
      ...(botones !== undefined ? { buttons: botones } : {}),
    };
  }
  return { plantillas, origen: 'src/texts/es-AR.ts (texto) + METADATOS del script' };
}

/** Archivos de `dist/` de los que salen los payloads, con el fuente del que se compilan. */
const DIST_Y_FUENTE = [
  ['dist/texts/es-AR.js', 'src/texts/es-AR.ts'],
  ['dist/modules/channels/whatsapp/templates.js', 'src/modules/channels/whatsapp/templates.ts'],
];

function fechaDe(rutaRelativa) {
  return statSync(join(RAIZ, rutaRelativa), { throwIfNoEntry: false })?.mtimeMs;
}

/**
 * Si hay build, el modulo compilado manda: mismo payload que el servidor. Pero `dist/` esta en
 * .gitignore y sobrevive a cualquier `git pull`: si quedo mas viejo que el fuente, se avisa por
 * stderr y se usa `src/`. tsconfig no es incremental, asi que cada build reescribe todo `dist/`
 * y las fechas de modificacion son confiables.
 */
async function leerDesdeDist() {
  const ruta = join(RAIZ, 'dist', 'modules', 'channels', 'whatsapp', 'templates.js');
  if (!existsSync(ruta)) return null;
  const viejos = DIST_Y_FUENTE.filter(([compilado, fuente]) => {
    const fechaCompilado = fechaDe(compilado);
    return fechaCompilado === undefined || fechaCompilado < (fechaDe(fuente) ?? 0);
  }).map(([compilado]) => compilado);
  if (viejos.length > 0) {
    console.error(
      `dist/ mas viejo que src/ (${viejos.join(', ')}): uso el fuente; corre npm run build o borra dist/`,
    );
    return null;
  }
  const mod = await import(pathToFileURL(ruta).href);
  return {
    plantillas: mod.WHATSAPP_TEMPLATES,
    payloadDe: mod.templateCreatePayload,
    origen: 'dist/modules/channels/whatsapp/templates.js (compilado)',
  };
}

// --- payloads y validacion ------------------------------------------------------------------

/** Misma forma que templateCreatePayload (templates.ts), mas el flag opcional de categoria. */
function payloadPropio(t) {
  const components = [
    {
      type: 'BODY',
      text: t.body,
      ...(t.params.length > 0 ? { example: { body_text: [t.example] } } : {}),
    },
  ];
  if (t.buttons !== undefined) {
    components.push({
      type: 'BUTTONS',
      buttons: t.buttons.map((b) => ({ type: 'QUICK_REPLY', text: b.title })),
    });
  }
  return { name: t.name, language: IDIOMA, category: CATEGORIA, components };
}

/** Problemas que harian que Meta rechace la creacion; vacio si esta todo bien. */
function validar(t) {
  const problemas = [];
  if (!/^[a-z0-9_]+$/.test(t.name) || t.name.length > MAX_NOMBRE) {
    problemas.push('nombre: solo minusculas, numeros y guion bajo');
  }
  if (t.body.length > MAX_CUERPO)
    problemas.push(`cuerpo de ${t.body.length} caracteres (tope ${MAX_CUERPO})`);
  const variables = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
  const esperadas = t.params.map((_p, i) => i + 1);
  if (JSON.stringify([...new Set(variables)].sort((a, b) => a - b)) !== JSON.stringify(esperadas)) {
    problemas.push(
      `variables ${JSON.stringify(variables)} no coinciden con params ${JSON.stringify(t.params)}`,
    );
  }
  if (t.example.length !== t.params.length)
    problemas.push('cantidad de ejemplos distinta de la de variables');
  if (/\{\{\d+\}\}\s*\{\{\d+\}\}/.test(t.body))
    problemas.push('dos variables pegadas (Meta lo rechaza)');
  for (const b of t.buttons ?? []) {
    if (b.title.length > MAX_TITULO_BOTON)
      problemas.push(`boton "${b.title}" de mas de ${MAX_TITULO_BOTON} caracteres`);
  }
  if ((t.buttons ?? []).length > 10) problemas.push('mas de 10 botones');
  return problemas;
}

function rellenar(body, params) {
  return body.replace(/\{\{(\d+)\}\}/g, (_m, i) => params[Number(i) - 1] ?? '');
}

// --- Graph API (solo --estado y --enviar) ---------------------------------------------------

function cargarEnvLocal() {
  const ruta = join(RAIZ, '.env');
  if (!existsSync(ruta)) return;
  const antes = Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== '');
  process.loadEnvFile(ruta);
  for (const [k, v] of antes) process.env[k] = v; // el entorno real gana sobre el archivo
}

function credenciales() {
  cargarEnvLocal();
  const faltan = ['META_WABA_ID', 'META_ACCESS_TOKEN', 'META_GRAPH_VERSION'].filter(
    (k) => (process.env[k] ?? '').trim() === '',
  );
  if (faltan.length > 0) {
    throw new Error(
      `faltan variables de entorno: ${faltan.join(', ')} (ver .env.example, seccion 2)`,
    );
  }
  const version = process.env['META_GRAPH_VERSION'].trim();
  if (!/^v\d+\.\d+$/.test(version)) {
    throw new Error('META_GRAPH_VERSION tiene que tener la forma vNN.N (ej: v23.0)');
  }
  return {
    wabaId: process.env['META_WABA_ID'].trim(),
    token: process.env['META_ACCESS_TOKEN'].trim(),
    version,
  };
}

function sinToken(texto, token) {
  return token === '' ? texto : texto.split(token).join('***');
}

async function graph(cred, method, path, body) {
  let res;
  try {
    res = await fetch(`${GRAPH_BASE_URL}/${cred.version}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${cred.token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(
      `Meta no responde: ${sinToken(error instanceof Error ? error.message : String(error), cred.token)}`,
    );
  }
  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error(`Meta devolvio algo que no es JSON (HTTP ${res.status})`);
  }
  if (!res.ok || json.error !== undefined) {
    const e = json.error ?? {};
    const partes = [
      `HTTP ${res.status}`,
      e.code !== undefined
        ? `codigo ${e.code}${e.error_subcode !== undefined ? `/${e.error_subcode}` : ''}`
        : null,
      e.message,
      e.error_user_msg,
      e.error_data?.details,
      e.fbtrace_id !== undefined ? `fbtrace ${e.fbtrace_id}` : null,
    ].filter((p) => p !== null && p !== undefined && p !== '');
    throw new Error(sinToken(partes.join(': '), cred.token));
  }
  return json;
}

async function listarRemotas(cred) {
  const campos = 'name,status,language,category,rejected_reason,quality_score';
  const out = [];
  let path = `/${cred.wabaId}/message_templates?fields=${campos}&limit=100`;
  for (let pagina = 0; pagina < 20 && path !== null; pagina += 1) {
    const json = await graph(cred, 'GET', path);
    out.push(...(json.data ?? []));
    // Meta manda `paging.next` solo cuando queda otra pagina; `cursors.after` viene siempre.
    const siguiente = json.paging?.cursors?.after;
    path =
      json.paging?.next !== undefined && siguiente !== undefined && (json.data ?? []).length > 0
        ? `/${cred.wabaId}/message_templates?fields=${campos}&limit=100&after=${encodeURIComponent(siguiente)}`
        : null;
  }
  return out.filter((t) => t.language === IDIOMA);
}

async function confirmar(pregunta) {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const r = (await rl.question(`${pregunta} (si/no) `)).trim().toLowerCase();
    return r === 'si' || r === 'sí' || r === 's';
  } finally {
    rl.close();
  }
}

// --- main -----------------------------------------------------------------------------------

const USO = `uso: node scripts/whatsapp-plantillas.mjs [--json] [--solo <nombre>] [--estado] [--enviar [--si] [--permitir-cambio-categoria]]
  (sin opciones)               dry-run: resumen legible + payloads JSON, sin tocar la red
  --json                       solo el JSON de los payloads (array)
  --solo <nombre>              una plantilla en vez de las 11
  --estado                     GET a la WABA: estado de cada plantilla (APPROVED / PENDING / REJECTED / PAUSED)
  --enviar                     POST a la WABA: crea las que faltan; pide confirmacion salvo --si
  --permitir-cambio-categoria  agrega allow_category_change: true (Meta la aprueba como MARKETING si no le cierra UTILITY, en vez de rechazarla)
  --ayuda                      esto`;

async function main() {
  const { values } = parseArgs({
    options: {
      json: { type: 'boolean', default: false },
      solo: { type: 'string' },
      estado: { type: 'boolean', default: false },
      enviar: { type: 'boolean', default: false },
      si: { type: 'boolean', default: false },
      'permitir-cambio-categoria': { type: 'boolean', default: false },
      ayuda: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.ayuda) {
    console.log(USO);
    return 0;
  }

  const fuente = (await leerDesdeDist()) ?? leerDesdeFuente();
  // Por stderr para que se vea siempre (tambien con --json, --estado y --enviar) sin ensuciar stdout.
  console.error(`Origen de los textos: ${fuente.origen}`);
  let lista = Object.values(fuente.plantillas);
  if (values.solo !== undefined) {
    lista = lista.filter((t) => t.name === values.solo);
    if (lista.length === 0) {
      console.error(
        `no existe la plantilla "${values.solo}". Hay: ${Object.keys(fuente.plantillas).join(', ')}`,
      );
      return 1;
    }
  }

  const problemas = lista.flatMap((t) => validar(t).map((p) => `${t.name}: ${p}`));
  if (problemas.length > 0) {
    console.error('Las plantillas del codigo tienen problemas que Meta rechazaria:');
    for (const p of problemas) console.error(`  - ${p}`);
    return 1;
  }

  const permitirCambio = values['permitir-cambio-categoria'];
  const payloads = lista.map((t) => {
    const base = fuente.payloadDe !== undefined ? fuente.payloadDe(t) : payloadPropio(t);
    return permitirCambio ? { ...base, allow_category_change: true } : base;
  });

  if (values.json) {
    console.log(JSON.stringify(payloads, null, 2));
    return 0;
  }

  if (values.estado) {
    const cred = credenciales();
    const remotas = new Map((await listarRemotas(cred)).map((t) => [t.name, t]));
    let fallas = 0;
    for (const t of lista) {
      const r = remotas.get(t.name);
      if (r === undefined) {
        console.log(`?  ${t.name}: NO EXISTE en la WABA (correr --enviar)`);
        fallas += 1;
        continue;
      }
      const detalle = [
        r.status,
        r.category !== CATEGORIA ? `categoria ${r.category}` : null,
        r.rejected_reason !== undefined && r.rejected_reason !== 'NONE'
          ? `motivo ${r.rejected_reason}`
          : null,
        r.quality_score?.score !== undefined ? `calidad ${r.quality_score.score}` : null,
      ].filter((d) => d !== null);
      const ok = r.status === 'APPROVED' && r.category === CATEGORIA;
      if (!ok) fallas += 1;
      console.log(`${ok ? 'ok' : 'X '} ${t.name}: ${detalle.join(' · ')}`);
    }
    return fallas > 0 ? 1 : 0;
  }

  if (values.enviar) {
    const cred = credenciales();
    const remotas = new Map((await listarRemotas(cred)).map((t) => [t.name, t]));
    const faltantes = lista.filter((t) => !remotas.has(t.name));
    for (const t of lista) {
      if (remotas.has(t.name))
        console.log(`=  ${t.name}: ya existe (${remotas.get(t.name).status})`);
    }
    if (faltantes.length === 0) {
      console.log('Nada que crear: las plantillas ya estan en la WABA. Ver con --estado.');
      return 0;
    }
    console.error(
      `Se van a crear ${faltantes.length} plantilla(s) en la WABA ${cred.wabaId} (${IDIOMA}, ${CATEGORIA}${permitirCambio ? ', con allow_category_change' : ''}): ${faltantes.map((t) => t.name).join(', ')}`,
    );
    if (!values.si) {
      const ok = await confirmar('¿Seguimos?');
      if (!ok) {
        console.error('Cancelado. Sin terminal interactiva, usa --si para confirmar.');
        return 1;
      }
    }
    let errores = 0;
    for (const t of faltantes) {
      const payload = payloads[lista.indexOf(t)];
      try {
        const r = await graph(cred, 'POST', `/${cred.wabaId}/message_templates`, payload);
        console.log(
          `+  ${t.name}: creada (id ${r.id ?? '?'}, estado ${r.status ?? '?'}, categoria ${r.category ?? '?'})`,
        );
      } catch (error) {
        errores += 1;
        console.error(`X  ${t.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    console.log(
      'La aprobacion suele tardar minutos, a veces horas. Ver con --estado o npm run wa:templates -- status.',
    );
    return errores > 0 ? 2 : 0;
  }

  // Dry-run (default): resumen legible y despues los payloads.
  console.log(
    `Idioma ${IDIOMA} · categoria ${CATEGORIA} · ${lista.length} plantilla(s)${permitirCambio ? ' · con allow_category_change' : ''}`,
  );
  console.log('Modo: dry-run. No se manda nada. Para crearlas: --enviar.');
  console.log('');
  for (const t of lista) {
    console.log(`## ${t.name}`);
    console.log(`   cuerpo:  ${JSON.stringify(t.body)}`);
    if (t.params.length > 0) {
      console.log(`   vars:    ${t.params.map((p, i) => `{{${i + 1}}}=${p}`).join(', ')}`);
      console.log(`   ejemplo: ${JSON.stringify(rellenar(t.body, t.example))}`);
    }
    if (t.buttons !== undefined) {
      console.log(`   botones: ${t.buttons.map((b) => `"${b.title}"`).join(', ')}`);
    }
  }
  console.log('');
  console.log('Payloads para POST /{META_GRAPH_VERSION}/{META_WABA_ID}/message_templates:');
  console.log(JSON.stringify(payloads, null, 2));
  return 0;
}

main().then(
  (codigo) => process.exit(codigo),
  (error) => {
    console.error(
      `whatsapp-plantillas fallo: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(2);
  },
);
