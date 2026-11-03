# Pastiya: diagnóstico y plan de rearmado (2026-10-27)

En esta página

1.  [De dónde sale este plan](08-plan-de-rearmado.md)
2.  [0. Seguridad (leelo antes de prender el soldador)](08-plan-de-rearmado.md)
3.  [1. Resumen: qué está mal y qué hay que hacer](08-plan-de-rearmado.md)
4.  [2. La evidencia (para entender el porqué)](08-plan-de-rearmado.md)
5.  [3. El pinout nuevo](08-plan-de-rearmado.md)
6.  [4. Herramientas y materiales](08-plan-de-rearmado.md)
7.  [5. Antes de empezar: técnicas](08-plan-de-rearmado.md)
8.  [6. Paso a paso](08-plan-de-rearmado.md)
9.  [Paso 0. Preparación](08-plan-de-rearmado.md)
10. [Paso 1. LED: de D4 a D0 (la placa vuelve a arrancar sola)](08-plan-de-rearmado.md)
11. [Paso 2. Pantalla: las líneas SDA y SCL](08-plan-de-rearmado.md)
12. [Paso 3. Los botones](08-plan-de-rearmado.md)
13. [Paso 4. Divisor de pilas en A0 (se puede dejar para otro día)](08-plan-de-rearmado.md)
14. [Paso 5. Capacitor de 470 µF (opcional: si dudás, salteálo)](08-plan-de-rearmado.md)
15. [Paso 6. Llave y pilas](08-plan-de-rearmado.md)
16. [Paso 7. Prueba final (la hacemos juntos)](08-plan-de-rearmado.md)
17. [7. Qué no hay que tocar](08-plan-de-rearmado.md)
18. [8. Qué cambio yo en el software](08-plan-de-rearmado.md)
19. [9. Lo que la auditoría no puede ver (se prueba a mano)](08-plan-de-rearmado.md)

## De dónde sale este plan

- La **auditoría** que el pastillero se hizo a sí mismo a las 03:33: firmware `bench_diag`, comando `audit`.
- Las **pruebas de botones** de la noche anterior.
- El **manual de armado** y las fotos.
- Una **revisión independiente**: un revisor técnico y otro que lo leyó como principiante.

**Registros:**

- La auditoría: [`analisis/auditoria/2026-10-27-auditoria.log`](auditoria/2026-10-27-registro-crudo.md).
- El monitoreo de la noche: `analisis/auditoria/2026-10-27-noche.log`, líneas `AUD|mon`, con su resumen en [`analisis/auditoria/2026-10-27-monitor-resumen.md`](auditoria/2026-10-27-monitor-resumen.md). De 03:33 a 08:27 (cuando se desconectó el USB) hubo 295 rondas sin cambios, sin glitches, sin cortes de pull-up ni reinicios, y A0 quedó fijo en 1024. No hay falsos contactos que aparezcan solos: lo que está mal es fijo.

**Cómo se usa:**

- Hacé los pasos en orden.
- Al terminar cada uno: enchufá el USB (sin pilas), avisame "listo el paso N" y yo verifico desde la PC.
- Si un paso no da bien, **no sigas con el próximo**: lo resolvemos antes.

## 0. Seguridad (leelo antes de prender el soldador)

- **Durante todo el rearmado, sacá una pila del portapilas** y dejala afuera hasta el paso 6, que es cuando se vuelven a poner las pilas.
  - Con la llave apagada el + de las pilas igual llega hasta la llave.
  - Un estañazo entre 5V y GND pondría las pilas en corto: varios amperes, cables calientes, aislantes quemados.
  - Sin una pila no hay riesgo, esté como esté la llave.
- **Nunca sueldes con el USB enchufado.** Enchufalo solo para que yo verifique.
- **El soldador va siempre en su soporte.** Nunca lo apoyes en la mesa ni en el cartón blanco: es espuma, se derrite y puede prenderse. La punta quema aunque no se vea roja.
- **Lugar ventilado**, sin acercar la cara al humo. Al terminar, lavate las manos.
- **Al cortar patas o cables con el alicate:** anteojos, y tapá la punta con un dedo, porque el pedacito sale volando.
- **Juntá cada pedacito de pata o hilito de cable** que cortes o se suelte: suelto arriba de la placa hace un corto.
- **Antes de soldar un cable de varios hilos:** retorcelos y estañá la punta. No puede quedar ningún hilo afuera.
- **No calientes un agujero de la D1 Mini más de 4 segundos seguidos.** Si el estaño no se derrite, dejá enfriar, limpiá la punta y agregá un poco de estaño nuevo o flux. No aprietes más fuerte.

