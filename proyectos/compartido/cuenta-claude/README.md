# Tu cuenta propia de Claude: qué plan, qué da de sí y cuánto cuesta por mes

Para Adriel, 07/11/2026. Todo lo que dice "verificado" lo abrió un agente en la página oficial ese día; lo "corroborado" coincide en dos fuentes; lo "sin verificar" sale de un solo resultado. Los planes cambiaron el 30/10/2026, así que esto vence rápido: revisalo antes de renovar.

## La respuesta corta

**Max, USD 100 por mes.** Con 5 horas por día de Claude Code, Fable y Opus, Pro no alcanza y Ultra se pasa de tus USD 250. Max te da 5 veces el uso de Pro, Fable hasta la mitad del límite semanal sin pagar extra, y además **USD 100 por mes de créditos de API** que no sirven para Claude Code pero sí para el cerebro del Jarvis y para cualquier programa tuyo que llame a Claude. Eso es lo que lo hace cerrar: el plan paga tu trabajo y los créditos pagan tus agentes.

| Plan | USD/mes sin impuestos | Con IVA 21 % | Con IVA y percepción del 30 %, si sigue vigente | Qué te da |
| --- | --- | --- | --- | --- |
| Pro | 20 (17 pagando 200 por año) | 24 | 30 | Claude Code, Opus 5.5 por defecto. **Fable solo con créditos de uso pagados aparte** a tarifa de API |
| **Max** | **100** | **121** | **151** | 5x Pro cada 5 h y por semana; Fable hasta el 50 % del semanal; USD 100/mes de créditos de API; workflows en tamaño medio |
| Ultra | 200 | 242 | 302 | 10x Pro por semana, sin ventana de 5 h si la cuenta está verificada; USD 200 de créditos de API |

Fuentes: claude.com/pricing y support.claude.com, artículos 11049741, 17728952 y 15424964 (verificados el 07/11/2026). Los impuestos: el IVA del 21 % sobre servicios digitales del exterior está confirmado (RG 4240); la percepción del 30 % (RG 5617) tiene fuentes contradictorias sobre si sigue para servicios del exterior desde enero de 2026. La única forma de saberlo es mirar tu primer resumen de tarjeta: si aparece una línea "RG 5617", es un pago a cuenta que un monotributista puede pedir que le devuelvan.

## Cómo funcionan los límites, en criollo

- Tenés dos relojes: una **ventana de 5 horas** y un **límite semanal**. Los dos se comparten entre el chat de claude.ai, Claude Code, el IDE y las sesiones en la nube.
- Anthropic ya no publica cuántos mensajes o prompts entran por ventana. Las cifras que circulan (Pro 10 a 40 prompts de Claude Code por ventana, Max 50 a 200) son de 2025 y están retiradas: no sirven para planificar. **La única medida real es `/usage` en tu máquina durante una semana.**
- Fable consume el límite más rápido que Opus. En Max podés usar hasta la mitad del semanal en Fable; en Pro, Fable se paga aparte a USD 10 por millón de tokens de entrada y USD 50 de salida.
- Desde el 14/09/2026 el límite semanal de Claude Code es 25 % más alto que antes (eso no cambia la ventana de 5 h).
- Cuando te cortás a mitad de una tarea, Claude Code espera y sigue solo cuando se reinicia la ventana, hasta 3 veces, siempre que el reinicio sea dentro de 24 h. Si lo que se agotó es el semanal, no: ahí o pagás créditos de uso, o bajás a Sonnet, o esperás.
- Los subagentes, los workflows y el jurado de agentes gastan de tu mismo cupo. Un subagente con Haiku gasta mucho menos que uno con Fable, pero gasta.

## Qué está incluido en Max

- Claude Code en la terminal, en el IDE y en la nube (claude.ai/code), sin cargo extra por la máquina virtual.
- Subagentes y workflows dinámicos (`/deep-research`, `ultracode`). En Pro hay que activarlos en `/config` y arrancan en tamaño chico; en Max vienen activados en tamaño medio.
- Modelos: Opus 5.5 por defecto, Sonnet 5.5, Haiku 5.5 y Fable 5.1 con `/model fable`. Para Fable 5.1 hace falta Claude Code 2.1.257 o más nuevo; para Haiku 5.5, 2.1.293.
- Créditos de uso ("usage credits"): se activan en Settings, Usage o con `/usage-credits`; cuando llegás al límite pasás a pagar por uso a tarifa de API, con un tope mensual que fijás vos. Los que compres desde el 07/12/2026 vencen al año.

