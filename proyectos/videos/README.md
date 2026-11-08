# Videos: Shorts en masa con IA, monetizados solo en YouTube: lo que dicen las reglas y los números

Para Adriel, 07/11/2026, segunda versión. Reemplaza a la primera después de tus aclaraciones: son Shorts, producidos en masa, monetizados únicamente en YouTube, con Eviolite y una serie de prompts. Acá está lo que encontré sobre cada pieza, con siete investigaciones y sus verificadores. La serie de prompts, reescrita para que funcione, está en [PROMPT.md](PROMPT.md); los 20 nichos, en [NICHOS.md](NICHOS.md); los tres Shorts de prueba y el generador que los hizo, en [generador/](generador/LEEME.md); los **30 Shorts de la noche del 08/11** (guiones verificados, renderizador por plantillas y documento para subir) en [noche-2026-11-08/](noche-2026-11-08/LEEME.md). Lo marcado "sin verificar" sale de blogs o de una sola fuente: desde esta sesión no se abren las páginas oficiales, así que antes de gastar hay que confirmarlo en la ayuda de YouTube y en el sitio de cada herramienta.

## Lo que mandan las reglas y los números

1. **Para cobrar por Shorts hacen falta 1.000 suscriptores y 10 millones de vistas calificadas de Shorts en 90 días** (111.000 por día, sostenidas; fuente oficial). Desde el **01/02/2027**, los que entren nuevos van a necesitar **20 millones** en 90 días (222.000 por día) u 8.000 horas de video largo; los que ya estén adentro no cambian. Dos medios leen el anuncio oficial como una compuerta mensual: desde esa fecha, el mes que no tengas 10 millones en los últimos 90 días no cobrás Shorts (sin verificar). Te quedan menos de 12 semanas para entrar con la vara actual, y la revisión tarda semanas: el objetivo real es llegar al umbral a mediados de enero.
2. **"Calificadas" excluye todo lo que no es original.** Clips sin editar de otros, resubidas desde otra plataforma y compilaciones sin aporte propio no cuentan ni para entrar ni para cobrar (oficial).
3. **Los Shorts pagan centavos.** El consenso de 2026 es USD 0,01 a 0,10 por 1.000 vistas; el panel de AIR Media-Tech (274 canales) da 0,02 a 1,48 según nicho, y en casi todos los nichos el RPM de Shorts es el 3 al 14 % del de los videos largos. Con público de Estados Unidos, 0,08 a 0,33 según la fuente; con público latino en castellano, alrededor de 0,04. Al mínimo exigido por YouTube (3,3 millones de vistas por mes) cobrarías **unos USD 130 por mes con público latino y unos USD 330 con público estadounidense**, antes de la retención de Estados Unidos. Para USD 1.000 por mes hacen falta 10 millones de vistas por mes en el escenario realista y 25 millones en castellano.
4. **Lo que querés producir en masa es, palabra por palabra, lo que YouTube definió como "contenido inauténtico"** (15/07/2025) y aclaró en julio de 2026 con tres categorías no monetizables: contenido de plantilla o repetitivo (con o sin IA), clips perturbadores y personajes de IA hablando de salud o finanzas. Se juzga el canal entero, sin umbral publicado: lo que mata es la plantilla, no la ausencia de cara ni la voz sintética. En enero de 2026 YouTube dio de baja 11 de los 100 canales de IA más grandes y vació otros 5 (datos de la agencia que hizo el informe de Kapwing, sin verificar); los dos primeros de esa lista eran canales en castellano de Shorts con IA (cuentos y relatos bíblicos). Un paper de Google describe cómo agrupa cuentas que comparten PC, IP, software de automatización y claves de API y termina el clúster entero: 130.000 canales en seis meses, menos del 1 % de apelaciones revertidas (la atribución a YouTube no está confirmada). Hay daño colateral documentado a creadores sin rostro que no usaban IA.
5. **Desde el 01/10/2026 el feed de Shorts baja el alcance a los canales que resuben clips ajenos** con cambios mínimos: recortar, subtitular, cambiar la música o dar crédito no alcanza (cinco medios; no se vio el anuncio oficial).
6. **"Evolite" es Eviolite.app**, y existe: un agregador de 21 modelos de video e imagen con créditos y un conector para Claude Code. No produce "el Short entero": genera clips e imágenes; guion, voz, montaje, subtítulos y subida siguen siendo tuyos. Detalle más abajo.
7. **Antes de fin de año no hay plata.** Un canal nuevo hace decenas o cientos de vistas por video el primer mes (todas las anécdotas de "30 días" publicadas, salvo la del vendedor de la herramienta, están ahí); según vidIQ, sobre 32,9 millones de canales, solo el 1,5 % llega a 1.000 suscriptores en un año, y entre los que suben 52 videos o más en el año lo logra el 30,8 % (sin verificar); nadie publica qué fracción de canales nuevos llega a los 10 millones de vistas. Y si YouTube rechaza la solicitud, se puede volver a pedir a los 30 días, y a los 90 si falla la apelación: un rechazo en diciembre te deja afuera hasta marzo, ya con la vara de 20 millones. Lo realista para diciembre es un canal andando, 60 a 90 Shorts publicados y una planilla con datos para decidir.

