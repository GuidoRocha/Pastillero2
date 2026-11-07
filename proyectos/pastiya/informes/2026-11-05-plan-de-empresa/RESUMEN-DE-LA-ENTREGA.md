# Resumen de la entrega del plan de empresa (05/11/2026, noche)

Para Adriel. Es el mismo resumen que te pasé por el chat, con lo que cambió en la segunda versión del plan y lo que falta de tu lado. El plan completo es el documento vivo en Claude ("PastiYa: plan de empresa con $400.000") y su copia es `plan-de-empresa.md`, en esta carpeta.

## Qué cambió con lo que pediste

1. **Costos.** No tengo tu Excel en esta copia del repo: tengo sus números tal como los copió el análisis del 28/10 (materiales $28.120, mano de obra $11.100 por 2 h, pantalla $6.500). En "Revisión de los números" hay una tabla pieza por pieza con tres columnas: tu planilla, lo que relevó el otro Claude el 28/10 y lo que usa el plan, con la tienda de cada precio. Producir hoy sale **$55.600** en lotes de 10 (contando la hora de impresora, que nadie contaba) y vender $11.200 más: **$66.700**, en el orden de lo que vos decís. Con la placa propia, $59.300. Si la pantalla te salió más de $6.930, pasame el ticket o el Excel y lo cargo.
2. **Links.** Están en la sección "Lista de compras" (dos o tres tiendas por pieza) y en `lista-de-compras.csv` (106 filas). También está explicado por qué conviene tener dos tiendas por pieza.
3. **WhatsApp avisa cada toma.** Saqué la alternativa de "solo avisos de problemas". Cada aviso cuesta $49: unos $4.700 por familia por mes. Por eso el modelo de negocio nuevo es **equipo a $119.000 más plan WhatsApp de $7.900 por mes** (Telegram incluido el primer año). Con eso el escenario base da **VAN de $6,2 millones al 16 % real, recupero en 10 meses y $7,8 millones de caja al mes 24**; el pesimista también da positivo ($1,2 millones). Condición: el código tiene que mandar un aviso por toma, no dos como hoy; si no, WhatsApp se come la mitad.
4. **Socios.** Reparto 60/40 a tu favor, con 15 puntos tuyos desde el día uno por la soldadura, el firmware, el bot y la planificación. Además cobrás cada unidad armada ($20.000 hoy, $12.000 con placa propia) y el socio el 5 % de cada venta. En el escenario base, el año 2 deja $3,4 millones para vos y $2,1 para el socio.
5. **Producto final.** Sección nueva "Qué falta para el producto final": carcasa (insertos, cierre, casillas, botón grande, PETG), electrónica (placa v2, pilas medidas, buzzer, reloj, banco de prueba), firmware (OTA, portal Wi-Fi, modo sin conexión, autotest), servidor (cuenta de Meta, cobro del plan, panel) y producción, con horas y costos: unas 320 h y $173.000 de compras, más la lista de cuentas que hay que crear.

## Lo que no cierra con $400.000

El monotributo, el contador y el primer lote de 10 caen en el mes 3: faltan unos $195.000, o $75.000 vendiendo con seña del 50 %. Salen del resto del premio. Está en "Plan de inversión".

## Los seis links para abrir primero

1. D1 mini en Candy-HO: https://candy-ho.com/producto/modulo-nodemcu-wemos-d1-mini-wifi-esp8266-esp12f-4mb-arduino/
2. D1 mini en TodoMicro: https://www.todomicro.com.ar/NODEMCU/786-modulo-d1-mini-esp8266ex-ch340c-v3.html
3. Pantalla en TodoMicro: https://www.todomicro.com.ar/444-display-lcd-1602-con-modulo-i2c.html
4. Buzzer por 5: https://articulo.mercadolibre.com.ar/MLA-1107583959-sbt-1205-buzzer-5v-4-a-7v-coscilador-85db-d12mm-x-5u-_JM
5. Portapilas (confirmá que sea para 3 pilas): https://listado.mercadolibre.com.ar/porta-pila-con-interruptor
6. Pilas por caja: https://listado.mercadolibre.com.ar/pilas-duracell-aa-por-mayor

## La revisión independiente: 25 hallazgos y qué hice con cada uno