## 1. Resumen: qué está mal y qué hay que hacer

| Parte             | Estado (medido)                                                                                                           | Qué hacer                                                              | Paso |
|-------------------|---------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------|------|
| **Arranque**      | No arranca sola: el LED conectado a D4 tira ese pin a masa justo al encender                                              | Pasar ese cable de **D4 a D0**. Es una sola soldadura                  | 1    |
| **Pantalla**      | A **D1** llega una línea del módulo; no se sabe si es SDA o SCL. A **D2** no llega ninguna. Por eso nunca contesta        | Seguir los cables SDA y SCL y rehacer el que no llega                  | 2    |
| **Botones**       | **Uno solo** llega a la placa, a D3, y funciona. A D6 y D7 no llega nada                                                  | Identificar cuál es el de D3 y cablear los otros dos directo a D6 y D7 | 3    |
| **Pilas (A0)**    | No mide las pilas: A0 está unido por resistencias a la línea del botón de D3 y a algún positivo                           | Rehacer el divisor de 100 kΩ y 27 kΩ (se puede dejar para otro día)    | 4    |
| **Buzzer (D5)**   | Conectado directo al pin: se ve una carga a masa de más de unos 100 Ω                                                     | Por ahora nada. Antes del uso real va con transistor                   | 7    |
| **LED en D8**     | La auditoría no lo puede ver: el pull-down de la placa da la misma lectura con o sin LED. En la foto hay un cable soldado | Nada. Se prueba en el paso 7                                           | 7    |
| **Jumper D0–RST** | No está                                                                                                                   | Que siga sin jumper: D0 pasa a ser del LED                             | 1    |
| **Cortos**        | Ninguno entre los pines que se pudieron probar                                                                            | —                                                                      | —    |

## 2. La evidencia (para entender el porqué)

### Cómo se probó cada pin

Cada pin se probó 3 veces, sin manejar los demás, y se tomó la mayoría. En cada prueba:

- se leyó con y sin el pull-up interno;
- se lo descargó y se lo soltó: si subía solo en menos de 50 µs, hay un **pull-up externo**;
- se lo cargó y se lo soltó: si bajaba solo, hay una **carga a masa**;
- se midió con el reloj del procesador cuánto tardaba en subir con el pull-up interno. Más tiempo significa más cosas colgadas.

### Qué se encontró en cada pin

| Pin    | Lo que se midió                                                          | Qué significa                                                                                                                                   |
|--------|--------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------|
| D0     | Con su pull-down, lee bajo: no hay nada que lo suba                      | No está el jumper D0–RST, ni nada que vaya a RST. Si hubiera algo a masa no se vería: D0 nunca se maneja, por seguridad                         |
| D1     | Sube al instante sin ayuda                                               | Hay un pull-up externo. Casi seguro es **una línea del módulo de la pantalla**, SDA o SCL: la medición no distingue cuál                        |
| D2     | No sube solo. Con el pull-up interno tarda 26 ciclos, y D6 y D7 tardan 0 | **No llega el pull-up del módulo.** Tiene algo más colgado que D6 y D7: un cable, o una tira de la placa perforada, que no termina en el módulo |
| D3     | Sube al instante                                                         | El pull-up de 10 kΩ de la placa, que siempre está. Acá hay un botón que funciona                                                                |
| D4     | Baja al instante, nunca sube                                             | El LED a masa: es lo que traba el arranque                                                                                                      |
| D5     | Baja al instante                                                         | El buzzer, a masa                                                                                                                               |
| D6, D7 | Flotantes, 0 ciclos                                                      | No se ve nada colgado. En las fotos, esos agujeros no tienen cable ni estaño arriba                                                             |
| D8     | Baja al instante                                                         | El pull-down de la placa. Con o sin LED se lee igual                                                                                            |

### Uniones entre pines

