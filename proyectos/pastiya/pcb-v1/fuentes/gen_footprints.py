"""Genera las huellas propias de PastiYa (biblioteca PastiYa.pretty).

- D1mini_Zocalo: zocalo 2x8 hembra para la Wemos D1 mini, con los mismos pads que
  Module:WEMOS_D1_mini_light, pero con courtyard solo alrededor de las tiras (asi se pueden
  poner resistencias acostadas debajo del modulo).
- SW_Slide_SPDT_Universal: llave deslizante de 3 patas que acepta paso 2,0 mm (C&K OS102011MS2QN1,
  SS-12D00) y 2,54 mm: los agujeros de los costados son de 1,2 mm centrados en 2,27 mm.
"""
import os, uuid
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "PastiYa.pretty")
os.makedirs(OUT, exist_ok=True)

def u():
    return str(uuid.uuid4())

def line(x1, y1, x2, y2, layer, w=0.12, dash=False):
    t = "dash" if dash else "solid"
    return f'  (fp_line (start {x1:.3f} {y1:.3f}) (end {x2:.3f} {y2:.3f}) (stroke (width {w}) (type {t})) (layer "{layer}") (tstamp "{u()}"))\n'

def rect(x1, y1, x2, y2, layer, w=0.12, dash=False):
    return (line(x1, y1, x2, y1, layer, w, dash) + line(x2, y1, x2, y2, layer, w, dash) +
            line(x2, y2, x1, y2, layer, w, dash) + line(x1, y2, x1, y1, layer, w, dash))

def text(kind, txt, x, y, layer, size=1.0, hide=False, rot=0):
    h = " hide" if hide else ""
    return (f'  (fp_text {kind} "{txt}" (at {x:.3f} {y:.3f} {rot}) (layer "{layer}"){h}\n'
            f'    (effects (font (size {size} {size}) (thickness 0.15)))\n    (tstamp "{u()}")\n  )\n')

# ---------------------------------------------------------------- D1 mini en zocalo
pitch = 2.54
col = 22.86
s = '(footprint "D1mini_Zocalo" (version 20221018) (generator pastiya_gen)\n  (layer "F.Cu")\n'
s += '  (descr "Wemos D1 mini enchufada en zocalo hembra 2x8 (paso 2,54 mm, filas a 22,86 mm). Pads iguales a Module:WEMOS_D1_mini_light. Pin 1 = RST. Courtyard solo en las tiras: debajo del modulo se pueden poner componentes de menos de 6 mm de alto.")\n'
s += '  (tags "ESP8266 WeMos D1 mini zocalo")\n  (attr through_hole)\n'
s += text("reference", "REF**", col / 2, -10.0, "F.SilkS", hide=True)
s += text("value", "D1mini_Zocalo", col / 2, 10.0, "F.Fab")
# contorno del modulo (Fab y serigrafia punteada)
x1, x2, y1, y2 = -1.5, 24.36, -8.34, 26.12
s += rect(x1, y1, x2, y2, "F.Fab", 0.1)
s += rect(x1, y1, x2, y2, "F.SilkS", 0.15, dash=True)
# tiras hembra (Fab) y courtyard
for cx in (0.0, col):
    s += rect(cx - 1.27, -1.27, cx + 1.27, 7 * pitch + 1.27, "F.Fab", 0.1)
    s += rect(cx - 1.52, -1.52, cx + 1.52, 7 * pitch + 1.52, "F.CrtYd", 0.05)
# marca de pin 1 (triangulo) fuera de la tira
s += (f'  (fp_poly (pts (xy -2.6 -0.6) (xy -2.6 0.6) (xy -1.9 0)) (stroke (width 0.1) (type solid)) (fill solid) (layer "F.SilkS") (tstamp "{u()}"))\n')
for i in range(8):
    shape = "rect" if i == 0 else "oval"
    size = "2 2" if i == 0 else "2 1.6"
    s += f'  (pad "{i+1}" thru_hole {shape} (at 0 {i*pitch:.2f}) (size {size}) (drill 1) (layers "*.Cu" "*.Mask") (tstamp "{u()}"))\n'
for i in range(8):
    s += f'  (pad "{16-i}" thru_hole oval (at {col} {i*pitch:.2f}) (size 2 1.6) (drill 1) (layers "*.Cu" "*.Mask") (tstamp "{u()}"))\n'
s += ')\n'
open(os.path.join(OUT, "D1mini_Zocalo.kicad_mod"), "w").write(s)

# ---------------------------------------------------------------- llave deslizante universal
s = '(footprint "SW_Slide_SPDT_Universal" (version 20221018) (generator pastiya_gen)\n  (layer "F.Cu")\n'
s += '  (descr "Llave deslizante 1 inversor (SPDT) de 3 patas para placa. Acepta paso 2,0 mm (C&K OS102011MS2QN1, SS-12D00) y 2,54 mm: agujeros laterales de 1,2 mm a 2,27 mm del centro. Agujeros sin cobre de 1,5 mm para las patitas de sujecion.")\n'
s += '  (tags "slide switch SPDT SS12D00 OS102011")\n  (attr through_hole)\n'
s += text("reference", "REF**", 0, -3.2, "F.SilkS")
s += text("value", "SW_Slide_SPDT_Universal", 0, 3.4, "F.Fab")
s += rect(-4.3, -1.75, 4.3, 1.75, "F.Fab", 0.1)
s += rect(-1.5, -0.6, 1.5, 0.6, "F.Fab", 0.1)
s += rect(-5.6, -2.0, 5.6, 2.0, "F.SilkS", 0.12)
s += rect(-5.9, -2.3, 5.9, 2.3, "F.CrtYd", 0.05)
s += f'  (pad "1" thru_hole circle (at -2.27 0) (size 2 2) (drill 1.2) (layers "*.Cu" "*.Mask") (tstamp "{u()}"))\n'
s += f'  (pad "2" thru_hole circle (at 0 0) (size 1.8 1.8) (drill 1) (layers "*.Cu" "*.Mask") (tstamp "{u()}"))\n'
s += f'  (pad "3" thru_hole circle (at 2.27 0) (size 2 2) (drill 1.2) (layers "*.Cu" "*.Mask") (tstamp "{u()}"))\n'
for x in (-4.4, 4.4):
    s += f'  (pad "" np_thru_hole circle (at {x} 0) (size 1.5 1.5) (drill 1.5) (layers "*.Cu" "*.Mask") (tstamp "{u()}"))\n'
s += ')\n'
open(os.path.join(OUT, "SW_Slide_SPDT_Universal.kicad_mod"), "w").write(s)
print("ok", os.listdir(OUT))
