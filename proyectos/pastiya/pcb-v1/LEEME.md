# PastiYa PCB v1: la placa impresa del pastillero

Esta es una placa de circuito impreso para reemplazar la plaqueta perforada con cables del pastillero que ya funciona (PB-TKW37M).

- Usa **los mismos componentes y el mismo mapa de pines**: el firmware que tenés cargado **no cambia en nada**.
- Todo es de agujero pasante (nada de piezas chiquitas de montaje superficial) y está rotulado en las dos caras.
- Mide **70 × 50 mm**, lo mismo que la plaqueta perforada de hoy (dice "PY-5CM*7CM"). Tiene 2 capas y 1,6 mm de espesor.

> Nada de esto está fabricado ni probado en la mano. El diseño pasó el control de reglas de KiCad (DRC) sin errores y un chequeo propio del cobre (ver `verificacion/verificacion.md`). Lo que no está medido figura como **(inferencia)**.

---

## 1. Qué hay en esta carpeta

| Carpeta / archivo | Qué es |
|---|---|
| `fabricacion/pastiya-pcb-v1-gerbers-jlcpcb.zip` | **El archivo para subir a JLCPCB.** Gerbers de 7 capas + 2 archivos de taladrado. |
| `fabricacion/gerbers/` | Lo mismo, sin comprimir. |
| `fabricacion/bom-lista-de-componentes.csv` | Lista de componentes en castellano (se abre con Excel o Google Sheets). |
| `fabricacion/bom-jlcpcb.csv`, `cpl-posiciones-jlcpcb.csv` | BOM y posiciones en el formato de JLCPCB. Solo sirven si algún día pedís la placa armada; para soldar vos no hacen falta. |
| `fabricacion/*-drl_map.pdf` | Mapa de los agujeros (referencia, no va a fábrica). |
| `esquema/pastiya-pcb-v1-esquema.pdf` (y `.svg`) | El esquema eléctrico. |
| `esquema/pastiya-pcb-v1.net` (y `.net.xml`) | La netlist exportada del esquema. |
| `imagenes/placa-arriba-render.png`, `placa-abajo-render.png` | Cómo se va a ver la placa (verde, pads estañados, serigrafía blanca). La de abajo está en espejo, como la ves al dar vuelta la placa para soldar. |
| `imagenes/serigrafia-superior.png`, `serigrafia-inferior.png` | Solo los rótulos y los pads. |
| `imagenes/pistas-sin-planos.png` | Las pistas sin los planos de masa (para ver el ruteo). |
| `imagenes/plano-de-armado-arriba.pdf` | Plano para imprimir y tener al lado mientras soldás. |
| `imagenes/esquema.png` | El esquema en imagen. |
| `verificacion/verificacion.md` | Chequeo propio: redes, cortos, separaciones, agujeros, tabla de pines. |
| `verificacion/drc.rpt` | Informe del DRC de KiCad 7. |
| `fuentes/` | El proyecto KiCad (`pastiya.kicad_pro`, `.kicad_sch`, `.kicad_pcb`) y los scripts que lo generan. |

---

## 2. El mapa de pines es el mismo de hoy

| Pin D1 mini | GPIO | Va a, en la placa | Igual que hoy |
|---|---|---|---|
| RST | — | J3 **CONFIRMAR** (a masa) y la huella de R3 (47 kΩ a D0, **no se monta**) | sí |
| D1 / D2 | 5 / 4 | J2 **LCD**: SCL / SDA | sí |
| D3 | 0 | R4 220 Ω → J6 **LED** verde | sí |
| D4 | 2 | R5 220 Ω → J6 **LED** azul | sí |
| D5 | 14 | **Buzzer** (directo o con transistor, lo elegís con JP1/JP2) y TP5 | sí (ALTO = suena) |
| D6 | 12 | J4 **DÍA** (a masa) | sí |
| D7 | 13 | J5 **HORA** (a masa) | sí |
| D8 | 15 | R6 1 kΩ → base de Q2 (2N2222A), que corta la masa del LCD | sí |
| A0 | ADC | Divisor 100 kΩ / 47 kΩ desde el riel de 5 V, y TP4 | sí |
| 5V / G / 3V3 | — | Riel de 5 V / plano de masa / TP2 | sí |
| RX / TX | 3 / 1 | Libres | sí |

