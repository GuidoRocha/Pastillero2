# 06 · Operación: prender todo, usar el pastillero desde cualquier red, scripts

Cómo se maneja el sistema día a día. Los scripts de doble clic están en `C:\Pastillero`, una carpeta arriba de esta. Los que ves en esa carpeta llaman a los de `C:\Pastillero\herramientas\`.

## 1 · Cómo está armado

```
   CASA (PC prendida)                                   CUALQUIER LUGAR
 ┌──────────────────────────────┐                     ┌──────────────────────┐
 │ Servidor PastiYa (Node)  :3000│◄──── túnel ────────►│ Pastillero           │
 │ Base de datos PostgreSQL :5432│   Cloudflare        │ (Wi-Fi de ese lugar) │
 │ Bot de Telegram (polling)     │   http://xxx.       └──────────────────────┘
 │ Simulador web          :4100  │   trycloudflare.com
 │ Túnel (cloudflared)           │
 │ "Mantener despierta"          │◄──── internet ─────► Telegram ◄─► celulares
 └──────────────────────────────┘
```

- **El bot** anda desde cualquier celular con Telegram mientras la PC esté prendida y con internet.
- **El pastillero** le habla al servidor:
  - en la misma red de la PC, por la IP local (`http://<IP-de-la-PC>:3000`);
  - **desde cualquier otra red, por el túnel.**
- **Las alarmas suenan siempre**, con o sin internet. Lo que necesita red es:
  - recibir lo que se carga por el bot (como mucho en 1 hora, o al apretar CONFIRMAR);
  - mandar los avisos "Está sonando…", "Listo: tomó…" y "Ojo: no confirmó…".

  Si no hay red, los avisos esperan en una cola de hasta 200 y salen cuando vuelve.

## 2 · Prender todo (en la PC)

1. Doble clic en el icono **"PastiYa"** del escritorio (cápsula azul y blanca). Llama a `C:\Pastillero\Abrir-PastiYa.cmd`, que corre `herramientas\abrir-pastiya.ps1`. Hace todo solo, en este orden:
   - revisa la base de datos (servicio `postgresql-16`); si está apagada, intenta prenderla;
   - abre "PastiYa - mantener la PC despierta";
   - abre "PastiYa - servidor y bot" (puerto 3000) y espera hasta 90 s a que `/ready` responda;
   - abre "PastiYa - simulador web" (puerto 4100);
   - abre el túnel (ventana "PastiYa - tunel a internet") y espera hasta 60 s a que responda por internet;
   - compara la dirección del túnel (`registros\tunel-url.txt`) con la que conoce el pastillero (`registros\pastillero-servidor.txt`). **Si es nueva, te pide enchufar el pastillero por USB**: lo espera hasta 5 minutos (cualquier tecla saltea) y se la pasa;
   - al final abre el simulador en el navegador.
2. Mirá el cartel del final:
   - **"LISTO: todo andando"**: ya está;
   - **"Falta revisar: ..."**: dice qué parte falló; mirá los mensajes de arriba. Si dice "pastillero", la dirección del túnel era nueva y no se le pudo pasar: no estaba por USB, se salteó la espera o falló al pasársela. Enchufalo y volvé a abrir el icono.
3. **Lo que ya está prendido no lo abre dos veces.** Podés usar el icono las veces que quieras: respeta "un solo servidor leyendo el bot".
4. La ventana "PastiYa" del lanzador **la podés cerrar** al final. Las ventanas "PastiYa - ..." quedan minimizadas y **no se cierran**: cerrarlas apaga el bot, el túnel o la orden de no suspenderse. Cada una es su propia consola: cerrar la del lanzador no las apaga.
5. **No cierres la tapa de la notebook** y dejá el cargador enchufado: con la tapa cerrada puede suspenderse igual. La base de datos arranca sola con Windows.

`Iniciar-Pastiya.cmd` hace lo mismo que el icono: quedó para no romper guías viejas.

Probado el 29/10 a las 17:45: con todo apagado, el icono dejó `/ready`, el simulador y un túnel nuevo andando a los 75 s. Como el pastillero no estaba por USB, terminó en "Falta revisar: pastillero", que es lo esperado.

