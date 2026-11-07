# Videos: la granja automática de videos cortos, y lo que de verdad paga

Para Adriel, 07/11/2026. Es la idea general, lo que se puede y lo que no, qué paga cada plataforma desde Argentina, los nichos, cómo se arma, el presupuesto y los pasos. El prompt para dárselo a tu Claude está en [PROMPT.md](PROMPT.md). Lo que dice "sin verificar" sale de blogs porque desde esta sesión no se abren las páginas oficiales: antes de gastar un peso, se confirma en la ayuda de YouTube y en el sitio de cada herramienta.

## La idea, y la parte que hay que decir con honestidad

Querés agentes que investiguen qué funciona, escriban, generen el video con voz y lo suban solos a todas las plataformas que pagan, en todos los idiomas, con el máximo de canales posible, con costo marginal menor al ingreso marginal, y que el sistema corra solo. Cinco datos mandan:

1. **"Evolite" no existe.** Lo más parecido es Eviolite.app, un generador de video por créditos con 21 modelos (Veo 3.1, Kling, Seedance) que no publica precio, y EvoLink, un intermediario de API de modelos. No hace falta ninguno: la pila gratis de abajo hace lo mismo para este tipo de video.
2. **Los Shorts pagan centavos.** Entre USD 0,01 y 0,10 por cada 1.000 vistas, y con público latino entre 0,01 y 0,03. El creador se queda con el 45 % de un pozo común. Para ganar USD 1.000 por mes con Shorts hacen falta **unos 20 millones de vistas por mes**. Un video largo (8 a 12 minutos) con público de Estados Unidos paga entre 4 y 12 por 1.000 vistas, y en el nicho de software o finanzas más: la misma plata sale con 100.000 a 400.000 vistas.
3. **Lo que querés automatizar es exactamente lo que YouTube dejó de pagar.** Desde el 15/07/2025 la política de "contenido inauténtico" saca de la monetización lo producido en masa o repetitivo, incluida la voz sintética sobre clips de archivo. La sanción es a todo el canal, YouTube vincula canales por AdSense, dispositivo e IP, y una persona puede tener una sola cuenta de AdSense: una baja arrastra a los demás canales. Se puede usar IA en todo el proceso, pero cada video tiene que tener guion propio, gráficos propios y algo que aporte.
4. **De todas las plataformas, en Argentina solo paga YouTube.** El Creator Rewards de TikTok no está en Argentina (en Latinoamérica solo Brasil y México); Instagram monetiza por invitación y no confirma Argentina; Snapchat es por invitación; X paga por Stripe, que no opera acá, y cobra Premium; Kwai y Pinterest no pagan por vistas. Se sube a las demás para traer gente a YouTube, no para cobrar de ellas.
5. **Plata antes de fin de año no es realista.** Para que YouTube pague hay que llegar a 1.000 suscriptores y 4.000 horas vistas en 12 meses, o 10 millones de vistas de Shorts con interacción en 90 días; después la revisión tarda semanas o meses, y AdSense paga recién al superar USD 100. Lo realista para diciembre es tener el sistema andando, un canal con 30 videos y números medidos para decidir.

## Qué va a poder hacer, por etapas

**Etapa 1, el piloto (30 días, un canal).** Un canal en inglés, en un nicho elegido de la tabla de abajo, con un video por día: el agente investiga el tema, escribe el guion, genera la voz, arma el video con imágenes propias y clips de archivo, pone subtítulos, escribe título, descripción y etiquetas, y lo deja subido como privado en YouTube para que vos lo publiques con un clic (hasta que YouTube audite tu proyecto de API, lo subido por API queda privado). Cada video queda medido: costo, vistas en 7 días, retención, suscriptores.

**Etapa 2, el formato que paga (meses 2 y 3).** Si los Shorts del piloto traen gente, se agrega un video largo por semana (8 a 12 minutos, guion y gráficos propios) y enlaces de afiliados en la descripción: con poco público, los afiliados pagan antes que los anuncios. Subida automática a Instagram y TikTok por API, solo para traer público.

**Etapa 3, más canales (solo si el primero llegó al 20 % del umbral de YouTube en 90 días).** Un segundo y tercer canal en otros nichos o idiomas (inglés primero; alemán paga parecido; el castellano paga 5 a 10 veces menos). Nunca más canales que los que podés revisar: cada video lleva tu mirada antes de publicarse, porque una baja arrastra a todos.

## Las plataformas y qué pagan desde Argentina

