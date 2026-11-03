# Pastiya: lista de problemas

Última actualización: madrugada del 28/10. Estado: ⬜ pendiente · 🔄 en curso · ✅ resuelto · ⏸️ queda para después

## Armado actual (lo que hay soldado hoy)

| Pin | Va a |
|---|---|
| RST | Botón **CONFIRMAR** (y una resistencia de 47 kΩ a D0) |
| D1 / D2 | LCD (SCL / SDA), 0x27 |
| D3 | LED **verde** (220 Ω) |
| D4 | LED **azul** (220 Ω) |
| D5 | **Buzzer** + |
| D6 | Botón **DÍA** |
| D7 | Botón **HORA** (el del medio) |
| D8 | Transistor 2N2222A que **apaga el LCD** mientras duerme |
| A0 | Divisor de pilas 100k / 47k |

## Hardware

| # | Problema | Solución | Estado |
|---|---|---|---|
| 1 | USB que se caía | Reconectar | ✅ |
| 2 | LCD que dejaba de responder | El firmware destraba el bus al arrancar | ✅ |
| 3 | LED RGB que no prendía (es de cátodo común) | Pata común a masa + firmware invertido. Verde y azul andan; el rojo está muerto | ✅ |
| 3b | El verde brillaba solo (resistencia interna de la placa) | Firmware: queda en bajo, apagado del todo | ✅ |
| 4 | Buzzer directo al pin (sin transistor) | Suena en ráfagas, nunca fijo | ✅ |
| 5 | Pitido corto al prender | No tiene arreglo por firmware | ✅ aceptado |
| 6 | **Deep sleep** | Probado con soldaduras: el despertador cuelga esta placa (3 variantes). **Descartado.** Se usa **sueño liviano + LCD apagado por el transistor** | ✅ decidido |
| 7 | DÍA y HORA despiertan la placa | Probado | ✅ |
| 8 | Sin reloj externo | Deriva medida ±0,15 % (~2-3 min/día); se corrige por Wi-Fi | ✅ |
| 9 | Pilas sin calibrar (sin multímetro) | Porcentaje aproximado en pantalla; con USB dice "Enchufado" | ✅ aproximado (el dueño no calibra) |
| 10 | El LCD gastaba aunque el chip durmiera | Transistor: el LCD se apaga del todo al dormir | ✅ |
| 11 | Pull-ups del LCD a 5 V | Riesgo bajo, funciona | ⏸️ |
| 12 | Pata roja suelta | Aislada | ✅ |
| 24 | Carga de firmware trabada por D0 unido a RST | Con la resistencia de 47 kΩ la carga normal volvió a andar; además existe el comando `flash` | ✅ |
| 25 | El buzzer zumbaba bajito dormido | Era el deep sleep (pin suelto). En sueño liviano el pin queda firme | ✅ |

## Firmware del pastillero

| # | Qué | Estado |
|---|---|---|
| 13 | Firmware real con el armado actual | ✅ probado en la placa |
| 14 | Modo configuración en el pastillero (alarmas, hora, historial, Wi-Fi) | ✅ probado: se creó una alarma desde el menú y se guardó con CONFIRMAR |
| 15 | Alarmas: sonar, confirmar con CONFIRMAR, "NO TOMADA" a los 3 min | ✅ probado con dos alarmas reales |
| 20 | Nombre de la pastilla y color (incluida "Sellada") | ✅ |
| 21 | Día y hora de la toma, hora real de la toma, historial | ✅ |
| 22 | Pantalla de reposo: próxima toma y cuánto falta, última toma, % de pilas | ✅ |
| 26 | La luz del LCD titilaba en la alarma (difícil de leer) | ✅ ahora queda fija; titila el LED azul |
| 27 | Bug: el LCD se prendía solo cada minuto | ✅ corregido y probado (2,5 min dormido sin despertarse) |
| 28 | Bug: el menú se cerraba solo a los 11 s | ✅ corregido y probado; revisado el mismo error en todo el firmware |
| 16 | Conexión del pastillero con el servidor y el bot (Wi-Fi, alarmas desde el bot, avisos) | ✅ probada de verdad el 28/10: Wi-Fi de casa, hora por NTP, `/events` y `/sync` → 200 |
| 33 | Radio del clon mal calibrada (portal 1 de 8) | ✅ calibración completa de RF al arrancar + seguimiento de frecuencia: 8 de 8 con la PC. La tablet anda; el Samsung S23 FE sigue sin poder con la red "Pastiya" |
| 34 | Wi-Fi sin celular | ✅ Menú → Wi-Fi → **Elegir red**: busca redes, la clave se escribe con los botones (opciones con DÍA+HORA 2 s), muestra "Conectado" o "Clave incorrecta" y el código para vincular. Una clave mala no pisa la buena |
| 35 | Portal: se cerraba en uso, reinicio al cerrar, se mudaba de canal, sin "Volver" | ✅ no vence con alguien conectado (tope 15 min); no se conecta a la red de casa mientras está abierto; "> Volver" en pantalla |
| 32 | El celular no podía configurar el Wi-Fi ("Connection failed" en el Samsung S23 FE) | ✅ resuelto por otro camino. La radio de este D1 mini clon falla en modo red propia: el celular y la PC se asocian pero casi nunca reciben dirección (DHCP), también con un programa mínimo y con cualquier potencia/canal (1 de 8 intentos). Conectado a un router anda bien. Solución: **`Configurar-WiFi-Pastillero.cmd`** carga la red por el cable. Si se quiere el portal por celular, hace falta un D1 mini original (LOLIN) |

## Backend y bot

| # | Qué | Estado |
|---|---|---|
| 17 | Backend de la PC vieja | ✅ apagado (confirmado con Telegram) |
| 18 | Node y dependencias | ✅ instalados; 334/334 pruebas sin base de datos |
| 29 | Base de datos | ✅ PostgreSQL nativo; 118/118 pruebas de integración |
| 30 | Prender el bot y el simulador web | ✅ andando; pastillero real registrado (PB-TKW37M) |
| 31 | Probar el bot desde Telegram y el pastillero real con Wi-Fi | ⬜ falta: red Privada, Wi-Fi del pastillero y Telegram del dueño (ver GUIA-MANANA.md) |
| 19 | Documentos del zip con el armado viejo | ⬜ (no bloquea) |

## Para cuando se pueda comprar (no hace falta)

- Un transistor más para el buzzer (sonaría más fuerte, alimentado a 5 V).
- Un LED RGB de ánodo común si se quiere el rojo.
