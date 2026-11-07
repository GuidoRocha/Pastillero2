#!/usr/bin/env python3
"""Motor de musica para los Shorts: pista alegre distinta por seed, o archivo externo, mas ducking por la voz.

Interfaz
--------
make_music(n_samples, sr, seed, music_dir=None) -> np.ndarray float32 en [-1, 1], normalizado a pico 1.0
    - Si music_dir existe y tiene .mp3/.wav/.m4a/.ogg: elige un archivo de forma determinista (lista ordenada,
      indice seed % cantidad), lo decodifica con ffmpeg a mono y sr (f32le por stdout), lo recorta o lo repite
      en bucle hasta n_samples, con fade in de 0.5 s y fade out de 1.5 s.
    - Si no: sintetiza una pista pop alegre, distinta por seed: tempo 118-132 bpm y tonalidad mayor elegidas por
      seed, bombo en cada negra (seno con barrido 120->45 Hz), hi-hats de ruido filtrado en corcheas con acentos,
      palmas/caja en 2 y 4, bajo que sigue I-V-vi-IV o vi-IV-I-V, arpegio de plucks en semicorcheas, pad suave,
      variacion cada 8 compases (sin hats / arpegio una octava arriba / corte y reingreso, con redoble y crash),
      ducking ritmico sobre el bombo y soft clip final (tanh).
duck(music, voice, sr, depth_db=9.0) -> np.ndarray float32
    Baja la musica hasta depth_db cuando la envolvente de la voz esta alta (RMS por ventana de 20 ms, ataque
    inmediato con 20 ms de anticipacion, liberacion de 250 ms).
duck_gain(voice, n, sr, depth_db=9.0) -> curva de ganancia (por muestra) que usa duck; sirve para graficar.
music_params(seed) -> dict con tempo, tonalidad, progresion, patrones y orden de secciones (para imprimir o
    sincronizar graficos con el ritmo: beat = 60 / tempo).

Uso tipico desde make_shorts.py (reemplaza a music() y a la suma en build_audio):
    from music_engine import make_music, duck
    musica = make_music(len(voice), SR, seed)             # o make_music(..., music_dir="musica/")
    mix = np.clip(voice + 0.22 * duck(musica, voice, SR), -1, 1)

Prueba: python3 music_engine.py [carpeta_salida]
    Genera 20 s para los seeds 0-3 en out/music_test_<seed>.wav y out/music_spec_<seed>.png, imprime tempo,
    tonalidad, RMS, pico y energia por bandas, verifica que difieran, cronometra 90 s, prueba duck() y la
    ruta por archivo con ffmpeg.

Todo el audio es numpy vectorizado: no hay bucles por muestra (solo por compas, por voz del pad y por bloque
de 20 ms en el ducking).
"""
import math
import os
import subprocess
import sys
import time

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
NOTAS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
EXTS = (".mp3", ".wav", ".m4a", ".ogg")
F32 = np.float32
TWO_PI = F32(2 * math.pi)

# grados de cada progresion: (semitonos desde la tonica, calidad del acorde)
PROGS = {
    "I V vi IV": [(0, "M"), (7, "M"), (9, "m"), (5, "M")],
    "vi IV I V": [(9, "m"), (5, "M"), (0, "M"), (7, "M")],
}
TRIADA = {"M": (0, 4, 7, 12), "m": (0, 3, 7, 12)}
# bajo: semitonos sobre la fundamental del acorde, uno por corchea
BAJO_PATRONES = [
    [0, 12, 0, 12, 0, 12, 0, 12],
    [0, 0, 12, 0, 0, 12, 0, 7],
    [0, 12, 7, 12, 0, 12, 7, 12],
    [0, 0, 0, 12, 0, 0, 7, 12],
]
# arpegio: indice en la triada (0 fundamental, 1 tercera, 2 quinta, 3 octava), uno por semicorchea
ARPEGIO_PATRONES = [
    [0, 1, 2, 3, 0, 1, 2, 3],
    [0, 1, 2, 3, 2, 1, 0, 1],
    [0, 2, 1, 3, 0, 2, 1, 3],
    [0, 2, 3, 2, 1, 3, 2, 1],
    [3, 2, 1, 0, 3, 2, 1, 0],
]
# acentos de hi-hat por corchea
HATS_PATRONES = [
    [1.0, 0.45, 0.75, 0.45, 1.0, 0.45, 0.75, 0.6],
    [1.0, 0.5, 0.6, 0.9, 1.0, 0.5, 0.6, 0.5],
    [0.9, 0.4, 1.0, 0.4, 0.9, 0.4, 1.0, 0.7],
]
# tipos de seccion de 8 compases
SECCIONES = {0: "completa", 1: "sin hats", 2: "arpegio arriba + hats en semicorcheas", 3: "corte 4 compases y reingreso"}