## Lo que no voy a armar, y por qué

- **Muchas cuentas con el mismo proceso.** Técnicamente una cuenta de Google puede manejar hasta 100 canales, pero un número de teléfono verifica solo 2, hay **una sola cuenta de AdSense por persona** (una segunda, con otro nombre o dirección, se cierra como duplicada y apaga la monetización), y cada canal tiene que llegar solo a los 10 o 20 millones de vistas calificadas. Si te terminan un canal por spam, no podés poseer, usar ni crear otros: los demás caen por elusión; un strike de copyright alcanza a los canales asociados; y si AdSense te cierra por tráfico inválido, no podés abrir otra cuenta nunca. Google dice que cierra cuentas "relacionadas" sin explicar cómo las relaciona. Con la misma PC, la misma IP, la misma voz y las mismas claves de API, muchas cuentas son más fáciles de detectar juntas que una sola.
- **remakeit.io con enlaces de videos ajenos.** Lo que hace con un enlace de YouTube es recortar los mejores momentos del video de otro, subtitular y ponerle voz o música. No reescribe el guion ni genera imágenes nuevas desde el enlace (eso es otro modo, "Prompt to Video", que arranca de tu texto). Un recorte así es el ejemplo de manual de "contenido descargado o copiado sin modificaciones sustanciales": desmonetiza el canal entero aunque tengas permiso del dueño, sus vistas no califican, Content ID se lleva la plata o bloquea, y si el dueño pide el retiro es un strike (tres en 90 días terminan el canal y los asociados). En Argentina no existe el uso justo: la Ley 11.723 solo admite citas de hasta mil palabras u ocho compases, y los tribunales dicen que ni siquiera contempla el video. Y "sin dar la cara" no es anonimato: en 2026 un tribunal de Estados Unidos ordenó a YouTube identificar a tres canales de resúmenes de anime a pedido de la editorial KADOKAWA. Cuesta USD 22 por mes (300 créditos), no se sabe qué empresa está detrás y hay una queja de haber pagado sin poder generar nada.
- **Rankings con clips de TikTok.** "Videos cortos compilados de otras redes sociales" está nombrado en la lista oficial de contenido reutilizado, "aunque tengas permiso del creador". Los términos de TikTok dicen que cada usuario es dueño de su video y prohíben usarlo con fines comerciales sin su permiso; la música de los TikToks está licenciada solo dentro de TikTok, así que en YouTube dispara reclamos. El formato "top 5 con clips de 4 segundos y el mejor al final" sigue siendo válido **con material propio o generado**, y así está escrito en el prompt 5.

Lo que sí se puede hacer, y es lo que arman los prompts: del video que explotó sacás el tema, el gancho y la estructura; escribís un guion propio; voz sintética; imágenes o clips generados o con licencia; montaje; un canal; y variación real entre videos para no caer en "plantilla repetida".

