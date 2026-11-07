# Investigación de estilo para los Shorts (Tarea D)

**Fecha:** 07/11/2026. **Método:** 12 búsquedas web (cupo máximo), sin poder abrir páginas externas (WebFetch bloqueado fuera de PyPI/GitHub). Por eso cada dato lleva etiqueta:

- **CORROBORADO**: lo dicen dos o más fuentes independientes, o lo dice la página oficial del servicio (vista en el resumen de búsqueda).
- **SIN VERIFICAR**: una sola fuente, fuente con interés comercial, o deducción propia a partir de lo que describe el pedido.

Resumen en tres líneas:

1. **No encontré ninguna fuente que explique cómo hace sus Reels `making.w.malte`.** Lo que sigue en la pregunta 1 es deducción a partir de las pistas visuales del pedido, marcada como tal.
2. **Blender es gratis y alcanza para el estilo**, pero no hay benchmark de Eevee en una GTX 1650 Super: hay que probarlo en la PC con una escena low-poly (la receta está abajo). Assets CC0 sobran (Kenney, Quaternius, KayKit); el "corte transversal" no viene en los packs, se hace en Blender con un booleano o el addon gratuito CutAway Shader.
3. **Música:** la opción más limpia para usar la misma pista en YouTube y TikTok sin atribución es **Pixabay** (licencia propia, sin crédito obligatorio). Uppbeat gratis exige crédito en la descripción y da 3 descargas + 1 por mes. La biblioteca de YouTube está pensada para YouTube y la de TikTok es solo para TikTok. Content ID puede reclamar igual: hay que guardar el comprobante de licencia de cada pista.

---

## 1) ¿Cómo se producen los Reels "3D isométrico con corte y personaje chico"?

### Qué encontré sobre la cuenta en particular

- **Nada.** La búsqueda ampliada por `making.w.malte` + "isometric cutaway reels" no devolvió ninguna entrevista, hilo de Reddit, tutorial ni mención del autor. Los resultados fueron carretes de pesca y tutoriales de SketchUp. **SIN VERIFICAR** (ausencia de fuente). [F01]
- Tampoco apareció ningún tutorial de 2025/2026 titulado "isometric cutaway explainer reels" o parecido. Lo más cercano es un tutorial de SketchUp + V-Ray para cortes isométricos **estáticos** (crear una caja como objeto de corte, material distinto en la sección, limpieza en Photoshop). Sirve como idea del método, no como prueba de lo que hace esa cuenta. [F02]

Cómo averiguarlo rápido (lo puede hacer el dueño en dos minutos): mirar la bio y los destacados de la cuenta, buscar un Reel de "behind the scenes" o "how I make these", leer si en los créditos o hashtags aparece `#blender`, `#c4d`, `#kling`, `#veo3`, `#midjourney`. Desde la nube no puedo abrir Instagram.

### Las dos formas en que se hace este estilo hoy (deducción propia, SIN VERIFICAR)

Pistas que da el pedido: escenario fijo tipo maqueta, corte transversal (iglú abierto), trabajador naranja chico, presentador en ventana arriba a la izquierda, subtítulo de **una palabra**, y la cámara se mueve. Eso es compatible con dos pipelines:

| | A. 3D clásico (Blender o Cinema 4D con assets) | B. Imagen fija por IA → video por IA |
|---|---|---|
| Cómo se hace | Escena low-poly armada con packs; corte con booleano; cámara ortográfica girando u orbitando con dos o tres keyframes; render Eevee; después CapCut/Premiere para la ventana del presentador y los subtítulos automáticos | Prompt tipo "isometric cutaway, low poly, clay render, orange worker" en Midjourney/Nano Banana/Flux; esa imagen va a Kling, Veo o Seedance como *image-to-video* con un movimiento de cámara suave; clip de 5 a 10 s; después CapCut igual que en A |
| Cómo se nota en el video | Geometría idéntica de un plano a otro, bordes limpios, mismos personajes reutilizados en varios Reels, el movimiento de cámara es perfectamente regular | Bordes que "se derriten", detalles que cambian entre planos, clips de 5 a 10 s pegados, cámara que flota lento, texto dentro de la escena ilegible |
| Costo | Cero (Blender) pero muchas horas la primera vez | Según estimaciones de proveedores (no son benchmarks): por cada 10 s a 1080p, Kling 3.0 ≈ USD 0,50; Seedance 2.0 ≈ USD 0,60; Sora 2 ≈ USD 1,00; Veo 3.1 ≈ USD 2,50. **SIN VERIFICAR** (blog de Medium que cita precios de vendedores) [F03] |

