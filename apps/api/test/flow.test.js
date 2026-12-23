import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'

/** L'API entière, avec le vrai Account (stockage en mémoire) et un faux fal. */
function setup(fal, vars = {}) {
  const store = new Map()
  const storage = { get: async (k) => structuredClone(store.get(k)), put: async (k, v) => { store.set(k, structuredClone(v)) } }
  const account = new Account({ storage }, { ENV: 'dev' })
  const env = {
    FAL_KEY: 'test', ENV: 'dev', ALLOWED_ORIGINS: 'http://localhost:5174', ...vars,
    ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => account.fetch(new Request(url, init)) }) },
  }
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const r = fal(String(url), init)
    if (r.bytes) return new Response(r.bytes, { status: 200, headers: { 'content-length': String(r.bytes.length) } })
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 })
  }
  const req = (path, init) => app.fetch(new Request(`http://api${path}`, init), env)
  return { req, store, restore: () => { globalThis.fetch = real } }
}
const post = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const image = { kind: 'image', modelId: 'nano-banana-pro', prompt: 'un chat', resolution: '1K', count: 1 }

const queued = { request_id: 'r1', status_url: 'https://queue.fal.run/x/requests/r1/status', response_url: 'https://queue.fal.run/x/requests/r1', cancel_url: 'https://queue.fal.run/x/requests/r1/cancel' }

test('succès : débit, suivi, sortie, solde conservé', async () => {
  let phase = 'queue'
  const t = setup((url) => {
    if (url.endsWith('/nano-banana-pro')) return { body: queued }
    if (url.includes('/status')) return { body: { status: phase === 'queue' ? 'IN_QUEUE' : 'COMPLETED', queue_position: 1 } }
    return { body: { images: [{ url: 'https://cdn/x.png', content_type: 'image/png', width: 1024, height: 1024 }] } }
  })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const res = await t.req('/jobs', post(image))
    const { jobId, balance } = await res.json()
    assert.equal(res.status, 202)
    assert.ok(balance < start)
    assert.equal((await (await t.req(`/jobs/${jobId}`)).json()).status, 'IN_QUEUE')
    phase = 'done'
    const done = await (await t.req(`/jobs/${jobId}`)).json()
    assert.equal(done.status, 'COMPLETED')
    assert.equal(done.outputs[0].url, 'https://cdn/x.png')
    assert.equal(done.balance, balance)
  } finally { t.restore() }
})

test('échec de fal à l’envoi : remboursé tout de suite', async () => {
  const t = setup(() => ({ status: 500, body: { detail: 'boom' } }))
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const res = await t.req('/jobs', post(image))
    const out = await res.json()
    assert.equal(res.status, 502)
    assert.equal(out.error, 'provider')
    assert.equal(out.balance, start)
  } finally { t.restore() }
})

test('échec pendant la génération : une seule fois remboursé, même si on interroge deux fois', async () => {
  const t = setup((url) => {
    if (url.endsWith('/nano-banana-pro')) return { body: queued }
    if (url.includes('/status')) return { body: { status: 'COMPLETED' } }
    return { status: 422, body: { detail: 'requête refusée' } } // refus définitif du résultat (un 5xx est passager : voir admin.test.js)
  })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const { jobId } = await (await t.req('/jobs', post(image))).json()
    const a = await (await t.req(`/jobs/${jobId}`)).json()
    const b = await (await t.req(`/jobs/${jobId}`)).json()
    assert.equal(a.status, 'FAILED')
    assert.equal(a.failure, 'provider')
    assert.equal(b.status, 'FAILED')
    assert.equal(b.balance, start)
  } finally { t.restore() }
})

test('refus de contenu et solde insuffisant ne contactent pas fal', async () => {
  let calls = 0
  const t = setup(() => { calls++; return { body: queued } }, { MAX_JOB_COST: '100000' }) // plafond levé : on teste ici le solde, pas le plafond
  try {
    assert.equal((await t.req('/jobs', post({ ...image, prompt: 'scène nsfw' }))).status, 422)
    // Le style choisi et le style de la marque partent dans la consigne : contrôlés comme le prompt (une liste est lue comme son texte).
    assert.equal((await t.req('/jobs', post({ ...image, styleHint: 'rendu nsfw' }))).status, 422)
    assert.equal((await t.req('/jobs', post({ ...image, brandStyle: 'NSFW, couleurs vives' }))).status, 422)
    assert.equal((await t.req('/jobs', post({ ...image, brandStyle: ['nsfw'] }))).status, 422)
    assert.equal(calls, 0)
    const big = await t.req('/jobs', post({ ...image, resolution: '4K', count: 4 }))
    const small = await t.req('/jobs', post({ kind: 'audio', modelId: 'eleven-v3', prompt: 'x'.repeat(200000) }))
    assert.equal(small.status, 402)
    assert.equal((await small.json()).error, 'insufficient')
    assert.ok(big.status === 202 || big.status === 402)
    assert.ok(calls <= 1)
  } finally { t.restore() }
})

