## A. Costo real de producir una unidad (armado de hoy, $80.000)

| Concepto | 1 unidad/mes | Lote de 5/mes | Lote de 20/mes | Fuente |
|---|---:|---:|---:|---|
| Componentes electrónicos, portapilas y pilas (con IVA) | $ 31.313 | $ 31.313 | $ 31.313 | ver lista D |
| Envío de las compras, prorrateado | $ 14.719 | $ 1.300 | $ 325 | SIN VERIFICAR · relevamiento 28/10 / SIN VERIFICAR · fragmento de buscador sin fecha (umbral) |
| Merma de componentes (10 % / 6 % / 4 % de la electrónica) | $ 2.771 | $ 1.663 | $ 1.109 | INFERENCIA |
| Consumibles de soldadura y armado | $ 2.133 | $ 2.133 | $ 2.133 | SIN VERIFICAR · relevamiento 28/10 + SUPUESTO (sin precio publicado) |
| Carcasa: filamento (230 g + impresiones fallidas) | $ 4.761 | $ 4.554 | $ 4.430 | SIN VERIFICAR · relevamiento 28/10 ($/kg) + INFERENCIA (g) |
| Carcasa: energía de la impresora | $ 343 | $ 328 | $ 319 | SIN VERIFICAR · fragmento de buscador sin fecha + INFERENCIA |
| Carcasa: amortización de la impresora (por tiempo con 1 y 5/mes; por horas con 20/mes) | $ 12.944 | $ 2.589 | $ 1.994 | SIN VERIFICAR · fragmento de buscador sin fecha (precio) + INFERENCIA (vida) |
| Carcasa: mantenimiento de la impresora (boquillas, PTFE, cama) | $ 214 | $ 205 | $ 199 | INFERENCIA |
| Amortización de herramientas (3 años) | $ 3.333 | $ 667 | $ 167 | SIN VERIFICAR · estimación del documento 28/10 |
| Mano de obra (8,2 h / 5,3 h / 3,9 h × $ 8.000/h) | $ 65.600 | $ 42.400 | $ 30.800 | INFERENCIA |
| Caja, manual, etiqueta con QR y embalaje de envío | $ 1.849 | $ 1.849 | $ 1.849 | SIN VERIFICAR · relevamiento 28/10 + SUPUESTO (sin precio publicado) |
| **Costo de producir** | **$ 139.980** | **$ 88.999** | **$ 74.637** | |
| Envío al cliente | $ 6.500 | $ 6.500 | $ 6.500 | SIN VERIFICAR · relevamiento 28/10 |
| Comisión de cobro con IVA (5,19 %) | $ 4.153 | $ 4.153 | $ 4.153 | SIN VERIFICAR · relevamiento 28/10 |
| Impuesto a los débitos y créditos (0,6 % cobro + 0,6 % compras) | $ 809 | $ 727 | $ 720 | INFERENCIA |
| Garantía: 8 % / 6 % / 5 % vuelven × reposición | $ 4.537 | $ 3.403 | $ 2.836 | INFERENCIA |
| **Costo variable de producir y vender** | **$ 155.978** | **$ 103.782** | **$ 88.846** | |
| Monotributo + IIBB CABA, cuota ÷ unidades (A / A / C) | $ 79.552 | $ 15.910 | $ 6.310 | SIN VERIFICAR · relevamiento 28/10 |
| **Con monotributo e IIBB prorrateados** | **$ 235.531** | **$ 119.692** | **$ 95.156** | |
| Servidor, dominio, IA y publicidad ($ 48.708/mes ÷ unidades) | $ 48.708 | $ 9.742 | $ 2.435 | SIN VERIFICAR · relevamiento 28/10 / SIN VERIFICAR · estimación del documento 28/10 |
| **Costo completo (con servidor, IA y publicidad)** | **$ 284.239** | **$ 129.434** | **$ 97.591** | |
| Margen contra el precio de $ 80.000 (sobre el costo variable) | −$ 75.978 | −$ 23.782 | −$ 8.846 | |

