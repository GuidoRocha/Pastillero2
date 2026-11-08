#!/usr/bin/env python3
"""Renderiza Shorts verticales a partir de un guion JSON con escenas por plantilla.
Uso: python3 render_spec.py guion.json|carpeta salida_dir [--solo slug]
Cada guion: slug, niche, voice, accent [r,g,b], hook, lines [{text, tts, scene{type,...}}], title, description, hashtags, sources.
Plantillas: text, counter, bars, timeline, compare, flow, stack, iso, streamers_intro, streamer_item."""
import glob, hashlib, json, math, os, random, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_shorts import SR, FONT_B, FONT_R, tts_lines, write_wav
from captions import word_timings, draw_pop_captions, draw_bar
import make_shorts_v2 as v2

W, H, FPS = 1080, 1920, 30
VOICES = {"am_michael", "af_heart", "am_adam", "af_bella"}
CHAT = ["LMAO", "no way", "clip it", "W", "pog", "bro", "insane", "???", "GG", "unreal", "first", "wild", "LETS GO", "record", "history"]
NAMES = ["mateo_22", "lucia.gg", "tomi_", "pixelpanda", "nico_fps", "valen", "franc0", "sofi_plays", "dante", "juli_x"]


def font(size, bold=True):
    return ImageFont.truetype(FONT_B if bold else FONT_R, int(size))


def mix(c1, c2, k):
    return tuple(int(a + (b - a) * k) for a, b in zip(c1, c2))


def ease(k):
    k = min(1.0, max(0.0, k)); return k * k * (3 - 2 * k)


def fit_text(d, text, maxw, size, minsize=36):
    f = font(size)
    while d.textlength(text, font=f) > maxw and size > minsize:
        size -= 4; f = font(size)
    return f


def wrap(d, text, f, maxw):
    words, lines, cur = str(text).split(), [], ""
    for w_ in words:
        t = (cur + " " + w_).strip()
        if d.textlength(t, font=f) <= maxw: cur = t
        else: lines.append(cur); cur = w_
    if cur: lines.append(cur)
    return lines


def text_center(d, text, y, f, fill=(255, 255, 255), stroke=0, stroke_fill=(10, 10, 20), maxw=W - 140):
    for ln in wrap(d, text, f, maxw):
        x = (W - d.textlength(ln, font=f)) / 2
        d.text((x, y), ln, font=f, fill=fill, stroke_width=stroke, stroke_fill=stroke_fill)
        y += f.size * 1.2
    return y


def bg_for(accent, seed):
    rng = random.Random(seed)
    dark = mix((10, 12, 24), accent, 0.10); dark2 = mix((22, 14, 40), accent, 0.18)
    a = np.linspace(0, 1, H)[:, None, None]
    img = (np.array(dark)[None, None, :] * (1 - a) + np.array(dark2)[None, None, :] * a)
    im = Image.fromarray(np.repeat(img, W, axis=1).astype(np.uint8), "RGB")
    d = ImageDraw.Draw(im)
    for _ in range(26):  # puntos suaves de fondo
        x, y, r = rng.randint(0, W), rng.randint(0, H), rng.randint(40, 160)
        d.ellipse((x - r, y - r, x + r, y + r), fill=mix(dark2, accent, 0.08))
    return im.filter(ImageFilter.GaussianBlur(18))


def fmt_num(v, format_, unit=""):
    if format_ == "pct": s = f"{v:.0f}%"
    elif format_ == "float1": s = f"{v:,.1f}"
    else: s = f"{int(round(v)):,}"
    return (s + (" " + unit if unit and format_ != "pct" else "")).strip()


# ---------- escenas de datos (area: x 0..W, y Y0..Y1) ----------
Y0, Y1 = 230, 1180


def sc_text(d, sc, k, acc):
    big = str(sc.get("big", "")); small = str(sc.get("small", ""))
    size = 170 if len(big) <= 6 else (120 if len(big) <= 12 else 84)
    size = int(size * (0.8 + 0.2 * ease(k * 4)))
    f = fit_text(d, big, W - 160, size)
    y = (Y0 + Y1) / 2 - f.size * 0.8
    text_center(d, big, y, f, fill=acc, stroke=8)
    if small: text_center(d, small, y + f.size * 1.35, font(50), fill=(240, 240, 245), stroke=5)


