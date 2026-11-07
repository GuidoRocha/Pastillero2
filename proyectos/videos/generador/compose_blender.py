#!/usr/bin/env python3
"""Toma los cuadros renderizados por Blender (blender_tmd.py), los escala a 1080x1920, les pinta la etiqueta,
los subtitulos palabra por palabra y la barra, y los ensambla con la voz y la musica de make_tmd_v2.
Uso: python3 compose_blender.py carpeta_cuadros prefijo fps salida.mp4"""
import math, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_shorts import W, H, SR, FONT_B, tts_lines, write_wav
from make_tmd import LINES, ACCENT, LABEL, VOICE
from captions import word_timings, draw_pop_captions, draw_bar
import make_shorts_v2 as v2

frames_dir, prefix, fps, out_mp4 = sys.argv[1], sys.argv[2], int(sys.argv[3]), sys.argv[4]
HERE = os.path.dirname(os.path.abspath(__file__))

clips = tts_lines([(tts, 0) for _, tts, _ in LINES], VOICE)
mix_, starts, ends = v2.build_audio_v2(clips, seed=21, pause=0.32)
total = len(mix_) / SR
wav = os.path.splitext(out_mp4)[0] + ".wav"
write_wav(wav, mix_)
timings = [word_timings(text, s, e) for (text, _, _), s, e in zip(LINES, starts, ends)]

files = sorted(f for f in os.listdir(frames_dir) if f.startswith(prefix) and f.endswith(".png"))
n_frames = len(files)
print(f"cuadros: {n_frames}, audio: {total:.1f} s, video: {n_frames / fps:.1f} s", flush=True)
label_font = ImageFont.truetype(FONT_B, 44)
cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(fps),
       "-i", "pipe:0", "-i", wav, "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
       "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", out_mp4]
p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
for fi, name in enumerate(files):
    t = fi / fps
    si = 0
    for i, s_ in enumerate(starts):
        if t >= s_ - 0.05:
            si = i
    step = LINES[si][2]
    im = Image.open(os.path.join(frames_dir, name)).convert("RGB")
    if im.size != (W, H):
        im = im.resize((W, H), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((60, 120, 60 + d.textlength(LABEL, font=label_font) + 50, 190), 20, fill=ACCENT)
    d.text((85, 128), LABEL, font=label_font, fill=(10, 10, 20))
    if step == 2:
        d.text((80, 230), "508 m", font=ImageFont.truetype(FONT_B, 70), fill=(255, 255, 255), stroke_width=4, stroke_fill=(20, 20, 30))
    if step == 6:
        d.text((80, 230), "660 t  5.5 m", font=ImageFont.truetype(FONT_B, 60), fill=ACCENT, stroke_width=4, stroke_fill=(20, 20, 30))
    if step == 10:
        d.text((560, 220), "-40%", font=ImageFont.truetype(FONT_B, 150), fill=ACCENT, stroke_width=6, stroke_fill=(20, 20, 30))
    draw_pop_captions(im, timings[si], t, FONT_B, ACCENT, H * 0.74, hook=(si == 0))
    draw_bar(im, t, total, ACCENT)
    p.stdin.write(im.tobytes())
p.stdin.close(); p.wait()
assert p.returncode == 0
print("listo:", out_mp4, flush=True)
