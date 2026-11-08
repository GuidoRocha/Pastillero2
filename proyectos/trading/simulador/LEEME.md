# El simulador de trading, programado

Hecho el 08/11/2026 a partir de [PROMPT.md](../PROMPT.md). Es la etapa 0 y 1 del agente: recolector de los traders públicos de OKX, backtest honesto y agente en vivo que pide aprobación y ejecuta solo en la Testnet de Binance. **Nunca toca una cuenta real**: la URL de Binance está fija en la testnet y el programa se niega a arrancar si alguien la cambia.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `okx_publico.py` | Baja el ranking de lead traders y su historial de posiciones de los endpoints públicos de OKX (sin cuenta ni clave, 5 pedidos cada 2 segundos) a SQLite. `--simulado` genera 180 días de 60 traders ficticios, la mayoría sin ventaja real, para probar sin red |
| `backtest.py` | Cada mes elige a los 20 primeros del ranking de 90 días con al menos 100 operaciones usando solo datos anteriores a ese mes, copia sus operaciones cerradas con 2 % del capital, comisión 0,1 % por lado, deslizamiento y la demora de aprobación (las operaciones que cierran antes de que llegue la señal no se copian). Devuelve retorno, operaciones, acierto, drawdown y la curva mensual |
| `agente.py` | En vivo: mira las posiciones abiertas de los traders elegidos, analiza cada señal (Haiku si hay clave; si no, una regla), pide aprobación por Telegram con botones Sí y No, y si decís sí compra en la Testnet. Tope 2 % por operación, pérdida máxima diaria 5 %, sin respuesta en 30 minutos se descarta, solo se copian posiciones long (en spot no hay cortos). Todo queda en SQLite |
| `test_simulador.py` | Cinco pruebas: el recolector simulado, que el backtest no mira el futuro y que la demora quita operaciones, que las comisiones pesan, que Binance rechaza cualquier URL que no sea la testnet, y el análisis sin clave |

## Probarlo sin red ni claves

```
python test_simulador.py
python okx_publico.py --simulado
python backtest.py --top 20 --min-trades 100 --capital 65
python agente.py --simulado --dry-run --ciclos 2 --espera 1
```

Lo que dio el backtest con los traders simulados (sin ventaja real, como la mayoría): 2.097 operaciones en seis meses, 44 % de acierto, retorno **−12 %** con comisiones y drawdown de 12,5 %. Es la lección del proyecto antes de poner un peso: elegir a "los que ganaron" no garantiza nada y las comisiones deciden. Con los datos reales de OKX el número va a ser otro, y lo único que vale es ese.

## Con datos reales, en tu PC

1. `python okx_publico.py` todos los días (o en el programador de tareas de Windows): guarda el ranking del día y el historial de los 40 primeros. La API pública solo muestra el presente y el pasado reciente: el historial propio es lo que vale, así que hay que empezar a juntar ya.
2. Con 60 días guardados, `python backtest.py`. Regla escrita en [REGLAS del prompt](../PROMPT.md): no se pasa a simulación en vivo si el backtest no le gana a tener bitcoin sin operar.
3. Claves de la Testnet de Binance (testnet.binance.vision, gratis) en `BINANCE_TESTNET_KEY` y `BINANCE_TESTNET_SECRET`, el bot de Telegram en `TELEGRAM_TOKEN` y `TELEGRAM_CHAT`, y opcional `ANTHROPIC_API_KEY` para el análisis con Haiku. `python agente.py --telegram --ciclos 0`.
4. Mínimo 100 operaciones simuladas y tres meses antes de hablar de dinero real; con menos, es ruido.

## Lo que falta

- La referencia de bitcoin sin operar en el backtest necesita precios históricos (Binance klines públicos); la función está, falta el recolector de velas.
- El informe semanal por Telegram (ganancia neta, drawdown, aprobadas y rechazadas) se arma leyendo `agente.sqlite`; está diseñado en el prompt, no escrito.
- La API de OKX cambia campos sin aviso: si `traders_reales` devuelve vacío, mirá la documentación de copy trading y ajustá los nombres de campos.
- Las claves de OKX no hacen falta para nada de esto; si algún día se usan, van en variables de entorno y nunca en el repo.
