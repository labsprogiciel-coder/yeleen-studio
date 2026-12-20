import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'
import { MEASURE_PAD_MS } from '../src/createJob.js'
import { sealWebhook } from '../src/jobs.js'
import { createProduction } from '../src/productions.js'
import { SCRIPT_TOKENS_STILLS, SYSTEM_CONTE_STILLS_SCRIPT, SYSTEM_FACELESS_STILLS_SCRIPT, parseScript, scriptChars, scriptInput } from '../src/episodes.js'
import { POLL_MAX, stillsLeftToDo, stillsTexts } from '../src/stills.js'
import { STILLS_NARRATION_MAX, composePayload, stillsPlan, stillsSeed } from '@studio/catalog/stills'
import { normalizeConte, normalizeFaceless } from '../src/productions.js'
import { resetUserCache } from '../src/users.js'
import { testD1 } from './d1.js'
import { memoryStorage } from './storage.js'

beforeEach(() => resetUserCache())

/* Script de test ---------------------------------------------------------------------------------------------------------- */

const SEASON = [{ id: 'ep1', title: 'Soundiata', summary: 'La naissance de l’empire du Mali.' }, { id: 'ep2', title: 'Kankou Moussa', summary: 'Le pèlerinage.' }]
const PHRASE = 'Le griot raconte la grandeur de l’empire du Mali et ses marchés de sel.'
/** Une partie : `images` lignes d'images, chacune suivie d'environ `chars / images` caractères de narration. */
function part(k, { images = 6, chars = 600 } = {}) {
  const lines = [`[Partie ${k}]`]
  for (let i = 0; i < images; i++) {
    lines.push(`(Tombouctou, cour d’une mosquée en terre, scène ${k}.${i}.)`)
    let said = ''
    while (said.length + PHRASE.length + 1 <= chars / images) said += `${said ? ' ' : ''}${PHRASE}`
    lines.push(said || PHRASE)
  }
  return lines.join('\n')
}
const scriptOf = (n, opts) => Array.from({ length: n }, (_, k) => part(k + 1, opts)).join('\n\n')

/** Trames MP3 MPEG-1 couche III, 128 kbit/s, 44,1 kHz (voir measure.test.js) : `secs` secondes de voix. */
const FRAME = Math.floor((144 * 128 * 1000) / 44100)
const mp3 = (secs) => {
  const n = Math.round((secs * 44100) / 1152)
  const out = new Uint8Array(FRAME * n)
  for (let i = 0; i < n; i++) out.set([0xff, 0xfb, 0x90, 0x00], i * FRAME)
  return out
}
const msOf = (secs) => Math.ceil((Math.round(((Math.round((secs * 44100) / 1152) * 1152) / 44100) * 10) / 10) * 1000) + MEASURE_PAD_MS

/* Fonctions pures --------------------------------------------------------------------------------------------------------- */

test('stillsTexts : narration et images de chaque partie, parties vides ou trop longues refusées', () => {
  const production = { kind: 'faceless', title: 'Empires d’Afrique', data: normalizeFaceless({ concept: 'L’histoire des grands empires.', format: { minutes: 3 }, season: SEASON }) }
  const cut = stillsTexts(production, SEASON[0], scriptOf(3), 3, '16:9')
  assert.equal(cut.parts.length, 3)
  for (const p of cut.parts) {
    assert.equal(p.images.length, 6)
    assert.ok(!p.narration.includes('(') && !p.narration.includes('[Partie'))
    assert.ok(p.images.every((i) => /Tombouctou/.test(i.prompt) && /Cadre horizontal 16:9/.test(i.prompt) && i.w > 0))
  }
  assert.deepEqual(stillsTexts(production, SEASON[0], 'un', 3, '16:9').error.body, { error: 'script_too_short', parts: 3 })
  const empty = `${part(1)}\n\n[Partie 2]\n(Une image seule.)\n\n${part(3)}`
  assert.deepEqual(stillsTexts(production, SEASON[0], empty, 3, '16:9').error.body, { error: 'part_empty', part: 1 })
  const long = `${part(1)}\n\n${part(2, { chars: 1300 })}\n\n${part(3)}`
  assert.deepEqual(stillsTexts(production, SEASON[0], long, 3, '16:9').error.body, { error: 'part_too_long', part: 1, max: STILLS_NARRATION_MAX })
})

test('script « Images + voix off » : une partie par minute, 6 blocs, narration de 800 caractères visée, 12 000 jetons', () => {
  const production = { kind: 'faceless', title: 'Empires d’Afrique', data: normalizeFaceless({ concept: 'L’histoire des grands empires.', narrator: { name: 'Ibrahim' }, format: { minutes: 5 }, season: SEASON }) }
  const i = scriptInput(production, SEASON[0], 1, [60, 60, 60, 60, 60], 'modele/test', { engine: 'stills' })
  assert.equal(i.system_prompt, SYSTEM_FACELESS_STILLS_SCRIPT)
  assert.equal(i.max_tokens, SCRIPT_TOKENS_STILLS)
  assert.ok(SCRIPT_TOKENS_STILLS >= 10000)
  assert.match(i.prompt, /en 5 parties/)
  assert.match(i.prompt, /environ 800 de narration \(1000 au plus\)/)
  assert.match(SYSTEM_FACELESS_STILLS_SCRIPT, /6 blocs/)
  assert.equal(scriptChars('faceless', 60, 'stills'), 1200)
  assert.equal(scriptChars('faceless', 60), scriptChars('faceless', 60, 'clips'))
  // Borne de longueur donnée par la route (scriptMax du type) : 15 000 pour la vidéo faceless.
  const parties = Array.from({ length: 10 }, (_, k) => part(k + 1, { chars: 900 }).replace(/^\[Partie \d+\]\n/, ''))
  const r = parseScript(JSON.stringify({ parties }), { n: 10, max: 15000 })
  assert.equal(r.script.match(/\[Partie \d+\]/g).length, 10)
  assert.ok([...r.script].length > 6000 && [...r.script].length <= 15000)
})

