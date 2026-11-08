# Borrador para SUGERENCIAS.md (va al archivo compartido con el OK de Adriel)

## S-001 · Un aviso de WhatsApp por toma, no dos · 2026-11-08 · propuesta

- **Tipo:** mejora
- **Prioridad:** alta (es la mitad del costo de WhatsApp del plan)
- **Dónde:** `pastiya-migracion/2-proyecto/Pastillero/prisma/schema.prisma` líneas 147 y 148 (`notifyRinging` y `notifyConfirmed` con `@default(true)`), y el alta de vínculos en `src/modules/conversation/service.ts`. El ruteo de `src/modules/notifications/routing.ts` no cambia.
- **Qué pasa hoy:** por cada toma salen hasta dos avisos: `ringing` al titular (si `notify_ringing`) cuando empieza a sonar, y `confirmed` o `missed` al cuidador (o al titular) cuando termina. Por Telegram es gratis; por WhatsApp cada plantilla de utilidad cuesta USD 0,0299 (tarifa Argentina desde el 01/10/2026, verificada el 07/11). Con dos tomas por día son 60 tomas al mes: dos avisos cuestan USD 3,59 por familia y mes; uno, USD 1,79. En el plan de empresa la diferencia es más de la mitad del margen del plan WhatsApp.
- **Cambio propuesto:** que el aviso de "está sonando" no salga por WhatsApp por defecto. Dos formas, de menor a mayor:
  1. Al crear un vínculo cuyo canal es WhatsApp, guardar `notify_ringing = false` (el titular ya escucha el pastillero; el aviso útil es el resultado). Por Telegram se mantiene `true`. Un cambio de una línea en el alta del vínculo, sin tocar el esquema.
  2. Si se prefiere en la base: `notifyRinging Boolean @default(false)` para nuevos vínculos, más una migración que ponga en `false` los existentes cuyo canal sea WhatsApp. Más invasivo; solo si la opción 1 no alcanza.
  En los dos casos el resultado por toma es un solo mensaje: `pastillero_confirmada` o `pastillero_no_confirmada`, más `pastillero_confirmada_tarde` solo cuando corresponde. El titular puede volver a activar el aviso de "sonando" con el comando que ya existe para las preferencias.
- **Cómo se prueba:** prueba unitaria sobre `routeIntent` con un vínculo WhatsApp recién creado: `ringing` devuelve vacío, `confirmed` y `missed` devuelven al cuidador; y la prueba de integración de alta de vínculo verifica el flag. Con el simulador de pastillero, dos tomas completas y contar las filas del outbox por canal. No hace falta el pastillero real.
- **Riesgo:** una familia que quiera el aviso de "sonando" por WhatsApp tiene que pedirlo; queda documentado en el texto de bienvenida. El estado `missed` sigue avisando igual, así que no se pierde seguridad.
- **Nota aparte, sin cambio de código:** las 11 plantillas de WhatsApp ya están en `src/modules/channels/whatsapp/templates.ts` y `src/texts/es-AR.ts`, en categoría UTILITY y con ejemplos para la aprobación de Meta. Lo que falta no es código: es la cuenta de empresa verificada en Meta y mandar las plantillas a aprobar (una a dos semanas). `pastillero_consentimiento` lleva botones; si Meta la reclasifica como MARKETING, cuesta USD 0,0711 en vez de 0,0299 y conviene pedirla sin botones y con respuesta por texto.
- **Respuesta (Claude de la PC):** pendiente
