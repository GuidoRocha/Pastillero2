# Planeador escuela: diseño, materiales y construcción (08/11/2026)

Este documento es la respuesta al pedido del 08/11: la forma y las medidas de un planeador chico, para lanzar a mano o con gomera, con el porqué de cada número, tres formas de construirlo, la lista de compra en Argentina y las instrucciones para armarlo, centrarlo y hacerlo volar. Va junto con `calculo_planeador.py`, que hace las cuentas por vos.

**Cómo leerlo.** Cada dato lleva una marca:
- **CORROBORADO**: lo dice al menos una fuente de las que están al final, o es una fórmula de física básica.
- **SIN VERIFICAR**: es conocimiento usual del aeromodelismo o una estimación mía, y la búsqueda no encontró una fuente que lo confirme. Sirve para arrancar, no para discutir.
- Los **precios** son todos **estimados al 08/11/2026**. Vienen de avisos de Mercado Libre vistos en la búsqueda, sin fecha confiable, o de mi estimación. Ninguno está verificado en la tienda.

---

## 1. Resumen en diez líneas

1. Planeador convencional de vuelo libre: ala arriba, cola normal (estabilizador y deriva), sin radio ni motor.
2. **Envergadura 800 mm, cuerda 100 mm, alargamiento 8, superficie 8 dm².**
3. **Peso objetivo 70 a 90 g**, carga alar de 9 a 11 g/dm².
4. **Perfil:** placa curvada fina, con 4 a 6 % de curvatura. No Clark Y: a esta escala vuela a Reynolds 32.000, donde los perfiles gruesos andan mal.
5. **Diedro:** 8° por semiala, es decir, cada punta sube 56 mm con la otra semiala apoyada en la mesa.
6. **Centro de gravedad:** a 30 mm del borde de ataque (30 % de la cuerda) para el primer vuelo; después se puede llevar hasta 33 o 35 %.
7. **Cola:** estabilizador de 280 × 70 mm (25 % del ala) con el borde de ataque a 287 mm detrás del borde de ataque del ala; deriva de 100 × 68 mm.
8. **Fuselaje:** 460 mm de largo, nariz de 100 mm adelante del ala, con lugar para 15 a 30 g de lastre.
9. **Construcción recomendada para empezar:** foam de 5 mm (Depron o Polyfan) con una varilla de refuerzo y cinta. Es la más barata, la más rápida y la que mejor aguanta los golpes. La versión en balsa vuela mejor y la versión con fuselaje impreso queda para cuando llegue la Bambu Lab A1.
10. **Gasto:** entre $30.000 y $55.000 según la opción, herramientas aparte. Todo estimado.

Hay una **versión gomera** más chica, de 500 mm y 35 g, que entra en la plancha de balsa estándar de 76 mm de ancho. Sale de la misma calculadora (sección 10).

---

## 2. Para qué sirve y cómo encaja con el C3b

El C3b (1,20 m de envergadura, ala delta con cola en V, 1,6 kg, radio y controlador) sigue siendo el objetivo. Nada de lo que está acá cambia sus cifras.

Este planeador va **antes**, como el paso 2 del plan de gasto mínimo del 03/11, y por tres motivos:

- **Aprender a centrar y a trimar un ala fija con las manos**, que es lo que después vas a hacer con el C3b sin poder equivocarte. Un delta con cola en V es difícil de ajustar a ojo; un planeador convencional perdona.
- **Probar materiales y técnicas** que después van al C3b: cortar foam, pegar una varilla, lijar un perfil, imprimir un fuselaje en secciones, meter lastre en la nariz.
- **Gastar poco.** No necesita radio, batería ni electrónica.

La maqueta 1:3 del C3b (50 cm) sigue en el plan. Conviene hacerla después de que este vuele bien, con las mismas técnicas.

---

## 3. La forma recomendada y el porqué de cada número

### 3.1 Envergadura y alargamiento

El **alargamiento** (AR) es envergadura al cuadrado sobre superficie: `AR = b² / S`. Para un ala rectangular es simplemente envergadura sobre cuerda.

La resistencia inducida, la que aparece por generar sustentación, baja cuando sube el alargamiento:

```
CDi = CL² / (π · e · AR)        e ≈ 0,85 para un ala rectangular con puntas redondeadas
```

Con CL = 0,7: AR 5 da CDi = 0,037; AR 8 da 0,023; AR 12 da 0,015. Pasar de 5 a 8 ahorra mucho; pasar de 8 a 12 ahorra menos y el ala queda larga, finita y frágil, y además la cuerda se achica y baja el número de Reynolds (sección 3.3). Para un planeador chico de vuelo libre la zona razonable es **AR entre 6 y 9**. Elegí **8**. (Rango de 4 a 8 para modelos simples y advertencia de fragilidad: CORROBORADO, fuente 1. La elección de 8 es mía.)

La **envergadura** de 800 mm sale de tres cosas: es grande para verlo bien y para que vuele lento, es chico para llevarlo y lanzarlo sin esfuerzo, y la cuerda de 100 mm entra justo en la plancha de balsa de 100 × 1000 mm (dos semialas de 400 mm de una sola plancha) y de sobra en una placa de foam de 70 × 100 cm.

```
c = b / AR = 800 / 8 = 100 mm
S = b · c = 800 · 100 = 80.000 mm² = 8,0 dm²
```

### 3.2 Planta del ala

Rectangular, con las esquinas de las puntas redondeadas (radio de 20 a 30 mm). Es la más fácil de cortar y la que mejor aprovecha la plancha. Un ala trapezoidal rinde un poco más, pero el cálculo de la cuerda media y del CG se complica para el primer avión. Si más adelante querés afinarla: puntas con cuerda del 70 % de la raíz, y en la calculadora seguís usando la cuerda media.

### 3.3 Perfil: por qué placa curvada y no Clark Y

El **número de Reynolds** dice qué tan "viscoso" ve el aire el ala:

```
Re = V · c / ν        ν = 1,5 · 10⁻⁵ m²/s para el aire
```

Con V = 4,8 m/s (velocidad de planeo, sección 3.7) y c = 0,1 m: **Re ≈ 32.000**. Es muy bajo. Un avión de verdad vuela a millones; un planeador RC de 2 m, a 100.000 o 200.000.

A Reynolds tan bajo, la capa de aire pegada al ala se despega fácil sobre los perfiles gruesos y el ala pierde sustentación y gana resistencia. Lo que mejor anda es una **placa fina y curvada**: espesor menor al 5 % de la cuerda y curvatura (la "panza" de la línea media) de 4 a 6 %. Para 100 mm de cuerda: 4 a 5 mm de espesor como mucho, y 4 a 6 mm de flecha en la línea media.

