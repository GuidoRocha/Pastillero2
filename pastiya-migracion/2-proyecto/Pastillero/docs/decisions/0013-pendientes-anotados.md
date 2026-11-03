# 0013 — Pendientes conocidos de la spec

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

Cosas que la spec deja abiertas y que no bloquean la etapa 0. Se anotan acá para que no se
pierdan y para que la etapa que las toque llegue con la decisión ya identificada.

## 1. `dedupe_key` de `welcome` y `consent` — etapa 3

§8 define `dedupe_key = ${kind}:${occurrence_id ?? device_id}:${link_id}`. `welcome` y
`consent` no tienen ocurrencia, así que la clave queda fija por device y link: si alguien
se desvincula y vuelve, o si cambia el texto de consentimiento y hay que pedirlo de nuevo,
el outbox lo considera duplicado y no lo manda.

Camino propuesto: incluir la versión del texto de consentimiento en la clave
(`consent:${device_id}:${link_id}:${optin_text_version}`). Decidir al implementar el
pairing.

## 2. Zona horaria de la "fecha del día" en el dedupe diario — etapa 2

§8 dice que `device_down` y `battery_low` llevan "la fecha del día" en el `dedupe_key`,
sin aclarar en qué zona. Se usará `device.tz`: el límite del día tiene que coincidir con
el día de la persona, no con UTC, o un aviso de pilas de las 22:00 se duplicaría a la
medianoche UTC.

## 3. `LLM_MODEL` sin valor concreto — etapa 3

§16 pone como default "Flash-Lite vigente", que no es un identificador de modelo. `config.ts`
exige `LLM_MODEL` explícito cuando el proveedor no es `fake`, sin default. El id exacto se
fija al implementar el adapter, se anota en §16 y se revisa cuando el proveedor lo cambie.

## 4. Conjunto de pasos de `conversation_state.step` — etapa 3

§4 tiene la columna pero no enumera los valores. Es `VARCHAR(32)` con default `idle`; el
conjunto válido lo fija el dominio cuando exista el slot filling. Pasarlo a enum después es
una migración chica y siempre se puede hacer.
