# PastiYa: cosas por resolver

Lista viva de lo que falta mejorar. Cada ítem dice cómo funciona hoy y dónde está en el código.

## Hecho el 29/10/2026

La presentación fue el 29/10/2026 y **el grupo la ganó**. El sistema sigue siendo la versión final.

| Pedido | Cómo quedó |
|---|---|
| **Nombre del bot** | El **nombre visible** del bot de Telegram ahora es **"PastiYa"** (cambiado con `setMyName` de la Bot API). El **usuario** sigue siendo **@Pastillero_pruebas_bot**: para encontrarlo se busca ese usuario (o el nombre PastiYa). |
| **Lanzador de un doble clic** | Ícono **"PastiYa"** en el escritorio (`PastiYa.lnk`) → `C:\Pastillero\Abrir-PastiYa.cmd` → `herramientas\abrir-pastiya.ps1`. Revisa la base, abre "mantener la PC despierta", el servidor y bot (espera hasta 90 s a `/ready`), el simulador y el túnel (espera hasta 60 s a que responda por internet). Si la dirección del túnel es nueva, pide enchufar el pastillero por USB (lo espera 5 minutos; cualquier tecla saltea) y se la pasa. Al final abre el simulador y muestra **"LISTO: todo andando"** o **"Falta revisar: …"**. Lo que ya está prendido no lo abre dos veces. |
| **Ícono para apagar** | Ícono **"PastiYa - apagar"** → `Cerrar-PastiYa.cmd` → `herramientas\cerrar-pastiya.ps1`. Pregunta "Apago todo? (S/N)" y cierra servidor y bot, simulador, túnel y "mantener despierta". La base queda prendida. |
| **Íconos de nuevo** | `herramientas\crear-acceso-directo.ps1` vuelve a crear los dos íconos del escritorio y genera `herramientas\pastiya.ico` (cápsula azul y blanca). |
| **Scripts viejos** | `Iniciar-Pastiya.cmd` ahora solo llama a `Abrir-PastiYa.cmd`. `Abrir-Tunel.cmd` y `Cambiar-Servidor-Pastillero.cmd` siguen andando. `cambiar-servidor.ps1` suma `-SinPausa` y anota la dirección en `registros\pastillero-servidor.txt`. |
| **Probado** | 29/10, 17:45: se apagó todo y se abrió el ícono PastiYa. A los 75 s, `/ready` 200, simulador 200 y túnel nuevo con `/health` 200 por internet. Sin el pastillero por USB quedó "Falta revisar: pastillero" (esperado). |

## Hecho el 28/10/2026 a la noche

Lo pidió el dueño. Lo aplicó un workflow de agentes, con revisión independiente.
- Pruebas del servidor: 419 tests unitarios y 138 de integración.
- Pruebas del firmware: 191 tests nativos.
- Detalle en el ADR 0029 (varios pastilleros) y el ADR 0030 (guardas) del servidor.