test('annulation en file : remboursement complet', async () => {
  // L'annulation relit l'état chez fal avant de rembourser : encore en file, annulation acceptée.
  const t = setup((url) => (url.endsWith('/nano-banana-pro') ? { body: queued } : url.includes('/status') ? { body: { status: 'IN_QUEUE', queue_position: 1 } } : { body: {} }))
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const { jobId } = await (await t.req('/jobs', post(image))).json()
    const out = await (await t.req(`/jobs/${jobId}/cancel`, { method: 'POST' })).json()
    assert.equal(out.status, 'CANCELED')
    assert.equal(out.balance, start)
  } finally { t.restore() }
})

test('annulation « en file seulement » (?queued=1) : déjà en cours chez fal, elle continue, sans annulation ni débit perdu', async () => {
  let phase = 'IN_PROGRESS'
  const cancels = []
  const t = setup((url) => {
    if (url.endsWith('/nano-banana-pro')) return { body: queued }
    if (url.endsWith('/cancel')) { cancels.push(url); return { body: {} } }
    return url.includes('/status') ? { body: { status: phase, queue_position: 1 } } : { body: {} }
  })
  try {
    const { jobId, balance } = await (await t.req('/jobs', post(image))).json()
    const out = await (await t.req(`/jobs/${jobId}/cancel?queued=1`, { method: 'POST' })).json()
    assert.deepEqual([out.status, out.refund, out.balance], ['IN_PROGRESS', 0, balance])
    assert.equal(cancels.length, 0)
    // Encore en file : annulée et remboursée, comme sans le paramètre.
    phase = 'IN_QUEUE'
    const b = await (await t.req('/jobs', post({ ...image, prompt: 'un chien' }))).json()
    const back = await (await t.req(`/jobs/${b.jobId}/cancel?queued=1`, { method: 'POST' })).json()
    assert.equal(back.status, 'CANCELED')
    assert.equal(back.balance, balance)
    assert.equal(cancels.length, 1)
  } finally { t.restore() }
})

test('origine non autorisée : pas d’en-tête CORS', async () => {
  const t = setup(() => ({ body: {} }))
  try {
    const ok = await t.req('/health', { headers: { origin: 'http://localhost:5174' } })
    const bad = await t.req('/health', { headers: { origin: 'https://evil.example' } })
    assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5174')
    assert.equal(bad.headers.get('access-control-allow-origin'), null)
  } finally { t.restore() }
})

const png = () => ({ method: 'POST', headers: { 'content-type': 'image/png' }, body: new Uint8Array([137, 80, 78, 71]) })

test('téléversement : le fichier est déposé chez fal et son adresse renvoyée', async () => {
  const seen = []
  const t = setup((url, init) => {
    seen.push(`${init?.method} ${url.split('?')[0]}`)
    if (url.includes('storage/upload/initiate')) return { body: { file_url: 'https://v3b.fal.media/files/b/x/a.png', upload_url: 'https://v3b.fal.media/upload/xyz' } }
    return { body: {} }
  })
  try {
    const res = await t.req('/uploads?name=mon photo.png', png())
    assert.equal(res.status, 200)
    assert.equal((await res.json()).url, 'https://v3b.fal.media/files/b/x/a.png')
    assert.deepEqual(seen, ['POST https://rest.alpha.fal.ai/storage/upload/initiate', 'PUT https://v3b.fal.media/upload/xyz'])
  } finally { t.restore() }
})

test('téléversement : type non pris en charge et fichier trop gros refusés', async () => {
  const t = setup(() => ({ body: {} }))
  try {
    assert.equal((await t.req('/uploads', { method: 'POST', headers: { 'content-type': 'application/x-msdownload' }, body: 'x' })).status, 415)
    assert.equal((await t.req('/uploads', { method: 'POST', headers: { 'content-type': 'image/png', 'content-length': String(30 * 1024 * 1024) }, body: 'x' })).status, 413)
  } finally { t.restore() }
})

test('vidéo : une demande plus chère que le plafond est refusée sans débit ni appel à fal', async () => {
  let calls = 0
  const t = setup(() => { calls++; return { body: queued } }, { MAX_JOB_COST: '100' })
  try {
    const F = 'https://v3b.fal.media/files/b/a/x.png'
    const req = { kind: 'video', modelId: 'ltx-2-5-fast', plans: [{ text: 'un plan', dur: 20 }], secs: 20, resolution: '2160p', fps: 25, ratio: 'auto', startImageUrl: F }
    const start = (await (await t.req('/wallet')).json()).balance
    const res = await t.req('/jobs', post(req))
    assert.equal(res.status, 400)
    assert.equal((await res.json()).error, 'too_expensive')
    assert.equal((await (await t.req('/wallet')).json()).balance, start)
    assert.equal(calls, 0)
  } finally { t.restore() }
})

