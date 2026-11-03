# -*- coding: utf-8 -*-
"""Motor de costo unitario de PastiYa (03/11/2026).

Un solo lugar con todos los precios, cada uno con su fuente, y la cuenta completa del costo de
producir y vender una unidad para un volumen mensual dado (lote = unidades por mes).

    python costos_pastiya.py            # imprime las tablas A, C, D y E en Markdown

Lo usa modelo-corregido.py (costo_caja) para recalcular VAN y punto de equilibrio.
Pesos de octubre/noviembre de 2026, con IVA (el monotributista no lo recupera).
"""
import copy
import math


def m(x):
    s = f"{abs(x):,.0f}".replace(",", ".")
    return ("−$ " if x < -0.5 else "$ ") + s


def fh(x, d=1):
    return f"{x:.{d}f}".replace(".", ",")


def pc(x, d=2):
    return f"{x * 100:.{d}f}".replace(".", ",") + " %"

# ----------------------------------------------------------------------------- fuentes
VER = "VERIFICADO (dueño, 03/11/2026)"
REL = "SIN VERIFICAR · relevamiento 28/10"
FRA = "SIN VERIFICAR · fragmento de buscador sin fecha"
DOC = "SIN VERIFICAR · estimación del documento 28/10"
SUP = "SUPUESTO (sin precio publicado)"
INF = "INFERENCIA"
MED = "SIN VERIFICAR · 2 medios oct-2026 (no abiertos)"

PRECIO = 80_000
LOTES = (1, 5, 20)
USD = 1_570  # documento 28/10: "$ 80.000 (≈ USD 51)" -> SIN VERIFICAR

P = {  # parametro: (valor, fuente, nota)
    "pla_kg": (18_000, REL, "PLA 1 kg (Candy-HO 28/10). Fragmentos sin fecha: $15.990-23.900"),
    "case_g": (230, INF, "carcasa de la foto ~190x120x40 mm, 7 tapas con bisagra + módulo: 200-260 g"),
    "print_h": (12.0, INF, "~20 g/h en una impresora de entrada: 9-14 h"),
    "printer_price": (465_975, FRA, "Creality Ender 3 V3 SE con 1 kg PLA (Megatone); otro fragmento ML $415.999"),
    "printer_life_h": (3_000, INF, "vida útil razonable de una impresora de entrada antes de una reparación grande"),
    "printer_life_m": (36, INF, "obsolescencia: 3 años"),
    "printer_maint": (0.10, INF, "boquillas, PTFE, cama: 10 % del precio a lo largo de la vida útil"),
    "printer_kw": (0.12, INF, "consumo medio imprimiendo PLA con cama a 60 °C"),
    "kwh": (159.128 * 1.30, FRA + " + INF", "Edenor R1 oct-2026 $159,128/kWh sin impuestos (todoenergias.com.ar) × 1,30 de impuestos (inferencia)"),
    "equip": (120_000, DOC, "soldador con soporte, multímetro, pinzas, pelacables (no incluye impresora)"),
    "equip_life_m": (36, INF, "3 años"),
    "rate": (8_000, INF, "Medio Oficial UOM rama 17 oct-2026 $5.447/h (2 medios) × 1,47 (SAC, vacaciones, feriados, contribuciones, ART)"),
    "ship_order": (6_500, REL, "envío de un paquete chico: el documento usa $5.000-8.000 ($6.500 en el modelo, canal ML)"),
    "ml_free": (33_000, FRA, "umbral de envío gratis sin Meli+ (con Meli+ $15.000 desde sept-2026, según prensa)"),
    "envio_cliente": (6_500, REL, "mismo envío de paquete chico; $0 si el cliente retira o paga el envío"),
    "cobro": (0.0429 * 1.21, REL, "link de Mercado Pago a 10 días 4,29 % + IVA 21 %. Fragmento: 4,61 % + IVA en PBA desde 06/03/2026"),
    "idc": (0.006, INF, "Ley 25.413: 0,6 % sobre créditos y 0,6 % sobre débitos en cuenta bancaria; no computable para monotributo"),
    "vps": (13_000, REL, "Hetzner CX23 € 5,99 + IVA"),
    "dominio": (8_500 / 12, REL, "dominio .com.ar"),
    "ia": (5_000, REL, "Gemini + Groq con margen"),
    "marketing": (30_000, DOC, "publicidad en redes (supuesto del documento)"),
}


def v(k):
    return P[k][0]


# Monotributo (ARCA desde 01/08/2026, venta de cosas muebles) + IIBB unificado CABA (Res. 285/AGIP/26).
# Copiado de modelo-financiero.py: SIN VERIFICAR (relevamiento 28/10).
CATS = [("A", 12_009_410.45, 49_527.18, 30_025), ("B", 17_595_182.74, 56_379.08, 43_990),
        ("C", 24_670_494.31, 64_530.58, 61_675), ("D", 30_628_651.43, 82_564.81, 76_570)]


