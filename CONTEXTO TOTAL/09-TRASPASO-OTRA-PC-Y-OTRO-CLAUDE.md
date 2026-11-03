# PastiYa · Cómo llevar todo a otra PC (y seguir sin este Claude)

Todo el proyecto vive en **`C:\Pastillero`**. Para llevarlo a otra computadora, **copiá la carpeta entera** (pendrive o disco), más el zip de secretos y el respaldo de la base. Este documento dice qué instalar y en qué orden.

> **Para volver a presentarlo usá esta notebook**: ya está todo instalado (ver `CONTEXTO TOTAL\07-PRESENTACION.md`; se presentó y ganó el 29/10/2026).

---

## 1 · Qué hay en la carpeta

| Qué | Para qué |
|---|---|
| `Abrir-PastiYa.cmd` (ícono **"PastiYa"** del escritorio) | Prende todo con un doble clic: revisa la base, "mantener la PC despierta", el servidor y el bot de Telegram, el simulador web y el túnel. Si la dirección del túnel es nueva, pide el pastillero por USB y se la pasa. Termina en "LISTO: todo andando" o "Falta revisar: …" |
| `Cerrar-PastiYa.cmd` (ícono **"PastiYa - apagar"**) | Apaga servidor y bot, simulador, túnel y "mantener despierta" (pregunta antes). La base queda prendida |
| `Iniciar-Pastiya.cmd` | Quedó por las guías viejas: solo llama a `Abrir-PastiYa.cmd` |
| `Abrir-Tunel.cmd` | Publica el servidor en internet (túnel de Cloudflare) y le pasa la dirección al pastillero: así funciona desde cualquier red. El ícono PastiYa ya lo hace solo |
| `herramientas\crear-acceso-directo.ps1` | Vuelve a crear los dos íconos del escritorio (por ejemplo en una PC nueva) y genera `herramientas\pastiya.ico` |
| `Cambiar-Servidor-Pastillero.cmd` | Le pasa al pastillero (por USB) la dirección de esta PC en la red actual |
| `Configurar-WiFi-Pastillero.cmd` | Carga el Wi-Fi en el pastillero por USB (también se puede desde su menú) |
| `Cargar-Firmware.cmd` | Carga en el pastillero el firmware de la carpeta `firmware` |
| `Consola-Pastillero.cmd` | Consola del pastillero por USB (diagnóstico; `help` lista los comandos) |
| `Respaldar-Base.cmd` / `Restaurar-Base.cmd` | Copia de la base de datos del servidor / la vuelve a cargar en otra PC |
| `Guardar-Secretos.cmd` | Guarda las claves del servidor (`.env`) en un zip aparte |
| `firmware\pastiya-d1mini.bin` | El firmware final, listo para cargar |
| `respaldo-servidor\` | Respaldos de la base de datos |
| `pastiya-SECRETOS-2026-10-28.zip` | **Las claves** (bot, IA, base). Nunca lo compartas ni lo subas a internet |
| `CONTEXTO TOTAL\03-MANUAL-DE-USUARIO.html` | Manual de usuario (abrir con el navegador; se imprime) |
| `CONTEXTO TOTAL\07-PRESENTACION.md` | Checklist para presentar |
| `CONTEXTO TOTAL\10-CONTEXTO-TECNICO-PARA-CLAUDE.md` | Todo el contexto técnico, para pasárselo a otro Claude u otra persona |
| `CONTEXTO TOTAL\historia\` | Historia de problemas y pedidos, con su estado |
| `pastiya-migracion\2-proyecto\Pastillero\` | Código del **servidor** (Node + PostgreSQL + bot) |
| `pastiya-migracion\2-proyecto\PastilleroFirmware\` | Código del **firmware** del pastillero |
| `pastiya-migracion\2-proyecto\respaldo-flash\` | Respaldo original de la placa. **No borrar ni mover** |
| `pastiya-migracion\1-contexto\` | Documentos del traspaso del 27/10: **en parte viejos** (ver `CONTEXTO TOTAL\10-CONTEXTO-TECNICO-PARA-CLAUDE.md`) |

---

## 2 · Antes de copiar (en esta PC)

1. Doble clic en **`Respaldar-Base.cmd`**. Deja un `.dump` nuevo en `respaldo-servidor`.
2. Doble clic en **`Guardar-Secretos.cmd`**. Actualiza el zip de secretos.
3. Doble clic en el ícono **"PastiYa - apagar"** (`Cerrar-PastiYa.cmd`) y contestá **S**, para que el servidor quede apagado: **el bot solo puede tener un servidor a la vez**.
4. Copiá `C:\Pastillero` completo. Para aliviar la copia podés dejar afuera estas carpetas, que se regeneran:
   - `node_modules` del servidor;
   - las `.pio*` del firmware.

## 3 · En la PC nueva (Windows 10/11)

Instalá, en una terminal de PowerShell:

```powershell
winget install OpenJS.NodeJS.LTS
winget install PostgreSQL.PostgreSQL.16
winget install Gyan.FFmpeg
winget install Python.Python.3.13
winget install Cloudflare.cloudflared
```

`cloudflared` hace falta para el túnel: sin él, el ícono "PastiYa" termina en "Falta revisar: tunel" y no le pasa la dirección al pastillero.

Después **cerrá y volvé a abrir la terminal** para que tome los programas nuevos.

1. **Carpeta.** Copiá la carpeta a `C:\Pastillero`. Si la ponés en otra ruta, todo sigue andando: los scripts usan rutas relativas.
2. **Secretos.** Descomprimí `pastiya-SECRETOS-….zip` dentro de `C:\Pastillero\pastiya-migracion\2-proyecto\Pastillero\`. Quedan `.env` y `.env.pgsuper`.
3. **Base de datos.** Creá el usuario y las bases. La clave del usuario `pastillero` es la de `POSTGRES_PASSWORD` en el `.env`:
   ```powershell
   & 'C:\Program Files\PostgreSQL\16\bin\psql.exe' -U postgres -c "CREATE USER pastillero WITH PASSWORD 'LA_CLAVE_DEL_ENV' CREATEDB;"
   & 'C:\Program Files\PostgreSQL\16\bin\psql.exe' -U postgres -c "CREATE DATABASE pastillero OWNER pastillero;"
   & 'C:\Program Files\PostgreSQL\16\bin\psql.exe' -U postgres -c "CREATE DATABASE pastillero_test OWNER pastillero;"
   ```
   La clave de `postgres` es la que elegiste al instalar PostgreSQL.
4. **Servidor:**
   ```powershell
   cd C:\Pastillero\pastiya-migracion\2-proyecto\Pastillero
   npm ci
   npm run db:generate
   npm run db:deploy
   ```
5. **Datos.** Doble clic en **`Restaurar-Base.cmd`** y escribí `SI` cuando lo pida. Así vuelven tu pastillero registrado, los vínculos de Telegram y las alarmas.
   - Hace falta **el mismo `.env`**: si cambia `DEVICE_SECRET_KEK`, los pastilleros registrados dejan de poder conectarse.
6. **Red.** En Windows, poné la red Wi-Fi en **Privada**. Si aparece el Firewall preguntando por Node.js, tocá **Permitir**.
7. **Íconos del escritorio.** En PowerShell:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Pastillero\herramientas\crear-acceso-directo.ps1
   ```
   Si la carpeta está en otra ruta, cambiá `C:\Pastillero` por esa ruta en el comando.
   Aparecen **"PastiYa"** y **"PastiYa - apagar"**.
