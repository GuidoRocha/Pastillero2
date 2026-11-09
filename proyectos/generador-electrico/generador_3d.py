#!/usr/bin/env python3
"""Genera las piezas imprimibles (STL) y los planos (PNG) del generador de flujo axial de dos discos:
rotor con imanes (gira) y estator con bobinas (fijo). Todo sale de los parámetros de arriba: si cambiás el imán,
la cantidad de polos o el alambre, se regeneran las piezas y los planos.

Uso: python3 generador_3d.py            -> escribe stl/*.stl y planos/*.png
     python3 generador_3d.py --sin-stl  -> solo planos (no hace falta trimesh)
Necesita: pip install numpy trimesh manifold3d matplotlib"""
import argparse, json, math, os, sys

# ---------------- parámetros del diseño (mm) ----------------
P = dict(
    imanes=12, iman_largo=30.0, iman_ancho=10.0, iman_alto=5.0,     # bloques N52 30x10x5, lado largo radial
    bobinas=9, vueltas=120, alambre=0.5,                            # 3 fases: 3 bobinas por fase
    radio_medio=62.5,                                               # centro de imanes y bobinas
    rotor_diam=170.0, rotor_esp=8.0, bolsillo_holgura=0.3, bolsillo_prof=5.3,
    estator_diam=190.0, estator_esp=9.0, piso_bobina=0.8,
    bobina_ventana_holgura=0.6, bobina_devanado=7.0,                # ventana = imán + holgura; devanado por lado
    eje=8.0, eje_holgura=0.2, tuerca_m8_llave=13.0, tuerca_m8_alto=6.5,
    rodamiento_od=22.0, rodamiento_alto=7.0, cubo_od=34.0, cubo_largo=24.0, separador_rodamientos=6.0,
    entrehierro=1.5, orejas=4, oreja_agujero=4.5, canal_ancho=2.2, canal_prof=2.2,
    B_tesla=0.25,                                                   # campo medio en la bobina con chapa de acero atrás del imán
)
P["bobina_ventana_r"] = P["iman_largo"] + P["bobina_ventana_holgura"]        # ventana interior radial
P["bobina_ventana_t"] = P["iman_ancho"] + P["bobina_ventana_holgura"]        # ventana interior tangencial
P["bobina_ext_r"] = P["bobina_ventana_r"] + 2 * P["bobina_devanado"]
P["bobina_ext_t"] = P["bobina_ventana_t"] + 2 * P["bobina_devanado"]
P["bobina_alto"] = P["estator_esp"] - P["piso_bobina"]

AQUI = os.path.dirname(os.path.abspath(__file__))


def chequeos():
    avisos = []
    paso_bob = 2 * math.pi * P["radio_medio"] / P["bobinas"]
    paso_iman = 2 * math.pi * P["radio_medio"] / P["imanes"]
    if P["bobina_ext_t"] + 4 > paso_bob: avisos.append(f"Las bobinas se tocan: ancho exterior {P['bobina_ext_t']:.1f} mm contra paso {paso_bob:.1f} mm.")
    if P["iman_ancho"] + 3 > paso_iman: avisos.append(f"Los imanes se tocan: ancho {P['iman_ancho']} mm contra paso {paso_iman:.1f} mm.")
    r_ext_iman = P["radio_medio"] + P["iman_largo"] / 2
    if r_ext_iman + 5 > P["rotor_diam"] / 2: avisos.append("El rotor es chico para los imanes: agrandá rotor_diam.")
    if P["radio_medio"] + P["bobina_ext_r"] / 2 + 8 > P["estator_diam"] / 2: avisos.append("El estator es chico para las bobinas: agrandá estator_diam.")
    if P["radio_medio"] - P["bobina_ext_r"] / 2 < P["cubo_od"] / 2 + 6: avisos.append("Las bobinas chocan con el cubo de los rodamientos.")
    seccion_dev = P["bobina_devanado"] * P["bobina_alto"]
    vueltas_max = 0.72 * seccion_dev / ((P["alambre"] + 0.05) ** 2)          # 72 % de llenado con esmalte
    if P["vueltas"] > vueltas_max: avisos.append(f"No entran {P['vueltas']} vueltas: máximo ≈ {vueltas_max:.0f} con alambre de {P['alambre']} mm en {P['bobina_devanado']}x{P['bobina_alto']:.1f} mm.")
    if P["imanes"] % 2 or P["bobinas"] % 3: avisos.append("Imanes pares y bobinas múltiplo de 3 para tres fases.")
    return avisos, vueltas_max, paso_bob, paso_iman


