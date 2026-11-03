---
name: pastillero-decisiones-producto
description: "Decisiones de producto e infraestructura confirmadas por el usuario el 2026-10-27 (pilas, alarma de 3 min, demo, AWS, bot)"
metadata:
  node_type: memory
  type: project
  originSessionId: 4f85f03b-d55c-4614-9a03-eec60ff15f3b
  modified: 2026-10-27T04:59:00.768Z
---

Respuestas del usuario del 2026-10-27:

- **Alimentación:** a pilas sí o sí (3 AA). No puede quedar enchufado.
- **Alarma:**
  - dura **3 minutos con intervalos** y se apaga sola;
  - encaja con el `missed` a los 180 s del contrato;
  - hay que cambiar el texto del backend "El pastillero sigue sonando" (`es-AR.ts:35-36`);
  - una pulsación posterior de CONFIRMAR viaja como `confirmed`, que el servidor registra como `confirmed_late`. Se propuso que valga dentro de una ventana "pendiente" acotada (CONTEXTO §6.8).
- **Alcance:** es una **demo** con datos ficticios del propio usuario. El plan gratuito de Gemini y HTTP plano hacia el dispositivo son aceptables.
- **AWS y dominio:** tiene cuenta con US$ 100 de crédito y un **dominio propio**. Todavía no se sabe dónde está el DNS.
- **Bot de Telegram:** el del `.env` es el **definitivo**, no se crea otro. Ojo: polling en la PC y webhook en AWS no pueden convivir con el mismo token.
- **Hardware:**
  - el LED es **RGB de 4 patas**, con solo 2 colores conectados (D4 y D8) y una pata libre;
  - los 3 botones están montados y son iguales. No se sabe cuál es CONFIRMAR: los roles se asignan por pin después del rearmado;
  - el buzzer da un pitido leve con la placa trabada en el ROM;
  - **el usuario no quiere desoldar**: buscar siempre el arreglo menos invasivo.

**Why:** estas respuestas fijan lo que se implementa en las etapas B a F de [[pastillero-objetivo]].

**How to apply:** usar estas decisiones como defaults en el firmware y el despliegue, sin volver a preguntarlas.
