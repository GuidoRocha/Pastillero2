# PastiYa · CONTEXTO TOTAL — empezá acá

Esta carpeta explica **todo el proyecto desde cero**:
- qué es y cómo funciona;
- los componentes y las soldaduras;
- el programa del pastillero (firmware);
- el servidor y el bot;
- cómo operarlo y llevarlo a otra PC;
- qué cambiar para producir más.

Sirve para una persona y también para otro Claude.

> **Estado:** versión final, 28/10/2026. **Se presentó el 29/10/2026 y el grupo ganó.** El sistema sigue siendo la versión final. El proyecto vive en `C:\Pastillero`: los scripts de doble clic están ahí y el código en `C:\Pastillero\pastiya-migracion\2-proyecto\`.
>
> **Para prender todo:** doble clic en el icono **"PastiYa"** del escritorio (`Abrir-PastiYa.cmd`). Para apagar: icono **"PastiYa - apagar"**. El bot en Telegram se llama **PastiYa**; el usuario sigue siendo **@Pastillero_pruebas_bot**. Detalle en **06**, sección 2.

## Índice

| # | Documento | Para qué |
|---|---|---|
| 01 | [Qué es y cómo funciona](01-QUE-ES-Y-COMO-FUNCIONA.md) | La idea, las tres piezas, el recorrido del usuario, el estado actual |
| 02 | [Hardware: componentes y soldadura](02-HARDWARE-COMPONENTES-Y-SOLDADURA.md) | Lista de materiales, cómo funciona cada parte, pines, diagrama, **cómo soldar paso a paso** |
| 03 | [Manual de usuario](03-MANUAL-DE-USUARIO.html) | Para el cliente final: botones, Wi-Fi, vincular, cargar pastillas, cuando suena (abrir con el navegador; se imprime) |
| 04 | [Firmware](04-FIRMWARE.md) | Cómo funciona el programa del pastillero, el menú, la consola, cómo compilar y cargar |
| 05 | [Servidor y bot](05-SERVIDOR-Y-BOT.md) | Cómo funciona el servidor, el bot de Telegram, la IA, los avisos y la base de datos |
| 06 | [Operación, red y scripts](06-OPERACION-RED-Y-SCRIPTS.md) | **Prender todo, usar el pastillero desde cualquier red (túnel)**, scripts, qué hacer si algo falla |
| 07 | [Presentación](07-PRESENTACION.md) | Checklist y guion para presentar, con el bot en vivo |
| 08 | [Producción y escala](08-PRODUCCION-Y-ESCALA.md) | Qué cambiar para fabricar muchos y darlo como servicio |
| 09 | [Traspaso a otra PC / otro Claude](09-TRASPASO-OTRA-PC-Y-OTRO-CLAUDE.md) | Instalar todo en otra computadora, y seguir con Claude Code o con claude.ai gratis |
| 10 | [Contexto técnico para Claude](10-CONTEXTO-TECNICO-PARA-CLAUDE.md) | Resumen técnico denso, reglas y qué quedó viejo |
| 11 | [`analisis-financiero\`](analisis-financiero/LEEME.md) | VAN, TIR, recupero y punto de equilibrio con precios reales del 28/10/2026; revisión de la planilla y del documento del grupo (Word, PDF y el modelo para recalcular) |
| — | [Pendientes](PENDIENTES.md) | Cosas por resolver: varios pastilleros por número, códigos más fáciles, desvincular, tope anti-spam, pilas |
| — | `anexos\` | Plano de armado (PDF) y fotos del armado |
| — | `historia\` | Problemas resueltos, pedidos del dueño, notas de los días de trabajo |

## Si tenés 5 minutos

1. Leé **01**.
2. Para prender todo: icono **"PastiYa"** del escritorio (**06**, sección 2).
3. Para presentar: **07**.
4. Para usarlo en otro lugar: **06**, sección 3.

## Si sos otro Claude

1. Leé `CLAUDE.md` (en esta carpeta) y **10**.
2. Antes de tocar algo, leé el documento del tema: 02 hardware, 04 firmware, 05 servidor, 06 operación.
3. Reglas:
   - castellano rioplatense con voseo;
   - nunca mostrar secretos;
   - lo físico lo hace el dueño;
   - commit, push y publicar, solo con su OK.

## Lo que NO está en esta carpeta (a propósito)

- **Las claves** (`.env`, `.env.pgsuper`): están en `C:\Pastillero\pastiya-migracion\2-proyecto\Pastillero\` y en el zip `C:\Pastillero\pastiya-SECRETOS-<fecha>.zip`. **Nunca se comparten.**
- **La base de datos:** respaldos en `C:\Pastillero\respaldo-servidor\`.
- **El código:** en `C:\Pastillero\pastiya-migracion\2-proyecto\`. Para copiar el proyecto entero, copiá `C:\Pastillero` completo (ver 09).