def midi_hz(m):
    return 440.0 * 2.0 ** ((np.asarray(m, dtype=np.float64) - 69.0) / 12.0)


def music_params(seed):
    """Decisiones musicales deterministas por seed. Tempo y tonalidad salen de formulas biyectivas sobre el seed
    (15 seeds consecutivos dan 15 tempos distintos; 12, doce tonalidades distintas); el resto, de un RNG con el seed."""
    seed = int(seed)
    rng = np.random.default_rng(seed)
    tempo = 118 + (seed * 7) % 15
    key = (seed * 5) % 12
    prog_name = ("I V vi IV", "vi IV I V")[int(rng.integers(2))]
    prog = PROGS[prog_name]
    # cada instrumento vive en una octava fija: la fundamental de cada acorde se ubica por clase de altura
    bajo_midi = np.array([33 + ((key + o - 9) % 12) for o, _ in prog])  # A1..G#2
    arp_midi = np.array([60 + ((key + o) % 12) for o, _ in prog])  # C4..B4
    pad_midi = arp_midi - 12  # C3..B3
    intervalos = np.array([TRIADA[q] for _, q in prog])  # (4 acordes, 4 notas)
    orden = [0] + [int(v) for v in rng.permutation([1, 2, 3])]  # la primera seccion siempre pega completa
    return dict(
        tempo=tempo, key=key, tonalidad=f"{NOTAS[key]} mayor", progresion=prog_name, prog=prog,
        bajo_midi=bajo_midi, arp_midi=arp_midi, pad_midi=pad_midi, intervalos=intervalos,
        bajo_patron=BAJO_PATRONES[int(rng.integers(len(BAJO_PATRONES)))],
        arp_patron=ARPEGIO_PATRONES[int(rng.integers(len(ARPEGIO_PATRONES)))],
        hats_acentos=HATS_PATRONES[int(rng.integers(len(HATS_PATRONES)))],
        hat_abierto=int(rng.choice([-1, 3, 7])),  # corchea con hat abierto (-1: ninguna)
        orden=orden,
    )


