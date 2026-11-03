# Pastiya: el bot de Telegram y la conexión del pastillero

Documento armado la noche del 28/10 para dejar todo listo para el día siguiente.

## Cómo funciona la demo (lo que ya existía en la PC vieja)

1. Se prende el **servidor** (backend) en esta PC: base de datos y programa. El bot **@Pastillero_pruebas_bot** queda escuchando desde la PC (modo "polling", sin internet público).
2. Se abre el **simulador web** en http://127.0.0.1:4100: un pastillero de mentira en pantalla. Con **"Nuevo pastillero"** se crea uno y da su **código** (por ejemplo `PB-7KQ3MZ`).
3. Le escribís **"hola"** al bot desde el celular. Te pide el código del pastillero. (Ojo: si entrás con el botón "Iniciar", el primer mensaje contesta "código inválido": es un error conocido, escribí "hola" igual.)
4. Mandás el código y se aprieta el botón del pastillero antes de 10 minutos (en el simulador hay "Vincular solo").
5. El bot pide tu **consentimiento** ("Acepto").
6. Cargás el remedio **por texto o audio** ("la blanca cada 12 horas"). El bot pregunta lo que falte y muestra un resumen; solo guarda si tocás **"Sí"**.
7. El pastillero recibe las alarmas. A la hora suena y te llega **"Está sonando…"**.
8. Si se confirma: **"Listo: tomó…"**. Si no, a los 3 minutos: **"Ojo: no confirmó…"**.

## Qué quedó hecho esta noche

| | Estado |
|---|---|
| Backend del bot de la PC vieja | ✅ **apagado**: Telegram confirma que nadie más lee el bot, sin webhook y sin mensajes pendientes |
| Secretos (`.env`) | ✅ copiados al backend (no se mostró ningún valor; el zip quedó intacto) |
| Node.js | ✅ instalado |
| Dependencias del backend | ✅ instaladas |
| Pruebas del backend sin base de datos | ✅ **334 de 334** (tipos, estilo y pruebas unitarias) |
| Docker Desktop | instalado pero sin usar (necesitaría WSL); no hace falta |
| Base de datos | ✅ **PostgreSQL 16 instalado directo en Windows** (arranca solo); 118/118 pruebas de integración |
| Servidor y bot | ✅ prendidos (doble clic en `Iniciar-Pastiya.cmd` si se reinicia la PC) |
| Tu pastillero en el servidor | ✅ registrado: **PB-TKW37M** |
| Pastillero real conectado al servidor | ✅ **programado esta noche** (firma de mensajes, alarmas desde el bot, avisos de sonando / tomó / no tomó, vinculación con CONFIRMAR); 182 pruebas en la PC y **la firma verificada en la propia placa (3 de 3)**. Falta la prueba real con Wi-Fi y el servidor |

## Lo que te toca mañana (unos 15 minutos, en este orden)

1. **Abrí Docker Desktop.** Si te pide instalar **WSL**, aceptá (es el "Linux de Windows" que usa Docker). Si no lo pide, abrí PowerShell **como administrador** y escribí `wsl --install`.
2. **Reiniciá la PC** cuando lo pida y volvé a abrir Docker Desktop hasta que diga "Engine running".
3. **Avisame en el chat.** De ahí en adelante sigo yo: levanto la base de datos y el servidor, corro las pruebas completas y prendo el bot.
4. **Probás el bot desde tu celular** con el simulador web (pasos de arriba). Yo te paso el código.
5. **Conectás el pastillero a tu Wi-Fi** desde el celular: en el pastillero, menú → Wi-Fi; aparece la red **Pastiya-XXXX**; te conectás y elegís tu red de casa con su clave (la escribís vos en el celular).
6. **Vinculamos tu pastillero real** con el bot (te paso el código, y apretás CONFIRMAR cuando el bot lo pida).

Si WSL no quiere instalarse (por ejemplo, porque la virtualización está apagada en la BIOS), hay **plan B**: instalar PostgreSQL directo en Windows con su instalador oficial (pide permiso de administrador una vez). Todo lo demás es igual.

## Decisiones que tomé yo para avanzar (las podés cambiar)

1. La dirección del servidor se carga con un comando aparte (`server`), y el código y el secreto con `provision`.
2. Al vincular, **mandan las alarmas del servidor** (las del bot). Lo que hayas cargado en el pastillero se sube primero como cambio local.
3. El pastillero **manda los avisos al servidor en cuanto pasan** (sonando, tomada, no tomada), en las pausas de la alarma y después de confirmar: así el aviso al cuidador llega rápido.
4. Los datos para reconectarse rápido al Wi-Fi se guardan en la memoria que sobrevive a CONFIRMAR (sin gastar la memoria flash).
5. La memoria para la conexión se pide solo mientras dura (la placa anda justa de memoria).

## Riesgos conocidos

- **Un solo programa puede leer el bot.** Nunca prender el backend en dos PCs a la vez.
- **Cualquiera que le escriba al bot recibe respuesta** mientras el servidor esté prendido. Es un bot de pruebas.
- **Las claves de la IA (Gemini, Groq) pueden haber vencido.** Lo veo mañana con una prueba corta (`ai:smoke`).
- **El plan gratis de Gemini usa los datos que se le mandan:** usar solo datos de prueba, no datos médicos reales.
- **Un cambio hecho desde el bot le llega al pastillero real en la próxima sincronización** (como mucho una hora, o al apretar CONFIRMAR).
- Para que el pastillero llegue al servidor, la PC tiene que aceptar conexiones de la red de casa (puede pedir permiso al **Firewall de Windows** la primera vez: aceptalo solo para redes privadas).