test('R2 : à la fin de la génération le fichier est copié et la sortie pointe vers /files', async () => {
  const files = new Map()
  const FILES = { put: async (k, body) => { files.set(k, new Uint8Array(await new Response(body).arrayBuffer())) }, get: async (k) => (files.has(k) ? { size: files.get(k).length, body: files.get(k), httpMetadata: { contentType: 'image/png' }, etag: 'e' } : null) }
  const t = setup((url) => {
    if (url.endsWith('/nano-banana-pro')) return { body: queued }
    if (url.includes('/status')) return { body: { status: 'COMPLETED' } }
    if (url.endsWith('x.png')) return { bytes: new Uint8Array([9, 8, 7]) }
    return { body: { images: [{ url: 'https://cdn.fal.media/x.png', content_type: 'image/png', width: 1, height: 1 }] } }
  }, { FILES })
  try {
    const { jobId } = await (await t.req('/jobs', post(image))).json()
    const done = await (await t.req(`/jobs/${jobId}`)).json()
    assert.equal(done.status, 'COMPLETED')
    assert.equal(done.outputs[0].url, `http://api/files/outputs/demo/${jobId}/0.png`)
    assert.equal(done.outputs[0].stored, true)
    const file = await t.req(`/files/outputs/demo/${jobId}/0.png`, { headers: { origin: 'http://localhost:5174' } })
    assert.equal(file.status, 200)
    assert.equal(file.headers.get('access-control-allow-origin'), 'http://localhost:5174')
    assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [9, 8, 7])
    // relire la génération ne recopie rien
    assert.equal((await (await t.req(`/jobs/${jobId}`)).json()).outputs[0].url, done.outputs[0].url)
  } finally { t.restore() }
})

test('R2 : un suivi concurrent pendant la copie n’en lance pas une deuxième', async () => {
  let copies = 0
  let release
  const gate = new Promise((r) => { release = r })
  const FILES = { put: async () => { copies++; await gate }, get: async () => null }
  const t = setup((url) => {
    if (url.endsWith('/nano-banana-pro')) return { body: queued }
    if (url.includes('/status')) return { body: { status: 'COMPLETED' } }
    if (url.endsWith('x.png')) return { bytes: new Uint8Array([1]) }
    return { body: { images: [{ url: 'https://cdn.fal.media/x.png', content_type: 'image/png' }] } }
  }, { FILES })
  try {
    const { jobId } = await (await t.req('/jobs', post(image))).json()
    const first = t.req(`/jobs/${jobId}`)
    await new Promise((r) => setTimeout(r, 30))
    const second = await (await t.req(`/jobs/${jobId}`)).json()
    assert.equal(second.status, 'IN_PROGRESS')
    release()
    assert.equal((await (await first).json()).status, 'COMPLETED')
    assert.equal(copies, 1)
  } finally { t.restore() }
})

const okFal = (phase) => (url) => {
  if (url.endsWith('/nano-banana-pro')) return { body: queued }
  if (url.includes('/status')) return { body: { status: phase.v === 'done' ? 'COMPLETED' : 'IN_QUEUE', queue_position: 1 } }
  return { body: { images: [{ url: 'https://cdn/x.png', content_type: 'image/png', width: 1024, height: 1024 }] } }
}

test('la même demande rejouée ne débite qu’une fois', async () => {
  const t = setup(okFal({ v: 'queue' }))
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const a = await (await t.req('/jobs', post({ ...image, requestId: 'req-aaaaaaaa-1' }))).json()
    const res = await t.req('/jobs', post({ ...image, requestId: 'req-aaaaaaaa-1' }))
    const b = await res.json()
    assert.equal(res.status, 202)
    assert.equal(b.jobId, a.jobId)
    assert.equal(b.deduped, true)
    assert.equal(b.balance, a.balance) // un seul débit
    assert.ok(start - a.balance > 0)
    const other = await (await t.req('/jobs', post({ ...image, requestId: 'req-aaaaaaaa-2' }))).json()
    assert.notEqual(other.jobId, a.jobId) // une autre clé est une autre demande
  } finally { t.restore() }
})

test('au plus MAX_ACTIVE_JOBS générations en même temps ; une terminée libère sa place', async () => {
  const phase = { v: 'queue' }
  const t = setup(okFal(phase), { MAX_ACTIVE_JOBS: '2' })
  try {
    const ids = []
    for (let i = 0; i < 2; i++) ids.push((await (await t.req('/jobs', post(image))).json()).jobId)
    const start = (await (await t.req('/wallet')).json()).balance
    const third = await t.req('/jobs', post(image))
    assert.equal(third.status, 429)
    assert.equal((await third.json()).error, 'too_many_active')
    assert.equal((await (await t.req('/wallet')).json()).balance, start) // refusée avant tout débit
    phase.v = 'done'
    assert.equal((await (await t.req(`/jobs/${ids[0]}`)).json()).status, 'COMPLETED')
    assert.equal((await t.req('/jobs', post(image))).status, 202)
  } finally { t.restore() }
})

test('une demande refusée (solde ou fal) libère sa place', async () => {
  const t = setup(() => ({ status: 500, body: { detail: 'boom' } }), { MAX_ACTIVE_JOBS: '1' })
  try {
    assert.equal((await t.req('/jobs', post(image))).status, 502) // échec fal : remboursé et place rendue
    assert.equal((await t.req('/jobs', post(image))).status, 502) // sinon ce serait un 429
    assert.equal((await t.req('/jobs', post({ ...image, count: 4, resolution: '4K' }))).status === 429, false)
  } finally { t.restore() }
})

