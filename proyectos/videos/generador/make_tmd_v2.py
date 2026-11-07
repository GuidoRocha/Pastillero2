#!/usr/bin/env python3
"""Version 2 del Short isometrico de Taipei 101: musica animada, subtitulos palabra por palabra sin franja,
y la camara que ya se movia. Uso: python3 make_tmd_v2.py [salida] [carpeta_musica]"""
import math, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_shorts import W, H, FPS, SR, FONT_B, tts_lines, write_wav
from make_tmd import (LINES, ACCENT, LABEL, VOICE, FULL, CAM_BY_STEP, SWAY_AMP, STORM, Cam, sky, draw_building, draw_wind, lerp)
from captions import word_timings, draw_pop_captions, draw_bar
import make_shorts_v2 as v2

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
if len(sys.argv) > 2:
    v2.MUSIC_DIR = sys.argv[2]


def render(starts, ends, total, out_mp4, wav):
    n_frames = int(math.ceil(total * FPS))
    label_font = ImageFont.truetype(FONT_B, 44)
    timings = [word_timings(text, s, e) for (text, _, _), s, e in zip(LINES, starts, ends)]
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
        if step != cur_step:
            cam_from, cam_to, cam_t0, cur_step = prev_cam, CAM_BY_STEP[step], t, step
            if step == 11:
                flash_frames = {fi + 12, fi + 13, fi + 40, fi + 41}
        k = min(1.0, (t - cam_t0) / 0.9)
        k = k * k * (3 - 2 * k)
        cam_v = tuple(lerp(a, b, kk) for a, b, kk in zip(cam_from, cam_to, (k, k, k)))
        # deriva lenta continua ademas del cambio de plano
        drift = 0.015 * math.sin(2 * math.pi * t / 9.0)
        cam_v = (cam_v[0] + 12 * math.sin(2 * math.pi * t / 7.0), cam_v[1], cam_v[2] * (1 + drift))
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
        draw_pop_captions(im, timings[si], t, FONT_B, ACCENT, H * 0.74, hook=(si == 0))
        draw_bar(im, t, total, ACCENT)
        p.stdin.write(im.tobytes())
    p.stdin.close(); p.wait()
    assert p.returncode == 0


def main():
    os.makedirs(OUT, exist_ok=True)
    clips = tts_lines([(tts, 0) for _, tts, _ in LINES], VOICE)
    mix_, starts, ends = v2.build_audio_v2(clips, seed=21, pause=0.32)
    total = len(mix_) / SR
    wav = os.path.join(OUT, "taipei-101-damper.wav")
    write_wav(wav, mix_)
    out = os.path.join(OUT, "taipei-101-damper.mp4")
    render(starts, ends, total, out, wav)
    print(f"taipei-101-damper: {total:.1f} s -> {out}", flush=True)


if __name__ == "__main__":
    main()
