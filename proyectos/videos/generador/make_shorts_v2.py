#!/usr/bin/env python3
"""Version 2 de make_shorts.py: musica animada y distinta por video (music_engine), subtitulos que aparecen
palabra por palabra (captions) y camara en movimiento continuo. Uso: python3 make_shorts_v2.py [salida] [carpeta_musica]"""
import math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_shorts import (W, H, FPS, SR, FONT_B, FONT_R, VIDEOS, ANIMS, tts_lines, write_wav, gradient_bg, music as old_music)
from captions import word_timings, draw_pop_captions, draw_bar
try:
    from music_engine import make_music, duck
except Exception as e:  # fallback a la musica vieja si el motor no esta
    print("music_engine no disponible:", e)
    make_music, duck = None, None

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[1] if len(sys.argv) > 1 else HERE
MUSIC_DIR = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "music")
MUSIC_LEVEL = 0.22


def build_audio_v2(clips, seed, pause=0.30, lead=0.25, tail=0.8):
    parts, starts, pos = [np.zeros(int(lead * SR), dtype=np.float32)], [], lead
    for c in clips:
        starts.append(pos)
        parts.append(c)
        parts.append(np.zeros(int(pause * SR), dtype=np.float32))
        pos += len(c) / SR + pause
    parts.append(np.zeros(int(tail * SR), dtype=np.float32))
    voice = np.concatenate(parts)
    voice = voice / max(1e-6, np.abs(voice).max()) * 0.9
    if make_music:
        mus = make_music(len(voice), SR, seed, MUSIC_DIR if os.path.isdir(MUSIC_DIR) else None).astype(np.float32)
        mus = mus[:len(voice)] if len(mus) >= len(voice) else np.pad(mus, (0, len(voice) - len(mus)))
        mus = duck(mus * MUSIC_LEVEL, voice, SR)
    else:
        mus = old_music(len(voice), seed)
    mix = np.clip(voice + mus, -1, 1)
    ends = [s + len(c) / SR for s, c in zip(starts, clips)]
    return mix, starts, ends


def camera(im, si, t_scene, dur):
    """Zoom y paneo lentos y continuos; las escenas pares acercan, las impares alejan."""
    k = min(1.0, t_scene / max(0.5, dur))
    z = (1.02 + 0.07 * k) if si % 2 == 0 else (1.09 - 0.07 * k)
    cut = max(0.0, 1.0 - t_scene / 0.18)  # pequeno "corte" al empezar la escena
    z += 0.04 * cut
    dx = (18 if si % 3 else -18) * k
    nw, nh = int(W * z), int(H * z)
    im = im.resize((nw, nh), Image.BILINEAR)
    x0 = (nw - W) // 2 + int(dx); y0 = (nh - H) // 2
    x0 = max(0, min(nw - W, x0))
    return im.crop((x0, y0, x0 + W, y0 + H))


def render(video, starts, ends, total, out_mp4, wav):
    bg = gradient_bg(*video["bg"])
    accent = video["accent"]
    n_frames = int(math.ceil(total * FPS))
    label_font = ImageFont.truetype(FONT_B, 44)
    lines = video["lines"]
    timings = [word_timings(text, s, e) for (text, _), s, e in zip(lines, starts, ends)]
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "pipe:0", "-i", wav, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", out_mp4]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for fi in range(n_frames):
        t = fi / FPS
        si = 0
        for i, s in enumerate(starts):
            if t >= s - 0.05:
                si = i
        text, step = lines[si]
        s, e = starts[si], ends[si]
        t_scene = max(0.0, t - s)
        im = bg.copy()
        if si > 0 or video["anim"] == "box":
            ANIMS[video["anim"]](im, t_scene, total, step, accent)
        im = camera(im, si, t_scene, e - s)
        d = ImageDraw.Draw(im)
        d.rounded_rectangle((60, 120, 60 + d.textlength(video["label"], font=label_font) + 50, 190), 20, fill=accent)
        d.text((85, 128), video["label"], font=label_font, fill=(10, 10, 20))
        y_c = H * 0.52 if (si == 0 and video["anim"] != "box") else H * 0.66
        draw_pop_captions(im, timings[si], t, FONT_B, accent, y_c, hook=(si == 0))
        draw_bar(im, t, total, accent)
        p.stdin.write(im.tobytes())
    p.stdin.close(); p.wait()
    assert p.returncode == 0, "ffmpeg fallo"


def main():
    os.makedirs(OUT, exist_ok=True)
    for seed, v in enumerate(VIDEOS):
        clips = tts_lines(v["lines"], v["voice"])
        mix, starts, ends = build_audio_v2(clips, seed=seed + 11)
        total = len(mix) / SR
        wav = os.path.join(OUT, v["slug"] + ".wav")
        write_wav(wav, mix)
        out = os.path.join(OUT, v["slug"] + ".mp4")
        render(v, starts, ends, total, out, wav)
        print(f"{v['slug']}: {total:.1f} s -> {out}", flush=True)


if __name__ == "__main__":
    main()
