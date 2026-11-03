# Manual de armado (original)

Texto extraído del PDF original con `pdftotext`. Al extraerlo se perdieron los símbolos Ω y algunos guiones, que repuse a mano; el resto está sin retocar. Los números de línea son los que citan los informes como `manual:N`. Las tablas quedan alineadas con espacios: en el celu se desliza de costado.

```
Untitled

Pastiya -- manual de armado

 Sep 30, 2026 · @ Guido Pola
Pastillero inteligente sobre Wemos D1 Mini V3 (ESP8266, chip USB CH340C), con pantalla
LCD, tres pulsadores, LED bicolor, buzzer y 3 pilas AA. Este documento es solo el armado:
qué va en cada pin, en qué orden soldar y qué probar en cada paso.

Tabla de pines

Los nombres D1, D2, D3... son los de la serigrafía de la V3. Si la placa es una V4, imprime
números de GPIO en vez de D0–D8: en ese caso usá la columna GPIO.

Pin GPIO Va a                 Cuidado

D1 5      LCD -- SCL          --

D2 4      LCD -- SDA          --

D3 0      Botón CONFIRMAR Si queda apretado al encender, la placa no arranca

D4 2      LED rojo            Destella solo al encender: es normal, no está fallado

D5 14     Buzzer              --

D6 12     Botón DÍA (oculto)  --

D7 13     Botón HORA (oculto) --

D8 15     LED verde           La resistencia del LED lo mantiene bajo al arrancar,
                              que es justo lo que necesita

D0 16     Puente a RST        Hay que sacarlo para programar

A0 --     Divisor de pilas    Admite hasta 3,2 V

El puente D0 – RST

Es el cable que hace que el pastillero se despierte solo. Sin él la placa no se despierta
más: el reset por tiempo del deep sleep sale por D0 y tiene que llegar a RST.

En el medio va una resistencia de 470 Ω, no cable pelado. Cuando D0 está en alto y algo
más tira RST a masa -- el botón de reset, o el chip USB cuando el IDE resetea la placa para
programar -- son dos salidas peleándose. La resistencia limita esa corriente y sigue
dejando que D0 resetee el chip.

                                                              Page 1 of 5
Untitled

Armalo sobre un jumper de dos pines, no cable fijo: se saca para programar, se pone para
usar. Es el detalle que más tiempo ahorra después.
La placa trae además un pad marcado SLEEP en el dorso que une D0 con RST de fábrica.
No lo sueldes: soldado no se puede sacar para programar, y ese camino no pasa por la
resistencia.

El divisor de pilas

  Pilas (+) ---[ 100 kΩ ]---+---[ 27 kΩ ]--- GND
                                                  |
                                                  +--- A0

Con 3 pilas nuevas (4,5 V) el pin A0 recibe unos 0,96 V, bien dentro de lo que admite. Los
dos valores de resistencia no son críticos: lo que importa es la relación. Lo que sí hay que
hacer es calibrar la lectura con el multímetro, porque la tolerancia de las resistencias y la
del conversor se suman.
Eso está en el paso de pruebas.

Diagrama

conexiones · qué va en cada pin de la D1 Mini

Todo lo que no aparece en el diagrama va a masa: los dos LED (cada uno con su resistencia
de 220 Ω en serie), los tres botones, el negativo del buzzer y el negativo del portapilas.

                                                                                                                                                                                                                                              Page 2 of 5
Untitled

Los botones se conectan entre el pin y masa, sin resistencia. El código usa las
resistencias internas de la placa ( INPUT_PULLUP ), así que no hace falta agregar nada.

Armado paso a paso

La regla que más tiempo ahorra: probá cada componente antes de soldar el siguiente. Si
soldás los diez y después no anda, no tenés forma de saber cuál falla.

1. La placa sola

Antes de tocar nada, conectala por USB y cargále el ejemplo Blink. Si el LED de la placa
parpadea, el micro y el cable andan.
Si el IDE no la reconoce, falta el driver del conversor USB (CH340C).

2. El LCD en protoboard

Conectalo con cuatro cables sueltos: VCC a 5V, GND a GND, SCL a D1, SDA a D2.
Cargá primero un escáner I2C, no el programa del pastillero. Te va a decir la dirección del
módulo: casi siempre 0x27, a veces 0x3F. Si es 0x3F, cambiala en esta línea del código:

  LiquidCrystal_I2C lcd(0x27, 16, 2);

Si la pantalla enciende pero no se ve nada, girá el potenciómetro azul del módulo I2C: es el
contraste y suele venir al fondo.

3. El divisor de pilas

Armalo en protoboard con las dos resistencias. Con las pilas puestas, medí con el
multímetro:

    Entre los bornes del portapilas: tenés que leer unos 4,5 V
    Entre A0 y masa: tenés que leer alrededor de 0,96 V
Si el segundo valor da más de 3 V, no lo conectes a la placa: revisá el armado antes de
quemar el pin.
Anotá los dos números, los vas a usar para calibrar.

4. El resto en protoboard

Uno por uno, en este orden, probando cada uno antes de pasar al siguiente:
 1. Buzzer a D5 y masa -- que suene
 2. LED rojo a D4 con su resistencia de 220 Ω a masa

                                                                                                                                                                                                                                              Page 3 of 5
Untitled

 3. LED verde a D8 con su resistencia de 220 Ω a masa
 4. Botón CONFIRMAR entre D3 y masa
 5. Botón DÍA entre D6 y masa
 6. Botón HORA entre D7 y masa
Recién cuando los seis respondan, pasá a soldar.

5. Soldadura en la perfboard

Primero las tiras de pines hembra donde va a entrar la D1 Mini. Soldá dos pines opuestos,
chequeá que quede derecha, y recién ahí el resto.
Después, en este orden:
 1. Las cuatro resistencias (dos de LED, dos del divisor)
 2. Los cables de masa -- conviene una línea común a lo largo de la placa
 3. Los cables a los componentes que van montados en la carcasa (LCD, botones, LED,

    buzzer): dejalos largos, unos 15 cm. Los cortás cuando sepas dónde queda cada cosa
 4. Los cables del portapilas
Todavía no pongas el puente D0 – RST.

6. Cargar el programa

Con el puente sacado, conectá el USB y cargá el código.
Probá todo el ciclo con la placa alimentada por USB: que dispare la alarma, que el botón
confirme, que el modo configuración entre y guarde.

7. El puente y las pilas

Recién ahora poné el jumper D0 – RST con la resistencia de 470 Ω en serie, desconectá el
USB y alimentalo con las pilas.
Si arranca y se duerme bien, el armado electrónico está listo.

8. Montaje en la carcasa

Primero los componentes que se ven desde afuera -- LCD, botón grande, LED, buzzer -- y
después la perfboard.
Al atornillar el botón de CONFIRMAR, chequeá que no quede presionado por la carcasa.
Está en D3 (GPIO0): si queda apretado, la placa no arranca nunca y vas a pensar que se
rompió.
Dejá accesible el micro-USB de la placa, para poder reprogramar sin desarmar.

                                                                                                                                                                                                                                              Page 4 of 5
Untitled

Pruebas antes de cerrar la carcasa

Funcionamiento

Qué probar                Qué tiene que pasar

Encender con pilas        Arranca, muestra la pantalla de inicio

Esperar una alarma        Buzzer suena, LED rojo parpadea, pantalla muestra
                          el compartimento

Apretar CONFIRMAR         Se apaga todo y queda registrada la toma

Dejar pasar la alarma sin confirmar Se apaga sola y queda como "sin confirmar"

Dos botones ocultos, 3 s  Entra en configuración

Cargar una toma y salir guardando Al reiniciar, la toma sigue cargada

Dejar 60 s sin tocar en configuración Sale solo, sin guardar

                                                                                Page 5 of 5
```

Archivo: `manual-armado.txt`
