# Generador de los tres Shorts de prueba (07/11/2026)

`make_shorts.py` produce tres Shorts verticales de unos 37 segundos (1080 por 1920, 30 cuadros por segundo), uno por cada uno de los tres nichos de mayor RPM de [NICHOS.md](../NICHOS.md): tecnología e IA, finanzas educativas sin consejos, y casos de empresas. Todo gratis y local: voz Kokoro (modelo abierto, corre en CPU), gráficos propios dibujados con Pillow, música sintetizada con numpy y montaje con ffmpeg. Sin clips ni imágenes de terceros, así que no hay nada que reclamar por derechos.

## El cuarto video: `make_tmd.py`

Es el intento de hacer, con las mismas herramientas gratis, el formato de los explicadores virales (isométrico "3D" con corte transversal, personaje chico para la escala, animación progresiva, cambio de clima y cámara que se acerca): el amortiguador de masa de 660 toneladas de Taipei 101. Dura 90 segundos. Reusa la voz, la música y los subtítulos de `make_shorts.py` e importa de ahí; el edificio, el hueco, la esfera, los cables, los pistones, el viento y la tormenta están dibujados con polígonos isométricos en Pillow. Datos usados: 508 m de altura, esfera de 5,5 m y 660 toneladas entre los pisos 87 y 92, reducción del balanceo de hasta 40 %, tifón Soulik de 2013 con 1 m de desplazamiento. Se corre igual: `python make_tmd.py salida`.

## Versión 2 (07/11, tarde): música, subtítulos y cámara

Después de ver el Reel de referencia y los primeros resultados, los generadores pasaron a la versión 2:

- `music_engine.py`: música alegre y distinta por video (tempo, tonalidad, progresión y patrones cambian con el número de video; secciones de 8 compases para que no sea monótona) y `duck()`, que baja la música 9 dB mientras habla la voz. Si existe una carpeta `music/` con pistas libres (Pixabay, por ejemplo), usa una por video en vez de sintetizar.
- `captions.py`: subtítulos que aparecen palabra por palabra a medida que se dicen, de a una a tres palabras, blancos con contorno oscuro y un "pop" al entrar, como en los Reels virales. Los tiempos se estiman por letras; para sincronía exacta haría falta un alineador de voz.
- `make_shorts_v2.py` y `make_tmd_v2.py`: los mismos cuatro videos con la música nueva, los subtítulos nuevos y cámara en movimiento continuo (zoom y paneo lentos, y un pequeño corte al empezar cada escena). Se corren igual: `python make_shorts_v2.py salida [carpeta_musica]`.
- `blender_tmd.py`: la misma escena de Taipei 101 pero en 3D de verdad con Blender (low-poly isométrico, hueco con tres losas, esfera dorada, cables, pistones, personaje, ciudad, cielo que se pone de tormenta, cámara que se acerca). En esta máquina sin placa de video se probó con Cycles por CPU (7,6 s por cuadro a 1080 por 1920 con 8 muestras); en tu PC con Blender 4.x y la GTX 1650 con Eevee debería salir en 10 a 30 minutos los 1.800 cuadros. Instrucciones al final del script: `blender -b -P blender_tmd.py -- --out C:\shorts\frames --engine EEVEE`, después pintar los subtítulos con `captions.py` y ensamblar con ffmpeg junto al wav de la voz.

- `compose_blender.py`: toma los cuadros que sacó Blender, los escala a 1080 por 1920, pinta la etiqueta, los subtítulos palabra por palabra y la barra, y los ensambla con la voz y la música: `python compose_blender.py carpeta_cuadros f 24 salida.mp4`. Con esto se hizo el quinto video, la versión 3D de Taipei 101, renderizada acá por CPU en una hora (2.165 cuadros a 648 por 1152, 24 cuadros por segundo).

- `clipper.py` y `make_fake_stream.py` (08/11): el clipper de streams. `python clipper.py stream.mp4 clip.mp4 [--cam x,y,w,h] [--dur 25]` encuentra el tramo más fuerte por el audio, corta, pasa a vertical con cámara arriba y juego abajo, transcribe sin internet (necesita `pip install sherpa-onnx opencv-python-headless` y el modelo `sherpa-onnx-whisper-base.en` de los releases de k2-fsa/sherpa-onnx en GitHub, descomprimido en `models/`), y pone subtítulos pop, gancho y barra. `make_fake_stream.py` genera el stream de prueba con material propio. Solo para grabaciones propias o con permiso escrito del streamer.

- `make_ranking_demo.py` (08/11): el formato ranking como remake legal: cinco "momentos de streamers" ficticios dibujados (juego, avatar que reacciona, chat), cuenta regresiva del 5 al 1 con el mejor al final, narración, música y subtítulos pop. Ningún clip ni cara real: los hechos se cuentan y se dibujan, la grabación ajena no se usa. `python make_ranking_demo.py salida.mp4`.

Lo que investigamos sobre cómo se hacen esos Reels, la música con licencia y los subtítulos está en [2026-11-07-como-se-hacen-los-reels-3d.md](../2026-11-07-como-se-hacen-los-reels-3d.md).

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