/* Routes ------------------------------------------------------------------------------------------------------------------ */

/**
 * L'API en local (compte `demo`) : vrai Account (mémoire), vraie D1 (SQLite), faux R2 (avec le type des fichiers) et faux fal (file :
 * images Nano Banana, voix ElevenLabs en MP3 de `fal.voiceSecs` secondes, assemblage { video_url } ; `fal.result(req)` remplace le
 * résultat d'une demande ; appel direct pour le script).
 */
function setup(vars = {}, { writer = false } = {}) {
  const db = testD1()
  const { storage, store } = memoryStorage()
  // `writer` : la clé fal et D1 pour le Durable Object, qui fait lui-même « Écrire le script avec l'IA » (voir writes.js ; sans alarme
  // dans ce stockage, l'appel est fait dans la demande et la route répond comme avant).
  const account = new Account({ storage }, writer ? { ENV: 'dev', FAL_KEY: 'test', DB: db } : { ENV: 'dev' })
  let queue = Promise.resolve()
  const acc = { fetch: (request) => { const run = queue.then(() => account.fetch(request)); queue = run.catch(() => {}); return run } }
  const objects = new Map()
  const bucket = {
    put: async (k, body, opts) => { objects.set(k, { bytes: await new Response(body).arrayBuffer(), type: opts?.httpMetadata?.contentType }) },
    get: async (k) => (objects.has(k) ? { body: new Response(objects.get(k).bytes).body, httpMetadata: { contentType: objects.get(k).type } } : null),
    head: async (k) => (objects.has(k) ? { key: k, size: objects.get(k).bytes.byteLength } : null),
    delete: async (k) => { objects.delete(k) },
  }
  const env = {
    FAL_KEY: 'test', ENV: 'dev', ALLOWED_ORIGINS: 'http://localhost:5174', DB: db, WEBHOOK_SECRET: 'whsec', FILES: bucket, ...vars,
    ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => acc.fetch(new Request(url, init)) }) },
  }
  const fal = { n: 0, reqs: new Map(), runs: [], statusCalls: 0, voiceSecs: 20, result: () => null, script: () => ({ output: JSON.stringify({ refus: '', parties: ['(Un marché.)\nLe griot parle.'] }) }) }
  const resultOf = (rid, r) => {
    const own = fal.result(r, rid)
    if (own) return own
    if (r.endpoint === 'fal-ai/nano-banana-2') return { images: [{ url: `https://fal.media/${rid}.jpg`, content_type: 'image/jpeg' }] }
    if (r.endpoint.startsWith('fal-ai/elevenlabs/')) return { audio: { url: `https://fal.media/${rid}.mp3`, content_type: 'audio/mpeg' } }
    return { video_url: `https://fal.media/${rid}.mp4`, thumbnail_url: `https://fal.media/${rid}.jpg` }
  }
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.startsWith('https://fal.run/')) { fal.runs.push(JSON.parse(init.body)); return Response.json(await fal.script()) }
    if (u.startsWith('https://fal.media/')) {
      if (u.endsWith('.mp3')) return new Response(mp3(fal.voiceSecs), { headers: { 'content-type': 'audio/mpeg' } })
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': u.endsWith('.jpg') ? 'image/jpeg' : u.endsWith('.wav') ? 'audio/wav' : 'video/mp4' } })
    }
    const m = u.match(/^https:\/\/queue\.fal\.run\/x\/requests\/(r\d+)(\/status|\/cancel)?/)
    if (m) {
      const r = fal.reqs.get(m[1])
      if (m[2] === '/cancel') { r.status = 'CANCELED'; return Response.json({ status: 'CANCELLATION_REQUESTED' }) }
      if (m[2] === '/status') { fal.statusCalls++; return Response.json({ status: r.status === 'FAILED' ? 'COMPLETED' : r.status }) }
      if (r.status === 'FAILED') return Response.json({ detail: r.detail ?? 'refusé' }, { status: 422 })
      return Response.json(resultOf(m[1], r))
    }
    if (u.startsWith('https://queue.fal.run/') && init.method === 'POST') {
      const endpoint = u.slice('https://queue.fal.run/'.length).split('?')[0]
      const rid = `r${++fal.n}`
      fal.reqs.set(rid, { endpoint, input: JSON.parse(init.body), status: 'IN_QUEUE' })
      const base = `https://queue.fal.run/x/requests/${rid}`
      return Response.json({ request_id: rid, status_url: `${base}/status`, response_url: base, cancel_url: `${base}/cancel` })
    }
    throw new Error(`appel inattendu : ${u}`)
  }
  const req = async (path, init) => {
    const res = await app.fetch(new Request(`http://api${path}`, init), env)
    return { status: res.status, body: await res.json() }
  }
  const json = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const acct = async (path, body) => (await acc.fetch(new Request(`https://account${path}`, { method: 'POST', body: JSON.stringify(body ?? {}), headers: { 'x-account': 'demo' } }))).json()
  const getJob = (id) => acc.fetch(new Request(`https://account/job/get?id=${id}`, { headers: { 'x-account': 'demo' } })).then((r) => r.json())
  const faceless = async (minutes = 3, data = {}) => (await createProduction(db, 'demo', {
    kind: 'faceless', title: 'Empires d’Afrique',
    data: { concept: 'L’histoire des grands empires d’Afrique racontée comme un film.', narrator: { name: 'Ibrahim', voice: 'grave de conteur' }, format: { episodes: 6, minutes }, season: SEASON, ...data },
  })).production.id
  const conte = async (minutes = 3, data = {}) => (await createProduction(db, 'demo', {
    kind: 'conte', title: 'Contes de la savane',
    data: { concept: 'Des contes de la savane racontés à la veillée, chacun avec sa morale.', narrator: { name: 'Vieux Moussa', voice: 'chaleureuse de conteur' }, format: { episodes: 6, minutes }, season: SEASON, ...data },
  })).production.id
  const hook = async (jobId) => {
    const k = await sealWebhook('whsec', 'demo', jobId)
    return (await app.fetch(new Request(`http://api/webhooks/fal?k=${encodeURIComponent(k)}`, { method: 'POST', body: '{}' }), env)).status
  }
  /** La génération `jobId` se termine chez fal (`COMPLETED`, ou `FAILED` avec `detail`), puis fal appelle le webhook. */
  const finish = async (jobId, status = 'COMPLETED', detail) => {
    const job = await getJob(jobId)
    Object.assign(fal.reqs.get(job.requestId), { status, ...(detail ? { detail } : {}) })
    return hook(jobId)
  }
  const parts = () => db.raw.prepare('SELECT * FROM episode_parts ORDER BY slot, attempt').all()
  const latest = (slot) => parts().filter((r) => r.slot === slot).at(-1)
  /** Termine toutes les générations envoyées (sauf l'assemblage), vague après vague ; `how(slot)` : 'COMPLETED' ou [statut, détail]. */
  const finishAll = async (how = () => 'COMPLETED') => {
    for (let changed = true; changed;) {
      changed = false
      for (const r of parts()) {
        if (r.slot === 'c0') continue
        const job = await getJob(r.job_id)
        if (!job || job.status !== 'IN_QUEUE' || job.submitting) continue
        const h = how(r.slot)
        await finish(r.job_id, ...(Array.isArray(h) ? h : [h]))
        changed = true
      }
    }
  }
  const episodes = (id) => req(`/productions/${id}/episodes`)
  const episode = async (id, ep = 'ep1') => (await episodes(id)).body.episodes.find((e) => e.id === ep)
  const generate = (id, body, ep = 'ep1') => req(`/productions/${id}/episodes/${ep}`, json('POST', body))
  const setScript = (id, script, ep = 'ep1') => req(`/productions/${id}/episodes/${ep}/script`, json('PUT', { script }))
  const balance = async () => (await acct('/balance')).balance
  const sent = (prefix) => [...fal.reqs.values()].filter((r) => r.endpoint.startsWith(prefix))
  return { db, env, store, objects, fal, req, json, acct, getJob, faceless, conte, hook, finish, finishAll, parts, latest, episodes, episode, generate, setScript, balance, sent, restore: () => { globalThis.fetch = real } }
}
const GO = (cost, extra = {}) => ({ requestId: 'stills-000001', model: 'stills:Brian', resolution: '1K', expectedCost: cost, ...extra })