**Para apagar todo:** doble clic en el icono **"PastiYa - apagar"** del escritorio (`Cerrar-PastiYa.cmd`). Pregunta "Apago todo? (S/N)" y cierra servidor y bot, simulador, túnel y "mantener despierta".
- La base de datos queda prendida (es un servicio de Windows).
- El pastillero sigue sonando a horario, pero no recibe lo del bot ni manda avisos hasta que vuelvas a abrir PastiYa. Los avisos esperan en su cola.
- Al volver a abrirlo, el túnel tiene **dirección nueva** y el lanzador te va a pedir el pastillero por USB.

**El bot en Telegram:** se llama **"PastiYa"** (nombre visible, cambiado el 29/10). El usuario sigue siendo **@Pastillero_pruebas_bot**: buscalo así o por el nombre PastiYa. Cambiar el usuario (por ejemplo a uno que termine en "bot", como @PastiYaBot si está libre) se hace solo en BotFather y solo con el OK del dueño; **no está hecho**.

Si se borraron los iconos o estás en una PC nueva, se vuelven a crear con:

```
powershell -NoProfile -ExecutionPolicy Bypass -File C:\Pastillero\herramientas\crear-acceso-directo.ps1
```

## 3 · Usar el pastillero en OTRA red (otra casa, la presentación)

Esto se probó el 28/10: el pastillero real sincronizó con el servidor de la casa a través del túnel.

**En casa, antes de llevarlo (una sola vez, mientras no se apague PastiYa, no se cierre la ventana del túnel y no se reinicie la PC):**
1. Enchufá el pastillero a la PC por USB y abrí el icono **"PastiYa"**. Si la dirección del túnel es nueva, se la pasa solo. Tiene que terminar en **"LISTO: todo andando"**.

   También sirve **`Abrir-Tunel.cmd`** con el pastillero por USB: tiene que decir **"LISTO: el pastillero habló con el servidor"**.
2. Ya podés desenchufarlo. **La PC queda prendida**, con las ventanas abiertas.

**En el otro lugar:**
1. Prendé el pastillero con pilas, o con un cargador USB de celular.
2. **Menú → Wi-Fi → Elegir red:** elegí la red del lugar y escribí la clave con los botones. El paso a paso está en el manual, sección Wi-Fi.
3. Tiene que mostrar **"Wi-Fi conectado!"** y el código. Ya está: sincroniza con tu PC por internet.
4. Para comprobarlo:
   - cargá una pastilla por el bot y apretá **CONFIRMAR** en el pastillero para que sincronice en el momento;
   - o mirá que la pantalla muestre la próxima toma.

**Cosas a saber:**
- **Si la red del lugar pide registrarse en una página**, como en bares y hoteles, el pastillero no puede pasar. Usá el **hotspot de un celular** en 2,4 GHz.
- El pastillero recuerda **una sola red Wi-Fi**: la última que se cargó. Al volver a casa, cargá de nuevo la de casa con **Elegir red**.
- **La dirección del túnel cambia** cada vez que se cierra y se vuelve a abrir: al apagar con "PastiYa - apagar", al cerrar la ventana del túnel o al reiniciar la PC. Entonces abrí el icono **"PastiYa"**: se da cuenta de que la dirección es nueva y **te pide enchufar el pastillero por USB** para pasársela.

  Hasta que se haga eso, el pastillero sigue sonando, pero no sincroniza.

  La dirección actual queda en `C:\Pastillero\registros\tunel-url.txt`; la última que se le pasó al pastillero, en `C:\Pastillero\registros\pastillero-servidor.txt`.
- **Es un túnel gratuito, sin cuenta.** Para no tener que enchufarlo nunca más haría falta un túnel con nombre fijo: cuenta de Cloudflare y dominio propio (cuenta externa, solo con el OK del dueño). **Pendiente.** Para un servicio permanente, ver `08-PRODUCCION-Y-ESCALA.md`: túnel con nombre fijo o servidor en la nube.
- **Después de la presentación** el pastillero probablemente tiene guardado el Wi-Fi del lugar. En casa, cargá de nuevo la red de casa: **Menú → Wi-Fi → Elegir red**, o `Configurar-WiFi-Pastillero.cmd` con el pastillero por USB.

## 4 · Usar el pastillero en la MISMA red que la PC

Si el pastillero y la PC están en la misma red, no hace falta túnel. Con el pastillero por USB, abrí **`Cambiar-Servidor-Pastillero.cmd`**: detecta la IP de la PC y se la pasa.