## Eviolite, en concreto

| Qué | Lo que encontré | Estado |
| --- | --- | --- |
| Qué es | Generador de video e imagen con 21 modelos (Veo 3.1, Kling 3.0, Seedance 2, Nano Banana, GPT Image, Grok, Omni Flash, Meta AI) y un saldo único de créditos; muestra el costo antes de generar y devuelve créditos si falla | Oficial |
| Planes | Starter 700 créditos por EUR 9; Creator 1.600 por EUR 19; Studio 3.500 por EUR 39; Agency 7.300 por EUR 79. Packs: 400 por EUR 8 y 1.200 por EUR 20, no vencen. La página muestra euros y dólares que no coinciden: mirá qué moneda cobra el checkout | Oficial |
| Créditos por generación | Veo 3.1 Lite: 4 por clip ("unos 400 clips de Veo" con el plan Creator); Kling 3.0: 55; Seedance 2: 48; imagen Nano Banana: 3. Los demás modelos: sin dato | Oficial, con una duda: a USD 0,05 por clip Eviolite cobraría muy por debajo de lo que Google cobra por Veo 3.1 Lite, y Google apagó los modelos preview de Veo 3.1 el 22/10/2026. Qué duración, resolución y modelo hay detrás de ese "Veo Lite": sin dato |
| Conector para Claude Code | Existe: `claude mcp add --transport http eviolite https://eviolite.app/api/mcp` y después `/mcp` para autenticar. Claude puede generar y ver el saldo; no puede comprar créditos ni ver datos de pago | Oficial |
| API REST | Clave desde "My account" en el plan Starter o superior; documentación pública de endpoints, límites y precios: no encontrada | Sin dato |
| Lo que no aparece | Empresa, país, términos completos, marca de agua, licencia comercial por plan, medios de pago, ninguna reseña independiente | Señal de alerta: no cargues más que un pack de EUR 8 hasta probar que la API, la calidad y el cobro funcionan |

Un Short de 45 segundos con 9 clips de Kling 3.0 cuesta en Eviolite USD 6,80 (plan Creator) a 9,50 (pack); con Seedance 2, 5,90 a 8,30; con "Veo Lite" a 4 créditos, 0,33 a 0,46 si la calidad sirve. Ir directo al proveedor no es más caro: Kling 2.5 Turbo en fal.ai sale 3,15 por Short y la API oficial de Kling un 40 % menos; Hailuo 2.3 de MiniMax a 512p, 0,75 a 0,80 por Short (precio oficial) y a 768p, 2,24; Wan 3.0 en fal, 2,25 a 480p y 4,50 a 720p; Runway Gen-4 Turbo por API, 2,25. La ventaja de Eviolite es tener todo con una cuenta y el conector; el precio no.

## Higgsfield Content Factory, en concreto

Es la herramienta del Reel que me pegaste el 07/11 (el análisis venía de otra IA; lo verifiqué punto por punto con un investigador y un escéptico).

