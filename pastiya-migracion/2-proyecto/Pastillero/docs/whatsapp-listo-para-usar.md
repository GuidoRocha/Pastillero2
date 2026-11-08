# WhatsApp listo para usar

Guía paso a paso para prender el canal de WhatsApp de PastiYa. Está pensada para alguien que
programa poco: cada paso dice dónde hacer clic, qué anotar y qué variable del `.env` llenar.
Nunca pongas valores reales en este archivo ni en el repo: solo en el `.env` de la PC que corre
el servidor.

**Estado al 08/11/2026:** el código del canal ya está escrito y probado con pruebas unitarias y
de integración contra un servidor que imita a Meta (`tests/unit/whatsapp.test.ts`,
`tests/integration/whatsapp-webhook.test.ts`). Lo que falta no es código: es la cuenta en Meta,
el número y la aprobación de las plantillas. Nada de esta guía se ejecutó contra Meta todavía.

Si algo de acá choca con el runbook §13 o con `docs/plantillas.md`, manda el código. Los
nombres de los menús de Meta cambian seguido: buscá por la palabra clave entre paréntesis.

## Resumen en una pantalla

| Paso | Qué                                           | Dónde                                            | Cuánto tarda                      |
| ---- | --------------------------------------------- | ------------------------------------------------ | --------------------------------- |
| 1    | Cuenta de empresa en Meta y verificarla       | business.facebook.com                            | 1 h de clics + 2 días a 2 semanas |
| 2    | App de desarrollador + cuenta de WhatsApp     | developers.facebook.com                          | 30 min                            |
| 3    | Agregar tu número (chip propio)               | Panel de la app, WhatsApp > API Setup            | 15 min + revisión del nombre      |
| 4    | Token permanente (usuario del sistema)        | business.facebook.com > Configuración > Usuarios | 15 min                            |
| 5    | App secret y verify token                     | Panel de la app > Configuración > Básica         | 5 min                             |
| 6    | Variables en el `.env`                        | La PC del servidor                               | 10 min                            |
| 7    | Webhook                                       | Panel de la app > WhatsApp > Configuration       | 15 min                            |
| 8    | Cargar las 11 plantillas y esperar aprobación | `node scripts/whatsapp-plantillas.mjs --enviar`  | 5 min + minutos a 24 h            |
| 9    | Probar con el número de prueba                | `npm run wa:send-test` y el simulador            | 1 h                               |
| 10   | Pasar al número real                          | Cambiar dos variables y repetir la prueba        | 30 min                            |

## 0. Qué vas a necesitar

- Una cuenta personal de Facebook. Meta la pide para entrar a todo lo demás.
- Datos de la actividad: nombre o razón social, CUIT, domicilio, y algo público que la respalde
  (página web, perfil de Instagram o Facebook de PastiYa). Para la verificación, un documento:
  constancia de inscripción en ARCA (ex AFIP), o una factura de servicio a ese nombre.
- Un chip (línea) propio que **no esté usando WhatsApp**. Si la línea tiene WhatsApp, hay que
  borrar esa cuenta desde la app primero (Ajustes > Cuenta > Eliminar cuenta). La línea tiene
  que poder recibir un SMS o una llamada una sola vez, para el código.
- Una tarjeta (débito o crédito) para cargar como método de pago. Recién hace falta cuando pasás
  al número real; con el número de prueba no se paga nada.
- El servidor corriendo con una URL pública `https://` (Cloudflare Tunnel, runbook §5) cargada
  en `PUBLIC_BASE_URL`. Meta exige HTTPS con certificado válido; el túnel ya lo da.
- Node 22 y este repo en la PC del servidor.
- Un gestor de contraseñas para guardar el token, el app secret y el PIN de dos pasos. Nunca en
  el repo, nunca en un chat.

## 1. Cuenta de empresa en Meta y verificación

1. Entrá a `business.facebook.com` con tu Facebook personal.
2. Creá un **portfolio de empresa** ("Crear cuenta" / "Create business portfolio"). Nombre:
   PastiYa. Tu nombre y un mail que leas.
3. Verificá la empresa: **Configuración del negocio > Centro de seguridad > Verificación de la
   empresa** ("Business verification"). Te va a pedir: nombre legal, domicilio, teléfono, sitio
   web o perfil, y un documento. Subí la constancia de ARCA o una factura de servicio. Meta
   contesta entre dos días y dos semanas.
4. Mientras tanto podés seguir con todos los pasos siguientes usando el **número de prueba**.

¿Para qué sirve verificar? Para que el nombre "PastiYa" aparezca en los chats de la gente en vez
del número, y para levantar el límite de mensajes iniciados por la empresa. Sin verificar, Meta
limita cuántas conversaciones nuevas podés iniciar por día (cuando se escribió esta guía eran
250 cada 24 h; confirmalo en el panel, en "Límites de mensajes"). Para una o dos familias por
mes ese límite sobra, así que la verificación no te frena para empezar.

## 2. App de desarrollador y cuenta de WhatsApp Business (WABA)

1. Entrá a `developers.facebook.com` > **Mis apps > Crear app**.
2. Caso de uso: "Otro" y tipo **Empresa** ("Business"). Nombre: `pastiya-backend`. Asociala al
   portfolio del paso 1.
3. En el tablero de la app, buscá **WhatsApp** y tocá "Configurar" ("Set up"). Eso crea solo
   una **cuenta de WhatsApp Business** (WABA) de prueba y un **número de prueba**.
