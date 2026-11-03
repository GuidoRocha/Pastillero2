// Genera 11-ANALISIS-FINANCIERO.docx a partir de finout/resultados.json y los graficos.
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType,
  AlignmentType, HeadingLevel, ImageRun, LevelFormat, BorderStyle, Footer, PageNumber, PageBreak,
} = require("docx");

const [, , inDir, outFile] = process.argv;
const R = JSON.parse(fs.readFileSync(path.join(inDir, "resultados.json"), "utf8"));
const P = R.propio;
const BASE = P["Base"], PES = P["Pesimista (volumen del documento)"], OPT = P["Optimista (volumen de la planilla)"];
const W = 9638; // ancho util A4 con margenes de 2 cm

const nf = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const $ = (n) => (n < 0 ? "−$ " + nf.format(-n) : "$ " + nf.format(n));
const pct = (n) => (n === null || n === undefined ? "no existe" : nf1.format(n) + " %");
const pb = (n) => (n === null || n === undefined ? "no recupera" : nf1.format(n) + " meses");

// ---------------------------------------------------------------- helpers de formato
function runs(text, base = {}) {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((t) =>
    t.startsWith("**") ? new TextRun({ ...base, text: t.slice(2, -2), bold: true }) : new TextRun({ ...base, text: t }));
}
const p = (text, opts = {}) => new Paragraph({ children: runs(text), spacing: { after: 120 }, ...opts });
const small = (text) => new Paragraph({ children: runs(text, { size: 17, color: "555555" }), spacing: { after: 120 } });
// cada titulo arranca una lista numerada nueva (vuelve a 1)
let listInstance = 0;
const h1 = (text) => { listInstance++; return new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(text)], pageBreakBefore: true }); };
const h2 = (text) => { listInstance++; return new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(text)] }); };
const bullet = (text, level = 0) => new Paragraph({ numbering: { reference: "vinetas", level }, children: runs(text), spacing: { after: 60 } });
const num = (text) => new Paragraph({ numbering: { reference: "numeros", level: 0, instance: listInstance }, children: runs(text), spacing: { after: 60 } });
const callout = (text) => new Paragraph({
  children: runs(text), spacing: { before: 120, after: 160 }, shading: { type: ShadingType.CLEAR, fill: "EAF1FB" },
  border: { left: { style: BorderStyle.SINGLE, size: 18, color: "2F6FDE", space: 8 } }, indent: { left: 200, right: 200 },
});
const warn = (text) => new Paragraph({
  children: runs(text), spacing: { before: 120, after: 160 }, shading: { type: ShadingType.CLEAR, fill: "FDF1E7" },
  border: { left: { style: BorderStyle.SINGLE, size: 18, color: "D9822B", space: 8 } }, indent: { left: 200, right: 200 },
});

const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: "C9D1DC" };
function table(headers, rows, widths, opts = {}) {
  const total = widths.reduce((a, b) => a + b, 0);
  const mk = (txt, i, head, rowIdx) => new TableCell({
    width: { size: widths[i], type: WidthType.DXA },
    borders: { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder },
    shading: head ? { type: ShadingType.CLEAR, fill: "1F3A5F" } : (opts.highlight && opts.highlight.includes(rowIdx) ? { type: ShadingType.CLEAR, fill: "E8F5EC" } : (rowIdx % 2 ? { type: ShadingType.CLEAR, fill: "F5F7FA" } : undefined)),
    margins: { top: 50, bottom: 50, left: 90, right: 90 },
    children: [new Paragraph({
      alignment: i > 0 && !opts.leftAll ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: runs(String(txt), head ? { bold: true, color: "FFFFFF", size: 18 } : { size: 18 }),
    })],
  });
  return new Table({
    width: { size: total, type: WidthType.DXA }, columnWidths: widths,
    rows: [new TableRow({ tableHeader: true, children: headers.map((h, i) => mk(h, i, true, -1)) }),
      ...rows.map((r, ri) => new TableRow({ children: r.map((c, i) => mk(c, i, false, ri)) }))],
  });
}
const gap = () => new Paragraph({ children: [], spacing: { after: 80 } });
const img = (file, w, h) => new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { before: 120, after: 120 },
  children: [new ImageRun({ type: "png", data: fs.readFileSync(path.join(inDir, file)), transformation: { width: w, height: h } })],
});

// ---------------------------------------------------------------- contenido
const A = R.A, B = R.B, D = R.desarrollo, S = P.supuestos;
const children = [];
const add = (...xs) => children.push(...xs);

// Portada
add(
  new Paragraph({ spacing: { before: 2400, after: 200 }, children: [new TextRun({ text: "PastiYa", size: 72, bold: true, color: "1F3A5F" })] }),
  new Paragraph({ spacing: { after: 400 }, children: [new TextRun({ text: "Análisis financiero completo", size: 40, color: "2F6FDE" })] }),
  p("Revisión de la planilla y del documento del grupo, precios reales relevados en Argentina, impuestos, horas de trabajo, VAN, TIR, período de recupero, punto de equilibrio, escenarios y sensibilidad."),
  gap(),
  p("**Proyecto:** PastiYa, pastillero inteligente con alarma, aviso a la familia por Telegram y asistente con IA."),
  p("**Grupo (6º Economía):** Julieta Berterreix, Victoria Materán, Adriel Rocha, Felipe Rueda, Jana Schuon."),
  p("**Fecha de los datos:** 28/10/2026. Precios en pesos argentinos de octubre de 2026, salvo que se diga otra cosa."),
  gap(),
  small("Cómo leer este documento: la sección 1 resume todo en una página y la 2 explica cada indicador. Las secciones 3 y 4 revisan los dos modelos que armó el grupo (la planilla y el documento). Las secciones 5 a 7 juntan los datos reales: precios, impuestos y horas de trabajo. La 8 es un modelo propio con esos datos, la 9 compara todo en una tabla y la 10 dice qué conviene decir en la presentación. Las fuentes están al final, con fecha de consulta."),
);

