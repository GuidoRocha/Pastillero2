# Vectores de prueba HMAC para el firmware

Contrato: spec §7 y [ADR 0017](decisions/0017-detalles-de-hmac.md). Estos vectores los
verifica `tests/unit/hmac.test.ts` en cada CI; si el backend cambiara el string canónico,
este archivo dejaría de ser cierto y el test lo diría.

```
canonical = METHOD + "\n" + PATH + "\n" + TIMESTAMP + "\n" + NONCE + "\n" + sha256hex(BODY)
X-Signature = hex(HMAC-SHA256(secret_bytes, canonical))
```

- `secret_bytes`: los 32 bytes del secreto, no su representación hex.
- `PATH`: pathname sin host ni query.
- `sha256hex(BODY)`: sobre los bytes exactos que se envían; el JSON no se reformatea.
- Todo hex en minúscula.

**Secreto de prueba** (32 bytes, `0x42` repetido; sirve solo para validar la
implementación):

```
4242424242424242424242424242424242424242424242424242424242424242
```

## Vector 1 — sync con body

| Campo           | Valor                                                              |
| --------------- | ------------------------------------------------------------------ |
| método          | `POST`                                                             |
| path            | `/api/v1/devices/sync`                                             |
| X-Timestamp     | `1758470400`                                                       |
| X-Nonce         | `00112233445566778899aabbccddeeff`                                 |
| body            | `{"v":12,"batt_mv":4100,"boot":337,"fw":"1.0.0","reason":"timer"}` |
| sha256(body)    | `dc0863ecd572d143eef1642526fe8c4114c9c03f5b2cc4200a28465230d5a8dd` |
| **X-Signature** | `01ca6f5cf80983f0abbcfc1a24cab936e4f6851a64e4aac3658e0cabe7112e04` |

String canónico exacto (los `\n` son saltos de línea reales, sin `\r`):

```
POST\n/api/v1/devices/sync\n1758470400\n00112233445566778899aabbccddeeff\ndc0863ecd572d143eef1642526fe8c4114c9c03f5b2cc4200a28465230d5a8dd
```

## Vector 2 — events con un evento

| Campo           | Valor                                                                       |
| --------------- | --------------------------------------------------------------------------- |
| método          | `POST`                                                                      |
| path            | `/api/v1/devices/events`                                                    |
| X-Timestamp     | `1758470401`                                                                |
| X-Nonce         | `ffeeddccbbaa99887766554433221100`                                          |
| body            | `{"events":[{"id":"PB-TEST01-1-1","type":"button_press","ts":1758470000}]}` |
| sha256(body)    | `3f96f6ee21672f7742d6f98aacee3030e6d4bc74e7838e14aac48c1f6e075f49`          |
| **X-Signature** | `d9ac2a398e81f251662dd8038e9b8187bda00fe3d37598475a7a6d3090a6da76`          |

## Vector 3 — body vacío

| Campo           | Valor                                                              |
| --------------- | ------------------------------------------------------------------ |
| método          | `POST`                                                             |
| path            | `/api/v1/devices/sync`                                             |
| X-Timestamp     | `1758470402`                                                       |
| X-Nonce         | `0123456789abcdef0123456789abcdef`                                 |
| body            | (vacío, 0 bytes)                                                   |
| sha256(body)    | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| **X-Signature** | `218f503b77bf088045ca8ba87c858f10dd9459ab8701066bfb3a53bfea9c3c24` |

## Cómo reproducirlos con OpenSSL

```bash
printf 'POST\n/api/v1/devices/sync\n1758470402\n0123456789abcdef0123456789abcdef\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' \
  | openssl dgst -sha256 -mac HMAC -macopt hexkey:4242424242424242424242424242424242424242424242424242424242424242
```

Debe imprimir `218f503b77bf088045ca8ba87c858f10dd9459ab8701066bfb3a53bfea9c3c24`.
