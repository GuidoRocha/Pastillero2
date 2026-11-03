# Análisis financiero de PastiYa (28/10/2026)

| Archivo | Qué es |
|---|---|
| `11-ANALISIS-FINANCIERO.docx` | El documento completo, editable en Word |
| `11-ANALISIS-FINANCIERO.pdf` | El mismo documento en PDF, para imprimir o mandar |
| `modelo-financiero.py` | El modelo: recalcula VAN, TIR, recupero, escenarios y gráficos |
| `generar-documento.js` | Arma el .docx a partir de lo que calcula el modelo |
| `resultados.json` | Todos los números que calculó el modelo |
| `caja_acumulada.png`, `unidad.png` | Los gráficos del documento |

## Cómo recalcular si cambia un supuesto

Los supuestos (precio, materiales, mano de obra, comisiones, inflación, monotributo) están arriba de todo en `modelo-financiero.py`, con su fuente al lado.

1. Cambiá el valor en `modelo-financiero.py`.
2. En una terminal, dentro de esta carpeta:

   ```
   python modelo-financiero.py salida
   ```

   Necesita Python con `matplotlib` (`pip install matplotlib`). Deja `resultados.json` y los gráficos en la carpeta `salida`.
3. Para regenerar el Word hace falta Node.js con el paquete `docx` (`npm install docx`):

   ```
   node generar-documento.js salida 11-ANALISIS-FINANCIERO.docx
   ```

Ojo: los textos del documento citan algunos números a mano (por ejemplo, el texto sugerido para el guion). Si cambiás supuestos, revisalos.