Lo que sí dicen las guías de 2026 sobre el pipeline B (todas fuentes de vendedores, **SIN VERIFICAR**): se arma primero la imagen inicial y después se anima; Seedance acepta hasta 9 imágenes de referencia, Kling y Sora 1 o 2; se mezclan modelos según el plano (Kling para movimientos de cámara, Veo para realismo, Seedance para mantener referencias). [F03][F04]

**Mi lectura para nuestro caso:** el estilo "maqueta isométrica con corte" favorece el pipeline A porque necesitamos el mismo escenario en varios videos y texto legible. El pipeline B requiere cuentas externas y pagos (necesita OK explícito del dueño por las reglas del proyecto) y da peor consistencia entre videos.

---

## 2) Hacerlo gratis en la PC con GTX 1650 Super (4 GB)

### ¿Rinde Blender Eevee a 1080x1920 en esa placa?

- **No encontré ningún benchmark de Eevee (ni Eevee Next, Blender 4.2+) en una GTX 1650 Super.** Lo que hay es indirecto. **SIN VERIFICAR** para Eevee. [F05]
- Renderjuice, usando Blender Open Data (que mide sobre todo **Cycles**, no Eevee), le da a la 1650 Super ≈ 554 puntos y la describe como apta para "escenas livianas, aprendizaje y presupuestos ajustados"; los 4 GB son "limitados, para escenas simples". **CORROBORADO** que es gama de entrada; **no dice nada de Eevee**. [F05]
- Un usuario en Blender Artists reporta que una 1650S le falló al renderizar quedando en 3,8 de 4 GB: el techo de VRAM es el problema real, no la velocidad. **SIN VERIFICAR** (un caso). [F06]
- Un hilo de Daz3D de 2020 dice que Eevee "se come 6 a 10 GB de VRAM fácil", pero es anterior a Eevee Next y con escenas pesadas. **SIN VERIFICAR** y viejo. [F07]

**Qué significa para nosotros:** una escena low-poly con sombreado plano, sin texturas 4K, con un par de luces y sin volumetría, está lejos de esos escenarios. Es muy probable que ande, pero hay que medirlo. Receta de prueba (5 minutos para el dueño, nadie más toca la PC):

