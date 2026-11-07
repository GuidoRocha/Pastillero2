# Plan de empresa de PastiYa con $400.000 (05/11/2026)

El plan completo es un documento vivo en Claude: **PastiYa: plan de empresa con $400.000**. `plan-de-empresa.md` es la copia exportada ese día; si difieren, manda el documento. Los dos gráficos (escalera de costos y caja acumulada) solo están en el documento.

## Qué hay acá

| Archivo | Qué es |
| --- | --- |
| `RESUMEN-DE-LA-ENTREGA.md` | Qué cambió en la segunda versión, los seis links para abrir primero, los 25 hallazgos de la revisión y qué se hizo con cada uno, y lo que falta de parte de Adriel |
| `plan-de-empresa.md` | El plan: números revisados, cómo abaratar, lista de compras, importación, servidor y WhatsApp, inversión, precio, socios, plan económico a 1 y 2 años, etapas, procesos, cómo arrancar, forma legal, riesgos, próximos pasos y fuentes |
| `modelo/modelo_plan.py` | El modelo financiero: materiales, armado, costos de venta, servicio, WhatsApp por aviso, fijos, monotributo, inversión, escenarios, tres modelos de negocio (equipo más plan WhatsApp, pago único, abono), VAN, TIR, TIRM, recupero, caja y reparto entre socios. Cada supuesto lleva su fuente o la marca SUPUESTO / A VERIFICAR |
| `modelo/reporte.py` | Genera todas las tablas del plan y la sensibilidad a partir del modelo |
| `modelo/tablas-del-modelo.txt` | La salida de `reporte.py` del 05/11, tal cual entró en el documento |
| `lista-de-compras.csv` | 106 filas: cada pieza, varias tiendas, precio visto, precio por unidad, estado (verificado, corroborado, sin verificar), fecha y nota |
| `compras-scripts/` | Los scripts que armaron la lista y compararon comprar acá contra importar |

## Cómo recalcular

```
cd modelo
python3 reporte.py
```

Para cambiar un precio, editá `BOM_ACTUAL` o `BOM_V2_CAMBIOS` en `modelo_plan.py` y volvé a correr. Para otro precio de venta, `PRECIO_UNICO`; para el plan WhatsApp, `ABONO_WA`; para otra tasa, `TASA_REAL_ANUAL`.

**Versión del 05/11 a la noche:** el modelo se rehízo después de la primera entrega con lo que pidió Adriel (lotes de 10, WhatsApp avisando cada toma como plan de $7.900, venta directa por el socio, equipo a $119.000) y con los 25 hallazgos de una revisión independiente (monotributo y contador antes de vender, dos envíos por lote, la hora de impresora, el stock de placas de a 30, devoluciones, otros fijos). `plan-de-empresa.md` es la copia de esa versión.

## Lo que falta verificar

Ningún precio se pudo abrir desde la sesión salvo la D1 mini de Duaitek ($9.247, verificada por Adriel el 03/11). Los seis enlaces que conviene abrir primero están al final de la sección "Lista de compras" del plan. ENACOM, ANMAT y la UMAPI del INPI también quedaron sin verificar en la fuente oficial.