El script de verificación compara cada pin contra la tabla del armado real (`CONTEXTO TOTAL/10`) y contra las constantes de `PastilleroFirmware/src/config.h` (I2C_SDA = 4, I2C_SCL = 5, BTN_DAY = 12, BTN_HOUR = 13, BUZZER = 14, LED_GREEN = 0, LED_BLUE = 2, LCD_POWER = 15). Todo coincide.

**Pines de arranque** (los que el ESP8266 lee al prender):
- **D8 (GPIO15) tiene que estar en BAJO.** Solo va a R6 → base de Q2 → emisor a masa. Ese camino lo puede bajar, nunca subir. Además, la D1 mini ya trae una resistencia de 10 kΩ de GPIO15 a masa. Queda igual que hoy.
- **D3 y D4 (GPIO0 y GPIO2) tienen que estar en ALTO.** Llevan lo mismo que hoy: el LED de cátodo común por 220 Ω (20 de 20 arranques medidos el 28/10). No se agregó nada en esas redes.
- **D5 (GPIO14)** no es pin de arranque. Con el transistor, R7 + R8 (1 kΩ + 10 kΩ) la mantienen en bajo mientras arranca.

---

## 3. Qué cambia respecto del armado de hoy

### 3.1 Diodo Schottky 1N5819 en el + de las pilas (D1)

**Para qué:**
- Si ponés el portapilas al revés, no pasa nada: el diodo no deja pasar la corriente.
- **El USB ya no puede meter corriente en las pilas alcalinas.** La "regla de oro" (nunca USB y pilas con la llave prendida) deja de ser peligrosa para las pilas. Igual te recomiendo seguir apagando la llave con el USB enchufado hasta comprobarlo en la placa nueva.

**Lo que cuesta:** el diodo "se come" unos 0,2 a 0,3 V (inferencia, según la hoja de datos típica; depende de la corriente). Con 3 pilas nuevas (4,5 V) al riel le llegan unos 4,25 V.

**Cómo afecta la lectura de pilas (A0).** El divisor sigue en el riel de 5 V, **después** del diodo. El firmware calcula unos 10,75 mV por cuenta y muestra la tensión del riel como si fuera la de las pilas:

| Pilas (pack) | Hoy (sin diodo) | Con diodo, sin calibrar | Con diodo + `cal` medido con pilas a 4,50 V |
|---|---|---|---|
| 4,80 V (1,60 V por pila) | 100 % | 93 % | 100 % |
| 4,50 V (1,50) | 90 % | 70 % | 90 % |
| 4,20 V (1,40) | 65 % | 40 % | 63 % |
| 3,90 V (1,30) | 35 % | 13 % (PILAS BAJAS) | 32 % |
| 3,75 V (1,25) | 20 % | 7 % | 17 % |

Calculado con la tabla del firmware (`core/battery.cpp`) y una caída de 0,25 V. Es una estimación: nada de esto está medido.

- **Sin calibrar:** el porcentaje marca unos 20 puntos de menos, y "PILAS BAJAS" aparece con media carga real. Es conservador: avisa antes de tiempo, nunca tarde.
- **"Enchufado" sigue andando.** El diodo está solo en el camino de las pilas. Con USB, A0 sigue leyendo unos 5,0 V (> 4,9 V, el umbral del firmware). A pilas, el riel nunca pasa de unos 4,7 V, así que hay **más** margen que hoy para no confundir pilas nuevas con el USB.

