#!/usr/bin/env python3
"""Short explicativo estilo isometrico 3D con corte transversal: el amortiguador de masa de Taipei 101.
Usa las piezas de make_shorts.py (voz Kokoro local, musica sintetizada, subtitulos) y dibuja el edificio con PIL."""
import math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_shorts import W, H, FPS, SR, FONT_B, FONT_R, tts_lines, build_audio, write_wav, draw_caption

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
ACCENT = (255, 196, 60)
LABEL = "ENGINEERING"
VOICE = "am_michael"

# (texto en pantalla, texto para la voz, paso de animacion)
LINES = [
    ("There's a 660-ton steel ball hanging inside this skyscraper. Here's what it does when a typhoon hits.",
     "There's a six hundred sixty ton steel ball hanging inside this skyscraper. Here's what it does when a typhoon hits.", 1),
    ("This is Taipei 101. 508 meters tall, in a city that gets typhoons and earthquakes.",
     "This is Taipei one-oh-one. Five hundred and eight meters tall, in a city that gets typhoons and earthquakes.", 2),
    ("A tower this tall bends in strong wind. The top can swing back and forth by more than a meter.",
     "A tower this tall bends in strong wind. The top can swing back and forth by more than a meter.", 3),
    ("That won't break it. But people on the top floors get seasick, and the structure wears out faster.",
     "That won't break it. But people on the top floors get seasick, and the structure wears out faster.", 4),
    ("So the engineers left an open space near the top, between floors 87 and 92.",
     "So the engineers left an open space near the top, between floors eighty-seven and ninety-two.", 5),
    ("And they hung a steel sphere there. 5.5 meters wide. 660 tons. On thick steel cables.",
     "And they hung a steel sphere there. Five and a half meters wide. Six hundred sixty tons. On thick steel cables.", 6),
    ("Here's the trick. When the wind pushes the tower one way, the ball lags behind.",
     "Here's the trick. When the wind pushes the tower one way, the ball lags behind.", 7),
    ("Its inertia pulls the other way through the cables, like a hand steadying a stumbling friend.",
     "Its inertia pulls the other way through the cables, like a hand steadying a stumbling friend.", 8),
    ("Hydraulic pistons under the ball turn that motion into heat.",
     "Hydraulic pistons under the ball turn that motion into heat.", 9),
    ("The result: the sway drops by up to 40 percent.",
     "The result: the sway drops by up to forty percent.", 10),
    ("In 2013, typhoon Soulik pushed the ball a full meter sideways. The biggest swing ever recorded. The tower stayed calm.",
     "In twenty thirteen, typhoon Soulik pushed the ball a full meter sideways. The biggest swing ever recorded. The tower stayed calm.", 11),
    ("It's called a tuned mass damper. Tuned, because the ball is set to swing at the building's own rhythm.",
     "It's called a tuned mass damper. Tuned, because the ball is set to swing at the building's own rhythm.", 12),
    ("And you can go see it. There's a viewing area right next to the sphere.",
     "And you can go see it. There's a viewing area right next to the sphere.", 13),
    ("Next time a tower looks still in a storm, remember: something inside is moving so it doesn't have to.",
     "Next time a tower looks still in a storm, remember: something inside is moving so it doesn't have to.", 14),
    ("Follow for one piece of engineering a day.", "Follow for one piece of engineering a day.", 15),
]

# ---------- mundo isometrico ----------
WB, DB, HB = 230, 230, 900
Z1, Z2 = 0.74 * HB, 0.88 * HB  # hueco del amortiguador
COS, SIN = 0.866, 0.5


def iso(x, y, z, sway):
    sx = (x - y) * COS + sway * (z / HB) ** 2
    sy = (x + y) * SIN - z
    return sx, sy


class Cam:
    def __init__(self, tx, ty, s):
        self.tx, self.ty, self.s = tx, ty, s

    def __call__(self, p):
        return ((p[0] - self.tx) * self.s + W / 2, (p[1] - self.ty) * self.s + 700)


FULL = (0, -330, 1.0)
SPH = iso(WB, DB / 2, (Z1 + Z2) / 2 - 20, 0)
ZOOM = (SPH[0], SPH[1], 2.1)
ZOOM_DECK = (SPH[0] - 20, SPH[1] + 30, 2.6)
CAM_BY_STEP = {1: FULL, 2: FULL, 3: FULL, 4: FULL, 5: (SPH[0], SPH[1], 1.7), 6: ZOOM, 7: ZOOM, 8: ZOOM, 9: (SPH[0], SPH[1] + 40, 2.4),
               10: FULL, 11: FULL, 12: (SPH[0], SPH[1], 1.6), 13: ZOOM_DECK, 14: FULL, 15: FULL}
