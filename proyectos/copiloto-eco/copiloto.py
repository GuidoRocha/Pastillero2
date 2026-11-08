#!/usr/bin/env python3
"""Copiloto eco: lee el auto por OBD-II (o el simulador), aplica reglas de conducción eficiente y avisa por voz.
Solo lectura: nunca escribe en la computadora del auto.

Uso:
  python copiloto.py --sim eficiente          # prueba sin auto
  python copiloto.py --sim brusco --sin-voz
  python copiloto.py --obd COM3               # Windows, ELM327 por USB o Bluetooth serie
  python copiloto.py --obd /dev/ttyUSB0       # Linux
Al terminar (Ctrl+C o fin de la simulación) guarda viajes/<fecha>.csv y viajes/<fecha>.resumen.json
"""
import argparse, csv, json, os, sys, time
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
try:
    import yaml
except ImportError:
    yaml = None


def cargar_reglas(path):
    with open(path, encoding="utf-8") as f:
        if yaml:
            return yaml.safe_load(f)
        raise SystemExit("Falta PyYAML: pip install pyyaml")


class Voz:
    def __init__(self, cfg, silencio=False):
        self.cfg = cfg; self.silencio = silencio; self.kokoro = None
        modo = cfg.get("voz", "auto")
        if not silencio and modo in ("auto", "kokoro"):
            try:
                from kokoro_onnx import Kokoro
                base = os.environ.get("KOKORO_DIR", HERE)
                self.kokoro = Kokoro(os.path.join(base, "kokoro-v1.0.int8.onnx"), os.path.join(base, "voices-v1.0.bin"))
                import sounddevice  # noqa: F401
                self.sd = sounddevice
            except Exception as e:
                if modo == "kokoro":
                    print(f"[voz] Kokoro no disponible ({e}); sigo con texto.")
                self.kokoro = None

    def decir(self, texto):
        print(f"[copiloto] {texto}", flush=True)
        if self.kokoro and not self.silencio:
            try:
                samples, sr = self.kokoro.create(texto, voice=self.cfg.get("voz_kokoro", "em_alex"), speed=1.0, lang=self.cfg.get("idioma_voz", "es"))
                self.sd.play(samples, sr); self.sd.wait()
            except Exception as e:
                print(f"[voz] error al hablar: {e}")


class Reglas:
    """Motor de reglas: recibe lecturas y devuelve el nombre del aviso que corresponde, o None."""

    def __init__(self, cfg):
        comb = cfg["auto"].get("combustible", "nafta")
        u = cfg["umbrales"]; self.u = u; self.t_comb = u[comb]
        self.av = cfg["avisos"]
        self.ultimo_por_aviso = {}; self.ultimo_aviso = -1e9
        self.acel_prev = None; self.t_prev = None; self.t_parado_desde = None; self.rodando_desde = None
        self.v_prev = None

    def _puede(self, nombre, t):
        if t - self.ultimo_aviso < self.av["segundos_entre_cualquier_aviso"]: return False
        if t - self.ultimo_por_aviso.get(nombre, -1e9) < self.av["segundos_entre_avisos"]: return False
        return True

    def _emitir(self, nombre, t):
        self.ultimo_por_aviso[nombre] = t; self.ultimo_aviso = t
        return nombre

    def evaluar(self, lec):
        t, rpm, v, acel = lec.t, lec.rpm, lec.velocidad, lec.acelerador
        aviso = None
        # aceleración brusca: subida del acelerador por segundo
        if self.acel_prev is not None and self.t_prev is not None and t > self.t_prev:
            tasa = (acel - self.acel_prev) / (t - self.t_prev)
            if tasa > self.u["aceleracion_brusca_pct_por_s"] and acel > 50 and self._puede("brusco", t):
                aviso = self._emitir("brusco", t)
        # subir cambio
        if aviso is None and rpm > self.t_comb["rpm_subir_cambio"] and acel < self.u["acelerador_poca_carga_pct"] and v > 10 and self._puede("subir_cambio", t):
            aviso = self._emitir("subir_cambio", t)
        # bajar cambio
        if aviso is None and 5 < v and rpm < self.t_comb["rpm_bajar_cambio"] and acel > self.u["acelerador_mucha_carga_pct"] and self._puede("bajar_cambio", t):
            aviso = self._emitir("bajar_cambio", t)
        # rpm alto sostenido
        if aviso is None and rpm > self.t_comb["rpm_alto"] and acel >= self.u["acelerador_poca_carga_pct"] and self._puede("rpm_alto", t):
            aviso = self._emitir("rpm_alto", t)
        # dejar rodar: soltó el acelerador a velocidad
        if aviso is None and self.acel_prev is not None and self.acel_prev > 15 and acel < 3 and v > self.u["velocidad_minima_rodar_kmh"] and self._puede("rodar", t):
            aviso = self._emitir("rodar", t)
        # ralentí
        if v < self.u["velocidad_detenido_kmh"] and rpm > 300:
            if self.t_parado_desde is None: self.t_parado_desde = t
            elif t - self.t_parado_desde > self.u["ralenti_segundos"] and aviso is None and self._puede("ralenti", t):
                aviso = self._emitir("ralenti", t)
        else:
            self.t_parado_desde = None
        self.acel_prev, self.t_prev, self.v_prev = acel, t, v
        return aviso