def mono_cat(annual):
    for name, cap, nat, caba in CATS:
        if annual <= cap:
            return name, nat + caba
    return CATS[-1][0], CATS[-1][2] + CATS[-1][3]


def interp(tab, u):
    """tab = {1: a, 5: b, 20: c}: lineal en log(u); constante fuera de [1, 20]."""
    ks = sorted(tab)
    if u <= ks[0]:
        return tab[ks[0]]
    if u >= ks[-1]:
        return tab[ks[-1]]
    for a, b in zip(ks, ks[1:]):
        if a <= u <= b:
            t = (math.log(u) - math.log(a)) / (math.log(b) - math.log(a))
            return tab[a] + t * (tab[b] - tab[a])
    return tab[ks[-1]]


# ----------------------------------------------------------------------------- lista de materiales de hoy
def item(key, nombre, precio, fuente, grupo, pedido, cant, vendedor, link, busqueda=False, nota=""):
    return dict(key=key, nombre=nombre, precio=precio, fuente=fuente, grupo=grupo, pedido=pedido, cant=cant,
                vendedor=vendedor, link=link, busqueda=busqueda, nota=nota)


ML = "https://articulo.mercadolibre.com.ar/"
ITEMS_HOY = [
    item("d1", "Placa Wemos D1 mini clon (ESP8266, CH340, 4 MB)", 9_247.07, VER, "electronica", "ml_duaitek", "1",
         "Duaitek (tienda oficial ML)", ML + "MLA-685143455-_JM",
         nota="'Nodemcu Wemos D1 Mini Wifi Esp8266 Esp12f Compatible Arduino'; sin impuestos nacionales $8.368 (IVA 10,5 %)"),
    item("lcd", "Pantalla LCD 16x2 con módulo I2C PCF8574 soldado", 6_930, REL, "electronica", "ml_duaitek", "1",
         "Duaitek (candidata, ML)", ML + "MLA-671465994-display-lcd-16x2-1602-azul-c-i2c-serie-arduino-pic-arm-_JM",
         nota="alternativa TodoMicro: https://www.todomicro.com.ar/444-display-lcd-1602-con-modulo-i2c.html"),
    item("buzzer", "Buzzer ACTIVO 5 V, 12 mm (tipo SBT-1205, 4-7 V)", 3_881, REL, "electronica", "tienda", "1",
         "candidata ML", ML + "MLA-727147477-buzzer-5v-4-a-7v-activo-con-oscilador-85db-diametro-_JM",
         nota="NO el módulo de Candy-HO: suena con 0 en el pin (lógica invertida, habría que cambiar firmware)"),
    item("led", "LED RGB 5 mm, 4 patas, CÁTODO común", 304, REL, "electronica", "tienda", "1", "PatagoniaTec (candidata)",
         "https://compras.patagoniatec.com/productos/led-rgb-5mm-catodo-comun-4-patas-alto-brillo",
         nota="el firmware está configurado para cátodo común; ánodo común obliga a cambiarlo"),
    item("q", "Transistor NPN 2N2222A TO-92", 357, REL, "electronica", "tienda", "1", "—",
         "https://listado.mercadolibre.com.ar/transistor-2n2222a", busqueda=True),
    item("res", "Resistencias 1/4 W: 2×220 Ω, 100 kΩ, 47 kΩ, base del transistor", 222 / 4 * 5, REL, "electronica", "tienda",
         "5", "—", "https://listado.mercadolibre.com.ar/resistencias-1-4w", busqueda=True,
         nota="el relevamiento tenía 4 resistencias ($222); el armado real lleva 5 (+1 de 47k opcional D0-RST)"),
    item("btn", "Pulsadores tact switch 6×6 mm (CONFIRMAR, DÍA, HORA)", 882, REL, "electronica", "tienda", "3",
         "Candy-HO (pack x10, candidata)", "https://candy-ho.com/producto/10-x-push-button-boton-pulsador-tact-switch-6x6x7mm-arduino/",
         nota="verificar que la altura (7 mm) calce con los botones impresos de la carcasa"),
    item("pcb", "Placa perforada 5×7 cm", 2_844, REL, "electronica", "tienda", "1", "Proto Ptec (candidata ML)",
         ML + "MLA-1729680122-placa-experimental-pcb-perforada-5x7-doble-fr4-proto-ptec-_JM"),
    item("porta", "Portapilas 3×AA con tapa y llave de encendido", 2_990, REL, "electronica", "tienda", "1", "—",
         "https://listado.mercadolibre.com.ar/porta-pila-con-interruptor", busqueda=True,
         nota="que sea de 3 pilas (4,5 V), no de 2 ni de 4"),
    item("cables", "Cables, termocontraíble 2-3 mm, estaño, tornillos", 1_533, REL, "consumible", "tienda", "—", "—",
         "https://listado.mercadolibre.com.ar/estano-para-soldar-electronica", busqueda=True),
    item("cons", "Consumibles extra: flux, pegamento termofusible, alcohol isopropílico, malla desoldante", 600, SUP,
         "consumible", "local", "—", "—", "", nota="no estaban en la planilla"),
    item("pilas", "3 pilas AA alcalinas", 3_600, REL, "pilas", "local", "3", "Duracell blister x14 (candidata ML)",
         "https://www.mercadolibre.com.ar/pilas-aa-alcalinas-duracell-blister-14-unidades/p/MLA26786552"),
    item("caja", "Caja de cartón y manual impreso", 749, REL, "embalaje", "local", "1", "imprenta / local", ""),
    item("qr", "Etiqueta autoadhesiva con código PB-XXXXXX y QR del bot", 300, SUP, "embalaje", "local", "1", "imprenta", "",
         nota="no estaba en la planilla"),
    item("emb", "Embalaje para envío (caja exterior, film burbuja, cinta)", 800, SUP, "embalaje", "local", "1", "—", "",
         nota="no estaba en la planilla"),
]

