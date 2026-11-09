#!/usr/bin/env python3
"""Calculadora del generador de flujo axial de una fase (imanes en un disco que gira, bobinas quietas en serie).
Da frecuencia, tensión por bobina y total, tensión continua después del rectificador, resistencia y largo del alambre,
potencia máxima aproximada y avisos. Son estimaciones de orden de magnitud (±20 %): el valor real se mide con el multímetro.

Uso: python3 calculo_generador.py                      (ejemplo: 8 imanes de 20x10x5, 8 bobinas de 150 vueltas, 300 rpm, 0,18 T)
     python3 calculo_generador.py --imanes 12 --vueltas 200 --rpm 600 --b 0.6 --alambre 0.5
     python3 calculo_generador.py --probar"""
import argparse, math, sys

RHO_CU = 0.0172          # ohm·mm²/m a 20 °C
DENS_CU = 8.96           # g/cm³
CAIDA_DIODO = {"schottky": 2 * 0.45, "comun": 2 * 0.7}   # dos diodos conducen a la vez en el puente


def calcular(imanes, bobinas, vueltas, rpm, b_tesla, ancho_mm, alto_mm, alambre_mm, largo_vuelta_mm=None, diodo="schottky", carga_ohm=None):
    if imanes < 2 or imanes % 2: raise ValueError("La cantidad de imanes tiene que ser par (los polos se alternan N-S-N-S).")
    if bobinas < 1 or vueltas < 1 or rpm <= 0 or b_tesla <= 0 or alambre_mm <= 0: raise ValueError("Imanes, bobinas, vueltas, rpm, B y alambre tienen que ser mayores que cero.")
    pares = imanes // 2
    f_el = pares * rpm / 60.0                       # Hz: cada par de polos es un ciclo por vuelta
    area_m2 = ancho_mm * alto_mm * 1e-6
    flujo = b_tesla * area_m2                       # Wb por polo (flujo máximo que atraviesa la bobina)
    e_bobina = 4.44 * vueltas * f_el * flujo        # V eficaces por bobina, onda senoidal
    e_total = e_bobina * bobinas                    # bobinas en serie, sentido alternado
    e_pico = e_total * math.sqrt(2)
    v_dc = max(0.0, e_pico - CAIDA_DIODO[diodo])    # con capacitor, la continua se acerca al pico menos los diodos
    if largo_vuelta_mm is None:
        # vuelta media: perímetro del imán más el engrosamiento de la bobina (≈ 2,5 veces el diámetro del alambre por capa, 8 capas típicas)
        largo_vuelta_mm = 2 * (ancho_mm + alto_mm) + 8 * math.pi * alambre_mm * 2.5
    largo_m = bobinas * vueltas * largo_vuelta_mm / 1000.0
    seccion = math.pi * (alambre_mm / 2) ** 2       # mm²
    r_total = RHO_CU * largo_m / seccion
    masa_g = (largo_m * 100) * (seccion / 100.0) * DENS_CU   # cm × cm² × g/cm³ = g
    p_max = e_total ** 2 / (4 * r_total) if r_total > 0 else 0.0   # potencia máxima con carga igual a la resistencia interna
    i_max = e_total / (2 * r_total) if r_total > 0 else 0.0
    densidad = i_max / seccion                       # A/mm²
    salida = dict(pares_de_polos=pares, frecuencia_hz=f_el, flujo_por_polo_wb=flujo, v_rms_bobina=e_bobina, v_rms_total=e_total,
                  v_pico=e_pico, v_dc=v_dc, largo_vuelta_mm=largo_vuelta_mm, largo_alambre_m=largo_m, seccion_mm2=seccion,
                  resistencia_ohm=r_total, masa_cobre_g=masa_g, potencia_max_w=p_max, corriente_max_a=i_max, densidad_a_mm2=densidad)
    if carga_ohm:
        i = e_total / (r_total + carga_ohm); salida.update(carga_ohm=carga_ohm, corriente_carga_a=i, potencia_carga_w=i * i * carga_ohm, v_en_carga=i * carga_ohm)
    avisos = []
    if v_dc < 7: avisos.append(f"Con {v_dc:.1f} V de continua no alcanza para un módulo USB de 5 V (pide 7 V o más): sumá vueltas, imanes, rpm o un segundo disco de imanes (B sube a ~0,6 T).")
    if v_dc > 30: avisos.append(f"{v_dc:.0f} V de continua: ya hace falta un regulador que aguante esa tensión (el módulo LM2596 llega a 35 V de entrada) y cuidado con los dedos.")
    if densidad > 5: avisos.append(f"Si la cargás al máximo, el alambre lleva {densidad:.1f} A/mm²: por encima de 5 se calienta; usá alambre más grueso o no la cargues tanto.")
    if r_total > 20: avisos.append(f"Resistencia interna de {r_total:.0f} Ω: mucho cobre fino que se come la potencia. Alambre más grueso (menos vueltas) da más potencia a igual tensión.")
    if f_el > 400: avisos.append("Frecuencia eléctrica muy alta: las pérdidas en los imanes y el eje crecen; bajá rpm o imanes.")
    salida["avisos"] = avisos
    return salida


