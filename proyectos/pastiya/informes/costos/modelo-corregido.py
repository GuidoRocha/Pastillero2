"""Modelo financiero de PastiYa (28/10/2026), CORREGIDO el 03/11/2026.

CAMBIOS (03/11/2026, ver costos_pastiya.py para cada precio y su fuente):
  - El costo variable unitario ya no es MAT + 2 h x $6.000 + cobro + $3.000 + 3 %: sale de
    costos_pastiya.costo_caja(u, precio), que suma materiales con IVA (D1 mini verificada a
    $9.247,07), envio de las compras con el umbral de envio gratis, merma, consumibles, carcasa
    (filamento + fallas + energia + mantenimiento), horas reales segun el lote, envio al cliente
    de $6.500, comision con IVA, impuesto a los debitos y creditos y garantia por reposicion.
  - Depende de las unidades del mes (lote): con 1-3 por mes cada unidad carga mas envio y horas.
  - La impresora (no estaba) entra en la inversion inicial y se repone al llegar a su vida util.
  - El primer lote de materiales usa el costo real de 5 unidades.
  - matplotlib es opcional (sin el, no hace graficos).
El modelo original queda intacto como own_model() para comparar.
"""
_ORIGINAL_DOC = """Modelo financiero de PastiYa (28/10/2026).

Recalcula los modelos del grupo (planilla A y documento B), los corrige, y arma un modelo
propio con precios relevados (escenarios pesimista / base / optimista). Escribe resultados.json
y los graficos PNG en la carpeta de salida.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import costos_pastiya as cp  # noqa: E402

try:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt  # noqa: E402
    import matplotlib.ticker  # noqa: E402
except ImportError:  # sin matplotlib no se hacen graficos
    plt = None

OUT = sys.argv[1] if len(sys.argv) > 1 else "salida-corregida"
os.makedirs(OUT, exist_ok=True)


# ----------------------------------------------------------------------------- utilidades
def npv(rate, flows):
    return sum(f / (1 + rate) ** t for t, f in enumerate(flows))


def irr(flows, lo=-0.95, hi=50.0):
    f_lo, f_hi = npv(lo, flows), npv(hi, flows)
    if f_lo * f_hi > 0:
        return None
    for _ in range(400):
        mid = (lo + hi) / 2
        f_mid = npv(mid, flows)
        if f_lo * f_mid <= 0:
            hi = mid
        else:
            lo, f_lo = mid, f_mid
    return (lo + hi) / 2


def payback(flows):
    acc = 0.0
    for t, f in enumerate(flows):
        prev = acc
        acc += f
        if t > 0 and acc >= 0:
            return round(t - 1 + (-prev / f if f else 0), 1)
    return None


def monthly(rate_annual):
    return (1 + rate_annual) ** (1 / 12) - 1


def annual_from_monthly(r):
    return None if r is None else (1 + r) ** 12 - 1


def metrics(flows, rates):
    r_m = irr(flows)
    return {
        "van": {k: round(npv(monthly(v), flows)) for k, v in rates.items()},
        "tir_mensual": None if r_m is None else round(r_m * 100, 2),
        "tir_anual": None if r_m is None else round(annual_from_monthly(r_m) * 100, 1),
        "payback_meses": payback(flows),
        "caja_minima": round(min(_cum(flows))),
    }


def _cum(flows):
    acc, out = 0.0, []
    for f in flows:
        acc += f
        out.append(acc)
    return out


RATES = {"17% (grupo)": 0.17, "25%": 0.25, "40% (recomendada)": 0.40, "60%": 0.60}
R = {}

# ----------------------------------------------------------------------------- modelo A (planilla)
price_a, cvu_a, fixed_a = 75_000, 244_320 / 6, 49_527.18
units_a = [6] * 6 + [7] * 3 + [8] * 3 + [9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14] + list(range(15, 27))


def model_a(iibb_mode="3.5%", recategorize=False):
    flows = [-244_320.0]
    for m, u in enumerate(units_a, start=1):
        rev = u * price_a
        prod = 0 if m == 1 else u * cvu_a
        year = (m - 1) // 12
        annual_rev = sum(units_a[year * 12:(year + 1) * 12]) * price_a
        mono, iibb_fixed = fixed_a, 0.0
        if recategorize:
            mono, iibb_fixed = MONO_CAT(annual_rev)
        iibb = 0.035 * rev if iibb_mode == "3.5%" else iibb_fixed
        flows.append(rev - prod - mono - iibb)
    return flows


# Monotributo (ARCA, desde 01/08/2026, venta de cosas muebles) + IIBB unificado CABA (Res. 285/AGIP/26)
CATS = [  # (tope anual, cuota nacional, IIBB CABA, IIBB PBA)
    ("A", 12_009_410.45, 49_527.18, 30_025, 10_010),
    ("B", 17_595_182.74, 56_379.08, 43_990, 16_275),
    ("C", 24_670_494.31, 64_530.58, 61_675, None),
    ("D", 30_628_651.43, 82_564.81, 76_570, None),
]


def MONO_CAT(annual_rev, jur="CABA"):
    for name, cap, nat, caba, pba in CATS:
        if annual_rev <= cap:
            loc = caba if jur == "CABA" else (pba if pba is not None else caba)
            return nat, loc
    return CATS[-1][2], CATS[-1][3]


A_orig = model_a()
A_fix = model_a(iibb_mode="unificado", recategorize=True)
R["A"] = {
    "unidades_anuales": [sum(units_a[i * 12:(i + 1) * 12]) for i in range(3)],
    "flujos_anuales_orig": [round(sum(A_orig[1 + 12 * i:13 + 12 * i]), 2) for i in range(3)],
    "orig": metrics(A_orig, RATES),
    "corregido": metrics(A_fix, RATES),
    "flujos_anuales_corr": [round(sum(A_fix[1 + 12 * i:13 + 12 * i])) for i in range(3)],
}

# ----------------------------------------------------------------------------- modelo B (documento)
inv_b = 164_050
annual_b = [-102_326.16, 1_082_474.04, 1_926_951.38]
cvu_b, fixed_b = 50_650, 61_627.18
recalc_b = []
for units, price in ((24, 80_000), (60, 85_000), (78, 90_000)):
    rev = units * price
    recalc_b.append(rev - units * cvu_b - 12 * fixed_b - 0.035 * rev)
# tasa que reproduce el VAN informado (1.969.187,44) con los flujos anuales informados
lo, hi = 0.0, 0.5
for _ in range(200):
    mid = (lo + hi) / 2
    if npv(mid, [-inv_b] + annual_b) > 1_969_187.44:
        lo = mid
    else:
        hi = mid
R["B"] = {
    "van_17_anual_informado": round(npv(0.17, [-inv_b] + annual_b), 2),
    "tir_anual_informado": round(irr([-inv_b] + annual_b) * 100, 1),
    "tasa_que_da_su_van": round(lo * 100, 2),
    "van_sin_inversion_17": round(npv(0.17, [0] + annual_b), 2),
    "flujos_recalculados": [round(x, 2) for x in recalc_b],
    "van_17_recalculado": round(npv(0.17, [-inv_b] + recalc_b), 2),
    "tir_recalculada": round(irr([-inv_b] + recalc_b) * 100, 1),
    "pe_sin_iibb": round(fixed_b / (80_000 - cvu_b), 3),
    "pe_con_iibb": round(fixed_b / (80_000 * 0.965 - cvu_b), 3),
    "van_40_informado": round(npv(0.40, [-inv_b] + annual_b), 2),
}

# ----------------------------------------------------------------------------- modelo propio
# Pesos de octubre 2026, indexados por inflacion esperada (REM BCRA sep-2026: 2027 21,2 %;
# REM jul-2026: 2028 14,1 %; 2029 supuesto 10 %). Mes 0 = diciembre 2026; meses 1..36 = 2027-2029.
INF = [0.212, 0.141, 0.10]
PRICE = 80_000                 # precio en pesos de oct-2026 (se ajusta con la inflacion)
MAT_RETAIL, MAT_VOL = 39_934, 32_117   # materiales por unidad (relevado 28/10/2026)
LABOR_H, LABOR_RATE = 2.0, 6_000       # armado + prueba + carga de firmware (UOM rama 17 ~6.450/h)
PAY_FEE = 0.0429 * 1.21                # link de pago Mercado Pago a 10 dias + IVA no recuperable
DELIVERY = 3_000                       # entrega local (supuesto)
WARRANTY = 0.03                        # reserva de garantia sobre el precio (supuesto)
VPS = 13_000                           # Hetzner CX23 EUR 5,99 + IVA, en pesos
DOMAIN = 8_500 / 12
AI = 5_000                             # Gemini + Groq con margen (capa gratuita alcanza al inicio)
MARKETING = 30_000                     # redes sociales (supuesto; el grupo puso 0)
EQUIP = 120_000                        # estacion de soldado, multimetro, herramientas (estimacion)
FIRST_BATCH = 5                        # primer lote de materiales


def index_factor(m):
    f = 1.0
    for k in range(1, m + 1):
        f *= 1 + monthly(INF[min((k - 1) // 12, 2)])
    return f


def own_model(units, jur="CABA", price=PRICE, marketing=MARKETING, include_dev=0.0, channel="directo"):
    rows = []
    unit_cost0 = None
    inv = EQUIP + FIRST_BATCH * MAT_RETAIL
    fixed0 = MONO_CAT(0, jur)[0] + MONO_CAT(0, jur)[1] + VPS + DOMAIN + AI + marketing
    inv += fixed0  # capital de trabajo: un mes de costos fijos
    flows = [-(inv + include_dev)]
    for m, u in enumerate(units, start=1):
        f = index_factor(m)
        p = price * f
        rev = u * p
        mat = (MAT_VOL if u >= 10 else MAT_RETAIL) * f
        fee = PAY_FEE if channel == "directo" else 0.15 * 1.21
        ship = DELIVERY * f if channel == "directo" else 6_500 * f
        cv_unit = mat + LABOR_H * LABOR_RATE * f + fee * p + ship + WARRANTY * p
        if m == 1:
            unit_cost0 = cv_unit
        year = (m - 1) // 12
        annual_real = sum(units[year * 12:(year + 1) * 12]) * price  # categoria en pesos reales
        nat, loc = MONO_CAT(annual_real, jur)
        fixed = (nat + loc + VPS + DOMAIN + AI + marketing) * f
        net = rev - u * cv_unit - fixed
        rows.append({"mes": m, "unidades": u, "precio": p, "ingresos": rev, "cv_unit": cv_unit,
                     "costos_variables": u * cv_unit, "fijos": fixed, "neto": net})
        flows.append(net)
    return flows, rows, inv, unit_cost0, fixed0


def ramp(a, b, n=12):
    return [round(a + (b - a) * i / (n - 1)) for i in range(n)]


SCEN = {
    "Pesimista (volumen del documento)": [1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 2, 3] + [5] * 12 + [6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7],
    "Base": ramp(2, 8) + ramp(10, 14) + ramp(15, 20),
    "Optimista (volumen de la planilla)": units_a,
}
R["propio"] = {"supuestos": {
    "precio_oct26": PRICE, "materiales_minorista": MAT_RETAIL, "materiales_volumen": MAT_VOL,
    "mano_obra_unidad": LABOR_H * LABOR_RATE, "comision_cobro_pct": round(PAY_FEE * 100, 2),
    "entrega": DELIVERY, "garantia_pct": WARRANTY * 100, "vps": VPS, "dominio_mes": round(DOMAIN),
    "ia": AI, "marketing": MARKETING, "equipamiento": EQUIP, "primer_lote": FIRST_BATCH,
    "inflacion": INF,
}}
cum_plot = {}
for name, units in SCEN.items():
    flows, rows, inv, cvu0, fixed0 = own_model(units)
    yearly = []
    for y in range(3):
        rs = rows[y * 12:(y + 1) * 12]
        yearly.append({k: round(sum(r[k] for r in rs)) for k in ("unidades", "ingresos", "costos_variables", "fijos", "neto")})
    margin0 = PRICE - cvu0
    pe_retail = fixed0 / margin0
    cv_vol = MAT_VOL + LABOR_H * LABOR_RATE + PAY_FEE * PRICE + DELIVERY + WARRANTY * PRICE
    R["propio"][name] = {
        "unidades": [sum(units[i * 12:(i + 1) * 12]) for i in range(3)],
        "inversion": round(inv), "cv_unit_minorista": round(cvu0), "cv_unit_volumen": round(cv_vol),
        "margen_unit_minorista": round(margin0), "margen_unit_volumen": round(PRICE - cv_vol),
        "fijos_mes": round(fixed0), "pe_minorista": round(pe_retail, 2), "pe_volumen": round(fixed0 / (PRICE - cv_vol), 2),
        "anual": yearly, "metricas": metrics(flows, RATES),
        "metricas_pba": metrics(own_model(units, jur="PBA")[0], RATES),
        "metricas_mercadolibre": metrics(own_model(units, channel="ml")[0], RATES),
    }
    cum_plot[name] = _cum(flows)

# sensibilidad sobre el escenario base (VAN al 40 %)
base_units = SCEN["Base"]
sens = []
for label, kw in (("Base", {}), ("Precio -10% (72.000)", {"price": PRICE * 0.9}), ("Precio +10% (88.000)", {"price": PRICE * 1.1}),
                  ("Sin marketing", {"marketing": 0}), ("Provincia de Bs. As.", {"jur": "PBA"}), ("Venta por Mercado Libre", {"channel": "ml"})):
    fl = own_model(base_units, **kw)[0]
    sens.append({"caso": label, "van40": round(npv(monthly(0.40), fl)), "tir_anual": metrics(fl, RATES)["tir_anual"]})
# volumen -20 % y materiales de AliExpress
fl = own_model([max(1, round(u * 0.8)) for u in base_units])[0]
sens.append({"caso": "Volumen -20%", "van40": round(npv(monthly(0.40), fl)), "tir_anual": metrics(fl, RATES)["tir_anual"]})
_mv = MAT_VOL
MAT_VOL = 24_683
fl = own_model(base_units)[0]
sens.append({"caso": "Modulos de AliExpress (desde 10 u/mes)", "van40": round(npv(monthly(0.40), fl)), "tir_anual": metrics(fl, RATES)["tir_anual"]})
MAT_VOL = _mv
R["sensibilidad_base"] = sens

# desarrollo: valor de reposicion del software y el hardware (no entra en el VAN del negocio)
LOC = 12_471 + 10_958
R["desarrollo"] = {"lineas_codigo": LOC, "horas_min": round(LOC / 25), "horas_max": round(LOC / 15),
                   "tarifa_min": 9_400, "tarifa_max": 17_500,
                   "costo_min": round(LOC / 25 * 9_400), "costo_max": round(LOC / 15 * 17_500)}
dev_central = 1_200 * 12_000
fl = own_model(base_units, include_dev=dev_central)[0]
R["desarrollo"]["van40_base_con_desarrollo"] = round(npv(monthly(0.40), fl))
R["desarrollo"]["desarrollo_central"] = dev_central

# ----------------------------------------------------------------------------- modelo CORREGIDO (03/11/2026)
PRINTER = cp.v("printer_price")
PRINTER_LIFE_H = cp.v("printer_life_h")
OTROS_FIJOS = VPS + DOMAIN + AI


def fixed_month(u, price, jur="CABA", marketing=MARKETING):
    nat, loc = MONO_CAT(u * price * 12, jur)
    return nat + loc + OTROS_FIJOS + marketing


def own_model_corr(units, jur="CABA", price=PRICE, marketing=MARKETING, cfg=None, channel="directo", rate=None):
    """Igual que own_model, pero con el costo variable de costos_pastiya y la impresora en la inversion."""
    cfg = cfg or cp.config_hoy()
    if channel == "ml":
        cfg = dict(cfg, cobro=0.15 * 1.21, envio_cliente=6_500)
    first_batch = FIRST_BATCH * cp.costo(FIRST_BATCH, price, cfg, rate)["materiales"]
    fixed0 = fixed_month(0, price, jur, marketing)
    inv = EQUIP + (PRINTER if cfg["printer"] else 0) + first_batch + fixed0
    flows, rows = [-inv], []
    h_cum, next_repl = 0.0, PRINTER_LIFE_H
    for m, u in enumerate(units, start=1):
        f = index_factor(m)
        p = price * f
        cv = cp.costo_caja(u, price, cfg, rate) * f if u else 0.0
        repl = 0.0
        if cfg["printer"] and cfg["case_g"] and u:
            h_cum += u * cfg["print_h"] * (1 + cp.interp(cfg["fail"], u))
            while h_cum >= next_repl:  # la impresora llega a su vida util: se compra otra
                repl += PRINTER * f
                next_repl += PRINTER_LIFE_H
        year = (m - 1) // 12
        annual_real = sum(units[year * 12:(year + 1) * 12]) * price
        nat, loc = MONO_CAT(annual_real, jur)
        fixed = (nat + loc + OTROS_FIJOS + marketing) * f
        net = u * p - u * cv - fixed - repl
        rows.append({"mes": m, "unidades": u, "cv_unit": cv, "fijos": fixed, "reposicion_impresora": repl, "neto": net})
        flows.append(net)
    return flows, rows, inv


def pe_corr(price, cfg=None, rate=None, jur="CABA"):
    """Unidades por mes que cubren los fijos (pesos de oct-2026), con costo variable que depende del lote."""
    prev = -fixed_month(0, price, jur)
    for u in range(1, 301):
        val = u * (price - cp.costo_caja(u, price, cfg, rate)) - fixed_month(u, price, jur)
        if val >= 0:
            return round(u - 1 + (-prev) / (val - prev), 1) if u > 1 else 1.0
        prev = val
    return None


def summary(flows):
    mt = metrics(flows, RATES)
    return {"van40": mt["van"]["40% (recomendada)"], "tir_anual": mt["tir_anual"], "recupero": mt["payback_meses"],
            "caja_minima": mt["caja_minima"]}


VARIANTES = {
    "Armado de hoy, costo real": lambda: cp.config_hoy(),
    "Cambios de compra y carcasa (solucion 1)": lambda: cp.sol_comprado_mejor(),
    "Solucion 1 + cobro por transferencia + envio a cargo del cliente": lambda: dict(cp.sol_comprado_mejor(), cobro=0.0, envio_cliente=0),
    "Placa propia (solucion 2) + transferencia + envio a cargo del cliente": lambda: dict(cp.sol_pcb(), cobro=0.0, envio_cliente=0),
}
COR = {}
for price in (80_000, 99_000):
    key = f"precio_{price}"
    COR[key] = {}
    for scen in ("Base", "Pesimista (volumen del documento)"):
        units = SCEN[scen]
        fl_o, _, inv_o, cvu0, fixed0_o = own_model(units, price=price)
        cv_vol = MAT_VOL + LABOR_H * LABOR_RATE + PAY_FEE * price + DELIVERY + WARRANTY * price
        COR[key][scen] = {"Planilla (modelo propio del 28/10)": dict(
            summary(fl_o), inversion=round(inv_o), cv_1=round(cvu0 / index_factor(1)), cv_5=round(cvu0 / index_factor(1)),
            cv_20=round(cv_vol), pe=round(fixed0_o / (price - cvu0), 1) if price > cvu0 else None)}
        for name, mk in VARIANTES.items():
            cfg = mk()
            fl, rows, inv = own_model_corr(units, price=price, cfg=cfg)
            cvs = {u: round(cp.costo_caja(u, price, cfg)) for u in (1, 5, 20)}
            COR[key][scen][name] = dict(summary(fl), inversion=round(inv), cv_1=cvs[1], cv_5=cvs[5], cv_20=cvs[20],
                                        pe=pe_corr(price, cfg))
R["corregido_03_11"] = COR


def _m(x):
    return "—" if x is None else (("−$ " if x < 0 else "$ ") + f"{abs(x):,.0f}".replace(",", "."))


def _print_cor():
    for key, by_s in COR.items():
        for scen, by_v in by_s.items():
            print(f"\n### {scen} · {key.replace('precio_', 'precio $ ')}\n")
            print("| Variante | CV 1/mes | CV 5/mes | CV 20/mes | PE (u/mes) | Inversion | VAN 40 % | TIR anual | Recupero | Caja minima |")
            print("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|")
            for name, r in by_v.items():
                pe = "no hay" if r["pe"] is None else f"{r['pe']:.1f}".replace(".", ",")
                tir = "—" if r["tir_anual"] is None else f"{r['tir_anual']:.1f} %".replace(".", ",")
                rec = "no recupera" if r["recupero"] is None else f"{r['recupero']:.1f} meses".replace(".", ",")
                print(f"| {name} | {_m(r['cv_1'])} | {_m(r['cv_5'])} | {_m(r['cv_20'])} | {pe} | {_m(r['inversion'])} | "
                      f"{_m(r['van40'])} | {tir} | {rec} | {_m(r['caja_minima'])} |")


# ----------------------------------------------------------------------------- graficos
if plt is not None:
  plt.rcParams.update({"font.size": 10, "font.family": "DejaVu Sans"})
  fig, ax = plt.subplots(figsize=(7.5, 3.8), dpi=150)
  colors = {"Pesimista (volumen del documento)": "#c0504d", "Base": "#2f6fde", "Optimista (volumen de la planilla)": "#1f8a4c"}
  for name, cum in cum_plot.items():
      ax.plot(range(len(cum)), [c / 1e6 for c in cum], label=name, color=colors[name], linewidth=2)
  ax.axhline(0, color="#888", linewidth=0.8)
  ax.set_xlabel("Mes (0 = diciembre 2026)")
  ax.set_ylabel("Caja acumulada (millones de $)")
  ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"{v:.0f}"))
  ax.set_title("PastiYa: caja acumulada por escenario (pesos corrientes)")
  ax.legend(frameon=False, fontsize=8)
  ax.grid(alpha=0.25)
  fig.tight_layout()
  fig.savefig(os.path.join(OUT, "caja_acumulada.png"))

  fig, ax = plt.subplots(figsize=(7.5, 3.4), dpi=150)
  b = R["propio"]["Base"]
  labels = ["Materiales (lote chico)", "Mano de obra (2 h)", "Cobro Mercado Pago + IVA", "Entrega", "Garantía (3 %)", "Margen para cubrir fijos"]
  vals = [MAT_RETAIL, LABOR_H * LABOR_RATE, PAY_FEE * PRICE, DELIVERY, WARRANTY * PRICE, b["margen_unit_minorista"]]
  cols = ["#7f8fa6"] * 5 + ["#1f8a4c"]
  y = list(range(len(labels)))[::-1]
  ax.barh(y, vals, color=cols, height=0.62)
  for yi, v in zip(y, vals):
      ax.text(v + 600, yi, f"$ {v:,.0f}  ({v / PRICE:.0%})".replace(",", "."), va="center", fontsize=8.5)
  ax.set_yticks(y)
  ax.set_yticklabels(labels, fontsize=9)
  ax.set_xlim(0, 52_000)
  ax.xaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda x, _: f"{x:,.0f}".replace(",", ".")))
  for side in ("top", "right"):
      ax.spines[side].set_visible(False)
  ax.set_title("Dónde van los $ 80.000 de cada venta (pesos de oct-2026)", fontsize=10.5)
  ax.set_xlabel("$ por unidad")
  fig.tight_layout()
  fig.savefig(os.path.join(OUT, "unidad.png"))

with open(os.path.join(OUT, "resultados.json"), "w", encoding="utf-8") as fh:
    json.dump(R, fh, ensure_ascii=False, indent=1)
_print_cor()
