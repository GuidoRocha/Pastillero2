# Diseño del generador: dos discos, uno que gira con imanes y uno fijo con bobinas (09/11/2026, versión 2)

Para Adriel. Es el **generador en sí**, independiente de lo que lo mueva: el eje termina en una rosca M8 y el disco fijo tiene cuatro orejas para atornillarlo a cualquier bastidor. Palas, bicicleta o turbina de agua se enganchan después, al eje. Los archivos están en esta carpeta: `generador_3d.py` (todos los parámetros y las fórmulas; genera las piezas, los planos y la tabla), `stl/` (las piezas listas para imprimir), `planos/` (dibujos acotados y la curva de rendimiento).

**Versión 2:** la primera versión la revisaron dos agentes independientes (uno de física y electricidad, otro de mecánica e impresión 3D) y encontraron 18 cosas para corregir. Están todas aplicadas y listadas al final, en la sección 10, para que sepas qué cambió y por qué.

## 1. Qué es, en una imagen

![Corte](planos/corte.png)

- **Rotor (gira):** disco de PLA de Ø170 × 5,3 mm con 12 bolsillos pasantes para imanes de neodimio de 30 × 10 × 5 mm, alternando norte y sur hacia el estator, **pegado sobre una chapa de acero de 2 mm** del mismo diámetro. La chapa no es opcional: cierra el circuito magnético (sin ella el campo cae un 35 %), sujeta los imanes y es donde aprieta la tuerca del eje, que así no aplasta plástico.
- **Estator (fijo):** disco de PLA de Ø190 × 9 mm con 9 bobinas de 110 vueltas de alambre esmaltado de 0,5 mm en bolsillos, conectadas en **tres fases** (3 bobinas por fase). En el centro, un agujero de Ø34,4 donde entra el **cubo**, una pieza aparte que lleva los dos rulemanes 608 y se atornilla por atrás con tres tornillos M3. Cuatro orejas con agujero de 4,5 mm para fijarlo al bastidor.
- **Entre los dos, 1,5 mm de aire,** fijados con un separador de Ø12 que apoya solo en la pista interior del rulemán (hay de 1, 1,5 y 2 mm).
- **Salen tres cables** por la cara trasera del estator, de un canal anular donde también se hace la estrella, al rectificador trifásico (6 diodos) y de ahí la continua al capacitor y al regulador.

Por qué dos discos y no un solo bloque: sin hierro en el estator no hay "enganche" magnético (cogging), así que arranca con cualquier viento o pedaleo suave, y el rotor se saca con dos tuercas para cambiar imanes o probar otro entrehierro.

## 2. Qué da según a qué velocidad lo muevas

![Curva](planos/curva-rpm.png)

| rpm del eje | Hz | V por bobina | V por fase | V entre fases | V continua sin carga | V continua con 0,5 A | A máx. | W máx. teóricos | W sostenibles |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 10 | 0,37 | 1,1 | 1,9 | 1,7 | 0 | 0,18 | 0,3 | 0,3 |
| 200 | 20 | 0,73 | 2,2 | 3,8 | 4,4 | 1,4 | 0,36 | 1,2 | 1,2 |
| 300 | 30 | 1,10 | 3,3 | 5,7 | 7,1 | 4,1 | 0,55 | 2,7 | 2,7 |
| 400 | 40 | 1,47 | 4,4 | 7,6 | 9,8 | 6,7 | 0,73 | 4,8 | 4,8 |
| 500 | 50 | 1,83 | 5,5 | 9,5 | 12,5 | 9,4 | 0,91 | 7,5 | 7,4 |
| 600 | 60 | 2,20 | 6,6 | 11,4 | 15,2 | 12,1 | 1,09 | 10,8 | 10,0 |
| 800 | 80 | 2,93 | 8,8 | 15,2 | 20,5 | 17,5 | 1,46 | 19,2 | 15,3 |
| 1000 | 100 | 3,66 | 11,0 | 19,0 | 25,9 | 22,9 | 1,82 | 30,0 | 20,6 |
| 1200 | 120 | 4,40 | 13,2 | 22,8 | 31,3 | 28,3 | 2,18 | 43,2 | 25,9 |