- Que los perfiles de planeador modernos están diseñados para Re de 100.000 a 200.000, por encima de lo nuestro: CORROBORADO, fuente 8.
- Que a Re muy bajo una placa fina rinde más que un Clark Y: lo dice un foro (fuente 5) y es el resultado clásico de los ensayos de Schmitz de 1942 que cita todo el aeromodelismo. La búsqueda no abrió una fuente primaria: **SIN VERIFICAR**. Los datos medidos más cercanos son los de Selig (fuente 6) desde Re 60.000.
- El **Clark Y** (11,7 % de espesor) queda para alas con cuerda de 150 mm o más y Re arriba de 100.000, por ejemplo si algún día hacés una versión de 1,5 m. La calculadora te avisa en qué zona estás.

Cómo se hace la placa curvada en cada material está en la sección 7.

### 3.4 Diedro

El diedro es el ángulo en V de las alas vistas de frente. Cuando el avión se inclina y resbala hacia un lado, el ala que baja recibe el aire más de frente, genera más sustentación y lo endereza. Sin radio, es lo único que mantiene las alas horizontales.

```
elevación de la punta = (b / 2) · sen(θ)        θ = ángulo de cada semiala
```

Con θ = 8° y b/2 = 400 mm: **56 mm**. Apoyás una semiala plana en la mesa y la otra punta tiene que quedar a 56 mm.

Por qué 8°: para planeadores de mano, los planos clásicos usan entre 6 y 10° por semiala. Los de lanzamiento violento (gomera fuerte o cohete) usan 12 a 15°, porque en la subida a alta velocidad necesitan más estabilidad; a cambio pierden algo de planeo. Un estudio escolar en balsa dio 10 a 15° como óptimo y peor rendimiento arriba de 15° (CORROBORADO como fuente, pero es un trabajo de estudiante, fuentes 2 y 3). Mi recomendación: **8° para lanzar a mano; si lo usás mucho con gomera y se tumba en la subida, subí a 10 o 12°.**

### 3.5 Centro de gravedad y margen estático

El **CG** es el punto donde el avión queda en equilibrio si lo apoyás sobre dos dedos. El **punto neutro** (PN) es el lugar del ala donde el CG haría al avión indiferente: más atrás del PN, inestable. La distancia entre ambos, en % de la cuerda, es el **margen estático**.

Para el ala sola, la sustentación actúa al 25 % de la cuerda. La cola empuja el punto neutro hacia atrás:

```
PN ≈ 0,25 + Vh · (a_cola / a_ala) · (1 − dε/dα) · η
a_ala  = 2π · AR / (AR + 2)             pendiente de sustentación del ala
a_cola = 2π · AR_cola / (AR_cola + 2)
dε/dα  = 2 · a_ala / (π · AR)           el ala desvía el aire que llega a la cola
η ≈ 0,9                                 la cola trabaja en aire un poco frenado
```

Con los números de este diseño: PN ≈ 56 % de la cuerda. Con el CG al 30 %, el margen estático es 26 %. Es mucho para un avión con piloto, pero para vuelo libre, donde nadie corrige, un margen de 15 a 30 % es lo normal: el avión se acomoda solo. (La fórmula es teoría lineal estándar, sin el efecto del fuselaje: CORROBORADO como fórmula, pero el resultado es una estimación.)

Por qué **30 %** para arrancar: es el centro del rango que pide el proyecto (25 a 33 %) y el valor típico que usan las guías de diseño (CORROBORADO, fuentes 1 y 4). Un avión con el CG adelantado vuela un poco rápido y se corrige fácil con la cola; uno con el CG atrasado cabecea y se puede clavar. Como dicen los viejos: "pesado de nariz vuela mal; pesado de cola vuela una vez".

Después del primer vuelo lo podés llevar de a 2 mm hacia atrás, hasta 33 o 35 %, y vas a notar que planea más chato. Los planeadores de gomera de competencia llegan al 50 o 55 % de la cuerda (CORROBORADO para un diseño publicado, fuente 12), pero lo hacen con estabilizadores enormes y mucha práctica. No es para el primero.

### 3.6 Cola: volúmenes de cola

El tamaño de la cola se mide con dos números adimensionales que combinan superficie y distancia al ala:

```
Vh = (Sh · lh) / (S · c)        cola horizontal; lh = distancia entre el 25 % del ala y el 25 % del estabilizador
Vv = (Sv · lv) / (S · b)        cola vertical;   lv = ídem para la deriva
```

Valores de referencia:
- Aviones en general: Vh de 0,5 a 1,0 y Vv de 0,03 a 0,08 (CORROBORADO, fuente 9).
- Modelos de vuelo libre de duración: una fuente da 1,0 a 1,8 con una fórmula que no pude confirmar que sea la misma (fuente 10). Más cola, más estabilidad en cabeceo. **SIN VERIFICAR** la equivalencia de definiciones.
- Para planeadores de mano, una fuente lista 0,015 como coeficiente vertical, sin que la búsqueda mostrara la definición (fuente 17). **SIN VERIFICAR.**

Elegí **Vh = 0,7**, entre lo que usa un planeador RC (0,5) y lo que usa el vuelo libre de competencia (1,0 o más), y **Vv = 0,03**, el piso de la tabla general, porque el diedro de 8° ya aporta mucha estabilidad lateral y con una deriva grande el avión tiende a entrar en espiral (la deriva y el diedro se balancean entre sí: CORROBORADO, fuente 10).

Cuentas con estabilizador del 25 % del ala (dentro del 15 a 30 % usual: CORROBORADO, fuente 1):

```
Sh = 0,25 · 80.000 = 20.000 mm² = 2,0 dm²
lh = Vh · S · c / Sh = 0,7 · 80.000 · 100 / 20.000 = 280 mm
estabilizador con AR 4:  envergadura = √(4 · 20.000) = 283 mm,  cuerda = 71 mm   →  redondeado 280 × 70 mm
borde de ataque del estabilizador = 0,25·c + lh − 0,25·c_h = 25 + 280 − 18 = 287 mm detrás del borde de ataque del ala

Sv = Vv · S · b / lv = 0,03 · 80.000 · 800 / 280 = 6.857 mm² = 0,69 dm²   (34 % del estabilizador; lo usual es 1/3 a 1/2: CORROBORADO, fuente 16)
deriva con AR 1,5:  altura = √(1,5 · 6.857) = 101 mm,  cuerda media = 68 mm
```

### 3.7 Carga alar, peso y velocidad

La **carga alar** es peso sobre superficie, en g/dm². Define la velocidad de planeo:

```
V = √( 2 · W / (ρ · S · CL) )        W en newton, ρ = 1,225 kg/m³, CL ≈ 0,7 en planeo
```

Con 80 g y 8 dm² (10 g/dm²): V ≈ 4,8 m/s, 17 km/h, una trotada. A esa velocidad lo lanzás con la mano sin esfuerzo y si choca no se rompe.

Referencia: un planeador de gomera publicado, de 46 cm y 20 a 25 g, tiene 2,3 oz/ft², que son **7 g/dm²** (CORROBORADO, fuente 12). Con más peso el avión sube más alto en el lanzamiento con gomera pero baja más rápido en el planeo (CORROBORADO, fuente 14). Para el nuestro, **8 a 14 g/dm²**: más liviano es frágil y lo mueve cualquier brisa; más pesado pega fuerte. El límite de 6 y 18 que usa la calculadora para avisar es mío: **SIN VERIFICAR**.