// 1. Resumen ejecutivo
add(
  h1("1. Resumen ejecutivo"),
  p("El grupo armó **dos modelos distintos** que no coinciden entre sí: la **planilla** (modelo A: precio $75.000, costo $40.720, 465 unidades en 3 años) y el **documento del guion** (modelo B: precio $80.000, costo $50.650, 162 unidades). Los dos dan un proyecto muy rentable, pero los dos dejan afuera costos que en la realidad existen y usan una tasa de descuento demasiado baja para la Argentina de hoy."),
  h2("Lo que encontramos en sus números"),
  bullet("**Planilla (A):** las cuentas internas están bien hechas y se reproducen exactas. Errores: el mes 1 muestra ingresos de $75.000 pero el flujo usa $450.000; el año 1 suma **81** unidades, no 83; el 3,5 % de Ingresos Brutos no corresponde a un monotributista; en el año 3 se pasan de la categoría A del monotributo."),
  bullet("**Documento (B):** la TIR de 195 % se reproduce. El **VAN de $1.969.187 no sale con el 17 %**: con sus propios flujos da **" + $(B.van_17_anual_informado) + "** (su número corresponde a una tasa de ~" + nf1.format(B.tasa_que_da_su_van) + " %). Los resultados de 2028 y 2029 tampoco salen de sus supuestos: deberían ser " + $(B.flujos_recalculados[1]) + " y " + $(B.flujos_recalculados[2]) + ". El recupero de 7 meses (6 en el guion) no coincide con sus flujos anuales, que dan unos 15 meses."),
  bullet("**Tasa de descuento:** el 17 % anual es **menor que la inflación esperada para 2027 (21,2 %)** y menor que un plazo fijo (16–21 % TNA). En términos reales es una tasa negativa (≈ −3,5 %). Una tasa razonable para un emprendimiento chico en pesos es **~40 % nominal** (≈ 16 % real)."),
  h2("Lo que da con precios reales (modelo propio)"),
  p("Con componentes a precio de octubre de 2026, mano de obra de armado, comisión de cobro, envío, garantía, servidor, publicidad y monotributo unificado de CABA, el costo variable real es **" + $(BASE.cv_unit_minorista) + " por unidad** en lotes chicos (" + $(BASE.cv_unit_volumen) + " desde 10 por mes) y los costos fijos son **" + $(BASE.fijos_mes) + " por mes**. A $80.000 por unidad:"),
  table(["Escenario", "Unidades 3 años", "VAN al 40 %", "TIR anual", "Recupero"],
    [["Pesimista (volúmenes del documento: 24/60/78)", nf.format(PES.unidades.reduce((a, b) => a + b)), $(PES.metricas.van["40% (recomendada)"]), pct(PES.metricas.tir_anual), pb(PES.metricas.payback_meses)],
     ["Base (60/144/210)", nf.format(BASE.unidades.reduce((a, b) => a + b)), $(BASE.metricas.van["40% (recomendada)"]), pct(BASE.metricas.tir_anual), pb(BASE.metricas.payback_meses)],
     ["Optimista (volúmenes de la planilla: 81/138/246)", nf.format(OPT.unidades.reduce((a, b) => a + b)), $(OPT.metricas.van["40% (recomendada)"]), pct(OPT.metricas.tir_anual), pb(OPT.metricas.payback_meses)]],
    [3838, 1300, 1700, 1300, 1500], { highlight: [1] }),
  gap(),
  callout("**Conclusión:** PastiYa **sí es rentable**, pero no con 2 o 3 ventas por mes como dice el documento: el punto de equilibrio real es de **~" + nf1.format(BASE.pe_minorista) + " unidades por mes** al principio (~" + nf1.format(BASE.pe_volumen) + " cuando se compra por volumen). Con unas 5 por mes el primer año y 12 a 17 por mes después, el VAN al 40 % es de **" + $(BASE.metricas.van["40% (recomendada)"]) + "**, la TIR de **" + pct(BASE.metricas.tir_anual) + "** anual y la inversión se recupera en **~17 meses**. Hace falta tener **~" + $(Math.round(-BASE.metricas.caja_minima / 10000) * 10000) + "** disponibles, no $164.050, porque el primer año da pérdida. Y conviene **vender directo**: por Mercado Libre la comisión y el envío se comen el margen y el VAN da negativo."),
  warn("**El desarrollo no está en el VAN.** Las ~" + nf.format(D.horas_min) + "–" + nf.format(D.horas_max) + " horas de programación y diseño que ya se hicieron valen entre " + $(D.costo_min) + " y " + $(D.costo_max) + " a precio de mercado. Se tratan como costo hundido (ya está hecho y no se recupera vendiendo o no). Si se cobraran, el proyecto no se pagaría en 3 años: es lo normal en un emprendimiento que arranca con trabajo propio."),
);

// 2. Conceptos
add(
  h1("2. Cómo se calcula cada indicador"),
  bullet("**Flujo de fondos:** lo que entra menos lo que sale cada mes. El mes 0 es la inversión inicial (diciembre de 2026) y los meses 1 a 36 son 2027, 2028 y 2029."),
  bullet("**VAN (valor actual neto):** suma de todos los flujos traídos a hoy con una tasa de descuento. Si es positivo, el proyecto rinde más que la alternativa que representa la tasa. Fórmula: VAN = Σ Fₜ / (1 + r)ᵗ."),
  bullet("**TIR (tasa interna de retorno):** la tasa que hace VAN = 0. Con flujos mensuales da una TIR mensual; la anual es (1 + TIR mensual)¹² − 1."),
  bullet("**Recupero (payback):** el mes en el que la caja acumulada vuelve a cero."),
  bullet("**Punto de equilibrio:** unidades por mes que cubren los costos fijos. PE = costos fijos / (precio − costo variable unitario)."),
  bullet("**Caja mínima:** el peor saldo acumulado. Es la plata que realmente hay que poner, aunque la inversión inicial sea menor."),
  h2("Tasa nominal y tasa real"),
  p("Si los flujos están en **pesos corrientes** (los precios suben con la inflación), hay que descontarlos con una **tasa nominal**. Si están en **pesos constantes** (precios fijos, como la planilla), hay que usar una **tasa real**. Mezclar las dos cosas infla el VAN."),
  p("**Tasa que proponemos: 40 % nominal anual** (≈ 2,8 % mensual efectivo), que equivale a ~16 % real con la inflación esperada de 2027. Sale de sumar a la tasa en pesos sin riesgo (TAMAR 23,75 %, que apenas le gana a la inflación esperada de 21,2 %) una prima de riesgo de Argentina de ~13,9 % (Damodaran, enero 2026). La sensibilidad muestra también 17 %, 25 % y 60 %."),
  table(["Referencia (octubre 2026)", "Tasa"],
    [["Plazo fijo minorista a 30 días", "16–21 % TNA"], ["BADLAR bancos privados", "21,63 % TNA"], ["TAMAR bancos privados", "23,75 % TNA"],
     ["Inflación esperada 2027 (REM BCRA)", "21,2 %"], ["Tasa del grupo", "17 % (≈ −3,5 % real)"], ["Tasa propuesta", "40 % nominal (≈ 16 % real)"]],
    [6638, 3000], { highlight: [5] }),
);

