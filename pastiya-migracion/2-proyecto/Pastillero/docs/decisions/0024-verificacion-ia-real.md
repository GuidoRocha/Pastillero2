# 0024 — Verificación de la IA contra los proveedores reales

Fecha: 2026-09-23 · Estado: aceptada · Posterior a v0.1.0 · **Precisa spec §9 y §16**

## Contexto

En v0.1.0 la IA solo corrió con `fake`. Para verificarla contra Gemini y Groq hay que
decidir cosas que la spec no fija:

- cómo pedirle a Gemini JSON que respete el contrato;
- qué hacer con el razonamiento que trae la línea 3.x;
- cómo correr 71 casos de eval sin pasarse de los topes del plan gratuito;
- con qué audios probar el STT;
- cómo normalizar audio en una PC sin ffmpeg;
- cómo correr el recorrido de §15 con la IA real sin depender de Telegram.

## Decisiones

### Salida estructurada en Gemini

Gemini recibe `responseMimeType: application/json` más `responseJsonSchema` con el
contrato de §9:

- El esquema es JSON Schema armado con las mismas listas que el esquema zod
  (`LLM_OUTPUT_JSON_SCHEMA`).
- Los campos opcionales son `anyOf` con `null`.
- Un test los mantiene sincronizados con zod.
- El esquema guía al modelo, pero la validación sigue siendo de zod.

Verificado en la documentación de Google el 2026-09-23: `gemini-3.5-flash-lite` es estable
y admite salida estructurada, y `generateContent` sigue vigente.

Alternativa descartada: solo `responseMimeType`, como estaba. Asegura JSON válido, pero no
los valores de los enums ni los campos obligatorios, y eso son más reintentos.

### Razonamiento `minimal`, explícito

La línea 3.x razona por defecto. En Flash-Lite 3.5 el default es `minimal` (los niveles
son minimal, low, medium y high). Igual se manda `thinkingConfig.thinkingLevel: minimal`,
para que la latencia y el costo no cambien si Google mueve el default.

Los tokens de razonamiento cuentan contra `maxOutputTokens` (400) y se cobran como salida.
Por eso se registran aparte (`thoughtsTokenCount`) y entran en el costo.

Si se configura un modelo que no admite `minimal`, la API responde 400 y
`npm run ai:smoke` lo muestra.

### Temperature 0 se mantiene

Google recomienda temperature 1,0 para Gemini 3 y avisa que valores más bajos pueden
producir bucles o degradar el razonamiento complejo. Acá se mantiene 0:

- la spec §9 lo fija;
- la tarea es extraer datos con un esquema, no razonar.

El reporte del eval muestra el `finishReason` de cada fallo. Si aparecen cortes por
`MAX_TOKENS` o repeticiones, se propone cambiar la spec con un ADR.

### Errores tipados de los proveedores

`AiProviderError` reemplaza al `ChannelSendError` que usaban los proveedores de IA. Lleva
`status`, `retryAfterMs` y `dailyQuota`, que salen de:

- Google: `RetryInfo.retryDelay` y `QuotaFailure` (un `quotaId` con `PerDay` significa que
  se agotó la cuota del día).
- Groq y OpenAI: el header `retry-after`, en segundos o como fecha HTTP, que se compara con
  el header `date` de la misma respuesta.

La clave va siempre en un header, nunca en la URL. Además, todo texto de error que devuelve
una API pasa por `redactSecret` antes de mostrarse.

La política de producción no cambia: cualquier error del proveedor termina en
`LlmUnavailableError` y la conversación sigue por el flujo guiado.

### Arnés de verificación (solo en los scripts)

`scripts/lib/ai-harness.ts` hace dos cosas.

**`Pacer`** respeta los topes del plan gratuito:

- Deja una pausa mínima entre llamadas: 4,5 s para Gemini y 3,5 s para Groq, por debajo de
  15 y 20 llamadas por minuto.
- Ante un 429 o un 5xx reintenta, esperando lo que pide el proveedor, y después de un 429
  espacia más las llamadas.
- Si se agotó la cuota del día, corta con `DailyQuotaError`.

**El registro de llamadas** guarda el texto exacto que devolvió el modelo, los tokens, la
latencia del intento que salió bien y los segundos de audio. Con eso calcula el costo con
los precios del plan pago al 2026-09-23:

- Gemini 3.5 Flash-Lite: US$ 0,30 por millón de tokens de entrada, 2,50 de salida y 0,03 de
  entrada cacheada.
- Groq `whisper-large-v3-turbo`: US$ 0,04 por hora, con un mínimo de 10 s por pedido.

El plan gratuito no cobra: el costo que se informa es lo que saldría con facturación
activa.

Los scripts que lo usan:

- **`eval:ai`** guarda cada caso en `eval/results/*.jsonl` (ignorado por git). Con
  `--resume` sigue una corrida que cortó la cuota diaria. Cada fallo muestra el JSON exacto
  que devolvió el modelo.
- **`eval:stt`** usa `eval/audio/transcripts.txt`, una línea por audio con el archivo, el
  texto real y, opcionalmente, el JSON esperado:
  - Calcula el WER normalizando números y puntuación.
  - Juzga el JSON de la transcripción contra el esperado; si la línea no tiene esperado, lo
    compara con el JSON que sale del texto real.
- **`ai:smoke`** hace una llamada de cada cosa:
  - Verifica que el modelo exista; si no, lista los Flash-Lite disponibles.
  - Verifica que la salida estructurada salga bien al primer intento.
  - Hace una transcripción.
