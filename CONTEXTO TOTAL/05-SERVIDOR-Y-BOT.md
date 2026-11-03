# 05 · El servidor y el bot de Telegram, desde cero

Estado real al **28/10/2026**, con lo nuevo del **29/10/2026** (nombre del bot y lanzador de un doble clic). Este documento explica cómo funciona "el cerebro" de PastiYa: el programa que corre en la notebook, la base de datos, el bot de Telegram (nombre **PastiYa**, usuario **@Pastillero_pruebas_bot**) y la inteligencia artificial que entiende lo que le escribís o le decís por audio. Es la **versión final**: se presentó el 29/10/2026 y el grupo **ganó**.

> **Cómo leerlo.** Si sos el dueño, alcanza con las secciones 1, 2, 5, 6, 7, 10, 11 y 12. Si sos otra persona o un asistente de IA que agarra el proyecto, leé todo. Cuando un dato no se pudo comprobar, dice **(a verificar)**.

> **Reglas que no se negocian.** Nunca mostrar ni pegar valores del `.env`, del `.env.pgsuper` ni del zip de secretos: acá solo aparecen **nombres** de variables. Un solo servidor por bot a la vez.

**Dónde está el código:** `C:\Pastillero\pastiya-migracion\2-proyecto\Pastillero` (de acá en adelante, "la carpeta del servidor").

---

## Índice

