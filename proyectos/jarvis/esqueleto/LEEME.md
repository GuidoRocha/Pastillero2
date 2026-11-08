# Jarvis etapa 1, esqueleto probado

Hecho el 08/11/2026 a partir de [PROMPT.md](../PROMPT.md). Es la base del asistente para que, cuando tengas tu clave de API, lo único que falte sea enchufar las cuentas reales. Hoy corre entero sin internet con datos de prueba.

## Qué hace

- **Memoria** en SQLite: lo que le contás queda guardado y lo recupera cuando preguntás ("acordate que…", "¿qué te dije de…?"). También guarda cada mensaje y cada acción con su nivel de autonomía.
- **Herramientas enchufables**: agenda, mails, cobros, transcripción de audio, mandar mensajes y pagar. Hoy son versiones simuladas que leen `datos_prueba/`; las reales (Gmail, Google Calendar, Mercado Pago, Groq Whisper) reemplazan esos métodos sin cambiar nada más.
- **Autonomía por capas** en `autonomia.yaml`: lo que hace solo (leer agenda, mails y cobros, recordar), lo que avisa y lo que pregunta (mandar mensajes a terceros, pagar, borrar). Lo que no figura, pregunta. Cada acción nueva que demuestre hacer bien se baja de lista a mano.
- **Cerebro intercambiable**: con `ANTHROPIC_API_KEY` usa Haiku 5.5 para clasificar la intención y redactar; sin clave usa reglas, que alcanzan para probar el flujo completo sin gastar un centavo.
- **Canales**: consola (teclado) y Telegram (solo le contesta al chat del dueño; los audios pasan por la transcripción).

## Probarlo ya

```
pip install pyyaml
python jarvis.py --prueba      # los diez mensajes de prueba del prompt
python jarvis.py --consola     # hablarle por teclado
```

Los diez mensajes de prueba pasan: agenda de hoy y de mañana, mails sin leer, cobros, anotar y recordar el código del pastillero de la abuela y la fecha del examen, y las dos acciones sensibles (mandar un mensaje, pagar) frenan y preguntan, porque están en la lista de "pregunta".

## Para la versión real, en orden

1. `TELEGRAM_TOKEN` del bot (BotFather) y `TELEGRAM_CHAT` con tu id, y `python jarvis.py --telegram`. Ya con eso tenés memoria y agenda de prueba desde el celular.
2. `ANTHROPIC_API_KEY` con tope de USD 60 por mes: el cerebro pasa a Haiku solo.
3. Herramientas reales, una por vez, en un archivo `herramientas_reales.py` que herede de `Herramientas`: Google Calendar y Gmail (API oficial con OAuth, solo lectura al principio), Mercado Pago (API oficial, lectura de cobros), Groq Whisper para los audios (USD 0,04 por hora).
4. Recién después, voz en casa (openWakeWord, Whisper local, Piper o Kokoro) y Home Assistant, como dice el README del proyecto.

## Lo que no tiene todavía

La respuesta "sí, hacelo" después de una pregunta (hay que guardar la acción pendiente y ejecutarla al confirmar), el envío real de mensajes y pagos (a propósito: están en "pregunta" y simulados), y el resumen de mails largo con Sonnet. Nada de esto se enchufa sin tu OK y sin tu clave.
