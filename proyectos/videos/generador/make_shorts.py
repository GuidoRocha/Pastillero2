#!/usr/bin/env python3
"""Genera tres Shorts verticales (1080x1920, 30 fps) con voz Kokoro (local), graficos propios en PIL y musica sintetizada.
Uso: python3 make_shorts.py [salida_dir]"""
import math, os, subprocess, sys, textwrap, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H, FPS = 1080, 1920, 30
SR = 24000
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else HERE
FONT_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_R = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"

VIDEOS = [
    dict(
        slug="ai-context-window",
        label="AI TRICK",
        voice="am_michael",
        accent=(80, 200, 255),
        bg=((12, 16, 40), (30, 10, 60)),
        anim="board",
        lines=[
            ("Your AI chatbot is forgetting you on purpose. Here's why.", 1),
            ("Every AI model has a context window: a fixed amount of text it can hold at once.", 2),
            ("Think of it as a whiteboard. Every message you send gets written on it.", 3),
            ("When the board is full, the oldest lines get erased so new ones fit.", 4),
            ("That's why it remembers your name at message three and loses it at message three hundred.", 5),
            ("The fix is simple: keep a short summary of what matters, and paste it when you start a new chat.", 6),
            ("Keep the whiteboard small, and the model stays sharp.", 7),
            ("Follow for one AI trick a day.", 8),
        ],
    ),
    dict(
        slug="fees-compounding",
        label="MONEY MATH",
        voice="af_heart",
        accent=(120, 230, 150),
        bg=((8, 30, 24), (10, 50, 40)),
        anim="bars",
        lines=[
            ("A tiny two percent fee can eat a third of your savings. Here's the math.", 1),
            ("Say you invest one thousand dollars and it grows seven percent a year for thirty years.", 2),
            ("With no fees, you end up with about seven thousand six hundred.", 3),
            ("Now add a two percent yearly fee. Your money grows at five percent instead.", 4),
            ("After thirty years you have about four thousand three hundred.", 5),
            ("The fee didn't take two percent. It took forty three percent of your final result.", 6),
            ("That's compounding, working against you.", 7),
            ("Before you sign anything, ask one question: what is the total yearly cost?", 8),
            ("This is education, not financial advice. Follow for more money math.", 9),
        ],
    ),
    dict(
        slug="ikea-flat-pack",
        label="BUSINESS STORY",
        voice="am_adam",
        accent=(255, 205, 60),
        bg=((30, 20, 8), (60, 35, 10)),
        anim="box",
        lines=[
            ("IKEA's billion dollar idea started with a table that didn't fit in a car.", 1),
            ("In 1956, an IKEA employee tried to load a table into his car. It didn't fit.", 2),
            ("So he unscrewed the legs.", 3),
            ("That small move became the flat pack: furniture shipped as a box of parts.", 4),
            ("A flat box costs a fraction to ship and store, compared to a built sofa.", 5),
            ("And the customer does the last step: assembly. Free labor, lower price.", 6),
            ("Lower prices meant more buyers, bigger factories, and even lower prices.", 7),
            ("One unscrewed leg turned a Swedish shop into the world's biggest furniture seller.", 8),
            ("Follow for one business story a day.", 9),
        ],
    ),
]


# ---------- voz ----------
def tts_lines(lines, voice):
    from kokoro_onnx import Kokoro
    k = Kokoro(os.path.join(HERE, "kokoro-v1.0.int8.onnx"), os.path.join(HERE, "voices-v1.0.bin"))
    clips = []
    for text, _ in lines:
        samples, sr = k.create(text, voice=voice, speed=1.05, lang="en-us")
        assert sr == SR, sr
        clips.append(np.asarray(samples, dtype=np.float32))
    return clips


