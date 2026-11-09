# Proyectos de Adriel Rocha

Este repo es la copia sin secretos de PastiYa, y además guarda en orden todo lo que Adriel le pide a Claude. Cada proyecto tiene su carpeta en `proyectos/`, con un README que dice el estado, la lista de pedidos y dónde quedó cada cosa.

> **Cuentas:** el repo y la cuenta de Claude son de Guido Rocha y Adriel los usa prestados. En todo lo que se publique o se firme va el nombre de Adriel Rocha.

## Cómo está ordenado

```mermaid
flowchart TD
    R["Repo Pastillero2"] --> P["PROYECTOS.md<br/>índice general"]
    R --> PY["Raíz del repo<br/>código y documentos de PastiYa<br/>(no se reordena: lo usa el Claude de la PC)"]
    R --> S["SUGERENCIAS.md<br/>propuestas para el Claude de la PC"]
    P --> A["proyectos/pastiya/<br/>pedidos, informes, placa v1"]
    P --> B["proyectos/cohete-y-planeador/<br/>resumen, decisiones, pendientes"]
    P --> C["proyectos/licencia-de-conducir/<br/>examen teórico de San Isidro"]
    P --> D["proyectos/servicios-digitales/<br/>páginas web y búsqueda de clientes"]
    P --> E["proyectos/compartido/<br/>lo que sirve a varios proyectos"]
    P --> G["proyectos/prompter/<br/>prompts y reglas de ahorro para Claude Code"]
    P --> H["proyectos/jarvis/<br/>asistente personal y para pymes"]
    P --> I["proyectos/trading/<br/>agente que sigue traders, avisa y compra con OK"]
    P --> J["proyectos/videos/<br/>Shorts en masa con IA: YouTube y TikTok"]
    P --> K["proyectos/copiloto-eco/<br/>el auto avisa por voz cuándo cambiar (OBD-II)"]
    P --> L["proyectos/generador-electrico/<br/>generador de electricidad desde cero, bobinas de cobre incluidas"]
    P --> F["proyectos/ideas/<br/>proyectos anotados para más adelante"]
    A --> A1["informes/<br/>código, costos, economía, escalabilidad"]
    A --> A2["pcb-v1/<br/>placa lista para JLCPCB"]
    E --> E1["impresoras-3d/<br/>pastillero + planeador + uso diario"]
    E --> E2["notebook/<br/>facultad + proyectos, venta de la PC"]
    A -. usa .-> E1
    B -. usa .-> E1
```

## Estado de cada proyecto

