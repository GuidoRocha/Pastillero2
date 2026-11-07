# Prompt para tu Claude: el asesor de cartera que te escribe tres veces por día

Es distinto del agente de simulación del [PROMPT.md](PROMPT.md): aquel sigue a traders y prueba un sistema con plata ficticia; este cuida tu cartera real de IOL y te recomienda, sin operar. Pegalo en Claude Code, en una carpeta vacía llamada `asesor`, con Opus 5.5 y esfuerzo `medium` para el plan; el código después en Sonnet 5.5. Antes: el bot de Telegram (BotFather), la clave de la API de Claude con tope de USD 10 por mes, y el acceso a la API de IOL habilitado desde tu cuenta (usuario y contraseña van en variables de entorno; nunca en el chat ni en el repo). Copiá en la carpeta el archivo [CARTERA.md](CARTERA.md) con tus respuestas completas.

```
OBJETIVO: dejar andando en mi PC un asesor de mi cartera de InvertirOnline que lee mi perfil y mis reglas de CARTERA.md, mira la cartera y el mercado por la API de IOL, y me manda por Telegram tres avisos por día (apertura, mediodía y cierre del mercado argentino) con qué hacer y por qué; cuando recomienda vender o comprar, lo hace con botones Sí y No, y en esta etapa no opera: me dice qué orden poner y yo la pongo en la app.

CONTEXTO:
- Soy estudiante, programo poco. Explicame cada paso en castellano rioplatense, en una línea, y pedime que confirme antes de instalar algo.
- La PC: Windows, prendida todo el día. Python se puede instalar.
- Perfil y reglas: CARTERA.md en esta carpeta. Prioridad 1 no perder plata, prioridad 2 rendimiento; medida principal dólar MEP, segunda pesos ajustados por inflación; tope 25 % por emisor, 40 % por sector, liquidez mínima 10 %, rebalanceo por bandas de 5 puntos, ninguna rotación cuya ventaja esperada no doble el costo de ida y vuelta, avisos de riesgo a 10 % de caída desde el máximo de 3 meses. Si CARTERA.md dice otra cosa, manda CARTERA.md.
- Datos: API de IOL con usuario y contraseña en IOL_USER e IOL_PASS, solo lectura (estado de cuenta, portafolio, cotizaciones, históricos). Dólar MEP y CCL de una fuente pública gratuita. Cotizaciones de los subyacentes en Estados Unidos de una fuente gratuita (Finnhub o Yahoo) para KO, PEP, PG, O y SPY. Titulares de noticias por RSS de dos medios económicos argentinos y uno internacional; nada de redes sociales.
- Cerebro: Haiku 5.5 (ANTHROPIC_API_KEY) para redactar los avisos; Sonnet 5.5 solo para el resumen semanal de los viernes. Nunca Opus ni Fable.
- Avisos (hora de Argentina, días hábiles de BYMA): apertura, a la hora de apertura de la rueda; mediodía, tres horas después; cierre, quince minutos después del cierre. Confirmá los horarios vigentes de BYMA y los feriados antes de programarlos.
- Formato de cada aviso: máximo 12 líneas. Apertura: cómo cerró Estados Unidos y el dólar, qué hay en la agenda del día que toque mis activos (datos económicos, resultados de mis empresas, pago de cupones o dividendos), estado de mis reglas, y una línea final: "hoy: nada que hacer" o "hoy: revisar X". Mediodía: solo si algo se movió más de 2 % o se disparó una regla; si no, un mensaje de una línea. Cierre: resultado del día en pesos y en dólares MEP, contra el S&P 500 en dólares y contra el dólar; reglas; recomendación para mañana con razón, costo estimado de ida y vuelta y qué pasaría si no hago nada.
- Aporte mensual: todos los meses entran entre ARS 20.000 y 60.000. El día que el programa detecta plata nueva en la cuenta (o el día del mes que yo le indique), manda un aviso aparte: "llegaron ARS X; la mejor opción según tus reglas es Y, por esto; alternativa Z; costo de la compra; qué unidad se puede comprar con ese monto y qué sobra para el fondo de liquidez". La elección sale de las reglas de CARTERA.md: liquidez hasta el 10 % primero, después el bloque más lejos de su objetivo por debajo, nunca un activo sobre su tope; mirá el precio por unidad y la comisión mínima antes de proponer.
- Resumen semanal los viernes al cierre: rendimiento de la semana y acumulado en las dos medidas, contra las referencias; cumplimiento de reglas; qué recomendó la semana y qué hice; una idea para la semana siguiente, si la hay.

LÍMITES:
- En esta etapa el programa no pone ninguna orden: las credenciales de IOL se usan solo para leer. Si el código llega a tener una llamada de compra o venta, pará y avisame.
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
