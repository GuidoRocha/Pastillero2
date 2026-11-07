# Prompt para tu Claude: etapas 0 y 1 del agente de trading

Pegalo en Claude Code, en una carpeta vacía llamada `trading`, con Opus 5.5 y esfuerzo `medium` para el plan; el código repetitivo después lo podés seguir en Sonnet 5.5. Antes, tené creados el bot de Telegram (BotFather), la clave de API de Claude con tope de USD 10 por mes y una clave de la Testnet de Binance, y guardalas en variables de entorno, nunca en el chat.

```
OBJETIVO: dejar andando en mi PC con Windows un agente que sigue a los mejores traders públicos de OKX, analiza cada señal con Claude, me avisa por Telegram con botones Sí y No, y ejecuta solo lo que apruebo en la Testnet de Binance con plata ficticia. Antes de eso, un backtest con el historial de esos traders que diga si el sistema hubiera ganado o perdido neto de comisiones. Es simulación: no se conecta a ninguna cuenta real en esta etapa.

CONTEXTO:
- Soy estudiante, programo poco. Explicame cada paso en castellano rioplatense, en una línea, y pedime que confirme antes de instalar algo.
- La PC: Windows, i9-10900K, 16 GB de RAM. Está prendida todo el día. Docker y Python se pueden instalar.
- Base: Freqtrade si te sirve (ya trae backtest, modo simulado y Telegram) o un agente propio en Python si Freqtrade complica el paso de aprobación. Decime cuál y por qué en cinco líneas antes de empezar.
- Señales: endpoints públicos de copy trading de OKX (ranking de lead traders, posiciones abiertas y cerradas por trader; 5 pedidos cada 2 segundos, sin clave). Guardá todos los días el ranking y las posiciones en una base local SQLite, porque la API solo muestra el presente.
- Análisis: Haiku 5.5 por API con la clave en ANTHROPIC_API_KEY, una respuesta corta por señal: contexto del par, riesgo de 1 a 5, y por qué. Sonnet 5.5 solo para el informe semanal. Nunca Opus ni Fable.
- Avisos: bot de Telegram con la clave en TELEGRAM_BOT_TOKEN, mensaje "comprar X por Y USDT, razón, riesgo" con botones Sí y No, y respuesta al toque con lo que pasó.
- Ejecución: Testnet de Binance, spot, con las claves en BINANCE_TESTNET_KEY y BINANCE_TESTNET_SECRET.
- Indicadores: SuperTrend, medias móviles, RSI y ATR calculados en Python sobre velas de Binance (endpoint público de klines), nunca con capturas de TradingView ni con indicadores pagos. No uses Invo ni tradingpilotai.com como fuente: no tienen API.

LÍMITES:
- Nada se conecta a una cuenta real ni a claves reales. Si en el código aparece una URL de producción de un exchange, pará y avisame.
- Ninguna compra sin que yo haya tocado Sí. Si no contesto en 30 minutos, la señal se descarta y queda anotada como "sin respuesta".
- Tope por operación: 2 % del capital simulado. Pérdida máxima por día: 5 %. Los dos en el código, no en el prompt.
- Comisiones siempre modeladas: 0,1 % por lado. Retraso de las señales: 5 minutos. Mi demora en aprobar: la que midas en vivo, y en el backtest 30 minutos.
- Las claves van en un archivo .env que no entra al repo; agregalo al .gitignore en el primer commit.
- No hagas commit ni push sin que te lo pida. No instales nada que lea grupos de Telegram o Discord ajenos.
- Nada de robots que capturen pantalla de TradingView: sus términos lo prohíben y banean la cuenta.

ENTREGA:
1. Un plan de instalación en cinco pasos antes de tocar nada; espero mi OK.
2. El recolector que guarda todos los días el ranking y las posiciones de OKX en SQLite.
3. El backtest: copiar cada mes a los 20 primeros del ranking por ganancia de 90 días con al menos 100 operaciones, 1 a 2 % por operación, con comisiones, retraso y demora. Elegir a quién copiar con datos de antes y medir con datos de después, nunca con los mismos. Resultado contra tener bitcoin sin operar, con drawdown máximo y cantidad de operaciones.
4. Si el backtest da positivo: el agente en vivo con Telegram y la Testnet, y un registro de cada señal, análisis, decisión mía, entrada, salida y comisión.
5. Un informe semanal automático por Telegram: ganancia neta, drawdown, operaciones, aprobadas y rechazadas, contra bitcoin.
6. Un archivo LEEME.md con: cómo prenderlo y apagarlo, dónde están las claves, qué hace solo y qué no, y cómo se lee el informe.
7. Un archivo REGLAS.md con las reglas de corte: no se pasa a real con menos de 100 operaciones simuladas ni con ganancia neta negativa ni con drawdown mayor al 20 %.
8. Experimento aparte, barato y medido, "¿sirve que la IA mire el gráfico?": sobre dos años de velas de BTC/USDT en 1 hora, elegí 100 instantes al azar, dibujá con matplotlib las últimas 100 velas cortadas en ese instante (1.000 por 600 píxeles, sin ticker ni fecha) y mandá cada imagen a Haiku 5.5 con el prompt fijo "Respondé solo LONG, SHORT o NADA y una confianza de 0 a 100". Repetí cada imagen 5 veces para medir si contesta siempre lo mismo, y mandá también cada gráfico invertido verticalmente para ver si mira la estructura. Resultado de cada decisión: entrada al cierre, salida al primero entre +1 ATR y -1 ATR o a las 24 velas, con 0,1 % de comisión por lado. Compará contra una moneda con semilla fija (repetida 1.000 veces), contra "siempre LONG", contra el signo de EMA 20 menos EMA 50 y contra SuperTrend 10 y 3. Regla escrita de antemano: la lectura por imagen entra al agente solo si acierta 59 o más de 100 y además le gana a SuperTrend y a la media móvil en ganancia neta, en dos series distintas de 100. Costo esperado: menos de USD 1.

LISTO CUANDO: el backtest corre sobre al menos 60 días de historial y muestra el resultado contra bitcoin; en vivo me llega una señal a Telegram, toco Sí, veo la orden en la Testnet y a la semana recibo el informe; y el experimento de la imagen tiene su tabla con los cinco comparadores.

SUPUESTOS: que los endpoints públicos de OKX siguen abiertos sin clave; que la Testnet de Binance me deja crear claves sin cuenta real. Si alguno falla, avisame antes de buscar otra fuente.

PREGUNTAS: si Freqtrade no permite el paso de aprobación sin modificar su código, decímelo antes de elegirlo.
```

Cuando la simulación tenga sus 100 operaciones y el informe, el prompt de la etapa 2 (cuenta real con tope duro y el 20 % del capital) lo armamos sobre esos números, y solo si dan.
