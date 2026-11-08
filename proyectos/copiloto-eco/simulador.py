"""Simulador de auto para probar el copiloto sin OBD-II. Genera lecturas a 5 Hz de un viaje urbano: arranques,
aceleraciones, crucero, frenadas y semáforos. Dos perfiles: "eficiente" (cambia temprano, acelera suave) y "brusco"
(estira las marchas, pisa fuerte, se queda en ralentí). También sirve de modelo para entender qué devuelve el OBD."""
import math, random

MARCHAS = [0.0, 36.0, 20.0, 13.5, 10.0, 8.0]   # rpm por km/h en cada marcha (1.ª a 5.ª); índice 0 = punto muerto
RPM_RALENTI = 850


class Lectura:
    __slots__ = ("t", "rpm", "velocidad", "acelerador", "carga", "refrigerante", "maf")

    def __init__(self, t, rpm, velocidad, acelerador, carga, refrigerante, maf):
        self.t, self.rpm, self.velocidad, self.acelerador = t, rpm, velocidad, acelerador
        self.carga, self.refrigerante, self.maf = carga, refrigerante, maf

    def as_dict(self):
        return {k: round(getattr(self, k), 2) for k in self.__slots__}


def simular(perfil="eficiente", duracion_s=240, semilla=1, hz=5):
    rng = random.Random(semilla)
    dt = 1.0 / hz
    v = 0.0; marcha = 0; acel = 0.0; t = 0.0; refrig = 40.0
    # plan de tramos: (tipo, duración)
    plan = []
    while sum(d for _, d in plan) < duracion_s:
        plan += [("parado", rng.uniform(5, 25 if perfil == "eficiente" else 90)), ("acelerar", rng.uniform(8, 16)),
                 ("crucero", rng.uniform(10, 30)), ("frenar", rng.uniform(5, 10))]
    for tipo, dur in plan:
        objetivo = rng.uniform(45, 75) if tipo in ("acelerar", "crucero") else 0.0
        n = int(dur * hz)
        for _ in range(n):
            if tipo == "parado":
                v = max(0.0, v - 8 * dt); acel = 0.0
            elif tipo == "acelerar":
                suave = perfil == "eficiente"
                acel = min(100.0, acel + (25 if suave else 90) * dt) if v < objetivo else max(15.0, acel - 40 * dt)
                v = min(objetivo, v + (0.9 if suave else 1.6) * dt * (acel / 60))
                v = min(objetivo, v + 1.2 * dt)
            elif tipo == "crucero":
                acel = 22 + 6 * math.sin(t); v += rng.uniform(-0.3, 0.3)
            else:  # frenar
                acel = 0.0; v = max(0.0, v - (7 if perfil == "eficiente" else 11) * dt)
            # cambios de marcha según el perfil
            if v < 2:
                marcha = 0 if tipo == "parado" else 1
            else:
                marcha = max(1, marcha)
                rpm = v * MARCHAS[marcha]
                sube = 2300 if perfil == "eficiente" else 3600
                if rpm > sube and marcha < 5: marcha += 1
                elif marcha > 1 and v * MARCHAS[marcha - 1] < 2600 and rpm < 1300 and acel > 50: marcha -= 1
            rpm = RPM_RALENTI if marcha == 0 or v < 2 else max(RPM_RALENTI, v * MARCHAS[marcha])
            carga = min(100.0, 15 + acel * 0.7 + v * 0.2)
            maf = 2.0 + rpm / 1000 * (1.2 + acel / 40)   # g/s, aproximado
            refrig = min(90.0, refrig + 0.08 * dt * 5)
            yield Lectura(t, rpm, v, acel, carga, refrig, maf)
            t += dt