| # | Hallazgo | Qué hice |
|---|---|---|
| 1 | Marca, contador y monotributo caían en el mes 4 en el modelo pero en las semanas 2 a 4 en el paso a paso | Monotributo y contador en el mes 3, marca en el mes 4; el paso a paso dice lo mismo y la caja lo refleja |
| 2 | El costo por unidad no incluía los 12 meses de servicio | Agregada la fila de Telegram del primer año ($600); WhatsApp ahora es un plan aparte |
| 3 | "Lotes de 20" no pasaba en el escenario base; el pedido de 30 placas no salía de caja | Lotes de 10 (20 desde 10 ventas por mes); el pedido de 30 placas sale de caja en el mes 6 y la meta de freno pasó al mes 6 |
| 4 | Pilas a $3.600 "corroborado" con links de Duracell que valen el doble | $3.600 es Energizer o similar, sin verificar; Duracell marcado como el doble |
| 5 | Un solo envío por lote con piezas de varias tiendas | Dos envíos por lote ($13.000); "Procesos" dice dos tiendas más MercadoLibre |
| 6 | La carcasa costaba solo el filamento | Fila de impresión: $2.500 por unidad en la impresora de un socio, aporte; el piloto en la escuela a $0; sensibilidad con taller a $2.000 la hora |
| 7 | El plan recomendaba $119.000 y modelaba $99.000 | Todo a $119.000; fundador $99.000 solo para el piloto; la pérdida de familias es un cuarto, no un tercio |
| 8 | Contradicciones en cómo cobra cada socio (deuda vs cobrado, fórmula del reparto, horas) | "Devengado, queda como deuda si no hay con qué"; fórmula con 8 h por semana que da 60/40 |
| 9 | Horas de armado y garantía optimistas | Marcadas como supuesto a cronometrar; sensibilidad con garantía 10 % |
| 10 | Reglas de WhatsApp con fechas que no cerraban | Texto nuevo citando el aviso de Twilio del 4/10/2026, marcado a confirmar en Meta |
| 11 | "No hay número argentino para Espressif" sin fuente | Paso 0 en "Cómo arrancar": buscar ENACOM en las certificaciones de Espressif antes de cotizar |
| 12 | Faltaban fijos de una empresa chica (seguro, viáticos, percepciones, devoluciones) | $20.000 por mes de "otros" desde la primera venta y 2 % de devoluciones |
| 13 | Bug: la comisión residual no se pagaba a las ventas del mes 4 | Corregido con una marca de "piloto" en cada cohorte |
| 14 | "Segundo año a $39.000" no estaba en el modelo | Sacado de la recomendación |
| 15 | "$7.400 más caro en MercadoLibre" mezclaba un cambio de pieza | Ahora $4.200, solo D1 mini y pantalla |
| 16 | El ahorro de la carcasa de 160 g mezclaba marcas de filamento | Un solo precio de filamento: $1.400 de ahorro más $800 de impresión |
| 17 | Piezas chicas distintas entre el modelo y el CSV | Sin cambio: son $300 a $500; la placa quedó fuera de la merma y del factor de lote |
| 18 | "TIR pasada a año da miles por ciento" | Ahora dice "más de 700 %", que es lo que da |
| 19 | El armado del piloto se pagaba y no se pagaba | Una sola regla: las 5 del piloto son aporte tuyo |
| 20 | La reserva del reparto no era la caja del banco | Corregido: la reserva de $1,7 millones es lo que hay en el banco |
| 21 | Línea de WhatsApp: $10.000 por 3 meses contra $5.000 por mes | $15.000 |
| 22 | `reporte.py` se caía con ventas cero y le faltaban casos | Protegido y con todos los casos de la tabla |
| 23 | Citas legales dudosas (decretos de importación, tasa de la IGJ, categoría K, webhook "obligatorio", ENACOM) | Marcadas "sin verificar" donde corresponde; webhook "conviene"; ENACOM con el régimen nuevo |
| 24 | Monotributo recategorizado cada mes sobre ingresos netos | Recategorización en febrero y agosto sobre facturación bruta |
| 25 | Cosas que un lector de 18 años no entiende | Una línea en cada caso: qué pasa si no renueva Telegram, cuánto del año 2 es pago por armar, qué suma la fila de herramientas |

## Lo que hace falta de tu lado

- El Excel de costos del grupo y los tickets de lo que ya compraron (sobre todo la pantalla).
- Abrir los seis links y anotar el precio real.
- Decidir si el equipo a $119.000 con el plan de $7.900 te cierra, o a cuánto lo querés: el modelo se recalcula en segundos (`modelo/reporte.py`).
- Cotizar ENACOM con dos agencias: es el requisito más caro y el que puede cambiar la placa.
