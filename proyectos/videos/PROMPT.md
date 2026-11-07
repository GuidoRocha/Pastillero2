# La serie de prompts para tu Claude: Shorts en masa, un canal, solo YouTube

Son tus seis prompts reescritos para que Claude Code pueda hacerlos de verdad, en orden, y con lo que las reglas de YouTube permiten monetizar (ver [README.md](README.md)). Antes de empezar tené: la clave de la YouTube Data API en un proyecto de Google Cloud (gratis, 10.000 unidades por día) para los prompts 1, 2 y 6; el conector de Eviolite agregado con `claude mcp add --transport http eviolite https://eviolite.app/api/mcp` y autenticado con `/mcp`, con un pack de EUR 8 cargado, para los prompts 3 y 4; y, si preferís imágenes más baratas, una clave de Replicate. Todas las claves en variables de entorno, nunca en el chat. Modelo: Opus 5.5 con esfuerzo `medium` para los prompts 1, 2 y 6 (son de análisis); Sonnet 5.5 para el 3, el 4 y el 5 (son de producción repetitiva). Cada prompt espera tu OK antes de gastar.

Lo que falta de tu lista original y por qué: el ranking con clips de TikTok ajenos y remakeit.io con enlaces de videos de otros no se monetizan en YouTube y traen reclamos de derechos; el prompt 5 hace el mismo formato con material propio. "Muchas cuentas" tampoco: una sola cuenta de AdSense por persona y cada canal tiene que llegar solo a los 10 millones. Plataformas: YouTube y TikTok, los mismos videos a la misma hora (tu decisión del 07/11); TikTok no paga en Argentina, suma público.

## Prompt 1: los 20 nichos, con datos de YouTube

```
OBJETIVO: armar una tabla de 20 nichos de YouTube Shorts sin dar la cara, producibles con IA (guion propio, voz sintética, imágenes o clips generados), ordenados por demanda, ingresos y competencia, con datos sacados de la YouTube Data API y no de blogs.

CONTEXTO:
- Clave de la API en YOUTUBE_API_KEY. Cuota: 10.000 unidades por día; search.list cuesta 100, videos.list y channels.list cuestan 1. Planificá como máximo 60 búsquedas por día y guardá todo en SQLite para no repetir.
- Partí de la lista de 20 nichos de NICHOS.md en esta carpeta. Para cada nicho: 3 búsquedas en inglés con filtros videoDuration=short, publishedAfter de los últimos 90 días y order=viewCount; para cada resultado, estadísticas del video y del canal; quedate con los canales que publiquen solo Shorts y no muestren rostro (si no podés saberlo, anotalo).
- Demanda: suma y mediana de vistas de los 50 Shorts más vistos de los últimos 90 días por nicho. Competencia: cuántos canales distintos aparecen y cuántos nacieron en 2026 (fecha de creación del canal). Ingresos: el RPM no sale de la API; usá los rangos de NICHOS.md y marcalos como estimación de terceros.
- Sé pesimista: para cada nicho anotá si entra en alguna categoría de contenido inauténtico (plantilla repetida, personajes de IA hablando de salud o finanzas, clips perturbadores) o reutilizado (clips ajenos, texto leído de otros).

LÍMITES:
- Nada de inventar canales ni cifras: todo lo que no salga de la API va como "sin dato" o "estimación de terceros".
- No descargues videos. No uses librerías no oficiales de transcripciones sin avisarme.
- No gastes más de 6.000 unidades de cuota por día.

ENTREGA:
1. Un script que corre con un comando y guarda la base.
2. La tabla de 20 nichos con: mediana de vistas de los top 50, cantidad de canales, canales creados en 2026, RPM estimado con fuente, riesgo inauténtico, y puntaje 1 a 10 en demanda, ingresos y competencia (10 = poca competencia), con la fórmula escrita.
3. Para los 5 primeros, 3 canales de ejemplo con suscriptores, fecha de creación y vistas de sus últimos 30 Shorts, con enlace.
4. Los 5 nichos que descartarías aunque paguen bien, y por qué.

LISTO CUANDO: tengo la tabla, la fórmula y la base, y puedo volver a correrlo en un mes para ver qué cambió.
```

## Prompt 2: el nicho elegido, con pesimismo