// --- Runware (Seedance 2.5, Kling 3.0, Veo 3.1 Lite) -------------------------------------------------------------------
const veo = { kind: 'video', modelId: 'veo-3-1-lite', plans: [{ text: 'un marché au lever du soleil', dur: 8 }], secs: 8, resolution: '720p', ratio: '16:9', sound: true }
/** Faux Runware : `poll(tâche)` rend la réponse de getResponse ; les tâches reçues sont gardées dans `sent`. */
function fakeRunware(poll) {
  const sent = []
  const handler = (url, init) => {
    assert.equal(url, 'https://api.runware.ai/v1')
    assert.equal(init.headers.Authorization, 'Bearer rw_test')
    const [task] = JSON.parse(init.body)
    sent.push(task)
    if (task.taskType === 'videoInference') return { body: { data: [{ taskType: 'videoInference', taskUUID: task.taskUUID }] } }
    return poll(task)
  }
  return { sent, handler }
}

test('Runware sans clé : modèle refusé avant tout débit', async () => {
  const t = setup(() => { throw new Error('aucun appel attendu') })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const res = await t.req('/jobs', post(veo))
    assert.equal(res.status, 503)
    assert.equal((await res.json()).error, 'provider_unavailable')
    assert.equal((await (await t.req('/wallet')).json()).balance, start)
  } finally { t.restore() }
})

test('Runware : envoi asynchrone, progression, puis la vidéo ; le prix tient compte du son', async () => {
  let done = false
  const rw = fakeRunware((task) => ({ body: { data: [done
    ? { taskType: 'videoInference', taskUUID: task.taskUUID, status: 'success', videoURL: 'https://vm.runware.ai/video/x.mp4', cost: 0.4 }
    : { taskType: 'videoInference', taskUUID: task.taskUUID, status: 'processing', progress: 47 }] } }))
  const t = setup(rw.handler, { RUNWARE_KEY: 'rw_test' })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const res = await t.req('/jobs', post(veo))
    const { jobId, balance, cost, status } = await res.json()
    assert.equal(res.status, 202)
    assert.equal(status, 'IN_PROGRESS') // pas d'annulation remboursable chez Runware
    assert.equal(Math.round((start - balance) * 10) / 10, cost)
    const [task] = rw.sent
    assert.deepEqual([task.taskType, task.model, task.deliveryMethod, task.width, task.height, task.providerSettings.google.generateAudio], ['videoInference', 'google:veo@3.1-lite', 'async', 1280, 720, true])
    const mid = await (await t.req(`/jobs/${jobId}`)).json()
    assert.equal(mid.status, 'IN_PROGRESS')
    assert.deepEqual(mid.logs, ['47 %'])
    assert.equal(rw.sent[1].taskUUID, task.taskUUID)
    done = true
    const end = await (await t.req(`/jobs/${jobId}`)).json()
    assert.equal(end.status, 'COMPLETED')
    assert.equal(end.outputs[0].url, 'https://vm.runware.ai/video/x.mp4')
    const silent = await (await t.req('/jobs', post({ ...veo, sound: false, requestId: 'silencieux-1' }))).json()
    assert.ok(silent.cost < cost)
  } finally { t.restore() }
})

test('Runware : tâche refusée pour son contenu → modération, remboursée une seule fois', async () => {
  const rw = fakeRunware((task) => ({ status: 400, body: { errors: [{ code: 'contentModerated', message: 'Blocked by the provider safety filter', status: 'error', taskUUID: task.taskUUID }] } }))
  const t = setup(rw.handler, { RUNWARE_KEY: 'rw_test' })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const { jobId } = await (await t.req('/jobs', post(veo))).json()
    const a = await (await t.req(`/jobs/${jobId}`)).json()
    const b = await (await t.req(`/jobs/${jobId}`)).json()
    assert.deepEqual([a.status, a.failure, b.status], ['FAILED', 'moderation', 'FAILED'])
    assert.equal(b.balance, start)
  } finally { t.restore() }
})

test('Runware : une panne de la requête de suivi n’échoue pas la génération (on réessaiera)', async () => {
  const rw = fakeRunware(() => ({ status: 503, body: { errors: [{ code: 'serviceUnavailable', message: 'try again' }] } }))
  const t = setup(rw.handler, { RUNWARE_KEY: 'rw_test' })
  try {
    const { jobId } = await (await t.req('/jobs', post(veo))).json()
    const res = await t.req(`/jobs/${jobId}`)
    assert.equal(res.status, 502)
    assert.equal((await res.json()).error, 'upstream')
  } finally { t.restore() }
})