**Presupuesto de peso para 80 g** (estimado, se pesa al construir):

| Pieza | Balsa | Foam 5 mm |
| --- | --- | --- |
| Ala | 30 a 36 g (plancha de 4 a 5 mm lijada) | 16 a 20 g, más 5 g de varilla y cinta |
| Estabilizador y deriva | 6 a 8 g (plancha de 2 mm) | 6 a 8 g |
| Fuselaje | 8 a 12 g (listón 10 × 10) | 12 a 18 g (dos capas de foam y varilla) |
| Pegamento, cinta, gomitas | 3 a 5 g | 4 a 6 g |
| Lastre de nariz | 15 a 30 g | 20 a 35 g |
| **Total** | **65 a 90 g** | **65 a 90 g** |

### 3.8 Calaje del ala respecto del estabilizador

El ala va con **+2 a +3° de incidencia** respecto del fuselaje y el estabilizador a 0°. Esa diferencia ("decalage") hace que el avión busque solo su velocidad de planeo. Con una cuerda de 100 mm, una cuña de 4 mm bajo el borde de ataque del ala da 2,3°. Es práctica usual del vuelo libre: **SIN VERIFICAR** con fuente.

### 3.9 Qué esperar en el aire (estimación)

Con CD total de unos 0,05 a estos Reynolds, la relación de planeo teórica es CL/CD ≈ 0,7/0,05 ≈ 14, pero un modelo chico real anda entre 6 y 8 a 1. Con 7 a 1 y 4,8 m/s, baja a 0,7 m/s: desde un lanzamiento a mano a 3 m de altura planea unos 4 segundos y 20 metros; desde 25 m con gomera, unos 30 segundos. Si en calma sacás 15 a 20 m de planeo desde la mano, está bien centrado. **SIN VERIFICAR**: estimación mía.

### 3.10 Ficha de medidas

| Medida | Recomendado (mano) | Versión gomera |
| --- | --- | --- |
| Envergadura | 800 mm | 500 mm |
| Cuerda | 100 mm | 71 mm |
| Alargamiento | 8 | 7 |
| Superficie alar | 8,0 dm² | 3,57 dm² |
| Peso objetivo | 70 a 90 g | 30 a 40 g |
| Carga alar (al peso objetivo medio) | 10 g/dm² | 9,8 g/dm² |
| Velocidad de planeo | 4,8 m/s | 4,7 m/s |
| Reynolds | 32.000 | 22.500 |
| Perfil | placa curvada 4 a 6 %, espesor ≤ 5 mm | placa curvada, espesor 3 mm |
| Diedro | 8° por semiala: punta a 56 mm | 8°: punta a 35 mm |
| CG desde el borde de ataque | 30 mm (30 %) | 21 mm (30 %) |
| Estabilizador | 280 × 70 mm, borde de ataque a 287 mm del del ala | 189 × 47 mm, a 206 mm |
| Deriva | 100 alto × 68 mm | 63 × 42 mm |
| Nariz adelante del ala | 100 mm | 71 mm |
| Largo total | 460 mm | 325 mm |
| Lastre de nariz estimado | 15 a 30 g | 8 a 15 g |

La versión gomera entra en una plancha de balsa de 76 × 915 mm (cuerda 71 mm) y en una impresión de la A1 en dos tramos. Todos los números salen de `python3 calculo_planeador.py` y `python3 calculo_planeador.py -b 500 -a 7 -p 35`.

---

## 4. Tres opciones de construcción comparadas

| | **A. Balsa clásica** | **B. Foam cortado (Depron/Polyfan 5 mm)** | **C. Fuselaje impreso en la A1 + alas de foam o balsa** |
| --- | --- | --- | --- |
| Costo de materiales (estimado) | $30.000 a $40.000 | $25.000 a $45.000 (la varilla de carbono es lo caro; con varilla de vidrio baja) | $5.000 a $10.000 de filamento, más las alas; necesita la impresora ($920.000 a $969.000, ya en el plan) |
| Dificultad | Media: hay que lijar el perfil parejo y pegar el diedro sin torcer | Baja: cortar con cutter, curvar, pegar y encintar | Media-alta: dibujar en CAD, ajustar la impresión del LW-PLA, pegar los tramos |
| Tiempo | 2 tardes | 1 tarde | 1 tarde de CAD, 3 a 5 h de impresión, 1 tarde de armado |
| Durabilidad | Baja-media: se parte en golpes fuertes, se repara con cianoacrilato en minutos | Alta: se abolla y rebota; se arregla con cinta | Alta en el fuselaje; las alas según el material |
| Rendimiento | El mejor: liviano y permite un perfil bien lijado | Bueno: un poco más pesado y el perfil es una placa curvada simple | Igual al de las alas elegidas; el fuselaje queda derecho y repetible |
| Qué enseña | Lijar, pegar madera, construir liviano | Cortar foam y reforzar con varilla, que es lo que va a usar el C3b | CAD, impresión en secciones, encastres con ángulos exactos, cajón de lastre: todo lo que va a necesitar el fuselaje del C3b |
| Cuándo | Si querés el que mejor vuela | **Para el primero** | Cuando llegue la impresora |

**Recomendación:** arrancá con **B** por barato, rápido y resistente a los golpes del aprendizaje. Después hacé **A** si querés planeo, y **C** cuando tengas la A1, reusando las alas de B o A.

---

## 5. Materiales que se consiguen en Argentina

Lo que encontré y lo que no. Precios estimados al 08/11/2026, sin verificar en la tienda.

