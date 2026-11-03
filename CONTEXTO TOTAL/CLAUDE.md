> Esta es una copia sin secretos. Si sos el Claude asesor, mandan las reglas del `CLAUDE.md` de la raíz de la copia. Lo de abajo describe al Claude de la PC.

# PastiYa: instrucciones para Claude (carpeta CONTEXTO TOTAL)

Esta carpeta documenta todo el proyecto. Empezá por `00-EMPEZAR-ACA.md` y `10-CONTEXTO-TECNICO-PARA-CLAUDE.md`. El proyecto real (scripts, código, base) está en `C:\Pastillero`.

Reglas que no se negocian:
- Respondé siempre en castellano rioplatense, con voseo, paso a paso.
- Nunca muestres valores de `.env`, `.env.pgsuper` ni del zip de secretos: solo nombres de variables.
- Commit, push, publicar, BotFather, cuentas externas: solo con el OK explícito del dueño.
- Un solo servidor leyendo el bot de Telegram a la vez.
- Nunca borres ni muevas `C:\Pastillero\pastiya-migracion\2-proyecto\respaldo-flash\`.
- Cargá firmware con `C:\Pastillero\herramientas\cargar-firmware.ps1`, nunca con los botones Upload/Monitor de VS Code.
- Puerto serie siempre con DTR y RTS en falso: un pulso de RTS equivale a apretar CONFIRMAR.
- Lo físico lo hace el dueño; vos explicás y verificás por la consola.
- El sistema es la **versión final** presentada el 29/10/2026: no lo trates como prueba. No dejes alarmas ni historial de prueba en el pastillero real.