**Calibración (comando `cal` de la consola).** Lo puede hacer el Claude de la PC, por USB:
- `cal` guarda un solo factor (mV por cuenta) y no tiene corrección fija. Por eso no puede sacar exactamente una caída constante como la del diodo.
- **Opción A, sin multímetro (recomendada por ahora):** no calibrar y aceptar que el porcentaje marque de menos.
- **Opción B, con multímetro:** medir las 3 pilas juntas en J1 (llave prendida, USB desenchufado) y escribir `cal <mV medidos>`. Así el porcentaje queda bien, con 3 puntos de error o menos en todo el rango. Riesgo (inferencia): con pilas recién compradas (más de 1,63 V por pila) podría mostrar "Enchufado" un rato. `cal reset` vuelve al cálculo.
- **Opción C (cambio de firmware, NO hecho):** poner `adc::OFFSET_MV = 250` en `config.h` compensaría el diodo sin calibrar. Es un cambio de firmware: queda como sugerencia para el Claude de la PC, solo con tu OK.

**Otros efectos (inferencias):**
- Con las pilas casi gastadas (menos de 1,15 V por pila), al regulador le llega menos tensión. La duración útil baja un poco, del orden de un 5 %.
- El LCD también recibe unos 0,25 V menos. Con pilas muy bajas puede hacer falta girar un poco el potenciómetro de contraste.

### 3.2 Capacitor electrolítico de 470 µF / 10 V en el riel de 5 V (C1)

Ayuda en los picos de corriente del Wi-Fi, sobre todo a pilas. La pata larga es el **+** (el pad cuadrado). La franja del capacitor es el **−** (el lado sombreado del dibujo).

### 3.3 Llave deslizante en la placa (SW1)

- Es la llave de las pilas: **ON** del lado izquierdo, **OFF** del derecho. Cuál posición conecta depende del modelo: **probala** antes (inferencia).
- La huella acepta llaves de 3 patas de paso 2,0 mm (SS-12D00, C&K OS102011MS2QN1) **y** de paso 2,54 mm.
- Si preferís seguir usando la llave del portapilas, no pongas SW1. Uní con un alambrecito los agujeros **1 y 2** de SW1 (el de la izquierda y el del medio).

### 3.4 Transistor para el buzzer (Q1), con puentes para elegir (JP1 y JP2)

- **Hoy** el buzzer de 5 V va directo a D5 y recibe 3,3 V: suena más bajo de lo que podría.
- **Con el transistor**, D5 maneja Q1 (2N2222A) por R7 de 1 kΩ, y el buzzer se alimenta del riel de 5 V: suena más fuerte. La lógica es la misma (**D5 en ALTO = suena**), así que el firmware no cambia. R8 (10 kΩ) mantiene el transistor apagado mientras arranca; probablemente desaparece el pitido corto al prender (inferencia). D2 (1N4148) protege al transistor.
- **Cómo se elige:** hay 2 tiras de 3 pines, JP1 y JP2, cada una con un puente (jumper).
  - **Los 2 puentes en "D"** (pines 1-2) = **directo, como hoy**.
  - **Los 2 puentes en "T"** (pines 2-3) = **con transistor**.
  - Siempre los dos del mismo lado. Si quedan cruzados, el buzzer puede sonar sin parar (no rompe nada, pero se nota enseguida).
- **Arrancá con los 2 en "D"** para tener lo mismo que hoy. Después probá "T".

### 3.5 Resistencia de base del transistor del LCD (R6): 1 kΩ

El valor de la que tenés soldada nunca se anotó. Propongo **1 kΩ**:
- Corriente que sale de D8: (3,3 V − 0,7 V) / 1 kΩ ≈ **2,6 mA**. Un pin del ESP8266 da 12 mA cómodos.
- El LCD con su luz consume del orden de 20 a 30 mA (inferencia). Para que el transistor quede bien cerrado como llave conviene darle a la base al menos 1/10 de esa corriente (2 a 3 mA). Con 1 kΩ el LCD recibe casi toda la tensión.
- Con 10 kΩ (0,26 mA) el transistor quedaría a medias y el LCD podría verse apagado o débil. Con menos de 1 kΩ se gasta corriente de más sin ganar nada.

R7 (la base de Q1) también es de 1 kΩ, por la misma cuenta.

### 3.6 Conectores con traba (JST-XH)