| Qué | Lo que encontré | Estado |
| --- | --- | --- |
| Qué es | Un botón que, a partir de un tema, escribe el guion por escenas, elige personajes, genera los visuales y la voz y arma el montaje; de 15 segundos a 5 minutos, 1 a 4 episodios por generación; más de 50 presets y presets propios a partir de un enlace de TikTok o Instagram de referencia (dice no copiar palabras, historia ni personajes: promesa del fabricante, sin prueba independiente) | Oficial |
| Tres productos parecidos | Content Factory (hasta 5 minutos, 1,05 créditos por segundo); Faceless Content Factory (hasta 10 minutos, con subtítulos, música y narración; precio sin dato); Faceless Studio (246 créditos por minuto, 4 veces más caro). Si el estilo 3D solo sale bien en Faceless Studio, un video de 2 minutos pasa de 126 a unos 490 créditos | Oficial los productos; cuál hace el "3D", sin dato |
| Créditos | 15,75 por 15 segundos, 63 por 1 minuto, 315 por 5 minutos con un episodio; con 4 episodios, por cuatro. Los 126 por 2 minutos son interpolados, no publicados. Se cobra por intento, no por video terminado | Oficial la fila de 15 segundos; el resto de una fuente oficial sin releer |
| Planes | Conviven dos tarifas en 2026 según cuenta y región: Starter USD 15 por 200 créditos o USD 19 por 270; Plus USD 49 por 1.000 o USD 59 por 1.200 (47 anual); Ultra USD 129 por 3.000 (99 anual). Los créditos de suscripción vencen cada mes sin acumularse; los packs extra, a los 90 días. Gratis: 0 créditos y marca de agua que no se quita pagando después | Oficial (ayuda de Higgsfield) y terceros |
| Licencia y reembolsos | Uso comercial solo en planes pagos (terceros; sin leer los términos); cancelar no devuelve plata y el anual no está cubierto; quejas en Trustpilot y G2 por cobros después de cancelar y créditos perdidos en generaciones que fallan | Mixto |
| Claude Code | Existe el servidor MCP: `claude mcp add --transport http --scope user higgsfield https://mcp.higgsfield.ai/mcp` y después `/mcp` para entrar. Gasta los mismos créditos que la web. El comando `/content-factory` no es oficial: es una skill de terceros | Oficial el MCP; la skill sin verificar |
| Lo que nadie confirma | Voz en castellano latino neutro (Kling 3.0 tiene español con acentos, pero nadie dice que Content Factory lo exponga), subtítulos sincronizados (solo en el Faceless), un preset "3D explicativo con cortes transversales" (los presets nombrados son stickman, motion graphics, pizarra, acuarela, pixel art y plastilina), el presentador en ventana, qué modelos usa por detrás, medios de pago con tarjeta argentina, y ninguna reseña del producto | Sin dato |
| Empresa | Higgsfield AI, San Francisco, fundadores kazajos; USD 400 millones de inversión en agosto de 2026 a USD 5.400 millones de valuación; la mayor parte del ingreso ya viene de empresas, no de creadores | Corroborado |

Costo real con 3 videos de 2 minutos por semana (13 por mes):

| Escenario | Plan | USD por mes | Con 51 % de impuestos | Videos que salen |
| --- | --- | --- | --- | --- |
| Probar una vez | Starter (200 créditos) | 15 | 23 | 1 de 2 minutos o 3 de 1 minuto; si falla, no queda crédito para repetir |
| 13 por mes | Plus (1.000) | 49 | 74 | 7, no 13 |
| 13 por mes | Ultra (3.000) | 129 | 195 | 13, y vencen 1.360 créditos |
| 13 por mes con 30 % de regeneraciones | Ultra | 129 | 195 | 13 |
| 30 por mes (la cuenta del análisis que pegaste) | Ultra más packs | 129 más packs sin precio | más de 195 | 30 |

Sobre el formato "explicador 3D de 2 minutos": la referencia grande es Zack D. Films (29 millones de suscriptores), pero sus videos son largos y la animación la hace a mano en Blender; no apareció ningún canal con fuente que haga el estilo iglú con corte transversal en Shorts, y el propio Higgsfield promociona el nicho "faceless", lo que suele indicar que ya tiene cola. Los USD 42.000 del Reel usan un RPM de USD 2 por mil vistas; los Shorts pagan 0,01 a 0,10. Y la salida cruda de un botón, con la misma voz y el mismo molde en cada episodio, es lo que YouTube describe como "producido en masa": pasa si hay guion propio, edición y variedad.

Lo que haría: **una sola prueba con Starter** (USD 23 con impuestos) para ver si la voz y el "3D" sirven, con el prompt 4 bis de [PROMPT.md](PROMPT.md). Como producción sostenida no cierra con USD 250: el Ultra con impuestos es el 78 % del presupuesto, antes de Claude y antes de que YouTube pague nada.

## Clips de streamers (pregunta del 08/11)