| Plataforma | Paga en Argentina | Requisito | Subida automática |
| --- | --- | --- | --- |
| YouTube (Shorts y largos) | Sí, por AdSense | 1.000 suscriptores y 4.000 horas en 12 meses, o 10 millones de vistas de Shorts en 90 días. Escalón sin anuncios (membresías) a los 500 suscriptores | Data API gratis, 10.000 unidades por día: unas 6 subidas por día por proyecto (una fuente dice que bajó el costo en 2025, sin verificar); privado hasta pasar la auditoría |
| TikTok | No (Creator Rewards no está en Argentina) | 18 años, 10.000 seguidores, 100.000 vistas en 30 días, videos de más de 1 minuto, originales | API de publicación privada hasta auditoría, exige vista previa humana; mientras tanto, Upload-Post (gratis 10 por mes, USD 24 por mes ilimitado) |
| Instagram Reels | Por invitación, Argentina sin confirmar | | API gratis, 100 publicaciones por 24 horas, el video tiene que estar en una URL pública |
| Snapchat | Por invitación | | |
| X | No (paga por Stripe, no está en Argentina) | Cobra Premium | |
| Kwai, Pinterest | No pagan por vistas | | |

Cobrar: AdSense paga por transferencia a cuenta local con CBU y SWIFT, umbral USD 100, entre el 21 y el 26 de cada mes. Con el formulario W-8BEN cargado te retienen 30 % solo sobre lo que ven desde Estados Unidos (Argentina no tiene tratado); sin formulario, 24 % sobre todo. El cobro entra como exportación de servicios con las reglas del BCRA, y cuando sea plata de verdad, monotributo y factura E.

## Los nichos

Los RPM son de videos largos, por 1.000 vistas, con público de Estados Unidos; todos salen de blogs, sin verificar.

| Nicho | RPM largo (USD) | Encaje con vos | Riesgo |
| --- | --- | --- | --- |
| Finanzas personales e inversiones | 10 a 25, hasta 40 | Bajo; además es tema de "dinero o salud" (YMYL) que YouTube revisa más, y asesorar sin registro pisa la CNV | Alto |
| Software, IA y tutoriales | 5 a 15 | El mejor: lo que estás aprendiendo con Claude es contenido. Los tutoriales con pantalla y voz no son "inauténticos" | Bajo |
| Autos y mecánica | 4 a 10 | Encaja con tu carrera | Bajo |
| Ingeniería, "cómo funciona" | 3 a 8 | Encaja; pide gráficos propios | Bajo |
| Educación y ciencia | 3 a 8 | Mucha competencia | Medio |
| Gaming | 1,5 a 6 | | Bajo, pero paga poco |
| Motivación, "top 10", historias de Reddit con voz, lofi, cuentos infantiles con IA | 0,5 a 3 | Es lo que YouTube define como inauténtico; Reddit prohíbe su API para uso comercial; lo infantil no lleva anuncios personalizados | Altísimo |

Idioma y país: inglés para Estados Unidos, Reino Unido, Canadá y Australia (4 a 12 por 1.000 en largos); alemán parecido; castellano para Argentina, México y Brasil 0,3 a 1,5. Un canal en castellano rioplatense con tu voz sería más auténtico y más fácil de hacer, pero cobra 5 a 10 veces menos por vista.

## Cómo se arma

| Pieza | Qué usar | Por qué | Costo |
| --- | --- | --- | --- |
| Orquestador | MoneyPrinterTurbo (MIT, 138.000 estrellas, último cambio 02/11/2026) como base, o un script propio en Python con cron o n8n en tu PC | Ya hace tema, guion, voz, clips, subtítulos y render; no sube. Antes de correrlo, que Claude lea su código y diga qué manda afuera | 0 |
| Investigación y guion | Gemini Flash o Haiku 5.5 por API | Centavos por guion | 0,002 por video |
| Voz | Kokoro en tu PC (abierto, 3 voces en castellano, ninguna rioplatense) o Azure Speech nivel gratis (500.000 caracteres por mes, voces es-AR Elena y Tomás) o Google TTS gratis. Si hace falta más calidad, ElevenLabs Starter USD 5 (el mínimo con licencia comercial) o Creator USD 22 | Gratis en castellano e inglés | 0 |
| Imágenes | Flux schnell en Replicate o fal, USD 0,003 por imagen (vertical unos 0,006) | 7 imágenes por video son 2 a 4 centavos | 0,02 a 0,04 por video |
| Clips y música | Pexels API gratis (200 pedidos por hora, 20.000 por mes, con crédito al autor); música de Pixabay o de la Biblioteca de audio de YouTube | Pexels no tiene música; la música ajena trae reclamos de Content ID | 0 |
| Montaje y subtítulos | ffmpeg, MoviePy, faster-whisper | Todo local | 0 |
| Clips generados por IA | No en tu PC: la GTX 1650 de 4 GB no corre generación de video (Wan 2.2 pide 8 GB). En la nube, Wan en fal desde USD 0,025 por clip corto | Solo para el video largo, cuando el canal lo justifique | Por clip |
| Subida | YouTube Data API directo; Instagram API; TikTok por Upload-Post hasta tener tu propia auditoría | | 0 a 24 por mes |
| Medición | Un registro por video: costo, vistas a 7 días, retención, suscriptores, origen del tráfico | Sin esto no se puede decidir nada | 0 |