## El presupuesto mensual, con todo adentro

| Rubro | USD por mes | Comentario |
| --- | --- | --- |
| Claude Max | 121 a 151 con impuestos | Tu trabajo diario con Claude Code |
| Cerebro del Jarvis por API | 0 hasta USD 100 | Lo pagan los créditos de Max. Con Haiku y Sonnet, entre USD 10 y 60 por mes; con Opus de cerebro no entra |
| Servidor | 0 | Tu PC prendida. Si hace falta uno afuera: Oracle gratis (2 núcleos, 12 GB, región San Pablo) o Vultr USD 5 |
| Mensajería | 0 | Telegram es gratis. WhatsApp Cloud API: 1.000 mensajes de servicio gratis por número y mes, después USD 0,026 cada uno |
| Voz y llamadas | 0 en la primera etapa | Reconocimiento y voz locales en tu PC. Si después querés llamadas: número en Telnyx (USD 1 a 7) o Twilio (USD 8) más minutos |
| Videos (proyecto E) | 5 a 70 | Con imágenes y voz gratis, 2 a 6 por 90 Shorts; con clips de IA baratos (Veo Lite en Eviolite o Hailuo a 512p), 30 a 70; una prueba única de Higgsfield Content Factory, 15 (23 con impuestos); con tarjeta argentina sumá hasta 51 % de impuestos. Detalle en [videos](../../videos/README.md) |
| Trading (proyecto D) | 1 a 5 | Haiku analizando señales, dentro de los créditos de Max; TradingView 14,95 solo si lo usás. Detalle en [trading](../../trading/README.md) |
| **Total** | **127 a 226** | Te quedan entre USD 24 y 123 por mes de los USD 250 para lo que surja. Con clips de Kling o Seedance en todos los Shorts se va arriba de 400 y no entra |

Lo que no está en la tabla: la luz de la PC prendida todo el día (una PC de escritorio de unos 100 W son unos 70 kWh por mes), y el tipo de cambio que te aplica la tarjeta.

## Cómo sacarle el jugo al mes de Max

1. **La primera semana, medí.** `/usage` al final de cada día: anotá a qué hora se te acaba la ventana de 5 h y cuánto del semanal te comiste. Con eso sabés si Max te sobra, te alcanza justo o te falta.
2. **Opus 5.5 por defecto y esfuerzo `medium`.** Fable solo para diseñar algo nuevo o para lo que ya falló dos veces, y vigilando que no pase la mitad del semanal.
3. **Subagentes con Haiku** para leer logs, buscar en el repo y resumir. Está en `settings.json` del prompter.
4. **`/clear` entre tareas** y `/compact` solo en pausas naturales. Cada mensaje reenvía toda la conversación.
5. **No cambies de modelo ni de esfuerzo a mitad de una tarea**: rompe la caché y el pedido siguiente relee todo.
6. **Los créditos de API de Max son para tus programas**, no para Claude Code: Jarvis, el reescritor de prompts si lo pasás a API, el jurado si lo corrés por fuera de Claude Code.
7. **Si llegás al semanal antes del jueves dos semanas seguidas**, la opción no es Ultra (se pasa del tope): es bajar el esfuerzo, mandar más a Haiku y sacar de la sesión lo que no hace falta leer. Los créditos de uso quedan para emergencias, con tope mensual puesto.

## Las cuentas que hay que crear, en orden

1. claude.ai con tu mail y la tarjeta a tu nombre; elegí Max. Activá los créditos de uso con tope de USD 20 por si te cortás en medio de algo importante.
2. platform.claude.com (la consola de API): ahí aparecen los USD 100 de créditos de Max y de ahí sale la clave para el Jarvis. Nunca la pegues en un chat.
3. GitHub a tu nombre, con un repo privado por proyecto, como este.
4. Google AI Studio (gratis, para probar Gemini) y Groq (gratis con límites, para transcribir audios): los dos tienen nivel gratuito que alcanza para prototipar.
5. Más adelante, y solo cuando el proyecto lo pida: Meta Business, un número para WhatsApp, Telnyx o Twilio.

## Lo que cambia la decisión

- Si al medir una semana ves que Max te sobra ampliamente (nunca pasás el 50 % del semanal), bajá a Pro y comprá créditos de uso para Fable: te sale menos.
- Si vendés el Jarvis a pymes y el cerebro pasa los USD 100 de créditos, ese costo es de los clientes, no tuyo: va dentro del abono.
- Si en enero de 2027 te confirman que la percepción del 30 % no se cobra, Max queda en USD 121 y te sobra más para video.
