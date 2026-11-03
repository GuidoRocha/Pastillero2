# 07 · Checklist para la presentación (29/10/2026)

> **Se presentó el 29/10/2026 y el grupo ganó.** El sistema sigue siendo la versión final. Esta checklist queda como guía para volver a mostrarlo. El bot se llama **PastiYa** y su usuario sigue siendo **@Pastillero_pruebas_bot**. Para prender todo: doble clic en el ícono **"PastiYa"** del escritorio.

**Plan elegido: la notebook queda prendida en casa, con el servidor, el bot y el túnel. El pastillero va a la presentación y se conecta al Wi-Fi del lugar.** El bot de Telegram anda desde cualquier celular.

---

## La noche anterior (en casa)

- [ ] **Telegram con el chip nuevo:**
  1. Instalalo, buscá **@Pastillero_pruebas_bot** (se llama **PastiYa**) y escribile **hola**.
  2. Mandá **PB-TKW37M** y apretá **CONFIRMAR** en el pastillero. Aceptá el consentimiento.
  3. Cargale una pastilla por texto o audio.
- [ ] **Ciclo completo:** cargá una toma para dentro de 5 minutos.
  - Te tiene que llegar "Está sonando…" y, al apretar CONFIRMAR, "Listo: tomó…".
  - Si querés ver el aviso de no tomada, no la confirmes: a los 3 minutos llega "Ojo: no confirmó…".
  - Después borrala por el bot ("borrá la de prueba").
- [ ] **Pilas nuevas** en el pastillero, y repuestos. Llevá también un cargador USB de celular y el cable.
- [ ] **Probá la fila de pilas con lo mismo que vas a llevar** (mirando la pantalla; rota cada 3 s):
  - **Con el cargador del celular y la llave de pilas APAGADA:** tiene que decir **"Enchufado"**. Si dice "Pilas 100%", no es grave: es solo la etiqueta (ese cargador da un poco menos de tensión).
  - **Con las pilas nuevas, sin USB y con la llave PRENDIDA:** tiene que decir **"Pilas NN%"**. Si dice "Enchufado", es porque las pilas nuevas dan casi la misma tensión que el USB. Durante la demo no muestres esa fila como dato de pilas.
  - **Nunca** USB y llave prendida a la vez.
  - El porcentaje es **aproximado, sin calibrar** (no hay multímetro). No digas "calibrado".
- [ ] Doble clic en **`Respaldar-Base.cmd`**.
- [ ] **Dejá la PC lista:**
  - cargador enchufado y **tapa abierta**;
  - las ventanas "PastiYa - servidor y bot", "PastiYa - simulador web", "PastiYa - tunel a internet" y "PastiYa - mantener la PC despierta" **abiertas** (minimizadas; la ventana "PastiYa" del lanzador sí se puede cerrar).
  - Si reiniciaste la PC:
    1. Doble clic en el ícono **"PastiYa"** del escritorio (o `Abrir-PastiYa.cmd`; `Iniciar-Pastiya.cmd` hace lo mismo).
    2. Si la dirección del túnel es nueva, te pide enchufar el pastillero por USB y se la pasa solo. Esperá **"LISTO: todo andando"**.
  - No reinicies después de esto, ni uses "PastiYa - apagar": la dirección del túnel cambiaría.

## En el lugar (5 minutos)

1. **Red.** El Wi-Fi del lugar tiene que ser de **2,4 GHz** y **sin página de registro**. Si no, usá el **hotspot de tu celular**.
2. **Pastillero:** **Menú → Wi-Fi → Elegir red** → la red del lugar → la clave con los botones. Ver el manual: `03-MANUAL-DE-USUARIO.html`.
3. Tiene que mostrar **"Wi-Fi conectado!"** con el código. Listo: sincroniza con tu PC por internet.
4. **Prueba rápida:** cargá algo por el bot y apretá **CONFIRMAR** en el pastillero. Tiene que aparecer la próxima toma.

## Para que el público pruebe el chatbot en vivo

- **Cualquiera con Telegram** puede escribirle a **@Pastillero_pruebas_bot** (el bot **PastiYa**). Tocar "Iniciar" o escribir "hola" pide el código.
- **Para vincularse hace falta un pastillero.** Cada persona puede usar uno **simulado**:
  - Lo creás en el simulador web: en la notebook, "Nuevo pastillero" da un código nuevo.
  - **Ojo:** el simulador corre en la notebook, que va a estar en tu casa. Para usarlo en la presentación, abrí y dejá creados varios códigos antes de salir, y anotalos.
  - Cuando el bot pida apretar el botón, en el simulador se toca **"Vincular solo"**. Desde afuera no se puede, así que este paso hay que verlo con la persona o mostrarlo vos con tu pastillero real.
