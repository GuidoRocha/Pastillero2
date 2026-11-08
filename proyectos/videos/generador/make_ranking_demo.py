#!/usr/bin/env python3
"""Ranking animado de 'momentos de streamers' con material propio: cinco momentos dibujados (juego arcade +
avatar que reacciona + chat), cuenta regresiva del 5 al 1 con el mejor al final, voz Kokoro, musica del motor,
subtitulos palabra por palabra, gancho y barra. Es un remake legal: ningun clip ni cara real.
Uso: python3 make_ranking_demo.py salida.mp4"""
import math, os, random, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_shorts import SR, FONT_B, FONT_R, tts_lines, write_wav
from captions import word_timings, draw_pop_captions, draw_bar
import make_shorts_v2 as v2

OUT = sys.argv[1] if len(sys.argv) > 1 else "clipper_demo/ranking_demo.mp4"
W, H, FPS = 1080, 1920, 30
ACCENT = (255, 220, 60)

# (numero, nombre ficticio, color de remera, pelo, texto en pantalla, texto para la voz, tipo de escena)
ITEMS = [
    (0, None, None, None, "5 streamer moments that broke chat this week. Number one is unreal.",
     "Five streamer moments that broke chat this week. Number one is unreal.", "intro"),
    (5, "Nova", (200, 60, 200), (60, 30, 20), "Number five. Nova found the shortcut. The shortcut found the wall. Three laps of lead gone in one second, and chat has never typed faster.",
     "Number five. Nova found the shortcut. The shortcut found the wall. Three laps of lead gone in one second, and chat has never typed faster.", "wall"),
    (4, "Pixel", (40, 160, 90), (240, 200, 80), "Number four. Pixel muted his mic for three minutes. Chat heard everything. Including the part where he explained his whole strategy to his mom.",
     "Number four. Pixel muted his mic for three minutes. Chat heard everything. Including the part where he explained his whole strategy to his mom.", "mute"),
    (3, "Dash", (60, 120, 255), (30, 30, 30), "Number three. Dash celebrated the win one second too early. The orange ship crossed the line while he was still doing the dance.",
     "Number three. Dash celebrated the win one second too early. The orange ship crossed the line while he was still doing the dance.", "early"),
    (2, "Luna", (255, 140, 40), (120, 60, 20), "Number two. Luna's cat walked across the keyboard during the final boss. And somehow the cat found the one combo that kills it. The boss, not the cat.",
     "Number two. Luna's cat walked across the keyboard during the final boss. And somehow the cat found the one combo that kills it. The boss, not the cat.", "cat"),
    (1, "Rex", (255, 70, 70), (90, 60, 40), "Number one. Rex rage quit, came back, and won the whole tournament from last place. Eight players, forty minutes, one comeback nobody saw coming. Chat is still recovering.",
     "Number one. Rex rage quit, came back, and won the whole tournament from last place. Eight players, forty minutes, one comeback nobody saw coming. Chat is still recovering.", "comeback"),
    (0, None, None, None, "Follow for the weekly ranking. Which one was yours?",
     "Follow for the weekly ranking. Which one was yours?", "outro"),
]
CHAT = ["LMAO", "no way", "clip it", "W", "pog", "bro", "cooked", "???", "the cat tho", "GG", "unreal", "first", "wall diff", "chat is wild", "LETS GO"]
NAMES = ["mateo_22", "lucia.gg", "tomi_", "pixelpanda", "nico_fps", "valen", "franc0", "sofi_plays", "dante", "juli_x"]


