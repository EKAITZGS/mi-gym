// Fotos de progreso: «¿se nota el cambio?». Compara la primera y la última foto de cada pose (frontal y lateral)
// con la IA (visión) y con el contexto de peso y cintura entre esas fechas. Las fotos solo salen del móvil
// cuando el usuario toca «Analizar con IA». El resultado se guarda en este móvil (no en los datos de la cuenta).
import { num, fmtKg, parseDate } from './store'

const POSES = ['frontal', 'lateral']
const poseOf = (p) => p.pose || 'frontal'
const dm = (s) => `${s.slice(8)}-${s.slice(5, 7)}-${s.slice(0, 4)}`
const AIMS = { lose: 'definir (perder grasa)', keep: 'recomposición', gain: 'ganar músculo' }

// Antes (la primera) y ahora (la última) de cada pose, si son de días distintos
export function photoPairs(data) {
  const photos = [...(data.body?.photos || [])].sort((a, b) => a.date.localeCompare(b.date))
  return POSES.map((pose) => {
    const l = photos.filter((p) => poseOf(p) === pose)
    return l.length >= 2 && l[0].date !== l[l.length - 1].date ? { pose, a: l[0], b: l[l.length - 1] } : null
  }).filter(Boolean)
}
export const pairsKey = (pairs) => pairs.map((p) => `${p.a.id}>${p.b.id}`).join('|')

// Medida más cercana a una fecha (±10 días)
function near(list, date, key) {
  let best = null
  for (const x of list || []) {
    const d = Math.abs(parseDate(x.date) - parseDate(date)) / 864e5
    if (d <= 10 && num(x[key]) > 0 && (!best || d < best.d)) best = { d, v: num(x[key]) }
  }
  return best?.v ?? null
}

// Contexto de texto: días entre fotos, peso y cintura en esas fechas, objetivo
export function photoContext(data, pairs) {
  const a = pairs.map((p) => p.a.date).sort()[0]
  const b = pairs.map((p) => p.b.date).sort().pop()
  const days = Math.round((parseDate(b) - parseDate(a)) / 864e5)
  const w0 = near(data.body?.weight, a, 'kg')
  const w1 = near(data.body?.weight, b, 'kg')
  const c0 = near(data.body?.waist, a, 'cm')
  const c1 = near(data.body?.waist, b, 'cm')
  return [
    `${days} días entre las fotos (${dm(a)} y ${dm(b)}).`,
    data.goals?.aim ? `Objetivo: ${AIMS[data.goals.aim] || data.goals.aim}.` : null,
    w0 && w1 ? `Peso: ${fmtKg(w0)} → ${fmtKg(w1)} kg.` : null,
    c0 && c1 ? `Cintura: ${fmtKg(c0)} → ${fmtKg(c1)} cm.` : null,
    data.prefs?.sex === 'f' ? 'Es mujer.' : data.prefs?.sex === 'm' ? 'Es hombre.' : null,
  ]
    .filter(Boolean)
    .join(' ')
}

export const PHOTO_PROMPT = (ctx, pairs) => `Eres un entrenador personal que compara fotos de progreso físico del mismo usuario. Van en este orden: ${pairs.map((p) => `${p.pose} ANTES y ${p.pose} AHORA`).join(', ')}.
Contexto: ${ctx}
Compara ANTES con AHORA en cada pose y di con sinceridad qué cambia: grasa (abdomen, cintura, costados), músculo (pecho, hombros, brazos, espalda, piernas) y postura. Si no se nota cambio, dilo. Si la luz, la distancia, el ángulo, la ropa o la postura no son parecidos y no se puede comparar bien, dilo y no inventes. Relaciónalo con el peso y la cintura si los hay. Tono respetuoso y motivador, sin juicios sobre el cuerpo ni diagnósticos médicos. En español.
Responde SOLO con JSON: {"veredicto":"mejor"|"igual"|"peor"|"no_comparable","resumen":"1-2 frases","cambios":["frase corta"],"consejo":"1 frase para la próxima foto o para su plan"}
"cambios": como mucho 4.`

export const VERDICTS = {
  mejor: { label: 'Se nota mejora', tone: 'ok' },
  igual: { label: 'Sin cambios visibles', tone: '' },
  peor: { label: 'Va a peor', tone: 'danger' },
  no_comparable: { label: 'No se puede comparar bien', tone: 'warn' },
}

// Respuesta de la IA → { verdict, summary, changes, tip }
export function parsePhotoRead(txt) {
  const raw = String(txt || '').replace(/<think>[\s\S]*?<\/think>/g, '')
  let o = null
  try {
    o = JSON.parse(raw)
  } catch {
    try {
      o = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || '')
    } catch {}
  }
  if (!o || typeof o !== 'object') throw new Error('No entendí la respuesta de la IA. Prueba otra vez.')
  const v = String(o.veredicto || '').toLowerCase().replace(/[\s-]/g, '_')
  const summary = String(o.resumen || '').trim().slice(0, 400)
  if (!summary) throw new Error('No entendí la respuesta de la IA. Prueba otra vez.')
  return {
    verdict: VERDICTS[v] ? v : 'no_comparable',
    summary,
    changes: (Array.isArray(o.cambios) ? o.cambios : []).map((x) => String(x).trim().slice(0, 160)).filter(Boolean).slice(0, 4),
    tip: String(o.consejo || '').trim().slice(0, 240),
  }
}

/* ---------- con navegador: cargar, reducir y mandar ---------- */
// Reduce una foto guardada (dataURL) para mandarla a la IA
export function shrink(dataUrl, max = 640) {
  return new Promise((res, rej) => {
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k)
      c.height = Math.round(img.height * k)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      res(c.toDataURL('image/jpeg', 0.8))
    }
    img.onerror = () => rej(new Error('No se pudo leer una foto'))
    img.src = dataUrl
  })
}

// pairs de photoPairs; load(id) → dataURL; chat = groqChat
export async function analyzePhotos(data, pairs, load, chat) {
  const content = [{ type: 'text', text: PHOTO_PROMPT(photoContext(data, pairs), pairs) }]
  for (const p of pairs)
    for (const [ph, when] of [
      [p.a, 'ANTES'],
      [p.b, 'AHORA'],
    ]) {
      const src = await load(ph.id)
      if (!src) throw new Error('Falta una de las fotos en este móvil.')
      content.push({ type: 'text', text: `${p.pose} ${when} (${dm(ph.date)}):` }, { type: 'image_url', image_url: { url: await shrink(src) } })
    }
  const txt = await chat({ messages: [{ role: 'user', content }], response_format: { type: 'json_object' }, temperature: 0.2, max_completion_tokens: 700 })
  return parsePhotoRead(txt)
}

const KEY = 'migym.photoread'
export function savedRead(key) {
  try {
    const o = JSON.parse(localStorage.getItem(KEY))
    return o?.key === key ? o : null
  } catch {
    return null
  }
}
export function saveRead(key, res) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ key, at: Date.now(), res }))
  } catch {}
}
