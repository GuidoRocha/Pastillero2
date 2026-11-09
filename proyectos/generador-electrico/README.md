# Generador de electricidad hecho desde cero

Proyecto personal de Adriel Rocha, estudiante de primer año de Ingeniería Mecánica. Pedido del 09/11/2026: "un generador de electricidad hecho de cero, hasta enrollar el cable de cobre".

**Estado al 09/11/2026:** Adriel definió que quiere el generador en sí, de dos discos (uno que gira con los imanes y uno fijo con las bobinas), independiente de lo que lo mueva (palas, bicicleta, turbina de agua). Está diseñado: [2026-11-09-diseno-generador.md](2026-11-09-diseno-generador.md) con planos, tabla de rendimiento por rpm, lista de compra y armado; las piezas imprimibles en [stl/](stl/) y el script que genera todo en [generador_3d.py](generador_3d.py). Lo de abajo (física, caminos, bobinado) sigue valiendo como base.

## Pedidos

| Fecha | Pedido | Estado | Dónde quedó |
| --- | --- | --- | --- |
| 09/11 | Agregar como proyecto un generador de electricidad hecho desde cero, hasta enrollar el cable de cobre | Hecho: plan, física, tres caminos, materiales, bobinado paso a paso y calculadora | Este archivo y [calculo_generador.py](calculo_generador.py) |
| 09/11 | Diseñar el generador en sí: dos discos (imanes que giran, bobinas fijas), independiente de lo que lo mueva | Hecho: diseño de 12 imanes y 9 bobinas en tres fases, planos, piezas STL, tabla de rpm, compra y armado | [2026-11-09-diseno-generador.md](2026-11-09-diseno-generador.md), [stl/](stl/), [planos/](planos/), [generador_3d.py](generador_3d.py) |

## Qué quiere decir "desde cero"

Todo lo que se pueda hacer con las manos se hace: las bobinas se enrollan una por una con alambre de cobre esmaltado, el disco de imanes y el soporte de las bobinas se imprimen en 3D o se cortan en MDF, el eje va sobre dos rulemanes de patín, y el rectificador se suelda con cuatro diodos. Dos cosas se compran hechas porque no hay forma casera de fabricarlas: los **imanes de neodimio** (se sinterizan a 1.000 °C en atmósfera controlada) y el **alambre esmaltado** (el esmalte aislante se aplica en fábrica; sin él las vueltas se cortocircuitan y la bobina no genera nada). El cobre sí lo enrollás vos, que es la parte que pediste.

## Qué puede dar, con números honestos

Un generador de manivela del tamaño de un plato chico, bien hecho, da **de 1 a 5 W**: prende tiras de LED, carga un celular despacio (un celular pide 5 W a 5 V) y alimenta un Arduino. Movido por la rueda de una bicicleta en un rodillo llega a **10 a 30 W**. No va a alimentar una casa ni una heladera: una persona pedaleando fuerte produce unos 100 W, y una manivela a mano sostiene 5 a 10 W. La gracia del proyecto no es la potencia sino **entender y ver** la ley de Faraday funcionando con algo que armaste vos, y medirlo.

## La física mínima que hace falta

- **Ley de Faraday:** una bobina de $n$ vueltas genera una tensión igual a $n$ por lo rápido que cambia el flujo magnético que la atraviesa: $E = n \cdot d\Phi/dt$. Más vueltas, más flujo o más velocidad: más tensión.
- **Flujo por polo:** $\Phi_{max} \approx B \cdot A$, con $B$ el campo **medio en todo el espesor de la bobina** (no el que hay pegado al imán): con un disco de imanes N52 de 5 mm y una bobina de 8 mm, ≈ 0,15 a 0,2 T sin hierro y ≈ 0,25 T con una chapa de acero pegada atrás de los imanes; con dos discos enfrentados, ≈ 0,3 a 0,5 T. A 2 mm del imán hay 0,3 T, pero a 10 mm queda 0,08: el promedio es la mitad del valor de cerca.
- **Frecuencia eléctrica:** $f = p \cdot rpm / 60$, con $p$ la cantidad de pares de polos (imanes divididos por dos). Con 8 imanes a 300 rpm: 20 Hz.
- **Tensión eficaz por bobina** (onda senoidal): $E_{rms} \approx 4{,}44 \cdot n \cdot f \cdot \Phi_{max}$. Las bobinas van en serie con el sentido de bobinado alternado, así las tensiones se suman en vez de cancelarse.
- **Después del puente rectificador y un capacitor,** la continua se acerca al valor de pico ($E_{rms} \cdot \sqrt{2}$) menos la caída de dos diodos (≈ 0,9 V con Schottky, 1,4 V con diodos comunes).
- **Resistencia del cobre:** $R = 0{,}0172 \cdot L / S$ (ohm, con $L$ en metros y $S$ en mm²). Es lo que limita la potencia: la máxima que podés sacar es $E_{rms}^2 / (4R)$. Alambre más grueso baja $R$ pero entran menos vueltas en el mismo lugar: es el compromiso de todo generador.