Horas por tarea:
  Impresión: preparar, retirar, limpiar, ajustar tapas y bisagras: {1: 0.6, 5: 0.5, 20: 0.4}
  Soldadura en plaqueta (cableado punto a punto): {1: 2.5, 5: 2.0, 20: 1.6}
  Retrabajo esperado (errores como el transistor y el LED del 27-28/10): {1: 0.7, 5: 0.4, 20: 0.25}
  Montaje en la carcasa: {1: 0.5, 5: 0.4, 20: 0.3}
  Carga de firmware, alta en el servidor y etiqueta QR: {1: 0.4, 5: 0.3, 20: 0.2}
  Prueba funcional (10 pasos + alarma real + sync): {1: 0.75, 5: 0.5, 20: 0.4}
  Embalaje y despacho: {1: 0.25, 5: 0.2, 20: 0.15}
  Alta del cliente (Wi-Fi, vincular el bot, dudas): {1: 0.5, 5: 0.4, 20: 0.35}
  Compras por lote: {1: 2.0, 5: 3.0, 20: 4.0}
  envíos lote 1: ['MercadoLibre (D1 mini + LCD): $16,177 < umbral -> $6,500', 'tienda de electrónica: 1 envío(s) pagos (supuesto conservador)', 'filamento: 1 rollo(s) -> $6,500 prorrateado por gramos']
  envíos lote 5: ['MercadoLibre (D1 mini + LCD): $80,885 ≥ umbral -> $0', 'tienda de electrónica: 1 envío(s) pagos (supuesto conservador)', 'filamento: 2 rollo(s) -> $0 prorrateado por gramos']
  envíos lote 20: ['MercadoLibre (D1 mini + LCD): $323,541 ≥ umbral -> $0', 'tienda de electrónica: 1 envío(s) pagos (supuesto conservador)', 'filamento: 5 rollo(s) -> $0 prorrateado por gramos']

## A a $99.000

| Concepto | 1 unidad/mes | Lote de 5/mes | Lote de 20/mes | Fuente |
|---|---:|---:|---:|---|
| Componentes electrónicos, portapilas y pilas (con IVA) | $ 31.313 | $ 31.313 | $ 31.313 | ver lista D |
| Envío de las compras, prorrateado | $ 14.719 | $ 1.300 | $ 325 | SIN VERIFICAR · relevamiento 28/10 / SIN VERIFICAR · fragmento de buscador sin fecha (umbral) |
| Merma de componentes (10 % / 6 % / 4 % de la electrónica) | $ 2.771 | $ 1.663 | $ 1.109 | INFERENCIA |
| Consumibles de soldadura y armado | $ 2.133 | $ 2.133 | $ 2.133 | SIN VERIFICAR · relevamiento 28/10 + SUPUESTO (sin precio publicado) |
| Carcasa: filamento (230 g + impresiones fallidas) | $ 4.761 | $ 4.554 | $ 4.430 | SIN VERIFICAR · relevamiento 28/10 ($/kg) + INFERENCIA (g) |
| Carcasa: energía de la impresora | $ 343 | $ 328 | $ 319 | SIN VERIFICAR · fragmento de buscador sin fecha + INFERENCIA |
| Carcasa: amortización de la impresora (por tiempo con 1 y 5/mes; por horas con 20/mes) | $ 12.944 | $ 2.589 | $ 1.994 | SIN VERIFICAR · fragmento de buscador sin fecha (precio) + INFERENCIA (vida) |
| Carcasa: mantenimiento de la impresora (boquillas, PTFE, cama) | $ 214 | $ 205 | $ 199 | INFERENCIA |
| Amortización de herramientas (3 años) | $ 3.333 | $ 667 | $ 167 | SIN VERIFICAR · estimación del documento 28/10 |
| Mano de obra (8,2 h / 5,3 h / 3,9 h × $ 8.000/h) | $ 65.600 | $ 42.400 | $ 30.800 | INFERENCIA |
| Caja, manual, etiqueta con QR y embalaje de envío | $ 1.849 | $ 1.849 | $ 1.849 | SIN VERIFICAR · relevamiento 28/10 + SUPUESTO (sin precio publicado) |
| **Costo de producir** | **$ 139.980** | **$ 88.999** | **$ 74.637** | |
| Envío al cliente | $ 6.500 | $ 6.500 | $ 6.500 | SIN VERIFICAR · relevamiento 28/10 |
| Comisión de cobro con IVA (5,19 %) | $ 5.139 | $ 5.139 | $ 5.139 | SIN VERIFICAR · relevamiento 28/10 |
| Impuesto a los débitos y créditos (0,6 % cobro + 0,6 % compras) | $ 923 | $ 841 | $ 834 | INFERENCIA |
| Garantía: 8 % / 6 % / 5 % vuelven × reposición | $ 4.537 | $ 3.403 | $ 2.836 | INFERENCIA |
| **Costo variable de producir y vender** | **$ 157.079** | **$ 104.882** | **$ 89.946** | |
| Monotributo + IIBB CABA, cuota ÷ unidades (A / A / C) | $ 79.552 | $ 15.910 | $ 6.310 | SIN VERIFICAR · relevamiento 28/10 |
| **Con monotributo e IIBB prorrateados** | **$ 236.631** | **$ 120.793** | **$ 96.256** | |
| Servidor, dominio, IA y publicidad ($ 48.708/mes ÷ unidades) | $ 48.708 | $ 9.742 | $ 2.435 | SIN VERIFICAR · relevamiento 28/10 / SIN VERIFICAR · estimación del documento 28/10 |
| **Costo completo (con servidor, IA y publicidad)** | **$ 285.339** | **$ 130.534** | **$ 98.692** | |
| Margen contra el precio de $ 99.000 (sobre el costo variable) | −$ 58.079 | −$ 5.882 | $ 9.054 | |