test('GET épisodes faceless : « Images + voix off » d’abord et par défaut, devis par résolution, plafonds ; les clips restent proposés', async () => {
  const t = setup()
  try {
    const id = await t.faceless(8)
    const b = (await t.episodes(id)).body
    assert.equal(b.defaultModel, 'stills')
    assert.equal(b.models[0].id, 'stills')
    assert.equal(b.models[0].engine, 'stills')
    assert.equal(b.models[0].available, true)
    assert.deepEqual(b.models[0].perPart, { images: 6, secs: 60 })
    assert.equal(b.models[0].voiceDefault, 'Brian')
    assert.ok(b.models.some((m) => m.id === 'happy-wan' && m.engine === 'clips'))
    assert.deepEqual(b.allowedStills, [180, 300, 480, 600])
    assert.equal(b.durationAllowedStills, true)
    assert.deepEqual(b.quotes.stills['1K'], { cost: 173.2, parts: 8, images: 48, voices: 8, merges: 1, ok: true })
    assert.deepEqual(b.quotes.stills['2K'], { cost: 240.4, parts: 8, images: 48, voices: 8, merges: 1, ok: true })
    assert.ok(b.quotes['happy-wan']) // devis des clips inchangés
    assert.deepEqual(b.limits, { cost: 2000, parts: 30, clip: 600, script: 15000, stills: 80 })
    // Plafond de générations abaissé : devis refusé.
    const low = setup({ MAX_EPISODE_SLOTS: '40' })
    try {
      assert.equal((await low.episodes(await low.faceless(8))).body.quotes.stills['1K'].error, 'too_many_parts')
    } finally { low.restore() }
    // Script de 15 000 caractères accepté pour la vidéo faceless.
    assert.equal((await t.setScript(id, 'é'.repeat(15000))).status, 200)
    assert.deepEqual((await t.setScript(id, 'x'.repeat(15001))).body, { error: 'script_too_long', max: 15000 })
  } finally { t.restore() }
})

