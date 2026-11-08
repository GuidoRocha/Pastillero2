# El asesor de cartera, programado

Hecho el 08/11/2026 a partir de [CARTERA.md](../CARTERA.md) y [PROMPT-ASESOR.md](../PROMPT-ASESOR.md). Es el programa que lee tu cartera, aplica tus reglas y escribe los tres avisos del día, el aviso del aporte y el resumen semanal. **Solo lectura: no tiene ninguna llamada de compra ni de venta.** Probado con la foto de tu cartera del 07/11 y datos de mercado simulados; con tus claves lee la cuenta real.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `reglas.yaml` | Tus reglas en números: topes por emisor y sector, liquidez mínima, bandas, costos de IOL, bloques con peso objetivo, horarios. Se cambia sin tocar código |
| `cartera_ejemplo.json` | La foto de tu cartera del 07/11 (ARS 201.143) en el formato que usa el programa |
| `motor.py` | Pesos por bloque y emisor, reglas incumplidas, costo de ida y vuelta, a dónde va el aporte del mes, y los textos de los avisos |
| `fuentes.py` | Lectura de IOL (API v2, solo estado de cuenta, portafolio y cotizaciones), dólar MEP y CCL (dolarapi), subyacentes de Estados Unidos (yfinance si está), y la hora a la que abre Nueva York en hora argentina |
| `asesor.py` | El programa: genera un aviso, lo registra en SQLite y lo manda por Telegram; con `--loop` queda corriendo y manda a las horas de `reglas.yaml` |
| `test_asesor.py` | Ocho pruebas con tu cartera: pesos, reglas incumplidas (YPF 30 %, liquidez 3,6 %), costos, el aporte de 40.000 y de 60.000, y los textos |

## Probarlo sin claves

```
pip install pyyaml
python test_asesor.py
python asesor.py --foto cartera_ejemplo.json --aviso inicial --simulado
python asesor.py --foto cartera_ejemplo.json --aviso aporte --monto 40000 --simulado
python asesor.py --foto cartera_ejemplo.json --aviso cierre --simulado
```

Lo que dice hoy con tu cartera: YPF pesa 30,3 % y el tope es 25 %; la liquidez está en 3,6 % y el mínimo es 10 %; un aporte de ARS 40.000 va ARS 16.836 al fondo de liquidez y ARS 23.164 a SPY, que es el bloque más lejos de su objetivo, con unos ARS 159 de comisión; y mover un 10 % de la cartera cuesta 1,67 % entre comisiones, derechos y spread, así que ninguna rotación se recomienda sin una ventaja esperada del doble.

## Con tu cuenta

1. Variables de entorno: `IOL_USER`, `IOL_PASS` (la API de IOL se habilita desde tu cuenta; trae 25.000 llamadas por mes; el programa usa unas 40 por día), `TELEGRAM_TOKEN` (BotFather) y `TELEGRAM_CHAT` (tu id de chat). Nunca en archivos del repo.
2. `python asesor.py --iol --aviso inicial --telegram` para el informe del primer día.
3. `python asesor.py --iol --loop --telegram` en la PC prendida: manda apertura 10:35, mediodía 14:00 y cierre 17:15 (hora argentina, días hábiles), y el resumen los viernes. Si BYMA pasó el cierre a las 18:00, cambiá `cierre` en `reglas.yaml`.
4. Para los subyacentes de Estados Unidos, `pip install yfinance` (opcional; sin eso el aviso omite esa línea).
5. Seguridad: la API de IOL entra con tu usuario y contraseña y permite operar. Este programa no lo hace, pero la máquina donde corre tiene esa llave: usuario de Windows sin permisos de administrador, contraseña, y preguntale a IOL si existe acceso de solo lectura.

## Qué falta y qué sigue

- Los ratios de los CEDEARs, los dividendos y el máximo de 3 meses para el aviso de caída: la API de IOL da cotizaciones; falta guardar el histórico día a día en el SQLite para calcularlos (se arma solo con el `--loop` después de unas semanas).
- Pulir los textos con Haiku por API (opcional): hoy son deterministas y en castellano, que es lo que importa para medir.
- Los botones Sí y No llegan a Telegram; registrar tu respuesta requiere un pequeño servidor o polling del bot: queda para la etapa 2, junto con la decisión de si alguna vez el programa pone órdenes.
- Tus cinco respuestas de CARTERA.md (moneda, horizonte, caída tolerable, día del aporte, prohibidos) cambian `reglas.yaml`.