Recortar clips de streamers y subirlos para cobrar publicidad de YouTube no funciona: es contenido reutilizado aunque tengas permiso, esas vistas no cuentan para el programa de socios, el feed de Shorts le baja el alcance a las resubidas desde el 01/10/2026, Instagram castiga a las cuentas "agregadoras" desde el 30/04/2026, y sin permiso es un reclamo de derechos (los clips son del streamer; sin uso justo en Argentina). La versión legal es **que te pague el streamer**: los programas de "clippers" (Content Rewards de Whop, el programa oficial de Kick, agencias) pagan por cada mil vistas de clips que vos editás y subís con permiso. Lo verificado el 08/11 ([informe](2026-11-08-clips-de-streamers.md)):

| Qué | Dato | Estado |
| --- | --- | --- |
| Cuánto pagan | Alrededor de USD 1 por cada mil vistas aprobadas como mediana de las campañas de Whop (rango anunciado 0,20 a 6; música 0,30); el programa directo de Kick, USD 0,40 a 0,50 por mil según documentos filtrados a Business Insider en abril de 2026, no los USD 1 a 5 que dicen los vendedores | Corroborado el orden de magnitud; las tarifas altas son de vendedores |
| Comisiones | Whop se queda 7 %; retirar cuesta 4 a 5 % más USD 1 según el método; el presupuesto de cada campaña se agota por orden de llegada; retención de fondos hasta 120 días si sospechan vistas infladas, y lista negra | Oficial |
| Cobrar desde Argentina | Whop paga por banco, billetera o cripto en más de 200 países, pero Argentina no está en Stripe y hay clippers de países sin Stripe que no pueden retirar; probablemente quede solo cripto. El BCRA (A 8330, 09/2025) sacó el tope de USD 36.000 pero exige ingresar los dólares a un banco local en 20 días hábiles, lo que choca con cobrar en cripto. Monotributo, CUIT e Ingresos Brutos para facturar en blanco | Sin dato oficial sobre Argentina: hay que probarlo en el panel de Whop antes del primer clip |
| Lo que hace falta producir | Con USD 1 por mil y 3.000 vistas por clip: USD 100 netos por mes son 113.000 vistas aprobadas, 38 clips (más de uno por día) y unas 19 horas: unos USD 5 la hora. USD 1.000 por mes serían 1.120.000 vistas, más de 12 clips por día | Cuenta propia sobre datos corroborados; es un piso optimista |
| Competencia | Kick gastó unos USD 700.000 en un mes promoviendo clips de un solo streamer y los streamers grandes pagan a agencias con equipos; Content Rewards dice haber pagado USD 2,58 millones acumulados en toda su historia a todos los clippers; ni un testimonio independiente con cifras en Reddit o foros | La plata grande ya está tomada |
| Riesgos | Campañas que se agotan o no pagan, retenciones sin criterio publicado, cuentas de TikTok o Instagram restringidas por reposteo, el streamer que retira el permiso, tres strikes y el canal se cierra | |

Veredicto: no como fuente de ingresos. Si querés probar un mes como experimento: Content Rewards de Whop, una campaña con calificación y aprobaciones recientes visibles, nada de música ni apuestas; antes del primer clip, confirmar en el panel de Whop que te deja cobrar con dirección argentina y con qué método, leer tarifa, mínimo, tope por clip, ventana de conteo y plataformas aceptadas; editar con voz y texto propios, sin marca de agua ajena, con el crédito del streamer visible, y repartir el canal entre varios streamers para que un cambio de idea no te lo tire.

**Rankings de momentos de streamers (pregunta del 08/11):** compilar clips virales de varios streamers es una compilación de video ajeno: infracción sin el permiso de cada uno, y "reutilizado" para YouTube aunque lo tengas; los programas de clippers pagan clips de su streamer, no rankings. El remake legal es rehacer los momentos con material propio (animación, voz y texto propios, avatares; el nombre del streamer en texto, nunca su cara ni su voz) y ahí el ranking es tuyo y se monetiza. La prueba está en `generador/make_ranking_demo.py`.

