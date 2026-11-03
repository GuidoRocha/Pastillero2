"""Convierte el transcript .jsonl de la sesión en un Markdown legible: mensajes del usuario,
respuestas de Claude y una línea por cada herramienta usada (sin las salidas completas ni las imágenes).

Uso: python -I -X utf8 chat-to-md.py <transcript.jsonl> <salida.md>
"""
import json
import re
import sys

src, out = sys.argv[1], sys.argv[2]
REMINDER = re.compile(r'<system-reminder>.*?</system-reminder>', re.S)


def clip(s, n):
    s = ' '.join(str(s).split())
    return s if len(s) <= n else s[: n - 1] + '…'


lines = []
n_user = n_asst = n_tools = 0
for raw in open(src, encoding='utf-8'):
    try:
        o = json.loads(raw)
    except json.JSONDecodeError:
        continue
    kind = o.get('type')
    ts = (o.get('timestamp') or '')[:16].replace('T', ' ')
    if kind == 'summary':
        lines.append(f"\n---\n\n> **Resumen automático del contexto:** {clip(o.get('summary', ''), 600)}\n")
        continue
    if kind not in ('user', 'assistant'):
        continue
    msg = o.get('message') or {}
    content = msg.get('content')
    if isinstance(content, str):
        content = [{'type': 'text', 'text': content}]
    if not isinstance(content, list):
        continue
    for block in content:
        t = block.get('type')
        if kind == 'user' and t == 'text':
            text = REMINDER.sub('', block.get('text', '')).strip()
            if not text:
                continue
            if o.get('isCompactSummary') or text.startswith('This session is being continued'):
                lines.append(f"\n---\n\n> **Resumen de la parte anterior (compactación):**\n\n{text}\n")
                continue
            n_user += 1
            lines.append(f"\n## Usuario · {ts}\n\n{text}\n")
        elif kind == 'user' and t == 'image':
            lines.append('\n_[imagen adjunta por el usuario]_\n')
        elif kind == 'assistant' and t == 'text':
            text = block.get('text', '').strip()
            if text:
                n_asst += 1
                lines.append(f"\n### Claude · {ts}\n\n{text}\n")
        elif kind == 'assistant' and t == 'tool_use':
            n_tools += 1
            inp = block.get('input') or {}
            what = inp.get('description') or inp.get('command') or inp.get('file_path') or inp.get('pattern') or inp.get('prompt') or inp.get('url') or ''
            lines.append(f"- _herramienta_ `{block.get('name')}`: {clip(what, 220)}")

with open(out, 'w', encoding='utf-8') as f:
    f.write('# Chat de Pastiya: transcripción legible\n\n')
    f.write('Mensajes del usuario y respuestas de Claude, en orden. Cada herramienta usada figura en una línea; '
            'las salidas completas, las imágenes y los avisos internos del sistema no están.\n')
    f.write('\n'.join(lines))
print(f'usuario={n_user} claude={n_asst} herramientas={n_tools} -> {out}')
