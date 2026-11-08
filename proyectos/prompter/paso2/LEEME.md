# Paso 2 del prompter: el reescritor externo

Hecho el 08/11/2026. Es lo que el README del prompter dejaba para después: un programa que recibe tu pedido tal cual lo escribís, lo convierte en el bloque OBJETIVO / CONTEXTO / LÍMITES / ENTREGA / LISTO CUANDO / SUPUESTOS / PREGUNTAS con la recomendación de modelo y esfuerzo, y si querés lanza `claude -p` con el prompt mejorado. A diferencia del comando `/prompt`, corre afuera de Claude Code: sirve para scripts, atajos de teclado o para encadenarlo con otras herramientas.

## Uso

```
python mejorar_prompt.py "arreglá el bot que pierde mensajes, está en src/x/adapter.ts"
python mejorar_prompt.py --correr "escribime el leeme del copiloto"     # imprime el prompt y lo manda a claude -p
echo "pedido" | python mejorar_prompt.py
```

- **Con `ANTHROPIC_API_KEY`** usa Haiku 5.5 con las mismas reglas de la skill `/prompt`: cuesta centavos por pedido.
- **Sin clave** (`--sin-api` o sin la variable) arma el bloque con reglas: detecta archivos nombrados, elige el modelo según el tipo de pedido (textos y explicaciones a Sonnet bajo, errores y análisis a Opus medio, diseño desde cero a Fable alto), y propone plan mode si hay más de tres archivos. Es más tosco que Haiku, pero ya ordena el pedido y mete los límites que ahorran.

Probado sin clave con dos pedidos: uno de bug con archivo nombrado (sale Opus, esfuerzo medio, subagente Haiku para logs) y uno de texto sin archivo (sale Sonnet, esfuerzo bajo, con el supuesto explícito).

## Lo que falta

Medir tokens antes y después (paso 3 del README): leer los transcriptos locales de Claude Code o `ccusage` y comparar tareas con y sin el reescritor. Y, cuando tengas la clave, comparar la salida de Haiku con la de reglas sobre los mismos veinte pedidos.