La auditoría puso cada pin en bajo y en alto, y miró si cambiaba algún otro.

- **Ningún pin está unido a otro.** La prueba no ve uniones a través de resistencias con D4, D5 o D8, porque esos pines ya están en bajo. Tampoco prueba D0, RX, TX ni RST.
- **La única unión es entre D3 y A0.**
  - Con D3 en bajo, A0 pasa de 1024 a 555, unos 1,7 V en el pin A0.
  - Si A0 estuviera unido a D3 solo por una resistencia, habría bajado a 0.
  - Conclusión: A0 está unido a D3 por una resistencia, y además a algún positivo por otro camino (5V, las pilas, 3V3 o una línea de la pantalla). Sin medir no se sabe qué va a dónde.

### Pantalla

- **Se probaron 30 pares de pines como SDA/SCL. Ninguno contestó.**
  - En total se armaron 72 pares: todos los pares entre D1 y D8, más los pares con TX con la consola apagada.
  - Se saltearon los que usan D4, D5 o D8, porque están en bajo y no pueden ser una línea de la pantalla.
- **Como a D2 no llega ninguna línea del módulo, el módulo nunca puede contestar.**
- **El módulo tiene energía:** la luz de fondo prende, y el pull-up de D1 sale de su VCC.
- **Conclusión:** casi seguro, **el cable o la soldadura de una de las dos líneas** (SDA o SCL).

### Botones

- La noche anterior, apretando los 3 botones, **solo se movió D3**.
- Los otros dos no movieron D1, D2, D6 ni D7. Tampoco resetearon la placa.
- Hay pines que no se vigilaron: D0, D5, RX y TX. Y en D4 y D8 un botón a masa no se nota.
- **Conclusión:** no llega ningún cable a los agujeros D6 y D7 de la D1 Mini. Los cables de los otros dos botones terminan en otro lado, probablemente en la placa perforada, sin unión con esos agujeros.

## 3. El pinout nuevo

| Pin | Manual                          | **Nuevo**                                        | Por qué                                                                                                                                                                                                                  |
|-----|---------------------------------|--------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| D0  | Jumper a RST                    | **LED** (el color que hoy va a D4, con su 220 Ω) | No es pin de arranque. Con 220 Ω maneja el LED (~6 mA). Puede destellar al encender: es normal. **Sin el jumper no hay despertar por tiempo del deep sleep**; el firmware nuevo usa sueño liviano, así que no hace falta |
| D1  | LCD SCL                         | LCD SCL                                          | Igual                                                                                                                                                                                                                    |
| D2  | LCD SDA                         | LCD SDA                                          | Igual, bien soldado                                                                                                                                                                                                      |
| D3  | CONFIRMAR                       | El botón que ya está                             | No se toca: su cable va por abajo (ver paso 3)                                                                                                                                                                           |
| D4  | LED rojo                        | **Nada**                                         | Con algo a masa la placa no arranca. Queda solo el LED azul de la placa                                                                                                                                                  |
| D5  | Buzzer                          | Buzzer                                           | Igual                                                                                                                                                                                                                    |
| D6  | DÍA                             | Otro botón                                       | Directo al agujero de la D1 Mini                                                                                                                                                                                         |
| D7  | HORA                            | Otro botón                                       | Directo al agujero de la D1 Mini                                                                                                                                                                                         |
| D8  | LED verde                       | LED (¿verde? El color no se verificó)            | Igual                                                                                                                                                                                                                    |
| A0  | Divisor desde el + de las pilas | Divisor **desde el 5V, del lado de la llave**    | Con la llave prendida es el + de las pilas; apagada, no gasta. Cambia respecto del manual                                                                                                                                |

antena ESP RESET USB RSTsin jumper A0divisor de pilas (puede esperar)paso 4 D0LED (era D4)paso 1 D5buzzer D6botónpaso 3 D7botónpaso 3 D8LED (¿verde?) 3V3no tocar (salvo el paso 5, opcional) TXno se usa RXno se usa D1LCD SCLpaso 2 D2LCD SDApaso 2 D3botón que ya anda D4vacío (sale el LED)paso 1 GNDmasa 5Vno tocar

- se suelda
- se revisa
- queda igual
- queda vacío
- no se usa
- no tocar

