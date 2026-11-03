# Audios de prueba del STT

`npm run eval:stt` transcribe cada audio listado en `transcripts.txt` con el STT del `.env`,
lo compara con el texto real (WER) y pasa la transcripción por el intérprete para ver si el
JSON sale bien. `npm run e2e:real` usa `tts-mx-cada-12-horas.ogg` como el audio de "cada 12
horas" del recorrido de §15.

## Formato de `transcripts.txt`

Una línea por audio; `#` comenta:

```text
archivo | texto real | esperado (opcional)
tts-mx-cada-12-horas.ogg | La blanca es cada 12 horas. | {"intencion":"crear_alarma","intervalo_horas":12}
```

El esperado es un JSON con los mismos campos que `eval/cases.jsonl`. Sin esperado, el JSON
de la transcripción se compara con el que sale del texto real.

## Audios sintéticos (`tts-*.ogg`)

Voces de Windows (`tts-mx-*` = Sabina es-MX, `tts-es-*` = Helena es-ES), pasadas a OGG/Opus
16 kbps mono como una nota de voz. Se regeneran desde `transcripts.txt` con:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/tts-fixtures.ps1
```

Son una cota optimista: voz limpia, sin acento rioplatense ni ruido de fondo.

## Grabaciones reales

La voz de una persona es un dato personal: las grabaciones reales **no se versionan**.
Van en `eval/audio/real/`, que está en `.gitignore`, con su propio `transcripts.txt`:

1. Grabar una nota de voz en Telegram o WhatsApp diciendo algo que diría quien usa el
   pastillero ("la blanca es cada doce horas", "todos los días a las nueve de la noche la
   rosa"). Sin nombres, teléfonos ni datos de salud reales.
2. Exportarla (Telegram Desktop: clic derecho → Guardar como) a `eval/audio/real/`.
3. Agregar la línea en `eval/audio/real/transcripts.txt` con el texto exacto que se dijo.
4. Correr:

```bash
npm run eval:stt -- --file eval/audio/real/transcripts.txt
npm run e2e:real -- --audio eval/audio/real/<archivo>.ogg
```
