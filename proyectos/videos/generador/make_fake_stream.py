#!/usr/bin/env python3
"""Genera un 'stream' falso de 60 s en 1920x1080 con material propio: un juego arcade dibujado, una camara con
avatar que mueve la boca con la voz, chat que corre, y una voz de streamer (Kokoro) con un momento de pico.
Sirve para probar el clipper sin usar video de nadie. Uso: python3 make_fake_stream.py salida.mp4"""
import math, os, random, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_shorts import SR, FONT_B, FONT_R, tts_lines, write_wav

OUT = sys.argv[1] if len(sys.argv) > 1 else "clipper_demo/stream_demo.mp4"
W, H, FPS = 1920, 1080, 30
CAM = (40, 740, 480, 300)  # x, y, w, h de la camara (abajo a la izquierda)

SCRIPT = [
    ("Okay chat, final lap, we are in second place. Let's see what this ship can do.", 1.0),
    ("I need to pass the orange one before the asteroid field. Hold on.", 1.0),
    ("Wait, wait, wait. Why is there a gap right there? Is that a shortcut?", 1.0),
    ("No way. No way! I'm going in. Everybody shut up, I'm going in!", 1.45),
    ("OH MY GOD! It worked! It actually worked! We're first! We're first, chat!", 1.6),
    ("That is the craziest shortcut I have ever seen in this game. I'm shaking.", 1.2),
    ("Clip that. Someone clip that. That's going on the channel for sure.", 1.0),
    ("Okay okay, calm down. Let's finish this clean and then we talk about it.", 1.0),
]
CHAT = ["gg", "LETS GOOO", "no way", "clip it", "W", "pog", "that gap was insane", "FIRST", "chat is wild rn",
        "how did he see that", "sheeeesh", "speedrun strats", "L for orange ship", "replay??", "this is content", "W streamer"]
NAMES = ["mateo_22", "lucia.gg", "tomi_", "pixelpanda", "nico_fps", "valen", "franc0", "sofi_plays", "dante", "juli_x"]