```
OBJETIVO: analizar la estructura de los mejores canales de Shorts sin rostro del nicho <NICHO> en los últimos 12 meses (noviembre de 2025 a noviembre de 2026) y decirme, con pesimismo, qué posibilidades reales tiene un canal nuevo de entrar.

CONTEXTO:
- Clave en YOUTUBE_API_KEY, misma base SQLite del prompt 1.
- Encontrá los 20 canales del nicho con más vistas en Shorts publicados en los últimos 12 meses (búsquedas por palabras clave del nicho, publishedAfter, order=viewCount, videoDuration=short). Para cada canal: fecha de creación, suscriptores, cantidad de Shorts en el período, frecuencia (Shorts por semana), duración típica, vistas por Short (mediana y máximo), cuántos Shorts superan 1 millón, el texto de los títulos (el gancho suele estar ahí), y la miniatura del primer fotograma (bajá la miniatura que da la API y mirala).
- Lo que no sale de la API: si usan voz sintética, si son plantilla repetida, si fueron desmonetizados. Inferilo mirando 5 Shorts de cada canal desde el navegador y anotalo como observación tuya, no como dato.
- Comparación obligatoria: cuántos de esos 20 canales nacieron en 2026 y llegaron igual, y cuántos tienen menos de 1.000 suscriptores con millones de vistas (eso pasa en Shorts y es la trampa: vistas sin suscriptores no monetizan).

LÍMITES:
- Nada de inventar. Si un dato no existe, "sin dato".
- Cuota: máximo 6.000 unidades por día.

ENTREGA:
1. Tabla de los 20 canales con todo lo de arriba.
2. La estructura común: duración, gancho (patrones de los títulos y de los primeros fotogramas), frecuencia, qué hacen distinto los 3 mejores.
3. Qué tan parecidos son entre sí (si 15 de los 20 son la misma plantilla, el nicho está saturado y además es inauténtico por definición).
4. Un párrafo pesimista con números: cuántos de los 20 son de 2026, cuántas vistas por Short necesita un canal nuevo para llegar a 10 millones en 90 días publicando 3 por día, y si alguno de los 20 lo logró en su primer trimestre.
5. Tu recomendación: entrar, entrar con un giro (cuál) o cambiar de nicho.

LISTO CUANDO: tengo la tabla, los patrones y la recomendación con los números que la sostienen.
```

## Prompt 3: 15 ganchos de hasta 12 palabras, cada uno con su imagen

```
OBJETIVO: escribir 15 ganchos de hasta 12 palabras para Shorts del nicho <NICHO>, cada uno con la imagen del primer fotograma que lo acompaña, generada y mostrada acá.

CONTEXTO:
- Reglas que la evidencia respalda (todo de terceros, sin verificar): mejor 9 a 12 palabras que 4; afirmaciones antes que preguntas (solo el 10 % de los ganchos ganadores pregunta); hablarle a "vos"; recompensa adelantada en el primer segundo; texto en pantalla de 3 a 6 palabras ya en el primer fotograma; sin logo, sin intro, sin "hola"; el sujeto ya en pantalla.
- Usá al menos 10 patrones distintos de estos 15: segunda persona directa; afirmación que contradice lo que todos creen; empezar por el final; número raro y específico; lista con cantidad; consecuencia o advertencia; historia a mitad de la acción; comparación X contra Y; pregunta con apuesta (una sola); cuenta regresiva con promesa; "nadie te cuenta"; dato con escala absurda; apertura calma; "mirá lo que pasa cuando"; texto que contradice la imagen.
- Imágenes: generá cada primer fotograma en vertical 9:16 con Nano Banana por el conector de Eviolite (3 créditos cada una, unos USD 0,04) o con Flux schnell en Replicate (USD 0,006). Antes de generar, decime el total en créditos y esperá mi OK. Mostrame cada imagen al lado de su gancho (leé el archivo generado y describilo en una línea).
- Idioma: inglés para publicar, con la traducción al castellano al lado para que yo lo entienda.

LÍMITES:
- Tope: 20 imágenes en total (15 más 5 regeneraciones). Nada de personas reales reconocibles ni de marcas.
- Ningún gancho con promesa falsa ni título engañoso: es motivo de terminación.

ENTREGA: una tabla con número, patrón, gancho en inglés, traducción, texto que va en pantalla, descripción del fotograma, ruta de la imagen, y costo total gastado.

LISTO CUANDO: veo las 15 imágenes con su gancho y el gasto fue el que aprobé.
```

## Prompt 4: producir el Short entero con Eviolite, presupuestando antes

