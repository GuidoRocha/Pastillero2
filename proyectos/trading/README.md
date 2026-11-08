# Trading: el agente que sigue a daytraders, analiza con IA, te avisa y compra con tu OK

Para Adriel, 07/11/2026. Es la idea general, lo que se puede y lo que no, cómo se arma, el presupuesto, lo legal y los pasos. El prompt para dárselo a tu Claude está en [PROMPT.md](PROMPT.md), y el simulador ya programado y probado (recolector de OKX, backtest con veredicto contra bitcoin, agente con aprobación en la Testnet, velas de referencia e informe semanal) en [simulador/](simulador/LEEME.md). Aparte, y para tu cartera real de IOL, está el asesor que te escribe tres veces por día: tu perfil y tus reglas en [CARTERA.md](CARTERA.md) y su prompt en [PROMPT-ASESOR.md](PROMPT-ASESOR.md), y el programa ya escrito y probado en [asesor/](asesor/LEEME.md). Lo que dice "sin verificar" sale de blogs o de una sola fuente porque desde esta sesión no se abren los sitios oficiales: antes de poner plata, se confirma en la página de cada uno.

## La idea, y la parte que hay que decir con honestidad

Querés un agente que mire lo que hacen los daytraders que ganan, lo pase por una IA que analice, te avise por mensaje y, cuando digas que sí, compre. Con $100.000 de prueba (unos USD 65 a 70 al cambio de hoy), en todos los mercados que el analista soporte, investigando la regulación y arrancando por simulación.

Se puede armar, y gratis. Pero cuatro datos mandan sobre cualquier plan:

1. **Casi ningún daytrader gana.** En Brasil, de los que persistieron más de 300 días, el 97 % perdió plata y solo el 1,1 % ganó más que un salario mínimo (Chague, De Losso y Giovannetti, futuros 2013 a 2015). En Taiwán, más de 8 de cada 10 pierde en un semestre típico y menos del 1 % gana de forma confiable después de costos (Barber, Lee, Liu y Odean). eToro declara que entre el 51 y el 61 % de sus cuentas minoristas de CFD pierde, y es el broker con mejor número de 49. Seguir a "los que ganan" tiene un problema de base: la mayoría de los rankings muestra a los que tuvieron suerte en los últimos 30 días, no a los que van a ganar en los próximos.
2. **Ni Invo ni tradingpilotai.com sirven como fuente.** Están explicadas abajo, con lo que encontré de cada una. En resumen: Invo no tiene API ni ejecuta sola, y tradingpilotai.com vende un indicador cerrado que se parece al SuperTrend gratuito, sin la IA de imágenes que creías que tenía.
3. **Con USD 65 no se gana plata, se aprende.** Aunque el sistema rindiera un 5 % por mes, que es un número de los mejores del mundo, serían USD 3. Las comisiones pesan más que eso: en Binance spot 0,1 % por lado; en IOL para CEDEARs 0,5 a 0,6 % más IVA más derechos de mercado por lado, cerca de 1,5 % ida y vuelta, que mata cualquier intradía con ese capital. El valor del proyecto hasta fin de año es tener un sistema probado y medido; la decisión de ponerle más capital se toma con los números de la simulación, no antes.
4. **Acciones de Estados Unidos quedan afuera.** La regla PDT de FINRA limita a 3 operaciones intradía cada 5 días hábiles si la cuenta de margen tiene menos de USD 25.000, en cuenta cash rige la liquidación T+1, y una transferencia internacional cuesta USD 30 a 60: más que todo el capital. Quedan cripto spot (Binance, Bybit, inscriptas como PSAV ante la CNV en 2024) y, más adelante, CEDEARs por PPI.

## Invo, tradingpilotai.com y las capturas de TradingView