test('POST script avec `stills` : une partie par minute, prompt et temps du moteur, script enregistré', async () => {
  const t = setup({}, { writer: true })
  try {
    const id = await t.faceless(3)
    t.fal.script = () => ({ output: JSON.stringify({ refus: '', parties: [1, 2, 3].map((k) => part(k).replace(/^\[Partie \d+\]\n/, '')) }) })
    const r = await t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', { model: 'stills' }))
    assert.equal(r.status, 200)
    assert.equal(t.fal.runs[0].system_prompt, SYSTEM_FACELESS_STILLS_SCRIPT)
    assert.equal(t.fal.runs[0].max_tokens, SCRIPT_TOKENS_STILLS)
    assert.match(t.fal.runs[0].prompt, /en 3 parties/)
    assert.equal(r.body.episode.script.match(/\[Partie \d+\]/g).length, 3)
    // Sans modèle : le script des clips, comme avant.
    t.fal.runs.length = 0
    await t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', {}))
    assert.notEqual(t.fal.runs[0].system_prompt, SYSTEM_FACELESS_STILLS_SCRIPT)
    assert.equal(t.fal.runs[0].max_tokens, 4000)
  } finally { t.restore() }
})

test('lancement : contrôles avant tout débit (voix, résolution, script, prix)', async () => {
  const t = setup()
  try {
    const id = await t.faceless(3)
    assert.deepEqual((await t.generate(id, GO(1))).body, { error: 'empty_script' })
    await t.setScript(id, scriptOf(3))
    assert.deepEqual((await t.generate(id, GO(1, { model: 'stills' }))).body, { error: 'unknown_voice' })
    assert.deepEqual((await t.generate(id, GO(1, { model: 'stills:Inconnue' }))).body, { error: 'unknown_voice' })
    assert.equal((await t.generate(id, GO(1, { resolution: '4K' }))).body.error, 'unsupported_resolution')
    const plan = stillsPlan({ seconds: 180, resolution: '1K' })
    assert.deepEqual((await t.generate(id, GO(1))).body, { error: 'price_changed', cost: plan.cost, mode: 'fresh' })
    await t.setScript(id, `${part(1)}\n\n${part(2, { chars: 1300 })}\n\n${part(3)}`)
    assert.deepEqual((await t.generate(id, GO(plan.cost))).body, { error: 'part_too_long', part: 1, max: 1000 })
    await t.setScript(id, `${part(1)}\n\n[Partie 2]\n(Une image.)\n\n${part(3)}`)
    assert.deepEqual((await t.generate(id, GO(plan.cost))).body, { error: 'part_empty', part: 1 })
    assert.equal(await t.balance(), 240)
    assert.equal(t.fal.reqs.size, 0)
    assert.equal(t.parts().length, 0)
    // Sans R2 : refusé (les fichiers y sont lus pour la mesure et l'assemblage).
    const nofiles = setup({ FILES: undefined })
    try {
      const pid = await nofiles.faceless(3)
      await nofiles.setScript(pid, scriptOf(3))
      assert.equal((await nofiles.generate(pid, GO(plan.cost))).status, 503)
    } finally { nofiles.restore() }
  } finally { t.restore() }
})

