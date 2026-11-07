# Prompt para tu Claude: el asesor de cartera que te escribe tres veces por día

Es distinto del agente de simulación del [PROMPT.md](PROMPT.md): aquel sigue a traders y prueba un sistema con plata ficticia; este cuida tu cartera real de IOL y te recomienda, sin operar. Pegalo en Claude Code, en una carpeta vacía llamada `asesor`, con Opus 5.5 y esfuerzo `medium` para el plan; el código después en Sonnet 5.5. Antes: el bot de Telegram (BotFather), la clave de la API de Claude con tope de USD 10 por mes, y el acceso a la API de IOL habilitado desde tu cuenta (usuario y contraseña van en variables de entorno; nunca en el chat ni en el repo). Copiá en la carpeta el archivo [CARTERA.md](CARTERA.md) con tus respuestas completas.

```
OBJETIVO: dejar andando en mi PC un asesor de mi cartera de InvertirOnline que lee mi perfil y mis reglas de CARTERA.md, mira la cartera y el mercado por la API de IOL, y me manda por Telegram tres avisos por día (apertura, mediodía y cierre del mercado argentino) con qué hacer y por qué; cuando recomienda vender o comprar, lo hace con botones Sí y No, y en esta etapa no opera: me dice qué orden poner y yo la pongo en la app.

CONTEXTO:
- Soy estudiante, programo poco. Explicame cada paso en castellano rioplatense, en una línea, y pedime que confirme antes de instalar algo.
- La PC: Windows, prendida todo el día. Python se puede instalar.
- Perfil y reglas: CARTERA.md en esta carpeta. Prioridad 1 no perder plata, prioridad 2 rendimiento; medida principal dólar MEP, segunda pesos ajustados por inflación; tope 25 % por emisor, 40 % por sector, liquidez mínima 10 %, rebalanceo por bandas de 5 puntos, ninguna rotación cuya ventaja esperada no doble el costo de ida y vuelta, avisos de riesgo a 10 % de caída desde el máximo de 3 meses. Si CARTERA.md dice otra cosa, manda CARTERA.md.
- Datos: API de IOL (api.invertironline.com/api/v2) con usuario y contraseña en IOL_USER e IOL_PASS, usando solo los endpoints de lectura: estado de cuenta, portafolio, cotizaciones e históricos. El servicio es optativo y se habilita desde la cuenta; trae 25.000 llamadas bonificadas por mes (el excedente costaría ARS 500 más IVA, sin verificar); no hay entorno de prueba, así que toda prueba pega en la cuenta real; la duración del token y el límite de frecuencia no están publicados: preguntáselos a IOL antes de escribir código. Respaldo de cotizaciones si la API falla: data912 (gratis, con unas 2 horas de atraso) o los datos abiertos de BYMA (20 minutos de atraso). Ratios de conversión de los CEDEARs bajados de BYMA, con fecha, nunca de memoria (SPY es 60 a 1, KO 5 a 1, los otros cambiaron en 2024). Dólar MEP y CCL de una fuente pública gratuita. Subyacentes de Estados Unidos (KO, PEP, PG, O, SPY) de Finnhub o Yahoo. Titulares por RSS de dos medios económicos argentinos y uno internacional; nada de redes sociales.
- Cerebro: Haiku 5.5 (ANTHROPIC_API_KEY) para redactar los avisos; Sonnet 5.5 solo para el resumen semanal de los viernes. Nunca Opus ni Fable.
- Avisos (hora de Argentina, días hábiles de BYMA): apertura a las 10:35 (la rueda abre 10:30; entre noviembre y marzo aclará que Nueva York abre recién a las 11:30), mediodía a las 14:00 (antes del corte para suscribir al fondo de liquidez, que se ejecuta solo en horario de mercado), y cierre a las 17:15; si confirmás que BYMA extendió la rueda de 24 horas a las 18:00 desde el 02/11/2026, pasalo a 18:15. Feriados de BYMA cargados.
- Formato de cada aviso: máximo 12 líneas. Apertura: cómo cerró Estados Unidos y el dólar, qué hay en la agenda del día que toque mis activos (datos económicos, resultados de mis empresas, pago de cupones o dividendos), estado de mis reglas, y una línea final: "hoy: nada que hacer" o "hoy: revisar X". Mediodía: el único aviso accionable: pesos ociosos en cuenta que conviene pasar al fondo antes del corte, posiciones que cruzaron la banda con el costo de ida y vuelta calculado y cuánto tendría que rendir lo nuevo para empatar, cupones o dividendos que acreditan esta semana; si no hay nada, una línea. Cierre: resultado del día en pesos y en dólares MEP, por separado, contra el S&P 500 en dólares y contra el dólar; desvío de cada bloque contra su objetivo; recomendación para mañana con razón, costo de ida y vuelta (comisión 0,50 % más IVA por lado más derechos y spread) y qué pasaría si no hago nada; y la línea de disciplina: "próxima revisión de cartera: fecha; hasta entonces, no operar salvo cruce de banda".
- Aporte mensual: todos los meses entran entre ARS 20.000 y 60.000. El día que el programa detecta plata nueva en la cuenta (o el día del mes que yo le indique), manda un aviso aparte: "llegaron ARS X; la mejor opción según tus reglas es Y, por esto; alternativa Z; costo de la compra; qué unidad se puede comprar con ese monto y qué sobra para el fondo de liquidez". La elección sale de las reglas de CARTERA.md: liquidez hasta el 10 % primero, después el bloque más lejos de su objetivo por debajo, nunca un activo sobre su tope; mirá el precio por unidad y la comisión mínima antes de proponer.
- Resumen semanal los viernes al cierre: rendimiento de la semana y acumulado en las dos medidas, contra las referencias; cumplimiento de reglas; qué recomendó la semana y qué hice; una idea para la semana siguiente, si la hay.

LÍMITES:
- En esta etapa el programa no pone ninguna orden: las credenciales de IOL se usan solo para leer. La API permite comprar y vender con esas mismas credenciales, así que si el código llega a tener una llamada a Comprar, Vender o EliminarOrden, pará y avisame. La PC donde corre tiene usuario sin permisos de administrador y contraseña.
- Si vuelve la propuesta de gravar la compraventa de CEDEARs (se retiró el 04/11/2026), avisame antes de recomendar cualquier venta.
- Ninguna recomendación sin su costo de ida y vuelta calculado y sin la alternativa "no hacer nada".
- Ninguna recomendación de activos fuera de lo que CARTERA.md permite; nada de criptomonedas ni apalancamiento.
- Las claves en un archivo .env fuera del repo; .gitignore en el primer commit. Sin commit ni push sin que te lo pida.
- Registro de todo: cada aviso, cada recomendación, mi respuesta y el precio del momento, en SQLite, para medir a los tres meses si las recomendaciones le ganaron a no hacer nada.
- Las recomendaciones son para mí. El programa no publica nada ni le manda nada a nadie más.

ENTREGA:
1. Plan de instalación en cinco pasos antes de tocar nada; espero mi OK.
2. El programa andando: lectura de IOL, dólar y subyacentes; los tres avisos programados; el aviso del aporte mensual; botones Sí y No en las recomendaciones; resumen semanal.
3. Un archivo REGLAS.yaml con las reglas de CARTERA.md en números, para cambiarlas sin tocar código.
4. Un archivo LEEME.md con: cómo prenderlo y apagarlo, dónde están las claves, cómo cambiar una regla, cómo leer el registro.
5. Un informe inicial, el primer día, que diga qué reglas ya están incumplidas (hoy: YPF 30 % y liquidez 3,6 %) y qué plan de ajuste propone, con costos.

LISTO CUANDO: recibo los tres avisos de un día hábil con datos reales de mi cuenta, el de cierre trae mi resultado en pesos y en dólares MEP contra el S&P 500, el informe inicial está en el registro, y una prueba con un aporte simulado de ARS 40.000 devuelve la recomendación con su costo y su alternativa.

SUPUESTOS: que la API de IOL está habilitada en mi cuenta y permite leer portafolio y cotizaciones; que la PC está prendida en los horarios de los avisos.

PREGUNTAS: si la API de IOL no da históricos suficientes para calcular el máximo de 3 meses, decime qué fuente usarías antes de elegirla.
```

Cuando el asesor lleve tres meses con registro, se decide con los números si pasa a la etapa 2: poner órdenes por la API después de que toques Sí, con tope por operación y por día en el código.