Cómo leerla:
- **"Sin carga"** es lo que marca el multímetro con nada conectado: el capacitor se carga al pico. **"Con 0,5 A"** es lo que queda cuando algo consume: la resistencia interna (3 Ω por fase) se come tensión. Por eso **el celular carga despacio (2,5 W) desde unos 400 rpm y a 5 W desde unos 500 rpm**, aunque "sin carga" los 7 V que pide el módulo USB aparezcan a 300. **Una batería de 12 V con medio amperio pide unos 670 rpm.**
- **"W máx. teóricos"** es con la carga igual a la resistencia interna; desde 600 rpm esa corriente calienta el cobre más de lo que aguanta encapsulado en epoxi (3 a 4 A/mm²). **"W sostenibles"** limita a 0,8 A por fase: es lo que podés sacar horas seguidas. Con la bicicleta en rodillo (800 a 1.000 rpm), 15 a 20 W.
- **Sin carga no pases de ~1.000 rpm con el módulo regulador conectado:** a 1.200 rpm hay 31 V y, si el campo da 20 % más de lo estimado, 38.
- El dato incierto es el campo medio en la bobina: **0,25 T** con la chapa pegada a los imanes (modelo de imanes de bloque hecho en la revisión; sin chapa daría 0,16). La tabla se corre ±20 %. Lo medís en la primera prueba y lo corregís en `B_tesla` del script.

Las fórmulas: $E = 4{,}44 \cdot n \cdot f \cdot \Phi$ por bobina, 3 bobinas en serie por fase, tensión entre fases $\sqrt{3}$ veces la de fase, continua sin carga $\sqrt{2}$ × V entre fases menos 1 V de los dos diodos que conducen, y con carga se le resta 2 × R de fase × corriente.

## 3. Planos

![Rotor](planos/rotor.png)

![Estator](planos/estator.png)

Medidas que importan:
- Radio medio de imanes y bobinas: 62,5 mm. Entre bolsillos de imanes vecinos quedan 14,6 mm de pared en el radio interior; entre bolsillos de bobinas, 3,6 mm (las bobinas están justas: por eso el devanado no puede pasar de 7 mm).
- Bolsillo del imán: 30,3 × 10,3 mm, **pasante** en el disco de 5,3 mm: el imán de 5 mm apoya en la chapa y queda 0,3 mm hundido respecto de la cara. Imprimí primero `prueba_bolsillo.stl`: si el imán entra muy justo o muy flojo, ajustá `bolsillo_holgura` y regenerá.
- Bobina: ventana interior 30,6 × 10,6 mm, devanado de 7 mm por lado, 8,2 mm de alto, exterior 44,6 × 24,6 mm. Con alambre de 0,5 mm y bobinado a mano entran unas 114 vueltas como máximo; el diseño usa **110**. Si al llegar a 110 el devanado pasa de 7 mm, parás ahí y todas las bobinas llevan ese número.
- Bolsillo de bobina: 45,2 × 25,2 mm (0,3 mm de holgura por lado), piso de 0,8 mm. El canal de cables entra 2 mm en el bolsillo, así los dos alambres bajan a la cara trasera sin forzar nada.
- Cubo: espigo Ø34 × 9 mm que entra en el estator, brida Ø50 × 3 mm con tres agujeros para tornillos M3 (círculo de Ø42; en el cubo el agujero es de 2,8 mm para que el tornillo rosque en el PLA), cuerpo Ø34 que sigue 35 mm hacia atrás. Dos asientos de rulemán Ø22,2 × 7,2 mm con tope de 1,6 mm; **37 mm entre centros de rulemanes** (con esa distancia, el juego normal de un rulemán hace que el borde del rotor se mueva 0,3 mm, no 1).
- Tubo entre las pistas interiores: 30 mm, que son exactamente **tres separadores de skate de 10 mm** (vienen con los rulemanes) o `tubo_interior_30mm.stl`.
- Orejas: cuatro, en un círculo de Ø202 mm, agujero de 4,5 mm (tornillo M4).

## 4. Piezas impresas

| Archivo | Qué es | Volumen | Cómo imprimirlo |
| --- | --- | --- | --- |
| `stl/rotor.stl` | disco de imanes (bolsillos pasantes) | 100 cm³ | plano, 4 paredes, 40 % de relleno, sin soportes |
| `stl/estator.stl` | disco de bobinas con orejas | 168 cm³ | plano, bolsillos hacia arriba, 4 paredes, 30 %, **sin soportes** (el piso de 0,8 mm son 4 capas) |
| `stl/cubo.stl` | cubo de los rulemanes con brida | 29 cm³ | **parado**, con la brida apoyada en la cama y el espigo hacia arriba, 100 % de relleno, sin soportes (los topes de 1,6 mm son voladizos que la impresora hace sola) |
| `stl/separador_1_0mm.stl`, `_1_5mm`, `_2_0mm` | separadores del entrehierro, Ø12 | — | los tres, 100 % |
| `stl/tubo_interior_30mm.stl` | tubo entre pistas interiores (si no usás los separadores de skate) | 2 cm³ | parado, 100 % |
| `stl/bobinador_nucleo.stl` | núcleo del bobinador (la ventana de la bobina) | 2 cm³ | 100 % |
| `stl/bobinador_mejilla_x2.stl` | mejillas del bobinador, imprimir dos | 4 cm³ c/u | 100 %, la ranura es para pasar la punta del alambre |
| `stl/prueba_bolsillo.stl` | trozo del rotor con un bolsillo, para probar el ajuste del imán | 3 cm³ | imprimir antes que el rotor |

