#!/usr/bin/env python3
"""Clipper: toma la grabacion de un stream (horizontal), encuentra el momento mas fuerte por el audio, lo corta,
lo pasa a vertical 1080x1920 con la camara del streamer arriba y el juego abajo, lo transcribe sin internet
(sherpa-onnx + Whisper) y le pone subtitulos palabra por palabra, titulo gancho y barra.
Solo para material propio o con permiso escrito del streamer.
Uso: python3 clipper.py entrada.mp4 salida.mp4 [--cam x,y,w,h] [--dur 25] [--hook "texto"]"""
import argparse, json, math, os, subprocess, sys, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from captions import word_timings, draw_pop_captions, draw_bar

W, H, FPS = 1080, 1920, 30
FONT_B = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.join(HERE, "models", "sherpa-onnx-whisper-base.en")
ACCENT = (255, 220, 60)


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate,duration",
                          "-of", "json", path], capture_output=True, text=True).stdout
    s = json.loads(out)["streams"][0]
    num, den = s["r_frame_rate"].split("/")
    dur = float(s.get("duration") or 0) or float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], capture_output=True, text=True).stdout)
    return int(s["width"]), int(s["height"]), float(num) / float(den), dur


def audio16k(path, wav):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", path, "-ac", "1", "-ar", "16000", "-f", "wav", wav], check=True)
    with wave.open(wav) as w:
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    return a


def best_window(a, sr, dur, total):
    """Ventana de `dur` segundos con mas energia y mas picos; arranca 3 s antes del tramo fuerte."""
    hop = sr // 2
    n = len(a) // hop
    rms = np.array([np.sqrt(np.mean(a[i * hop:(i + 1) * hop] ** 2)) for i in range(n)])
    peaks = np.maximum(0, rms - np.median(rms))
    k = int(dur * 2)
    best, best_s = -1, 0
    for i in range(0, max(1, n - k)):
        score = peaks[i:i + k].sum() + 2.5 * peaks[i:i + k].max()
        if score > best:
            best, best_s = score, i
    start = max(0.0, best_s / 2 - 3.0)
    start = min(start, max(0.0, total - dur))
    return start, rms


def find_cam(path, t_sample, w, h):
    """Busca la camara del streamer con detector de caras de OpenCV en 3 cuadros; si no encuentra, None."""
    try:
        import cv2
    except Exception:
        return None
    cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    boxes = []
    for t in t_sample:
        raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], capture_output=True).stdout
        if len(raw) != w * h:
            continue
        g = np.frombuffer(raw, np.uint8).reshape(h, w)
        for (x, y, fw, fh) in cascade.detectMultiScale(g, 1.1, 5, minSize=(60, 60)):
            boxes.append((x, y, fw, fh))
    if not boxes:
        return None
    x, y, fw, fh = np.median(np.array(boxes), axis=0)
    # la cara ocupa ~1/3 de la camara: expandir a un recuadro 16:9 alrededor
    cw = int(fw * 3.2); ch = int(cw * 9 / 16)
    cx = int(x + fw / 2 - cw / 2); cy = int(y + fh / 2 - ch / 2.2)
    cx = max(0, min(w - cw, cx)); cy = max(0, min(h - ch, cy))
    return (cx, cy, cw, ch)


