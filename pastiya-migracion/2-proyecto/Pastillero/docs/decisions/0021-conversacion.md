# 0021 — Conversación como reducer puro, entrada at-least-once y detalles de §9

Fecha: 2026-09-23 · Estado: aceptada · Etapa 3 · **Precisa spec §8, §9 y §16**

## Contexto

§9 define el flujo (pairing, consentimiento, slot filling, confirmación, flujo guiado) y
el contrato JSON del LLM, pero deja abiertos el modelo de ejecución, cómo se encaja el
LLM en una lógica testeable, cómo llega el consentimiento antes de que exista el opt-in,
y varios detalles de comportamiento.

## Decisiones

### Reducer puro + orquestador

`reduce(ctx, state, event) → { next, replies, commands }` en
`modules/conversation/reducer.ts`, con tabla de pasos `idle`, `awaiting_code`,
`awaiting_role`, `awaiting_button`, `awaiting_consent`, `collecting`, `confirming`,
`correcting`, `choosing_reference`, `menu`. El reducer nunca hace I/O: el orquestador
pregunta `needsInterpretation(ctx, state, event)`, llama al LLM si hace falta y reentra con
la interpretación dentro del evento. Los `commands` son la única vía de escritura y se
ejecutan en una transacción (`commands.ts`), subiendo la versión, auditando con
`actor = bot` y replanificando igual que un `local_change`. Mismo patrón que ocurrencias.

**Nada se escribe sin un botón o palabra explícita**: los comandos de alarmas salen solo
de `confirming` (Sí / sumar), los de vinculación de los pasos de pairing, y BAJA/ALTA
de sus palabras. Hay un test unitario que recorre todas las frases y verifica que ningún
paso distinto de esos emite comandos, y un e2e que comprueba `alarms` vacío y versión 0
en `confirming`.

### Entrada at-least-once (mismo patrón que ADR 0018)

`inbound_message` gana `processed_at` / `process_attempts` / `process_error`. El webhook
guarda el mensaje (dedupe por canal, chat y mensaje) y encola `inbound-process` **en la
misma transacción**; responde 200. El worker: STT y LLM **fuera** de transacción (I/O
lento, sin escritura); luego una transacción que bloquea el mensaje y el link (`FOR
UPDATE`), reduce, ejecuta comandos, guarda el estado y marca `processed_at`. Las
respuestas se mandan después del commit: si el proceso se cae entre medio, la persona
vuelve a escribir y sigue desde el estado guardado. No hay outbox para respuestas de
chat: son efímeras por naturaleza.

### Pairing y consentimiento

- El pairing se confirma desde el handler de `button_press`, dentro de la transacción del
  evento (`PairingHook` en `devices/events.ts`): crea el link, confirma el pairing, deja
  el estado en `awaiting_consent` y encola el pedido de consentimiento **por el outbox**
  con `enqueueDirect` (sin routing ni `optin_at`, porque todavía no lo hay). La fila
  lleva `buttons` en `payload`; el sender usa `sendButtons`.
- `dedupe_key` del consentimiento: `consent:<device_id>:<link_id>:<versión del texto>`.
  Esto cierra el pendiente 1 de ADR 0013: un texto nuevo vuelve a pedirse.
- Segundo número: si ya hay titular y no hay cuidador, se pregunta el rol con botones
  cuyo `payload` lleva el código (`role:caregiver:PB-XXXXXX`), así el número sin vincular
  no necesita estado persistido. Sin titular → titular; con ambos → "pastillero lleno".
- Números sin vincular: solo el flujo del código, el LLM no se llama, y a más de 5
  mensajes por hora por chat se ignora en silencio (queda `process_error = rate_limited`).
  _Cambiado por el [ADR 0030](0030-guardas-de-la-version-final.md): tope de 8, solo cuentan
  los mensajes procesados sin ningún link, y el primero que se pasa recibe un aviso._

### Palabras clave (spec §8)