def electrico(rpm):
    pares = P["imanes"] // 2
    f = pares * rpm / 60.0
    flujo = P["B_tesla"] * P["iman_largo"] * P["iman_ancho"] * 1e-6
    e_bob = 4.44 * P["vueltas"] * f * flujo
    por_fase = P["bobinas"] // 3
    e_fase = e_bob * por_fase
    e_linea = e_fase * math.sqrt(3)
    v_dc = max(0.0, 1.35 * e_linea - 1.0)                                      # puente trifásico con Schottky
    vuelta_mm = 2 * (P["bobina_ventana_r"] + P["bobina_ventana_t"]) + math.pi * P["bobina_devanado"]
    largo_bob = P["vueltas"] * vuelta_mm / 1000.0
    seccion = math.pi * (P["alambre"] / 2) ** 2
    r_bob = 0.0172 * largo_bob / seccion
    r_fase = r_bob * por_fase
    p_max = 3 * e_fase ** 2 / (4 * r_fase)
    i_fase = e_fase / (2 * r_fase)
    return dict(rpm=rpm, hz=f, v_bobina=e_bob, v_fase=e_fase, v_linea=e_linea, v_dc=v_dc, r_fase=r_fase, p_max=p_max, i_fase=i_fase,
                largo_total_m=largo_bob * P["bobinas"], masa_cu_g=largo_bob * P["bobinas"] * seccion * 8.96 / 1.0 * 1.0 / 1.0 * 1e-3 * 1e3 / 1e3 * 1.0 if False else (largo_bob * P["bobinas"] * 100) * (seccion / 100) * 8.96)