SWAY_AMP = {1: 6, 2: 6, 3: 38, 4: 38, 5: 10, 6: 10, 7: 26, 8: 26, 9: 22, 10: 16, 11: 34, 12: 14, 13: 6, 14: 8, 15: 6}
DAMPER_ON = {1: True, 2: True, 3: False, 4: False, 5: False, 6: True, 7: True, 8: True, 9: True, 10: True, 11: True, 12: True, 13: True, 14: True, 15: True}
STORM = {1: 0.5, 2: 0.0, 3: 0.6, 4: 0.6, 5: 0.2, 6: 0.2, 7: 0.5, 8: 0.5, 9: 0.5, 10: 0.4, 11: 1.0, 12: 0.3, 13: 0.0, 14: 0.7, 15: 0.1}


def lerp(a, b, k):
    return a + (b - a) * k


def mix(c1, c2, k):
    return tuple(int(lerp(a, b, k)) for a, b in zip(c1, c2))


def sky(storm):
    top = mix((70, 150, 235), (28, 32, 48), storm)
    bot = mix((190, 220, 245), (60, 66, 84), storm)
    a = np.linspace(0, 1, H)[:, None, None]
    img = (np.array(top)[None, None, :] * (1 - a) + np.array(bot)[None, None, :] * a)
    return Image.fromarray(np.repeat(img, W, axis=1).astype(np.uint8), "RGB")


def poly(d, cam, pts, fill, outline=(20, 24, 40), width=3):
    d.polygon([cam(p) for p in pts], fill=fill, outline=outline, width=width)


