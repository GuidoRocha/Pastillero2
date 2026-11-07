# Prompt para tu Claude: el piloto de la granja de videos

Pegalo en Claude Code, en una carpeta vacía llamada `videos`, con Opus 5.5 y esfuerzo `medium` para el plan; el código repetitivo después lo podés seguir en Sonnet 5.5. Antes, tené creados el canal de YouTube a tu nombre, el proyecto en Google Cloud con la YouTube Data API habilitada y sus credenciales OAuth, una clave de Gemini o de Claude, una clave de Pexels y, si la usás, una de Replicate. Todo en variables de entorno, nunca en el chat.

```
OBJETIVO: dejar andando en mi PC con Windows una línea de producción que, a partir de un tema, investiga, escribe el guion, genera la voz, arma un video vertical de 45 a 60 segundos con imágenes propias y clips de archivo, le pone subtítulos, escribe título, descripción y etiquetas, lo sube a mi canal de YouTube como privado y anota en una planilla el costo y después las vistas. Un video por día durante 30 días, para un solo canal en inglés sobre software e inteligencia artificial. Es un piloto para medir: no hay que escalar a más canales ni a más plataformas en esta etapa.

CONTEXTO:
- Soy estudiante, programo poco. Explicame cada paso en castellano rioplatense, en una línea, y pedime que confirme antes de instalar algo.
- La PC: Windows, i9-10900K, 16 GB de RAM, GTX 1650 Super de 4 GB: no corre generación de video ni de imagen local; lo que necesite placa de video va por API.
- Base: evaluá MoneyPrinterTurbo (MIT) como punto de partida. Antes de ejecutarlo, leé su código y decime en diez líneas qué manda a internet, qué descarga y qué ejecuta; si algo no te cierra, armamos un script propio en Python.
- Guion: Gemini Flash o Haiku 5.5 por API (claves GEMINI_API_KEY o ANTHROPIC_API_KEY). Cada guion tiene que decir algo que no esté en los diez primeros resultados de YouTube para ese tema; si no lo logra, el tema se descarta.
- Voz: Kokoro local primero; si la voz en inglés no rinde, Azure Speech nivel gratis (AZURE_SPEECH_KEY). Nada de ElevenLabs en el piloto.
- Imágenes: Flux schnell en Replicate (REPLICATE_API_TOKEN), máximo 7 por video. Clips de archivo: Pexels (PEXELS_API_KEY) con crédito al autor en la descripción. Música: solo Pixabay o la Biblioteca de audio de YouTube.
- Montaje: ffmpeg y MoviePy; subtítulos con faster-whisper.
- Subida: YouTube Data API con OAuth, como privado, con la marca de contenido sintético activada. Yo lo publico a mano después de verlo.

LÍMITES:
- Un solo canal. Nada se publica solo: todo queda privado hasta que yo lo mire.
- Tope de gasto: USD 10 por mes entre todas las API; mostrame cómo verlo en cada consola.
- Ningún clip, imagen ni música sin licencia registrada; el registro de cada insumo (fuente, autor, licencia) va en la planilla del video.
- Nada de leer Reddit por API ni de reutilizar videos de otros canales.
- Las claves van en un archivo .env que no entra al repo; agregalo al .gitignore en el primer commit.
- No hagas commit ni push sin que te lo pida.

ENTREGA:
1. Un plan de instalación en cinco pasos antes de tocar nada, con tu veredicto sobre MoneyPrinterTurbo; espero mi OK.
2. La línea de producción completa, que corre con un comando y un tema, y deja el video, la miniatura, el título, la descripción con créditos y las etiquetas.
3. La subida como privado a YouTube y una cola de temas para 30 días que yo apruebo de antemano.
4. Una planilla (CSV o SQLite) con una fila por video: fecha, tema, costo por rubro, duración, y las columnas para vistas a 7 días, retención y suscriptores, que un script completa leyendo la API de YouTube.
5. Un archivo LEEME.md con: cómo correrlo, dónde están las claves, cuánto cuesta cada video y cómo se lee la planilla.
6. Un archivo CORTE.md con las reglas: a los 30 días, si el video promedio no llega a 1.000 vistas en su primera semana y la retención no pasa del 70 %, se cambia de nicho o formato, no se agregan canales.

LISTO CUANDO: corro el comando con un tema, en menos de 15 minutos tengo el video subido como privado con todo lo de arriba, la planilla tiene la fila con su costo, y a la semana el script completó las vistas de ese video.

SUPUESTOS: que la cuota gratis de la YouTube Data API alcanza para una subida por día y las consultas de vistas; que Kokoro corre en esta PC sin placa de video.

PREGUNTAS: si la subida por API requiere algo más que OAuth para dejar el video como privado, decímelo antes de empezar esa parte.
```

A los 30 días, con la planilla llena, decidimos juntos si sigue (video largo semanal, afiliados, Instagram y TikTok para traer público) o si se cambia el nicho.
