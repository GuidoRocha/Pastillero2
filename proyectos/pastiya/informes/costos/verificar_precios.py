#!/usr/bin/env python3
"""Verifica precios de componentes abriendo la PAGINA DEL PRODUCTO (nunca un fragmento de buscador).

Uso:
    python verificar_precios.py urls_candidatas.csv              # escribe precios_verificados_AAAAMMDD_HHMM.csv
    python verificar_precios.py urls_candidatas.csv -o salida.csv
    python verificar_precios.py --selftest                       # prueba los extractores sin red

CSV de entrada (encabezado obligatorio): componente,url[,debe_contener][,cantidad_por_unidad][,nota]
  - debe_contener: palabras separadas por "|" que TIENEN que aparecer en el titulo (sin importar
    mayusculas ni tildes). Si falta alguna, la fila sale con coincide_titulo=NO: sirve para detectar
    que el enlace lleva a OTRO producto (como paso con la D1 mini el 03/11/2026).

Que extrae de cada pagina (en este orden):
  1. JSON-LD (<script type="application/ld+json">): name, offers.price, offers.priceCurrency,
     offers.seller.name.
  2. <meta itemprop="price" content="..."> y <meta property="product:price:amount" ...>.
  3. MercadoLibre: el primer bloque "andes-money-amount__fraction" (+ "__cents") del precio
     principal, el texto "Precio sin impuestos nacionales: $ X", el vendedor ("Vendido por",
     "Tienda oficial", link del vendedor) y el titulo (h1 ui-pdp-title u og:title).
  4. Si la URL tiene un codigo MLA-..., ademas prueba la API publica de MercadoLibre
     (api.mercadolibre.com/items/MLA...) por si la pagina no trae el precio.

Red: usa HTTPS_PROXY del entorno (urllib lo toma solo) y el CA bundle de la variable
CA_BUNDLE, o /root/.ccr/ca-bundle.crt si existe, o el almacen del sistema.
Solo biblioteca estandar de Python 3.8+. No ejecuta nada de lo que descarga.
"""
import argparse
import csv
import datetime as dt
import html
import json
import os
import re
import ssl
import sys
import time
import unicodedata
import urllib.error
import urllib.request

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
      "Chrome/126.0 Safari/537.36")
DEFAULT_CA = "/root/.ccr/ca-bundle.crt"
TIMEOUT = 20
PAUSA_S = 2.0  # entre pedidos, para no molestar a las tiendas


# ----------------------------------------------------------------------------- red
def ssl_context():
    ca = os.environ.get("CA_BUNDLE") or (DEFAULT_CA if os.path.exists(DEFAULT_CA) else None)
    return ssl.create_default_context(cafile=ca) if ca else ssl.create_default_context()


def fetch(url, ctx):
    """Devuelve (http_status, url_final, texto, error)."""
    req = urllib.request.Request(url, headers={
        "User-Agent": UA, "Accept-Language": "es-AR,es;q=0.9",
        "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT, context=ctx) as r:
            raw = r.read(4_000_000)
            charset = r.headers.get_content_charset() or "utf-8"
            return r.status, r.geturl(), raw.decode(charset, errors="replace"), ""
    except urllib.error.HTTPError as e:
        return e.code, url, "", f"HTTP {e.code}"
    except Exception as e:  # noqa: BLE001 - se reporta en el CSV
        return 0, url, "", f"{type(e).__name__}: {e}"


# ----------------------------------------------------------------------------- utilidades
def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s).strip().lower()


def to_number(s):
    """'9.247,07' -> 9247.07 ; '9247.07' -> 9247.07 ; '8.368' -> 8368."""
    if s is None:
        return None
    if isinstance(s, (int, float)):
        return float(s)
    s = str(s).strip().replace("$", "").replace("\xa0", "").replace(" ", "")
    if not s:
        return None
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".") if len(s.split(",")[-1]) <= 2 else s.replace(",", "")
    elif s.count(".") >= 1 and len(s.split(".")[-1]) == 3:
        s = s.replace(".", "")  # 8.368 = ocho mil
    try:
        return float(s)
    except ValueError:
        return None


def strip_tags(s):
    return html.unescape(re.sub(r"<[^>]+>", " ", s or "")).strip()