- Cada cosa que hoy va soldada en punta de cable ahora se enchufa: pilas (J1), LCD (J2), CONFIRMAR (J3), DÍA (J4), HORA (J5), LED (J6) y buzzer con cable (J7).
- **Ojo:** el JST-XH es de paso **2,50 mm**, no 2,54. Las fichas Dupont de 2,54 entran pero no traban. Comprá fichas **JST-XH** ("XHP-2", "XHP-3", "XHP-4") **con cable ya armado**: crimpar los terminales sin la pinza especial es muy difícil. Después empalmás esos cables con los de tus botones, LED y buzzer (soldadura + termocontraíble).
- J2 (LCD) está en el mismo orden que el módulo I2C: **GND, VCC, SDA, SCL**. Un cable "JST-XH 4 vías a Dupont hembra 4 vías" va derecho.
- El **GND de J2 no es la masa común**: es la masa que corta Q2. No lo unas a otra masa, o el LCD no se apaga al dormir.
- J6 (LED): **AZ** (azul), **VE** (verde), **COM** (la pata larga, el cátodo común, a masa).

### 3.7 Zócalo para la D1 mini

- La D1 mini se enchufa en 2 tiras hembra de 8 pines, **con el USB hacia el borde izquierdo** (donde dice "<USB"). Enchufada al revés puede romperse. Los nombres de cada pin están impresos al lado de cada agujero, arriba y abajo de la placa.
- Debajo de la D1 mini van 5 resistencias acostadas (R1, R2, R4, R5 y R6) y la huella vacía de R3. Se sueldan **antes** de las tiras.
- Debajo de la antena (el extremo opuesto al USB) no hay cobre en ninguna cara, para no empeorar el Wi-Fi. Esta placa clon ya tiene la radio justa.

### 3.8 Puntos de prueba

Pads redondos rotulados: **5V** (TP1), **3V3** (TP2), **GND** (TP3), **A0** (TP4), **D5** (TP5). Sirven para medir con un multímetro si algún día tenés uno. No hace falta soldarles nada.

---

## 4. Lista de componentes

Lo marcado como "ya lo tenés" sale del armado de hoy. Detalle completo en `fabricacion/bom-lista-de-componentes.csv`.

| Cant. | Referencia | Componente | Estado |
|---|---|---|---|
| 1 | — | Placa PastiYa PCB v1 (JLCPCB fabrica mínimo 5) | comprar |
| 1 | U1 | Wemos D1 mini (ESP8266, clon CH340) | ya la tenés (ver decisión 1) |
| 2 | U1 | Tira hembra 1×8 paso 2,54 mm (zócalo) | comprar |
| 1 | D1 | Diodo Schottky **1N5819** | comprar |
| 1 | C1 | Capacitor electrolítico **470 µF 10 V** (sirve 16 V), radial de 8 mm de diámetro, paso 3,5 mm | comprar |
| 1 | SW1 | Llave deslizante 3 patas (SS-12D00 o similar) | comprar (opcional) |
| 1 | R1 | Resistencia 100 kΩ 1/4 W (marrón-negro-amarillo) | ya la tenés |
| 1 | R2 | Resistencia 47 kΩ 1/4 W (amarillo-violeta-naranja) | ya la tenés |
| 0 | R3 | 47 kΩ D0-RST: **NO MONTAR** | — |
| 2 | R4, R5 | Resistencia 220 Ω 1/4 W (rojo-rojo-marrón) | ya las tenés |
| 2 | R6, R7 | Resistencia 1 kΩ 1/4 W (marrón-negro-rojo) | comprar |
| 1 | R8 | Resistencia 10 kΩ 1/4 W (marrón-negro-naranja) | comprar |
| 2 | Q1, Q2 | Transistor NPN **2N2222A** TO-92 (patas E-B-C) | 1 ya lo tenés, comprar 1 |
| 1 | D2 | Diodo **1N4148** | comprar |
| 2 | JP1, JP2 | Tira macho 1×3 paso 2,54 mm | comprar |
| 2 | JP1, JP2 | Jumper (puente) paso 2,54 mm | comprar |
| 5 | J1, J3, J4, J5, J7 | Conector JST-XH 2 vías vertical para placa (B2B-XH-A) | comprar |
| 1 | J6 | Conector JST-XH 3 vías vertical (B3B-XH-A) | comprar |
| 1 | J2 | Conector JST-XH 4 vías vertical (B4B-XH-A) | comprar |
| 5 + 1 + 1 | — | Ficha JST-XH 2, 3 y 4 vías **con cable armado** | comprar |
| 1 | BZ1 o J7 | Buzzer activo 5 V de 12 mm | ya lo tenés |
| 1 | — | LCD 16×2 con módulo I2C | ya lo tenés |
| 1 | — | LED RGB de cátodo común | ya lo tenés |
| 3 | — | Pulsadores | ya los tenés |
| 1 | — | Portapilas 3 × AA | ya lo tenés |
| 4 | H1-H4 | Tornillo M3 + separador | comprar (según la bandeja) |

