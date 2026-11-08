# Jarvis: tu asistente que corre tu vida y tu negocio, y la versión para pymes

Para Adriel, 07/11/2026. Es la idea general, lo que se puede y lo que no, la arquitectura, el presupuesto, los números del negocio para pymes y los pasos. El prompt para dárselo a tu Claude está en [PROMPT.md](PROMPT.md), y el esqueleto de la etapa 1 ya programado y probado sin claves (memoria, herramientas simuladas, autonomía por capas, consola y Telegram) en [esqueleto/](esqueleto/LEEME.md).

## La idea, y la parte que hay que decir con honestidad

Querés un asistente que te hable por WhatsApp, por voz, por teléfono y desde un micrófono en casa; que esté conectado a todo lo tuyo (mail, agenda, Mercado Pago, banco, redes, servidores, luces); que atienda y llame a clientes; que maneje plata hasta un límite; que resuelva solo y te llame cuando no pueda; y que después se venda a pymes como abono, cada una con su Jarvis, controlados desde una central.

Todo eso existe en partes y se puede armar. Lo que no existe es un Jarvis que "corra el negocio sin dormir y sin instrucciones" desde el día uno. Tres datos que mandan:

1. **Los agentes que resuelven solos fallan en producción más de lo que parece.** En una encuesta de Sinch de mayo de 2026 a 2.527 empresas, el 74 % apagó o dio marcha atrás a un agente de IA de atención al cliente; las causas principales fueron fuga de datos (31 %), respuestas inventadas (22 %) y no poder auditar qué hizo (16 %). Son empresas grandes, con equipos. Para vos, la regla es: **autonomía por capas**, cada cosa nueva que hace sola la hace primero con tu aprobación.
2. **Los Jarvis abiertos que viste en redes tienen un historial de seguridad serio.** OpenClaw, el más famoso (394.000 estrellas en GitHub al 07/11/2026), tiene más de 700 avisos de seguridad, tuvo un agujero que permitía tomar control con un clic (corregido en enero de 2026) y en febrero de 2026 se encontraron 341 "skills" maliciosas de 2.857 en su tienda. Se puede usar, pero con reglas: nunca expuesto a internet, ninguna skill sin leer el código, y un número de WhatsApp aparte.
3. **Tu suscripción no sirve de cerebro.** Desde el 04/04/2026 Anthropic bloqueó usar la cuenta Pro/Max desde programas de terceros. El Jarvis va con clave de API, y por eso conviene Max: trae USD 100 por mes de créditos de API.

## Qué va a poder hacer, por etapas

**Etapa 1, tu Jarvis personal en tu PC (semanas 1 a 6).** Te habla por Telegram y por el chat de la PC. Lee y resume tu mail, maneja tu agenda, te avisa de cobros de Mercado Pago, te recuerda cosas, busca en internet, guarda memoria de lo que le dijiste, y le hablás por voz desde el celular (mandás un audio, lo transcribe gratis). En casa: un micrófono USB con palabra de activación, reconocimiento de voz y voz sintética corriendo en tu PC sin pagar nada, y Home Assistant instalado aunque todavía no tengas aparatos: así, cuando compres un enchufe, lo prende. Autonomía: hace solo lo que no cuesta plata ni manda mensajes a terceros; todo lo demás te lo propone y vos decís sí.

**Etapa 2, hacia afuera (semanas 6 a 12).** WhatsApp: tu número personal solo para que vos le escribas (Meta prohíbe automatizar con clientes de terceros desde la app personal, y las cuentas con librerías no oficiales duran semanas), y para clientes un número aparte con la Cloud API oficial. Llamadas de verdad: un número en Telnyx o Twilio y una pila de voz en tiempo real; te llama cuando algo no puede resolver, y atiende llamadas de clientes con un guion. Plata: paga cosas hasta un tope que fijás vos, con confirmación por mensaje arriba del tope.

**Etapa 3, el producto para pymes (meses 4 a 8).** La misma base, con un archivo de configuración por cliente (rubro, horarios, precios, qué puede y qué no), un número de WhatsApp por cliente, un panel central tuyo para ver cada Jarvis, cortar el acceso a un moroso y ver el gasto, y cobro mensual por Mercado Pago. Lo que lo diferencia de un chatbot: turnos, cobros, stock, voz y derivación a humano con contexto. Lo que Meta regala gratis en la app de WhatsApp Business (respuestas con catálogo y horarios) no se puede vender; lo demás sí.

## Cómo se arma

