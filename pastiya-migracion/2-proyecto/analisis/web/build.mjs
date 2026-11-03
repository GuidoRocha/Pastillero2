// Arma la web del cuaderno de Pastiya a partir de los documentos de esta carpeta.
// Uso (desde la carpeta analisis):
//   node web/build.mjs                    escribe index.html (página completa)
//   node web/build.mjs --artifact <ruta>  además escribe la variante para publicar en Claude
//                                         (sin <html>/<head>/<body>, los pone el visor)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GENERATED = new Date().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });

// El primero es el que se abre por defecto.
const DOCS = [
  { token: 'plan', file: '08-plan-de-rearmado.md', short: 'Plan de rearmado', group: 'Para hoy', steps: true },
  { token: 'nocturno', file: 'auditoria/2026-10-27-monitor-resumen.md', short: 'Monitoreo de la noche', group: 'Para hoy' },
  { token: 'contexto', file: '09-contexto.md', short: 'Contexto completo del proyecto', group: 'Para retomar' },
  { token: 'migrar', file: '10-migrar.md', short: 'Migrar a otra computadora', group: 'Para retomar' },
  { token: 'resumen', file: '00-resumen.md', short: 'Resumen del análisis', group: 'Análisis inicial' },
  { token: 'contrato', file: '01-contrato-dispositivo-servidor.md', short: 'Contrato con el servidor', group: 'Análisis inicial' },
  { token: 'simulador', file: '02-simulador-como-spec.md', short: 'El simulador como especificación', group: 'Análisis inicial' },
  { token: 'firmware', file: '03-firmware-existente.md', short: 'El firmware que vino en el zip', group: 'Análisis inicial' },
  { token: 'hardware', file: '04-hardware-real-vs-spec.md', short: 'Hardware armado vs. spec', group: 'Análisis inicial' },
  { token: 'aws', file: '05-despliegue-aws.md', short: 'Despliegue en AWS', group: 'Análisis inicial' },
  { token: 'bot', file: '06-bot-telegram.md', short: 'Bot de Telegram', group: 'Análisis inicial' },
  { token: 'critico', file: '07-critico-cruce.md', short: 'Contradicciones y huecos', group: 'Análisis inicial' },
  { token: 'manual', file: 'manual-armado.txt', short: 'Manual de armado (original)', group: 'Referencia', raw: true, aliases: ['manual.txt'],
    note: 'Texto extraído del PDF original con <code>pdftotext</code>. Al extraerlo se perdieron los símbolos Ω y algunos guiones, que repuse a mano; el resto está sin retocar. Los números de línea son los que citan los informes como <code>manual:N</code>. Las tablas quedan alineadas con espacios: en el celu se desliza de costado.' },
  { token: 'registro', file: 'auditoria/2026-10-27-auditoria.log', short: 'Registro crudo de la auditoría', group: 'Referencia', raw: true,
    note: 'Salida de la consola durante la auditoría de las 03:33, tal cual. Cada línea <code>AUD|…</code> es una medición; el plan de rearmado explica qué significan.' },
];

// Pinout nuevo, de la antena al USB. Estados: change (se suelda), check (se revisa),
// keep (queda igual), empty (queda vacío), idle (no se usa), danger (no tocar).
const ROW_3V3 = [
  ['RST', 'idle', 'sin jumper'],
  ['A0', 'change', 'divisor de pilas (puede esperar)', 4],
  ['D0', 'change', 'LED (era D4)', 1],
  ['D5', 'keep', 'buzzer'],
  ['D6', 'change', 'botón', 3],
  ['D7', 'change', 'botón', 3],
  ['D8', 'keep', 'LED (¿verde?)'],
  ['3V3', 'danger', 'no tocar (salvo el paso 5, opcional)'],
];
const ROW_5V = [
  ['TX', 'idle', 'no se usa'],
  ['RX', 'idle', 'no se usa'],
  ['D1', 'check', 'LCD SCL', 2],
  ['D2', 'check', 'LCD SDA', 2],
  ['D3', 'keep', 'botón que ya anda'],
  ['D4', 'empty', 'vacío (sale el LED)', 1],
  ['GND', 'keep', 'masa'],
  ['5V', 'danger', 'no tocar'],
];
const LEGEND = [
  ['change', 'se suelda'], ['check', 'se revisa'], ['keep', 'queda igual'],
  ['empty', 'queda vacío'], ['idle', 'no se usa'], ['danger', 'no tocar'],
];

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = s => String(s).replace(/<[^>]+>/g, '');
const unesc = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const slug = s => unesc(stripTags(s)).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 64).replace(/-+$/, '');

