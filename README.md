# Pastiya: pastillero inteligente

Pastillero inteligente para adultos mayores. A la hora de cada toma suena, prende un LED y muestra en la pantalla qué compartimento abrir. La persona confirma con un botón y el cuidador recibe el aviso por un bot de Telegram.

Este repo junta todo el proyecto en un solo lugar: lo vigente separado de lo viejo.

## Estado al 03/11/2026

| Parte | Qué es | Estado |
|---|---|---|
| Carcasa | Impresa en 3D: bandeja de 7 compartimentos (Lun a Dom) más el lugar de la electrónica, y tapa con 7 puertas, ventana para el LCD, 3 botones, LED y rejilla del buzzer | Impresa y armada. Ver `fotos/2026-11-03-carcasa-impresa/` |
| Electrónica | Wemos D1 Mini V3 (ESP8266), LCD 16×2 I²C, 3 pulsadores, LED RGB (2 colores en uso), buzzer, 3 pilas AA con llave | Soldada en placa perforada, ya dentro de la caja. Al 27/10 tenía errores de cableado: no arrancaba sola, el LCD no respondía y solo andaba un botón. No se sabe si después se corrigió |
| Firmware | PlatformIO. Solo existe el firmware de diagnóstico `bench_diag` | El firmware real no existe todavía |
| Backend y bot | Node/TypeScript, Fastify, Prisma, Postgres 16, pg-boss, Docker Compose. Bot de Telegram con Gemini y Groq Whisper | Etapas 0 a 5 completas, 381 tests. Nunca se probó con Telegram real ni se subió a AWS |

El detalle completo está en [`docs/cuaderno/09-contexto.md`](docs/cuaderno/09-contexto.md). Si algo de otro documento lo contradice, vale ese.

## Cómo está ordenado

```
README.md                  este archivo
CLAUDE.md                  reglas de trabajo para Claude en este repo
docs/
  cuaderno/                VIGENTE. El Cuaderno de taller (27-28/10): contexto, plan de rearmado, informes, auditoría
  pinout-rev-b/            VIGENTE, EN CONFLICTO. Plano "Conexiones Pastillero 1.0" Rev. B (27/10)
  historico/               VIEJO. Conceptos y documentos de septiembre que ya no valen
fotos/
  2026-11-03-carcasa-impresa/   carcasa impresa y electrónica armada
backend/                   (falta traer de la PC)
firmware/                  (falta traer de la PC)
```

### Qué es vigente y qué es viejo

- **Vigente:** el Cuaderno de taller. Su página `09-contexto.md` es la fuente de verdad, y `08-plan-de-rearmado.md` manda en los pasos físicos.
- **Viejo:** todo lo de `docs/historico/`. Cada archivo dice al principio por qué quedó viejo.
- **Viejo dentro del Cuaderno:** la sección 18 de `09-contexto.md` lista las partes de los informes 00 a 07 que quedaron superadas.

## Pendiente de decidir: dos pinouts del mismo día

Hay dos planos del 27/10 que no coinciden. Antes de volver a soldar hay que elegir uno.

| Pin | Plan de rearmado del Cuaderno | Conexiones Rev. B |
|---|---|---|
| D0 | LED (color 1) | libre |
| D3 | botón (el que ya anda) | botón DÍA |
| D4 | vacío | botón HORA |
| D5 | buzzer | botón CONFIRMAR |
| D6 | botón | LED rojo |
| D7 | botón | LED verde |
| D8 | LED (color 2) | buzzer |
| A0 | divisor 100k/27k | divisor 100k/47k |

- **El plan del Cuaderno** es el menos invasivo: mueve un solo cable del LED y recablea dos botones.
- **La Rev. B** rehace todo con zócalo y conectores. Es más prolija pero implica desoldar casi todo.

## Falta traer de la PC de Windows

El código vive en la PC, en `C:\Pastiya\pastiya-migracion\2-proyecto\` (o en la carpeta vieja `C:\Users\Botmaker\Claude\Projects\Pastillero\`).

| Traer | Destino en este repo |
|---|---|
| `Pastillero/` (backend, con su historia de git) | `backend/` |
| `PastilleroFirmware/` (firmware, con los cambios sin commitear de `bench_diag`) | `firmware/` |
| `herramientas/` (scripts del chat) | `herramientas/` |
| `4-hardware/` (manual en PDF, fotos originales y recortes) | `docs/hardware/` |
| Archivos de diseño de la carcasa impresa (STL, 3MF o fuente CAD) | `carcasa/` |

**Nunca se sube:** el `.env` del backend, el zip `pastiya-SECRETOS-*`, `node_modules/`, `.pio/` ni `.device-sim`. El respaldo de la flash (`respaldo-flash/`) se queda en la PC. Antes de cada commit se corre el control de fugas `herramientas/env-leak-check.py`.
