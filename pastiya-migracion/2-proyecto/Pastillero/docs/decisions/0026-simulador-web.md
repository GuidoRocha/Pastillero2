# 0026 — Simulador web del pastillero (`sim:web`)

Fecha: 2026-09-23 · Estado: aceptada · Posterior a v0.1.0 · **Amplía spec §14**

## Contexto

El simulador de consola (`sim:device`, spec §14) alcanza para los tests, pero no sirve
para dos cosas que vienen ahora:

- probar con Telegram real sin mirar una terminal;
- mostrarle el producto al cliente, incluida la decisión pendiente de si el pastillero
  lleva pantalla (spec del firmware §10).

Hace falta una vista que se parezca al pastillero y que no agregue superficie de ataque al
backend.

## Decisiones

### Proceso aparte, solo desarrollo

`npm run sim:web` levanta su propio servidor HTTP, sin framework, que escucha solo en
`127.0.0.1:4100`. Nunca llega a producción ni sale a internet:

- `scripts/` no entra en la imagen de docker, porque el Dockerfile compila solo `src/`.
- El túnel de Cloudflare apunta a `app:3000`, no a este proceso.
- Con `NODE_ENV=production`, el simulador no arranca.
- Rechaza cualquier `Host` que no sea `127.0.0.1:<puerto>` o `localhost:<puerto>`
  (protección contra DNS rebinding) y cualquier `Origin` ajeno.
- Las acciones van por POST con `Content-Type: application/json`, así que un formulario
  de otra página no puede dispararlas.
- Manda una CSP que solo permite recursos propios, y ningún recurso externo.

### Un solo núcleo para el CLI y la web

La lógica del firmware pasó a `scripts/lib/sim/device.ts` (`DeviceSimulator`), y el CLI
quedó como una capa de teclas encima. El núcleo cubre:

- la firma con HMAC y el sync por versión;
- el patrón 1 min suena / 1 min calla y el `missed` a los 3 min;
- el botón corto y el de 5 s, que abre el portal Wi-Fi `Pastillero-XXXX` por 5 min;
- la cola sin Wi-Fi, en lotes de 20 con tope de 200;
- los ids provisorios, con un contador que vuelve a 30000 cuando un sync trae el set;
- el `local_change` al salir de la edición local;
- el corte de energía, que pierde la memoria RTC y rearranca.

El estado de cada pastillero es el mismo JSON del CLI, `.device-sim/<código>.json`, fuera
de git. No hay que correr el CLI y la web con el mismo pastillero a la vez.

Las operaciones de un pastillero van de a una. Los ticks se saltean si el anterior sigue en
curso, y un lote se reenvía en el mismo despertar solo si la cola se achicó: el simulador
no puede quedar llamando en bucle.

### Los secretos se quedan en el proceso Node

El secreto de cada pastillero y el `ADMIN_TOKEN` no salen del proceso Node:

- el navegador recibe snapshots por SSE y manda acciones, validadas con zod;
- el snapshot no incluye el secreto;
- el registro de requests guarda cuerpos, status y tiempos, nunca headers;
- el test de integración verifica que ninguna respuesta ni el stream contengan el secreto
  ni el token.

"Nuevo pastillero" y "lo que le llegó a los contactos" usan el admin del backend:

- `POST /admin/provision` hace el mismo provisioning que el script y el panel;
- `GET /admin/devices/:código` en JSON trae los vínculos y las últimas 15 notificaciones,
  con los teléfonos enmascarados.

### Tiempo real y lo que se ve

- **Tiempo real:** el reloj es el real, sin `time-scale`, porque los jobs del backend
  (planner, watchdogs, heartbeat) corren en tiempo real. La vista muestra las cuentas
  regresivas: próxima toma, próximo sync, aviso de "no confirmó" a los 3 min y cierre del
  portal.
- **El pastillero:**
  - 7 columnas (lunes a domingo) por 2 filas (día y noche);
  - el LED de la casilla queda prendido toda la alarma y hace tres parpadeos al confirmar
    (spec del firmware §10);
  - el buzzer se anima y suena con Web Audio solo en el minuto que suena, y se puede
    silenciar;
  - el botón grande distingue el clic corto de los 5 s apretado.
- **Pantalla OLED opcional:** un interruptor muestra una OLED de 128×64 a 1 bit con la
  hora, la próxima toma y el estado. Sirve para decidir con el cliente si el pastillero
  lleva pantalla, algo que el firmware deja pendiente.
- **Controles "solo simulador"**, marcados como tales:
  - Wi-Fi;
  - pilas en mV;
  - sincronizar ahora;
  - intervalo de sync: el del servidor o 1 min;
  - alarma de prueba en 2 min, creada con `local_change`;
  - corte de energía;
  - modo configuración, con un solo `local_change` al salir.
- **Paneles:** alarmas con su versión, cola de eventos (pendientes, aceptados, duplicados
  y rechazados), requests y respuestas, log, y lo que le llegó a los contactos.

Alternativas descartadas:

- WebSocket: alcanza con SSE para empujar el estado y POST para las acciones.
- Un framework de UI: la vista es HTML y JS sin dependencias.
- Servir la vista desde el backend: no puede existir en producción.

## Consecuencias

- Archivos:
  - `scripts/lib/sim/{state,device,registry,web-server}.ts`;
  - `scripts/sim-web.ts`;
  - `scripts/sim-web/{index.html,app.js,style.css}`;
  - `scripts/device-sim.ts` sobre el núcleo.
- Tests: 13 unitarios del núcleo con un backend falso y reloj controlado, y 11 de
  integración que manejan el servidor por su API contra el backend real.
- Siguiendo la regla de ids provisorios del firmware, el simulador encontró un bug del
  servidor (ADR 0027).
- Runbook §8, "Simulador web".