// 3. Modelo A
add(
  h1("3. Revisión de la planilla (modelo A)"),
  p("La planilla trabaja en **pesos constantes**: precio de $75.000 y costos fijos durante los 3 años. Costo por unidad de $40.720 (materiales $28.120, mano de obra $11.100, costos indirectos $1.500). Inversión: producir las primeras 6 unidades ($244.320). Recalculamos todo mes por mes."),
  h2("Qué está bien"),
  bullet("Las cuentas internas se reproducen exactas: año 1 " + $(A.flujos_anuales_orig[0]) + ", año 2 " + $(A.flujos_anuales_orig[1]) + ", año 3 " + $(A.flujos_anuales_orig[2]) + "."),
  bullet("Los $49.527,18 del monotributo son exactamente la **categoría A nacional** vigente desde el 01/08/2026."),
  bullet("Está bien separar costos variables, fijos e impuestos, y desglosar el costo por componente."),
  h2("Errores y omisiones"),
  num("**Mes 1:** la fila de ingresos dice $75.000, pero el flujo ($384.722,82) se calcula con $450.000 (6 unidades). Es un error de tipeo de la celda."),
  num("**Unidades del año 1:** 6×6 + 7×3 + 8×3 = **81**, no 83. Con 83 el resumen anual no cierra."),
  num("**Ingresos Brutos 3,5 %:** un monotributista de CABA o de Provincia de Buenos Aires no paga un porcentaje: paga un **monto fijo** dentro del Monotributo Unificado ($30.025 por mes en CABA o $10.010 en PBA, categoría A). El 3,5 % es del régimen general."),
  num("**Categoría del monotributo:** el año 3 factura $18.450.000, más que el tope de la categoría B ($17,6 millones). Pasa a la **categoría C** ($64.530,58 + IIBB $61.675 en CABA)."),
  num("**Diseño y programación por unidad:** \"diseño $3.000\", \"diseño 3D $500\" y \"programador $2.600\" se cargan en cada pastillero, pero son trabajos que se hacen una vez. Sí corresponde cargar el armado y la soldadura."),
  num("**Faltan costos reales:** comisión de cobro (Mercado Pago ≈ 5,2 % con IVA), envío, publicidad ($0), garantía y reposiciones, y la compra de herramientas (se amortiza un soldador y una impresora que la inversión no incluye). El servidor ($400 por unidad) es un costo fijo, no por unidad."),
  num("**Inversión irreal:** con solo $244.320 iniciales y ganancia desde el mes 1, la TIR mensual da **" + nf1.format(A.orig.tir_mensual) + " %** y el recupero **" + nf1.format(A.orig.payback_meses) + " meses**. Anualizada, esa TIR es un número sin sentido (millones de %). Pasa porque la inversión es muy chica frente a los flujos, no porque el negocio sea extraordinario."),
  h2("Resultado recalculado"),
  table(["Planilla", "Como está", "Corregida (monotributo unificado CABA + recategorización)"],
    [["Flujo año 1", $(A.flujos_anuales_orig[0]), $(A.flujos_anuales_corr[0])], ["Flujo año 2", $(A.flujos_anuales_orig[1]), $(A.flujos_anuales_corr[1])],
     ["Flujo año 3", $(A.flujos_anuales_orig[2]), $(A.flujos_anuales_corr[2])],
     ["VAN al 17 %", $(A.orig.van["17% (grupo)"]), $(A.corregido.van["17% (grupo)"])], ["VAN al 40 %", $(A.orig.van["40% (recomendada)"]), $(A.corregido.van["40% (recomendada)"])],
     ["TIR mensual", pct(A.orig.tir_mensual), pct(A.corregido.tir_mensual)], ["Recupero", pb(A.orig.payback_meses), pb(A.corregido.payback_meses)]],
    [2638, 2800, 4200]),
  gap(),
  small("Los VAN de la planilla se calcularon con tasa mensual efectiva equivalente a la anual. Como la planilla está en pesos constantes, lo correcto sería una tasa real: el 40 % nominal equivale a ~16 % real, así que la fila \"VAN al 17 %\" es la más cercana a lo correcto para este modelo. Aun así queda muy alto, porque faltan los costos del punto 6."),
);

