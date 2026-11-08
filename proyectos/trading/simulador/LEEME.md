# El simulador de trading, programado

Hecho el 08/11/2026 a partir de [PROMPT.md](../PROMPT.md). Son las etapas 0 y 1 del agente: recolector de los traders públicos de OKX, velas de bitcoin, backtest honesto que se compara contra tener bitcoin sin operar, agente en vivo que pide aprobación y ejecuta solo en la Testnet de Binance, e informe semanal por Telegram. **Nunca toca una cuenta real**: la URL de Binance para operar está fija en la testnet y el programa se niega a arrancar si alguien la cambia. Lo único que mira de la Binance "de verdad" son precios públicos, de solo lectura y sin clave.

## Qué es cada archivo

| Archivo | Qué hace |
| --- | --- |
| `okx_publico.py` | Baja el ranking de lead traders y su historial de posiciones de los endpoints públicos de OKX (sin cuenta ni clave, 5 pedidos cada 2 segundos) a `okx.sqlite`. `--simulado` genera 180 días de 60 traders ficticios, la mayoría sin ventaja real, para probar sin red |
| `velas.py` | Velas diarias de BTCUSDT a `velas.sqlite`. Reales: endpoint público de klines de Binance (`GET /api/v3/klines`, sin clave; usa `data-api.binance.vision`, el dominio que solo sirve datos y no acepta órdenes). `--simulado`: un paseo aleatorio con pinta de bitcoin (volatilidad que cambia por rachas, días de ±10 %, tope ±25 %). `precios(desde, hasta)` devuelve `[(fecha, cierre)]` |
| `backtest.py` | Cada mes elige a los 20 primeros del ranking de 90 días con al menos 100 operaciones usando solo datos anteriores a ese mes, copia sus operaciones cerradas con 2 % del capital, comisión 0,1 % por lado, deslizamiento y la demora de aprobación (las operaciones que cierran antes de que llegue la señal no se copian). Devuelve retorno, operaciones, acierto, drawdown, la curva mensual, **la referencia de tener bitcoin sin operar en las mismas fechas** (de `velas.sqlite`) y **una línea de veredicto**: si le ganó o no a bitcoin, los dos netos de comisiones |
| `agente.py` | En vivo: mira las posiciones abiertas de los traders elegidos, analiza cada señal (Haiku si hay clave; si no, una regla), pide aprobación por Telegram con botones Sí y No, y si decís sí compra en la Testnet. Tope 2 % por operación, pérdida máxima diaria 5 %, sin respuesta en 30 minutos se descarta, solo se copian posiciones long (en spot no hay cortos). Todo queda en `agente.sqlite` |
| `informe_semanal.py` | Lee `agente.sqlite` y arma el informe: señales recibidas, aprobadas, rechazadas, sin respuesta y descartadas; órdenes en la Testnet (de la semana y acumuladas); ganancia neta estimada al último precio con 0,1 % por lado; y bitcoin sin operar en el mismo período. Si están `TELEGRAM_TOKEN` y `TELEGRAM_CHAT` lo manda por Telegram; si no, lo imprime |
| `test_simulador.py` | Nueve pruebas sin red: el recolector simulado; que el backtest no mira el futuro y que la demora quita operaciones; que las comisiones pesan; que Binance rechaza cualquier URL que no sea la testnet; el análisis sin clave; las velas simuladas (fechas, rango, orden, topes); el parseo del formato klines de Binance con una respuesta falsa; la referencia de bitcoin y el veredicto; y el informe con una base de ejemplo |

## Qué hace falta instalar

Python 3 (acá se probó con 3.13) y nada más: todo usa la biblioteca estándar (`sqlite3`, `urllib`, `json`). No hace falta comprar nada ni crear cuentas para probarlo. Para el modo real hacen falta las claves gratuitas que dice más abajo.

## Probarlo sin red ni claves

```
python test_simulador.py
python okx_publico.py --simulado
python velas.py --simulado --dias 400
python backtest.py --top 20 --min-trades 100 --capital 65
python agente.py --simulado --dry-run --ciclos 2 --espera 1
python informe_semanal.py --imprimir --sin-red
```

Lo que dio el backtest con los traders simulados (sin ventaja real, como la mayoría): 2.089 operaciones en cinco meses, 43 % de acierto, retorno **−12,3 %** con comisiones y drawdown de 12,5 %. La referencia con velas simuladas dio +27,4 % bruto y +27,1 % neto (ese número es un paseo aleatorio: cambia con `--semilla`). Veredicto impreso: "El sistema NO le ganó a bitcoin". Es la lección del proyecto antes de poner un peso: elegir a "los que ganaron" no garantiza nada, las comisiones deciden, y la vara es no hacer nada. Con los datos reales de OKX y las velas reales el número va a ser otro, y lo único que vale es ese.