def _plan_compases(n_bars, orden):
    """Banderas por compas (float32) segun la seccion de 8 compases a la que pertenece."""
    bars = np.arange(n_bars)
    tipo = np.asarray(orden)[(bars // 8) % len(orden)]
    en_sec = bars % 8
    kick = np.ones(n_bars, F32)
    clap = np.ones(n_bars, F32)
    hats = np.ones(n_bars, F32)
    ghost = np.zeros(n_bars, F32)
    octava = np.zeros(n_bars, np.int64)
    fill = (en_sec == 7).astype(F32)
    crash = ((en_sec == 0) & (bars > 0)).astype(F32)
    hats[tipo == 1] = 0
    octava[tipo == 2] = 12
    ghost[tipo == 2] = 1
    corte = (tipo == 3) & (en_sec < 4)
    kick[corte] = 0
    clap[corte] = 0
    fill[(tipo == 3) & (en_sec == 3)] = 1
    crash[(tipo == 3) & (en_sec == 4)] = 1
    return dict(kick=kick, clap=clap, hats=hats, ghost=ghost, octava=octava, fill=fill, crash=crash)


def _sintetizar(n, sr, seed):
    p = music_params(seed)
    rng = np.random.default_rng(int(seed) + 10_007)  # ruido independiente de las decisiones musicales
    beat = 60.0 / p["tempo"]
    bar = 4 * beat
    e8, e16 = beat / 2, beat / 4
    t = np.arange(n, dtype=np.float64) / sr
    n_bars = int(t[-1] // bar) + 1
    plan = _plan_compases(n_bars, p["orden"])
    i_bar = (t // bar).astype(np.int64)
    acorde = i_bar % 4
    pos8 = (t // e8).astype(np.int64) % 8
    pos16 = (t // e16).astype(np.int64) % 16
    tb = (t % beat).astype(F32)  # tiempo desde la ultima negra
    t8 = (t % e8).astype(F32)
    t16 = (t % e16).astype(F32)
    tbar = (t % bar).astype(F32)
    ts = ((t - beat) % (2 * beat)).astype(F32)  # tiempo desde la ultima palma (tiempos 2 y 4)
    kick_on, clap_on = plan["kick"][i_bar], plan["clap"][i_bar]

    # ruido base y dos filtrados baratos: paso alto de 12 dB/oct (hats) y pasa banda ancho (palma, redoble, crash)
    ruido = rng.standard_normal(n).astype(F32)
    hp = np.diff(ruido, prepend=F32(0))
    hp2 = np.diff(hp, prepend=F32(0))
    hp2 = np.tanh(hp2 / F32(hp2.std() + 1e-9))  # acotado a +-1: picos parejos
    bp = np.convolve(hp, np.array([0.25, 0.5, 0.25], F32), mode="full")[1:n + 1]  # = "same", pero vale con n < 3
    bp = np.tanh(bp / F32(bp.std() + 1e-9))

    # bombo: seno con barrido 120 -> 45 Hz, clic de ruido, saturacion suave, cola cortada antes de la negra siguiente
    tau = F32(0.045)
    fase = TWO_PI * (F32(45.0) * tb + F32(75.0) * tau * (1 - np.exp(-tb / tau)))
    kick = np.sin(fase) * np.exp(-tb / F32(0.13)) + bp * np.exp(-tb / F32(0.0015)) * F32(0.25)
    kick = np.tanh(F32(1.7) * kick) * np.clip((F32(beat) - tb) / F32(0.012), 0, 1) * kick_on

    # hi-hats en corcheas con acentos (y uno abierto), mas hats fantasma en semicorcheas en la seccion 2
    acentos = np.asarray(p["hats_acentos"], F32)[pos8]
    dec = np.where(pos8 == p["hat_abierto"], F32(0.11), F32(0.032)) if p["hat_abierto"] >= 0 else F32(0.032)
    hats = hp2 * np.exp(-t8 / dec) * acentos * plan["hats"][i_bar]
    hats += hp2 * np.exp(-t16 / F32(0.018)) * F32(0.4) * (pos16 % 2 == 1) * plan["ghost"][i_bar]

    # palma/caja en 2 y 4: tres golpes de ruido separados 11 ms, cola, y cuerpo tonal
    env = np.exp(-ts / F32(0.10)) * F32(0.7)
    for k in (0.0, 0.011, 0.022):
        env += (ts >= k) * np.exp(-np.maximum(ts - F32(k), 0) / F32(0.009))
    clap = (bp * env + np.sin(TWO_PI * F32(185.0) * ts) * np.exp(-ts / F32(0.05)) * F32(0.6)) * clap_on

    # redoble en semicorcheas en la segunda mitad del ultimo compas de cada seccion, con crescendo
    rampa = F32(0.35) + F32(0.65) * tbar / F32(bar)
    fill = (bp * np.exp(-t16 / F32(0.035)) + np.sin(TWO_PI * F32(190.0) * t16) * np.exp(-t16 / F32(0.03)) * F32(0.5))
    fill *= rampa * (tbar >= F32(2 * beat)) * plan["fill"][i_bar]

    # crash al entrar a una seccion nueva
    crash = bp * np.exp(-tbar / F32(0.45)) * plan["crash"][i_bar]

    # bajo: sigue la progresion con un patron de corcheas; fase continua (cumsum) y envolvente por corchea
    m = p["bajo_midi"][acorde] + np.asarray(p["bajo_patron"])[pos8]
    fase = (np.cumsum(midi_hz(m) / sr) % 1.0).astype(F32) * TWO_PI
    env = (1 - np.exp(-t8 / F32(0.004))) * np.exp(-t8 / F32(0.22)) * np.clip((F32(e8) - t8) / F32(0.008), 0, 1)
    bajo = np.tanh(F32(1.8) * (np.sin(fase) + F32(0.4) * np.sin(2 * fase) + F32(0.15) * np.sin(3 * fase)) * env)

    # arpegio de plucks en semicorcheas: senos con armonicos que decaen rapido; la fase arranca en 0 en cada nota
    patron = np.asarray(p["arp_patron"])
    idx = patron[pos16 % len(patron)]
    m = p["arp_midi"][acorde] + p["intervalos"][acorde, idx] + plan["octava"][i_bar]
    fase = TWO_PI * midi_hz(m).astype(F32) * t16
    arp = (np.sin(fase) * np.exp(-t16 / F32(0.10)) + F32(0.5) * np.sin(2 * fase) * np.exp(-t16 / F32(0.045))
           + F32(0.25) * np.sin(3 * fase) * np.exp(-t16 / F32(0.025)) + F32(0.12) * np.sin(4 * fase) * np.exp(-t16 / F32(0.015)))
    arp *= np.clip((F32(e16) - t16) / F32(0.006), 0, 1) * np.where(pos16 % 4 == 0, F32(1.0), F32(0.72))

    # pad: triada con dos voces desafinadas por nota, fase continua, respiracion lenta y dip en cada cambio de acorde
    pad = np.zeros(n, F32)
    for voz in range(3):
        f = midi_hz(p["pad_midi"][acorde] + p["intervalos"][acorde, voz]) / sr
        for det in (0.9975, 1.0025):
            fase = (np.cumsum(f * det) % 1.0).astype(F32) * TWO_PI
            pad += np.sin(fase) + F32(0.25) * np.sin(2 * fase)
    pad *= (1 - np.exp(-tbar / F32(0.08))) * np.clip((F32(bar) - tbar) / F32(0.03), 0, 1)  # ataque 80 ms, salida 30 ms
    pad *= (F32(0.85) + F32(0.15) * np.sin(TWO_PI * F32(0.2) * t).astype(F32)) / F32(6)

    # ducking ritmico sobre el bombo (sidechain) y mezcla con soft clip
    bomba = np.exp(-tb / F32(0.09)) * kick_on
    pump = 1 - F32(0.55) * bomba
    pump_bajo = 1 - F32(0.3) * bomba
    mezcla = (F32(0.80) * kick + F32(0.32) * hats + F32(0.30) * clap + F32(0.28) * fill + F32(0.22) * crash
              + F32(0.40) * bajo * pump_bajo + F32(0.36) * arp * pump + F32(0.20) * pad * pump)
    return np.tanh(F32(1.25) * mezcla)


# ---------- archivo externo ----------
def listar_musica(music_dir):
    if not music_dir or not os.path.isdir(music_dir):
        return []
    return sorted(f for f in os.listdir(music_dir) if f.lower().endswith(EXTS))


def _decodificar(path, sr):
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", path, "-vn", "-ac", "1", "-ar", str(sr),
           "-f", "f32le", "-acodec", "pcm_f32le", "pipe:1"]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    return np.frombuffer(r.stdout, dtype="<f4").astype(F32)


def _ajustar_largo(x, n, sr):
    if len(x) >= n:
        return x[:n].copy()
    cf = max(1, min(int(0.02 * sr), len(x) // 4))  # rampas cortas en la costura del bucle
    y = x.copy()
    rampa = np.linspace(0, 1, cf, dtype=F32)
    y[:cf] *= rampa
    y[-cf:] *= rampa[::-1]
    return np.tile(y, math.ceil(n / len(y)))[:n]


def _fades(x, sr, fin_s, fout_s):
    n = len(x)
    fi = min(n, int(fin_s * sr))
    fo = min(n, int(fout_s * sr))
    if fi > 1:
        x[:fi] *= np.linspace(0, 1, fi, dtype=F32)
    if fo > 1:
        x[-fo:] *= np.linspace(1, 0, fo, dtype=F32)
    return x


def _normalizar(x):
    pico = float(np.abs(x).max()) if len(x) else 0.0
    return (x / pico).astype(F32) if pico > 0 else x.astype(F32)


def make_music(n_samples, sr, seed, music_dir=None):
    """Pista de n_samples muestras a sr Hz, float32 mono en [-1, 1] con pico 1.0. Ver docstring del modulo."""
    n = int(n_samples)
    if n <= 0:
        return np.zeros(0, F32)
    x = None
    archivos = listar_musica(music_dir)
    if archivos:
        path = os.path.join(music_dir, archivos[int(seed) % len(archivos)])
        try:
            x = _decodificar(path, sr)
        except (subprocess.CalledProcessError, OSError) as e:
            print(f"[music_engine] no pude decodificar {path} ({e}); sintetizo", file=sys.stderr)
        if x is not None and len(x) < sr // 10:
            print(f"[music_engine] {path} esta vacio o es muy corto; sintetizo", file=sys.stderr)
            x = None
        if x is not None:
            x = _fades(_ajustar_largo(x, n, sr), sr, 0.5, 1.5)
    if x is None:
        x = _fades(_sintetizar(n, sr, seed), sr, 0.02, 1.5)
    return _normalizar(x)


# ---------- ducking por la voz ----------
def duck_gain(voice, n, sr, depth_db=9.0, ventana_s=0.020, liberacion_s=0.250):
    """Ganancia por muestra (float32, 1.0 = sin atenuar) para n muestras segun la envolvente de voice."""
    hop = max(1, int(round(sr * ventana_s)))
    n_blq = max(1, math.ceil(n / hop))
    v = np.zeros(n_blq * hop, np.float64)
    m = min(n, len(voice))
    v[:m] = voice[:m]
    rms = np.sqrt((v.reshape(n_blq, hop) ** 2).mean(axis=1))
    activos = rms[rms > 1e-4]
    if len(activos) == 0:
        return np.ones(n, F32)
    nivel = rms / np.percentile(activos, 90)  # 1.0 = nivel tipico de la voz fuerte
    nivel = np.maximum(nivel, np.append(nivel[1:], nivel[-1]))  # ataque: un bloque de anticipacion
    # liberacion: retencion con decaimiento exponencial (cae a ~5 % en liberacion_s); bucle corto por desplazamiento
    tau = liberacion_s / 3.0
    alcance = int(math.ceil(2 * liberacion_s / (hop / sr)))
    suelto = nivel.copy()
    for k in range(1, min(alcance, n_blq - 1) + 1):
        suelto[k:] = np.maximum(suelto[k:], nivel[:-k] * math.exp(-k * hop / sr / tau))
    cantidad = np.clip((suelto - 0.04) / (0.20 - 0.04), 0, 1)  # umbral blando: voz a -14 dB del fuerte ya atenua todo
    g_blq = 10 ** (-depth_db * cantidad / 20)
    centros = (np.arange(n_blq) + 0.5) * hop
    return np.interp(np.arange(n), centros, g_blq).astype(F32)


def duck(music, voice, sr, depth_db=9.0):
    """Musica atenuada hasta depth_db donde la voz suena: ventana de 20 ms, ataque inmediato, liberacion 250 ms."""
    return (music * duck_gain(voice, len(music), sr, depth_db)).astype(F32)


# ---------- prueba ----------
def espectrograma(x, sr, nfft=2048, hop=1024):
    n_fr = max(1, (len(x) - nfft) // hop + 1)
    idx = np.arange(nfft)[None, :] + hop * np.arange(n_fr)[:, None]
    S = np.abs(np.fft.rfft(x[idx] * np.hanning(nfft)[None, :], axis=1)) ** 2
    return S, np.fft.rfftfreq(nfft, 1 / sr)


def energia_bandas(S, freqs):
    total = S.mean()
    out = {}
    for nombre, (a, b) in dict(graves=(40, 160), medios=(300, 2000), agudos=(5000, 11000)).items():
        sel = (freqs >= a) & (freqs < b)
        out[nombre] = 10 * math.log10(S[:, sel].mean() / total + 1e-12)
    return out


def guardar_espectrograma_png(S, freqs, path, max_hz=12000):
    from PIL import Image
    sel = freqs <= max_hz
    db = 10 * np.log10(S[:, sel].T[::-1] + 1e-12)
    db = np.clip((db - db.max() + 80) / 80, 0, 1)  # 80 dB de rango
    # paleta oscuro -> violeta -> naranja -> blanco
    r = np.clip(db * 2.2 - 0.3, 0, 1)
    g = np.clip(db * 2.0 - 0.9, 0, 1)
    b = np.clip(np.sin(db * math.pi) * 0.9 + db * 0.3, 0, 1)
    img = (np.stack([r, g, b], axis=-1) * 255).astype(np.uint8)
    Image.fromarray(img, "RGB").resize((1000, 500), Image.BILINEAR).save(path)


def _prueba(out_dir, sr=24000):
    import soundfile as sf
    os.makedirs(out_dir, exist_ok=True)
    print(f"== sintesis: 20 s por seed, sr={sr} ==")
    firmas = []
    pistas = {}
    for seed in range(4):
        t0 = time.perf_counter()
        x = make_music(20 * sr, sr, seed)
        dt = time.perf_counter() - t0
        p = music_params(seed)
        assert x.dtype == np.float32 and len(x) == 20 * sr and np.abs(x).max() <= 1.0
        S, freqs = espectrograma(x, sr)
        bandas = energia_bandas(S, freqs)
        wav = os.path.join(out_dir, f"music_test_{seed}.wav")
        sf.write(wav, x, sr, subtype="PCM_16")
        guardar_espectrograma_png(S, freqs, os.path.join(out_dir, f"music_spec_{seed}.png"))
        rms = float(np.sqrt((x.astype(np.float64) ** 2).mean()))
        print(f"seed {seed}: {p['tempo']} bpm, {p['tonalidad']}, {p['progresion']}, secciones {p['orden']}, "
              f"bajo {BAJO_PATRONES.index(p['bajo_patron'])}, arp {ARPEGIO_PATRONES.index(p['arp_patron'])}, "
              f"hat abierto {p['hat_abierto']} | RMS {rms:.3f} ({20*math.log10(rms):.1f} dBFS), pico {np.abs(x).max():.3f} | "
              f"bandas rel. media: graves {bandas['graves']:+.1f} dB, medios {bandas['medios']:+.1f} dB, agudos {bandas['agudos']:+.1f} dB | {dt:.2f} s -> {wav}")
        firmas.append((p["tempo"], p["tonalidad"]))
        pistas[seed] = x
        assert bandas["graves"] > -20 and bandas["agudos"] > -30, "falta energia en graves o agudos"
    assert len(set(firmas)) == 4, f"hay seeds con el mismo tempo y tonalidad: {firmas}"
    print("OK: las cuatro difieren en tempo y en tonalidad:", firmas)

    t0 = time.perf_counter()
    x90 = make_music(90 * sr, sr, 7)
    dt = time.perf_counter() - t0
    print(f"== 90 s (seed 7, {music_params(7)['tempo']} bpm {music_params(7)['tonalidad']}): {dt:.2f} s, {len(x90)} muestras, pico {np.abs(x90).max():.3f} ==")
    assert dt < 3.0, f"90 s tardaron {dt:.2f} s (> 3 s)"

    # duck: voz sintetica (rafagas de ruido modulado a 4 Hz) sobre la pista del seed 0
    print("== duck ==")
    rng = np.random.default_rng(1)
    n = 20 * sr
    tt = np.arange(n) / sr
    voz = np.zeros(n, F32)
    tramos = [(2.0, 4.0), (6.0, 9.0), (12.0, 13.5)]
    for a, b in tramos:
        s = slice(int(a * sr), int(b * sr))
        voz[s] = (rng.standard_normal(s.stop - s.start) * 0.25 * (0.6 + 0.4 * np.sin(2 * math.pi * 4 * tt[s]))).astype(F32)
    g = duck_gain(voz, n, sr, 9.0)
    musica = pistas[0]
    d = duck(musica, voz, sr, 9.0)
    assert d.dtype == np.float32 and len(d) == n

    def db(a, b):
        return 20 * math.log10(np.sqrt((d[a:b].astype(np.float64) ** 2).mean()) / np.sqrt((musica[a:b].astype(np.float64) ** 2).mean()))

    for a, b in tramos:
        print(f"  voz {a:.1f}-{b:.1f} s: musica a {db(int((a + 0.1) * sr), int((b - 0.1) * sr)):+.1f} dB; "
              f"ganancia 30 ms antes del inicio {20*math.log10(g[int(a*sr) - int(0.03*sr)]):+.1f} dB, "
              f"en el inicio {20*math.log10(g[int(a*sr)]):+.1f} dB, "
              f"0.25 s despues del fin {20*math.log10(g[int((b + 0.25) * sr)]):+.1f} dB, "
              f"0.4 s despues {20*math.log10(g[int((b + 0.4) * sr)]):+.1f} dB")
    print(f"  silencio 0-1.9 s: {db(0, int(1.9 * sr)):+.1f} dB; 15-20 s: {db(15 * sr, n):+.1f} dB")
    assert db(int(2.1 * sr), int(3.9 * sr)) < -8.0 and db(15 * sr, n) > -0.2
    assert 20 * math.log10(g[int(4.4 * sr)]) > -0.5, "la liberacion tarda mas de 250 ms + un bloque"
    sf.write(os.path.join(out_dir, "music_duck_test.wav"), np.clip(voz * 2.5 + 0.25 * d, -1, 1), sr, subtype="PCM_16")
    print(f"  duck OK -> {os.path.join(out_dir, 'music_duck_test.wav')} (voz sintetica + musica atenuada)")

    # ruta por archivo: carpeta con un wav corto (3 s) para forzar el bucle, decodificado con ffmpeg
    print("== archivo externo via ffmpeg ==")
    mdir = os.path.join(out_dir, "_musica_prueba")
    os.makedirs(mdir, exist_ok=True)
    sf.write(os.path.join(mdir, "b_corto.wav"), pistas[1][: 3 * sr], sr, subtype="PCM_16")
    sf.write(os.path.join(mdir, "a_largo.wav"), pistas[2], sr, subtype="PCM_16")
    # los wav se convierten a mp3 (3 s, para forzar el bucle) y ogg estereo a 44.1 kHz (para forzar remuestreo y mono)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", os.path.join(mdir, "b_corto.wav"), "-c:a", "libmp3lame", "-b:a", "128k",
                    os.path.join(mdir, "b_corto.mp3")], check=True)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", os.path.join(mdir, "a_largo.wav"), "-ac", "2", "-ar", "44100", "-c:a", "libvorbis",
                    os.path.join(mdir, "a_largo.ogg")], check=True)
    os.remove(os.path.join(mdir, "b_corto.wav")); os.remove(os.path.join(mdir, "a_largo.wav"))
    print("  archivos:", listar_musica(mdir))
    for seed in (0, 1):
        y = make_music(12 * sr, sr, seed, music_dir=mdir)
        elegido = listar_musica(mdir)[seed % 2]
        assert len(y) == 12 * sr and abs(np.abs(y).max() - 1.0) < 1e-5 and y.dtype == np.float32
        assert abs(y[0]) < 1e-3 and abs(y[-1]) < 1e-3, "fades"
        print(f"  seed {seed} -> {elegido}: {len(y)/sr:.0f} s, pico {np.abs(y).max():.3f}, "
              f"RMS 0-0.25 s {np.sqrt((y[:sr//4]**2).mean()):.3f} (fade in), RMS 6-7 s {np.sqrt((y[6*sr:7*sr]**2).mean()):.3f}, "
              f"RMS ultimos 0.3 s {np.sqrt((y[-int(0.3*sr):]**2).mean()):.3f} (fade out)")
    y = make_music(12 * sr, sr, 0, music_dir=os.path.join(out_dir, "no_existe"))
    assert len(y) == 12 * sr, "sin carpeta debe sintetizar"
    print("  carpeta inexistente -> sintesis OK")
    print("TODO OK")


if __name__ == "__main__":
    _prueba(sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "out"))