# Horas por unidad, por tarea, para lotes de 1, 5 y 20 (INFERENCIA, ver justificación en el informe)
LOT_HOURS = {1: 2.0, 5: 3.0, 20: 4.0}  # buscar, pedir, recibir y controlar las compras: por LOTE
HOURS = {
    "Impresión: preparar, retirar, limpiar, ajustar tapas y bisagras": {1: 0.6, 5: 0.5, 20: 0.4},
    "Soldadura en plaqueta (cableado punto a punto)": {1: 2.5, 5: 2.0, 20: 1.6},
    "Retrabajo esperado (errores como el transistor y el LED del 27-28/10)": {1: 0.7, 5: 0.4, 20: 0.25},
    "Montaje en la carcasa": {1: 0.5, 5: 0.4, 20: 0.3},
    "Carga de firmware, alta en el servidor y etiqueta QR": {1: 0.4, 5: 0.3, 20: 0.2},
    "Prueba funcional (10 pasos + alarma real + sync)": {1: 0.75, 5: 0.5, 20: 0.4},
    "Embalaje y despacho": {1: 0.25, 5: 0.2, 20: 0.15},
    "Alta del cliente (Wi-Fi, vincular el bot, dudas)": {1: 0.5, 5: 0.4, 20: 0.35},
}
MERMA_E = {1: 0.10, 5: 0.06, 20: 0.04}   # componentes que fallan o se queman (INFERENCIA)
FAIL_PRINT = {1: 0.15, 5: 0.10, 20: 0.07}  # impresiones fallidas (INFERENCIA)
GARANTIA = {1: 0.08, 5: 0.06, 20: 0.05}  # unidades que vuelven en 12 meses (INFERENCIA)


def config_hoy():
    return dict(nombre="Hoy", items=copy.deepcopy(ITEMS_HOY), case_g=v("case_g"), print_h=v("print_h"),
                hours=copy.deepcopy(HOURS), lot_hours=dict(LOT_HOURS), merma_e=dict(MERMA_E),
                fail=dict(FAIL_PRINT), gar=dict(GARANTIA), printer=True, envio_cliente=v("envio_cliente"),
                cobro=v("cobro"), vol_delta=0.0, import_fn=None, one_time=[], pedidos_tienda=1, notas=[])


# ----------------------------------------------------------------------------- la cuenta
def envio_compras(cfg, u):
    """Envío de las compras del lote, prorrateado por unidad. Devuelve (monto por unidad, detalle)."""
    det = []
    tot_ml = sum(i["precio"] for i in cfg["items"] if i["pedido"] == "ml_duaitek") * u
    s = 0.0
    if tot_ml:
        c = 0 if tot_ml >= v("ml_free") else v("ship_order")
        s += c
        det.append(f"MercadoLibre (D1 mini + LCD): ${tot_ml:,.0f} {'≥' if c == 0 else '<'} umbral -> ${c:,.0f}")
    if any(i["pedido"] == "tienda" for i in cfg["items"]):
        s += v("ship_order") * cfg["pedidos_tienda"]
        det.append(f"tienda de electrónica: {cfg['pedidos_tienda']} envío(s) pagos (supuesto conservador)")
    if cfg["printer"] and cfg["case_g"]:
        need = cfg["case_g"] * (1 + interp(cfg["fail"], u)) * u
        spools = math.ceil(need / 1000)
        c = 0 if spools * v("pla_kg") >= v("ml_free") else v("ship_order")
        s += c * need / (spools * 1000)  # prorrateado por lo que se consume del rollo
        det.append(f"filamento: {spools} rollo(s) -> ${c:,.0f} prorrateado por gramos")
    return s / u, det