## A con mano de obra a $6.000/h (valor de la planilla)

| Concepto | 1 unidad/mes | Lote de 5/mes | Lote de 20/mes | Fuente |
|---|---:|---:|---:|---|
| Componentes electrónicos, portapilas y pilas (con IVA) | $ 31.313 | $ 31.313 | $ 31.313 | ver lista D |
| Envío de las compras, prorrateado | $ 14.719 | $ 1.300 | $ 325 | SIN VERIFICAR · relevamiento 28/10 / SIN VERIFICAR · fragmento de buscador sin fecha (umbral) |
| Merma de componentes (10 % / 6 % / 4 % de la electrónica) | $ 2.771 | $ 1.663 | $ 1.109 | INFERENCIA |
| Consumibles de soldadura y armado | $ 2.133 | $ 2.133 | $ 2.133 | SIN VERIFICAR · relevamiento 28/10 + SUPUESTO (sin precio publicado) |
| Carcasa: filamento (230 g + impresiones fallidas) | $ 4.761 | $ 4.554 | $ 4.430 | SIN VERIFICAR · relevamiento 28/10 ($/kg) + INFERENCIA (g) |
| Carcasa: energía de la impresora | $ 343 | $ 328 | $ 319 | SIN VERIFICAR · fragmento de buscador sin fecha + INFERENCIA |
| Carcasa: amortización de la impresora (por tiempo con 1 y 5/mes; por horas con 20/mes) | $ 12.944 | $ 2.589 | $ 1.994 | SIN VERIFICAR · fragmento de buscador sin fecha (precio) + INFERENCIA (vida) |
| Carcasa: mantenimiento de la impresora (boquillas, PTFE, cama) | $ 214 | $ 205 | $ 199 | INFERENCIA |
| Amortización de herramientas (3 años) | $ 3.333 | $ 667 | $ 167 | SIN VERIFICAR · estimación del documento 28/10 |
| Mano de obra (8,2 h / 5,3 h / 3,9 h × $ 6.000/h) | $ 49.200 | $ 31.800 | $ 23.100 | INFERENCIA |
| Caja, manual, etiqueta con QR y embalaje de envío | $ 1.849 | $ 1.849 | $ 1.849 | SIN VERIFICAR · relevamiento 28/10 + SUPUESTO (sin precio publicado) |
| **Costo de producir** | **$ 123.580** | **$ 78.399** | **$ 66.937** | |
| Envío al cliente | $ 6.500 | $ 6.500 | $ 6.500 | SIN VERIFICAR · relevamiento 28/10 |
| Comisión de cobro con IVA (5,19 %) | $ 4.153 | $ 4.153 | $ 4.153 | SIN VERIFICAR · relevamiento 28/10 |
| Impuesto a los débitos y créditos (0,6 % cobro + 0,6 % compras) | $ 809 | $ 727 | $ 720 | INFERENCIA |
| Garantía: 8 % / 6 % / 5 % vuelven × reposición | $ 4.217 | $ 3.163 | $ 2.636 | INFERENCIA |
| **Costo variable de producir y vender** | **$ 139.258** | **$ 92.942** | **$ 80.946** | |
| Monotributo + IIBB CABA, cuota ÷ unidades (A / A / C) | $ 79.552 | $ 15.910 | $ 6.310 | SIN VERIFICAR · relevamiento 28/10 |
| **Con monotributo e IIBB prorrateados** | **$ 218.811** | **$ 108.852** | **$ 87.256** | |
| Servidor, dominio, IA y publicidad ($ 48.708/mes ÷ unidades) | $ 48.708 | $ 9.742 | $ 2.435 | SIN VERIFICAR · relevamiento 28/10 / SIN VERIFICAR · estimación del documento 28/10 |
| **Costo completo (con servidor, IA y publicidad)** | **$ 267.519** | **$ 118.594** | **$ 89.691** | |
| Margen contra el precio de $ 80.000 (sobre el costo variable) | −$ 59.258 | −$ 12.942 | −$ 946 | |

