# 20 nichos de Shorts sin rostro: lo que hay de datos (07/11/2026)

Es la lista que pediste en el prompt 1, armada con lo que se pudo buscar desde acá y revisada por un verificador. Sirve como punto de partida para el prompt 1 de [PROMPT.md](PROMPT.md), que la vuelve a ordenar con datos de la API de YouTube. Tres advertencias antes de la tabla:

- **Ningún RPM por nicho viene de YouTube.** Salen de AIR Media-Tech (una red de canales que vende servicios de monetización; su panel de 274 canales es lo más serio que hay, pero su tabla por nicho no se pudo abrir) y de blogs de herramientas que venden justamente canales sin rostro (Fluxnote, Miraflow, kineclip, Gofaceless). Fluxnote además dice que el ingreso de Shorts se reparte por país y no por nicho, y se contradice entre sus propias guías. **El país y el idioma de la audiencia pesan más que la fila de la tabla:** Estados Unidos paga 0,08 a 0,33 por mil; Latinoamérica en castellano, cerca de 0,04.
- **Todo RPM de Shorts es el 3 al 14 % del de video largo** del mismo nicho (AIR). Donde solo había RPM largo, está extrapolado y marcado. El verificador bajó los nichos 1 y 5: la mediana de educación en AIR es 10,22, no 14,97, y nadie reporta Shorts educativos cobrando más de 0,03 a 0,10; el escenario "optimista" de 2 millones de vistas para USD 1.000 no se sostiene.
- **Puntaje** = 0,40 × ingresos + 0,35 × demanda + 0,25 × competencia (10 = poca competencia), menos 1 si el riesgo de contenido inauténtico es alto y 0,5 si es medio. Es criterio mío sobre los datos citados, no una medición. "Vistas por mes de los canales top" no se encontró con fuente para ningún nicho: lo tiene que medir el prompt 1.

## El ranking

| # | Nicho | RPM Shorts estimado (USD por 1.000) | Demanda | Ingresos | Competencia | Riesgo inauténtico | Puntaje |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Explicadores de ciencia y "cómo funciona", con gráficos propios | 0,03 a 0,10 típico; 0,31 a 1,43 extrapolado del largo (sin verificar) | 8 | 6 | 4 | medio; alto si es imagen IA más voz IA más dato copiado | 5,70 |
| 2 | Tecnología e IA: noticias y herramientas con capturas propias | 0,13 (AIR gadgets) a 0,30 | 8 | 7 | 3 | medio; noticias re-narradas sin aporte son reutilizado | 5,85 |
| 3 | Finanzas personales educativas, sin consejos | 0,06 a 0,30 (las fuentes difieren 5 veces) | 8 | 7 | 3 | medio, más YMYL y la categoría "personajes de IA hablando de finanzas" | 5,85 |
| 4 | Negocios y casos de empresas | 0,06 a 0,30 | 6 | 7 | 5 | medio | 5,65 |
| 5 | Espacio y astronomía (imágenes de la NASA, dominio público) | sin dato propio; como educación | 7 | 5 | 5 | medio | 5,20 |
| 6 | Humor y sketches animados con personajes propios | 0,12 a 0,35 (AIR entretenimiento); memes 0,01 a 0,03 | 8 | 5 | 3 | medio con guion propio; alto si es meme reciclado | 5,05 |
| 7 | Productividad y hábitos | 0,20 a 0,23 (AIR lifestyle) | 6 | 6 | 4 | medio | 5,00 |
| 8 | Geografía, mapas y "qué pasaría si" | sin dato; tier datos 0,02 a 0,04 | 6 | 4 | 6 | medio | 4,70 |
| 9 | Gaming: historia y datos de juegos, sin gameplay ajeno | 0,17 (AIR) | 7 | 5 | 3 | medio | 4,70 |
| 10 | Lujo, autos y listas de "los más" | sin dato; tier entretenimiento 0,12 a 0,35 | 6 | 5 | 4 | medio; fotos de marcas son reutilizado | 4,60 |
| 11 | Terror e historias de miedo narradas | 0,03 a 0,06 observado | 9 | 4 | 2 | alto | 4,25 |
| 12 | True crime narrado | sin dato; temas sensibles con anuncios limitados | 7 | 5 | 3 | alto | 4,20 |
| 13 | Historias bíblicas y mitología animadas | sin dato | 7 | 4 | 4 | alto: es lo que YouTube barrió en enero de 2026 (el canal más grande era en castellano) | 4,05 |
| 14 | Historia y curiosidades | 0,02 a 0,04 | 9 | 3 | 2 | alto, saturado | 3,85 |
| 15 | Psicología y "datos oscuros" | sin dato; tier datos | 7 | 4 | 3 | alto; roza salud mental | 3,80 |
| 16 | Animales y naturaleza con imágenes IA | sin dato; tier datos | 7 | 3 | 4 | alto: el ejemplo típico de "slop" en la prensa de 2026 | 3,65 |
| 17 | Historias de Reddit leídas | 0,03 a 0,06 | 8 | 3 | 1 | alto: texto ajeno, fondo ajeno, y la API de Reddit no permite uso comercial | 3,25 |
| 18 | Motivación y estoicismo | 0,02 a 0,03 | 9 | 2 | 1 | alto: el prototipo de "producido en masa" | 3,20 |
| 19 | Música ambiental o lo-fi generada con IA | sin dato (el 1,48 de AIR para música es por Content ID de música con derechos) | 6 | 3 | 3 | alto | 3,05 |
| 20 | Trivia, acertijos y quiz | 0,02 a 0,05 | 5 | 3 | 3 | alto: plantilla por definición | 2,70 |

