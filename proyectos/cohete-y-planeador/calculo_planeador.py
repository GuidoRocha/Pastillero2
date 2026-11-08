#!/usr/bin/env python3
"""
calculo_planeador.py: calculadora chica para un planeador de vuelo libre,
lanzado a mano o con gomera. Sin dependencias: solo Python 3.

A partir de la envergadura y el alargamiento (y el peso que esperás) te da:
cuerda media, superficie, carga alar, velocidad de planeo y número de Reynolds,
posición del centro de gravedad, tamaño y ubicación de la cola (por volúmenes
de cola), diedro en milímetros y una estimación del margen estático.

Uso:
  python3 calculo_planeador.py                        diseño recomendado (800 mm, AR 8, 80 g)
  python3 calculo_planeador.py -b 500 -a 7 -p 35      versión chica para gomera
  python3 calculo_planeador.py -b 800 -a 8 -p 80 --cg 33 --vh 0.6
  python3 calculo_planeador.py --probar               corre las pruebas internas
  python3 calculo_planeador.py -h                     ayuda con todas las opciones

Las fórmulas y el porqué de cada valor por defecto están explicados en
2026-11-08-diseno-planeador.md, en esta misma carpeta.
"""

import argparse
import math
import sys

# Constantes físicas (aire al nivel del mar, 15 °C)
RHO_AIRE = 1.225        # kg/m³
NU_AIRE = 1.5e-5        # m²/s, viscosidad cinemática
G = 9.81                # m/s²

# Rangos orientativos (ver el documento de diseño)
CARGA_ALAR_MIN = 6.0    # g/dm²: más liviano que esto es muy frágil o lo mueve cualquier brisa
CARGA_ALAR_BIEN = (8.0, 14.0)   # g/dm²: zona cómoda para lanzar a mano o con gomera
CARGA_ALAR_MAX = 18.0   # g/dm²: más que esto planea rápido y pega fuerte
CG_RANGO = (25.0, 33.0)  # % de la cuerda media, lo que pide el proyecto


