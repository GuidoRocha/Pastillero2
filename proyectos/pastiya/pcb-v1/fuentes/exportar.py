"""Salidas de PastiYa PCB v1: Gerbers + taladrado (zip para JLCPCB), posiciones, BOM, esquema e imagenes.

Uso: /usr/bin/python3 exportar.py   (despues de gen_pcb.py, finish.py y gen_sch.py)
"""
import csv
import os
import shutil
import subprocess
import zipfile
from collections import OrderedDict

import pcbnew
from PIL import Image, ImageChops, ImageDraw

import diseno as D

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.dirname(HERE)            # .../pcb
PCB = os.path.join(HERE, "pastiya.kicad_pcb")
SCH = os.path.join(HERE, "pastiya.kicad_sch")
FAB = os.path.join(OUT, "fabricacion")
GER = os.path.join(FAB, "gerbers")
IMG = os.path.join(OUT, "imagenes")
ESQ = os.path.join(OUT, "esquema")
TMP = os.path.join(HERE, "build", "img")
OX = OY = 40.0


def run(*args):
    r = subprocess.run(list(args), capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(f"fallo: {' '.join(args)}\n{r.stdout}\n{r.stderr}")
    return r.stdout


def fabricacion():
    shutil.rmtree(GER, ignore_errors=True)
    os.makedirs(GER)
    run("kicad-cli", "pcb", "export", "gerbers", "-o", GER + "/",
        "-l", "F.Cu,B.Cu,F.SilkS,B.SilkS,F.Mask,B.Mask,Edge.Cuts", PCB)
    run("kicad-cli", "pcb", "export", "drill", "-o", GER + "/", "--format", "excellon",
        "--excellon-units", "mm", "--excellon-zeros-format", "decimal", "--excellon-separate-th",
        "--generate-map", "--map-format", "pdf", PCB)
    # el mapa de taladrado (pdf) no va a fabrica: queda aparte
    for f in os.listdir(GER):
        if f.endswith(".pdf"):
            shutil.move(os.path.join(GER, f), os.path.join(FAB, f))
    zpath = os.path.join(FAB, "pastiya-pcb-v1-gerbers-jlcpcb.zip")
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(os.listdir(GER)):
            z.write(os.path.join(GER, f), f)
    print("zip:", zpath, sorted(os.listdir(GER)))
    # posiciones (pick-and-place) en formato JLCPCB; todo es THT, solo de referencia
    pos = os.path.join(HERE, "build", "pos.csv")
    run("kicad-cli", "pcb", "export", "pos", "-o", pos, "--format", "csv", "--units", "mm", "--side", "both", PCB)
    rows = list(csv.DictReader(open(pos)))
    with open(os.path.join(FAB, "cpl-posiciones-jlcpcb.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Designator", "Mid X", "Mid Y", "Layer", "Rotation"])
        for r in rows:
            if r["Ref"].startswith("H"):
                continue
            w.writerow([r["Ref"], f'{float(r["PosX"]):.3f}mm', f'{float(r["PosY"]):.3f}mm',
                        "Top" if r["Side"] == "top" else "Bottom", f'{float(r["Rot"]):.0f}'])
    return zpath


EXTRAS = [  # lo que no es una huella pero hace falta comprar o tener
    (2, "Tira hembra 1x8 paso 2,54 mm (zocalo de la D1 mini)", "U1", "comprar"),
    (1, "Tira macho 1x8 paso 2,54 mm x2 (si tu D1 mini no trae patas)", "U1", "segun tu placa"),
    (2, "Jumper (puente) paso 2,54 mm", "JP1, JP2", "comprar"),
    (5, "Ficha hembra JST-XH 2 vias (XHP-2) con cable armado", "J1, J3, J4, J5, J7", "comprar"),
    (1, "Ficha hembra JST-XH 3 vias (XHP-3) con cable armado", "J6", "comprar"),
    (1, "Ficha hembra JST-XH 4 vias (XHP-4) con cable armado", "J2", "comprar"),
    (4, "Tornillo M3 + separador (largo segun la bandeja)", "H1-H4", "comprar"),
    (1, "LCD 16x2 con modulo I2C PCF8574 (0x27)", "via J2", "ya lo tenes"),
    (1, "LED RGB 5 mm de catodo comun", "via J6", "ya lo tenes"),
    (3, "Pulsador (CONFIRMAR, DIA, HORA)", "via J3, J4, J5", "ya los tenes"),
    (1, "Portapilas 3 x AA", "via J1", "ya lo tenes"),
]


def bom():
    groups = OrderedDict()
    for ref, (sym, value, fp, pins, desc, mount) in D.COMPONENTS.items():
        if ref.startswith("H"):
            continue
        key = (value, fp, desc, mount)
        groups.setdefault(key, []).append(ref)
    path = os.path.join(FAB, "bom-lista-de-componentes.csv")
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Cantidad", "Referencias", "Valor", "Descripcion", "Huella KiCad", "Montar"])
        for (value, fp, desc, mount), refs in groups.items():
            w.writerow([len(refs), " ".join(refs), value, desc, fp, "si" if mount else "NO (opcional)"])
        w.writerow([])
        w.writerow(["Cantidad", "Para", "Extra (no es huella)", "", "", "Estado"])
        for n, d, para, st in EXTRAS:
            w.writerow([n, para, d, "", "", st])
    # formato BOM de JLCPCB (por si algun dia se pide armada; para soldar a mano no hace falta)
    with open(os.path.join(FAB, "bom-jlcpcb.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["Comment", "Designator", "Footprint", "LCSC Part #"])
        for (value, fp, desc, mount), refs in groups.items():
            if mount:
                w.writerow([value, ",".join(refs), fp.split(":")[1], ""])
    print("bom:", path)
    return groups


def esquema():
    os.makedirs(ESQ, exist_ok=True)
    run("kicad-cli", "sch", "export", "pdf", "-o", os.path.join(ESQ, "pastiya-pcb-v1-esquema.pdf"), SCH)
    run("kicad-cli", "sch", "export", "svg", "-o", ESQ + "/", SCH)
    src = os.path.join(ESQ, "pastiya.svg")
    if os.path.exists(src):
        os.replace(src, os.path.join(ESQ, "pastiya-pcb-v1-esquema.svg"))
    run("kicad-cli", "sch", "export", "netlist", "--format", "kicadsexpr", "-o", os.path.join(ESQ, "pastiya-pcb-v1.net"), SCH)
    run("kicad-cli", "sch", "export", "netlist", "--format", "kicadxml", "-o", os.path.join(ESQ, "pastiya-pcb-v1.net.xml"), SCH)
    run("rsvg-convert", "-z", "2.5", "-b", "white", os.path.join(ESQ, "pastiya-pcb-v1-esquema.svg"),
        "-o", os.path.join(IMG, "esquema.png"))


# ------------------------------------------------------------------ imagenes
Z = 8.0  # ~30 px por mm


def layer_mask(layers, mirror, name):
    svg = os.path.join(TMP, name + ".svg")
    png = os.path.join(TMP, name + ".png")
    args = ["kicad-cli", "pcb", "export", "svg", "--exclude-drawing-sheet", "--page-size-mode", "2",
            "--black-and-white", "--drill-shape-opt", "0", "-l", layers + ",Edge.Cuts", "-o", svg]
    if mirror:
        args.append("--mirror")
    run(*(args + [PCB]))
    run("rsvg-convert", "-z", str(Z), svg, "-o", png)
    im = Image.open(png).convert("RGBA")
    a = im.split()[3]
    dark = ImageChops.invert(im.convert("L"))
    return ImageChops.multiply(a, dark).point(lambda v: 255 if v > 100 else 0)


def board_geometry(edge):
    bb = edge.getbbox()      # el contorno ocupa todo el svg
    x0, y0, x1, y1 = bb
    sx = (x1 - x0) / (D.BOARD_W + 0.1)
    sy = (y1 - y0) / (D.BOARD_H + 0.1)
    return x0, y0, sx, sy


def composite(side):
    mirror = side == "abajo"
    cu = "F.Cu" if side == "arriba" else "B.Cu"
    pre = "F" if side == "arriba" else "B"
    edge = layer_mask("Edge.Cuts", mirror, f"{side}_edge")
    copper = layer_mask(cu, mirror, f"{side}_cu")
    mask = layer_mask(f"{pre}.Mask", mirror, f"{side}_mask")
    silk = layer_mask(f"{pre}.SilkS", mirror, f"{side}_silk")
    W, H = edge.size
    x0, y0, sx, sy = board_geometry(edge)

    def px(x, y):
        if mirror:
            x = D.BOARD_W - x
        return x0 + (x + 0.05) * sx, y0 + (y + 0.05) * sy

    img = Image.new("RGB", (W, H), (236, 236, 232))
    board = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(board)
    r = D.CORNER_R * sx
    d.rounded_rectangle([px(0, 0) if not mirror else px(D.BOARD_W, 0), px(D.BOARD_W, D.BOARD_H) if not mirror else px(0, D.BOARD_H)],
                        radius=r, fill=255)
    img.paste((24, 92, 46), mask=board)                                   # mascara verde sobre FR4
    img.paste((44, 128, 60), mask=ImageChops.multiply(copper, board))     # cobre debajo de la mascara
    pads = ImageChops.multiply(copper, mask)
    img.paste((205, 205, 200), mask=pads)                                  # pads estanados (HASL)
    silk_ok = ImageChops.subtract(silk, mask)
    img.paste((245, 245, 240), mask=ImageChops.multiply(silk_ok, board))   # serigrafia blanca
    # agujeros
    holes = ImageDraw.Draw(img)
    b = pcbnew.LoadBoard(PCB)
    for fp in b.GetFootprints():
        for pad in fp.Pads():
            dr = pcbnew.ToMM(pad.GetDrillSize().x)
            if dr <= 0:
                continue
            p = pad.GetPosition()
            cx, cy = px(pcbnew.ToMM(p.x) - OX, pcbnew.ToMM(p.y) - OY)
            rr = dr / 2 * sx
            holes.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(40, 40, 40))
    return img


def imagenes():
    os.makedirs(IMG, exist_ok=True)
    os.makedirs(TMP, exist_ok=True)
    top = composite("arriba")
    top.save(os.path.join(IMG, "placa-arriba-render.png"))
    bot = composite("abajo")
    bot.save(os.path.join(IMG, "placa-abajo-render.png"))
    views = [
        ("capa-superior-cobre-y-serigrafia", "F.Cu,F.SilkS,Edge.Cuts", False, PCB),
        ("capa-inferior-cobre-y-serigrafia", "B.Cu,B.SilkS,Edge.Cuts", True, PCB),
        ("serigrafia-superior", "F.SilkS,F.Mask,Edge.Cuts", False, PCB),
        ("serigrafia-inferior", "B.SilkS,B.Mask,Edge.Cuts", True, PCB),
        ("pistas-sin-planos", "F.Cu,B.Cu,F.SilkS,Edge.Cuts", False, os.path.join(HERE, "build", "ruteada.kicad_pcb")),
    ]
    for name, layers, mirror, pcbfile in views:
        svg = os.path.join(IMG, name + ".svg")
        args = ["kicad-cli", "pcb", "export", "svg", "--exclude-drawing-sheet", "--page-size-mode", "2",
                "-l", layers, "-o", svg]
        if mirror:
            args.append("--mirror")
        run(*(args + [pcbfile]))
        run("rsvg-convert", "-z", "8", "-b", "white", svg, "-o", os.path.join(IMG, name + ".png"))
    # plano de armado (pdf): serigrafia + fabricacion + contorno
    run("kicad-cli", "pcb", "export", "pdf", "--exclude-refdes", "-l", "F.SilkS,F.Fab,Edge.Cuts",
        "-o", os.path.join(IMG, "plano-de-armado-arriba.pdf"), PCB)
    print("imagenes:", sorted(os.listdir(IMG)))


if __name__ == "__main__":
    os.makedirs(FAB, exist_ok=True)
    os.makedirs(IMG, exist_ok=True)
    fabricacion()
    bom()
    esquema()
    imagenes()
