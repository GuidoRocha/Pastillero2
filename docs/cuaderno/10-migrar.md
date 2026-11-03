# Pastiya: cómo armar la PC nueva

En esta página

1.  [0. Antes de empezar, en la PC vieja](10-migrar.md)
2.  [1. Instalar los programas](10-migrar.md)
3.  [2. Descomprimir el zip](10-migrar.md)
4.  [3. Git: tu identidad y dos ajustes](10-migrar.md)
5.  [4. Los secretos del backend (.env)](10-migrar.md)
6.  [5. Levantar el backend en local](10-migrar.md)
7.  [6. Firmware: compilar el diagnóstico](10-migrar.md)
8.  [7. Las herramientas del chat (no hay que ajustar nada)](10-migrar.md)
9.  [8. Encontrar el puerto de la placa](10-migrar.md)
10. [9. Verificar la placa](10-migrar.md)
11. [10. La memoria de Claude](10-migrar.md)
12. [11. Abrir Claude Code y retomar](10-migrar.md)
13. [12. La documentación y la web](10-migrar.md)
14. [13. Checklist final](10-migrar.md)
15. [14. Problemas comunes](10-migrar.md)

Esta guía te lleva de "tengo los zips" a "puedo seguir con el rearmado y el backend en la PC nueva". Es para Windows 11.