def imprimir(s):
    print(f"Pares de polos: {s['pares_de_polos']}   Frecuencia eléctrica: {s['frecuencia_hz']:.1f} Hz   Flujo por polo: {s['flujo_por_polo_wb'] * 1e6:.0f} µWb")
    print(f"Tensión eficaz por bobina: {s['v_rms_bobina']:.2f} V   Total en serie: {s['v_rms_total']:.1f} V eficaces, {s['v_pico']:.1f} V de pico")
    print(f"Continua después del puente y el capacitor: ≈ {s['v_dc']:.1f} V (sin carga)")
    print(f"Alambre: {s['largo_alambre_m']:.0f} m en total ({s['largo_vuelta_mm']:.0f} mm por vuelta), {s['seccion_mm2']:.3f} mm² de sección, {s['masa_cobre_g']:.0f} g de cobre")
    print(f"Resistencia interna: {s['resistencia_ohm']:.1f} Ω   Potencia máxima aproximada: {s['potencia_max_w']:.1f} W con {s['corriente_max_a']:.2f} A ({s['densidad_a_mm2']:.1f} A/mm²)")
    if "carga_ohm" in s:
        print(f"Con una carga de {s['carga_ohm']:.1f} Ω: {s['v_en_carga']:.1f} V, {s['corriente_carga_a']:.2f} A, {s['potencia_carga_w']:.1f} W")
    for a in s["avisos"]: print("AVISO:", a)
    if not s["avisos"]: print("Sin avisos: los números cierran para lo que pide el diseño.")


def probar():
    s = calcular(8, 8, 150, 300, 0.3, 20, 10, 0.4)
    assert s["pares_de_polos"] == 4 and abs(s["frecuencia_hz"] - 20) < 1e-9
    assert abs(s["flujo_por_polo_wb"] - 6e-5) < 1e-12
    assert abs(s["v_rms_bobina"] - 0.7992) < 1e-3, s["v_rms_bobina"]
    assert abs(s["v_rms_total"] - 6.3936) < 1e-3
    assert 7.5 < s["v_dc"] < 8.5
    assert 8 < s["resistencia_ohm"] < 16 and 60 < s["masa_cobre_g"] < 160
    assert 0.5 < s["potencia_max_w"] < 1.5
    s0 = calcular(8, 8, 150, 300, 0.18, 20, 10, 0.4); assert 4.5 < s0["v_dc"] < 5.0 and any("USB" in a for a in s0["avisos"])   # valor por defecto: no llega a 7 V
    s2 = calcular(8, 8, 150, 300, 0.5, 20, 10, 0.5)      # dos discos de imanes con chapa y alambre más grueso
    assert s2["v_rms_total"] > 10 and s2["potencia_max_w"] > 2.5 and not any("USB" in a for a in s2["avisos"])
    s3 = calcular(8, 8, 150, 900, 0.5, 20, 10, 0.5, carga_ohm=10)
    assert s3["v_dc"] > 30 and "potencia_carga_w" in s3
    for mal in [(7, 8, 150, 300, 0.3, 20, 10, 0.4), (8, 8, 0, 300, 0.3, 20, 10, 0.4)]:
        try: calcular(*mal); raise SystemExit("tendría que haber fallado")
        except ValueError: pass
    print("Pruebas internas: todo bien.")


def main():
    ap = argparse.ArgumentParser(description="Generador de flujo axial de una fase: estimación de tensión, alambre y potencia.")
    ap.add_argument("--imanes", type=int, default=8, help="cantidad de imanes en el disco (par), alternados N-S")
    ap.add_argument("--bobinas", type=int, default=8, help="bobinas en serie (en una fase conviene que sean tantas como imanes)")
    ap.add_argument("--vueltas", type=int, default=150, help="vueltas por bobina")
    ap.add_argument("--rpm", type=float, default=300, help="vueltas por minuto del disco (manivela con multiplicación ≈ 300, bici ≈ 600 a 900)")
    ap.add_argument("--b", type=float, default=0.18, help="campo MEDIO en la bobina, tesla: ≈ 0,15 a 0,2 con un disco de imanes N52 de 5 mm sin hierro (0,25 con chapa de acero pegada a los imanes); ≈ 0,3 a 0,5 con dos discos enfrentados")
    ap.add_argument("--ancho", type=float, default=20, help="ancho del imán, mm")
    ap.add_argument("--alto", type=float, default=10, help="alto del imán, mm (para imanes redondos poné diámetro en los dos y el área sale un 27 %% más alta)")
    ap.add_argument("--alambre", type=float, default=0.4, help="diámetro del alambre de cobre sin esmalte, mm (0,4 ≈ AWG 26; 0,5 ≈ AWG 24; 0,3 ≈ AWG 28)")
    ap.add_argument("--largo-vuelta", type=float, default=None, help="largo medio de una vuelta, mm (si no, se estima)")
    ap.add_argument("--diodo", choices=["schottky", "comun"], default="schottky")
    ap.add_argument("--carga", type=float, default=None, help="resistencia de la carga, ohm (opcional)")
    ap.add_argument("--probar", action="store_true", help="corre las pruebas internas")
    a = ap.parse_args()
    if a.probar: return probar()
    try:
        imprimir(calcular(a.imanes, a.bobinas, a.vueltas, a.rpm, a.b, a.ancho, a.alto, a.alambre, a.largo_vuelta, a.diodo, a.carga))
    except ValueError as e:
        sys.exit(f"Error: {e}")


if __name__ == "__main__":
    main()
