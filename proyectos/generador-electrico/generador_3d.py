#!/usr/bin/env python3
"""Genera las piezas imprimibles (STL) y los planos (PNG) del generador de flujo axial de dos discos:
rotor con imanes (gira) y estator con bobinas (fijo). Todo sale de los parámetros de abajo: si cambiás el imán,
la cantidad de polos o el alambre, se regeneran las piezas, los planos y la tabla de rendimiento.
Versión 2 (09/11/2026): correcciones de la revisión de física y mecánica (cubo separado, chapa de acero como parte
del diseño, canales de cables que llegan, tubo entre rulemanes, separadores de Ø12, tensión con carga).

Uso: python3 generador_3d.py            -> escribe stl/*.stl y planos/*.png e imprime la tabla
     python3 generador_3d.py --sin-stl  -> solo planos y tabla (no hace falta trimesh)
Necesita: pip install numpy trimesh manifold3d matplotlib"""
import argparse, json, math, os

# ---------------- parámetros del diseño (mm) ----------------
P = dict(
    imanes=12, iman_largo=30.0, iman_ancho=10.0, iman_alto=5.0,     # bloques N52 30x10x5, lado largo radial
    bobinas=9, vueltas=110, alambre=0.5,                            # 3 fases: 3 bobinas por fase
    radio_medio=62.5,                                               # centro de imanes y bobinas
    rotor_diam=170.0, rotor_esp=5.3, bolsillo_holgura=0.3,          # bolsillos pasantes: el imán se pega sobre la chapa de acero
    chapa_esp=2.0,                                                  # chapa de acero atrás del rotor (parte del diseño, no opcional)
    estator_diam=190.0, estator_esp=9.0, piso_bobina=0.8,
    bobina_ventana_holgura=0.6, bobina_devanado=7.0, llenado=0.60,  # ventana = imán + holgura; devanado por lado; llenado a mano
    eje=8.0, eje_holgura=0.2,
    rodamiento_od=22.0, rodamiento_alto=7.0, rodamiento_id_cara=12.0,   # 608: Ø22 x 7, la pista interior llega hasta Ø12
    cubo_od=34.0, cubo_brida_od=50.0, cubo_brida_esp=3.0, espigo_largo=9.0, tubo_interior=30.0,   # tubo = 3 separadores de skate de 10 mm
    tornillos_brida=3, tornillo_brida_diam=3.4, tornillo_brida_circulo=42.0,
    entrehierro=1.5, orejas=4, oreja_agujero=4.5, canal_ancho=2.2, canal_prof=2.2, anillo_r0=27.0, anillo_r1=31.0,
    B_tesla=0.25,                                                   # campo medio en la bobina con la chapa pegada al imán (0,16 sin chapa)
    i_sostenida=0.8,                                                # A por fase que aguanta el devanado encapsulado (≈4 A/mm²)
)
P["bobina_ventana_r"] = P["iman_largo"] + P["bobina_ventana_holgura"]
P["bobina_ventana_t"] = P["iman_ancho"] + P["bobina_ventana_holgura"]
P["bobina_ext_r"] = P["bobina_ventana_r"] + 2 * P["bobina_devanado"]
P["bobina_ext_t"] = P["bobina_ventana_t"] + 2 * P["bobina_devanado"]
P["bobina_alto"] = P["estator_esp"] - P["piso_bobina"]
P["bolsillo_prof"] = P["rotor_esp"]                                 # pasante
# cubo: espigo dentro del disco (z 0..9), brida en la cara trasera (z -3..0), cuerpo hacia atrás
P["cubo_largo"] = P["espigo_largo"] + P["cubo_brida_esp"] + (P["tubo_interior"] + 2 * P["rodamiento_alto"] - P["espigo_largo"] + P["cubo_brida_esp"]) if False else None
AQUI = os.path.dirname(os.path.abspath(__file__))