Lo que lleva cada agujero de la D1 Mini después del rearmado. Está dibujada vista de arriba, con la antena arriba y el USB abajo: es el lado donde dice D0…D8 al lado de los agujeros y donde está el botón RESET, pegado a 3V3. Del otro lado los agujeros pueden tener números en vez de nombres (16 = D0, 5 = D1, 4 = D2, 0 = D3, 2 = D4, 14 = D5, 12 = D6, 13 = D7, 15 = D8). Ojo: ahí el «4» es D2, no D4. Guiate siempre por el lado de arriba.

### Qué botón va en cada pin

En el firmware **cualquier botón puede ser cualquier cosa**. Después del rearmado me decís cuál es el que se ve (CONFIRMAR) y cuáles son los ocultos (DÍA y HORA), y yo los asigno.

Lo ideal: que **el que se ve no quede en D3**.

- **Por qué:** D3 es un pin de arranque. Si la placa se reinicia con D3 apretado, queda colgada en modo carga de programa (no suena) hasta que la apagues y la prendas.
- **Cuándo pasaría:** el momento más probable de un reinicio es durante una alarma, con pilas gastadas. Es justo cuando se aprieta CONFIRMAR.
- **Si el botón de D3 resulta ser el que se ve:** lo dejamos así por ahora, porque su cable va por abajo y no se llega desde arriba. Yo después reduzco el riesgo desde el firmware.

## 4. Herramientas y materiales

**Lo que hace falta:**

- Soldador con **soporte**, y esponja húmeda o virulana de bronce para la punta.
- Estaño.
- **Flux**, en pasta o lápiz. Sin flux, la malla no levanta el estaño viejo.
- Malla desoldante o chupador.
- **Pinza de punta**, para tirar del cable mientras el estaño está derretido.
- Alicate de corte, pelacables, cable fino.
- Termocontraíble (con encendedor o pistola de calor) o cinta aisladora.
- **Lupa**, o el celular con zoom y linterna, para buscar estaño entre agujeros.
- **Una resistencia de sobra de 220 Ω** (cualquiera entre 150 y 470 Ω sirve), para la punta de prueba.
- Anteojos.

**Recomendado:**

- **Un multímetro barato.** Para esto alcanza con el modo continuidad (el que pita). Lo vamos a usar igual para calibrar las pilas.
- Un capacitor electrolítico de 470 µF y 6,3 V o más (paso 5, opcional).

**Las resistencias que ya tenés, por sus colores:**

| Valor  | 4 rayas                 | 5 rayas                       |
|--------|-------------------------|-------------------------------|
| 220 Ω  | rojo, rojo, marrón      | rojo, rojo, negro, negro      |
| 100 kΩ | marrón, negro, amarillo | marrón, negro, negro, naranja |
| 27 kΩ  | rojo, violeta, naranja  | rojo, violeta, negro, rojo    |

## 5. Antes de empezar: técnicas

### Dónde está cada agujero de la D1 Mini

Leé el nombre impreso al lado de cada agujero (foto con zoom). **No cuentes agujeros de memoria.**

| Fila               | Desde la antena hasta el USB                                             |
|--------------------|--------------------------------------------------------------------------|
| Termina en **5V**  | **TX, RX, D1, D2, D3, D4, GND, 5V** (8 agujeros; TX y RX no se usan)     |
| Termina en **3V3** | **RST, A0, D0, D5, D6, D7, D8, 3V3** (3V3 queda al lado del botón RESET) |

**5V y 3V3 están los dos en la punta del USB**, uno en cada fila. No los confundas.

### Cómo saber si una soldadura quedó bien, sin multímetro

- **Bien:** el estaño moja a la vez el anillo del agujero y el cable, y queda como un cono liso que sube por el cable.
- **Mal:** una bolita que no se pega al anillo, estaño granulado, o un cable que se mueve adentro del estaño. Recalentá 2 o 3 segundos con un poco de estaño nuevo.
- **Prueba del tirón:** con la pinza, tirá suave del cable. No se tiene que mover nada.
- **Con estaño sin plomo es normal que quede opaco:** fijate en la forma y hacé el tirón.
- **Después de cada soldadura, foto con zoom del punto y de sus dos vecinos.** No puede haber estaño ni hilitos entre agujeros.
- Lo definitivo es la prueba de continuidad (abajo) o mi verificación por USB.

