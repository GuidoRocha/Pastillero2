# Prompter: que Claude gaste menos y acierte a la primera

Proyecto C de Adriel. Es la herramienta que convierte un pedido escrito a las apuradas en un prompt corto y específico, más las reglas fijas que hacen que Claude Code gaste menos créditos. Primera versión: 07/11/2026. Hecha con la documentación oficial de Claude Code del 07/11/2026 (skills, hooks, esfuerzo, caché, costos).

## Qué hace, en una línea

Escribís `/prompt arreglá el bot que pierde mensajes` y te devuelve un prompt con objetivo, contexto, límites, entrega, criterio de listo y una recomendación de modelo y esfuerzo. Eso lo hace un subagente con Haiku, el modelo más barato, en un contexto aparte: no gasta tu conversación ni el modelo caro. Vos lo copiás, lo ajustás si querés y lo mandás.

## Lo que hay que saber antes

1. **Claude Code no deja reescribir el prompt antes de que lo vea el modelo.** Un hook puede agregarle contexto o bloquearlo, pero no cambiarlo. Por eso la herramienta tiene dos partes: `/prompt`, que vos invocás, y las reglas fijas, que actúan solas.
2. **Lo que más ahorra no es el prompt: es no leer de más y no repetir.** Un pedido vago como "mejorá el código" hace que Claude escanee medio repo. Las reglas y el hook atacan eso.
3. **Fable y Opus con esfuerzo alto piensan más y gastan más.** El prompt recomienda el modelo y el esfuerzo según la tarea: Sonnet con esfuerzo bajo para lo chico, Opus para lo mediano, Fable solo para lo difícil.
4. **Todo esto cuenta contra el límite del plan**, incluidos los subagentes. Pero un subagente con Haiku gasta una fracción de lo que gastaría Fable leyendo lo mismo.

## Los archivos, uno por uno

Están en `para-copiar/`. Se copian tal cual a la raíz de tu repo (o a `~/.claude/` para que valgan en todos).

| Archivo | Qué hace | Por qué |
| --- | --- | --- |
| `CLAUDE.md` | Las instrucciones que Claude lee al arrancar cada sesión en el repo: cómo trabajar, qué no hacer, qué conservar al compactar | La doc pide menos de 200 líneas; este tiene 24. Cada línea de más se paga en cada mensaje |
| `.claude/rules/costos.md` | Ocho reglas de ahorro que se cargan siempre | Separadas del CLAUDE.md para poder cambiarlas sin tocar lo demás |
| `.claude/skills/prompt/SKILL.md` | El comando `/prompt`. Corre en un subagente nuevo (`context: fork`) con `model: haiku` y `effort: low`, espera el resultado (`background: false`) y no se puede disparar solo (`disable-model-invocation: true`) | El fork evita dos cosas: que el prompt mejorado ocupe tu contexto y que cambiar de modelo rompa la caché de la conversación |
| `.claude/hooks/prompt-hint.js` | Un hook `UserPromptSubmit`: si tu pedido tiene menos de 12 palabras y no nombra archivos, le agrega a Claude dos líneas: "confirmá qué entendiste antes de leer el repo; una sola pregunta si algo bloquea". Si pegaste más de 4.000 caracteres, le pide que no lo repita | Solo actúa cuando hace falta. Un hook que agrega texto en cada mensaje gastaría más de lo que ahorra |
| `.claude/settings.json` | Esfuerzo `medium` por defecto, subagentes con Haiku salvo que se pida otro, y el hook registrado | El default de Fable es `high`. `medium` alcanza para lo cotidiano; subís con `/effort high` cuando la tarea lo merece |
| `.claude/agents/explorador.md` | Un subagente con Haiku, esfuerzo bajo y solo herramientas de lectura, que no carga el CLAUDE.md y devuelve diez líneas como máximo | Para leer logs, buscar en el repo y resumir salidas largas sin gastar el contexto principal. Decile a Claude "usá el explorador para…" |

## Cómo instalarlo