**La herramienta ya existe y está probada**: `generador/clipper.py` toma la grabación de un stream, encuentra el momento más fuerte por el audio, lo corta, lo pasa a vertical con la cámara del streamer arriba y el juego abajo (la cámara se detecta con OpenCV o se indica), lo transcribe sin internet con Whisper, pone subtítulos palabra por palabra, un gancho automático con la frase más fuerte y la barra. La prueba se hizo con un stream falso de 60 segundos generado con material propio (`generador/make_fake_stream.py`), nunca con video de nadie: el clip de 25 segundos salió solo en 36 segundos de proceso. Con un clip que te autorice un streamer, el mismo programa lo procesa.

## Cuánto cuesta producir en masa

Con 3 Shorts por día (90 por mes), sin contar regeneraciones (un clip de cada 3 o 4 se tira: multiplicá por 1,3 a 1,5), ni la luz de la PC, ni tu tiempo.

| Pila | Por Short de 45 s | Por mes (90 Shorts) | Comentario |
| --- | --- | --- | --- |
| Imágenes Flux schnell + movimiento con ffmpeg + voz gratis (Kokoro, Azure F0) + subtítulos locales | USD 0,02 a 0,06 | USD 2 a 6 | Lo más barato, pero "presentación de imágenes con narración" es el ejemplo textual de YouTube de contenido masivo: solo sirve con guion y gráficos que aporten de verdad |
| Clips Hailuo 2.3 a 512p o "Veo Lite" de Eviolite | USD 0,35 a 0,80 | USD 30 a 70 | Video "de verdad" al precio más bajo; la calidad a 512p y la del Veo Lite de Eviolite hay que verla |
| Clips Wan 3.0 480p, Runway Gen-4 Turbo, Hailuo 768p | USD 2,25 | USD 200 | Se come casi todo el presupuesto |
| Clips Kling 2.5 o 3.0, Seedance 2 | USD 3 a 9,50 | USD 280 a 850 | Fuera de presupuesto |
| Higgsfield Content Factory, episodio de 2 minutos con voz y montaje | USD 6 a 24 según el producto, sin impuestos | USD 74 a 195 por 7 a 13 videos | Ver la sección de Higgsfield; una prueba con Starter y nada más |

Pagar con tarjeta argentina suma 21 % de IVA y 30 % de percepción a cuenta de Ganancias (RG 5617; las fuentes dudan entre 30 y 35 %): **hasta un 51 % más** sobre cada precio, salvo que pagues el resumen con dólares propios. Confirmalo en ARCA antes de cargar una tarjeta.

## Cómo están armados los Shorts sin rostro que crecen

Lo que dicen los análisis de 2025 y 2026, casi todos de empresas que venden herramientas de Shorts, sin grupo de control: duración de 7 a 45 segundos según formato (memes 5 a 10, tutoriales 15 a 25, historias 20 a 35; hasta 3 minutos está permitido); el gancho resuelto en el primer segundo, con texto de 3 a 6 palabras ya en el primer fotograma y sin logo ni "hola"; cambio visual cada pocos segundos; subtítulos grandes palabra por palabra; voz clara; música baja; 3 a 5 Shorts por semana en los meses "silenciosos" (1 a 3). Lo único con base amplia: vidIQ, sobre 32,9 millones de canales, encontró que los que más aumentaron su cantidad de videos tuvieron más chance de llegar a 1.000 suscriptores (lo que solo vale si los videos no son clones), y que el promedio de Shorts "vistos" (no pasados de largo) fue 73,6 % en los 12 meses a junio de 2026. Un creador midió correlación 0,84 entre la retención a los 3 segundos y el rendimiento total (120 videos, sin control). Sobre ganchos: de 4.148 ganchos de videos con más de un millón de vistas, solo el 10,8 % abre con pregunta; en TikTok, los ganchos de 11 a 15 palabras rindieron 38 % mejor que la mediana y los de 5 o menos 26 % peor, y hablar de "vos" sumó 60 % (todo sin verificar). Con tope de 12 palabras, apuntá a 9 a 12.

