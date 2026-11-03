- **Título original:** Pastiya — plano de armado y especificación técnica
- **Fecha:** 22/09/2026
- **Fuente:** https://claude.ai/artifact/L4wduzCQcSPRwiS54HGZgs (Claude Docs)
- **Por qué es histórico:** el pinout y el aviso por WhatsApp que describe quedaron superados.

---

# Pastiya — plano de armado y especificación técnica

2026-09-22 · @Guido Pola

## Resumen y alcance

Hay que armar y programar **Pastiya**, un pastillero de 7 compartimentos que avisa la hora de cada toma con alarma sonora, luz y pantalla, y que le manda un mensaje de WhatsApp al cuidador cuando la toma se confirma o cuando pasa sin confirmar. El aparato funciona con 3 pilas AA y duerme entre toma y toma.

El trabajo tiene tres partes: soldar el circuito, programar el firmware y montar el backend que habla con WhatsApp. Existe un firmware previo, probado en Wokwi, que sirve como base: cubre alarmas, confirmación, pantalla, configuración local y memoria, pero no tiene reloj real, ni ahorro de energía, ni conexión.

Fuera de alcance por ahora: el diseño 3D de la carcasa y el packaging.

## Lista de componentes

Todo se consigue en cualquier casa de electrónica, no hay nada de importación. En CABA la zona es Paraná y Perón, en el microcentro. La última columna es para no volver con el componente equivocado.

| Componente | Cant. | Cómo pedirlo en el mostrador | Ojo con |
| --- | --- | --- | --- |
| Placa ESP8266 | 1 | "Wemos D1 Mini", la placa chica de ESP8266 con USB micro | Que no te den un NodeMCU: es más grande y cambia todo el mapa de pines |
| Display | 1 | "LCD 16x2 con módulo I2C", o display 1602 con el adaptador de 4 patas atrás | Si viene sin el adaptador, pedir aparte "módulo I2C para LCD", el del chip PCF8574 |
| Buzzer | 1 | "Buzzer activo de 5 V", el que suena solo con que le llegue tensión | El pasivo no sirve. Y va manejado por el transistor, nunca directo al pin del ESP |
| Pulsadores | 3 | "Pulsadores de 6 por 6", los chiquitos de 4 patas para plaqueta, también llamados tact switch | Momentáneos, que no queden trabados al apretar |
| LED RGB | 1 | "LED RGB de 5 mm de cátodo común", el de 4 patas | Si te dan uno de ánodo común, avisar antes de comprarlo: cambian las conexiones y el código |
| Resistencias | 5 | "De 1/4 de watt: tres de 220 ohm, una de 100 K y una de 47 K" | 220 Ω es rojo, rojo y marrón. 100 kΩ es marrón, negro y amarillo. 47 kΩ es amarillo, violeta y naranja |
| Portapilas | 1 | "Portapila para 3 pilas AA con cable", mejor si tiene llave de encendido | Que sea de 3 y no de 4: con cuatro pilas son 6 V y es mucho para la placa |
| Pilas | 3 | Pilas AA alcalinas | Las de zinc-carbón duran muy poco |
| Plaqueta perforada | 1 | "Plaqueta perforada" o pertinax perforado, de 4x6 cm | Conviene una de 10x15 y cortarla, salen varias |
| Zócalo para la placa | 1 tira | "Tira de pines hembra de paso 2,54", header hembra | Se corta al largo del D1 Mini, 8 pines por lado |
| Cable | 1 | "Cable unipolar fino para plaqueta" | Un pedazo de cable de red sirve igual: trae 8 hilos de colores finitos |
| Termocontraíble | 1 | "Funda termocontraíble de 2 y 3 mm" |  |
| Transistor | 1 | Transistor NPN 2N2222, BC547 o S8050, el que tengan | Maneja el buzzer: un pin del ESP da 12 mA y el buzzer pide entre 20 y 30 |
| Resistencia de 1 kΩ | 1 | Resistencia de 1 K de 1/4 de watt | Marrón, negro y rojo. Va entre D0 y la base del transistor |

