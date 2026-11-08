"""Motor del asesor: lee la cartera (foto JSON o API de IOL), aplica las reglas de reglas.yaml y produce
diagnósticos, el costo de cualquier cambio, la recomendación del aporte del mes y los textos de los avisos.
No opera. Nada de acá llama a comprar ni vender."""
import datetime as dt
import json, os
import yaml

HERE = os.path.dirname(os.path.abspath(__file__))


def cargar_reglas(path=None):
    with open(path or os.path.join(HERE, "reglas.yaml"), encoding="utf-8") as f:
        return yaml.safe_load(f)


def cargar_cartera(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def pesos(n):
    return "ARS " + f"{n:,.0f}".replace(",", ".")


class Analisis:
    def __init__(self, cartera, reglas):
        self.c, self.r = cartera, reglas
        self.total = float(cartera.get("total") or sum(p["valorizado"] for p in cartera["posiciones"]) + float(cartera.get("saldo_pesos", 0)))
        self.por_simbolo = {p["simbolo"]: float(p["valorizado"]) for p in cartera["posiciones"]}
        self.bloque_de = {}
        for nombre, b in reglas["bloques"].items():
            for s in b["simbolos"]:
                self.bloque_de[s] = nombre

    # --- pesos ---
    def peso(self, simbolo):
        return 100 * self.por_simbolo.get(simbolo, 0) / self.total if self.total else 0

    def peso_bloque(self, nombre):
        s = sum(self.por_simbolo.get(x, 0) for x in self.r["bloques"][nombre]["simbolos"])
        if nombre == "liquidez":
            s += float(self.c.get("saldo_pesos", 0))
        return 100 * s / self.total if self.total else 0

    def peso_emisor(self, emisor):
        tot = 0.0
        for b in self.r["bloques"].values():
            for s, e in (b.get("emisor") or {}).items():
                if e == emisor:
                    tot += self.por_simbolo.get(s, 0)
        return 100 * tot / self.total if self.total else 0

    def emisores(self):
        out = set()
        for b in self.r["bloques"].values():
            out.update((b.get("emisor") or {}).values())
        return sorted(out)

    # --- reglas ---
    def incumplimientos(self):
        L = self.r["limites"]; out = []
        for e in self.emisores():
            p = self.peso_emisor(e)
            if p > L["tope_emisor_pct"]:
                out.append({"regla": "tope_emisor", "quien": e, "valor": round(p, 1), "limite": L["tope_emisor_pct"],
                            "texto": f"{e} pesa {p:.1f} % y el tope es {L['tope_emisor_pct']} % (objetivo {L['objetivo_emisor_pct']} %). Se baja con los aportes, no vendiendo."})
        for nombre, b in self.r["bloques"].items():
            p = self.peso_bloque(nombre)
            if nombre != "liquidez" and p > L["tope_sector_pct"]:
                out.append({"regla": "tope_sector", "quien": nombre, "valor": round(p, 1), "limite": L["tope_sector_pct"], "texto": f"El bloque {nombre} pesa {p:.1f} %, sobre el tope de {L['tope_sector_pct']} %."})
            if abs(p - b["objetivo_pct"]) > L["banda_rebalanceo_pp"]:
                out.append({"regla": "banda", "quien": nombre, "valor": round(p, 1), "limite": b["objetivo_pct"], "texto": f"{nombre}: {p:.1f} % contra objetivo {b['objetivo_pct']} % (banda ±{L['banda_rebalanceo_pp']} pp)."})
        liq = self.peso_bloque("liquidez")
        if liq < L["liquidez_minima_pct"]:
            out.append({"regla": "liquidez", "quien": "liquidez", "valor": round(liq, 1), "limite": L["liquidez_minima_pct"], "texto": f"Liquidez {liq:.1f} %, mínimo {L['liquidez_minima_pct']} %: lo nuevo va primero al fondo."})
        return out

    # --- costos ---
    def costo_ida_vuelta(self, monto):
        C = self.r["costos"]
        por_lado = monto * (C["comision_pct"] / 100) * (1 + C["iva_pct"] / 100) + monto * C["derechos_mercado_pct"] / 100
        if C.get("comision_minima_ars"):
            por_lado = max(por_lado, C["comision_minima_ars"] * (1 + C["iva_pct"] / 100))
        spread = monto * C["spread_estimado_pct"] / 100
        total = 2 * por_lado + spread
        return {"por_lado": round(por_lado, 2), "spread": round(spread, 2), "total": round(total, 2), "pct": round(100 * total / monto, 2) if monto else 0,
                "ventaja_minima_pct": round(100 * total / monto * self.r["limites"]["minimo_ventaja_sobre_costo"], 2) if monto else 0}

    # --- aporte ---
    def recomendar_aporte(self, monto, precios_unidad=None):
        """Dónde va el aporte: liquidez hasta el mínimo, después el bloque más lejos de su objetivo por debajo,
        nunca un bloque o emisor sobre su tope. precios_unidad: {simbolo: precio} para ver si alcanza para una unidad."""
        L = self.r["limites"]; precios_unidad = precios_unidad or {}
        total_nuevo = self.total + monto
        pasos = []; restante = monto
        liq_ars = sum(self.por_simbolo.get(x, 0) for x in self.r["bloques"]["liquidez"]["simbolos"]) + float(self.c.get("saldo_pesos", 0))
        falta_liq = max(0.0, L["liquidez_minima_pct"] / 100 * total_nuevo - liq_ars)
        if falta_liq > 0:
            a_liq = min(restante, falta_liq); restante -= a_liq
            pasos.append({"destino": "liquidez (fondo de liquidez o Lecap corta)", "monto": round(a_liq, 0), "razon": f"la liquidez está en {self.peso_bloque('liquidez'):.1f} % y el mínimo es {L['liquidez_minima_pct']} %", "costo": 0.0})
        if restante > 0:
            candidatos = []
            for nombre, b in self.r["bloques"].items():
                if nombre == "liquidez": continue
                peso_nuevo = 100 * sum(self.por_simbolo.get(x, 0) for x in b["simbolos"]) / total_nuevo
                deficit = b["objetivo_pct"] - peso_nuevo
                sobre_tope_emisor = any(self.peso_emisor(e) >= L["objetivo_emisor_pct"] for e in (b.get("emisor") or {}).values())
                if deficit > 0 and not sobre_tope_emisor and peso_nuevo < L["tope_sector_pct"]:
                    candidatos.append((deficit, nombre, b))
            candidatos.sort(reverse=True)
            if candidatos:
                deficit, nombre, b = candidatos[0]
                simbolo = b["simbolos"][0] if len(b["simbolos"]) == 1 else min(b["simbolos"], key=lambda s: self.por_simbolo.get(s, 0))
                precio = precios_unidad.get(simbolo)
                costo = self.costo_ida_vuelta(restante)["por_lado"]
                nota = ""
                if precio and precio > restante:
                    nota = f" Una unidad de {simbolo} vale {pesos(precio)} y el aporte no alcanza: se junta en el fondo hasta el mes que viene."
                    pasos.append({"destino": "liquidez (esperar para juntar una unidad)", "monto": round(restante, 0), "razon": nota.strip(), "costo": 0.0})
                else:
                    pasos.append({"destino": f"{nombre} ({simbolo})", "monto": round(restante, 0), "razon": f"es el bloque más lejos de su objetivo por debajo ({deficit:.1f} pp)" + nota, "costo": round(costo, 0)})
            else:
                pasos.append({"destino": "liquidez", "monto": round(restante, 0), "razon": "ningún bloque está por debajo de su objetivo sin pasarse de un tope", "costo": 0.0})
        return pasos

    # --- medidas ---
    def en_usd(self, ars):
        mep = float(self.c.get("dolar_mep") or 0)
        return ars / mep if mep else None


# --------- textos de los avisos (deterministas; un LLM solo los pule si hay clave) ---------
def texto_apertura(an, mercado=None):
    m = mercado or {}
    inc = an.incumplimientos()
    lineas = [f"Apertura {dt.date.today().strftime('%d/%m')}: cartera {pesos(an.total)}" + (f" (USD {an.en_usd(an.total):,.0f} MEP)" if an.en_usd(an.total) else "")]
    if m.get("sp500_var_pct") is not None: lineas.append(f"S&P 500 ayer: {m['sp500_var_pct']:+.2f} %. Dólar MEP {m.get('mep', 's/d')}, CCL {m.get('ccl', 's/d')}.")
    if m.get("agenda"): lineas.append("Agenda: " + "; ".join(m["agenda"][:3]))
    if m.get("ny_abre"): lineas.append(f"Nueva York abre a las {m['ny_abre']} hora argentina.")
    lineas.append("Reglas: " + ("; ".join(i["texto"] for i in inc[:3]) if inc else "todas en orden."))
    lineas.append("Hoy: nada que hacer." if not any(i["regla"] in ("caida",) for i in inc) else "Hoy: revisar la posición marcada.")
    return "\n".join(lineas)


def texto_mediodia(an, mercado=None):
    m = mercado or {}
    movs = [f"{s} {v:+.1f} %" for s, v in (m.get("variaciones") or {}).items() if abs(v) >= 2]
    saldo = float(an.c.get("saldo_pesos", 0))
    lineas = []
    if saldo > 1000: lineas.append(f"Tenés {pesos(saldo)} en pesos sin invertir: conviene pasarlos al fondo de liquidez antes del cierre.")
    if movs: lineas.append("Se movieron más de 2 %: " + ", ".join(movs) + ".")
    if m.get("cupones"): lineas.append("Esta semana acreditan: " + "; ".join(m["cupones"]))
    return "\n".join(lineas) if lineas else "Mediodía: sin novedades."


def texto_cierre(an, mercado=None):
    m = mercado or {}
    var = float(an.c.get("variacion_dia_ars", 0))
    usd_hoy = an.en_usd(an.total)
    lineas = [f"Cierre: {pesos(an.total)} ({var:+,.0f} en el día)".replace(",", ".") + (f"; USD {usd_hoy:,.0f} MEP" if usd_hoy else "")]
    if m.get("sp500_var_pct") is not None: lineas.append(f"Referencias: S&P 500 {m['sp500_var_pct']:+.2f} %, dólar MEP {m.get('mep_var_pct', 0):+.2f} %.")
    for nombre in an.r["bloques"]:
        lineas.append(f"  {nombre}: {an.peso_bloque(nombre):.1f} % (objetivo {an.r['bloques'][nombre]['objetivo_pct']} %)")
    c = an.costo_ida_vuelta(an.total * 0.1)
    lineas.append(f"Costo de mover un 10 % de la cartera: {pesos(c['total'])} ({c['pct']} %); una rotación solo se justifica con ventaja esperada de {c['ventaja_minima_pct']} % o más.")
    lineas.append("Recomendación para mañana: no operar. Lo que está fuera de banda se corrige con el aporte del mes.")
    return "\n".join(lineas)


def texto_aporte(an, monto, precios_unidad=None):
    pasos = an.recomendar_aporte(monto, precios_unidad)
    lineas = [f"Llegaron {pesos(monto)}. Según tus reglas:"]
    for p in pasos:
        lineas.append(f"  {pesos(p['monto'])} a {p['destino']}: {p['razon']}" + (f" Costo de compra aprox. {pesos(p['costo'])}." if p['costo'] else ""))
    alt = "Alternativa: dejar todo en el fondo de liquidez y decidir el mes que viene; no cuesta nada y no pierde contra la inflación de corto plazo."
    lineas.append(alt)
    return "\n".join(lineas)


def texto_semanal(an, historial=None):
    h = historial or {}
    lineas = ["Resumen semanal"]
    if h.get("var_semana_ars") is not None: lineas.append(f"Semana: {h['var_semana_ars']:+.1f} % en pesos" + (f", {h['var_semana_usd']:+.1f} % en USD MEP" if h.get("var_semana_usd") is not None else ""))
    if h.get("sp500_semana") is not None: lineas.append(f"S&P 500 en la semana: {h['sp500_semana']:+.1f} %")
    inc = an.incumplimientos()
    lineas.append("Reglas incumplidas: " + (", ".join(f"{i['quien']} ({i['regla']})" for i in inc) if inc else "ninguna"))
    lineas.append("Recomendaciones de la semana: " + (h.get("recomendaciones") or "ninguna, y está bien."))
    return "\n".join(lineas)