| Pedido | Cómo quedó |
|---|---|
| **Varios pastilleros por número** | Un chat se puede vincular a varios pastilleros: manda el código del otro y aprieta CONFIRMAR en ese pastillero. "cambiar pastillero" o "mis pastilleros" muestran la lista para elegir. Con 2 o más, todos los mensajes y avisos llevan el código adelante ("PB-XXXXXX: …"). En WhatsApp las plantillas salen sin el código (haría falta aprobar plantillas nuevas en Meta). |
| **Códigos más fáciles** | El bot acepta "tkw37m", "pb tkw37m", "PBTKW37M", "pb-tkw 37m". Sin "PB" solo si es una sola palabra con letras y números. Hay enlace directo de Telegram: `npm run link:device -- --code PB-XXXXXX --bot <usuario del bot>` da `https://t.me/<bot>?start=PBXXXXXX`, que sirve para un QR en la caja. El pastillero muestra su código en **Menú → Mi codigo**. |
| **Desvincular fácil** | "desvincular" en el bot pide confirmación con botones (Sí, desvincular / No). Borra solo el vínculo de ese chat con ese pastillero, avisa a la otra persona vinculada y no borra los recordatorios. El reset completo sigue siendo `npm run reset:device`. |
| **Tope anti-spam** | Un chat sin vincular puede mandar 8 mensajes por hora (antes 5). Al pasarse, el bot avisa una vez ("Recibí muchos mensajes seguidos…") y después calla. Solo cuentan los mensajes mandados sin ningún vínculo. Para destrabar a alguien: `npm run reset:spam -- --chat-suffix <últimos 3+ dígitos>`. |
| **"Listo" aunque falle** | Si guardar, cambiar o borrar falla, el bot ya no dice "Listo": manda solo el error. |
| **Pilas: aviso por Telegram** | El evento de pilas bajas del pastillero también avisa por Telegram (máximo uno por día). El umbral de fábrica es 3755 mV, igual al 20 % de la pantalla. `.env.example` también quedó en 3755. |
| **"Enchufado" sin titilar** (firmware) | Histéresis: entra con más de 4900 mV y sale con menos de 4850. |
| **`cal` protegido** (firmware) | Rechaza factores fuera de 8,0–13,0 mV/cuenta y no calibra con la radio prendida ni mientras suena. `cal reset` vuelve al valor de fábrica. |
| **Avisar cuándo le llega al pastillero** | Los "Listo…" del bot dicen: apretá CONFIRMAR (si no está sonando) o le llega en menos de una hora. |

## Sigue pendiente

- **Túnel con dirección fija:** la dirección del túnel rápido (`xxx.trycloudflare.com`) **cambia** cada vez que se cierra y se vuelve a abrir (con "PastiYa - apagar", cerrando la ventana del túnel o reiniciando la PC). Entonces el lanzador pide el pastillero por USB. Para no enchufarlo nunca más hace falta un túnel con nombre fijo: **cuenta de Cloudflare + dominio propio**. Es una cuenta externa: **solo con el OK del dueño**. Ver `08-PRODUCCION-Y-ESCALA.md`, sección 1.6.
- **Usuario del bot:** el nombre ya es "PastiYa", pero el usuario sigue siendo **@Pastillero_pruebas_bot**. Cambiarlo se hace solo en **BotFather** (tiene que terminar en "bot", por ejemplo @PastiYaBot si está libre) y **requiere el OK explícito del dueño**. No está hecho.
- **Wi-Fi de casa después de la presentación:** el pastillero probablemente tiene guardado el Wi-Fi del lugar. En casa, cargá de nuevo la red de casa: **Menú → Wi-Fi → Elegir red**, o `Configurar-WiFi-Pastillero.cmd` con el pastillero por USB.
- **Pilas sin calibrar** (no hay multímetro). El porcentaje es aproximado. Además, con USB el pastillero lee apenas arriba de 4900 mV: con otro cargador puede decir "Pilas 100%", y con pilas nuevas puede decir "Enchufado". El arreglo de fondo es detectar el USB por un pin (requiere hardware).
- **WhatsApp con varios pastilleros:** hacen falta plantillas con una variable para el pastillero, aprobadas por Meta.
- **La vinculación vence en silencio:** a los 10 minutos sin botón no hay mensaje (`pairingExpired` no se usa). La persona vuelve a mandar el código.
- **Aviso al desvincular:** a la otra persona le sale después del commit, sin pasar por el outbox. Si el servidor se cae justo en ese momento, ese aviso se pierde.
- **Al desvincular el último vínculo**, los recordatorios del pastillero siguen activos y el pastillero sigue sonando. Para dejarlo en cero: `npm run reset:device`.
- **Códigos sin números** (cerca del 18 % de los generados): hay que escribirlos con "PB" adelante.
- **Cuánto duran las pilas:** no está medido.
- **Frecuencia de sincronización:** el pastillero pregunta por novedades una vez por hora (o al apretar CONFIRMAR). Si se quiere más inmediato: `SYNC_INTERVAL_MIN` en el `.env`, a costa de pilas y de avisos de "sin conexión" más rápidos. Si se cambia, revisar los textos "en menos de una hora".