test('Runware : annuler arrête le suivi sans remboursement ni appel (Runware n’annule pas)', async () => {
  const rw = fakeRunware(() => { throw new Error('aucun suivi attendu') })
  const t = setup(rw.handler, { RUNWARE_KEY: 'rw_test' })
  try {
    const { jobId, balance } = await (await t.req('/jobs', post(veo))).json()
    const out = await (await t.req(`/jobs/${jobId}/cancel`, { method: 'POST' })).json()
    assert.deepEqual([out.status, out.refund, out.balance], ['CANCELED', 0, balance])
    assert.equal(rw.sent.length, 1)
  } finally { t.restore() }
})

test('outil du studio : envoyé au point d’accès du catalogue avec l’entrée fal, débité au prix du catalogue, sortie audio lue', async () => {
  const { findTool, toolCost } = await import('@studio/catalog/tools')
  let sent = null
  const t = setup((url, init) => {
    if (url.includes('storage/upload/initiate')) return { body: { file_url: 'https://v3.fal.media/files/in.mp3', upload_url: 'https://v3.fal.media/upload/1' } }
    if (url.startsWith('https://queue.fal.run/fal-ai/elevenlabs/voice-changer')) { sent = JSON.parse(init.body); return { body: queued } }
    if (url.includes('/status')) return { body: { status: 'COMPLETED' } }
    return { body: { audio: { url: 'https://v3.fal.media/files/out.mp3', content_type: 'audio/mpeg' }, seed: 1 } }
  })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    // L'audio est d'abord téléversé ici : le serveur le mesure (5 s de MP3 à 128 kbit/s) avant d'accepter l'outil limité à 60 s.
    const { frames } = await import('./media.test.js')
    const mp3 = frames(128, 192)
    const up = await (await t.req('/uploads?name=voix.mp3', { method: 'POST', headers: { 'content-type': 'audio/mpeg', 'content-length': String(mp3.length) }, body: mp3 })).json()
    assert.equal(up.secs, 5)
    const inputs = { audio: up.url, voice: 'Aria' }
    const res = await t.req('/jobs', post({ kind: 'tool', modelId: 'voice-changer', inputs }))
    const { jobId, balance, cost } = await res.json()
    assert.equal(res.status, 202)
    assert.equal(cost, toolCost(findTool('voice-changer'), inputs))
    assert.equal(Math.round((start - balance) * 10) / 10, cost)
    assert.deepEqual(sent, { audio_url: inputs.audio, voice: 'Aria' })
    const done = await (await t.req(`/jobs/${jobId}`)).json()
    assert.equal(done.status, 'COMPLETED')
    assert.equal(done.outputs[0].contentType, 'audio/mpeg')
  } finally { t.restore() }
})

test('outil du studio : un fichier hors du stockage fal est refusé sans débit ni appel', async () => {
  let called = false
  const t = setup(() => { called = true; return { body: queued } })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const res = await t.req('/jobs', post({ kind: 'tool', modelId: 'remove-background', inputs: { image: 'https://exemple.com/a.png' } }))
    assert.equal(res.status, 400)
    assert.equal((await res.json()).error, 'invalid_file_url')
    assert.equal((await (await t.req('/wallet')).json()).balance, start)
    assert.equal(called, false)
  } finally { t.restore() }
})

test('outil image au modèle choisi : envoyé au point d’accès du modèle (Krea 3 par défaut), débité à son prix', async () => {
  const sent = []
  const t = setup((url, init) => { sent.push({ url, body: init?.body ? JSON.parse(init.body) : null }); return { body: queued } })
  const image = 'https://v3b.fal.media/files/produit.png'
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const res = await t.req('/jobs', post({ kind: 'tool', modelId: 'product-photo', inputs: { image, ratio: '1:1' } }))
    assert.equal(res.status, 202)
    assert.equal(sent[0].url, 'https://queue.fal.run/krea/v3/edit')
    assert.deepEqual(sent[0].body.image_urls, [image])
    assert.deepEqual(sent[0].body.image_size, { width: 1440, height: 1440 })
    const kreaCost = start - (await res.json()).balance
    const nb = await t.req('/jobs', post({ kind: 'tool', modelId: 'product-photo', inputs: { image, ratio: '1:1', model: 'nano-banana-pro' } }))
    assert.equal(sent[1].url, 'https://queue.fal.run/fal-ai/nano-banana-pro/edit')
    assert.equal(sent[1].body.resolution, '2K')
    assert.ok(start - kreaCost - (await nb.json()).balance > kreaCost) // Nano Banana Pro coûte plus que Krea 3 ici
    assert.equal((await (await t.req('/jobs', post({ kind: 'tool', modelId: 'product-photo', inputs: { image, model: 'inconnu' } }))).json()).error, 'invalid_option')
    // Qwen Image 3 n'accepte que 3 images : 4 sont refusées avant le débit et sans appel à fal
    const calls = sent.length
    const four = await t.req('/jobs', post({ kind: 'tool', modelId: 'editor', inputs: { images: [image, image, image, image], prompt: 'fond bleu', model: 'qwen-image-3' } }))
    assert.equal(four.status, 400)
    assert.equal(sent.length, calls)
  } finally { t.restore() }
})

