export const meta = {
  name: 'jurado',
  description: 'Tres perspectivas con Haiku y un juez con Opus que puntua, elige y sintetiza',
  phases: [{ title: 'Perspectivas' }, { title: 'Juez' }],
}

const pregunta = typeof args === 'string' ? args : JSON.stringify(args)
const LENTES = [
  'pragmatica: lo mas simple que funciona, con pasos concretos',
  'esceptica: que puede fallar, que supuestos ocultos tiene la pregunta, que cambiaria la respuesta',
  'rigurosa: correccion, casos borde, numeros y fuentes cuando apliquen',
]

phase('Perspectivas')
const respuestas = (await parallel(LENTES.map((lente, i) => () =>
  agent(`Responde en castellano rioplatense, en no mas de 300 palabras, desde esta lente y sin nombrarla: ${lente}.\n\nPregunta: ${pregunta}`,
    { label: `perspectiva ${i + 1}`, phase: 'Perspectivas', model: 'haiku', effort: 'medium' })
))).filter(Boolean)
if (!respuestas.length) return 'Ninguna perspectiva respondio.'
log(`${respuestas.length} perspectivas listas`)

// Orden rotado segun la pregunta, para que el juez no vea siempre la misma primero
const rot = pregunta.length % respuestas.length
const ordenadas = respuestas.slice(rot).concat(respuestas.slice(0, rot))
const letras = 'ABC'

phase('Juez')
return await agent(
  `Sos el juez. Hay ${ordenadas.length} respuestas anonimas a la misma pregunta. ` +
  `Puntua cada una de 1 a 10 en correccion, completitud y claridad, con una linea de justificacion; ` +
  `decí cual elegis y por que; y escribi una respuesta final que combine lo mejor de todas, de no mas de 400 palabras. ` +
  `Devolve primero la tabla de puntajes y despues la respuesta final, en castellano rioplatense.\n\n` +
  `Pregunta: ${pregunta}\n\n` +
  ordenadas.map((r, i) => `--- Respuesta ${letras[i]} ---\n${r}`).join('\n\n'),
  { label: 'juez', phase: 'Juez', model: 'opus', effort: 'high' },
)