**Invo.** Existe: es "Invo: Where Traders Are Made", antes Involio, de Involio Inc. (Scottsdale, Estados Unidos), lanzada en 2023 con USD 1,4 millones de inversión. En 2023 se presentaba como una capa social que muestra las operaciones de traders "verificados"; dos fuentes de 2026 (sin verificar, no se pudo abrir el sitio) dicen que hoy es copy trading de futuros perpetuos de cripto sobre Hyperliquid, un exchange descentralizado: billetera no custodial, apalancamiento, liquidaciones, comisión taker desde 0,0768 %, y compras dentro de la app de USD 57,50 a 75 por mes según la ficha de Google Play. Lo que la descarta para el agente: no tiene API ni webhooks públicos (los "bots de Involio" que aparecen son de terceros y dicen leer el tráfico de la app, un riesgo serio); no figura registrada ante la SEC ni ante la CNV, y tampoco hay alertas contra ella; ninguna fuente menciona Argentina, pesos ni Mercado Pago; y si corre sobre perpetuos, el seguidor copia también la liquidación del líder. Entre un cuarto y un tercio de tu presupuesto mensual en suscripción, antes de perder un peso operando. Si querés mirar qué hacen otros, sirve como app; como fuente para una máquina, no. La única fuente de la comparación que hoy se lee por API y además tiene registro PSAV es OKX (la inscripta es OKX Fintech S.A. de C.V., sociedad mexicana; el número de registro no se confirmó; profit share máximo 13 % en spot y hasta 30 % en futuros). Bitget tiene PSAV desde junio de 2026, mínimo 50 USDT, profit share con marca de agua en spot y una API oficial de copy trading v2 que vale la pena mirar como segunda fuente. El registro PSAV es antilavado: no protege al inversor ni garantiza fondos, y la RG 1172/2026 de octubre endureció el régimen.

**tradingpilotai.com.** Vende indicadores Pine Script cerrados para TradingView (TPAI con flechas BUY/SELL "confirmadas al cierre de vela", TP ORB de rupturas, HEXR PRO de confluencia), un curso y un Discord. Precios: USD 25 por semana y USD 749,99 de por vida sin reembolso (dos fuentes); los USD 75 por mes aparecen en una sola. Un reseñador que pagó (Brokerlistings, 2026) dice que el indicador principal es una banda de volatilidad que sigue al precio y se da vuelta: eso es la mecánica del SuperTrend, que en TradingView es gratis; como el código está cerrado, no se puede comprobar. Trustpilot tiene dos reseñas; no hay track record publicado, auditoría ni empresa verificable ("Pilot Ridge LLC" aparece en una sola fuente). **La IA que analiza capturas de gráficos no aparece en ninguna fuente**: ni en el sitio, ni en Whop, ni en las reseñas. La palabra "AI" está en el nombre, no en el producto. Ojo con la confusión: hay una alerta de IOSCO contra "Trade Pilot AI" en tradepilotai.live, que es otro dominio.

**Pegarle la captura de TradingView a una IA.** Tres cosas que mandan:

- Automatizar las capturas con Playwright o Selenium está prohibido por los términos de TradingView ("cualquier método automatizado de recolección de datos, incluido screen scraping") y el artículo oficial dice que termina en baneo de la cuenta. El snapshot manual (Alt+S) es gratis pero no se programa. chart-img.com renderiza gráficos por API con clave gratis, pero sus planes y su licencia frente a TradingView quedaron sin dato.
- La evidencia de 2026 sobre modelos con visión leyendo velas es mala: una auditoría de abril midió 51 a 57 % de acierto en dirección con intervalos que incluyen el 50 % (37 muestras, sin revisión por pares); un benchmark de abril encontró que solo rinden en tendencias persistentes y con sesgos fuertes (Claude Sonnet 4.5 fue el mejor del grupo, pero el acierto aparece cuando la tendencia ya es obvia, y eso lo hace una media móvil); un paper de junio muestra que ignoran la información de las velas o la usan al revés. Al nombrar patrones, un acierto en 215. La confianza que declara el modelo no distingue aciertos de errores.
- Lo mismo que vende tradingpilotai se calcula gratis en Python con datos de velas por API (Binance público, Finnhub) y `pandas`: SuperTrend, medias, RSI, ATR. Sin captura, sin suscripción, sin violar términos, y se backtestea sobre años en segundos.