// 4. Modelo B
add(
  h1("4. Revisión del documento (modelo B)"),
  p("El documento trabaja con **flujos anuales**: inversión $164.050 (un mes de costos fijos de $12.100 + 3 unidades a $50.650), precio $80.000 / $85.000 / $90.000, costo variable $50.650 y costos fijos de $61.627,18 por mes (monotributo $49.527,18 + mano de obra $10.600 + indirectos $1.500)."),
  h2("Qué está bien"),
  bullet("La **TIR del 195 %** se reproduce: con sus flujos da " + pct(B.tir_anual_informado) + "."),
  bullet("El **punto de equilibrio** de 2,1 unidades por mes es correcto con sus supuestos: 61.627,18 / (80.000 − 50.650) = " + nf1.format(B.pe_sin_iibb) + "."),
  bullet("Es más prudente que la planilla en costo (incluye impresión 3D) y en volumen."),
  h2("Errores y omisiones"),
  num("**El VAN no sale con el 17 %.** Con los flujos −164.050 / −102.326 / 1.082.474 / 1.926.951 y 17 % anual, el VAN es **" + $(B.van_17_anual_informado) + "**, no $1.969.187,44. Ese número corresponde a una tasa de ~" + nf1.format(B.tasa_que_da_su_van) + " %. Al 40 % da " + $(B.van_40_informado) + "."),
  num("**2028 y 2029 no salen de sus supuestos.** 60 × 85.000 − 60 × 50.650 − 12 × 61.627,18 − 3,5 % = **" + $(B.flujos_recalculados[1]) + "** (el documento dice $1.082.474,04). 2029: **" + $(B.flujos_recalculados[2]) + "** (dice $1.926.951,38). Con los números corregidos el VAN al 17 % sería " + $(B.van_17_recalculado) + " y la TIR " + pct(B.tir_recalculada) + "."),
  num("**El recupero no es de 7 meses (ni de 6, como dice el guion).** Después del año 1 la caja acumulada es −$266.376; el año 2 deja ~$90.000 por mes, así que se recupera hacia el **mes 15**."),
  num("**Tasa mensual:** 17 % / 12 = 1,42 % es la tasa nominal; la mensual efectiva equivalente es 1,32 %. Y el 17 % es bajo (ver sección 2). Además, los precios suben con la inflación (80 → 85 → 90 mil) pero el costo variable y los fijos quedan congelados: eso infla los resultados de 2028 y 2029."),
  num("**Ingresos Brutos 3,5 %** y monotributo de **categoría A** fija: mismo problema que la planilla. El PE con el 3,5 % sería " + nf1.format(B.pe_con_iibb) + "."),
  num("**Costo variable:** suma \"impresión 3D $20.000\" y además \"plástico $4.000\". Si la carcasa se manda a imprimir, el plástico ya está incluido (posible doble conteo). Faltan comisión de cobro, envío y garantía."),
  num("**Mano de obra de $10.600 por mes:** alcanza para ~2 horas de un operario (UOM ≈ $5.000–6.900 por hora). Armar, soldar, probar y cargar el firmware lleva ~2 horas **por pastillero**."),
  num("**Inversión:** no incluye herramientas ni cubre la pérdida del año 1 (−$102.326). La plata que hay que tener es al menos $266.376."),
  num("**La planilla y el documento se contradicen** en precio (75 vs 80 mil), costo (40.720 vs 50.650) y volumen (465 vs 162 unidades). En la presentación conviene mostrar uno solo."),
);

// 5. Precios reales
add(
  h1("5. Precios reales relevados (28/10/2026)"),
  h2("Componentes por unidad"),
  p("Precios minoristas de Mercado Libre, Candy-HO y TodoMicro para comprar de a pocas unidades. El \"volumen\" es comprando 10 a 100 unidades de cada cosa; \"AliExpress\" es con módulos importados, sin contar el costo de importación."),
  table(["Componente", "Minorista", "Planilla", "Documento"],
    [["Placa Wemos D1 mini (ESP8266)", "$ 7.442", "$ 6.500", "$ 6.500"], ["Pantalla LCD 16×2 con I2C", "$ 6.930", "$ 6.500", "$ 6.500"],
     ["Buzzer", "$ 3.881", "$ 2.000", "$ 3.000"], ["LED", "$ 304", "$ 500", "$ 900"], ["Transistor 2N2222A", "$ 357", "$ 100", "$ 100"],
     ["Resistencias (4)", "$ 222", "$ 1.400", "$ 1.400"], ["Pulsadores", "$ 882", "$ 600", "$ 600"], ["Placa perforada", "$ 2.844", "$ 2.000", "$ 2.000"],
     ["Portapilas 3×AA con interruptor", "$ 2.990", "$ 2.000", "$ 3.000"], ["3 pilas AA", "$ 3.600", "$ 1.750", "$ 1.750"],
     ["Carcasa de PLA impresa en casa", "$ 8.200", "$ 4.000", "$ 24.000 (3D + plástico)"], ["Cables, termocontraíble, estaño, tornillos", "$ 1.533", "$ 450", "$ 500"],
     ["Caja y manual impreso", "$ 749", "$ 320", "$ 400"], ["**Total materiales**", "**$ 39.934**", "**$ 28.120**", "**$ 50.650**"],
     ["Total comprando por volumen", "$ 32.117", "", ""], ["Total con módulos de AliExpress", "$ 24.683", "", ""]],
    [3838, 1800, 1700, 2300], { highlight: [13] }),
  gap(),
  small("La carcasa impresa afuera cuesta entre $14.000 y $35.000 según el tamaño; el PLA sale ~$18.000 el kilo. Imprimir en casa es mucho más barato, pero suma horas de impresora."),
  h2("Competencia"),
  table(["Producto", "Precio", "Qué hace"],
    [["Pastillero Lisfar PTF-58 (Dr. Zeta)", "$ 40.899", "Alarma simple, sin conectividad"], ["Pastilleros con alarma en Mercado Libre", "$ 12.990 – 133.799", "Alarmas, sin avisos a la familia"],
     ["e-pill importado (Desertcart)", "$ 209.845", "Alarma con voz, importado"], ["Dispensadores Wi-Fi (LiveFine, Betlife)", "USD 98 – 200", "Pago único, no se venden acá"],
     ["Hero (EE. UU.)", "USD 30 – 60 por mes", "Dispensador con abono"], ["MedMinder (EE. UU.)", "USD 40 – 125 por mes", "Dispensador con abono"],
     ["LiviPod (EE. UU.)", "USD 293", "Pago único"], ["**PastiYa**", "**$ 80.000 (≈ USD 51)**", "**Alarma, avisos por Telegram, bot con IA, sin abono**"]],
    [3638, 2400, 3600], { leftAll: true, highlight: [7] }),
  gap(),
  p("No encontramos ningún pastillero conectado de fabricación argentina. PastiYa cuesta el doble que un pastillero con alarma común, pero hace mucho más (avisos a la familia y bot), y cuesta menos de la mitad que el importado más parecido. **Hay margen para cobrar más que $80.000**: ver la sensibilidad."),
  h2("Mercado"),
  bullet("En Argentina hay **5,46 millones de personas de 65 años o más** (11,9 % de la población, Censo 2022)."),
  bullet("El **42,3 %** de los afiliados de PAMI toma 5 o más medicamentos (UNR): son unos 2,3 millones de personas."),
  bullet("Hay entre **400.000 y 503.000 personas con demencia** (ADI 2015; medios 2023), con una proyección de 1,18 millones para 2050."),
  bullet("La adherencia promedio a tratamientos crónicos es del **50 %** (OMS)."),
  p("El escenario base vende 210 unidades en 2029: es el **0,01 %** de las personas mayores polimedicadas. El límite no es el mercado, sino llegar a los clientes (publicidad, farmacias, médicos, obras sociales)."),
);

