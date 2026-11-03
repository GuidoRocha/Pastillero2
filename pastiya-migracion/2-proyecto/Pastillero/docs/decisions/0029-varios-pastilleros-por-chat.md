# 0029 — Varios pastilleros por chat, códigos más fáciles y desvincular desde el chat

Fecha: 2026-10-28 · Estado: aceptada · **Cambia ADR 0003 y spec §4, §8 y §9**

## Contexto

Hasta acá `channel_link` era único por (`channel`, `external_id`): un chat, un pastillero.
Un cuidador que atiende a dos personas, o una persona con dos pastilleros, no podía. Además:

- el código había que escribirlo casi perfecto (`PB-` + seis caracteres);
- no había forma de vincular con un toque desde Telegram;
- los textos decían "escribime desvincular", pero esa palabra no hacía nada.

## Decisiones

### A. Varios pastilleros por chat

- **Esquema** (migración `20261028120000_channel_link_multi_device`): el índice único pasa a
  (`channel`, `external_id`, `device_id`), y se agrega `channel_link.selected_at`
  (`timestamptz`, nullable). Sigue el tope de 2 links por pastillero, uno por rol (ADR 0003),
  en el dominio.
- **Pastillero seleccionado.** Cada chat habla de un pastillero por vez. `resolveLink` (y
  `findLink`, y el camino por BSUID de WhatsApp) devuelve el link del chat con el
  `selected_at` más reciente; si ninguno lo tiene (links viejos), el `linked_at` más
  reciente. Por BSUID se busca el chat de ese BSUID y se elige igual entre todos sus links.
  `last_inbound_at` y el BSUID se actualizan en todos los links del chat: la ventana de 24 h
  de WhatsApp es del número, no del pastillero.
- **Vincular otro.** Un chat vinculado que manda un código válido (con PB adelante en
  cualquier paso; sin PB solo sin borrador abierto, ver B) arranca la vinculación de ese
  pastillero igual que un chat nuevo: botón en 10 minutos, reglas de rol y de tope. La
  conversación del pastillero actual no cambia de paso: la vinculación vive en `pairing`.
  Si el chat ya tiene ese pastillero, se contesta "ya estás vinculado" y se selecciona.
  Al confirmar con el botón, el link nuevo queda seleccionado y se pide su consentimiento
  (el consentimiento sigue siendo por link). Antes de abrir un pairing se cierra el que el
  mismo contacto tuviera abierto para otro pastillero (el índice parcial admite uno por
  contacto; antes, mandar un segundo código distinto dentro de los 10 minutos fallaba).
- **Cambiar.** "cambiar pastillero", "cambiar de pastillero", "mis pastilleros", "otro
  pastillero", "elegir pastillero": palabras fijas, como BAJA o cancelar, **nunca el LLM**.
  Con 2 o más, lista con los códigos (el actual dice "(este)"); al tocar uno se selecciona y
  se contesta "Ahora hablamos del pastillero PB-XXXXXX." El borrador del anterior se descarta.
  Con uno solo, se explica que para sumar otro manda su código. El payload del botón lleva el
  id del link, y el comando verifica que ese link sea de este mismo chat.
- **Qué pastillero.** Con 2 o más links en el chat:
  - toda respuesta del bot sobre alarmas (lista, preguntas, confirmaciones, "Listo...") va
    con el prefijo `PB-XXXXXX: ` (`texts.deviceTag`). Lo hace el reducer, que sigue puro:
    el orquestador le pasa `chatLinks` (los links del chat, el seleccionado primero);
  - los avisos del outbox (`ringing`, `confirmed`, `missed`, `late_confirmed`,
    `local_change`, `device_unreachable`, `device_down`, `device_back`, `battery_low`,
    `optout_notice`) y el pedido de consentimiento llevan el mismo prefijo en el texto
    congelado, **solo en Telegram y fake**. En WhatsApp sale la plantilla aprobada, con sus
    variables, sin cambios (cambiarla exige otra aprobación de Meta). El outbox pregunta al
    repositorio el código y cuántos links tiene el chat de cada destinatario; el prefijo es
    una función pura (`tagForChat`).
- **BAJA / ALTA** valen para el chat entero: apagan o prenden los avisos de todos sus
  pastilleros (Meta exige respetar la baja del número). La respuesta va sin prefijo. Con un
  solo pastillero y sin consentimiento sigue como antes (se pide el consentimiento); con
  varios, la baja se respeta aunque el seleccionado todavía no haya aceptado.