function tokenForPath(text) {
  const t = unesc(text).trim().replace(/\\/g, '/');
  for (const d of DOCS) {
    for (const b of [basename(d.file), ...(d.aliases || [])]) {
      if (t === b || t.endsWith('/' + b)) return d.token;
    }
  }
  return null;
}

// Citas al manual por número de línea: manual:34, manual.txt:17-36 y, en el informe del crítico, M:159.
function linkManualRefs(html, allowM) {
  const re = allowM ? /(?<![\w/])(manual\.txt|manual|M):(\d+)/g : /(?<![\w/])(manual\.txt|manual):(\d+)/g;
  return html.replace(re, (all, _k, n) => `<a class="ref" href="#manual-L${n}">${all}</a>`);
}

// Clave estable de una casilla: sale de su texto, así un cambio en el plan no corre las marcas guardadas.
function taskKey(token, html, used) {
  const plain = unesc(stripTags(html.split(/<[uo]l[\s>]/)[0])).replace(/\s+/g, ' ').trim().slice(0, 120);
  let h = 0;
  for (const c of plain) h = (h * 31 + c.codePointAt(0)) >>> 0;
  let key = `${token}-${h.toString(36)}`;
  for (let n = 2; used.has(key); n++) key = `${token}-${h.toString(36)}-${n}`;
  used.add(key);
  return { key, plain };
}