# ----------------------------------------------------------------------------- extractores
def from_jsonld(page):
    out = {}
    for m in re.finditer(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', page, re.S | re.I):
        try:
            data = json.loads(m.group(1).strip())
        except Exception:  # noqa: BLE001
            continue
        stack = data if isinstance(data, list) else [data]
        while stack:
            d = stack.pop()
            if isinstance(d, list):
                stack.extend(d)
                continue
            if not isinstance(d, dict):
                continue
            if "@graph" in d:
                stack.extend(d["@graph"] if isinstance(d["@graph"], list) else [d["@graph"]])
            offers = d.get("offers")
            if offers:
                offs = offers if isinstance(offers, list) else [offers]
                for o in offs:
                    if not isinstance(o, dict):
                        continue
                    price = o.get("price", o.get("lowPrice"))
                    if price is not None and "precio" not in out:
                        out["precio"] = to_number(price)
                        out["moneda"] = o.get("priceCurrency", "")
                        seller = o.get("seller")
                        if isinstance(seller, dict):
                            out["vendedor"] = seller.get("name", "")
                        out["metodo"] = "JSON-LD offers.price"
                if d.get("name") and "titulo" not in out:
                    out["titulo"] = strip_tags(str(d["name"]))
    return out


def from_meta(page):
    out = {}
    m = (re.search(r'<meta[^>]+itemprop=["\']price["\'][^>]+content=["\']([^"\']+)', page, re.I)
         or re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+itemprop=["\']price["\']', page, re.I)
         or re.search(r'<meta[^>]+property=["\']product:price:amount["\'][^>]+content=["\']([^"\']+)', page, re.I))
    if m:
        out["precio"] = to_number(m.group(1))
        out["metodo"] = "meta price"
        c = re.search(r'<meta[^>]+(?:itemprop=["\']priceCurrency["\']|property=["\']product:price:currency["\'])[^>]+content=["\']([^"\']+)', page, re.I)
        out["moneda"] = c.group(1) if c else ""
    t = re.search(r'<meta[^>]+property=["\']og:title["\'][^>]+content=["\']([^"\']+)', page, re.I)
    if t:
        out["titulo"] = html.unescape(t.group(1)).strip()
    return out


def from_mercadolibre(page):
    out = {}
    h1 = re.search(r'<h1[^>]*class=["\'][^"\']*ui-pdp-title[^"\']*["\'][^>]*>(.*?)</h1>', page, re.S | re.I)
    if h1:
        out["titulo"] = strip_tags(h1.group(1))
    # precio principal: el primer andes-money-amount despues de ui-pdp-price__second-line, si existe
    anchor = page.find("ui-pdp-price__second-line")
    zone = page[anchor:anchor + 6000] if anchor >= 0 else page
    m = re.search(r'andes-money-amount__fraction[^>]*>([\d\.\s]+)<', zone)
    if m:
        frac = m.group(1).replace(".", "").replace(" ", "")
        cents = re.search(r'andes-money-amount__cents[^>]*>(\d{1,2})<', zone[m.end():m.end() + 400])
        out["precio"] = float(frac + ("." + cents.group(1) if cents else ""))
        out["moneda"] = "ARS"
        out["metodo"] = "MercadoLibre andes-money-amount"
    s = re.search(r'Precio sin impuestos nacionales[^$]{0,80}\$\s*([\d\.]+(?:,\d{1,2})?)', strip_tags(page))
    if s:
        out["precio_sin_impuestos_nacionales"] = to_number(s.group(1))
    v = (re.search(r'Tienda oficial\s*(?:de\s*)?([^<\n]{2,60})', strip_tags(page))
         or re.search(r'Vendido por\s*([^<\n]{2,60})', strip_tags(page)))
    if v:
        out["vendedor"] = re.sub(r"\s+", " ", v.group(1)).strip(" .")
    sold = re.search(r'\+?\s*(\d[\d\.]*\s*(?:mil)?)\s*vendidos', strip_tags(page))
    if sold:
        out["vendidos"] = sold.group(1).strip()
    return out


def mla_id(url):
    m = re.search(r'MLA-?(\d{6,12})', url, re.I)
    return "MLA" + m.group(1) if m else None


def from_ml_api(item, ctx):
    status, _, txt, err = fetch(f"https://api.mercadolibre.com/items/{item}", ctx)
    if status != 200 or not txt:
        return {"nota_api": err or f"API HTTP {status}"}
    try:
        d = json.loads(txt)
    except Exception:  # noqa: BLE001
        return {"nota_api": "API sin JSON"}
    return {"titulo": d.get("title", ""), "precio": to_number(d.get("price")), "moneda": d.get("currency_id", ""),
            "vendedor": f"seller_id {d.get('seller_id', '')}", "metodo": "API items"}


def extract(page, url):
    """Combina los extractores; lo primero que encuentra cada campo gana."""
    res = {}
    for part in (from_jsonld(page), from_meta(page), from_mercadolibre(page) if "mercadolibre" in url else {}):
        for k, v in part.items():
            if v not in (None, "") and k not in res:
                res[k] = v
    if "titulo" not in res:
        t = re.search(r"<title[^>]*>(.*?)</title>", page, re.S | re.I)
        if t:
            res["titulo"] = strip_tags(t.group(1))
    return res


# ----------------------------------------------------------------------------- principal
CAMPOS = ["fecha_hora_local", "fecha_hora_utc", "componente", "url", "url_final", "http", "titulo", "vendedor",
          "precio", "moneda", "precio_sin_impuestos_nacionales", "vendidos", "metodo", "coincide_titulo",
          "cantidad_por_unidad", "estado", "nota"]


def run(inp, outp):
    ctx = ssl_context()
    rows = []
    with open(inp, newline="", encoding="utf-8") as fh:
        items = [r for r in csv.DictReader(fh) if (r.get("url") or "").startswith("http")]
    for i, it in enumerate(items):
        if i:
            time.sleep(PAUSA_S)
        now = dt.datetime.now().astimezone()
        status, final, page, err = fetch(it["url"], ctx)
        res = extract(page, final) if page else {}
        item = mla_id(final) or mla_id(it["url"])
        if item and not res.get("precio"):
            api = from_ml_api(item, ctx)
            for k, v in api.items():
                res.setdefault(k, v)
        need = [w for w in (it.get("debe_contener") or "").split("|") if w.strip()]
        title = norm(res.get("titulo", ""))
        match = "" if not (need and title) else ("SI" if all(norm(w) in title for w in need) else "NO")
        ok = bool(res.get("precio")) and match != "NO" and status == 200
        if ok:
            estado = "VERIFICADO"
        elif not page:
            estado = "SIN VERIFICAR: no abrió"
        elif match == "NO":
            estado = "REVISAR: otro producto"
        else:
            estado = "SIN VERIFICAR: no se encontró el precio"
        rows.append({
            "fecha_hora_local": now.strftime("%d/%m/%Y %H:%M:%S %Z"),
            "fecha_hora_utc": now.astimezone(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
            "componente": it.get("componente", ""), "url": it["url"], "url_final": final, "http": status,
            "titulo": res.get("titulo", ""), "vendedor": res.get("vendedor", ""),
            "precio": res.get("precio", ""), "moneda": res.get("moneda", ""),
            "precio_sin_impuestos_nacionales": res.get("precio_sin_impuestos_nacionales", ""),
            "vendidos": res.get("vendidos", ""), "metodo": res.get("metodo", ""), "coincide_titulo": match,
            "cantidad_por_unidad": it.get("cantidad_por_unidad", ""), "estado": estado,
            "nota": "; ".join(x for x in (err, res.get("nota_api", ""), it.get("nota", "")) if x),
        })
        print(f"[{estado}] {it.get('componente', '')}: {res.get('precio', '-')} {res.get('moneda', '')} "
              f"| {res.get('titulo', '')[:60]} | {res.get('vendedor', '')} {('| ' + err) if err else ''}")
    with open(outp, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=CAMPOS)
        w.writeheader()
        w.writerows(rows)
    print(f"\n{sum(r['estado'] == 'VERIFICADO' for r in rows)}/{len(rows)} verificados -> {outp}")


def selftest():
    ml = """<html><head><meta property="og:title" content="Nodemcu Wemos D1 Mini Wifi Esp8266 Esp12f Compatible Arduino"></head>
    <body><h1 class="ui-pdp-title">Nodemcu Wemos D1 Mini Wifi Esp8266 Esp12f Compatible Arduino</h1>
    <div class="ui-pdp-price__second-line"><span class="andes-money-amount__fraction">9.247</span>
    <span class="andes-money-amount__cents">07</span></div>
    <p>Precio sin impuestos nacionales: $ 8.368</p><p>Tienda oficial Duaitek</p><span>+1000 vendidos</span></body></html>"""
    r = extract(ml, "https://articulo.mercadolibre.com.ar/MLA-685143455")
    assert abs(r["precio"] - 9247.07) < 0.01, r
    assert r["precio_sin_impuestos_nacionales"] == 8368, r
    assert r["vendedor"].startswith("Duaitek"), r
    ld = """<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product",
    "name":"Display LCD 1602 con modulo I2C","offers":{"@type":"Offer","price":"5969.99","priceCurrency":"ARS",
    "seller":{"@type":"Organization","name":"TodoMicro"}}}</script>"""
    r = extract(ld, "https://www.todomicro.com.ar/444-display-lcd-1602-con-modulo-i2c.html")
    assert r["precio"] == 5969.99 and r["vendedor"] == "TodoMicro" and "I2C" in r["titulo"], r
    meta = '<meta itemprop="price" content="1260.00"><meta itemprop="priceCurrency" content="ARS"><title>Pulsador 6x6</title>'
    r = extract(meta, "https://candy-ho.com/producto/x")
    assert r["precio"] == 1260.0 and r["titulo"] == "Pulsador 6x6", r
    assert to_number("9.247,07") == 9247.07 and to_number("8.368") == 8368 and to_number("18000") == 18000
    assert mla_id("https://articulo.mercadolibre.com.ar/MLA-685143455-nodemcu-_JM") == "MLA685143455"
    print("selftest OK (JSON-LD, meta itemprop, MercadoLibre andes-money-amount, sin impuestos, vendedor)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("entrada", nargs="?", help="CSV con componente,url[,debe_contener,...]")
    ap.add_argument("-o", "--salida", help="CSV de salida")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        selftest()
        sys.exit(0)
    if not a.entrada:
        ap.error("falta el CSV de entrada")
    out = a.salida or f"precios_verificados_{dt.datetime.now():%Y%m%d_%H%M}.csv"
    run(a.entrada, out)