1. Abrir Blender, escena por defecto, Render Engine = Eevee, resolución 1080x1920, muestras de render 16.
2. Importar un pack de Kenney (GLB) y meter 20 o 30 piezas y un personaje.
3. Cámara ortográfica, rotación X = 54,736°, Z = 45° (isométrico real; para el "2:1" de videojuego, X = 60°). No hace falta addon.
4. Render de un fotograma y mirar el tiempo. Si da menos de 2 s por cuadro, un Short de 45 s (1350 cuadros) sale en menos de 45 minutos. Si Eevee tira error de memoria, bajar a muestras 8, apagar *Bloom*/*Screen Space Reflections*, o pasar a **Workbench** (sombreado sólido, se ve "maqueta" igual y es casi instantáneo).

### Packs de assets gratis con licencia CC0

Todo lo de esta tabla viene de guías agregadoras de 2026 (cinevva.com); **no pude abrir las páginas de licencia originales**, así que la etiqueta es "CORROBORADO por fuentes secundarias": antes de usar, leer el `LICENSE` que viene dentro de cada zip.

| Pack | Licencia | Personajes | Edificios | Formato | Sirve para el "corte"? |
|---|---|---|---|---|---|
| **Kenney** (kenney.nl) | CC0, sin crédito; 200+ packs, ~40.000 assets | Sí (Mini Characters, Blocky Characters) | Sí (City Kit, Suburban, Industrial, Modular Buildings) | GLB/FBX/OBJ | No vienen cortados: los edificios son modulares (paredes/pisos sueltos), así que el corte se arma sacando piezas o con booleano |
| **Quaternius** (quaternius.com) | CC0 en los packs gratuitos (una guía lo resume como "uso comercial OK, sin reventa") | Sí (Ultimate Modular Characters, animados) | Sí (Ultimate Buildings, Modular Streets) | GLTF/GLB/FBX; ~80 packs, 1.100+ modelos | Igual que Kenney |
| **KayKit** (Kay Lousberg) | CC0 en los packs gratuitos | Sí (Character Pack: Adventurers, Skeletons) | Sí (City Builder Bits, Dungeon) | GLTF/FBX | Igual |
| **Poly Haven** | CC0 | No | Pocos modelos; son **fotorrealistas** (PBR), no low-poly | Blend/GLTF | No para este estilo; útil solo para HDRI de iluminación |
| **Sketchfab** | **Mixta**: cada modelo tiene la suya (CC0, CC-BY, no comercial) | Depende | Depende | Depende | Revisar modelo por modelo; filtrar por CC0 |
| **Poly Pizza** | Mayoría CC-BY, algunos CC0 | Sí | Sí | GLB | Si es CC-BY hay que acreditar en la descripción |

Fuentes: [F08][F09]. Ninguna fuente menciona packs con "edificios en corte transversal" listos: **ese efecto se hace en Blender**, no se descarga.

### Complementos gratis de Blender para corte transversal o isométrico

- **CutAway Shader** (gratis, alpha, publicado en Blender Artists): corta secciones de modelos para imágenes y animaciones; un usuario reporta que necesita subir los rebotes de transparencia para evitar manchas negras (eso es en Cycles). **CORROBORADO** que existe y es gratis; **SIN VERIFICAR** que ande en Blender 4.x. [F10]
- **Bonsai / BlenderBIM "section cutaway"** (gratis, open source): el corte temporal funciona sobre mallas comunes de Blender, no hace falta IFC; se pueden combinar varios planos para hacer una "caja de corte"; en modo booleano se pone lento con mallas densas (nuestras low-poly no lo son). **CORROBORADO** (dos hilos del foro OSArch). [F11]
- **Carver** (venía incluido con Blender; en 4.2+ los addons incluidos pasaron a la plataforma de Extensiones, **SIN VERIFICAR** si sigue ahí): cortes booleanos en el visor; la documentación dice que es "más preciso en vista ortográfica". **CORROBORADO** según el manual de Blender. [F12]
- **RadCut** (de pago, Superhive Market): tapas de sección sin booleanos, no destructivo. No hace falta comprarlo: con un **Boolean modifier** común sobre un cubo que recorta el iglú ya alcanza para el estilo. [F13]
- **Isométrico:** no apareció ningún addon dedicado, y no hace falta: cámara ortográfica con los ángulos de arriba. **SIN VERIFICAR** por búsqueda, pero es geometría estándar.

### Cómo encaja con lo que ya tenemos

El pipeline actual (`make_shorts.py`, `make_tmd.py`) dibuja cuadros con Pillow y los ensambla con ffmpeg a 1080x1920 y 30 fps. Blender puede ser **una etapa más que escupe PNG numerados** (`frame_0001.png`...); `captions.py` se superpone encima igual que ahora, y ffmpeg hace el resto. No hace falta tocar la voz ni la música.

---

## 3) Música gratis con licencia para Shorts y TikTok

### Biblioteca de audio de YouTube

- **No pude leer el texto oficial** (support.google.com/youtube/answer/11610609 apareció en resultados pero no se abre desde acá). **SIN VERIFICAR el texto literal.** [F14]
- Lo que dicen las fuentes secundarias, de forma coincidente: la licencia estándar está pensada para videos **en YouTube**; una comparadora dice que usarlas en otras plataformas "viola los términos"; otra guía reconoce que el Centro de Ayuda "no establece explícitamente una política general para uso fuera de YouTube". **CORROBORADO** que es ambiguo y que nadie oficial dice "sí, usala en TikTok". [F14][F15]
- **Excepción:** las pistas marcadas **Creative Commons (CC BY 4.0)** dentro de la biblioteca sí se pueden usar fuera de YouTube **con atribución** al autor. **CORROBORADO** (dos fuentes). [F14][F15]
- Una fuente advierte que un tercero puede reclamar por Content ID igual por "superposición de bases de datos", y recomienda disputar en YouTube Studio presentando la licencia de la biblioteca. **SIN VERIFICAR** (una fuente). [F15]

**Conclusión práctica:** para publicar la **misma** pista en YouTube y TikTok, la biblioteca de YouTube sirve solo si la pista es CC BY (y acreditamos). Si no, mejor Pixabay o Uppbeat.

### Pixabay Music

- Página oficial de licencia y FAQ (citadas en el resumen): "libre para uso comercial y no comercial"; "la atribución no es requerida pero siempre se agradece"; prohibido vender el contenido como archivo suelto (por ejemplo como archivo de música). **CORROBORADO** (fuente primaria). [F16][F17]
- La FAQ de Pixabay reconoce que "algunas pistas pueden disparar reclamos de Content ID en plataformas como YouTube; se resuelven mostrando tu licencia de Pixabay". **CORROBORADO** (fuente primaria). [F17]
- Un competidor (Thematic) dice que Pixabay "no tiene integración directa con Content ID" para informar la autorización por vos. **SIN VERIFICAR** (vendedor con interés). [F18]
- Para descargar hace falta cuenta gratuita en Pixabay (cuenta externa: requiere OK del dueño por las reglas del proyecto).
- **TikTok y Pixabay:** la licencia de Pixabay cubre **el archivo**; ninguna fuente dice que TikTok prohíba subir música externa en una cuenta personal/creador, pero sí que una **cuenta Business** está restringida a la Commercial Music Library, y que si usás música externa con fines comerciales TikTok puede pedirte una "Music Usage Confirmation" (demostrar que tenés derechos). **CORROBORADO** lo de Business; **SIN VERIFICAR** el detalle de la confirmación. [F19][F20]

### Uppbeat (nivel gratis)

Página de precios y centro de ayuda de Uppbeat (fuente primaria, vistas en el resumen):

- **3 descargas iniciales, se repone 1 por mes; no se acumulan.** **CORROBORADO.** [F21][F22]
- Acceso al **30 % del catálogo** en gratis (una comparadora dice 25 %, puede haber cambiado). **CORROBORADO** el 30 % en la página oficial. [F21]
- **Atribución obligatoria:** cada descarga genera un "Uppbeat Credit" único que hay que pegar en la descripción del video; sin eso, pueden venir reclamos. **CORROBORADO.** [F22][F23]
- Un blog de Uppbeat dice que las descargas gratis están cubiertas para YouTube, TikTok e Instagram **siempre que incluyas el crédito**. **CORROBORADO** (fuente primaria, aunque es su propio blog). [F23]
- **¿Un crédito por video o por descarga?** Una comparadora dice que cada descarga sirve para **un** video y que para reutilizar la pista hay que volver a descargar; la licencia *legacy* decía que el crédito "debe usarse en todos los usos del contenido". **SIN VERIFICAR**: hay que leer el acuerdo de usuario actual (uppbeat.io/user-agreement). [F24]
- **Uso comercial:** el gratis es para individuos; trabajos para clientes y publicidad paga exigen plan Pro. Para un canal propio de divulgación con monetización, las fuentes lo tratan como permitido con crédito, pero conviene confirmarlo en el acuerdo. **SIN VERIFICAR.** [F22]
- Requiere cuenta (cuenta externa: OK del dueño).

### Biblioteca comercial de TikTok (CML)

- **Solo para TikTok.** Cita atribuida a los términos: "Solo podés publicar o compartir videos que incluyan Commercial Sounds dentro de TikTok... Los usos comerciales fuera de TikTok no están permitidos y TikTok no otorga derechos para esos usos". La cita viene de terceros (no pude abrir la página de TikTok). **CORROBORADO** en el sentido general por tres fuentes y el Centro de Ayuda de TikTok for Business aparece listado; **SIN VERIFICAR** el texto literal. [F19][F25][F26]
- El Centro de Ayuda de TikTok for Business dice que las cuentas Business no pueden usar la biblioteca general con fines comerciales y deben usar la CML incluso para contenido orgánico. **CORROBORADO.** [F19]
- **No cubre YouTube.** Si la pista salió de la CML, no se puede reusar en el Short de YouTube. [F25][F26]

### Content ID cuando la misma pista "libre" la registró un tercero

Todo esto viene de vendedores de música (incompetech, stockmusic.net, Premiumbeat, Storyblocks, Scott Buckley) pero es coincidente entre todos y consistente con el proceso documentado de YouTube. **CORROBORADO** como proceso general. [F27][F28][F29]

- "Libre de regalías" no es "sin copyright": el autor conserva el derecho y puede registrar la pista en Content ID; también pasa que alguien la sube con otro título sin autorización.
- Un **reclamo** de Content ID **no es un strike**; disputarlo tampoco genera strike.
- Se disputa desde YouTube Studio adjuntando la prueba de licencia (URL de la pista, captura de la página de licencia con fecha, el crédito de Uppbeat o la descarga de Pixabay). El reclamante tiene hasta **30 días** para responder; si no responde, el reclamo cae.
- Mientras el reclamo está activo, la monetización del video puede ir al reclamante.

**Regla operativa que propongo:** por cada pista, guardar en `out/<slug>.txt` (ya existe ese archivo por video) la URL de la pista, el nombre de la licencia y la fecha de descarga. Es lo que se pega en la disputa.

### Comparación rápida

| Fuente | Costo | ¿Atribución? | ¿Sirve en YouTube? | ¿Sirve en TikTok? | Riesgo de Content ID |
|---|---|---|---|---|---|
| Música sintetizada propia (`music_engine.py`) | 0 | No | Sí | Sí | Nulo (es nuestra) |
| Pixabay Music | 0 (cuenta) | No | Sí | Sí (cuenta personal/creador; Business: dudoso) | Medio; se disputa con la licencia |
| Uppbeat gratis | 0 (cuenta) | **Sí, código en la descripción** | Sí | Sí, con crédito | Bajo; tienen sistema de "whitelist" por crédito |
| Biblioteca de YouTube (estándar) | 0 | No | Sí | **Dudoso / no recomendado** | Bajo en YouTube |
| Biblioteca de YouTube (pistas CC BY) | 0 | **Sí** | Sí | Sí, con crédito | Bajo |
| TikTok CML | 0 | No | **No** | Sí | n/a |

---

## 4) ¿Hay datos de que los subtítulos palabra por palabra y la música alegre mejoran la retención?

### Subtítulos de una palabra ("pop") vs. oración completa

**No encontré ningún estudio independiente ni dato publicado por YouTube o TikTok** sobre palabra por palabra vs. oración entera. Todo lo que apareció son blogs de herramientas de subtitulado, que venden exactamente esa función. **SIN VERIFICAR, todo.**

Lo que dicen los vendedores (para tener la magnitud que manejan, no como dato):

| Vendedor | Afirmación | Método declarado |
|---|---|---|
| clipspeed.ai | Subtítulos animados palabra por palabra: retención media +18 a 28 % vs. +8 a 12 % de los subtítulos estáticos | Ninguno publicado [F30] |
| fluxnote.io | +34 % de tiempo de visualización con énfasis palabra por palabra vs. subtítulos lisos | "Prueba sobre 80 videos cortos", sin detalle [F31] |
| fluxnote.io (otra nota) | Texto animado: +8 a 12 % de duración media de vista vs. texto estático | Ninguno [F32] |
| opus.pro | Subtítulos "bien estilizados": +23 a 40 % | Ninguno [F33] |
| eliro.pro | Subtítulos en TikTok: +12 % de tiempo medio | No cita datos de la plataforma [F34] |

Dato que **sí es medible y no es una venta**: revid.ai, sobre sus propias exportaciones de 2025, reporta que el uso de subtítulos fue casi universal a principios de 2025 y se estabilizó en **84 a 87 %** desde agosto. Eso mide **adopción**, no efecto. **SIN VERIFICAR** (una fuente, datos propios). [F35]

**Qué sí se puede afirmar con honestidad:** (a) el estilo es dominante en los Shorts que funcionan, por lo que no usarlo nos deja fuera de la norma visual del formato; (b) la lógica es razonable: el ojo sigue la voz y no se adelanta a leer el remate; (c) la magnitud del efecto no está medida por nadie independiente. Para el dueño: la única forma de saber si nos sirve es la pestaña de retención de YouTube Studio comparando dos Shorts propios.

### Música alegre vs. fondo neutro

Acá sí hay algo de ciencia, aunque ninguna mide "retención en Shorts" directamente:

- **Estudio de 2024 sobre TikToks de desmentida de desinformación** (873 participantes de EE. UU., resumido por el Research Digest de la British Psychological Society): los clips con presentador experto y **base rítmica rápida** fueron los más eficaces para reducir creencias falsas. Los autores dicen que va "un poco en contra" de estudios previos donde la música de fondo mejoraba la atención y la codificación. Mide **persuasión**, no tiempo de vista. **CORROBORADO** que el estudio existe (BPS lo reseña); el detalle numérico **SIN VERIFICAR** (no pude abrir el paper). [F36]
- **Revisión sistemática y metaanálisis sobre música de fondo en video**: la música aumenta el "compromiso atencional" de forma grande y consistente (g = 1,06; IC 95 % [0,76; 1,37]) y ninguna familia de resultados mostró un costo estadísticamente fiable, **con una excepción**: música que se superpone al habla durante la instrucción **perjudica el recuerdo verbal**. Solo vi una página resumen, no la revista. **SIN VERIFICAR.** [F37]
- **Estudio de 26.025 anuncios en video** (Journal of Advertising Research): el tempo rápido aumenta la intención de compra en anuncios "de promoción" (ganar algo), y no tiene efecto en anuncios "de prevención" (evitar algo). Los autores concluyen que el tempo **no es una palanca universal de "poné música alegre"**. Son anuncios, no Shorts. **CORROBORADO** que existe (podcast oficial de JAR); detalle **SIN VERIFICAR**. [F38]
- Afirmaciones de la industria (RouteNote, Soundstripe, un caso de una marca de belleza con "+25 % de replays"): anecdóticas, sin método. **SIN VERIFICAR.** [F39][F40]

**Qué significa para nuestros Shorts:** (1) música sí, mejor que silencio: eso está bien respaldado. (2) Que sea alegre o de tempo alto ayuda cuando el mensaje es "mirá esto que está bueno" (nuestro caso: explicaciones curiosas), no está probado para retención y puede no ayudar en mensajes de advertencia. (3) **El riesgo concreto es que la música tape la voz y baje la comprensión**: por eso el *ducking* (bajar la música mientras habla la voz) que ya hace `music_engine.py` es más importante que el género. (4) Lo que pide el dueño, que **cambie de video en video**, no tiene estudio a favor ni en contra; el argumento es de sentido común (evitar que el público "se acostumbre") y es compatible con todo lo anterior.

---

## Tabla de fuentes

| ID | Fuente | Tipo | Qué aporta | Estado |
|---|---|---|---|---|
| F01 | Búsqueda "making.w.malte isometric cutaway" (sin resultados pertinentes) | — | Ausencia de información sobre la cuenta | SIN VERIFICAR |
| F02 | archademia.com, "3D Cutaway Isometric Diagrams (SketchUp/V-Ray)" | Tutorial | Método de corte con caja + material de sección | Secundaria |
| F03 | medium.com/data-science-collective, "The 2026 AI Video Production Playbook" | Blog | Precios y límites de referencia de Kling/Seedance/Sora/Veo | SIN VERIFICAR (vendedores) |
| F04 | 3daistudio.com, "AI Video Generation (2026 Guide)"; cliprise.app workflows | Blog vendedor | Roles de cada modelo, imagen primero | SIN VERIFICAR |
| F05 | renderjuice.com/gpus/gtx-1650-super-for-blender | Agregador de Blender Open Data | Puntaje Cycles ≈ 554, 4 GB "limitados" | CORROBORADO (Cycles), nada de Eevee |
| F06 | blenderartists.org, "Can't render in GTX 1650S in latest stable version" | Foro | Fallo al llegar a 3,8/4 GB | SIN VERIFICAR (un caso) |
| F07 | daz3d.com/forums (2020) | Foro | Eevee "6 a 10 GB" en escenas pesadas | SIN VERIFICAR, viejo |
| F08 | app.cinevva.com, "Sketchfab vs Poly Haven vs Kenney (2026)" y "Game Asset Licenses Explained" | Guía agregadora | Licencias y tamaño de Kenney/Quaternius/Poly Haven/KayKit/Sketchfab/Poly Pizza | CORROBORADO por secundarias; primaria no abierta |
| F09 | app.cinevva.com, "Where to Find Free Game Assets in 2026" | Guía agregadora | Quaternius ~80 packs, 1.100+ modelos | Secundaria |
| F10 | blenderartists.org, "The CutAway Shader" | Foro (autor del addon) | Addon gratis para cortes, alpha | CORROBORADO existe |
| F11 | community.osarch.org (dos hilos) | Foro | Section cutaway de BlenderBIM sobre mallas comunes | CORROBORADO |
| F12 | docs.blender.org, manual del addon Carver | Documentación oficial | Booleanos en visor, mejor en ortográfica | CORROBORADO |
| F13 | superhivemarket.com, RadCut | Tienda | Alternativa paga, no necesaria | Secundaria |
| F14 | licenseorg.com (comparadoras), musicgateway.com, creatoressentials.com | Comparadoras | Lectura "solo YouTube" de la licencia estándar; excepción CC BY | CORROBORADO (coinciden) |
| F15 | foximusic.com, guía Audio Library 2026; support.google.com/youtube/answer/11610609 (listado, no abierto) | Blog + oficial no leída | Ambigüedad fuera de YouTube; Content ID por terceros | SIN VERIFICAR el texto oficial |
| F16 | pixabay.com/service/license (resumen de licencia) | Oficial | Comercial OK, sin atribución, no revender | CORROBORADO |
| F17 | pixabay.com/service/faq | Oficial | Content ID posible, se resuelve con la licencia | CORROBORADO |
| F18 | hellothematic.com, "Thematic vs Pixabay" | Competidor | Pixabay sin integración Content ID | SIN VERIFICAR |
| F19 | ads.tiktok.com/help/article/commercial-music-library | Oficial (TikTok for Business) | Business debe usar la CML | CORROBORADO |
| F20 | stackinfluence.com, "Royalty-Free Commercial Music for TikTok (2025)" | Blog | Music Usage Confirmation para música externa | SIN VERIFICAR |
| F21 | uppbeat.io/pricing | Oficial | 3 descargas gratis, 30 % del catálogo | CORROBORADO |
| F22 | uppbeat.io/help-center (premium-and-business) | Oficial | +1 descarga por mes, crédito obligatorio, Pro para clientes/ads | CORROBORADO |
| F23 | uppbeat.io/blog, "Uppbeat vs Artlist" | Oficial (blog) | Cubre YouTube/TikTok/Instagram con crédito | CORROBORADO (propia) |
| F24 | licenseorg.com/guide/music-audio/uppbeat; uppbeat.io/uppbeat-legacy-license | Comparadora + licencia vieja | Crédito por video vs. por descarga, contradictorio | SIN VERIFICAR |
| F25 | soundstripe.com, "Can I use TikTok music on YouTube…" | Vendedor | Cita de los términos de la CML "solo dentro de TikTok" | SIN VERIFICAR literal |
| F26 | usethirdchair.com, "TikTok CML: what it covers and what it doesn't"; legismusic.com | Blogs | CML no reposteable fuera de TikTok | CORROBORADO en sentido general |
| F27 | incompetech.com, "Demystifying the YouTube Claims Process" | Vendedor (Kevin MacLeod) | Royalty-free ≠ sin copyright; cómo disputar | CORROBORADO (coincidente) |
| F28 | stockmusic.net, "Complete Guide to Disputing a ContentID Claim" | Vendedor | 30 días para responder; reclamo ≠ strike | CORROBORADO (coincidente) |
| F29 | premiumbeat.com/help, storyblocks help, scottbuckley.com.au | Vendedores | Registro por terceros, pruebas de licencia | CORROBORADO (coincidente) |
| F30 | clipspeed.ai, "11 Caption Styles Ranked (2026)" | Vendedor de subtítulos | +18–28 % vs +8–12 % | SIN VERIFICAR |
| F31 | fluxnote.io, "AI captions that improve watch time" | Vendedor | +34 % en 80 videos | SIN VERIFICAR |
| F32 | fluxnote.io, "Faceless Shorts text overlay tips 2026" | Vendedor | +8–12 % texto animado | SIN VERIFICAR |
| F33 | opus.pro, "Best caption presets" | Vendedor | +23–40 % | SIN VERIFICAR |
| F34 | eliro.pro, "12 caption styles" | Vendedor | +12 % TikTok | SIN VERIFICAR |
| F35 | revid.ai, "Anatomy of a viral Short 2026" | Vendedor (datos propios) | Adopción 84–87 % de subtítulos | SIN VERIFICAR |
| F36 | bps.org.uk Research Digest, "Upbeat tunes make TikTok's expert debunkers more effective" | Reseña de estudio académico (2024) | Tempo alto + experto = más eficaz; mide persuasión | CORROBORADO existe |
| F37 | culturaesaude.med.br, resumen de "Background music increases viewer engagement: systematic review and meta-analysis" | Resumen de metaanálisis | g = 1,06; música sobre habla perjudica recuerdo | SIN VERIFICAR |
| F38 | buzzsprout JAR "Inside the Research", estudio de 26.025 anuncios | Podcast oficial de revista académica | Tempo rápido ayuda en anuncios de promoción | CORROBORADO existe |
| F39 | licensing.routenote.com, notas sobre música y retención | Vendedor | Casos anecdóticos | SIN VERIFICAR |
| F40 | tarstech.com, "TikTok and the rise of sound intelligence" | Vendedor | Caso "+25 % replays" | SIN VERIFICAR |

---

## Qué le pedimos al dueño que instale, descargue o compre, y por qué

Todo lo de abajo lo tiene que hacer el dueño en la PC: desde la nube no hay salida a internet salvo PyPI y GitHub, y las cuentas externas requieren su OK explícito por las reglas del proyecto. Ordenado por impacto / costo.

1. **Nada que comprar, por ahora.** No hace falta RadCut, ni Uppbeat Pro, ni Epidemic Sound, ni créditos de Kling/Veo para lograr el estilo pedido.

2. **Blender 4.x (gratis, blender.org) + prueba de 5 minutos.** Es lo único que permite el "escenario isométrico con corte y cámara que se mueve" de verdad, con geometría consistente entre videos. Antes de armar nada, correr la receta de la sección 2 y anotar: segundos por cuadro en Eevee a 1080x1920 y si hubo error de memoria. Con ese número decidimos Eevee vs. Workbench. Si no quiere instalar Blender, el plan B es seguir en Pillow con "falso 3D" isométrico (como `make_tmd.py`) y mover la cámara por paneo y zoom del lienzo, que ya es posible hoy.

3. **Descargar 3 o 4 packs CC0 y guardarlos con su archivo de licencia** en una carpeta `assets/` del proyecto: Kenney City Kit + Mini Characters (o Blocky Characters), Quaternius Ultimate Buildings + Ultimate Modular Characters, KayKit City Builder Bits. Por qué: son CC0 (sin atribución, sin dudas legales), tienen personajes y edificios modulares, y vienen en GLB que Blender importa directo. Advertencia: leer el `LICENSE` de cada zip, porque las licencias las confirmé solo por guías secundarias.

4. **Música: elegir una política y abrir la cuenta correspondiente (OK explícito):**
   - **Opción recomendada:** cuenta gratuita de **Pixabay** y descargar 6 a 10 pistas variadas con etiquetas tipo *upbeat, energetic, quirky, playful, ukulele, funk, synth-pop*, una distinta por video. Sin atribución, cubre YouTube y TikTok (cuenta personal/creador). Guardar por cada pista: URL, fecha, captura de la licencia.
   - **Alternativa:** cuenta gratuita de **Uppbeat** (3 descargas, +1 por mes, crédito obligatorio en la descripción). Da pistas de mejor "pegada" pero el ritmo de 1 por mes no alcanza para varios Shorts por semana sin pasar a Pro.
   - **Lo que no conviene:** la biblioteca de YouTube para reusar en TikTok (salvo pistas CC BY), y la CML de TikTok para reusar en YouTube.
   - **Plan sin cuentas:** seguir con música sintetizada propia (`music_engine.py`), que es la única con riesgo cero de Content ID; el pedido de que "cambie de video en video" se cumple con variaciones de tempo, escala y timbre. Es la opción que ya está en marcha en la carpeta de trabajo.

5. **Una fuente tipográfica con más carácter que DejaVu Sans Bold** para los subtítulos "pop": descargar de Google Fonts (licencia SIL OFL, gratis) alguna de **Montserrat Black**, **Inter Black** o **Bangers**, y dejar el `.ttf` en la carpeta de trabajo. Por qué: DejaVu se ve de sistema; los Shorts del estilo usan pesos *black* con contorno. (No lo busqué en esta tanda: lo propongo por conocimiento general; la licencia OFL de Google Fonts es pública.)

6. **Opcional y con costo:** si quiere probar el pipeline B (imagen isométrica por IA → video con Kling/Seedance), hace falta una cuenta en el proveedor y pagar por clip (estimaciones de vendedores: USD 0,50 a 2,50 por 10 s a 1080p). Requiere OK explícito, y yo recomiendo probar primero el pipeline A gratis.

7. **Para medir en vez de adivinar:** cuando haya dos Shorts publicados con y sin subtítulos palabra por palabra (o con música distinta), exportar la curva de retención de YouTube Studio. Es el único dato que no es de un vendedor.