| Proyecto | Carpeta | Estado | Último cambio |
| --- | --- | --- | --- |
| PastiYa, pastillero inteligente | [proyectos/pastiya](proyectos/pastiya/README.md) | Versión final presentada el 29/10. En la copia ya están aplicados los arreglos de prioridad alta del firmware y del servidor (doble dosis, webhook, polling) con pruebas en verde, el canal de WhatsApp quedó documentado y con script listo para usar desde la PC, y hay una auditoría a fondo del firmware en curso; informes de mejora y plan de empresa esperan tu OK para pasar a SUGERENCIAS.md | 08/11/2026 |
| Cohete de 3 etapas y planeador C3b | [proyectos/cohete-y-planeador](proyectos/cohete-y-planeador/README.md) | Diseño completo del planeador escuela de 800 mm (fórmulas, materiales con precios estimados, tres formas de construirlo, plano y paso a paso) más calculadora; el cohete sigue en pausa | 08/11/2026 |
| Licencia de conducir | [proyectos/licencia-de-conducir](proyectos/licencia-de-conducir/README.md) | Resumen del examen teórico listo | 03/11/2026 |
| Venta de servicios digitales | [proyectos/servicios-digitales](proyectos/servicios-digitales/README.md) | Dos sitios completos publicados con enlace directo, para celular y compu: restaurante (carta, reservas, QR, panel del dueño) y plomería/electricidad (urgencias, precios desde, presupuesto con foto); falta configurar cuentas para automatizar la búsqueda de clientes | 08/11/2026 |
| Compartido: impresoras 3D | [proyectos/compartido/impresoras-3d](proyectos/compartido/impresoras-3d/README.md) | Comparación lista; recomendada la Bambu Lab A1 | 03/11/2026 |
| Compartido: notebook | [proyectos/compartido/notebook](proyectos/compartido/notebook/README.md) | Comparación y tasación listas; recomendada la Lenovo LOQ 15 Gen 9 | 03/11/2026 |
| Prompter: prompts y reglas de ahorro para Claude Code | [proyectos/prompter](proyectos/prompter/README.md) | Completo en tres pasos: `/prompt` con Haiku, hook, reglas y CLAUDE.md (paso 1), reescritor de pedidos desde afuera (paso 2) y medidor de tokens que compara tareas con y sin prompter leyendo los transcriptos (paso 3) | 08/11/2026 |
| Jarvis: asistente personal y para pymes | [proyectos/jarvis](proyectos/jarvis/README.md) | Esqueleto de la etapa 1 probado sin claves (memoria, autonomía por capas, Telegram); idea general, arquitectura, presupuesto y números del negocio | 08/11/2026 |
| Compartido: cuenta de Claude y presupuesto | [proyectos/compartido/cuenta-claude](proyectos/compartido/cuenta-claude/README.md) | Recomendado Max (USD 100); presupuesto mensual con todo adentro | 07/11/2026 |
| Compartido: jurado de agentes | [proyectos/compartido/jurado](proyectos/compartido/jurado/README.md) | Skill `/jurado` y workflow listos para copiar, con la evidencia y el costo | 07/11/2026 |
| Trading: agente que sigue a daytraders | [proyectos/trading](proyectos/trading/README.md) | Simulador completo y probado (recolector de OKX, backtest honesto con veredicto contra bitcoin, agente con aprobación solo en Testnet, velas de referencia e informe semanal por Telegram); idea general, lo que no sirve (Invo, tradingpilot.ai, tradingpilotai.com), legal y prompts; aparte, el asesor de la cartera real de IOL: perfil, reglas, prompt y el programa probado con la cartera del 07/11 | 08/11/2026 |
| Copiloto eco: feedback por voz desde el OBD-II del auto | [proyectos/copiloto-eco](proyectos/copiloto-eco/LEEME.md) | Dos versiones: programa en la PC (simulador, reglas, voz, resumen; 8 pruebas) y dispositivo ESP32 que se enchufa al USB del auto, lee el ELM327 por Bluetooth, cinco modos (eco, ahorro, ciudad, sport, carrera), luz de cambio, buzzer y app para el celular; firmware compilado, falta la placa y el auto | 08/11/2026 |
| Videos: Shorts en masa con IA | [proyectos/videos](proyectos/videos/README.md) | 30 Shorts originales renderizados la noche del 08/11 (15 datos curiosos y 15 rankings de streamers) con guiones verificados, renderizador por plantillas, subtítulos palabra por palabra y documento para subir; más reglas de YouTube, herramientas evaluadas, 20 nichos y prompts | 08/11/2026 |
| Generador de electricidad desde cero | [proyectos/generador-electrico](proyectos/generador-electrico/README.md) | Diseñado: generador de flujo axial de dos discos (12 imanes que giran, 9 bobinas fijas en tres fases), independiente de lo que lo mueva; planos, piezas STL imprimibles, tabla de rendimiento por rpm, lista de compra y armado paso a paso. Falta comprar, imprimir y medir el campo real | 09/11/2026 |
| Ideas para más adelante | [proyectos/ideas](proyectos/ideas/README.md) | Anotadas: suscripción a clases, Arduino en autos; el resto ya tiene carpeta | 07/11/2026 |

## Reglas para mantenerlo ordenado

1. **Cada pedido nuevo va a la tabla "Pedidos" del proyecto que corresponde,** con fecha, qué se pidió, estado y dónde quedó el resultado.
2. **Lo que sirve a más de un proyecto va a `proyectos/compartido/`,** y cada proyecto lo enlaza.
3. **Los informes llevan la fecha en el nombre,** por ejemplo `2026-11-03-costos.md`. Un informe nuevo no borra el viejo: lo reemplaza en el índice.
4. **Un proyecto nuevo es una carpeta nueva en `proyectos/`** y una fila nueva en la tabla de arriba.
5. **La raíz del repo no se toca,** salvo SUGERENCIAS.md, CLAUDE.md y este archivo: la usa el Claude de la PC con rutas fijas.
6. **Nunca se guardan claves, contraseñas ni datos personales de terceros.**