- **La demo principal es tu pastillero real**, vinculado a tu Telegram:
  - cargar por audio;
  - ver la alarma sonar;
  - confirmar;
  - mostrar los avisos en el celular.

## Ver el bot en vivo mientras le escribís

- **El chat en grande:** en cualquier computadora o proyector del lugar, abrí **web.telegram.org** (o Telegram Desktop) con **tu misma cuenta**. Escribí o mandá audios desde el celular: en la pantalla grande se ve al instante lo que mandás y lo que contesta el bot. No depende de la notebook de casa.
- **El pastillero reaccionando:** lo que cargás por el bot llega al pastillero real al apretar **CONFIRMAR** (si no, en la sincronización de cada hora). Para que el público vea los dos a la vez: el chat proyectado y el pastillero en la mano.
- **Con la notebook ahí (plan B), además:** el simulador web (**http://127.0.0.1:4100**) muestra en vivo las casillas, la alarma sonando y el panel **"lo que le llegó a los contactos"**. Ver `05-SERVIDOR-Y-BOT.md`, sección 8.1. Al lado, Telegram Web.
- La ventana **"PastiYa - servidor y bot"** muestra la actividad técnica (pedidos, sincronizaciones, errores), no el texto de la charla. Sirve para diagnóstico, no para mostrar.

## Cuidados durante la demo

- **Tope anti-spam antes de vincularse:** un Telegram que todavía no está vinculado puede mandar **hasta 8 mensajes por hora**. Al pasarse, el bot avisa una vez ("Recibí muchos mensajes seguidos…") y después calla hasta que pasa la hora. Decile a cada persona que mande el código (sirve en minúsculas, sin guion: "tkw37m") y que apriete **CONFIRMAR** en el pastillero. Si alguien queda trabado: `npm run reset:spam -- --chat-suffix <últimos dígitos del chat>` en la carpeta del servidor.
- **Varios pastilleros y desvincular:** un mismo Telegram puede tener varios ("cambiar pastillero" para elegir), y "desvincular" lo saca con confirmación. El código de cada pastillero se ve en **Menú → Mi codigo**.
- **Antes de empezar el test, apretá CONFIRMAR una vez:** si el pastillero estuvo sin servidor, espacia los reintentos hasta 1 hora. CONFIRMAR lo hace conectarse en el momento.
- **Nunca mandes el código del pastillero virtual (PB-FXDBZU) para vincular el real:** con "Vincular solo" prendido, el simulador aprieta el botón por su cuenta y te vincula al virtual.

- **Un solo servidor:** no prendas el servidor en otra PC.
- **IA:** si muchas personas escriben a la vez, el bot puede tardar o pasar a botones, pero sigue andando. Probado el 28/10: el recorrido completo con audio, 11 de 11.
- **Si se corta la red del lugar,** el pastillero **igual suena a horario**. Los avisos salen cuando vuelve.
- **No uses datos médicos reales.**

## Guion corto

1. **El pastillero en reposo:** hora, próxima toma, pilas.
2. **El bot:** cargar una pastilla **por audio** ("el ibuprofeno rosa todos los días a las 20") y confirmar con "Sí".
3. **CONFIRMAR en el pastillero:** recibe la alarma al instante.
4. **Una toma sonando:** "Es la hora!", nombre y color, LED azul; llega "Está sonando…".
5. **Confirmar:** "Tomada", LED verde; llega "Listo: tomó…". Si no se confirma, a los 3 minutos "Ojo: no confirmó…".
6. **Wi-Fi desde el propio pastillero:** Menú → Wi-Fi → Elegir red.

## Plan B: llevar la notebook

Si el túnel o la PC de casa fallan, llevá la notebook y usá el **hotspot de tu celular** para la notebook y el pastillero:

1. Doble clic en el ícono **"PastiYa"** (o `Abrir-PastiYa.cmd`).
2. Con el pastillero por USB, abrí `Cambiar-Servidor-Pastillero.cmd`.

Así no depende de internet entre la casa y el lugar. Con la notebook ahí, el simulador web también queda a mano para el público.