### B. Códigos más fáciles (el formato guardado no cambia)

- `normalizeDeviceCode` tolera mayúsculas o minúsculas, espacios, puntos, guiones, guion
  bajo y el `PB` faltante: "pb tkw37m", "TKW37M", "pbtkw37m", "pb-tkw 37m" → `PB-TKW37M`.
  `isDeviceCode` sigue validando solo la forma canónica.
- `parseDeviceCode` / `findDeviceCode` buscan un código en un mensaje libre, de forma
  segura:
  - **con PB adelante**: el mensaje entero, sin separadores, es "PB" + seis caracteres del
    alfabeto. Es explícito y vale en cualquier paso;
  - **sin PB**: solo si el mensaje es **una sola palabra** de seis caracteres del alfabeto,
    con al menos una letra y al menos un número. Así "ayudar" (sin números) o "a las 22"
    (varias palabras) no se toman por códigos. En un chat vinculado, además, solo sin
    borrador abierto (pasos `idle` y `menu`): en medio de un borrador va al LLM como
    siempre. Un código sin números (~18 % de los generados) se escribe con el PB adelante.
- El reducer de un chat sin vincular usa el mismo parser.
- **Deep link de Telegram**: `https://t.me/<bot>?start=PBTKW37M`. Telegram manda
  "/start PBTKW37M" (el payload solo admite `[A-Za-z0-9_-]`); el bot arranca la vinculación
  directo, en un chat nuevo o en uno ya vinculado. `npm run link:device -- --code PB-XXXXXX
--bot <usuario>` imprime el link, sin red ni base (sirve para un QR en la caja).

### C. Desvincular desde el chat

- "desvincular", "desvincularme" (palabras fijas) → "¿Querés desvincularte del pastillero
  PB-XXXXXX?" con Sí / No. El "Sí" lleva el id del link y el comando verifica que sea de este
  chat. Vale también para un link todavía sin consentimiento.
- Con "Sí" se borra **solo** el link de este chat a ese pastillero: en cascada su estado de
  conversación y sus notificaciones; los mensajes entrantes quedan con `link_id` en null,
  igual que hoy (su `raw` se purga a los 30 días). Queda `channel_link.unlinked` en
  `audit_log` con el contacto enmascarado y su hash, como `forget` y `reset`.
- **Las alarmas no se tocan**: la otra persona puede seguir usando el pastillero. Si era el
  último link, quedan como estaban y el pastillero sigue sonando; para dejarlo en cero está
  `npm run reset:device`.
- La otra persona vinculada a ese pastillero, si tiene consentimiento y no pidió BAJA,
  recibe un texto corto. Va como las respuestas, después del commit y sin outbox: es una
  cortesía, no una notificación del pastillero, y no tiene plantilla de WhatsApp (fuera de la
  ventana de 24 h no sale y queda en el log).
- Respuesta: "Listo, ya no estás vinculado al pastillero PB-XXXXXX. Para volver a
  vincularte, mandame su código." Si al chat le quedan otros, se selecciona el más reciente y
  se dice cuál. Ahora es cierto lo que ya decían `deviceFull` y la ayuda.
- El tope por hora de un número sin vincular se cuenta desde el último desvincular de ese
  contacto (si fue hace menos de una hora): lo que mandó mientras estaba vinculado no le
  impide volver a mandar el código. Desde el [ADR 0030](0030-guardas-de-la-version-final.md)
  el tope es de 8, cuentan solo los mensajes procesados sin ningún link y el primero que se
  pasa recibe un aviso.

## Alternativas descartadas

- **Un chat por pastillero** (que el cuidador use dos cuentas): no es razonable para un
  adulto mayor ni para su familia.
- **Preguntar el pastillero en cada mensaje**: demasiadas preguntas; se eligió un
  seleccionado con el código a la vista.
- **Prefijar también las plantillas de WhatsApp**: exige plantillas nuevas aprobadas por
  Meta. Queda pendiente para cuando haya WhatsApp en producción con varios pastilleros.
- **Que desvincular desactive las alarmas**: rompería al otro vinculado. El reset completo
  sigue siendo una operación de admin.
- **Aviso de desvincular por el outbox**: pedía un tipo de notificación y una plantilla
  nuevos para un mensaje de cortesía.