## E. Soluciones

| Solución | Costo variable 1 / 5 / 20 | Con monotributo e IIBB 1 / 5 / 20 | Costo completo 1 / 5 / 20 | Horas por unidad (lote 5) | Inversión única |
|---|---|---|---|---:|---:|
| Hoy | $ 155.978 / $ 103.782 / $ 88.846 | $ 235.531 / $ 119.692 / $ 95.156 | $ 284.239 / $ 129.434 / $ 97.591 | 5,3 | $ 0 |
| 1. Mismo diseño, comprado mejor | $ 147.293 / $ 102.075 / $ 78.566 | $ 226.845 / $ 117.986 / $ 84.876 | $ 275.553 / $ 127.727 / $ 87.311 | 5,3 | $ 0 |
| 2. Mismo diseño + placa de circuito propia | $ 138.503 / $ 97.796 / $ 68.487 | $ 218.055 / $ 113.706 / $ 74.797 | $ 266.764 / $ 123.448 / $ 77.232 | 3,8 | $ 220.790 |
| 3. Pastillero semanal comercial + módulo impreso | $ 146.081 / $ 101.186 / $ 77.860 | $ 225.633 / $ 117.096 / $ 84.170 | $ 274.342 / $ 126.838 / $ 86.606 | 5,0 | $ 64.000 |
| 4. Mínima: sin pantalla, botón grande iluminado | $ 137.821 / $ 94.858 / $ 74.617 | $ 217.373 / $ 110.768 / $ 80.927 | $ 266.081 / $ 120.510 / $ 83.363 | 5,0 | $ 320.000 |
| 5a. Enchufado a USB + pilas de respaldo | $ 151.368 / $ 111.833 / $ 88.095 | $ 230.920 / $ 127.743 / $ 94.406 | $ 279.628 / $ 137.485 / $ 96.841 | 5,4 | $ 48.000 |
| 5b. Enchufado a USB, sin pilas | $ 139.357 / $ 100.844 / $ 79.746 | $ 218.909 / $ 116.754 / $ 86.056 | $ 267.617 / $ 126.496 / $ 88.492 | 5,0 | $ 64.000 |
| 6. ESP32-C3 en placa ensamblada (PCBA) | $ 153.856 / $ 118.267 / $ 68.466 | $ 233.408 / $ 134.177 / $ 74.776 | $ 282.116 / $ 143.919 / $ 77.212 | 2,9 | $ 1.745.488 |
| 7a. Kit para que lo arme el cliente | $ 125.869 / $ 88.084 / $ 69.607 | $ 205.421 / $ 103.994 / $ 75.918 | $ 254.129 / $ 113.736 / $ 78.353 | 3,0 | $ 120.000 |
| 7b. Pastillero con alarma comercial + conectividad | $ 173.198 / $ 132.894 / $ 113.781 | $ 252.750 / $ 148.805 / $ 120.092 | $ 301.459 / $ 158.546 / $ 122.527 | 5,4 | $ 400.000 |

## D. Lista de compras

**Armado actual**