## Con datos reales, en tu PC

1. `python okx_publico.py` todos los días (o en el programador de tareas de Windows): guarda el ranking del día y el historial de los 40 primeros. La API pública solo muestra el presente y el pasado reciente: el historial propio es lo que vale, así que hay que empezar a juntar ya.
2. `python velas.py` una vez (baja desde 2020 hasta ayer, unas 2.500 velas en tres pedidos) y después todos los días para completar: sigue desde la última que tiene. Si da error de conexión por país o red, probá `python velas.py --base https://api.binance.com`. Si ya corriste `--simulado` en el mismo archivo, el modo real borra las simuladas solo; al revés no: no pisa velas reales con simuladas (usá otro `--db`).
3. Con 60 días guardados, `python backtest.py`. Mirá la última línea, `VEREDICTO`. Regla escrita en [REGLAS del prompt](../PROMPT.md): si dice "NO le ganó a bitcoin", no se pasa a simulación en vivo.
4. Claves de la Testnet de Binance (testnet.binance.vision, gratis) en `BINANCE_TESTNET_KEY` y `BINANCE_TESTNET_SECRET`, el bot de Telegram en `TELEGRAM_TOKEN` y `TELEGRAM_CHAT` (el prompt las llamaba `TELEGRAM_BOT_TOKEN`; el código usa estos dos nombres), y opcional `ANTHROPIC_API_KEY` para el análisis con Haiku. `python agente.py --telegram --ciclos 0`.
5. `python informe_semanal.py` una vez por semana. Con las dos variables de Telegram puestas lo manda al chat y además lo imprime; sin ellas, solo lo imprime. Para que salga solo los domingos a las 20, en el programador de tareas de Windows (es un comando para copiar en una consola de Windows; acá no se corre nada):
   `schtasks /Create /SC WEEKLY /D SUN /ST 20:00 /TN "PastiYa informe trading" /TR "python C:\ruta\a\simulador\informe_semanal.py"`
6. Mínimo 100 operaciones simuladas y tres meses antes de hablar de dinero real; con menos, es ruido.

## Cómo se lee el informe

- **Señales recibidas** y el desglose: *aprobadas* son las que tocaste Sí; *rechazadas*, No; *sin respuesta*, se vencieron a los 30 minutos; *descartadas por regla*, las frenó el código (posición short, o ya se perdió el 5 % del día); *con error*, la orden a la Testnet falló.
- **Órdenes en la Testnet en el período** separa las que fueron de verdad a la Testnet de las *dry-run* (cuando corrés con `--dry-run` no se manda nada y la orden queda anotada como simulada).
- **Acumulado desde el inicio**: todo lo comprado desde la primera corrida, porque el agente todavía no vende (ver "Lo que falta").
- **Último precio**: de dónde salió (a mano con `--precio`, el ticker público de Binance, o la última vela guardada si no hay red).
- **Ganancia neta estimada**: lo que valdría hoy todo el BTC comprado, menos lo gastado, menos 0,1 % al comprar y 0,1 % si vendieras hoy. Es estimación: la posición sigue abierta.
- **Bitcoin sin operar en el mismo período**: cuánto se movió bitcoin en esos días según `velas.sqlite`. Si el agente no le gana a esa línea, no está aportando.

## Lo que falta

- **El agente no vende.** Copia la entrada del trader pero no su salida, así que la posición queda abierta y el informe la valúa al último precio. Falta copiar el cierre, registrar entrada, salida y comisión real por operación, y con eso el drawdown del informe semanal (hoy el drawdown lo da solo el backtest).
- `velas.py` en modo real se escribió según la documentación pública de Binance y se probó con una respuesta falsa con ese formato; **desde esta sesión no se pudo bajar nada** porque la red del entorno bloquea Binance. La primera vez que lo corras en tu PC, fijate que `python velas.py --info` muestre `"origen": "binance"` y fechas razonables. Si Binance devuelve HTTP 451 (bloqueo por país), probá `--base`.
- El informe es determinístico y gratis: no usa Sonnet para redactarlo, como sugería el prompt. Se puede agregar después, con tope de gasto.
- `REGLAS.md` (las reglas de corte: no se pasa a real con menos de 100 operaciones simuladas, con ganancia neta negativa ni con drawdown mayor al 20 %) está dicho acá y en el prompt, pero no como archivo aparte.
- La API de OKX cambia campos sin aviso: si `traders_reales` devuelve vacío, mirá la documentación de copy trading y ajustá los nombres de campos.
- Las claves de OKX no hacen falta para nada de esto; si algún día se usan, van en variables de entorno y nunca en el repo. Las bases `.sqlite` y `__pycache__` están en el `.gitignore`.
