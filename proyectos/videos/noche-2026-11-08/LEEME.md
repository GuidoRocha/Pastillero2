# Tanda de la noche del 08/11/2026: 30 Shorts

Pedido de Adriel: "por lo menos 30 videos originales, 15 de streamers con el mismo estilo del ranking y 15 de datos curiosos, con buena animación, música que cambia, ganchos específicos para cada nicho, los subtítulos palabra por palabra, y sin la categoría arriba a la izquierda".

## Qué hay acá

- **30 guiones en JSON**, uno por video. Cada uno trae el gancho, las líneas con su texto para subtítulos y su texto para la voz, la escena de cada línea, el título, la descripción, los hashtags y las **fuentes con su estado** (corroborado, una sola fuente, descartado).
- Los 15 de **datos curiosos** son de ingeniería, ciencia, negocios y tecnología (los nichos de mayor RPM de `NICHOS.md`), en inglés, con voces distintas y un color de acento por video.
- Los 15 de **streamers** son rankings de hechos públicos y verificables (récords de espectadores, subs, maratones, recaudaciones benéficas, contratos, plataformas). No usan imágenes ni clips de nadie: avatares dibujados, chat simulado y cifras en pantalla. Se evitaron temas de salud, vida privada y polémicas, y lo que tenía fuentes en conflicto quedó afuera (está anotado en `descartado` dentro de cada JSON).
- Los videos renderizados (mp4, 1080×1920, 30 fps) no están en el repo por tamaño: se mandaron por el chat de la sesión. Se regeneran con el comando de abajo.

## Cómo se hicieron

1. Investigación: nueve agentes en paralelo escribieron y verificaron los guiones (dos agentes por lote: uno escribe con fuentes, otro intenta refutar cada hecho y edita o descarta). Lo que no pasó la verificación no está en el video.
2. Render: `generador/render_spec.py` lee los JSON y arma cada video con plantillas (texto, contador, barras, línea de tiempo, comparación, pasos, pila, isométrico, intro y puesto de ranking de streamers), voz Kokoro, música distinta por video (motor propio por semilla), subtítulos palabra por palabra y cámara en movimiento. Sin etiqueta de categoría.
3. Metadatos: cada mp4 sale con un `.txt` al lado (título, descripción con fuentes, hashtags). `generador/empaquetar.py` junta todos en un `SUBIDAS.md` para copiar y pegar al subir.

```
cd proyectos/videos/generador
python3 render_spec.py ../noche-2026-11-08 salida/          # renderiza los que falten
python3 empaquetar.py salida/ SUBIDAS.md                    # arma el documento para subir
bash sheets.sh salida/                                      # hojas de contacto para revisar
```

Hacen falta: ffmpeg, Python 3 con `kokoro-onnx`, `numpy`, `Pillow`, `soundfile`, y los modelos `kokoro-v1.0.int8.onnx` y `voices-v1.0.bin` en `generador/models/` (se bajan de las releases de `thewh1teagle/kokoro-onnx` en GitHub). Cada video tarda alrededor de un minuto en una PC común.

## Cómo subirlos

- YouTube y TikTok, el mismo video a la misma hora. Marcar "contenido alterado o sintético" en YouTube (voz y gráficos generados).
- Un canal para datos curiosos y otro para streamers: son públicos distintos y el algoritmo lo agradece.
- Dos o tres por día, no los 30 juntos. Mirar retención a los 3 segundos y a la mitad en YouTube Studio antes de producir la próxima tanda.
- La descripción trae las fuentes: dejarlas. Es lo que separa estos videos del "contenido repetitivo" que YouTube deja de monetizar.

## Qué mejorar en la próxima tanda

- Las escenas son plantillas: funcionan, pero un video con una animación 3D hecha en Blender (ver `generador/blender_tmd.py`) retiene más. Conviene mezclar: 1 de cada 5 con Blender.
- Música: hoy es sintetizada por el generador. Con una carpeta de pistas libres de Pixabay (`--music-dir`) suena mejor.
- Las voces Kokoro son buenas pero siempre iguales; si una tanda funciona, probar una voz de Eviolite o ElevenLabs solo para los ganchos.