test('outil limité en durée : un fichier non téléversé ici, ou trop long, est refusé avant le débit ; mesuré et court, il passe', async () => {
  const { mp4 } = await import('./media.test.js')
  let n = 0
  let submitted = 0
  const t = setup((url) => {
    if (url.includes('storage/upload/initiate')) { n++; return { body: { file_url: `https://v3b.fal.media/files/v${n}.mp4`, upload_url: `https://v3b.fal.media/upload/${n}` } } }
    if (url.startsWith('https://queue.fal.run/fal-ai/depth-anything-video')) { submitted++; return { body: queued } }
    return { body: {} }
  })
  const upload = (buf) => t.req('/uploads?name=clip.mp4', { method: 'POST', headers: { 'content-type': 'video/mp4', 'content-length': String(buf.byteLength) }, body: buf })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const long = await (await upload(mp4(600, 1920, 1080))).json()
    assert.equal(long.secs, 600)
    const job = (video) => t.req('/jobs', post({ kind: 'tool', modelId: 'video-depth', inputs: { video } }))
    assert.equal((await (await job(long.url)).json()).error, 'media_too_long')
    assert.equal((await (await job('https://v3b.fal.media/files/ailleurs.mp4')).json()).error, 'unmeasured_media')
    assert.equal((await (await t.req('/wallet')).json()).balance, start)
    assert.equal(submitted, 0)
    const short = await (await upload(mp4(15, 1280, 720))).json()
    assert.equal((await job(short.url)).status, 202)
    assert.equal(submitted, 1)
  } finally { t.restore() }
})

test('outil limité en résolution : une vidéo 4K est refusée par SDR vers HDR (1080p au plus)', async () => {
  const { mp4 } = await import('./media.test.js')
  const t = setup((url) => (url.includes('storage/upload/initiate') ? { body: { file_url: 'https://v3b.fal.media/files/4k.mp4', upload_url: 'https://v3b.fal.media/upload/1' } } : { body: queued }))
  try {
    const buf = mp4(8, 3840, 2160)
    const up = await (await t.req('/uploads?name=a.mp4', { method: 'POST', headers: { 'content-type': 'video/mp4', 'content-length': String(buf.byteLength) }, body: buf })).json()
    const res = await t.req('/jobs', post({ kind: 'tool', modelId: 'video-hdr', inputs: { video: up.url } }))
    assert.equal((await res.json()).error, 'media_too_large')
  } finally { t.restore() }
})

test('sans taille d’image lisible, une vidéo est refusée par un outil limité en résolution ; un MP3 VBR long, par un outil limité en durée', async () => {
  const { mp4, frames, mp3Frame, bytes } = await import('./media.test.js')
  let n = 0
  let submitted = 0
  const t = setup((url) => {
    if (url.includes('storage/upload/initiate')) { n++; return { body: { file_url: `https://v3b.fal.media/files/f${n}`, upload_url: `https://v3b.fal.media/upload/${n}` } } }
    if (url.startsWith('https://queue.fal.run/')) { submitted++; return { body: queued } }
    return { body: {} }
  })
  const upload = (buf, type) => t.req('/uploads?name=f', { method: 'POST', headers: { 'content-type': type, 'content-length': String(buf.byteLength) }, body: buf })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const audioOnly = await (await upload(mp4(8, 0, 0), 'video/mp4')).json() // piste sans largeur ni hauteur
    assert.equal((await (await t.req('/jobs', post({ kind: 'tool', modelId: 'video-hdr', inputs: { video: audioOnly.url } }))).json()).error, 'unmeasured_media')
    const vbr = bytes(mp3Frame(320), frames(32, 2600)) // ≈ 68 s, mais 7 s d'après la première trame
    const up = await (await upload(vbr.buffer, 'audio/mpeg')).json()
    assert.equal((await (await t.req('/jobs', post({ kind: 'tool', modelId: 'voice-changer', inputs: { audio: up.url } }))).json()).error, 'media_too_long')
    assert.equal((await (await t.req('/wallet')).json()).balance, start)
    assert.equal(submitted, 0)
  } finally { t.restore() }
})