8. Con el pastillero por USB, doble clic en el ícono **"PastiYa"**. La dirección del túnel va a ser nueva: se la pasa al pastillero solo, y el pastillero apunta a la PC nueva. Esperá **"LISTO: todo andando"**.
   - Si preferís que use la red local (pastillero y PC en la misma red), después abrí **`Cambiar-Servidor-Pastillero.cmd`** con el pastillero por USB.

**Prueba rápida:** abrí http://127.0.0.1:3000/health en el navegador. Tiene que responder. Después escribile **hola** al bot: se llama **PastiYa** y en Telegram se busca como **@Pastillero_pruebas_bot**.

### Para tocar el firmware en la PC nueva (opcional)

Solo hace falta si vas a **cambiar** el código del pastillero. Para cargar el firmware listo alcanza con `Cargar-Firmware.cmd`, pero si en esa PC no está PlatformIO, antes instalá esptool:

```powershell
py -m pip install esptool pyserial
```

Para compilar:
- Instalá PlatformIO: `py -m pip install platformio`. También sirve la extensión de VS Code.
- Para las pruebas en la PC, instalá un compilador: `winget install BrechtSanders.WinLibs.POSIX.UCRT`.
- Compilá y cargá con `Cargar-Firmware.cmd -Compilar`.
- Pruebas: `pio test -d pastiya-migracion\2-proyecto\PastilleroFirmware -e native` (191 pruebas).

**No uses los botones Upload/Monitor de la extensión de VS Code.** Con el cableado de esta placa (D0 a RST), la carga normal no es confiable: los scripts usan el comando `flash` del firmware.

---

## 4 · Si no tenés acceso a este Claude

### Opción A · Claude Code (paga)

Es lo mismo que veníamos usando: puede ejecutar comandos, cargar el firmware y leer la consola.

1. Instalalo y abrí **la carpeta `C:\Pastillero`**.
2. Va a leer `CLAUDE.md`, que lo manda a `CONTEXTO TOTAL\10-CONTEXTO-TECNICO-PARA-CLAUDE.md`.
3. Pedile en castellano lo que necesites.

### Opción B · Claude gratis (claude.ai)

No puede ejecutar nada en tu PC, pero te guía paso a paso:

1. Abrí un chat nuevo en claude.ai.
2. Adjuntá **`CONTEXTO TOTAL\10-CONTEXTO-TECNICO-PARA-CLAUDE.md`**. Si la pregunta es de un tema puntual, adjuntá también ese archivo: por ejemplo `CONTEXTO TOTAL\09-TRASPASO-OTRA-PC-Y-OTRO-CLAUDE.md`, el manual o un error copiado.
3. Escribí algo como: *"Este es mi proyecto PastiYa. Ayudame con [lo que necesites]. Respondeme en castellano rioplatense y paso a paso."*
4. Hacé vos los pasos. Casi todo tiene un `.cmd` de doble clic, así que no hace falta saber programar.

> **Nunca le pegues a ningún chat el contenido del `.env` ni del zip de secretos.** Tienen las claves del bot y de la IA.