| Material | Para qué | Dónde | Precio estimado | Estado |
| --- | --- | --- | --- | --- |
| Balsa en plancha, 3 mm, 100 × 1000 mm | Ala (dos semialas de 400) | Mercado Libre, casas de aeromodelismo | ~$17.000 | Un aviso de ML, sin fecha (fuente 20) |
| Balsa en plancha, 3 mm, 76 × 915 mm (la medida estándar) | Estabilizador, deriva; ala de la versión gomera | Ídem | $5.900 a $7.000 | Avisos de ML (fuente 20) |
| Balsa en plancha, 2 mm y 5 mm | Cola más liviana (2) y ala con perfil lijado (5) | Ídem | $5.000 a $12.000 según espesor | Estimado |
| Listón de balsa 10 × 10 × 1000 mm | Fuselaje | Ídem | $4.000 a $6.000 | Estimado |
| Depron, Polyfan o "foam" de 5 mm, 70 × 100 cm | Ala, cola y fuselaje de la opción B | Mercado Libre, se vende como Depron, Polyfan, Polifan o foamboard | ~$10.400 la placa | Aviso de ML (fuente 22) |
| Depron o foam de 3 mm | Cola de la opción B | Ídem; también en packs A3 | Pack de 5 A3 ~$8.500 | Aviso de ML (fuente 22) |
| Cartón pluma (foamboard con papel) | Alternativa si no hay Depron | Librerías | $4.000 a $8.000 la placa | Estimado; pesa el doble que el Depron |
| Telgopor de alta densidad / XPS (Isolant y similares) | Núcleos gruesos, no para esta ala fina | Corralones | $7.000 a $20.000 | Avisos de ML (fuente 22); ojo, mucho de lo que dice "alta densidad" es telgopor de obra |
| EPP en placa | Avión muy resistente | **No lo encontré en venta en Argentina** | — | SIN VERIFICAR; dejalo |
| Tubo de carbono 3 × 2 × 1000 mm | Larguero del ala y refuerzo del fuselaje (opción B) | Mercado Libre, "varillas de fibra de carbono aeromodelos" | ~$19.000 | Un aviso de ML (fuente 21) |
| Varilla de carbono maciza 2 mm × 1000 | Ídem, más fina | Ídem | $8.000 a $20.000 | Estimado; los avisos no aclaran el diámetro |
| Varilla de fibra de vidrio 2 mm (de barrilete) | Reemplazo barato del carbono | Mercado Libre, casas de barriletes | $3.000 a $6.000 | Estimado |
| Palillos de brochette de bambú | Pasadores del ala, refuerzos cortos | Supermercado | ~$1.500 | Estimado |
| Cola vinílica 250 g | Balsa; lenta y liviana | Librería, ferretería | $3.000 a $5.000 | Estimado |
| Cianoacrilato (La Gotita) 20 g | Balsa; rápido; reparaciones en el campo | Ídem | $3.000 a $4.500 | Estimado. **No sirve para foam: lo derrite** |
| UHU Por (pegamento para foam) o pistola de silicona a baja temperatura | Foam | Librería, ferretería | UHU Por $8.000 a $12.000; pistola $10.000 a $15.000 | Estimado |
| Cinta de embalar transparente, 48 mm | Borde de ataque y refuerzo del foam, reparaciones | Librería | $2.500 a $4.000 | Estimado |
| Cinta de papel | Marcar y sostener mientras seca | Ídem | ~$2.000 | Estimado |
| Lijas al agua, grano 150 y 320, con un taco de madera | Perfil de la balsa | Ferretería | ~$1.500 cada una | Estimado |
| Plastilina, masilla epoxi o arandelas | Lastre de nariz | Librería, ferretería | $2.000 a $3.000 | Estimado. Nada de plomo |
| Gomitas elásticas | Sujetar el ala | Librería | ~$1.500 | Estimado |
| Goma para la gomera: banda elástica plana de 6 mm o tubo de látex, 50 cm; palo de 1 m | Lanzador | Casas de pesca o de gomeras, ferretería | $3.000 a $8.000 | Estimado |
| Balanza de cocina que mida gramos | Pesar y centrar | Si hay una en casa, listo | $12.000 a $20.000 | Estimado |
| Cutter con hojas de repuesto y regla metálica de 50 cm | Cortar | Ferretería | $5.000 a $10.000 | Estimado; capaz ya lo tenés |
| PLA Aero (LW-PLA de Bambu), 1 kg | Fuselaje de la opción C: usa 30 a 40 g | Distribuidores Bambu | ~$80.000 el kilo | Del informe de impresoras del 03/11, sin verificar |

### 5.1 Lista de compra, opción B (foam), la recomendada para el primero

| Cantidad | Ítem | Estimado |
| --- | --- | --- |
| 1 | Placa de Depron/Polyfan 5 mm, 70 × 100 cm (alcanza para ala, cola, fuselaje y repuestos) | $10.400 |
| 1 | Tubo de carbono 3 × 2 × 1000 mm (o varilla de vidrio de 2 mm, $3.000 a $6.000) | $19.000 |
| 1 | UHU Por, o pistola de silicona de baja temperatura con barras | $8.000 a $15.000 |
| 1 | Cinta de embalar transparente | $3.000 |
| 1 | Plastilina para el lastre | $2.000 |
| 1 | Bolsita de gomitas y 2 palillos de brochette | $2.000 |
| 1 | Goma y palo para la gomera (opcional al principio) | $3.000 a $8.000 |
| | **Total estimado** | **$47.000 a $59.000**, o **$31.000 a $46.000** con varilla de vidrio |

### 5.2 Lista de compra, opción A (balsa)

| Cantidad | Ítem | Estimado |
| --- | --- | --- |
| 1 | Plancha de balsa 5 mm, 100 × 1000 mm (ala), o dos de 4 mm | $12.000 a $20.000 |
| 1 | Plancha de balsa 2 mm, 76 × 915 mm (estabilizador y deriva) | $5.000 a $7.000 |
| 1 | Listón de balsa 10 × 10 × 1000 mm (fuselaje) | $4.000 a $6.000 |
| 1 | Cola vinílica y 1 cianoacrilato | $6.000 a $9.500 |
| 2 | Lijas 150 y 320 | $3.000 |
| 1 | Plastilina, gomitas, palillos | $4.000 |
| | **Total estimado** | **$34.000 a $50.000** |

### 5.3 Opción C (impreso)

Filamento: 30 a 40 g de PLA Aero (unos $3.000 al precio del kilo) o 50 a 60 g de PLA común (unos $1.300). Más las alas de A o B. No comprés PLA Aero hasta tener la impresora andando y probada con PLA común.

---

## 6. Antes de construir: el plano 1:1 y las herramientas

### 6.1 Dibujar el plano a escala real

No hace falta CAD. En hojas A4:

1. **Ala:** un rectángulo de 400 × 100 mm por semiala (dos hojas A4 pegadas por el lado largo dan 420 mm). Redondeá las esquinas exteriores con un vaso. Marcá la línea del CG a 30 mm del borde de ataque y la línea del larguero a 30 mm también (el larguero va justo en el CG, donde el ala es más gruesa).
2. **Estabilizador:** rectángulo de 280 × 70 mm con las puntas redondeadas. Deriva: 100 mm de alto por 80 mm abajo y 55 mm arriba (promedio 68).
3. **Fuselaje, vista lateral:** una línea de 460 mm. Marcá desde la punta de la nariz: 100 mm (borde de ataque del ala), 200 mm (borde de fuga), 387 mm (borde de ataque del estabilizador), 458 mm (borde de fuga). El CG queda a 130 mm de la nariz.

Guardá el plano: es lo que vas a pasar a CAD cuando llegue la impresora.

### 6.2 Herramientas

Cutter con hoja nueva, regla metálica, lápiz, escuadra, cinta de papel, una superficie de corte (cartón grueso), lija con taco, alfileres, una mesa bien plana para armar, balanza de gramos.

### 6.3 Seguridad

- El cutter corta siempre alejándose del cuerpo, con la regla metálica de guía.
- El cianoacrilato pega la piel: tené acetona o quitaesmalte a mano, y ventilá.
- La pistola de silicona quema; el UHU Por se usa con ventana abierta.
- La nariz del avión tiene que ser roma: sin metal ni puntas adelante. El lastre va adentro, tapado.
- Nunca lanzar hacia personas ni hacia la calle. Con gomera: anteojos de seguridad y nadie adelante.

---