1. [Qué hace el servidor, en una frase por pieza](#1--qué-hace-el-servidor-en-una-frase-por-pieza)
2. [Cómo se conecta todo (diagrama)](#2--cómo-se-conecta-todo)
3. [Las piezas por dentro (módulos)](#3--las-piezas-por-dentro-módulos)
4. [Qué guarda la base de datos](#4--qué-guarda-la-base-de-datos)
5. [Las conversaciones con el bot, paso a paso](#5--las-conversaciones-con-el-bot-paso-a-paso)
6. [Los avisos: qué mensaje llega, a quién y cuándo](#6--los-avisos-qué-mensaje-llega-a-quién-y-cuándo)
7. [Prender, apagar y dejarlo andando](#7--prender-apagar-y-dejarlo-andando)
8. [Panel de administración y simulador web (para la demo)](#8--panel-de-administración-y-simulador-web)
9. [Todos los comandos `npm run`](#9--todos-los-comandos-npm-run)
10. [Variables del `.env` (solo nombres)](#10--variables-del-env-solo-nombres)
11. [Límites que conviene conocer](#11--límites-que-conviene-conocer)
12. [Respaldos de la base](#12--respaldos-de-la-base)
13. [Llevar el pastillero a otra red](#13--llevar-el-pastillero-a-otra-red)
14. [Si algo no anda](#14--si-algo-no-anda)
15. [Qué material quedó viejo](#15--qué-material-quedó-viejo)

---

## 1 · Qué hace el servidor, en una frase por pieza

| Pieza | Qué hace | Con qué está hecho |
|---|---|---|
| **Programa del servidor** | Recibe los avisos del pastillero, guarda las alarmas y manda los mensajes de Telegram | Node.js 22 o más, TypeScript, **Fastify** (servidor web) |
| **Base de datos** | Guarda pastilleros, contactos, alarmas, tomas e historial | **PostgreSQL 16 instalado directo en Windows** (no Docker). Arranca sola con Windows |
| **Acceso a la base** | Traduce entre el programa y las tablas | **Prisma** (con migraciones versionadas en `prisma/migrations`) |
| **Tareas programadas** | Relojes internos: "a los 5 minutos fijate si confirmó", "cada hora planificá las tomas", "mandá este mensaje y reintentá si falla" | **pg-boss** (una cola de trabajos que vive dentro de la misma base PostgreSQL) |
| **Bot de Telegram** | Lee los mensajes que le mandan y contesta | Bot API de Telegram por **long polling** (el servidor le pregunta a Telegram cada rato si hay mensajes nuevos). No hay webhook |
| **IA de texto** | Entiende frases como "el enalapril blanco todos los días a las 9" y las convierte en datos | **Gemini** (Google), el modelo que diga `LLM_MODEL`. La spec recomienda la línea Flash-Lite |
| **IA de audio** | Pasa un mensaje de voz a texto | **Groq Whisper** (`STT_MODEL`; la spec indica `whisper-large-v3-turbo`) |
| **ffmpeg** | Convierte el audio de Telegram (OGG) a WAV 16 kHz mono antes de transcribirlo | Programa instalado en Windows (`winget install Gyan.FFmpeg`) |

**El bot en Telegram:**

| Qué | Valor | Cómo se cambia |
|---|---|---|
| **Nombre visible** | **PastiYa** (desde el 29/10) | Con `setMyName` de la Bot API de Telegram, usando el token del bot. **No hace falta BotFather** |
| **Usuario** | **@Pastillero_pruebas_bot** (sigue igual) | **Solo desde BotFather**. Tiene que terminar en "bot" (por ejemplo `@PastiYaBot`, si está libre). **Pendiente**: solo con el OK explícito del dueño |

Para encontrarlo en Telegram se busca **@Pastillero_pruebas_bot** (o el nombre **PastiYa**).

**Dónde escucha:** en `0.0.0.0:3000`, o sea, en todas las placas de red de la notebook, puerto 3000. En la casa, la notebook tiene la IP **<IP-de-la-PC>**. El pastillero le habla a la **dirección del túnel** que le pasó el icono **PastiYa** (`http://<xxx>.trycloudflare.com`, anotada en `registros\pastillero-servidor.txt`), o a `http://<IP-de-la-PC>:3000` solo si se usó `Cambiar-Servidor-Pastillero.cmd` para la red local (sección 13). La red de Windows tiene que estar en **Privada** y Node.js permitido en el Firewall.

**Principios que el código respeta siempre:**

1. **El pastillero es autónomo.** Suena solo, a horario, con o sin Wi-Fi y con o sin servidor. El servidor nunca le "ordena sonar"; solo le pasa la lista de alarmas.
2. **Nada se guarda sin un "Sí".** La IA solo interpreta. Ninguna alarma se crea, cambia o borra sin que la persona toque el botón de confirmación.
3. **Nada se duplica.** Cada aviso del pastillero tiene un id único y cada mensaje del bot una clave única: si algo se reintenta, no llega dos veces.
4. **Sin consentimiento no sale ningún aviso.** Y `BAJA` corta los avisos en el acto.

---

## 2 · Cómo se conecta todo

```
                       INTERNET
   ┌──────────────┐        │        ┌────────────────────┐
   │  Telegram    │◄───────┼────────┤ Gemini (texto)     │
   │  (celulares) │        │        │ Groq   (audio)     │
   └──────▲───────┘        │        └─────────▲──────────┘
          │ el servidor le pregunta           │ el servidor les manda
          │ "¿hay mensajes?" y contesta       │ el texto o el audio
          │                                   │
 ┌────────┴───────────────────────────────────┴───────────────┐
 │  NOTEBOOK (<IP-de-la-PC>)                                    │
 │                                                             │
 │  ┌───────────────────────────────────────────────┐          │
 │  │ Servidor Node "PastiYa - servidor y bot"      │          │
 │  │  puerto 3000                                  │          │
 │  │   /api/v1/devices/sync   ◄── pastillero       │          │
 │  │   /api/v1/devices/events ◄── pastillero       │          │
 │  │   /health  /ready        ◄── chequeos         │          │
 │  │   /admin                 ◄── panel (con token)│          │
 │  │   polling de Telegram + conversación + IA     │          │
 │  │   trabajos pg-boss (relojes y envíos)         │          │
 │  └──────────────┬────────────────────────────────┘          │
 │                 │ Prisma                                    │
 │  ┌──────────────▼──────────────┐   ┌──────────────────────┐ │
 │  │ PostgreSQL 16 (puerto 5432) │   │ Simulador web        │ │
 │  │ bases: pastillero y         │   │ "PastiYa - simulador"│ │
 │  │ pastillero_test             │   │ 127.0.0.1:4100       │ │
 │  └─────────────────────────────┘   └──────────────────────┘ │
 └───────────────────────────▲─────────────────────────────────┘
                             │ Wi-Fi (por el túnel a internet o por la misma red), HTTP firmado (HMAC)
                     ┌───────┴────────┐
                     │  PASTILLERO    │  PB-TKW37M
                     │  ESP8266       │
                     └────────────────┘
```

**El viaje de una toma, en corto:**

```
Bot: "Sí" ──► alarma guardada en la base (versión +1)
                │
Pastillero ─sync─► "tengo la versión 4" ──► servidor: "hay versión 5, tomá la lista"
                │
A la hora: el pastillero suena ──► manda "alarm_started" ──► "Está sonando…" al celular
                │
CONFIRMAR ──► manda "confirmed" ──► "Listo: tomó…"
   o
3 min sin CONFIRMAR ──► manda "missed" ──► "Ojo: no confirmó…"
```

---

## 3 · Las piezas por dentro (módulos)

Todo está en `src\` de la carpeta del servidor. Es un solo programa ("monolito modular") partido en módulos:

| Carpeta | Qué hace |
|---|---|
| `src\server.ts` | Arranque: lee la configuración, abre la base, prende pg-boss y los trabajos, prende el polling de Telegram y escucha en el puerto 3000. Apaga todo en orden con Ctrl+C |
| `src\app.ts` | Arma las rutas web y las cabeceras de seguridad |
| `src\config.ts` | Valida el `.env` al arrancar. **Si falta algo o está mal, el servidor no levanta** y muestra la lista completa de problemas |
| `src\texts\es-AR.ts` | **Todos los textos que ve una persona**, en un solo lugar. Si querés cambiar una frase del bot, es acá |
| `modules\devices` | La API del pastillero: firma HMAC (cada pedido va firmado con el secreto del pastillero), `sync` (le pasa la lista de alarmas si cambió), `events` (recibe sonó / tomó / no tomó / botón / cambio local / pilas), alta de pastilleros |
| `modules\alarms` | Reglas puras de alarmas: días como máscara de bits (lunes = bit 0 … domingo = bit 6; 127 = todos), día/noche, "cada X horas", que no se pisen dos alarmas a la misma hora, cambios hechos desde el pastillero |
| `modules\occurrences` | El ciclo de cada toma (programada → sonando → tomada / no tomada / tarde / sin noticias) y el planificador que crea las tomas de las próximas 25 horas |
| `modules\notifications` | Quién recibe cada aviso (`routing.ts`), la bandeja de salida con reintentos (`outbox.ts`, `sender.ts`) |
| `modules\channels` | El canal: `telegram` (el que se usa), `whatsapp` (programado pero **sin usar**) y `fake` (para pruebas) |
| `modules\conversation` | El bot: vinculación, consentimiento, armado de la alarma pregunta por pregunta, confirmación, menú con botones |
| `modules\ai` | Clientes de Gemini y Groq, el texto de instrucciones para la IA (`prompts\system.es-AR.ts`), la conversión de audio con ffmpeg y los topes diarios |
| `modules\watchdog` | Los relojes: sin noticias del pastillero, pastillero caído, limpieza diaria, reporte diario |
| `modules\admin` | El panel `/admin` (HTML simple, protegido con `ADMIN_TOKEN`) |
| `modules\health` | `/health` (el proceso vive) y `/ready` (la base y pg-boss responden) |
| `scripts\` | Herramientas de línea de comandos (ver sección 9) y el simulador del pastillero |
| `docs\` | `spec.md` (la especificación, fuente de verdad del diseño), `runbook.md` (operación), `decisions\` (28 decisiones de diseño, ADR 0001 a 0028) |

### Los trabajos de pg-boss (los "relojes" internos)

Corren dentro del mismo proceso porque `WORKER_ENABLED=true`.

| Trabajo | Cuándo corre | Qué hace |
|---|---|---|
| `plan-occurrences` | Al arrancar y cada hora en punto | Crea las tomas de las próximas 25 h de cada alarma activa. También se corre al guardar una alarma desde el bot |
| `occurrence-watchdog` | Hora de la toma + `UNREACHABLE_AFTER_MIN` (10 min) | Si el pastillero no avisó que sonó, marca "sin noticias" y avisa |
| `missed-fallback` | `MISSED_FALLBACK_MIN` (5 min) después de que el servidor recibe "sonando" | Si todavía figura sonando sin confirmar, el propio servidor la marca "no confirmó" y avisa |
| `heartbeat` | Cada 15 min | Revisa pastilleros que no se conectan hace rato |
| `notification-sender` | Cada vez que hay un mensaje en la bandeja | Manda el mensaje; reintenta con espera creciente (30 s, 60 s, 120 s, 240 s): 5 intentos en total |
| `inbound-process` | Cada mensaje que llega al bot | Transcribe, interpreta, responde |
| `event-sweeper` | Cada minuto | Reprocesa avisos del pastillero que quedaron a medias (por ejemplo, si se cortó la luz) |
| `draft-expiry` | Cada 10 min | Cierra los borradores de alarma abandonados hace más de `DRAFT_EXPIRY_MIN` (60 min) |
| `retention` | Todos los días a las 04:00 | Borra eventos de más de 90 días, tomas de más de 180 días y datos crudos de mensajes de más de 30 días |
| `ops-report` | Todos los días a las 09:00 | Si fallaron muchos mensajes, avisa al contacto de operación (`OPS_ALERT_*`, opcional; si no está, solo queda en el log) |

---

## 4 · Qué guarda la base de datos

Archivo: `prisma\schema.prisma`. Las horas se guardan en UTC; la hora de cada alarma es "hora de reloj" de Argentina (`America/Argentina/Buenos_Aires`, sin horario de verano).

| Tabla | Qué guarda | Detalles útiles |
|---|---|---|
| `device` | Cada pastillero | Código `PB-XXXXXX` (sin O, 0, I ni 1 para no confundirse al dictarlo), secreto cifrado (AES-256-GCM con `DEVICE_SECRET_KEK`), versión de alarmas, último contacto, pilas en mV, firmware, zona horaria |
| `channel_link` | Cada contacto vinculado a un pastillero | Canal (telegram), id del chat, rol **titular** (`primary`, quien toma las pastillas) o **cuidador** (`caregiver`), si acepta avisos, fecha y versión del consentimiento. **Máximo 2 por pastillero**: un titular y un cuidador |
| `pairing` | Vinculaciones en curso | Vencen a los **10 minutos**. Una sola abierta por pastillero |
| `alarm` | Las alarmas | Hora, días, día/noche, nombre o color de la pastilla (hasta 60 letras), activa o no, quién la creó (bot, pastillero, admin). Las de "cada X horas" comparten un `group_id` y se editan juntas |
| `alarm_occurrence` | Cada toma concreta ("la de hoy a las 20:00") | Estado: `scheduled` (programada), `ringing` (sonando), `confirmed` (tomada), `missed` (no confirmó), `confirmed_late` (tomada tarde), `unknown` (sin noticias) |
| `device_event` | Todo lo que mandó el pastillero | Id único por evento: si llega dos veces, se ignora la segunda |
| `notification` | La bandeja de salida (cada aviso que se mandó o se va a mandar) | Clave única anti-duplicado, texto congelado, estado: `queued`, `sent`, `failed`, `expired`… |
| `inbound_message` | Cada mensaje que entró al bot | Anti-duplicado por chat y mensaje |
| `conversation_state` | Por contacto: en qué paso de la charla está y el borrador de la alarma | También lleva los contadores diarios de uso de IA |
| `device_nonce` | Números de un solo uso de las firmas | Evita que alguien repita un pedido grabado |
| `audit_log` | Historial de toda escritura sobre alarmas y contactos | Quién (pastillero, bot, admin, sistema), qué y cuándo |

Además existe el esquema `pgboss`, que lo maneja pg-boss solo (no está en las migraciones de Prisma).

**Bases que existen en la notebook:** `pastillero` (la real) y `pastillero_test` (la usan las pruebas de integración), con el usuario `pastillero`, puerto 5432.

**Pastillero real registrado:** **PB-TKW37M**. Su secreto está en la base, cifrado. No se muestra nunca. Para dar de alta uno nuevo: `npm run provision:device -- --json` y después, en la consola del pastillero, `server http://IP:3000` y `provision CODIGO SECRETO`.

---

## 5 · Las conversaciones con el bot, paso a paso

Los textos de esta sección son los reales, copiados de `src\texts\es-AR.ts`. Los botones de Telegram aparecen debajo del mensaje (teclado "inline").

### 5.1 · Primer contacto y vinculación

1. **Escribís "hola"** (o cualquier cosa, o apretás el botón **"Iniciar"** de Telegram, que manda `/start`) a **@Pastillero_pruebas_bot** (en Telegram se llama **PastiYa**). El bot contesta:
   > ¡Hola! Soy el asistente del pastillero. Para empezar, escribime el código que está en la caja (empieza con PB-).
2. **Mandás el código**, por ejemplo `PB-TKW37M`. Se acepta en minúsculas, con espacios o sin guion. Posibles respuestas:
   - Código bien escrito y existente:
     > Perfecto, PB-TKW37M. Ahora apretá el botón del pastillero una vez, así sé que es el tuyo. Tenés 10 minutos.
   - Mal escrito:
     > Ese código no tiene la forma correcta. Es PB- y seis letras o números, como PB-K7M2X9. Probá de nuevo.
   - No existe:
     > No encuentro un pastillero con ese código. Fijate en la caja y volvé a escribirlo.
   - Ya tiene dos personas (o hay otra persona vinculándose en ese momento):
     > Ese pastillero ya tiene dos personas vinculadas. Para cambiar una, la persona que está tiene que escribirme "desvincular".
   - Si ya hay un titular y no hay cuidador, primero pregunta:
     > Ese pastillero ya tiene un titular. ¿Vos sos quien toma las pastillas o cuidás a esa persona?
     con los botones **Tomo las pastillas** / **Cuido a esa persona**. En la práctica, la segunda persona tiene que ser cuidador.
3. **Apretás CONFIRMAR en el pastillero** antes de 10 minutos. En reposo, CONFIRMAR despierta la placa, se conecta y le manda al servidor un evento `button_press`. El servidor crea el vínculo en el acto. (En el simulador web, el botón grande o "Vincular solo" hacen lo mismo).
   - Si escribís algo mientras espera: "Sigo esperando el botón del pastillero. Apretalo una vez y listo."
   - Si pasan los 10 minutos, el vínculo pendiente vence: hay que mandar el código de nuevo.
4. **Llega el consentimiento** (sale por la bandeja de salida, unos segundos después del botón):
   > Listo, el pastillero es tuyo. Para avisarte cuando suene y cuando se tome cada pastilla necesito guardar tu número, el código del pastillero y los horarios. Son datos de salud: se guardan cifrados, no se comparten con nadie y podés pedir que los borre cuando quieras.
   >
   > ¿Aceptás?

   con los botones **Acepto** / **No acepto**. También vale escribir "acepto".
5. **Tocás "Acepto"**:
   > ¡Gracias! Ya estamos. Decime a qué hora tomás cada pastilla, por ejemplo: "todos los días a las 8 de la mañana la rosa". También podés mandarme un audio.

   Si tocás "No acepto": "Entendido, no guardo nada más. Si cambiás de idea, escribime "acepto" y seguimos." Hasta aceptar, todo lo que escribas recibe "Antes de seguir necesito que aceptes el aviso de datos." y otra vez los botones.

**Quién queda como qué:** el primero que se vincula es el **titular**. El segundo, **cuidador**. Esto cambia quién recibe cada aviso (sección 6).

### 5.2 · Cargar un remedio (por texto o por audio)

1. **Lo pedís como te salga**, escrito o en audio: *"el ibuprofeno rosa todos los días a las 20"*, *"la blanca cada 12 horas"*, *"lunes y jueves a las 9 la de la presión"*.
   - Mientras transcribe o interpreta, Telegram muestra "escribiendo…".
   - Un audio pasa por ffmpeg y Groq, y el texto resultante sigue igual que si lo hubieras escrito.
2. **El bot pregunta lo que falta, una cosa por vez**, en este orden: hora → días → pastilla.
   - Falta la hora: "¿A qué hora? Decime la hora, por ejemplo "a las 8 de la mañana" o "a las 20"."
   - Hora ambigua ("a las 8"): "¿A las 8 de la mañana o de la noche?" con botones **8 de la mañana** / **8 de la noche**.
   - Hora relativa ("a la noche", "después de comer"): "Necesito la hora exacta, no "a la noche" o "después de comer". Por ejemplo: "a las 21"."
   - Faltan los días: "¿Qué días? Por ejemplo "todos los días" o "lunes y jueves"." con botones **Todos los días** / **Lunes a viernes** / **Otros días**.
   - Falta la pastilla: "¿Qué pastilla es? Podés decirme el nombre o el color, como "la rosa"."
   - "Cada X horas": solo 6, 8, 12 o 24. Pregunta "Cada 12 horas, perfecto. ¿A qué hora es la primera toma del día?" y arma todas las horas (12 h desde las 08:00 → 08:00 y 20:00). Con otro número: "Cada 5 horas no lo puedo repartir solo. Decime las horas una por una, por ejemplo "a las 8 y a las 15"."
   - "Día por medio" **no se puede**: "Por ahora "día por medio" no lo puede hacer el pastillero. ¿Qué días fijos querés? Por ejemplo "lunes, miércoles y viernes"."
   - Si en medio de la charla decís "no, a las 9", corrige ese dato sin empezar de nuevo.
3. **Resumen y confirmación**:
   > Queda así: ibuprofeno rosa, todos los días, a las 20:00. ¿Está bien?

   con los botones **Sí** / **Corregir** / **Cancelar**. Con varias horas: "Queda así: la blanca, todos los días, a las 08:00 y 20:00. ¿Está bien?".
4. **Tocás "Sí"** (también vale escribir "sí"):
   > Listo, ya está guardado. Para que el pastillero lo tenga ya, apretá CONFIRMAR una vez. Si no, lo recibe solo en menos de una hora.

   o, con varias: "Listo, guardé los 2 recordatorios. Para que el pastillero los tenga ya, apretá CONFIRMAR una vez. Si no, los recibe solo en menos de una hora."
   - **Corregir** pregunta "¿Qué querés corregir?" con **La hora** / **Los días** / **La pastilla**, y vuelve a preguntar solo eso.
   - **Cancelar**: "Bueno, lo dejamos acá. Cuando quieras, decime otra cosa."
5. **Si ya suena algo a esa hora esos días**, no se crea otra alarma encima: "A las 20:00 ya suena ibuprofeno rosa. ¿Querés que le sume esta pastilla al mismo aviso?" con **Sí, sumala** / **Cancelar**. Al aceptar: "Listo: a las 20:00 ahora suena ibuprofeno rosa y la blanca. El pastillero se entera al apretar CONFIRMAR, o solo en menos de una hora."

> **Importante para la demo.** La alarma queda guardada en el servidor al tocar "Sí", pero **el pastillero la recibe en su próxima sincronización**: cada `SYNC_INTERVAL_MIN` (60 min por defecto) o **al apretar CONFIRMAR** en reposo, que sincroniza en el momento. Si cargás una toma para dentro de pocos minutos, **apretá CONFIRMAR** para que la baje ya. Si no, el pastillero no va a sonar y a los 10 minutos llega "No tuvimos noticias…". Por eso los mensajes de "Listo…" (guardar, cambiar, borrar, sumar) lo dicen: el servidor nunca le manda nada al pastillero; es el pastillero el que pregunta. Ojo: si está **sonando**, CONFIRMAR marca la toma como tomada (después también sincroniza): no lo uses solo para traer cambios. Los textos asumen `SYNC_INTERVAL_MIN=60` ("en menos de una hora"): si se cambia, hay que revisar `src/texts/es-AR.ts`.

### 5.3 · Ver, cambiar y borrar

- **Ver:** "¿qué recordatorios tengo?" o el botón **Ver mis recordatorios**:
  > Tus recordatorios:
  > • 08:00 la blanca, todos los días
  > • 20:00 ibuprofeno rosa, todos los días

  Si no hay ninguno: "Todavía no tenés ningún recordatorio."
- **Cambiar:** "pasá la rosa a las 21", "cambiá la de la mañana". El bot busca la alarma por lo que dijiste (color, nombre, "la de la tarde"). Si hay más de una posible, muestra "¿Cuál de estos?" con una lista de botones (hasta 5 para el titular, 10 para el cuidador). Después: "Lo cambio a: 21:00 ibuprofeno rosa (todos los días). ¿Está bien?" → **Sí** → "Listo, ya lo cambié. El pastillero se entera al apretar CONFIRMAR, o solo en menos de una hora."
- **Borrar:** "sacá la de la tarde", "borrá la blanca" → "Borro este recordatorio: 20:00 ibuprofeno rosa (todos los días). ¿Está bien?" → **Sí** → "Listo, ya lo borré. El pastillero se entera al apretar CONFIRMAR, o solo en menos de una hora." Las de "cada X horas" se borran juntas: "Borro estos 2 recordatorios: …".
- Si no encuentra nada: "No encontré ningún recordatorio con eso. Estos son los que tenés:" y la lista para elegir.

### 5.4 · Menú, ayuda y palabras especiales

| Si escribís… | Pasa esto |
|---|---|
| `ayuda`, `menu` | "Podés decirme cosas como "todos los días a las 8 la rosa", "sacá la de la tarde" o "qué recordatorios tengo". Una cosa por vez, y yo te voy preguntando lo que falte. Lo que cambies acá le llega al pastillero cuando apretás CONFIRMAR sin que esté sonando, o solo en menos de una hora." y el menú: **Crear recordatorio / Ver mis recordatorios / Cambiar uno / Borrar uno / Ayuda** |
| `cancelar` | Con un borrador abierto, lo cancela. Sin borrador, muestra el menú. **No** da de baja |
| `BAJA` o `STOP` | "Listo, no te mando más avisos. Si fue un error, respondé ALTA." Si el que se da de baja es el titular, el cuidador recibe: "La persona que toma las pastillas pidió no recibir más avisos del pastillero. Vos los seguís recibiendo." |
| `ALTA` | "Listo, volvés a recibir los avisos." |
| `hola`, `?`, `buenas` con una pregunta pendiente | Repite exactamente la misma pregunta |
| Algo que la IA no entiende (o la IA tarda o falla) | "No te entendí bien. Elegí una opción:" y el menú de botones. El bot **siempre** tiene un camino con botones |
| Una pregunta médica ("¿puedo tomarla con alcohol?") | "De eso no puedo opinar: para cualquier duda sobre remedios, consultá a tu médico o farmacéutico. Yo solo manejo los horarios del pastillero." |
| Un audio que no se pudo escuchar | "No pude escuchar bien el audio. ¿Me lo escribís?" |
| Un mensaje de más de 1.000 letras | No se manda a la IA: termina en "No te entendí bien. Elegí una opción:" y el menú. (El texto "Ese mensaje es muy largo…" existe en `es-AR.ts` pero hoy el código no lo usa) |
| Un borrador abandonado más de 60 min | "Pasó un rato y dejé de armar el recordatorio. Si querés, empezamos de nuevo." |
| Se pasó el tope diario de IA | "Por hoy ya usamos mucho el asistente. Te sigo ayudando con los botones." |

> **Desde el 28/10 a la noche (ADR 0029 y 0030 del servidor):**
> - **Varios pastilleros por chat:** el chat manda el código de otro pastillero y aprieta CONFIRMAR en ese. Se elige de cuál se habla con "cambiar pastillero", "mis pastilleros", "otro pastillero" o "elegir pastillero". Con 2 o más, respuestas y avisos llevan "PB-XXXXXX: " adelante (no en WhatsApp). Base: `channel_link` único por (canal, chat, pastillero) y columna `selected_at`.
> - **Códigos tolerantes:** acepta minúsculas, espacios, puntos, sin guion o sin "PB" (si es una palabra de 6 con letras y números). Deep link `/start PBXXXXXX`; el enlace lo arma `npm run link:device -- --code PB-XXXXXX --bot <usuario>`.
> - **"desvincular" / "desvincularme":** pide confirmación (Sí, desvincular / No), borra solo el vínculo de ese chat, avisa a la otra persona y no toca los recordatorios. Para sacar a alguien y sus datos sigue `npm run forget:link`, y para dejar el pastillero como nuevo, `npm run reset:device`.
> - **Anti-spam:** 8 mensajes por hora para un chat sin ningún vínculo (columna `inbound_message.counts_unlinked`). Al pasarse avisa una vez y después calla. Para destrabar: `npm run reset:spam -- --chat-suffix <últimos 3+ dígitos>`.
> - **Errores al guardar:** si el comando falla, el bot no dice "Listo", solo el error.

### 5.5 · Cambios hechos desde el propio pastillero

Si alguien edita las alarmas en el menú del pastillero, al salir con CONFIRMAR el pastillero manda un solo `local_change` con la lista completa. Gana el cambio del pastillero, el servidor sube la versión y avisa a **todos** los contactos:

> Cambiaron los recordatorios desde el pastillero. Ahora suena: 08:00 la blanca, 20:00 ibuprofeno rosa.

---

## 6 · Los avisos: qué mensaje llega, a quién y cuándo

### 6.1 · Quién recibe cada aviso

Ninguno sale si el contacto no aceptó el consentimiento o pidió `BAJA`.

| Aviso | Texto real (ejemplo) | Lo recibe | Vale (si no se pudo mandar antes, se descarta) |
|---|---|---|---|
| **Sonando** | Está sonando el pastillero: ibuprofeno rosa, 20:00. Cuando la tomes, apretá el botón. | Solo el **titular** | 10 min (`RINGING_TTL_S` = 600) |
| **Tomada** | Listo: tomó ibuprofeno rosa de las 20:00. | El **cuidador** si hay; si no, el titular | 12 h |
| **No confirmó** | Ojo: no confirmó ibuprofeno rosa de las 20:00. El pastillero sigue sonando. | El **cuidador** si hay; si no, el titular | 12 h |
| **Tomada tarde** | Al final la tomó: ibuprofeno rosa de las 20:00, un rato tarde. | Quien recibió el "Ojo" | 12 h |
| **Sin noticias** | No tuvimos noticias del pastillero a la hora de ibuprofeno rosa (20:00). Puede estar sin Wi-Fi: igual suena solo. | Todos | 12 h |
| **Sin conexión** | El pastillero no se conecta hace 3 horas. Fijate que tenga Wi-Fi y pilas. Igual suena solo. | Todos | 12 h |
| **Volvió** | El pastillero volvió a conectarse. | Todos | 12 h |
| **Pilas** | Las pilas del pastillero están por acabarse. Cambialas cuanto antes. | Todos | 12 h |
| **Cambio local** | Cambiaron los recordatorios desde el pastillero. Ahora suena: … | Todos | 12 h |

**Para la demo:** si el dueño es el único vinculado (titular), le llegan **todos** los avisos. Si además hay un cuidador, el titular recibe "Está sonando" y el cuidador recibe "Listo: tomó" y "Ojo: no confirmó".

### 6.2 · La línea de tiempo de una toma

Con los valores por defecto de `src\config.ts` y `.env.example`. Si el `.env` real los cambia **(a verificar** sin abrirlo: no hay registro de que se hayan cambiado**)**, los tiempos se corren:

| Variable | Defecto | Qué controla |
|---|---|---|
| `MISSED_FALLBACK_MIN` | 5 | Minutos que espera el servidor, desde que recibe "sonando", antes de declarar "no confirmó" por su cuenta |
| `UNREACHABLE_AFTER_MIN` | 10 | Minutos después de la hora de la toma sin que el pastillero avise que sonó → "sin noticias" |
| `DEVICE_DOWN_MULTIPLIER` | 3 | Cuántos intervalos de sincronización sin contacto hacen falta para "sin conexión" |
| `SYNC_INTERVAL_MIN` | 60 | Cada cuánto le dice el servidor al pastillero que sincronice |
| `BATTERY_LOW_MV` | 3755 | Debajo de estos milivoltios se avisa "pilas" (igual al 20 % de la pantalla) |
| `RINGING_TTL_S` | 600 | Vida del aviso "Está sonando" |

**Caso normal (el pastillero tiene Wi-Fi y llega al servidor):**

```
20:00      El pastillero empieza a sonar: 1 min suena, 1 min calla, sin tope, hasta CONFIRMAR.
~20:01     En la primera pausa manda "alarm_started" (a verificar el segundo exacto: el
           firmware manda los eventos en las pausas de la alarma).
           → Servidor: la toma pasa a "sonando" → "Está sonando…" al titular.
           → Servidor agenda su propio control a +5 min.
   Si apretás CONFIRMAR antes de los 3 min:
           → el pastillero manda "confirmed" enseguida → "Listo: tomó…".
   Si no:
20:03      El pastillero manda "missed" (pantalla "NO TOMADA") y SIGUE sonando.
           → "Ojo: no confirmó…".
~20:06     Control del servidor: como ya está "no confirmó", no hace nada (no duplica).
   Si después apretás CONFIRMAR:
           → "Al final la tomó: …, un rato tarde."
```

**El respaldo del servidor (el pastillero avisó que sonaba pero después se quedó sin conexión):** si llegó "sonando" pero no llega ni "missed" ni "confirmed", a los **5 minutos** de haber recibido "sonando" el servidor marca la toma como "no confirmó" (origen: servidor) y manda el mismo "Ojo: no confirmó…".

**El pastillero no llega al servidor a la hora de la toma (sin Wi-Fi, sin pilas, otra red):**

```
20:00      El pastillero suena igual (no depende del servidor). Guarda los eventos en una cola.
20:10      Ningún "sonando" llegó → la toma pasa a "sin noticias"
           → "No tuvimos noticias del pastillero a la hora de … Puede estar sin Wi-Fi: igual suena solo."
           (como máximo uno por contacto por bloque de 6 horas)
Cuando vuelve la conexión, el pastillero manda la cola: el servidor concilia
           (la toma puede pasar a "sonando", "tomada" o "no confirmó" y mandar esos avisos,
           con retraso; un "Está sonando" que ya pasó sus 10 min de vida no se manda).
```

**El pastillero deja de sincronizar del todo:**

- El trabajo `heartbeat` (cada 15 min) busca pastilleros cuyo último contacto tiene más de `DEVICE_DOWN_MULTIPLIER × SYNC_INTERVAL_MIN` = 3 × 60 = **180 minutos**.
- La primera vez manda "El pastillero no se conecta hace N horas…" (entre las 3 h y las 3 h 15 min de silencio).
- Si sigue caído, lo repite **una vez por día**.
- En la primera sincronización buena: "El pastillero volvió a conectarse."
- Un pastillero que **nunca** sincronizó no cuenta como caído (todavía no se instaló).

**Pilas:** en cada sincronización, si el pastillero informa menos de `BATTERY_LOW_MV` (3755 mV), se avisa **como máximo una vez por día**. Ojo: el divisor de las pilas **no está calibrado** (no hay multímetro), así que este aviso es aproximado. Con USB manda unos 4950–5030 mV (medido el 28/10): como pasa de 3755, nunca hay aviso falso.
- **Desde el 28/10 el valor es 3755** (pedido del dueño), en el `.env`, en `.env.example` y como valor por defecto de `src/config.ts`. Así el aviso por Telegram sale justo cuando la pantalla pasa a "PILAS BAJAS" (20 % o menos, 3754 mV). Antes era 3500 (~7 %) y la pantalla avisaba bastante antes que Telegram.
- El evento `battery` que manda el pastillero al cruzar el 20 % también corre el mismo chequeo (`src/modules/devices/events.ts` → `battery.ts`), con el mismo tope de un aviso por día.
- **En otra PC:** `.env.example` ya trae 3755. El zip `pastiya-SECRETOS-2026-10-28.zip` se armó antes de este cambio y trae 3500: después de restaurarlo, cambiá esa línea a mano. `Guardar-Secretos.cmd` no pisa un zip del mismo día; desde el 29/10 arma uno nuevo con el valor actualizado.

**Hora del pastillero:** el pastillero se pone en hora por internet (NTP) al conectarse y cada 6 horas. El servidor asocia cada evento a la toma más cercana dentro de ±20 minutos. Si el reloj del pastillero se corriera más de 5 minutos, el servidor rechaza sus pedidos (la firma lleva la hora), así que la sincronización por NTP es importante.

---

## 7 · Prender, apagar y dejarlo andando

### 7.1 · Prender: icono **"PastiYa"** del escritorio (`C:\Pastillero\Abrir-PastiYa.cmd`)

Doble clic en el icono **PastiYa** (`PastiYa.lnk`). Llama a `C:\Pastillero\Abrir-PastiYa.cmd`, que corre `herramientas\abrir-pastiya.ps1`. Hace esto, en orden:

1. **Base de datos:** revisa el servicio `postgresql-16`. Si está apagado, intenta prenderlo.
2. **"PastiYa - mantener la PC despierta"** (`herramientas\mantener-despierta.ps1`), si no está abierta. Mientras está abierta, Windows no suspende la PC (usa `SetThreadExecutionState`; no cambia ninguna opción de Windows).
3. **"PastiYa - servidor y bot"** (`npm run dev`, puerto 3000), solo si el puerto 3000 no está en uso. **Si el servidor ya está prendido, no abre otro** (el bot solo admite un lector). Después espera hasta **90 s** a que responda `/ready`.
4. **"PastiYa - simulador web"** (`npm run sim:web -- --backend http://localhost:3000 --port 4100 --store .device-sim`, puerto 4100), si no está.
5. **El túnel a internet:** llama a `herramientas\abrir-tunel.ps1` (ventana **"PastiYa - tunel a internet"**) y espera hasta **60 s** a que responda por internet.
6. **El pastillero:** compara la dirección del túnel (`registros\tunel-url.txt`) con la que conoce el pastillero (`registros\pastillero-servidor.txt`). Si es **nueva**, pide enchufar el pastillero por USB, lo espera hasta **5 minutos** (cualquier tecla saltea) y se la pasa con `herramientas\cambiar-servidor.ps1 -SinPausa`.
7. Abre el simulador (**http://127.0.0.1:4100**) en el navegador y muestra **"LISTO: todo andando"** o **"Falta revisar: …"** (con lo que falló).

**Lo que ya está prendido no lo abre dos veces**: se puede usar las veces que quieras, y respeta "un solo servidor leyendo el bot".

**Las ventanas:**

- La ventana **"PastiYa"** del lanzador **se puede cerrar** al final.
- Las ventanas **"PastiYa - …"** quedan minimizadas en la barra de tareas y **no se cierran**. Cada una es su propia consola: cerrar la del lanzador no las apaga.

**Otros nombres que siguen andando:** `Iniciar-Pastiya.cmd` ahora solo llama a `Abrir-PastiYa.cmd` (quedó para no romper guías viejas). `Abrir-Tunel.cmd` y `Cambiar-Servidor-Pastillero.cmd` siguen existiendo para hacerlo a mano.

**Si se borran los iconos o es una PC nueva:** `herramientas\crear-acceso-directo.ps1` vuelve a crear los dos iconos del escritorio ("PastiYa" y "PastiYa - apagar") y genera `herramientas\pastiya.ico` (cápsula azul y blanca). Se corre con:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File C:\Pastillero\herramientas\crear-acceso-directo.ps1
```

**Probado el 29/10 a las 17:45:** se apagó todo con `cerrar-pastiya.ps1 -Si` y se abrió el icono PastiYa como doble clic. A los 75 s, `/ready` dio 200, el simulador 200 y el túnel nuevo `/health` 200 por internet. El pastillero no estaba por USB, así que quedó en "Falta revisar: pastillero" (esperado).

**Comprobar que anda:**

1. Abrí http://127.0.0.1:3000/health en el navegador: tiene que responder (el proceso vive).
2. Abrí http://127.0.0.1:3000/ready: responde bien si la base y pg-boss andan; da error 503 si alguna falla.
3. Escribile **hola** al bot: tiene que pedir el código.

### 7.2 · Apagar

**Lo más fácil:** doble clic en el icono **"PastiYa - apagar"** del escritorio (`C:\Pastillero\Cerrar-PastiYa.cmd`, que corre `herramientas\cerrar-pastiya.ps1`).

- Pregunta **"Apago todo? (S/N)"** (con `-Si` no pregunta).
- Cierra servidor y bot, simulador, túnel y "mantener despierta".
- La **base de datos queda prendida** (es un servicio de Windows).
- El pastillero **sigue sonando a horario**, pero no recibe lo del bot ni manda avisos hasta que se vuelva a abrir PastiYa (los avisos esperan en su cola).
- Al volver a abrir PastiYa, el túnel tiene **otra dirección**: el lanzador va a pedir el pastillero por USB (sección 13).

**A mano:** cerrá las ventanas **"PastiYa - …"** (o Ctrl+C adentro de cada una), incluida la del túnel. El servidor se apaga en orden: corta el polling, cierra las rutas, para pg-boss y desconecta la base.

### 7.3 · Dejarlo andando con la notebook prendida

- Mientras las ventanas "PastiYa - …" estén abiertas, el bot contesta y los avisos salen.
- **Si la notebook se suspende o hiberna, todo se frena**: no contesta el bot y no salen avisos. Para evitarlo, el icono **PastiYa** abre la ventana **"PastiYa - mantener la PC despierta"**: no la cierres. **Cerrar la tapa de la notebook igual puede suspenderla**, así que dejala abierta y con el **cargador enchufado**. (Si además se quiere cambiar qué hace Windows al cerrar la tapa, eso lo hace el dueño en Inicio → Configuración → Sistema → Energía.)
- **Si se reinicia Windows, el servidor no vuelve solo**: hay que hacer doble clic en el icono **PastiYa** (`Abrir-PastiYa.cmd`). Como el túnel vuelve con otra dirección, el lanzador pide el pastillero por USB y se la pasa solo. Que arranque solo al iniciar sesión **no está configurado** **(a verificar** si se agregó después**)**.
- `npm run dev` corre con "recarga automática": si alguien cambia un archivo del código, el servidor se reinicia solo. Eso es normal.
- Si la IP de la notebook en la red de casa cambia (hoy es <IP-de-la-PC>), el pastillero deja de encontrarla **solo si quedó apuntando a la IP local** (porque se usó `Cambiar-Servidor-Pastillero.cmd`). Lo normal es que hable por el túnel: en ese caso, la IP local no importa. Se arregla volviendo a abrir el icono **PastiYa** (pide el pastillero por USB y le pasa la dirección del túnel), o con `Cambiar-Servidor-Pastillero.cmd` si se quiere seguir en la red local (sección 13).

### 7.4 · Un solo servidor por bot

Telegram entrega cada mensaje a **un solo** lector. Si dos servidores (por ejemplo, esta notebook y otra PC) leen el mismo bot, se pisan y los mensajes se pierden o se contestan a medias. Además, no puede haber un **webhook** registrado: con webhook, Telegram no entrega por polling. Para revisarlo: `npm run telegram:webhook -- info` (en la carpeta del servidor). Si aparece uno, `npm run telegram:webhook -- delete`.

El icono **PastiYa** ya lo cuida en esta notebook: si el puerto 3000 está en uso, no abre otro servidor. Lo que no puede ver es otra PC leyendo el mismo bot.

---

## 8 · Panel de administración y simulador web

### 8.1 · El simulador web (`sim:web`), la vedette de la demo

Es un pastillero "de pantalla" que habla con el servidor igual que el real: firma los pedidos, sincroniza, suena, manda "sonando", "no confirmó" a los 3 min y "tomó". Lo abre el icono **PastiYa** (`Abrir-PastiYa.cmd`) en **http://127.0.0.1:4100**. Solo se ve desde la propia notebook (escucha en 127.0.0.1 y rechaza otros orígenes). Guarda cada pastillero simulado en `.device-sim\<código>.json` dentro de la carpeta del servidor. Hay un pastillero de práctica ya creado: **PB-FXDBZU**.

Necesita que el `.env` tenga `ADMIN_TOKEN` (lo usa para crear pastilleros y leer los avisos). Como "Nuevo pastillero" ya funcionó el 28/10, se infiere que está definido.

**Qué tiene:**

- El pastillero de 7 días × día y noche, con la luz de la casilla prendida mientras suena.
- El buzzer (suena 1 min y calla 1 min; se puede silenciar).
- El **botón grande**: un clic confirma la toma si está sonando, o vincula si no.
- Cuentas regresivas: próxima toma, próxima sincronización, "no confirmó" a los 3 min.
- Controles "solo simulador": Wi-Fi prendido/apagado, pilas en mV, **Sincronizar ahora**, intervalo de sync de 1 min, **alarma de prueba en 2 min**, corte de energía, modo configuración.
- Paneles: alarmas con su versión, cola de eventos, pedidos y respuestas, log y **"lo que le llegó a los contactos"** (los avisos con su estado).
- Pestaña **Todos**: una tarjeta por pastillero, con quién está vinculado y la cuenta regresiva de la vinculación pendiente.

**Cómo usarlo en la presentación para que el público pruebe:**

1. Tocá **Nuevo pastillero**. En "Apodos" escribí uno por línea ("Mesa 1", "Mesa 2"; nunca nombres completos). Dejá prendido **Vincular solo** y tocá **Crear** (hasta 10 por vez).
2. **Copiar la lista** te da `apodo: código`. A cada persona le das **su** código y el usuario del bot, **@Pastillero_pruebas_bot** (se llama **PastiYa**).
3. La persona escribe "hola" y manda el código. En **Todos**, la tarjeta pasa a "Esperando el botón". **Vincular solo** aprieta el botón por vos en pocos segundos.
4. La persona acepta y carga un remedio. Para que aparezca ya en la casilla, tocá **Sincronizar ahora** o poné el intervalo en 1 min.
5. Cuando suena, la tarjeta se marca y suena el buzzer. **Confirmar la toma** hace como si la hubiera tomado; si no tocás nada, a los 3 min le llega "Ojo: no confirmó…".

Cuidados: con "Vincular solo" prendido, **cualquiera** que mande ese código queda vinculado. Dá cada código a una sola persona y apagalo en la tarjeta cuando ya esté vinculada. "Vincular solo" nunca aprieta mientras suena una alarma.

### 8.2 · El panel `/admin`

HTML simple en el mismo servidor, protegido con `ADMIN_TOKEN`. **Sin `ADMIN_TOKEN` en el `.env`, el panel ni siquiera se registra.** Hay que mandar la cabecera `Authorization: Bearer <token>`, y un navegador común no la manda solo: por eso, **en la demo, mostrá el simulador web** (que usa el admin por dentro) y dejá el panel para diagnóstico.

| Dirección | Qué muestra |
|---|---|
| `/admin` | Pastilleros: código, último contacto, pilas, versión, alarmas activas, contactos (enmascarados, con consentimiento y BAJA) y la vinculación pendiente |
| `/admin/devices/PB-TKW37M` | Alarmas, últimas tomas, avisos con estado y error (con botón **Reenviar**), últimos eventos |
| `/admin/lookup?phone=1234` | "No me llegó": busca por los últimos 4 o más dígitos del contacto |
| `/admin/metrics` | Avisos por estado en 24 h, eventos por tipo, contadores y latencias |
| `/admin/provision` | Dar de alta un pastillero nuevo (el secreto se muestra **una sola vez**) |

Agregando `?format=json` se obtiene JSON. Los teléfonos y chats salen siempre enmascarados (`***1234`).

Para consultarlo desde PowerShell **sin mostrar el token** (en la carpeta del servidor):

```powershell
$t = ((Select-String -Path .env -Pattern '^ADMIN_TOKEN=(.+)$').Matches[0].Groups[1].Value).Trim('"')
Invoke-RestMethod -Uri 'http://127.0.0.1:3000/admin?format=json' -Headers @{ Authorization = "Bearer $t" } | ConvertTo-Json -Depth 6
Remove-Variable t
```

---

## 9 · Todos los comandos `npm run`

Se corren en una terminal abierta en la carpeta del servidor (`cd C:\Pastillero\pastiya-migracion\2-proyecto\Pastillero`). Los que tocan Telegram, la IA o la base real: **solo con el servidor apagado si leen el bot**, y nunca en dos PCs a la vez.

| Comando | Para qué sirve |
|---|---|
| `npm run dev` | Prende el servidor con recarga automática (es lo que usa el icono PastiYa, `Abrir-PastiYa.cmd`) |
| `npm run build` | Compila el TypeScript a `dist\` |
| `npm run start` | Prende la versión compilada (`node dist/server.js`); no se usa hoy |
| `npm run check` | Tipos + estilo + formato + pruebas unitarias (**335**, sin base). Dio **335/335** el 28/10 |
| `npm run typecheck` | Solo revisa tipos de TypeScript |
| `npm run lint` | Revisa el estilo del código |
| `npm run lint:fix` | Arregla el estilo automáticamente |
| `npm run format` | Formatea todos los archivos con Prettier |
| `npm run format:check` | Revisa el formato sin cambiar nada |
| `npm test` | Pruebas unitarias (Vitest) |
| `npm run test:watch` | Pruebas unitarias que se repiten al guardar |
| `npm run test:int` | Pruebas de integración contra la base `pastillero_test` (**118**). Dio **118/118** el 28/10 |
| `npm run db:generate` | Genera el cliente de Prisma (después de `npm ci`) |
| `npm run db:migrate` | Crea una migración nueva (solo desarrollo) |
| `npm run db:deploy` | Aplica las migraciones pendientes a la base (PC nueva o actualización) |
| `npm run db:studio` | Abre Prisma Studio para mirar las tablas en el navegador |
| `npm run provision:device` | Da de alta un pastillero: código + secreto (`-- --json` para salida JSON; `--tz`, `--code`). El secreto se ve una sola vez |
| `npm run link:contact` | Vincula un contacto a mano, sin bot (`--code --channel --external-id --role`; `--no-optin`, `--no-ringing`, `--no-confirmed`) |
| `npm run telegram:webhook` | `-- info`, `-- set` o `-- delete` del webhook de Telegram (tiene que estar **sin** webhook para el polling) |
| `npm run wa:templates` | Plantillas de WhatsApp (no se usa: el canal es Telegram) |
| `npm run wa:webhook` | Webhook de WhatsApp (no se usa) |
| `npm run wa:send-test` | Mensaje de prueba por WhatsApp (no se usa) |
| `npm run forget:link` | Borra un contacto y sus datos (`--channel --external-id --yes`); deja auditoría con el número enmascarado |
| `npm run rotate:kek` | Cambia la clave maestra `DEVICE_SECRET_KEK` re-cifrando los secretos (`--new-kek`). Delicado |
| `npm run reset:device` | Deja un pastillero como nuevo: desvincula, apaga alarmas, sube la versión; conserva código y secreto (`--code --yes`) |
| `npm run sim:device` | Simulador de pastillero por consola (`--code --secret --time-scale`) |
| `npm run sim:web` | Simulador web en http://127.0.0.1:4100 (`--backend --port --store`) |
| `npm run eval:ai` | Corre los 71 casos de prueba de la IA de texto (`--strict`, `--only`, `-v`, `--resume`) |
| `npm run eval:stt` | Prueba la transcripción con los audios de `eval\audio\` |
| `npm run ai:smoke` | Prueba corta: el modelo existe, contesta bien y Groq transcribe. Dio **OK** el 28/10 |
| `npm run e2e:real` | Recorrido completo con IA real y canal falso (no usa Telegram); crea y borra todo. Dio **11/11** el 28/10, con IA real (texto y audio) |

`scripts\backup.sh` y `scripts\restore.sh` son para Linux con cifrado `age`: **en esta notebook no se usan**; se usan los `.cmd` de la sección 12.

---

## 10 · Variables del `.env` (solo nombres)

El `.env` está en la carpeta del servidor (no se abre ni se comparte). La plantilla con explicaciones es `.env.example`. `src\config.ts` valida todo al arrancar.

**Valores de esta etapa** (no son secretos): `CHANNEL=telegram`, `TELEGRAM_POLLING=true`, `LLM_PROVIDER=gemini`, `STT_PROVIDER=groq`, `WORKER_ENABLED=true`.

| Grupo | Variables |
|---|---|
| **Infraestructura** | `NODE_ENV`, `PORT`, `HOST`, `LOG_LEVEL`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`, `DATABASE_URL`, `TEST_DATABASE_URL`, `PUBLIC_BASE_URL`, `DEFAULT_TZ`, `ADMIN_TOKEN`, `DEVICE_SECRET_KEK`, `SENTRY_DSN`, `CLOUDFLARE_TUNNEL_TOKEN`, `WORKER_ENABLED`, `OPS_ALERT_CHANNEL`, `OPS_ALERT_EXTERNAL_ID`, `ALERT_FAILED_RATE` |
| **Respaldos (solo los scripts de Linux)** | `BACKUP_AGE_RECIPIENT`, `BACKUP_AGE_IDENTITY`, `BACKUP_DIR`, `BACKUP_REMOTE`, `BACKUP_KEEP` |
| **Canal Telegram** | `CHANNEL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_POLLING` |
| **Canal WhatsApp (sin usar)** | `META_PHONE_NUMBER_ID`, `META_WABA_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_VERSION` |
| **IA** | `LLM_PROVIDER`, `LLM_MODEL`, `LLM_MIN_CONFIDENCE`, `LLM_TIMEOUT_MS`, `STT_PROVIDER`, `STT_MODEL`, `FFMPEG_CMD`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, `AI_LLM_DAILY_CAP`, `AI_AUDIO_DAILY_MINUTES_CAP` |
| **Comportamiento** | `PERIOD_CUTOFF_HOUR`, `SYNC_INTERVAL_MIN`, `MISSED_FALLBACK_MIN`, `UNREACHABLE_AFTER_MIN`, `DEVICE_DOWN_MULTIPLIER`, `BATTERY_LOW_MV`, `RINGING_TTL_S`, `MAX_LINKS_PER_DEVICE`, `DRAFT_EXPIRY_MIN`, `RETENTION_EVENTS_DAYS`, `RETENTION_OCCURRENCES_DAYS` |

Las más delicadas: `TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `TEST_DATABASE_URL`, `ADMIN_TOKEN` y `DEVICE_SECRET_KEK`. **Si se pierde o cambia `DEVICE_SECRET_KEK`, el pastillero PB-TKW37M deja de poder conectarse** (habría que darlo de alta de nuevo). Por eso se guarda el `.env` en el zip de secretos con `Guardar-Secretos.cmd`.

Defaults de comportamiento (de `src\config.ts`): `PERIOD_CUTOFF_HOUR` 15 (antes de las 15 es "día", después "noche"), `SYNC_INTERVAL_MIN` 60, `MISSED_FALLBACK_MIN` 5, `UNREACHABLE_AFTER_MIN` 10, `DEVICE_DOWN_MULTIPLIER` 3, `BATTERY_LOW_MV` 3755, `RINGING_TTL_S` 600, `MAX_LINKS_PER_DEVICE` 2, `DRAFT_EXPIRY_MIN` 60, `RETENTION_EVENTS_DAYS` 90, `RETENTION_OCCURRENCES_DAYS` 180, `LLM_MIN_CONFIDENCE` 0,6, `LLM_TIMEOUT_MS` 8000, `AI_LLM_DAILY_CAP` 40, `AI_AUDIO_DAILY_MINUTES_CAP` 10.

---

## 11 · Límites que conviene conocer

| Límite | Valor | Qué pasa si se pasa |
|---|---|---|
| Llamadas a la IA de texto por contacto y por día | `AI_LLM_DAILY_CAP` = 40 | El bot avisa una vez por mensaje ("Por hoy ya usamos mucho el asistente…") y sigue con botones |
| Minutos de audio por contacto y por día | `AI_AUDIO_DAILY_MINUTES_CAP` = 10 | Igual: aviso y botones |
| Largo de un audio | 120 s | "No pude escuchar bien el audio. ¿Me lo escribís?" |
| Largo de un mensaje | 1.000 caracteres | No pasa por la IA y termina en el menú de botones |
| Espera a la IA por intento | `LLM_TIMEOUT_MS` (8000 ms por defecto; el valor real del `.env` **(a verificar)**) | Pasa al menú de botones. En el plan gratis de Gemini la latencia medida fue de 1,1 a 37 s; la documentación recomienda 20000 ms mientras se use el plan gratis |
| Intentos de IA por mensaje | 2 llamadas, hasta 3 procesamientos | Botones |
| Mensajes de un número sin vincular | 8 por hora (`UNLINKED_MAX_PER_HOUR`) | Avisa una vez y después calla; se destraba con `npm run reset:spam` |
| Contactos por pastillero | 2 (un titular, un cuidador) | "Ese pastillero ya tiene dos personas vinculadas…" |
| Vinculación pendiente | 10 min, una por pastillero | Hay que mandar el código de nuevo |
| Pedidos del pastillero | 60 cada 10 min | Respuesta 429 (un firmware en bucle) |
| Panel admin | 60 pedidos por minuto por IP | 429 |
| Plan gratis de **Gemini** | Límites por minuto y por día de Google; la cuota diaria se renueva a la medianoche del Pacífico. Valores exactos **(a verificar en aistudio.google.com)** | Error 429 → el bot pasa a botones |
| Plan gratis de **Groq** | Según los encabezados que mostró `ai:smoke` en septiembre: 2000 pedidos y 7200 segundos de audio **(a verificar el período)** | Error → "¿Me lo escribís?" |
| Lectores del bot | **Uno solo** (polling). Sin webhook | Dos servidores se pisan |

**Privacidad:** en el plan gratis de Gemini, Google puede usar lo que se le manda para mejorar sus productos. En la demo, **no uses datos médicos reales**. Antes de tener usuarios de verdad hay que pasar Gemini al plan pago.

**Lo que nunca llama a la IA:** los botones, las listas, los avisos, los trabajos programados y los números sin vincular.

**Lo que no hace el bot hoy:** "día por medio", respuestas por audio, intervalos que no sean 6, 8, 12 o 24 horas, avisar cuando vence una vinculación sin botón.

---

## 12 · Respaldos de la base

La base guarda lo importante: el pastillero registrado (con su secreto cifrado), los vínculos de Telegram, las alarmas y el historial.

### Respaldar: `C:\Pastillero\Respaldar-Base.cmd`

1. Doble clic.
2. Lee la conexión del `.env` sin mostrarla y corre `pg_dump` (formato propio de PostgreSQL).
3. Deja el archivo en `C:\Pastillero\respaldo-servidor\pastiya-db-AAAA-MM-DD_HHmm.dump` y muestra su tamaño.

Último respaldo al escribir esto: `pastiya-db-2026-10-28_1627.dump` (28/10, 16:27). Hacé uno nuevo cada vez que cambien alarmas o vínculos importantes y antes de copiar la carpeta a otra PC.

### Restaurar: `C:\Pastillero\Restaurar-Base.cmd`

1. Doble clic. Toma **el respaldo más nuevo** de `respaldo-servidor` (o uno puntual: `Restaurar-Base.cmd -Dump RUTA`).
2. Pregunta: hay que escribir **SI** (en mayúsculas). **Reemplaza** lo que haya en la base.
3. Corre `pg_restore --clean --if-exists`. Algunos avisos de "no existe" son normales en una base nueva.

**Requisito:** el **mismo `.env`** de la PC original, sobre todo `DEVICE_SECRET_KEK`. Con otro `.env`, la base se restaura pero el pastillero no puede firmar. En una PC nueva, antes de restaurar: crear usuario y bases, `npm ci`, `npm run db:generate`, `npm run db:deploy` (detalle en `09-TRASPASO-OTRA-PC-Y-OTRO-CLAUDE.md`).

**Los secretos aparte:** `Guardar-Secretos.cmd` guarda el `.env` y el `.env.pgsuper` en el zip `pastiya-SECRETOS-<fecha>.zip`. Nunca lo compartas ni lo subas a internet.

---

## 13 · Llevar el pastillero a otra red

El bot de Telegram anda desde cualquier lado, porque es la notebook la que sale a internet a buscar los mensajes. **El que necesita llegar a la notebook es el pastillero**, con HTTP simple (el firmware acepta `server http://host[:puerto]`, **sin https**): por la red local (Caso A) o, desde cualquier otra red, por el túnel a internet (Caso B).

### Caso A · Pastillero y notebook juntos en una red nueva (por ejemplo, la presentación)

1. Conectá la notebook a la red nueva. Ideal: **hotspot del celular en 2,4 GHz** (muchas redes públicas no dejan que los equipos se vean entre sí).
2. Conectá el pastillero a esa red: **Menú → Wi-Fi → Elegir red** (la clave se escribe con los botones) o `Configurar-WiFi-Pastillero.cmd` por USB.
3. Doble clic en el icono **PastiYa** (`Abrir-PastiYa.cmd`). Abre también el túnel y, si la dirección es nueva, pide el pastillero por USB y se la pasa: con eso el pastillero ya llega al servidor por internet.
4. Si preferís que hable por la red local (sin túnel), con el pastillero por USB, doble clic en **`Cambiar-Servidor-Pastillero.cmd`**. Busca la IP de la notebook en la red actual, se la pasa al pastillero (`server http://IP:3000`) y prueba un `sync`. Tiene que decir **"LISTO: el pastillero habló con el servidor."**
   - **Ojo:** la próxima vez que abras el icono **PastiYa**, te va a pedir el pastillero por USB y lo vuelve a pasar al túnel (la dirección anotada ya no coincide con la del túnel). Si querés quedarte en la red local, tocá cualquier tecla para saltear ese paso.
5. Si Windows pregunta por el Firewall para Node.js, **Permitir**. Si la red nueva queda como "Pública", Node.js ya está permitido también en públicas.

> **De vuelta en casa después de la presentación:** el pastillero probablemente tiene guardado el Wi-Fi del lugar. Hay que cargarle de nuevo la red de casa: **Menú → Wi-Fi → Elegir red**, o `Configurar-WiFi-Pastillero.cmd` con el pastillero por USB.

### Caso B · La notebook se queda en casa y el pastillero se va a otra red

La dirección `<IP-de-la-PC>` existe solo dentro de la red de casa: desde otra red, el pastillero no la alcanza. **Para eso está el túnel a internet, que anda (verificado el 28/10 con el pastillero real).**

**Cómo se usa** (antes de llevarse el pastillero, con la PC de casa prendida):

1. Doble clic en el icono **PastiYa** (`Abrir-PastiYa.cmd`). Prende servidor y bot, abre el túnel y, si la dirección es nueva, pide el pastillero por USB y se la pasa solo (sección 7.1). **Con esto alcanza.**
2. A mano (sigue existiendo): con el pastillero por USB, doble clic en **`C:\Pastillero\Abrir-Tunel.cmd`**. Corre `herramientas\abrir-tunel.ps1 -Pastillero`, que:
   - abre con `cloudflared` (instalado en `C:\Program Files (x86)\cloudflared\cloudflared.exe`) un *quick tunnel* de Cloudflare, **sin cuenta**, hacia `http://localhost:3000`, en una ventana aparte minimizada **"PastiYa - tunel a internet"**;
   - guarda la dirección pública en `registros\tunel-url.txt` (el log queda en `registros\tunel.log`);
   - si el pastillero está por USB, le pasa `server http://<xxx>.trycloudflare.com` con `herramientas\cambiar-servidor.ps1 -Url` y prueba un `sync`. (`cambiar-servidor.ps1` también acepta `-Tunel`, que toma la dirección del túnel abierto, y `-SinPausa`, que no espera Enter al final: lo usa el lanzador. Cuando sale bien, anota la dirección en `registros\pastillero-servidor.txt`.)
3. En la otra red, cargarle el Wi-Fi al pastillero: **Menú → Wi-Fi → Elegir red**.

**Qué se verificó:** por el túnel, `http://` plano contesta **200 sin redirigir** a https (que es lo que necesita el firmware), y el pastillero real registró `POST /sync -> 200` y `POST /events -> 200` a través de `http://xxx.trycloudflare.com`, con unos 200–300 ms por pedido.

**Límites:**
- **La dirección cambia** cada vez que se cierra y se vuelve a abrir el túnel: al apagar con "PastiYa - apagar", al cerrar la ventana del túnel o al reiniciar la PC. Cuando cambia, el icono **PastiYa** pide el pastillero **por USB** y se la pasa.
- Para no tener que enchufarlo nunca más haría falta un **túnel con nombre fijo**: cuenta de Cloudflare + dominio propio. Es una cuenta externa: **solo con el OK del dueño**. **Pendiente.**
- La **PC de casa tiene que quedar prendida** con el servidor y el túnel abiertos (y despierta: ver 7.3).
- Solo se publica el **puerto 3000** (el servidor). El simulador web del 4100 **no** sale por el túnel.
- El bot de Telegram anda desde cualquier lado igual, con o sin túnel.

**Si el pastillero no llega al servidor** (túnel cerrado, dirección vieja, sin Wi-Fi), pasa esto:

| Qué | ¿Anda? |
|---|---|
| El pastillero suena a horario y se confirma con CONFIRMAR | **Sí** (es autónomo) |
| El bot contesta, carga y borra alarmas | **Sí** |
| El pastillero recibe las alarmas nuevas del bot | **No**, hasta que vuelva a llegar al servidor |
| "Está sonando", "Listo: tomó", "Ojo: no confirmó" | **No** salen; en cambio llega "No tuvimos noticias…" a los 10 min de cada toma |
| "El pastillero no se conecta hace N horas" | Llega a las ~3 h y después una vez por día |
| Cuando vuelve a llegar al servidor | Manda la cola de eventos y avisa "El pastillero volvió a conectarse." |

**Otras opciones, para producción** (implican tocar el router o cuentas externas: **solo con el OK del dueño**): abrir un puerto en el router de casa hacia `<IP-de-la-PC>:3000` con la IP pública o un DNS dinámico, o llevar el servidor a una máquina en la nube con dirección fija. Ver el documento de producción. Riesgo a tener en cuenta, con túnel o con puerto abierto: el puerto 3000 expone también `/admin` (protegido por `ADMIN_TOKEN`); la API del pastillero va firmada con HMAC, con hora y número de un solo uso.

---

## 14 · Si algo no anda

| Síntoma | Qué mirar | Arreglo |
|---|---|---|
| El bot no contesta nada | ¿Están abiertas las ventanas "PastiYa - …"? ¿La notebook está suspendida? ¿Hay internet? | Doble clic en el icono **PastiYa** y leé el resumen final. Si dice "Ya estaba prendido" y el bot igual no contesta, doble clic en **"PastiYa - apagar"** y después otra vez en **PastiYa** |
| La ventana del servidor se cierra o muestra "Configuracion invalida" | Falta o está mal una variable del `.env` (el mensaje dice cuál, sin el valor) | Recuperar el `.env` del zip de secretos |
| "no se pudo arrancar" con error de base | ¿Está corriendo el servicio de PostgreSQL 16? | El icono **PastiYa** intenta prender el servicio `postgresql-16` solo. Si no puede, prenderlo en Servicios de Windows o reiniciar la PC |
| El bot contesta raro, a veces sí y a veces no, o dos veces | Otro servidor leyendo el mismo bot, o un webhook registrado | Apagar el otro servidor; `npm run telegram:webhook -- info` y, si hay, `-- delete` |
| El log dice "polling de Telegram fallo; se reintenta en 5 s" una y otra vez | Sin internet, token inválido o webhook registrado | Revisar internet; `telegram:webhook -- info` |
| Todo termina en "No te entendí bien. Elegí una opción:" | IA lenta (plan gratis) o caída, o tope diario | Usar los botones; probar `npm run ai:smoke` con el servidor apagado; subir `LLM_TIMEOUT_MS` a 20000 |
| Los audios siempre dan "¿Me lo escribís?" | ffmpeg no está en el PATH, tope de audio o Groq caído | `ffmpeg -version` en una terminal; `npm run ai:smoke` |
| Mandé el código y apreté CONFIRMAR pero no llega el consentimiento | ¿El pastillero llegó al servidor? (sin Wi-Fi o con otra IP, el botón no viaja) ¿Pasaron más de 10 min? | Doble clic en el icono **PastiYa** con el pastillero por USB (le pasa la dirección del túnel), o `Cambiar-Servidor-Pastillero.cmd` si están en la misma red; después mandar el código de nuevo y apretar CONFIRMAR |
| Cargué una alarma y el pastillero no sonó | No sincronizó todavía | Apretar CONFIRMAR en reposo después de cargar; o esperar la sincronización horaria |
| Llega "No tuvimos noticias del pastillero…" | El pastillero no avisó que sonó: sin Wi-Fi, otra red sin túnel, dirección del túnel vieja, IP de la notebook cambiada, Firewall | Ver sección 13; `Cambiar-Servidor-Pastillero.cmd` en la misma red, o, desde otra red, volver a abrir el icono **PastiYa** con el pastillero por USB (le pasa la dirección nueva del túnel; también vale `Abrir-Tunel.cmd`) |
| No llega "Está sonando" pero sí "Listo: tomó" | Es correcto si hay cuidador: "Está sonando" va solo al titular. O se venció (vale 10 min) | Ver sección 6.1 |
| No llega ningún aviso | El contacto no aceptó el consentimiento o pidió BAJA | Escribir "acepto" o "ALTA" |
| El pastillero no conecta y el log dice `401` | Hora del pastillero corrida más de 5 min, secreto distinto o `DEVICE_SECRET_KEK` cambiada | Que el pastillero sincronice hora por NTP; mismo `.env` |
| `Cambiar-Servidor-Pastillero.cmd` dice "No vi la respuesta del servidor" | Firewall, red en Pública sin permiso, pastillero en otra red | Red en Privada, Node.js permitido, misma red |
| Error 429 en el log del pastillero | Más de 60 pedidos en 10 minutos | Normalmente un firmware en bucle: reiniciar el pastillero |
| El log dice "cola de pg-boss con politica distinta a la esperada" | Quedó una cola de otra versión del código | Con el servidor apagado, borrar el esquema `pgboss` (se recrea solo; se pierden trabajos pendientes). Hacer respaldo antes |

**Mirar la base sin el panel** (desde la carpeta del servidor): `npm run db:studio` abre las tablas en el navegador. En la tabla `notification`, `delivery_status` dice qué pasó con cada aviso: `queued` con 0 intentos = el trabajo no corrió; `queued` con intentos = está reintentando (`last_error` dice por qué); `sent` = salió; `expired` = se venció antes de salir; `failed` = 5 intentos o error definitivo. Si no hay fila: el contacto no tenía consentimiento, pidió BAJA o el aviso no le correspondía.

---

## 15 · Qué material quedó viejo

Estos documentos describen planes anteriores; sirven de fondo pero **no** de guía:

- `historia\PLAN-BOT.md`: la parte de **Docker Desktop y WSL** es obsoleta (la base quedó instalada directo en Windows). También dice que el Wi-Fi se configura con una red "Pastiya-XXXX" desde el celular: con esta placa clon eso no funciona con el Samsung; se usa **Menú → Wi-Fi → Elegir red** o el cable.
- `docs\estado.md`, `docs\runbook.md` y la `spec.md` de la carpeta del servidor: describen Docker Compose, Cloudflare Tunnel, el reloj DS3231 y WhatsApp en producción. **Las reglas del bot y de los avisos siguen valiendo**; la parte de despliegue no aplica a esta notebook. Los comandos `docker compose exec postgres psql …` del runbook se reemplazan por `npm run db:studio` o por `psql` de `C:\Program Files\PostgreSQL\16\bin`.
- `.env.example`: los comentarios de Docker y túnel son de la etapa anterior; los nombres de variables siguen valiendo.
- `pastiya-migracion\1-contexto\` y `pastiya-migracion\2-proyecto\analisis\`: armado viejo (CONFIRMAR en D3, LED en D4, divisor de 27k), deep sleep, DS3231 y Docker. Superado.
- Lo vigente manda desde `10-CONTEXTO-TECNICO-PARA-CLAUDE.md`, `historia\PROBLEMAS.md` y `09-TRASPASO-OTRA-PC-Y-OTRO-CLAUDE.md`.