```
OBJETIVO: dejar andando en mi PC con Windows una línea de producción que, a partir de un tema y un gancho, escribe el guion, genera la voz, pide los clips a Eviolite, arma el Short vertical de 30 a 45 segundos con subtítulos, escribe título, descripción y etiquetas, lo sube a mi canal como privado y anota el costo en una planilla. Antes de gastar un crédito, presupuesta y espera mi OK; después me muestra cada resultado intermedio.

CONTEXTO:
- La PC: Windows, i9-10900K, 16 GB de RAM, placa de video chica: nada de generación local de video ni imagen.
- Guion: Haiku 5.5 o Gemini Flash por API. Tiene que decir algo que no esté en los 10 primeros resultados de YouTube para ese tema; si no lo logra, el tema se descarta. Un guion por Short, nunca plantilla con el texto cambiado.
- Voz: Kokoro local; si no rinde en inglés, Azure Speech nivel gratis (AZURE_SPEECH_KEY).
- Clips: conector de Eviolite (ya agregado y autenticado). Empezá con Veo 3.1 Lite (4 créditos por clip) y Nano Banana para imágenes fijas; Kling y Seedance solo si yo lo pido. Preguntale al conector el saldo antes y después.
- Montaje: ffmpeg y MoviePy; subtítulos palabra por palabra con faster-whisper; música solo de Pixabay o de la Biblioteca de audio de YouTube; cambio visual cada 3 a 5 segundos; el gancho en texto grande desde el primer fotograma.
- Subida: a YouTube por la Data API con OAuth, como privado, con la marca de contenido sintético activada; y a TikTok con el mismo archivo limpio, como borrador, por Upload-Post (gratis hasta 10 por mes) o a mano desde la web hasta que tenga mi propia API auditada. Yo publico los dos a la misma hora después de verlos. Título, descripción y etiquetas distintos para cada plataforma, generados por el guion.
- Planilla (CSV o SQLite): fecha, tema, gancho, patrón, duración, voz, modelo de clips, créditos gastados, costo en USD, fuente y licencia de cada insumo, hora de publicación, y columnas para YouTube (mostrado en feed, vistos contra pasados, vistas interactuadas a 7 días, retención, suscriptores) y para TikTok (vistas, tiempo medio de visualización, seguidores a 7 días); las que la API no da, las cargo yo.

LÍMITES:
- Presupuesto: 400 créditos en total hasta que yo diga otra cosa; nunca más de 60 créditos por Short sin preguntar.
- Un canal de YouTube y una cuenta de TikTok, los mismos videos. Nada se publica solo.
- Nada de clips ni imágenes de otros canales, ni de TikTok, ni de películas. Nada de leer Reddit por API.
- Las claves en un archivo .env fuera del repo; .gitignore en el primer commit. Sin commit ni push sin pedírmelo.

ENTREGA:
1. Plan en cinco pasos con el presupuesto de créditos por Short; espero mi OK.
2. El primer Short, mostrándome en orden: guion, audio, cada clip, el montaje y el título, con el saldo de créditos antes y después.
3. La línea de producción que corre con un comando y un tema.
4. Una cola de 30 temas y ganchos para que yo apruebe de antemano.
5. LEEME.md con cómo correrlo, dónde están las claves, cuánto cuesta cada Short y cómo leer la planilla.

LISTO CUANDO: corro el comando con un tema, en menos de 15 minutos tengo el Short subido como privado, la planilla tiene la fila con su costo, y gasté lo que aprobé.
```

## Prompt 4 bis: un episodio de 2 minutos con Higgsfield Content Factory, una sola prueba

Antes: cuenta de Higgsfield con el plan Starter (200 créditos, unos USD 23 con impuestos), el MCP agregado con `claude mcp add --transport http --scope user higgsfield https://mcp.higgsfield.ai/mcp` y la sesión iniciada con `/mcp`. Es tu prompt del 07/11 pasado por el prompter: de 600 palabras a 200, con tope de créditos y OK previo.

```
OBJETIVO: producir un episodio original de 2 minutos (o tres de 1 minuto si rinde más), vertical 9:16, de animación 3D explicativa sobre ciencia, ingeniería, supervivencia o situaciones hipotéticas, con narración y subtítulos grandes, para medir si la herramienta sirve antes de pagar más.

CONTEXTO: referencia de formato: <enlace de TikTok o Instagram>. Sirve solo para ritmo, encuadres y estructura; no se copia guion, personajes ni historia. Herramienta: Higgsfield Content Factory por MCP. Estilo pedido: 3D isométrico con cortes transversales, un personaje chico, cámara moderada, luz y clima cuando aporten; si no hay un preset así, elegí el más cercano y decime cuál. Idioma: inglés para el canal; si la herramienta permite elegir, generá también la voz en castellano neutro en un clip de 15 segundos para comparar. Guion: gancho de 2 segundos, planteo, desarrollo, escalada, clímax y cierre que resuelve la pregunta inicial; frases cortas; cada escena muestra lo que dice la voz.

LÍMITES:
- Antes de generar, mostrame el guion y la lista de escenas con el costo exacto en créditos que informa la herramienta; esperá mi OK. Tope: 200 créditos en total.
- Datos científicos con fuente al pie del guion; ningún número inventado.
- Sin presentador superpuesto si la herramienta no lo hace bien; decime cómo agregarlo después.
- No compres créditos ni cambies el plan: si no alcanza, parás y me avisás.

ENTREGA: guion, escenas, el mp4 final, los subtítulos, los créditos gastados, y tu opinión en cinco líneas: calidad del 3D, consistencia del personaje, sincronía de voz y animación, y si lo publicarías.

LISTO CUANDO: tengo el mp4 de unos 2 minutos, la voz coincide con la animación en cada escena y el gasto no pasó de 200 créditos.

SUPUESTOS: el MCP está conectado y el plan Starter cargado.

PREGUNTAS: ¿qué tema? Si no, propongo 5 y elegís.
```