def music(n_samples, seed):
    rng = np.random.default_rng(seed)
    t = np.arange(n_samples) / SR
    chords = [(220.0, 277.18, 329.63), (174.61, 220.0, 261.63), (196.0, 246.94, 293.66), (164.81, 207.65, 246.94)]
    out = np.zeros(n_samples, dtype=np.float32)
    seg = SR * 4
    for i in range(0, n_samples, seg):
        c = chords[(i // seg) % len(chords)]
        tt = t[i:i + seg]
        env = np.minimum(1.0, np.minimum((tt - tt[0]) * 2.0, (tt[-1] - tt) * 2.0 + 0.05))
        s = sum(np.sin(2 * math.pi * f * tt) * 0.5 + np.sin(2 * math.pi * f * 2 * tt) * 0.12 for f in c)
        out[i:i + seg] = (s * env).astype(np.float32)
    # pulso suave
    beat = (np.sin(2 * math.pi * 55 * t) * np.exp(-((t * 2) % 1.0) * 9)).astype(np.float32)
    out = out * 0.06 + beat * 0.05
    out += (rng.standard_normal(n_samples) * 0.002).astype(np.float32)
    return out


def build_audio(clips, pause=0.28, lead=0.15, tail=0.6, seed=0):
    parts, starts, pos = [], [], lead
    parts.append(np.zeros(int(lead * SR), dtype=np.float32))
    for c in clips:
        starts.append(pos)
        parts.append(c)
        parts.append(np.zeros(int(pause * SR), dtype=np.float32))
        pos += len(c) / SR + pause
    parts.append(np.zeros(int(tail * SR), dtype=np.float32))
    voice = np.concatenate(parts)
    voice = voice / max(1e-6, np.abs(voice).max()) * 0.9
    mix = voice + music(len(voice), seed)
    mix = np.clip(mix, -1, 1)
    ends = [s + len(c) / SR for s, c in zip(starts, clips)]
    return mix, starts, ends


def write_wav(path, data):
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((data * 32767).astype(np.int16).tobytes())


# ---------- imagen ----------
def gradient_bg(c1, c2):
    a = np.linspace(0, 1, H)[:, None, None]
    img = (np.array(c1)[None, None, :] * (1 - a) + np.array(c2)[None, None, :] * a)
    img = np.repeat(img, W, axis=1).astype(np.uint8)
    im = Image.fromarray(img, "RGB")
    # viñeta
    v = Image.new("L", (W, H), 0)
    ImageDraw.Draw(v).ellipse((-300, -200, W + 300, H + 200), fill=255)
    v = v.filter(ImageFilter.GaussianBlur(260))
    dark = Image.new("RGB", (W, H), (0, 0, 0))
    return Image.composite(im, dark, v.point(lambda p: 60 + p * 195 // 255))


def wrap(draw, text, font, maxw):
    words, lines, cur = text.split(), [], ""
    for w_ in words:
        t = (cur + " " + w_).strip()
        if draw.textlength(t, font=font) <= maxw:
            cur = t
        else:
            lines.append(cur); cur = w_
    if cur:
        lines.append(cur)
    return lines


def draw_caption(im, text, progress, accent, big=False, y_center=None):
    d = ImageDraw.Draw(im)
    size = 92 if big else 72
    font = ImageFont.truetype(FONT_B, size)
    lines = wrap(d, text, font, W - 160)
    while len(lines) > 6 and size > 48:
        size -= 6; font = ImageFont.truetype(FONT_B, size); lines = wrap(d, text, font, W - 160)
    lh = int(size * 1.28)
    total_h = lh * len(lines)
    y = (y_center if y_center else (H * 0.62 if not big else H * 0.45)) - total_h / 2
    n_words = len(text.split())
    shown = int(math.ceil(progress * n_words))
    idx = 0
    for ln in lines:
        ws = ln.split()
        x = (W - d.textlength(ln, font=font)) / 2
        for w_ in ws:
            col = (255, 255, 255) if idx < shown else (120, 120, 130)
            if idx == shown - 1:
                col = accent
            d.text((x + 3, y + 4), w_, font=font, fill=(0, 0, 0))
            d.text((x, y), w_, font=font, fill=col)
            x += d.textlength(w_ + " ", font=font)
            idx += 1
        y += lh


def anim_board(im, t_scene, t_total, step, accent):
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = 140, 300, W - 140, 900
    d.rounded_rectangle((x0, y0, x1, y1), 30, fill=(240, 242, 246), outline=accent, width=6)
    d.text((x0 + 30, y0 + 20), "context window", font=ImageFont.truetype(FONT_B, 40), fill=(40, 40, 60))
    n_lines = 9
    lines_to_show = min(n_lines, 2 + int((step - 1) * 2 + t_scene * 1.5)) if step >= 2 else 1 + int(t_scene)
    for i in range(min(lines_to_show, n_lines)):
        yy = y0 + 100 + i * 58
        fade = 1.0
        if step >= 4 and i < 3:
            fade = max(0.0, 1 - (t_scene * 0.8 + (3 - i) * 0.1))
        ln = int(255 - 170 * fade)
        wlen = 480 + (i * 137) % 300
        d.rounded_rectangle((x0 + 40, yy, x0 + 40 + wlen, yy + 30), 12, fill=(ln, ln, min(255, ln + 40)))
    if step >= 6:
        d.rounded_rectangle((x0 + 40, y1 - 110, x1 - 40, y1 - 40), 14, fill=accent)
        d.text((x0 + 60, y1 - 100), "summary: name, goal, rules", font=ImageFont.truetype(FONT_B, 36), fill=(10, 10, 30))


def anim_bars(im, t_scene, t_total, step, accent):
    d = ImageDraw.Draw(im)
    base_y, x_a, x_b, bw = 920, 250, 620, 220
    maxh = 520
    fa = min(1.0, t_scene / 1.2) if step >= 2 else 0.0
    fb = min(1.0, t_scene / 1.2) if step >= 4 else 0.0
    if step >= 3: fa = 1.0
    if step >= 5: fb = 1.0
    ha, hb = int(maxh * fa), int(maxh * (4322 / 7612) * fb)
    f = ImageFont.truetype(FONT_B, 44)
    d.text((x_a, base_y + 20), "no fee", font=f, fill=(230, 230, 230))
    d.text((x_b, base_y + 20), "2% fee", font=f, fill=(230, 230, 230))
    if ha:
        d.rounded_rectangle((x_a, base_y - ha, x_a + bw, base_y), 18, fill=accent)
        d.text((x_a - 10, base_y - ha - 60), f"${int(7612 * fa):,}", font=f, fill=(255, 255, 255))
    if hb:
        d.rounded_rectangle((x_b, base_y - hb, x_b + bw, base_y), 18, fill=(255, 110, 110))
        d.text((x_b - 10, base_y - hb - 60), f"${int(4322 * fb):,}", font=f, fill=(255, 255, 255))
    if step >= 6:
        d.text((600, 70), "-43%", font=ImageFont.truetype(FONT_B, 130), fill=(255, 110, 110))
    d.line((200, base_y, 880, base_y), fill=(200, 200, 200), width=4)
    d.text((200, 250), "30 years, 7% growth", font=ImageFont.truetype(FONT_R, 40), fill=(200, 200, 210))


def anim_box(im, t_scene, t_total, step, accent):
    d = ImageDraw.Draw(im)
    cx, cy = W // 2, 620
    f = ImageFont.truetype(FONT_B, 40)
    if step <= 2:
        # mesa con patas que no entra en el auto
        d.rounded_rectangle((cx - 260, cy - 20, cx + 260, cy + 30), 10, fill=(200, 150, 90))
        for lx in (-220, -120, 120, 220):
            d.rectangle((cx + lx - 15, cy + 30, cx + lx + 15, cy + 260), fill=(170, 120, 70))
        d.rounded_rectangle((cx - 330, cy + 300, cx + 330, cy + 420), 40, outline=(220, 220, 230), width=6)
        d.text((cx - 80, cy + 335), "the car", font=f, fill=(220, 220, 230))
        d.text((cx - 110, cy - 140), "1956", font=ImageFont.truetype(FONT_B, 90), fill=accent)
    elif step == 3:
        k = min(1.0, t_scene / 1.5)
        d.rounded_rectangle((cx - 260, cy - 20, cx + 260, cy + 30), 10, fill=(200, 150, 90))
        for i, lx in enumerate((-220, -120, 120, 220)):
            off = int(240 * k)
            d.rectangle((cx + lx - 15 + off // 3 * (i - 1), cy + 30 + off, cx + lx + 15 + off // 3 * (i - 1), cy + 260 + off), fill=(170, 120, 70))
    else:
        # caja plana con piezas
        d.rounded_rectangle((cx - 300, cy - 80, cx + 300, cy + 80), 16, fill=(205, 170, 120), outline=(120, 80, 40), width=5)
        d.text((cx - 150, cy - 30), "FLAT PACK", font=ImageFont.truetype(FONT_B, 56), fill=(60, 35, 10))
        if step >= 5:
            d.text((cx - 300, cy + 130), "ship 1 sofa", font=f, fill=(230, 230, 230))
            d.rounded_rectangle((cx - 300, cy + 180, cx - 60, cy + 330), 16, outline=(230, 230, 230), width=4)
            d.text((cx + 20, cy + 130), "ship 6 boxes", font=f, fill=accent)
            for i in range(6):
                d.rounded_rectangle((cx + 20, cy + 180 + i * 26, cx + 300, cy + 200 + i * 26), 6, fill=accent)
        if step >= 7:
            d.text((cx - 290, cy + 400), "lower price -> more buyers -> lower price", font=ImageFont.truetype(FONT_B, 34), fill=(255, 255, 255))


ANIMS = {"board": anim_board, "bars": anim_bars, "box": anim_box}


def render(video, starts, ends, total, out_mp4, wav):
    bg = gradient_bg(*video["bg"])
    accent = video["accent"]
    n_frames = int(math.ceil(total * FPS))
    label_font = ImageFont.truetype(FONT_B, 44)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "pipe:0", "-i", wav, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", out_mp4]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    lines = video["lines"]
    for fi in range(n_frames):
        t = fi / FPS
        # escena actual
        si = 0
        for i, s in enumerate(starts):
            if t >= s - 0.05:
                si = i
        text, step = lines[si]
        s, e = starts[si], ends[si]
        prog = 0.0 if t < s else min(1.0, (t - s) / max(0.3, e - s))
        t_scene = max(0.0, t - s)
        im = bg.copy()
        # zoom sutil
        z = 1.0 + 0.02 * (t_scene / max(1.0, e - s))
        if si > 0 or video["anim"] == "box":
            ANIMS[video["anim"]](im, t_scene, total, step, accent)
        d = ImageDraw.Draw(im)
        d.rounded_rectangle((60, 120, 60 + d.textlength(video["label"], font=label_font) + 50, 190), 20, fill=accent)
        d.text((85, 128), video["label"], font=label_font, fill=(10, 10, 20))
        if si == 0:
            # el gancho: una sola vez, grande, centrado (mas abajo si hay dibujo arriba)
            draw_caption(im, text, prog, accent, big=True, y_center=H * 0.72 if video["anim"] == "box" else H * 0.5)
        else:
            draw_caption(im, text, prog, accent, big=False, y_center=H * 0.76)
        # barra de progreso
        d.rectangle((0, H - 18, int(W * t / total), H), fill=accent)
        if z != 1.0:
            nw, nh = int(W * z), int(H * z)
            im = im.resize((nw, nh), Image.BILINEAR).crop(((nw - W) // 2, (nh - H) // 2, (nw - W) // 2 + W, (nh - H) // 2 + H))
        p.stdin.write(im.tobytes())
    p.stdin.close(); p.wait()
    assert p.returncode == 0, "ffmpeg fallo"


def main():
    os.makedirs(OUT, exist_ok=True)
    for seed, v in enumerate(VIDEOS):
        clips = tts_lines(v["lines"], v["voice"])
        mix, starts, ends = build_audio(clips, seed=seed)
        total = len(mix) / SR
        wav = os.path.join(OUT, v["slug"] + ".wav")
        write_wav(wav, mix)
        out = os.path.join(OUT, v["slug"] + ".mp4")
        render(v, starts, ends, total, out, wav)
        with open(os.path.join(OUT, v["slug"] + ".txt"), "w") as f:
            f.write("\n".join(t for t, _ in v["lines"]))
        print(f"{v['slug']}: {total:.1f} s -> {out}", flush=True)


if __name__ == "__main__":
    main()