def geometria_cubo():
    """Posiciones en z (z=0 cara trasera del estator, z=estator_esp cara de las bobinas)."""
    z_frente = P["estator_esp"]                                     # cara delantera del espigo = cara del estator
    asiento_del = (z_frente - P["rodamiento_alto"] - 0.2, z_frente)  # rulemán delantero, a ras del frente
    cara_int_del = asiento_del[0] + 0.2                               # cara interior de la pista interior delantera (aprox.)
    cara_int_tras = cara_int_del - P["tubo_interior"]                 # el tubo separa las dos pistas interiores
    asiento_tras = (cara_int_tras - P["rodamiento_alto"] - 0.2, cara_int_tras)
    z_fin = asiento_tras[0]                                           # extremo trasero del cubo
    return dict(z_frente=z_frente, asiento_del=asiento_del, asiento_tras=asiento_tras, z_fin=z_fin,
                centro_del=(asiento_del[0] + asiento_del[1]) / 2, centro_tras=(asiento_tras[0] + asiento_tras[1]) / 2)


def distancia_vecinos(r_medio, n, largo_radial, ancho_tang):
    """Distancia mínima real entre dos rectángulos vecinos puestos en círculo (con shapely); si no está, cota por las esquinas interiores."""
    try:
        from shapely.geometry import Polygon
        from shapely import affinity
        def rect(i):
            a = 360.0 * i / n; p = Polygon([(-largo_radial / 2, -ancho_tang / 2), (largo_radial / 2, -ancho_tang / 2), (largo_radial / 2, ancho_tang / 2), (-largo_radial / 2, ancho_tang / 2)])
            p = affinity.translate(p, r_medio, 0); return affinity.rotate(p, a, origin=(0, 0))
        return rect(0).distance(rect(1))
    except ImportError:
        r_in = r_medio - largo_radial / 2
        return 2 * r_in * math.sin(math.pi / n) - ancho_tang / math.cos(math.pi / n)


def chequeos():
    avisos = []
    n = P["bobinas"]; r_in = P["radio_medio"] - P["bobina_ext_r"] / 2
    d_bob = distancia_vecinos(P["radio_medio"], n, P["bobina_ext_r"] + 0.6, P["bobina_ext_t"] + 0.6)   # entre bolsillos vecinos (pared de PLA)
    if d_bob < 3: avisos.append(f"Pared de PLA entre bolsillos de bobinas vecinas de {d_bob:.1f} mm (mínimo 3).")
    m = P["imanes"]
    d_im = distancia_vecinos(P["radio_medio"], m, P["iman_largo"] + P["bolsillo_holgura"], P["iman_ancho"] + P["bolsillo_holgura"])
    if d_im < 3: avisos.append(f"Pared de PLA entre bolsillos de imanes vecinos de {d_im:.1f} mm (mínimo 3).")
    if P["radio_medio"] + P["iman_largo"] / 2 + 5 > P["rotor_diam"] / 2: avisos.append("El rotor es chico para los imanes: agrandá rotor_diam.")
    if P["radio_medio"] + P["bobina_ext_r"] / 2 + 8 > P["estator_diam"] / 2: avisos.append("El estator es chico para las bobinas: agrandá estator_diam.")
    if r_in < P["anillo_r1"] + 6: avisos.append("Las bobinas chocan con el canal anular de cables / la brida del cubo.")
    seccion_dev = P["bobina_devanado"] * P["bobina_alto"]
    vueltas_max = P["llenado"] * seccion_dev / ((P["alambre"] + 0.05) ** 2)
    if P["vueltas"] > vueltas_max: avisos.append(f"No entran {P['vueltas']} vueltas: máximo ≈ {vueltas_max:.0f} con alambre de {P['alambre']} mm en {P['bobina_devanado']}x{P['bobina_alto']:.1f} mm y {P['llenado']:.0%} de llenado.")
    if P["imanes"] % 2 or P["bobinas"] % 3: avisos.append("Imanes pares y bobinas múltiplo de 3 para tres fases.")
    if P["rotor_esp"] > P["iman_alto"] + 0.5 or P["rotor_esp"] < P["iman_alto"]: avisos.append("rotor_esp conviene entre iman_alto y iman_alto + 0,5 (bolsillo pasante, imán apenas hundido).")
    return avisos, vueltas_max, d_bob, d_im