`BAJA`, `STOP` → `notifications_enabled = false` de inmediato, sin confirmación: Meta
exige que la baja se aplique en el acto. La respuesta lleva el deshacer ("Si fue un error,
respondé ALTA"); `ALTA` → `true`. Si el que se da de baja es el titular y hay cuidador, el
cuidador recibe `optout_notice` (todos los canales, dedupe por link del titular y ventana de
12 h), encolado en la misma transacción del comando. `CANCELAR` no da de baja: con un
borrador abierto lo cancela; sin borrador muestra el menú (§8 lo listaba junto a BAJA por
error; corregido). `AYUDA` → menú. Ninguna pasa por el LLM.

### Re-ask idempotente

Si el proceso se cae después del commit y la respuesta se pierde, la persona queda con una
pregunta pendiente que nunca vio. Regla: en cualquier paso con pregunta pendiente, una
entrada que no se puede interpretar (LLM caído, confianza baja, botón que no corresponde al
paso) vuelve a hacer exactamente la misma pregunta, reconstruida desde el estado guardado
(`repeatQuestion`); "?" y saludos ("hola", "buenas") también la repiten sin pasar por el
LLM. Sin pregunta pendiente se cae al menú. Alternativa descartada: reenviar la última
respuesta guardada; obligaría a persistir las respuestas y el estado ya alcanza para
reconstruirlas.

### Slot filling y confirmación

- Orden hora → días → pastilla; con intervalo, la hora es la de la primera toma.
- `hora_ambigua` del LLM manda: se pregunta "¿8 de la mañana o de la noche?" con botones.
- Expresiones relativas (`faltantes` incluye `hora` sin valor) → pedir hora con ejemplo.
- Intervalo fuera de {6, 8, 12, 24} → se descarta y se piden horas explícitas.
- `dia_por_medio` → se explica y se piden días fijos (ADR 0001).
- Texto libre en `confirming` es una corrección: se mezcla en el borrador y se vuelve a
  confirmar. `Corregir` pregunta qué campo (Hora / Días / Pastilla) y vuelve a preguntar
  solo ese.
- Solapamiento (ADR 0004): se ofrece "sumar la pastilla al mismo aviso" con botones; el
  comando `merge_label` concatena etiquetas ("rosa y blanca").
- Referencias: etiqueta → intervalo ("cada 12 horas" = grupo de 24/X) → hora explícita
  (±30 min) → franja (mañana < 12, mediodía < 14, tarde < 19, noche). Un grupo entero
  cuenta como una sola candidata. Varias → lista (5 filas para el titular, 10 para el
  cuidador).

### IA

- `LlmClient` con política común: temperature 0, timeout 8 s, salida JSON estructurada
  (`responseMimeType` en Gemini, `response_format` en OpenAI), un reintento con la
  instrucción de corregir ante JSON inválido, después `LlmUnavailableError` → menú.
  Log por llamada con proveedor, modelo, latencia, tokens y reintentos.
- `fake` es una tabla frase normalizada → JSON; una frase desconocida devuelve
  `fuera_de_alcance` con confianza 0.2, que cae al flujo guiado.
- Ids de modelo por env, sin default: `gemini-3.5-flash-lite` es el Flash-Lite estable
  vigente según la documentación de Google al 2026-09-22; OpenAI **no lista ningún
  `gpt-5-nano`** en su página de modelos a esa fecha (la línea vigente es `gpt-5.6-*`),
  así que `LLM_MODEL` para OpenAI queda a cargo de quien configure. STT: Groq
  `whisper-large-v3-turbo` y OpenAI `gpt-4o-mini-transcribe`, ambos verificados.
- Audio: el adapter descarga, `ffmpeg` (en la imagen de docker) lo pasa a WAV 16 kHz
  mono, tope 2 min / 5 MB; cualquier falla → "¿me lo escribís?".
- Texto entrante: sin caracteres de control, tope 1.000 (más largo → "una cosa por vez").

### Eval

`eval/cases.jsonl` (71 casos) y `scripts/eval-ai.ts` con precisión por campo. Con
`LLM_PROVIDER=fake` el exit valida el harness; `--strict` exige los umbrales de §9 y es
lo que se corre contra Gemini/OpenAI.

## Consecuencias

- El reducer se testea al 100 % sin base ni LLM (tabla de frases del fake).
- Un mensaje procesado dos veces (reintento del job) es inocuo: el `FOR UPDATE` +
  `processed_at` lo frenan antes de reducir.
- Las respuestas no tienen garantía de entrega; el estado sí. Es la elección correcta
  para un chat.
- El borrador vence a los 60 min (`draft-expiry`, cada 10 min) y avisa.