def calcular(envergadura_mm, alargamiento, peso_g,
             cg_pct=30.0, vh=0.7, vv=0.03, frac_estab=0.25,
             ar_estab=4.0, ar_deriva=1.5, diedro_grados=8.0,
             nariz_cuerdas=1.0, cl=0.7):
    """Devuelve un diccionario con todas las medidas calculadas.

    envergadura_mm: punta a punta del ala, en mm.
    alargamiento:   envergadura² / superficie (AR).
    peso_g:         peso total listo para volar, en gramos.
    cg_pct:         dónde querés el centro de gravedad, en % de la cuerda media.
    vh, vv:         volúmenes de cola horizontal y vertical (adimensionales).
    frac_estab:     superficie del estabilizador como fracción del ala.
    ar_estab:       alargamiento del estabilizador.
    ar_deriva:      alargamiento de la deriva (altura² / superficie).
    diedro_grados:  ángulo de cada semiala respecto de la horizontal.
    nariz_cuerdas:  largo de la nariz (del borde de ataque hacia adelante) en cuerdas.
    cl:             coeficiente de sustentación en planeo, para estimar la velocidad.
    """
    if envergadura_mm <= 0 or alargamiento <= 0 or peso_g <= 0:
        raise ValueError("Envergadura, alargamiento y peso tienen que ser mayores que cero.")
    if not (0 < frac_estab < 1):
        raise ValueError("La fracción del estabilizador tiene que estar entre 0 y 1.")

    b = envergadura_mm
    c = b / alargamiento                       # cuerda media, mm
    s_mm2 = b * c                              # superficie alar, mm²
    s_dm2 = s_mm2 / 10_000.0
    s_m2 = s_mm2 / 1_000_000.0

    carga = peso_g / s_dm2                     # g/dm²
    pesos_sugeridos = {w: w * s_dm2 for w in (8.0, 11.0, 14.0)}

    # Velocidad de planeo: L = W  ->  V = sqrt(2 W / (rho S CL))
    w_newton = peso_g / 1000.0 * G
    v_planeo = math.sqrt(2.0 * w_newton / (RHO_AIRE * s_m2 * cl))
    reynolds = v_planeo * (c / 1000.0) / NU_AIRE

    # Centro de gravedad, medido desde el borde de ataque
    x_cg = cg_pct / 100.0 * c

    # Cola horizontal: Vh = Sh * lh / (S * c)  ->  lh = Vh * c / frac
    s_h = frac_estab * s_mm2
    l_h = vh * s_mm2 * c / s_h                 # brazo entre centros aerodinámicos (25 % ala, 25 % estab)
    b_h = math.sqrt(ar_estab * s_h)
    c_h = s_h / b_h
    x_ba_estab = 0.25 * c + l_h - 0.25 * c_h   # borde de ataque del estabilizador, desde el BA del ala
    x_bf_estab = x_ba_estab + c_h

    # Cola vertical: Vv = Sv * lv / (S * b), con lv = lh (misma zona del fuselaje)
    l_v = l_h
    s_v = vv * s_mm2 * b / l_v
    h_v = math.sqrt(ar_deriva * s_v)
    c_v = s_v / h_v
    frac_deriva_sobre_estab = s_v / s_h

    # Diedro: cuánto sube cada punta si apoyás la otra semiala en la mesa
    elev_punta = (b / 2.0) * math.sin(math.radians(diedro_grados))

    # Fuselaje
    nariz = nariz_cuerdas * c
    largo_total = nariz + x_bf_estab

    # Punto neutro, estimación de teoría lineal (sin fuselaje):
    #   hn = 0,25 + Vh * (a_h / a_w) * (1 - de/da) * eta
    a_w = 2 * math.pi * alargamiento / (alargamiento + 2.0)
    a_h = 2 * math.pi * ar_estab / (ar_estab + 2.0)
    de_da = 2.0 * a_w / (math.pi * alargamiento)
    eta = 0.9
    h_n = 0.25 + vh * (a_h / a_w) * (1.0 - de_da) * eta
    margen_estatico = h_n - cg_pct / 100.0

    avisos = []
    if carga < CARGA_ALAR_MIN:
        avisos.append("Carga alar muy baja: va a ser frágil y cualquier brisa lo mueve. "
                      "Mirá los pesos sugeridos.")
    elif carga > CARGA_ALAR_MAX:
        avisos.append("Carga alar alta: va a planear rápido y pegar fuerte. "
                      "Sacale peso o agrandá el ala.")
    elif not (CARGA_ALAR_BIEN[0] <= carga <= CARGA_ALAR_BIEN[1]):
        avisos.append("Carga alar fuera de la zona cómoda (8 a 14 g/dm²), pero volable.")
    if not (CG_RANGO[0] <= cg_pct <= CG_RANGO[1]):
        avisos.append("El CG está fuera del rango de 25 a 33 % que pide el proyecto. "
                      "Si ya volaste y estás afinando, puede estar bien; si es el primer vuelo, volvé a 30 %.")
    if margen_estatico < 0.05:
        avisos.append("Margen estático menor al 5 %: muy poco para vuelo libre. "
                      "Adelantá el CG o agrandá la cola.")
    if reynolds < 60_000:
        perfil = ("placa curvada fina (4 a 6 % de curvatura, menos de 5 % de espesor). "
                  "Un Clark Y acá es demasiado grueso.")
    elif reynolds < 100_000:
        perfil = "placa curvada o un perfil fino tipo AG; el Clark Y recién empieza a andar bien."
    else:
        perfil = "Clark Y u otro perfil clásico; ya hay Reynolds de sobra."

    return {
        "entrada": {
            "envergadura_mm": b, "alargamiento": alargamiento, "peso_g": peso_g,
            "cg_pct": cg_pct, "vh": vh, "vv": vv, "frac_estab": frac_estab,
            "ar_estab": ar_estab, "ar_deriva": ar_deriva, "diedro_grados": diedro_grados,
            "nariz_cuerdas": nariz_cuerdas, "cl": cl,
        },
        "ala": {
            "cuerda_mm": c, "superficie_dm2": s_dm2, "elevacion_punta_mm": elev_punta,
        },
        "peso": {
            "carga_alar_g_dm2": carga, "pesos_sugeridos_g": pesos_sugeridos,
        },
        "vuelo": {
            "velocidad_planeo_m_s": v_planeo, "velocidad_planeo_km_h": v_planeo * 3.6,
            "reynolds": reynolds, "perfil_sugerido": perfil,
        },
        "cg": {
            "x_cg_mm": x_cg, "punto_neutro_pct": h_n * 100.0,
            "margen_estatico_pct": margen_estatico * 100.0,
        },
        "estabilizador": {
            "superficie_dm2": s_h / 10_000.0, "envergadura_mm": b_h, "cuerda_mm": c_h,
            "brazo_mm": l_h, "borde_ataque_mm": x_ba_estab, "borde_fuga_mm": x_bf_estab,
        },
        "deriva": {
            "superficie_dm2": s_v / 10_000.0, "altura_mm": h_v, "cuerda_mm": c_v,
            "fraccion_del_estab": frac_deriva_sobre_estab,
        },
        "fuselaje": {
            "nariz_mm": nariz, "largo_total_mm": largo_total,
        },
        "avisos": avisos,
    }