def electrico(rpm, i_carga=None):
    pares = P["imanes"] // 2
    f = pares * rpm / 60.0
    flujo = P["B_tesla"] * P["iman_largo"] * P["iman_ancho"] * 1e-6
    e_bob = 4.44 * P["vueltas"] * f * flujo
    por_fase = P["bobinas"] // 3
    e_fase = e_bob * por_fase
    e_linea = e_fase * math.sqrt(3)
    v_dc0 = max(0.0, math.sqrt(2) * e_linea - 1.0)                              # sin carga, con capacitor: va al pico menos dos Schottky
    vuelta_mm = 2 * (P["bobina_ventana_r"] + P["bobina_ventana_t"]) + math.pi * P["bobina_devanado"]
    largo_bob = P["vueltas"] * vuelta_mm / 1000.0
    seccion = math.pi * (P["alambre"] / 2) ** 2
    r_bob = 0.0172 * largo_bob / seccion
    r_fase = r_bob * por_fase
    i_max = e_fase / (2 * r_fase)
    p_max = 3 * e_fase ** 2 / (4 * r_fase)
    i_s = min(P["i_sostenida"], i_max)
    p_sost = 3 * (e_fase - r_fase * i_s) * i_s                                   # carga resistiva a corriente sostenible
    v_dc_05 = max(0.0, v_dc0 - 2 * r_fase * 0.5)                                 # continua con 0,5 A (dos fases conducen en serie)
    out = dict(rpm=rpm, hz=f, v_bobina=e_bob, v_fase=e_fase, v_linea=e_linea, v_dc0=v_dc0, v_dc_05=v_dc_05, r_fase=r_fase, r_bobina=r_bob,
               p_max=p_max, i_max=i_max, p_sost=p_sost, i_sost=i_s, densidad_sost=i_s / seccion,
               largo_total_m=largo_bob * P["bobinas"], masa_cu_g=(largo_bob * P["bobinas"] * 100) * (seccion / 100) * 8.96)
    if i_carga is not None: out["v_dc_carga"] = max(0.0, v_dc0 - 2 * r_fase * i_carga)
    return out


def rpm_para(v_objetivo, i_carga):
    """Primeras rpm (de a 10) en que la continua con esa corriente llega a v_objetivo."""
    for r in range(50, 3000, 10):
        if electrico(r, i_carga)["v_dc_carga"] >= v_objetivo: return r
    return None


