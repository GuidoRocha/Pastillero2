# 08 · Producción y escala: qué cambiar para fabricar muchos y darlo como servicio

> **Estado real al 28/10/2026, con el lanzador y el nombre del bot del 29/10/2026.** Hay **una sola unidad**: el pastillero **PB-TKW37M**, armado a mano sobre un Wemos D1 mini **clon**. El servidor corre en la notebook del dueño (Node + PostgreSQL nativo, sin Docker) y el bot de Telegram se llama **PastiYa** (usuario **@Pastillero_pruebas_bot**), en modo *polling*. Es la **versión final**, presentada (y ganadora) el 29/10/2026. Todo lo que sigue es **lo que falta** para pasar de esta unidad a muchas, y de "una notebook en casa" a un servicio de verdad.
>
> Los documentos de `pastiya-migracion\2-proyecto\analisis\` y `pastiya-migracion\1-contexto\` se usan acá **solo como antecedente**: tienen partes viejas (CONFIRMAR en D3, LED en D4, divisor de 27k, deep sleep, DS3231, Docker). Cuando algo sale de ahí, se aclara.
>
> Cuando un dato no está medido ni verificado, dice **(a verificar)**. Los precios son orientativos: hay que cotizarlos.

---

## 0 · En una página

| Prioridad | Qué | Por qué | ¿Decide el dueño? |
|---|---|---|---|
| **P0** | **Que el pastillero llegue al servidor desde cualquier red** (sección 1) | Hoy anda desde cualquier Wi-Fi con el **túnel rápido** de Cloudflare (verificado el 28/10), pero con la notebook de casa prendida y una dirección que **cambia** en cada reinicio. Para producción hace falta una dirección fija | **Sí**: router, cuenta de DuckDNS/Cloudflare o de la nube |
| **P0** | Servidor en la nube con dominio y HTTPS, bot por *webhook* | La notebook se apaga, se suspende o se reinicia con Windows Update | **Sí**: cuenta y tarjeta |
| **P0** | Plan pago de Gemini antes de tener usuarios reales | En el plan gratis Google puede usar lo que se manda (ADR 0024 del servidor) | **Sí** |
| **P0** | Revisión legal: Ley 25.326 (datos de salud), consentimiento y aviso médico | Los horarios de medicación son datos sensibles | **Sí** (abogado) |
| **P1** | Placa original o PCB propia, reloj DS3231, buzzer con transistor, un LED por casilla, diseño de energía | El clon tiene la radio mal calibrada (corregida por firmware) y el portal del celular no le anda con el Samsung S23 FE | Sí (compras) |
| **P1** | Provisionado de fábrica, etiqueta con el código, banco de prueba (*jig*) | Hoy cada pastillero se da de alta a mano por la consola | No |
| **P1** | Actualizaciones por Wi-Fi (OTA) y registro de fallas en campo | Sin OTA, cada arreglo exige el cable USB | No |
| **P2** | TLS en el pastillero (mejor con ESP32-C3), WhatsApp Business, alta de Wi-Fi por Bluetooth, caja inyectada | Para escala y privacidad completa | Sí |

---

## 1 · Usar el pastillero desde cualquier red (lo más urgente)

### 1.1 Cómo es hoy

```
        CASA (misma Wi-Fi)                                  INTERNET
 +-------------------+     HTTP plano      +--------------------------+       +-----------+
 |  Pastillero       | ------------------> |  Notebook <IP-de-la-PC>   | <---> | Telegram  |
 |  PB-TKW37M        |  :3000, firmado     |  servidor Node :3000     |polling| (el bot)  |
 |  (ESP8266, sin TLS)|  con HMAC-SHA256   |  PostgreSQL :5432        |       +-----------+
 +-------------------+                     +--------------------------+       +-----------+
                                                       \---------------------> | Gemini /  |
                                                                               | Groq (IA) |
                                                                               +-----------+
```

- En la red de casa, el pastillero usa `server http://<IP-de-la-PC>:3000`: una **IP privada**. Solo existe dentro de la red de la casa. Desde otra red se usa el **túnel rápido** (1.6), que ya está armado y probado.
- El firmware solo habla **HTTP plano** (no `https://`). Lo dice el propio código: `server http://host[:puerto] (sin https ni path)`. Acepta un **nombre** de hasta 63 caracteres en vez de una IP (`src/core/device_api.h`). El 28/10 resolvió por DNS en la placa el nombre del túnel (`<xxx>.trycloudflare.com`) y habló con el servidor: **verificado**.
- Cada pedido va **firmado con HMAC-SHA256**, con hora y un número de un solo uso (*nonce*). Por eso nadie puede hacerse pasar por el pastillero ni repetir un pedido viejo. Pero el contenido **viaja sin cifrar**: nombres de pastillas y horarios se pueden leer en el camino.
- El bot **no depende de la red del pastillero**: la notebook le pregunta a Telegram por internet (*polling*). Mientras la notebook esté prendida y con internet, el bot contesta desde cualquier lugar.

### 1.2 Qué pasa si llevás el pastillero a otra red sin cambiar nada

| Qué | ¿Anda? |
|---|---|
| Que suene a la hora | **Sí.** Es autónomo: tiene sus alarmas guardadas |
| La hora | Sí, si la red nueva tiene internet: la toma por NTP al conectarse y cada 6 h |
| Confirmar con el botón y ver el historial en el pastillero | Sí |
| Avisos al cuidador ("la tomó" / "NO la tomó") | **No.** Los eventos quedan en la cola de la flash y salen cuando vuelva a llegar al servidor |
| Alarmas nuevas cargadas por el bot | **No le llegan** hasta que vuelva a ver al servidor |
| Lo que ve el cuidador | A los **10 min** de una toma sin noticias, el servidor manda "sin noticias del pastillero" (como mucho uno cada 6 h). A las **3 h** sin contacto (`3 × SYNC_INTERVAL_MIN` de 60 min) avisa que está **sin conexión** |

### 1.3 Paso común a todas las opciones: la Wi-Fi del lugar nuevo

