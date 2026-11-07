---
name: jurado
description: Tres perspectivas en paralelo (pragmática, escéptica, rigurosa) con Haiku y un juez con Opus que puntúa, elige y sintetiza. Para decisiones, revisiones e investigación, no para preguntas simples.
argument-hint: [la pregunta o la decisión]
disable-model-invocation: true
---

Pregunta del usuario:
$ARGUMENTS

Hacé esto, en orden, sin agregar análisis propio:

1. Lanzá EN PARALELO tres subagentes con `model: haiku`, cada uno con la pregunta completa y una sola de estas lentes, sin que el subagente diga cuál es:
   - Pragmático: lo más simple que funciona, con pasos concretos.
   - Escéptico: qué puede fallar, qué supuestos ocultos tiene la pregunta, qué cambiaría la respuesta.
   - Riguroso: corrección, casos borde, números y fuentes cuando apliquen.
   Cada uno devuelve solo su respuesta, de no más de 300 palabras, en castellano rioplatense.

2. Cuando terminen, lanzá un cuarto subagente con `model: opus` como juez. Pasale las tres respuestas como A, B y C en un orden distinto del que llegaron (rotá según la longitud de la pregunta), sin decir qué lente usó cada una, y pedile:
   - puntaje de 1 a 10 en corrección, completitud y claridad para cada una, con una línea de justificación por respuesta;
   - cuál elige y por qué;
   - una respuesta final que combine lo mejor de las tres, de no más de 400 palabras.

3. Mostrá al usuario solo dos cosas: la tabla de puntajes con las justificaciones y la respuesta final. Nada más.

Si un subagente falla, seguí con los que quedaron y decilo en una línea.