**Si se levanta un anillo (pad) de la D1 Mini:** pará, no sigas calentando y avisame.

- En D4 no importa, porque tiene que quedar vacío.
- En D0, D6 o D7 hay alternativas, pero hay que elegirlas antes de seguir.

### Prueba de continuidad sin multímetro

**Cuándo:** recién **después del paso 1**, cuando la placa ya arranque sola. Se hace con el USB enchufado, sin pila y con el soldador en su soporte.

**La punta de prueba:**

- Un cable de 20 cm con la resistencia de 220 Ω en una punta, aislada con cinta salvo la patita final.
- La otra punta del cable va al punto donde llega el **cable negro del portapilas** (masa).

**Cómo se usa:**

1.  Yo pongo el firmware en modo `watch`.
2.  Vos me decís qué vas a tocar (por ejemplo, "toco la pata del botón de la izquierda") y lo tocás un segundo con la patita de la resistencia.
3.  Yo veo qué pin pasa a **BAJO**:
    - si es el que esperábamos, ese punto llega bien a la D1 Mini;
    - si no baja ninguno, el cable no llega.

**Qué se puede probar:**

- Sirve para D1, D2, D3, D4, D6 y D7. No sirve para D0, D5 ni D8.
- D1 y D2 solo mientras la pantalla todavía no anda.
- Tocá solo patas de botones, los pines SDA y SCL del módulo, o esos agujeros.
- **Nunca toques 5V, VCC ni 3V3.** Con la resistencia no se rompe nada, pero sin ella sería un cortocircuito.

## 6. Paso a paso

### Paso 0Preparación

- **Sacá una pila del portapilas** y dejala aparte.
- **Fijate en qué posición quedó la llave de las pilas** y decímelo. Si quedó prendida desde anoche, las pilas pueden estar gastadas: para el paso 7 y la calibración usamos pilas nuevas.
- **No despegues la placa perforada ni la pantalla del cartón:** trabajá con todo junto, sobre una mesa despejada. Para ver el módulo de la pantalla (está atrás), dá vuelta el cartón entero con cuidado, sin tirar de los 4 cables que pasan por la ranura.
- **Sacá fotos de los dos lados antes de tocar nada**, por si hay que volver atrás.
- **Despegá despacio la cinta de papel** que tapa parte de la placa (la del círculo dibujado), fijate qué hay abajo y sacale una foto.
- **Anotá en qué agujeros hay un cable soldado arriba.** En las fotos de anoche:
  - tenían cable o estaño arriba: D4, GND, 5V, D5 y D8;
  - estaban vacíos: D0, D6, D7 y 3V3;
  - a D3 y A0 no se les veía cable, pero algo les llega por abajo (D3 responde y A0 lee 1024).
- **Mirá el cable rojo que pasa debajo de la soldadura de GND** (al lado de D4). Si se ve cobre tocando esa soldadura, aislalo con termocontraíble o cambialo.
- **La pata del LED RGB que termina al aire** (en la foto, la que sale hacia la izquierda) es el color que no se usa. Cortala a 5 mm del LED o tapala con cinta, para que no toque nada.

### Paso 1LED: de D4 a D0 (la placa vuelve a arrancar sola)

1.  **Ubicá el agujero D4.** Está en la fila que termina en 5V, el **tercero desde la punta del USB**: 5V, GND, **D4**.
    - El cable soldado arriba de D4 va al LED.
    - Su resistencia de 220 Ω puede estar escondida adentro de un termocontraíble negro. Si podés, confirmá que esté. Si no está, hay que agregarla entre D0 y la pata del LED.
    - **El cable de al lado, en GND, no se toca.**
2.  **Desoldá el cable de D4.** Calentá D4 y, con el estaño derretido, tirá del cable con la pinza (no con los dedos). No más de 4 segundos seguidos.
    - No hace falta dejar el agujero limpio. Alcanza con que no quede **ningún hilito** y con que el estaño de D4 no toque ni GND ni D3.
    - Si se suelta el cable de GND, volvelo a soldar en GND.
