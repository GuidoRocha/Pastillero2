# Generador de los tres Shorts de prueba (07/11/2026)

`make_shorts.py` produce tres Shorts verticales de unos 37 segundos (1080 por 1920, 30 cuadros por segundo), uno por cada uno de los tres nichos de mayor RPM de [NICHOS.md](../NICHOS.md): tecnología e IA, finanzas educativas sin consejos, y casos de empresas. Todo gratis y local: voz Kokoro (modelo abierto, corre en CPU), gráficos propios dibujados con Pillow, música sintetizada con numpy y montaje con ffmpeg. Sin clips ni imágenes de terceros, así que no hay nada que reclamar por derechos.

## El cuarto video: `make_tmd.py`

Es el intento de hacer, con las mismas herramientas gratis, el formato de los explicadores virales (isométrico "3D" con corte transversal, personaje chico para la escala, animación progresiva, cambio de clima y cámara que se acerca): el amortiguador de masa de 660 toneladas de Taipei 101. Dura 90 segundos. Reusa la voz, la música y los subtítulos de `make_shorts.py` e importa de ahí; el edificio, el hueco, la esfera, los cables, los pistones, el viento y la tormenta están dibujados con polígonos isométricos en Pillow. Datos usados: 508 m de altura, esfera de 5,5 m y 660 toneladas entre los pisos 87 y 92, reducción del balanceo de hasta 40 %, tifón Soulik de 2013 con 1 m de desplazamiento. Se corre igual: `python make_tmd.py salida`.

## Qué hace falta

- Python 3 con `pillow`, `numpy`, `kokoro-onnx` y `soundfile` (`pip install pillow numpy kokoro-onnx soundfile`).
- `ffmpeg` instalado y en el PATH.
- La fuente DejaVu Sans Bold (en Windows, cambiá las rutas `FONT_B` y `FONT_R` por una fuente que tengas, por ejemplo `C:\Windows\Fonts\arialbd.ttf` y `arial.ttf`).
- Los dos archivos del modelo de voz, en la misma carpeta que el script, bajados de la página de releases de `thewh1teagle/kokoro-onnx` en GitHub: `kokoro-v1.0.int8.onnx` (92 MB) y `voices-v1.0.bin` (28 MB). No van al repo.

## Cómo se corre

```
python make_shorts.py salida
```

Deja en `salida/` un `.mp4`, un `.wav` y un `.txt` con el guion por cada video. En una PC de escritorio tarda unos 3 minutos los tres.

## Cómo se cambia

- Los guiones están en la lista `VIDEOS`, una línea por oración; el número de cada línea es el paso de la animación.
- Las voces de Kokoro en inglés que suenan bien: `af_heart`, `af_bella`, `am_michael`, `am_adam`. En castellano trae `ef_dora`, `em_alex` y `em_santa` (con `lang="es"`), ninguna rioplatense.
- Los dibujos son las funciones `anim_board`, `anim_bars` y `anim_box`; para un video nuevo se escribe una función así y se la registra en `ANIMS`.

## Antes de subirlos

Marcá "contenido alterado o sintético" al subir (la voz es sintética), subilos como privados y miralos enteros una vez, y anotá cada uno en la planilla del prompt 4 con sus vistas a los 7 días. Son tres videos de prueba, no una serie: si uno anda, el prompt 6 dice cómo seguir.
