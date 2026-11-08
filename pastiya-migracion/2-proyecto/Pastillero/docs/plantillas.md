# Plantillas de WhatsApp

Registro operativo de las plantillas de la Cloud API (spec §8, [ADR 0022](decisions/0022-whatsapp-cloud-api.md)).
Todas: categoría **UTILITY**, idioma **`es_AR`**, sin encabezado ni pie, texto estrictamente
operativo. Los cuerpos viven en `src/texts/es-AR.ts` (`texts.templates`); el orden de las
variables, el ejemplo y los botones en `src/modules/channels/whatsapp/templates.ts`. Este
archivo documenta lo que se registra en Meta; si difiere del código, manda el código y hay
que volver a enviar la plantilla a aprobación.

Comandos (runbook §13):

```bash
npm run wa:templates -- create   # crea por API en la WABA las que falten
npm run wa:templates -- status   # estado de cada una (APPROVED / PENDING / REJECTED / PAUSED)
npm run wa:templates -- check    # exit 1 si falta alguna, no está APPROVED o el cuerpo aprobado difiere del código
node scripts/whatsapp-plantillas.mjs            # sin dependencias: imprime los payloads que se crean (dry-run)
node scripts/whatsapp-plantillas.mjs --enviar   # idem `create`; `--estado` idem `status`, con el motivo de rechazo
```

La puesta en marcha completa (cuenta de Meta, número, token, webhook, costos, prueba) está en
[whatsapp-listo-para-usar.md](whatsapp-listo-para-usar.md).

Un test unitario (`tests/unit/whatsapp.test.ts`) exige que cada notificación renderizada para
Telegram/fake sea exactamente la plantilla rellenada: lo que ve una persona es lo mismo por
cualquier canal.

## Reglas que aplica el código al rellenar parámetros

- Parámetros posicionales `{{1}}`, `{{2}}`; una sola línea, sin tabs ni más de 4 espacios
  seguidos (regla de Meta), tope de 128 caracteres con `…` (decisión propia, ADR 0022).
- `message_send_ttl_seconds`: el TTL del intent (spec §8) recortado al rango 30–43200 s.
- Fuera de la ventana de 24 h solo salen plantillas. El consentimiento tiene versión plantilla
  con respuestas rápidas; el resto de los intents sale siempre por plantilla.

## Plantillas

| Intent (spec §8)     | Plantilla                     | Variables                          | TTL   |
| -------------------- | ----------------------------- | ---------------------------------- | ----- |
| `ringing`            | `pastillero_sonando`          | `{{1}}` pastilla, `{{2}}` hora     | 600 s |
| `confirmed`          | `pastillero_confirmada`       | `{{1}}` pastilla, `{{2}}` hora     | 12 h  |
| `missed`             | `pastillero_no_confirmada`    | `{{1}}` pastilla, `{{2}}` hora     | 12 h  |
| `late_confirmed`     | `pastillero_confirmada_tarde` | `{{1}}` pastilla, `{{2}}` hora     | 12 h  |
| `local_change`       | `pastillero_cambio_local`     | `{{1}}` lista de tomas o "ninguno" | 12 h  |
| `device_unreachable` | `pastillero_sin_noticias`     | `{{1}}` pastilla, `{{2}}` hora     | 12 h  |
| `device_down`        | `pastillero_sin_conexion`     | `{{1}}` horas sin conexión         | 12 h  |
| `device_back`        | `pastillero_volvio`           | —                                  | 12 h  |
| `battery_low`        | `pastillero_pilas`            | —                                  | 12 h  |
| `optout_notice`      | `pastillero_baja_titular`     | —                                  | 12 h  |
| `consent`            | `pastillero_consentimiento`   | — (botones Acepto / No acepto)     | 12 h  |

### `pastillero_sonando`

- Texto: `Está sonando el pastillero: {{1}}, {{2}}. Cuando la tomes, apretá el botón.`
- Ejemplo enviado a aprobación: `la rosa`, `08:00`.

### `pastillero_confirmada`

- Texto: `Listo: tomó {{1}} de las {{2}}.`
- Ejemplo: `la rosa`, `08:00`.

### `pastillero_no_confirmada`

- Texto: `Ojo: no confirmó {{1}} de las {{2}}. El pastillero sigue sonando.`
- Ejemplo: `la rosa`, `08:00`.

### `pastillero_confirmada_tarde`

- Texto: `Al final la tomó: {{1}} de las {{2}}, un rato tarde.`
- Ejemplo: `la rosa`, `08:00`.

### `pastillero_cambio_local`

- Texto: `Cambiaron los recordatorios desde el pastillero. Ahora suena: {{1}}.`
- `{{1}}`: lista "HH:MM pastilla" separada por comas, o `ninguno`. Se recorta a 128
  caracteres.
- Ejemplo: `08:00 rosa, 20:00 blanca`.

### `pastillero_sin_noticias`

- Texto: `No tuvimos noticias del pastillero a la hora de {{1}} ({{2}}). Puede estar sin Wi-Fi: igual suena solo.`
- Ejemplo: `la rosa`, `08:00`.

### `pastillero_sin_conexion`

- Texto: `El pastillero no se conecta hace {{1}} horas. Fijate que tenga Wi-Fi y pilas. Igual suena solo.`
- Ejemplo: `3`.

### `pastillero_volvio`

- Texto: `El pastillero volvió a conectarse.`

### `pastillero_pilas`

- Texto: `Las pilas del pastillero están por acabarse. Cambialas cuanto antes.`

### `pastillero_baja_titular`

- Texto: `La persona que toma las pastillas pidió no recibir más avisos del pastillero. Vos los seguís recibiendo.`

### `pastillero_consentimiento`

- Texto: igual a `texts.bot.consent` (aviso de datos con "¿Aceptás?" al final; dos párrafos).
- Botones de respuesta rápida: `Acepto`, `No acepto`. Al mandarla, cada botón lleva como
  payload el id interno (`consent:yes` / `consent:no`, `BUTTON.consentAccept` /
  `BUTTON.consentReject` en `src/modules/conversation/types.ts`), que el webhook devuelve en
  `button.payload`: es el mismo `button_press` que el mensaje interactivo dentro de ventana.
- Se usa solo cuando el consentimiento sale fuera de la ventana de 24 h (por ejemplo, la
  persona mandó el código, apretó el botón del pastillero al día siguiente).

## Cambiar un texto

1. Editar `texts.templates` (y el texto de notificación correspondiente) en `src/texts/es-AR.ts`;
   `npm test` falla si dejan de coincidir.
2. Meta no permite editar el cuerpo de una plantilla aprobada sin volver a revisión: crear
   una versión nueva con sufijo (`pastillero_sonando_v2`), actualizar `TEMPLATE_NAMES`
   en `src/modules/notifications/routing.ts` y `WHATSAPP_TEMPLATES`, `create`, esperar
   `APPROVED`, desplegar. Recién después borrar la vieja desde el panel.
3. `npm run wa:templates -- check` en verde antes de cerrar.
