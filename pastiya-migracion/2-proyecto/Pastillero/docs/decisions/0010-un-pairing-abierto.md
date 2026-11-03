# 0010 — Un solo pairing abierto por pastillero y por contacto

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

La vinculación (§9) se confirma con un `button_press` del pastillero. Si un mismo
pastillero tuviera dos pairings pendientes, ese evento no sabría cuál confirmar: el botón
no lleva información de quién lo está esperando.

## Decisión

Dos índices únicos parciales:

- `pairing_pending_device_key`: único por `device_id` donde `status = 'pending'`.
- `pairing_pending_contact_key`: único por (`channel`, `external_id`) donde
  `status = 'pending'`.

Cuando llega un segundo pedido de vinculación para un pastillero que ya tiene uno abierto:
si el anterior venció, se marca `expired` y se crea el nuevo; si sigue vigente, el bot
avisa que hay una vinculación en curso y que espere a que venza (10 minutos).

## Consecuencias

- El `button_press` tiene siempre un solo candidato.
- El job que vence pairings tiene que correr, o el segundo intento queda bloqueado hasta
  que alguien lo destrabe. La comprobación de vencimiento se hace también en el momento
  de crear el pairing, no solo por job.