Conviene comprar un par de repuestos de lo más barato (resistencias, 1N4148, 2N2222A, tiras).

---

## 5. Orden de soldado (para principiante)

La regla: **de lo más bajo a lo más alto**, así la placa apoya derecha en la mesa cuando la das vuelta. Las reglas de seguridad de `CONTEXTO TOTAL/02-HARDWARE`, sección 4.1, siguen valiendo:
- soldador en su soporte;
- **nunca** soldar con el USB enchufado;
- **sin pilas** puestas mientras soldás;
- anteojos al cortar patas.

Antes de empezar, revisá la placa a contraluz y compará cada pieza con `imagenes/placa-arriba-render.png`. Los componentes van del lado de arriba (el que dice "PastiYa PCB v1") y se sueldan del lado de abajo (dice "lado de soldar").

1. **Resistencias, todas acostadas.** Doblá las patas a 7,6 mm, metelas, dalas vuelta, soldá y cortá. Empezá por las de **abajo de la D1 mini**: R1 100k, R2 47k, R4 220, R5 220, R6 1k. **R3 no va.** Después R7 1k y R8 10k. Las resistencias no tienen polaridad, pero fijate bien los colores.
2. **Diodos.**
   - **D1 1N5819**: la **franja** del diodo va del lado de la **K** y del pad **cuadrado**, igual que el dibujo.
   - **D2 1N4148**: lo mismo, la franja hacia la marca del dibujo (y la K).
   - **Un diodo al revés = la placa no prende (D1) o no protege (D2).**
3. **Transistores Q1 y Q2 (2N2222A).** La cara plana va como el dibujo y las patas siguen el orden **E-B-C** que está impreso. Dejalos 3 a 5 mm separados de la placa; no los aprietes al fondo.
   - Si usás un **BC337** en vez de 2N2222A para Q1: el BC337 tiene las patas al revés (C-B-E), así que va **girado** (cara plana hacia el otro lado). La pata del medio siempre es la B.
   - Algunos 2N2222A vienen con otro orden de patas: si tenés la hoja de datos del tuyo, confirmalo **(a verificar)**.
4. **Tiras macho JP1 y JP2** (la parte corta de los pines va en la placa).
5. **Zócalo de la D1 mini.**
   - Para que las 2 tiras hembra queden derechas y paralelas, enchufales una tira macho suelta (o la propia D1 mini, **sin USB ni pilas**).
   - Soldá primero **un pin de cada punta**, mirá que estén derechas, y después el resto.
   - No calientes más de 3 segundos cada pin.
6. **Llave SW1** (o el puente 1-2, ver 3.3).
7. **Conectores JST-XH (J1 a J7).** El dibujo de la serigrafía muestra para qué lado va la pared con ranuras: ponelos igual. Apretalos contra la placa mientras soldás el primer pin.
8. **C1 (470 µF):** pata larga en el **+** (pad cuadrado). Si la tapa queda baja, lo podés acostar doblando las patas.
9. **Buzzer BZ1**, solo si va en la placa (si no, usá J7 con cable). La pata larga es el **+**.
10. **Puentes JP1 y JP2 en "D"** (como hoy).
11. **Revisión sin enchufar nada.** Fotos con zoom de cada soldadura (las dos caras): no puede haber estaño uniendo pads vecinos. Mirá especialmente las tiras de la D1 mini y los transistores.
12. **Prueba por pasos con el Claude de la PC**, por la consola, como en `CONTEXTO TOTAL/02-HARDWARE`, sección 4.3:
    - D1 mini enchufada **con el USB hacia el borde izquierdo**;
    - solo USB, llave **OFF**;
    - `help` → arranque y LCD → botones DÍA y HORA → CONFIRMAR → `ring` (LED azul y buzzer) → `batt` → probar a pilas.
    - Recién después, el modo "T" del buzzer.

