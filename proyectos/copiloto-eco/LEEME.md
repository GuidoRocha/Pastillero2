# Copiloto eco: el auto te dice cuándo cambiar y cuándo aflojar

Para Adriel, 08/11/2026. Es la idea anotada en [ideas](../ideas/README.md): una computadora conectada al puerto OBD-II del auto que lee revoluciones, velocidad y acelerador y te avisa por voz cuándo pasar el cambio, cuándo acelerás de más y cuándo apagar el motor. **Solo lectura**: el programa nunca escribe en la computadora del auto, no toca frenos ni dirección, y el que decide es el que maneja.

## Qué hay en esta carpeta

| Archivo | Qué hace |
| --- | --- |
| `copiloto.py` | El programa. Lee el auto (o el simulador), aplica las reglas, habla, y al final guarda el viaje y un resumen con nota |
| `reglas.yaml` | Los umbrales (revoluciones para subir y bajar cambio, aceleración brusca, ralentí) y las frases. Se cambian sin tocar código |
| `simulador.py` | Un auto de mentira con dos perfiles de conductor, "eficiente" y "brusco", para probar todo sin salir a la calle |
| `test_copiloto.py` | Ocho pruebas de las reglas y del resumen; corren en segundos sin hardware |
| `viajes/` | Se crea sola: un `.csv` con las lecturas de cada viaje y un `.resumen.json` |
| `esp32/` | La versión en hardware: ESP32 en el USB de la radio + ELM327 Bluetooth + tira de 8 LEDs + buzzer + app del celular con voz, con cinco modos (ECO a CARRERA). Ver [esp32/LEEME.md](esp32/LEEME.md) |

## Probarlo ya, sin auto

```
pip install pyyaml
python copiloto.py --sim brusco --sin-voz --rapido
python copiloto.py --sim eficiente --sin-voz --rapido
python test_copiloto.py
```

Vas a ver los avisos en pantalla y, al final, el resumen: minutos, kilómetros, litros estimados, litros cada 100 km, porcentaje del tiempo en revoluciones altas y en ralentí, cuántos avisos de cada tipo, y una nota de 0 a 100. El perfil brusco saca peor nota que el eficiente: esa diferencia es lo que el copiloto te va a mostrar de tu propia forma de manejar.

## Con el auto de verdad

1. **Primero, una tarde con el celular.** Comprá un adaptador ELM327 (pedí "v1.5" con chip real; los clones "v2.1" fallan en muchos autos; Bluetooth si lo vas a usar con el celular, USB si con una notebook). Instalá la app gratis Car Scanner y confirmá qué datos da tu auto: revoluciones, velocidad, acelerador, carga, temperatura y caudal de aire (MAF). Si no da MAF, el consumo se estima peor; el resto anda igual.
2. **Después, la notebook en el auto.** `pip install obd pyyaml` y `python copiloto.py --obd COM3` (en Windows el puerto aparece en el Administrador de dispositivos; con Bluetooth hay que emparejar el ELM327 y usar el puerto serie que crea). En Linux es `/dev/ttyUSB0` o `/dev/rfcomm0`.
3. **Voz.** Si están los dos archivos del modelo Kokoro (`kokoro-v1.0.int8.onnx` y `voices-v1.0.bin`, los mismos de la carpeta de videos) en esta carpeta o en la variable `KOKORO_DIR`, y tenés `pip install kokoro-onnx sounddevice`, habla en castellano con la voz `em_alex`. Si no, escribe los avisos en pantalla: igual sirve con alguien de acompañante leyéndolos, y el registro queda.
4. **Ajuste.** Con tres o cuatro viajes, mirá el `.csv`: a qué revoluciones cambiás de verdad y a cuáles el auto tironea, y corregí `rpm_subir_cambio` y `rpm_bajar_cambio` en `reglas.yaml`. Los valores iniciales (2.500 y 1.200 en nafta, 2.000 y 1.000 en diésel) son los de las guías de conducción eficiente, no los de tu auto. Decime marca, modelo, año y combustible y los ajusto yo.
5. **Hardware fijo, después.** Si querés dejarlo en el auto sin notebook: una Raspberry Pi Zero 2 W con un parlante USB y el ELM327 por USB corre este mismo programa al prender el contacto. La otra opción, ya escrita, es el "pendrive" con ESP32 de la carpeta [esp32/](esp32/LEEME.md): luz de cambio con LEDs, buzzer y la voz desde el celular.

## Las reglas que aplica

- **Subí el cambio**: más de las revoluciones de corte con el acelerador por debajo del 70 %.
- **Bajá un cambio**: pocas revoluciones con el acelerador a fondo (el motor tironea).
- **Más suave**: el acelerador subió más de 60 puntos en un segundo.
- **Bien, dejalo rodar**: soltaste el acelerador a más de 40 km/h; es la forma de frenar que no gasta.
- **Apagá el motor**: más de un minuto parado con el motor en marcha.
- **Muchas vueltas**: tiempo por encima del umbral alto con el pedal a fondo.

Cada aviso espera 12 segundos antes de repetirse y hay 5 segundos de silencio entre avisos distintos, para que no sea un loro. La nota del resumen descuenta por tiempo en revoluciones altas, por aceleraciones bruscas, por ralentí y por tironear.

## Lo que no hace, a propósito

No escribe en la ECU, no borra códigos de falla, no muestra pantalla mientras manejás (es contra la ley y peligroso), y no reemplaza al conductor. La conducción eficiente bien hecha ahorra entre 5 y 15 % de combustible según los programas que la miden; el valor del copiloto es medir el tuyo con tu auto, no prometer un número.