class Viaje:
    """Acumula el registro y calcula el resumen."""

    def __init__(self, cfg):
        self.cfg = cfg; self.filas = []; self.avisos = {}
        self.t_prev = None; self.dist_km = 0.0; self.fuel_l = 0.0; self.s_rpm_alto = 0.0; self.s_ralenti = 0.0; self.s_total = 0.0
        comb = cfg["auto"].get("combustible", "nafta"); self.rpm_alto = cfg["umbrales"][comb]["rpm_alto"]
        self.afr = 14.7 if comb == "nafta" else 14.5; self.densidad = 0.745 if comb == "nafta" else 0.835

    def registrar(self, lec, aviso):
        if self.t_prev is not None:
            dt = lec.t - self.t_prev
            self.s_total += dt; self.dist_km += lec.velocidad / 3600 * dt
            if lec.maf and lec.maf > 0:
                self.fuel_l += (lec.maf / self.afr) / (self.densidad * 1000) * dt  # g/s de aire -> g/s combustible -> L
            if lec.rpm > self.rpm_alto: self.s_rpm_alto += dt
            if lec.velocidad < 2 and lec.rpm > 300: self.s_ralenti += dt
        self.t_prev = lec.t
        if aviso: self.avisos[aviso] = self.avisos.get(aviso, 0) + 1
        fila = lec.as_dict(); fila["aviso"] = aviso or ""; self.filas.append(fila)

    def resumen(self):
        l100 = (self.fuel_l / self.dist_km * 100) if self.dist_km > 0.05 else None
        pct_alto = 100 * self.s_rpm_alto / self.s_total if self.s_total else 0
        pct_ralenti = 100 * self.s_ralenti / self.s_total if self.s_total else 0
        nota = 100 - min(40, pct_alto * 2) - min(25, self.avisos.get("brusco", 0) * 5) - min(20, pct_ralenti) - min(15, self.avisos.get("bajar_cambio", 0) * 3)
        return {"duracion_min": round(self.s_total / 60, 1), "distancia_km": round(self.dist_km, 2), "combustible_l_estimado": round(self.fuel_l, 2),
                "litros_cada_100km_estimado": round(l100, 1) if l100 else None, "pct_tiempo_rpm_alto": round(pct_alto, 1),
                "pct_tiempo_ralenti": round(pct_ralenti, 1), "avisos": self.avisos, "nota": int(max(0, round(nota)))}

    def guardar(self, carpeta):
        os.makedirs(carpeta, exist_ok=True)
        base = os.path.join(carpeta, datetime.now().strftime("%Y-%m-%d_%H-%M-%S"))
        with open(base + ".csv", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(self.filas[0].keys()) if self.filas else ["t"]); w.writeheader(); w.writerows(self.filas)
        res = self.resumen()
        with open(base + ".resumen.json", "w", encoding="utf-8") as f: json.dump(res, f, ensure_ascii=False, indent=1)
        return base, res