function readText(file) {
  const bytes = readFileSync(join(ROOT, file));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function boardFigure() {
  const pin = (side, [name, state, label, step], i) => {
    const row = i + 2;
    const col = side === 'l' ? 2 : 4;
    const lblCol = side === 'l' ? 1 : 5;
    const stepTag = step !== undefined ? `<small>paso ${step}</small>` : '';
    return `<span class="bd-pin is-${state}" style="grid-row:${row};grid-column:${col}">${name}</span>` +
      `<span class="bd-lbl bd-${side}" style="grid-row:${row};grid-column:${lblCol}">${esc(label)}${stepTag}</span>`;
  };
  return `<figure class="board">
<figcaption>Lo que lleva cada agujero de la D1 Mini después del rearmado. Está dibujada vista de arriba, con la antena arriba y el USB abajo: es el lado donde dice D0…D8 al lado de los agujeros y donde está el botón RESET, pegado a 3V3. Del otro lado los agujeros pueden tener números en vez de nombres (16 = D0, 5 = D1, 4 = D2, 0 = D3, 2 = D4, 14 = D5, 12 = D6, 13 = D7, 15 = D8). Ojo: ahí el «4» es D2, no D4. Guiate siempre por el lado de arriba.</figcaption>
<div class="bd" role="group" aria-label="Pinout nuevo de la D1 Mini">
<span class="bd-pcb" aria-hidden="true"></span>
<span class="bd-ant" aria-hidden="true">antena</span>
<span class="bd-chip" aria-hidden="true">ESP</span>
<span class="bd-reset" aria-hidden="true">RESET</span>
<span class="bd-usb" aria-hidden="true">USB</span>
${ROW_3V3.map((p, i) => pin('l', p, i)).join('\n')}
${ROW_5V.map((p, i) => pin('r', p, i)).join('\n')}
</div>
<ul class="legend">${LEGEND.map(([s, t]) => `<li><span class="bd-pin is-${s}" aria-hidden="true"></span>${t}</li>`).join('')}</ul>
</figure>\n`;
}

function renderMarkdown(doc) {
  const src = readText(doc.file);
  const toc = [];
  const used = new Set();
  const keys = new Set();
  let h1Seen = 0;
  const md = new Marked({ gfm: true });
  md.use({
    renderer: {
      heading(text, level, raw) {
        if (level === 1) {
          h1Seen++;
          if (h1Seen === 1) return `<h1 id="${doc.token}-titulo">${text}</h1>\n`;
          level = 2;
        }
        const base = `${doc.token}-${slug(raw) || 'seccion'}`;
        let id = base;
        for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        const step = doc.steps && level === 3 && /^Paso (\d+)\.\s*/.exec(text);
        if (level === 2 || step) toc.push({ id, text: unesc(stripTags(text)), step: !!step });
        if (!step) return `<h${level} id="${id}">${text}</h${level}>\n`;
        const rest = text.slice(step[0].length);
        return `<h3 id="${id}" class="step"><span class="pad"><span class="pad-k">Paso</span> <span class="pad-n">${step[1]}</span></span><span class="step-t">${rest}</span></h3>\n`;
      },
      table(header, body) {
        const labels = [...header.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)].map(m => unesc(stripTags(m[1])).trim());
        const rows = body.replace(/<tr>([\s\S]*?)<\/tr>/g, (_, row) => {
          let i = 0;
          return '<tr>' + row.replace(/<td([^>]*)>/g, (_m, attrs) => `<td${attrs} data-label="${esc(labels[i++] ?? '')}">`) + '</tr>';
        });
        const cls = labels.length >= 3 ? 'tbl stack' : 'tbl';
        return `<div class="${cls}"><table>\n<thead>\n${header}</thead>\n${rows ? `<tbody>\n${rows}</tbody>\n` : ''}</table></div>\n`;
      },
      link(href, title, text) {
        const h = href || '';
        const target = tokenForPath(h.split('#')[0]);
        if (target) return `<a href="#${target}">${text}</a>`;
        if (/^https?:\/\//.test(h)) return `<a href="${esc(h)}" target="_blank" rel="noopener">${text}</a>`;
        return `<span class="path">${text}</span>`;
      },
      codespan(text) {
        const ref = /^(manual\.txt|manual|M):(\d+)/.exec(unesc(text));
        if (ref && (ref[1] !== 'M' || doc.token === 'critico')) return `<a class="doclink" href="#manual-L${ref[2]}"><code>${text}</code></a>`;
        const target = tokenForPath(text);
        return target ? `<a class="doclink" href="#${target}"><code>${text}</code></a>` : `<code>${text}</code>`;
      },
      text(text) {
        return linkManualRefs(text, doc.token === 'critico');
      },
      checkbox(checked) {
        return `<input type="checkbox" class="check"${checked ? ' checked' : ''}>`;
      },
      listitem(text, task) {
        if (!task) return `<li>${text}</li>\n`;
        // La casilla y el título en negrita van en un <label>: tocar el texto también tilda.
        const { key, plain } = taskKey(doc.token, text, keys);
        const body = text.replace(/(<input type="checkbox" class="check"[^>]*)>\s*(<strong>[\s\S]*?<\/strong>)?/, (_, input, strong) =>
          strong
            ? `<label class="task-l">${input} data-k="${key}">${strong}</label>`
            : `<label class="task-l">${input} data-k="${key}" aria-label="${esc(plain.slice(0, 80))}"></label> `);
        return `<li class="task">${body}</li>\n`;
      },
    },
  });

  let html = md.parse(src);
  const k = keys.size;

  if (doc.steps) {
    // Cada bloque entre separadores es una sección; la de seguridad va resaltada.
    html = html.split(/<hr>\n?/).map(part => {
      const safety = part.includes(`id="${doc.token}-0-seguridad`);
      return `<section${safety ? ' class="safety"' : ''}>\n${part}</section>\n`;
    }).join('');
    const anchor = html.indexOf(`id="${doc.token}-3-el-pinout-nuevo"`);
    const after = anchor < 0 ? -1 : html.indexOf('</table></div>\n', anchor);
    if (after < 0) throw new Error('no encontré la tabla del pinout nuevo para poner el dibujo');
    const cut = after + '</table></div>\n'.length;
    html = html.slice(0, cut) + boardFigure() + html.slice(cut);
  }
  return { html, toc, checks: k, src };
}

function renderRaw(doc) {
  const text = readText(doc.file).replace(/\r\n/g, '\n').replace(/\n$/, '');
  const lines = text.split('\n').map((l, i) => `<span class="ln" id="${doc.token}-L${i + 1}">${esc(l)}</span>`).join('\n');
  const html = `<h1 id="${doc.token}-titulo">${esc(doc.short)}</h1>\n<p class="note">${doc.note}</p>\n<pre class="raw">${lines}</pre>\n`;
  return { html, toc: [], checks: 0, src: null };
}

// Verifica que no se pierda nada al convertir: títulos, tablas y casillas.
function audit(doc, r) {
  if (!r.src) return `${doc.token}: crudo`;
  let inFence = false;
  let heads = 0, tables = 0, tasks = 0;
  for (const line of r.src.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence) continue;
    if (/^#{1,6}\s/.test(line)) heads++;
    if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)) tables++;
    if (/^\s*(?:[-*+]|\d+\.)\s+\[[ xX]\]\s/.test(line)) tasks++;
  }
  const hHtml = (r.html.match(/<h[1-6][\s>]/g) || []).length;
  const tHtml = (r.html.match(/<table>/g) || []).length;
  const problems = [];
  if (r.html.includes('<del>')) problems.push('hay texto tachado: un "~" suelto se tomó como tachado, escapalo como "\\~"');
  const badRef = (r.html.match(/href="#manual-L(\d+)"/g) || []).map(m => +m.match(/\d+/)[0]).filter(n => n > MANUAL_LINES);
  if (badRef.length) problems.push(`citas a líneas del manual que no existen: ${badRef.join(', ')}`);
  if (heads !== hHtml) problems.push(`títulos md=${heads} html=${hHtml}`);
  if (tables !== tHtml) problems.push(`tablas md=${tables} html=${tHtml}`);
  if (tasks !== r.checks) problems.push(`casillas md=${tasks} html=${r.checks}`);
  if (problems.length) throw new Error(`${doc.file}: ${problems.join(', ')}`);
  return `${doc.token}: ${heads} títulos, ${tables} tablas, ${tasks} casillas`;
}