def imprimir(r, salida=sys.stdout):
    """Imprime el resultado en castellano, con las medidas redondeadas para el taller."""
    e, ala, peso, vuelo, cg = r["entrada"], r["ala"], r["peso"], r["vuelo"], r["cg"]
    est, der, fus = r["estabilizador"], r["deriva"], r["fuselaje"]
    p = lambda *a: print(*a, file=salida)

    p("=" * 64)
    p("PLANEADOR DE VUELO LIBRE: medidas calculadas")
    p("=" * 64)
    p(f"Entrada: envergadura {e['envergadura_mm']:.0f} mm, alargamiento {e['alargamiento']:.1f}, "
      f"peso {e['peso_g']:.0f} g, CG al {e['cg_pct']:.0f} % de la cuerda")
    p(f"         Vh {e['vh']:.2f}, Vv {e['vv']:.3f}, estabilizador {e['frac_estab'] * 100:.0f} % del ala, "
      f"diedro {e['diedro_grados']:.0f}° por semiala")
    p()
    p("ALA")
    p(f"  Cuerda media:        {ala['cuerda_mm']:.0f} mm")
    p(f"  Superficie:          {ala['superficie_dm2']:.2f} dm²")
    p(f"  Diedro:              apoyá una semiala en la mesa; la otra punta sube {ala['elevacion_punta_mm']:.0f} mm")
    p()
    p("PESO Y CARGA ALAR")
    p(f"  Carga alar:          {peso['carga_alar_g_dm2']:.1f} g/dm²  (zona cómoda: 8 a 14)")
    sug = ", ".join(f"{w:.0f} g a {k:.0f} g/dm²" for k, w in peso["pesos_sugeridos_g"].items())
    p(f"  Pesos de referencia: {sug}")
    p()
    p("VUELO")
    p(f"  Velocidad de planeo: {vuelo['velocidad_planeo_m_s']:.1f} m/s ({vuelo['velocidad_planeo_km_h']:.0f} km/h), "
      f"con CL {e['cl']:.2f}")
    p(f"  Reynolds:            {vuelo['reynolds']:,.0f}".replace(",", "."))
    p(f"  Perfil sugerido:     {vuelo['perfil_sugerido']}")
    p()
    p("CENTRO DE GRAVEDAD (medido desde el borde de ataque del ala)")
    p(f"  CG:                  {cg['x_cg_mm']:.0f} mm  ({e['cg_pct']:.0f} % de la cuerda)")
    p(f"  Punto neutro (est.): {cg['punto_neutro_pct']:.0f} % de la cuerda")
    p(f"  Margen estático:     {cg['margen_estatico_pct']:.0f} %  (vuelo libre: cómodo entre 10 y 30)")
    p()
    p("ESTABILIZADOR HORIZONTAL")
    p(f"  Superficie:          {est['superficie_dm2']:.2f} dm²  ({e['frac_estab'] * 100:.0f} % del ala)")
    p(f"  Envergadura x cuerda: {est['envergadura_mm']:.0f} x {est['cuerda_mm']:.0f} mm")
    p(f"  Brazo (25 % ala a 25 % estab): {est['brazo_mm']:.0f} mm")
    p(f"  Borde de ataque a:   {est['borde_ataque_mm']:.0f} mm del borde de ataque del ala")
    p(f"  Borde de fuga a:     {est['borde_fuga_mm']:.0f} mm")
    p()
    p("DERIVA (cola vertical)")
    p(f"  Superficie:          {der['superficie_dm2']:.2f} dm²  ({der['fraccion_del_estab'] * 100:.0f} % del estabilizador)")
    p(f"  Altura x cuerda:     {der['altura_mm']:.0f} x {der['cuerda_mm']:.0f} mm")
    p()
    p("FUSELAJE")
    p(f"  Nariz (adelante del borde de ataque): {fus['nariz_mm']:.0f} mm")
    p(f"  Largo total:         {fus['largo_total_mm']:.0f} mm")
    p()
    if r["avisos"]:
        p("AVISOS")
        for a in r["avisos"]:
            p(f"  - {a}")
    else:
        p("AVISOS: ninguno, todo dentro de los rangos.")
    p("=" * 64)


