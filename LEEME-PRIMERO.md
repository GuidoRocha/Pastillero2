# PastiYa: copia sin secretos

Armada el 3/11/2026 desde C:\Pastillero por el Claude de la PC.

**Empezá por:** `CLAUDE.md`, `CONTEXTO TOTAL\00-EMPEZAR-ACA.md` y `CONTEXTO TOTAL\10-CONTEXTO-TECNICO-PARA-CLAUDE.md`. Después `memoria-claude\MEMORY.md`.

**Sugerencias:** `SUGERENCIAS.md`, en la raíz del repo (antes `C:\Pastillero-compartido\SUGERENCIAS.md`)

## Qué quedó afuera y por qué

| Qué | Por qué |
|---|---|
| `.env`, `.env.pgsuper`, `.env.bak-5434`, zip de secretos | Claves. Las variables están en `.env.example`, sin valores reales |
| `respaldo-servidor\` | Copias de la base real |
| `registros\`, `*.log`, `wifi-config.log` | Registros de uso, red y túnel |
| `.device-sim\` | Secretos de los pastilleros simulados |
| `respaldo-flash\` | Copia del chip original; puede tener datos de red |
| `pastiya-migracion-2026-10-27.zip` | Paquete viejo, con cosas que acá se sacaron |
| `1-contexto\chat\transcript-original.jsonl` | Chat crudo de otra PC. Queda `chat-legible.md` |
| `.git\` | Sin historial. El último commit es de septiembre, así que lo de octubre está igual en estos archivos |
| `node_modules`, `.pio*` | Se regeneran con `npm ci` y PlatformIO |
| `CODIGO-PASTILLERO.txt` | Código real del pastillero. Acá figura uno ficticio |
| `memoria-claude\pastiya-repo-tablet.md` | Nota sobre otro canal. Acá se usa el documento compartido |

Los scripts `.ps1` y `.cmd` están, con `.txt` al final: se leen pero no se corren. La documentación los nombra sin ese `.txt`.

Las rutas de la documentación son las de la PC (C:\Pastillero). Acá son relativas a esta carpeta.
