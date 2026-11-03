# Pastiya: cuaderno de taller

Documentación del prototipo del pastillero (Wemos D1 Mini V3, ESP8266): el diagnóstico del armado, el plan para rearmarlo y el análisis del backend, el firmware, el bot de Telegram y el despliegue en AWS.

**Para verlo en el celu:** abrí la web (se ve solo con tu cuenta de Claude): https://claude.ai/artifact/L1giw3ux4fCpWBjwmDwHwy. También podés leer los `.md` de acá abajo directamente en GitHub.

## Para hoy

- [Plan de rearmado paso a paso](08-plan-de-rearmado.md). Empezá por la sección 0 (seguridad) y el paso 0.
- [Monitoreo de la noche](auditoria/2026-10-27-monitor-resumen.md): 295 rondas sin cambios, sin glitches ni reinicios.

## Para retomar

- [Contexto completo del proyecto](09-contexto.md): todo lo que se aprendió en el chat, las reglas de trabajo y lo pendiente.
- [Migrar a otra computadora](10-migrar.md): qué instalar y cómo dejar todo andando.

## Análisis inicial

- [Resumen del análisis](00-resumen.md)
- [Contrato con el servidor](01-contrato-dispositivo-servidor.md)
- [El simulador como especificación](02-simulador-como-spec.md)
- [El firmware que vino en el zip](03-firmware-existente.md)
- [Hardware armado vs. spec](04-hardware-real-vs-spec.md)
- [Despliegue en AWS](05-despliegue-aws.md)
- [Bot de Telegram](06-bot-telegram.md)
- [Contradicciones y huecos](07-critico-cruce.md)

## Referencia

- [Manual de armado original](manual-armado.txt) (texto extraído del PDF)
- [Registro crudo de la auditoría](auditoria/2026-10-27-auditoria.log)
- [Registro crudo del monitoreo de la noche](auditoria/2026-10-27-noche.log)

## La web

`index.html` junta todo en una sola página pensada para el celu: el plan con casillas para tildar cada paso, el dibujo de la placa con el pinout nuevo y un menú para pasar de un documento a otro. GitHub no muestra páginas HTML de un repositorio privado, por eso la web está publicada aparte en Claude (link de arriba). En la PC se abre con doble clic en `index.html`.

Para regenerarla después de cambiar un `.md`:

```bash
cd web
npm install
cd ..
node web/build.mjs
```