def costo(u, precio=PRECIO, cfg=None, rate=None):
    """Costo completo de UNA unidad cuando se producen u por mes. Devuelve dict con líneas y subtotales."""
    cfg = cfg or config_hoy()
    rate = v("rate") if rate is None else rate
    L = []  # (bloque, concepto, monto, fuente)

    elec = sum(i["precio"] for i in cfg["items"] if i["grupo"] == "electronica")
    mats = sum(i["precio"] for i in cfg["items"] if i["grupo"] in ("electronica", "pilas"))
    L.append(("produccion", "Componentes electrónicos, portapilas y pilas (con IVA)", mats, "ver lista D"))
    if cfg["vol_delta"] and u >= 10:
        L.append(("produccion", "Descuento por comprar 10-100 de cada cosa", -cfg["vol_delta"], REL + " (total por volumen)"))
    imp = 0.0
    if cfg["import_fn"]:
        for concepto, monto, fte in cfg["import_fn"](u):
            L.append(("produccion", concepto, monto, fte))
            imp += monto
    sh, _ = envio_compras(cfg, u)
    L.append(("produccion", "Envío de las compras, prorrateado", sh, REL + " / " + FRA + " (umbral)"))
    L.append(("produccion", f"Merma de componentes ({pc(interp(cfg['merma_e'], u), 0)} de la electrónica)",
              interp(cfg["merma_e"], u) * elec, INF))
    cons = sum(i["precio"] for i in cfg["items"] if i["grupo"] == "consumible")
    L.append(("produccion", "Consumibles de soldadura y armado", cons, REL + " + " + SUP))
    fil = 0.0
    if cfg["case_g"]:
        f = interp(cfg["fail"], u)
        g = cfg["case_g"] * (1 + f)
        h = cfg["print_h"] * (1 + f)
        fil = g / 1000 * v("pla_kg")
        L.append(("produccion", f"Carcasa: filamento {cfg['case_g']:.0f} g + {pc(f, 0)} de impresiones fallidas",
                  fil, REL + " ($/kg) + " + INF + " (g)"))
        L.append(("produccion", f"Carcasa: energía {h:.1f} h × {v('printer_kw') * 1000:.0f} W", h * v("printer_kw") * v("kwh"), FRA + " + " + INF))
        n_use = v("printer_life_h") / h
        n_time = v("printer_life_m") * u
        L.append(("produccion", f"Carcasa: amortización de la impresora ({'por horas' if n_use < n_time else 'por tiempo: se usa poco'})",
                  v("printer_price") / min(n_use, n_time), FRA + " (precio) + " + INF + " (vida)"))
        L.append(("produccion", "Carcasa: mantenimiento de la impresora (boquillas, PTFE, cama)",
                  v("printer_price") * v("printer_maint") / v("printer_life_h") * h, INF))
    L.append(("produccion", "Amortización de herramientas (3 años)", v("equip") / (v("equip_life_m") * u), DOC))
    hrs = interp(cfg["lot_hours"], u) / u + sum(interp(t, u) for t in cfg["hours"].values())
    L.append(("produccion", f"Mano de obra: {fh(hrs)} h × {m(rate)}", hrs * rate, INF))
    emb = sum(i["precio"] for i in cfg["items"] if i["grupo"] == "embalaje")
    L.append(("produccion", "Caja, manual, etiqueta con QR y embalaje de envío", emb, REL + " + " + SUP))
    compras = mats + sh + cons + emb + imp + fil + (-cfg["vol_delta"] if cfg["vol_delta"] and u >= 10 else 0)

    L.append(("venta", "Envío al cliente", cfg["envio_cliente"], REL))
    L.append(("venta", f"Comisión de cobro con IVA ({pc(cfg['cobro'])})", cfg["cobro"] * precio, REL))
    L.append(("venta", "Impuesto a los débitos y créditos (0,6 % cobro + 0,6 % compras)", v("idc") * (precio + compras), INF))
    rep = elec + 2 * rate + 2 * v("ship_order")
    L.append(("venta", f"Garantía: {pc(interp(cfg['gar'], u), 0)} vuelven × reposición {m(rep)}", interp(cfg["gar"], u) * rep, INF))

    cat, cuota = mono_cat(u * precio * 12)
    L.append(("fijo_imp", f"Monotributo + IIBB CABA (cat. {cat}, {m(cuota)}/mes ÷ {u})", cuota / u, REL))
    otros = v("vps") + v("dominio") + v("ia") + v("marketing")
    L.append(("fijo_otro", f"Servidor, dominio, IA y publicidad ({m(otros)}/mes ÷ {u})", otros / u, REL + " / " + DOC))

    tot = {b: sum(x for bb, _, x, _ in L if bb == b) for b in ("produccion", "venta", "fijo_imp", "fijo_otro")}
    out = dict(lineas=L, horas=hrs, producir=tot["produccion"], variable=tot["produccion"] + tot["venta"], materiales=compras)
    out["con_impuestos"] = out["variable"] + tot["fijo_imp"]
    out["completo"] = out["con_impuestos"] + tot["fijo_otro"]
    amort = sum(x for b, c, x, _ in L if c.startswith("Amortización") or "amortización de la impresora" in c)
    out["caja"] = out["variable"] - amort  # para el flujo de fondos: impresora y herramientas van a la inversión
    out["amort"] = amort
    return out


