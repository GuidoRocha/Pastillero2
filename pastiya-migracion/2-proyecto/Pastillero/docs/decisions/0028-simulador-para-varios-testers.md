# 0028 — Simulador web para varios testers a la vez

Fecha: 2026-09-23 · Estado: aceptada · Posterior a v0.1.0 · **Amplía ADR 0026 y spec §13**

## Contexto

La idea es dar a probar el bot a varias personas a la vez, cada una con su Telegram y su
pastillero. Todavía no hay pastilleros físicos para repartir, así que cada tester usa uno
simulado. Hay dos formas de hacerlo:

- que cada tester maneje su pastillero desde su navegador;
- que los pastilleros queden en la PC de quien coordina la prueba.

La primera obliga a sacar el simulador de `127.0.0.1`, algo que ADR 0026 descarta. Se
eligió la segunda: quien coordina ve todos los pastilleros y aprieta los botones por los
testers.

Para eso faltaban tres cosas:

- crear varios pastilleros sin repetir el diálogo para cada uno;
- saber de qué tester es cada código;
- enterarse cuándo un tester mandó su código, porque desde ese momento hay 10 minutos para
  apretar el botón.

## Decisiones

### Alta en lote con apodo local

"Nuevo pastillero" crea entre 1 y 10 pastilleros de una vez, cada uno con un apodo
opcional.

- Se provisionan de a uno por el admin, porque el admin tiene un tope de 60 pedidos por
  minuto.
- Si uno falla a mitad de camino, la respuesta dice cuántos se crearon y con qué códigos.
- El apodo queda solo en `.device-sim/<código>.json` y nunca viaja al backend: la spec no
  guarda nombres (§11 y §17). La vista recomienda no usar nombres completos.
- Al terminar, la vista muestra la lista `apodo: código` con un botón para copiarla.

### Vista "Todos"

Una tarjeta por pastillero muestra:

- **Del simulador:** si está sonando, con la cuenta hasta el aviso de "no confirmó", la
  próxima toma, la versión y el Wi-Fi.
- **Del backend:**
  - los vínculos, con el rol, el contacto enmascarado y si ya aceptó;
  - la vinculación pendiente, con la cuenta regresiva de sus 10 minutos.
- **Acciones:** el botón (confirma si suena y vincula si no), abrir el pastillero y
  "vincular solo".

Las tarjetas se arman una vez y después solo cambian sus textos. Si se rearmaran cada 2 s,
un clic que cae justo en ese momento se perdería. En esta vista, el buzzer suena cuando
suena cualquiera de los pastilleros.

### El admin muestra la vinculación pendiente

La lista y el detalle del admin, en HTML y en JSON, incluyen `pendingPairing`: la
vinculación pendiente que no venció, con el canal, el rol, el vencimiento y el contacto
enmascarado. Hay a lo sumo una por pastillero (ADR 0010). También le sirve a quien opera,
para responder "le mandé el código y no pasa nada".

### "Vincular solo"

Es una opción por pastillero que viene prendida en el alta. Cuando el admin muestra una
vinculación pendiente de ese pastillero, el simulador aprieta el botón una vez: para
reconocer cada vinculación usa el código y el vencimiento.

- Nunca lo aprieta mientras suena una alarma, porque confirmaría la toma, ni con el portal
  Wi-Fi abierto. En esos casos lo intenta de nuevo en la próxima consulta.
- Solo existe en el simulador. En el pastillero real, apretar el botón físico prueba que
  quien se vincula lo tiene en la mano.
- Con esta opción, cualquiera que tenga el código queda vinculado. Por eso cada código va a
  una sola persona, y la vista muestra quién quedó vinculado. El tope de dos vínculos por
  pastillero sigue (ADR 0003).

### Una sola consulta al admin, y solo si hace falta

El simulador hace una consulta a `GET /admin` para todos los pastilleros, cada 4 s. Solo
consulta en dos casos:

- la vista la pidió en los últimos 15 s;
- algún pastillero tiene "vincular solo" prendido.

Una consulta en curso se comparte, así que nunca hay dos a la vez. Sin eso, el simulador le
pegaría al admin todo el día y le llenaría el log al backend.

El panel "lo que le llegó a los contactos" se actualiza solo con un pastillero abierto.
Sin `ADMIN_TOKEN`, no hay datos del backend ni "vincular solo".

## Alternativas descartadas

- **Que cada tester abra su pastillero en su navegador:** expone el simulador fuera de
  `127.0.0.1` (ADR 0026).
- **Que el backend le avise al simulador cuando alguien manda un código:** acopla el
  backend a una herramienta de desarrollo. La consulta al admin usa lo que ya existe.
- **Guardar el apodo en el backend:** sería un dato personal que la spec no guarda.

## Consecuencias

- Archivos:
  - `scripts/lib/sim/admin-watch.ts` (nuevo);
  - `scripts/lib/sim/{device,registry,state,web-server}.ts`, `scripts/sim-web.ts`;
  - `scripts/sim-web/{index.html,app.js,style.css}`;
  - `src/modules/admin/{repository,routes,html}.ts`.
- Tests:
  - 8 unitarios: apodo, botón de vincular y consultas al admin;
  - 2 de integración del simulador web: alta en lote, y "vincular solo" contra el backend
    real;
  - 1 de integración del admin: vinculación pendiente enmascarada.
- Runbook §8, "Varios testers a la vez".
