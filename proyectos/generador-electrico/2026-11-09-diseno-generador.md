# Diseño del generador: dos discos, uno que gira con imanes y uno fijo con bobinas (09/11/2026)

Para Adriel. Es el **generador en sí**, independiente de lo que lo mueva: el eje termina en una rosca M8 y el disco fijo tiene cuatro orejas para atornillarlo a cualquier bastidor. Palas, bicicleta o turbina de agua se enganchan después, al eje. Los archivos están en esta carpeta: `generador_3d.py` (todos los parámetros y las fórmulas; genera las piezas y los planos), `stl/` (las piezas listas para imprimir), `planos/` (dibujos acotados y la curva de rendimiento).

## 1. Qué es, en una imagen

![Corte](planos/corte.png)

- **Rotor (gira):** disco de Ø170 × 8 mm con 12 imanes de neodimio de 30 × 10 × 5 mm en bolsillos, alternando norte y sur hacia el estator. Va fijo al eje con dos tuercas M8 (una entra en un hexágono moldeado en la cara trasera). Detrás, opcional, una chapa de acero de 2 mm del mismo diámetro: cierra el circuito magnético y suma alrededor de un 30 % de tensión.
- **Estator (fijo):** disco de Ø190 × 9 mm con 9 bobinas de 120 vueltas de alambre esmaltado de 0,5 mm en bolsillos, conectadas en **tres fases** (3 bobinas por fase). En el centro, un cubo con dos rulemanes 608 donde gira el eje. Cuatro orejas con agujero de 4,5 mm para fijarlo.
- **Entre los dos, 1,5 mm de aire,** fijados con un separador que va en el eje (hay de 1, 1,5 y 2 mm).
- **Salen tres cables** al rectificador trifásico (6 diodos) y de ahí la continua al capacitor y al regulador.

Por qué dos discos y no un solo bloque: sin hierro en el estator no hay "enganche" magnético (cogging), así que arranca con cualquier viento o pedaleo suave, y el rotor se puede sacar para cambiar imanes o probar otro entrehierro.

## 2. Qué da según a qué velocidad lo muevas

![Curva](planos/curva-rpm.png)

| rpm del eje | Hz | V por bobina | V por fase | V entre fases | V continua (sin carga) | W máximos aprox. |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | 10 | 0,40 | 1,2 | 2,1 | 1,8 | 0,3 |
| 200 | 20 | 0,80 | 2,4 | 4,2 | 4,6 | 1,3 |
| 300 | 30 | 1,20 | 3,6 | 6,2 | 7,4 | 2,9 |
| 400 | 40 | 1,60 | 4,8 | 8,3 | 10,2 | 5,2 |
| 500 | 50 | 2,00 | 6,0 | 10,4 | 13,0 | 8,2 |
| 600 | 60 | 2,40 | 7,2 | 12,5 | 15,8 | 11,8 |
| 800 | 80 | 3,20 | 9,6 | 16,6 | 21,4 | 21,0 |
| 1000 | 100 | 4,00 | 12,0 | 20,8 | 27,0 | 32,7 |
| 1200 | 120 | 4,80 | 14,4 | 24,9 | 32,6 | 47,1 |

Leído en criollo: **desde 300 rpm carga un celular** (el módulo USB pide 7 V), **desde 500 rpm carga una batería de 12 V** con un regulador, y a las 800 a 1.000 rpm de una bicicleta en rodillo saca 20 a 30 W. Un molino de 1 m de diámetro con viento de 6 m/s gira a unas 400 a 600 rpm sin multiplicación. La potencia máxima es con la carga igual a la resistencia interna; en uso normal sacás la mitad y el alambre ni se entibia (1 A por fase son 5 A/mm², el límite para alambre al aire es 5).

Las fórmulas son las del README: $E = 4{,}44 \cdot n \cdot f \cdot \Phi$ por bobina, 3 bobinas en serie por fase, tensión entre fases $\sqrt{3}$ veces la de fase, y continua ≈ 1,35 × V entre fases menos 1 V de diodos. El dato incierto es el campo en la bobina: tomé **0,25 T** (un disco de imanes de 5 mm con chapa de acero atrás y 1,5 mm de aire más 8 mm de bobina). Puede dar 0,2 o 0,3: la tabla se corre ±25 %. Lo medís en la primera prueba y lo corregís en `B_tesla` del script.

## 3. Planos

![Rotor](planos/rotor.png)

![Estator](planos/estator.png)