def draw_building(im, cam, sway, t, step, storm):
    d = ImageDraw.Draw(im)
    s = cam.s
    shade = 1 - 0.35 * storm
    col_r = mix((214, 222, 236), (0, 0, 0), 1 - shade)
    col_l = mix((166, 178, 200), (0, 0, 0), 1 - shade)
    col_t = mix((236, 240, 248), (0, 0, 0), 1 - shade)
    # suelo
    g = iso
    ground = [g(-600, -600, 0, 0), g(900, -600, 0, 0), g(900, 900, 0, 0), g(-600, 900, 0, 0)]
    poly(d, cam, ground, mix((120, 150, 110), (0, 0, 0), 1 - shade), outline=None, width=0)
    # sombra
    poly(d, cam, [g(0, DB, 0, 0), g(WB, DB, 0, 0), g(WB + 160, DB + 160, 0, 0), g(160, DB + 160, 0, 0)], mix((90, 110, 85), (0, 0, 0), 1 - shade), outline=None, width=0)
    # caras
    left = [g(0, DB, 0, sway), g(WB, DB, 0, sway), g(WB, DB, HB, sway), g(0, DB, HB, sway)]
    right = [g(WB, 0, 0, sway), g(WB, DB, 0, sway), g(WB, DB, HB, sway), g(WB, 0, HB, sway)]
    top = [g(0, 0, HB, sway), g(WB, 0, HB, sway), g(WB, DB, HB, sway), g(0, DB, HB, sway)]
    poly(d, cam, left, col_l); poly(d, cam, right, col_r); poly(d, cam, top, col_t)
    # pisos (lineas) y tramos tipo pagoda
    for i in range(1, 26):
        z = HB * i / 26
        a, b = cam(g(WB, 0, z, sway)), cam(g(WB, DB, z, sway))
        c = cam(g(0, DB, z, sway))
        wcol = mix((150, 160, 180), (40, 44, 60), 1 - shade)
        d.line([a, b], fill=wcol, width=max(1, int(1.5 * s))); d.line([b, c], fill=wcol, width=max(1, int(1.5 * s)))
    for i in range(1, 8):
        z = HB * (0.25 + 0.75 * i / 8)
        a, b, c = cam(g(WB, 0, z, sway)), cam(g(WB, DB, z, sway)), cam(g(0, DB, z, sway))
        d.line([a, b, c], fill=(60, 70, 95), width=max(2, int(4 * s)))
    # aguja
    poly(d, cam, [g(WB * 0.42, DB * 0.42, HB, sway), g(WB * 0.58, DB * 0.42, HB, sway), g(WB * 0.58, DB * 0.42, HB + 110, sway), g(WB * 0.42, DB * 0.42, HB + 110, sway)], (120, 130, 150))
    # hueco en la cara derecha
    if step >= 5:
        hole = [g(WB, DB * 0.12, Z1, sway), g(WB, DB * 0.88, Z1, sway), g(WB, DB * 0.88, Z2, sway), g(WB, DB * 0.12, Z2, sway)]
        poly(d, cam, hole, (38, 42, 60), outline=(20, 24, 40), width=max(2, int(3 * s)))
        for z in (Z1, Z1 + (Z2 - Z1) * 0.25, Z1 + (Z2 - Z1) * 0.5, Z1 + (Z2 - Z1) * 0.75):
            d.line([cam(g(WB, DB * 0.12, z, sway)), cam(g(WB, DB * 0.88, z, sway))], fill=(90, 96, 120), width=max(1, int(2 * s)))
        f = ImageFont.truetype(FONT_B, int(26 * s))
        d.text(cam(g(WB, DB * 0.92, Z2, sway)), "92", font=f, fill=ACCENT)
        d.text(cam(g(WB, DB * 0.92, Z1, sway)), "87", font=f, fill=ACCENT)
    # esfera y cables
    if step >= 6:
        sway_top = sway  # desplazamiento de la cima en px de mundo
        lag = -0.9 if DAMPER_ON.get(step, True) else 0.0
        if step == 11:
            lag = -1.6
        bx = SPH[0] + sway * ((Z1 + Z2) / 2 / HB) ** 2 + lag * sway_top * 0.6
        by = SPH[1]
        r = 44 * s
        cx, cy = cam((bx, by))
        for k in (-0.75, -0.25, 0.25, 0.75):
            d.line([cam(g(WB, DB * (0.5 + 0.38 * k), Z2, sway)), (cx + k * r * 0.5, cy - r * 0.8)], fill=(200, 205, 215), width=max(2, int(3 * s)))
        if step >= 9:
            for k in (-0.6, -0.2, 0.2, 0.6):
                hot = (255, 90, 50) if step == 9 else (150, 155, 170)
                d.line([(cx + k * r, cy + r * 0.7), cam(g(WB, DB * (0.5 + 0.3 * k), Z1, sway))], fill=hot, width=max(3, int(5 * s)))
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(238, 184, 60), outline=(120, 80, 10), width=max(2, int(3 * s)))
        d.ellipse((cx - r * 0.55, cy - r * 0.62, cx - r * 0.1, cy - r * 0.2), fill=(255, 230, 150))
        # personaje chico en la plataforma
        if step >= 6:
            px, py = cam(g(WB, DB * 0.8, Z1, sway))
            hh = 30 * s
            d.rectangle((px - hh * 0.18, py - hh * 0.7, px + hh * 0.18, py), fill=(255, 120, 30), outline=(40, 20, 0), width=max(1, int(2 * s)))
            d.ellipse((px - hh * 0.16, py - hh, px + hh * 0.16, py - hh * 0.68), fill=(255, 214, 170), outline=(40, 20, 0), width=max(1, int(2 * s)))
            if step == 13:
                px2, py2 = cam(g(WB, DB * 0.2, Z1, sway))
                d.rectangle((px2 - hh * 0.18, py2 - hh * 0.7, px2 + hh * 0.18, py2), fill=(80, 140, 255), outline=(40, 20, 0), width=max(1, int(2 * s)))
                d.ellipse((px2 - hh * 0.16, py2 - hh, px2 + hh * 0.16, py2 - hh * 0.68), fill=(255, 214, 170), outline=(40, 20, 0), width=max(1, int(2 * s)))
                d.text((px2 - 60 * s, py2 + 10 * s), "viewing deck", font=ImageFont.truetype(FONT_B, int(22 * s)), fill=(255, 255, 255))
        f = ImageFont.truetype(FONT_B, int(30 * s))
        if step in (6, 7, 8, 12):
            d.text((cx + r + 10, cy - r), "660 t", font=f, fill=ACCENT)
            d.text((cx + r + 10, cy - r + 36 * s), "5.5 m", font=f, fill=ACCENT)
        if step == 11:
            d.text((cx + r + 10, cy - r), "1 m", font=f, fill=(255, 120, 80))
    return d