def probar():
    """Pruebas internas: el diseño recomendado y la versión gomera dan los números esperados."""
    r = calcular(800, 8, 80)
    assert abs(r["ala"]["cuerda_mm"] - 100) < 1e-9, r["ala"]["cuerda_mm"]
    assert abs(r["ala"]["superficie_dm2"] - 8.0) < 1e-9
    assert abs(r["peso"]["carga_alar_g_dm2"] - 10.0) < 1e-9
    assert abs(r["cg"]["x_cg_mm"] - 30.0) < 1e-9
    assert abs(r["estabilizador"]["brazo_mm"] - 280.0) < 1e-9       # Vh 0,7 * 100 / 0,25
    assert abs(r["estabilizador"]["superficie_dm2"] - 2.0) < 1e-9
    assert abs(r["estabilizador"]["envergadura_mm"] - math.sqrt(4 * 20_000)) < 1e-6
    assert abs(r["deriva"]["superficie_dm2"] - 0.03 * 80_000 * 800 / 280 / 10_000) < 1e-9
    assert 4.5 < r["vuelo"]["velocidad_planeo_m_s"] < 5.1, r["vuelo"]["velocidad_planeo_m_s"]
    assert 30_000 < r["vuelo"]["reynolds"] < 35_000, r["vuelo"]["reynolds"]
    assert abs(r["ala"]["elevacion_punta_mm"] - 400 * math.sin(math.radians(8))) < 1e-9
    assert 20 < r["cg"]["margen_estatico_pct"] < 30, r["cg"]["margen_estatico_pct"]
    assert r["avisos"] == [], r["avisos"]

    g = calcular(500, 7, 35)
    assert abs(g["ala"]["cuerda_mm"] - 500 / 7) < 1e-9
    assert 9 < g["peso"]["carga_alar_g_dm2"] < 11
    assert g["vuelo"]["reynolds"] < 60_000 and "placa curvada" in g["vuelo"]["perfil_sugerido"]

    pesado = calcular(800, 8, 200)
    assert any("alta" in a for a in pesado["avisos"])
    liviano = calcular(800, 8, 20)
    assert any("baja" in a for a in liviano["avisos"])
    atras = calcular(800, 8, 80, cg_pct=50)
    assert any("fuera del rango" in a for a in atras["avisos"])

    for malo in ((0, 8, 80), (800, 0, 80), (800, 8, 0)):
        try:
            calcular(*malo)
        except ValueError:
            pass
        else:
            raise AssertionError(f"tenía que fallar con {malo}")

    print("Pruebas internas: todo bien.")


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="Calculadora de planeador de vuelo libre (mano o gomera). Sin dependencias.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter)
    ap.add_argument("-b", "--envergadura", type=float, default=800, help="envergadura en mm")
    ap.add_argument("-a", "--alargamiento", type=float, default=8, help="alargamiento (envergadura²/superficie)")
    ap.add_argument("-p", "--peso", type=float, default=80, help="peso listo para volar, en gramos")
    ap.add_argument("--cg", type=float, default=30, help="centro de gravedad en %% de la cuerda media")
    ap.add_argument("--vh", type=float, default=0.7, help="volumen de cola horizontal")
    ap.add_argument("--vv", type=float, default=0.03, help="volumen de cola vertical")
    ap.add_argument("--estab", type=float, default=0.25, help="superficie del estabilizador como fracción del ala")
    ap.add_argument("--ar-estab", type=float, default=4.0, help="alargamiento del estabilizador")
    ap.add_argument("--ar-deriva", type=float, default=1.5, help="alargamiento de la deriva")
    ap.add_argument("--diedro", type=float, default=8.0, help="diedro por semiala, en grados")
    ap.add_argument("--nariz", type=float, default=1.0, help="largo de la nariz, en cuerdas")
    ap.add_argument("--cl", type=float, default=0.7, help="coeficiente de sustentación en planeo")
    ap.add_argument("--probar", action="store_true", help="corre las pruebas internas y sale")
    args = ap.parse_args(argv)

    if args.probar:
        probar()
        return 0

    try:
        r = calcular(args.envergadura, args.alargamiento, args.peso,
                     cg_pct=args.cg, vh=args.vh, vv=args.vv, frac_estab=args.estab,
                     ar_estab=args.ar_estab, ar_deriva=args.ar_deriva,
                     diedro_grados=args.diedro, nariz_cuerdas=args.nariz, cl=args.cl)
    except ValueError as e:
        print(f"Error: {e}", file=sys.stderr)
        return 2
    imprimir(r)
    return 0


if __name__ == "__main__":
    sys.exit(main())
