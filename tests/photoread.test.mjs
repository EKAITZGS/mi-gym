// Fotos de progreso: qué fotos se comparan, contexto de peso y cintura, y lectura de la respuesta de la IA
import assert from 'node:assert/strict'
import { photoPairs, pairsKey, photoContext, parsePhotoRead, PHOTO_PROMPT } from '../src/photoRead.js'
import { exportText } from '../src/aiExport.js'

const data = {
  goals: { aim: 'lose' },
  prefs: { sex: 'm' },
  plan: [],
  sessions: [],
  myExercises: [],
  body: {
    weight: [{ date: '2026-10-30', kg: '82,4' }, { date: '2026-11-15', kg: 81 }, { date: '2026-11-28', kg: '80,2' }],
    waist: [{ date: '2026-11-02', cm: 90 }, { date: '2026-11-27', cm: 87.5 }],
    photos: [
      { id: 'f2', date: '2026-11-15', pose: 'frontal' },
      { id: 'f1', date: '2026-11-01' }, // las antiguas sin pose son frontales
      { id: 'f3', date: '2026-11-29', pose: 'frontal' },
      { id: 'l1', date: '2026-11-01', pose: 'lateral' },
      { id: 'l2', date: '2026-11-29', pose: 'lateral' },
      { id: 'x1', date: '2026-11-29', pose: 'espalda' },
    ],
  },
}
const pairs = photoPairs(data)
assert.deepEqual(pairs.map((p) => [p.pose, p.a.id, p.b.id]), [['frontal', 'f1', 'f3'], ['lateral', 'l1', 'l2']])
assert.equal(pairsKey(pairs), 'f1>f3|l1>l2')
// una sola foto de una pose, o todas del mismo día: no hay antes y ahora
assert.deepEqual(photoPairs({ body: { photos: [{ id: 'a', date: '2026-11-01', pose: 'lateral' }, { id: 'b', date: '2026-11-01', pose: 'lateral' }] } }), [])
assert.deepEqual(photoPairs({}), [])

const ctx = photoContext(data, pairs)
assert.equal(ctx, '28 días entre las fotos (01-11-2026 y 29-11-2026). Objetivo: definir (perder grasa). Peso: 82,4 → 80,2 kg. Cintura: 90 → 87,5 cm. Es hombre.')
// sin medidas cerca de las fechas (±10 días) no se inventa nada
assert.equal(photoContext({ body: { weight: [{ date: '2026-09-01', kg: 85 }] } }, pairs), '28 días entre las fotos (01-11-2026 y 29-11-2026).')
assert.match(PHOTO_PROMPT(ctx, pairs), /frontal ANTES y frontal AHORA, lateral ANTES y lateral AHORA/)

const r = parsePhotoRead('<think>x</think>{"veredicto":"mejor","resumen":"Menos abdomen.","cambios":["Cintura más marcada","a","b","c","d"],"consejo":"Misma luz."}')
assert.deepEqual(r, { verdict: 'mejor', summary: 'Menos abdomen.', changes: ['Cintura más marcada', 'a', 'b', 'c'], tip: 'Misma luz.' })
assert.equal(parsePhotoRead('Aquí va: {"veredicto":"No comparable","resumen":"Luz distinta."}').verdict, 'no_comparable')
assert.equal(parsePhotoRead('{"veredicto":"genial","resumen":"ok"}').verdict, 'no_comparable')
assert.throws(() => parsePhotoRead('no sé'))
assert.throws(() => parsePhotoRead('{"veredicto":"mejor"}'))

// texto para Claude/ChatGPT: con «Fotos», pide compararlas y dice cuáles van adjuntas
const now = new Date('2026-11-29T12:00:00')
const t = exportText(data, { kind: 'progress', weeks: 8, photos: true }, now)
assert.match(t, /## Fotos de progreso\nTe adjunto mis fotos de progreso, en este orden:\n- frontal: antes \(dom 01-11-2026\) y ahora \(dom 29-11-2026\)\n- lateral: antes/)
assert.match(t, /Compáralas con sinceridad/)
assert.ok(!exportText(data, { kind: 'progress', weeks: 8 }, now).includes('Fotos de progreso'))
console.log('photoread ok')