test('modifier une vidéo : débitée sur sa durée mesurée, celle de la première vidéo jointe ; trop longue ou non mesurée, refusée avant le débit', async () => {
  const { VIDEO_MODELS, editBilledSecs, findModel, videoCost } = await import('@studio/catalog')
  const { mp4, media } = await import('./media.test.js')
  const seed = findModel(VIDEO_MODELS, 'seedance-2-5')
  let n = 0
  const sent = []
  const t = setup((url, init) => {
    if (url.includes('storage/upload/initiate')) { n++; return { body: { file_url: `https://v3b.fal.media/files/v${n}.mp4`, upload_url: `https://v3b.fal.media/upload/${n}` } } }
    if (url.startsWith('https://api.runware.ai')) { sent.push(...JSON.parse(init.body)); return { body: { data: [{ taskUUID: 'x' }] } } }
    return { body: {} }
  }, { RUNWARE_KEY: 'r' })
  const upload = async (secs, ...track) => { const buf = mp4(secs, 1280, 720, ...track); return (await (await t.req('/uploads?name=a.mp4', { method: 'POST', headers: { 'content-type': 'video/mp4', 'content-length': String(buf.byteLength) }, body: buf })).json()).url }
  const edit = async (urls, secs, resolution = '720p') => { const res = await t.req('/jobs', post({ kind: 'video', modelId: seed.id, task: 'editing', plans: [{ text: 'il neige', dur: 5 }], secs, resolution, ratio: 'auto', references: urls.map((url) => ({ kind: 'video', url })) })); return { ...await res.json(), http: res.status } }
  const price = (secs, res = '720p') => videoCost(seed, secs, res, { inputSecs: 1 })
  const balance = async () => (await (await t.req('/wallet')).json()).balance
  try {
    const start = await balance()
    const five = await upload(5.1)
    const twelve = await upload(12)
    const a = await edit([five], 5, '480p')
    assert.deepEqual([a.http, a.cost, Math.round((start - a.balance) * 10) / 10], [202, price(5, '480p'), price(5, '480p')])
    assert.equal(a.cost, price(editBilledSecs(seed.caps.duration, 5.1), '480p')) // le calcul de l'écran
    assert.equal(sent.find((x) => x.inputs)?.duration, 'auto')
    // Annoncée plus courte ou plus longue : la mesure fait foi. À plusieurs vidéos, c'est la première qui est modifiée.
    assert.equal((await edit([twelve], 4, '480p')).cost, price(12, '480p'))
    assert.equal((await edit([five, twelve], 17, '480p')).cost, price(5, '480p'))
    // 1080p : 5 s passent sous le plafond d'une demande (facturées 30 s, elles étaient refusées).
    assert.equal((await edit([five], 5, '1080p')).cost, price(5, '1080p'))
    const before = await balance()
    assert.deepEqual([(await edit([await upload(42)], 4)).error, (await edit(['https://v3b.fal.media/files/ailleurs.mp4'], 5)).error], ['invalid_duration', 'unmeasured_media'])
    // En-tête réécrit à 4 s sur 30 s d'images : refusée, et non facturée 4 s.
    assert.equal((await edit([await upload(4, media(30))], 4)).error, 'unmeasured_media')
    // Mesurée avant ce contrôle : rien ne dit que l'en-tête est juste, elle est refusée aussi.
    t.store.set(`media:${five}`, { secs: 5.1, short: 720 })
    assert.equal((await edit([five], 5)).error, 'unmeasured_media')
    assert.equal(await balance(), before)
  } finally { t.restore() }
})

test('audio vers vidéo : facturée sur la durée mesurée de l’audio, jamais sur celle qu’annonce l’application', async () => {
  const { VIDEO_MODELS, findModel, videoCost } = await import('@studio/catalog')
  const { frames } = await import('./media.test.js')
  const fast = findModel(VIDEO_MODELS, 'ltx-2-5-fast-a2v')
  let n = 0
  const sent = []
  const t = setup((url, init) => {
    if (url.includes('storage/upload/initiate')) { n++; return { body: { file_url: `https://v3b.fal.media/files/a${n}.mp3`, upload_url: `https://v3b.fal.media/upload/${n}` } } }
    if (url.startsWith('https://queue.fal.run/lightricks/ltx-2.5/audio-to-video/fast')) { sent.push(JSON.parse(init.body)); return { body: queued } }
    return { body: {} }
  })
  const upload = async (secs) => { const mp3 = frames(128, Math.round((secs * 44100) / 1152)); return (await t.req('/uploads?name=voix.mp3', { method: 'POST', headers: { 'content-type': 'audio/mpeg', 'content-length': String(mp3.length) }, body: mp3 })).json() }
  const job = (audioUrl, secs) => t.req('/jobs', post({ kind: 'video', modelId: fast.id, plans: [{ text: 'une chanteuse', dur: secs }], secs, ratio: 'auto', audioUrl }))
  const balance = async () => (await (await t.req('/wallet')).json()).balance
  try {
    const start = await balance()
    // 20 s d'audio annoncées comme 2 s : débitée pour 20 s.
    const long = await upload(20)
    assert.equal(long.secs, 20)
    const lied = await job(long.url, 2)
    const a = await lied.json()
    assert.equal(lied.status, 202)
    assert.equal(a.cost, videoCost(fast, 20))
    assert.notEqual(a.cost, videoCost(fast, 2))
    assert.equal(Math.round((start - a.balance) * 10) / 10, a.cost)
    assert.equal(sent[0].audio_url, long.url)
    // Demande honnête : même prix qu'avant.
    const five = await upload(5)
    assert.equal((await (await job(five.url, 5)).json()).cost, videoCost(fast, 5))
    // Durée non entière : la seconde commencée est facturée, comme pour les outils facturés à la seconde.
    const odd = await upload(7.3)
    assert.equal(odd.secs, 7.3)
    assert.equal((await (await job(odd.url, 7.3)).json()).cost, videoCost(fast, 8))
    // Audio non mesuré par ce compte, trop long ou trop court : refusé avant le débit, quelle que soit la durée annoncée.
    const before = await balance()
    assert.deepEqual([(await job('https://v3b.fal.media/files/ailleurs.mp3', 5)).status, (await (await job('https://v3b.fal.media/files/ailleurs.mp3', 5)).json()).error], [400, 'unmeasured_media'])
    assert.equal((await (await job((await upload(25)).url, 5)).json()).error, 'invalid_duration')
    assert.equal((await (await job((await upload(1)).url, 5)).json()).error, 'invalid_duration')
    assert.equal(await balance(), before)
    assert.equal(sent.length, 3)
  } finally { t.restore() }
})