El túnel también anda en la misma red. Si querés llevarlo y traerlo sin reconfigurar, dejalo con el túnel.

## 5 · Scripts de doble clic

| Script | Qué hace | Necesita |
|---|---|---|
| `Abrir-PastiYa.cmd` (icono **"PastiYa"**) | Prende todo: revisa la base, "mantener despierta", servidor y bot, simulador y túnel. Si la dirección del túnel es nueva, se la pasa al pastillero | Pastillero por USB solo si la dirección del túnel cambió |
| `Cerrar-PastiYa.cmd` (icono **"PastiYa - apagar"**) | Pregunta y apaga servidor y bot, simulador, túnel y "mantener despierta". La base queda prendida | — |
| `Iniciar-Pastiya.cmd` | Lo mismo que `Abrir-PastiYa.cmd` (quedó para no romper guías viejas) | Igual que arriba |
| `Abrir-Tunel.cmd` | Abre el túnel y le pasa la dirección al pastillero | Pastillero por USB, para pasársela |
| `Cambiar-Servidor-Pastillero.cmd` | Le pasa al pastillero la IP local de la PC; con `-Tunel`, la del túnel abierto. Si sale bien, anota la dirección en `registros\pastillero-servidor.txt` (`-SinPausa` no espera Enter; lo usa el lanzador) | Pastillero por USB |
| `Configurar-WiFi-Pastillero.cmd` | Carga una red Wi-Fi en el pastillero escribiendo la clave en la PC | Pastillero por USB |
| `Cargar-Firmware.cmd` | Carga `firmware\pastiya-d1mini.bin` en el pastillero (`-Compilar` compila antes) | Pastillero por USB |
| `Consola-Pastillero.cmd` | Consola del pastillero: `help`, `net`, `time`, `alarm list`… | Pastillero por USB |
| `Respaldar-Base.cmd` | Copia la base en `respaldo-servidor\` | — |
| `Restaurar-Base.cmd` | Restaura el último respaldo (PC nueva) | El mismo `.env` |
| `Guardar-Secretos.cmd` | Zip con `.env` y `.env.pgsuper`. **No compartirlo** | — |
| `herramientas\crear-acceso-directo.ps1` | Vuelve a crear los dos iconos del escritorio (PC nueva, o si se borraron) y genera `herramientas\pastiya.ico`. Se corre con el comando de la sección 2 | — |

Todo lo que necesita "pastillero por USB" lo despierta solo si está dormido: le manda un pulso que equivale a apretar CONFIRMAR.

## 6 · Si algo no anda

| Síntoma | Qué hacer |
|---|---|
| El bot no contesta | ¿Está abierta la ventana "PastiYa - servidor y bot"? Si no, abrí el icono **"PastiYa"**. ¿La PC tiene internet? En Telegram buscalo como **@Pastillero_pruebas_bot** (nombre visible: PastiYa) |
| El pastillero no recibe lo del bot | Apretá CONFIRMAR para forzar la sincronización. ¿Está conectado al Wi-Fi? (en reposo no dice "Hora sin ajustar"). Si estás en otra red: ¿la ventana del túnel sigue abierta y es la misma dirección? Si la dirección cambió, abrí el icono **"PastiYa"** y enchufá el pastillero por USB cuando te lo pida |
| Se reinició la PC | Icono **"PastiYa"**, con el pastillero a mano: como el túnel tiene dirección nueva, te pide enchufarlo por USB |
| Volviste de la presentación y no se conecta | Tiene guardado el Wi-Fi del lugar. Cargá la red de casa: **Menú → Wi-Fi → Elegir red**, o `Configurar-WiFi-Pastillero.cmd` con el pastillero por USB |
| La PC se suspendió | Pasó con la tapa cerrada o sin cargador. Despertala; si las ventanas siguen abiertas, el túnel se mantiene. Si no, reiniciá todo como arriba |
| Avisos tarde | El pastillero sincroniza cada hora. Los avisos de toma salen en el momento si hay red; si no, cuando vuelve |

## 7 · Respaldos

- **Antes de cambios grandes**, y la noche antes de presentar: `Respaldar-Base.cmd`.
- Los secretos (`.env`) definen el acceso al bot, la IA y la base. Si se pierde `DEVICE_SECRET_KEK`, hay que volver a registrar todos los pastilleros. Guardá el zip de `Guardar-Secretos.cmd` en un pendrive.
