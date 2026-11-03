# 0012 — La etiqueta corta del firmware se deriva, no se guarda

Fecha: 2026-09-21 · Estado: aceptada · Etapa 0

## Contexto

§5 permite una etiqueta de hasta 60 caracteres. §7 manda al pastillero un campo `n` de
hasta 24 caracteres "sin acentos raros". Son dos representaciones del mismo dato.

## Decisión

La base guarda una sola: `alarm.pill_label`, `VARCHAR(60)`, no vacía, tal como la escribió
la persona —con acentos y con el nombre completo—. La versión corta para el firmware la
produce una función pura del dominio en la etapa 1: normaliza a ASCII, recorta a 24
caracteres y desempata si dos alarmas quedaran con la misma etiqueta.

## Consecuencias

- El texto que ve la persona en WhatsApp y el que muestra el pastillero pueden diferir:
  "Ibuprofeno 400 (la blanca chiquita)" contra "Ibuprofeno 400". Es lo correcto: la
  pantalla del pastillero es chica y la persona ya sabe cuál es.
- Cambiar la regla de derivación no requiere migrar datos, pero sí sube
  `alarms_version` para que los pastilleros reciban las etiquetas nuevas.
- La función de derivación se testea al 100 %: acentos, ñ, recorte en medio de una palabra
  y etiquetas que colisionan al truncarse.