test('vidéo de 8 min : vagues de 24, réservations, mesure des voix, assemblage unique avec image remplacée, vidéo prête', async () => {
  const t = setup()
  try {
    const id = await t.faceless(8)
    await t.setScript(id, scriptOf(8))
    const plan = stillsPlan({ seconds: 480, resolution: '1K' })
    assert.equal(plan.cost, 173.2)
    const r = await t.generate(id, GO(plan.cost))
    assert.equal(r.status, 202)
    assert.equal(r.body.mode, 'fresh')
    assert.equal(r.body.cost, 173.2)
    assert.equal(r.body.balance, 66.8) // tout est débité au lancement : générations envoyées et réservations
    const run = r.body.episode.run
    assert.equal(run.model, 'stills:Brian')
    assert.equal(run.engine, 'stills')
    assert.equal(run.voice, 'Brian')
    // Première vague : les 8 voix et 16 images (24 générations) ; les 32 autres images attendent, réservées.
    const voices = t.sent('fal-ai/elevenlabs/')
    const images = t.sent('fal-ai/nano-banana-2')
    assert.equal(voices.length, 8)
    assert.equal(images.length, 16)
    assert.ok(voices.every((v) => v.input.voice === 'Brian' && v.input.language_code === 'fr' && v.input.text.length <= 1000 && !v.input.text.includes('(')))
    assert.ok(images.every((i) => i.input.seed === stillsSeed(run.id) && i.input.output_format === 'jpeg' && i.input.num_images === 1))
    const rows = t.parts()
    assert.equal(rows.length, 56)
    assert.equal(rows.filter((x) => JSON.parse(x.inputs ?? '{}').held).length, 32)
    const holds = t.store.get('epholds')
    assert.equal(Object.keys(holds).length, 33)
    assert.equal(Object.entries(holds).find(([k]) => k.includes('.c0.'))[1].amount, plan.compose.cost)
    let e = await t.episode(id)
    assert.equal(e.status, 'busy')
    assert.deepEqual(e.images, { done: 0, total: 48, replaced: 0 })
    assert.deepEqual(e.voices, { done: 0, total: 8 })
    assert.equal(e.parts.length, 8)
    assert.deepEqual(e.parts[0].images, { done: 0, total: 6, failed: 0 })
    assert.equal(e.merges.length, 1)

    // Tout se termine, vague après vague ; une image refusée par Nano Banana (réponse sans image) est remplacée.
    const refused = 'i3_2'
    t.fal.result = (req) => (req.input.prompt?.includes('scène 4.2.') ? { images: [], description: 'Contenu refusé.' } : null)
    await t.finishAll()
    assert.equal(t.sent('fal-ai/nano-banana-2').length, 48)
    assert.equal((await t.getJob(t.latest(refused).job_id)).failure, 'moderation')
    // Chaque voix mesurée une fois, gardée dans sa tentative.
    for (let p = 0; p < 8; p++) assert.deepEqual(JSON.parse(t.latest(`v${p}`).inputs), { ms: msOf(20) })
    // Assemblage lancé une fois, avec sa réservation (aucun nouveau débit), les substitutions figées dans sa tentative.
    const compose = t.sent('fal-ai/ffmpeg-api/compose')
    assert.equal(compose.length, 1)
    const c0 = t.latest('c0')
    const frozen = JSON.parse(c0.inputs)
    assert.equal(frozen.replaced, 1)
    assert.equal(frozen.voices.length, 8)
    assert.equal(frozen.images[3][2], frozen.images[3][1]) // la précédente réussie de la même partie
    const tracks = compose[0].input.tracks
    assert.equal(tracks[1].keyframes.length, 8)
    assert.ok(tracks[1].keyframes.every((k) => k.duration === msOf(20) && /^http:\/\/api\/files\//.test(k.url)))
    const total = tracks[0].keyframes.reduce((n, k) => n + k.duration, 0)
    assert.equal(total, 8 * msOf(20) + 7 * 400 + 800)
    assert.equal(Object.keys(t.store.get('epholds')).length, 0)
    e = await t.episode(id)
    assert.equal(e.status, 'assembling')
    assert.deepEqual(e.images, { done: 47, total: 48, replaced: 1 })
    // Rejoué (webhook en double, lecture) : rien de plus.
    await t.hook(t.latest('v0').job_id)
    assert.equal(t.sent('fal-ai/ffmpeg-api/compose').length, 1)

    await t.finish(c0.job_id)
    e = await t.episode(id)
    assert.equal(e.status, 'ready')
    assert.equal(e.video.jobId, c0.job_id)
    assert.deepEqual(e.images, { done: 47, total: 48, replaced: 1 })
    const imageCost = plan.parts[0].images[0].cost
    assert.equal(e.cost, Math.round((173.2 - imageCost) * 10) / 10) // l'image refusée est remboursée
    assert.equal(await t.balance(), Math.round((66.8 + imageCost) * 10) / 10)
  } finally { t.restore() }
})

test('voix échouée : épisode en échec (voice), réservations rendues ; reprise : la voix et l’assemblage seuls ; autre voix → run_mismatch', async () => {
  const t = setup()
  try {
    const id = await t.faceless(3)
    await t.setScript(id, scriptOf(3))
    const plan = stillsPlan({ seconds: 180, resolution: '1K' })
    assert.equal((await t.generate(id, GO(plan.cost))).status, 202)
    assert.equal(t.sent('fal-ai/nano-banana-2').length, 18) // 21 générations : une seule vague
    await t.finishAll((slot) => (slot === 'v1' ? ['FAILED', 'panne'] : 'COMPLETED'))
    let e = await t.episode(id)
    assert.equal(e.status, 'failed')
    assert.equal(e.failure, 'part_failed')
    assert.equal(e.failedPart, 1)
    assert.equal(e.failedItem, 'voice')
    assert.equal(e.parts[1].status, 'failed')
    assert.equal(Object.keys(t.store.get('epholds')).length, 0)
    assert.equal(t.sent('fal-ai/ffmpeg-api/compose').length, 0)
    const voiceCost = plan.parts[0].voice.cost
    assert.deepEqual(e.resume, { cost: Math.round((voiceCost + plan.compose.cost) * 10) / 10, parts: 1, merges: 1, voices: 1, images: 0 })
    assert.equal(await t.balance(), Math.round((240 - plan.cost + voiceCost + plan.compose.cost) * 10) / 10)

    assert.equal((await t.generate(id, GO(e.resume.cost, { requestId: 'stills-000002', model: 'stills:George' }))).body.error, 'run_mismatch')
    const r = await t.generate(id, GO(e.resume.cost, { requestId: 'stills-000002' }))
    assert.equal(r.status, 202)
    assert.equal(r.body.mode, 'resume')
    assert.equal(t.sent('fal-ai/elevenlabs/').length, 4)
    assert.equal(t.latest('v1').attempt, 2)
    await t.finishAll()
    assert.equal(t.sent('fal-ai/ffmpeg-api/compose').length, 1)
    await t.finish(t.latest('c0').job_id)
    e = await t.episode(id)
    assert.equal(e.status, 'ready')
    assert.deepEqual(e.images, { done: 18, total: 18, replaced: 0 })
    assert.equal((await t.generate(id, GO(1, { requestId: 'stills-000003' }))).body.error, 'already_ready')
  } finally { t.restore() }
})

test('images : une partie sans image réussie → part_failed (images) ; reprise : seulement ces images', async () => {
  const t = setup()
  try {
    const id = await t.faceless(3)
    await t.setScript(id, scriptOf(3))
    const plan = stillsPlan({ seconds: 180, resolution: '1K' })
    await t.generate(id, GO(plan.cost))
    await t.finishAll((slot) => (slot.startsWith('i2_') ? ['FAILED', 'panne'] : 'COMPLETED'))
    const e = await t.episode(id)
    assert.equal(e.status, 'failed')
    assert.equal(e.failure, 'part_failed')
    assert.equal(e.failedPart, 2)
    assert.equal(e.failedItem, 'images')
    assert.equal(e.parts[2].status, 'failed')
    assert.deepEqual(e.parts[2].images, { done: 0, total: 6, failed: 6 })
    assert.equal(e.resume.images, 6)
    assert.equal(e.resume.voices, 0)
    assert.equal(e.resume.cost, Math.round((6 * plan.parts[0].images[0].cost + plan.compose.cost) * 10) / 10)
    assert.equal(t.sent('fal-ai/ffmpeg-api/compose').length, 0)
  } finally { t.restore() }
})

test('voix refusée pour son contenu : reprise refusée (part_refused) tant que la partie n’a pas changé', async () => {
  const t = setup()
  try {
    const id = await t.faceless(3)
    await t.setScript(id, scriptOf(3))
    const plan = stillsPlan({ seconds: 180, resolution: '1K' })
    await t.generate(id, GO(plan.cost))
    await t.finishAll((slot) => (slot === 'v0' ? ['FAILED', 'content_policy_violation'] : 'COMPLETED'))
    let e = await t.episode(id)
    assert.equal(e.status, 'failed')
    assert.deepEqual(e.resume.refused, [0])
    const before = await t.balance()
    assert.deepEqual((await t.generate(id, GO(e.resume.cost, { requestId: 'stills-000002' }))).body, { error: 'part_refused', part: 0, parts: [0] })
    assert.equal(await t.balance(), before)
    // Partie modifiée : la reprise part.
    await t.setScript(id, scriptOf(3).replace('[Partie 1]\n', '[Partie 1]\nUn autre début, plus sobre.\n'))
    e = await t.episode(id)
    assert.equal(e.resume.refused, undefined)
    assert.equal((await t.generate(id, GO(e.resume.cost, { requestId: 'stills-000002' }))).status, 202)
  } finally { t.restore() }
})

test('voix illisible : mesure en échec gardée (bad), épisode en échec (missing) au lieu d’un assemblage faux', async () => {
  const t = setup()
  try {
    const id = await t.faceless(3)
    await t.setScript(id, scriptOf(3))
    await t.generate(id, GO(stillsPlan({ seconds: 180, resolution: '1K' }).cost))
    const v2 = t.latest('v2').job_id
    const rid = (await t.getJob(v2)).requestId
    t.fal.result = (req, r) => (r === rid ? { audio: { url: `https://fal.media/${r}.wav`, content_type: 'audio/wav' } } : null)
    await t.finishAll()
    assert.deepEqual(JSON.parse(t.latest('v2').inputs), { ms: null, bad: 1 })
    const e = await t.episode(id)
    assert.equal(e.status, 'failed')
    assert.equal(e.failure, 'missing')
    assert.equal(e.failedPart, 2)
    assert.equal(e.failedItem, 'voice')
    assert.equal(e.parts[2].status, 'missing')
    assert.equal(e.resume.voices, 1)
    assert.equal(t.sent('fal-ai/ffmpeg-api/compose').length, 0)
  } finally { t.restore() }
})

test('lecture : au plus POLL_MAX générations relues chez le fournisseur par passage', async () => {
  const t = setup()
  try {
    const id = await t.faceless(8)
    await t.setScript(id, scriptOf(8))
    await t.generate(id, GO(173.2))
    t.db.raw.prepare('UPDATE episodes SET polled_at = 0').run()
    t.fal.statusCalls = 0
    await t.episodes(id)
    assert.equal(POLL_MAX, 10)
    assert.equal(t.fal.statusCalls, POLL_MAX)
  } finally { t.restore() }
})

test('stillsLeftToDo : images refusées sur un prompt inchangé gardées (remplacées), jamais repayées', () => {
  const plan = stillsPlan({ seconds: 180, resolution: '1K' })
  const item = (status, extra = {}) => ({ status, cost: 1, job: status === 'failed' ? { status: 'FAILED', failure: extra.failure ?? 'provider' } : null, row: { text_hash: extra.hash ?? 'h' }, ...extra })
  const st = {
    plan,
    voices: [0, 1, 2].map((index) => ({ index, ...item('done') })),
    images: [0, 1, 2].flatMap((p) => [0, 1, 2, 3, 4, 5].map((k) => ({ p, k, ...item(p === 1 && k === 0 ? 'failed' : 'done', p === 1 && k === 0 ? { failure: 'moderation' } : {}) }))),
    compose: { status: 'failed', cost: plan.compose.cost },
  }
  const hashes = { voices: ['h', 'h', 'h'], images: [0, 1, 2].map(() => Array(6).fill('h')) }
  const left = stillsLeftToDo(st, hashes)
  assert.deepEqual(left.images, [])
  assert.deepEqual(left.refused, [])
  assert.equal(left.cost, plan.compose.cost)
  // Prompt changé : refaite.
  hashes.images[1][0] = 'autre'
  assert.deepEqual(stillsLeftToDo(st, hashes).images, [[1, 0]])
})

test('composePayload : pistes images et voix en millisecondes (forme provisoire)', () => {
  const v = { images: ['a', 'b'], audios: ['v'], timeline: { image: [1000, 2000], audio: [[0, 2500]] }, seconds: 60 }
  assert.deepEqual(composePayload(v).tracks.map((x) => x.keyframes), [
    [{ timestamp: 0, duration: 1000, url: 'a' }, { timestamp: 1000, duration: 2000, url: 'b' }],
    [{ timestamp: 0, duration: 2500, url: 'v' }],
  ])
})

test('assemblage échoué : merge_failed ; reprise : l’assemblage seul, nouvelle tentative sous la nouvelle demande', async () => {
  const t = setup()
  try {
    const id = await t.faceless(3)
    await t.setScript(id, scriptOf(3))
    const plan = stillsPlan({ seconds: 180, resolution: '1K' })
    await t.generate(id, GO(plan.cost))
    await t.finishAll()
    await t.finish(t.latest('c0').job_id, 'FAILED', 'panne')
    let e = await t.episode(id)
    assert.equal(e.status, 'failed')
    assert.equal(e.failure, 'merge_failed')
    assert.equal(e.failedItem, null)
    assert.deepEqual(e.resume, { cost: plan.compose.cost, parts: 0, merges: 1, voices: 0, images: 0 })
    const r = await t.generate(id, GO(plan.compose.cost, { requestId: 'stills-000002' }))
    assert.equal(r.status, 202)
    // Toutes les entrées sont prêtes : l'assemblage repart tout de suite, avec la réservation de la reprise.
    assert.equal(t.sent('fal-ai/ffmpeg-api/compose').length, 2)
    assert.equal(t.latest('c0').attempt, 2)
    assert.equal(t.latest('c0').request_id, 'stills-000002')
    await t.finish(t.latest('c0').job_id)
    e = await t.episode(id)
    assert.equal(e.status, 'ready')
    assert.equal(await t.balance(), Math.round((240 - plan.cost) * 10) / 10)
  } finally { t.restore() }
})

test('voix échouée pendant la première vague : les images réservées d’avance (rendues) sont refaites et payées à la reprise', async () => {
  const t = setup()
  try {
    const id = await t.faceless(8)
    await t.setScript(id, scriptOf(8))
    const plan = stillsPlan({ seconds: 480, resolution: '1K' })
    assert.equal((await t.generate(id, GO(plan.cost))).status, 202)
    await t.finish(t.latest('v0').job_id, 'FAILED', 'panne')
    let e = await t.episode(id)
    assert.equal(e.status, 'failed')
    assert.equal(e.failedItem, 'voice')
    // Réservations rendues (assemblage et 32 images de la vague suivante) : ces images sont à refaire, et à payer, à la reprise.
    assert.equal(Object.keys(t.store.get('epholds')).length, 0)
    const image = plan.parts[0].images[0].cost
    assert.equal(e.resume.images, 32)
    assert.equal(e.resume.voices, 1)
    assert.equal(e.resume.cost, Math.round((plan.parts[0].voice.cost + 32 * image + plan.compose.cost) * 10) / 10)
    const r = await t.generate(id, GO(e.resume.cost, { requestId: 'stills-000002' }))
    assert.equal(r.status, 202)
    assert.equal(r.body.mode, 'resume')
    await t.finishAll()
    assert.equal(t.sent('fal-ai/nano-banana-2').length, 48)
    await t.finish(t.latest('c0').job_id)
    e = await t.episode(id)
    assert.equal(e.status, 'ready')
    assert.deepEqual(e.images, { done: 48, total: 48, replaced: 0 })
    assert.equal(await t.balance(), Math.round((240 - plan.cost) * 10) / 10)
  } finally { t.restore() }
})

/* Conte animé (kind 'conte') ------------------------------------------------------------------------------------------------ */

const TALE = [{ id: 'ep1', title: 'Leuk et le puits', summary: 'Leuk apprend à partager l’eau du puits.' }]
const SAID = 'Alors Leuk dit à Bouki : partageons l’eau du puits, il y en a pour tous.'
/** Une partie de conte : `images` blocs, une ligne d'images puis des phrases « Conteur : … » (environ `chars` de narration en tout). */
function talePart(k, { images = 6, chars = 600 } = {}) {
  const lines = [`[Partie ${k}]`]
  for (let i = 0; i < images; i++) {
    lines.push(`(Leuk le lièvre au bord du puits, scène ${k}.${i}.)`)
    for (let said = 0; said + SAID.length <= chars / images; said += SAID.length + 1) lines.push(`Conteur : ${SAID}`)
  }
  return lines.join('\n')
}
const taleOf = (n, opts) => Array.from({ length: n }, (_, k) => talePart(k + 1, opts)).join('\n\n')

test('script « Images + voix off » du conte : son prompt, « Conteur », une partie par minute, 20 caractères par seconde', () => {
  const production = { kind: 'conte', title: 'Contes de la savane', data: normalizeConte({ concept: 'Des contes de la savane.', narrator: { name: 'Vieux Moussa' }, style: 'pastel', format: { minutes: 5 }, season: TALE }) }
  const i = scriptInput(production, TALE[0], 1, [60, 60, 60, 60, 60], 'modele/test', { engine: 'stills' })
  assert.equal(i.system_prompt, SYSTEM_CONTE_STILLS_SCRIPT)
  assert.equal(i.max_tokens, SCRIPT_TOKENS_STILLS)
  assert.match(i.prompt, /^Recueil : Contes de la savane\.\nConte 1 : « Leuk et le puits »\./)
  assert.match(i.prompt, /en 5 parties \(partie 1 : 60 s, environ 1200 caractères en tout, dont environ 800 de narration \(1000 au plus\) ;/)
  assert.match(i.prompt, /\nConteur : une voix chaleureuse de conteur\.\n/) // l'ancien prénom (Vieux Moussa) n'est plus repris
  assert.doesNotMatch(i.prompt, /Vieux Moussa/)
  assert.match(i.prompt, /\nStyle visuel des images fixes : dessin aux craies pastel/)
  assert.match(i.prompt, /\nDéroulé de chaque conte : Il était une fois \(20 s\) ;/)
  assert.match(i.prompt, /Écris les 5 parties du conte\.$/)
  for (const re of [/6 blocs/, /800 caractères de narration/, /jamais plus de 1000/, /« Conteur : texte »/, /Pas de crochets/]) assert.match(SYSTEM_CONTE_STILLS_SCRIPT, re)
  assert.equal(scriptChars('conte', 60, 'stills'), 1200)
  assert.equal(scriptChars('conte', 60), 600)
  assert.equal(scriptChars('conte', 60, 'stills'), scriptChars('faceless', 60, 'stills'))
})

test('stillsTexts conte : « Conteur : » retiré de la voix, images d’un conte illustré (personnages dessinés, pas « Aucun visage »)', () => {
  const production = { kind: 'conte', title: 'Contes de la savane', data: normalizeConte({ concept: 'Des contes de la savane.', format: { minutes: 3 }, season: TALE }) }
  const cut = stillsTexts(production, TALE[0], taleOf(3), 3, '16:9')
  assert.equal(cut.parts.length, 3)
  for (const p of cut.parts) {
    assert.ok(p.narration.startsWith(SAID) && !p.narration.includes('Conteur') && !p.narration.includes('('), p.narration)
    assert.ok(p.narration.includes('Leuk dit à Bouki : partageons')) // la parole rapportée reste entière
    assert.equal(p.images.length, 6)
    for (const { prompt } of p.images) {
      assert.match(prompt, /Leuk le lièvre au bord du puits/)
      assert.match(prompt, /Illustration fixe pour un conte raconté aux enfants « Contes de la savane » : Leuk et le puits\./)
      assert.match(prompt, /Style : illustration de livre pour enfants à l’aquarelle douce/)
      assert.match(prompt, /Aucun texte/)
      assert.doesNotMatch(prompt, /Aucun visage|documentaire/)
    }
  }
})

test('conte « Images + voix off » : GET (3 ou 5 min, George), lancement avec la voix du conteur, vidéo prête ; 8 min relue en 5', async () => {
  const t = setup()
  try {
    const id = await t.conte(3)
    const b = (await t.episodes(id)).body
    assert.equal(b.defaultModel, 'stills')
    assert.deepEqual([b.models[0].id, b.models[0].seconds, b.models[0].voiceDefault], ['stills', [180, 300], 'George'])
    assert.deepEqual([b.allowedStills, b.durationAllowedStills], [[180, 300], true])
    const plan = stillsPlan({ seconds: 180, resolution: '1K' })
    assert.deepEqual(b.quotes.stills['1K'], { cost: plan.cost, parts: 3, images: 18, voices: 3, merges: 1, ok: true })
    assert.equal(b.limits.script, 15000)

    await t.setScript(id, taleOf(3))
    const r = await t.generate(id, GO(plan.cost, { requestId: 'conte-stills-1', model: 'stills:George' }))
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.deepEqual([r.body.episode.run.model, r.body.episode.run.voice], ['stills:George', 'George'])
    const voices = t.sent('fal-ai/elevenlabs/')
    assert.equal(voices.length, 3)
    assert.ok(voices.every((v) => v.input.voice === 'George' && v.input.text.startsWith(SAID) && !v.input.text.includes('Conteur')))
    const images = t.sent('fal-ai/nano-banana-2')
    assert.equal(images.length, 18)
    assert.ok(images.every((i) => /Illustration fixe pour un conte/.test(i.input.prompt) && !/Aucun visage/.test(i.input.prompt)))
    await t.finishAll()
    const c0 = t.latest('c0')
    assert.equal(t.sent('fal-ai/ffmpeg-api/compose').length, 1)
    await t.finish(c0.job_id)
    const e = await t.episode(id)
    assert.equal(e.status, 'ready')
    assert.equal(e.cost, plan.cost)
    assert.equal(await t.balance(), Math.round((240 - plan.cost) * 10) / 10)
  } finally { t.restore() }
  // Un conte enregistré avec une durée hors bornes (écrite à la main dans D1) : relu à travers la normalisation, 5 min par défaut.
  const u = setup()
  try {
    const id = await u.conte(5)
    u.db.raw.prepare('UPDATE productions SET data = json_set(data, \'$.format.minutes\', 8) WHERE id = ?').run(id)
    const b = (await u.episodes(id)).body
    assert.equal(b.seconds, 300)
    assert.equal(b.durationAllowedStills, true)
  } finally { u.restore() }
})