const MANUAL_LINES = readText('manual-armado.txt').replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n').length;
const rendered = DOCS.map(d => {
  const r = d.raw ? renderRaw(d) : renderMarkdown(d);
  console.log(audit(d, r));
  return { ...d, ...r };
});

const groups = [...new Set(DOCS.map(d => d.group))];
const menu = groups.map(g => `<div class="menu-group"><p class="menu-k">${esc(g)}</p><ul>${
  rendered.filter(d => d.group === g).map(d => `<li><a href="#${d.token}" data-view="${d.token}">${esc(d.short)}</a></li>`).join('')
}</ul></div>`).join('\n');

const articles = rendered.map((d, i) => {
  const toc = d.toc.length
    ? `<details class="toc"${d.steps ? ' open' : ''}><summary>En esta página</summary><ol>${
      d.toc.map(t => `<li${t.step ? ' class="toc-step"' : ''}><a href="#${t.id}">${esc(t.text)}</a>${t.step ? `<span class="tally" data-for="${t.id}"></span>` : ''}</li>`).join('')
    }</ol></details>\n`
    : '';
  const body = d.html.replace('</h1>\n', `</h1>\n${toc}`);
  const reset = d.steps ? `<div class="reset"><button type="button" id="resetChecks">Desmarcar todas las casillas</button></div>\n` : '';
  return `<article class="doc" id="${d.token}" data-short="${esc(d.short)}"${i === 0 ? '' : ' hidden'}>\n${body}${reset}<p class="src">Archivo: <code>${esc(d.file)}</code></p>\n</article>`;
}).join('\n');