| Pieza | Qué usar | Por qué | Costo |
| --- | --- | --- | --- |
| El motor del agente | OpenClaw o Hermes Agent (los dos abiertos, licencia MIT, con Telegram, WhatsApp, Discord, Slack y memoria) | Ya traen canales, memoria y skills; armar eso de cero son 200 horas. Hermes es más nuevo y más simple; OpenClaw tiene más integraciones y más historial de problemas | 0 |
| El cerebro | Claude por API: Haiku 5.5 para clasificar y responder lo simple, Sonnet 5.5 para lo que piensa, Opus nunca de cerebro | Con 200 mensajes por día, Haiku sale entre USD 5 y 15 por mes y Sonnet entre USD 77 y 176 según cuánto aproveche la caché; mezclando 80/20 son unos USD 20 a 40 | Lo cubren los créditos de Max |
| Audios | Groq Whisper (USD 0,04 por hora de audio: 200 audios de 30 s por día son USD 2 por mes) o Gemini | Casi gratis | 0 a 2 |
| Voz en casa | Micrófono USB + openWakeWord (gratis, palabra propia entrenada en Colab) + Whisper local + Piper o Kokoro para la voz | Todo corre en tu PC. Porcupine de Picovoice cortó el nivel gratis en junio de 2026: descartado | 0 (micrófono aparte) |
| Domótica | Home Assistant en Docker en tu PC; se conecta al agente por MCP (desde la versión 2026.10 lo genera con un clic en Ajustes, Sistema, AI) | Gratis y es el estándar; después compatible con Tuya, Sonoff y Zigbee | 0 |
| Llamadas | Telnyx (número argentino desde USD 1 a 7 por mes, sin pedir DNI según su soporte) o Twilio (USD 8 por mes, pide DNI y comprobante de domicilio; llamada a celular USD 0,35 por minuto) | Etapa 2 | 1 a 8 por mes más minutos |
| Voz en tiempo real para llamadas | Gemini Live (USD 3 por millón de tokens de audio de entrada y 12 de salida: unos USD 0,02 a 0,03 por minuto) o OpenAI Realtime mini (USD 0,03 por minuto, más en llamadas largas) | Gemini es 3 a 4 veces más barato | Por minuto |
| WhatsApp para clientes | Cloud API de Meta, directo sin intermediario: 1.000 mensajes de servicio gratis por número y mes, después USD 0,026; plantillas de utilidad USD 0,0299; marketing USD 0,071 | El intermediario (Twilio, Chattigo) suma 10 % o USD 0,005 por mensaje | Por mensaje |
| Dónde corre | Tu PC para vos; para clientes, un servidor afuera: Oracle gratis (2 núcleos, 12 GB, San Pablo) o Vultr USD 5 | Un cliente no puede depender de que tu PC esté prendida | 0 a 5 |
| Datos | Tu PC y el servidor, cifrados; cada pyme con su carpeta y su clave | Es lo que pediste | 0 |

Lo que no te recomiendo aunque lo pidas: cuentas bancarias conectadas (los bancos argentinos no dan API a personas; se lee el resumen exportado), WhatsApp personal automatizado para clientes (cierre de cuenta), y Opus o Fable como cerebro de algo que habla todo el día.

## Presupuesto

| | Etapa 1 | Etapa 2 | Etapa 3, por cada pyme |
| --- | --- | --- | --- |
| Compras una vez | Micrófono USB (ARS 15.000 a 40.000); nada más | 0 | 0 |
| Por mes | API: USD 10 a 40, dentro de los créditos de Max. Resto: 0 | Número: USD 1 a 8. Minutos: USD 0,02 a 0,05 cada uno más la llamada (USD 0,35 a celular). WhatsApp: 0 hasta 1.000 mensajes | API USD 1 a 10; WhatsApp 0 a 26; servidor USD 0,5 a 1; cobro 8 % |
| Horas tuyas | 40 a 60 | 30 a 40 | 120 a 160 para la central y el primer cliente; 6 a 10 por alta |
| Créditos de Claude Code | Alto las primeras dos semanas: instalación, skills, pruebas. Usá Sonnet para lo repetitivo | Medio | Medio |

## Los números del negocio para pymes

Los precios del mercado, sin verificar en el sitio de cada uno porque la red no los abre (corroborados en dos fuentes): Botmaker USD 149 por mes más USD 99 de alta; Cliengo USD 45 a 259; Wati USD 69; Manychat USD 39; Tidio USD 29 más USD 0,70 por conversación con IA; agencias argentinas chicas, ARS 60.000 a 150.000 por mes todo incluido. Casi ninguno incluye la IA que conversa en el plan de entrada.

**Precio sugerido:** alta de ARS 250.000 a 400.000 y abono de **USD 45 a 60 por mes, cobrado en pesos con ajuste mensual**, con 500 conversaciones incluidas y USD 0,15 cada una de más. Queda debajo de Botmaker y Wati, al nivel de las agencias chicas, y arriba del agente gratis de Meta, que es el piso: por eso se vende por lo que Meta no hace.