Herramientas que no van al costo por unidad: soldador de 40 W, estaño, multímetro, pinza de corte y un cable micro USB para programar.

## Mapa de pines y conexiones

El mapa cambió respecto del prototipo anterior: los botones pasan a pines que pueden despertar la placa desde el sleep, y el LED se conecta al revés. **No usar el mapa viejo.**

| Pin D1 Mini | GPIO | Va a | Nota |
| --- | --- | --- | --- |
| D1 | 5 | SCL del LCD | Bus I2C |
| D2 | 4 | SDA del LCD | Bus I2C |
| D7 | 13 | Botón CONFIRMAR (frente) | Despierta la placa |
| D3 | 0 | Botón DÍA (oculto) | Despierta la placa |
| D4 | 2 | Botón HORA (oculto) | Despierta la placa |
| D5 | 14 | LED RGB, ánodo rojo | Por resistencia de 220 Ω |
| D6 | 12 | LED RGB, ánodo verde | Por resistencia de 220 Ω |
| D8 | 15 | LED RGB, ánodo azul | Por resistencia de 220 Ω |
| D0 | 16 | Base del transistor del buzzer | Por resistencia de 1 kΩ |
| A0 | — | Punto medio del divisor de pilas | 100 kΩ arriba, 47 kΩ abajo |
| 5V | — | Positivo del portapilas y VCC del LCD | 4,5 V de las tres pilas |
| G | — | Riel de masa de la placa perforada | Un solo cable desde el riel |

### Lista de conexiones para soldar

Cada renglón es un cable. El riel de masa es una tira de la placa perforada donde llegan todas las masas; del riel sale **un solo** cable al pin G del D1 Mini.

**Alimentación**

1. Portapilas rojo → pin 5V del D1 Mini.
2. Portapilas negro → riel de masa.
3. Riel de masa → pin G del D1 Mini.

**Pantalla LCD (módulo I2C)**

4. LCD VCC → pin 5V del D1 Mini.
5. LCD GND → riel de masa.
6. LCD SDA → D2.
7. LCD SCL → D1.

**Botones**, los tres iguales: una pata al pin, la otra al riel de masa. No llevan resistencia porque el firmware usa el pull-up interno.

8. Botón CONFIRMAR → D7 y masa.
9. Botón DÍA → D3 y masa.
10. Botón HORA → D4 y masa.

**LED RGB de cátodo común**

11. Pata larga (cátodo común) → riel de masa.
12. Ánodo rojo → 220 Ω → D5.
13. Ánodo verde → 220 Ω → D6.
14. Ánodo azul → 220 Ω → D8.

**Buzzer con transistor.** El transistor tiene tres patas y la base siempre es la del medio. En el 2N2222 y el S8050, mirando la cara plana de frente, el colector queda a la izquierda y el emisor a la derecha; en el BC547 es al revés, así que conviene confirmarlo con el multímetro antes de soldar.

15. D0 → resistencia de 1 kΩ → base del transistor.
16. Emisor del transistor → riel de masa.
17. Colector del transistor → pata negativa del buzzer.
18. Pata positiva del buzzer → positivo del portapilas.

**Divisor para medir las pilas**

19. Positivo del portapilas → resistencia de 100 kΩ → nodo intermedio.
20. Nodo intermedio → pin A0.
21. Nodo intermedio → resistencia de 47 kΩ → riel de masa.

Quedan libres los pines TX y RX, que conviene no tocar: se usan para programar y para el monitor serie.

### Por qué los botones van en esos pines

D3, D4 y D8 son pines de arranque del ESP8266: si al encender quedan en el nivel equivocado, la placa no bootea o entra en modo de programación. Un botón con pull-up interno los deja en alto, que es justo lo que el chip necesita, así que los dos botones ocultos van en D3 y D4 sin problema. El LED, en cambio, los tiraría abajo, por eso va en D5, D6 y D8.

