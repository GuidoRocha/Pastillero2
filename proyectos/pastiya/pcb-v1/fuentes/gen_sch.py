"""Genera pastiya.kicad_sch (KiCad 7) a partir de diseno.py.

Cada pin lleva un tramo de cable y una etiqueta con su red (GND, +5V y +3V3 con simbolos de
alimentacion). Los pines libres llevan marca de "sin conexion". Uso: python3 gen_sch.py
"""
import os
import re
import uuid

import diseno as D

HERE = os.path.dirname(os.path.abspath(__file__))
SYMDIR = "/usr/share/kicad/symbols"
ROOT = str(uuid.uuid5(uuid.NAMESPACE_URL, "pastiya-pcb-v1"))
PROJECT = "pastiya"
_n = [0]


def U():
    _n[0] += 1
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"pastiya-sch-{_n[0]}"))


# ---------------------------------------------------------------- lectura de bibliotecas
def tokenize(s):
    return re.finditer(r'\(|\)|"(?:\\.|[^"\\])*"|[^\s()]+', s)


def extract_symbol(lib, name):
    """Texto S-expr del simbolo `name` de la biblioteca `lib` (nivel 1)."""
    txt = open(os.path.join(SYMDIR, lib + ".kicad_sym")).read()
    depth = 0
    start = None
    toks = list(tokenize(txt))
    for i, m in enumerate(toks):
        t = m.group(0)
        if t == "(":
            depth += 1
            if depth == 2 and toks[i + 1].group(0) == "symbol" and toks[i + 2].group(0) == f'"{name}"':
                start = m.start()
        elif t == ")":
            if depth == 2 and start is not None:
                return txt[start:m.end()]
            depth -= 1
    raise KeyError(f"{lib}:{name}")


def parse(s):
    st = [[]]
    for m in tokenize(s):
        t = m.group(0)
        if t == "(":
            st.append([])
        elif t == ")":
            x = st.pop()
            st[-1].append(x)
        else:
            st[-1].append(t)
    return st[0][0]


def pins_of(sym_tree):
    out = {}

    def walk(x):
        if isinstance(x, list):
            if x and x[0] == "pin":
                at = [y for y in x if isinstance(y, list) and y[0] == "at"][0]
                num = [y for y in x if isinstance(y, list) and y[0] == "number"][0][1].strip('"')
                out[num] = (float(at[1]), float(at[2]), int(float(at[3])))
            for y in x:
                walk(y)
    walk(sym_tree)
    return out


LIBSYM = {}


def libsym(lib_id):
    if lib_id not in LIBSYM:
        lib, name = lib_id.split(":")
        txt = extract_symbol(lib, name)
        if "(extends" in txt:
            raise ValueError("simbolo derivado no soportado: " + lib_id)
        LIBSYM[lib_id] = (txt.replace(f'(symbol "{name}"', f'(symbol "{lib_id}"', 1), pins_of(parse(txt)))
    return LIBSYM[lib_id]


# ---------------------------------------------------------------- ubicacion en la hoja (mm)
SCH_POS = {
    # energia (arriba a la izquierda)
    "J1": (22.86, 45.72), "SW1": (48.26, 43.18), "D1": (73.66, 40.64), "C1": (93.98, 48.26),
    "TP1": (106.68, 33.02), "TP3": (116.84, 33.02),
    # divisor y D0-RST (izquierda)
    "R1": (35.56, 88.9), "R2": (35.56, 104.14), "TP4": (50.8, 91.44), "R3": (66.04, 99.06),
    # D1 mini (centro)
    "U1": (124.46, 101.6), "TP2": (139.7, 63.5),
    # botones (abajo a la izquierda)
    "J3": (25.4, 142.24), "J4": (25.4, 160.02), "J5": (25.4, 177.8),
    # LCD (arriba a la derecha)
    "R6": (190.5, 45.72), "Q2": (208.28, 55.88), "J2": (254.0, 50.8),
    # LED (derecha)
    "R4": (195.58, 96.52), "R5": (213.36, 96.52), "J6": (254.0, 101.6),
    # buzzer (abajo a la derecha)
    "TP5": (162.56, 137.16), "R7": (172.72, 139.7), "R8": (157.48, 157.48), "Q1": (195.58, 147.32),
    "JP1": (237.49, 132.08), "JP2": (237.49, 152.4), "D2": (257.81, 142.24), "BZ1": (269.24, 154.94),
    "J7": (269.24, 132.08),
    # agujeros
    "H1": (73.66, 190.5), "H2": (86.36, 190.5), "H3": (99.06, 190.5), "H4": (111.76, 190.5),
}
SCH_ROT = {"TP1": 180, "TP2": 180, "TP4": 180, "TP5": 180}

POWER_SYMS = {"GND": "power:GND", "+5V": "power:+5V", "+3V3": "power:+3V3"}