const CSS = `
/* Cuaderno de taller: una columna de lectura con barra fija para cambiar de documento; los pasos se marcan como pads de cobre que se "estañan" al completarse. */
:root{
  --paper:#F3F5F6; --surface:#FFFFFF; --ink:#15202A; --muted:#55626E; --rule:#D3DAE0;
  --link:#1B5AA3; --tint:#E4ECF6; --copper:#9C5414; --copper-soft:#F5E6D5; --warn:#B3261E; --warn-soft:#FBEBE9;
  --pcb:#1E4E8A; --silk:#F2F6FA; --pad:#C7CDD3; --pad-ink:#14202A; --pad-hot:#E39A48; --pad-x:#FF8A7A;
  --f-display:"Archivo","Arial Narrow",system-ui,sans-serif;
  --f-body:"Atkinson Hyperlegible","Segoe UI",system-ui,sans-serif;
  --f-mono:"IBM Plex Mono",ui-monospace,"Cascadia Mono",Consolas,monospace;
  --measure:48rem;
  color-scheme:light;
}
@media (prefers-color-scheme: dark){ :root:not([data-theme="light"]){
  --paper:#0E1419; --surface:#141C23; --ink:#E3E9EE; --muted:#9AA8B4; --rule:#26323C;
  --link:#86B6EE; --tint:#18283A; --copper:#E3A262; --copper-soft:#2E2216; --warn:#FF8E82; --warn-soft:#361816;
  --pcb:#1A416F; --silk:#EEF3F8; --pad:#BCC3CA; --pad-ink:#101820; --pad-hot:#E39A48; --pad-x:#FF8A7A;
  color-scheme:dark;
}}
:root[data-theme="dark"]{
  --paper:#0E1419; --surface:#141C23; --ink:#E3E9EE; --muted:#9AA8B4; --rule:#26323C;
  --link:#86B6EE; --tint:#18283A; --copper:#E3A262; --copper-soft:#2E2216; --warn:#FF8E82; --warn-soft:#361816;
  --pcb:#1A416F; --silk:#EEF3F8; --pad:#BCC3CA; --pad-ink:#101820; --pad-hot:#E39A48; --pad-x:#FF8A7A;
  color-scheme:dark;
}
*,*::before,*::after{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:400 1.0625rem/1.6 var(--f-body);overflow-wrap:break-word;-webkit-text-size-adjust:100%}
body::before{content:"";position:fixed;inset:0 0 auto;height:env(safe-area-inset-top,0px);z-index:10;background:var(--surface)}
.gutter{padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px))}
.wrap{max-width:calc(var(--measure) + 32px);margin:0 auto}

.bar{position:sticky;top:env(safe-area-inset-top,0px);z-index:5;background:var(--surface);border-bottom:1px solid var(--rule)}
.bar-in{display:flex;align-items:center;gap:12px;padding-block:8px}
.brand{font:800 1.15rem/1 var(--f-display);font-stretch:85%;letter-spacing:.01em;white-space:nowrap}
.brand small{font:500 .64rem/1 var(--f-mono);letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin-left:4px;vertical-align:.12em}
.where{min-width:0;flex:1;display:flex;flex-direction:column;gap:2px}
#curTitle{font:600 .92rem/1.25 var(--f-display);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.menu-btn{flex:none;min-height:44px;padding:0 14px;border:1px solid var(--rule);border-radius:8px;background:var(--paper);color:var(--ink);font:700 .95rem/1 var(--f-display);cursor:pointer}
.menu-btn[aria-expanded="true"]{background:var(--ink);color:var(--surface);border-color:var(--ink)}
.menu{border-top:1px solid var(--rule);background:var(--surface);max-height:calc(100vh - 64px - env(safe-area-inset-top,0px));max-height:calc(100dvh - 64px - env(safe-area-inset-top,0px));overflow:auto}
@media (max-width:359px){.brand small{display:none}}
.menu-in{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:4px 24px;padding-block:8px 16px}
.menu-k{margin:12px 0 4px;font:600 .72rem/1.2 var(--f-mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.menu ul{list-style:none;margin:0;padding:0}
.menu a{display:block;padding:10px 0;border-bottom:1px solid var(--rule);color:var(--ink);text-decoration:none;font-weight:700}
.menu a[aria-current="page"]{color:var(--copper)}
.menu a[aria-current="page"]::after{content:" · abierto";font:500 .75rem var(--f-mono);color:var(--muted)}

main{padding-block:4px 56px}
.doc{min-width:0;scroll-margin-top:100vh}
h1,h2,h3,h4{font-family:var(--f-display);text-wrap:balance;scroll-margin-top:calc(76px + env(safe-area-inset-top,0px))}
h1{font-weight:800;font-stretch:87%;font-size:clamp(1.6rem,1.2rem + 2.2vw,2.25rem);line-height:1.12;margin:1.1em 0 .5em}
h2{font-weight:750;font-stretch:90%;font-size:1.42rem;line-height:1.2;margin:1.9em 0 .55em}
h3{font-weight:700;font-size:1.14rem;line-height:1.3;margin:1.7em 0 .45em}
h4{font-size:1rem;margin:1.4em 0 .4em}
p,ul,ol{margin:.6em 0}
ul,ol{padding-left:1.35em}
li{margin:.28em 0}
li>ul,li>ol{margin:.25em 0}
a{color:var(--link);text-underline-offset:2px}
strong{font-weight:700}
hr{border:0;border-top:1px solid var(--rule);margin:2.4em 0}
blockquote{margin:1em 0;padding:.2em 1em;border-left:3px solid var(--rule);color:var(--muted)}
code{font:.86em/1.4 var(--f-mono);background:var(--tint);padding:.08em .32em;border-radius:4px;overflow-wrap:anywhere}
pre{overflow-x:auto;background:var(--surface);border:1px solid var(--rule);border-radius:8px;padding:12px 14px;font:.84rem/1.5 var(--f-mono)}
pre code{background:none;padding:0;font-size:inherit;overflow-wrap:normal}
pre.raw{font-size:.76rem;line-height:1.45;counter-reset:ln}
.ln{scroll-margin-top:calc(90px + env(safe-area-inset-top,0px))}
.ln::before{counter-increment:ln;content:counter(ln);display:inline-block;width:3.5ch;margin-right:1.5ch;text-align:right;color:var(--muted);user-select:none;-webkit-user-select:none}
.ln.hit{background:var(--copper-soft);box-shadow:-14px 0 0 var(--copper-soft),14px 0 0 var(--copper-soft)}
a.ref{white-space:nowrap}
.note{color:var(--muted);font-size:.95rem}
.path{font-family:var(--f-mono);font-size:.9em}
a.doclink{text-decoration:none}
a.doclink code{color:var(--link);box-shadow:inset 0 -1px 0 var(--link)}
a:focus-visible,button:focus-visible,summary:focus-visible,input:focus-visible{outline:3px solid var(--copper);outline-offset:2px}

.toc{border:1px solid var(--rule);border-radius:10px;background:var(--surface);padding:0 14px;margin:1em 0 1.8em}
.toc summary{cursor:pointer;padding:12px 0;font:700 1rem/1.2 var(--f-display);min-height:44px}
.toc ol{list-style:none;margin:0 0 10px;padding:0}
.toc li{display:flex;align-items:baseline;gap:10px;margin:0;padding:8px 0;border-top:1px solid var(--rule)}
.toc li.toc-step{padding-left:14px}
.toc a{flex:1;min-width:0;text-decoration:none;font-weight:700}
.tally{flex:none;margin-left:auto;font:500 .78rem/1 var(--f-mono);color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}

section.safety{background:var(--warn-soft);border:1px solid var(--warn);border-radius:10px;padding:2px 16px 10px;margin:1.6em 0}
section.safety h2{color:var(--warn);margin-top:.9em}

h3.step{display:flex;align-items:center;gap:12px;margin-top:2.2em;padding-top:1em;border-top:1px solid var(--rule)}
.pad{flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;width:3.1rem;height:3.1rem;border-radius:50%;border:3px solid var(--copper);background:var(--copper-soft);color:var(--copper);font-family:var(--f-mono);line-height:1;transition:background .2s,color .2s}
.pad-k{font-size:.5rem;font-weight:600;letter-spacing:.1em;text-transform:uppercase}
.pad-n{font-size:1.15rem;font-weight:600;margin-top:2px}
.step-t{flex:1;min-width:0}
h3.step.done .pad{background:var(--copper);color:var(--surface)}
h3.step .tally{align-self:center}

li.task{list-style:none;margin-left:-1.35em}
ol>li.task{list-style:decimal;margin-left:0}
.task-l{cursor:pointer}
input.check{width:1.6rem;height:1.6rem;margin:0 .55rem 0 0;vertical-align:-.42em;accent-color:var(--copper);cursor:pointer}
li.task.is-done{color:var(--muted)}
.reset{margin:2em 0 0}
.reset button{min-height:44px;padding:0 16px;border:1px solid var(--rule);border-radius:8px;background:var(--surface);color:var(--ink);font:600 .92rem/1 var(--f-display);cursor:pointer}
.src{margin-top:2.4em;color:var(--muted);font-size:.85rem}

.tbl{overflow-x:auto;margin:1.1em 0;border:1px solid var(--rule);border-radius:8px;background:var(--surface)}
table{border-collapse:collapse;width:100%;font-size:.95rem;line-height:1.45}
th,td{padding:.55em .75em;text-align:left;vertical-align:top;border-bottom:1px solid var(--rule)}
tbody tr:last-child td{border-bottom:0}
th{font:700 .82rem/1.3 var(--f-display);letter-spacing:.02em;background:var(--tint)}
@media (max-width:640px){
  .tbl.stack{border:0;background:none;overflow:visible}
  .tbl.stack table,.tbl.stack tbody,.tbl.stack tr,.tbl.stack td{display:block;width:auto}
  .tbl.stack thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
  .tbl.stack tr{border:1px solid var(--rule);border-radius:8px;background:var(--surface);margin:0 0 10px;padding:6px 0}
  .tbl.stack td{border:0;padding:5px 14px}
  .tbl.stack td::before{content:attr(data-label);display:block;font:600 .7rem/1.3 var(--f-mono);letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:1px}
  .tbl.stack td:first-child{font:700 1.02rem/1.3 var(--f-display);padding-top:6px;padding-bottom:6px;border-bottom:1px solid var(--rule)}
  .tbl.stack td:first-child::before{display:none}
}

.board{margin:1.4em 0;padding:14px 12px 16px;border:1px solid var(--rule);border-radius:10px;background:var(--surface)}
.board figcaption{font-size:.9rem;line-height:1.45;color:var(--muted);margin-bottom:14px}
.bd{display:grid;grid-template-columns:minmax(0,1fr) 40px 52px 40px minmax(0,1fr);grid-template-rows:34px repeat(8,minmax(46px,auto)) 34px;column-gap:8px;row-gap:2px;margin:0 auto 18px;max-width:460px}
.bd-reset{grid-column:2;grid-row:10;align-self:center;justify-self:center;padding:3px 4px;border-radius:3px;background:var(--pad);color:var(--pad-ink);font:600 .48rem/1 var(--f-mono);letter-spacing:.04em}
.bd-pcb{grid-column:2/5;grid-row:1/11;background:var(--pcb);border-radius:12px 12px 6px 6px}
.bd-ant{grid-column:2/5;grid-row:1;align-self:center;justify-self:center;font:600 .6rem/1 var(--f-mono);letter-spacing:.14em;text-transform:uppercase;color:var(--silk);padding:4px 8px;border:1px dashed var(--silk);border-radius:3px}
.bd-chip{grid-column:3;grid-row:2/7;margin:6px 0;border-radius:4px;background:var(--pad);color:var(--pad-ink);display:grid;place-items:center;font:600 .6rem/1 var(--f-mono);letter-spacing:.1em}
.bd-usb{grid-column:3;grid-row:10;align-self:end;height:26px;margin-bottom:-14px;border-radius:3px 3px 1px 1px;background:var(--pad);color:var(--pad-ink);display:grid;place-items:center;font:600 .58rem/1 var(--f-mono);letter-spacing:.08em}
.bd-pin{align-self:center;justify-self:center;display:grid;place-items:center;width:34px;height:34px;border-radius:50%;font:600 .64rem/1 var(--f-mono);background:var(--pad);color:var(--pad-ink);border:3px solid var(--pad)}
.bd-pin.is-change{background:var(--pad-hot);border-color:var(--pad-hot)}
.bd-pin.is-check{border-color:var(--pad-hot)}
.bd-pin.is-empty{background:var(--pcb);color:var(--silk);border:2px dashed var(--pad-x)}
.bd-pin.is-idle{background:var(--pcb);color:var(--silk);border:2px solid var(--pad)}
.bd-pin.is-danger{box-shadow:0 0 0 3px var(--pad-x)}
.bd-lbl{align-self:center;font-size:.8rem;line-height:1.2;min-width:0}
.bd-l{text-align:right}
.bd-lbl small{display:block;font:600 .68rem/1.3 var(--f-mono);color:var(--copper)}
.legend{list-style:none;margin:0;padding:10px 12px;display:flex;flex-wrap:wrap;gap:8px 16px;font-size:.85rem;background:var(--pcb);color:var(--silk);border-radius:8px}
.legend li{display:flex;align-items:center;gap:7px;margin:0}
.legend .bd-pin{width:18px;height:18px;border-width:2px}
.legend .bd-pin.is-danger{box-shadow:0 0 0 2px var(--pad-x)}
.legend .bd-pin.is-idle,.legend .bd-pin.is-empty{border-width:2px}

.site{border-top:1px solid var(--rule);color:var(--muted);font-size:.85rem;padding-block:18px 28px}
@media (prefers-reduced-motion: reduce){*{transition:none!important;scroll-behavior:auto!important}}
`;

