# Reglas para trabajar en este repo

Fuente de verdad: `docs/cuaderno/09-contexto.md`. Para pasos físicos (soldar, cortar, mover cables) manda `docs/cuaderno/08-plan-de-rearmado.md`. El resumen de reglas completo está en la sección 2.3 de `09-contexto.md`.

- Responder siempre en español rioplatense, con voseo. También en mensajes cortos y en tandas largas o técnicas.
- El dueño no es experto en electrónica: instrucciones de principiante. No tiene multímetro.
- No quiere desoldar. Ofrecer siempre lo menos invasivo y pedir su OK explícito antes de cualquier paso que desuelde.
- Marcar como "(inferencia)" lo que no está medido. No sobreafirmar.
- Nunca imprimir ni commitear valores del `.env`. Solo nombres de variables.
- Commit y push solo si el dueño lo pide. Preguntar antes de cualquier acción hacia afuera (AWS, BotFather, repos, publicar).
- Firmware: nunca flashear `d1mini`, `d1mini_dev` ni ningún `bench_*` viejo. Siempre `-e bench_diag`. Puerto serie con DTR y RTS en falso.
- Convenciones de código: código, identificadores y commits en inglés (Conventional Commits); documentos y ADRs en español. Un cambio de pinout o de una regla de la spec necesita un ADR.
- `docs/historico/` es solo de consulta: no se edita.