def costo_caja(u, precio=PRECIO, cfg=None, rate=None):
    """Costo variable de caja por unidad (pesos de oct-2026) para el modelo: sin amortizaciones ni fijos."""
    return costo(max(1, int(round(u))), precio, cfg, rate)["caja"]


# ----------------------------------------------------------------------------- variantes y soluciones
def set_hours(cfg, **kw):
    names = {"post": "Impresión", "sold": "Soldadura", "re": "Retrabajo", "mont": "Montaje", "fw": "Carga",
             "prueba": "Prueba", "emb": "Embalaje", "cli": "Alta del cliente"}
    for k, tab in kw.items():
        for name in cfg["hours"]:
            if name.startswith(names[k]):
                cfg["hours"][name] = tab
    return cfg


REL_TOTAL_HOY = sum(i["precio"] for i in ITEMS_HOY if i["fuente"] == REL)


def drop(cfg, *keys):
    """Saca componentes; el descuento por volumen (que es sobre la lista completa) se achica en proporción."""
    cfg["items"] = [i for i in cfg["items"] if i["key"] not in keys]
    if cfg.get("vol_delta"):
        kept = sum(i["precio"] for i in cfg["items"] if i["fuente"] == REL and i["key"] in {x["key"] for x in ITEMS_HOY})
        cfg["vol_delta"] = (39_934 - 32_117) * kept / REL_TOTAL_HOY
    return cfg


def add(cfg, *items):
    cfg["items"].extend(items)
    return cfg


def pcb_import(order_sizes, board_usd, ship_usd, gestion_usd=10):
    """Placas importadas por courier dentro de la franquicia de USD 400: paga IVA 21 % sobre CIF (inferencia)."""
    def fn(u):
        q = next(q for q in sorted(order_sizes) if q >= u) if u <= max(order_sizes) else max(order_sizes)
        usd = board_usd[q] + ship_usd[q] + gestion_usd
        ars = usd * 1.21 * USD
        return [(f"Placa de circuito propia (pedido de {q}: USD {board_usd[q]} + envío {ship_usd[q]} + gestión {gestion_usd}, + IVA 21 %)",
                 ars / q, FRA + " (USD 2 por 5) + " + INF + " (resto)")]
    return fn


def sol_comprado_mejor():
    c = config_hoy()
    c["nombre"] = "1. Mismo diseño, comprado mejor"
    for i in c["items"]:
        if i["pedido"] == "tienda":
            i["pedido"] = "ml_duaitek"  # todo en un solo vendedor grande
    c["pedidos_tienda"] = 0
    c["vol_delta"] = 39_934 - 32_117  # relevamiento 28/10: total minorista vs total comprando 10-100
    c["case_g"], c["print_h"] = 160, 8.5  # carcasa optimizada (paredes y relleno)
    c["notas"] = ["un solo vendedor con todo (envío gratis desde el lote de 2-3)", "carcasa optimizada 160 g / 8,5 h (inferencia)",
                  "desde 10/mes, descuento por volumen del relevamiento 28/10 (sin detalle, SIN VERIFICAR)"]
    return c


def sol_pcb():
    c = sol_comprado_mejor()
    c["nombre"] = "2. Mismo diseño + placa de circuito propia"
    drop(c, "pcb")
    for i in c["items"]:
        if i["key"] == "cables":
            i["precio"] = 900
            i["fuente"] = SUP
            i["nombre"] = "Cables con conectores, estaño, tornillos (menos cable suelto)"
    add(c, item("jst", "Conectores JST/Dupont para LCD, botones, buzzer y pilas", 1_200, SUP, "electronica", "ml_duaitek", "1 juego",
                "—", "https://listado.mercadolibre.com.ar/conectores-jst-xh-2.54", busqueda=True))
    c["import_fn"] = pcb_import({5: None, 30: None, 100: None}, {5: 2, 30: 9, 100: 25}, {5: 20, 30: 25, 100: 35})
    set_hours(c, sold={1: 1.0, 5: 0.8, 20: 0.6}, re={1: 0.3, 5: 0.15, 20: 0.1}, mont={1: 0.4, 5: 0.3, 20: 0.2})
    c["merma_e"] = {1: 0.07, 5: 0.04, 20: 0.03}
    c["gar"] = {1: 0.05, 5: 0.04, 20: 0.03}
    c["one_time"] = [("Diseño de la placa (KiCad) y revisión: 20 h", 20 * v("rate"), INF),
                     ("Primer pedido de prueba (5 placas, puesto)", (2 + 20 + 10) * 1.21 * USD, FRA + " + " + INF)]
    return c


