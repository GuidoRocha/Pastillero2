# Prompt para tu Claude: etapa 1 de Jarvis

Pegalo en Claude Code, en una carpeta vacía llamada `jarvis`, con Opus 5.5 y esfuerzo `medium`. Antes, tené creados el bot de Telegram (BotFather) y la clave de API en platform.claude.com, y guardalas en variables de entorno, nunca en el chat.

```
OBJETIVO: dejar andando en mi PC con Windows un asistente personal por Telegram que lea mi Gmail y mi Google Calendar, me avise de cobros de Mercado Pago, guarde memoria de lo que le digo y transcriba mis audios. Es la etapa 1 de un "Jarvis" que después va a tener voz en casa, llamadas y una versión para pymes: dejá la estructura preparada para eso pero no lo construyas ahora.

CONTEXTO:
- Soy estudiante, programo poco. Explicame cada paso en castellano rioplatense, en una línea, y pedime que confirme antes de instalar algo.
- La PC: Windows, i9-10900K, 16 GB de RAM, GTX 1650 Super de 4 GB. Está prendida todo el día. Docker se puede instalar.
- El cerebro es Claude por API con la clave en la variable ANTHROPIC_API_KEY. Usá Haiku 5.5 para clasificar y responder lo simple y Sonnet 5.5 para lo que piensa; nunca Opus ni Fable en el asistente.
- Base: elegí entre Hermes Agent y OpenClaw (los dos abiertos, MIT). Decime cuál y por qué en cinco líneas antes de empezar; prefiero el más simple de mantener y con menos historial de seguridad.
- Canales de esta etapa: Telegram y el chat en la PC. WhatsApp no, todavía.
- Audios: transcribir con Groq Whisper (variable GROQ_API_KEY).

LÍMITES:
- Nada queda expuesto a internet: el panel del agente solo responde en localhost o en la red de mi casa.
- Ninguna skill o plugin de terceros sin mostrarme el código y explicarme qué hace.
- El agente no puede gastar plata, mandar mensajes a nadie que no sea yo, ni borrar nada. Todo eso queda para una etapa posterior con confirmación.
- Las claves van en un archivo .env que no entra al repo; agregalo al .gitignore en el primer commit.
- No instales modelos locales de más de 2 GB sin preguntar: la placa de video es chica.
- Presupuesto de API: tope de USD 60 por mes; configurá el tope en la consola y mostrame cómo ver el gasto.
- No hagas commit ni push sin que te lo pida.

ENTREGA:
1. Un plan de instalación en cinco pasos antes de tocar nada; espero mi OK.
2. El asistente andando por Telegram con: resumen de mails no leídos a pedido, agenda del día, aviso cuando entra un cobro de Mercado Pago, memoria de lo que le cuento, transcripción de audios.
3. Un archivo LEEME.md con: cómo prenderlo y apagarlo, dónde están las claves, qué puede hacer solo y qué no, y cómo agregar una habilidad nueva.
4. Un archivo AUTONOMIA.md con tres listas: hace solo, avisa, pregunta. Todo arranca en "pregunta".
5. Una prueba escrita de diez mensajes que tiene que contestar bien antes de dar por terminada la etapa.

LISTO CUANDO: le mando un audio por Telegram preguntando qué tengo mañana y me contesta con la agenda real en menos de 15 segundos, y le pregunto algo que le conté ayer y lo recuerda.

SUPUESTOS: que tengo cuenta de Google y de Mercado Pago a mi nombre y puedo crear credenciales de API en las dos; que Docker se puede instalar en esta PC.

PREGUNTAS: si Docker no se puede instalar, avisame antes de buscar otra forma.
```

Cuando esto ande, el prompt de la etapa 2 (voz en casa con micrófono, Home Assistant, WhatsApp con número aparte y llamadas) lo armamos sobre lo que haya quedado.