Medidas que importan:
- Radio medio de imanes y bobinas: 62,5 mm. Paso entre imanes 32,7 mm (quedan 22 mm de disco entre uno y otro); paso entre bobinas 43,6 mm (quedan 19 mm).
- Bolsillo del imán: 30,3 × 10,3 × 5,3 mm (el imán de 5 mm queda 0,3 mm hundido, para el pegamento). Imprimí primero `prueba_bolsillo.stl` y probá un imán: si entra muy justo o muy flojo, ajustá `bolsillo_holgura` y regenerá.
- Bobina: ventana interior 30,6 × 10,6 mm, devanado de 7 mm por lado, 8,2 mm de alto. Exterior 44,6 × 24,6 mm. Con alambre de 0,5 mm entran como máximo unas 137 vueltas; el diseño usa 120.
- Cubo: Ø34 × 24 mm con asientos de Ø22,2 × 7,2 mm en las dos puntas para los rulemanes 608 y un tope de 1,6 mm en cada uno.
- Orejas: cuatro, en un círculo de Ø202 mm, agujero de 4,5 mm (tornillo M4).

## 4. Piezas impresas

| Archivo | Qué es | Volumen | Cómo imprimirlo |
| --- | --- | --- | --- |
| `stl/rotor.stl` | disco de imanes | 160 cm³ | cara de los bolsillos hacia arriba, 4 paredes, 30 % de relleno, sin soportes |
| `stl/estator.stl` | disco de bobinas con cubo y orejas | 183 cm³ | cara de los bolsillos hacia arriba (el cubo queda abajo), 4 paredes, 30 %, sin soportes; el piso de 0,8 mm son 4 capas |
| `stl/separador_1_0mm.stl`, `_1_5mm`, `_2_0mm` | separadores del entrehierro | — | los tres, 100 % de relleno |
| `stl/bobinador_nucleo.stl` | núcleo del bobinador (la ventana de la bobina) | 2 cm³ | 100 % |
| `stl/bobinador_mejilla_x2.stl` | mejillas del bobinador, imprimir dos | 4 cm³ c/u | 100 %, la ranura es para pasar la punta del alambre |
| `stl/prueba_bolsillo.stl` | pieza de prueba del ajuste del imán | 5 cm³ | imprimir antes que el rotor |

Material: unos 230 g de PLA en total con esos rellenos (el rotor y el estator son lo que pesa). En una Bambu A1, el rotor tarda alrededor de 4 horas y el estator 5; el resto, minutos. Si no hay impresora todavía: rotor y estator en MDF de 9 mm cortados con caladora y los bolsillos con formón o fresa; el cubo, un trozo de caño de PVC de 25 mm con los rulemanes a presión.

## 5. Lista de compra

Precios **estimados**, sin verificar en la tienda (desde la nube no se abren). Se confirman el día de la compra.

| Qué | Cuánto | Precio estimado |
| --- | --- | --- |
| Imanes de neodimio bloque 30 × 10 × 5 mm, N52 (N42 también sirve, da 15 % menos) | 12 (comprá 14 por si se astilla alguno) | $1.000 a $2.000 c/u |
| Alambre de cobre esmaltado 0,5 mm (AWG 24) | rollo de 250 g (se usan unos 200 g) | $10.000 a $18.000 |
| Rulemanes 608-2RS (sellados, los de skate) | 2 | $2.000 a $4.000 c/u |
| Varilla roscada M8 inox o zincada 150 mm, 4 tuercas, 4 arandelas, 2 tuercas autofrenantes | 1 juego | $3.000 a $5.000 |
| Diodos Schottky 1N5822 (3 A) o SR560 (5 A) | 6 | $300 a $600 c/u |
| Capacitor electrolítico 2.200 µF 35 V | 1 | $1.000 a $2.000 |
| Módulo reductor a 5 V USB (LM2596 o similar, entrada hasta 35 V) | 1 | $3.000 a $5.000 |
| Epoxi de 5 minutos y epoxi lenta (para encapsular las bobinas) | 1 de cada | $6.000 a $10.000 |
| Chapa de acero de 2 mm cortada en disco de Ø170 con agujero de 8 (herrería o corte láser) | 1, opcional | $5.000 a $10.000 |
| Tornillos M4 × 20 con tuerca para las orejas | 4 | $1.000 |
| PLA | 250 g | $4.000 a $6.000 |

Total sin chapa ni multímetro: **$50.000 a $85.000**. El multímetro ($15.000 a $25.000) hace falta sí o sí si no tenés.

## 6. Armado, paso a paso

**Bobinas (lo que más tiempo lleva: una tarde para las nueve)**
1. Armá el bobinador: una mejilla, el núcleo, la otra mejilla, en una varilla M8 con tuercas que los aprieten. La varilla va al mandril de un taladro a velocidad mínima o a una manivela.
2. Pasá 15 cm de alambre por la ranura de la mejilla (ese es el **principio**, marcalo con cinta de un color), y bobiná 120 vueltas **siempre en el mismo sentido**, ordenadas, con el alambre tenso. Contá de a diez con marcas en un papel, o con un contador. Las nueve iguales.
3. Dejá 15 cm al **final** (cinta de otro color). Antes de aflojar, dos vueltas de cinta de papel alrededor y una gota de epoxi de 5 minutos para que no se desarme.
4. Lijá los últimos 15 mm de las dos puntas hasta ver cobre brillante. Medí la resistencia: tiene que dar alrededor de **1,1 Ω** por bobina (si marca infinito, el esmalte sigue ahí o hay un corte; si marca mucho menos, se cortocircuitaron vueltas).