El botón de confirmar queda en D7, que no tiene ninguna restricción de arranque, porque es el que más se usa. **La única contra:** si alguien enciende el aparato con un botón oculto apretado, no arranca. Como van abajo de la tapa, no debería pasar.

El LED es de cátodo común, o sea que prende con el pin en alto y el firmware lo maneja con `analogWrite(pin, valor)` directo, sin invertir.

## Armado paso a paso

Conviene soldar por bloques y probar cada uno antes de seguir: si algo falla, se sabe exactamente qué fue lo último que se tocó.

**Antes de empezar, dos reglas.** Nunca conectar el USB con las pilas puestas: en el D1 Mini el pin 5V va al USB, y la tensión del cable entraría a las pilas alcalinas. Por eso conviene el portapilas con interruptor, apagado cada vez que se programa. Y todos los negativos van al riel de masa de la placa perforada, nunca varios cables al mismo pin del ESP.

1. **Preparar la placa perforada.** Elegir una fila entera como riel de masa y dejarle lugar al D1 Mini, a las tres resistencias del LED, a las dos del divisor, a la de 1 kΩ y al transistor.
2. **Montar el ESP.** Soldar la tira de pines hembra y enchufar el D1 Mini. Conectar el USB sin nada más y verificar que la luz de la placa prenda y que el IDE la reconozca.
3. **Riel de masa.** Soldar el puente del riel al pin G, y de ahí en adelante llevar todas las masas al riel.
4. **Pantalla.** Soldar VCC, GND, SDA y SCL. Probar con un sketch de escaneo I2C: tiene que aparecer la dirección 0x27, y si aparece 0x3F hay que anotarlo porque va en el firmware. Ajustar el contraste con el potenciómetro azul del backpack hasta que las letras se lean sin esfuerzo.
5. **Botones.** Soldar los tres, una pata al pin y la otra al riel. Probar con un sketch que imprima por monitor serie cuál se apretó. Ojo con los tact switch: las patas están unidas de a pares, así que hay que usar dos patas de lados opuestos.
6. **LED RGB.** La pata más larga es el cátodo común y va al riel de masa. Cada una de las otras tres lleva su resistencia de 220 Ω al pin que le toca. Probar los tres colores por separado: el LED prende cuando el pin queda en alto.
7. **Buzzer.** Soldar primero el transistor: D0 a la resistencia de 1 kΩ y de ahí a la base, emisor a masa y colector a la pata negativa del buzzer. La positiva del buzzer va al positivo del portapilas. Respetar la polaridad del buzzer, la pata larga es el positivo. Probar con `digitalWrite(D0, HIGH)` que suene continuo.
8. **Divisor de pilas.** Soldar la resistencia de 100 kΩ entre el positivo del portapilas y el nodo, y la de 47 kΩ entre el nodo y masa. Con las pilas nuevas, medir con el multímetro la tensión entre A0 y masa: tiene que dar alrededor de 1,3 V. **Anotar ese valor y la tensión real de las pilas**, que se usan para calibrar el firmware.
9. **Alivio de tensión.** Fijar los cables con termocontraíble y una gota de pegamento cerca del ESP, y dejar un poco de holgura en los del portapilas para poder abrir la carcasa sin tirar.
10. **Montaje final.** Pantalla y botón de confirmar al frente, los dos botones ocultos bajo la tapa, el LED visible desde afuera y el portapilas accesible sin desarmar nada.

Después del paso 8 el circuito está completo y se puede cargar el firmware.

## Alimentación y consumo

Tres pilas AA alcalinas dan 4,5 V nuevas y unos 2.000 mAh. Entran al pin 5V del D1 Mini y de ahí pasan por el regulador de la placa, que alimenta al ESP con 3,3 V. La pantalla se cuelga directo de los 4,5 V.