def avatar(d, x, y, size, shirt, hair, mouth, eyes="open", tilt=0):
    hx, hy = x, y
    r = size
    d.rectangle((hx - r * 0.9, hy + r * 0.8, hx + r * 0.9, hy + r * 2.2), fill=shirt)
    d.ellipse((hx - r, hy - r * 1.1, hx + r, hy + r), fill=(255, 214, 170), outline=(90, 60, 40), width=4)
    d.ellipse((hx - r * 1.08, hy - r * 1.3, hx + r * 1.08, hy - r * 0.3), fill=hair)
    for ex in (-0.4, 0.4):
        if eyes == "wide":
            d.ellipse((hx + ex * r - r * 0.17, hy - r * 0.3 - r * 0.2, hx + ex * r + r * 0.17, hy - r * 0.3 + r * 0.2), fill=(255, 255, 255), outline=(30, 30, 40), width=3)
            d.ellipse((hx + ex * r - r * 0.07, hy - r * 0.3 - r * 0.08, hx + ex * r + r * 0.07, hy - r * 0.3 + r * 0.08), fill=(30, 30, 40))
        elif eyes == "closed":
            d.line((hx + ex * r - r * 0.15, hy - r * 0.3, hx + ex * r + r * 0.15, hy - r * 0.3), fill=(30, 30, 40), width=4)
        else:
            d.ellipse((hx + ex * r - r * 0.12, hy - r * 0.3 - r * 0.12, hx + ex * r + r * 0.12, hy - r * 0.3 + r * 0.12), fill=(30, 30, 40))
    d.ellipse((hx - r * 0.32, hy + r * 0.35 - mouth / 2, hx + r * 0.32, hy + r * 0.35 + mouth / 2), fill=(120, 30, 40))


