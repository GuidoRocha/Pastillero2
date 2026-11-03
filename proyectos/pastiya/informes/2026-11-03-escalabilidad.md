# PastiYa: plan de escalabilidad (borrador, 03/11/2026)

Junta los resultados de costos (rehechos el 03/11), economía y clientes, impresoras 3D y `CONTEXTO TOTAL/08-PRODUCCION-Y-ESCALA.md`. Los precios siguen **sin verificar** salvo la D1 mini ($9.247,07): la red de la sesión no deja abrir las páginas. Las horas y los volúmenes son estimaciones.

## La idea en una línea

No escalar el armado de hoy. Cada etapa se habilita cuando la anterior cumple sus metas, y cada salto ataca el cuello de botella que más pesa: primero las horas de soldadura, después las horas de impresora, después el soporte y los impuestos.

## Los cuatro cuellos de botella

| Cuello | Hoy | Qué lo destraba |
|---|---|---|
| **Horas de armado** | 5,3 h por unidad en lote de 5: es el 40 % del costo | Placa propia (unas 3,8 h), después placa ensamblada de fábrica con ESP32-C3 (unas 0,5–1 h) |
| **Horas de impresora** | 6,5 h por carcasa en una Bambu A1 (12 h en una impresora lenta) | Segunda placa PEI, segunda impresora o pastillero comercial con un módulo impreso (unas 4 h) |
| **Servidor** | Notebook en casa, túnel con dirección que cambia | Servidor en la nube con dominio, bot por webhook, monitor externo, respaldos fuera del servidor |
| **Impuestos y forma legal** | Sin inscribir | Monotributo al vender; a partir de unas 20 por mes se llega al tope de la categoría C; importar para vender excluye del monotributo |

**Topes del monotributo a $99.000 por unidad** (valores del 28/10, sin verificar):

| Categoría | Tope anual | Unidades por año | Unidades por mes |
|---|---|---|---|
| A | $12.009.410 | 121 | 10 |
| B | $17.595.183 | 178 | 15 |
| C | $24.670.494 | 249 | 21 |
| D | $30.628.651 | 309 | 26 |

## Etapas

### Etapa 0 · Hoy: una unidad, versión final

- **Qué hay:** el PB-TKW37M presentado, el servidor en la notebook y la documentación completa.
- **Antes de pasar a la etapa 1:** aplicar los tres arreglos de prioridad alta del código (doble dosis, webhook abierto, polling que pierde mensajes), con el OK del dueño y las pruebas del Claude de la PC.

### Etapa 1 · Piloto: 3 a 5 unidades, 8 a 13 semanas

- **Solución:** el mismo diseño, comprado mejor. Un solo vendedor, lote de 5 y carcasa optimizada a unos 160 g.
- **Modelo:** comodato gratis. Al final, precio fundador de $89.000, o pago único de $99.000, o equipo más abono.
- **Costo:** unos $104.000 por unidad de costo variable con el armado actual, o unos $88.000 cobrando por transferencia y con el envío a cargo del cliente. El piloto **pierde plata a propósito**: sirve para medir.
- **Inversión:** unos $160.000 en materiales y servidor, más la impresora. La impresora la vas a comprar igual para tus proyectos: la recomendada es la Bambu A1, entre $920.000 y $969.000 sin verificar.
- **Capacidad:** 1 persona, unas 27 h de armado y unas 33 h de impresora para 5 unidades.
- **Requisitos:**
  - servidor en la nube con dominio y monitor externo, antes de la primera familia de afuera;
  - Gemini en plan pago;
  - consentimiento corregido y aviso médico en todas las piezas;
  - consulta por escrito a ANMAT;
  - prueba de fin de línea escrita, aunque sea una lista.
- **Metas para pasar a la etapa 2:**
  - 85 % o más de tomas confirmadas a tiempo;
  - ninguna toma perdida por una falla del sistema;
  - instalación sin ayuda en menos de 15 minutos;
  - 3 de 5 familias quieren comprarlo;
  - duración de las pilas medida.

### Etapa 2 · Serie corta: 10 a 20 por mes