Lo que se mide por Short en YouTube Studio: mostrado en el feed, vistos contra pasados de largo (mide el gancho), vistas interactuadas contra totales (desde 2025 las "vistas" cuentan inicios y repeticiones; las que valen son las interactuadas), curva de retención (mide el ritmo), fuente de tráfico, suscriptores ganados. En la API de Analytics existen `views`, `engagedViews`, `averageViewDuration`, `averageViewPercentage`, `subscribersGained`, la dimensión `creatorContentType` para separar Shorts y la fuente de tráfico con el valor SHORTS; "mostrado en el feed" y "vistos contra pasados" no aparecen en la API pública, así que ese análisis se hace exportando desde Studio.

Sobre "si un video explota, copiá la variable y hacé 30 más": no hay ningún estudio que lo mida; lo que hay son advertencias de que la plantilla repetida rinde cada vez menos y es la definición de "producido en masa". Con un solo video que explotó tenés una muestra de uno. Lo que sí se puede hacer está en el prompt 6: cinco variaciones que cambian una sola variable cada una, en una semana, y recién con eso una serie.

## El plan que sí se puede hacer

1. **Un canal de YouTube y una cuenta de TikTok, en inglés, a tu nombre**, los mismos videos el mismo día y a la misma hora en los dos (decisión tuya del 07/11). YouTube es el que paga; TikTok no paga por vistas en Argentina (el Creator Rewards en Latinoamérica está en Brasil y México; Argentina sí está en el Effect Creator Rewards, que paga por efectos, otro programa) y sirve para público, marcas y para medir el gancho con otra audiencia. Comprobalo en la app: TikTok Studio, Monetización. Facebook e Instagram tampoco pagan por vistas acá (Facebook por invitación sin criterios públicos; Instagram solo regalos y suscripciones, y Argentina no figura). Nicho de [NICHOS.md](NICHOS.md) (recomendados: tecnología e IA con capturas propias, o ciencia y "cómo funciona" con gráficos propios; nunca cuentos ni relatos bíblicos con IA, que es lo que YouTube ya barrió, ni finanzas con consejos).
2. **Empezar ahora**: la vara se duplica el 01/02/2027 para los que entren después.
3. **La serie de prompts de [PROMPT.md](PROMPT.md)** en orden: nichos (1), análisis pesimista del nicho elegido (2), ganchos con su imagen (3), producción con presupuesto previo (4), formato ranking con material propio (5), análisis del que explotó y variaciones (6).
4. **Presupuesto de arranque:** un pack de EUR 8 en Eviolite para probar Veo Lite y Nano Banana, la pila gratis para la voz y los subtítulos, y tope de USD 30 por mes en generación hasta que la planilla diga algo. Ningún plan anual.
5. **90 días medidos**, 2 o 3 Shorts por día, cada uno revisado por vos antes de publicar (sube como privado por API; vos lo publicás). Planilla por video: tema, gancho, patrón, primer fotograma, duración, voz, costo, mostrado en feed, vistos contra pasados, vistas interactuadas a 7 días, retención, suscriptores.
6. **A los 30 y a los 90 días, la decisión con la planilla**, según "Cuándo frenar".

Reglas para publicar en los dos a la vez:

- **El archivo limpio en cada plataforma**, subido directo. Nunca bajar el video de una y subirlo a la otra: queda la marca de agua, y las dos plataformas bajan el alcance a lo que viene con logo ajeno.
- **Una hora fija durante 30 días** y recién después probar otra. Para público en inglés de Estados Unidos, a la tarde de Argentina (ellos están en la mañana o el mediodía); no hay dato público de "mejor hora", así que la que elijas se mantiene para poder comparar. Las dos plataformas dejan programar la publicación: YouTube Studio en "Programar" y TikTok desde la versión web, hasta 10 días adelante (verificar que siga así).
- **Título, descripción y etiquetas adaptados**: en YouTube el título es el gancho y la descripción lleva fuentes y créditos; en TikTok el texto es corto y los hashtags del nicho. Los mismos videos, no el mismo texto.
- **Marcar contenido de IA en los dos**: YouTube con "contenido alterado o sintético"; TikTok con su etiqueta de "contenido generado por IA". No marcarlo es motivo de sanción en ambos.
- **Una planilla con dos columnas por video**: vistas y retención en YouTube y en TikTok a los 7 días. Si un video anda en uno y no en el otro, eso también es dato: TikTok suele reaccionar en horas, YouTube en días o semanas.