## 7. Construcción paso a paso

### 7.1 Opción B: foam de 5 mm (la recomendada)

**Ala**

1. Cortá un rectángulo de 800 × 100 mm de la placa de 5 mm. Si la placa viene de 70 × 100 cm, cortalo a lo largo del metro. Redondeá las puntas.
2. **Curvatura (el perfil):** apoyá el ala sobre el borde de la mesa y pasala despacio, varias veces, presionando con la palma, como si curvaras una hoja de papel contra una regla. Buscá que quede una curva suave con la panza hacia abajo, con 4 a 6 mm de flecha en el medio de la cuerda. Medila: ala apoyada con el borde de ataque y el de fuga sobre la mesa, la mitad tiene que separarse 4 a 6 mm. Si sobra, se aplana sola; si falta, otra pasada. El Depron se curva en frío; si es muy rígido, calentalo apenas con un secador de pelo a 20 cm, nunca con calor directo.
3. **Larguero:** cortá primero el ala por la mitad (dos semialas de 400 mm). Cortá el tubo de carbono en dos tramos de 390 mm con una sierrita o un disco de corte, con barbijo y mojando el corte: el carbono no se corta con cutter y el polvo no se respira. Hacé un surco con el filo del cutter a lo largo de la línea de 30 mm (desde el borde de ataque), en la cara de abajo de cada semiala, y pegá adentro el tramo de tubo con UHU Por o silicona, dejándolo 10 mm antes del centro. Tapá con cinta de embalar. Esto evita que el ala se doble en el lanzamiento.
4. **Diedro:** lijá o cortá en bisel la cara del corte de cada semiala, unos 8° (para 5 mm de espesor es menos de 1 mm de diferencia, casi nada; lo que manda es cómo lo pegás). Apoyá una semiala en la mesa, levantá la otra punta con un libro de 56 mm, pegá la unión con silicona o UHU Por y reforzá por arriba y por abajo con cinta de embalar de 48 mm, 100 mm a cada lado del centro. Antes de la cinta, pegá un palillo de brochette de 100 mm a caballo de la unión, en el surco, uniendo los dos tramos de tubo.
5. **Borde de ataque:** una tira de cinta de embalar doblada sobre el borde de ataque, de punta a punta, lo endurece y lo redondea.

**Cola**

6. Cortá el estabilizador (280 × 70) y la deriva (100 de alto, 80 abajo, 55 arriba) de foam de 5 mm (o de 3 mm si tenés). Van **planos, sin curvar**. Lijá apenas los bordes.

**Fuselaje**

7. Cortá dos tiras de foam de 460 × 25 mm y pegalas una sobre otra con una varilla (el resto del tubo de carbono, o un palillo largo) entre medio a lo largo: queda un listón de 460 × 25 × 10 mm, rígido. Alternativa más simple: una sola tira de 460 × 25 con el tubo pegado en un surco por abajo y cinta.
8. **Nariz:** pegá dos o tres recortes de foam de 60 × 25 a los costados de los primeros 60 mm hasta que la nariz tenga unos 25 mm de ancho. Dejá un hueco de 20 × 20 × 30 mm para la plastilina, que se tapa con cinta.
9. **Asiento del ala:** a 100 mm de la nariz pegá una cuña de foam de 4 mm de alto bajo lo que va a ser el borde de ataque del ala (eso da los +2,3° de incidencia). Clavá dos palillos de brochette que atraviesen el fuselaje, uno 15 mm adelante del borde de ataque y otro 15 mm detrás del de fuga, y dejalos sobresalir 20 mm por lado: ahí van las gomitas que sujetan el ala. Con gomitas, el ala se zafa en un choque en vez de romperse, y podés moverla 5 mm adelante o atrás para ajustar el CG.
10. **Cola:** pegá el estabilizador arriba del fuselaje con el borde de ataque a 387 mm de la nariz, a 0° (paralelo a la línea del fuselaje) y bien a escuadra visto desde arriba y desde atrás. Pegá la deriva encima del estabilizador, al centro, vertical. Revisá con la escuadra antes de que seque.

**Terminación**

11. Pesalo todo armado sin lastre: tendría que dar 45 a 60 g. Anotá el peso.

### 7.2 Opción A: balsa clásica

**Ala**

1. De la plancha de 5 mm (o 4 mm) de 100 × 1000 cortá dos semialas de 400 × 100.
2. **Perfil lijado:** marcá con lápiz, en la cara de arriba, una línea a 30 mm del borde de ataque (ahí queda el espesor máximo). Con el taco de lija 150 bajá el espesor hacia el borde de fuga hasta que quede a 1 mm, en una curva suave; hacia el borde de ataque, bajá a unos 2 mm y redondeá. La cara de abajo queda plana ("perfil plano-convexo"). Con 5 mm de plancha te queda un perfil de 5 % de espesor y unos 3 % de curvatura; para subir la curvatura al 4 o 5 %, lijá también un poco la cara de abajo cerca del borde de fuga. Terminá con la 320. Controlá con una plantilla de cartón que las dos semialas queden iguales.
3. **Diedro:** apoyá una semiala en la mesa con la raíz hacia afuera del borde, lijá la cara de la raíz con el taco inclinado 8°, lo mismo con la otra. Pegá con cola vinílica, con una punta apoyada y la otra sobre un libro de 56 mm, y dejá secar una noche con alfileres o cinta. Reforzá la unión por abajo con una tira de cinta de embalar de 100 mm a cada lado, o mejor con un trozo de tela de algodón fina pegado con cola vinílica diluida.
4. Si lo vas a lanzar con gomera fuerte: pegá un palillo de brochette o una varilla de carbono de 2 mm en un surco por abajo a lo largo de la línea de 30 mm, de punta a punta, antes de pegar el diedro.

**Cola**

5. Estabilizador y deriva de plancha de 2 mm, planos, bordes redondeados con la lija. Las fibras de la madera van a lo largo de la envergadura del estabilizador y a lo alto de la deriva.

**Fuselaje**

6. Listón de 10 × 10 × 460 mm. Pegá en la nariz un taco de 25 × 25 × 60 mm hecho de recortes de plancha apilados, con un hueco para la plastilina. Lijalo redondeado.
7. Asiento del ala a 100 mm de la nariz con una cuña de 4 mm bajo el borde de ataque; dos palillos de brochette atravesados para las gomitas, igual que en la opción B. Si preferís el ala pegada, pegala con cola vinílica después del primer centrado, nunca antes.
8. Estabilizador pegado arriba del listón con el borde de ataque a 387 mm de la nariz, a 0°; la deriva encima, al centro. Escuadra y una noche de secado.

**Terminación**

9. Opcional: una mano de cola vinílica diluida al 50 % con agua endurece la balsa y protege de la humedad. Suma 2 o 3 g.
10. Pesá: 45 a 60 g sin lastre.

### 7.3 Opción C: fuselaje impreso en la Bambu Lab A1

La A1 imprime hasta 256 mm de alto, así que el fuselaje de 460 mm va en **dos tramos de 230 mm** con un encastre de 30 mm. La versión gomera (325 mm) va en dos de 165, o en uno solo acostado en diagonal.