Qué decide esta prueba: si el resultado sale con voz aceptable, personaje consistente y un 3D que no da vergüenza, se compara contra los Shorts de la pila gratis en la planilla, con las mismas reglas (subido como privado, etiqueta de IA, vistas a 7 días). Si no, se archiva y no se paga un segundo mes.

## Prompt 5: el formato ranking, con material propio

```
OBJETIVO: hacer Shorts de ranking ("top 5 de <TEMA>") con 5 momentos de 4 segundos cada uno, cuenta regresiva del 5 al 1 y el mejor al final, usando únicamente clips e imágenes generados o con licencia, nunca clips de TikTok ni de otros canales.

CONTEXTO:
- Usá la línea de producción del prompt 4. Cada momento: un clip de Veo Lite o una imagen de Nano Banana con movimiento, texto grande con el puesto y una frase de hasta 8 palabras, voz que anuncia el puesto.
- El criterio del ranking tiene que estar dicho en el primer segundo ("los 5 motores más raros que existieron, del 5 al 1") y ser verificable: si el ranking afirma hechos, cada ítem lleva fuente en la descripción.
- Variación obligatoria entre rankings: cambiá el orden de presentación, la voz, la música, el tipo de visual y la estructura del cierre; dos rankings seguidos no pueden parecer la misma plantilla.

LÍMITES: los del prompt 4. Si un tema solo se puede hacer con clips ajenos (goles, caídas, momentos de TikTok), descartalo y proponé otro.

ENTREGA: 5 rankings producidos y subidos como privados, con su fila en la planilla y una nota de qué variaste entre uno y otro.

LISTO CUANDO: los 5 están subidos y ninguno usa material que no sea generado o con licencia registrada.
```

## Prompt 6: si un Short explota, qué lo hizo despegar, y las variaciones

```
OBJETIVO: cuando un Short supere 10 veces la mediana del canal en vistas interactuadas a 7 días, analizar qué variable lo hizo despegar y producir 5 variaciones que cambien una sola variable cada una; recién si 3 de las 5 superan la mediana, planificar una serie de 10 (nunca 30 copias).

CONTEXTO:
- Datos: la planilla del prompt 4 más la exportación de YouTube Studio (mostrado en el feed, vistos contra pasados de largo, vistas interactuadas, curva de retención, fuente de tráfico, hora, suscriptores). La API de Analytics (reports.query) da views, engagedViews, averageViewDuration, averageViewPercentage, subscribersGained, la dimensión creatorContentType y la fuente de tráfico (insightTrafficSourceType, valor SHORTS); "mostrado en el feed" y "vistos contra pasados" los exporto yo desde Studio.
- Diagnóstico por descarte: si "mostrado en feed" es bajo, fue distribución, no el video; si "vistos contra pasados" es alto, fue el gancho; si la retención se sostiene, fue el ritmo; si vino por búsqueda, fue el título y el tema.
- Las 5 variaciones: solo el gancho; solo la duración; solo el tema con el mismo gancho; solo la voz; solo el primer fotograma. Publicadas en una semana, con la planilla completa a los 7 días.
- Sé pesimista: un video que explotó es una muestra de uno; la mayoría de las series muere al tercer o quinto video; y 30 copias de la misma estructura es la definición de contenido inauténtico.

LÍMITES: los del prompt 4. Nada de títulos engañosos para repetir el pico.

ENTREGA: el informe del Short que explotó (qué variable, con los números), las 5 variaciones producidas, y a los 7 días la tabla comparativa con la decisión: serie de 10 con qué variaciones internas, o no.

LISTO CUANDO: tengo la tabla de las 5 variaciones a 7 días y la decisión escrita.
```

Cuando el canal tenga 90 días de planilla, decidimos con los números si sigue, si cambia de nicho o si se para, con las reglas de corte del README.