- **`e2e:real`** corre el recorrido de §15 con IA real y canal fake:
  - La app corre en el mismo proceso, en un puerto libre.
  - El simulador real corre en otro proceso; ahora acepta teclas por stdin redirigido.
  - Los topes se verifican sembrando los contadores del día.
  - Cada corrida usa un pastillero y un chat nuevos, y al terminar borra lo que creó.

Alternativa descartada: reintentar los 429 también en producción. Una persona esperando 30 s
sin respuesta está peor que con el flujo guiado, y el reintento esconde que se agotó el
plan.

### Audios de prueba sintéticos

`eval/audio/tts-*.ogg` son 9 frases generadas con las voces de Windows (es-MX y es-ES) y
pasadas a OGG/Opus 16 kbps mono, como una nota de voz (`scripts/tts-fixtures.ps1`). Pesan
entre 3 y 9 KB y se versionan.

Son una cota optimista: voz limpia, sin acento rioplatense y sin ruido. Las grabaciones
reales son voz de una persona, o sea un dato personal: van en `eval/audio/real/` con su
propio `transcripts.txt`, y esa carpeta está en `.gitignore`. En el repo no hay audios de
personas.

### `FFMPEG_CMD`

Es una variable nueva del bloque de IA, opcional, con default `ffmpeg`:

- Es el comando de ffmpeg, con un prefijo opcional.
- Se ejecuta sin shell; las comillas dobles agrupan un argumento.
- En una PC sin ffmpeg, `docker run --rm -i --entrypoint ffmpeg pastillero-app` usa el de
  la imagen, por stdin y stdout.

Si `FFMPEG_CMD` no está definida, los scripts de verificación prueban primero el ffmpeg del
PATH y después la imagen. La app no adivina: usa `FFMPEG_CMD`.

### Topes duros de consumo en los scripts

Además de las pausas, cada script tiene un tope de pedidos HTTP por corrida, contando
también los reintentos. Pasado el tope, corta con `CallBudgetError`:

| Script     | Tope por corrida                                                        |
| ---------- | ----------------------------------------------------------------------- |
| `ai:smoke` | 6 al LLM y 4 al STT                                                     |
| `e2e:real` | 10 al LLM y 5 al STT                                                    |
| `eval:stt` | audios + 10 al STT, y 4 × audios + 10 al LLM                            |
| `eval:ai`  | 2 × casos pendientes + 20 (el reintento por JSON y margen para los 429) |

Un corte, sea por cuota diaria o por tope, termina la corrida entera: no sigue caso por
caso. El simulador que lanza `e2e:real` termina solo si se cierra su entrada, es decir, si
el proceso padre muere. `e2e:real` limpia también ante un Ctrl+C.

### Latencia: el eval mide la interpretación y la latencia se informa aparte

La primera corrida real (2026-09-23, plan gratuito) dio latencias muy variables:

- 1,1 a 37 s para respuestas de unos 90 tokens, sin razonamiento y siempre con
  `finishReason` `STOP`.
- 3 de 9 llamadas de `eval:stt` pasaron los 8 s y el cliente las cortó.
- Repetidas con más margen, dieron el JSON correcto.

Por eso `eval:ai` y `eval:stt` usan 60 s por llamada (`--timeout-ms`) y cuentan aparte
cuántas pasaron los 8 s de producción. `ai:smoke` y `e2e:real` siguen con los 8 s, porque
verifican producción.

El timeout de producción (8 s, ADR 0021) no cambia: es una decisión de producto. Hay que
volver a medirlo en el plan pago, que igual hace falta por lo que sigue. Si la latencia
sigue alta, la opción es subirlo a unos 15 s con el "escribiendo…" (WhatsApp lo muestra
hasta 25 s).

### El plan gratuito de Gemini no sirve para datos reales

Según los términos de la Gemini API, en los "Unpaid Services" Google usa lo que se envía y
lo que responde el modelo para mejorar sus productos, y puede haber revisores humanos. Los
términos piden expresamente no mandar información sensible ni personal.

El plan gratuito sirve entonces para verificar con datos sintéticos (eval, audios `tts-*`,
`e2e:real`), pero no con personas reales: sería el mismo problema por el que se descartó
DeepSeek (spec §9, Ley 25.326). Antes de tener usuarios reales, el proyecto de Gemini
necesita facturación (Paid Services: no se usa para entrenar y la retención es acotada).

Groq, por defecto, no retiene los datos de inferencia, salvo hasta 30 días para abuso o
diagnóstico, y tiene una opción de retención cero.

Cómo saber en qué plan está cada clave:

- **Gemini:** en AI Studio, en la columna "Billing Tier" de Projects o en la columna Plan de
  API keys. Sin cuenta de facturación, el plan es "Free": no hay cobro posible y, pasado el
  límite, la API responde 429.
- **Groq:** los encabezados que muestra `ai:smoke`. `x-ratelimit-limit-requests=2000` y
  `x-ratelimit-limit-audio-seconds=7200` son los topes del plan Free, y el plan pago exige
  cargar un medio de pago.

## Consecuencias

- Spec §16 tiene la fila de `FFMPEG_CMD`, y `.env.example`, el README y el runbook §12
  están al día.
- Comandos nuevos: `npm run ai:smoke`, `eval:stt` y `e2e:real`. `eval:ai` suma
  `--delay-ms` y `--resume`.
- CI no cambia: sigue corriendo `eval:ai --strict` con `fake`. Lo real se corre a mano con
  las claves.
- Pendiente antes de tener usuarios reales: facturación en el proyecto de Gemini, y volver a
  medir la latencia contra el timeout de 8 s.