// 6. Impuestos, comisiones y operación
add(
  h1("6. Impuestos, comisiones y costos de operación"),
  h2("Monotributo (venta de cosas muebles, desde el 01/08/2026)"),
  p("El monotributista no cobra IVA (emite Factura C), así que **el precio es precio final** y el IVA de lo que compra (componentes, comisiones, servidor) es costo. Desde 2026 los Ingresos Brutos de CABA y de PBA se pagan en la misma cuota (Monotributo Unificado)."),
  table(["Categoría", "Tope anual de ventas", "Cuota nacional", "IIBB CABA", "Total CABA", "IIBB PBA"],
    [["A", "$ 12.009.410", "$ 49.527", "$ 30.025", "$ 79.552", "$ 10.010"], ["B", "$ 17.595.183", "$ 56.379", "$ 43.990", "$ 100.369", "$ 16.275"],
     ["C", "$ 24.670.494", "$ 64.531", "$ 61.675", "$ 126.206", "—"], ["D", "$ 30.628.651", "$ 82.565", "$ 76.570", "$ 159.135", "—"]],
    [1200, 2138, 1600, 1500, 1700, 1500]),
  gap(),
  p("A $80.000, la categoría A alcanza para ~150 unidades por año. Los topes se actualizan con la inflación, así que el escenario base sigue en la A hasta 2028 y pasa a la B en 2029; el optimista llega a la C. Si los 5 integrantes facturan por separado, cada uno paga su propia cuota: conviene que facture una sola persona o armar una sociedad más adelante."),
  warn("**Ojo:** para inscribirse en el monotributo hay que ser mayor de edad o tener autorización. Si alguno del grupo es menor de 18, consulten con un contador antes de presentar esto como plan real."),
  h2("Cobro y venta"),
  table(["Canal", "Costo", "Para una venta de $80.000"],
    [["Mercado Pago, link de pago al instante", "6,39 % + IVA", "$ 6.186"], ["Mercado Pago, link a 10 días (usado en el modelo)", "4,29 % + IVA", "$ 4.153"],
     ["Mercado Pago, link a 35 días", "1,79 % + IVA", "$ 1.733"], ["Transferencia o QR con dinero en cuenta", "0 – 0,8 % + IVA", "$ 0 – 774"],
     ["Mercado Libre (comisión + envío gratis obligatorio)", "12–17,5 % + IVA + envío ~$5.000–8.000", "≈ $ 21.000"]],
    [4438, 2800, 2400]),
  h2("Servidor e inteligencia artificial"),
  table(["Concepto", "Precio publicado", "Por mes en pesos"],
    [["Servidor Hetzner CX23 (2 vCPU, 4 GB)", "€ 5,99 + IVA", "$ 13.000"], ["Dominio .com.ar", "$ 8.500 por año", "$ 708"],
     ["Gemini 3.5 Flash-Lite (texto y audio del bot)", "USD 0,30 / 2,50 por millón de tokens", "$ 5.000 (con margen)"], ["Groq Whisper (audios)", "USD 0,04 por hora de audio", "incluido arriba"],
     ["Telegram", "Gratis", "$ 0"], ["WhatsApp Business (alternativa)", "$ 37,68 por mensaje", "no se usa"]],
    [4038, 3200, 2400]),
  gap(),
  small("Hoy el servidor corre en la PC de la casa, con un túnel gratuito. Para vender en serio hace falta un servidor en la nube; por eso el modelo propio lo incluye desde el mes 1. Medimos ~USD 0,0018 de IA por cada vinculación completa con el bot: aun con 200 clientes el costo de IA es chico."),
);

// 7. Horas de trabajo
add(
  h1("7. Horas de trabajo y valor del desarrollo"),
  h2("Lo que ya se hizo"),
  p("El sistema tiene **~" + nf.format(D.lineas_codigo) + " líneas de código** propias: ~12.500 del servidor y el bot (TypeScript) y ~11.000 del firmware del pastillero (C++), más pruebas automáticas (335 del servidor y 188 del firmware), diseño electrónico, soldadura, carcasa 3D, manual y documentación."),
  p("A un ritmo profesional de 15 a 25 líneas probadas por hora, son **" + nf.format(D.horas_min) + " a " + nf.format(D.horas_max) + " horas**. A tarifa de programador semi-senior en Argentina ($9.400 a $17.500 por hora, junio 2026), contratarlo costaría:"),
  table(["Supuesto", "Horas", "Tarifa por hora", "Costo"],
    [["Mínimo", nf.format(D.horas_min), "$ 9.400", $(D.costo_min)], ["Central", "1.200", "$ 12.000", $(D.desarrollo_central)], ["Máximo", nf.format(D.horas_max), "$ 17.500", $(D.costo_max)]],
    [2638, 2000, 2400, 2600]),
  gap(),
  p("Ese trabajo es un **costo hundido**: ya está hecho y no cambia según se decida vender o no, así que no entra en el VAN del negocio. Pero conviene mostrarlo como **el activo principal del proyecto**. Si se sumara como inversión, el VAN al 40 % del escenario base pasaría a **" + $(D.van40_base_con_desarrollo) + "**."),
  h2("Horas por cada pastillero"),
  table(["Tarea", "Horas", "Tarifa de referencia"],
    [["Soldar la placa y el cableado", "1,0", "UOM rama 17 oficial: $6.450/h"], ["Armar en la carcasa", "0,3", ""], ["Cargar el firmware y probar alarmas, Wi-Fi y botones", "0,4", ""], ["Embalar y entregar", "0,3", ""],
     ["**Total por unidad (modelo propio: 2 h × $6.000)**", "**2,0**", "**$ 12.000**"]],
    [4838, 1400, 3400]),
  gap(),
  small("Referencias de convenio: UOM CCT 260/75 rama 17, octubre 2026, de $4.665 a $6.942 por hora; rama 8 Electrónica ~$4.540 a $4.956 (agosto 2026). La impresión 3D de la carcasa lleva ~3 a 5 horas de máquina, pero casi sin atención."),
);