1. **CAD:** en cualquier programa (Tinkercad alcanza para esto; FreeCAD u Onshape si querés aprender algo serio), dibujá un fuselaje de sección rectangular redondeada de 20 × 25 mm, con pared de 0,8 mm (dos perímetros con boquilla de 0,4) y sin relleno. Incluí:
   - **Asiento del ala** con los +2,3° de incidencia ya en el modelo, y dos postes para las gomitas.
   - **Cajón de lastre** en la nariz, de 20 × 20 × 30 mm, con tapa a presión, para plastilina o balines de acero. La nariz termina roma, con un tapón de foam o de goma.
   - **Ranura del estabilizador** con el borde de ataque a 387 mm de la nariz, a 0°, y una ranura vertical para la deriva. Si querés poder ajustar la incidencia del estabilizador, hacé la ranura 1 mm más alta que el espesor y usás cuñas de papel.
   - **Encastre** macho-hembra de 30 mm entre los dos tramos, con 0,2 mm de juego, pegado con cianoacrilato (el PLA sí lo aguanta).
2. **Impresión:** primero en **PLA común**, de pie, sin soportes, 2 perímetros, 0 % de relleno, 3 capas arriba y abajo. Pesá: debería dar 35 a 50 g. Después, si querés bajar a 20 a 30 g, pasá a **PLA Aero** con los ajustes del informe de impresoras: 210 a 260 °C, flujo 0,5 a 0,8, cama 35 a 45 °C con pegamento, menos de 180 mm/s. Hacé primero una torre de temperatura de 5 cm para encontrar el flujo. Un usuario del foro de Bambu reporta que el LW-PLA "preespumado" se imprime con los ajustes de PLA común y que el muy espumado queda muy liviano pero delicado (CORROBORADO como testimonio de foro, fuente 18).
3. **Alas y cola:** de foam o balsa, como en A o B. También hay planeadores enteros para imprimir en MakerWorld pensados para la A1 (fuente 19); sirven para comparar, pero el nuestro usa el fuselaje impreso con alas de foam porque un ala impresa de 800 mm pesa y se parte en el primer golpe.
4. **Por qué vale la pena:** es el ensayo general del fuselaje del C3b en LW-PLA, que es uno de los pendientes del proyecto. Todo lo que aprendas acá (pared, flujo, encastres, cajón de lastre) se traslada directo.

---

## 8. Centrado: cómo ponerle el CG donde va

1. Armá el avión completo, con el ala puesta con sus gomitas y la cola pegada. Sin lastre.
2. Marcá con lápiz en las dos caras inferiores del ala la línea del CG: **30 mm detrás del borde de ataque** (21 mm en la versión gomera).
3. Apoyá el avión boca arriba sobre las puntas de los dedos índice, uno bajo cada semiala, justo en la marca, a unos 100 mm del centro.
4. Va a caer de cola. Agregá plastilina en el hueco de la nariz de a 5 g hasta que quede horizontal o apenas caído de nariz. Lo normal es que necesite entre 15 y 30 g.
5. Pesá el avión completo y anotá: peso total, lastre, posición del CG. Debería estar entre 70 y 90 g. Si pasa de 100 g, algo quedó pesado: revisá la cola (lo que pesa atrás se paga triple adelante).
6. **Control de torceduras:** mirá el ala desde atrás con un ojo, a la altura del borde de fuga: los dos bordes de fuga tienen que estar igual de altos respecto del de ataque. Si una semiala está retorcida, en foam se corrige con calor suave del secador y torciéndola al revés; en balsa, humedeciendo la cara que querés estirar y sosteniéndola torcida al revés mientras seca.
7. Mirá el avión desde adelante: alas con el mismo diedro, deriva vertical, estabilizador horizontal. Y desde arriba: ala y estabilizador perpendiculares al fuselaje.

Con el CG en el lugar y todo derecho, el avión ya vuela. Lo que sigue es afinar.

---

## 9. Primeras pruebas de vuelo y cómo corregir

### 9.1 Dónde y cuándo

Pasto alto o un campo blando, temprano a la mañana o al atardecer, cuando no hay viento. Nada de asfalto ni de árboles cerca. Siempre lanzando **contra el viento**, aunque sea poco.

### 9.2 El lanzamiento de prueba

1. Agarrá el fuselaje por debajo del ala, cerca del CG, entre el pulgar y el índice.
2. Nariz apuntando al horizonte o **apenas** hacia abajo, alas horizontales.
3. Empujalo hacia adelante con un movimiento suave, a la velocidad de una trotada (unos 5 m/s), como si lo pusieras sobre un riel invisible. **No lo tires hacia arriba ni con fuerza.** Soltalo sin girar la muñeca.
4. Mirá los primeros 10 metros: eso te dice todo.
5. Tres lanzamientos iguales antes de tocar nada. Cambiá **una sola cosa por vez**, de a poco, y anotá.

### 9.3 Qué hace y qué le pasa

| Lo que ves | Qué le pasa | Qué hacer |
| --- | --- | --- |
| Planea derecho, baja suave, aterriza a 15 o 20 m | Está bien | Nada. Disfrutalo y después probá el CG 2 mm más atrás |
| **Cabecea**: levanta la nariz, se frena, cae la nariz, vuelve a subir, como una montaña rusa | Entra en pérdida: está pesado de cola o con la cola muy levantada | Primero, confirmá el CG con los dedos. Si está atrás de los 30 mm, agregá 1 o 2 g de plastilina en la nariz. Si el CG está bien, bajá el borde de fuga del estabilizador: una cuña de papel de 0,5 mm bajo el **borde de ataque** del estabilizador, o doblalo 1 mm hacia abajo si es foam |
| **Se zambulle**: baja de nariz en línea recta y pega contra el piso | Pesado de nariz o cola muy baja | Si el CG está adelante de los 28 mm, sacá 1 o 2 g de plastilina. Si está bien, levantá el borde de fuga del estabilizador: cuña de papel de 0,5 mm bajo el **borde de fuga**, o doblalo 1 mm hacia arriba |
| Vuela rápido y chato, llega lejos pero sin "flotar", y si le ponés más cola arriba cabecea | CG un poco adelantado | Sacá 1 g de plastilina por vez, hasta 33 o 35 % de la cuerda. Volvé a trimar el estabilizador |
| Gira cada vez más cerrado hacia un lado y cae de un ala | Un ala torcida, la deriva desviada o el diedro desigual | Revisá torceduras (sección 8.6). Si está derecho, doblá apenas el borde de fuga de la deriva hacia el lado contrario del giro, o pegale una lengüeta de papel |
| Hace un giro amplio y constante | Normal, y hasta deseable en vuelo libre: lo mantiene cerca | Dejalo. Si querés, que gire para el lado contrario a la mano con que lanzás |
| Se va de costado o se tumba apenas lo soltás | Lo soltaste con las alas inclinadas, o la deriva está torcida | Revisá el lanzamiento. Después la deriva |
| Sube unos metros, se frena del todo y cae de cola | Lo tiraste con fuerza o hacia arriba | Más suave y al horizonte. La fuerza es para la gomera |