const JS = `
(() => {
  const KEY_VIEW = 'pastiya-vista', KEY_CHECKS = 'pastiya-casillas';
  const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const views = [...document.querySelectorAll('article.doc')];
  const menu = document.getElementById('menu');
  const btn = document.getElementById('menuBtn');
  const cur = document.getElementById('curTitle');

  function setMenu(open) { menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); }
  function show(ref, quiet) {
    const id = (ref || '').replace(/^#/, '');
    let el = id ? document.getElementById(id) : null;
    let view = el ? el.closest('article.doc') : null;
    if (!view) { view = views[0]; el = null; }
    views.forEach(v => { v.hidden = v !== view; });
    cur.textContent = view.dataset.short;
    menu.querySelectorAll('a[data-view]').forEach(a => {
      if (a.dataset.view === view.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    write(KEY_VIEW, view.id);
    document.querySelectorAll('.ln.hit').forEach(x => x.classList.remove('hit'));
    if (el && el !== view) {
      const d = el.closest('details');
      if (d) d.open = true;
      if (el.classList.contains('ln')) el.classList.add('hit');
      el.scrollIntoView({ block: 'start' });
    } else if (!quiet) window.scrollTo(0, 0);
  }

  // Cambiar de documento agrega una entrada al historial: el gesto de "atrás" vuelve al anterior.
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const ref = a.getAttribute('href');
    if (!document.getElementById(ref.slice(1))) return;
    e.preventDefault();
    setMenu(false);
    const prev = views.find(v => !v.hidden);
    try { history.replaceState({ y: scrollY }, '', location.hash || '#' + prev.id); } catch {}
    show(ref);
    const moved = views.find(v => !v.hidden) !== prev;
    try { history[moved ? 'pushState' : 'replaceState'](null, '', ref); } catch {}
  });
  btn.addEventListener('click', () => setMenu(menu.hidden));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); btn.focus(); } });
  window.addEventListener('popstate', e => {
    const y = e.state && e.state.y;
    if (y != null) { show(location.hash, true); window.scrollTo(0, y); } else show(location.hash);
  });

  const fromHash = location.hash && document.getElementById(location.hash.slice(1)) ? location.hash : '';
  const remembered = read(KEY_VIEW);
  show(fromHash || (remembered && document.getElementById(remembered) ? '#' + remembered : ''), !fromHash);

  // Casillas del plan: se guardan en este navegador nada más.
  const boxes = [...document.querySelectorAll('input.check[data-k]')];
  const mark = b => { const li = b.closest('li'); if (li) li.classList.toggle('is-done', b.checked); };
  const saved = read(KEY_CHECKS) || {};
  boxes.forEach(b => { b.checked = !!saved[b.dataset.k]; mark(b); });
  const steps = [...document.querySelectorAll('h3.step')].map(h => {
    const mine = [];
    for (let n = h.nextElementSibling; n && !/^H[23]$/.test(n.tagName); n = n.nextElementSibling) mine.push(...n.querySelectorAll('input.check'));
    const tally = document.createElement('span');
    tally.className = 'tally';
    h.append(tally);
    return { h, mine, tally, toc: document.querySelector('.tally[data-for="' + h.id + '"]') };
  });
  function refresh() {
    steps.forEach(s => {
      const done = s.mine.filter(b => b.checked).length;
      const txt = s.mine.length ? done + '/' + s.mine.length : '';
      s.tally.textContent = txt;
      if (s.toc) s.toc.textContent = txt;
      s.h.classList.toggle('done', s.mine.length > 0 && done === s.mine.length);
    });
  }
  document.addEventListener('change', e => {
    const b = e.target.closest('input.check[data-k]');
    if (!b) return;
    mark(b);
    const st = read(KEY_CHECKS) || {};
    if (b.checked) st[b.dataset.k] = 1; else delete st[b.dataset.k];
    write(KEY_CHECKS, st);
    refresh();
  });
  refresh();

  const reset = document.getElementById('resetChecks');
  if (reset) {
    const idle = reset.textContent;
    let armed = false, timer;
    reset.addEventListener('click', () => {
      clearTimeout(timer);
      if (!armed) {
        armed = true;
        reset.textContent = 'Tocá de nuevo para desmarcar todo';
        timer = setTimeout(() => { armed = false; reset.textContent = idle; }, 4000);
        return;
      }
      armed = false;
      boxes.forEach(b => { b.checked = false; mark(b); });
      write(KEY_CHECKS, {});
      refresh();
      reset.textContent = 'Listo: todas desmarcadas';
      timer = setTimeout(() => { reset.textContent = idle; }, 2500);
    });
  }
})();
`;