// 8. Modelo propio
const anual = (sc) => sc.anual.map((y, i) => [String(2027 + i), nf.format(y.unidades), $(y.ingresos), $(y.costos_variables), $(y.fijos), $(y.neto)]);
add(
  h1("8. Modelo propio con datos reales"),
  h2("Supuestos"),
  table(["Supuesto", "Valor", "Fuente o criterio"],
    [["Precio de venta", "$ 80.000 de oct-2026, ajustado por inflación", "Precio del documento"],
     ["Inflación", "21,2 % (2027), 14,1 % (2028), 10 % (2029)", "REM BCRA; 2029 supuesto"],
     ["Materiales", "$ 39.934; $ 32.117 desde 10 por mes", "Relevamiento 28/10/2026"],
     ["Armado y prueba", "2 h × $ 6.000 = $ 12.000", "UOM rama 17"],
     ["Cobro", "5,19 % (link de Mercado Pago a 10 días + IVA)", "Mercado Pago"],
     ["Entrega", "$ 3.000 por unidad", "Supuesto (entrega local)"],
     ["Garantía y reposiciones", "3 % del precio", "Supuesto"],
     ["Monotributo unificado CABA", "Categoría según ventas de cada año", "ARCA y AGIP"],
     ["Servidor, dominio e IA", "$ 13.000 + $ 708 + $ 5.000 por mes", "Hetzner, NIC, Google"],
     ["Publicidad en redes", "$ 30.000 por mes", "Supuesto (el grupo puso $0)"],
     ["Inversión inicial", $(BASE.inversion), "Herramientas $120.000 + 5 kits $199.670 + 1 mes de fijos"],
     ["Tasa de descuento", "40 % nominal anual", "Sección 2"]],
    [2638, 3600, 3400], { leftAll: true }),
  h2("Cuánto deja cada venta"),
  img("unidad.png", 600, 272),
  p("En lotes chicos cada pastillero cuesta " + $(BASE.cv_unit_minorista) + " y deja **" + $(BASE.margen_unit_minorista) + "** para cubrir los fijos (" + $(BASE.fijos_mes) + " por mes). Comprando por volumen deja " + $(BASE.margen_unit_volumen) + ". Por eso el **punto de equilibrio es de " + nf1.format(BASE.pe_minorista) + " unidades por mes** al arrancar y de " + nf1.format(BASE.pe_volumen) + " con compras por volumen."),
  h2("Escenarios"),
  p("**Pesimista:** los volúmenes del documento (24, 60 y 78 unidades). **Base:** de 2 a 8 por mes en 2027, de 10 a 14 en 2028 y de 15 a 20 en 2029. **Optimista:** los volúmenes de la planilla (81, 138 y 246). Montos en pesos corrientes de cada año."),
  p("**Escenario base**"),
  table(["Año", "Unidades", "Ingresos", "Costos variables", "Costos fijos", "Resultado"], anual(BASE), [900, 1100, 1938, 2000, 1800, 1900]),
  gap(),
  p("**Escenario pesimista**"),
  table(["Año", "Unidades", "Ingresos", "Costos variables", "Costos fijos", "Resultado"], anual(PES), [900, 1100, 1938, 2000, 1800, 1900]),
  gap(),
  p("**Escenario optimista**"),
  table(["Año", "Unidades", "Ingresos", "Costos variables", "Costos fijos", "Resultado"], anual(OPT), [900, 1100, 1938, 2000, 1800, 1900]),
  gap(),
  img("caja_acumulada.png", 600, 304),
  h2("Indicadores"),
  table(["Indicador", "Pesimista", "Base", "Optimista"],
    [["Inversión inicial", $(PES.inversion), $(BASE.inversion), $(OPT.inversion)],
     ["Caja mínima (plata que hay que tener)", $(PES.metricas.caja_minima), $(BASE.metricas.caja_minima), $(OPT.metricas.caja_minima)],
     ["VAN al 17 %", $(PES.metricas.van["17% (grupo)"]), $(BASE.metricas.van["17% (grupo)"]), $(OPT.metricas.van["17% (grupo)"])],
     ["VAN al 25 %", $(PES.metricas.van["25%"]), $(BASE.metricas.van["25%"]), $(OPT.metricas.van["25%"])],
     ["**VAN al 40 %**", "**" + $(PES.metricas.van["40% (recomendada)"]) + "**", "**" + $(BASE.metricas.van["40% (recomendada)"]) + "**", "**" + $(OPT.metricas.van["40% (recomendada)"]) + "**"],
     ["VAN al 60 %", $(PES.metricas.van["60%"]), $(BASE.metricas.van["60%"]), $(OPT.metricas.van["60%"])],
     ["TIR mensual", pct(PES.metricas.tir_mensual), pct(BASE.metricas.tir_mensual), pct(OPT.metricas.tir_mensual)],
     ["TIR anual efectiva", pct(PES.metricas.tir_anual), pct(BASE.metricas.tir_anual), pct(OPT.metricas.tir_anual)],
     ["Recupero", pb(PES.metricas.payback_meses), pb(BASE.metricas.payback_meses), pb(OPT.metricas.payback_meses)],
     ["VAN al 40 % en Provincia de Bs. As.", $(PES.metricas_pba.van["40% (recomendada)"]), $(BASE.metricas_pba.van["40% (recomendada)"]), $(OPT.metricas_pba.van["40% (recomendada)"])],
     ["VAN al 40 % vendiendo por Mercado Libre", $(PES.metricas_mercadolibre.van["40% (recomendada)"]), $(BASE.metricas_mercadolibre.van["40% (recomendada)"]), $(OPT.metricas_mercadolibre.van["40% (recomendada)"])]],
    [3838, 1900, 1900, 2000], { highlight: [4] }),
  gap(),
  p("El escenario pesimista nunca recupera la inversión: con 2 a 7 ventas por mes no se llega a cubrir los costos fijos reales. La TIR anual de los escenarios base y optimista es alta porque la inversión es chica frente a lo que deja el negocio cuando escala; el indicador más útil para decidir es el **VAN**, que es positivo aun al 60 %."),
  h2("Sensibilidad del escenario base"),
  table(["Cambio", "VAN al 40 %", "TIR anual"], R.sensibilidad_base.map((s) => [s.caso, $(s.van40), pct(s.tir_anual)]), [4838, 2600, 2200], { highlight: [0] }),
  gap(),
  p("Lo que más mueve el resultado es el **precio** y el **volumen**: un 10 % menos de precio baja el VAN a un tercio, y un 20 % menos de ventas a menos de la mitad. Vender por Mercado Libre lo da vuelta a negativo. Comprar los módulos importados, en cambio, sube el VAN ~55 %."),
);

