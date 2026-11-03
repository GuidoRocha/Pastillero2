"""Arreglos de fuente antes de publicar la web del cuaderno (se corre desde la carpeta analisis).

1. Un "~" suelto en prosa significa "aproximadamente", pero marked y GitHub lo toman como tachado:
   se escapa como "\~" fuera de bloques y spans de código.
2. El manual se extrajo del PDF en Latin-1: los guiones quedaron como U+00AD (invisible) y se
   perdieron los Ω. Se reponen sin cambiar la cantidad de líneas, así las citas manual:N siguen valiendo.
"""
import pathlib
import re

BACKSLASH = chr(92)
total = 0
for p in sorted(pathlib.Path('.').glob('0*.md')):
    out, fence, n = [], False, 0
    for line in p.read_text(encoding='utf-8').split('\n'):
        if re.match(r'^\s*(```|~~~)', line):
            fence = not fence
            out.append(line)
            continue
        if fence or '~' not in line:
            out.append(line)
            continue
        parts = re.split(r'(`+[^`]*?`+)', line)  # alterna prosa y código en línea
        for i in range(0, len(parts), 2):
            prose = parts[i]
            fixed = []
            for j, ch in enumerate(prose):
                if ch == '~' and (j == 0 or prose[j - 1] != BACKSLASH):
                    fixed.append(BACKSLASH + '~')
                    n += 1
                else:
                    fixed.append(ch)
            parts[i] = ''.join(fixed)
        out.append(''.join(parts))
    if n:
        p.write_text('\n'.join(out), encoding='utf-8')
        print(f'{p}: {n} tildes escapadas')
        total += n
print('total tildes', total)

m = pathlib.Path('manual-armado.txt')
t = m.read_text(encoding='utf-8')
lines_before = t.count('\n')
soft = t.count('­')
t = t.replace('­', '–')
fixes = [
    ('resistencia de 470 , no', 'resistencia de 470 Ω, no'),
    ('[ 100 k ]', '[ 100 kΩ ]'),
    ('[ 27 k ]', '[ 27 kΩ ]'),
    ('de 220  en serie', 'de 220 Ω en serie'),
    ('resistencia de 220  a masa', 'resistencia de 220 Ω a masa'),
    ('resistencia de 470  en serie', 'resistencia de 470 Ω en serie'),
]
for a, b in fixes:
    print(f'{a!r}: {t.count(a)}')
    t = t.replace(a, b)
assert t.count('\n') == lines_before
m.write_text(t, encoding='utf-8', newline='')
print('guiones repuestos', soft, '| líneas', lines_before)