Para vos, el orden práctico es 2, 1, 4 y 5: encajan con lo que estudiás y con lo que estás aprendiendo con Claude, los tutoriales con capturas y los gráficos propios no son "inauténticos", y no tocan salud ni finanzas. El 3 paga parecido pero suma la categoría que YouTube nombró en julio de 2026 y la Ley 26.831 si alguna vez recomendás algo.

## Los 5 que descartaría aunque paguen bien

1. **Cripto, trading y "cómo ganar plata rápido".** YMYL, anunciantes restringidos, personajes de IA hablando de finanzas (categoría no monetizable desde julio de 2026) y la CNV si recomendás activos.
2. **Salud, medicina, dietas y suplementos.** YMYL puro: un error con voz sintética y sin fuente se penaliza como información engañosa.
3. **Recortes de terceros**: highlights deportivos, resúmenes de películas, rankings de TikTok, clips regenerados desde un video ajeno (remakeit.io). Reutilizado por definición, más derechos de autor.
4. **Contenido para niños.** RPM de 0,02 a 0,11 (AIR), sin anuncios personalizados, y es donde más cuesta no ser repetitivo.
5. **Motivación y estoicismo, e historias de Reddit leídas.** RPM de 0,02 a 0,03 con la competencia más feroz; las vistas sin RPM no pagan nada.

## La cuenta para USD 1.000 por mes

| Escenario | RPM | Vistas interactuadas por mes |
| --- | --- | --- |
| Realista, mezcla de países, nicho 1 a 5 | 0,10 | 10 millones |
| Público de Estados Unidos, si el dato de AIR (0,33) fuera cierto | 0,33 | 3 millones |
| Pesimista, castellano para Latinoamérica | 0,04 | 25 millones |

El umbral de YouTube (10 millones en 90 días, 3,3 millones por mes) rinde USD 130 a 330 por mes según el público. Las vistas crudas necesarias son más que las interactuadas, y YouTube no publica la proporción.

## Qué hay que mirar a mano antes de decidir

- La tabla por nicho de AIR Media-Tech (air.io, "What is YouTube Shorts RPM in your niche in 2026"): no se pudo abrir desde acá.
- Playboard (ranking por categoría y país, filtrando Shorts), Viewstats y Social Blade para los canales del nicho elegido: es lo que hace el prompt 2.
- La ayuda oficial de YouTube sobre contenido inauténtico y reutilizado, y el anuncio del 11/08/2026 sobre los cambios de 2027.
