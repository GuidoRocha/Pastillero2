# Jurado de agentes: varias respuestas, un juez

Para Adriel, 07/11/2026. Lo que viste en redes como "un jurado que discute" junta cuatro ideas de la investigación en IA, y en Claude Code se puede armar en una tarde. Acá va qué es, qué prueba hay de que sirve, cuánto cuesta, y dos formas de tenerlo en tu cuenta: una skill `/jurado` que anda en cualquier plan, y un workflow para cuando tengas Max.

## Qué es, con nombre y apellido

- **Debate entre agentes:** varias copias del modelo responden, ven las respuestas de las otras y corrigen la suya (Du y otros, 2023).
- **El modelo como juez:** un modelo puntúa o elige entre respuestas (Zheng y otros, 2023; coincide con jueces humanos más del 80 % de las veces, igual que los humanos entre sí).
- **Mezcla de agentes:** capas de "proponentes" y un "agregador" que sintetiza (Together AI, 2024).
- **Consejo:** la versión viral, `llm-council` de Karpathy (26.300 estrellas): varios modelos responden, se revisan entre sí sin saber quién escribió qué, y un presidente redacta la final.

Anthropic lo llama "judge panel" y "adversarial verify", y es lo que usé para hacer tu plan de PastiYa y estas investigaciones: cada informe lo revisó un segundo agente con la orden de refutarlo.

## Qué prueba hay de que sirve, y dónde no

- A favor: con 3 agentes y 2 rondas, un modelo de 2023 pasó de 77 % a 85 % en problemas de matemática escolar; el sistema multiagente de Anthropic para investigación rindió 90 % mejor que un solo Opus 4 en su prueba interna, y el gasto de tokens explica el 80 % de esa mejora.
- En contra: varios trabajos de 2024 y 2025 (algunos todavía sin revisión por pares) encuentran que **votar entre tres respuestas explica casi toda la ganancia** que se le atribuye al debate, que debatir puede empeorar si mezclás un agente flojo con otros buenos, y que el juez tiene sesgos: prefiere la respuesta más larga, la primera que lee y la que escribió él mismo.
- Conclusión práctica: **paga en decisiones de diseño, revisión de código, detección de errores e investigación con fuentes.** Para una cuenta o una respuesta única, votar rinde casi igual y cuesta menos. Para código de rutina, un solo agente.

## Cuánto cuesta

Todo lo multiagente sale de tu cupo de uso en Claude Code, no de dólares. Referencias: un agente gasta unas 4 veces lo que un chat; un sistema multiagente, unas 15 veces; los "agent teams" de Claude Code en modo plan, unas 7 veces una sesión normal (vienen apagados).

Por API, con precios verificados el 07/11/2026 (Opus 5.5 USD 4 y 20 por millón de tokens de entrada y salida; Haiku 5.5 USD 0,10 y 0,50) y suponiendo 2.000 tokens de entrada y 1.500 de salida por respuesta:

| Configuración | Costo por consulta | Veces una respuesta sola de Opus | Consultas por mes con USD 100 de créditos |
| --- | --- | --- | --- |
| Una respuesta sola, Opus | USD 0,038 | 1 | 2.600 |
| 3 perspectivas en Opus + juez Opus | USD 0,17 | 4,5 | 590 |
| **3 perspectivas en Haiku + juez Opus** | **USD 0,06** | **1,5** | **1.700** |

El pensamiento se cobra como salida y en los modelos 5.5 no se apaga, así que la salida real puede ser el doble: contá la mitad de las consultas. En Claude Code cada subagente carga además el prompt del sistema, las herramientas y el CLAUDE.md: una corrida de `/jurado` gasta bastante más de lo que dice la tabla. Por eso: **usalo cuando la primera respuesta te dejó dudas, no en cada pregunta.**

## Reglas para que valga la pena

1. Perspectivas distintas de verdad (pragmático, escéptico, riguroso), no tres copias.
2. Las perspectivas en Haiku o Sonnet; el juez en Opus, de otra familia que los generadores si podés, para evitar que se prefiera a sí mismo.
3. Respuestas anónimas (A, B, C) y en orden rotado, porque el juez prefiere la primera que lee.
4. Una sola ronda. Las rondas extra son lo que dispara el costo y casi no suman.
5. Pedí al juez puntajes por criterio y una línea de justificación: es lo que te deja aprender de qué falló.

## Cómo instalarlo

**Opción A, skill `/jurado` (cualquier plan).** Copiá `para-copiar/.claude/skills/jurado/SKILL.md` a `~/.claude/skills/jurado/`. Después, `/jurado ¿conviene cobrar el Jarvis por abono o por uso?`. Claude lanza tres subagentes con Haiku en paralelo y un cuarto con Opus que juzga.

**Opción B, workflow (Max, o Pro con workflows activados en `/config`).** Copiá `para-copiar/.claude/workflows/jurado.js` a `~/.claude/workflows/` y pedile a Claude: "corré el workflow jurado con esta pregunta: …". Son 4 agentes, entra en el tamaño chico. En `/workflows` ves el gasto de cada agente.

Las dos opciones muestran la tabla de puntajes y la respuesta final. Si una perspectiva falla, el juez trabaja con las que quedaron.

## Qué medir antes de creerle

Hacé una prueba con 10 preguntas reales tuyas: respondelas con Opus solo y con el jurado, anotá cuál quedó mejor y cuánto cupo gastó cada una (`/usage`). Si el jurado no gana en al menos 6 de 10, no lo uses por defecto. Ningún trabajo publicado probó la mezcla "tres Haiku y un juez Opus"; es la más barata, no la más probada.
