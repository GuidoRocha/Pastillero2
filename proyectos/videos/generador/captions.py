#!/usr/bin/env python3
"""Subtitulos estilo Reel: palabra por palabra, con "pop", blanco con contorno oscuro y la palabra actual en color.

Uso desde make_shorts.py / make_tmd.py:
    from captions import word_timings, chunks, draw_pop_captions, draw_bar
    tim = word_timings(texto, t_inicio, t_fin)                       # una vez por oracion (t de la voz)
    draw_pop_captions(im, tim, t, FONT_B, accent, y_center=H * 0.76)  # en cada fotograma
    draw_bar(im, t, total, accent)

Todo lo que se dibuja es sobre una imagen PIL en modo RGB de W x H.
"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H = 1080, 1920          # mismos valores que make_shorts.py
MARGIN = 80                # el bloque tiene que entrar en W - 2 * MARGIN
POP_DUR = 0.12             # segundos del "pop": la palabra crece de POP_FROM a 1,0
POP_FROM = 0.75
GRACE = 0.15               # el bloque sigue en pantalla este tiempo despues de su ultima palabra
STRONG = ".?!:"            # puntuacion fuerte: corta bloque y suma pausa larga
SOFT = ",;"                # puntuacion blanda: pausa corta, corta bloque si ya tiene dos palabras
PAUSE_STRONG = 4.0         # pausas medidas en "letras" equivalentes
PAUSE_SOFT = 2.0
STROKE_K = 0.09            # grosor del contorno respecto del tamano de fuente
WHITE = (255, 255, 255)
STROKE = (18, 18, 24)
SHADOW_ALPHA = 0.6
_CLOSERS = '"\')]}»”’'

_fonts = {}


def _font(path, px):
    """Cache de fuentes: cargar un TTF por fotograma es lento."""
    key = (path, int(round(px)))
    f = _fonts.get(key)
    if f is None:
        f = _fonts[key] = ImageFont.truetype(path, key[1])
    return f


def _tail(word):
    """Ultimo caracter significativo de la palabra, sin comillas ni parentesis de cierre."""
    w = word.rstrip(_CLOSERS)
    return w[-1] if w else ""


def _letters(word):
    return max(1, sum(ch.isalnum() for ch in word))


# ---------- tiempos ----------
def word_timings(text, start, end):
    """Reparte [start, end] entre las palabras de `text` en proporcion a sus letras.
    Las palabras que terminan en , ; . : ? ! suman una pausa despues de la palabra.
    Devuelve [(palabra, t_inicio, t_fin), ...]; t_fin no incluye la pausa."""
    words = text.split()
    if not words:
        return []
    pauses = [PAUSE_STRONG if _tail(w) in STRONG else PAUSE_SOFT if _tail(w) in SOFT else 0.0 for w in words]
    pauses[-1] = 0.0  # la pausa final cae fuera del intervalo: la oracion termina en `end`
    unit = (end - start) / (sum(_letters(w) for w in words) + sum(pauses))
    out, t = [], start
    for w, p in zip(words, pauses):
        dur = _letters(w) * unit
        out.append((w, t, t + dur))
        t += dur + p * unit
    return out


def chunks(timings, max_words=3):
    """Agrupa los tiempos en bloques de hasta `max_words` palabras.
    Corta siempre despues de . ? ! : y despues de , ; si el bloque ya tiene dos palabras."""
    blocks, cur = [], []
    for item in timings:
        cur.append(item)
        tail = _tail(item[0])
        if tail in STRONG or (tail in SOFT and len(cur) >= 2) or len(cur) >= max_words:
            blocks.append(cur)
            cur = []
    if cur:
        blocks.append(cur)
    return blocks


def active_block(blocks, t):
    """Bloque que corresponde al instante t, o None si no hay nada en pantalla."""
    act = None
    for b in blocks:
        if b[0][1] <= t:
            act = b
        else:
            break
    if act is None or t > act[-1][2] + GRACE:
        return None
    return act


# ---------- layout ----------
def _space(font):
    return font.getlength(" ") * 1.15


def _width(words, font):
    return sum(font.getlength(w) for w in words) + _space(font) * (len(words) - 1)


def _layout(words, font_path, size, maxw):
    """Elige tamano y lineas para que el bloque entre en maxw.
    Primero una linea achicando hasta 85 %, despues dos lineas equilibradas achicando hasta 60 %."""
    px = size
    while px >= size * 0.85:
        if _width(words, _font(font_path, px)) <= maxw:
            return px, [words]
        px -= 4
    if len(words) == 1:
        px = size
        while _width(words, _font(font_path, px)) > maxw and px > 24:
            px -= 4
        return px, [words]
    f = _font(font_path, size)
    cut = min(range(1, len(words)), key=lambda i: abs(_width(words[:i], f) - _width(words[i:], f)))
    lines = [words[:cut], words[cut:]]
    px = size
    while px >= size * 0.6:
        f = _font(font_path, px)
        if all(_width(ln, f) <= maxw for ln in lines):
            break
        px -= 4
    return px, lines


def _positions(lines, font, y_center):
    """Centro (x, y) de cada palabra, con la fuente a tamano completo y el bloque centrado en y_center."""
    lh = font.size * 1.18
    y = y_center - lh * (len(lines) - 1) / 2
    pos = []
    for li, line in enumerate(lines):
        x = (W - _width(line, font)) / 2
        for w in line:
            wl = font.getlength(w)
            pos.append((x + wl / 2, y + li * lh))
            x += wl + _space(font)
    return pos, lh


def _pop_scale(age):
    k = min(1.0, max(0.0, age / POP_DUR))
    return POP_FROM + (1 - POP_FROM) * (1 - (1 - k) ** 3)  # ease-out


# ---------- dibujo ----------
def draw_pop_captions(im, timings, t, font_path, accent, y_center, max_words=3, size=96, hook=False):
    """Dibuja sobre `im` el bloque de subtitulos que corresponde al instante t.
    Solo aparecen las palabras cuyo t_inicio ya paso; cada una entra con un pop de 0,12 s.
    Blanco con contorno oscuro y sombra suave; la palabra que se esta diciendo va en `accent`.
    Si hook=True: tamano 112 y hasta 4 palabras por bloque."""
    if hook:
        size, max_words = 112, 4
    block = active_block(chunks(timings, max_words), t)
    if not block:
        return
    words = [w for w, _, _ in block]
    px, lines = _layout(words, font_path, size, W - 2 * MARGIN)
    font = _font(font_path, px)
    pos, lh = _positions(lines, font, y_center)
    shown = [(i, w, s) for i, (w, s, _) in enumerate(block) if s <= t]
    cur = shown[-1][0]
    scales = {i: _pop_scale(t - s) for i, _, s in shown}

    # sombra suave: capa chica en L, desenfocada, pegada en negro con alpha
    pad = int(px * 0.6)
    sh_dx, sh_dy = 0, px * 0.06
    y_top = int(pos[0][1] - lh / 2) - pad
    y_bot = int(pos[-1][1] + lh / 2) + pad
    layer = Image.new("L", (W, y_bot - y_top), 0)
    ld = ImageDraw.Draw(layer)
    for i, w, _ in shown:
        f = _font(font_path, px * scales[i])
        ld.text((pos[i][0] + sh_dx, pos[i][1] - y_top + sh_dy), w, font=f, fill=255, anchor="mm",
                stroke_width=max(2, round(f.size * STROKE_K)), stroke_fill=255)
    layer = layer.filter(ImageFilter.GaussianBlur(px * 0.07)).point(lambda v: int(v * SHADOW_ALPHA))
    im.paste((0, 0, 0), (0, y_top), mask=layer)

    # palabras: contorno grueso oscuro y relleno blanco (accent en la actual)
    d = ImageDraw.Draw(im)
    for i, w, _ in shown:
        f = _font(font_path, px * scales[i])
        d.text(pos[i], w, font=f, fill=accent if i == cur else WHITE, anchor="mm",
               stroke_width=max(2, round(f.size * STROKE_K)), stroke_fill=STROKE)


def draw_bar(im, t, total, accent, height=18):
    """Barra de progreso inferior, como la de make_shorts.py."""
    d = ImageDraw.Draw(im)
    d.rectangle((0, H - height, int(W * min(1.0, t / max(total, 1e-6))), H), fill=accent)