Material: unos 200 g de PLA en total. En una Bambu A1 el rotor tarda alrededor de 2 horas y media, el estator 4, el cubo 1; el resto, minutos. Todo entra en la cama de 256 × 256 (el estator con orejas mide 218). Si no hay impresora todavía: rotor y estator en MDF de 9 mm cortados con caladora (los bolsillos con formón), y el cubo con un trozo de caño de PVC de 32 mm con los rulemanes a presión y una brida de madera.

## 5. Lista de compra

Precios **estimados**, sin verificar en la tienda (desde la nube no se abren). Se confirman el día de la compra.

| Qué | Cuánto | Precio estimado |
| --- | --- | --- |
| Imanes de neodimio bloque 30 × 10 × 5 mm, N52 (N42 también sirve, da 15 % menos) | 12 (comprá 14 por si se astilla alguno) | $1.000 a $2.000 c/u |
| Chapa de acero de 2 mm cortada en disco de Ø170 con agujero de Ø8,5 (herrería o corte láser) | 1 | $5.000 a $10.000 |
| Alambre de cobre esmaltado 0,5 mm (AWG 24) | rollo de 250 g (se usan unos 185 g) | $10.000 a $18.000 |
| Rulemanes 608-2RS (sellados, los de skate) con sus separadores de 10 mm | 2 (vienen de a 8 con 4 separadores: alcanza) | $2.000 a $4.000 c/u |
| Eje: tornillo M8 × 120 **parcialmente roscado** (vástago liso de Ø8 donde van los rulemanes) o varilla lisa de Ø8 con rosca M8 en las puntas; 3 tuercas, 1 autofrenante, arandela ancha Ø30 ("carrocera"), 2 arandelas M8 chicas | 1 juego | $4.000 a $7.000 |
| Diodos Schottky de 60 V y 5 A (SR560 o similar; **no** 1N5822, que es de 40 V) | 6 | $400 a $800 c/u |
| Capacitor electrolítico 2.200 µF **50 V** | 1 | $1.500 a $3.000 |
| Módulo reductor a 5 V USB (LM2596 o similar, entrada hasta 35 V) | 1 | $3.000 a $5.000 |
| Tornillos M3 × 12 para la brida del cubo | 3 | $500 |
| Tornillos M4 × 20 con tuerca para las orejas | 4 | $1.000 |
| Epoxi de 5 minutos y epoxi lenta (para encapsular las bobinas), fijador de roscas medio | 1 de cada | $8.000 a $12.000 |
| PLA | 250 g | $4.000 a $6.000 |

Total sin multímetro: **$55.000 a $95.000**. El multímetro ($15.000 a $25.000) hace falta sí o sí si no tenés.

## 6. Armado, paso a paso

**Bobinas (lo que más tiempo lleva: una tarde para las nueve)**
1. Armá el bobinador: una mejilla, el núcleo, la otra mejilla, en una varilla M8 con tuercas que los aprieten, con las dos ranuras del mismo lado. La varilla va al mandril de un taladro a velocidad mínima o a una manivela.
2. Pasá 15 cm de alambre por la ranura (ese es el **principio**, marcalo con cinta de un color) y bobiná **110 vueltas siempre en el mismo sentido**, ordenadas, con el alambre tenso. Contá de a diez con marcas en un papel. Las nueve iguales. Si al llegar a 110 el devanado pasa de 7 mm de espesor, parás ahí y anotás el número para las demás.
3. Dejá 15 cm al **final** (cinta de otro color), saliendo también por la ranura, así las dos puntas quedan del mismo lado. Antes de aflojar, dos vueltas de cinta de papel alrededor y una gota de epoxi de 5 minutos.
4. Lijá los últimos 15 mm de las dos puntas hasta ver cobre brillante. Medí la resistencia: tiene que dar alrededor de **1 Ω** por bobina (si marca infinito, el esmalte sigue ahí o hay un corte; si marca mucho menos, se cortocircuitaron vueltas).