def scene(d, kind, k, rng, gx, gy, gw, gh):
    """Dibuja el 'juego' del momento k en [0,1] dentro del area del juego."""
    d.rectangle((gx, gy, gx + gw, gy + gh), fill=(8, 10, 30), outline=(60, 60, 90), width=4)
    for i in range(70):
        sx = (i * 137 + k * 900) % gw; sy = (i * 71) % gh
        d.ellipse((gx + sx, gy + sy, gx + sx + 2, gy + sy + 2), fill=(200, 200, 230))
    f = ImageFont.truetype(FONT_B, 54)
    if kind in ("intro", "outro"):
        for i in range(5):
            x = gx + 120 + i * 180; y = gy + gh / 2 + 60 * math.sin(k * 6 + i)
            d.polygon([(x, y), (x - 60, y - 22), (x - 60, y + 22)], fill=[(200, 60, 200), (40, 160, 90), (60, 120, 255), (255, 140, 40), (255, 70, 70)][i])
        return
    if kind == "wall":
        x = gx + 120 + k * (gw - 420); y = gy + gh / 2
        d.rectangle((gx + gw - 260, gy + 40, gx + gw - 200, gy + gh - 40), fill=(170, 170, 190))
        d.rectangle((gx + gw - 200, gy + gh / 2 - 90, gx + gw - 60, gy + gh / 2 + 90), fill=(255, 255, 180))  # el "atajo"
        d.polygon([(x, y), (x - 80, y - 30), (x - 80, y + 30)], fill=(200, 60, 200))
        if k > 0.78:
            for i in range(14):
                a = i / 14 * 6.28; rr = 40 + (k - 0.78) * 500
                d.ellipse((x + math.cos(a) * rr - 8, y + math.sin(a) * rr - 8, x + math.cos(a) * rr + 8, y + math.sin(a) * rr + 8), fill=(255, 160, 60))
            d.text((gx + gw / 2 - 120, gy + 60), "WALL.", font=f, fill=(255, 120, 120))
    elif kind == "mute":
        d.rectangle((gx + 60, gy + 60, gx + gw - 60, gy + gh - 60), fill=(20, 20, 40))
        d.text((gx + gw / 2 - 150, gy + gh / 2 - 90), "MIC: OFF", font=ImageFont.truetype(FONT_B, 72), fill=(255, 90, 90))
        bars = int(k * 40)
        for i in range(bars):
            hgt = 20 + 60 * abs(math.sin(i * 0.7))
            d.rectangle((gx + 100 + i * 22, gy + gh - 120 - hgt, gx + 112 + i * 22, gy + gh - 120), fill=(120, 255, 120))
        d.text((gx + 100, gy + 90), "audio still live", font=ImageFont.truetype(FONT_R, 40), fill=(180, 255, 180))
    elif kind == "early":
        x = gx + 80 + k * (gw - 300); y = gy + gh / 2 + 30
        d.rectangle((gx + gw - 120, gy + 40, gx + gw - 100, gy + gh - 40), fill=(255, 255, 255))
        d.text((gx + gw - 230, gy + 50), "FINISH", font=ImageFont.truetype(FONT_B, 36), fill=(255, 255, 255))
        d.polygon([(x, y), (x - 80, y - 30), (x - 80, y + 30)], fill=(60, 120, 255))
        if k > 0.55:
            ox = gx + 80 + (k - 0.55) * 3.2 * (gw - 200); oy = y - 120
            d.polygon([(ox, oy), (ox - 80, oy - 30), (ox - 80, oy + 30)], fill=(255, 140, 40))
        if 0.45 < k < 0.75:
            d.text((gx + gw / 2 - 160, gy + 60), "GG EZ", font=ImageFont.truetype(FONT_B, 80), fill=ACCENT)
        if k > 0.8:
            d.text((gx + gw / 2 - 150, gy + 60), "2nd place", font=f, fill=(255, 120, 120))
    elif kind == "cat":
        d.rectangle((gx + 60, gy + gh - 200, gx + gw - 60, gy + gh - 60), fill=(50, 50, 70))
        for i in range(12):
            d.rectangle((gx + 90 + i * 72, gy + gh - 180, gx + 150 + i * 72, gy + gh - 90), fill=(90, 90, 120))
        cx = gx + 80 + k * (gw - 200)
        d.ellipse((cx - 90, gy + gh - 290, cx + 90, gy + gh - 170), fill=(230, 160, 80))
        d.ellipse((cx + 60, gy + gh - 330, cx + 140, gy + gh - 250), fill=(230, 160, 80))
        d.polygon([(cx + 70, gy + gh - 320), (cx + 85, gy + gh - 370), (cx + 100, gy + gh - 320)], fill=(230, 160, 80))
        d.polygon([(cx + 105, gy + gh - 320), (cx + 120, gy + gh - 370), (cx + 135, gy + gh - 320)], fill=(230, 160, 80))
        d.text((gx + 80, gy + 70), "FINAL BOSS", font=f, fill=(255, 120, 120))
        hp = max(0.0, 0.3 - k * 0.3) if k < 0.5 else min(1.0, (k - 0.5) * 2)
        d.rectangle((gx + 80, gy + 150, gx + 80 + int((gw - 160) * hp), gy + 190), fill=(255, 80, 80))
        d.rectangle((gx + 80, gy + 150, gx + gw - 80, gy + 190), outline=(255, 255, 255), width=3)
    elif kind == "comeback":
        n = 8
        for i in range(n):
            y = gy + 70 + i * 70
            d.rectangle((gx + 60, y, gx + gw - 60, y + 54), fill=(30, 30, 50))
            d.text((gx + 80, y + 8), f"{i + 1}.", font=ImageFont.truetype(FONT_B, 34), fill=(200, 200, 220))
        pos = 7 - int(min(7, k * 9))
        y = gy + 70 + pos * 70
        d.rectangle((gx + 60, y, gx + gw - 60, y + 54), fill=(255, 70, 70))
        d.text((gx + 150, y + 8), "REX", font=ImageFont.truetype(FONT_B, 34), fill=(255, 255, 255))
        if k < 0.25:
            d.text((gx + gw / 2 - 170, gy + gh - 110), "stream ended", font=f, fill=(255, 120, 120))
        if k > 0.9:
            d.text((gx + gw / 2 - 180, gy + gh - 110), "CHAMPION", font=ImageFont.truetype(FONT_B, 70), fill=ACCENT)