**Ejemplo (es el que da la calculadora por defecto):** 8 imanes de 20×10×5 mm, 8 bobinas de 150 vueltas de alambre de 0,4 mm, 300 rpm, un solo disco sin hierro (0,18 T). Sale 0,5 V por bobina, 3,8 V eficaces en total, unos 4,7 V de continua sin carga, 14 Ω de resistencia interna y **menos de medio watt**: no alcanza para el módulo USB. Con dos discos de imanes con chapa (0,5 T) y alambre de 0,5 mm: 10,7 V eficaces, 14 V de continua, 9,6 Ω y **unos 3 W**. Por eso el diseño que se hizo después usa 12 imanes más grandes, chapa de acero y tres fases: está en [2026-11-09-diseno-generador.md](2026-11-09-diseno-generador.md).

## Tres caminos, de menor a mayor

### Camino A: la prueba de una tarde (menos de $15.000)

Una bobina de 200 vueltas sobre un tubo de cartón, una pila de 4 o 5 imanes de neodimio en el mandril de un taladro (envuelta en cinta) o en un trompo, y un LED rojo con sus dos patas soldadas a los extremos de la bobina. Acercás los imanes girando y el LED parpadea. Sirve para aprender a enrollar, a sacarle el esmalte a las puntas y a medir tensión alterna con el multímetro. Si esto no prende, no tiene sentido seguir con lo grande hasta entender por qué.

### Camino B: generador de flujo axial a manivela (el recomendado)

Es el diseño clásico de los generadores caseros y el que mejor se lleva con una impresora 3D:

- **Rotor:** un disco (impreso en PLA o MDF de 9 mm, 120 a 150 mm de diámetro) con 8 imanes pegados en círculo, alternando norte y sur. Para la versión de 4 W, dos discos enfrentados con las bobinas en el medio.
- **Estator:** un disco quieto con 8 bobinas iguales, pegadas con epoxi, conectadas en serie con el sentido alternado. Las bobinas quedan a 1 a 2 mm de los imanes: cuanto menos aire, más campo.
- **Eje:** varilla roscada M8 sobre dos rulemanes 608 (los de patín y skate), con tuercas y arandelas; manivela impresa o de madera. Una multiplicación con poleas y banda elástica (o engranajes impresos, 1:4) lleva los 60 a 90 rpm de la mano a unos 300 rpm.
- **Electrónica:** puente rectificador de cuatro diodos Schottky, capacitor de 1.000 µF 25 V, y un módulo reductor a 5 V USB (tipo LM2596) para el celular. Un multímetro para medir todo.

### Camino C: el mismo generador, movido por bicicleta o viento

Con la bici en un caballete y un rodillo contra la cubierta, el generador gira a 600 a 900 rpm: la tensión se triplica y hace falta el regulador sí o sí. Con viento, palas de caño de PVC o impresas y una cola para orientarlo. Es más mecánica que electricidad y se encara recién cuando el camino B funciona.

## Materiales y precios estimados

Precios en pesos a noviembre de 2026, **estimados, sin verificar en la tienda**: desde la nube no se abren Mercado Libre ni las casas de electrónica. Se confirman el día de la compra.

| Qué | Cuánto | Para qué | Precio estimado |
| --- | --- | --- | --- |
| Alambre de cobre esmaltado 0,4 o 0,5 mm (AWG 26 o 24) | rollo de 250 g (el ejemplo usa 120 a 200 g) | las bobinas | $8.000 a $15.000 |
| Imanes de neodimio N52 20×10×5 mm (o discos de 15×5) | 8 (16 para dos discos) | el rotor | $800 a $1.500 cada uno |
| Rulemanes 608ZZ | 2 | el eje | $1.500 a $3.000 cada uno |
| Varilla roscada M8 de 30 cm, 6 tuercas, arandelas | 1 | eje y fijación | $2.000 a $3.000 |
| Diodos Schottky 1N5819 (o un puente rectificador de 10 A) | 4 | rectificar | $500 a $1.500 el total |
| Capacitor electrolítico 1.000 µF 25 V | 1 | alisar la continua | $500 a $1.000 |
| Módulo reductor LM2596 con salida USB | 1 | cargar el celular a 5 V | $3.000 a $5.000 |
| Multímetro básico | 1 (si no tenés) | medir todo | $15.000 a $25.000 |
| PLA (200 g) o MDF de 9 mm (30×30 cm) | 1 | rotor, estator, bobinador, manivela | $3.000 a $6.000 |
| Epoxi de 5 minutos, cinta, lija fina, estaño | — | pegar y soldar | $5.000 a $8.000 |

Total del camino B sin multímetro: **$40.000 a $70.000**. El camino A sale con cuatro imanes, un metro de alambre y un LED: menos de $15.000.

## Paso a paso, con el bobinado adelante