Reglas generales:
- **El CG se fija primero con la balanza y el plano; el estabilizador se ajusta después con los vuelos.** No muevas los dos a la vez.
- Una cuña de 0,5 mm en un estabilizador de 70 mm de cuerda son 0,4°. Parece nada: a este tamaño es un montón.
- El objetivo final, para vuelo libre, es que vuele lo más lento posible **sin** cabecear: "al borde de la pérdida, sin entrar" (CORROBORADO como criterio de trimado, fuente 3). Si se acelera en el planeo y no se recupera en uno o dos segundos, el CG está muy atrás (CORROBORADO, fuente 3).
- Que el estabilizador se ajuste con el borde de fuga arriba para una zambullida y abajo para una pérdida: CORROBORADO, fuente 13.

### 9.4 Cuando ya planea bien

Probá lanzamientos un poco más fuertes y 10 a 15° hacia arriba. Si sigue bien, está listo para la gomera. Anotá en una hoja: peso, lastre, CG, cuñas, y qué hizo. Esa hoja es la que vas a mirar cuando centres el C3b.

---

## 10. Lanzamiento con gomera

1. **La gomera:** un palo de 1 m con un tornillo o un gancho en la punta y un lazo de goma de 40 a 50 cm (banda plana de 6 mm o tubo de látex fino). En el avión, un **gancho** de madera dura o de plástico de 10 mm pegado abajo del fuselaje, a 20 o 30 mm detrás de la nariz, **adelante del CG**, con la punta mirando hacia atrás. En foam, reforzá la zona con un recorte de 2 capas y cinta.
2. **Primero el planeo.** Nunca lances con gomera un avión que no planea bien a mano.
3. Enganchá el lazo, estirá a la **mitad**, apuntá 45° hacia arriba, contra el viento, con las alas niveladas o apenas inclinadas hacia la derecha, y soltá el avión (no el palo).
4. Si sube derecho, se frena arriba y entra en planeo ("transición"), vas bien: aumentá el estiramiento y el ángulo de a poco, hasta 60 o 70°.
5. **Si al llegar arriba hace un rulo hacia atrás** (loop), tiene demasiada cola arriba o el CG atrás para esa velocidad: en vez de tocar el trimado del planeo, lanzá menos fuerte o inclinado un poco más. Si insiste, 1 g más en la nariz y volvé a trimar el planeo.
6. **Si se tumba de costado en la subida**, el diedro es poco para esa velocidad: lanzalo con menos fuerza o, en la próxima ala, subí el diedro a 10 o 12°.
7. **Si se clava en la subida**, el lanzamiento fue muy horizontal: más ángulo.
8. Cuanto más pesado el avión, más alto sube con la gomera, pero más rápido baja (CORROBORADO, fuente 14). Si querés durar en el aire, no lo cargues; si querés distancia, un poco de lastre extra lo ayuda.

Con 25 m de altura y 7 a 1 de planeo son 25 a 30 segundos en el aire, y 150 m de recorrido: elegí el lugar con eso en mente.

---

## 11. La calculadora

`calculo_planeador.py` está en esta carpeta. Solo necesita Python 3, sin instalar nada.

```
python3 calculo_planeador.py                        el diseño recomendado
python3 calculo_planeador.py -b 500 -a 7 -p 35      la versión gomera
python3 calculo_planeador.py -b 800 -a 8 -p 80 --cg 33 --vh 0.6 --diedro 10
python3 calculo_planeador.py --probar               pruebas internas
python3 calculo_planeador.py -h                     todas las opciones
```

A partir de envergadura (`-b`, en mm), alargamiento (`-a`) y peso (`-p`, en gramos) imprime cuerda, superficie, carga alar y pesos de referencia, velocidad de planeo y Reynolds con el perfil sugerido, posición del CG con el punto neutro y el margen estático estimados, estabilizador y deriva por volúmenes de cola con sus posiciones, el diedro en milímetros y el largo del fuselaje. Avisa si algo se va de los rangos de este documento.

Cuando pases el diseño a CAD, usá sus números; cuando cambies algo (otra envergadura, otro peso real en la balanza), volvé a correrla.

---

## 12. Lo verificado y lo que no

| Dato | Estado | Fuente |
| --- | --- | --- |
| Alargamiento de 4 a 8 para modelos simples; más alto, más frágil | CORROBORADO | 1 |
| Estabilizador del 15 al 30 % del ala; alargamiento del estabilizador de 2 a 5 | CORROBORADO (regla de aula) | 1, 16 |
| Deriva de 1/3 a 1/2 del estabilizador | CORROBORADO (regla de aula) | 16 |
| CG del 25 al 35 % de la cuerda; 30 % como punto de partida típico | CORROBORADO | 1, 4 |
| Diedro de 10 a 15° óptimo en un estudio en balsa; más de 15° empeora | CORROBORADO (trabajo de estudiante) | 2 |
| 15° de diedro para planeadores de cohete | CORROBORADO (un diseñador) | 3 |
| Trimar al borde de la pérdida; si acelera y no se recupera, CG atrás; agregar lastre | CORROBORADO | 3 |
| Vh 0,5 a 1,0 y Vv 0,03 a 0,08 en aviones en general | CORROBORADO | 9 |
| Vuelo libre de duración usa 1,0 a 1,8 (fórmula no confirmada) | SIN VERIFICAR la definición | 10 |
| La deriva grande pide más diedro y al revés | CORROBORADO | 10 |
| 0,015 como coeficiente vertical para planeadores de mano | SIN VERIFICAR (definición no vista) | 17 |
| Planeador de gomera de 46 cm, 20 a 25 g, 7 g/dm², balance al 55 % de la cuerda raíz | CORROBORADO | 12 |
| Estabilizador: borde de fuga arriba corrige zambullida, abajo corrige pérdida | CORROBORADO | 13 |
| Más peso sube más con gomera pero baja más rápido | CORROBORADO | 14 |
| Perfiles de planeador modernos diseñados para Re 100.000 a 200.000 | CORROBORADO | 8 |
| Placa fina mejor que Clark Y a Re bajo (Schmitz) | SIN VERIFICAR con fuente primaria; un foro lo afirma | 5, 6, 7 |
| Vh = 0,7, Vv = 0,03, CG inicial 30 %, diedro 8°, calaje +2,3°, carga 8 a 14 g/dm² | Elecciones mías dentro de los rangos de arriba | — |
| Fórmulas de superficie, carga alar, velocidad, Reynolds, volúmenes de cola, punto neutro | CORROBORADO (física y aerodinámica básica); el punto neutro es una estimación sin fuselaje | 9, 11 |
| Relación de planeo de 6 a 8 a 1 y lo que dura en el aire | SIN VERIFICAR: estimación | — |
| El LW-PLA preespumado se imprime como PLA; el muy espumado queda frágil | CORROBORADO (testimonio de foro) | 18 |
| Hay planeadores para imprimir en la A1 en MakerWorld | CORROBORADO que existen; no pude abrir las páginas para confirmar cuál es cuál | 19 |
| Precios de balsa, Depron/Polyfan y tubo de carbono | Vistos en avisos de ML sin fecha confiable: estimados | 20, 21, 22 |
| El resto de los precios | SIN VERIFICAR: estimación mía | — |
| EPP en placa en Argentina | No encontrado | — |
| Volumen de impresión de la A1 (256 mm) y precio del PLA Aero | Del informe interno del 03/11, sin verificar | 23 |