4. Abrí **WhatsApp > API Setup** ("Configuración de la API"). Anotá, para el `.env`:
   - "Phone number ID" del número de prueba → `META_PHONE_NUMBER_ID`.
   - "WhatsApp Business Account ID" → `META_WABA_ID`.
   - El token temporal que muestra **sirve solo 24 horas**: no lo uses para el servidor. El
     permanente se hace en el paso 4.
5. En la misma pantalla, en "To" ("Para"), agregá tu celular como destinatario de prueba. Te
   llega un código por WhatsApp, lo ponés y queda permitido. Se pueden cargar hasta 5 números.
6. Mandá el `hello_world` que ofrece el panel. Si te llega al celular, la cuenta funciona.

## 3. Agregar tu número (chip propio)

Esto podés hacerlo ahora o después de probar con el número de prueba (paso 9).

1. **WhatsApp > API Setup > "Add phone number"** ("Agregar número de teléfono").
2. Nombre para mostrar ("Display name"): `PastiYa`. Meta lo revisa: tiene que tener que ver con
   la empresa y no puede ser genérico. Categoría: salud o servicios. Descripción corta: "Avisos
   del pastillero PastiYa".
3. Zona horaria: Buenos Aires. Número: el del chip, con +54.
4. Verificación: elegí SMS o llamada; poné el código.
5. Te va a pedir activar la **verificación en dos pasos** (PIN de 6 dígitos). Elegí uno y
   guardalo en el gestor de contraseñas. Sin ese PIN no se puede volver a registrar el número.
6. Anotá el nuevo "Phone number ID". Cuando pases al número real, va en `META_PHONE_NUMBER_ID`
   en lugar del de prueba. La WABA es la misma, así que `META_WABA_ID` no cambia y las plantillas
   aprobadas sirven para los dos números.
7. Método de pago: **WhatsApp Manager > Configuración de la cuenta > Métodos de pago**
   ("Payment methods"). Cargá la tarjeta. Sin esto el número real no manda plantillas.

Ojo: mientras el número esté registrado en la Cloud API no se puede usar en la app de WhatsApp
del celular. Es uno u otro.

## 4. Token permanente (usuario del sistema)

El servidor necesita un token que no venza. Se hace con un "usuario del sistema":

1. `business.facebook.com` > **Configuración del negocio > Usuarios > Usuarios del sistema**
   ("System users") > **Agregar**. Nombre: `pastiya-backend`. Rol: **Administrador**.
2. Con el usuario creado, **Asignar activos** ("Assign assets"):
   - Apps → la app `pastiya-backend` → "Control total" / "Administrar app".
   - Cuentas de WhatsApp → la WABA → "Control total".
3. **Generar token nuevo** ("Generate new token"): elegí la app, vencimiento **Nunca** ("Never"),
   y marcá exactamente estos dos permisos:
   - `whatsapp_business_messaging` (mandar y recibir mensajes)
   - `whatsapp_business_management` (crear plantillas, suscribir el webhook)
4. Copiá el token al gestor de contraseñas y al `.env` como `META_ACCESS_TOKEN`. **Se muestra
   una sola vez.** Si lo perdés, generás otro y revocás el viejo.