def sol_pastillero_comercial():
    c = sol_comprado_mejor()
    c["nombre"] = "3. Pastillero semanal comercial + módulo impreso"
    add(c, item("pastillero", "Pastillero semanal 7 días comercial", 3_090, FRA, "electronica", "ml_duaitek", "1",
                "candidata ML", "https://www.mercadolibre.com.ar/pastillero-semanal-7-dias-portatil-compacto-organizador-color-negro/p/MLA28540653"))
    c["case_g"], c["print_h"] = 80, 4.0
    set_hours(c, post={1: 0.3, 5: 0.25, 20: 0.2}, mont={1: 0.5, 5: 0.4, 20: 0.3})
    c["one_time"] = [("Rediseñar la carcasa como módulo lateral: 8 h", 8 * v("rate"), INF)]
    return c


def sol_minima():
    c = sol_comprado_mejor()
    c["nombre"] = "4. Mínima: sin pantalla, botón grande iluminado"
    drop(c, "lcd", "q")
    for i in c["items"]:
        if i["key"] == "res":
            i["precio"] = 222 / 4 * 5  # 220 Ω ×2, divisor ×2, base del transistor del LED del botón
        if i["key"] == "btn":
            i["precio"], i["nombre"], i["cant"] = 882 / 3, "Pulsador 6×6 escondido (Wi-Fi / reinicio)", "1"
    add(c, item("arcade", "Pulsador arcade 30 mm con LED de 5 V", 3_500, FRA, "electronica", "ml_duaitek", "1",
                "candidata ML", ML + "MLA-1151947628-boton-pulsador-arcade-con-luz-led-30mm-colores-premium-hobb-_JM"),
        item("q2", "Transistor para el LED del botón", 357, REL, "electronica", "ml_duaitek", "1", "—",
             "https://listado.mercadolibre.com.ar/transistor-2n2222a", busqueda=True))
    c["case_g"], c["print_h"] = 150, 8.0
    set_hours(c, sold={1: 2.0, 5: 1.6, 20: 1.3}, re={1: 0.5, 5: 0.3, 20: 0.2}, prueba={1: 0.6, 5: 0.4, 20: 0.3},
              cli={1: 0.8, 5: 0.7, 20: 0.6})
    c["one_time"] = [("Firmware sin pantalla: estados, Wi-Fi por portal, patrones de luz, ADR de pines: 40 h", 40 * v("rate"), INF)]
    return c


def sol_usb(respaldo=True):
    c = sol_comprado_mejor()
    add(c, item("cargador", "Cargador 5 V 1 A con cable micro USB", 7_000, FRA, "electronica", "ml_duaitek", "1", "candidata ML",
                "https://listado.mercadolibre.com.ar/cargador-5v-1a-micro-usb", busqueda=True))
    if respaldo:
        c["nombre"] = "5a. Enchufado a USB + pilas de respaldo"
        add(c, item("diodos", "2 diodos Schottky 1N5819 (USB y pilas sin pelearse)", 600, SUP, "electronica", "ml_duaitek", "2",
                    "—", "https://listado.mercadolibre.com.ar/diodo-1n5819", busqueda=True))
        set_hours(c, sold={1: 2.7, 5: 2.15, 20: 1.75})
        c["one_time"] = [("Firmware: % de pilas con el diodo, modo enchufado: 6 h", 6 * v("rate"), INF)]
    else:
        c["nombre"] = "5b. Enchufado a USB, sin pilas"
        drop(c, "porta", "pilas")
        for i in c["items"]:
            if i["key"] == "res":
                i["precio"] = 222 / 4 * 3
        set_hours(c, sold={1: 2.2, 5: 1.75, 20: 1.4})
        c["one_time"] = [("Firmware: sin pilas, qué hacer al volver la luz sin hora: 8 h", 8 * v("rate"), INF)]
    return c