def main():
    os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
    clips = tts_lines([(tts, 0) for _, _, _, _, _, tts, _ in ITEMS], "af_bella")
    mix, starts, ends = v2.build_audio_v2(clips, seed=33, pause=0.9, lead=0.3, tail=0.8)
    total = len(mix) / SR
    wav = os.path.splitext(OUT)[0] + ".wav"
    write_wav(wav, mix)
    timings = [word_timings(txt, s, e) for (_, _, _, _, txt, _, _), s, e in zip(ITEMS, starts, ends)]
    env = np.abs(mix)
    rng = random.Random(5)
    chat_log = []
    n_frames = int(math.ceil(total * FPS))
    big = ImageFont.truetype(FONT_B, 260); mid = ImageFont.truetype(FONT_B, 48); small = ImageFont.truetype(FONT_R, 30)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "pipe:0",
           "-i", wav, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", OUT]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for fi in range(n_frames):
        t = fi / FPS
        si = 0
        for i, s_ in enumerate(starts):
            if t >= s_ - 0.05:
                si = i
        num, name, shirt, hair, txt, _, kind = ITEMS[si]
        s_, e_ = starts[si], ends[si]
        # la escena dura hasta que empieza la siguiente
        nxt = starts[si + 1] if si + 1 < len(starts) else total
        k = min(1.0, max(0.0, (t - s_) / max(0.5, nxt - s_)))
        im = Image.new("RGB", (W, H), (14, 14, 22))
        d = ImageDraw.Draw(im)
        # camara arriba (avatar reaccionando) 1080x620
        d.rectangle((0, 0, W, 620), fill=(40, 36, 60))
        d.rectangle((0, 420, W, 620), fill=(60, 50, 90))
        i0 = int(t * SR); e = float(env[i0:i0 + 800].mean()) if i0 + 800 < len(env) else 0.0
        mouth = 6 + min(46, e * 160)
        if kind in ("intro", "outro"):
            for j, (sh, hr) in enumerate([((200, 60, 200), (60, 30, 20)), ((40, 160, 90), (240, 200, 80)), ((60, 120, 255), (30, 30, 30)), ((255, 140, 40), (120, 60, 20)), ((255, 70, 70), (90, 60, 40))]):
                avatar(d, 140 + j * 200, 300 + 20 * math.sin(t * 3 + j), 70, sh, hr, 8 + 10 * abs(math.sin(t * 5 + j)))
        else:
            eyes = "wide" if k > 0.6 and kind != "mute" else ("closed" if kind == "mute" and int(t * 2) % 2 else "open")
            avatar(d, W // 2, 330, 150, shirt, hair, mouth if k < 0.6 else 40, eyes)
            d.text((40, 30), "LIVE", font=mid, fill=(255, 80, 80)); d.text((150, 34), name, font=mid, fill=(240, 240, 240))
            # numero grande del ranking
            d.text((W - 260, 20), str(num), font=big, fill=ACCENT, stroke_width=10, stroke_fill=(20, 20, 30))
        # juego 1080x760 debajo
        scene(d, kind, k, rng, 0, 620, W, 760)
        # chat abajo
        d.rectangle((0, 1380, W, H), fill=(22, 22, 30))
        if fi % 14 == 0 and kind not in ("intro", "outro"):
            for _ in range(2 if k > 0.6 else 1):
                chat_log.append((rng.choice(NAMES), rng.choice(CHAT), rng.choice([(255, 120, 120), (120, 200, 255), (160, 255, 160), (255, 220, 120)])))
            chat_log = chat_log[-12:]
        yy = H - 60
        for nm, msg, col in reversed(chat_log):
            d.text((40, yy), nm + ":", font=small, fill=col); d.text((60 + d.textlength(nm + ":", font=small), yy), msg, font=small, fill=(230, 230, 230))
            yy -= 38
            if yy < 1400: break
        # subtitulos sobre el juego
        draw_pop_captions(im, timings[si], t, FONT_B, ACCENT, 1250, size=84, hook=(si == 0))
        draw_bar(im, t, total, ACCENT)
        p.stdin.write(im.tobytes())
    p.stdin.close(); p.wait()
    print(f"ranking: {total:.1f} s -> {OUT}")


if __name__ == "__main__":
    main()