# ---------------- STL ----------------
def piezas_stl(out):
    import trimesh
    from trimesh.creation import cylinder, box
    tf = trimesh.transformations
    def cil(d, h, z0=0.0, x=0.0, y=0.0, n=160):
        m = cylinder(radius=d / 2, height=h, sections=n); m.apply_translation((x, y, z0 + h / 2)); return m
    def caja(sx, sy, sz, x=0.0, y=0.0, z0=0.0, ang=0.0):
        m = box(extents=(sx, sy, sz)); m.apply_transform(tf.rotation_matrix(ang, (0, 0, 1))); m.apply_translation((x, y, z0 + sz / 2)); return m
    def caja_redonda(sx, sy, sz, r, x=0.0, y=0.0, z0=0.0, ang=0.0):
        partes = [box(extents=(sx - 2 * r, sy, sz)), box(extents=(sx, sy - 2 * r, sz))]
        for sx_ in (-1, 1):
            for sy_ in (-1, 1):
                c = cylinder(radius=r, height=sz, sections=40); c.apply_translation((sx_ * (sx / 2 - r), sy_ * (sy / 2 - r), 0)); partes.append(c)
        m = trimesh.boolean.union(partes, engine="manifold"); m.apply_transform(tf.rotation_matrix(ang, (0, 0, 1))); m.apply_translation((x, y, z0 + sz / 2)); return m
    def anillo(d_ext, d_int, h, z0=0.0):
        return trimesh.boolean.difference([cil(d_ext, h, z0), cil(d_int, h + 2, z0 - 1)], engine="manifold")
    def resta(base, herr): return trimesh.boolean.difference([base] + herr, engine="manifold")
    def polar(r, i, n):
        a = 2 * math.pi * i / n; return r * math.cos(a), r * math.sin(a), a
    G = geometria_cubo(); res = {}
    # ---- rotor: disco fino con bolsillos pasantes (el imán apoya en la chapa de acero pegada atrás); agujero de eje; muesca de polaridad
    rotor = cil(P["rotor_diam"], P["rotor_esp"])
    herr = [cil(P["eje"] + P["eje_holgura"] * 2, P["rotor_esp"] + 2, -1)]
    for i in range(P["imanes"]):
        x, y, a = polar(P["radio_medio"], i, P["imanes"])
        herr.append(caja(P["iman_largo"] + P["bolsillo_holgura"], P["iman_ancho"] + P["bolsillo_holgura"], P["rotor_esp"] + 2, x, y, -1, a))
    herr.append(caja(6, 3, 2, P["rotor_diam"] / 2 - 2, 0, P["rotor_esp"] - 2))
    res["rotor"] = resta(rotor, herr)
    # ---- estator: disco plano con bolsillos con piso, agujero central para el espigo del cubo, agujeros de la brida,
    #      canales radiales que entran 2 mm en cada bolsillo y canal anular fuera de la brida, 4 orejas. Se imprime plano, sin soportes.
    est = cil(P["estator_diam"], P["estator_esp"])
    orejas = []
    for i in range(P["orejas"]):
        x, y, a = polar(P["estator_diam"] / 2 + 6, i, P["orejas"]); orejas.append(cil(16, P["estator_esp"], 0, x, y, 40))
    est = trimesh.boolean.union([est] + orejas, engine="manifold")
    herr = [cil(P["cubo_od"] + 0.4, P["estator_esp"] + 2, -1)]
    for i in range(P["orejas"]):
        x, y, a = polar(P["estator_diam"] / 2 + 6, i, P["orejas"]); herr.append(cil(P["oreja_agujero"], P["estator_esp"] + 2, -1, x, y, 30))
    for i in range(P["tornillos_brida"]):
        x, y, a = polar(P["tornillo_brida_circulo"] / 2, i, P["tornillos_brida"]); herr.append(cil(P["tornillo_brida_diam"], P["estator_esp"] + 2, -1, x, y, 30))
    for i in range(P["bobinas"]):
        x, y, a = polar(P["radio_medio"], i, P["bobinas"])
        herr.append(caja_redonda(P["bobina_ext_r"] + 0.6, P["bobina_ext_t"] + 0.6, P["bobina_alto"] + 1, 5.0, x, y, P["piso_bobina"], a))
        r0 = P["radio_medio"] - (P["bobina_ext_r"] + 0.6) / 2 + 2.0        # entra 2 mm en el bolsillo: ahí el piso queda abierto y bajan los alambres
        r1 = P["anillo_r0"] - 0.5
        herr.append(caja(r0 - r1, P["canal_ancho"], P["canal_prof"] + 0.01, (r0 + r1) / 2 * math.cos(a), (r0 + r1) / 2 * math.sin(a), -0.005, a))
    herr.append(anillo(2 * P["anillo_r1"], 2 * P["anillo_r0"], P["canal_prof"] + 0.01, -0.005))                # canal anular para unir las bobinas
    res["estator"] = resta(est, herr)
    # ---- cubo: pieza aparte, se imprime parado. Espigo que entra en el disco, brida con 3 agujeros, cuerpo hacia atrás con dos asientos y topes.
    z_fin = G["z_fin"]
    cubo = trimesh.boolean.union([cil(P["cubo_od"], G["z_frente"] - z_fin, z_fin), cil(P["cubo_brida_od"], P["cubo_brida_esp"], -P["cubo_brida_esp"])], engine="manifold")
    herr = [cil(P["rodamiento_od"] - 3, G["z_frente"] - z_fin + 2, z_fin - 1),
            cil(P["rodamiento_od"] + 0.2, G["asiento_del"][1] - G["asiento_del"][0] + 1, G["asiento_del"][0]),
            cil(P["rodamiento_od"] + 0.2, G["asiento_tras"][1] - G["asiento_tras"][0] + 1, G["asiento_tras"][0] - 1)]
    for i in range(P["tornillos_brida"]):
        x, y, a = polar(P["tornillo_brida_circulo"] / 2, i, P["tornillos_brida"]); herr.append(cil(P["tornillo_brida_diam"] - 0.6, P["cubo_brida_esp"] + 2, -P["cubo_brida_esp"] - 1, x, y, 30))   # el tornillo rosca en el PLA
    res["cubo"] = resta(cubo, herr)
    # ---- separadores de entrehierro (apoyan solo en la pista interior: Ø12) y tubo interior entre pistas (si no hay separadores de skate)
    for e in (1.0, 1.5, 2.0):
        res[f"separador_{e:.1f}mm".replace(".", "_")] = anillo(P["rodamiento_id_cara"], P["eje"] + 0.4, e)
    res["tubo_interior_30mm"] = anillo(P["rodamiento_id_cara"], P["eje"] + 0.4, P["tubo_interior"])
    # ---- bobinador: núcleo con la ventana interior y dos mejillas con ranura para la punta (la ranura va hacia el cubo al montar la bobina)
    res["bobinador_nucleo"] = resta(caja(P["bobina_ventana_r"] - 0.2, P["bobina_ventana_t"] - 0.2, P["bobina_alto"]), [cil(P["eje"] + 0.4, P["bobina_alto"] + 2, -1)])
    res["bobinador_mejilla_x2"] = resta(caja_redonda(P["bobina_ext_r"] + 6, P["bobina_ext_t"] + 6, 3.0, 4), [cil(P["eje"] + 0.4, 5, -1), caja(3, 6, 5, (P["bobina_ext_r"] + 6) / 2 - 1.5, 0, -1)])
    # ---- prueba de bolsillo: trozo del rotor con un bolsillo pasante, para probar el ajuste del imán
    res["prueba_bolsillo"] = resta(caja(P["iman_largo"] + 10, P["iman_ancho"] + 10, P["rotor_esp"]), [caja(P["iman_largo"] + P["bolsillo_holgura"], P["iman_ancho"] + P["bolsillo_holgura"], P["rotor_esp"] + 2, 0, 0, -1)])
    os.makedirs(out, exist_ok=True); info = {}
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
    from matplotlib.patches import Circle, Rectangle, Polygon
    os.makedirs(out, exist_ok=True); G = geometria_cubo()
    def base(titulo, lim):
        fig, ax = plt.subplots(figsize=(7, 7), dpi=150); ax.set_aspect("equal"); ax.set_xlim(-lim, lim); ax.set_ylim(-lim, lim)
        ax.set_title(titulo, fontsize=11, weight="bold"); ax.grid(True, alpha=.25); ax.set_xlabel("mm"); return fig, ax
    def rect_rot(ax, cx, cy, sx, sy, ang, **kw):
        c, s = math.cos(ang), math.sin(ang)
        pts = [(cx + dx * c - dy * s, cy + dx * s + dy * c) for dx, dy in ((-sx / 2, -sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, sy / 2))]
        ax.add_patch(Polygon(pts, closed=True, **kw))
    fig, ax = base(f"Rotor (gira): {P['imanes']} imanes {P['iman_largo']:.0f}x{P['iman_ancho']:.0f}x{P['iman_alto']:.0f} mm N-S alternados · disco Ø{P['rotor_diam']:.0f} x {P['rotor_esp']:.1f} mm sobre chapa de acero de {P['chapa_esp']:.0f} mm", P["rotor_diam"] / 2 + 12)
    ax.add_patch(Circle((0, 0), P["rotor_diam"] / 2, fill=False, lw=2)); ax.add_patch(Circle((0, 0), P["eje"] / 2, fill=False, lw=1.5))
    for i in range(P["imanes"]):
        a = 2 * math.pi * i / P["imanes"]; x, y = P["radio_medio"] * math.cos(a), P["radio_medio"] * math.sin(a)
        rect_rot(ax, x, y, P["iman_largo"], P["iman_ancho"], a, facecolor="#d33" if i % 2 == 0 else "#36c", alpha=.8, edgecolor="k")
        ax.text(x, y, "N" if i % 2 == 0 else "S", ha="center", va="center", color="w", weight="bold")
    ax.add_patch(Circle((0, 0), P["radio_medio"], fill=False, ls="--", lw=.8, color="gray")); ax.text(2, P["radio_medio"] + 3, f"r medio = {P['radio_medio']:.1f}", color="gray")
    ax.text(0, -P["rotor_diam"] / 2 - 8, "Cara que mira al estator. Rojo = norte hacia el estator, azul = sur. Los bolsillos son pasantes: el imán se pega sobre la chapa de acero, que cierra el circuito magnético.", ha="center", fontsize=7.5, wrap=True)
    fig.savefig(os.path.join(out, "rotor.png"), bbox_inches="tight"); plt.close(fig)
    fig, ax = base(f"Estator (fijo): {P['bobinas']} bobinas de {P['vueltas']} vueltas, alambre {P['alambre']} mm, 3 fases · disco Ø{P['estator_diam']:.0f} x {P['estator_esp']:.0f} mm", P["estator_diam"] / 2 + 30)
    ax.add_patch(Circle((0, 0), P["estator_diam"] / 2, fill=False, lw=2)); ax.add_patch(Circle((0, 0), (P["cubo_od"] + 0.4) / 2, fill=False, lw=1.5)); ax.add_patch(Circle((0, 0), P["cubo_brida_od"] / 2, fill=False, lw=.8, ls="--"))
    ax.add_patch(Circle((0, 0), P["anillo_r0"], fill=False, lw=.8, color="#888")); ax.add_patch(Circle((0, 0), P["anillo_r1"], fill=False, lw=.8, color="#888"))
    col = {0: "#e6a500", 1: "#2a9d8f", 2: "#9b5de5"}; fase = "ABC"
    for i in range(P["bobinas"]):
        a = 2 * math.pi * i / P["bobinas"]; x, y = P["radio_medio"] * math.cos(a), P["radio_medio"] * math.sin(a)
        rect_rot(ax, x, y, P["bobina_ext_r"], P["bobina_ext_t"], a, facecolor=col[i % 3], alpha=.55, edgecolor="k")
        rect_rot(ax, x, y, P["bobina_ventana_r"], P["bobina_ventana_t"], a, facecolor="white", edgecolor="k")
        ax.text(x, y, f"{i + 1}\n{fase[i % 3]}", ha="center", va="center", fontsize=9, weight="bold")
        r0 = P["radio_medio"] - P["bobina_ext_r"] / 2 + 1.7; ax.plot([P["anillo_r1"] * math.cos(a), r0 * math.cos(a)], [P["anillo_r1"] * math.sin(a), r0 * math.sin(a)], color="#888", lw=2)
    for i in range(P["tornillos_brida"]):
        a = 2 * math.pi * i / P["tornillos_brida"]; ax.add_patch(Circle((P["tornillo_brida_circulo"] / 2 * math.cos(a), P["tornillo_brida_circulo"] / 2 * math.sin(a)), P["tornillo_brida_diam"] / 2, fill=False, lw=1))
    for i in range(P["orejas"]):
        a = 2 * math.pi * i / P["orejas"]; x, y = (P["estator_diam"] / 2 + 6) * math.cos(a), (P["estator_diam"] / 2 + 6) * math.sin(a)
        ax.add_patch(Circle((x, y), 8, fill=False, lw=1)); ax.add_patch(Circle((x, y), P["oreja_agujero"] / 2, fill=False, lw=1))
    ax.text(0, -P["estator_diam"] / 2 - 24, "Misma letra = misma fase, en serie y bobinadas en el mismo sentido (1→4→7, 2→5→8, 3→6→9). Gris: canales de la cara trasera donde van los cables, y el anillo donde se unen las fases (estrella) y salen los tres cables. En el centro, el agujero del cubo y sus 3 tornillos.", ha="center", fontsize=7, wrap=True)
    fig.savefig(os.path.join(out, "estator.png"), bbox_inches="tight"); plt.close(fig)
    # corte
    fig, ax = plt.subplots(figsize=(9, 5), dpi=150); ax.set_aspect("equal"); ax.axis("off"); ax.set_title("Corte por el eje (mm): estator plano, cubo aparte con los dos rulemanes, rotor sobre la chapa de acero, entrehierro con separador", fontsize=10, weight="bold")
    R = P["estator_diam"] / 2; z0 = 0
    ax.add_patch(Rectangle((-R, z0), 2 * R, P["estator_esp"], facecolor="#cfd8dc", edgecolor="k"))
    ax.add_patch(Rectangle((-P["cubo_od"] / 2, G["z_fin"]), P["cubo_od"], G["z_frente"] - G["z_fin"], facecolor="#90a4ae", edgecolor="k"))        # cubo
    ax.add_patch(Rectangle((-P["cubo_brida_od"] / 2, -P["cubo_brida_esp"]), P["cubo_brida_od"], P["cubo_brida_esp"], facecolor="#90a4ae", edgecolor="k"))
    for s in (-1, 1):
        ax.add_patch(Rectangle((s * P["radio_medio"] - P["bobina_ext_r"] / 2, z0 + P["piso_bobina"]), P["bobina_ext_r"], P["bobina_alto"], facecolor="#e6a500", edgecolor="k"))
        ax.text(s * P["radio_medio"], z0 + P["estator_esp"] / 2 + 0.5, "bobina", ha="center", va="center", fontsize=7)
    zr = z0 + P["estator_esp"] + P["entrehierro"]
    ax.add_patch(Rectangle((-P["rotor_diam"] / 2, zr), P["rotor_diam"], P["rotor_esp"], facecolor="#b0bec5", edgecolor="k"))
    for s in (-1, 1):
        ax.add_patch(Rectangle((s * P["radio_medio"] - P["iman_largo"] / 2, zr + P["rotor_esp"] - P["iman_alto"]), P["iman_largo"], P["iman_alto"], facecolor="#d33" if s > 0 else "#36c", edgecolor="k"))
        ax.text(s * P["radio_medio"], zr + P["rotor_esp"] / 2, "imán", ha="center", va="center", fontsize=7, color="w")
    ax.add_patch(Rectangle((-P["rotor_diam"] / 2, zr + P["rotor_esp"]), P["rotor_diam"], P["chapa_esp"], facecolor="#555", edgecolor="k")); ax.text(P["rotor_diam"] / 2 + 3, zr + P["rotor_esp"] + 1, f"chapa de acero {P['chapa_esp']:.0f} mm (la tuerca aprieta acá)", fontsize=7, va="center")
    ax.add_patch(Rectangle((-P["eje"] / 2, G["z_fin"] - 12), P["eje"], (zr + P["rotor_esp"] + 20) - (G["z_fin"] - 12), facecolor="#888", edgecolor="k"))
    for (za, zb) in (G["asiento_del"], G["asiento_tras"]):
        for s in (-1, 1):
            ax.add_patch(Rectangle((P["eje"] / 2 if s > 0 else -P["rodamiento_od"] / 2, za), (P["rodamiento_od"] - P["eje"]) / 2, zb - za, facecolor="#fff", edgecolor="k", hatch="//"))
    ax.add_patch(Rectangle((-P["rodamiento_id_cara"] / 2, G["asiento_tras"][1]), P["rodamiento_id_cara"], P["tubo_interior"], facecolor="#ffe082", edgecolor="k")); ax.text(P["rodamiento_id_cara"] / 2 + 2, G["asiento_tras"][1] + P["tubo_interior"] / 2, "tubo entre pistas interiores\n(3 separadores de skate)", fontsize=6.5, va="center")
    ax.add_patch(Rectangle((-P["rodamiento_id_cara"] / 2, z0 + P["estator_esp"]), P["rodamiento_id_cara"], P["entrehierro"], facecolor="#ffe082", edgecolor="k"))
    ax.annotate("", (P["rotor_diam"] / 2 + 10, z0 + P["estator_esp"]), (P["rotor_diam"] / 2 + 10, zr), arrowprops=dict(arrowstyle="<->")); ax.text(P["rotor_diam"] / 2 + 12, zr - P["entrehierro"] / 2, f"entrehierro {P['entrehierro']} mm (separador Ø12)", fontsize=7, va="center")
    ax.text(0, G["z_fin"] - 18, "Apriete: tuerca trasera sobre la chapa → rotor → arandela ancha → separador → pista interior → tubo → pista interior → arandela Ø12 → tuerca autofrenante, sin apretar de más. El eje es un tornillo M8 con vástago liso donde van los rulemanes.", ha="center", fontsize=7.5, wrap=True)
    ax.text(-R, zr + P["rotor_esp"] + P["chapa_esp"] + 6, f"rotor Ø{P['rotor_diam']:.0f}", fontsize=8); ax.text(-R, z0 - 6, f"estator Ø{P['estator_diam']:.0f}", fontsize=8); ax.text(P["cubo_od"] / 2 + 2, G["z_fin"] + 3, "cubo (pieza aparte,\natornillada por la brida)", fontsize=6.5)
    ax.set_xlim(-R - 10, R + 70); ax.set_ylim(G["z_fin"] - 26, zr + P["rotor_esp"] + P["chapa_esp"] + 14)
    fig.savefig(os.path.join(out, "corte.png"), bbox_inches="tight"); plt.close(fig)
    # curva rpm
    rpms = list(range(100, 1301, 50)); e = [electrico(r) for r in rpms]
    fig, ax1 = plt.subplots(figsize=(7.5, 4.2), dpi=150)
    ax1.plot(rpms, [x["v_dc0"] for x in e], lw=2, color="#2a9d8f", label="continua sin carga"); ax1.plot(rpms, [x["v_dc_05"] for x in e], lw=2, ls="--", color="#2a9d8f", label="continua con 0,5 A")
    ax1.set_xlabel("rpm del rotor"); ax1.set_ylabel("V", color="#2a9d8f"); ax1.grid(alpha=.3); ax1.legend(loc="upper left", fontsize=7)
    ax2 = ax1.twinx(); ax2.plot(rpms, [x["p_sost"] for x in e], lw=2, color="#e76f51", label="potencia sostenible (W)"); ax2.set_ylabel("W sostenibles", color="#e76f51")
    for r, t in ((300, "manivela con\nmultiplicación"), (500, "molino 1 m\nviento 6 m/s"), (800, "bicicleta\nen rodillo")): ax1.axvline(r, color="gray", ls=":", lw=.8); ax1.text(r, ax1.get_ylim()[1] * .62, t, fontsize=7, ha="center", color="gray")
    ax1.axhline(7, color="#aaa", ls="--", lw=.8); ax1.text(105, 7.5, "mínimo para el módulo USB de 5 V", fontsize=7, color="#777")
    ax1.set_title("Qué da el generador según a qué velocidad lo muevas (B = 0,25 T con chapa; ±20 %)", fontsize=10, weight="bold")
    fig.savefig(os.path.join(out, "curva-rpm.png"), bbox_inches="tight"); plt.close(fig)


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--sin-stl", action="store_true"); ap.add_argument("--json", action="store_true"); a = ap.parse_args()
    avisos, vmax, d_bob, d_im = chequeos(); G = geometria_cubo()
    print(f"Ventana de bobina {P['bobina_ventana_r']:.1f}x{P['bobina_ventana_t']:.1f} mm, exterior {P['bobina_ext_r']:.1f}x{P['bobina_ext_t']:.1f} mm, alto {P['bobina_alto']:.1f} mm; entre esquinas interiores de bobinas {d_bob:.1f} mm, de imanes {d_im:.1f} mm; vueltas máximas ≈ {vmax:.0f} ({P['llenado']:.0%} de llenado)")
    print(f"Cubo: del frente z={G['z_frente']:.1f} al fondo z={G['z_fin']:.1f} (largo {G['z_frente'] - G['z_fin']:.1f}); rulemanes centrados en z={G['centro_del']:.1f} y z={G['centro_tras']:.1f} ({G['centro_del'] - G['centro_tras']:.1f} mm entre centros)")
    for av in avisos: print("AVISO:", av)
    print(f"{'rpm':>5} {'Hz':>4} {'V bob':>6} {'V fase':>7} {'V línea':>8} {'Vcc 0A':>7} {'Vcc 0,5A':>9} {'W máx':>6} {'A máx':>6} {'W sost':>7}")
    for r in (100, 200, 300, 400, 500, 600, 800, 1000, 1200):
        e = electrico(r); print(f"{r:5d} {e['hz']:4.0f} {e['v_bobina']:6.2f} {e['v_fase']:7.1f} {e['v_linea']:8.1f} {e['v_dc0']:7.1f} {e['v_dc_05']:9.1f} {e['p_max']:6.1f} {e['i_max']:6.2f} {e['p_sost']:7.1f}")
    e = electrico(300); sec = math.pi * (P["alambre"] / 2) ** 2
    print(f"Cobre: {e['largo_total_m']:.0f} m, {e['masa_cu_g']:.0f} g; resistencia por bobina {e['r_bobina']:.2f} Ω, por fase {e['r_fase']:.2f} Ω; corriente sostenible de diseño {P['i_sostenida']:.1f} A por fase ({P['i_sostenida'] / sec:.1f} A/mm² en el cobre)")
    print(f"Umbrales con carga: USB 2,5 W (0,42 A a 7 V) desde {rpm_para(7, 0.42)} rpm; USB 5 W (0,84 A) desde {rpm_para(7, 0.84)} rpm; batería 12 V a 0,5 A (14 V) desde {rpm_para(14, 0.5)} rpm")
    planos(os.path.join(AQUI, "planos")); print("Planos en planos/")
    info = None
    if not a.sin_stl: print("Piezas STL:"); info = piezas_stl(os.path.join(AQUI, "stl"))
    if a.json: print(json.dumps(dict(parametros=P, cubo=G, stl=info), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