Si igual querés probar la lectura por imagen, se hace barato y medido: mandar una captura de 1.000 por 600 píxeles a Haiku 5.5 cuesta unos USD 0,0003 (USD 0,03 cada 100 análisis), y a Sonnet 5.5 unos USD 0,006. El protocolo está en el prompt: 100 instantes elegidos al azar sobre dos años de velas, gráficos recortados en ese instante sin ticker ni fecha, cada uno mandado 5 veces para medir si el modelo contesta siempre lo mismo, cada uno también invertido para ver si mira la estructura, y comparado contra una moneda, contra "siempre LONG", contra una media móvil y contra SuperTrend. Para decir que le ganó al azar hacen falta al menos 59 aciertos de 100; 55 es ruido. Lo esperable, según lo de arriba, es que no le gane a SuperTrend: en ese caso Claude queda para explicar la señal en castellano y auditar el tamaño de la orden, no para predecir.

## Qué va a poder hacer, por etapas

**Etapa 0, backtest (días).** Bajar el historial público de posiciones de los "lead traders" de OKX y correr el sistema sobre el pasado: qué hubiera pasado copiando a los 20 primeros del ranking cada mes, con comisiones, con el retraso de 5 minutos que tienen los datos públicos y con tu demora en aprobar. Sin esto no hay nada que decidir.

**Etapa 1, simulación en vivo (semanas, hasta fin de año).** El agente corre en tu PC: lee señales (OKX público y, si querés, alertas de TradingView por webhook), las pasa por Haiku 5.5 para un análisis corto (contexto del par, volumen, noticias, nivel de riesgo), te manda por Telegram "comprar X por USDT Y, razón, riesgo" con botones Sí y No, y ejecuta en la Testnet de Binance con plata ficticia. Todo queda en un registro: señal, análisis, tu decisión, precio de entrada y salida, comisión simulada. Cada semana, un informe: ganancia neta, drawdown, cantidad de operaciones, contra haber comprado y tenido bitcoin.

**Etapa 2, real con capital chico (solo si la etapa 1 cierra).** La misma pila contra Binance real, spot sin apalancamiento, con una clave de API que solo puede operar (sin retiros, con lista de IP) y un tope duro en el código: nunca más de un porcentaje fijo del capital por operación y nunca más de una pérdida diaria fijada. Fondeo por P2P con USDT (1 a 3 % de spread).

**Etapa 3, CEDEARs en pesos (más adelante).** PPI tiene API oficial, sandbox y datos de mercado en streaming gratis, con fondeo único de $5.000 para abrir la cuenta. Para intradía las comisiones locales no cierran con este capital; sirve para posiciones de días o semanas.

## Cómo se arma