**Rotor**
5. Marcá la polaridad: con un imán de referencia en la mano, cada imán que lo repele por la cara de arriba es de un tipo. Con fibra, N en seis y S en los otros seis.
6. Pegalos con epoxi en los bolsillos alternando N-S-N-S, con la cara marcada hacia arriba (hacia el estator). La muesca del borde del disco marca el imán 1 y de ahí seguís. Guantes: dos imanes de estos pellizcan y se astillan si chocan.
7. Si usás la chapa de acero: epoxi en la cara trasera del rotor, centrada con el eje. Los imanes la agarran solos mientras cura.

**Estator**
8. Colocá cada bobina en su bolsillo con el **principio hacia afuera (el borde) y el final hacia adentro (el centro)**, todas igual, y los dos cables por el canal de la cara trasera hacia el cubo. Numeralas del 1 al 9 en el orden del plano.
9. Conexión en tres fases: fase **A** = bobinas 1, 4 y 7 en serie (final de la 1 con principio de la 4, final de la 4 con principio de la 7); fase **B** = 2, 5, 8; fase **C** = 3, 6, 9. Los **finales** de las tres fases (el de la 7, la 8 y la 9) se unen en un solo punto: la estrella. Los **principios** de la 1, la 2 y la 3 son los tres cables que salen por el agujero junto al cubo.
10. Probá antes de encapsular: con el rotor montado y girando a mano, cada par de cables de salida tiene que dar una tensión alterna parecida. Si una fase da mucho menos, una de sus bobinas está al revés: dala vuelta.
11. Encapsulá: epoxi lenta sobre las bobinas y los canales hasta enrasar. Eso las fija, las protege y las hace impermeables.

**Eje y montaje**
12. Rulemanes a presión en los dos asientos del cubo. Varilla M8 a través: tuerca, arandela, rotor con la tuerca trasera en el hexágono, separador de 1,5 mm contra el rulemán delantero, y del otro lado del cubo arandela y tuerca autofrenante que apriete el conjunto. El rotor tiene que girar libre sin rozar: si roza, separador de 2 mm.
13. El tramo libre de la varilla que sobra hacia adelante es donde se enrosca lo que lo mueve (buje de las palas, polea, rodillo).

**Rectificador**
14. Seis diodos en puente trifásico: los tres cables A, B, C entran cada uno a un par de diodos (uno hacia el positivo, uno desde el negativo). Capacitor a la salida respetando la polaridad, y recién después el módulo de 5 V o el regulador de 12 V. Medí la continua a varias velocidades y compará con la tabla: ahí sale el `B_tesla` real de tu generador.

## 7. Para usarlo bajo el agua o a la intemperie

- Las bobinas encapsuladas en epoxi ya son estancas. Los imanes de neodimio se oxidan si se moja el recubrimiento: capa de epoxi sobre los imanes también, enrasada con el disco.
- Rulemanes: los 608-2RS aguantan salpicaduras, no inmersión. Para meterlo en el agua, rulemanes de acero inoxidable o cerámicos y, mejor, el generador **afuera del agua y la turbina adentro**, unidos por el eje. Es lo que hacen las turbinas chicas de río.
- Los tres cables salen de un solo agujero: se sella con epoxi o con un prensacable.

## 8. Qué cambiar si querés más

- **Segundo disco de imanes** del otro lado del estator, enfrentado al primero (norte contra sur): el campo pasa a ~0,5 T y la tensión se duplica. El cubo ya tiene largo de eje para eso; habría que imprimir otro rotor igual (mismo archivo).
- **Más vueltas con alambre más fino** (0,4 mm, 180 vueltas): más tensión a menos rpm, menos corriente. Para molinos lentos.
- **Más grueso con menos vueltas** (0,6 mm, 90 vueltas): más potencia a altas rpm. Para la bicicleta.
- Todo se cambia en el bloque `P` del script y se regeneran piezas, planos y tabla.

## 9. Qué está verificado y qué no

- **Verificado por cálculo:** geometría (nada se toca ni choca: lo chequea el script), cantidad de vueltas que entran, resistencias, tensiones y potencias con las fórmulas estándar, piezas STL cerradas (watertight) con sus volúmenes.
- **Sin verificar hasta armarlo:** el campo real en la bobina (0,25 T es una estimación razonable para este espesor de imán y de bobina), la tolerancia de impresión de los asientos de rulemanes (puede hacer falta ±0,1 mm según la impresora) y los precios.
- **Reglas que seguí:** entrehierro chico, bobinas lo más finas posible, estator sin hierro (sin cogging), tres fases para que la continua salga pareja, y todo parametrizado para no rehacer nada a mano.