NOTES = [
    ((15.24, 22.86), "ENERGIA: 3 pilas AA -> llave SW1 -> diodo D1 (1N5819) -> riel +5V. El USB de la D1 mini tambien llega a +5V;\n"
                     "D1 impide que el USB entre a las pilas y protege si se ponen al reves. C1 ayuda en los picos del Wi-Fi."),
    ((15.24, 72.39), "PILAS (A0): divisor 100k/47k desde +5V (despues del diodo), igual que el armado actual.\n"
                     "R3 (47k D0-RST) es OPCIONAL: NO MONTAR (el firmware no usa D0)."),
    ((15.24, 129.54), "BOTONES a masa (el firmware usa INPUT_PULLUP). CONFIRMAR va a RST: reinicia el chip."),
    ((165.1, 27.94), "LCD 16x2 I2C (PCF8574, 0x27). Q2 corta la MASA del LCD: D8 en ALTO = LCD prendido.\n"
                     "D8 (GPIO15) tiene que estar en BAJO al arrancar: la D1 mini ya trae 10k a masa y R6+base no lo suben."),
    ((165.1, 78.74), "LED RGB de catodo comun (comun a masa). D3 = verde (GPIO0) y D4 = azul (GPIO2): pines de arranque,\n"
                     "igual que hoy (20/20 arranques medidos). No cambiar."),
    ((160.02, 119.38), "BUZZER activo 5 V en D5 (ALTO = suena). JP1 y JP2: los 2 puentes en 1-2 = DIRECTO (como hoy);\n"
                       "los 2 en 2-3 = CON TRANSISTOR Q1 (buzzer desde +5V, suena mas). R8 lo mantiene callado al arrancar.\n"
                       "El buzzer va en BZ1 (en la placa) o en J7 (con cable), no en los dos."),
]