def sc_counter(d, sc, k, acc):
    a, b = float(sc.get("from", 0)), float(sc.get("to", 100)); v = a + (b - a) * ease(k * 1.15)
    label = str(sc.get("label", "")); unit = str(sc.get("unit", "")); fm = sc.get("format", "int")
    text_center(d, label, Y0 + 80, font(54), fill=(230, 230, 240), stroke=4)
    s = fmt_num(v, fm, unit)
    f = fit_text(d, s, W - 160, 200)
    text_center(d, s, (Y0 + Y1) / 2 - 120, f, fill=acc, stroke=10)
    # arco de progreso
    cx, cy, r = W / 2, Y1 - 150, 110
    d.arc((cx - r, cy - r, cx + r, cy + r), 135, 405, fill=(70, 70, 90), width=22)
    d.arc((cx - r, cy - r, cx + r, cy + r), 135, 135 + 270 * ease(k * 1.15), fill=acc, width=22)


def sc_bars(d, sc, k, acc):
    items = sc.get("items", [])[:4]; unit = str(sc.get("unit", ""))
    if not items: return
    mx = max(float(i.get("value", 1)) for i in items) or 1.0
    n = len(items); gap = 40; bw = min(240, (W - 200 - gap * (n - 1)) // n); total = n * bw + (n - 1) * gap
    x0 = (W - total) / 2; base = Y1 - 160; maxh = 560
    pal = [acc, (255, 110, 110), (120, 200, 255), (160, 255, 160)]
    for i, it in enumerate(items):
        kk = ease(min(1.0, k * n * 1.1 - i * 0.6))
        hgt = maxh * float(it.get("value", 0)) / mx * kk
        if float(it.get("value", 0)) > 0: hgt = max(hgt, 14 * kk)
        x = x0 + i * (bw + gap)
        col = it.get("color", pal[i % len(pal)])
        if hgt > 2: d.rounded_rectangle((x, base - hgt, x + bw, base), 18, fill=tuple(col))
        lab = str(it.get("label", "")); lf = fit_text(d, lab, bw + gap - 10, 40, 30)
        llines = wrap(d, lab, lf, bw + gap - 10)[:3]
        if any(d.textlength(ln, font=lf) > bw + gap - 10 for ln in llines): lf = fit_text(d, max(llines, key=lambda t: d.textlength(t, font=lf)), bw + gap - 10, 30, 22)
        ly = base + 18
        for ln in llines:
            d.text((x + (bw - d.textlength(ln, font=lf)) / 2, ly), ln, font=lf, fill=(235, 235, 245)); ly += lf.size * 1.2
        if kk > 0.05:
            vs = fmt_num(float(it.get("value", 0)) * kk, "float1" if float(it.get("value", 0)) < 10 else "int", unit)
            vf = fit_text(d, vs, bw + 40, 44, 26)
            d.text((x + (bw - d.textlength(vs, font=vf)) / 2, base - hgt - 56), vs, font=vf, fill=(255, 255, 255), stroke_width=3, stroke_fill=(10, 10, 20))
    d.line((80, base, W - 80, base), fill=(200, 200, 210), width=4)


def sc_timeline(d, sc, k, acc):
    ev = sc.get("events", [])[:5]
    if not ev: return
    n = len(ev); y = (Y0 + Y1) / 2
    colw = min(300, (W - 100) / n); x_first = W / 2 if n == 1 else 50 + colw / 2; x_last = W - 50 - colw / 2
    d.line((max(60, x_first - 40), y, min(W - 60, x_last + 40), y), fill=(120, 120, 140), width=8)
    shown = ease(k * 1.1) * n
    for i, e in enumerate(ev):
        x = x_first + (x_last - x_first) * (i / (n - 1)) if n > 1 else W / 2
        if shown >= i + 0.2:
            pop = min(1.0, (shown - i - 0.2) * 3); r = 26 * pop
            d.ellipse((x - r, y - r, x + r, y + r), fill=acc, outline=(255, 255, 255), width=4)
            yf = fit_text(d, str(e.get("year", "")), colw - 16, 52, 30); d.text((x - d.textlength(str(e.get("year", "")), font=yf) / 2, y - 110), str(e.get("year", "")), font=yf, fill=(255, 255, 255), stroke_width=4, stroke_fill=(10, 10, 20))
            lf = font(34 if colw >= 220 else 30)
            yy = y + 50
            for ln in wrap(d, str(e.get("label", "")), lf, colw - 16):
                d.text((x - d.textlength(ln, font=lf) / 2, yy), ln, font=lf, fill=(230, 230, 240), stroke_width=3, stroke_fill=(10, 10, 20)); yy += lf.size * 1.25


def sc_compare(d, sc, k, acc):
    L, R = sc.get("left", {}), sc.get("right", {})
    cards = [(L, 70, acc), (R, W / 2 + 20, (255, 120, 120))]
    for i, (c, x, col) in enumerate(cards):
        kk = ease(min(1.0, k * 2.2 - i * 0.9))
        if kk <= 0: continue
        w_ = W / 2 - 90; h_ = 520 * kk; y = (Y0 + Y1) / 2 - h_ / 2
        d.rounded_rectangle((x, y, x + w_, y + h_), 28, fill=mix((20, 20, 36), col, 0.25), outline=col, width=5)
        if kk > 0.7:
            val = str(c.get("value", ""))
            vf = fit_text(d, val, w_ - 40, 92, 52)
            vlines = wrap(d, val, vf, w_ - 40)
            if len(vlines) > 2: vf = fit_text(d, val, w_ - 40, 44, 36); vlines = wrap(d, val, vf, w_ - 40)
            widest = max(vlines, key=lambda t: d.textlength(t, font=vf)) if vlines else ""
            if d.textlength(widest, font=vf) > w_ - 40: vf = fit_text(d, widest, w_ - 40, vf.size, 26); vlines = wrap(d, val, vf, w_ - 40)
            vh = len(vlines) * vf.size * 1.1
            yv = y + h_ / 2 - vh - 10
            for ln in vlines:
                d.text((x + (w_ - d.textlength(ln, font=vf)) / 2, yv), ln, font=vf, fill=col, stroke_width=5, stroke_fill=(10, 10, 20)); yv += vf.size * 1.1
            lf = font(38); yy = y + h_ / 2 + 30
            for ln in wrap(d, str(c.get("label", "")), lf, w_ - 40):
                d.text((x + (w_ - d.textlength(ln, font=lf)) / 2, yy), ln, font=lf, fill=(240, 240, 245)); yy += 46
    vf = font(70); d.text((W / 2 - d.textlength("vs", font=vf) / 2, (Y0 + Y1) / 2 - 35), "vs", font=vf, fill=(255, 255, 255), stroke_width=5, stroke_fill=(10, 10, 20))


def sc_flow(d, sc, k, acc):
    steps = sc.get("steps", [])[:5]
    if not steps: return
    n = len(steps); bh = 118; gap = 54; total = n * bh + (n - 1) * gap; y = (Y0 + Y1) / 2 - total / 2
    shown = ease(k * 1.1) * n
    for i, s in enumerate(steps):
        if shown < i + 0.15: break
        pop = min(1.0, (shown - i - 0.15) * 3)
        x0 = 110 + (1 - pop) * 40; x1 = W - 110 - (1 - pop) * 40
        d.rounded_rectangle((x0, y, x1, y + bh), 24, fill=mix((20, 20, 36), acc, 0.22 + 0.1 * (i / n)), outline=acc, width=4)
        nf = font(46); d.text((x0 + 26, y + bh / 2 - 26), f"{i + 1}", font=nf, fill=acc)
        lf = fit_text(d, str(s), x1 - x0 - 120, 44, 28)
        d.text((x0 + 90, y + bh / 2 - lf.size / 2 - 4), str(s), font=lf, fill=(245, 245, 250))
        if i < n - 1 and shown > i + 0.9:
            d.polygon([(W / 2 - 18, y + bh + 10), (W / 2 + 18, y + bh + 10), (W / 2, y + bh + gap - 10)], fill=acc)
        y += bh + gap


def sc_stack(d, sc, k, acc):
    cnt = int(sc.get("count", 10)); label = str(sc.get("label", ""))
    cnt = max(1, min(cnt, 60)); cols = 6 if cnt > 12 else (4 if cnt > 6 else cnt)
    rows = math.ceil(cnt / cols); bw = min(150, (W - 200) // cols - 12); bh = min(90, 520 // rows - 10)
    x0 = (W - cols * (bw + 12)) / 2; base = Y1 - 150
    shown = int(ease(k * 1.1) * cnt + 0.999)
    for i in range(min(shown, cnt)):
        r, c = divmod(i, cols); x = x0 + c * (bw + 12); y = base - (r + 1) * (bh + 10)
        d.rounded_rectangle((x, y, x + bw, y + bh), 12, fill=mix(acc, (255, 255, 255), 0.12 * (r % 2)), outline=(20, 20, 30), width=3)
    text_center(d, f"{min(shown, cnt)} {label}".strip(), Y0 + 70, font(60), fill=(255, 255, 255), stroke=5)


def iso_cube(d, x, y, s, col):
    top = mix(col, (255, 255, 255), 0.35); right = mix(col, (0, 0, 0), 0.25)
    d.polygon([(x, y - s / 2), (x + s * 0.866, y), (x, y + s / 2), (x - s * 0.866, y)], fill=top, outline=(20, 20, 30))
    d.polygon([(x - s * 0.866, y), (x, y + s / 2), (x, y + s * 1.5), (x - s * 0.866, y + s)], fill=col, outline=(20, 20, 30))
    d.polygon([(x, y + s / 2), (x + s * 0.866, y), (x + s * 0.866, y + s), (x, y + s * 1.5)], fill=right, outline=(20, 20, 30))


def sc_iso(d, sc, k, acc):
    n = max(1, min(int(sc.get("blocks", 8)), 40)); label = str(sc.get("label", ""))
    s = max(40, min(110, 760 // n)); shown = int(ease(k * 1.1) * n + 0.999)
    cx = W / 2; base = Y1 - 160
    # sombra y piso
    d.polygon([(cx, base + s * 1.2), (cx + s * 1.8, base + s * 0.4), (cx, base - s * 0.4), (cx - s * 1.8, base + s * 0.4)], fill=mix((20, 20, 36), acc, 0.15))
    for i in range(min(shown, n)):
        bounce = 0 if i < shown - 1 else (1 - (ease(k * 1.1) * n - i)) * 30
        iso_cube(d, cx, base - i * s - bounce - s, s, mix(acc, (60, 60, 90), 0.15 * (i % 3)))
    text_center(d, label, Y0 + 70, font(56), fill=(255, 255, 255), stroke=5)


# ---------- streamers ----------
def avatar(d, x, y, r, shirt, hair, mouth, eyes="open"):
    d.rectangle((x - r * 0.9, y + r * 0.8, x + r * 0.9, y + r * 2.4), fill=shirt)
    d.ellipse((x - r, y - r * 1.1, x + r, y + r), fill=(255, 214, 170), outline=(90, 60, 40), width=4)
    d.ellipse((x - r * 1.08, y - r * 1.3, x + r * 1.08, y - r * 0.3), fill=hair)
    for ex in (-0.4, 0.4):
        if eyes == "wide":
            d.ellipse((x + ex * r - r * 0.17, y - r * 0.5, x + ex * r + r * 0.17, y - r * 0.1), fill=(255, 255, 255), outline=(30, 30, 40), width=3)
            d.ellipse((x + ex * r - r * 0.07, y - r * 0.38, x + ex * r + r * 0.07, y - r * 0.22), fill=(30, 30, 40))
        else:
            d.ellipse((x + ex * r - r * 0.12, y - r * 0.42, x + ex * r + r * 0.12, y - r * 0.18), fill=(30, 30, 40))
    d.ellipse((x - r * 0.32, y + r * 0.35 - mouth / 2, x + r * 0.32, y + r * 0.35 + mouth / 2), fill=(120, 30, 40))


PAL = [((200, 60, 200), (60, 30, 20)), ((40, 160, 90), (240, 200, 80)), ((60, 120, 255), (30, 30, 30)), ((255, 140, 40), (120, 60, 20)), ((255, 70, 70), (90, 60, 40))]


def st_event(d, sc, k, acc, rng, t):
    """Escena del evento en el area 620..1380."""
    gx, gy, gw, gh = 0, 620, W, 760
    d.rectangle((gx, gy, gx + gw, gy + gh), fill=(8, 10, 30))
    for i in range(60):
        sx = (i * 137 + int(k * 500)) % gw; sy = (i * 71) % gh
        d.ellipse((gx + sx, gy + sy, gx + sx + 2, gy + sy + 2), fill=(200, 200, 230))
    ev = sc.get("event", "viewers"); val = str(sc.get("value_text", "")); label = str(sc.get("label", ""))
    cy = gy + gh / 2
    if ev == "viewers" or ev == "crowd":
        n = int(ease(k) * 260)
        for i in range(n):
            x = gx + 60 + (i * 97) % (gw - 120); y = gy + gh - 60 - (i * 53) % 300
            d.ellipse((x - 8, y - 8, x + 8, y + 8), fill=mix(acc, (255, 255, 255), (i % 5) / 8))
        if ev == "crowd":
            # escenario debajo de la cifra y la etiqueta (que ocupan gy+70..gy+300), encima del publico
            d.rectangle((gx + 200, gy + 310, gx + gw - 200, gy + 400), fill=(40, 40, 70), outline=acc, width=4)
            sf_ = font(44); d.text(((W - d.textlength("STAGE", font=sf_)) / 2, gy + 330), "STAGE", font=sf_, fill=acc)
    elif ev == "clock":
        cx = W / 2; r = 190; cy = gy + gh / 2 + 130
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(20, 22, 44), outline=acc, width=10)
        for h in range(12):
            a = h / 12 * 2 * math.pi; d.line((cx + math.sin(a) * (r - 30), cy - math.cos(a) * (r - 30), cx + math.sin(a) * (r - 10), cy - math.cos(a) * (r - 10)), fill=(220, 220, 230), width=5)
        a = ease(k) * 12 * 2 * math.pi
        d.line((cx, cy, cx + math.sin(a) * (r - 60), cy - math.cos(a) * (r - 60)), fill=(255, 255, 255), width=8)
        d.line((cx, cy, cx + math.sin(a / 12) * (r - 110), cy - math.cos(a / 12) * (r - 110)), fill=acc, width=12)
    elif ev == "money":
        n = int(ease(k) * 40)
        for i in range(n):
            c, r_ = divmod(i, 8); x = gx + 140 + r_ * 105; y = gy + gh - 120 - c * 70
            d.ellipse((x - 42, y - 18, x + 42, y + 18), fill=(255, 210, 70), outline=(140, 100, 10), width=4)
            d.text((x - 12, y - 16), "$", font=font(30), fill=(120, 80, 10))
    elif ev == "trophy":
        kk = ease(k); y = cy + 220 - 160 * kk
        d.rectangle((W / 2 - 60, y + 120, W / 2 + 60, y + 170), fill=(200, 160, 40))
        d.rectangle((W / 2 - 24, y + 60, W / 2 + 24, y + 120), fill=(255, 210, 70))
        d.pieslice((W / 2 - 150, y - 150, W / 2 + 150, y + 90), 0, 180, fill=(255, 210, 70), outline=(140, 100, 10), width=5)
        d.arc((W / 2 - 230, y - 120, W / 2 - 100, y + 20), 90, 270, fill=(255, 210, 70), width=18)
        d.arc((W / 2 + 100, y - 120, W / 2 + 230, y + 20), 270, 90, fill=(255, 210, 70), width=18)
        if kk > 0.7:
            for i in range(40):
                x = gx + (i * 97) % gw; yy = gy + (i * 61 + int(t * 300)) % gh
                d.rectangle((x, yy, x + 14, yy + 24), fill=[acc, (255, 110, 110), (120, 200, 255), (160, 255, 160)][i % 4])
    else:  # game
        x = gx + 100 + ease(k) * (gw - 300); y = cy + 60 * math.sin(k * 7)
        for i in range(10):
            rx = gx + (i * 211 + 40) % gw; ry = gy + 80 + (i * 97) % (gh - 160); rr = 22 + (i * 7) % 26
            d.ellipse((rx - rr, ry - rr, rx + rr, ry + rr), fill=(90, 80, 70), outline=(140, 130, 120), width=3)
        d.polygon([(x, y), (x - 90, y - 34), (x - 90, y + 34)], fill=acc)
    if val:
        vf = fit_text(d, val, W - 200, 150, 70)
        d.text(((W - d.textlength(val, font=vf)) / 2, gy + 70), val, font=vf, fill=acc, stroke_width=9, stroke_fill=(10, 10, 20))
    if label:
        lf = fit_text(d, label, W - 120, 44, 34); yy = gy + 70 + 160
        for ln in wrap(d, label, lf, W - 120)[:2]:
            d.text(((W - d.textlength(ln, font=lf)) / 2, yy), ln, font=lf, fill=(255, 255, 255), stroke_width=4, stroke_fill=(10, 10, 20)); yy += lf.size * 1.2


SCENES = {"text": sc_text, "counter": sc_counter, "bars": sc_bars, "timeline": sc_timeline, "compare": sc_compare, "flow": sc_flow, "stack": sc_stack, "iso": sc_iso}


def render(spec, out_dir):
    slug = spec["slug"]; acc = tuple(spec.get("accent", [255, 200, 60]))[:3]
    voice = spec.get("voice", "am_michael"); voice = voice if voice in VOICES else "am_michael"
    lines = spec["lines"]
    seed = int(hashlib.md5(slug.encode()).hexdigest(), 16) % 10000
    streamer = spec.get("niche", "") == "streamers" or any(l["scene"].get("type", "").startswith("streamer") for l in lines)
    clips = tts_lines([(l["tts"], 0) for l in lines], voice)
    mixa, starts, ends = v2.build_audio_v2(clips, seed=seed, pause=0.42, lead=0.3, tail=0.9)
    total = len(mixa) / SR
    wav = os.path.join(out_dir, slug + ".wav"); write_wav(wav, mixa)
    timings = [word_timings(l["text"], s, e) for l, s, e in zip(lines, starts, ends)]
    env = np.abs(mixa)
    rng = random.Random(seed)
    bg = bg_for(acc, seed)
    out = os.path.join(out_dir, slug + ".mp4")
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "pipe:0", "-i", wav,
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    n_frames = int(math.ceil(total * FPS)); chat_log = []
    for fi in range(n_frames):
        t = fi / FPS
        si = 0
        for i, s_ in enumerate(starts):
            if t >= s_ - 0.05: si = i
        line = lines[si]; sc = line.get("scene", {}) or {}; stype = sc.get("type", "text")
        s_ = starts[si]; nxt = starts[si + 1] if si + 1 < len(starts) else total
        k = min(1.0, max(0.0, (t - s_) / max(0.5, nxt - s_)))
        i0 = int(t * SR); e = float(env[i0:i0 + 800].mean()) if i0 + 800 < len(env) else 0.0
        if streamer:
            im = Image.new("RGB", (W, H), (14, 14, 22)); d = ImageDraw.Draw(im)
            d.rectangle((0, 0, W, 620), fill=(40, 36, 60)); d.rectangle((0, 420, W, 620), fill=(60, 50, 90))
            mouth = 6 + min(46, e * 160)
            if stype == "streamer_item":
                shirt = tuple(sc.get("shirt", PAL[sc.get("rank", 1) % 5][0])); hair = tuple(sc.get("hair", PAL[sc.get("rank", 1) % 5][1]))
                avatar(d, W // 2, 330, 150, shirt, hair, mouth if k < 0.6 else 40, "wide" if k > 0.6 else "open")
                nm = str(sc.get("name", "")); d.text((40, 30), "LIVE", font=font(48), fill=(255, 80, 80)); d.text((160, 34), nm, font=fit_text(d, nm, 560, 48, 28), fill=(240, 240, 240))
                d.text((W - 270, 10), str(sc.get("rank", "")), font=font(260), fill=acc, stroke_width=10, stroke_fill=(20, 20, 30))
                try: st_event(d, sc, k, acc, rng, t)
                except Exception: d.rectangle((0, 620, W, 1380), fill=(8, 10, 30))
            else:
                for j, (sh, hr) in enumerate(PAL):
                    avatar(d, 140 + j * 200, 300 + 20 * math.sin(t * 3 + j), 70, sh, hr, 8 + 10 * abs(math.sin(t * 5 + j)))
                d.rectangle((0, 620, W, 1380), fill=(8, 10, 30))
                for i in range(5):
                    x = 120 + i * 200; y = 1000 + 60 * math.sin(t * 4 + i)
                    d.polygon([(x, y), (x - 60, y - 22), (x - 60, y + 22)], fill=PAL[i][0])
                if stype == "text" or stype == "counter":
                    sub = {"type": stype, **{kk_: vv for kk_, vv in sc.items() if kk_ != "type"}}
                    # reusar la escena de datos dentro del area del juego
                    global Y0, Y1
                    oY0, oY1 = Y0, Y1; Y0, Y1 = 640, 1360
                    try: SCENES[stype](d, sub, k, acc)
                    except Exception: pass
                    Y0, Y1 = oY0, oY1
            d.rectangle((0, 1380, W, H), fill=(22, 22, 30))
            if fi % 14 == 0 and stype == "streamer_item":
                for _ in range(2 if k > 0.6 else 1):
                    chat_log.append((rng.choice(NAMES), rng.choice(CHAT), rng.choice([(255, 120, 120), (120, 200, 255), (160, 255, 160), (255, 220, 120)])))
                chat_log = chat_log[-7:]
            yy = H - 56; sf = font(30, False)
            for nm, msg, col in reversed(chat_log):
                d.text((40, yy), nm + ":", font=sf, fill=col); d.text((60 + d.textlength(nm + ":", font=sf), yy), msg, font=sf, fill=(230, 230, 230)); yy -= 38
                if yy < 1640: break
            # subtitulos sobre la franja del chat, para no pisar los graficos del evento (620..1380)
            draw_pop_captions(im, timings[si], t, FONT_B, acc, 1500, size=84, hook=(si == 0))
        else:
            im = bg.copy(); d = ImageDraw.Draw(im)
            try: SCENES.get(stype, sc_text)(d, sc if stype in SCENES else {"big": "", "small": ""}, k, acc)
            except Exception: pass
            im = v2.camera(im, si, t - s_, nxt - s_)
            draw_pop_captions(im, timings[si], t, FONT_B, acc, H * 0.73, size=90, hook=(si == 0))
        draw_bar(im, t, total, acc)
        p.stdin.write(im.tobytes())
    p.stdin.close(); p.wait()
    with open(os.path.join(out_dir, slug + ".txt"), "w", encoding="utf-8") as f:
        f.write(f"TITULO: {spec.get('title', '')}\n\nDESCRIPCION:\n{spec.get('description', '')}\n\nHASHTAGS: {' '.join(spec.get('hashtags', []))}\n\nFUENTES:\n")
        for s in spec.get("sources", []): f.write(f"- [{s.get('estado', '')}] {s.get('claim', '')} {s.get('url', '')}\n")
        f.write("\nGUION:\n" + "\n".join(l["text"] for l in lines) + "\n")
    return out, total


def main():
    src, out_dir = sys.argv[1], sys.argv[2]
    solo = sys.argv[sys.argv.index("--solo") + 1] if "--solo" in sys.argv else None
    os.makedirs(out_dir, exist_ok=True)
    files = sorted(f for f in glob.glob(os.path.join(src, "*.json")) if not os.path.basename(f).startswith("_")) if os.path.isdir(src) else [src]
    for fpath in files:
        spec = json.load(open(fpath, encoding="utf-8"))
        if solo and spec.get("slug") != solo: continue
        if os.path.exists(os.path.join(out_dir, spec["slug"] + ".mp4")):
            print("ya estaba:", spec["slug"]); continue
        try:
            out, total = render(spec, out_dir); print(f"{spec['slug']}: {total:.1f} s -> {out}", flush=True)
        except Exception as ex:
            print(f"ERROR {spec.get('slug')}: {ex}", flush=True)


if __name__ == "__main__":
    main()