**Rotor**
5. Marcá la polaridad: con un imán de referencia en la mano, cada imán que lo repele por la cara de arriba es de un tipo. Con fibra, N en seis y S en los otros seis.
6. Pegá la chapa de acero al disco de PLA con epoxi (centrada por el agujero del eje, con la varilla puesta). Cuando curó, poné los imanes en los bolsillos alternando N-S-N-S con la cara marcada hacia arriba: apoyan directo en la chapa, que los atrae y los sujeta; una gota de epoxi alrededor de cada uno. La muesca del borde marca el imán 1. Guantes: dos imanes de estos pellizcan y se astillan si chocan.

**Estator**
7. Rulemanes a presión en los dos asientos del cubo (si entran muy duros, calentá el PLA con un secador; si quedan flojos, una gota de fijador). Cubo al estator desde atrás: el espigo entra en el agujero central y la brida se atornilla con los tres M3.
8. Colocá cada bobina en su bolsillo con **las dos puntas hacia el centro**, en el canal radial, y pasalas a la cara trasera por donde el canal entra en el bolsillo. Numeralas del 1 al 9 en el orden del plano. Las puntas corren por los canales hasta el anillo.
9. Conexión en tres fases, dentro del anillo: fase **A** = bobinas 1, 4 y 7 en serie (final de la 1 con principio de la 4, final de la 4 con principio de la 7); fase **B** = 2, 5, 8; fase **C** = 3, 6, 9. Los **finales** de las tres fases (el de la 7, la 8 y la 9) se unen en un solo punto: la estrella. Los **principios** de la 1, la 2 y la 3 son los tres cables que salen, por la cara trasera, desde el anillo. Nada pasa a la cara de las bobinas.
10. Probá antes de encapsular: con el rotor montado y girando a mano, cada par de cables de salida tiene que dar una tensión alterna parecida. Si una fase da mucho menos, una de sus bobinas está al revés: dala vuelta.
11. Encapsulá: epoxi lenta sobre las bobinas, los canales y el anillo hasta enrasar. Eso las fija, las protege y las hace impermeables.

**Eje y montaje**
12. Orden en el eje, desde atrás hacia adelante: **tuerca con fijador de roscas → chapa de acero con el rotor → arandela ancha Ø30 → separador de 1,5 mm → rulemán delantero → tubo de 30 mm (tres separadores de skate) → rulemán trasero → arandela M8 chica (Ø12 a 13) → tuerca autofrenante.** La autofrenante se aprieta **solo hasta que no quede juego**: la fuerza pasa por el tubo entre las dos pistas interiores, no por las bolillas ni por el plástico. El rotor tiene que girar libre sin rozar; si roza, separador de 2 mm.
13. Sentido de giro: con rosca derecha, el eje tiene que girar **antihorario mirado desde el lado donde enganchás las palas o la polea**; si tu máquina gira al revés, el fijador de roscas en la tuerca trasera es obligatorio (si no, el frenado del rotor la afloja).
14. El tramo libre de rosca que sobra hacia adelante es donde se enrosca lo que lo mueve (buje de las palas, polea, rodillo).

**Rectificador**
15. Seis diodos en puente trifásico: los tres cables A, B, C entran cada uno a un par de diodos (uno hacia el positivo, uno desde el negativo). Capacitor a la salida respetando la polaridad, y recién después el módulo de 5 V o el regulador de 12 V. Medí la continua a varias velocidades y compará con la tabla: ahí sale el `B_tesla` real de tu generador.

## 7. Para usarlo bajo el agua o a la intemperie

- Las bobinas encapsuladas en epoxi ya son estancas. Los imanes de neodimio se oxidan si se moja el recubrimiento: capa de epoxi sobre los imanes también, enrasada con el disco, y pintura o epoxi sobre la chapa de acero.
- Rulemanes: los 608-2RS aguantan salpicaduras, no inmersión. Para meterlo en el agua, rulemanes de acero inoxidable o cerámicos y, mejor, el generador **afuera del agua y la turbina adentro**, unidos por el eje. Es lo que hacen las turbinas chicas de río.
- Los tres cables salen de la cara trasera: se sellan con la misma epoxi del encapsulado.

## 8. Qué cambiar si querés más

