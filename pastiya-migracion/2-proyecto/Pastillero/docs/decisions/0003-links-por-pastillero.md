# 0003 — Un link por rol, límite en el dominio

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

§4 dice "máximo 2 links por device (uno por rol)" y §16 expone
`MAX_LINKS_PER_DEVICE` con default 2. Un índice único `(device_id, role)` en la base
dejaría el límite clavado en 2 sin importar la variable; no ponerlo permite dos titulares.

## Decisión

- En la base: único `(channel, external_id)`. Un contacto no puede estar vinculado dos
  veces en el mismo canal.
- En el dominio: un solo `primary`, un solo `caregiver` y un total ≤ `MAX_LINKS_PER_DEVICE`.
- `MAX_LINKS_PER_DEVICE` se valida entre 1 y 2 en `config.ts`: con los roles actuales no
  hay forma de que un tercer link tenga un rol propio, así que un valor mayor sería mentira.

Los roles se llaman `primary` y `caregiver` (CLAUDE.md: identificadores en inglés); los
textos que ve la persona dicen "titular" y "cuidador".

## Consecuencias

- **Limitación conocida, aceptada por ahora**: un mismo número no puede vincularse a dos
  pastilleros (el caso del cuidador con dos padres). El único `(channel, external_id)` lo
  impide. Resolverlo pide repensar el ruteo de la conversación: al escribir "sacá la de la
  tarde" habría que saber de qué pastillero habla. Queda fuera del alcance actual.
- La regla de roles no está en la base: si se escribe un link sin pasar por el repositorio,
  nada la protege. Por eso toda escritura sobre `channel_link` va por el dominio y queda
  en `audit_log`.
