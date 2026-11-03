# 0014 — Restricciones de Postgres fuera del alcance de Prisma

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

Varias reglas de §4 y §5 solo se pueden expresar con features de Postgres que
`schema.prisma` no soporta:

- **Índices únicos parciales**: "sin duplicados entre las alarmas **activas**", "un solo
  pairing **pendiente**".
- **CHECK**: rango del bitmask de días, ancla obligatoria en `every_other_day`, formato
  `PB-XXXXXX` del código, etiqueta no vacía, coherencia de `missed_source`.

Si se dejan solo en el dominio, cualquier escritura que no pase por el repositorio las
saltea. Si se ponen en el SQL de la migración, Prisma no las conoce y `prisma migrate dev`
puede generar una migración que las borre, sin que nadie se entere.

## Decisión

Van en el SQL de la migración, al final y en un bloque comentado, **y están cubiertas por
tests de integración**:

- `tests/integration/schema.test.ts` verifica el comportamiento de cada una (que la
  violación efectivamente falle) y además que el índice y el CHECK sigan existiendo en
  `pg_indexes` y `pg_constraint`.
- `tests/integration/drift.test.ts` verifica lo contrario: que todo lo que declara
  `schema.prisma` exista de verdad en la base, así un modelo o un campo nuevo sin migración
  rompe CI.

No se usa `prisma migrate diff --exit-code` como guardia en CI: siempre reportaría
diferencias, justamente por estos objetos, y un check que falla siempre no es un check.

## Consecuencias

- **Al correr `npm run db:migrate` hay que leer el SQL que genera Prisma.** Si trae
  `DROP INDEX` o `DROP CONSTRAINT` sobre alguno de estos objetos, hay que sacarlo a mano y
  volver a agregarlos al final de la migración nueva. Está en el runbook.
- Si alguien igual los borra, los tests de integración se ponen en rojo en CI. Esa es la
  red, y es la razón por la que estos tests no son opcionales.