// 9. Comparacion
const tirTxt = (m) => (m == null ? "—" : pct(m));
add(
  h1("9. Comparación de los tres modelos"),
  table(["Concepto", "Planilla (A)", "Documento (B)", "Modelo propio (base)"],
    [["Precio", "$ 75.000 fijo", "$ 80.000 / 85.000 / 90.000", "$ 80.000 + inflación"],
     ["Costo variable por unidad", "$ 40.720", "$ 50.650", $(BASE.cv_unit_minorista) + " (" + $(BASE.cv_unit_volumen) + " por volumen)"],
     ["Costos fijos por mes", "$ 49.527", "$ 61.627", $(BASE.fijos_mes)],
     ["Ingresos Brutos", "3,5 % de las ventas", "3,5 % de las ventas", "Monto fijo (monotributo unificado)"],
     ["Comisión de cobro, envío, publicidad", "No", "No", "Sí"],
     ["Unidades en 3 años", "465", "162", nf.format(BASE.unidades.reduce((a, b) => a + b))],
     ["Punto de equilibrio por mes", "1,6", "2,1", nf1.format(BASE.pe_minorista) + " (" + nf1.format(BASE.pe_volumen) + " por volumen)"],
     ["Inversión inicial", "$ 244.320", "$ 164.050", $(BASE.inversion)],
     ["Plata necesaria (peor caja acumulada)", $(-A.orig.caja_minima), "$ 266.376", $(-BASE.metricas.caja_minima)],
     ["Tasa de descuento", "No calculó", "17 %", "40 %"],
     ["VAN informado", "—", "$ 1.969.187", "—"],
     ["VAN al 17 % (recalculado)", $(A.orig.van["17% (grupo)"]), $(B.van_17_anual_informado), $(BASE.metricas.van["17% (grupo)"])],
     ["VAN al 40 %", $(A.orig.van["40% (recomendada)"]), $(B.van_40_informado), $(BASE.metricas.van["40% (recomendada)"])],
     ["TIR", tirTxt(A.orig.tir_mensual) + " mensual", "195 % anual", tirTxt(BASE.metricas.tir_anual) + " anual"],
     ["Recupero", pb(A.orig.payback_meses), "7 meses informado; ~15 real", pb(BASE.metricas.payback_meses)]],
    [2938, 2000, 2300, 2400], { leftAll: true, highlight: [12] }),
  gap(),
  small("El punto de equilibrio de la planilla es 49.527 / (75.000 × 0,965 − 40.720) = 1,6 unidades por mes. El VAN de A y del modelo propio se calcula sobre flujos mensuales; el de B sobre flujos anuales, como lo hizo el grupo."),
  h2("Por qué el modelo propio da menos que la planilla con el mismo volumen"),
  p("Con los volúmenes de la planilla (escenario optimista) el VAN al 40 % baja de " + $(A.orig.van["40% (recomendada)"]) + " a " + $(OPT.metricas.van["40% (recomendada)"]) + ". La diferencia sale de:"),
  bullet("Materiales a precio real: $39.934 en vez de $28.120 (pilas, buzzer, carcasa y portapilas con interruptor cuestan más)."),
  bullet("Costos por venta que la planilla no tenía: cobro ($4.150), entrega ($3.000) y garantía ($2.400)."),
  bullet("Costos fijos reales: Ingresos Brutos de CABA, servidor, IA y publicidad (de $49.527 a " + $(BASE.fijos_mes) + " por mes)."),
  bullet("Herramientas y capital de trabajo en la inversión."),
  p("A favor del modelo propio: el precio sube con la inflación y el diseño o la programación no se cobran en cada unidad."),
);