- **En todos los comandos se usa la carpeta `C:\Pastiya\pastiya-migracion`.** Es lo que queda si descomprimís el zip en `C:\Pastiya`. Si lo descomprimís en otro lado, cambiá esa ruta en cada comando (y fijate el paso 10: cambia el nombre de la memoria de Claude).
- Adentro, `2-proyecto\` es una copia exacta de la carpeta del proyecto de la PC vieja (`C:\Users\Botmaker\Claude\Projects\Pastillero`), más `herramientas\` (los scripts del chat, que en la PC vieja estaban en la carpeta temporal de la sesión). Por eso las rutas relativas de los informes, los scripts y la memoria funcionan igual desde ahí.
- Los comandos son de **PowerShell 7** (`pwsh`), salvo que se diga otra cosa. Cada uno va en su propio bloque: copiá y pegá de a uno.
- El contexto completo del proyecto está en `1-contexto/CONTEXTO.md`. Esta guía solo cubre la instalación.

------------------------------------------------------------------------

## 0. Antes de empezar, en la PC vieja

1.  **Llevate los dos zips.** Están en `C:\Users\Botmaker\Claude\Projects\Pastillero\migracion-2026-10-27\`:
    - `pastiya-migracion-2026-10-27.zip`: todo el proyecto y el chat. No tiene secretos.
    - `pastiya-SECRETOS-2026-10-27.zip`: solo el `.env` del backend (el token del bot, las claves de la IA y las contraseñas) y un `LEEME.md`.
    - **El zip de secretos va solo por pendrive** (o en mano). **No lo mandes por mail, chat ni WhatsApp**, y no lo subas a la nube ni a GitHub.
    - Si no podés usar el zip de secretos, el paso 4 explica las alternativas.
2.  **Si el backend está corriendo en la PC vieja, apagalo.** El bot de Telegram admite un solo programa conectado a la vez: si quedan dos PCs con el mismo token, se pisan. En la PC vieja, primero entrá a la carpeta del backend:

``` powershell
cd "C:\Users\Botmaker\Claude\Projects\Pastillero\Pastillero"
```

``` powershell
docker compose stop
```

- Si dice que no puede conectarse a Docker (`failed to connect to the docker API`), Docker Desktop está cerrado y no hay nada corriendo: listo.
- Hace falta el `stop` aunque cierres Docker Desktop: los dos servicios tienen `restart: unless-stopped`, así que si quedan prendidos vuelven a arrancar solos cada vez que se abre Docker Desktop.
- Si tenés alguna ventana con `npm run dev` o `npm run sim:web` corriendo, cortala con `Ctrl+C` y cerrala.

3.  **Desenchufá la placa** de la PC vieja.
4.  **No borres nada de la PC vieja** hasta terminar el checklist del final. Los dos zips quedan ahí como respaldo.

------------------------------------------------------------------------

## 1. Instalar los programas

Si `winget` te pide aceptar sus condiciones, aceptalas vos. Si Windows te pide permiso de administrador, también lo das vos.

**Después de cada `winget install`, cerrá la ventana de PowerShell y abrí una nueva antes de verificar.** La ventana vieja no se entera de los programas nuevos: te diría "no se reconoce el comando" aunque la instalación haya salido bien.

### 1.1 PowerShell 7

Los scripts del proyecto usan `pwsh`. Este primer comando se corre en el PowerShell que trae Windows (Windows PowerShell):

``` powershell
winget install --id Microsoft.PowerShell -e
```

Desde ahora usá siempre **PowerShell 7**: buscalo en el menú Inicio como "PowerShell 7" (no "Windows PowerShell"). En una ventana nueva de PowerShell 7, verificá:

``` powershell
pwsh --version
```

### 1.2 Git

Trae también `openssl`, que se usa para generar contraseñas.

``` powershell
winget install --id Git.Git -e
```

En una ventana nueva:

``` powershell
git --version
```

### 1.3 Node.js 22 o más nuevo

**Ojo:** el `package.json` del backend pide **Node 22 o más**, y `pg-boss` (la librería de jobs) pide **22.12 o más**. Node 20 no alcanza. En la PC vieja había Node 20.19 (el backend no se corrió en este chat).

``` powershell
winget install --id OpenJS.NodeJS.LTS -e
```

En una ventana nueva:

``` powershell
node --version
```

Tiene que decir `v22.12` o más. La LTS que instala `winget` puede ser una versión más nueva (24 o más): sirve. Docker y el CI del backend usan Node 22. Si dice `v20`, bajá la versión 22 LTS (o más nueva) desde [https://nodejs.org](https://nodejs.org).

### 1.4 Docker Desktop

Corre la base de datos y el backend.

``` powershell
winget install --id Docker.DockerDesktop -e
```

- **Si te pide WSL 2** (o una actualización de WSL), aceptá y **reiniciá la PC**.
- **Si dice que la virtualización está desactivada**, hay que activarla en el BIOS/UEFI de la PC (la opción se llama Intel VT-x, AMD-V o SVM, según la marca). Si no sabés cómo, pedile a Claude que te guíe con el modelo de tu PC.
- **La primera vez que abrís Docker Desktop, te muestra sus condiciones de uso.** Las leés y las aceptás vos. Si te ofrece iniciar sesión, podés saltearlo.

Abrí Docker Desktop y esperá a que diga que está corriendo. Después, en una ventana nueva:

``` powershell
docker version
```

``` powershell
docker compose version
```

### 1.5 Python 3

Lo necesita PlatformIO, que compila y carga el firmware. En la PC vieja era Python 3.13.

``` powershell
winget install --id Python.Python.3.13 -e
```

En una ventana nueva:

``` powershell
python --version
```

Si `python` abre la Microsoft Store, usá `py` en lugar de `python` en **todos** los comandos que empiezan con `python`: los del paso 1.6, los del paso 7 (Pillow, `crop.py`, `chat-to-md.py`), el control de secretos del paso 12 y el que cita `CLAUDE.md`.

### 1.6 PlatformIO (compila y carga el firmware)

Los scripts del proyecto lo buscan en `%USERPROFILE%\.platformio\penv`. Instalalo ahí, con la misma versión que en la PC vieja (6.2.0):

``` powershell
python -m venv "$env:USERPROFILE\.platformio\penv"
```

``` powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\python.exe" -m pip install --upgrade pip
```

``` powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\python.exe" -m pip install "platformio==6.2.0"
```

``` powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" --version
```

Tiene que decir `PlatformIO Core, version 6.2.0`. **`pio` no queda en el PATH:** siempre se llama con la ruta completa, como arriba.

### 1.7 VS Code (opcional, para mirar y editar código)

``` powershell
winget install --id Microsoft.VisualStudioCode -e
```

Si querés la extensión de PlatformIO dentro de VS Code (opcional; usa la misma carpeta `.platformio`), en una ventana nueva:

``` powershell
code --install-extension platformio.platformio-ide
```

> **Peligro con la extensión de PlatformIO.** El firmware tiene `default_envs = d1mini` en `platformio.ini`. Los botones de la barra de abajo de VS Code (la flecha de **Upload** y el enchufe de **Monitor**) usan ese entorno por defecto.
>
> - **Upload** cargaría `d1mini`, el firmware prohibido: pone D7 como salida, y en tu armado D7 es un botón a masa.
> - **Monitor** abriría el puerto con DTR y RTS activos, y eso resetea la placa.
> - **Nunca uses esos botones.** Si usás la extensión, primero elegí `env:bench_diag` en su selector de entorno. Para cargar firmware, mejor usá siempre `flash-diag.ps1`, y antes de cada carga, el control de la huella del respaldo (los dos en el paso 7).
> - No cambies `default_envs` sin hablarlo: es una decisión del proyecto.
> - Si la extensión te ofrece actualizar PlatformIO Core, mejor no por ahora: todo se probó con 6.2.0.

### 1.8 Driver de la placa (CH340)

Windows 11 casi siempre lo instala solo al enchufar la placa. Lo vas a comprobar en el paso 8. Si la placa aparece con un signo amarillo o sin número de COM, bajá el driver **CH341SER** del sitio oficial del fabricante (WCH, [https://www.wch-ic.com](https://www.wch-ic.com)) e instalalo.

### 1.9 Claude Code

- **App de escritorio** (la que usabas): bajala de [https://claude.ai/download](https://claude.ai/download) e iniciá sesión **con la misma cuenta de Claude**. Es importante: la web privada del proyecto solo se abre con esa cuenta.
- **Opcional, la versión de terminal** (sirve para retomar la sesión vieja, paso 11):

``` powershell
npm install -g @anthropic-ai/claude-code
```

En una ventana nueva:

``` powershell
claude --version
```

Si ese comando cambió, seguí las instrucciones oficiales de instalación de Claude Code.

### 1.10 GitHub CLI (opcional)

En la PC vieja no estaba, y por eso Claude no pudo crear el repo de documentación (lo creaste vos a mano). Con esto puede hacerlo (siempre con tu permiso).

``` powershell
winget install --id GitHub.cli -e
```

En una ventana nueva:

``` powershell
gh auth login
```

------------------------------------------------------------------------

## 2. Descomprimir el zip

Usá una ruta corta, sin espacios y **fuera de OneDrive y del Escritorio** (las carpetas sincronizadas traban a git y a Node).

``` powershell
New-Item -ItemType Directory -Force "C:\Pastiya"
```

Cambiá la ruta del zip si lo guardaste en otro lado (por ejemplo, `E:\` si lo dejaste en el pendrive). El zip trae adentro la carpeta `pastiya-migracion`, así que queda `C:\Pastiya\pastiya-migracion`:

``` powershell
Expand-Archive -Path "$env:USERPROFILE\Downloads\pastiya-migracion-2026-10-27.zip" -DestinationPath "C:\Pastiya" -Force
```

- `-Force` hace falta si lo corrés una segunda vez (si no, falla porque la carpeta ya existe).
- **Ojo:** con `-Force` pisa los archivos con los del zip. Si ya trabajaste en la carpeta (cambiaste código o el `.env.example`), no lo repitas sin hablarlo con Claude. El `.env` no lo pisa, porque no viene en este zip.

Windows marca como "bajados de internet" los archivos de un zip, y puede bloquear los scripts. Esto los desbloquea:

``` powershell
Get-ChildItem -Recurse -File "C:\Pastiya\pastiya-migracion" | Unblock-File
```

Verificá que estén `LEEME.md`, `CLAUDE.md` y las carpetas `1-contexto`, `2-proyecto`, `3-revision-instalaciones` y `4-hardware`:

``` powershell
Get-ChildItem "C:\Pastiya\pastiya-migracion"
```

Y que dentro de `2-proyecto` estén `Pastillero`, `PastilleroFirmware`, `analisis`, `herramientas` y `respaldo-flash`:

``` powershell
Get-ChildItem "C:\Pastiya\pastiya-migracion\2-proyecto"
```

Tres controles rápidos de que el zip llegó entero:

Las migraciones de la base. Tiene que decir `9`:

``` powershell
(Get-ChildItem "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\prisma\migrations" -Directory).Count
```

El historial de git de los tres repos. Tiene que decir `True` tres veces:

``` powershell
Test-Path "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.git", "C:\Pastiya\pastiya-migracion\2-proyecto\PastilleroFirmware\.git", "C:\Pastiya\pastiya-migracion\2-proyecto\analisis\.git"
```

El respaldo original de la flash. Compara su huella (SHA-256) con la del original de la PC vieja. Tiene que decir `True`:

``` powershell
(Get-FileHash "C:\Pastiya\pastiya-migracion\2-proyecto\respaldo-flash\flash-original-1MB-2026-10-27.bin").Hash -eq "0E505F9502A6082EC870B6D58FA76491447E026D44C0AF680242F75D1089D477"
```

Si alguno no da, el zip se copió incompleto: volvé a copiarlo desde la PC vieja y descomprimilo de nuevo.

**Nunca borres ni muevas `2-proyecto\respaldo-flash\flash-original-1MB-2026-10-27.bin`.** Es el programa que tenía la placa antes del chat (paso 7 explica por qué importa tanto).

------------------------------------------------------------------------

## 3. Git: tu identidad y dos ajustes

Hacelo ahora, antes de los pasos que usan git (el 6 y el 12). Para poder hacer commits en la PC nueva, una sola vez:

``` powershell
git config --global user.name "<tu nombre>"
```

``` powershell
git config --global user.email "<el mail de tu cuenta de GitHub>"
```

Permitir rutas largas. Es solo una precaución: la ruta más larga dentro de `C:\Pastiya` tiene unos 132 caracteres, y el límite de Windows es 260. Sirve si algún día lo descomprimís en una carpeta mucho más profunda:

``` powershell
git config --global core.longpaths true
```

En la PC vieja, `core.autocrlf` era `true` (lo pone el instalador de Git). Fijate que en la nueva también diga `true`:

``` powershell
git config --get core.autocrlf
```

- El backend (rama `main`) y el firmware (rama `master`) **no tienen copia en GitHub**: solo viajan en este zip. Más adelante conviene crearles repos privados (lo hacés vos o Claude con tu permiso).
- Commit y push, solo si vos lo pedís. Claude no hace ninguno por su cuenta (tampoco en el cuaderno, después de regenerar la web).

------------------------------------------------------------------------

## 4. Los secretos del backend (`.env`)

El backend necesita su archivo `.env` en `C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\`, al lado de `.env.example`. **Nunca lo subas a git ni lo pegues en un chat.** El `.env` está en el `.gitignore` del backend: git no lo sube. Elegí el caso que te toca.

### Caso A: tenés el zip de secretos (lo normal)

Hacelo **después** del paso 2. Cambiá `E:` por la letra de tu pendrive:

``` powershell
Expand-Archive -Path "E:\pastiya-SECRETOS-2026-10-27.zip" -DestinationPath "C:\Pastiya" -Force
```

Queda `C:\Pastiya\pastiya-secretos`. Copiá el `.env` a la carpeta del backend:

``` powershell
Copy-Item "C:\Pastiya\pastiya-secretos\Pastillero\.env" "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env"
```

Comprobá que quedó en su lugar. Tiene que decir `True`:

``` powershell
Test-Path "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env"
```

Borrá la carpeta descomprimida de secretos (ya no hace falta):

``` powershell
Remove-Item -Recurse -Force "C:\Pastiya\pastiya-secretos"
```

Y borrá la copia del pendrive (cambiá `E:` por tu letra). Si además copiaste el zip de secretos a la PC nueva (por ejemplo, a Descargas), borralo también:

``` powershell
Remove-Item "E:\pastiya-SECRETOS-2026-10-27.zip"
```

- La única otra copia queda en la PC vieja, en `migracion-2026-10-27\`, hasta que termines el checklist (su último ítem dice qué hacer con ella).
- **Los archivos del simulador (`.device-sim`) no vienen, a propósito.** La base de datos de la PC nueva arranca vacía: esos pastilleros simulados no existen en ella y darían error 401 para siempre. `npm run sim:web` crea pastilleros de prueba nuevos.

Un control de la contraseña de la base, sin mostrarla. Tiene que decir `False`:

``` powershell
Select-String -Path "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env" -Pattern '^POSTGRES_PASSWORD=.*[/+]' -Quiet
```

Si dice `True`, la contraseña tiene una `/` o un `+`, y eso rompe la dirección de la base que arma Docker. Como en la PC nueva la base arranca vacía, se arregla fácil **antes del primer `docker compose up`**: generá una contraseña nueva con el primer comando del Caso C y ponela en `POSTGRES_PASSWORD`, adentro de `DATABASE_URL` y, si tiene valor, adentro de `TEST_DATABASE_URL`. Si ya hiciste el `up`, mirá el paso 14.2.

Otro control, también sin mostrar nada. Tiene que decir `False`:

``` powershell
Select-String -Path "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env" -Pattern '^FFMPEG_CMD=\S' -Quiet
```

Si dice `True`, `FFMPEG_CMD` tiene un valor, y eso rompe los audios adentro de Docker (el paso 5.3 explica por qué). Abrí el `.env` con `notepad`, como en el Caso C, dejá esa línea como `FFMPEG_CMD=` (sin nada después del `=`) y guardá.

### Caso B: trajiste el `.env` suelto en un pendrive

Si no tenés el zip de secretos pero copiaste a mano `C:\Users\Botmaker\Claude\Projects\Pastillero\Pastillero\.env` de la PC vieja. Cambiá `E:` por la letra de tu pendrive:

``` powershell
Copy-Item "E:\.env" "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env"
```

Después borralo del pendrive:

``` powershell
Remove-Item "E:\.env"
```

Hacé también los dos controles del Caso A: el de la contraseña y el de `FFMPEG_CMD`.

### Caso C: no tenés el `.env` (hay que recrearlo)

1.  Partí del ejemplo:

``` powershell
Copy-Item "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env.example" "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env"
```

2.  Generá tres valores nuevos (cada comando imprime uno; copialo en el `.env`).

Para `POSTGRES_PASSWORD` (en hexadecimal, así no tiene `/` ni `+`):

``` powershell
& "C:\Program Files\Git\usr\bin\openssl.exe" rand -hex 24
```

Para `DEVICE_SECRET_KEK`:

``` powershell
& "C:\Program Files\Git\usr\bin\openssl.exe" rand -base64 32
```

Para `ADMIN_TOKEN`:

``` powershell
& "C:\Program Files\Git\usr\bin\openssl.exe" rand -hex 32
```

Si no encuentra `openssl.exe` (Git instalado en otra carpeta), estos hacen lo mismo con PowerShell 7 solo.

Contraseña de la base:

``` powershell
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24)).ToLower()
```

`DEVICE_SECRET_KEK`:

``` powershell
[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
```

`ADMIN_TOKEN`:

``` powershell
[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()
```

3.  Abrí el archivo para editarlo:

``` powershell
notepad "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env"
```

4.  **La contraseña va dos veces.** En `POSTGRES_PASSWORD=` y adentro de `DATABASE_URL`: en esa línea, **reemplazá la palabra `CAMBIAME` por la misma contraseña**. No toques el resto de la línea. (Si más adelante completás `TEST_DATABASE_URL`, en el paso 5.4, lleva la misma.)
5.  **Para un primer arranque sin servicios externos** alcanza con lo anterior: los valores del ejemplo (`CHANNEL=fake`, `LLM_PROVIDER=fake`, `STT_PROVIDER=fake`) no necesitan ninguna clave.
6.  **Para la prueba con Telegram real (etapa B)** completá además (los nombres están en `1-contexto/CONTEXTO.md`, sección 12.1):
    - `TELEGRAM_BOT_TOKEN`: en Telegram, hablale a **@BotFather**, `/mybots`, elegí tu bot y tocá **API Token**. **No toques "Revoke"**: eso invalida el token actual.
    - `GEMINI_API_KEY`: desde Google AI Studio.
    - `GROQ_API_KEY`: desde la consola de Groq.
    - Cambiá estos valores del ejemplo: `CHANNEL=telegram`, `TELEGRAM_POLLING=true`, `LLM_PROVIDER=gemini`, `LLM_MODEL=gemini-3.5-flash-lite`, `LLM_TIMEOUT_MS=20000`, `STT_PROVIDER=groq`, `STT_MODEL=whisper-large-v3-turbo`.
    - **Dejá `FFMPEG_CMD` vacío** (el paso 5.3 explica por qué).

------------------------------------------------------------------------

## 5. Levantar el backend en local

Todo se corre desde la carpeta del backend:

``` powershell
cd "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero"
```

Instalá las dependencias (no vienen en el zip; tarda unos minutos):

``` powershell
npm ci
```

Generá el cliente de la base:

``` powershell
npm run db:generate
```

Corré los controles y los tests unitarios. Tienen que terminar en verde (no necesitan la base):

``` powershell
npm run check
```

**Antes de levantar el backend, pensá en el bot.** Si el `.env` tiene `CHANNEL=telegram` y `TELEGRAM_POLLING=true`, apenas arranque, el bot real empieza a contestar desde esta PC. Está bien si la PC vieja ya no lo usa (paso 0). Si todavía no querés eso, poné `CHANNEL=fake` en el `.env` por ahora.

**Con `CHANNEL=telegram`, fijate antes que el bot no tenga un webhook registrado.** Mientras haya uno, Telegram no entrega nada por polling y el bot parece mudo. Esto además comprueba que el token sirve:

``` powershell
npm run telegram:webhook -- info
```

Muestra un JSON. Si `"url"` está vacío (`""`), está bien. Si tiene una dirección, borralo:

``` powershell
npm run telegram:webhook -- delete
```

Si en vez del JSON da un error, el token no sirve o falta: revisá `TELEGRAM_BOT_TOKEN`.

Con Docker Desktop abierto, levantá la base y la app. La primera vez arma la imagen y tarda unos minutos. Las migraciones de la base se aplican solas:

``` powershell
docker compose up -d --build
```

- **Usá siempre `--build`.** Sin eso, después de cambiar código (por ejemplo, los arreglos de la etapa B), Docker sigue usando la imagen vieja.
- **Después de cambiar el `.env`, corré de nuevo este mismo comando.** Un `docker compose restart` no relee el `.env`.

Fijate que los dos servicios estén arriba (`postgres` y `app`, sin `Restarting`):

``` powershell
docker compose ps
```

Probá que responda (tienen que devolver un JSON):

``` powershell
curl.exe -s http://localhost:3000/health
```

``` powershell
curl.exe -s http://localhost:3000/ready
```

Si `curl` no imprime nada, esperá unos 30 segundos (o hasta que `docker compose ps` diga `healthy`) y repetilo.

Mirá el final del log. Con Telegram en polling tiene que aparecer `Telegram en modo polling (solo desarrollo)`:

``` powershell
docker compose logs app --tail 50
```

### 5.1 Opcional: comprobar las claves de la IA

`1-contexto/CONTEXTO.md` dice que no se sabe si las claves de Gemini y Groq siguen siendo válidas. Esto hace una llamada real a cada proveedor (en el plan gratuito, sin costo) y no imprime las claves. Necesita `LLM_PROVIDER=gemini` y `STT_PROVIDER=groq` con sus modelos y claves en el `.env`. Corrélo después del primer `docker compose up -d --build`: si la PC no tiene ffmpeg, usa el de la imagen de la app.

``` powershell
npm run ai:smoke
```

Tiene que terminar en `ai:smoke OK`. Si alguna línea dice `FALLO`, esa clave o ese modelo no sirven: revisá la clave en Google AI Studio o en la consola de Groq.

### 5.2 Opcional: el simulador web

Necesita el backend levantado y `ADMIN_TOKEN` en el `.env`. Se abre en [http://127.0.0.1:4100](http://127.0.0.1:4100):

``` powershell
npm run sim:web
```

### 5.3 Opcional: modo con recarga (para programar)

Pará solo la app de Docker (la base queda andando). No dejes las dos andando a la vez con Telegram en polling: se pisan, igual que dos PCs.

``` powershell
docker compose stop app
```

``` powershell
npm run db:deploy
```

Si vas a probar audios con `npm run dev`, hace falta ffmpeg. Si la PC no lo tiene, usá el de la imagen de Docker **solo en esta ventana** (lo que se pone así en la ventana gana sobre el `.env`, y se borra al cerrarla):

``` powershell
$env:FFMPEG_CMD = "docker run --rm -i --entrypoint ffmpeg pastillero-app"
```

``` powershell
npm run dev
```

**Por qué `FFMPEG_CMD` va vacío en el `.env`:** Docker le pasa el `.env` entero al contenedor de la app. Si `FFMPEG_CMD` dice `docker run ...`, adentro del contenedor no hay Docker, y cada audio termina en "¿me lo escribís?". El contenedor ya trae su ffmpeg.

Para volver a Docker: cortá `npm run dev` con `Ctrl+C` y levantá de nuevo:

``` powershell
docker compose up -d --build
```

### 5.4 Opcional: tests de integración

Una sola vez, creá una base aparte para tests:

``` powershell
docker compose exec postgres psql -U pastillero -d postgres -c "CREATE DATABASE pastillero_test"
```

Abrí el `.env` y buscá la línea `TEST_DATABASE_URL=`:

- **Si está vacía** (pasa si lo recreaste con el Caso C), **completá esa línea** (no agregues otra): igual que `DATABASE_URL`, pero terminando en `/pastillero_test?schema=public` en vez de `/pastillero?schema=public`.
- **Si ya tiene un valor** (lo normal si vino del zip de secretos), fijate que termine en `/pastillero_test?schema=public` y que use la misma contraseña que `DATABASE_URL`. Si no, corregila.

``` powershell
notepad "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env"
```

La base de tests arranca sin tablas: hay que aplicarle las migraciones. Las migraciones usan `DATABASE_URL`, así que por un momento se la apunta a la base de tests, solo en esta ventana. Este comando copia la URL de `TEST_DATABASE_URL` sin mostrarla:

``` powershell
$env:DATABASE_URL = (Select-String -Path .env -Pattern '^TEST_DATABASE_URL=(.+)$').Matches[0].Groups[1].Value
```

``` powershell
npx prisma migrate deploy
```

Tiene que decir que aplicó las migraciones (9). Después, sacá la variable de la ventana, así todo vuelve a usar la base principal:

``` powershell
Remove-Item Env:DATABASE_URL
```

Recién ahí:

``` powershell
npm run test:int
```

### 5.5 Apagar el backend

``` powershell
docker compose stop
```

------------------------------------------------------------------------

## 6. Firmware: compilar el diagnóstico

``` powershell
cd "C:\Pastiya\pastiya-migracion\2-proyecto\PastilleroFirmware"
```

La primera vez baja la toolchain del ESP8266 y tarda 2 o 3 minutos. Tiene que terminar en `SUCCESS` (RAM cerca de 39 %, flash cerca de 28 %). El aviso `SyntaxWarning: invalid escape sequence` se puede ignorar.

``` powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run -e bench_diag
```

Confirmá que vinieron los cambios sin commitear de este chat:

``` powershell
git status --short
```

Tiene que mostrar esto (la rama es `master`):

``` text
 M docs/bench.md
 M platformio.ini
?? bench/diag/
?? scripts/audit-logger.ps1
```

**Importante:**

- **La placa ya tiene cargado `bench_diag`.** No hace falta cargarlo de nuevo ahora. Claude lo va a pasar al pinout nuevo (LED en D0) y lo vas a volver a cargar durante el rearmado, antes del Paso 7, que prueba ese LED. Con el plan B (sin desoldar), hasta que empalmes el cable a D0 el Paso 7 prueba solo el color de D8.
- **Nunca cargues `d1mini`, `d1mini_dev` ni otro `bench_*`.** Usan el pinout viejo y ponen D7 como salida: en tu armado D7 es un botón a masa y se arma un corto.
- **`platformio.ini` tiene `default_envs = d1mini`.** Por eso, cualquier comando de `pio` sin `-e bench_diag` usa el firmware prohibido. Nunca corras `pio run -t upload` ni `pio device monitor` sin `-e bench_diag`. Tampoco copies el comando que aparece en el comentario de arriba de `platformio.ini` (es el de `d1mini`).
- **Para cargar, usá `flash-diag.ps1`** con la línea recomendada del paso 7, no `pio` a mano. Antes de cada carga, el control de la huella del respaldo (también en el paso 7) tiene que decir `True`. Antes del Paso 1, la carga necesita la resistencia de 3V3 a D4 sostenida **durante toda la carga** (entre 30 y 60 segundos), porque al final la herramienta de carga resetea la placa. Claude te guía cuando toque. Después del Paso 1 ya no hace falta la resistencia.
- Si alguna vez necesitás el monitor de PlatformIO, el único seguro es con el entorno del diagnóstico (no resetea la placa):

``` powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" device monitor -d "C:\Pastiya\pastiya-migracion\2-proyecto\PastilleroFirmware" -e bench_diag -p COM4
```

------------------------------------------------------------------------

## 7. Las herramientas del chat (no hay que ajustar nada)

Los scripts de `2-proyecto\herramientas\` ya usan rutas relativas a su propia carpeta: buscan `..\PastilleroFirmware`, `..\respaldo-flash` y `..\analisis\auditoria`. En la PC vieja estaban en la carpeta temporal de la sesión; ahora viajan dentro de `2-proyecto`, al lado de esas carpetas. Por eso **no hay que cambiar ninguna ruta**, descomprimas donde descomprimas.

Un control por las dudas: que no quede ninguna ruta de la PC vieja. **No tiene que imprimir nada:**

``` powershell
Select-String -Path "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\*" -Pattern "Botmaker"
```

Solo `flash-diag.ps1` (y `run-audit.ps1`, que lo llama) usa PlatformIO (paso 1.6); los demás solo abren el puerto serie. Se corren con PowerShell 7: `pwsh -NoProfile -File <script> -Port COMx ...`. Todos abren el puerto con DTR y RTS en falso, pero `reset-loop.ps1` y `flash-diag.ps1` (y por eso `run-audit.ps1`) **resetean la placa a propósito**:

| Script              | Qué hace                                                                                                    | ¿Resetea la placa?                       |
|---------------------|-------------------------------------------------------------------------------------------------------------|------------------------------------------|
| `reset-loop.ps1`    | Resetea varias veces y muestra el modo de arranque. Sirve para verificar el Paso 1                          | **Sí**, a propósito                      |
| `flash-diag.ps1`    | Espera dos arranques buenos seguidos, respalda la flash (si no hay respaldo), carga `bench_diag` y verifica | **Sí**, a propósito (y la carga también) |
| `run-audit.ps1`     | `flash-diag.ps1` más el registrador nocturno en segundo plano                                               | **Sí** (por `flash-diag.ps1`)            |
| `run-logger.ps1`    | Solo lanza el registrador nocturno                                                                          | No                                       |
| `diag-cmd.ps1`      | Manda comandos al diagnóstico e imprime la respuesta                                                        | No                                       |
| `wait-setup.ps1`    | Espera a que el diagnóstico termine de arrancar                                                             | No                                       |
| `watch-buttons.ps1` | Muestra los botones apretados y los saltos de A0                                                            | No                                       |

**El respaldo de la flash.** `flash-diag.ps1` busca el respaldo en `2-proyecto\respaldo-flash\flash-original-1MB-2026-10-27.bin`. Si lo encuentra, no lo repite. **Si no lo encuentra, lee lo que tiene la placa hoy (`bench_diag`, no el original) y lo guarda con el nombre del original, sin avisar.** Quedaría un "original" falso, con el mismo nombre y el mismo tamaño: solo la huella lo distingue. Por eso: nunca borres, muevas ni renombres ese archivo ni la carpeta `respaldo-flash`.

**Antes de cada carga con `flash-diag.ps1`** (y de cada `run-audit.ps1`, que lo llama), corré el control de la huella del paso 2. Tiene que decir `True`; si no, no cargues nada y avisale a Claude:

``` powershell
(Get-FileHash "C:\Pastiya\pastiya-migracion\2-proyecto\respaldo-flash\flash-original-1MB-2026-10-27.bin").Hash -eq "0E505F9502A6082EC870B6D58FA76491447E026D44C0AF680242F75D1089D477"
```

**La línea recomendada para cargar.** Cambiá `COMx` por tu puerto. Claude te guía cuando toque: antes del Paso 1 hay que sostener la resistencia de 3V3 a D4 durante toda la carga.

``` powershell
pwsh -NoProfile -File "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\flash-diag.ps1" -Port COMx -WaitSeconds 180
```

- Desde la carpeta raíz es la misma línea con la ruta corta: `pwsh -NoProfile -File 2-proyecto\herramientas\flash-diag.ps1 -Port COMx -WaitSeconds 180`.
- **Sin `-SkipVerify`.** Ese modo se saltea la prueba final con `pins` y el aviso de que ya se puede soltar la resistencia. Es solo el que usa `run-audit.ps1`.

**La auditoría nocturna** (no hace falta ahora: ya se hizo). Si alguna vez se vuelve a correr con `run-audit.ps1` o `run-logger.ps1`, los resultados van a `2-proyecto\analisis\auditoria`, la misma carpeta del cuaderno donde están los de esta noche. Los registros llevan la fecha en el nombre; `estado.txt` y `auditoria-lista.txt` se pisan. Los dos scripts dejan un `pwsh` oculto con el puerto tomado hasta 9 horas: mientras viva, ningún otro script puede abrir el puerto (paso 14 explica cómo cortarlo).

**Las herramientas de Python:**

| Script              | Para qué                                                                                                                               | Cómo se usa                                                                                                                                |
|---------------------|----------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------|
| `crop.py`           | Recorta y amplía fotos (para ver los pads)                                                                                             | `python -X utf8 "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\crop.py" origen destino x0 y0 x1 y1 escala`. Necesita Pillow (abajo) |
| `env-leak-check.py` | Busca si algún valor del `.env` aparece en una carpeta, antes de publicar o subir algo. Imprime solo nombres de variables              | Paso 12                                                                                                                                    |
| `chat-to-md.py`     | Pasa el transcript del chat a un `.md` legible                                                                                         | `python -I -X utf8 "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\chat-to-md.py" origen destino`                                    |
| `fix-sources.py`    | Arreglo de una sola vez de los `.md` del cuaderno (escapó los `~` sueltos y repuso los guiones y los `Ω` del manual). **Ya se aplicó** | **No lo vuelvas a correr.** Recorre todos los `0*.md`: también editaría [`09-contexto.md`](09-contexto.md) y lo separaría de `CONTEXTO.md`      |

Si `python` abre la Microsoft Store, en todos estos usá `py` en vez de `python` (paso 1.5).

Pillow, para `crop.py` (una sola vez):

``` powershell
python -m pip install pillow
```

------------------------------------------------------------------------

## 8. Encontrar el puerto de la placa

1.  **Llave de las pilas apagada** (regla para siempre: con USB enchufado, llave apagada). Si estás en pleno rearmado, la pila afuera.
2.  Enchufá la placa por USB. Usá un cable de datos: algunos cables solo cargan.
3.  Buscá el puerto. Tiene que aparecer algo como `USB-SERIAL CH340 (COM4)`:

``` powershell
Get-PnpDevice -Class Ports -PresentOnly | Select-Object FriendlyName, Status
```

Si ese comando da error, este muestra solo los números de los puertos:

``` powershell
[System.IO.Ports.SerialPort]::GetPortNames()
```

4.  **El número puede no ser COM4.** Usá el que aparezca en todos los scripts, con `-Port`. Por ejemplo, `-Port COM3`.
5.  Si no aparece: probá otro cable u otro puerto USB, y si sigue sin aparecer, instalá el driver (paso 1.8).

------------------------------------------------------------------------

## 9. Verificar la placa

Cambiá `COM4` por tu puerto. Normalmente esto lo hace Claude en la sesión, pero podés hacerlo vos.

**Leer el modo de arranque** (resetea la placa varias veces a propósito y muestra qué dice el chip):

``` powershell
pwsh -NoProfile -File "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\reset-loop.ps1" -Port COM4 -Seconds 8
```

| Si ves                                           | Qué significa                                                                                                     |
|--------------------------------------------------|-------------------------------------------------------------------------------------------------------------------|
| `boot mode:(2,7)` con `bucle de Fatal exception` | **Todavía no hiciste el Paso 1** (o quedó algo en D4). Es lo esperado antes del rearmado. No intentes cargar nada |
| `boot mode:(3,…)` con `SIN Fatal exception`      | **La placa arranca sola: el Paso 1 está bien**                                                                    |
| `boot mode:(1,…)`                                | D3 está en bajo: un botón apretado o soldado con dos patas del mismo lado                                         |

Antes del Paso 1, con la placa trabada, el buzzer puede hacer un pitido leve. Es conocido; se calla cuando corre el diagnóstico.

**Después del Paso 1**, esperá a que el diagnóstico termine de arrancar:

``` powershell
pwsh -NoProfile -File "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\wait-setup.ps1" -Port COM4 -MaxSeconds 60
```

Y mandale comandos (separados con `;`):

``` powershell
pwsh -NoProfile -File "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\diag-cmd.ps1" -Port COM4 -Cmds "pins;adc"
```

------------------------------------------------------------------------

## 10. La memoria de Claude

Claude Code guarda una memoria por proyecto en `%USERPROFILE%\.claude\projects\<nombre de la carpeta>\memory\`. El nombre sale de la ruta de la carpeta donde abrís Claude Code: **cada carácter que no es letra ni número se cambia por un guion**. La regla está confirmada por las carpetas que ya existían en la PC vieja: `C:\RedAceite2.0` quedó `C--RedAceite2-0` (el punto pasó a guion), `C:\Nueva carpeta\HORAS` quedó `C--Nueva-carpeta-HORAS` (el espacio también) y la del proyecto era `C--Users-Botmaker-Claude-Projects-Pastillero`.

| Abrís Claude Code en           | La carpeta de memoria se llama |
|--------------------------------|--------------------------------|
| `C:\Pastiya\pastiya-migracion` | `C--Pastiya-pastiya-migracion` |
| `C:\Users\Ana\Pastiya`         | `C--Users-Ana-Pastiya`         |

**Abrí siempre la carpeta raíz `C:\Pastiya\pastiya-migracion`, nunca una subcarpeta** (como `2-proyecto\Pastillero`). Cada carpeta tiene su propia memoria: en una subcarpeta, Claude arrancaría sin memoria.

### Opción A: copiar los archivos (lo recomendado)

``` powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\projects\C--Pastiya-pastiya-migracion\memory"
```

``` powershell
Copy-Item "C:\Pastiya\pastiya-migracion\1-contexto\memoria-claude\*.md" "$env:USERPROFILE\.claude\projects\C--Pastiya-pastiya-migracion\memory\"
```

Después de abrir Claude Code en la carpeta por primera vez, podés revisar qué carpeta usó. Si apareció otra con un nombre distinto, mové los `.md` a esa:

``` powershell
Get-ChildItem "$env:USERPROFILE\.claude\projects"
```

- Los archivos de la memoria ya se corrigieron para el zip. Si algo contradice `1-contexto/CONTEXTO.md`, vale `CONTEXTO.md` (la lista de lo viejo está en su sección 18).
- Las rutas que cita la memoria (`analisis/`, `PastilleroFirmware/`, `Pastillero/`) se leen desde `2-proyecto\`.

### Opción B: que Claude la complete

En la primera sesión, pedile que lea `1-contexto/CONTEXTO.md` y guarde en su memoria lo importante (el mensaje sugerido está en el paso 11). Conviene hacerla también, aunque hayas hecho la A.

------------------------------------------------------------------------

## 11. Abrir Claude Code y retomar

1.  En la app de escritorio de Claude Code, abrí la carpeta **`C:\Pastiya\pastiya-migracion`** (la raíz: la que tiene `CLAUDE.md` y `LEEME.md`). Claude lee automáticamente el `CLAUDE.md` de esa carpeta, y la memoria queda asociada a ella (paso 10).
2.  Mensaje sugerido para arrancar:

> Leé CLAUDE.md y 1-contexto/CONTEXTO.md. Guardá en tu memoria lo importante, corrigiendo lo que figura como viejo en la sección 18 y usando las rutas de esta carpeta. Después preguntame cómo me fue con el rearmado y seguimos desde ahí.

3.  Claude te va a pedir permiso para correr comandos (`pwsh`, `docker`, `git`, el puerto serie). Es normal.

### Opcional: retomar la sesión vieja tal cual

No hace falta: `CONTEXTO.md` tiene todo lo importante. La sesión vieja es muy larga y sus rutas apuntan a la PC vieja. Si igual querés probar (necesita la versión de terminal, paso 1.9, y es una deducción que funcione):

Primero creá la carpeta del proyecto (si hiciste la Opción A del paso 10 ya existe, y esto no hace nada):

``` powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.claude\projects\C--Pastiya-pastiya-migracion"
```

``` powershell
Copy-Item "C:\Pastiya\pastiya-migracion\1-contexto\chat\transcript-original.jsonl" "$env:USERPROFILE\.claude\projects\C--Pastiya-pastiya-migracion\4f85f03b-d55c-4614-9a03-eec60ff15f3b.jsonl"
```

``` powershell
cd "C:\Pastiya\pastiya-migracion"
```

``` powershell
claude --resume 4f85f03b-d55c-4614-9a03-eec60ff15f3b
```

Para leer el chat vos, abrí `1-contexto/chat/chat-legible.md`.

------------------------------------------------------------------------

## 12. La documentación y la web

- **La web del zip:** doble clic en `3-revision-instalaciones\index.html`. Tiene el plan de rearmado con casillas, el dibujo de la placa, todos los informes, y además el contexto y esta guía. **Es una foto del día del zip (27/10/2026):** no se actualiza sola.
- **La web viva** es `2-proyecto\analisis\index.html`. Es la que se regenera cuando cambia un documento (más abajo).
- **Para saber cuál estás mirando, fijate el pie:** dice el día en que se armó esa web. La del zip dice 27/10/2026; la viva, después de regenerarla, dice la fecha de ese día.
- **Las casillas que tildes quedan guardadas en ese navegador, en ese aparato.** Lo que tildás en el celu no aparece en la PC, ni al revés. En la PC nueva arrancan sin tildar.
- **La web en el celu:** [https://claude.ai/artifact/L1giw3ux4fCpWBjwmDwHwy](https://claude.ai/artifact/L1giw3ux4fCpWBjwmDwHwy). Es privada: se abre solo con tu cuenta de Claude. No la hagas pública: tiene tu nombre, el de quien escribió el manual y rutas de tu PC.
- **El repo de documentación** (el cuaderno) es `2-proyecto\analisis`: una copia de [https://github.com/GuidoRocha/pastiya-docs](https://github.com/GuidoRocha/pastiya-docs) (privado, rama `main`), con su historial. Lo último que se subió a GitHub es el commit `0bcbf47`.

Para mirar el estado del repo:

``` powershell
cd "C:\Pastiya\pastiya-migracion\2-proyecto\analisis"
```

``` powershell
git status
```

Si dice `Your branch is ahead of 'origin/main' by 1 commit`, es el commit local con las páginas nuevas [`09-contexto.md`](09-contexto.md) y [`10-migrar.md`](10-migrar.md) (el contexto y esta guía). Todavía no se subió a GitHub: se sube solo si vos lo decidís.

Para traer cambios del repo (la primera vez, Git te pide iniciar sesión en GitHub en el navegador):

``` powershell
git pull
```

Si decidís subir el commit local, primero comprobá que no se cuele ningún secreto. Imprime solo nombres de variables, nunca valores (si `python` abre la Microsoft Store, usá `py` en vez de `python`):

``` powershell
python -I -X utf8 "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\env-leak-check.py" "C:\Pastiya\pastiya-migracion\2-proyecto\Pastillero\.env" "C:\Pastiya\pastiya-migracion\2-proyecto\analisis"
```

- Es normal que aparezcan valores comunes que también están en los documentos: `POSTGRES_USER`, `POSTGRES_DB`, `HOST`, `DEFAULT_TZ`, `LLM_MODEL`, `STT_MODEL`. En la PC vieja salieron esos.
- **Si aparece un secreto** (`TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `TEST_DATABASE_URL`, `ADMIN_TOKEN` o `DEVICE_SECRET_KEK`), no subas nada y avisale a Claude.

Si solo salieron valores comunes, recién ahí:

``` powershell
git push
```

Si preferís una copia nueva desde GitHub en vez de la del zip (ojo: no trae el commit local con las páginas 09 y 10 si no lo subiste):

``` powershell
git clone https://github.com/GuidoRocha/pastiya-docs.git "C:\Pastiya\pastiya-docs"
```

Para regenerar la web del cuaderno después de cambiar un `.md`:

``` powershell
cd "C:\Pastiya\pastiya-migracion\2-proyecto\analisis\web"
```

``` powershell
npm install
```

``` powershell
cd ..
```

``` powershell
node web/build.mjs
```

Eso reescribe `2-proyecto\analisis\index.html`, la web viva, con la fecha del día en el pie. La de `3-revision-instalaciones\index.html` queda como estaba el día del zip.

- **No corras `fix-sources.py`:** fue un arreglo de una sola vez y ya se aplicó (paso 7).
- Después de regenerar, commit y push en el cuaderno, solo si vos lo pedís.

Para actualizar la web privada del celu, pedíselo a Claude. Antes de republicarla, Claude te avisa y te pide el OK. Cambiar su visibilidad (privada o pública) lo decidís siempre vos. Primero arma la variante para Claude (por ejemplo, con este comando desde la carpeta `analisis`):

``` powershell
node web/build.mjs --artifact "$env:TEMP\cuaderno-pastiya.html"
```

Después Claude lee la web desde su link y publica ese archivo en el mismo link ([https://claude.ai/artifact/L1giw3ux4fCpWBjwmDwHwy](https://claude.ai/artifact/L1giw3ux4fCpWBjwmDwHwy)).

------------------------------------------------------------------------

## 13. Checklist final

- `pwsh --version`, `git --version`, `node --version` (22.12 o más), `docker compose version` y `python --version` responden (cada uno en una ventana nueva).
- `pio.exe --version` dice 6.2.0.
- El zip está descomprimido en `C:\Pastiya\pastiya-migracion`, con los archivos desbloqueados.
- Los tres controles del paso 2 dieron bien: `9` migraciones, tres `True` y la huella del respaldo en `True`.
- Git tiene tu nombre y tu mail, y `git config --global core.longpaths true` hecho (paso 3).
- Los dos controles del `.env` del paso 4 dieron `False` (contraseña y `FFMPEG_CMD`), o ya los corregiste.
- El respaldo `2-proyecto\respaldo-flash\flash-original-1MB-2026-10-27.bin` está en su lugar, y sabés que no se mueve ni se borra.
- El `.env` está en `2-proyecto\Pastillero\` y no se subió a ningún lado.
- Borraste `C:\Pastiya\pastiya-secretos` y la copia de secretos del pendrive.
- El backend de la PC vieja está apagado (el bot no puede tener dos PCs).
- `npm run check` terminó en verde.
- `docker compose up -d --build` levantó la base y la app; `/health` y `/ready` responden.
- Con Telegram: `npm run telegram:webhook -- info` muestra la `url` vacía.
- (Opcional) `npm run ai:smoke` terminó en `ai:smoke OK`.
- `pio run -e bench_diag` terminó en `SUCCESS`.
- `git status` del firmware muestra los cambios sin commitear del chat.
- La búsqueda de "Botmaker" en `2-proyecto\herramientas\` no imprime nada.
- (Opcional) Pillow instalado, para `crop.py`.
- La placa aparece como `USB-SERIAL CH340 (COMx)` y anotaste el número.
- `reset-loop.ps1` muestra `(2,7)` si todavía no hiciste el Paso 1, o `(3,…)` si ya lo hiciste.
- `3-revision-instalaciones\index.html` se abre y muestra el plan.
- El link de la web privada abre en el celu con tu cuenta de Claude.
- Claude Code abre la carpeta raíz, leyó `CLAUDE.md` y `CONTEXTO.md`, y guardó la memoria.
- (Opcional) `git pull` en el cuaderno funciona con tu cuenta de GitHub.
- **Lo último, cuando la PC nueva ya ande:** borraste `pastiya-SECRETOS-2026-10-27.zip` de la PC vieja (en `C:\Users\Botmaker\Claude\Projects\Pastillero\migracion-2026-10-27\`) y decidiste qué hacer con el `.env` viejo (`C:\Users\Botmaker\Claude\Projects\Pastillero\Pastillero\.env`): borrarlo, o, si la PC vieja no va a quedar bajo tu control, cambiar el token del bot y las claves de Gemini y Groq. Si cambiás alguno, poné el valor nuevo en el `.env` de la PC nueva y levantá de nuevo con `docker compose up -d --build`.

Cuando todo esté tildado, ya podés dejar de usar la PC vieja para este proyecto.

------------------------------------------------------------------------

## 14. Problemas comunes

### 14.1 Instalación

**"No se reconoce el comando" justo después de instalar.** La ventana no se enteró del programa nuevo. Cerrala y abrí una nueva.

**`winget` no se reconoce.** Actualizá "Instalador de aplicación" (App Installer) desde la Microsoft Store, abrí una ventana nueva y probá de nuevo.

**`node --version` dice v20.** Instalá Node 22 LTS o más nuevo desde [https://nodejs.org](https://nodejs.org) y abrí una ventana nueva.

**`docker` dice que no puede conectarse.** Abrí Docker Desktop y esperá a que diga que está corriendo. Si no arranca, mirá las notas de WSL y de virtualización del paso 1.4.

**`pio` no se reconoce.** Es normal: no queda en el PATH. Usá siempre la ruta completa:

``` powershell
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" --version
```

**`python` abre la Microsoft Store.** Usá `py` en vez de `python` en todos los comandos que empiezan con `python`: también en los del paso 7, en el control de secretos del paso 12 y en el que cita `CLAUDE.md`.

**"No se puede cargar el script porque la ejecución está deshabilitada".** Corré el `Unblock-File` del paso 2. Si sigue, agregá `-ExecutionPolicy Bypass` después de `pwsh`. Por ejemplo:

``` powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File "C:\Pastiya\pastiya-migracion\2-proyecto\herramientas\reset-loop.ps1" -Port COM4 -Seconds 8
```

**`npm ci` falla a mitad de camino.** Cerrá VS Code y cualquier programa que use la carpeta, y probá de nuevo.

### 14.2 Backend y bot

**`docker compose ps` muestra `Restarting`.** La app arranca y se cae. Mirá por qué:

``` powershell
docker compose logs app --tail 50
```

Si dice `Configuracion invalida`, abajo lista cada variable con problema. Corregila en el `.env` y levantá de nuevo con `docker compose up -d --build`.

**La base no acepta la contraseña, o la app no se conecta a la base.** Puede ser que `POSTGRES_PASSWORD` tenga una `/` o un `+` (el control del paso 4 lo detecta), o que no coincida con la de `DATABASE_URL`.

- Si todavía no hiciste ningún `docker compose up`: cambiá la contraseña por una en hexadecimal (paso 4, Caso C) en todos los lugares donde va: `POSTGRES_PASSWORD`, `DATABASE_URL` y, si tiene valor, `TEST_DATABASE_URL`.
- Si ya lo hiciste: la base guardó la contraseña del primer arranque, y cambiarla en el `.env` no alcanza. En la PC nueva la base está vacía, así que se puede empezar de cero. **Este comando borra la base local entera**: usalo solo si no guardaste nada en ella (pastilleros de prueba, contactos vinculados). Si tenés dudas, preguntale a Claude antes.

``` powershell
docker compose down -v
```

Después corregí el `.env` (la contraseña en los mismos tres lugares) y levantá de nuevo:

``` powershell
docker compose up -d --build
```

**El bot no contesta, o el log dice que hay conflicto.** Revisá en este orden:

1.  Que la PC vieja no siga usando el mismo token (paso 0), y que no tengas a la vez `npm run dev` y la app de Docker con polling.
2.  Que el `.env` tenga `CHANNEL=telegram` y `TELEGRAM_POLLING=true`.
3.  Que no haya un webhook registrado: con webhook, Telegram no entrega nada por polling.

``` powershell
npm run telegram:webhook -- info
```

Si `"url"` tiene una dirección:

``` powershell
npm run telegram:webhook -- delete
```

4.  Más detalle en `2-proyecto\Pastillero\docs\runbook.md`, sección 10 ("Telegram real") y, si el mensaje llega pero no hay respuesta, sección 12 ("Qué mirar cuando el bot no responde").

**Los audios terminan en "¿me lo escribís?".** Con la app en Docker: fijate que `FFMPEG_CMD` esté vacío en el `.env` y levantá de nuevo con `--build`. Con `npm run dev`: falta ffmpeg en la PC (mirá el paso 5.3). Si sigue, corré `npm run ai:smoke` (paso 5.1): puede ser la clave de Groq.

**El puerto 5432 está ocupado** (otro programa usa Postgres). Cambiá `POSTGRES_PORT` en el `.env`, por ejemplo a `5433`, **y también el puerto adentro de `DATABASE_URL`** (`localhost:5432` pasa a `localhost:5433`). Si `TEST_DATABASE_URL` tiene valor, cambialo ahí también. Lo usan `npm run dev`, `npm run db:deploy` y los scripts. Después, `docker compose up -d --build`.

**El puerto 3000 está ocupado.** Cambiá `PORT` en el `.env`, por ejemplo a `3001`. Desde ahí, usá ese número en todo lo que habla con el backend desde la PC:

``` powershell
curl.exe -s http://localhost:3001/ready
```

``` powershell
npm run sim:web -- --backend http://localhost:3001
```

### 14.3 Placa y puerto serie

**La placa no aparece como COM.** Cable de solo carga, otro puerto USB, o falta el driver (paso 1.8).

**El COM aparece y desaparece.** El USB está flojo. Revisá que no haya un corto entre 5V y GND al mover cables.

**Un script dice que el puerto está en uso o "acceso denegado".** Otro programa tiene el puerto tomado: el monitor de VS Code o de PlatformIO, el IDE de Arduino, o un `pwsh` oculto que dejó `run-audit.ps1` o `run-logger.ps1` (paso 7). Para ver los `pwsh` que están corriendo y qué hace cada uno:

``` powershell
Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" | Select-Object ProcessId, CommandLine
```

Si alguno dice `audit-logger.ps1`, es el registrador. Cortalo con su número (cambiá `12345` por el `ProcessId` que viste). Cortá solo ese, no los otros:

``` powershell
Stop-Process -Id 12345
```

**`boot mode:(2,7)`.** Falta el Paso 1, o quedó estaño o un hilito en D4.

**`boot mode:(1,…)`.** D3 en bajo: un botón apretado o soldado con dos patas del mismo lado.

**`flash-diag.ps1` dice "respaldando el primer MB de la flash".** No encontró el respaldo original en `2-proyecto\respaldo-flash\`. Lo que guarda ahora **no es el original**: es lo que tiene la placa hoy (`bench_diag`). Cortalo con `Ctrl+C` si todavía está en ese paso, y no sigas cargando nada. Después hay que reponer el original: copiá `flash-original-1MB-2026-10-27.bin` desde la PC vieja (`C:\Users\Botmaker\Claude\Projects\Pastillero\respaldo-flash\`) o desde el zip (abrilo con doble clic en el Explorador y arrastrá el archivo) a `2-proyecto\respaldo-flash\`, pisando el que se creó. Para confirmar que quedó el bueno, corré el control de la huella del paso 2 (tiene que decir `True`). Si tenés dudas, pedile ayuda a Claude.

### 14.4 Git

**Git dice "dubious ownership".** Cambiá la ruta por la de la carpeta que nombra el mensaje:

``` powershell
git config --global --add safe.directory "C:/Pastiya/pastiya-migracion/2-proyecto/Pastillero"
```

**Git dice "Filename too long".** Faltó el ajuste de rutas largas del paso 3:

``` powershell
git config --global core.longpaths true
```

**`git status` muestra muchos archivos modificados que no tocaste.** Probablemente son los finales de línea. Fijate que `core.autocrlf` sea `true`, como en la PC vieja (paso 3). Si sigue, no hagas commit: preguntale a Claude.

**`git pull` en el cuaderno pide usuario y contraseña en la terminal.** Git tiene que abrir el navegador para iniciar sesión en GitHub. Si no lo hace, instalá GitHub CLI (paso 1.10), corré `gh auth login` y probá de nuevo.

Archivo: `10-migrar.md`