test('audio vers vidéo : un audio à la durée maximale, mesuré un peu au-dessus (trames de remplissage d’un MP3), est accepté et facturé au maximum', async () => {
  const { VIDEO_MODELS, findModel, videoCost } = await import('@studio/catalog')
  const { frames } = await import('./media.test.js')
  const pro = findModel(VIDEO_MODELS, 'ltx-2-3-a2v') // 2 à 10 s
  let n = 0
  const t = setup((url) => {
    if (url.includes('storage/upload/initiate')) { n++; return { body: { file_url: `https://v3b.fal.media/files/b${n}.mp3`, upload_url: `https://v3b.fal.media/upload/${n}` } } }
    if (url.startsWith('https://queue.fal.run/')) return { body: queued }
    return { body: {} }
  })
  const upload = async (secs) => { const mp3 = frames(128, Math.round((secs * 44100) / 1152)); return (await t.req('/uploads?name=voix.mp3', { method: 'POST', headers: { 'content-type': 'audio/mpeg', 'content-length': String(mp3.length) }, body: mp3 })).json() }
  const job = (audioUrl) => t.req('/jobs', post({ kind: 'video', modelId: pro.id, plans: [{ text: 'une chanteuse', dur: 10 }], secs: 10, ratio: 'auto', audioUrl }))
  try {
    const edge = await upload(10.1) // 10 s d'après le navigateur
    assert.equal(edge.secs, 10.1)
    const ok = await job(edge.url)
    assert.deepEqual([ok.status, (await ok.json()).cost], [202, videoCost(pro, 10)])
    assert.equal((await (await job((await upload(10.6)).url)).json()).error, 'invalid_duration')
  } finally { t.restore() }
})

test('Happy Wan : la limite de 25 000 caractères compte le texte envoyé à fal (citations « Image 1 ») ; au-delà, refusé avant le débit', async () => {
  const sent = []
  const t = setup((url, init) => {
    if (url.includes('/alibaba/happy-wan/')) { sent.push(JSON.parse(init.body)); return { body: queued } }
    return { body: {} }
  })
  const hw = (n) => ({ kind: 'video', modelId: 'happy-wan', plans: [{ text: `${'x'.repeat(n)} <<<image_1>>>`, dur: 20 }], secs: 20, resolution: '720p', ratio: '9:16', sound: true, references: [{ kind: 'image', url: 'https://v3b.fal.media/files/b/hw/1.png' }] })
  try {
    const ok = await t.req('/jobs', post(hw(24988))) // 25 002 caractères tapés, 24 996 envoyés
    assert.equal(ok.status, 202)
    assert.equal(sent[0].prompt.length, 24996)
    const start = (await (await t.req('/wallet')).json()).balance
    const no = await t.req('/jobs', post(hw(24994))) // 25 002 envoyés
    assert.equal(no.status, 400)
    assert.equal((await no.json()).error, 'prompt_too_long')
    assert.equal((await (await t.req('/wallet')).json()).balance, start)
    assert.equal(sent.length, 1)
  } finally { t.restore() }
})

test('référence créée par l’IA : une image Nano Banana 2 en 9:16 et 1K est débitée de 2,9 cauris, puis remboursée si fal échoue', async () => {
  const sent = []
  const t = setup((url, init) => {
    if (url.endsWith('/fal-ai/nano-banana-2')) { sent.push(JSON.parse(init.body)); return { body: queued } }
    if (url.includes('/status')) return { body: { status: 'COMPLETED' } }
    return { status: 422, body: { detail: 'requête refusée' } } // refus définitif du résultat
  })
  try {
    const start = (await (await t.req('/wallet')).json()).balance
    const prompt = 'Femme de 50 ans, en pied, de face, pagne bleu, fond gris neutre uni. Personnes fictives. Aucun texte, lettre, logo, drapeau ni insigne dans l’image.'
    const res = await t.req('/jobs', post({ kind: 'image', modelId: 'nano-banana-2', prompt, resolution: '1K', ratio: '9:16', count: 1 }))
    const { jobId, balance } = await res.json()
    assert.equal(res.status, 202)
    assert.equal(Math.round((start - balance) * 10) / 10, 2.9)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].aspect_ratio, '9:16')
    assert.equal(sent[0].resolution, '1K')
    assert.equal(sent[0].num_images, 1)
    const done = await (await t.req(`/jobs/${jobId}`)).json()
    assert.equal(done.status, 'FAILED')
    assert.equal(done.balance, start)
  } finally { t.restore() }
})