1. **El bobinador.** Imprimí (o armá en madera) un carretel con la forma exacta del imán más 1 mm por lado, con dos tapas desmontables para que la bobina salga entera. Se monta en un taladro a velocidad mínima o en una manivela. Un contador de vueltas se hace con un imán chico en el eje y un sensor reed, o se cuenta a mano de a diez con marcas.
2. **Enrollar.** Alambre siempre tenso y ordenado, vuelta al lado de vuelta, capa sobre capa, todas en el mismo sentido dentro de una bobina. Dejá 10 cm libres en las dos puntas. Las 8 bobinas con la misma cantidad de vueltas: si una tiene 150 y otra 170, la serie queda despareja. Al terminar, cinta de papel alrededor y una gota de epoxi para que no se desarme al sacarla del carretel.
3. **Las puntas.** El esmalte no conduce: lijá los últimos 15 mm de cada punta hasta que brille el cobre, o quemalo con el soldador bien caliente y después lijá. Medí con el multímetro en continuidad: tiene que marcar la resistencia de la bobina (del orden de 1 a 2 Ω por bobina), no infinito.
4. **El rotor.** Marcá 8 posiciones a 45° en el disco. Pegá los imanes alternando N-S-N-S: para saber cuál es cuál, acercá un imán de referencia y marcá con fibra el lado que lo repele. Epoxi y, si el disco es impreso, un alojamiento de 0,3 mm más grande que el imán. Los imanes de neodimio pellizcan fuerte y se astillan si chocan: guantes, y lejos del celular y las tarjetas.
5. **El estator.** Disco con 8 alojamientos enfrentados a los imanes. Pegás las bobinas y las conectás en serie **alternando el sentido**: la salida de la primera con la entrada de la segunda, pero la segunda bobina puesta al revés (o enrollada al revés). Si al girar el multímetro en alterna marca poco, probá invertir una bobina: dos en fase opuesta se restan.
6. **El eje y el aire.** Rulemanes en el estator, varilla con el rotor fijo con tuercas, separación de 1 a 2 mm entre imanes y bobinas (ajustala con arandelas). Girá a mano: nada tiene que rozar.
7. **Medir en alterna.** Con el multímetro en V~ y la manivela a buen ritmo tiene que marcar varios volts. Anotá rpm aproximadas y tensión: ahí comparás con la calculadora y ajustás `--b` hasta que coincida; de ahí en más la calculadora predice bien tu generador.
8. **Rectificar.** Puente con los cuatro diodos (o el puente comprado), capacitor a la salida respetando la polaridad, y medí en continua. Recién después el módulo de 5 V y el celular.
9. **Mejorar.** Segundo disco de imanes (duplica la tensión), multiplicación de la manivela, alambre más grueso, o pasar a tres fases con 9 bobinas y 12 imanes (más parejo, menos vibración). Cada mejora se mide antes y después.

## La calculadora

```
python3 calculo_generador.py                                   # ejemplo del texto
python3 calculo_generador.py --imanes 12 --bobinas 12 --vueltas 200 --rpm 600 --b 0.6 --alambre 0.5 --carga 10
python3 calculo_generador.py --probar                          # pruebas internas
```

Da frecuencia, tensión por bobina y total, continua estimada, metros y gramos de cobre, resistencia interna, potencia máxima y avisos (no alcanza para USB, se calienta el alambre, demasiada tensión para el regulador). Es una estimación de orden de magnitud: la onda real de un generador de bobinas concentradas no es una senoidal perfecta y el campo en la bobina depende del aire que dejes. Se calibra con la medición del paso 7.

## Lo que decidís vos

1. **Para qué:** cargar el celular, prender luces en una emergencia, alimentar un Arduino, o solo entenderlo. Cambia la tensión objetivo y si hace falta el módulo de 5 V.
2. **Cómo lo movés:** manivela (camino B), bicicleta o viento (camino C).
3. **Con qué lo construís:** si ya está la impresora 3D, todo impreso; si no, MDF cortado a mano.
4. **Presupuesto:** camino A con menos de $15.000, camino B entre $40.000 y $70.000.

Con esas cuatro respuestas, el siguiente paso es el diseño con medidas: planos del rotor, el estator y el bobinador listos para imprimir, la lista de compra exacta y el orden de armado para un sábado.

## Seguridad

- Imanes de neodimio: pellizcos serios entre dos imanes, se astillan al chocar, borran tarjetas y afectan marcapasos. Lejos de chicos.
- Tensiones: por debajo de 30 V de continua no hay riesgo de descarga, pero un capacitor cargado con la polaridad al revés puede reventar. Nunca conectar a la red eléctrica ni usar transformadores de pared "al revés".
- Soldador y lija del esmalte: ventilación, y el humo del esmalte no se respira.

## Fuentes y qué está verificado

Las fórmulas son las de cualquier libro de máquinas eléctricas (Faraday, $4{,}44 \cdot n \cdot f \cdot \Phi$, resistividad del cobre 0,0172 Ω·mm²/m). Los valores de campo medio en la bobina (0,15 a 0,2 T con un disco sin hierro, 0,25 con chapa pegada, 0,3 a 0,5 con dos discos) salen de un modelo de imanes de bloque hecho para la revisión del 09/11 y se confirman midiendo; la primera versión de este texto decía 0,3 y 0,6 T, que es el campo pegado al imán, no el promedio en la bobina. Los precios están **sin verificar**: son estimaciones para dimensionar, no para comprar.