# ---------------- STL ----------------
def piezas_stl(out):
    import numpy as np, trimesh
    from trimesh.creation import cylinder, box
    tf = trimesh.transformations
    def cil(d, h, z0=0.0, x=0.0, y=0.0, n=160):
        m = cylinder(radius=d / 2, height=h, sections=n); m.apply_translation((x, y, z0 + h / 2)); return m
    def caja(sx, sy, sz, x=0.0, y=0.0, z0=0.0, ang=0.0):
        m = box(extents=(sx, sy, sz)); m.apply_transform(tf.rotation_matrix(ang, (0, 0, 1))); m.apply_translation((x, y, z0 + sz / 2)); return m
    def caja_redonda(sx, sy, sz, r, x=0.0, y=0.0, z0=0.0, ang=0.0):
        # rectángulo con esquinas redondeadas: unión de dos cajas y cuatro cilindros
        partes = [box(extents=(sx - 2 * r, sy, sz)), box(extents=(sx, sy - 2 * r, sz))]
        for sx_ in (-1, 1):
            for sy_ in (-1, 1):
                c = cylinder(radius=r, height=sz, sections=40); c.apply_translation((sx_ * (sx / 2 - r), sy_ * (sy / 2 - r), 0)); partes.append(c)
        m = trimesh.boolean.union(partes, engine="manifold"); m.apply_transform(tf.rotation_matrix(ang, (0, 0, 1))); m.apply_translation((x, y, z0 + sz / 2)); return m
    def hexa(llave, h, z0=0.0):
        r = llave / math.sqrt(3); m = cylinder(radius=r, height=h, sections=6); m.apply_translation((0, 0, z0 + h / 2)); return m
    def resta(base, herr):
        return trimesh.boolean.difference([base] + herr, engine="manifold")
    def polar(r, i, n):
        a = 2 * math.pi * i / n; return r * math.cos(a), r * math.sin(a), a

    res = {}
    # ---- rotor: disco con bolsillos para imanes (cara z = rotor_esp hacia el estator), agujero de eje y hexágono para tuerca atrás
    rotor = cil(P["rotor_diam"], P["rotor_esp"])
    herr = [cil(P["eje"] + P["eje_holgura"] * 2, P["rotor_esp"] + 2, -1), hexa(P["tuerca_m8_llave"] + 0.4, P["tuerca_m8_alto"] + 0.3, -0.1)]
    for i in range(P["imanes"]):
        x, y, a = polar(P["radio_medio"], i, P["imanes"])
        herr.append(caja(P["iman_largo"] + P["bolsillo_holgura"], P["iman_ancho"] + P["bolsillo_holgura"], P["bolsillo_prof"] + 1, x, y, P["rotor_esp"] - P["bolsillo_prof"], a))
    # marca de polaridad: muesca en el borde junto al imán 0 (norte hacia el estator)
    herr.append(caja(6, 3, 2, P["rotor_diam"] / 2 - 2, 0, P["rotor_esp"] - 2))
    res["rotor"] = resta(rotor, herr)
    # ---- estator: disco con 9 bolsillos pasantes con piso, canales para los cables hacia el centro, cubo con dos rodamientos, 4 orejas
    est = cil(P["estator_diam"], P["estator_esp"])
    cubo = cil(P["cubo_od"], P["cubo_largo"], P["estator_esp"] - P["cubo_largo"])          # el cubo sobresale hacia atrás (z negativo)
    orejas = []
    for i in range(P["orejas"]):
        x, y, a = polar(P["estator_diam"] / 2 + 6, i, P["orejas"])
        o = cil(16, P["estator_esp"], 0, x, y, 40); orejas.append(o)
    est = trimesh.boolean.union([est, cubo] + orejas, engine="manifold")
    herr = []
    for i in range(P["orejas"]):
        x, y, a = polar(P["estator_diam"] / 2 + 6, i, P["orejas"]); herr.append(cil(P["oreja_agujero"], P["estator_esp"] + 2, -1, x, y, 30))
    for i in range(P["bobinas"]):
        x, y, a = polar(P["radio_medio"], i, P["bobinas"])
        herr.append(caja_redonda(P["bobina_ext_r"] + 0.6, P["bobina_ext_t"] + 0.6, P["bobina_alto"] + 1, 5.0, x, y, P["piso_bobina"], a))
        # canal para los dos cables de la bobina: desde la ventana hacia el cubo, por la cara trasera
        r0 = P["radio_medio"] - P["bobina_ext_r"] / 2 - 1; r1 = P["cubo_od"] / 2 + 2
        herr.append(caja(r0 - r1, P["canal_ancho"], P["canal_prof"] + 0.01, (r0 + r1) / 2 * math.cos(a), (r0 + r1) / 2 * math.sin(a), -0.005, a))
    # agujero del eje a través del cubo, asientos de rodamientos en los dos extremos del cubo, tope en el medio
    z_cubo0 = P["estator_esp"] - P["cubo_largo"]
    herr.append(cil(P["rodamiento_od"] - 3, P["cubo_largo"] + 2, z_cubo0 - 1))
    herr.append(cil(P["rodamiento_od"] + 0.2, P["rodamiento_alto"] + 0.2, P["estator_esp"] - P["rodamiento_alto"] - 0.2 + 0.2))
    herr.append(cil(P["rodamiento_od"] + 0.2, P["rodamiento_alto"] + 0.2, z_cubo0 - 0.01))
    # salida de los tres cables: agujero en el canal de la bobina 0 hacia atrás, al lado del cubo
    herr.append(cil(5, P["estator_esp"] + 2, -1, P["cubo_od"] / 2 + 5, 0))
    res["estator"] = resta(est, herr)
    # ---- separadores de entrehierro
    for e in (1.0, 1.5, 2.0):
        s = resta(cil(16, e, 0), [cil(P["eje"] + 0.4, e + 2, -1)]); res[f"separador_{e:.1f}mm".replace(".", "_")] = s
    # ---- bobinador: núcleo con la ventana interior de la bobina y dos mejillas, todo con agujero M8
    nucleo = resta(caja(P["bobina_ventana_r"] - 0.2, P["bobina_ventana_t"] - 0.2, P["bobina_alto"]), [cil(P["eje"] + 0.4, P["bobina_alto"] + 2, -1)])
    res["bobinador_nucleo"] = nucleo
    mejilla = resta(caja_redonda(P["bobina_ext_r"] + 6, P["bobina_ext_t"] + 6, 3.0, 4), [cil(P["eje"] + 0.4, 5, -1), caja(3, 6, 5, (P["bobina_ext_r"] + 6) / 2 - 1.5, 0, -1)])  # ranura para pasar la punta
    res["bobinador_mejilla_x2"] = mejilla
    # ---- plantilla de imán: pieza de prueba para verificar el ajuste del bolsillo antes de imprimir el rotor entero
    res["prueba_bolsillo"] = resta(caja(P["iman_largo"] + 10, P["iman_ancho"] + 10, P["rotor_esp"]), [caja(P["iman_largo"] + P["bolsillo_holgura"], P["iman_ancho"] + P["bolsillo_holgura"], P["bolsillo_prof"] + 1, 0, 0, P["rotor_esp"] - P["bolsillo_prof"])])
    os.makedirs(out, exist_ok=True)
    info = {}
    for nombre, m in res.items():
        ok = m.is_watertight and m.is_winding_consistent
        m.export(os.path.join(out, nombre + ".stl"))
        info[nombre] = dict(watertight=bool(ok), volumen_cm3=round(float(m.volume) / 1000, 1), caras=len(m.faces), bbox_mm=[round(float(v), 1) for v in (m.bounds[1] - m.bounds[0])])
        print(f"  {nombre:24s} {'OK ' if ok else 'REVISAR'} {info[nombre]['volumen_cm3']:7.1f} cm³  {info[nombre]['bbox_mm']}")
    return info