El código nunca escribe el token en los logs ni en los errores (`adapter.ts`, prueba "el token no
aparece en los mensajes de error").

## 5. App secret y verify token

- **App secret**: panel de la app > **Configuración de la app > Básica** ("App settings >
  Basic") > "Clave secreta de la app" > Mostrar. Va al `.env` como `META_APP_SECRET`. Con este
  secreto el servidor comprueba que cada webhook lo mandó Meta y no otro.
- **Verify token**: lo inventás vos. Una cadena larga al azar, por ejemplo la salida de
  `openssl rand -hex 16`. Va al `.env` como `META_VERIFY_TOKEN` y, en el paso 7, se pega igual
  en el panel de Meta.
- **Versión de la Graph API**: en API Setup, los ejemplos de `curl` muestran la versión
  (`https://graph.facebook.com/v23.0/...`). Esa va en `META_GRAPH_VERSION`, con la forma exacta
  `vNN.N` (`src/config.ts` la valida, líneas 96-100; `v23` sin punto no arranca).

## 6. Variables del `.env`

Todas las lee `src/config.ts`. Con `CHANNEL=whatsapp` las seis `META_*` son obligatorias
(`src/config.ts`, líneas 158-164): si falta una, el proceso no levanta y dice cuál. Solo
nombres acá; los valores van en el `.env` de la PC del servidor.

| Variable               | De dónde sale                               | Quién la usa                                                        |
| ---------------------- | ------------------------------------------- | ------------------------------------------------------------------- |
| `CHANNEL`              | `whatsapp`                                  | Canal activo para vincular gente nueva                              |
| `META_PHONE_NUMBER_ID` | API Setup > Phone number ID (prueba o real) | Envíos (`/{id}/messages`) y filtro del webhook                      |
| `META_WABA_ID`         | API Setup > WhatsApp Business Account ID    | Plantillas y suscripción del webhook (`wa:templates`, `wa:webhook`) |
| `META_ACCESS_TOKEN`    | Paso 4, token del usuario del sistema       | `Authorization: Bearer` en toda llamada a la Graph API              |
| `META_APP_SECRET`      | Paso 5, Configuración > Básica              | Firma `X-Hub-Signature-256` del webhook (`signature.ts`)            |
| `META_VERIFY_TOKEN`    | Lo inventás vos (paso 5)                    | `GET /webhooks/whatsapp` (`routes.ts`, línea 62)                    |
| `META_GRAPH_VERSION`   | La del panel, forma `vNN.N`                 | Prefijo de todas las URLs de la Graph API                           |
| `PUBLIC_BASE_URL`      | URL pública del túnel (runbook §5)          | Para armar la URL del webhook                                       |

Dos detalles del código:

- El adapter de WhatsApp se arma si están `META_PHONE_NUMBER_ID`, `META_ACCESS_TOKEN` y
  `META_GRAPH_VERSION` (`src/modules/channels/registry.ts`, líneas 35-51), aunque `CHANNEL` sea
  `telegram`. Así, los vínculos viejos de Telegram se siguen atendiendo con `CHANNEL=whatsapp`
  si también está `TELEGRAM_BOT_TOKEN`.
- Las alertas de operación (`OPS_ALERT_CHANNEL`) solo aceptan `telegram` o `fake`
  (`src/config.ts`, líneas 77-78): WhatsApp exigiría una plantilla más. Si querés alertas,
  dejá un bot de Telegram para eso.

`.env.example`, sección 2, tiene las mismas variables con comentarios.

## 7. Webhook

### Qué expone el servidor

`src/modules/channels/whatsapp/routes.ts` registra dos rutas, siempre que el servidor arranque
con el módulo de entrada (lo hace `src/server.ts`):

- `GET /webhooks/whatsapp` (línea 61): la verificación de Meta. Meta manda
  `hub.mode=subscribe`, `hub.verify_token=<tu token>` y `hub.challenge=<número>`. Si el token
  coincide con `META_VERIFY_TOKEN`, el servidor devuelve el `hub.challenge` tal cual, en
  `text/plain`, con 200. Si no, 403 y en el log: `verificacion del webhook de WhatsApp rechazada`.
- `POST /webhooks/whatsapp` (línea 76): los mensajes y los estados de entrega. Meta firma el
  cuerpo crudo con tu `META_APP_SECRET` (HMAC-SHA256) y lo manda en el header
  `X-Hub-Signature-256: sha256=<hex>`. El servidor recalcula la firma sobre los bytes exactos
  (`signature.ts`, líneas 16-26, comparación en tiempo constante). Si falta o no coincide:
  401, log `webhook de WhatsApp con firma invalida` y métrica `webhooks.whatsapp_bad_signature`.
  Un webhook de otro `phone_number_id` se ignora con 200. Hay un tope de 300 pedidos por minuto
  por IP (`src/shared/rate-limit.ts`, línea 17) y 256 KiB de cuerpo.

La URL completa es `PUBLIC_BASE_URL` + `/webhooks/whatsapp`. `npm run wa:webhook -- status` la
imprime armada.

### Pasos en el panel

1. Servidor arriba con el `.env` completo y el túnel andando (`curl https://<tu dominio>/health` → 200).
2. Panel de la app > **WhatsApp > Configuration** ("Configuración") > Webhook > **Editar**.
   - Callback URL: `https://<tu dominio>/webhooks/whatsapp`
   - Verify token: el mismo valor que `META_VERIFY_TOKEN`
   - **Verificar y guardar**. Meta hace el `GET` en el acto. Si falla, mirá el log del servidor.
3. En la misma pantalla, **Administrar** ("Manage") los campos del webhook y suscribite a
   **`messages`**. Es el único campo que el código procesa (mensajes entrantes y estados
   `sent/delivered/read/failed` vienen los dos por ahí).
4. En la PC del servidor: `npm run wa:webhook -- subscribe`. Eso suscribe **la app a la WABA**
   (`POST /{WABA_ID}/subscribed_apps`). Sin este paso Meta no manda nada aunque el webhook esté
   verificado. `npm run wa:webhook -- status` tiene que listar tu app.
5. Prueba: desde tu celular (permitido en el paso 2.5), escribile `hola` al número. El bot tiene
   que pedirte el código del pastillero. En el log: `webhook de WhatsApp procesado`.

### Probar la firma sin Meta

Sirve para ver que la ruta responde antes de tocar el panel. Un cuerpo vacío válido no guarda
nada y devuelve `{"ok":true}`; sin firma devuelve 401. Es lo mismo que hace la prueba de
integración (`tests/integration/whatsapp-webhook.test.ts`, líneas 227-258).

Corrélo desde la raíz del backend (`pastiya-migracion/2-proyecto/Pastillero`, donde está el
`.env`). Un `.env` no exporta variables a la shell, así que el comando lo carga él mismo con
`process.loadEnvFile` (lo mismo que hace `scripts/whatsapp-plantillas.mjs`); si
`META_APP_SECRET` ya está exportada en la shell, gana la shell. Si no la encuentra, avisa y
`SIG` queda vacía: no sigas con los `curl`, porque los dos darían 401 aunque el servidor esté
bien.

```bash
BODY='{"object":"whatsapp_business_account","entry":[]}'
SIG=$(node -e 'try{process.loadEnvFile(".env")}catch{};const k=process.env.META_APP_SECRET;if(!k){console.error("falta META_APP_SECRET: exportala o corre esto desde la carpeta del .env");process.exit(1)};const c=require("node:crypto");process.stdout.write("sha256="+c.createHmac("sha256",k).update(process.argv[1]).digest("hex"))' "$BODY")
[ -n "$SIG" ] || echo "SIG vacia: no sigas, mira el aviso de arriba" >&2
curl -s -X POST localhost:3000/webhooks/whatsapp -H "content-type: application/json" -H "x-hub-signature-256: $SIG" --data "$BODY"
# -> {"ok":true}
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:3000/webhooks/whatsapp -H "content-type: application/json" --data "$BODY"
# -> 401
```

## 8. Las 11 plantillas

### Por qué hacen falta

WhatsApp solo deja mandar texto libre y botones dentro de las 24 horas siguientes al último
mensaje de la persona ("ventana de servicio"). Los avisos del pastillero (sonó, tomó, no tomó,
se quedó sin Wi-Fi, pilas) llegan en cualquier momento, así que salen siempre como **plantilla**
aprobada por Meta. Las respuestas del bot (cuando la persona le escribe) van como texto y
botones normales, dentro de la ventana.

Reglas que ya cumple el código: categoría `UTILITY`, idioma `es_AR`, nombre en minúsculas con
guion bajo, cuerpo de hasta 1024 caracteres, variables posicionales `{{1}}`, `{{2}}` con un
ejemplo por variable, sin dos variables pegadas. Al rellenar, cada valor va en una sola línea,
sin tabs ni más de 4 espacios seguidos, y se recorta a 128 caracteres (`templates.ts`, línea
17; decisión propia, ADR 0022).

### Cómo cargarlas

Opción A, el script sin dependencias de esta carpeta (lee los textos del código, imprime los
payloads y solo manda si se lo pedís). Los textos los toma de `dist/` si existe y está al día
con `src/`; si no, de `src/texts/es-AR.ts`. La primera línea que imprime, `Origen de los
textos`, dice cuál usó. Si cambiaste textos o plantillas, corré `npm run build` o borrá `dist/`
antes (`dist/` está en `.gitignore`, así que un `git pull` no lo actualiza):

```bash
cd pastiya-migracion/2-proyecto/Pastillero
node scripts/whatsapp-plantillas.mjs            # mira lo que se va a crear; no toca la red
node scripts/whatsapp-plantillas.mjs --enviar   # crea las que falten; pide confirmación
node scripts/whatsapp-plantillas.mjs --estado   # APPROVED / PENDING / REJECTED, con el motivo
```

Lee `META_WABA_ID`, `META_ACCESS_TOKEN` y `META_GRAPH_VERSION` del entorno o del `.env`. Es
idempotente: si una plantilla ya existe en la WABA, la saltea.

Opción B, los scripts de TypeScript que ya tenía el proyecto (hacen lo mismo y además comparan
el texto aprobado con el del código):

```bash
npm run wa:templates -- create
npm run wa:templates -- status
npm run wa:templates -- check    # exit 0 solo si las 11 están APPROVED y coinciden con el código
```

Opción C, a mano: **WhatsApp Manager > Herramientas de la cuenta > Plantillas de mensajes >
Crear plantilla**. Categoría Utilidad, idioma Español (ARG), nombre exacto, cuerpo exacto,
ejemplos exactos. Es más lento y más fácil de errar; usala solo si la API te rechaza algo.

La aprobación suele tardar minutos; Meta dice hasta 24 horas. Mientras una plantilla está
`PENDING`, mandarla da error `132001` y el aviso queda `failed` en la tabla `notification`.

### Qué plantilla sale para qué

| Intent (routing.ts)  | Plantilla                     | Variables                          | TTL   | A quién                                     |
| -------------------- | ----------------------------- | ---------------------------------- | ----- | ------------------------------------------- |
| `ringing`            | `pastillero_sonando`          | `{{1}}` pastilla, `{{2}}` hora     | 600 s | titular, si `notify_ringing`                |
| `confirmed`          | `pastillero_confirmada`       | `{{1}}` pastilla, `{{2}}` hora     | 12 h  | cuidador (o titular), si `notify_confirmed` |
| `missed`             | `pastillero_no_confirmada`    | `{{1}}` pastilla, `{{2}}` hora     | 12 h  | cuidador (o titular)                        |
| `late_confirmed`     | `pastillero_confirmada_tarde` | `{{1}}` pastilla, `{{2}}` hora     | 12 h  | quien recibió el `missed`                   |
| `local_change`       | `pastillero_cambio_local`     | `{{1}}` lista de tomas o `ninguno` | 12 h  | todos                                       |
| `device_unreachable` | `pastillero_sin_noticias`     | `{{1}}` pastilla, `{{2}}` hora     | 12 h  | todos (máximo 1 cada 6 h)                   |
| `device_down`        | `pastillero_sin_conexion`     | `{{1}}` horas sin conexión         | 12 h  | todos (1 por día)                           |
| `device_back`        | `pastillero_volvio`           | —                                  | 12 h  | todos                                       |
| `battery_low`        | `pastillero_pilas`            | —                                  | 12 h  | todos (1 por día)                           |
| `optout_notice`      | `pastillero_baja_titular`     | —                                  | 12 h  | el cuidador                                 |
| consentimiento       | `pastillero_consentimiento`   | — (botones Acepto / No acepto)     | 12 h  | quien se vincula, solo fuera de ventana     |

### Cuerpos y ejemplos, tal cual están en el código

Copiados de `src/texts/es-AR.ts` (`texts.templates`) y `src/modules/channels/whatsapp/templates.ts`.
Si cambian en el código, cambian acá: `node scripts/whatsapp-plantillas.mjs` los imprime desde
`dist/` si existe y está al día; si no, desde `src/texts/es-AR.ts` (la línea `Origen de los
textos` dice cuál usó). Si `dist/` quedó más viejo que `src/`, el script avisa y usa el fuente;
para que `--enviar` y `--estado` usen el compilado, `npm run build` o borrá `dist/`.

1. **`pastillero_sonando`**
   Cuerpo: `Está sonando el pastillero: {{1}}, {{2}}. Cuando la tomes, apretá el botón.`
   Ejemplo: `la rosa`, `08:00`.
2. **`pastillero_confirmada`**
   Cuerpo: `Listo: tomó {{1}} de las {{2}}.`
   Ejemplo: `la rosa`, `08:00`.
3. **`pastillero_no_confirmada`**
   Cuerpo: `Ojo: no confirmó {{1}} de las {{2}}. El pastillero sigue sonando.`
   Ejemplo: `la rosa`, `08:00`.
4. **`pastillero_confirmada_tarde`**
   Cuerpo: `Al final la tomó: {{1}} de las {{2}}, un rato tarde.`
   Ejemplo: `la rosa`, `08:00`.
5. **`pastillero_cambio_local`**
   Cuerpo: `Cambiaron los recordatorios desde el pastillero. Ahora suena: {{1}}.`
   Ejemplo: `08:00 rosa, 20:00 blanca`.
6. **`pastillero_sin_noticias`**
   Cuerpo: `No tuvimos noticias del pastillero a la hora de {{1}} ({{2}}). Puede estar sin Wi-Fi: igual suena solo.`
   Ejemplo: `la rosa`, `08:00`.
7. **`pastillero_sin_conexion`**
   Cuerpo: `El pastillero no se conecta hace {{1}} horas. Fijate que tenga Wi-Fi y pilas. Igual suena solo.`
   Ejemplo: `3`.
8. **`pastillero_volvio`**
   Cuerpo: `El pastillero volvió a conectarse.` Sin variables.
9. **`pastillero_pilas`**
   Cuerpo: `Las pilas del pastillero están por acabarse. Cambialas cuanto antes.` Sin variables.
10. **`pastillero_baja_titular`**
    Cuerpo: `La persona que toma las pastillas pidió no recibir más avisos del pastillero. Vos los seguís recibiendo.` Sin variables.
11. **`pastillero_consentimiento`**
    Cuerpo (dos párrafos, igual a `texts.bot.consent`):
    `Listo, el pastillero es tuyo. Para avisarte cuando suene y cuando se tome cada pastilla necesito guardar tu número, el código del pastillero y los horarios. Son datos de salud: se guardan cifrados, no se comparten con nadie y podés pedir que los borre cuando quieras.`
    (línea en blanco)
    `¿Aceptás?`
    Botones de respuesta rápida: `Acepto`, `No acepto`. Al mandarla, cada botón lleva como
    payload el id interno `consent:yes` / `consent:no` (`src/modules/conversation/types.ts`,
    líneas 174-175), que vuelve en `button.payload` y el bot trata igual que el botón
    interactivo.

### Motivos de rechazo que podés ver

| `rejected_reason`    | Qué significa                                                           | Qué hacer                                                               |
| -------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `INCORRECT_CATEGORY` | Meta cree que no es Utilidad (casi siempre `pastillero_consentimiento`) | Sección 9                                                               |
| `INVALID_FORMAT`     | Variables mal (pegadas, sin ejemplo, numeración salteada)               | No debería pasar: el script valida antes. Mirá la plantilla en el panel |
| Nombre ya existe     | Hay una plantilla con ese nombre en otro idioma o pausada               | Borrala desde el panel o usá un sufijo `_v2` (ver `docs/plantillas.md`) |

## 9. Si Meta reclasifica `pastillero_consentimiento`

Las diez plantillas de avisos son Utilidad sin discusión: informan algo que ya pasó con un
aparato de la persona. La del consentimiento es distinta: pide una acción ("¿Aceptás?") con
botones, y el clasificador de Meta a veces la toma como **Marketing**.

**Qué puede pasar al crearla.** Según la versión de la Graph API y el panel, Meta hace una de
dos cosas: la rechaza con `rejected_reason = INCORRECT_CATEGORY` (lo más común cuando se crea
por API sin `allow_category_change`), o la aprueba pero como `MARKETING`. El código la crea sin
ese parámetro (`templates.ts`, líneas 139-159), así que lo esperable es el rechazo. Si querés
que Meta la acepte igual y le ponga la categoría que decida, el script tiene
`--permitir-cambio-categoria`, que agrega `allow_category_change: true` al payload. La
documentación de terceros no se pone de acuerdo sobre si ese parámetro sigue vigente; si la API
responde `(#100) ... allow_category_change`, sacale la opción.

**Qué cambia si queda como Marketing.**

- Cuesta más: USD 0,0711 por mensaje en vez de USD 0,0299 (sección 10).
- Meta aplica a Marketing límites de frecuencia por persona y la puede pausar si recibe
  bloqueos. Un mensaje de consentimiento a alguien que acaba de darte su número no debería
  generar quejas, pero el riesgo existe.
- `npm run wa:templates -- check` y `node scripts/whatsapp-plantillas.mjs --estado` la marcan
  con error de categoría (`scripts/wa-templates.ts`, línea 49). Es un aviso, no rompe el envío.
- El job diario `ops-report` solo alerta si queda `PAUSED`, `DISABLED` o `REJECTED`, no por la
  categoría.

**Cuánto se usa en la práctica.** Casi nunca. El consentimiento normal sale como mensaje
interactivo con botones dentro de la ventana de 24 h (la persona acaba de mandar el código).
La plantilla se manda solo si el envío con botones falla por ventana cerrada
(`src/modules/notifications/sender.ts`, líneas 138-142): por ejemplo, la persona mandó el
código a la noche y apretó CONFIRMAR en el pastillero al día siguiente. Son unidades por año.

**Opciones, de menos a más trabajo.**

1. Aceptarla como Marketing. Costo despreciable por la frecuencia. Anotalo en
   `docs/plantillas.md` para que el `check` rojo no asuste.
2. Pedir la revisión de categoría: **WhatsApp Manager > Plantillas > (la plantilla) > Editar**,
   elegir Utilidad y volver a enviar. A veces pasa en la segunda revisión.
3. Sacarle los botones. Una plantilla de texto plano que termina en "¿Aceptás?" es más
   claramente Utilidad. El bot ya acepta el consentimiento por texto: `acepto`, `si acepto`,
   `ok acepto` (`src/modules/conversation/reducer.ts`, línea 52 y 523-525). Cambio de código,
   propuesto, no hecho:
   - `src/modules/channels/whatsapp/templates.ts`, líneas 96-105: quitar la propiedad `buttons`
     de `pastillero_consentimiento`. Con eso solo **no alcanza**: el adapter usa primero los
     botones que trae la notificación (`adapter.ts`, línea 172:
     `template.buttons ?? definition.buttons`; `sender.ts`, líneas 129-131, los copia del
     payload, y `service.ts`, líneas 621-624, siempre los carga en el consentimiento). Si la
     plantilla de Meta no tiene botones y el adapter manda dos componentes `quick_reply`, Meta
     rechaza el envío por componentes que no coinciden con la plantilla (familia de errores
     `1320xx`) y el aviso queda `failed`: la persona nunca recibe el pedido de consentimiento.
   - `src/modules/channels/whatsapp/adapter.ts`, línea 172: dejar
     `const buttons = definition.buttons ?? [];`. Es el único lugar que lee `template.buttons`;
     `sendButtons`, que es lo que sale dentro de la ventana, sigue usando los del payload.
     **No tocar `enqueueDirect`** en `service.ts`: si el payload pierde los botones, `sender.ts`
     (líneas 134-136) deja de intentar el mensaje interactivo y el consentimiento saldría
     siempre como plantilla (paga, y con el riesgo Marketing), y por Telegram se perderían
     Acepto / No acepto (`telegram/adapter.ts`, líneas 130-135, manda solo texto).
   - `tests/unit/whatsapp.test.ts`, líneas 339-350: la prueba espera el componente `BUTTONS` al
     crear la plantilla; y líneas 520-570: la prueba de envío espera dos `quick_reply` para
     `pastillero_consentimiento`. Actualizar las dos.
   - `docs/plantillas.md`, sección `pastillero_consentimiento`.
   - Rechazar por texto hoy no existe (solo con botón): habría que sumar `no acepto` /
     `no` a un `REJECT_WORDS` en `reducer.ts`, al lado de `ACCEPT_WORDS`. Sin eso, quien no
     quiere aceptar simplemente no contesta y no se guarda nada (igual que hoy sin tocar el
     botón).
   - Crear la plantilla nueva con sufijo `_v2` si la vieja ya existe (Meta no deja editar el
     cuerpo de una aprobada sin volver a revisión) y actualizar el nombre en `templates.ts`.

## 10. Costos en Argentina (noviembre de 2026)

Cómo cobra Meta hoy: **por mensaje de plantilla entregado**, según la categoría y el país del
destinatario. Antes (hasta junio de 2025) cobraba por "conversación" de 24 h. Se factura en
dólares a la tarjeta cargada en la WABA.

| Qué                                                              | Precio                                                                                                                                                                              |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plantilla de **Utilidad** (las 11 de PastiYa)                    | **USD 0,0299** por mensaje                                                                                                                                                          |
| Plantilla de **Marketing** (si reclasifican el consentimiento)   | USD 0,0711 por mensaje (fuentes de terceros; alguna dice 0,0618: confirmá en el panel)                                                                                              |
| Mensajes de **servicio** (respuestas del bot dentro de las 24 h) | Gratis según las tablas de 2026. En el esquema anterior había 1.000 conversaciones de servicio gratis por mes y WABA; con una o dos familias no se llega ni cerca en ningún esquema |
| Número de prueba                                                 | Gratis, solo a los 5 números permitidos                                                                                                                                             |
| Desde el 01/10/2026                                              | Las plantillas de Utilidad se cobran aunque la persona haya escrito en las últimas 24 h (antes, dentro de la ventana eran gratis)                                                   |

**Cuenta por familia.** Dos tomas por día son unas 60 tomas al mes. Con los dos avisos de hoy
(`sonando` al titular y `tomó`/`no tomó` al cuidador) son 120 plantillas: **USD 3,59** por mes.
Con un aviso por toma (sección 11) son 60: **USD 1,79**. Sumale unas monedas por `sin
conexión`, `pilas` y `cambio local`. A cinco familias, entre USD 9 y USD 18 por mes.

**Impuestos.** Meta factura en dólares desde el exterior. Según cómo pagues pueden sumarse IVA
y percepciones; confirmalo con quien te lleve las cuentas antes de fijar un precio del plan.

**Dónde mirarlo.** Página oficial: `developers.facebook.com/docs/whatsapp/pricing` (tabla por
país, "rate card"). Los números de arriba salen de ahí vía tablas de terceros consultadas el
08/11/2026 (SleekFlow, ManyChat, go4whatsup) y del informe interno S-001 del 07/11/2026; la
página oficial no pudo abrirse desde donde se escribió esto. Meta cambió el esquema en
noviembre de 2024, julio de 2025 y octubre de 2026: **revisalo el día que cargues la tarjeta**.

## 11. Configuración recomendada: un aviso por toma

Hoy, por cada toma pueden salir dos plantillas (`src/modules/notifications/routing.ts`, líneas
67-72): `ringing` al titular cuando empieza a sonar y `confirmed`/`missed` al cuidador (o al
titular) cuando termina. Por Telegram es gratis; por WhatsApp es la mitad del costo del plan.
El titular ya escucha el pastillero: el aviso que vale es el resultado. Y `missed` sigue saliendo
igual, así que no se pierde seguridad.

Recomendación: **`notify_ringing = false` en los vínculos de WhatsApp**, `true` en Telegram.

Cómo hacerlo hoy, sin tocar código:

- Vínculo creado a mano: `npm run link:contact -- ... --channel whatsapp ... --no-ringing`.
- Vínculos creados por el bot (pairing): en la base, después de cada alta o una vez por semana:

  ```bash
  docker compose exec postgres psql -U pastillero -d pastillero -c \
    "update channel_link set notify_ringing = false where channel = 'whatsapp' and notify_ringing;"
  ```

  Hoy ni el bot ni el panel `/admin` cambian esa bandera (en `src/` solo la escriben
  `scripts/link-contact.ts`, línea 97, y los tests). Si una familia quiere el aviso de
  "sonando", se le pone `true` con el mismo `update` y su `external_id`.

Cambio de código propuesto (no hecho, es decisión de producto; está redactado como S-001 en
`proyectos/pastiya/sugerencias-pendientes/`): en
`src/modules/conversation/repository.ts`, `createLink` (líneas 325-341), agregar
`notifyRinging: row.channel !== 'whatsapp'` al `data`, y una prueba unitaria de `routeIntent`
con un vínculo WhatsApp recién creado: `ringing` devuelve vacío, `confirmed` y `missed`
devuelven al cuidador. Un solo mensaje por toma: `pastillero_confirmada` o
`pastillero_no_confirmada`, más `pastillero_confirmada_tarde` cuando corresponde.

## 12. Probar con el número de prueba antes del real

Con el número de prueba no se paga, no hace falta la verificación de la empresa y las plantillas
se aprueban igual (la WABA es la misma). Límites: solo llega a los 5 números permitidos
(error `131030` si mandás a otro), y no sirve para gente real.

1. `.env`: `CHANNEL=whatsapp`, las seis `META_*` con los datos del número de prueba y el token
   del usuario del sistema (no el temporal), `PUBLIC_BASE_URL` del túnel. Para no gastar IA,
   `LLM_PROVIDER=fake` y `STT_PROVIDER=fake` alcanzan para este recorrido.
2. `docker compose up -d` o `npm run dev`. `curl localhost:3000/ready` → 200.
3. Webhook: sección 7, incluido `npm run wa:webhook -- subscribe`.
4. Plantillas: `node scripts/whatsapp-plantillas.mjs --enviar` y esperar `--estado` todo `ok`
   (o `npm run wa:templates -- check` con exit 0).
5. Envío directo, sin pastillero:
   ```bash
   npm run wa:send-test -- --to 549XXXXXXXXXX --template pastillero_pilas
   npm run wa:send-test -- --to 549XXXXXXXXXX --template pastillero_sonando --params "la rosa,08:00"
   npm run wa:send-test -- --to 549XXXXXXXXXX --template pastillero_consentimiento
   ```
   El número va sin `+`. La tercera tiene que llegar con los dos botones; tocá uno y mirá en el
   log que entra un `button` con payload `consent:yes` o `consent:no`.
6. Recorrido completo con el simulador, runbook §13 ("Criterio de aceptación de §15"): provisionar
   un pastillero, `npm run sim:device -- --code PB-XXXXXX`, escribir `hola`, mandar el código,
   tecla `b` en el simulador, aceptar, crear una alarma por texto, ver que en `notification`
   los estados pasan `sent → delivered → read`.
7. Dos cosas a confirmar en esta prueba, porque no se pudieron verificar contra Meta al escribir
   el código (ADR 0022, `docs/estado.md`): que Meta acepte parámetros de hasta 128 caracteres
   (`pastillero_cambio_local` con una lista larga) y que las respuestas rápidas vuelvan como
   `type: button` con `button.payload`. Si algo falla, queda en `notification.last_error` con
   el `error_code` de Meta.

Qué mirar si algo no anda (resumen del runbook §13):

| Síntoma                                        | Causa probable                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| El `GET` de verificación falla                 | `META_VERIFY_TOKEN` distinto al del panel, o la URL no termina en `/webhooks/whatsapp`                                                                             |
| `POST` responde 401                            | `META_APP_SECRET` no es el de **esa** app                                                                                                                          |
| 401 también en la prueba local de la sección 7 | `SIG` quedó vacía: el secreto no estaba disponible para el comando (corrélo desde la carpeta del `.env` o exportá `META_APP_SECRET`); el servidor puede estar bien |
| Llega el webhook pero el bot no contesta       | `webhook de otro numero emisor` en el log → `META_PHONE_NUMBER_ID` equivocado; o el worker no corre (`WORKER_ENABLED`)                                             |
| `error_code = 131030`                          | El destinatario no está en los 5 números permitidos                                                                                                                |
| `error_code = 131047`                          | Fuera de la ventana de 24 h: texto/botones no salen; las plantillas sí                                                                                             |
| `error_code = 132001` / `132015`               | Plantilla inexistente, no aprobada o pausada: `--estado`                                                                                                           |
| `error_code = 130429`                          | Rate limit de Meta: pg-boss reintenta solo                                                                                                                         |

**Pasar al número real.** Cambiá `META_PHONE_NUMBER_ID` por el del chip (paso 3). Si la WABA es
la misma, `META_WABA_ID`, las plantillas y la suscripción del webhook quedan. Reiniciá el
servidor, `npm run wa:templates -- check`, y repetí el paso 5 a tu propio celular. Recién
después vinculá a la primera familia.

## 13. Antes de prender: lo que revisé en el código

Leí `adapter.ts`, `routes.ts`, `signature.ts`, `payload.ts`, `status.ts`, `templates.ts`,
`registry.ts`, `config.ts`, `sender.ts`, `app.ts` y los scripts `wa-*.ts`, y corrí las 24
pruebas unitarias de WhatsApp (pasan). **No encontré nada que impida usar el canal tal cual.**
La prueba de integración del webhook necesita Postgres y no se corrió acá.

Cosas a tener presentes, con archivo y línea:

1. `docs/plantillas.md`, línea 99, decía que los botones del consentimiento llevan
   `consent:accept` / `consent:reject`; el código usa `consent:yes` / `consent:no`
   (`src/modules/conversation/types.ts`, líneas 174-175). Corregido en ese documento junto con
   esta guía. Solo documentación.
2. `templateCreatePayload` no manda `allow_category_change` (`templates.ts`, 139-159): si Meta
   no está de acuerdo con Utilidad, rechaza en vez de reclasificar. Es lo más seguro para el
   bolsillo; la sección 9 dice qué hacer.
3. `OPS_ALERT_CHANNEL` no acepta `whatsapp` (`src/config.ts`, 77-78). Alertas de operación por
   Telegram o nada.
4. Pendientes de la primera prueba real (ADR 0022; `docs/estado.md`, punto 2): tope de 128
   caracteres por parámetro (`templates.ts`, 17) y la forma de las respuestas rápidas al enviar
   (`adapter.ts`, 171-180) y al recibir (`payload.ts`, 158-160).
5. `acknowledge` marca leído y muestra "escribiendo…" con `typing_indicator`
   (`adapter.ts`, 239-250). Es una función nueva de la API; si la versión de Graph elegida no
   la tiene, falla en silencio (log `debug`) y no afecta nada.
6. El webhook tiene tope de 300 pedidos por minuto por IP (`routes.ts`, 49-59). Meta manda
   hasta tres estados por mensaje enviado; a esta escala sobra. Si alguna vez devuelve 429, Meta
   reintenta sola.
7. El texto del botón de las listas interactivas, `Elegir`, está escrito en `adapter.ts`,
   línea 136, en vez de en `texts/es-AR.ts`. Cosmético.
8. Con `CHANNEL=whatsapp` y sin `TELEGRAM_BOT_TOKEN`, los vínculos viejos de Telegram quedan sin
   adapter: sus avisos fallan con `No hay adapter para el canal telegram`. Si hay gente en
   Telegram, dejá el token cargado.

Código del servidor cambiado en esta tarea: **ninguno**. Archivos nuevos o tocados:
`scripts/whatsapp-plantillas.mjs` (nuevo), `eslint.config.js` (para que `npm run lint` acepte
el `.mjs`), `.env.example` (comentarios de la sección WhatsApp), `docs/plantillas.md` (punto 1
y un enlace a esta guía), `README.md` (una fila en la tabla de comandos).

## Checklist final

- [ ] Empresa creada en Meta; verificación enviada (puede seguir pendiente).
- [ ] App `pastiya-backend` con WhatsApp agregado; `hello_world` llegó al celular.
- [ ] Usuario del sistema con token permanente y los dos permisos; token en el gestor y en el `.env`.
- [ ] Las seis `META_*`, `CHANNEL=whatsapp` y `PUBLIC_BASE_URL` en el `.env`; el servidor arranca.
- [ ] Webhook verificado, campo `messages` suscripto, `npm run wa:webhook -- status` lista la app.
- [ ] `node scripts/whatsapp-plantillas.mjs --estado` todo `ok` (11 `APPROVED`, `UTILITY`).
- [ ] `wa:send-test` llegó; el consentimiento llegó con botones y el payload volvió.
- [ ] Recorrido del runbook §13 con el simulador, estados `sent → delivered → read`.
- [ ] `notify_ringing = false` en los vínculos de WhatsApp (sección 11).
- [ ] Tarjeta cargada; precios revisados el día de cargarla (sección 10).
- [ ] Número real agregado, PIN de dos pasos guardado, `META_PHONE_NUMBER_ID` cambiado, prueba repetida.