def draw_wind(im, t, storm, strength):
    d = ImageDraw.Draw(im)
    n = 6 if storm > 0.5 else 4
    for i in range(n):
        x = ((t * (260 + 90 * storm) + i * 170) % 700) - 150
        y = 330 + i * 95
        col = mix((255, 255, 255), (170, 180, 200), storm)
        if strength > 0:
            d.line([(x, y), (x + 90, y)], fill=col, width=5)
            d.polygon([(x + 90, y - 12), (x + 115, y), (x + 90, y + 12)], fill=col)
    if storm > 0.75:
        rng = np.random.default_rng(int(t * 7))
        for _ in range(160):
            x = int(rng.integers(0, W)); y = int(rng.integers(0, 1250))
            d.line([(x, y), (x - 14, y + 36)], fill=(200, 210, 230), width=2)


def render(starts, ends, total, out_mp4, wav):
    n_frames = int(math.ceil(total * FPS))
    label_font = ImageFont.truetype(FONT_B, 44)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "pipe:0", "-i", wav, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", out_mp4]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    prev_cam = FULL
    cam_from, cam_to, cam_t0 = FULL, FULL, 0.0
    cur_step = 1
    flash_frames = set()
    for fi in range(n_frames):
        t = fi / FPS
        si = 0
        for i, s_ in enumerate(starts):
            if t >= s_ - 0.05:
                si = i
        text, _, step = LINES[si]
        s_, e_ = starts[si], ends[si]
        prog = 0.0 if t < s_ else min(1.0, (t - s_) / max(0.3, e_ - s_))
        if step != cur_step:
            cam_from, cam_to, cam_t0, cur_step = prev_cam, CAM_BY_STEP[step], t, step
            if step == 11:
                flash_frames = {fi + 12, fi + 13, fi + 40, fi + 41}
        k = min(1.0, (t - cam_t0) / 0.9)
        k = k * k * (3 - 2 * k)
        cam_v = tuple(lerp(a, b, k) for a, b in zip(cam_from, cam_to))
        prev_cam = cam_v
        cam = Cam(*cam_v)
        storm = STORM[step]
        amp = SWAY_AMP[step]
        sway = amp * math.sin(2 * math.pi * t / 4.2)
        im = sky(storm)
        draw_building(im, cam, sway, t, step, storm)
        draw_wind(im, t, storm, amp)
        d = ImageDraw.Draw(im)
        if fi in flash_frames:
            im = Image.blend(im, Image.new("RGB", (W, H), (255, 255, 255)), 0.55)
            d = ImageDraw.Draw(im)
        d.rounded_rectangle((60, 120, 60 + d.textlength(LABEL, font=label_font) + 50, 190), 20, fill=ACCENT)
        d.text((85, 128), LABEL, font=label_font, fill=(10, 10, 20))
        if step == 10:
            d.text((600, 220), "-40%", font=ImageFont.truetype(FONT_B, 150), fill=ACCENT)
        if step == 2:
            d.text((80, 230), "508 m", font=ImageFont.truetype(FONT_B, 70), fill=(255, 255, 255))
        # franja oscura para la leyenda
        band = Image.new("RGB", (W, 680), (0, 0, 0))
        im.paste(Image.blend(im.crop((0, 1190, W, 1870)), band, 0.55), (0, 1190))
        draw_caption(im, text, prog, ACCENT, big=(si == 0), y_center=H * 0.80)
        d = ImageDraw.Draw(im)
        d.rectangle((0, H - 18, int(W * t / total), H), fill=ACCENT)
        p.stdin.write(im.tobytes())
    p.stdin.close(); p.wait()
    assert p.returncode == 0


def main():
    os.makedirs(OUT, exist_ok=True)
    clips = tts_lines([(tts, 0) for _, tts, _ in LINES], VOICE)
    mix_, starts, ends = build_audio(clips, pause=0.32, seed=7)
    total = len(mix_) / SR
    wav = os.path.join(OUT, "taipei-101-damper.wav")
    write_wav(wav, mix_)
    out = os.path.join(OUT, "taipei-101-damper.mp4")
    render(starts, ends, total, out, wav)
    with open(os.path.join(OUT, "taipei-101-damper.txt"), "w") as f:
        f.write("\n".join(t for t, _, _ in LINES))
    print(f"taipei-101-damper: {total:.1f} s -> {out}", flush=True)


if __name__ == "__main__":
    main()