// 10. Recomendaciones
add(
  h1("10. Recomendaciones para la presentación"),
  num("**Mostrar un solo modelo.** La planilla y el documento tienen precios, costos y volúmenes distintos. Si alguien del jurado los compara, se nota."),
  num("**Corregir los tres números que no cierran:** el VAN (al 17 % da " + $(B.van_17_anual_informado) + "), los resultados de 2028 y 2029, y el recupero (~15 meses, no 6 o 7)."),
  num("**Justificar la tasa.** O subirla a ~40 %, o decir explícitamente que 17 % es una tasa baja y que con 40 % el proyecto sigue dando VAN positivo."),
  num("**Ingresos Brutos:** decir que, como monotributistas, pagan un monto fijo dentro del Monotributo Unificado, y que la categoría sube a medida que crecen las ventas."),
  num("**Sumar los costos que faltan:** comisión de cobro, envío, publicidad y servidor en la nube. Y aclarar que el punto de equilibrio real está en ~5 a 7 unidades por mes."),
  num("**Vender directo** (redes, farmacias, recomendación de médicos) y cobrar con transferencia o link de Mercado Pago. Mercado Libre sirve para mostrarse, pero con este precio no deja margen."),
  num("**Considerar subir el precio** a $88.000–90.000: sigue costando menos de la mitad que el importado y el VAN sube ~55 %. Otra opción es un abono mensual chico por el servicio del bot, como Hero o MedMinder."),
  num("**Mostrar el desarrollo como activo:** ~1.000 a 1.500 horas de trabajo, que valen entre $9 y $27 millones a precio de mercado."),
  h2("Texto sugerido para el guion"),
  callout("\"Con precios reales de octubre de 2026, cada PastiYa nos cuesta unos $62.000 entre componentes, armado, cobro y envío, y lo vendemos a $80.000. Nuestros costos fijos son de unos $128.000 por mes: monotributo con Ingresos Brutos, servidor, inteligencia artificial y publicidad. Por eso necesitamos vender unos 7 por mes para cubrirlos, y 5 cuando compremos por volumen. Si vendemos 60 el primer año, 144 el segundo y 210 el tercero, con una tasa de descuento del 40 %, que es la que corresponde a un emprendimiento en pesos hoy, el VAN es de unos $3,2 millones, la TIR de más del 200 % anual y recuperamos la inversión en unos 17 meses. Para arrancar necesitamos alrededor de $930.000.\""),
);

// Fuentes
const fuentes = [
  ["Inflación y expectativas", "INDEC vía calcularsueldo.com.ar (13/10/2026); BCRA, REM de septiembre 2026 (bcra.gob.ar, 06/10/2026) y cobertura de prensamercosur.org (07/10/2026); REM de julio 2026 (noticiasnqn.com.ar, 06/08/2026)."],
  ["Tasas y riesgo", "Forbes Argentina, TAMAR y BADLAR (07/10/2026); calcularsueldo.com.ar y rankia.com.ar, plazo fijo (01/10/2026); rankia.com.ar, riesgo país (22/10/2026); A. Damodaran, Country Risk Premium (pages.stern.nyu.edu, 01/2026)."],
  ["Dólar", "indicadores.ar y dolarhistorico.com (28/10/2026)."],
  ["Monotributo e Ingresos Brutos", "ARCA, categorías desde 01/08/2026 (afip.gob.ar/monotributo/categorias.asp); iProfesional (2º semestre 2026); contadoresenred.com y tributosimple.com, Monotributo Unificado CABA, Res. 285/AGIP/26; calcularsueldo.com.ar y contablix.ar, ARBA 2026."],
  ["Comisiones", "iProUP (16/01/2026) y Tiendanube, Mercado Pago; algoritmodigital.com.ar y jaguarsheet.com (17/08/2026), Mercado Libre. Las páginas oficiales devolvieron error 403."],
  ["Componentes", "Mercado Libre (placa, LCD, portapilas, pilas, tornillos, termocontraíbles, placa perforada, cajas), Candy-HO (pulsadores, resistencias, estaño, PLA), TodoMicro (cables), AliExpress (módulos), Printalot y warrecord.net (impresión 3D en Argentina 2026). Consultados el 28/10/2026."],
  ["Competencia", "Dr. Zeta, Lisfar PTF-58 (28/10/2026); Mercado Libre (fragmentos de búsqueda); Desertcart Argentina, e-pill; herohealth.com/pricing (28/10/2026); frontdeskreview.com (08–10/2026); seniorsite.org; Consumer Reports vía es.qz.com."],
  ["Mercado", "Censo 2022 (INDEC, vía Infobae 29/11/2023); INDEC, proyecciones 2022–2040; Alzheimer's Disease International (citado en proyecto HCDN 2563-D-2021); Diario de Cuyo (21/09/2023); OMS (01/07/2003); UNR sobre PAMI (Tiempo Argentino, 03/2020)."],
  ["Mano de obra", "iProfesional, UOM rama 17 octubre 2026; calcularsueldo.com.ar, escalas UOM agosto 2026; developargentina.com, salarios IT (06/2026); lemon.io (Q3 2026); hacecuentas.com y cadcrowd.com (diseño 3D)."],
  ["Nube e IA", "hetzner.com (28/10/2026); digitalocean.com (28/10/2026); NIC Argentina vía Tiendanube; ai.google.dev/gemini-api/docs/pricing (27/10/2026); console.groq.com (28/10/2026); chakrahq.com y developers.facebook.com (WhatsApp)."],
];
add(
  h1("Fuentes y método"),
  table(["Tema", "Fuente (fecha de consulta o publicación)"], fuentes, [2238, 7400], { leftAll: true }),
  gap(),
  small("Los cálculos se hicieron con un script en Python (VAN, TIR por bisección, recupero con interpolación lineal, flujos mensuales de 36 meses). Los precios de Mercado Libre y de algunas tiendas salieron de los resultados de búsqueda porque las páginas bloquearon la consulta: tómenlos como orientativos. Los valores marcados como \"supuesto\" son estimaciones nuestras, no datos publicados. Esto no es asesoramiento contable ni impositivo: para inscribirse y facturar, consulten con un contador."),
);

// ---------------------------------------------------------------- documento
const doc = new Document({
  creator: "PastiYa", title: "PastiYa - Análisis financiero", description: "Análisis financiero de PastiYa (28/10/2026)",
  styles: {
    default: { document: { run: { font: "Calibri", size: 21 } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { size: 32, bold: true, color: "1F3A5F" }, paragraph: { spacing: { before: 120, after: 200 }, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { size: 25, bold: true, color: "2F6FDE" }, paragraph: { spacing: { before: 240, after: 120 }, outlineLevel: 1 } },
    ],
  },
  numbering: {
    config: [
      { reference: "vinetas", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } } } },
        { level: 1, format: LevelFormat.BULLET, text: "–", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 1000, hanging: 270 } } } }] },
      { reference: "numeros", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }] },
    ],
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [
      new TextRun({ text: "PastiYa · Análisis financiero · 28/10/2026 · página ", size: 16, color: "888888" }),
      new TextRun({ children: [PageNumber.CURRENT], size: 16, color: "888888" })] })] }) },
    children,
  }],
});

Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(outFile, buf); console.log("OK", outFile, buf.length); });