def fuente_obd(puerto, hz):
    """Lecturas reales por python-OBD. Solo comandos de lectura."""
    import obd
    from simulador import Lectura
    conn = obd.OBD(puerto, fast=False, timeout=1.0)
    if not conn.is_connected():
        raise SystemExit(f"No se pudo conectar al ELM327 en {puerto}. Probá primero con la app Car Scanner.")
    cmds = {"rpm": obd.commands.RPM, "velocidad": obd.commands.SPEED, "acelerador": obd.commands.THROTTLE_POS,
            "carga": obd.commands.ENGINE_LOAD, "refrigerante": obd.commands.COOLANT_TEMP, "maf": obd.commands.MAF}
    soportados = {k: c for k, c in cmds.items() if conn.supports(c)}
    print("[obd] PIDs soportados:", ", ".join(soportados) or "ninguno")
    t0 = time.time()
    while True:
        vals = {}
        for k, c in soportados.items():
            r = conn.query(c)
            vals[k] = float(r.value.magnitude) if not r.is_null() else 0.0
        yield Lectura(time.time() - t0, vals.get("rpm", 0), vals.get("velocidad", 0), vals.get("acelerador", 0), vals.get("carga", 0), vals.get("refrigerante", 0), vals.get("maf", 0))
        time.sleep(max(0.0, 1.0 / hz - 0.02))


def main():
    ap = argparse.ArgumentParser(description="Copiloto eco: feedback por voz para manejar gastando menos. Solo lectura.")
    ap.add_argument("--reglas", default=os.path.join(HERE, "reglas.yaml"))
    ap.add_argument("--sim", choices=["eficiente", "brusco"], help="usar el simulador en vez del auto")
    ap.add_argument("--obd", help="puerto del ELM327 (COM3, /dev/ttyUSB0, /dev/rfcomm0)")
    ap.add_argument("--duracion", type=int, default=240, help="segundos de simulación")
    ap.add_argument("--sin-voz", action="store_true"); ap.add_argument("--rapido", action="store_true", help="simulación sin esperar el tiempo real")
    args = ap.parse_args()
    cfg = cargar_reglas(args.reglas)
    voz = Voz(cfg["avisos"], silencio=args.sin_voz); reglas = Reglas(cfg); viaje = Viaje(cfg)
    if args.sim:
        from simulador import simular
        fuente = simular(args.sim, args.duracion)
    elif args.obd:
        fuente = fuente_obd(args.obd, 5)
    else:
        ap.error("indicá --sim eficiente|brusco o --obd PUERTO")
    voz.decir(cfg["frases"]["inicio"])
    try:
        t_wall = time.time(); t0 = None
        for lec in fuente:
            if args.sim and not args.rapido:
                t0 = lec.t if t0 is None else t0
                espera = (lec.t - t0) - (time.time() - t_wall)
                if espera > 0: time.sleep(espera)
            aviso = reglas.evaluar(lec)
            viaje.registrar(lec, aviso)
            if aviso: voz.decir(cfg["frases"].get(aviso, aviso))
    except KeyboardInterrupt:
        pass
    base, res = viaje.guardar(os.path.join(HERE, cfg["resumen"]["carpeta_viajes"]))
    voz.decir(cfg["frases"]["fin"])
    print(json.dumps(res, ensure_ascii=False, indent=1)); print("guardado en", base + ".csv")


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    main()