| Componente | Producto exacto | Vendedor | Precio con impuestos | Verificado | Cant. por pastillero | Subtotal | Enlace |
|---|---|---|---:|---|---|---:|---|
| d1 | Placa Wemos D1 mini clon (ESP8266, CH340, 4 MB) | Duaitek (tienda oficial ML) | $ 9.247 | sí, 03/11/2026 (dueño; hora no informada) | 1 | $ 9.247 | https://articulo.mercadolibre.com.ar/MLA-685143455-_JM |
| lcd | Pantalla LCD 16x2 con módulo I2C PCF8574 soldado | Duaitek (candidata, ML) | $ 6.930 | no · relevamiento 28/10 | 1 | $ 6.930 | https://articulo.mercadolibre.com.ar/MLA-671465994-display-lcd-16x2-1602-azul-c-i2c-serie-arduino-pic-arm-_JM |
| buzzer | Buzzer ACTIVO 5 V, 12 mm (tipo SBT-1205, 4-7 V) | candidata ML | $ 3.881 | no · relevamiento 28/10 | 1 | $ 3.881 | https://articulo.mercadolibre.com.ar/MLA-727147477-buzzer-5v-4-a-7v-activo-con-oscilador-85db-diametro-_JM |
| led | LED RGB 5 mm, 4 patas, CÁTODO común | PatagoniaTec (candidata) | $ 304 | no · relevamiento 28/10 | 1 | $ 304 | https://compras.patagoniatec.com/productos/led-rgb-5mm-catodo-comun-4-patas-alto-brillo |
| q | Transistor NPN 2N2222A TO-92 | — | $ 357 | no · relevamiento 28/10 | 1 | $ 357 | https://listado.mercadolibre.com.ar/transistor-2n2222a (búsqueda) |
| res | Resistencias 1/4 W: 2×220 Ω, 100 kΩ, 47 kΩ, base del transistor | — | $ 278 | no · relevamiento 28/10 | 5 | $ 278 | https://listado.mercadolibre.com.ar/resistencias-1-4w (búsqueda) |
| btn | Pulsadores tact switch 6×6 mm (CONFIRMAR, DÍA, HORA) | Candy-HO (pack x10, candidata) | $ 882 | no · relevamiento 28/10 | 3 | $ 882 | https://candy-ho.com/producto/10-x-push-button-boton-pulsador-tact-switch-6x6x7mm-arduino/ |
| pcb | Placa perforada 5×7 cm | Proto Ptec (candidata ML) | $ 2.844 | no · relevamiento 28/10 | 1 | $ 2.844 | https://articulo.mercadolibre.com.ar/MLA-1729680122-placa-experimental-pcb-perforada-5x7-doble-fr4-proto-ptec-_JM |
| porta | Portapilas 3×AA con tapa y llave de encendido | — | $ 2.990 | no · relevamiento 28/10 | 1 | $ 2.990 | https://listado.mercadolibre.com.ar/porta-pila-con-interruptor (búsqueda) |
| cables | Cables, termocontraíble 2-3 mm, estaño, tornillos | — | $ 1.533 | no · relevamiento 28/10 | — | $ 1.533 | https://listado.mercadolibre.com.ar/estano-para-soldar-electronica (búsqueda) |
| cons | Consumibles extra: flux, pegamento termofusible, alcohol isopropílico, malla desoldante | — | $ 600 | no · SUPUESTO (sin precio publicado) | — | $ 600 | — |
| pilas | 3 pilas AA alcalinas | Duracell blister x14 (candidata ML) | $ 3.600 | no · relevamiento 28/10 | 3 | $ 3.600 | https://www.mercadolibre.com.ar/pilas-aa-alcalinas-duracell-blister-14-unidades/p/MLA26786552 |
| caja | Caja de cartón y manual impreso | imprenta / local | $ 749 | no · relevamiento 28/10 | 1 | $ 749 | — |
| qr | Etiqueta autoadhesiva con código PB-XXXXXX y QR del bot | imprenta | $ 300 | no · SUPUESTO (sin precio publicado) | 1 | $ 300 | — |
| emb | Embalaje para envío (caja exterior, film burbuja, cinta) | — | $ 800 | no · SUPUESTO (sin precio publicado) | 1 | $ 800 | — |
| carcasa | Filamento PLA 1,75 mm, 230 g por pastillero (rollo de 1 kg) | Grilon3 (candidata ML) | $ 18.000 el kg | no · relevamiento 28/10 | 230 g | $ 4.140 | https://www.mercadolibre.com.ar/filamento-3d-grilon3-pla-de-175mm-y-1kg-amarillo/p/MLA10895578 |
| **Total materiales por unidad** | | | | | | **$ 39.435** | |

**Con los cambios recomendados para el piloto**

