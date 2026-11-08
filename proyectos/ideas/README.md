# Ideas para más adelante

Proyectos que Adriel quiere dejar anotados para retomar cuando haya tiempo. Ninguno está empezado. Cuando uno arranque, pasa a su propia carpeta en `proyectos/` y a la tabla de `PROYECTOS.md`.

## Pedidos

| Fecha | Idea | Estado |
| --- | --- | --- |
| 03/11 | Agente de inteligencia artificial personalizado para empresas, negocios o locales | Anotada |
| 03/11 | Suscripción que da acceso a clases de muchas actividades en muchos lugares | Anotada |
| 03/11 | Arduino y microchips en autos, por ejemplo con la ECU, para no ir tanto al mecánico | Anotada |
| 07/11 | Jarvis: asistente personal con voz, llamadas y domótica, y la versión para pymes por abono | Hecho: [proyectos/jarvis](../jarvis/README.md) |
| 07/11 | Agente que sigue a daytraders y avisa o compra | Hecho: [proyectos/trading](../trading/README.md) |
| 07/11 | Granja de videos para Shorts y TikTok con agentes | Hecho: [proyectos/videos](../videos/README.md) |
| 07/11 | Jurado de agentes para mejores respuestas | Hecho: [proyectos/compartido/jurado](../compartido/jurado/README.md) |
| 07/11 | Optimizador de prompts para gastar menos créditos | Hecho: [proyectos/prompter](../prompter/README.md) |
| 07/11 | Copiloto eco: computadora conectada al puerto OBD-II del auto que lee revoluciones, velocidad y acelerador y avisa por voz cuándo pasar el cambio o acelerar menos | Hecho el programa con simulador: [proyectos/copiloto-eco](../copiloto-eco/LEEME.md); falta el auto y el ELM327 |

## 1. Agente de IA personalizado para negocios

- **Qué es:** un asistente por WhatsApp o en la página del negocio que contesta con la información de ese negocio (horarios, precios, menú, turnos), toma reservas o pedidos y pasa a una persona cuando no sabe.
- **Qué ya tenemos:** el bot de PastiYa entiende texto con Gemini y audios con Groq, y [servicios digitales](../servicios-digitales/README.md) ya incluye el panel del dueño. Este agente puede venderse como un agregado de las páginas web.
- **Primeros pasos:**
  1. Elegir un rubro, por ejemplo restaurantes o peluquerías.
  2. Armar una demo con un negocio inventado.
  3. Calcular cuánto cuesta la IA por conversación.
  4. Decidir el canal: WhatsApp pide una cuenta de empresa verificada en Meta y cobra por conversación.
- **Riesgos:** que invente respuestas, por eso tiene que contestar solo con lo que cargó el dueño y derivar lo demás; datos personales de los clientes; costo por mensaje.

## 2. Suscripción a clases de muchas actividades

- **Qué es:** un abono mensual que da créditos. Cada clase cuesta créditos según su precio, y se reserva en gimnasios, yoga, natación, danza u otros lugares adheridos, en el horario que uno quiera.
- **Cómo gana plata:** a cada lugar se le paga por clase usada, y el margen es la diferencia entre el abono y lo que se paga.
- **Primeros pasos:**
  1. Ver la competencia: en otros países ya existen apps así, y hay que revisar qué hay en Argentina.
  2. Hablar con 5 lugares de una misma zona y preguntar si se sumarían.
  3. Una encuesta corta para ver cuánto pagaría la gente.
  4. Prototipo de reservas con pocos lugares.
- **Riesgos:** conseguir los primeros lugares, calcular bien los créditos, usuarios que usan mucho más de lo que pagan, y cobrar y pagarle a muchos lugares a la vez.

## 3. Arduino y microchips en autos

- **Qué es:** leer los datos del auto por el puerto de diagnóstico OBD-II para ver códigos de falla, temperatura, batería y consumo, y avisar antes de que algo se rompa.
- **Cómo:** primero un lector ELM327 barato con una app gratis. Después, un ESP32 con un transceptor CAN que guarde un historial de cómo anda el auto.
- **Regla de seguridad:** solo leer. Reprogramar la ECU puede dejar el auto sin andar, anular la garantía o hacer que no pase la VTV, y nada se conecta a frenos, dirección ni airbags.
- **Primeros pasos:**
  1. Comprar un ELM327 y leer los códigos del auto con una app.
  2. Anotar qué datos da el auto y cuáles sirven.
  3. Armar el registrador con ESP32 y CAN.
- **Por qué vale la pena:** encaja con Ingeniería Mecánica y reusa lo aprendido con el ESP8266 del pastillero.
- **Variante pedida el 07/11, "copiloto eco":** en vez de solo registrar, que dé feedback por voz mientras se maneja: subir o bajar el cambio según revoluciones y carga, acelerar más suave, dejar rodar antes de frenar, apagar el motor si está detenido más de un minuto, y un resumen por viaje con consumo estimado. Hardware: ELM327 v1.5 por USB o Bluetooth (ARS 15.000 a 40.000, a confirmar) más el celular, una Raspberry Pi Zero 2 W con parlante o una notebook. Programa: Python con python-OBD a 5 a 10 lecturas por segundo, reglas de conducción eficiente con umbrales por auto, voz Kokoro sin internet, registro de viajes. Reglas fijas: solo lectura, nunca escribir en la ECU; feedback solo por voz, sin pantalla; el conductor decide. Primer paso: ELM327 Bluetooth y la app Car Scanner para ver qué datos da el auto; después el programa con un simulador, probado sin auto, y recién al final el ajuste con viajes reales.