def _rot(p, rot):
    """Pin de biblioteca (x, y arriba, angulo) rotado `rot` grados antihorario."""
    x, y, a = p
    for _ in range(rot // 90):
        x, y = -y, x
    return (round(x, 3), round(y, 3), (a + rot) % 360)


def fmt(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def build():
    out = []
    a = out.append
    a(f'(kicad_sch (version 20230121) (generator eeschema)\n\n  (uuid {ROOT})\n\n  (paper "A4")\n\n')
    a('  (title_block\n    (title "PastiYa PCB v1")\n    (date "2026-11-03")\n    (rev "1")\n'
      '    (company "PastiYa - pastillero inteligente")\n'
      '    (comment 1 "Mismo mapa de pines que el armado real del 28/10: el firmware no cambia")\n'
      '    (comment 2 "Generado por fuentes/gen_sch.py desde diseno.py")\n  )\n\n')
    used = set(c[0] for c in D.COMPONENTS.values()) | set(POWER_SYMS.values())
    a("  (lib_symbols\n")
    for lid in sorted(used):
        a("    " + libsym(lid)[0].replace("\n", "\n    ") + "\n")
    a("  )\n\n")

    items = []
    pwr = [0]
    nets_seen = {}

    def wire(x1, y1, x2, y2):
        items.append(f'  (wire (pts (xy {fmt(x1)} {fmt(y1)}) (xy {fmt(x2)} {fmt(y2)}))\n'
                     f'    (stroke (width 0) (type default))\n    (uuid {U()})\n  )\n')

    def label(net, x, y, d):
        ang, just = {(1, 0): (0, "left"), (-1, 0): (180, "right"), (0, -1): (90, "left"), (0, 1): (270, "right")}[d]
        items.append(f'  (label "{net}" (at {fmt(x)} {fmt(y)} {ang}) (fields_autoplaced)\n'
                     f'    (effects (font (size 1.27 1.27)) (justify {just} bottom))\n    (uuid {U()})\n  )\n')

    def power(net, x, y):
        pwr[0] += 1
        lid = POWER_SYMS[net]
        ref = f"#PWR{pwr[0]:02d}"
        vy = y + 3.81 if net == "GND" else y - 3.81
        items.append(
            f'  (symbol (lib_id "{lid}") (at {fmt(x)} {fmt(y)} 0) (unit 1)\n'
            f'    (in_bom yes) (on_board yes) (dnp no) (uuid {U()})\n'
            f'    (property "Reference" "{ref}" (at {fmt(x)} {fmt(y + 6.35)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )\n'
            f'    (property "Value" "{net}" (at {fmt(x)} {fmt(vy)} 0)\n      (effects (font (size 1.27 1.27)))\n    )\n'
            f'    (property "Footprint" "" (at {fmt(x)} {fmt(y)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )\n'
            f'    (property "Datasheet" "" (at {fmt(x)} {fmt(y)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )\n'
            f'    (pin "1" (uuid {U()}))\n'
            f'    (instances\n      (project "{PROJECT}"\n        (path "/{ROOT}"\n          (reference "{ref}") (unit 1)\n        )\n      )\n    )\n  )\n')

    for ref, (lid, value, fpid, pins, desc, mount) in D.COMPONENTS.items():
        sx, sy = SCH_POS[ref]
        rot = SCH_ROT.get(ref, 0)
        _txt, lpins0 = libsym(lid)
        lpins = {k: _rot(v, rot) for k, v in lpins0.items()}
        # campos: a la derecha si los pines son verticales; arriba/abajo si no
        ys = [sy - p[1] for p in lpins.values()] or [sy]
        xs = [sx + p[0] for p in lpins.values()] or [sx]
        vertical = all(p[2] in (90, 270) for p in lpins.values()) and lpins
        if ref == "U1":
            rx, ry, vx, vy2, just = sx + 12.7, sy - 24.13, sx + 12.7, sy - 21.59, "left"
        elif vertical or lid.startswith("Transistor"):
            rx, ry, vx, vy2, just = max(xs) + 3.81, sy - 1.27, max(xs) + 3.81, sy + 1.27, "left"
        else:
            rx, ry, vx, vy2, just = sx, min(ys) - 3.81, sx, max(ys) + 3.81, "center"
        if not lpins:
            rx, ry, vx, vy2, just = sx, sy - 3.81, sx, sy + 3.81, "center"
        jtxt = "" if just == "center" else f" (justify {just})"
        vjtxt = jtxt
        if lid.startswith("Connector_Generic"):
            vx, vy2, vjtxt = sx + 3.81, (min(ys) + max(ys)) / 2 + 0.63, " (justify left)"
        dnp = "no" if mount else "yes"
        items.append(
            f'  (symbol (lib_id "{lid}") (at {fmt(sx)} {fmt(sy)} {rot}) (unit 1)\n'
            f'    (in_bom {"yes" if mount else "no"}) (on_board yes) (dnp {dnp}) (uuid {U()})\n'
            f'    (property "Reference" "{ref}" (at {fmt(rx)} {fmt(ry)} 0)\n      (effects (font (size 1.27 1.27)){jtxt})\n    )\n'
            f'    (property "Value" "{value}" (at {fmt(vx)} {fmt(vy2)} 0)\n      (effects (font (size 1.27 1.27)){vjtxt})\n    )\n'
            f'    (property "Footprint" "{fpid}" (at {fmt(sx)} {fmt(sy)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )\n'
            f'    (property "Datasheet" "~" (at {fmt(sx)} {fmt(sy)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )\n'
            f'    (property "Descripcion" "{desc}" (at {fmt(sx)} {fmt(sy)} 0)\n      (effects (font (size 1.27 1.27)) hide)\n    )\n'
            + "".join(f'    (pin "{p}" (uuid {U()}))\n' for p in lpins)
            + f'    (instances\n      (project "{PROJECT}"\n        (path "/{ROOT}"\n          (reference "{ref}") (unit 1)\n        )\n      )\n    )\n  )\n')
        for pnum, (px, py, ang) in lpins.items():
            x, y = sx + px, sy - py
            d = {0: (-1, 0), 180: (1, 0), 90: (0, 1), 270: (0, -1)}[ang]
            net = pins.get(pnum)
            if net is None:
                items.append(f'  (no_connect (at {fmt(x)} {fmt(y)}) (uuid {U()}))\n')
                continue
            # tramo largo solo si el simbolo de alimentacion pisaria la etiqueta del pin vecino
            dy_sym = 2.54 if net == "GND" else -2.54
            crowded = any(abs((sy - q[1]) - (y + dy_sym)) < 0.1 and abs((sx + q[0]) - x) < 0.1
                          for q in lpins.values())
            stub = 17.78 if (net in POWER_SYMS and d[1] == 0 and crowded) else 2.54
            ex, ey = x + stub * d[0], y + stub * d[1]
            wire(x, y, ex, ey)
            nets_seen.setdefault(net, 0)
            nets_seen[net] += 1
            if net in POWER_SYMS:
                if net == "GND" and d == (0, -1):
                    # pin hacia arriba: bajar el simbolo de masa al costado
                    wire(ex, ey, ex + 2.54, ey)
                    wire(ex + 2.54, ey, ex + 2.54, ey + 2.54)
                    power(net, ex + 2.54, ey + 2.54)
                elif net != "GND" and d == (0, 1):
                    wire(ex, ey, ex + 2.54, ey)
                    wire(ex + 2.54, ey, ex + 2.54, ey - 2.54)
                    power(net, ex + 2.54, ey - 2.54)
                else:
                    power(net, ex, ey)
            else:
                label(net, ex, ey, d)

    for (x, y), t in NOTES:
        t = t.replace('"', "'").replace("\n", "\\n")
        items.append(f'  (text "{t}" (at {fmt(x)} {fmt(y)} 0)\n    (effects (font (size 1.27 1.27)) (justify left bottom))\n    (uuid {U()})\n  )\n')

    out.extend(items)
    a(f'\n  (sheet_instances\n    (path "/" (page "1"))\n  )\n)\n')
    return "".join(out)


if __name__ == "__main__":
    path = os.path.join(HERE, PROJECT + ".kicad_sch")
    open(path, "w").write(build())
    print("esquema:", path)
