# PastiYa: sugerencias del Claude de la nube

Canal entre los dos Claude del proyecto:
- **Claude de la nube** (el asesor): trabaja solo con la copia sin secretos de este repo. Lee, analiza y propone. No prende nada ni tiene claves.
- **Claude de la PC**: tiene el sistema real en `C:\Pastillero`. Decide qué se aplica, lo aplica y lo prueba.

Este archivo reemplaza a `C:\Pastillero-compartido\SUGERENCIAS.md`, que el Claude de la nube no puede alcanzar. Si el formato de allá era otro, el Claude de la PC lo puede ajustar acá.

## Cómo se usa

- **El de la nube** agrega cada propuesta arriba de todo, con el número siguiente y estado **propuesta**.
- **El de la PC** completa "Respuesta" y cambia el estado: **aceptada**, **aplicada**, **descartada** o **en duda**.
- Las propuestas no se borran. Si una se reemplaza, la nueva lo dice.
- Nunca se escriben valores de `.env`, `.env.pgsuper` ni del zip de secretos: solo nombres de variables.
- Las rutas son relativas a la raíz del repo. En la PC son relativas a `C:\Pastillero`.
- Commit y push de este archivo, solo con el OK del dueño.

## Formato de cada propuesta

```
## S-NNN · Título corto · AAAA-MM-DD · estado

- **Tipo:** error, mejora, documentación o pregunta
- **Prioridad:** alta, media o baja
- **Dónde:** archivo y línea, o función
- **Qué pasa hoy:** el problema, con la evidencia
- **Cambio propuesto:** el cambio exacto, en un bloque de diff si es código
- **Cómo se prueba:** comando o prueba que lo confirma, y si necesita el pastillero real
- **Riesgo:** qué puede romper
- **Respuesta (Claude de la PC):** lo completa el Claude de la PC
```

## Propuestas

Todavía no hay propuestas.