**Lo que no pude hacer desde acá:** abrir las páginas de las tiendas (la red solo deja buscar, no entrar), correr XFoil o un simulador para comparar perfiles, y, obviamente, construirlo y volarlo. Los números de vuelo son estimaciones hasta que un avión real los confirme.

---

## 13. Qué falta

- [ ] Verificar los precios en las tiendas antes de comprar.
- [ ] Construir la opción B, pesar cada pieza y corregir el presupuesto de peso de la sección 3.7.
- [ ] Anotar el lastre que hizo falta y el CG final que mejor planeó.
- [ ] Pasar el plano a CAD cuando llegue la impresora (opción C) y reusar el método para el fuselaje del C3b.
- [ ] Si querés afinar el perfil: comparar en XFoil, a Re 30.000, una placa curvada al 5 % contra un AG o un Clark Y, y confirmar lo que quedó SIN VERIFICAR.
- [ ] Después de este, la maqueta 1:3 del C3b con las mismas técnicas.

---

## 14. Fuentes

1. [DIY Foam Board Gliders, Fold N Fly](https://www.foldnfly.com/lounge/diy-foam-board-glider.php): alargamiento 4 a 8, estabilizador 15 a 30 %, CG 25 a 35 %.
2. [Aerodynamics of Balsa Wood Gliders, Yashsvi Chavda](https://yashsvichavda.github.io/Glider/): ensayo de diedro de 0 a 18°.
3. [Kevin McKiou's Glider Trimming Tips, NAR](https://nar.org/?p=2840): diedro 15°, trimado al borde de la pérdida, lastre de nariz.
4. [Helmut Lelkes Design Analysis Program, Charles River RC](https://charlesriverrc.org/articles/design-and-construction/aircraft-design/software/helmut-lelkes-design-analysis-program/da_web.pdf): CG al 30 % de la cuerda media como punto típico.
5. [Airfoil thickness, foro RCUniverse](https://www.rcuniverse.com/forum/aerodynamics-76/1999175-airfoil-thickness.html): placa fina vs Clark Y a Re bajo (foro, evidencia débil).
6. [Airfoils at Low Speeds, Selig y otros, UIUC](https://m-selig.ae.illinois.edu:443/uiuc_lsat/Airfoils-at-Low-Speeds.pdf): ensayos de Re 60.000 a 300.000, incluida una placa plana.
7. [Placas planas y curvadas de bajo alargamiento a Re bajo, Notre Dame](https://www.scribd.com/document/90758138/ND-paper).
8. [Radio Control Soaring, Model Aviation, marzo 2003](https://library.modelaviation.com/article/radio-control-soaring-200303): perfiles AG de Drela; perfiles modernos para Re 100.000 a 200.000.
9. [Tail volume statistics, INCAS Bulletin 2021 (Scholz)](https://www.fzt.haw-hamburg.de/pers/Scholz/Aero/AERO_PUB_INCAS_TailVolume_Vol13No3_2021.pdf): Vh 0,5 a 1,0, Vv 0,03 a 0,08.
10. [Making FF models fly, Model Aviation](https://www.modelaviation.com/node/2076): volumen de cola en vuelo libre, deriva vs diedro.
11. [How Big The Tail, EAA Chapter 62](https://eaa62.org/technotes/tail.htm): volúmenes de cola.
12. [Ellipsix, Model Aviation, abril 2010](https://library.modelaviation.com/article/ellipsix-201004): planeador de gomera de 18", 0,7 a 0,9 oz, 2,3 oz/ft², balance al 55 % de la cuerda raíz, trimado.
13. [Eros, Model Aviation](https://library.modelaviation.com/article/eros): corrección con el borde de fuga del estabilizador.
14. [Designing a far flying catapult launched model glider, Physics Forums](https://www.physicsforums.com/threads/designing-a-far-flying-catapult-launched-model-glider.762353/): peso vs altura de lanzamiento y planeo.
15. [Tips on building Jet Cat gliders, Weber, NFFS](https://freeflight.org/Library/TechLibrary/JetCatGlidersby%20Weber.pdf).
16. [Glider design, Whitebox Learning](https://whiteboxlearning.com/c/application/glider/g1l0306.html) y [Yaw stability](https://whiteboxlearning.com/c/application/glider/g1l0307.html): estabilizador 1/6 a 1/8 del ala en planeadores de aula; deriva 1/3 a 1/2 del estabilizador.
17. [Vertical tail size for models, Model Aviation](https://library.modelaviation.com/article/vertical-tail-size-models-1): 0,015 para planeadores de mano.
18. [Printing an RC plane, foro de Bambu Lab](https://forum.bambulab.com/t/printing-an-rc-plane/89415): experiencia con LW-PLA.
19. Planeadores para la A1 en MakerWorld: [675003](https://makerworld.com/en/models/675003), [2690576](https://makerworld.com/en/models/2690576), [385029](https://makerworld.com/models/385029), [2205047](https://makerworld.com/models/2205047), [1535048](https://makerworld.com/models/1535048). Entre ellos están el Zephyr-345, el START y el Spring Glider.
20. Mercado Libre Argentina: [madera balsa 3 mm](https://listado.mercadolibre.com.ar/madera-balsa-3-mm), [plancha 7,6 × 91,5 cm de 3 mm](https://articulo.mercadolibre.com.ar/MLA-802329239-plancha-76x915cm-madera-balsa-3mm-aeromodelismo-_JM), [madera balsa para aeromodelismo](https://listado.mercadolibre.com.ar/madera-balsa-para-aeromodelismo).
21. Mercado Libre Argentina: [varillas de fibra de carbono aeromodelos](https://listado.mercadolibre.com.ar/varillas-de-fibra-de-carbono-aeromodelos), [varillas huecas de carbono](https://listado.mercadolibre.com.ar/varillas-huecas-de-fibra-de-carbono-para-aeromodelismo).
22. Mercado Libre Argentina: [Depron Polyfan foam](https://listado.mercadolibre.com.ar/depron-polyfan-foam), [Depron foam 5 mm](https://listado.mercadolibre.com.ar/depron-foam-5-mm), [placas foam para aeromodelismo](https://listado.mercadolibre.com.ar/placas-foam-para-aeromodelismo), [placas telgopor alta densidad](https://listado.mercadolibre.com.ar/placas-telgopor-alta-densidad).
23. Interno: [compartido/impresoras-3d](../compartido/impresoras-3d/README.md), volumen de la A1, ajustes y precio del PLA Aero.