Lo que no te recomiendo: HeyGen, Pictory, InVideo, OpusClip y los editores "todo en uno" (se comen el presupuesto antes de que el canal cobre); comprar canales o vistas; varios canales desde el principio; y cuentas a nombre de una empresa, que cuestan más que todo el presupuesto y no cambian las reglas.

## Presupuesto

| | Pila gratis (piloto) | Pila paga razonable | Con clips de IA |
| --- | --- | --- | --- |
| Por video (50 s) | USD 0,03 | USD 0,60 (ElevenLabs Creator, JSON2Video o similar, Upload-Post) | USD 2 |
| Por mes (30 videos) | USD 5 a 8 | USD 90 a 180 | USD 300 o más: fuera del presupuesto |
| Luz de la PC | 100 W prendida todo el día son unos 70 kWh por mes | igual | igual |
| Horas tuyas | 40 para armar; 20 a 30 minutos por día para revisar y publicar | igual | igual |
| Créditos de Claude Code | Medio las dos primeras semanas; después bajo | | |

Pagar herramientas con tarjeta argentina suma el tipo de cambio tarjeta y las percepciones.

## Lo legal que toca

- **Reglas de YouTube:** marcar el contenido sintético realista; nada de música ni clips ajenos sin licencia (tres reclamos de derechos y el canal se termina); una sola cuenta de AdSense por persona; los canales a tu nombre.
- **Derechos de autor en Argentina (Ley 11.723):** no existe el "uso justo" de Estados Unidos; una compilación o reacción sin aporte no está cubierta.
- **Licencias de los insumos:** Pexels pide crédito; el nivel gratis de ElevenLabs no tiene licencia comercial; la API de Reddit no permite uso comercial.
- **Finanzas:** si el nicho fuera inversiones, recomendar activos sin registro pisa la Ley 26.831 (ver [trading](../trading/README.md)).
- **Impuestos:** cuando AdSense pague, monotributo, factura E y las reglas del BCRA para cobrar exportación de servicios.

## Los pasos

1. Elegir el nicho (recomendado: software e IA, en inglés) y escribir en una hoja qué aporta cada video que no aporte otro canal.
2. Crear el canal a tu nombre, el proyecto en Google Cloud con la YouTube Data API y pedir la auditoría de la API en la primera semana (tarda semanas).
3. Armar la pila gratis en tu PC con el prompt de [PROMPT.md](PROMPT.md): guion, voz, imágenes, montaje, subtítulos, subida como privado, registro.
4. 30 días, un video por día, publicado por vos después de mirarlo.
5. A los 30 días, la tabla: costo por video, vistas promedio a 7 días, retención, suscriptores. Decidir con eso: seguir, cambiar de nicho o parar.
6. Si sigue: un video largo por semana, afiliados, y subida a Instagram y TikTok para traer gente.
7. A los 90 días, comparar con el umbral de YouTube. Un segundo canal solo si el primero va a llegar.

## Riesgos y qué hacer

| Riesgo | Qué hacer |
| --- | --- |
| YouTube marca el canal como inauténtico y arrastra a los demás | Un canal hasta que cobre; guion y gráficos propios; revisión tuya antes de publicar; nada de "voz sobre clips de archivo" puro |
| El proyecto de API queda bloqueado o sin cuota | Pedir la auditoría desde el día uno; subir como privado y publicar a mano mientras tanto |
| Reclamos de derechos por música o clips | Solo Pixabay, Biblioteca de audio de YouTube y Pexels con crédito; registro de la fuente de cada insumo |
| Los videos no se ven | Es lo más probable el primer mes; por eso se mide y se decide a los 30 días, no se escala a ciegas |
| El orquestador abierto manda datos afuera o ejecuta código remoto | Que Claude lea el código antes de correrlo; sin claves en archivos del repo; usuario sin permisos de administrador |
| Te cambian las reglas (YouTube anunció cambios de umbral para 2027, sin confirmar) | Volver a leer la ayuda oficial de monetización cada 3 meses |

## Cuándo frenar

- A los 30 días, si el video promedio no llega a 1.000 vistas en su primera semana y la retención de los Shorts no pasa del 70 %: cambiar de nicho o de formato, no agregar canales.
- A los 90 días, si el canal no está en el 20 % del umbral (200 suscriptores y 800 horas, o 2 millones de vistas de Shorts): parar, quedarse con el sistema y lo aprendido.
- Si para que "funcione" hace falta subir voz sobre clips ajenos en masa: no se hace, porque es exactamente lo que no paga y lo que termina los canales.
