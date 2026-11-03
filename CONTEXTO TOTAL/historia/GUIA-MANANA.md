# Pastiya · guía para terminar

Todo lo que se podía dejar listo sin vos **está hecho y probado**. Faltan 4 pasos tuyos, en este orden (unos 15 minutos).

---

## ✅ Lo que ya está funcionando

| | |
|---|---|
| **Pastillero** | Firmware final cargado. Sin alarmas, con la hora puesta, durmiendo con la pantalla apagada |
| **Tu pastillero en el servidor** | Registrado con el código **PB-TKW37M** (también en `CODIGO-PASTILLERO.txt`) |
| **Servidor y bot** | Prendidos en esta PC. La base de datos arranca sola con Windows |
| **Pruebas** | Pastillero: 183 pruebas + recorrido completo en la placa. Servidor: 452 pruebas (334 + 118 con la base de datos) |
| **Simulador web** | http://127.0.0.1:4100, con un pastillero de práctica: **PB-FXDBZU** |
| **Audios** | El bot entiende mensajes de voz (instalado ffmpeg) |

> Si reiniciás la PC, el servidor se apaga: hacé **doble clic en `Iniciar-Pastiya.cmd`** (en `C:\Pastillero`) y vuelve todo.

---

## 👤 Los 4 pasos que te tocan

### 1 · Red de casa en "Privada" ✅ hecho (28/10)
Red de esta PC en **Privada** y **Node.js** permitido en redes privadas en el Firewall.

> **Manual de usuario completo:** `MANUAL-PASTIYA.html` (abrir con el navegador; se imprime bien).
> Desde la tarde del 28/10 el Wi-Fi se configura en el propio pastillero: **Menú → Wi-Fi → Elegir red** (clave con los botones) o **Desde celular**.

### 2 · Pastillero al Wi-Fi ✅ hecho (28/10, por cable)
El portal del celular (red "Pastiya") **no anda con esta placa**: es un D1 mini clon y su radio falla al armar su propia red (probado con el Samsung y con la PC, también con un programa mínimo). Por eso el Wi-Fi se carga **por el cable USB**:

1. Pastillero enchufado a esta PC.
2. Doble clic en **`Configurar-WiFi-Pastillero.cmd`** (en `C:\Pastillero`).
3. Nombre de la red (Enter = la de casa) y la clave dos veces. La clave no se ve, viaja solo por el cable y no queda guardada en la PC.
4. Si lo pide, apretá DÍA u HORA. Al final tiene que decir **"LISTO"**.

Resultado del 28/10: conectado a "RedCasaX WiFi000 2.4GHz", hora por internet y sincronizado con el servidor.
Para cambiar de red más adelante, se repite lo mismo.

### 3 · Telegram (cuando tengas el chip)
Instalá Telegram con el número nuevo y buscá **@Pastillero_pruebas_bot**.

### 4 · Vincular y probar
1. Escribile **"hola"** al bot (no uses el botón "Iniciar": el primer mensaje desde ahí da "código inválido", es un error conocido).
2. Cuando pida el código, mandá **PB-TKW37M** y **apretá CONFIRMAR** en el pastillero.
3. Aceptá el consentimiento ("Acepto").
4. Cargá un remedio por texto o audio, por ejemplo: *"el enalapril blanco todos los días a las 9"*. Confirmá con **"Sí"**.
5. En la próxima sincronización el pastillero recibe la alarma (para no esperar, apretá **CONFIRMAR** en el pastillero: sincroniza en el momento).
6. A la hora suena: te llega **"Está sonando…"**. Si confirmás: **"Listo: tomó…"**. Si no, a los 3 minutos: **"Ojo: no confirmó…"**.

> ¿Querés practicar primero sin tocar el pastillero real? Usá el código **PB-FXDBZU** del simulador web: hace lo mismo en pantalla.

---

## 🔘 El pastillero, en una tabla

| Botón | Qué hace |
|---|---|
| **CONFIRMAR** | Confirma la toma · despierta · en el menú, guarda y sale |
| **HORA** (el del medio) | En el menú: subir / siguiente |
| **DÍA** | En el menú: bajar / anterior |
| **DÍA + HORA, 3 segundos** | Entrar al menú |
| **DÍA + HORA, un toque** | En el menú: elegir / campo siguiente |

**Pantalla en reposo:** hora y día · abajo rotan la próxima toma ("Prox 09:00 2h15m"), la última ("Ult: Mi 09:01 OK") y las pilas ("Pilas 85%" o "Pilas USB").
**Cuando suena:** hora y día de la toma · nombre y color de la pastilla · titila el LED azul · ráfagas de bips hasta CONFIRMAR.

---

## ⚠️ A tener en cuenta

- **Las claves de Gemini, Groq y del bot** vienen de la PC vieja. Si eran de una cuenta del trabajo, conviene crear cuentas propias (es gratis; te guío).
- **El bot responde a cualquiera** que le escriba mientras el servidor esté prendido: es un bot de pruebas.
- **No mandes datos médicos reales** mientras se use el plan gratis de Gemini.
- Si la PC cambia de dirección en tu red (hoy es **<IP-de-la-PC>**), el pastillero deja de encontrarla: avisame y se lo actualizo en un minuto.