3.  **Prepará la punta del cable:** cortá lo deshilachado, pelá 3 mm, retorcé, estañá, y tapá con termocontraíble o cinta todo lo pelado salvo esos 3 mm.
4.  **Revisá D0 antes de soldar.** Está **en la otra fila y en la otra punta**: en la fila que termina en 3V3, el **tercero desde la antena** (RST, A0, **D0**).
    - Mirá D0 de los dos lados de la placa perforada: **no tiene que llegarle ningún otro cable.** Si llega uno, no sueldes ahí: seguilo hasta la otra punta y avisame. Puede ser uno de los botones.
    - Tampoco tiene que haber jumper ni cable entre D0 y RST, ni el pad "SLEEP" del dorso soldado. Con el LED en D0, un puente a RST reinicia la placa.
5.  **Soldá el cable en D0.** Llevalo por afuera de la D1 Mini (si no llega, empalmá un pedazo nuevo y aislá el empalme). Metí la punta en el agujero D0 desde arriba y soldá con poco estaño.
    - Su vecino D5 ya tiene un cable: que no se toquen.
    - Si la unión del pin D0 con la D1 Mini se ve sin estaño, agregale un poco, sin tocar los pines vecinos.

**Cómo lo verifico yo:** enchufás el USB, **sin la resistencia**, y la placa tiene que arrancar sola: en la consola veo `boot mode:(3,…)`. **Desde acá no hace falta nunca más la resistencia de 3V3 a D4.**

**Si sigue `boot mode:(2,7)`, D4 todavía tiene algo:**

- mirá con zoom si quedó estaño o un hilito entre D4 y GND;
- fijate si llega otro cable a D4 por abajo.

Mientras tanto, la resistencia de 3V3 a D4 sigue sirviendo para arrancar y seguir con los otros pasos.

**Plan B, sin desoldar:**

- Cortá con el alicate **el cable que sale del agujero D4**, a 1 cm del agujero. **No cortes una pata del LED:** a simple vista no se sabe cuál es cuál, y si cortás la común se apagan los dos colores. Cuidado de no cortar el cable de GND, que está al lado.
- Tapá con cinta las dos puntas cortadas.
- La placa arranca y el LED queda solo con el color de D8. Después se empalma a D0: ese empalme es una soldadura que queda pendiente. Hasta hacerlo, en el paso 7 se prueba solo el color de D8.

### Paso 2Pantalla: las líneas SDA y SCL

1.  **Etiquetá los cables en el módulo.** Leé el nombre impreso al lado de cada pin del módulo y pegale a cada cable una banderita de cinta con su nombre: **SDA, SCL, VCC, GND**. Los 4 cables son del mismo color: no los sigas a ojo por el mazo.

2.  **Seguí SDA y SCL, los dos.** La auditoría sabe que a D1 llega uno, pero no cuál. Tienen que terminar así:

    - **SDA → agujero D2**;
    - **SCL → agujero D1**.

    D1 y D2 están en la fila que empieza en la antena: TX, RX, **D1**, **D2**.

    - Si SDA termina en D1, están cruzados: SDA va a D2 y SCL a D1.
    - Si alguno termina en la placa perforada y no en el agujero de la D1 Mini, ahí está la falla: llevalo al agujero.

3.  **Probá con la punta** (ver "Prueba de continuidad"):

    - tocás el pin **SDA** del módulo y yo tengo que ver bajar **D2**;
    - tocás **SCL** y yo tengo que ver bajar **D1**.

4.  **Rehacé el cable que no llega.** Si no está claro, cambiá ese cable entero, del pin del módulo directo al agujero de la D1 Mini.

    - Ojo: a veces la soldadura floja está en la tira de 4 pines del propio módulo.

5.  **VCC y GND no se tocan.** Andan: la luz de fondo prende.

**Cómo lo verifico yo:** busco el módulo y tiene que aparecer en **0x27 o 0x3F**. Después escribo algo en la pantalla. Si prende pero no se ve el texto, girá el tornillito azul del módulo (contraste) hasta que aparezca.

### Paso 3Los botones

**Cómo es un botón de 4 patas:**