| Pieza | Qué usar | Por qué | Costo |
| --- | --- | --- | --- |
| Señales de traders | Endpoints públicos de copy trading de OKX: ranking de lead traders, posiciones abiertas y cerradas por trader, 5 pedidos cada 2 segundos, sin clave ni cuenta | Es la única fuente gratis y estructurada de "qué hace el que gana". Contras: 5 minutos de retraso y datos ocultos si el trader activa la protección | 0 |
| Señales técnicas (opcional) | TradingView Essential con alertas por webhook (plan gratis no tiene webhooks; exige 2FA; las alertas vencen a los 2 meses; hay que responder en menos de 3 segundos y poner una clave secreta en el mensaje) | Solo si querés tus propios indicadores además de copiar. Prueba de 30 días; descuentos de Black Friday a fin de noviembre | 14,95 por mes |
| El motor | Freqtrade (abierto, Python) o un agente propio en Python | Freqtrade ya trae backtest, modo simulado, Telegram y gestión de riesgo; se le agrega el paso "preguntar antes de comprar". Armar eso de cero son semanas | 0 |
| El análisis con IA | Haiku 5.5 por API para cada señal; Sonnet 5.5 solo para el informe semanal | 50 señales por día con Haiku son unos USD 3 por mes. Opus o Fable no aportan a esto y cuestan 40 veces más | 1 a 5 por mes, dentro de los créditos de Max |
| Avisos y aprobación | Bot de Telegram con botones | Gratis, en tu celular, y queda registrado | 0 |
| Indicadores de compra y venta | SuperTrend, medias y RSI calculados en Python sobre velas por API (Binance público, Finnhub) | Es lo mismo que venden los indicadores pagos "con IA", sin captura ni suscripción | 0 |
| Lectura de gráficos por imagen (experimento) | Captura de 1.000 por 600 a Haiku 5.5 con prompt fijo y neutral | Solo como prueba medida contra la moneda y contra SuperTrend; la evidencia de 2026 dice que no aporta | 0,03 cada 100 análisis |
| Ejecución simulada | Binance Spot Testnet (gratis, fondos ficticios que se reinician cada mes); Alpaca paper para acciones (simula la regla PDT); Bybit demo | Precios reales, plata de mentira | 0 |
| Ejecución real | Binance spot por API, clave solo para operar; después PPI para CEDEARs | Las dos tienen API oficial e inscripción en la CNV | Comisiones |
| Datos de mercado | Websockets públicos de Binance (gratis); Finnhub 60 pedidos por minuto para uso personal; Alpha Vantage solo 25 por día | Lo gratis alcanza para cripto. yfinance es solo para uso personal | 0 |
| Dónde corre | Tu PC, con las claves en variables de entorno | Si se apaga la PC, nada compra: en simulación es lo que querés | 0 |

Lo que no te recomiendo, aunque lo pidas: pagar señales o indicadores (tradingpilotai.com a USD 25 por semana, Whop, Trade Ideas a USD 254 por mes, Tickeron, Kavout: cerrados, sin track record o de acciones de Estados Unidos y fuera de presupuesto); usar Invo como fuente (no tiene API); capturar TradingView con un robot (baneo); 3Commas (USD 20 a 140) o Cryptohopper (USD 29 a 129), que ejecutan sin paso de aprobación y además exigen TradingView pago; copiar en eToro (mínimo USD 200 por trader y Argentina opera por una entidad de Seychelles); leer grupos de Telegram con un "userbot" en tu número (te lo cierran: si lo hacés, con un número secundario); bots que leen Discord (prohibido); y manejar plata o claves de otra persona, ni de un amigo.

## Presupuesto

| | Etapas 0 y 1 (hasta fin de año) | Etapa 2 (real) | Etapa 3 (CEDEARs) |
| --- | --- | --- | --- |
| Una vez | 0 | Capital: $100.000 que podés perder enteros. Alta en Binance con DNI, 18 años alcanza | $5.000 para abrir PPI (queda como saldo) |
| Por mes | API de Claude: USD 1 a 5 (dentro de los créditos de Max). TradingView: 0 o 14,95 si lo usás | Igual, más comisiones: 0,1 % por lado en Binance, 0,075 % pagando con BNB | Comisiones de PPI, a confirmar en su tarifario |
| Horas tuyas | 30 a 50: instalar, backtest, afinar y mirar el Telegram todos los días | 5 por semana | 10 para la integración |
| Créditos de Claude Code | Medio las dos primeras semanas (instalación y backtest); después bajo | Bajo | Bajo |

## Lo legal que toca