- **Solución:** placa de circuito propia con el mismo firmware. Conectores con traba, transistor del buzzer y diodo de las pilas.
- **Modelo:** $99.000 de pago único con 12 meses de servicio, o equipo más abono si el piloto lo validó. Cobro por transferencia o QR.
- **Números del modelo corregido** (escenario base, a $99.000): costo variable de unos $84.000 con 5 por mes y unos $56.000 con 20; punto de equilibrio en 5,6 unidades por mes; VAN al 40 % de +$5,55 millones; recupero en unos 16 meses. El escenario pesimista sigue negativo: el volumen manda.
- **Inversión adicional:** unos $220.000 entre diseño y primeras placas (estimado). Pedir 5 placas de prueba antes de las 30. Ojo: importar más de 3 placas iguales por courier rompe la regla de "3 unidades de la misma especie". Un fabricante local de placas lo evita.
- **Capacidad con 20 por mes:**
  - armado, unas 55 a 76 h por mes: media jornada de una persona;
  - impresora, unas 130 h por mes en una A1: entra en una sola máquina;
  - soporte, 20 altas por mes.
- **Requisitos:**
  - monotributo de una sola persona mayor de edad: con 20 por mes se llega a la categoría C;
  - factura C, garantía escrita de 6 meses, botón de arrepentimiento si se vende a distancia;
  - número de ENACOM si se publica en internet (Resolución 57/2026, a verificar);
  - script de prueba de fin de línea con alta en el servidor y etiqueta con QR;
  - actualizaciones por Wi-Fi (OTA), para no pedir el USB en cada arreglo;
  - canales: familias, cuidadoras y 3 a 5 farmacias de barrio con comisión.
- **Metas para pasar a la etapa 3:** 15 o más ventas por mes durante 3 meses seguidos, bajas del abono por debajo del 5 % mensual, devoluciones por falla por debajo del 5 %.

### Etapa 3 · Producción: 50 a 100 por mes

- **Decisión de forma legal:** con 50 por mes se pasan los topes del monotributo, y para importar componentes para vender hay que salir del monotributo. Armar una SAS o pasar a responsable inscripto, con contador.
- **Solución:** pastillero comercial con un módulo impreso al costado (la impresora pasa de 6,5 a unas 4 h por unidad), y empezar a portar el firmware al ESP32-C3 con dos placas de desarrollo.
- **Capacidad:**
  - impresora, 200 a 400 h por mes: 1 o 2 máquinas;
  - armado con placa propia, 140 a 380 h por mes: hace falta una persona más, o pagar el armado por pieza;
  - soporte: el bot tiene que resolver solo las dudas más comunes y el manual tiene que alcanzar.
- **Servidor:** la misma máquina chica alcanza de sobra; mil pastilleros son un pedido cada 2 segundos (08 §4.5). Sumar respaldos diarios cifrados, monitor y reporte diario de operación.
- **Canales:** WhatsApp solo para avisos de excepción y solo con abono; cuidadoras con varios pastilleros por chat; primeras conversaciones con residencias.

### Etapa 4 · Escala: 200 o más por mes

- **Solución:** placa ensamblada de fábrica con ESP32-C3, conexión cifrada (TLS) y carga del Wi-Fi por Bluetooth. El armado baja a unas 0,5 a 1 h por unidad.
- **Molde de inyección** del módulo, recién con más de unas 1.000 unidades por año: de USD 4.000 a 12.000 (estimado).
- **Importación** por régimen general, con despachante.
- **Homologaciones** (ENACOM) y revisión legal completa de datos de salud.
- **Canal B2B:** residencias, obras sociales y municipios, con panel para enfermería.
- **Servidor:** dos copias de la app, base administrada y guardias de soporte.

## Qué decide el dueño y cuándo

| Cuándo | Decisión |
|---|---|
| Ya | Hacer o no el piloto, y con cuántas unidades |
| Ya | Qué impresora comprar (la recomendada es la Bambu A1) |
| Antes del piloto | Servidor en la nube con tarjeta, Gemini pago y cambiar el usuario del bot en BotFather |
| Semana 11 del piloto | Venta única o abono, con los datos del piloto |
| Antes de vender | Quién factura y en qué jurisdicción (CABA o Provincia) |
| Al pasar a la etapa 2 | Encargar la placa propia |
| Al pasar a la etapa 3 | Sociedad o responsable inscripto, y si se contrata a alguien para armar |

## Riesgos que cruzan todas las etapas

- **Precios sin verificar.** Si todos estuvieran tan atrasados como el de la D1 mini (24 % más caro), el costo del lote de 5 sube unos $6.500 por unidad.
- **Telegram es poco usado en Argentina.** Puede frenar las ventas antes que el costo.
- **Las horas de armado son estimadas.** Hay que cronometrar las primeras 5 unidades.
- **Un solo clon de placa.** La radio venía mal calibrada; otras partidas pueden traer otros problemas.