def sol_esp32c3():
    c = sol_comprado_mejor()
    c["nombre"] = "6. ESP32-C3 en placa ensamblada (PCBA)"
    drop(c, "d1", "buzzer", "led", "q", "res", "btn", "pcb")
    for i in c["items"]:
        if i["key"] == "cables":
            i["precio"], i["fuente"] = 800, SUP

    def fn(u):
        q = 20 if u < 20 else 100  # con 20/mes se compran 100 placas (5 meses de stock)
        usd_board = {20: 14.0, 100: 7.0}[q]  # módulo 2-4 + PCB 0,5-3 + buzzer, botones, LED, regulador (08-PRODUCCION, inferencia)
        fob = usd_board * q + {20: 35, 100: 50}[q]
        landed = fob * 1.66 * USD + 200 * USD  # régimen general (no courier): DIE+TE+IVA+percepciones ~66 % + despachante ~USD 200
        return [(f"Placa ensamblada ESP32-C3 (pedido de {q}, importación por régimen general)", landed / q, INF + " (08-PRODUCCION: US$ 2-4 el módulo)")]
    c["import_fn"] = fn
    add(c, item("tact", "Botones 6×6 sueltos para el frente", 882, REL, "electronica", "ml_duaitek", "3", "—", ""))
    set_hours(c, sold={1: 0.3, 5: 0.3, 20: 0.25}, re={1: 0.1, 5: 0.1, 20: 0.05}, fw={1: 0.2, 5: 0.15, 20: 0.1},
              prueba={1: 0.4, 5: 0.3, 20: 0.25}, mont={1: 0.4, 5: 0.3, 20: 0.2})
    c["merma_e"] = {1: 0.05, 5: 0.03, 20: 0.02}
    c["gar"] = {1: 0.04, 5: 0.03, 20: 0.025}
    c["one_time"] = [("Diseño de la placa ensamblada: 40 h", 40 * v("rate"), INF),
                     ("Portar el firmware (src/hal) + ADR + pruebas: 100 h", 100 * v("rate"), INF),
                     ("Dos rondas de prototipos ensamblados", 2 * 120 * 1.66 * USD, INF)]
    return c


def sol_kit():
    c = sol_comprado_mejor()
    c["nombre"] = "7a. Kit para que lo arme el cliente"
    set_hours(c, sold={1: 0, 5: 0, 20: 0}, re={1: 0, 5: 0, 20: 0}, mont={1: 0, 5: 0, 20: 0},
              prueba={1: 0.15, 5: 0.1, 20: 0.1}, cli={1: 1.5, 5: 1.3, 20: 1.2})
    for i in c["items"]:
        if i["key"] == "caja":
            i["precio"] = 749 + 1_000
            i["nombre"] = "Caja, manual y guía de armado impresa (más larga)"
            i["fuente"] = REL + " + " + SUP
    c["gar"] = {1: 0.15, 5: 0.12, 20: 0.10}
    c["one_time"] = [("Guía de armado para principiantes, con fotos: 15 h", 15 * v("rate"), INF)]
    return c


def sol_alarma_comercial():
    c = sol_comprado_mejor()
    c["nombre"] = "7b. Pastillero con alarma comercial + conectividad"
    drop(c, "lcd", "buzzer", "led", "q", "btn")
    add(c, item("lisfar", "Pastillero con alarma Lisfar PTF-58", 40_899, REL + " (competencia, Dr. Zeta)", "electronica",
                "ml_duaitek", "1", "Dr. Zeta", ""),
        item("opto", "Optoacopladores y cables para leer su alarma y su botón", 1_000, SUP, "electronica", "ml_duaitek", "2", "—", ""))
    c["case_g"], c["print_h"] = 50, 2.5
    set_hours(c, sold={1: 2.5, 5: 2.0, 20: 1.7}, re={1: 0.8, 5: 0.5, 20: 0.4})
    c["one_time"] = [("Ingeniería inversa del pastillero comercial + firmware nuevo: 50 h", 50 * v("rate"), INF)]
    return c


SOLUCIONES = [config_hoy, sol_comprado_mejor, sol_pcb, sol_pastillero_comercial, sol_minima,
              lambda: sol_usb(True), lambda: sol_usb(False), sol_esp32c3, sol_kit, sol_alarma_comercial]


# ----------------------------------------------------------------------------- salida


def tabla_A(precio=PRECIO, cfg=None, rate=None):
    cs = {u: costo(u, precio, cfg, rate) for u in LOTES}
    rows = ["| Concepto | 1 unidad/mes | Lote de 5/mes | Lote de 20/mes | Fuente |", "|---|---:|---:|---:|---|"]
    n = len(cs[1]["lineas"])
    blk_names = {"produccion": "**Costo de producir**", "venta": "**Costo variable de producir y vender**",
                 "fijo_imp": "**Con monotributo e IIBB prorrateados**", "fijo_otro": "**Costo completo (con servidor, IA y publicidad)**"}
    keys = {"produccion": "producir", "venta": "variable", "fijo_imp": "con_impuestos", "fijo_otro": "completo"}
    prev = cs[1]["lineas"][0][0]
    for k in range(n):
        b = cs[1]["lineas"][k][0]
        if b != prev:
            rows.append(f"| {blk_names[prev]} | " + " | ".join(f"**{m(cs[u][keys[prev]])}**" for u in LOTES) + " | |")
            prev = b
        concepto = cs[20]["lineas"][k][1] if "Mano de obra" in cs[20]["lineas"][k][1] else cs[1]["lineas"][k][1]
        if "Mano de obra" in concepto:
            concepto = "Mano de obra (" + " / ".join(fh(cs[u]['horas']) + " h" for u in LOTES) + " × " + m(rate or v('rate')) + "/h)"
        if "Merma" in concepto:
            concepto = "Merma de componentes (10 % / 6 % / 4 % de la electrónica)"
        if "Garantía" in concepto:
            concepto = "Garantía: 8 % / 6 % / 5 % vuelven × reposición"
        if "Monotributo" in concepto:
            concepto = "Monotributo + IIBB CABA, cuota ÷ unidades (" + " / ".join(mono_cat(u * precio * 12)[0] for u in LOTES) + ")"
        if "Servidor" in concepto:
            concepto = "Servidor, dominio, IA y publicidad ($ 48.708/mes ÷ unidades)"
        if "energía" in concepto:
            concepto = "Carcasa: energía de la impresora"
        if "amortización de la impresora" in concepto:
            concepto = "Carcasa: amortización de la impresora (por tiempo con 1 y 5/mes; por horas con 20/mes)"
        if "filamento" in concepto:
            concepto = f"Carcasa: filamento ({(cfg or config_hoy())['case_g']:.0f} g + impresiones fallidas)"
        rows.append(f"| {concepto} | " + " | ".join(m(cs[u]["lineas"][k][2]) for u in LOTES) + f" | {cs[1]['lineas'][k][3]} |")
    rows.append(f"| {blk_names[prev]} | " + " | ".join(f"**{m(cs[u][keys[prev]])}**" for u in LOTES) + " | |")
    rows.append(f"| Margen contra el precio de {m(precio)} (sobre el costo variable) | " + " | ".join(m(precio - cs[u]["variable"]) for u in LOTES) + " | |")
    return "\n".join(rows), cs


