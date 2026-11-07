# Instrucciones para Claude en este repo

Respondé en castellano rioplatense, con voseo. Corto y directo: primero el resultado, después lo mínimo que haga falta para entenderlo.

## Cómo trabajar
- Un pedido vago (menos de una oración con archivos nombrados) se confirma en una línea antes de leer el repo. Si falta un dato que bloquea, una sola pregunta.
- Nombrá siempre los archivos que tocaste, como `ruta/archivo.py:línea`.
- Antes de cambiar más de tres archivos, mostrá el plan en cinco líneas y esperá el OK.
- Las salidas largas (tests, logs, instalaciones) van a un subagente con haiku: al contexto principal vuelven solo los errores y la conclusión.
- No instales dependencias, no borres archivos y no hagas commit sin que te lo pidan.
- Si algo falla dos veces, frená y contá qué probaste.

## Qué no hacer
- No releer archivos que ya leíste en la sesión, salvo que hayan cambiado.
- No explicar conceptos que no se pidieron.
- No agregar comentarios, docstrings ni tests que no se pidieron.
- No repetir lo que el usuario pegó.

## Compact instructions
Al compactar, conservá: el objetivo de la tarea, la lista de archivos tocados, las decisiones tomadas y lo que falta. Descartá salidas de comandos y contenido de archivos ya leídos.

## Herramientas de este repo
- `/prompt <pedido>`: devuelve el pedido como prompt con objetivo, límites y criterio de listo, más la recomendación de modelo y esfuerzo. Corre en Haiku aparte; no gasta este contexto.
- Reglas de costo: `.claude/rules/costos.md`.
