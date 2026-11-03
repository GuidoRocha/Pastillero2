# Pastiya: todo el proyecto para pasar a otra PC

Este zip se armó el **27/10/2026**. Tiene todo lo del proyecto Pastiya (el pastillero inteligente) y todo lo del chat con Claude de ese día: el código con su historial de git, el diagnóstico de la placa, el plan de rearmado, los informes, el chat completo, la memoria de Claude, las fotos, el manual y el respaldo de la flash.

Está pensado para descomprimirse en `C:\Pastiya`. Queda `C:\Pastiya\pastiya-migracion`, y todas las instrucciones usan esa ruta.

## Por dónde empezar

0. **En la PC vieja, antes de dejarla:** hacé allá el paso 0 de `1-contexto/MIGRAR.md`. Sobre todo, `docker compose stop` en la carpeta del backend (el bot admite una sola PC conectada: si quedan dos, se pisan) y desenchufar la placa. Si ya estás en la PC nueva y no lo hiciste, hacelo antes de levantar el backend acá.
1. **Abrí `3-revision-instalaciones/index.html`** con doble clic. Es la web con el plan de rearmado (con casillas para tildar), el dibujo de la placa y todos los informes.
2. **Seguí `1-contexto/MIGRAR.md`** para instalar los programas y dejar todo andando en esta PC.
3. **Abrí Claude Code en esta carpeta raíz** (`C:\Pastiya\pastiya-migracion`, nunca una subcarpeta) y pedile que lea `1-contexto/CONTEXTO.md`.

## Qué hay en cada carpeta

| Carpeta o archivo | Qué tiene |
| --- | --- |
| `LEEME.md` | Esta página |
| `CLAUDE.md` | Las instrucciones que Claude Code lee automáticamente al abrir esta carpeta |
| `1-contexto/` | `CONTEXTO.md` (todo lo que se sabe del proyecto), `MIGRAR.md` (la instalación), `memoria-claude/` (la memoria de Claude, ya corregida) y `chat/` (el chat legible y el transcript original) |
| `2-proyecto/` | Una copia exacta de la carpeta del proyecto de la PC vieja, más `herramientas/` (los scripts del chat, que en la PC vieja estaban en la carpeta temporal de la sesión). Así funcionan todas las rutas de los informes, los scripts y la memoria |
| `2-proyecto/Pastillero/` | El backend (Node), con su historial de git (rama `main`) |
| `2-proyecto/PastilleroFirmware/` | El firmware (PlatformIO, ESP8266), con su historial de git (rama `master`) y los cambios del chat |
| `2-proyecto/analisis/` | El cuaderno: los informes y el plan. Es el repo privado https://github.com/GuidoRocha/pastiya-docs. Tiene además las páginas `09-contexto.md` y `10-migrar.md`, y la web viva (`index.html`) |
| `2-proyecto/herramientas/` | Los scripts del chat: carga del firmware, puerto serie, auditoría, recorte de fotos, control de secretos |
| `2-proyecto/respaldo-flash/` | El respaldo de la flash original de la placa. **Nunca lo borres ni lo muevas** |
| `3-revision-instalaciones/index.html` | La web en una sola página, con el contexto y la guía de migración. Es una foto del 27/10 (lo dice su pie): la viva es `2-proyecto/analisis/index.html`, que al regenerarse muestra en el pie la fecha de ese día |
| `4-hardware/manual/` | El manual de armado original en PDF, con sus figuras |
| `4-hardware/fotos-originales/` | Tus fotos, numeradas como en el chat (`1.png`, `2.webp` a `6.webp`): "foto 2", "foto 4", "foto 5"... |
| `4-hardware/fotos-recortes/` | Los recortes ampliados que se usaron en el diagnóstico |

## Qué no viene en este zip

- **Los secretos.** El `.env` del backend (el token del bot, las claves de la IA y las contraseñas) viaja aparte, en `pastiya-SECRETOS-2026-10-27.zip`. **Solo por pendrive** o en mano: nunca por mail, WhatsApp, la nube ni GitHub. Cómo usarlo: `MIGRAR.md`, paso 4.
- **`node_modules` y `.pio`.** Se regeneran solos al instalar (`npm ci` y la primera compilación del firmware).
- **Los archivos del simulador (`.device-sim`)**, a propósito: con una base de datos nueva darían error 401. El simulador web crea pastilleros nuevos.
- **La base de datos local de Docker.** En la PC nueva arranca vacía.
- **Los zips originales `Pastillero.zip` y `PastilleroFirmware.zip`.** No hacen falta: el código y su historial de git están en `2-proyecto/`.

En la PC vieja, los dos zips quedaron en `C:\Users\UsuarioViejo\Claude\Projects\Pastillero\migracion-2026-10-27\`.

## Cambios que todavía no tienen commit

| Repo | Qué quedó sin commitear (o sin subir) |
| --- | --- |
| Firmware | Nuevos: `bench/diag/` (el diagnóstico) y `scripts/audit-logger.ps1`. Modificados: `docs/bench.md` y `platformio.ini` |
| Backend | Solo `.claude/launch.json` (la configuración del simulador web para Claude Code), sin seguimiento de git. Solo se usa si abrís Claude Code en la carpeta del backend; abriéndolo en la raíz, como se recomienda, no se usa |
| Cuaderno | Las páginas `09-contexto.md` y `10-migrar.md`: commit local, sin subir a GitHub (lo último subido es `0bcbf47`). Se suben solo si vos lo decidís |

## Lo que no hay que olvidar

- **Nunca compartas el zip de secretos ni el `.env`.**
- **Solo se carga el firmware `bench_diag`.** Nunca `d1mini`, `d1mini_dev` ni otro `bench_*`: ponen D7 como salida, y en tu armado D7 es un botón a masa.
- **No borres ni muevas `2-proyecto/respaldo-flash/`.**
- **Con el USB enchufado, la llave de las pilas va apagada.**
- La web para el celu está en https://claude.ai/artifact/L1giw3ux4fCpWBjwmDwHwy. Es privada: se abre solo con tu cuenta de Claude.