| Componente | Producto exacto | Vendedor | Precio con impuestos | Verificado | Cant. por pastillero | Subtotal | Enlace |
|---|---|---|---:|---|---|---:|---|
| d1 | Placa Wemos D1 mini clon (ESP8266, CH340, 4 MB) | Duaitek (tienda oficial ML) | $ 9.247 | sí, 03/11/2026 (dueño; hora no informada) | 1 | $ 9.247 | https://articulo.mercadolibre.com.ar/MLA-685143455-_JM |
| lcd | Pantalla LCD 16x2 con módulo I2C PCF8574 soldado | Duaitek (candidata, ML) | $ 6.930 | no · relevamiento 28/10 | 1 | $ 6.930 | https://articulo.mercadolibre.com.ar/MLA-671465994-display-lcd-16x2-1602-azul-c-i2c-serie-arduino-pic-arm-_JM |
| buzzer | Buzzer ACTIVO 5 V, 12 mm (tipo SBT-1205, 4-7 V) | candidata ML | $ 3.881 | no · relevamiento 28/10 | 1 | $ 3.881 | https://articulo.mercadolibre.com.ar/MLA-727147477-buzzer-5v-4-a-7v-activo-con-oscilador-85db-diametro-_JM |
| led | LED RGB 5 mm, 4 patas, CÁTODO común | PatagoniaTec (candidata) | $ 304 | no · relevamiento 28/10 | 1 | $ 304 | https://compras.patagoniatec.com/productos/led-rgb-5mm-catodo-comun-4-patas-alto-brillo |
| q | Transistor NPN 2N2222A TO-92 | — | $ 357 | no · relevamiento 28/10 | 1 | $ 357 | https://listado.mercadolibre.com.ar/transistor-2n2222a (búsqueda) |
| res | Resistencias 1/4 W: 2×220 Ω, 100 kΩ, 47 kΩ, base del transistor | — | $ 278 | no · relevamiento 28/10 | 5 | $ 278 | https://listado.mercadolibre.com.ar/resistencias-1-4w (búsqueda) |
| btn | Pulsadores tact switch 6×6 mm (CONFIRMAR, DÍA, HORA) | Candy-HO (pack x10, candidata) | $ 882 | no · relevamiento 28/10 | 3 | $ 882 | https://candy-ho.com/producto/10-x-push-button-boton-pulsador-tact-switch-6x6x7mm-arduino/ |
| pcb | Placa perforada 5×7 cm | Proto Ptec (candidata ML) | $ 2.844 | no · relevamiento 28/10 | 1 | $ 2.844 | https://articulo.mercadolibre.com.ar/MLA-1729680122-placa-experimental-pcb-perforada-5x7-doble-fr4-proto-ptec-_JM |
| porta | Portapilas 3×AA con tapa y llave de encendido | — | $ 2.990 | no · relevamiento 28/10 | 1 | $ 2.990 | https://listado.mercadolibre.com.ar/porta-pila-con-interruptor (búsqueda) |
| cables | Cables, termocontraíble 2-3 mm, estaño, tornillos | — | $ 1.533 | no · relevamiento 28/10 | — | $ 1.533 | https://listado.mercadolibre.com.ar/estano-para-soldar-electronica (búsqueda) |
| cons | Consumibles extra: flux, pegamento termofusible, alcohol isopropílico, malla desoldante | — | $ 600 | no · SUPUESTO (sin precio publicado) | — | $ 600 | — |
| pilas | 3 pilas AA alcalinas | Duracell blister x14 (candidata ML) | $ 3.600 | no · relevamiento 28/10 | 3 | $ 3.600 | https://www.mercadolibre.com.ar/pilas-aa-alcalinas-duracell-blister-14-unidades/p/MLA26786552 |
| caja | Caja de cartón y manual impreso | imprenta / local | $ 749 | no · relevamiento 28/10 | 1 | $ 749 | — |
| qr | Etiqueta autoadhesiva con código PB-XXXXXX y QR del bot | imprenta | $ 300 | no · SUPUESTO (sin precio publicado) | 1 | $ 300 | — |
| emb | Embalaje para envío (caja exterior, film burbuja, cinta) | — | $ 800 | no · SUPUESTO (sin precio publicado) | 1 | $ 800 | — |
| carcasa | Filamento PLA 1,75 mm, 160 g por pastillero (rollo de 1 kg) | Grilon3 (candidata ML) | $ 18.000 el kg | no · relevamiento 28/10 | 160 g | $ 2.880 | https://www.mercadolibre.com.ar/filamento-3d-grilon3-pla-de-175mm-y-1kg-amarillo/p/MLA10895578 |
| **Total materiales por unidad** | | | | | | **$ 38.175** | |
