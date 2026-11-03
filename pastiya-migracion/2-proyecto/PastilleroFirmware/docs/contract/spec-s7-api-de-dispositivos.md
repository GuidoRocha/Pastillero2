## 7. API de dispositivos

**Autenticación** (todas las rutas `/api/v1/devices/*`):

- Headers: `X-Device-Id`, `X-Timestamp` (unix segundos), `X-Nonce` (16 bytes hex), `X-Signature`.
- `X-Signature = hex(HMAC-SHA256(secret, method + "\n" + path + "\n" + timestamp + "\n" + nonce + "\n" + sha256hex(body)))`.
- Rechazar si `|now - timestamp| > 300 s`, si el nonce ya se vio para ese device en los últimos 10 min, o si la comparación (timing-safe) falla. Responder `401` sin detalle.
- Rate limit por device: 60 requests / 10 min.
- Provisioning: `scripts/provision-device.ts` genera `device_code` (formato `PB-XXXXXX`, sin O/0/I/1) y un secreto de 32 bytes; imprime ambos una sola vez.

**`POST /api/v1/devices/sync`**

```json
// request
{ "v": 12, "batt_mv": 4100, "boot": 337, "fw": "1.0.0", "reason": "timer" }
// reason: timer | alarm | button | change | boot

// response si cambió
{ "v": 13, "now": 1758470400, "next_sync_s": 3600,
  "alarms": [
    { "i": 1, "t": "08:00", "d": 127, "p": 0, "n": "rosa", "a": 1 },
    { "i": 2, "t": "20:00", "d": 127, "p": 1, "n": "rosa", "a": 1 }
  ] }
// response si no cambió
{ "v": 12, "now": 1758470400, "next_sync_s": 3600 }
```

`i` = `local_id`, `t` = hora local, `d` = bitmask de días, `p` = período (0 día, 1 noche), `n` = etiqueta (≤ 24 caracteres, sin acentos raros), `a` = activa. `now` permite al firmware corregir el DS3231. Cada sync actualiza `last_seen_at`, `battery_mv`, `fw_version`.

**`POST /api/v1/devices/events`** (lote, idempotente)

```json
{ "events": [
  { "id": "PB-0001A2-337-1", "type": "alarm_started", "ts": 1758470400, "alarm": 1 },
  { "id": "PB-0001A2-337-2", "type": "missed",        "ts": 1758470580, "alarm": 1 },
  { "id": "PB-0001A2-337-3", "type": "confirmed",     "ts": 1758470700, "alarm": 1 },
  { "id": "PB-0001A2-337-4", "type": "button_press",  "ts": 1758470000 },
  { "id": "PB-0001A2-337-5", "type": "local_change",  "ts": 1758470900, "base_v": 12,
    "alarms": [ { "i": 1, "t": "08:30", "d": 127, "p": 0, "n": "rosa", "a": 1 } ] },
  { "id": "PB-0001A2-337-6", "type": "battery", "ts": 1758470000, "mv": 3400 }
]}
// response
{ "ok": true, "accepted": ["PB-0001A2-337-1"], "duplicates": [], "v": 13 }
```

Tipos: `alarm_started`, `missed`, `confirmed`, `button_press` (botón fuera de una alarma: sirve para vincular, §9), `local_change`, `battery`, `boot`. Un evento desconocido se guarda y se loguea; no rompe el lote.

> **Regla de contrato para `local_change`.** El firmware manda **un solo** `local_change` al salir del modo configuración, con el set completo; nunca uno por cada tecla. Las alarmas creadas en el pastillero llevan un `i` provisorio (≥ 30000, sin repetir hasta el próximo sync); el servidor lo guarda como alias (`alarm.provisional_id`) y acepta eventos de toma con ese `i` hasta que el pastillero adopte el `local_id` real en el siguiente sync ([ADR 0020](decisions/0020-ids-provisorios.md)). El servidor no agrupa `local_change`: cada uno genera su aviso.
>
> La respuesta lleva además `rejected: [{ id, reason }]` (campo aditivo): eventos guardados como recibidos pero sin efecto porque su payload no pasó la validación, por ejemplo un `local_change` con dos alarmas solapadas. Un evento `rejected` figura también en `accepted`. Semántica completa de `local_change` y del set compacto en [ADR 0016](decisions/0016-semantica-de-local-change.md); detalles del HMAC que este párrafo no fija (encoding del secreto, `path`, nonce, orden de chequeos, rate limit) en [ADR 0017](decisions/0017-detalles-de-hmac.md) y vectores de prueba en [hmac-test-vectors.md](hmac-test-vectors.md).

