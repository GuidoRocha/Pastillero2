# 0025 — Ajustes tras la verificación real: timeout del LLM, "escribiendo…" en Telegram, etiquetas y prompt v2

Fecha: 2026-09-23 · Estado: aceptada · Posterior a v0.1.0 · **Precisa spec §9 y §16; ajusta ADR 0012 y ADR 0021**

## Contexto

Las primeras corridas contra Gemini y Groq (ADR 0024) dejaron cuatro cosas para ajustar:

- **Latencia.** En el plan gratuito, Gemini tardó entre 1 y 47 s por respuesta. Con el
  timeout fijo de 8 s (ADR 0021), esas interpretaciones terminan en el menú de botones.
- **"Escribiendo…".** Telegram no mostraba nada mientras se transcribía o interpretaba: WhatsApp
  ya lo hacía (`acknowledge`), Telegram no.
- **Etiquetas.** Whisper escribe "La Amarilla" y el modelo devuelve "Amarilla": la
  etiqueta se guardaba con mayúscula y no se comparaba igual a "amarilla".
- **Intenciones.** 5 de 71 casos del eval dieron una intención equivocada:
  - "a las 7 la del corazón" se tomó como `modificar_alarma`;
  - "…el ibuprofeno" se tomó como `fuera_de_alcance`;
  - "mejor los lunes y jueves", sin borrador, se tomó como `modificar_alarma`.

## Decisiones

### `LLM_TIMEOUT_MS` (default 8000, entre 1000 y 30000)

La espera por intento al LLM pasa a ser una variable de entorno. El default sigue siendo
8 s. Mientras se prueba en el plan gratuito se usa 20000.

El tope es 30 s por esta razón: un mensaje puede sumar dos intentos al LLM más la
transcripción (20 s), y todo tiene que entrar en los 90 s de vida del job
`inbound-process`. Si no entra, pg-boss lo daría por vencido y lo procesaría de nuevo, con
llamadas duplicadas.

Los scripts de verificación miden contra el valor configurado.

### "Escribiendo…" en Telegram, renovado mientras se espera

`ChannelAdapter.startTyping?(message)` muestra "escribiendo…" y devuelve la función que lo
corta:

- **Telegram** manda `sendChatAction typing` al empezar y cada 4 s, porque cada llamada lo
  muestra solo 5 s.
- **La conversación** lo corta en un `finally` apenas terminan la transcripción y la
  interpretación, así que nunca queda un intervalo vivo.
- **Si falla**, se loguea en debug y la respuesta sale igual.
- **WhatsApp** no cambia: su `acknowledge` muestra el indicador hasta la respuesta o 25 s.

### Etiquetas: se guardan en minúscula y se comparan sin mayúsculas, acentos ni artículo

Hay dos formas de la etiqueta:

- **`normalizePillLabel`** es la forma que se guarda y se muestra: en minúscula y sin
  espacios de más. Los acentos y el artículo quedan como los escribió la persona, por
  ejemplo "la del corazón".
- **`pillLabelKey`** es la clave para comparar: además sin acentos y sin artículo inicial
  (el, la, los, las). Así "La Amarilla" y "amarilla" son la misma pastilla.

Se aplica en todos los caminos de escritura:

- el borrador (lo que devuelve el LLM);
- `validateAlarmInput`, que cubre todo lo que escribe el bot o el admin;
- `local_change`: una etiqueta que solo cambió mayúsculas, acentos o artículo no cuenta
  como cambio, y conserva la larga (ADR 0012);
- sumar una pastilla a un recordatorio existente, que no la repite si ya la nombra.

Las etiquetas guardadas antes de este cambio quedan como estaban. Pasarlas a minúscula con
una migración modificaría alarmas sin confirmación de la persona (regla dura). Por ahora
son solo datos de desarrollo.

### Prompt v2

Tres reglas nuevas:

- nombrar una pastilla o un remedio con una hora o días es `crear_alarma`, y decir un
  remedio no es una consulta médica;
- modificar o eliminar solo cuando se pide cambiar o sacar;
- una corrección sigue el borrador en curso, y sin borrador es crear.

Además, dos ejemplos nuevos que no están en el eval, para no entrenar sobre el examen:

- "a las 9 la de la tiroides";
- "todos los días a las 9 de la noche el enalapril".

La contracara es que el prompt suma unos 380 tokens por llamada, alrededor de US$ 0,0001
con facturación.

Resultado con Gemini 3.5 Flash-Lite:

| Campo            | v1             | v2                |
| ---------------- | -------------- | ----------------- |
| `intencion`      | 93 % (66/71)   | **100 % (71/71)** |
| `nombre_o_color` | 96,4 % (27/28) | **100 % (28/28)** |
| Demás campos     | 100 %          | 100 %             |

Con los dos prompts se cumplen los tres umbrales de §9: hora, días y casos médicos.
`eval:stt` da 9/9.

### JSON compacto de Gemini: no se puede por configuración

`generationConfig` no tiene ninguna opción para el formato del JSON. A veces el modelo lo
devuelve con sangría y cuesta alrededor de 50 % más de tokens de salida en esa llamada, que
son centavos por mil. Se deja así.

## Consecuencias

- Spec §16 tiene la fila de `LLM_TIMEOUT_MS`, y `.env.example` y el runbook §12 están al
  día.
- `SYSTEM_PROMPT_VERSION = es-AR.v2`.
- Tests:
  - config, timeout del cliente, `startTyping` de Telegram con timers falsos y
    "escribiendo…" en el recorrido fake;
  - normalización y comparación de etiquetas, `local_change` sin mayúsculas, y la
    pastilla que devuelve el LLM en minúscula.