const HEAD = `<title>Cuaderno de taller Pastiya</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@75..100,500..800&family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=IBM+Plex+Mono:wght@400;600&display=swap">
<style>${CSS}</style>`;

const BODY = `<div lang="es">
<header class="bar">
<div class="bar-in gutter wrap">
<div class="where"><span class="brand">Pastiya <small>cuaderno de taller</small></span><span id="curTitle">${esc(DOCS[0].short)}</span></div>
<button type="button" class="menu-btn" id="menuBtn" aria-expanded="false" aria-controls="menu">Documentos</button>
</div>
<nav class="menu" id="menu" aria-label="Documentos" hidden><div class="menu-in gutter wrap">
${menu}
</div></nav>
</header>
<main class="gutter wrap">
${articles}
</main>
<footer class="site gutter wrap">Generado el ${GENERATED} a partir de los archivos de la carpeta <code>analisis</code>. Para regenerarla: <code>node web/build.mjs</code>.</footer>
</div>
<script>${JS}</script>`;

writeFileSync(join(ROOT, 'index.html'), `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${HEAD}
<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}</style>
</head>
<body>
${BODY}
</body>
</html>
`);
console.log('index.html listo');

const ai = process.argv.indexOf('--artifact');
if (ai > 0 && process.argv[ai + 1]) {
  writeFileSync(process.argv[ai + 1], `${HEAD}\n${BODY}\n`);
  console.log('variante para Claude lista:', process.argv[ai + 1]);
}