# ---------------- planos ----------------
def planos(out):
    import matplotlib; matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Circle, Rectangle, FancyBboxPatch, Polygon
    os.makedirs(out, exist_ok=True)
    def base(titulo, lim):
        fig, ax = plt.subplots(figsize=(7, 7), dpi=150); ax.set_aspect("equal"); ax.set_xlim(-lim, lim); ax.set_ylim(-lim, lim)
        ax.set_title(titulo, fontsize=12, weight="bold"); ax.grid(True, alpha=.25); ax.set_xlabel("mm"); return fig, ax
    def rect_rot(ax, cx, cy, sx, sy, ang, **kw):
        c, s = math.cos(ang), math.sin(ang); pts = []
        for dx, dy in ((-sx / 2, -sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, sy / 2)):
            pts.append((cx + dx * c - dy * s, cy + dx * s + dy * c))
        ax.add_patch(Polygon(pts, closed=True, **kw))
    # rotor
    fig, ax = base(f"Rotor (gira): {P['imanes']} imanes {P['iman_largo']:.0f}x{P['iman_ancho']:.0f}x{P['iman_alto']:.0f} mm, N-S alternados · disco Ø{P['rotor_diam']:.0f} x {P['rotor_esp']:.0f} mm", P["rotor_diam"] / 2 + 12)
    ax.add_patch(Circle((0, 0), P["rotor_diam"] / 2, fill=False, lw=2)); ax.add_patch(Circle((0, 0), P["eje"] / 2, fill=False, lw=1.5))
    for i in range(P["imanes"]):
        a = 2 * math.pi * i / P["imanes"]; x, y = P["radio_medio"] * math.cos(a), P["radio_medio"] * math.sin(a)
        rect_rot(ax, x, y, P["iman_largo"], P["iman_ancho"], a, facecolor="#d33" if i % 2 == 0 else "#36c", alpha=.8, edgecolor="k")
        ax.text(x * 1.0, y * 1.0, "N" if i % 2 == 0 else "S", ha="center", va="center", color="w", weight="bold")
    ax.add_patch(Circle((0, 0), P["radio_medio"], fill=False, ls="--", lw=.8, color="gray")); ax.text(2, P["radio_medio"] + 3, f"r medio = {P['radio_medio']:.1f}", color="gray")
    ax.text(0, -P["rotor_diam"] / 2 - 8, "Cara que mira al estator. Rojo = norte hacia el estator, azul = sur. Detrás: chapa de acero de 2 mm (opcional, suma ~30 % de flujo)", ha="center", fontsize=8)
    fig.savefig(os.path.join(out, "rotor.png"), bbox_inches="tight"); plt.close(fig)
    # estator
    fig, ax = base(f"Estator (fijo): {P['bobinas']} bobinas de {P['vueltas']} vueltas, alambre {P['alambre']} mm, 3 fases · disco Ø{P['estator_diam']:.0f} x {P['estator_esp']:.0f} mm", P["estator_diam"] / 2 + 30)
    ax.add_patch(Circle((0, 0), P["estator_diam"] / 2, fill=False, lw=2)); ax.add_patch(Circle((0, 0), P["cubo_od"] / 2, fill=False, lw=1.5)); ax.add_patch(Circle((0, 0), P["rodamiento_od"] / 2, fill=False, lw=1, ls="--"))
    col = {0: "#e6a500", 1: "#2a9d8f", 2: "#9b5de5"}; fase = "ABC"
    for i in range(P["bobinas"]):
        a = 2 * math.pi * i / P["bobinas"]; x, y = P["radio_medio"] * math.cos(a), P["radio_medio"] * math.sin(a)
        rect_rot(ax, x, y, P["bobina_ext_r"], P["bobina_ext_t"], a, facecolor=col[i % 3], alpha=.55, edgecolor="k")
        rect_rot(ax, x, y, P["bobina_ventana_r"], P["bobina_ventana_t"], a, facecolor="white", edgecolor="k")
        ax.text(x, y, f"{i + 1}\n{fase[i % 3]}", ha="center", va="center", fontsize=9, weight="bold")
    for i in range(P["orejas"]):
        a = 2 * math.pi * i / P["orejas"]; x, y = (P["estator_diam"] / 2 + 6) * math.cos(a), (P["estator_diam"] / 2 + 6) * math.sin(a)
        ax.add_patch(Circle((x, y), 8, fill=False, lw=1)); ax.add_patch(Circle((x, y), P["oreja_agujero"] / 2, fill=False, lw=1))
    ax.text(0, -P["estator_diam"] / 2 - 24, "Misma letra = misma fase, en serie y bobinadas en el mismo sentido (1→4→7, 2→5→8, 3→6→9). Los finales de A, B y C se unen en un punto (estrella); los principios salen al rectificador.", ha="center", fontsize=7.5, wrap=True)
    fig.savefig(os.path.join(out, "estator.png"), bbox_inches="tight"); plt.close(fig)
    # corte
    fig, ax = plt.subplots(figsize=(8, 4.2), dpi=150); ax.set_aspect("equal"); ax.axis("off"); ax.set_title("Corte por el eje (mm): estator fijo con los rodamientos, rotor sobre el eje, entrehierro ajustable", fontsize=11, weight="bold")
    R = P["estator_diam"] / 2; z0 = 0
    ax.add_patch(Rectangle((-R, z0), 2 * R, P["estator_esp"], facecolor="#cfd8dc", edgecolor="k"))                       # estator
    ax.add_patch(Rectangle((-P["cubo_od"] / 2, z0 + P["estator_esp"] - P["cubo_largo"]), P["cubo_od"], P["cubo_largo"], facecolor="#cfd8dc", edgecolor="k"))
    for s in (-1, 1):
        ax.add_patch(Rectangle((s * P["radio_medio"] - P["bobina_ext_r"] / 2, z0 + P["piso_bobina"]), P["bobina_ext_r"], P["bobina_alto"], facecolor="#e6a500", edgecolor="k"))
        ax.text(s * P["radio_medio"], z0 + P["estator_esp"] / 2 + 0.5, "bobina", ha="center", va="center", fontsize=7)
    zr = z0 + P["estator_esp"] + P["entrehierro"]
    ax.add_patch(Rectangle((-P["rotor_diam"] / 2, zr), P["rotor_diam"], P["rotor_esp"], facecolor="#b0bec5", edgecolor="k"))        # rotor
    for s in (-1, 1):
        ax.add_patch(Rectangle((s * P["radio_medio"] - P["iman_largo"] / 2, zr), P["iman_largo"], P["iman_alto"], facecolor="#d33" if s > 0 else "#36c", edgecolor="k"))
        ax.text(s * P["radio_medio"], zr + P["iman_alto"] / 2, "imán", ha="center", va="center", fontsize=7, color="w")
    ax.add_patch(Rectangle((-P["rotor_diam"] / 2, zr + P["rotor_esp"]), P["rotor_diam"], 2, facecolor="#555", edgecolor="k")); ax.text(P["rotor_diam"] / 2 + 3, zr + P["rotor_esp"] + 1, "chapa de acero 2 mm (opcional)", fontsize=7, va="center")
    ax.add_patch(Rectangle((-P["eje"] / 2, z0 - 20), P["eje"], P["estator_esp"] + P["entrehierro"] + P["rotor_esp"] + 40, facecolor="#888", edgecolor="k"))  # eje
    for zz in (z0 + P["estator_esp"] - P["rodamiento_alto"], z0 + P["estator_esp"] - P["cubo_largo"]):
        for s in (-1, 1):
            ax.add_patch(Rectangle((s * P["eje"] / 2 if s > 0 else -P["rodamiento_od"] / 2, zz), (P["rodamiento_od"] - P["eje"]) / 2, P["rodamiento_alto"], facecolor="#fff", edgecolor="k", hatch="//"))
    ax.annotate("", (P["rotor_diam"] / 2 + 10, z0 + P["estator_esp"]), (P["rotor_diam"] / 2 + 10, zr), arrowprops=dict(arrowstyle="<->")); ax.text(P["rotor_diam"] / 2 + 12, zr - P["entrehierro"] / 2, f"entrehierro {P['entrehierro']} mm (separador)", fontsize=7, va="center")
    ax.text(0, z0 - 26, "El eje lo mueve lo que vos quieras (palas, bicicleta, turbina de agua): se acopla a la rosca M8 del extremo. El estator se fija al bastidor por las 4 orejas.", ha="center", fontsize=8)
    ax.text(-R, zr + P["rotor_esp"] + 8, f"rotor Ø{P['rotor_diam']:.0f}", fontsize=8); ax.text(-R, z0 - 6, f"estator Ø{P['estator_diam']:.0f}", fontsize=8)
    ax.set_xlim(-R - 10, R + 60); ax.set_ylim(z0 - 32, zr + P["rotor_esp"] + 16)
    fig.savefig(os.path.join(out, "corte.png"), bbox_inches="tight"); plt.close(fig)
    # curva rpm
    rpms = list(range(100, 1301, 50)); e = [electrico(r) for r in rpms]
    fig, ax1 = plt.subplots(figsize=(7, 4), dpi=150); ax1.plot(rpms, [x["v_dc"] for x in e], lw=2, color="#2a9d8f", label="tensión continua sin carga (V)")
    ax1.set_xlabel("rpm del rotor"); ax1.set_ylabel("V", color="#2a9d8f"); ax1.grid(alpha=.3); ax2 = ax1.twinx(); ax2.plot(rpms, [x["p_max"] for x in e], lw=2, color="#e76f51", label="potencia máxima aprox. (W)"); ax2.set_ylabel("W", color="#e76f51")
    for r, t in ((80, "manivela"), (300, "manivela con\nmultiplicación"), (500, "molino 1 m\nviento 6 m/s"), (800, "bicicleta\nen rodillo")): ax1.axvline(r, color="gray", ls=":", lw=.8); ax1.text(r, ax1.get_ylim()[1] * .9, t, fontsize=7, ha="center", color="gray")
    ax1.axhline(7, color="#aaa", ls="--", lw=.8); ax1.text(105, 7.5, "mínimo para el módulo USB de 5 V", fontsize=7, color="#777")
    ax1.set_title("Qué da el generador según a qué velocidad lo muevas (estimación ±25 %)", fontsize=10, weight="bold")
    fig.savefig(os.path.join(out, "curva-rpm.png"), bbox_inches="tight"); plt.close(fig)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--sin-stl", action="store_true"); ap.add_argument("--json", action="store_true"); a = ap.parse_args()
    avisos, vmax, paso_bob, paso_iman = chequeos()
    print(f"Ventana de bobina {P['bobina_ventana_r']:.1f}x{P['bobina_ventana_t']:.1f} mm, exterior {P['bobina_ext_r']:.1f}x{P['bobina_ext_t']:.1f} mm, alto {P['bobina_alto']:.1f} mm; paso entre bobinas {paso_bob:.1f} mm, entre imanes {paso_iman:.1f} mm; vueltas máximas ≈ {vmax:.0f}")
    for av in avisos: print("AVISO:", av)
    print(f"{'rpm':>5} {'Hz':>5} {'V bobina':>9} {'V fase':>7} {'V línea':>8} {'V cc':>6} {'W máx':>6} {'A fase':>7}")
    for r in (100, 200, 300, 400, 500, 600, 800, 1000, 1200):
        e = electrico(r); print(f"{r:5d} {e['hz']:5.0f} {e['v_bobina']:9.2f} {e['v_fase']:7.1f} {e['v_linea']:8.1f} {e['v_dc']:6.1f} {e['p_max']:6.1f} {e['i_fase']:7.2f}")
    e = electrico(300); print(f"Cobre: {e['largo_total_m']:.0f} m, {e['masa_cu_g']:.0f} g; resistencia por fase {e['r_fase']:.2f} Ω")
    planos(os.path.join(AQUI, "planos")); print("Planos en planos/")
    info = None
    if not a.sin_stl:
        print("Piezas STL:"); info = piezas_stl(os.path.join(AQUI, "stl"))
    if a.json: print(json.dumps(dict(parametros=P, stl=info), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