Una cosa que no pediste pero que dicen todos los datos: con Shorts solos, incluso llegando al umbral, el techo son USD 130 a 330 por mes. Los mismos guiones en video largo de 8 a 12 minutos pagan 7 a 33 veces más por vista. Es tu decisión; queda anotado.

## Lo legal y el cobro

- **YouTube:** marcar el contenido sintético realista al subir (desde mayo de 2026 lo etiqueta solo si no lo hacés, y la reincidencia puede suspender el YPP); una cuenta de AdSense; canales a tu nombre; nada de títulos engañosos para "que explote" (Screen Culture y KH Studio cayeron en diciembre de 2025 por metadatos engañosos, no por copyright).
- **Insumos:** Pexels con crédito; música de Pixabay o de la Biblioteca de audio de YouTube; ElevenLabs gratis no tiene licencia comercial; la API de Reddit no permite uso comercial; los modelos que revende Eviolite tienen sus propias condiciones de uso comercial.
- **Cobrar:** AdSense paga por transferencia a cuenta local con CBU y SWIFT, umbral USD 100; con el W-8BEN cargado retienen 30 % sobre lo visto desde Estados Unidos (Argentina no tiene tratado), sin formulario 24 % sobre todo; ARCA mira a youtubers: cuando haya plata, monotributo y factura E, con contador.
- **Ley 11.723 y DMCA:** sin uso justo en Argentina; un strike es un pedido de retiro bajo la ley de Estados Unidos y contranotificarlo implica aceptar la jurisdicción de sus tribunales.

## Riesgos y qué hacer

| Riesgo | Qué hacer |
| --- | --- |
| YouTube marca el canal como inauténtico y pierde la monetización entera | Un canal; guion y gráficos propios; variar formato, voz y estructura entre videos; revisión tuya antes de publicar; nada de "imágenes con narración" en serie |
| Terminación automática por clúster o por "spam" con apelación de plantilla | Nunca más de un canal con el mismo proceso; sin títulos engañosos; copia de seguridad de los videos y los guiones |
| El proyecto de API de YouTube queda bloqueado o sin cuota | Pedir la auditoría desde el día uno; subir como privado y publicar a mano mientras tanto; 6 subidas por día por proyecto |
| Eviolite desaparece, cambia precios o cobra en euros con recargos | Pack chico primero; nunca anual; el montaje es tuyo y cualquier proveedor de clips lo reemplaza |
| Reclamos de derechos por música o clips | Solo Pixabay, Biblioteca de audio y Pexels con crédito; registro de fuente y licencia de cada insumo en la planilla |
| Los videos no se ven | Es lo más probable el primer mes; por eso se mide a los 30 días y no se escala a ciegas |
| El gasto en IA supera lo que entra durante meses | Tope mensual escrito; pila gratis para todo lo que no sea el clip principal; impuestos del 51 % contados |

## Cuándo frenar

- A los 30 días, si el Short promedio no pasa de 1.000 vistas interactuadas en su primera semana o el porcentaje de "vistos" queda debajo del 65 %: cambiar de nicho o de formato, no agregar canales ni gasto.
- A los 90 días, si el canal no está en el 20 % del umbral (200 suscriptores y 2 millones de vistas calificadas en 90 días): parar, quedarse con el sistema y lo aprendido.
- Si para que "funcione" hace falta copiar clips ajenos, abrir más cuentas o poner títulos engañosos: no se hace, porque es exactamente lo que no paga y lo que termina los canales.