1. En el pastillero: **DÍA + HORA 3 s** → **Wi-Fi** → **Elegir red**. Buscá la red y escribí la clave con los botones (DÍA + HORA 2 s abre Probar / Borrar letra / Seguir / Salir). La red se guarda solo si conecta, y al conectar muestra el código del pastillero.
2. Alternativa con una PC al lado: `Configurar-WiFi-Pastillero.cmd` por USB.
3. **Desde celular** (la red "PastiYa"): desde el arreglo de la radio anda con la PC y la tablet (8 de 8 intentos con la PC). Solo falla con el **Samsung S23 FE**: con ese, usá **Elegir red** (PROBLEMAS #32 y #33).

Después hace falta que el pastillero apunte a una dirección que exista desde **cualquier** internet. Para eso están estas cuatro opciones. Hoy está armada y probada la **opción 2 en su variante rápida** (1.6).

### 1.4 Las cuatro opciones, comparadas

| # | Opción | Costo | Tiempo de puesta | Necesita la notebook prendida | Privacidad del pastillero | Para producción |
|---|---|---|---|---|---|---|
| 1 | Abrir un puerto en el router de casa + DNS dinámico | Gratis | ~30-60 min | **Sí** | Sin cifrar (con firma) | No |
| 2 | Túnel de Cloudflare que acepta HTTP plano (rápido, sin cuenta; o con nombre y dominio propio) | Gratis (rápido) o el dominio | **Rápido: ya armado y verificado** (lo abre el ícono **PastiYa**; también `Abrir-Tunel.cmd`). Con nombre: ~30-60 min | **Sí** | Sin cifrar hasta Cloudflare | No |
| 3 | **Servidor en una máquina en la nube** con IP pública y dominio | ~US$ 13-30/mes (a verificar) | Medio día | **No** | Sin cifrar (con firma) hasta el servidor | **Sí (recomendada)** |
| 4 | Agregar TLS (HTTPS) al firmware | Horas de desarrollo | Días | Depende de 1-3 | **Cifrado** | Sí, pero mejor con otra placa |

Las opciones 1 y 2 sirven con la notebook prendida en casa y el pastillero en otra red. La 2 rápida **ya anda** (es la que sirve para la presentación u otra casa); su contra es que la dirección cambia en cada reinicio. La 3 es la de verdad. La 4 se suma a cualquiera de las otras; no las reemplaza.

### 1.5 Opción 1 · Puerto abierto en el router + DNS dinámico

**Idea:** el router de casa reenvía lo que llega a su IP pública, en un puerto, a la notebook. Un nombre gratuito (DuckDNS) sigue a la IP pública aunque cambie.

**Antes de empezar, el bloqueo más común: CGNAT.** Muchos proveedores en Argentina no le dan al router una IP pública propia (a verificar con tu proveedor). Cómo saberlo:
1. Entrá a la página del router (suele ser http://192.168.0.1) y mirá la "IP WAN" o "IP de internet".
2. En el celular **con la Wi-Fi de casa**, buscá en Google "cuál es mi IP".
3. Si son **iguales**, seguí. Si son distintas, o la del router empieza con `100.64` a `100.127`, `10.` o `192.168.`, **hay CGNAT** y esta opción no anda: pasá a la 2 o la 3 (o pedile al proveedor una IP pública).

**Pasos:**
1. **IP fija para la notebook.** En el router, "Reserva DHCP": que la notebook reciba siempre `<IP-de-la-PC>`.
2. **Reenvío de puerto.** En el router, "Port forwarding" / "Servidor virtual": puerto externo **3000** TCP → `<IP-de-la-PC>`, puerto **3000**.
   - Si tu proveedor bloquea ese puerto, usá otro externo (por ejemplo 8080 → 3000).
3. **Nombre.** Creá una cuenta en duckdns.org (con Google o similar) y un subdominio, por ejemplo `pastiya-xxx.duckdns.org`. Instalá su actualizador para Windows (o una tarea programada), así el nombre sigue a la IP si cambia. **Cuenta nueva: decisión del dueño.**
4. **Probalo desde afuera.** En el celular **con datos móviles (sin Wi-Fi)**, abrí `http://pastiya-xxx.duckdns.org:3000/health`. Tiene que responder.
5. **Apuntá el pastillero** (por USB):
   - con puerto 3000: `Cambiar-Servidor-Pastillero.cmd -Ip pastiya-xxx.duckdns.org`. El script arma `http://<lo que le pases>:3000`;
   - con otro puerto: `Consola-Pastillero.cmd` y escribí `server http://pastiya-xxx.duckdns.org:8080`, después `sync`.
6. **Probá en la red nueva:** en la consola, `net` tiene que mostrar el último sync con HTTP 200.

**Cuidados:**
- **Lo que queda expuesto.** Así se abre a internet **todo** el servidor por HTTP plano, no solo la parte del pastillero. Si `ADMIN_TOKEN` está definido (el simulador web lo necesita, así que probablemente sí), el panel `/admin` queda accesible y su token viajaría sin cifrar si alguien lo usa desde afuera. **No uses `/admin` desde afuera.** Para filtrar, poné adelante un Caddy en la notebook que solo deje pasar lo del pastillero:
  ```
  :8080 {
      @device path /api/v1/devices/* /health
      handle @device {
          reverse_proxy 127.0.0.1:3000
      }
      handle {
          respond 404
      }
  }
  ```
  y reenviá el puerto externo a **8080**, no a 3000 (y permití Caddy en el Firewall). Caddy no está instalado hoy: **(a verificar)**.
- **De vuelta en casa.** Si el pastillero usa el nombre público estando en la misma red que la notebook, algunos routers no saben "darse la vuelta" (*NAT loopback*) y falla **(a verificar con tu router)**. En ese caso, en casa volvé a la IP con `Cambiar-Servidor-Pastillero.cmd` sin parámetros.
- **La notebook.** Tiene que estar **enchufada, sin suspenderse** (la ventana "PastiYa - mantener la PC despierta" que abre el ícono **PastiYa**; cerrar la tapa igual puede suspenderla) y con el servidor abierto. Si Windows Update la reinicia, el servidor queda apagado hasta que alguien abra el ícono **PastiYa** (`Abrir-PastiYa.cmd`; hoy no arranca solo: **a verificar**).

### 1.6 Opción 2 · Un túnel que acepte HTTP plano

**Idea:** un programa en la notebook (`cloudflared`) abre una conexión **saliente** hacia Cloudflare, y Cloudflare publica un nombre. No hace falta tocar el router y **anda aunque haya CGNAT**.

**La duda era:** los túneles de Cloudflare están pensados para HTTPS, y el pastillero solo habla HTTP. **Probado el 28/10:** el túnel rápido atiende `http://` plano con 200 y sin redirigir a `https://`.

| Variante | Qué da | ¿Le sirve al pastillero? |
|---|---|---|
| **Túnel rápido** (`cloudflared tunnel --url http://localhost:3000`, sin cuenta) | Un nombre al azar `<xxx>.trycloudflare.com` **que cambia cada vez que se reinicia** cloudflared o la PC | **Sí: armado y verificado el 28/10 con el pastillero real** (ver abajo). Contra: cuando cambia el nombre, hay que pasárselo de nuevo al pastillero por USB (el ícono **PastiYa** lo pide solo). Sirve para la presentación u otra casa; no para producción |
| **Túnel con nombre** + dominio propio en Cloudflare | Un nombre fijo, por ejemplo `pastiya.tudominio.com` | Sí, si para ese nombre se **apaga "Always Use HTTPS"** y no se activa HSTS: el borde de Cloudflare atiende HTTP en el puerto 80 y lo pasa por el túnel. Pide **dominio (se paga, unos US$ 3-15 por año según la terminación, a verificar) y cuenta de Cloudflare: decisión del dueño** |
| Túneles TCP (Cloudflare Access/Spectrum, otros) | Un puerto TCP | Cloudflare pide un programa del otro lado: el ESP8266 no lo puede correr. Otros servicios con TCP (ngrok, playit.gg) **(a verificar** condiciones y si piden tarjeta) |

**Cómo está armado hoy (túnel rápido):**
1. `cloudflared` está instalado en `C:\Program Files (x86)\cloudflared\cloudflared.exe`.
2. **Lo normal:** doble clic en el ícono **"PastiYa"** del escritorio (`C:\Pastillero\Abrir-PastiYa.cmd` → `herramientas\abrir-pastiya.ps1`). Prende el servidor y llama a `herramientas\abrir-tunel.ps1`, que abre el túnel hacia `http://localhost:3000` en una ventana aparte minimizada ("PastiYa - tunel a internet") y guarda la dirección en `registros\tunel-url.txt` (log en `registros\tunel.log`). Después la compara con la que conoce el pastillero (`registros\pastillero-servidor.txt`): si es nueva, pide enchufar el pastillero por USB (lo espera 5 minutos; cualquier tecla saltea) y le pasa `server http://<xxx>.trycloudflare.com` con `herramientas\cambiar-servidor.ps1 -Url … -SinPausa`. Ese script, cuando sale bien, anota la dirección en `registros\pastillero-servidor.txt` (también acepta `-Tunel`).
   - `C:\Pastillero\Abrir-Tunel.cmd` sigue andando: corre `abrir-tunel.ps1 -Pastillero` (abre el túnel y se lo pasa al pastillero por USB).
3. **Verificado:** el pastillero real registró `POST /sync -> 200` y `POST /events -> 200` por `http://xxx.trycloudflare.com`, con ~200-300 ms por pedido.
4. **Límites:** la dirección **cambia** cada vez que se cierra y se vuelve a abrir el túnel: "PastiYa - apagar", cerrar la ventana del túnel o reiniciar la PC (hay que volver a pasársela al pastillero por USB; el ícono PastiYa lo pide solo); solo se publica el puerto **3000** (el simulador del 4100 no); la PC de casa tiene que quedar prendida con el servidor y el túnel. El bot de Telegram anda desde cualquier lado igual.
5. Lo mismo que en la opción 1: por el túnel queda expuesto **todo** el servidor por HTTP plano, `/admin` incluido (con `ADMIN_TOKEN`). **No uses `/admin` desde afuera.**

**Pasos (túnel con nombre):**
1. Comprá un dominio (o usá uno que tengas) y pasalo a Cloudflare (plan gratuito).
2. En el panel: Zero Trust → Networks → Tunnels → crear túnel → hostname `pastiya.tudominio.com` hacia `http://localhost:3000`.
3. En la notebook: instalá `cloudflared` para Windows y registralo como servicio con el token que da el panel (`cloudflared service install <token>`). Así arranca solo con Windows.
   - El repo ya trae este túnel en `docker-compose.yml` (perfil `tunnel`, variable `CLOUDFLARE_TUNNEL_TOKEN`), pero hoy **no se usa Docker**: por eso, el servicio de Windows.
4. En Cloudflare, para ese nombre: **"Always Use HTTPS" apagado**. Si querés, una regla que solo deje pasar `/api/v1/devices/*` y `/health` por HTTP.
5. Probá desde el celular con datos: `http://pastiya.tudominio.com/health`.
6. Pastillero: `server http://pastiya.tudominio.com` (sin puerto: va al 80) y `sync`.
7. **De yapa:** con ese nombre por HTTPS, el bot puede pasar a *webhook* (sección 4.2).

### 1.7 Opción 3 · El servidor en la nube (recomendada para producción)

**Idea:** el servidor se muda a una máquina alquilada que está siempre prendida y tiene IP pública y nombre. La notebook se puede apagar.

**Qué ya existe en el repo:** `Dockerfile`, `docker-compose.yml` (app + PostgreSQL 16), `docs/runbook.md` §5 (despliegue con túnel) y §16 (migrar a un VPS), `scripts/backup.sh` y `scripts/restore.sh` (respaldo cifrado con `age`).

**Costos de referencia** (del análisis viejo `analisis/05-despliegue-aws.md`, precios de lista aproximados, **a verificar**):

| Dónde | Costo aproximado por mes |
|---|---|
| AWS Lightsail, 2 GB | ~US$ 13-14 |
| AWS EC2 t4g.small + disco + IP fija (us-east-1) | ~US$ 18-19 |
| La misma EC2 en São Paulo (sa-east-1) | ~US$ 27-29 |
| Contenedores administrados (ECS + RDS + balanceador) | ~US$ 60-75 (demasiado para empezar) |

Cualquier VPS con Linux y Docker sirve igual.

**Pasos:**
1. **Decisión del dueño:** proveedor, cuenta con tarjeta (con aviso de presupuesto) y nombre: dominio propio (lo más sólido) o DuckDNS (gratis).
   - **Elegí el nombre definitivo desde el principio:** queda guardado en cada pastillero, y cambiarlo después obliga a reconfigurarlos uno por uno.
2. Máquina con Ubuntu, Docker y el plugin compose, `git` y `age`. Abrí **solo** los puertos 80 y 443 (nunca 3000 ni 5432).
3. Copiá el código y armá el `.env` desde `.env.example` con `NODE_ENV=production`, `PUBLIC_BASE_URL=https://<nombre>`, `ADMIN_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_POLLING=false` y **el mismo `DEVICE_SECRET_KEK`** que la notebook. Con otra clave, PB-TKW37M deja de poder entrar (401).
4. Sumá **Caddy** al compose, con HTTPS para todo y una puerta HTTP solo para el pastillero (idea del análisis `05-despliegue-aws.md` §8.4):
   ```
   <nombre> {
       reverse_proxy app:3000
   }
   http://<nombre> {
       @device path /api/v1/devices/* /health
       handle @device {
           reverse_proxy app:3000
       }
       handle {
           redir https://{host}{uri} 308
       }
   }
   ```
   El proxy **no puede cambiar el path ni el cuerpo**: la firma HMAC los cubre.
5. **Datos:** en la notebook, `Respaldar-Base.cmd`; en la nube, restaurá ese respaldo. Que el `.dump` de la notebook entre directo con `pg_restore` está **(a verificar)**.
6. **Un solo servidor por bot:** cerrá el de la notebook **antes** de prender el de la nube. Después, `npm run telegram:webhook -- set` (sección 4.2).
7. Pastillero, por USB: `server http://<nombre>` y `sync`. Desde ahí anda en **cualquier** Wi-Fi con internet, también en casa.
8. Programá el respaldo diario (`scripts/backup.sh`, con la clave privada de `age` **fuera** del servidor) y un monitor externo de `https://<nombre>/ready` (sección 4.4).

### 1.8 Opción 4 · TLS (HTTPS) en el firmware

**Qué se gana:** se cifra todo el camino y el pastillero comprueba que habla con el servidor verdadero. La respuesta del servidor también quedaría protegida: hoy no va firmada.

**Por qué es difícil en esta placa:**
- **Memoria medida:** con la Wi-Fi conectada quedan **18.544 bytes libres**, con un bloque mayor de ~18.100 bytes (`C:\Pastillero\wifi-config.log`).
- Una conexión TLS con BearSSL, la librería del ESP8266, pide un búfer de recepción de ~16 KB más el de envío y el estado de la sesión: en total, unos 20-25 KB según el análisis viejo (inferencia, **a verificar**). **No entra** junto con lo que ya usa el firmware.
- El truco de achicar los búferes (MFLN, 512-4096 bytes) necesita que el servidor lo acepte, y Caddy (Go) no lo negociaría (inferencia del análisis `07-critico-cruce.md`, **a verificar**).
- También necesita la hora para validar el certificado. Eso ya está resuelto con NTP.
- Hay que guardar en el firmware el certificado raíz (o la huella del servidor) y renovarlo antes de que venza: **OTA** pasa a ser obligatorio (sección 3.2).

**Conclusión:** en el ESP8266 sería mucho trabajo, con riesgo de quedarse sin memoria. Lo razonable es hacer **TLS en la próxima placa (ESP32-C3, con mucha más RAM)** y mientras tanto usar la opción 3 con HTTP firmado. El servidor no cambia: el mismo Caddy ya atiende HTTPS en el 443.

### 1.9 Qué conviene y qué tiene que decidir el dueño

| Situación | Qué hacer |
|---|---|
| Presentación, notebook al lado | Notebook y pastillero en la **misma red** (también sirve el hotspot de un celular). Después, `Cambiar-Servidor-Pastillero.cmd` por USB. Sin cuentas nuevas. También anda con el túnel rápido |
| Notebook prendida en casa, pastillero en otra red (otra casa, la presentación) | **Opción 2 rápida, ya armada:** ícono **PastiYa** (o `Abrir-Tunel.cmd`) con el pastillero por USB. Sin cuentas. Si se reinicia la PC o cloudflared, la dirección cambia: el ícono PastiYa pide el pastillero por USB y se la pasa |
| Lo mismo, con una **dirección fija** (sin reconfigurar por USB), router **sin** CGNAT | **Opción 1.** Decide: entrar al router y crear la cuenta de DuckDNS |
| Lo mismo, pero **con** CGNAT | **Opción 2** con dominio propio. Decide: dominio y cuenta de Cloudflare |
| Usuarios reales, varios pastilleros | **Opción 3.** Decide: proveedor de nube, tarjeta y nombre definitivo |
| Privacidad completa | Opción 3 + **opción 4** en la placa nueva |

> Hoy está armado y probado solo el **túnel rápido** (sin cuenta). El puerto abierto, el túnel con nombre y la nube no están configurados. Claude no crea cuentas, ni toca el router, ni publica nada sin el OK explícito del dueño.

### 1.10 Lista para "me voy y dejo la notebook prendida"

1. Notebook con el **cargador enchufado** y la tapa abierta. El ícono **"PastiYa"** abre la ventana **"PastiYa - mantener la PC despierta"** (`herramientas\mantener-despierta.ps1`, usa `SetThreadExecutionState`; no cambia ninguna opción de Windows): no la cierres. Cerrar la tapa igual puede suspenderla.
2. Doble clic en el ícono **"PastiYa"** (`Abrir-PastiYa.cmd`; `Iniciar-Pastiya.cmd` hace lo mismo). Tiene que terminar en **"LISTO: todo andando"**. Las ventanas "PastiYa - …" quedan minimizadas: no las cierres (la ventana "PastiYa" del lanzador sí).
3. Le escribís **hola** al bot (**PastiYa**, @Pastillero_pruebas_bot) y contesta.
4. Si el pastillero se va a otra red: **antes de llevártelo**, tenelo por USB cuando abras el ícono PastiYa (si la dirección del túnel es nueva, le pasa `server http://<xxx>.trycloudflare.com` y prueba un `sync`). En la red nueva, Wi-Fi con **Elegir red** y `net` → HTTP 200. Dejá abierta la ventana "PastiYa - tunel a internet".
5. Si la PC o cloudflared se reinician (o usás "PastiYa - apagar"), la dirección del túnel **cambia**: al volver a abrir el ícono PastiYa te pide el pastillero **por USB** y se la pasa.
6. Sin túnel (ni opciones 1 o 3), el pastillero en otra red **suena igual**, pero los avisos no salen hasta que vuelva a ver al servidor (1.2).

---

## 2 · Hardware (A): de la unidad soldada a mano a un producto

### 2.1 Hoy contra producción

| Pieza | Hoy (PB-TKW37M) | Para producir |
|---|---|---|
| Placa | Wemos D1 mini **clon** (CH340). Radio mal calibrada, corregida con `RF_PRE_INIT()`; desde ese arreglo el portal del celular anda con PC y tablet (8 de 8 con la PC), solo falla con el Samsung S23 FE (se usa **Elegir red**) | **LOLIN D1 mini original** (v3/v4) para una serie corta, o **módulo ESP-12F / ESP32-C3 en PCB propia** |
| Reloj | Sin reloj externo. NTP al conectar y cada 6 h; deriva medida ±0,15 % (~2-3 min/día). Un corte de energía borra la hora | **DS3231** (±2 ppm) con pila, o seguir con NTP (2.3) |
| Despertar | Light sleep en tramos de 60 s (el deep sleep cuelga esta placa) | Deep sleep o *power latch* (2.6) |
| Buzzer | Activo, **directo al pin D5** (3,3 V, en ráfagas). Pitido corto al prender | **Transistor NPN** (2N2222 / BC337, 1 kΩ en la base) alimentado a **5 V** o desde las pilas: suena más fuerte y sin pitido al arrancar (inferencia) |
| LEDs | Un RGB de cátodo común; el rojo está muerto. Verde en D3, azul en D4 | **Un LED por casilla**: diseño de la spec del firmware, un expansor PCF8574 con 7 LEDs de día + 1 de "noche" (14 casillas) |
| Pantalla | LCD 16x2 I2C (PCF8574 en 0x27), apagada con un 2N2222A en D8; pull-ups del bus a 5 V (riesgo bajo, PROBLEMAS #11) | Igual o una de menor consumo; bus I2C a 3,3 V |
| Botones | CONFIRMAR en RST (es un reset), DÍA en D6, HORA en D7 | Botón CONFIRMAR **grande** (tipo arcade de 30 mm, como pide la spec) y que sea una entrada normal, no un reset |
| Pilas | Divisor 100k/47k a A0, ~10,75 mV por cuenta, **sin calibrar**; **3 pilas AA alcalinas**; la duración no se midió | Diseño de energía (2.6) y calibración por unidad (3.6) |
| Caja | (a verificar: el armado actual no tiene caja documentada) | Impresa en 3D → inyección (2.7) |

### 2.2 Qué placa usar

| Camino | Ventajas | Contras | Cuándo |
|---|---|---|---|
| **LOLIN D1 mini original** | Mismo firmware sin cambios; regulador de bajo consumo; dormido ronda 0,15 mA según la spec, contra 9-13 mA de un clon malo; el portal del celular debería andar (inferencia de PROBLEMAS #32, **a verificar**) | Sigue siendo una placa de desarrollo con cables; ensamblado manual | Serie corta (10-50 unidades) |
| **ESP-12F en PCB propia** | Mismo chip y casi el mismo firmware; más barato y compacto; permite el *power latch* | Diseñar y probar la PCB; USB-serie solo en el *jig*; ojo con los pines de arranque (GPIO0, 2 y 15) | Serie mediana |
| **ESP32-C3 en PCB propia** | ~400 KB de RAM: **TLS** posible; **Bluetooth (BLE)** para cargar la Wi-Fi desde el celular; cifrado de flash y arranque seguro; USB nativo | Hay que portar el firmware (`src/hal`; `src/core` es portable y tiene 191 pruebas) | **Producto final recomendado** |

> Placa nueva, firmware revisado: el pinout, el `RF_PRE_INIT()` (que es solo para el clon) y la carga por el comando `flash` hay que revisarlos con la placa nueva.

### 2.3 Reloj: DS3231 o seguir con NTP

- **Con NTP solamente (hoy):** anda bien mientras haya Wi-Fi. Pero si se cortan las pilas y no hay internet, el pastillero **no sabe la hora** y no puede sonar bien. Eso choca con el principio "la alarma no depende de la red".
- **Con DS3231:** la hora sobrevive a cortes y no depende de la red. Además, su salida INT puede despertar o encender el chip (base del *power latch*). Costo bajo (2.8).
- **Recomendación:** DS3231 (o un cristal de 32 kHz con el RTC del ESP32-C3, inferencia **a verificar**), y NTP o el `now` del servidor para corregirlo.

### 2.4 Buzzer

- Transistor NPN con resistencia de 1 kΩ en la base y una de 10 kΩ de base a masa, para que no pite al arrancar (inferencia).
- Alimentación: 5 V o el riel de pilas.
- Probar el volumen con el cliente: es un adulto mayor, quizás con poca audición.
- Sumar un diodo si el buzzer es magnético.

### 2.5 LEDs por casilla

El diseño de la spec del firmware (`PastilleroFirmware\docs\spec.md` §3) usa **8 LEDs con un PCF8574**:
- casilla de día = LED del día de la semana;
- casilla de noche = LED del día + LED "noche".

Alternativa más clara para el usuario: 14 LEDs, uno por casilla, con dos expansores o una tira direccionable. El servidor ya calcula la casilla (día de la semana + período `p`); el firmware tendría que prender la de la toma que suena.

### 2.6 Energía

- **Objetivo de la spec:** meses con 3 pilas AA. Su presupuesto: ~10 mAh por día sobre ~2.000 mAh útiles da **~6 meses** con deep sleep y una placa buena.
- **Hoy:** light sleep, ~0,4–1 mA el chip dormido, sin medir en esta placa (ADR 0005 del firmware), más lo que gaste el resto con el LCD cortado. Estimado sin medir: **~2 meses**. **Duración real: a verificar con una prueba de descarga.**
- **Para producción** (spec del firmware, "Camino a producción"):
  1. regulador de bajo consumo (HT7333 o MCP1700) en lugar del de la placa;
  2. **power latch**: un MOSFET-P corta la alimentación del ESP mientras duerme; la INT del DS3231 o el botón lo encienden, y el ESP se mantiene prendido con un GPIO hasta terminar. Dormido, consume solo el reloj;
  3. capacitor de reserva (470 µF) para el pico del Wi-Fi;
  4. medición de pilas con un divisor de alta impedancia, conectado solo al medir.
- **Metas para medir en el banco:** consumo dormido < 0,3 mA (umbral de la spec); 24 syncs y 3 tomas por día; pilas nuevas hasta "pilas bajas" ≥ 4-6 meses.
- **Alternativa:** fuente USB de 5 V con las pilas como respaldo, si el cliente acepta tenerlo enchufado.

### 2.7 Caja y etiqueta

1. **Ahora:** caja impresa en 3D (PETG o PLA), con 14 casillas (7 días × día/noche), tapas fáciles de abrir para manos con poca fuerza, ventana para el LCD, botón grande y portapilas accesible sin herramientas.
2. **Serie:** inyección de plástico. El molde es un costo fijo alto (**a verificar** con una matricería) y conviene recién con un diseño congelado y cientos de unidades.
3. **Etiqueta en cada unidad:**
   - código del pastillero (formato `PB-XXXXXX`, sin O, 0, I ni 1, para no confundirlos);
   - usuario del bot (**@Pastillero_pruebas_bot**, o el de WhatsApp si se cambia);
   - QR que abra el chat del bot con el código adentro (`t.me/<bot>?start=<código>`). **Ya existe** (ADR 0029): el bot lee ese parámetro y pide directo el botón del pastillero. El enlace lo arma `npm run link:device -- --code PB-XXXXXX --bot <usuario>`.
   - El código también aparece en la pantalla después de conectar la Wi-Fi.

### 2.8 Lista de materiales (orden de magnitud, sin cotizar)

| Componente | Rango por unidad (US$, **a verificar**) |
|---|---|
| Módulo ESP-12F o ESP32-C3 (o LOLIN D1 mini original) | 2-4 (5-8 la LOLIN) |
| DS3231 (circuito integrado + pila CR2032 + portapila) | 1,5-4 |
| LCD 16x2 con adaptador I2C | 2-5 |
| Expansor PCF8574 + 8 a 14 LEDs + resistencias | 1-2 |
| Buzzer + transistor + resistencias | 0,3-1 |
| Regulador, MOSFET del *power latch*, capacitores | 0,5-1,5 |
| Botones (uno grande + dos chicos) | 0,5-2 |
| Portapilas 3×AA | 0,3-1 |
| PCB (en lotes) | 0,5-3 |
| Caja impresa en 3D (material + tiempo de máquina) | 3-8 |
| **Total aproximado** | **~12-30 por unidad**, sin mano de obra, envíos ni impuestos de importación |

---

## 3 · Firmware (B)

### 3.1 Provisionado de fábrica (código + secreto)

**Hoy, a mano:**
1. En el servidor: `npm run provision:device -- --json`. Da el código y el secreto **una sola vez**; el secreto queda cifrado en la base con `DEVICE_SECRET_KEK`.
2. En la consola del pastillero: `server http://IP:3000` y `provision CODIGO SECRETO`.

**Para fabricar:**
1. Un script del *jig* (sección 5) que llama al provisionado del servidor (el script, o `/admin/provision`), manda `server` y `provision` por el puerto serie, verifica con `sync` y **manda a imprimir la etiqueta**. El secreto nunca se muestra en pantalla ni queda en un archivo.
2. URL definitiva del servidor (nombre, no IP) grabada de fábrica.
3. **Riesgo a tener en cuenta:** en el ESP8266, quien tenga el pastillero en la mano puede leer la flash y sacar el secreto. Solo afecta a esa unidad: cada una tiene el suyo. El **ESP32-C3** tiene cifrado de flash y arranque seguro.

### 3.2 Actualizaciones por Wi-Fi (OTA)

- **Hoy no hay OTA:** el firmware tiene la regla "sin TLS, MQTT, OTA ni SmartConfig en el prototipo". Cada cambio va por USB con `Cargar-Firmware.cmd`.
- **Para producción:**
  - el pastillero consulta en cada sync si hay versión nueva (el sync ya manda `fw`);
  - la baja en un momento sin tomas cerca, la verifica con **firma digital** (el core del ESP8266 admite actualizaciones firmadas) y vuelve atrás si no arranca;
  - despliegue escalonado: 5 % de los pastilleros, después todos.
- **Ojo con la flash:** la serigrafía de la placa dice **4 MB**. El respaldo original mide 1 MB porque solo se leyó 1 MB **(inferencia)**. Confirmalo con `esptool flash_id`. Con 4 MB el OTA entra; con 1 MB casi no entraría (hacen falta dos copias del firmware). La LOLIN v3/v4 y los módulos ESP-12F suelen traer 4 MB **(a verificar** en el modelo comprado).

### 3.3 TLS

Ver 1.8: en el ESP8266 no entra cómodo (18,5 KB libres medidos). Para producción, ESP32-C3 con el certificado raíz guardado y OTA para renovarlo.

### 3.4 Wi-Fi a escala (que el cliente lo configure solo)

| Método | Hoy | Comentario |
|---|---|---|
| **Elegir red en el pastillero** (botones + LCD) | ✅ Anda | Lento para claves largas, pero no necesita nada más |
| **Portal desde el celular** (red abierta "PastiYa", 192.168.4.1) | ✅ Anda con PC y tablet desde el arreglo de la radio (8 de 8 con la PC) | Solo falla con el **Samsung S23 FE**, ni con la radio corregida: con ese, **Elegir red**. Si con una placa original anda también con ese celular: **a verificar** |
| Por USB (`Configurar-WiFi-Pastillero.cmd`) | ✅ Anda | Solo para técnicos |
| **Bluetooth (BLE)** desde una app o una página web | — | Requiere **ESP32/ESP32-C3**. Es lo más cómodo para un cuidador. Hay estándares abiertos como Improv Wi-Fi o el provisionado de Espressif (**a verificar** cuál conviene) |
| **WPS** (botón del router) | — | El ESP8266 y el ESP32 lo soportan, pero muchos routers lo traen apagado por seguridad |
| SmartConfig / EspTouch | — | Prohibido en el prototipo; poco confiable con routers de doble banda (inferencia) |

**Recomendación:** dejar "Elegir red" como camino seguro y sumar BLE en la placa ESP32-C3.

### 3.5 Watchdog y registro de fallas en campo

**Lo que ya hay:**
- callback de cuelgue (`custom_crash_callback`, ADR 0004 del firmware);
- vigilante del buzzer (`startBuzzerWatchdog`);
- `net` con el heap mínimo y el último error;
- cola de eventos en LittleFS;
- evento `boot`.

**Para producción:**
1. Contar reinicios inesperados y mandarlos al servidor como un evento nuevo (por ejemplo `diag`), con el motivo del reinicio, el heap mínimo, la intensidad de la señal (RSSI) y la versión. El servidor ya guarda los tipos de evento desconocidos sin romper el lote; igual conviene acordarlo como cambio de contrato (ADR).
2. Mostrarlo en `/admin` por pastillero.
3. Si se reinicia muchas veces seguidas, entrar en un modo seguro: solo alarmas, sin Wi-Fi, y avisar.

### 3.6 Calibrar la lectura de pilas

- **Hoy:** ~10,75 mV por cuenta con el divisor 100k/47k, **sin calibrar**. En pantalla, porcentaje aproximado; con USB dice "Enchufado".
- En el servidor, el umbral de aviso es `BATTERY_LOW_MV=3755` (igual al 20 % de la pantalla, cuando pasa a "PILAS BAJAS"). Hay que **ajustarlo al hardware final**, como dice la spec.
- **En fábrica:** el *jig* alimenta con una tensión conocida, lee el ADC y guarda un factor de corrección por unidad en la flash. El firmware de producto **ya tiene** el comando de consola `cal <mV>` (guarda el factor en `/adc.json`). Para esta unidad solo falta un multímetro para medir la tensión real de las pilas.
- **Curva de descarga:** medir la de las pilas reales para que el porcentaje sea creíble, en particular el aviso "pilas bajas" con varios días de margen.

---

## 4 · Servidor y servicio (C)

### 4.1 De la notebook a la nube

Ver 1.7. Resumen de lo que cambia:

| Hoy | Producción |
|---|---|
| Notebook con Windows, PostgreSQL nativo, ícono **PastiYa** (`Abrir-PastiYa.cmd`) | Máquina en la nube con `docker compose` (ya está en el repo), arranque automático (`restart: unless-stopped`) |
| `NODE_ENV=development`, `TELEGRAM_POLLING=true` | `NODE_ENV=production`: el servidor **rechaza** el polling y los proveedores `fake` |
| Respaldos con `Respaldar-Base.cmd` | `scripts/backup.sh` diario, cifrado con `age`, copia fuera del servidor (`BACKUP_REMOTE`) y prueba mensual de `scripts/restore.sh` |
| IP privada | Nombre + HTTPS (Caddy con Let's Encrypt), HTTP solo para `/api/v1/devices/*` y `/health` |

### 4.2 Telegram por webhook en vez de polling

1. Con HTTPS y un nombre (opción 2 o 3): en el `.env`, `PUBLIC_BASE_URL`, `TELEGRAM_WEBHOOK_SECRET` (solo letras, números, `_` y `-`: generarlo en hexadecimal) y `TELEGRAM_POLLING=false`.
2. `npm run telegram:webhook -- set`; `info` muestra lo registrado.
3. **Un solo consumidor:** con un webhook registrado, el polling deja de andar. Para volver a la notebook en polling, primero `npm run telegram:webhook -- delete`.
4. Requisitos de Telegram (análisis viejo): puerto 443, 80, 88 u 8443; IPv4; TLS 1.2 o más.

### 4.3 WhatsApp Business

- **El código ya existe:** `CHANNEL=whatsapp`, variables `META_PHONE_NUMBER_ID`, `META_WABA_ID`, `META_ACCESS_TOKEN`, `META_APP_SECRET`, `META_VERIFY_TOKEN` y `META_GRAPH_VERSION`, y los scripts `wa:templates`, `wa:webhook` y `wa:send-test` (runbook §13, ADR 0022).
- **Qué falta (decisión del dueño):**
  - cuenta de Meta Business verificada;
  - un número de teléfono dedicado;
  - aprobación de las plantillas (`npm run wa:templates -- create` y esperar `APPROVED`);
  - servidor con HTTPS público.
- **Ventana de 24 h:** fuera de ella solo salen plantillas. Según la spec, desde el 1/10/2026 se cobran los mensajes. Precio por mensaje en Argentina: **(a verificar)** en la tabla de precios de Meta.
- Telegram puede seguir como canal alternativo; hoy el servidor usa **un canal por vez** (`CHANNEL`).

### 4.4 Monitoreo y alertas

| Qué | Cómo | Estado |
|---|---|---|
| Errores del servidor | `SENTRY_DSN` (Sentry tiene plan gratuito, **a verificar** límites) | Código listo, sin configurar |
| Reporte diario de operación (09:00) | `OPS_ALERT_CHANNEL=telegram` + `OPS_ALERT_EXTERNAL_ID` (chat del operador), umbral `ALERT_FAILED_RATE` | Código listo, sin configurar |
| ¿El servidor está vivo? | Monitor externo cada 1-5 min sobre `https://<nombre>/ready` (UptimeRobot, Healthchecks.io o similar, **a verificar** planes) | **Falta.** Si se cae el servidor, hoy nadie se entera |
| Métricas | `/admin/metrics` (con `ADMIN_TOKEN`) | Listo |
| Pastilleros caídos | Avisos `device_down`, `device_unreachable` y `battery_low` a los contactos | Listo |

### 4.5 Escala

- **Carga:** cada pastillero hace ~1 sync por hora (`SYNC_INTERVAL_MIN=60`) más los eventos de cada toma. 1.000 pastilleros ≈ 1 pedido cada 2 segundos: una máquina chica alcanza de sobra (cálculo propio).
- **Crecer:** el runbook (§16) ya prevé dos copias de la app detrás del proxy (el rate limit de los pastilleros vive en PostgreSQL), con **una sola** con `WORKER_ENABLED=true`. Después, una base administrada con respaldos automáticos.
- **Límites que ya existen:** 60 pedidos cada 10 min por pastillero, 2 contactos por pastillero (`MAX_LINKS_PER_DEVICE`), 8 mensajes por hora para números sin vincular, topes diarios de IA por contacto.

### 4.6 Costos de IA por mensaje

Medido con `ai:smoke` / `e2e:real` y precios del **plan pago** al 23/09/2026 (runbook §12):

| Qué | Costo |
|---|---|
| Una llamada al LLM (Gemini Flash-Lite, ~1.350 tokens de entrada y ~100 de salida) | ~US$ 0,0007 |
| Un audio transcripto por Groq (mínimo 10 s) | ~US$ 0,00011 |
| Vincular un pastillero y crear el primer recordatorio (2 LLM + 1 audio) | ~US$ 0,0016 |
| **Peor caso por contacto y por día** (tope `AI_LLM_DAILY_CAP=40` llamadas) | ~US$ 0,028 (cálculo: 40 × 0,0007), más audio hasta `AI_AUDIO_DAILY_MINUTES_CAP=10` min |

- Las notificaciones, los botones y las listas **no** llaman a la IA. Un usuario normal cuesta centavos de dólar por mes.
- **Antes de usuarios reales:** pasar Gemini al **plan pago**. En el gratuito, Google puede usar los datos para mejorar sus productos (ADR 0024).
- El 28/10, `npm run ai:smoke` dio **OK** con las claves del dueño, y `npm run e2e:real` dio **11/11** con IA real (texto y audio). Ese día también pasaron `npm run check` (335/335) y `npm run test:int` (118/118).

### 4.7 Privacidad y normas en Argentina

> No es asesoramiento legal: todo esto hay que revisarlo con un abogado antes de vender.

- **Ley 25.326 de Protección de Datos Personales.** Los datos de salud, y los horarios y nombres de medicación lo son, son **datos sensibles**. Implica:
  - **consentimiento libre, expreso e informado**: el bot ya pide "Acepto / No acepto" y guarda fecha y versión del texto. Falta que un abogado revise ese texto;
  - **inscribir la base de datos** en el registro de la Agencia de Acceso a la Información Pública (AAIP) **(a verificar** requisitos vigentes);
  - **medidas de seguridad**: secretos cifrados, teléfonos enmascarados en los logs, respaldos cifrados (ya existen). Falta el **cifrado en tránsito del pastillero** (opción 4);
  - **derechos de acceso, rectificación y supresión**: ya existen `forget:link` (borra un número) y `reset:device` (cambio de dueño), además de la retención automática (eventos 90 días, tomas 180);
  - **transferencia internacional**: Gemini, Groq, Telegram y Meta procesan fuera de Argentina. Hay que informarlo en el consentimiento y revisar las condiciones de cada proveedor **(a verificar)**. DeepSeek queda excluido a propósito.
- **Mínimo de datos:** solo código del pastillero, teléfono o chat y alarmas. Sin nombres reales.
- **Otras habilitaciones posibles (a verificar):**
  - homologación de equipos con radio ante **ENACOM** (un módulo ya certificado ayuda);
  - seguridad eléctrica;
  - si se lo presenta como dispositivo médico, **ANMAT**. Presentarlo como "recordatorio" y no como dispositivo médico probablemente lo evita, pero hay que confirmarlo.

### 4.8 Aviso médico (para el manual, la caja y el consentimiento)

Texto propuesto, para validar con un abogado:

> *PastiYa es un recordatorio de horarios. No es un dispositivo médico, no indica ni controla dosis y no reemplaza las indicaciones de tu médico o farmacéutico. Ante cualquier duda sobre tu medicación, consultá a un profesional. Si el pastillero no suena o no llega un aviso, seguí tu esquema de medicación de siempre.*

El bot ya está programado para **no** dar consejos médicos: las consultas médicas caen en "fuera de alcance".

---

## 5 · Proceso de fabricación

### 5.1 Banco de prueba (*jig*)

Una base con pines de resorte que toca los puntos de prueba de la PCB, conectada a una PC con un script:

```
 +-----------+   USB-serie    +-----------------------------+
 |    PC     | <------------> |  JIG: pines de resorte      |
 |  script   |                |  + fuente regulable         |
 | de fábrica| ---> impresora |  + medidor de corriente     |
 +-----------+   de etiquetas |  + micrófono / fototransistor|
                              +-------------+---------------+
                                            |
                                     [ PCB a probar ]
```

### 5.2 Pasos por unidad (objetivo: menos de 3 minutos)

1. Cargar el firmware de producción.
2. Autotest: el LCD responde en I2C, botones (el operario aprieta cada uno o lo simula el *jig*), buzzer (micrófono), cada LED de casilla, DS3231 presente y en hora, `selftest hmac` en verde.
3. Calibrar las pilas con la fuente regulable (3.6).
4. Medir el consumo dormido: tiene que dar **< 0,3 mA**, si no la unidad se rechaza.
5. Wi-Fi de fábrica: conectar a una red de prueba, sincronizar la hora y hacer un `sync` contra el servidor de fábrica.
6. Provisionar (3.1), con el código y el secreto nuevos y la URL definitiva.
7. Borrar la Wi-Fi de fábrica (`wifi forget`) y el historial (`history clear`).
8. Imprimir y pegar la etiqueta (código + QR + bot).
9. Registrar en una planilla: código, versión de firmware, consumo medido, factor de calibración y fecha. **Nunca** el secreto.

### 5.3 Control de calidad

- Prueba de 24 h de una muestra por lote: alarmas reales, confirmación y aviso al bot.
- Prueba de caída y de apertura de casillas.
- Manual impreso (existe `03-MANUAL-DE-USUARIO.html`) y aviso médico en la caja.

---

## 6 · Hoja de ruta sugerida

| Etapa | Qué | Resultado |
|---|---|---|
| **Ahora (prototipo)** | Túnel rápido (ya armado) si hace falta otra red, u opción 1 o 2 con nombre para una dirección fija; vincular PB-TKW37M desde el Telegram del dueño y probar el ciclo completo | Demo en cualquier red |
| **Piloto (5-10 familias)** | Servidor en la nube (opción 3), Gemini pago, respaldos fuera del servidor, monitor externo, Sentry, consentimiento revisado, LOLIN D1 mini original + transistor para el buzzer, caja 3D, medición real de las pilas | Servicio real chico |
| **Serie corta (50-200)** | PCB con ESP-12F o ESP32-C3, DS3231, LEDs por casilla, *power latch*, *jig*, provisionado automático, OTA firmada, registro de fallas | Fabricación repetible |
| **Escala** | ESP32-C3 con TLS y BLE, WhatsApp Business, inyección, homologaciones, base administrada | Producto comercial |

---

## 7 · Lo que no está verificado

- Si el router de casa tiene **CGNAT** y si soporta *NAT loopback*.
- Que el `.dump` de `Respaldar-Base.cmd` se restaure directo en el PostgreSQL de Docker en la nube.
- Tamaño real de la flash del clon (la serigrafía dice 4 MB; confirmar con `esptool flash_id`) y de la placa que se compre.
- Memoria que necesita BearSSL en este firmware, y si el servidor acepta MFLN.
- Duración real de las 3 pilas AA alcalinas y la calibración del ADC (falta el multímetro para `cal <mV>`).
- Consumo dormido real de esta placa (ADR 0005 estima ~0,4–1 mA, sin medir).
- Si el portal del celular anda con el Samsung S23 FE en una LOLIN original.
- Si el ícono **PastiYa** (`Abrir-PastiYa.cmd`) arranca solo con Windows (se asume que no).
- Todos los precios: nube, dominio, componentes, molde, WhatsApp, Sentry y monitores.
- Requisitos de AAIP, ENACOM, ANMAT y seguridad eléctrica.

## Fuentes

- `10-CONTEXTO-TECNICO-PARA-CLAUDE.md`, `historia\PROBLEMAS.md`, `09-TRASPASO-OTRA-PC-Y-OTRO-CLAUDE.md`: estado actual (28/10/2026).
- `C:\Pastillero\wifi-config.log`: memoria libre medida con la Wi-Fi conectada.
- `C:\Pastillero\herramientas\cambiar-servidor.ps1`: cómo arma la URL `http://<IP>:3000` (y `-Url` / `-Tunel` para el túnel).
- `C:\Pastillero\Abrir-Tunel.cmd` y `herramientas\abrir-tunel.ps1`: el túnel rápido de Cloudflare, verificado el 28/10 con el pastillero real.
- `C:\Pastillero\Abrir-PastiYa.cmd` y `herramientas\abrir-pastiya.ps1`: el lanzador del ícono "PastiYa" (29/10), que abre el túnel y le pasa la dirección nueva al pastillero.
- Firmware: `PastilleroFirmware\docs\spec.md` §3 ("Camino a producción") y §4; `src\core\device_api.*` (formato de la URL); `CLAUDE.md` (sin TLS, OTA ni SmartConfig en el prototipo).
- Servidor: `Pastillero\docker-compose.yml`, `.env.example`, `docs\runbook.md` (§5, §10, §12-§16), `docs\decisions\0023-operacion.md`, `docs\spec.md`.
- Antecedentes, **en parte viejos**: `analisis\01-contrato-dispositivo-servidor.md`, `05-despliegue-aws.md` (costos de AWS, Caddy, DuckDNS) y `07-critico-cruce.md` (TLS).