1. Copiá el contenido de `para-copiar/` a la raíz del repo donde trabajás. Si ya tenés un `CLAUDE.md`, pegá las secciones al final del tuyo.
2. Para que valga en todos tus repos: `CLAUDE.md` va a `~/.claude/CLAUDE.md`, las reglas a `~/.claude/rules/`, la skill a `~/.claude/skills/prompt/`, el hook a `~/.claude/hooks/` y el `settings.json` se funde con `~/.claude/settings.json`. En ese caso, en el `settings.json` cambiá `$CLAUDE_PROJECT_DIR` por `$HOME`.
3. Abrí Claude Code y escribí `/prompt` seguido de un pedido. Tiene que aparecer el bloque OBJETIVO / CONTEXTO / LÍMITES.
4. Probá el hook: escribí "arreglá el bot". Claude tiene que confirmar en una línea qué entendió antes de tocar nada.
5. Si no tenés Node en la PC, decime y paso el hook a PowerShell o Python.

## Cómo usarlo, y cómo aprender a promptear mientras tanto

- Pedido chico y claro, con archivos nombrados: mandalo directo. No hace falta `/prompt`.
- Pedido grande, vago o que no sabés cómo encarar: `/prompt <pedido>`. Leé el bloque que devuelve. Lo que te hace falta aprender está ahí: cada vez que te falte un LÍMITE o un LISTO CUANDO, es porque tu pedido original no lo tenía.
- Cuando el bloque trae PREGUNTAS, contestalas en el mismo prompt antes de mandarlo. Ahorra una ida y vuelta entera.
- Seguí la recomendación de modelo: `/model sonnet` para lo chico, `/model opus` para lo mediano, `/model fable` para lo difícil. Y `/effort low` o `/effort high` según diga.
- `/clear` cada vez que cambiás de tarea. El contexto viejo se cobra en cada mensaje que sigue.

## Cómo medir si ahorra

1. `/usage` muestra las barras del plan, qué porcentaje del uso reciente explica cada cosa (skills, subagentes, MCP, un CLAUDE.md pesado) con una recomendación por fila (la tecla `f` aplica las que puede), y la línea `Prompt cache (main)` con el porcentaje de caché aprovechada: la meta es más de 85 %. Ojo: el porcentaje de cada fila dice a qué parte del uso aplica, no cuánto ahorra. `/context` muestra qué ocupa el contexto ahora.
2. Durante una semana, anotá en una planilla: fecha, tarea, pedido original, pedido mejorado (sí o no), modelo, barra de `/usage` antes y después, y si salió a la primera.
3. Compará tareas parecidas con y sin `/prompt`. Lo que importa son dos números: consumo por tarea terminada e idas y vueltas por tarea.
4. Si querés el detalle en tokens por sesión, `npx ccusage@latest daily --breakdown` (github.com/ccusage/ccusage, MIT) lee los transcriptos locales y muestra tokens por día y por modelo, y `blocks` muestra cuánto de cada ventana de 5 h se comió cada tarea. Los dólares que calcula son a precio de API, no lo que paga la suscripción: lo que importa es el porcentaje del límite.

## Lo que no hace todavía, y los pasos que siguen

- **Paso 2, hecho el 08/11:** el programa externo que recibe tu pedido, lo mejora (Haiku por API si hay clave, reglas si no) y puede llamar a `claude -p` con el prompt mejorado: [paso2/](paso2/LEEME.md).
- **Paso 3, hecho el 08/11:** `paso3/medir_tokens.py` lee los transcriptos locales (`%USERPROFILE%\.claude\projects`) y saca tokens, llamadas y dólares de API por sesión y por tarea, con la tabla "con prompter vs sin prompter" y un CSV para Excel: [paso3/](paso3/LEEME.md). Hasta que uses `/prompt` un tiempo, la columna "con prompter" sale vacía.
- Las reglas se ajustan con el uso. Si Claude pregunta de más, bajá el umbral de 12 palabras en el hook. Si lee de más, sumá una regla con los directorios que no debe tocar.
