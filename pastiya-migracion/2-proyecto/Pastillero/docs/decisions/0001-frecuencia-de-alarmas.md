# 0001 — Frecuencia de alarmas: `weekly` y `every_other_day`

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

La spec §5 dice que "día por medio" se guarda como `frequency = dia_por_medio` con una
fecha de anclaje, pero §4 no tiene ni columna `frequency` ni columna para el ancla: la
menciona dentro de `draft`, que es de `conversation_state` y desaparece cuando el borrador
se confirma.

Además, una lista de frecuencias que incluya `diario` y `personalizado` duplica lo que ya
expresa `days_of_week`: "todos los días" es el bitmask 127 y "personalizado" es cualquier
otro bitmask. Dos fuentes de verdad para la misma regla terminan mal.

## Decisión

`alarm` tiene dos columnas nuevas y el enum se reduce a dos valores, en inglés:

- `frequency`: `weekly` (default) manda con `days_of_week`; `every_other_day` manda con
  `anchor_date`.
- `anchor_date` (`DATE`, nullable): obligatoria si y solo si la frecuencia es
  `every_other_day`, con un CHECK que lo garantiza. Con `weekly` tiene que ser `NULL` y
  `days_of_week` tiene que tener al menos un día prendido.

`dia_por_medio` y `personalizado` no existen como valores guardados. El contrato del LLM
(§9) sigue hablando en español y con sus propios valores: el mapeo lo hace el backend.

## Consecuencias

- **"Día por medio" no entra en el contrato del pastillero (§7) todavía.** El firmware
  recibe un bitmask semanal, que no puede expresar un ciclo de dos días. Para soportarlo
  hay que ampliar el contrato con intervalo + fecha ancla. Hasta que eso pase, el bot pide
  días fijos, que es la salida que §5 ya contempla.
- El planner de ocurrencias (etapa 2) ignora `every_other_day` mientras el firmware no lo
  soporte; las columnas están para no tener que migrar después.

## Alternativas descartadas

- **Dejar el ancla en `draft`**: se pierde al confirmar y la alarma queda sin forma de
  materializarse.
- **Enum completo con `diario` y `personalizado`**: dos fuentes de verdad con el bitmask.
- **Posponer las columnas**: obliga a una migración con datos ya cargados.
