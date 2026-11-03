# 01 · Qué es PastiYa y cómo funciona (desde cero)

## La idea en una frase

**PastiYa es un pastillero que suena a la hora de cada pastilla y le avisa al cuidador por Telegram si se tomó o no.** Las pastillas se cargan hablándole a un bot, por texto o con un audio.

## Las tres piezas

```
 ┌────────────────────┐   Wi-Fi + internet   ┌────────────────────────┐   Telegram   ┌──────────────┐
 │ 1. EL PASTILLERO   │ ◄──────────────────► │ 2. EL SERVIDOR         │ ◄──────────► │ 3. EL BOT    │
 │ placa ESP8266,     │  "¿hay cambios?"     │ (en la notebook)       │              │ en el celu   │
 │ pantalla, botones, │  "sonó / tomó /      │ guarda pastillas,      │              │ del cuidador │
 │ buzzer, LED, pilas │   no tomó"           │ manda avisos, usa IA   │              │              │
 └────────────────────┘                      └────────────────────────┘              └──────────────┘
```

1. **El pastillero** (hardware y firmware).
   - Tiene su propio reloj y guarda sus alarmas: **suena aunque no haya internet**.
   - Muestra en la pantalla la hora, la próxima toma y, cuando suena, el nombre y color de la pastilla.
   - Se confirma la toma con el botón **CONFIRMAR**.
   - Detalle en `02-HARDWARE…` y `04-FIRMWARE.md`.
2. **El servidor** (Node + PostgreSQL), en la notebook.
   - Guarda los pastilleros, quién está vinculado a cada uno y sus pastillas.
   - Recibe lo que pasa en el pastillero y manda los avisos por Telegram.
   - Usa IA para entender mensajes y audios: Gemini para el texto, Groq Whisper para el audio.
   - Detalle en `05-SERVIDOR-Y-BOT.md`.
3. **El bot de Telegram**: lo que usa el cuidador desde el celular.
   - En Telegram se llama **PastiYa**. Su usuario es **@Pastillero_pruebas_bot**: así se lo busca.

## El recorrido de un usuario

1. **Vincular.** Le escribe "hola" al bot (o toca "Iniciar"), manda el **código del pastillero** (está en la etiqueta y en la pantalla al conectar el Wi-Fi, por ejemplo PB-TKW37M) y aprieta **CONFIRMAR** en el pastillero dentro de 10 minutos. Acepta el consentimiento.
2. **Cargar pastillas.** Por texto o audio: *"el enalapril blanco todos los días a las 9"*, *"la rosa cada 12 horas"*.
   - El bot pregunta lo que falte y muestra un resumen.
   - **Solo se guarda si toca "Sí".**
   - El pastillero recibe las alarmas en la próxima sincronización: como mucho en 1 hora, o en el momento si se aprieta CONFIRMAR.
3. **A la hora de la toma:**
   - el pastillero suena en ráfagas de pitidos (1 minuto sí, 1 minuto no);
   - el LED azul titila;
   - la pantalla alterna "Es la hora!" con la hora y el día, y muestra nombre y color;
   - a quien toma las pastillas (el titular) le llega **"Está sonando…"**.
4. **Si se confirma** con CONFIRMAR: pantalla "Tomada 09:01", LED verde, y le llega **"Listo: tomó…"** al cuidador, si hay uno; si no, al titular.
5. **Si no se confirma en 3 minutos:** sigue sonando, la pantalla agrega "NO TOMADA" y le llega **"Ojo: no confirmó…"** al cuidador, si hay uno; si no, al titular.
6. **Si el pastillero se queda sin conexión,** el servidor igual avisa: "No tuvimos noticias…" y, si dura horas, "sin conexión". También avisa si las pilas están bajas.

## También se puede usar sin celular

Desde el **menú del pastillero** (DÍA+HORA 3 segundos) se cargan alarmas: hora, días, nombre y color. También se ajusta la hora y se conecta el Wi-Fi. Los cambios se le avisan al servidor solos.

## Dónde corre cada cosa hoy

- **Servidor, base de datos, bot y túnel:** en la notebook de la casa (`C:\Pastillero`).
  - Se prende todo con **un doble clic en el icono "PastiYa"** del escritorio (`Abrir-PastiYa.cmd`). Si la dirección del túnel cambió, pide el pastillero por USB y se la pasa.
  - Se apaga con el icono **"PastiYa - apagar"** (`Cerrar-PastiYa.cmd`).
- **Pastillero:** en cualquier lugar con Wi-Fi de 2,4 GHz. Con la notebook prendida y el túnel abierto, funciona desde cualquier red (ver `06-OPERACION…`).

## Estado al 28/10/2026 (versión final, presentada el 29/10/2026 y ganadora)

- **Pastillero:** firmware final cargado (`C:\Pastillero\firmware\pastiya-d1mini.bin`). Lo verificado en el aparato:
  - Wi-Fi desde la pantalla (**Elegir red**);
  - pantalla sin parpadeos raros;
  - radio calibrada;
  - sincronización con el servidor, también por internet a través del túnel.
- **Servidor y bot:** todas las pruebas en verde:
  - 335 unitarias;
  - 118 de integración;
  - recorrido completo con IA real, 11 de 11 pasos: vincular, consentimiento, carga por audio, confirmación y recepción en el pastillero.
- **Pendiente del dueño:** vincular su propio Telegram (chip nuevo) con PB-TKW37M.
