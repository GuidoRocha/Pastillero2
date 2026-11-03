# 0017 — Detalles de HMAC y rate limit que §7 no fija

Fecha: 2026-09-22 · Estado: aceptada · Etapa 1

## Contexto

§7 define el string canónico, la ventana de 300 s, el nonce de 16 bytes, el 401 sin
detalle y el rate limit de 60 / 10 min. Deja sin fijar varias cosas que el firmware y el
backend tienen que acordar byte a byte, y una decisión de orden que cambia quién puede
bloquear a quién.

## Decisión

| Punto                 | Decisión                                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encoding del secreto  | Se imprime en **hex** (64 caracteres). La clave del HMAC son los 32 bytes crudos, no el texto hex.                                                                                                                                                |
| `method`              | En mayúsculas.                                                                                                                                                                                                                                    |
| `path`                | El **pathname** sin query string ni host: `/api/v1/devices/sync`. Los prefijos de versión forman parte del path.                                                                                                                                  |
| `timestamp`           | Entero de segundos unix, en decimal sin ceros a la izquierda, tal cual va en `X-Timestamp`.                                                                                                                                                       |
| `nonce`               | Exactamente 32 caracteres `[0-9a-f]` (hex minúscula). Cualquier otra cosa es 401.                                                                                                                                                                 |
| `sha256hex(body)`     | Sobre los bytes crudos del body tal como llegan. Body vacío = `e3b0c442…b855`.                                                                                                                                                                    |
| Firma                 | 64 caracteres hex minúscula. Comparación en tiempo constante; largo distinto es rechazo directo.                                                                                                                                                  |
| Content-Type          | `application/json`. El parser guarda los bytes crudos para firmar.                                                                                                                                                                                |
| Anti-replay           | Unicidad `(device_id, nonce)` en la base. No hace falta una ventana propia: un nonce de hace más de 300 s ya cae por timestamp, y la retención (etapa 5) purga la tabla a diario. El insert del nonce va **fuera** de la transacción del request. |
| Orden de chequeos     | headers → ventana de tiempo → existencia del pastillero → firma → nonce → rate limit.                                                                                                                                                             |
| Rate limit            | **Después** de autenticar, por `device_code`, ventana deslizante en memoria del proceso. 429 con `Retry-After`.                                                                                                                                   |
| Secreto indescifrable | 401 al pastillero, `error` en el log: la KEK cambió o la fila está corrupta; no es culpa del firmware.                                                                                                                                            |

**Vectores de prueba**: `docs/hmac-test-vectors.md`, generados con una implementación
independiente y verificados por `tests/unit/hmac.test.ts`. Si alguien cambia el string
canónico, CI se pone en rojo antes de que el firmware se entere.

## Por qué el rate limit va después de autenticar

Si fuera antes, cualquiera que conozca un `device_code` (está impreso en la caja) podría
agotar su cupo y dejar sin servicio a ese pastillero con 60 requests basura. Después de
autenticar, solo el propio pastillero puede gastarlo: el rate limit protege al servidor de
un firmware en loop, que es el riesgo real. Verificar una firma HMAC cuesta un SHA-256; no
es un vector de agotamiento.

## Consecuencias

- Es por proceso: dos réplicas del backend darían 120 / 10 min. Aceptable en el prototipo
  (una réplica); cuando haya más de una, pasa a Postgres o se quita.
- El firmware que mande `X-Nonce` en mayúsculas o el path con host recibe 401 sin
  explicación; los vectores de prueba son la forma de detectarlo antes de imprimir cajas.
