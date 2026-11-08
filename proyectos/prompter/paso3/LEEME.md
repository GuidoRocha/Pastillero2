# Paso 3 del prompter: medir cuántos tokens gasta cada tarea

Hecho el 08/11/2026 y corregido el mismo día tras una revisión (ver "Cómo se probó"). Es lo que faltaba del README del prompter: en vez de anotar a mano en una planilla, un programa lee los transcriptos que Claude Code guarda en tu PC y te dice cuánto gastó cada sesión y cada tarea, y compara las tareas que mandaste con el formato del prompter (`OBJETIVO:` / `LÍMITES:`) contra las que mandaste a las apuradas.

## Qué es

Un solo archivo, `medir_tokens.py`. Usa solo lo que viene con Python (3.8 o más nuevo). No instala nada, no llama a ninguna API, no necesita claves y no manda nada a ningún lado.

Lee los archivos `.jsonl` que Claude Code deja en `.claude\projects\<proyecto>\` (uno por sesión, más una carpeta por sesión con lo que gastaron los subagentes). De cada línea toma solo los números de uso (`usage`), el modelo, la hora y el tipo de mensaje. **No imprime ni guarda el texto de tus mensajes**, salvo que lo pidas a propósito con `--con-texto N`.

## Qué hace

1. Recorre todos los proyectos (o solo los que filtres con `--proyecto`).
2. Dentro de cada sesión, cada mensaje tuyo abre una **tarea** que dura hasta tu mensaje siguiente. Los resultados de herramientas, los mensajes automáticos, los avisos de tareas en segundo plano, el eco de los comandos barra (`/model`, `/clear`...) con su salida y el marcador `[Request interrupted by user]` no abren tarea: se suman a la que está abierta.
3. Por tarea suma: tokens de entrada, de salida (y cuántos fueron de pensamiento), caché creada (5 min y 1 h), caché leída, llamadas a la API, llamadas a herramientas, subagentes lanzados, modelo, esfuerzo, duración, compactaciones y un cálculo en dólares a precio de API.
4. Marca si el pedido venía del prompter: empieza con `OBJETIVO:` o contiene `LÍMITES:`.
5. Muestra en pantalla los totales, el resumen por sesión, las 20 tareas más caras y la tabla "con prompter vs sin prompter" (promedio y mediana). Y escribe un CSV con todas las tareas para abrir en Excel o Google Sheets.

## Qué hace falta

- Python 3.8 o más nuevo. En Windows, si `python` no anda, probá `py`.
- Haber usado Claude Code en esa PC: los transcriptos están en `%USERPROFILE%\.claude\projects` (por ejemplo `C:\Users\adriel\.claude\projects`). Si usás Claude Code en otra PC, corré el programa ahí o copiá esa carpeta.
- Nada más. No hay que comprar ni instalar nada.

## Cómo se corre en Windows

Abrí PowerShell o el símbolo del sistema y andá a la carpeta del paso 3 (donde tengas el repo):

```
cd C:\Pastillero\proyectos\prompter\paso3
python medir_tokens.py
```

Eso lee `%USERPROFILE%\.claude\projects` entero, muestra las tablas y deja `tareas_tokens.csv` en la carpeta donde estás parado.

Variantes útiles:

```
python medir_tokens.py --proyecto Pastillero                 solo las carpetas de proyecto cuyo nombre contenga "Pastillero"
python medir_tokens.py --desde 2026-11-01                     solo tareas desde esa fecha (también sirve 01/11/2026)
python medir_tokens.py --desde 2026-11-01 --hasta 2026-11-07  un rango
python medir_tokens.py --csv C:\Users\adriel\Desktop\tareas.csv   dónde dejar el CSV
python medir_tokens.py --top 40                               mostrar 40 tareas caras en vez de 20
python medir_tokens.py --ordenar tokens                       "más caras" por tokens totales en vez de dólares (o --ordenar salida)
python medir_tokens.py --formato en                           CSV con coma y punto decimal (Google Sheets); por defecto es ";" y coma decimal, que es lo que Excel en castellano abre bien
python medir_tokens.py --sin-subagentes                       no sumar lo que gastaron los subagentes
python medir_tokens.py --todas-las-tareas                     que los mensajes de otros agentes y los avisos también abran tarea
python medir_tokens.py --con-texto 60                         agregar al CSV los primeros 60 caracteres de cada pedido, para reconocerlas
python medir_tokens.py --carpeta "D:\respaldo\.claude\projects"   leer otra carpeta (también sirve la carpeta de un proyecto suelto)
python medir_tokens.py --help                                 todas las opciones
```

Si el CSV abre todo en una sola columna, probá con `--formato en` o al revés: depende del idioma de tu Excel.

## Qué significan las columnas del CSV

| Columna | Qué es |
| --- | --- |
| `proyecto` | Nombre de la carpeta del proyecto en `.claude\projects`. Es la ruta de tu repo con guiones en vez de barras (`C--Users-adriel-Pastillero`). |
| `sesion` | Los primeros 8 caracteres del id de la sesión (el nombre del archivo `.jsonl`). |
| `tarea` | Número de orden dentro de la sesión, desde 0. |
| `inicio`, `fin` | Hora de tu mensaje y hora de la última actividad antes del mensaje siguiente. En hora local de la PC. |
| `duracion_min` | Minutos entre `inicio` y `fin`. Si te fuiste a dormir en el medio, igual cuenta: es tiempo de reloj. |
| `origen` | `humano` si la tarea la abrió un mensaje tuyo. `sin_pedido` si la sesión arrancó con actividad antes de tu primer mensaje (por ejemplo al retomar). Con `--todas-las-tareas` también aparecen `otro_agente`, `aviso_tarea` y `sistema`. |
| `con_prompter` | `si` si el pedido empieza con `OBJETIVO:` o contiene `LÍMITES:`. |
| `palabras_pedido`, `caracteres_pedido` | Largo de tu pedido. Sirve para ver si los pedidos largos salen más baratos o más caros. |
| `modelo` | El modelo que más llamadas hizo en la tarea. Un `+1` al final quiere decir que hubo otro modelo más (por ejemplo, subagentes con Haiku). |
| `modelos_todos` | Todos los modelos con su cantidad de llamadas. |
| `esfuerzo` | El nivel de esfuerzo más usado (`low`, `medium`, `high`, `xhigh`). |
| `llamadas_api` | Cuántas veces se le pidió una respuesta al modelo. Cada vez que Claude piensa, escribe o decide usar una herramienta es una llamada. Incluye las de los subagentes. |
| `llamadas_rapidas` | De esas, cuántas fueron en modo rápido (`/fast` en Claude Code; `usage.speed = "fast"` en el transcripto). Se cobran al doble: Opus 5.5 a 8/40 y Opus 5 a 10/50 (tabla `PRECIOS_RAPIDO`). Si nunca prendiste el modo rápido, da 0. |
| `llamadas_herramientas` | Cuántas herramientas corrió (leer archivos, Bash, editar, buscar). Incluye las de los subagentes. |
| `herramienta_mas_usada` | La herramienta que más veces corrió. |
| `subagentes` | Cuántos subagentes lanzó esa tarea (Agent, Workflow, el explorador del prompter). Cada uno se atribuye a la tarea que lo lanzó: los de la herramienta Agent por el `toolUseId` de su `.meta.json`; los de un Workflow (que no traen `toolUseId`) por la carpeta `wf_<runId>` en la que quedan, que es el `runId` que devolvió la herramienta `Workflow` en esa tarea. Un Workflow puede seguir corriendo mientras vos mandás mensajes nuevos: su gasto igual se carga a la tarea que lo lanzó, no a la que estaba abierta cuando cada agente arrancó. Un archivo de agente sin ninguna respuesta del modelo no cuenta. |
| `subagentes_por_hora` | De esos, cuántos no se pudieron atribuir ni por `toolUseId` ni por carpeta `wf_` y se cargaron a la tarea que estaba abierta a la hora en que arrancaron (último recurso). En el transcripto real de esta máquina da 0 en todas las tareas; si te da distinto de 0, esa tarea puede tener gasto de otra. |
| `llamadas_api_sub`, `herramientas_sub`, `tokens_sub` | La parte de lo anterior que corresponde a los subagentes. |
| `entrada` | Tokens de entrada que se pagaron a precio lleno (lo que no vino de la caché). Suele ser chico: casi todo entra por caché. |
| `salida` | Tokens que escribió el modelo. Es lo más caro por token. |
| `pensamiento` | De la salida, cuántos fueron de pensamiento (razonamiento interno). Se cobran como salida. Esfuerzo más alto, más pensamiento. |
| `cache_creada`, `cache_creada_5m`, `cache_creada_1h` | Tokens que se escribieron en la caché (todo el contexto nuevo: archivos leídos, resultados de herramientas). Escribir caché cuesta 1,25 veces la entrada a 5 minutos y 2 veces a 1 hora. |
| `cache_leida` | Tokens que se releyeron de la caché en cada llamada. Es el número más grande de todos: en cada llamada se relee toda la conversación. Es barato por token, pero se repite en cada llamada, por eso `/clear` ahorra. |
| `total_tokens` | `entrada + salida + cache_creada + cache_leida`. |
| `tokens_sin_cache` | `entrada + salida`: lo que de verdad fue nuevo en la tarea. |
| `busquedas_web` | Búsquedas web hechas por el servidor. En Claude Code suele dar 0: la herramienta WebSearch usa una llamada aparte con Haiku que no queda en el transcripto. |
| `compactaciones` | Cuántas veces Claude Code tuvo que resumir la conversación porque se llenó el contexto. Si pasa seguido, estás trabajando con demasiado contexto: `/clear` entre tareas. |
| `mensajes_extra` | Mensajes de otros agentes o avisos que cayeron dentro de la tarea y no abrieron una nueva. |
| `usd_api` | Dólares a precio de API pública. **Leé la advertencia de abajo.** Vacío si alguna llamada de la tarea fue con un modelo que no está en la tabla `PRECIOS` (aunque otras llamadas de la misma tarea, por ejemplo de un subagente con Haiku, sí tengan precio: un número parcial engañaría). En pantalla esas tareas salen con `-` y la fila "USD a precio de API" de la comparación las deja afuera y avisa cuántas fueron. |
| `pedido_inicio` | Solo con `--con-texto N`: los primeros N caracteres de tu pedido. |

En pantalla hay dos columnas más en el resumen por sesión: `USD API` (la suma de `usd_api` de las tareas) y `USD s/CC`, que es el total que Claude Code mismo anotó para esa sesión en su propio contador interno. No coinciden exactamente: el contador de Claude Code suma llamadas que no quedan en el transcripto (las búsquedas web con Haiku, los títulos automáticos) y no siempre suma todo lo que gastan los subagentes. Para comparar tareas entre sí usá `usd_api` o los tokens, que se calculan igual para todas.

## Advertencia sobre los dólares

La columna `usd_api` multiplica tokens por el precio de la API pública de Anthropic (tabla `PRECIOS` al principio del archivo, fechada 2026-10-06: Fable 5.1 a 10/50 dólares el millón, Opus 5.5 a 4/20, Sonnet 5.5 a 2/10, Haiku 5.5 a 0,10/0,50, con caché leída a 0,25 / 0,20 / 0,20 / 0,01). Los modelos viejos Opus 4 y Opus 4.1 (retirados en 2026) van a 15/75, que era su precio; `claude-opus-4` a secas queda para Opus 4.5 a 4.8 (5/25). Las llamadas en modo rápido se cobran con la tabla `PRECIOS_RAPIDO` (Opus 5.5 a 8/40, Opus 5 a 10/50; para cualquier otro modelo, el doble de su fila), con la caché supuesta también al doble hasta confirmarlo en la página de precios.

**Si usás Claude Code con suscripción Pro o Max, no pagás eso.** La suscripción te descuenta del límite del plan (las barras de `/usage`), y Anthropic no publica la fórmula exacta de ese límite. El número en dólares sirve para dos cosas: comparar tareas entre sí (una tarea de 40 dólares "de API" gastó más límite que una de 2) y ver qué pesa en cada una (si es la salida, la caché o los subagentes). No sirve para saber cuánta plata gastaste.

Si Anthropic cambia los precios, editá la tabla `PRECIOS`. Está comentada.

## Cómo se probó

- Sobre el transcripto real de la máquina donde se escribió (una sesión de Claude Code de 58 MB más 106 archivos de subagentes en 12 workflows, 190 MB en total). Tarda menos de 1 segundo. Totales que dio después de la corrección: 68 tareas, 2.250 llamadas a la API (1.679 de subagentes), 4.750 llamadas a herramientas; tokens: 35.662 de entrada, 6.870.071 de salida (3.290.137 de pensamiento), 27.461.025 de caché creada, 533.843.376 de caché leída; 729,82 dólares a precio de API contra 461,89 del contador interno de Claude Code. Ninguna tarea de esa sesión venía con el formato del prompter, así que la tabla de comparación salió con una sola columna llena: eso es lo esperable hasta que uses `/prompt` o el paso 2 un tiempo.
- Las cuentas se verificaron de dos formas: sumando de nuevo por `message.id` con un script aparte (dio lo mismo) y cruzando los precios con el contador interno de Claude Code en Opus 5.5 (caché creada 4,84 millones contra 4,84 millones; coincide).
- Una revisión del mismo día encontró siete errores, que se corrigieron sin que cambiaran los totales (mismos tokens y mismos dólares sobre la misma foto del transcripto; solo cambió el reparto entre tareas): (1) los subagentes de un Workflow se atribuían por hora y caían en las tareas siguientes a la que lo lanzó (en la foto del transcripto con la que se probó: 27 archivos de agentes y 74,95 USD, el 10 % del total, cargados a la tarea equivocada; 14 tareas cambiaban de costo); ahora van por la carpeta `wf_<runId>`. (2) El eco de `/model`, su salida y el marcador de interrupción abrían tareas "humano" de 0 llamadas (6 tareas fantasma, 74 en vez de 68) que achicaban el promedio del grupo "sin prompter". (3) El `journal.jsonl` de cada workflow se contaba como subagente y se cargaba a la última tarea. (4) `--hasta` dejaba afuera las tareas del último segundo del día. (5) Una tarea con un modelo sin precio mostraba el costo parcial de sus subagentes como si fuera el total. (6) Opus 4 y 4.1 se cobraban a precio de Opus 4.5+ (5/25 en vez de 15/75). (7) El modo rápido se cobraba a precio estándar, la mitad.
- Sobre un transcripto inventado chico, con las cuentas hechas a mano (6 tareas, 3 archivos de agentes más un `journal.jsonl`): detecta el bloque `OBJETIVO:` / `LÍMITES:`, suma una sola vez las respuestas que vienen partidas en varias líneas, no cuenta como tarea los resultados de herramientas, los mensajes automáticos, el eco de `/model`, su salida ni las dos variantes de `[Request interrupted by user...]`, atribuye cada subagente a la tarea que lo lanzó (por el `toolUseId` de su `.meta.json`; el de un Workflow que arranca dos tareas después vuelve a la tarea que lanzó el Workflow por la carpeta `wf_`; `subagentes_por_hora` da 0), no cuenta el `journal.jsonl` ni un archivo de agente sin respuestas del modelo, cuenta compactaciones, ignora líneas rotas, deja vacío el USD de una tarea con modelo sin precio aunque su subagente Haiku sí tenga precio y la saca de la fila USD de la comparación avisando, cobra Opus 4.1 a 15/75 y una llamada en modo rápido de Opus 5.5 a 8/40 (`llamadas_rapidas` = 1), incluye con `--hasta` una tarea que empieza a las 23:59:59.5 de ese día, no escribe el texto de ningún mensaje en pantalla ni en el CSV salvo con `--con-texto` (y con `--con-texto` un pedido con comas, comillas y punto y coma vuelve a leerse bien del CSV), y respeta `--desde`, `--proyecto`, `--sin-subagentes`, `--todas-las-tareas` y `--formato en`.
- Sobre `/prompt`: el comando queda en el transcripto como eco de comando (no abre tarea) y el subagente Haiku del prompter se carga a la tarea anterior, no a la tarea con prompter que viene después. Si querés cargárselo al grupo "con prompter" hay que decidirlo aparte; hoy es un costo chico (Haiku 5.5) que cae en la tarea de antes.
- Se probó en Linux con Python 3.13. En Windows no se pudo probar desde acá: el código usa solo la biblioteca estándar y rutas con `pathlib`, así que debería andar igual. Si algo falla, el mensaje de error dice qué opción tocar.

## Cómo se arma el formato de los transcriptos (por si lo querés tocar)

Cada línea del `.jsonl` es un JSON con un campo `type`. Importan cuatro:

- `user`: un mensaje tuyo, o un resultado de herramienta (`toolUseResult`), o un mensaje automático (`isMeta`), o el resumen de una compactación (`isCompactSummary`). Solo los primeros abren tarea. `turnOrigin` dice si lo escribiste vos (`human`) o fue un aviso. Ojo: el eco de un comando barra (`<command-name>`, `<local-command-stdout>`), los del modo `!` (`<bash-input>`, `<bash-stdout>`) y `[Request interrupted by user]` vienen como `user` sin ninguna marca; el programa los reconoce por el texto con la expresión `RE_NO_PEDIDO`. Cuando un resultado de herramienta es de la herramienta `Workflow`, su `toolUseResult` trae `runId` (`wf_...`): con eso se sabe qué tarea lanzó cada workflow.
- `assistant`: una respuesta del modelo. Claude Code guarda **una línea por bloque** de la misma respuesta (pensamiento, texto, cada herramienta), todas con el mismo `message.id` y el mismo `usage`, así que el `usage` se suma una sola vez por `message.id`. Dentro de `usage`: `input_tokens`, `output_tokens`, `cache_creation_input_tokens` (desglosado en `cache_creation.ephemeral_5m_input_tokens` y `ephemeral_1h_input_tokens`), `cache_read_input_tokens`, `output_tokens_details.thinking_tokens`. Afuera del mensaje: `effort`, `requestedModel`, `timestamp`.
- `system` con `compactMetadata`: una compactación.
- `cost-state`: el contador interno de Claude Code (`totalCostUSD`), que es lo que se muestra como `USD s/CC`.

Los subagentes quedan en `<carpeta del proyecto>\<id de sesión>\subagents\**\agent-*.jsonl`, con el mismo formato, y un `agent-*.meta.json` al lado que dice qué `toolUseId` los lanzó. Los de un Workflow están en `subagents\workflows\wf_<runId>\`, su `.meta.json` no trae `toolUseId` (se atribuyen por la carpeta) y al lado hay un `journal.jsonl` de bitácora que no es un transcripto y no se lee. Dentro de `usage` también viene `speed` (`standard` o `fast`).

## Qué falta

- **Datos con prompter.** El programa está listo, pero la comparación recién va a decir algo cuando haya veinte o treinta tareas de cada lado. Usá `/prompt` o `mejorar_prompt.py` una o dos semanas y volvé a correrlo.
- **Tareas parecidas.** La comparación es de promedios: si con prompter hacés tareas más grandes, va a parecer que gasta más. Lo honesto es comparar tareas del mismo tipo. Con `--con-texto 60` podés reconocerlas en el CSV y filtrar.
- **Idas y vueltas.** Para el programa cada mensaje tuyo es una tarea nueva. Si necesitaste tres mensajes para terminar un arreglo, aparecen como tres tareas. Ese número, cuántos mensajes hicieron falta por trabajo terminado, hay que contarlo a mano o sumando filas contiguas en la planilla.
- **Windows.** Probarlo una vez ahí y, si el CSV abre mal en tu Excel, dejar el `--formato` que te funcione como default.
- **Precios.** La tabla es de la fecha indicada. Si sale un modelo nuevo o cambian los precios, hay que agregarlo.