- **Operar tu propia plata no pide ningún registro.** Con 18 años abrís cuenta en Binance, Bybit o PPI con DNI.
- **Vender señales, asesorar o manejar plata de otros sí.** Es la Ley 26.831: el Agente Asesor Global de Inversión necesita una SA o SAS con objeto exclusivo y un patrimonio mínimo en UVA (65.350 según la RG 821/19, vigencia sin verificar); la vía barata es el Agente Productor, persona humana con examen de idoneidad que trabaja bajo un ALyC. Operar con las claves de API de otra persona sin registro puede encuadrar en intermediación financiera no autorizada (artículo 310 del Código Penal). La CNV publica alertas de "asesores" no registrados. **Si algún día lo vendés, vendé el software: cada uno con sus claves y su cuenta, con aviso de riesgo, nunca señales ni ejecución por terceros.**
- **Exchanges:** operar solo en los inscriptos como PSAV ante la CNV (Ley 27.739, RG 994/2024 y 1058/2025). Binance y Bybit están desde 2024; Bitget figura inscripta en junio de 2026 sin verificar. Los exchanges informan saldos a ARCA.
- **Impuestos (al 07/11/2026):** ganancia por cripto, 15 % cedular; la compraventa de CEDEARs está exenta (la propuesta de gravarla al 15 % se retiró el 04/11/2026 y puede volver), sus dividendos tributan por escala con el 30 % ya retenido en Estados Unidos; las ONs con oferta pública están exentas para personas humanas; Bienes Personales arranca en ARS 384,7 millones. Nada de esto se paga con $100.000, pero el registro de operaciones se guarda desde el día uno.
- **Si se usan alertas de TradingView o datos de Finnhub:** las licencias gratis son de uso personal, no para revender.

## Los pasos

1. Crear el bot de Telegram en BotFather y la clave de API de Claude con tope de USD 10 por mes. Guardarlas en variables de entorno.
2. Instalar Freqtrade (o armar el agente en Python) en la PC; conectarlo a la Testnet de Binance.
3. Bajar el ranking y el historial de posiciones de los lead traders de OKX; guardarlos en una base local todos los días (la API pública solo muestra el presente y el pasado reciente: el historial propio es lo que vale).
4. Backtest con reglas escritas: a quién se copia (por ejemplo, los 20 primeros por ganancia de 90 días con al menos 100 operaciones), cuánto por operación (1 a 2 % del capital), cuándo se sale, comisiones, retraso de 5 minutos, tu demora en aprobar (medila: si tardás una hora, el backtest la tiene que incluir), y la parte que se lleva el trader en copy trading real (8 a 13 %).
5. Si el backtest da positivo neto contra tener bitcoin: simulación en vivo con avisos por Telegram y aprobación con botones. Mínimo 100 a 200 operaciones antes de sacar conclusiones; con menos, el resultado es ruido.
6. Informe semanal automático: ganancia neta, drawdown máximo, cantidad y tamaño de operaciones, cuántas aprobaste y cuántas no, contra bitcoin sin tocar.
7. Recién con eso, decisión de pasar a real, con tope por operación y por día en el código, no en el prompt.

## Riesgos y qué hacer

| Riesgo | Qué hacer |
| --- | --- |
| El sistema "gana" en backtest por sesgo de supervivencia (copiás a los que ganaron, no a los que van a ganar) | Elegir a quién copiar con datos de antes y medir con datos de después, nunca con los mismos; cambiar la lista cada mes como lo harías en vivo |
| Comisiones y spread se comen la ganancia | Modelarlos siempre; nada de intradía con capital chico; comparar contra bitcoin sin operar |
| Una clave de API filtrada vacía la cuenta | Clave solo para operar, sin retiro, con lista de IP; en variables de entorno; nunca en el repo ni en el chat |
| El agente compra sin preguntar por un error | El botón de aprobación es obligatorio en el código; tope por operación y pérdida máxima diaria; la etapa real arranca con el 20 % del capital |
| La IA inventa un análisis convincente | El análisis es para ordenar, no para decidir: se mide si las señales que la IA puntuó alto rindieron mejor que las que puntuó bajo; si no, se saca |
| Te cierran la cuenta de Telegram por leer grupos | No automatizar grupos ajenos con tu número |
| Te tienta subir el capital después de dos semanas buenas | Regla escrita de antemano: nada se decide con menos de 100 operaciones ni con menos de 3 meses |

## Cuándo frenar

- Si el backtest con comisiones y retraso no supera a tener bitcoin: no se pasa a simulación en vivo.
- Si después de 100 a 200 operaciones simuladas la ganancia neta es negativa o el drawdown pasa del 20 %: se archiva el sistema, queda el aprendizaje y el código.
- Si para que dé positivo hace falta operar sin aprobación o con apalancamiento: no se hace.