def tabla_E(precio=PRECIO):
    rows = ["| Solución | Costo variable 1 / 5 / 20 | Con monotributo e IIBB 1 / 5 / 20 | Costo completo 1 / 5 / 20 | Horas por unidad (lote 5) | Inversión única |",
            "|---|---|---|---|---:|---:|"]
    res = []
    for f in SOLUCIONES:
        cfg = f()
        cs = {u: costo(u, precio, cfg) for u in LOTES}
        one = sum(x[1] for x in cfg["one_time"])
        res.append((cfg["nombre"], cs, one, cfg))
        rows.append(f"| {cfg['nombre']} | " + " / ".join(m(cs[u]["variable"]) for u in LOTES) + " | "
                    + " / ".join(m(cs[u]["con_impuestos"]) for u in LOTES) + " | "
                    + " / ".join(m(cs[u]["completo"]) for u in LOTES) + f" | {fh(cs[5]['horas'])} | {m(one)} |")
    return "\n".join(rows), res


def tabla_D(cfg, titulo):
    rows = [f"**{titulo}**", "", "| Componente | Producto exacto | Vendedor | Precio con impuestos | Verificado | Cant. por pastillero | Subtotal | Enlace |",
            "|---|---|---|---:|---|---|---:|---|"]
    tot = 0
    for i in cfg["items"]:
        tot += i["precio"]
        verif = "sí, 03/11/2026 (dueño; hora no informada)" if i["fuente"] == VER else "no · " + i["fuente"].replace("SIN VERIFICAR · ", "")
        link = (i["link"] + " (búsqueda)") if i["busqueda"] else (i["link"] or "—")
        rows.append(f"| {i['key']} | {i['nombre']} | {i['vendedor']} | {m(i['precio'])} | {verif} | {i['cant']} | {m(i['precio'])} | {link} |")
    g = cfg["case_g"]
    if g:
        rows.append(f"| carcasa | Filamento PLA 1,75 mm, {g:.0f} g por pastillero (rollo de 1 kg) | Grilon3 (candidata ML) | {m(v('pla_kg'))} el kg | no · relevamiento 28/10 | {g:.0f} g | {m(g / 1000 * v('pla_kg'))} | https://www.mercadolibre.com.ar/filamento-3d-grilon3-pla-de-175mm-y-1kg-amarillo/p/MLA10895578 |")
        tot += g / 1000 * v("pla_kg")
    rows.append(f"| **Total materiales por unidad** | | | | | | **{m(tot)}** | |")
    return "\n".join(rows), tot


if __name__ == "__main__":
    t, cs = tabla_A()
    print("## A. Costo real de producir una unidad (armado de hoy, $80.000)\n")
    print(t)
    print("\nHoras por tarea:")
    for name, tab in HOURS.items():
        print(f"  {name}: {tab}")
    print(f"  Compras por lote: {LOT_HOURS}")
    for u in LOTES:
        _, det = envio_compras(config_hoy(), u)
        print(f"  envíos lote {u}: {det}")
    print("\n## A a $99.000\n")
    print(tabla_A(99_000)[0])
    print("\n## A con mano de obra a $6.000/h (valor de la planilla)\n")
    print(tabla_A(80_000, rate=6_000)[0])
    print("\n## E. Soluciones\n")
    print(tabla_E()[0])
    print("\n## D. Lista de compras\n")
    print(tabla_D(config_hoy(), "Armado actual")[0])
    print()
    print(tabla_D(sol_comprado_mejor(), "Con los cambios recomendados para el piloto")[0])