- Por dentro, las patas van unidas de a dos.
- Si soldás dos patas del mismo par, el botón queda **siempre apretado**: el pin lee BAJO aunque no lo toques. En D3, eso además impide que la placa arranque (se ve `boot mode:(1,…)`).
- Si al apretar no pasa nada, el problema no son las patas: el cable no llega al pin, o la otra pata no llega a masa.
- **Regla que siempre funciona:** de cada botón usá **dos patas en diagonal**, una en cada esquina opuesta. Una va al pin y la otra a masa. Las otras dos quedan sin nada y no pueden tocar ninguna tira de la placa que vaya a otro lado.

**Los pasos:**

0.  **Identificá el botón de D3.** Con el USB enchufado (sin pila), apretá los botones de a uno mientras yo miro en modo `watch`. Al que mueva D3 ponele una banderita de cinta que diga "D3": es el que ya anda. **No lo toques.**
1.  **Los otros dos van a D6 y D7.** Los dos agujeros están en la fila que termina en 3V3; desde la punta del USB: 3V3, D8, **D7**, **D6**.
    - El cable de cada botón tiene que entrar **en el agujero de la propia D1 Mini** y quedar soldado ahí. No alcanza con soldarlo en la placa perforada al lado.
    - Si en el agujero asoma una patita, el estaño tiene que mojar a la vez la patita, el anillo y el cable.
    - Si el cable viejo no llega, poné uno nuevo, de la pata del botón directo al agujero.
    - Sacá los cables viejos de esos dos botones enteros y fijate dónde terminaban. Si alguno terminaba en D0, D5, D8, RX o TX, desoldalo de ahí.
    - D6 está al lado de D5 (buzzer) y D7 al lado de D8 (LED): que el estaño no toque al vecino.
2.  **La otra pata de cada botón (la de la diagonal) va a masa.**
    - Masa segura: el punto donde llega el **cable negro del portapilas**, o el agujero **GND** de la D1 Mini (entre D4 y 5V; cuidado con D4).
    - **No uses el alambre amarillo del borde, ni ninguna "línea" que no sepas qué es.** Si fuera 5V, al apretar el botón entrarían 5 V al pin.

**Cómo lo verifico yo:**

- En modo `watch`, cada botón tiene que poner su pin en BAJO al apretarlo y en ALTO al soltarlo.
- Si está en BAJO todo el tiempo sin apretar, usaste dos patas del mismo lado del botón.
- Después me decís cuál es el que se ve (CONFIRMAR) y yo asigno las funciones en el programa.

### Paso 4Divisor de pilas en A0 (se puede dejar para otro día)

Solo afecta a la lectura de las pilas. Si se complica, dejalo para después.

1.  **Buscá qué llega a A0.** Está en la fila que termina en 3V3, segundo desde la antena: RST, **A0**.

    - Arriba de A0 no hay cable, así que lo que le llega viene por abajo. Probablemente son las dos resistencias de la placa perforada que están al lado de RST y A0.
    - **Sacá las dos resistencias viejas enteras** (las dos patas), no solo de A0. Si a A0, o a su tira de la placa perforada, llega algún cable de la pantalla, avisame: puede ser la línea que falta en D2.
    - **Si no encontrás qué llega a A0 sin despegar la D1 Mini, dejá este paso.**

2.  **Armá el divisor nuevo.** A0 tiene que quedar unido solo a estas dos resistencias:

        + (5V, del lado de la llave) ──[ 100 kΩ ]──┬──[ 27 kΩ ]── masa
                                                   │
                                                   A0

    - **No sueldes la de 100 kΩ en el agujero 5V de la D1 Mini:** está pegado a GND, y un puente ahí es un cortocircuito.
    - Seguí el cable que va de la llave al 5V de la D1 Mini y soldá la punta de la 100 kΩ en la pata de la llave de donde sale ese cable. Es el mismo punto eléctrico y no tiene vecinos.
    - La de 27 kΩ va a masa, en el punto del cable negro del portapilas.
    - El divisor gasta unos 36 µA, y solo con la llave prendida.

**Cómo lo verifico yo:** con el USB enchufado, A0 tiene que dar **entre 280 y 330** (unos 300, según la tensión del USB), y no tiene que cambiar al apretar ningún botón.