- **Más vueltas con alambre más fino** (0,4 mm, 180 vueltas): 1,5 veces la tensión a las mismas rpm, 2,3 veces la resistencia, la misma potencia máxima. Para molinos lentos que no llegan a 400 rpm.
- **Alambre más grueso con menos vueltas** (0,6 mm, 90 vueltas): la misma potencia máxima (+8 %), 25 % menos de tensión y más corriente admisible. Solo si te sobra tensión (bicicleta rápida) y querés bajar la resistencia.
- **Segundo disco de imanes** del otro lado del estator: el campo medio sube a ~0,3 T (+60 %, no el doble). **No es el mismo archivo**: hace falta otro rotor con agujero de Ø36 para pasar por fuera del cubo, su propia sujeción al eje y mover los canales de cables al borde. Es un rediseño para después, si el de un disco se queda corto.
- Todo lo demás se cambia en el bloque `P` del script y se regeneran piezas, planos y tabla.

## 9. Qué está verificado y qué no

- **Verificado por cálculo y por dos revisores independientes:** frecuencia, agrupamiento de fases y sentido de bobinado, fórmulas de tensión, resistencia y potencia, vueltas que entran, geometría (paredes entre bolsillos medidas de verdad, imán enfrentado a la ventana, rotor y estator entran en la impresora), piezas STL cerradas con sus volúmenes, cadena de apriete del eje.
- **Sin verificar hasta armarlo:** el campo medio en la bobina (0,25 T con la chapa pegada; la tabla se corre ±20 %), el ajuste de impresión de los asientos de rulemán (puede hacer falta ±0,1 mm según la impresora) y los precios.

## 10. Qué cambió de la versión 1 a la 2 (lo que encontraron los revisores)

| Qué estaba mal | Qué se hizo |
| --- | --- |
| El campo de 0,25 T suponía la chapa pegada al imán, pero el bolsillo dejaba 2,7 mm de PLA en el medio (0,21 T) y la chapa era "opcional" (0,16 T sin ella) | Bolsillos pasantes, disco de 5,3 mm, imán apoyado en la chapa; la chapa pasa a ser parte del diseño |
| "Desde 300 rpm carga un celular" usaba la tensión sin carga; con 0,84 A quedan 2 V | Columna "con 0,5 A" en la tabla y umbrales con carga: 2,5 W desde 400 rpm, 5 W desde 500, batería 12 V desde 670 |
| El estator con el cubo pegado no se imprime sin soportes (todo el disco en el aire a 15 mm) | Cubo como pieza aparte con brida y tres tornillos; el disco se imprime plano |
| El apriete del eje pasaba por las bolillas de los rulemanes y por topes de PLA de 1,6 mm: se marcan las pistas y el PLA cede | Tubo de 30 mm entre las pistas interiores (tres separadores de skate) y apretar solo hasta sacar el juego |
| Los canales de cables no llegaban al bolsillo (0,7 mm de pared) ni había por dónde unir las bobinas entre sí | Los canales entran 2 mm en cada bolsillo y hay un anillo en la cara trasera para la estrella y la salida |
| La chapa tapaba el hexágono de la tuerca; la tuerca apretaba sobre 1,3 mm de PLA y sin contratuerca | Sin hexágono: la tuerca aprieta sobre la chapa de acero, con fijador de roscas, y arandela ancha del otro lado |
| Varilla roscada dentro de los rulemanes y 17 mm entre centros: hasta 1,1 mm de bamboleo en el borde | Tornillo con vástago liso de Ø8 y 37 mm entre centros de rulemanes |
| 120 vueltas exigían un 63 % de llenado; una bobina 0,3 mm más gorda no entraba | 110 vueltas con 60 % de llenado, y la instrucción de parar si el devanado pasa de 7 mm |
| El chequeo de choque entre bobinas comparaba en el radio medio; la pared real entre bolsillos es de 3,6 mm | El script mide la distancia real entre bolsillos vecinos |
| Separadores de Ø16 pisaban el sello del rulemán | Separadores y arandelas de Ø12, que apoyan solo en la pista interior |
| El agujero de salida de cables era pasante y los dejaba bajo el rotor | Sin agujero: los cables salen por la cara trasera |
| Capacitor de 35 V y diodos de 40 V al límite a 1.200 rpm sin carga | Capacitor de 50 V, diodos de 60 V y la regla de no pasar de 1.000 rpm sin carga |
| La continua "sin carga" usaba 1,35 (valor medio sin capacitor); con capacitor va al pico | Fórmula con √2 |
| "W máximos" desde 600 rpm exigían más de 5 A/mm² | Columna "W sostenibles" con tope de 0,8 A por fase |
| "Alambre grueso = más potencia" y "segundo rotor con el mismo archivo, campo ×2" no se sostenían | Sección 8 reescrita con los números correctos |
| El README decía 0,3 T con un disco y 0,6 con dos: es el campo pegado al imán, no el promedio en la bobina | README y calculadora corregidos (0,15 a 0,2 T; 0,25 con chapa; 0,3 a 0,5 con dos discos) |