def main():
    os.makedirs(os.path.dirname(OUT) or ".", exist_ok=True)
    clips = tts_lines([(t, 0) for t, _ in SCRIPT], "am_adam")
    # armar la pista con pausas y el pico mas fuerte
    parts, pos, starts = [np.zeros(int(1.5 * SR), np.float32)], 1.5, []
    for c, gain in zip(clips, [g for _, g in SCRIPT]):
        c = c / max(1e-6, np.abs(c).max()) * 0.55 * gain
        starts.append(pos); parts.append(c.astype(np.float32)); pos += len(c) / SR
        parts.append(np.zeros(int(1.2 * SR), np.float32)); pos += 1.2
    voice = np.concatenate(parts)
    total = max(60.0, len(voice) / SR + 1.0)
    voice = np.pad(voice, (0, max(0, int(total * SR) - len(voice))))
    # "sonido del juego": zumbido suave + alerta en el pico (frase 5)
    t = np.arange(len(voice)) / SR
    game = (np.sin(2 * math.pi * 110 * t) * 0.03 + np.sin(2 * math.pi * 220.5 * t) * 0.015).astype(np.float32)
    peak_t = starts[4]
    alert = np.zeros_like(voice)
    for k in range(3):
        a0 = int((peak_t - 0.6 + k * 0.25) * SR); seg = np.arange(int(0.2 * SR)) / SR
        alert[a0:a0 + len(seg)] += (np.sin(2 * math.pi * (880 + 220 * k) * seg) * np.exp(-seg * 18) * 0.5).astype(np.float32)
    mix = np.clip(voice + game + alert, -1, 1)
    wav = os.path.splitext(OUT)[0] + ".wav"
    write_wav(wav, mix)
    env = np.abs(voice)
    # video
    rng = random.Random(3)
    font = ImageFont.truetype(FONT_B, 26); font_s = ImageFont.truetype(FONT_R, 22); font_big = ImageFont.truetype(FONT_B, 64)
    stars = [(rng.randint(0, 1400), rng.randint(0, 720), rng.randint(1, 3)) for _ in range(140)]
    rocks = [(rng.uniform(0, 1400), rng.uniform(60, 660), rng.uniform(18, 46), rng.uniform(40, 110)) for _ in range(14)]
    chat_log = []
    n_frames = int(total * FPS)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "pipe:0",
           "-i", wav, "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-shortest", OUT]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for fi in range(n_frames):
        tt = fi / FPS
        im = Image.new("RGB", (W, H), (14, 14, 22))
        d = ImageDraw.Draw(im)
        # area del juego 1400x720 arriba a la izquierda, con marco
        gx, gy, gw, gh = 40, 20, 1400, 700
        d.rectangle((gx, gy, gx + gw, gy + gh), fill=(8, 10, 30), outline=(60, 60, 90), width=3)
        for sx, sy, sr_ in stars:
            x = gx + (sx - tt * 160 * sr_) % gw; d.ellipse((x, gy + sy, x + sr_, gy + sy + sr_), fill=(200, 200, 230))
        for rx, ry, rr, sp in rocks:
            x = gx + (rx - tt * sp) % gw; d.ellipse((x - rr, gy + ry - rr, x + rr, gy + ry + rr), fill=(90, 80, 70), outline=(140, 130, 120), width=3)
        # naves: naranja adelante hasta el pico, despues nosotros
        lead = tt < peak_t
        ship_y = gy + 360 + 60 * math.sin(tt * 1.3)
        o_y = gy + 300 + 40 * math.cos(tt * 0.9)
        our_x = gx + 420 + (0 if lead else min(420, (tt - peak_t) * 260))
        or_x = gx + 780 - (0 if lead else min(300, (tt - peak_t) * 180))
        d.polygon([(or_x, o_y), (or_x - 70, o_y - 26), (or_x - 70, o_y + 26)], fill=(255, 140, 40))
        d.polygon([(our_x, ship_y), (our_x - 80, ship_y - 30), (our_x - 80, ship_y + 30)], fill=(80, 200, 255))
        d.polygon([(our_x - 80, ship_y - 14), (our_x - 130 - 30 * math.sin(tt * 40), ship_y), (our_x - 80, ship_y + 14)], fill=(255, 220, 120))
        if abs(tt - peak_t) < 2.5:  # el atajo: hueco brillante y destello
            d.rectangle((gx + 900, gy + 250, gx + 1000, gy + 470), fill=(255, 255, 180))
            d.text((gx + 560, gy + 80), "SHORTCUT!", font=font_big, fill=(255, 240, 120))
        d.text((gx + 20, gy + 16), f"LAP 3/3   POS {'2' if lead else '1'}   SPEED {int(300 + 40 * math.sin(tt))} km/h", font=font, fill=(240, 240, 255))
        # chat a la derecha
        cx = 1480
        d.rectangle((cx, 20, W - 40, H - 40), fill=(22, 22, 30), outline=(60, 60, 90), width=2)
        d.text((cx + 16, 30), "STREAM CHAT", font=font, fill=(200, 200, 220))
        if fi % 22 == 0:
            burst = 3 if abs(tt - peak_t) < 6 else 1
            for _ in range(burst):
                chat_log.append((rng.choice(NAMES), rng.choice(CHAT), rng.choice([(255, 120, 120), (120, 200, 255), (160, 255, 160), (255, 220, 120)])))
            chat_log = chat_log[-26:]
        yy = H - 80
        for name, msg, col in reversed(chat_log):
            d.text((cx + 16, yy), name + ":", font=font_s, fill=col); d.text((cx + 40 + d.textlength(name + ":", font=font_s), yy), msg, font=font_s, fill=(230, 230, 230))
            yy -= 34
            if yy < 70: break
        # camara: avatar con boca que se mueve
        x0, y0, cw, ch = CAM
        d.rectangle((x0, y0, x0 + cw, y0 + ch), fill=(40, 36, 60), outline=(120, 110, 160), width=3)
        d.rectangle((x0, y0 + 60, x0 + cw, y0 + ch), fill=(60, 50, 90))
        hx, hy = x0 + cw // 2, y0 + 150
        d.rectangle((hx - 70, hy + 60, hx + 70, y0 + ch), fill=(30, 90, 200))
        d.ellipse((hx - 70, hy - 80, hx + 70, hy + 70), fill=(255, 214, 170), outline=(90, 60, 40), width=3)
        d.ellipse((hx - 78, hy - 95, hx + 78, hy - 20), fill=(90, 60, 40))
        blink = (fi % 95) < 4
        for ex in (-28, 28):
            d.ellipse((hx + ex - 10, hy - 20 - (1 if blink else 9), hx + ex + 10, hy - 20 + (1 if blink else 9)), fill=(30, 30, 40))
        i0 = int(tt * SR); e = float(env[i0:i0 + 800].mean()) if i0 + 800 < len(env) else 0.0
        mouth = 4 + min(34, e * 140)
        d.ellipse((hx - 24, hy + 28 - mouth / 2, hx + 24, hy + 28 + mouth / 2), fill=(120, 30, 40))
        d.text((x0 + 12, y0 + 10), "LIVE", font=font, fill=(255, 80, 80)); d.text((x0 + 90, y0 + 12), "DemoStreamer", font=font_s, fill=(230, 230, 230))
        p.stdin.write(im.tobytes())
    p.stdin.close(); p.wait()
    print(f"stream falso: {total:.1f} s -> {OUT}; pico en {peak_t:.1f} s; camara {CAM}")


if __name__ == "__main__":
    main()
