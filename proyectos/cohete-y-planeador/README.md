# Cohete de 3 etapas y planeador C3b

Proyecto personal de Adriel Rocha, estudiante de primer año de Ingeniería Mecánica. Se trabaja los sábados a la tarde-noche y Claude no ejecuta nada que no se le pida.

**Estado al 03/11/2026:** el cohete y las certificaciones quedan en pausa. Primero se hace el planeador, con el mínimo gasto posible: Adriel no tiene equipo de drones y va a comprar una impresora 3D en unos meses.

## Pedidos

| Fecha | Pedido | Estado | Dónde quedó |
| --- | --- | --- | --- |
| Antes del 03/11 | Definir el proyecto, el marco legal y cómo arrancar | Hecho | Resumen de abajo |
| Antes del 03/11 | Diseñar el planeador en tres rondas | Hecho: se eligió el C3b | [Planos de las tres rondas](https://claude.ai/artifact/NZJNNUSyUcocnxCrkwQZpx) y [doc de diseño v0](https://claude.ai/artifact/Q9DP64HUJcArowYWFRteBu) |
| 03/11 | Empezar por el planeador, con presupuesto de estudiante | Hecho | Plan de gasto mínimo, abajo |
| 03/11 | Comparar impresoras 3D, también para el planeador | Hecho | [compartido/impresoras-3d](../compartido/impresoras-3d/README.md) |
| 08/11 | Diseño del planeador escuela para lanzar a mano o con gomera: forma y medidas con el porqué, tres opciones de construcción, materiales y precios en Argentina, instrucciones de armado, centrado y primeros vuelos, y una calculadora | Hecho | [2026-11-08-diseno-planeador.md](2026-11-08-diseno-planeador.md) y [calculo_planeador.py](calculo_planeador.py) |

## El proyecto

- **Cohete de 3 etapas:**
  - la etapa 1 lo aleja de zonas pobladas sin subir mucho;
  - la etapa 2 lo sube mucho más;
  - la etapa 3 es un planeador tipo Space Shuttle con cámara.
- **Recuperación:** todas las partes se recuperan en una zona definida, y se documenta todo: armado, ensayos, lanzamiento y aterrizaje.
- **Medidas:** el cohete mide 2 m y el planeador algo más de 1,5 m. Se lanza en la provincia de Buenos Aires.
- **Sin definir:** altura, materiales, presupuesto y lugar exacto.
- **Queda abierto:** un prompt habla de dos boosters laterales en la etapa 1 y otro de un solo booster principal.

## Marco legal (orientativo)

- **Propelente:** el Decreto 445/2025 transformó la ANMaC en el RENAR, que fiscaliza la Ley de Armas y Explosivos 20.429. Hacer propelente sin habilitación es ilegal: la química del propelente va por el club.
- **Espacio aéreo:** la vieja Parte 101 de las RAAC, que incluía los cohetes de aficionados, ahora es la Parte 32. Un planeador con controlador de vuelo puede entrar además en las reglas de drones (RAAC 100 y 101).
- **Campo de lanzamiento:** el código de ACEMA pide la base a 450 m o más de cualquier vivienda, viento menor a 30 km/h y ningún avión a la vista.

## ACEMA

- Lo que conviene es asociarse, certificar y volar en sus jornadas.
- **Planes:** Comunidad es gratis pero no incluye vuelos. Socio Activo se paga por año y habilita vuelos y certificaciones Tripoli.
- **Certificaciones:** L1 con motores H a I, L2 con J a L. La L3 figura como no disponible en Argentina, así que el cohete entero quedaría por debajo de 5120 N·s; hay que confirmarlo con ellos.
- Para certificar hay que volar en una jornada oficial: las jornadas son los ensayos con motor.
- El mail con 6 preguntas quedó redactado pero no enviado. El contacto está en el pie de acema.com.ar/asociate.

**Hoja de ruta:** un cohete V0 de una etapa con altímetro, después un V1 con doble despliegue y GPS, después un V2 de dos etapas. El planeador se desarrolla en paralelo y al final se integra todo.

## Planeador C3b, cifras clave

- **Cómo se llegó:** ronda 1, se eligió el híbrido; ronda 2, otra idea del dueño; ronda 3, se descartó el ala alta en T por riesgo de pérdida profunda y se eligió el C3b. Un solo avión de 1,5 m, montado por la panza al booster de la etapa 2, con un motor eléctrico en un pod desmontable solo para las pruebas.
- **Medidas:** 1,50 m de largo y 1,20 m de envergadura. Pesa 1,6 kg para el lanzamiento y 1,8 kg con el pod.
- **Alas:** delta con extensión adelantada de 0,47 m², perfil NACA 0009; ala trasera en V a 40° de 0,19 m², NACA 0008, a −1,5° respecto del delta; timones en las puntas que hacen de aerofreno, sin deriva central.
- **Equilibrio:** punto neutro a 929 mm de la nariz; centro de gravedad a 850 mm, con un rango de 820 a 880 mm.
- **Velocidades:** entra en pérdida a 28 km/h, aterriza a 36-40 km/h, mejor planeo 8 a 1 a 42 km/h (para planificar, 7 a 1: 2,1 km desde 300 m), en picada no pasa de unos 180 km/h.
- **Estructura:** núcleo de XPS, larguero de carbono y piel de fibra de vidrio. Anclajes pasivos en x 500 y x 1050 mm; la liberación va en el booster.
- **Electrónica:** controlador con ArduPlane, GPS, tubo pitot, radio ExpressLRS, cámara HD y LiPo 3S de 2200 mAh. Un cable que se corta en la separación avisa el cambio de fase.
- **Pod de motor:** brushless de unos 1000 kV, hélice plegable 9×6 y variador de 40 A; unos 200 g, sin mover el centro de gravedad.
- **Masas:** las piezas suman 1395 g y quedan 205 g de reserva.
- **Fases de vuelo:** ascenso trabado, separación, salida automática con cuarto de loop y medio tonel, planeo hasta la zona y aterrizaje manual de panza.
- **Lo que le exige al cohete:** con el planeador montado no puede pasar de 100 m/s, y la separación tiene que ser entre 30 y 45 m/s.

## Plan de gasto mínimo para el planeador (03/11)

1. **Gratis, ya:** PicaSim, un simulador de aeromodelismo gratuito que anda en la tablet con control táctil, para empezar a entender el ala fija.
2. **Casi gratis:** una maqueta del C3b a escala 1:3, de unos 50 cm, en cartón pluma o bandejas de telgopor, para lanzar a mano. Se equilibra con plastilina hasta el centro de gravedad del diseño, sin electrónica.
3. **Primera compra real: la radio,** porque sirve también para el simulador en la PC.
4. **Cuando llegue la impresora:** se vuelve a evaluar el fuselaje en LW-PLA.

## Pendientes

- [ ] Mandar el mail a ACEMA.
- [ ] Decidir si la etapa 1 lleva uno o dos boosters, y confirmar los límites de velocidad.
- [ ] Elegir el fuselaje: LW-PLA impreso o XPS con fibra.
- [ ] Pasar el diseño a CAD.
- [ ] Lista de compras con precios en Argentina.
- [ ] Diseñar el gancho de liberación del lado del booster.
- [ ] Programar las mezclas del aerofreno y la maniobra de salida.
- [ ] Revisar qué regla de ANAC aplica al planeador.
- [ ] Practicar ala fija en un simulador.
- [ ] Planos de la maqueta 1:3 para imprimir en hojas A4.

## Archivos

- `2026-11-08-diseno-planeador.md`: diseño del planeador escuela (800 mm, lanzado a mano o con gomera), tres opciones de construcción, lista de compra con precios estimados en Argentina e instrucciones de armado, centrado y vuelo. Marca qué quedó verificado y qué no.
- `calculo_planeador.py`: calculadora sin dependencias. `python3 calculo_planeador.py` imprime el diseño recomendado; `--probar` corre sus pruebas.
