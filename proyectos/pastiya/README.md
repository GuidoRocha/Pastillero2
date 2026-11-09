# PastiYa: pedidos e informes del asesor

El código y la documentación de PastiYa están en la raíz del repo, en la copia sin secretos que armó el Claude de la PC. Esta carpeta guarda solo lo que Adriel le pidió al Claude de la nube y lo que salió de eso.

**Estado al 05/11/2026:** versión final, presentada y ganadora el 29/10. Hay cuatro informes de mejora, una placa de circuito diseñada y el plan de empresa con $400.000 del premio. Nada de esto está en SUGERENCIAS.md todavía: falta el OK de Adriel.

## Pedidos

| Fecha | Pedido | Estado | Dónde quedó |
| --- | --- | --- | --- |
| 03/11 | Buscar todo lo del pastillero en GitHub, Drive, Miro, artifacts y sesiones | Hecho | Resumen en el chat; el material vigente llegó después en el zip |
| 03/11 | Ordenar el repo separando lo viejo de lo nuevo | Hecho y reemplazado | Se reemplazó por el zip sin secretos (commit `b2ab547`) |
| 03/11 | Seguir el traspaso del Claude de la PC | Hecho y reemplazado | Mismo reemplazo |
| 03/11 | Subir el zip sin secretos y dejar solo eso | Hecho | Raíz del repo |
| 03/11 | Crear el canal de sugerencias | Hecho | [SUGERENCIAS.md](../../SUGERENCIAS.md) |
| 03/11 | Sugerencias de código, diseño, economía, costos y clientes | Hecho, falta OK | [informes/](informes/) |
| 03/11 | Rehacer los costos con precios verificados e impuestos | Hecho; solo la D1 mini tiene precio verificado | [informes/2026-11-03-costos.md](informes/2026-11-03-costos.md) |
| 03/11 | Plan de escalabilidad | Hecho | [informes/2026-11-03-escalabilidad.md](informes/2026-11-03-escalabilidad.md) |
| 03/11 | Diseñar una placa de circuito con los componentes actuales | Hecho, sin fabricar | [pcb-v1/](pcb-v1/LEEME.md) |
| 03/11 | Comparar impresoras 3D | Hecho | [compartido/impresoras-3d](../compartido/impresoras-3d/README.md) |
| 08/11 | Arreglar los errores encontrados en el firmware y dejar un firmware base para copiar a un pastillero nuevo | Hecho en la copia: prioridad alta aplicada con pruebas; auditoría a fondo con 30 hallazgos confirmados que esperan tu OK | [informes/2026-11-08-firmware-arreglado.md](informes/2026-11-08-firmware-arreglado.md) y [informes/2026-11-08-auditoria-firmware.md](informes/2026-11-08-auditoria-firmware.md) |
| 09/11 | Cómo patentar el pastillero, contando el asistente por Telegram o WhatsApp | Hecho: investigación con verificador; recomendación: marca y registro del software primero, patente solo si la búsqueda de anterioridades muestra algo técnico distinto; plazo de gracia hasta el 29/10/2027 | [informes/2026-11-09-como-proteger-pastiya.md](informes/2026-11-09-como-proteger-pastiya.md) |
| 08/11 | Bot de WhatsApp programado y configurado en el repo, sin ejecutar nada | Hecho | [guía en el servidor](../../pastiya-migracion/2-proyecto/Pastillero/docs/whatsapp-listo-para-usar.md) y `scripts/whatsapp-plantillas.mjs` |
| 05/11 | Plan de empresa con $400.000 del premio: revisar todos los números contra los documentos económicos, abaratar al máximo, lista de compras con enlaces, importación, servidor y WhatsApp, dos socios y cómo cobran, VAN y TIR a 1 y 2 años, precio que maximiza la ganancia, cómo arrancar una empresa en Argentina | Hecho; precios y trámites sin verificar en la fuente | [informes/2026-11-05-plan-de-empresa/](informes/2026-11-05-plan-de-empresa/LEEME.md) y el documento vivo en Claude |

## Informes

| Informe | Qué tiene |
| --- | --- |
| [Revisión de código](informes/2026-11-03-revision-de-codigo.md) | 23 hallazgos de firmware y servidor, con los parches probados |
| [Costos](informes/2026-11-03-costos.md) | Costo real de producir, errores de la planilla, cambios y soluciones comparadas |
| [Economía y clientes](informes/2026-11-03-economia-y-clientes.md) | Precio, modelo de negocio, piloto, clientes, legal y plan de 90 días |
| [Escalabilidad](informes/2026-11-03-escalabilidad.md) | Etapas de 1 a más de 200 unidades por mes, con cuellos de botella y metas |
| [Placa v1](pcb-v1/LEEME.md) | Placa de 70 × 50 mm para JLCPCB, mismo firmware, sin fabricar |
| [Plan de empresa](informes/2026-11-05-plan-de-empresa/LEEME.md) | Costos rehechos ($68.449 hoy, $58.655 con placa propia), piso de $43.000, precio, socios, VAN y TIR a 2 años, legal, lista de compras con enlaces y modelo en Python |

## Pendientes

- [ ] Que Adriel diga qué informes pasan a SUGERENCIAS.md.
- [ ] Abrir los 6 enlaces de la lista de compras del plan y recalcular el modelo con los precios reales.
- [ ] Cotizar el registro de ENACOM (RAMATEL) con dos agencias: es el requisito más caro y puede cambiar la placa.
- [ ] Antes de pedir la placa: medir la bandeja y la tapa, y decidir qué D1 mini va.
- [ ] Que el Claude de la PC aplique los tres arreglos de prioridad alta del código.

## Sugerencias pendientes para el Claude de la PC

- [S-001 · Un aviso de WhatsApp por toma](sugerencias-pendientes/S-001-un-aviso-por-toma.md) (08/11/2026): borrador listo; pasa a SUGERENCIAS.md con el OK de Adriel.