---

## 6. Cómo pedirla en JLCPCB

Es una compra: **solo con tu OK** (regla del proyecto). Los pasos:

1. Entrá a jlcpcb.com → **Order now** → **Add gerber file** → subí `fabricacion/pastiya-pcb-v1-gerbers-jlcpcb.zip`.
2. Tiene que detectar **2 layers** y **70 × 50 mm**, y mostrar la placa con sus rótulos.
3. Opciones recomendadas:

| Opción | Valor |
|---|---|
| Base Material | FR-4 |
| Layers | 2 |
| PCB Qty | 5 (es el mínimo) |
| Different Design | 1 |
| Delivery Format | Single PCB |
| PCB Thickness | **1.6 mm** |
| PCB Color | **Verde** (el más barato y el que sale más rápido; los otros colores pueden tardar más) |
| Silkscreen | White |
| Surface Finish | **LeadFree HASL** (sin plomo; es más sano para soldar en casa) |
| Outer Copper Weight | 1 oz |
| Via Covering | Tented (no hay vías, da igual) |
| Board Outline Tolerance | ±0.2 mm (regular) |
| Confirm Production file | No |
| Remove Order Number | Si querés que no imprima su número de pedido, elegí la opción que lo saca (puede costar un poco más). Si no, lo imprime chiquito en algún lugar libre. |
| Flying Probe Test | Fully Test |
| Gold Fingers / Castellated Holes / Edge Plating | No |
| PCB Assembly | **No** (la soldás vos) |
| Stencil | **No** (no hay piezas de montaje superficial) |

4. Agregá al carrito y elegí el envío. El costo del envío a Argentina y de la aduana (courier o puerta a puerta) **no está verificado**: miralo antes de pagar.

---

## 7. Decisiones que te dejo a vos

1. **¿Qué D1 mini va en la placa nueva?** La de hoy está **soldada** debajo de la plaqueta perforada. Desoldar 16 pines sin dañarla es difícil para un principiante.
   - **Opción a:** comprar una D1 mini nueva con sus tiras. Hay que cargarle el firmware con `herramientas\cargar-firmware.ps1` y volver a darla de alta en el servidor, o copiarle la memoria entera de la vieja. Lo decide el Claude de la PC con vos.
   - **Opción b:** que alguien con experiencia desuelde la de hoy. Así queda exactamente el mismo chip, con su firmware, su Wi-Fi y su alta.
2. **Buzzer:** en la placa (BZ1, si la tapa tiene rejilla encima) o con cable (J7). Va en uno solo. Y modo **D** (como hoy) o **T** (más fuerte).
3. **Llave:** SW1 en la placa o seguir con la del portapilas (puente 1-2).
4. **Calibrar las pilas o no** (opciones A, B y C del punto 3.1).
5. **Tamaño y agujeros:** 70 × 50 mm con 4 agujeros M3 a 3,5 mm de cada borde. Se cambia en `fuentes/diseno.py` (`BOARD_W`, `BOARD_H`, `HOLE_INSET`) si la bandeja lo pide.
6. **Zócalo normal o de perfil bajo** para la D1 mini (ver riesgos).
7. **Color de la placa y cantidad.**

---

## 8. Riesgos y cosas sin verificar