def transcribe(wav16, start, dur):
    import sherpa_onnx
    rec = sherpa_onnx.OfflineRecognizer.from_whisper(
        encoder=os.path.join(MODEL, "base.en-encoder.int8.onnx"), decoder=os.path.join(MODEL, "base.en-decoder.int8.onnx"),
        tokens=os.path.join(MODEL, "base.en-tokens.txt"), num_threads=4, language="en", task="transcribe")
    with wave.open(wav16) as w:
        sr = w.getframerate(); a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    segs = []
    chunk = 6.0
    t = start
    while t < start + dur - 0.3:
        c_dur = min(chunk, start + dur - t)
        piece = a[int(t * sr):int((t + c_dur) * sr)]
        s = rec.create_stream(); s.accept_waveform(sr, piece); rec.decode_stream(s)
        text = s.result.text.strip()
        if text:
            # recortar silencios de borde para que el reparto por letras no se estire de mas
            e = np.abs(piece); thr = 0.02
            idx = np.where(e > thr)[0]
            t0 = t + (idx[0] / sr if len(idx) else 0); t1 = t + (idx[-1] / sr if len(idx) else c_dur)
            segs.append((text, t0 - start, max(t1 - start, t0 - start + 0.4)))
        t += c_dur
    return segs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("inp"); ap.add_argument("out")
    ap.add_argument("--cam", default=None, help="x,y,w,h de la camara del streamer en el video original")
    ap.add_argument("--dur", type=float, default=25.0)
    ap.add_argument("--hook", default=None)
    ap.add_argument("--start", type=float, default=None)
    args = ap.parse_args()
    w, h, src_fps, total = probe(args.inp)
    wav16 = os.path.splitext(args.out)[0] + ".16k.wav"
    a = audio16k(args.inp, wav16)
    start, rms = best_window(a, 16000, args.dur, total) if args.start is None else (args.start, None)
    dur = min(args.dur, total - start)
    cam = tuple(int(v) for v in args.cam.split(",")) if args.cam else find_cam(args.inp, [start + 2, start + dur / 2, start + dur - 2], w, h)
    print(f"ventana: {start:.1f} s a {start + dur:.1f} s; camara: {cam}", flush=True)
    segs = transcribe(wav16, start, dur)
    print("transcripcion:", " | ".join(s[0] for s in segs), flush=True)
    timings = []
    for text, t0, t1 in segs:
        timings += word_timings(text, t0, t1)
    hook = args.hook
    if not hook:
        # gancho: la frase del tramo mas fuerte, recortada
        loud = max(segs, key=lambda s: a[int((start + s[1]) * 16000):int((start + s[2]) * 16000)].__abs__().mean() if s[2] > s[1] else 0) if segs else ("", 0, 0)
        words = loud[0].replace('"', "").split()
        hook = " ".join(words[:7]) + ("..." if len(words) > 7 else "")
    # layout vertical
    cam_h = 608
    if cam:
        cx, cy, cw, ch = cam
        game_box = (0, 0, w, h)  # el juego es todo el cuadro menos la camara; recortamos el centro
    else:
        cx = cy = cw = ch = 0
    game_h = H - cam_h
    # region del juego: recorte 1080:game_h del centro-izquierda del cuadro (evitando la camara si esta a la izquierda abajo)
    scale = game_h / h
    gw_src = int(W / scale)
    gx_src = max(0, min(w - gw_src, (w - gw_src) // 2 - (200 if cam and cx < w // 2 else 0)))
    # decodificar el segmento a 30 fps
    dec = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", args.inp, "-vf", f"fps={FPS}", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], stdout=subprocess.PIPE, bufsize=10 ** 8)
    aud = os.path.splitext(args.out)[0] + ".seg.wav"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{start:.3f}", "-t", f"{dur:.3f}", "-i", args.inp, "-vn", "-ac", "2", "-ar", "48000", aud], check=True)
    enc = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "pipe:0", "-i", aud,
                            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", args.out], stdin=subprocess.PIPE)
    hook_font = ImageFont.truetype(FONT_B, 66)
    frame_bytes = w * h * 3
    fi = 0
    loud_env = np.abs(a)
    while True:
        raw = dec.stdout.read(frame_bytes)
        if len(raw) < frame_bytes:
            break
        t = fi / FPS
        src = Image.frombuffer("RGB", (w, h), raw, "raw", "RGB", 0, 1)
        out = Image.new("RGB", (W, H), (0, 0, 0))
        # punch de zoom en los picos de voz
        i0 = int((start + t) * 16000); e = float(loud_env[i0:i0 + 1600].mean()) if i0 + 1600 < len(loud_env) else 0.0
        punch = 1.0 + min(0.10, max(0.0, e - 0.08) * 1.2)
        if cam:
            pw, ph = int(cw / punch), int(ch / punch)
            px, py = cx + (cw - pw) // 2, cy + (ch - ph) // 2
            cam_img = src.crop((px, py, px + pw, py + ph)).resize((W, cam_h), Image.LANCZOS)
            out.paste(cam_img, (0, 0))
        else:
            cam_h_eff = 0
        game = src.crop((gx_src, 0, gx_src + gw_src, h)).resize((W, game_h), Image.LANCZOS)
        out.paste(game, (0, cam_h))
        d = ImageDraw.Draw(out)
        if t < 3.0 and hook:
            lines, cur = [], ""
            for wd in hook.split():
                if d.textlength((cur + " " + wd).strip(), font=hook_font) <= W - 120: cur = (cur + " " + wd).strip()
                else: lines.append(cur); cur = wd
            lines.append(cur)
            y = cam_h + 40
            for ln in lines:
                x = (W - d.textlength(ln, font=hook_font)) / 2
                d.text((x, y), ln, font=hook_font, fill=(255, 255, 255), stroke_width=6, stroke_fill=(10, 10, 20)); y += 80
        draw_pop_captions(out, timings, t, FONT_B, ACCENT, cam_h + game_h * 0.62, size=88)
        draw_bar(out, t, dur, ACCENT)
        enc.stdin.write(out.tobytes())
        fi += 1
    dec.stdout.close(); enc.stdin.close(); enc.wait()
    print(f"clip: {fi / FPS:.1f} s -> {args.out}; gancho: {hook}")


if __name__ == "__main__":
    main()