**Costo variable por cliente y por mes:** entre USD 2 y 6 con Haiku y sin pasar los 1.000 mensajes gratis de WhatsApp; entre USD 15 y 40 si usa Sonnet y pasa la franquicia.

**Cuántos clientes para ganar USD 1.000 por mes:** con abono de USD 50, costo variable de USD 5 y 8 % de cobro, quedan USD 41 por cliente. Tus fijos son unos USD 120 (Max y un servidor). Hacen falta **unos 28 clientes**. Con abono de 60, 22; con clientes pesados en Sonnet, 43. Y como el abandono en software para pymes es del 3 al 5 % por mes, con 28 clientes perdés 1 o 2 cada mes: necesitás 1 o 2 altas nuevas por mes solo para no retroceder. Las altas (ARS 250.000 a 400.000 cada una) pagan esa búsqueda. Es rentable, pero es un negocio de vender y dar soporte todos los meses, no de instalar y olvidarse.

Lo que no está medido y hay que medir con los primeros 2 o 3 clientes: cuántas conversaciones tiene de verdad una pyme chica (el único dato es una estimación para peluquerías en Chile: menos de 600 por mes), cuántas horas de soporte te lleva cada una (si son 2 o 3 por mes, se comen el margen), y cuántas demos hacen falta por cada venta.

## Lo legal que toca

- **Datos personales (Ley 25.326):** consentimiento informado, inscribir la base ante la AAIP (gratis), contrato de encargado de tratamiento con cada pyme, y decir que los datos pasan por Anthropic y Meta en Estados Unidos.
- **Defensa del Consumidor:** una venta cerrada por WhatsApp es venta a distancia: 10 días para arrepentirse, y el botón de arrepentimiento si hay web.
- **Registro No Llame (Ley 26.951):** antes de que el Jarvis llame a alguien para vender, hay que consultar el registro. Para atender llamadas entrantes no aplica.
- **Reglas de Meta:** opt-in para plantillas de marketing; rubros de salud y suplementos (dietéticas) tienen restricciones de catálogo; un bloqueo del número por spam mata el servicio del cliente.
- **Impuestos:** cuando vendas, monotributo; si el abono se factura con IVA siendo responsable inscripto, la pyme chica no lo recupera. Esto se ve cuando haya ventas, como dijiste.

## Los pasos de la etapa 1

1. Crear la clave de API en platform.claude.com con los créditos de Max, con tope de gasto mensual de USD 60.
2. Instalar Hermes Agent o OpenClaw en la PC con Docker; conectar Telegram con un bot nuevo de BotFather. Regla: el panel del agente solo en la red de tu casa, nunca con puerto abierto a internet.
3. Conectar Gmail, Google Calendar y Mercado Pago (los tres tienen API oficial). Probar una semana solo con lectura: resúmenes, avisos, recordatorios.
4. Memoria: que guarde lo que le contás y lo relea; probar que no mezcle cosas.
5. Voz: audios por Telegram transcriptos con Groq; después el micrófono en la PC con openWakeWord, Whisper local y Piper. Medir cuánto demora en contestar.
6. Home Assistant en Docker, conectado por MCP, aunque no haya aparatos: que pueda listar y accionar lo que exista.
7. Autonomía por capas: una lista escrita de lo que puede hacer solo, lo que avisa y lo que pregunta. Arranca con todo en "pregunta" y vas bajando cada cosa que te demostró que hace bien.
8. Medir el gasto de API en la consola cada semana. Si Sonnet se come los créditos, más cosas a Haiku.

## Riesgos y qué hacer

| Riesgo | Qué hacer |
| --- | --- |
| Una skill o actualización maliciosa toma tu PC | Solo skills con código leído, el agente sin acceso a internet entrante, usuario sin permisos de administrador, copia de seguridad semanal |
| Te cierran el WhatsApp personal | Telegram como canal principal; WhatsApp personal solo para que vos le escribas; clientes por la API oficial |
| El cerebro inventa una respuesta a un cliente | Responde solo con lo que cargó el dueño, y deriva a humano lo que no sabe; registro de cada conversación |
| Gasta plata sin querer | Tope duro por día y por operación en el código, no en el prompt; confirmación por mensaje arriba del tope |
| El cliente cancela porque "no sirve" | Instalación con el dueño presente, 30 días de prueba, un número de soporte tuyo; el churn es el riesgo número uno del negocio |
| Meta cambia precios o reglas | Pasa seguido: el abono se ajusta todos los meses y el contrato lo dice |