- **Las medidas de la bandeja no están medidas.** La placa mide lo mismo que la plaqueta de hoy, pero no sé si la bandeja tiene agujeros, ni dónde. Los agujeros de esquina son una suposición. Si no coinciden, se puede fijar con separadores autoadhesivos o cinta doble faz, o mover los agujeros en el diseño.
- **Altura de la D1 mini en el zócalo (inferencia).** Zócalo hembra (unos 8,5 mm) + separador de plástico de las patas macho (unos 2,5 mm) + la D1 mini y su blindaje: queda del orden de **15 mm** sobre la placa. Hoy la D1 mini va soldada abajo de la plaqueta, así que la pila de alturas cambia. **Medí la tapa antes de pedir.** Si no entra: zócalo de perfil bajo o, como último recurso, soldar la D1 mini directo.
- **Otras alturas:** C1 mide unos 12 mm de alto (se puede acostar), el buzzer 9,5 mm y los JST unos 7 mm más la ficha (inferencias).
- **El USB queda en el borde izquierdo, levantado** a la altura de la D1 mini: el agujero de la caja tiene que coincidir.
- **El Wi-Fi:** no pongas tornillos, cables ni metal pegados al extremo de la antena.
- **Las huellas son las estándar de KiCad**, pero cada repuesto puede variar:
  - el buzzer de 12 mm tiene patas a 7,6 mm (algunos vienen a 6,5 mm: se doblan apenas);
  - el capacitor de 6,3 mm de diámetro tiene patas a 2,5 mm (se abren un poco);
  - la llave tiene una huella universal (inferencia: comprobala con la que compres).
- **2N2222A:** el orden E-B-C es el más común en TO-92, pero no es universal **(a verificar)**.
- **El diodo** baja un poco la duración de las pilas y la tensión del LCD (inferencia, punto 3.1).
- **Si la placa funciona a pilas con el cable USB conectado a una PC apagada**, puede pasar un poco de corriente hacia la PC. Depende de si este clon trae diodo en el USB (inferencia, a verificar). Desenchufá el cable cuando no lo uses.
- **Lo verificado es el diseño, no una placa real:**
  - DRC de KiCad sin errores;
  - todas las redes conectadas, sin cortos, separación mínima 0,27 mm;
  - esquema igual al PCB;
  - pines iguales al firmware.

  Falta armar una y probarla.

---

## 9. Cómo abrir y modificar el diseño

- Abrí `fuentes/pastiya.kicad_pro` con **KiCad 7 o más nuevo**. Las dos huellas propias están en `fuentes/PastiYa.pretty`, registrada en `fuentes/fp-lib-table`.
- Todo sale de `fuentes/diseno.py` (componentes, redes y ubicación). Para regenerarlo todo, en Linux con KiCad 7: `fuentes/construir.sh`. Hace esto, en este orden:

| Paso | Script | Qué hace |
|---|---|---|
| 1 | `gen_footprints.py` | Huellas propias |
| 2 | `gen_sch.py` | Esquema |
| 3 | `gen_pcb.py` + `router.py` | Ubicación y ruteo automático propio, todo en la capa de arriba |
| 4 | `finish.py` + `labels.py` | Serigrafía y planos de masa |
| 5 | `drc.py` | DRC de KiCad |
| 6 | `verificar.py` | Chequeo propio |
| 7 | `exportar.py` | Gerbers, BOM, esquema e imágenes |

- Si editás la placa a mano en KiCad, no vuelvas a correr `construir.sh`: pisaría tus cambios.

---

## 10. Pendientes (para vos y para el Claude de la PC)

- [ ] Medir la bandeja y la tapa (largo, ancho, alto libre, dónde va el USB) y ajustar `diseno.py` si hace falta.
- [ ] Decidir qué D1 mini va (punto 7.1).
- [ ] Confirmar de dónde sale hoy el VCC del LCD (la placa lo toma de 5 V, como dice el plano) y el valor de la resistencia de base que tenés soldada.
- [ ] Comprar lo marcado "comprar" y pedir las placas, **con tu OK**.
- [ ] Si se adopta la placa, dejar un ADR de hardware en `PastilleroFirmware/docs/decisions` (agrega diodo, capacitor, llave y transistor del buzzer, sin cambiar pines). Lo hace el Claude de la PC.
- [ ] Optativo, con tu OK: compensar la caída del diodo en el firmware (`adc::OFFSET_MV`) o calibrar con `cal` cuando haya multímetro.