| Si da      | Qué pasa                                                                                     |
|------------|----------------------------------------------------------------------------------------------|
| 1024       | A0 sigue unido a otra cosa, las resistencias están invertidas, o la de 27 kΩ no llega a masa |
| Cerca de 0 | La de 100 kΩ no llega al 5V                                                                  |

Con las pilas puestas, calibramos.

### Paso 5Capacitor de 470 µF (opcional: si dudás, salteálo)

**Para qué sirve:** cuando el Wi-Fi y el buzzer arrancan juntos, el consumo de las pilas tiene picos. El capacitor evita que la placa se reinicie por esas caídas.

- **Ojo: 3V3 es el agujero de la punta, al lado de D8, y D8 ya tiene una gota grande de estaño.** Si el estaño de 3V3 toca el de D8, la placa vuelve a no arrancar.
- **No sueldes el capacitor directo en la D1 Mini.** Primero soldá un cable fino en el agujero 3V3, con poco estaño y entrando por el lado contrario a D8. Después mirá con zoom: entre 3V3 y D8 se tiene que ver la placa azul limpia.
- **Montá el capacitor sobre la placa perforada,** lejos de la D1 Mini:
  - la **pata larga (+)** va al cable de 3V3;
  - la **pata corta**, del lado de la franja con el signo "−", va a masa, en el punto del cable negro del portapilas.
- **Si al enchufar el capacitor se calienta o se hincha, desenchufá ya:** está al revés.

**Si después de este paso la placa no arranca, lo primero es buscar estaño entre D8 y 3V3.**

### Paso 6Llave y pilas

- **Revisá el cableado:**
  - **+ de las pilas → llave → 5V** de la D1 Mini;
  - **− de las pilas → GND.**
- **Regla para siempre: con el USB enchufado, la llave de pilas apagada.** Con las dos fuentes a la vez, el USB intenta cargar las pilas, y las alcalinas no se cargan.
- **Recién ahora volvé a poner la pila,** con el USB desenchufado.

### Paso 7Prueba final (la hacemos juntos)

Antes de empezar, paso el firmware de diagnóstico al pinout nuevo (con el LED en D0) y lo cargo yo, ya sin la resistencia. Si no, no puedo prender el LED de D0.

1.  Arranca sola, sin la resistencia.

2.  La pantalla muestra texto legible. Ajustamos el contraste.

3.  Los 3 botones funcionan, cada uno en su pin, y me decís cuál es cuál.

4.  Los colores del LED, en D0 y en D8.

5.  El buzzer:

    - si es activo o pasivo;
    - qué tono suena mejor;
    - que no pite cuando no tiene que pitar.

    Está conectado directo al pin. Sirve para probar, pero para el uso real (60 s sonando, 60 s en silencio) va con un transistor NPN (2N2222 o BC337) y 1 kΩ en la base, como pide la spec.

6.  Las pilas: lectura de A0 con pilas nuevas.

7.  Con el USB desenchufado y la llave prendida: que arranque y muestre algo.

## 7. Qué no hay que tocar

- **La alimentación del módulo de la pantalla** (VCC y GND).
- **El cable del LED de D8 y el del buzzer de D5.** Se ven conectados y se prueban en el paso 7.
- **El cable del botón de D3.** Anda.
- **No poner nada en D4.** Con algo a masa, la placa no arranca.
- **No poner jumper entre D0 y RST.**

## 8. Qué cambio yo en el software

- **El pinout nuevo** va a `src/config.h`, con un ADR que explique el cambio respecto del manual. Las funciones de los botones quedan configurables.
- **El firmware de diagnóstico** pasa al pinout nuevo. Lo cargo yo, ya sin la resistencia.
- **Después seguimos con el plan general:**
  - el firmware real (hora por internet, alarmas, pantalla, botones, sueño liviano);
  - el backend en AWS;
  - el bot de Telegram.

## 9. Lo que la auditoría no puede ver (se prueba a mano)

- **Los botones:** sin apretarlos, un botón abierto no se distingue de que no haya nada.
- **El buzzer:** su tipo y su volumen hay que escucharlos.
- **El LED de D8:** el pull-down de la placa lo tapa.
- **Los falsos contactos mecánicos:** con la placa quieta toda la noche pueden no aparecer. En la prueba final movemos cada cable mientras yo miro la consola.

Archivo: `08-plan-de-rearmado.md`
