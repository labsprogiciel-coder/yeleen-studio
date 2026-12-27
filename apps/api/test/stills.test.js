import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'
import { MEASURE_PAD_MS } from '../src/createJob.js'
import { sealWebhook } from '../src/jobs.js'
import { createProduction } from '../src/productions.js'
import { clipPrompt, label, launchFiles, SCRIPT_TOKENS_STILLS, SYSTEM_CONTE_STILLS_SCRIPT, SYSTEM_FACELESS_STILLS_SCRIPT, parseScript, scriptChars, scriptInput } from '../src/episodes.js'
import { POLL_MAX, stillsLeftToDo, stillsTexts } from '../src/stills.js'
import { episodePlan, readBrief, scriptBrief } from '@studio/catalog/episodes'
import { STILLS_NARRATION_MAX, composePayload, stillsPlan, stillsSeed } from '@studio/catalog/stills'
import { normalizeConte, normalizeFaceless, normalizePub } from '../src/productions.js'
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
  const doEnv = writer ? { ENV: 'dev', FAL_KEY: 'test', DB: db } : { ENV: 'dev' }
  const account = new Account({ storage }, doEnv)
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
  if (writer === 'launch') Object.assign(doEnv, { FILES: bucket, WEBHOOK_SECRET: 'whsec' }) // le compte lance aussi la vidéo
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
    assert.deepEqual(b.models[0].seconds, [180, 300, 480, 600])
    assert.deepEqual(b.models.find((m) => m.id === 'happy-wan').seconds, [10, 15, 20, 30, 45])
    assert.deepEqual([b.quotes['happy-wan']['480p'].seconds, b.quotes['happy-wan']['480p'].parts], [30, 1])
    assert.deepEqual(b.quotes.stills['1K'], { seconds: 480, cost: 173.2, parts: 8, images: 48, voices: 8, merges: 1, ok: true })
    assert.deepEqual(b.quotes.stills['2K'], { seconds: 480, cost: 240.4, parts: 8, images: 48, voices: 8, merges: 1, ok: true })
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
    assert.equal(t.fal.runs[0].max_tokens, SCRIPT_TOKENS_STILLS + 1000)
    assert.match(t.fal.runs[0].prompt, /en 3 parties/)
    assert.equal(r.body.episode.script.match(/\[Partie \d+\]/g).length, 3)
    // Sans modèle (un clip) : la demande telle quelle, sans IA.
    t.fal.runs.length = 0
    await t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', {}))
    assert.equal(t.fal.runs.length, 0)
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
      assert.match(prompt, /Style : cartoon 2D : contours nets/)
      assert.match(prompt, /Aucun texte/)
      assert.doesNotMatch(prompt, /Aucun visage|documentaire/)
    }
  }
})

test('conte « Images + voix off » : GET (3 ou 5 min, George), lancement avec la voix du conteur, vidéo prête ; 8 min relue en 3', async () => {
  const t = setup()
  try {
    const id = await t.conte(3)
    const b = (await t.episodes(id)).body
    assert.equal(b.defaultModel, 'stills')
    assert.deepEqual([b.models[0].id, b.models[0].seconds, b.models[0].voiceDefault], ['stills', [180, 300], 'George'])
    const plan = stillsPlan({ seconds: 180, resolution: '1K' })
    assert.deepEqual(b.quotes.stills['1K'], { seconds: 180, cost: plan.cost, parts: 3, images: 18, voices: 3, merges: 1, ok: true })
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
  // Un conte enregistré avec une durée hors bornes (écrite à la main dans D1) : relu à travers la normalisation, 3 min par défaut.
  const u = setup()
  try {
    const id = await u.conte(5)
    u.db.raw.prepare('UPDATE productions SET data = json_set(data, \'$.format.minutes\', 8) WHERE id = ?').run(id)
    const b = (await u.episodes(id)).body
    assert.deepEqual([b.quotes.stills['1K'].seconds, b.quotes.stills['1K'].ok], [180, true])
  } finally { u.restore() }
})

/* `stale` par le script ------------------------------------------------------------------------------------------------------- */

const hashOf = (t, id) => t.db.raw.prepare('SELECT source_hash FROM episodes WHERE production_id = ?').get(id).source_hash
/** Vidéo « Images + voix off » terminée : tout ce qui est envoyé réussit (sauf `how`), puis l'assemblage. Rend l'épisode. */
async function finishStills(t, id, how) {
  await t.finishAll(how)
  const c0 = t.latest('c0')
  if (c0) await t.finish(c0.job_id)
  return t.episode(id)
}

test('stale par le script (« Images + voix off ») : script modifié après le lancement → stale ; reprise après modification → stale, sans rien changer → à jour', async () => {
  const plan = stillsPlan({ seconds: 180, resolution: '1K' })
  const GEORGE = (cost, requestId) => GO(cost, { requestId, model: 'stills:George' })
  const EDITED = `${taleOf(3)}\nConteur : Et mon conte s’arrête là.` // la fin de la dernière partie a changé
  // Vidéo prête, puis script modifié.
  const t = setup()
  try {
    const id = await t.conte(3)
    await t.setScript(id, taleOf(3))
    const r = await t.generate(id, GEORGE(plan.cost, 'stale-stills-1'))
    assert.deepEqual([r.status, r.body.episode.stale], [202, false], JSON.stringify(r.body))
    assert.match(hashOf(t, id), /^v2:[0-9a-f]{32}$/)
    let e = await finishStills(t, id)
    assert.deepEqual([e.status, e.stale], ['ready', false])
    assert.equal((await t.setScript(id, EDITED)).body.episode.stale, true)
    e = await t.episode(id)
    assert.deepEqual([e.status, e.stale], ['ready', true])
    assert.equal((await t.setScript(id, taleOf(3))).body.episode.stale, false) // remis tel quel : à jour
    // Une ligne d'avant ce code (empreinte sans préfixe : titre et résumé seuls) : le script ne compte pas pour elle.
    t.db.raw.prepare("UPDATE episodes SET source_hash = 'ffffffffffffffff' WHERE production_id = ?").run(id)
    const before = (await t.episode(id)).stale
    assert.equal((await t.setScript(id, EDITED)).body.episode.stale, before)
  } finally { t.restore() }
  // Voix échouée, script modifié (la fin de la partie 3), reprise : la voix et les images gardées de la partie 3 viennent de l'ancien script.
  const u = setup()
  try {
    const id = await u.conte(3)
    await u.setScript(id, taleOf(3))
    await u.generate(id, GEORGE(plan.cost, 'stale-stills-2'))
    const launched = hashOf(u, id)
    let e = await finishStills(u, id, (slot) => (slot === 'v1' ? ['FAILED', 'panne'] : 'COMPLETED'))
    assert.deepEqual([e.status, e.stale], ['failed', false])
    await u.setScript(id, EDITED)
    const r = await u.generate(id, GEORGE(e.resume.cost, 'stale-stills-3'))
    assert.deepEqual([r.status, r.body.mode], [202, 'resume'], JSON.stringify(r.body))
    e = await finishStills(u, id)
    assert.deepEqual([e.status, e.stale], ['ready', true])
    assert.notEqual(hashOf(u, id), launched)
    assert.match(hashOf(u, id), /^v2:mixed:[0-9a-f]{16}$/) // jamais l'empreinte d'un script : remis tel quel, toujours stale
    assert.equal((await u.setScript(id, taleOf(3))).body.episode.stale, true)
    // Relance complète : la vidéo est celle du script actuel.
    const fresh = await u.generate(id, { ...GEORGE(plan.cost, 'stale-stills-4'), fresh: true })
    assert.deepEqual([fresh.status, fresh.body.mode, fresh.body.episode.stale], [202, 'fresh', false], JSON.stringify(fresh.body))
  } finally { u.restore() }
  // Voix échouée, reprise sans rien changer : à jour.
  const v = setup()
  try {
    const id = await v.faceless(3)
    await v.setScript(id, scriptOf(3))
    await v.generate(id, GO(plan.cost, { requestId: 'stale-stills-5' }))
    let e = await finishStills(v, id, (slot) => (slot === 'v2' ? ['FAILED', 'panne'] : 'COMPLETED'))
    assert.equal(e.status, 'failed')
    const r = await v.generate(id, GO(e.resume.cost, { requestId: 'stale-stills-6' }))
    assert.deepEqual([r.status, r.body.mode], [202, 'resume'], JSON.stringify(r.body))
    e = await finishStills(v, id)
    assert.deepEqual([e.status, e.stale], ['ready', false])
  } finally { v.restore() }
})

const withLine = (script, k, line) => script.replace(`[Partie ${k}]\n`, `[Partie ${k}]\n${line}\n`)

test('stale (« Images + voix off ») : une reprise n’est stale que si elle garde des voix ou des images faites d’un autre texte', async () => {
  const plan = stillsPlan({ seconds: 180, resolution: '1K' })
  const t = setup()
  try {
    // Voix refusée pour son contenu, narration de sa partie modifiée (le chemin qu'impose part_refused) : à jour.
    const id = await t.faceless(3)
    await t.setScript(id, scriptOf(3))
    await t.generate(id, GO(plan.cost))
    let e = await finishStills(t, id, (slot) => (slot === 'v0' ? ['FAILED', 'content_policy_violation'] : 'COMPLETED'))
    assert.equal((await t.generate(id, GO(e.resume.cost, { requestId: 'stills-stale-1' }))).body.error, 'part_refused')
    await t.setScript(id, withLine(scriptOf(3), 1, 'Un autre début, plus sobre.'))
    e = await t.episode(id)
    assert.deepEqual([e.resume.refused, e.resume.voices, e.resume.images, e.stale], [undefined, 1, 0, true])
    assert.equal((await t.generate(id, GO(e.resume.cost, { requestId: 'stills-stale-1' }))).status, 202)
    e = await finishStills(t, id)
    assert.deepEqual([e.status, e.stale], ['ready', false])
    assert.match(hashOf(t, id), /^v2:[0-9a-f]{32}$/)
  } finally { t.restore() }
  const u = setup()
  try {
    // Tout en échec (panne, tout remboursé), script modifié : la reprise refait tout du texte actuel, à jour.
    const id = await u.faceless(3)
    await u.setScript(id, scriptOf(3))
    await u.generate(id, GO(plan.cost))
    let e = await finishStills(u, id, () => ['FAILED', 'panne'])
    assert.equal(e.status, 'failed')
    assert.deepEqual([e.resume.voices, e.resume.images], [3, 18])
    await u.setScript(id, withLine(scriptOf(3), 2, 'Une phrase de plus.'))
    assert.equal((await u.generate(id, GO(e.resume.cost, { requestId: 'stills-stale-2' }))).status, 202)
    e = await finishStills(u, id)
    assert.deepEqual([e.status, e.stale], ['ready', false])
  } finally { u.restore() }
  const v = setup()
  try {
    // Lancé avec S1, voix 1 et 2 en échec ; S2 (narration des parties 2 et 3) ; reprise : la voix 1 réussit (faite de S2), la 2
    // échoue de nouveau. S1 remis, seconde reprise : la voix 2 est refaite de S1, la voix 1 (gardée) vient de S2 : toujours stale.
    const id = await v.faceless(3)
    const s2 = withLine(withLine(scriptOf(3), 2, 'Une phrase de plus.'), 3, 'Et une autre.')
    await v.setScript(id, scriptOf(3))
    await v.generate(id, GO(plan.cost))
    let e = await finishStills(v, id, (slot) => (['v1', 'v2'].includes(slot) ? ['FAILED', 'panne'] : 'COMPLETED'))
    await v.setScript(id, s2)
    assert.equal((await v.generate(id, GO(e.resume.cost, { requestId: 'stills-stale-3' }))).status, 202)
    e = await finishStills(v, id, (slot) => (slot === 'v2' ? ['FAILED', 'panne'] : 'COMPLETED'))
    assert.deepEqual([e.status, e.stale], ['failed', false]) // gardés : la voix 0 et les images, mêmes textes dans S1 et S2
    assert.equal((await v.setScript(id, scriptOf(3))).body.episode.stale, true)
    e = await v.episode(id)
    assert.equal((await v.generate(id, GO(e.resume.cost, { requestId: 'stills-stale-4' }))).status, 202)
    e = await finishStills(v, id)
    assert.deepEqual([e.status, e.stale], ['ready', true])
    // Relance complète : à jour.
    const fresh = await v.generate(id, { ...GO(plan.cost, { requestId: 'stills-stale-5' }), fresh: true })
    assert.deepEqual([fresh.status, fresh.body.mode, fresh.body.episode.stale], [202, 'fresh', false], JSON.stringify(fresh.body))
    e = await finishStills(v, id)
    assert.deepEqual([e.status, e.stale], ['ready', false])
  } finally { v.restore() }
})

/* Lignes d'avant « Départ express » ------------------------------------------------------------------------------------------ */

const digest16 = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)
/**
 * Rend la ligne de l'épisode telle que l'ancien code (commit eba0ca3) l'aurait écrite : empreinte de l'épisode sans préfixe (titre et
 * résumé seuls) et, pour chaque image, l'empreinte de son texte selon l'ancienne formulation, obtenue ici à partir du texte actuel par
 * `old` (remplacements littéraux, sans passer par le code de l'API). Rend le nombre d'images dont le texte a changé de formulation.
 */
async function asOldRow(t, id, script, old) {
  const production = (await t.req(`/productions/${id}`)).body.production
  const cut = stillsTexts(production, SEASON[0], script, 3, production.data.format.ratio)
  let changed = 0
  for (const r of t.parts().filter((x) => /^i\d+_\d+$/.test(x.slot))) {
    const [p, k] = r.slot.slice(1).split('_').map(Number)
    const prompt = cut.parts[p].images[k].prompt
    assert.equal(r.text_hash, `v2:${digest16(prompt)}`)
    if (old(prompt) !== prompt) changed++
    t.db.raw.prepare('UPDATE episode_parts SET text_hash = ? WHERE job_id = ?').run(digest16(old(prompt)), r.job_id)
  }
  t.db.raw.prepare('UPDATE episodes SET source_hash = ? WHERE production_id = ?').run(digest16(`${SEASON[0].title}\n${SEASON[0].summary}`), id)
  return changed
}

test('ligne d’avant « Départ express » (texte d’image à l’ancienne formulation) : images refusées toujours reconnues, devis, refused et part_refused inchangés', async () => {
  const plan = stillsPlan({ seconds: 180, resolution: '1K' })
  const refuse3 = (slot) => (slot.startsWith('i2_') ? ['FAILED', 'content_policy_violation'] : 'COMPLETED')
  const bare3 = `[Partie 3]\n${part(3).split('\n').slice(1).filter((l) => !l.startsWith('(')).join('\n')}` // aucune ligne d'images
  const cases = [
    // Série sans nom : « Sans titre » : titre, dans l'ancien texte de chaque image.
    { name: 'sans nom', script: scriptOf(3), untitled: true, old: (x) => x.replace('documentaire raconté « Soundiata ».', 'documentaire raconté « Sans titre » : Soundiata.'), changed: 18, fix: (x) => x.replace(/scène 3\./g, 'scène 3 bis.') },
    // Série nommée, partie sans ligne d'images : l'ancienne scène de repli n'avait pas le résumé.
    { name: 'partie sans images', script: [part(1), part(2), bare3].join('\n\n'), old: (x) => x.replace(`Soundiata : ${SEASON[0].summary} L’histoire`, 'Soundiata : L’histoire'), changed: 6, fix: (x) => x.replace(bare3, part(3)) },
  ]
  for (const c of cases) {
    const t = setup()
    try {
      const id = await t.faceless(3)
      if (c.untitled) t.db.raw.prepare("UPDATE productions SET title = '' WHERE id = ?").run(id)
      await t.setScript(id, c.script)
      await t.generate(id, GO(plan.cost))
      let e = await finishStills(t, id, refuse3)
      assert.deepEqual([e.status, e.failure, e.failedItem], ['failed', 'part_failed', 'images'], c.name)
      // Exécution de ce code : les six images de la partie 3 sont refusées sur un texte inchangé, la reprise est refusée.
      const quote = e.resume
      assert.deepEqual([quote.images, quote.refused], [0, [2]], c.name)
      const before = await t.balance()
      assert.equal((await t.generate(id, GO(quote.cost, { requestId: 'stills-old-1' }))).status, 422, c.name)
      // La même ligne écrite par l'ancien code : même devis, mêmes refus, même 422 ; rien n'est débité, rien n'est envoyé.
      assert.equal(await asOldRow(t, id, c.script, c.old), c.changed, c.name)
      e = await t.episode(id)
      assert.deepEqual([e.resume, e.stale], [quote, false], c.name)
      const sent = t.sent('fal-ai/nano-banana-2').length
      assert.deepEqual((await t.generate(id, GO(quote.cost, { requestId: 'stills-old-2' }))).body, { error: 'part_refused', part: 2, parts: [2] }, c.name)
      assert.deepEqual([await t.balance(), t.sent('fal-ai/nano-banana-2').length], [before, sent], c.name)
      // Le titre de la vidéo changé : les textes des images changent, les refus ne tiennent plus (comme avant).
      t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].title', 'Soundiata Keïta') WHERE id = ?").run(id)
      e = await t.episode(id)
      assert.deepEqual([e.resume.refused, e.resume.images, e.stale], [undefined, 6, true], c.name)
      // Remis : refusées de nouveau. Reprise après une modification des lignes d'images de la partie 3 seule (ancienne ligne) : images
      // et voix gardées reconnues (ancienne formule), la vidéo est à jour.
      t.db.raw.prepare("UPDATE productions SET data = json_set(data, '$.season[0].title', 'Soundiata') WHERE id = ?").run(id)
      assert.deepEqual((await t.episode(id)).resume.refused, [2], c.name)
      await t.setScript(id, c.fix(c.script))
      e = await t.episode(id)
      assert.deepEqual([e.resume.refused, e.resume.images, e.stale], [undefined, 6, false], c.name)
      assert.equal((await t.generate(id, GO(e.resume.cost, { requestId: 'stills-old-3' }))).status, 202, c.name)
      e = await finishStills(t, id)
      assert.deepEqual([e.status, e.stale], ['ready', false], c.name)
    } finally { t.restore() }
  }
})

test('ligne d’avant « Départ express » en échec, script modifié, reprise : stale ; sans rien changer : à jour', async () => {
  const plan = stillsPlan({ seconds: 180, resolution: '1K' })
  for (const edit of [false, true]) {
    const t = setup()
    try {
      const id = await t.faceless(3)
      t.db.raw.prepare("UPDATE productions SET title = '' WHERE id = ?").run(id)
      await t.setScript(id, scriptOf(3))
      await t.generate(id, GO(plan.cost))
      let e = await finishStills(t, id, (slot) => (slot === 'v1' ? ['FAILED', 'panne'] : 'COMPLETED'))
      await asOldRow(t, id, scriptOf(3), (x) => x.replace('documentaire raconté « Soundiata ».', 'documentaire raconté « Sans titre » : Soundiata.'))
      if (edit) await t.setScript(id, withLine(scriptOf(3), 1, 'Un autre début, plus sobre.'))
      e = await t.episode(id)
      assert.equal(e.stale, false) // ancienne formule : le script ne compte pas avant la reprise
      assert.deepEqual([e.resume.voices, e.resume.images], [1, 0])
      assert.equal((await t.generate(id, GO(e.resume.cost, { requestId: 'stills-old-4' }))).status, 202)
      e = await finishStills(t, id)
      assert.deepEqual([e.status, e.stale], ['ready', edit], String(edit))
    } finally { t.restore() }
  }
  // Image refusée remplacée (dans la tolérance) par l'ancien code, voix en panne : reprise par ce code, la voix échoue de nouveau ;
  // seconde reprise : l'image refusée (tentative de l'ancien code) est toujours reconnue, jamais repayée.
  const t = setup()
  try {
    const id = await t.faceless(3)
    t.db.raw.prepare("UPDATE productions SET title = '' WHERE id = ?").run(id)
    await t.setScript(id, scriptOf(3))
    await t.generate(id, GO(plan.cost))
    const how = (slot) => (slot === 'v1' ? ['FAILED', 'panne'] : slot === 'i0_0' ? ['FAILED', 'content_policy_violation'] : 'COMPLETED')
    let e = await finishStills(t, id, how)
    const quote = e.resume
    await asOldRow(t, id, scriptOf(3), (x) => x.replace('documentaire raconté « Soundiata ».', 'documentaire raconté « Sans titre » : Soundiata.'))
    e = await t.episode(id)
    assert.deepEqual(e.resume, quote)
    assert.deepEqual([quote.voices, quote.images], [1, 0])
    for (const requestId of ['stills-old-5', 'stills-old-6']) {
      assert.equal((await t.generate(id, GO(e.resume.cost, { requestId }))).status, 202)
      e = await finishStills(t, id, how)
      assert.deepEqual([e.status, e.resume], ['failed', quote], requestId)
    }
    assert.equal(t.sent('fal-ai/nano-banana-2').length, 18)
  } finally { t.restore() }
})

test('Départ express, « Images + voix off » : conte sans nom, sans titre ni concept → images et scène de repli tirées de l’idée, nom dans Créations sans « Sans titre »', async () => {
  const t = setup()
  try {
    const idea = 'Leuk le lièvre malin rend l’eau du puits à tout le village.'
    const made = await createProduction(t.db, 'demo', { kind: 'conte', title: '', data: { format: { minutes: 3 }, season: [{ id: 'c-a1', title: '', summary: idea }] } })
    const id = made.production.id
    // La deuxième partie n'a aucune ligne d'images : sa scène de repli est l'idée (ni titre ni concept ici).
    const bare = `[Partie 2]\n${Array.from({ length: 8 }, () => `Conteur : ${SAID}`).join('\n')}`
    await t.setScript(id, [talePart(1), bare, talePart(3)].join('\n\n'), 'c-a1')
    const plan = stillsPlan({ seconds: 180, resolution: '1K' })
    const r = await t.generate(id, GO(plan.cost, { requestId: 'express-stills-1', model: 'stills:George' }), 'c-a1')
    assert.equal(r.status, 202, JSON.stringify(r.body))
    const prompts = t.sent('fal-ai/nano-banana-2').map((i) => i.input.prompt)
    assert.equal(prompts.length, 18)
    assert.ok(prompts.every((p) => /\nIllustration fixe pour un conte raconté aux enfants\.\n/.test(p) && !/Sans titre|«\s*»/.test(p)))
    assert.equal(prompts.filter((p) => p.startsWith(`${idea} `)).length, 6) // les six images de la partie sans ligne d'images
    await t.finishAll()
    const c0 = t.latest('c0')
    assert.equal((await t.getJob(c0.job_id)).prompt, 'Épisode 1') // nom dans Créations : l'unité (pas de titre encore)
  } finally { t.restore() }
})

/* Fichiers de l'utilisateur et « Générer la vidéo » en un clic ---------------------------------------------------------------- */

const PHOTOS = [1, 2, 3].map((n) => ({ kind: 'image', url: `https://v3.fal.media/files/photo-${n}.jpg` }))
const PLAN3 = stillsPlan({ seconds: 180, resolution: '1K', photos: 3 })

test('photos : chacune prend la place d’une image (ni générée ni payée), présente dans l’assemblage ; reprise sans les renvoyer', async () => {
  const t = setup()
  try {
    const id = await t.faceless(3)
    await t.setScript(id, scriptOf(3))
    const plain = stillsPlan({ seconds: 180, resolution: '1K' })
    assert.equal(PLAN3.cost, Math.round((plain.cost - 3 * plain.parts[0].images[0].cost) * 10) / 10)
    // Refus avant tout débit : fichier hors de fal, type non pris, trop de photos (18 images pour 3 min), ancien prix.
    const bad = async (files, cost = PLAN3.cost) => { const r = await t.generate(id, GO(cost, { files })); return [r.status, r.body.error] }
    assert.deepEqual(await bad([{ kind: 'image', url: 'https://example.com/x.jpg' }]), [400, 'invalid_references'])
    assert.deepEqual(await bad([{ kind: 'video', url: PHOTOS[0].url }]), [400, 'invalid_references'])
    assert.deepEqual(await bad([{ kind: 'audio', url: PHOTOS[0].url }]), [400, 'too_many_references'])
    assert.deepEqual(await bad(Array.from({ length: 19 }, () => PHOTOS[0])), [400, 'too_many_references'])
    assert.deepEqual(await bad(PHOTOS, plain.cost), [409, 'price_changed'])
    assert.equal(await t.balance(), 240)

    const r = await t.generate(id, GO(PLAN3.cost, { files: PHOTOS }))
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.equal(r.body.balance, Math.round((240 - PLAN3.cost) * 10) / 10)
    assert.deepEqual(r.body.episode.images, { done: 3, total: 18, replaced: 0 })
    assert.equal(t.sent('fal-ai/nano-banana-2').length, 15)
    // Une voix échoue : la reprise ne paie qu'elle et l'assemblage, et garde les photos du lancement.
    await t.finishAll((slot) => (slot === 'v1' ? ['FAILED', 'panne'] : 'COMPLETED'))
    let e = await t.episode(id)
    assert.equal(e.status, 'failed')
    assert.deepEqual([e.resume.voices, e.resume.images], [1, 0])
    const again = await t.generate(id, GO(e.resume.cost, { requestId: 'stills-000002' }))
    assert.equal(again.status, 202, JSON.stringify(again.body))
    await t.finishAll()
    const compose = t.sent('fal-ai/ffmpeg-api/compose')
    assert.equal(compose.length, 1)
    const urls = compose[0].input.tracks[0].keyframes.map((k) => k.url)
    for (const p of PHOTOS) assert.equal(urls.filter((u) => u === p.url).length, 1)
    await t.finish(t.latest('c0').job_id)
    e = await t.episode(id)
    assert.equal(e.status, 'ready')
    assert.equal(e.stale, false)
    assert.deepEqual(e.images, { done: 18, total: 18, replaced: 0 })
  } finally { t.restore() }
})

const write = (t, id, launch, extra = {}) => t.req(`/productions/${id}/episodes/ep3/script`, t.json('POST', { model: 'stills:Brian', async: true, launch, ...extra }))
const IDEA = [...SEASON, { id: 'ep3', title: '', summary: 'Le sel de Taoudeni.\nMontre les caravanes.', files: ['a-1', 'a-2'] }]
const LAUNCH = { requestId: 'panneau-00001', resolution: '1K', expectedCost: PLAN3.cost, files: PHOTOS }

for (const [kind, seconds, ratio] of [['podcast', 45, '16:9'], ['drama', 30, '9:16']]) test(`un clic (${kind}) : script écrit, titré, puis épisode lancé par le compte ; empreinte rendue`, async () => {
  const t = setup({}, { writer: 'launch' })
  try {
    const { cost, parts } = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds })
    const data = { format: { episodes: 6, ratio, seconds }, season: [{ id: 'ep1', title: '', summary: 'Karim ouvre la valise.' }] }
    const { production: { id } } = await createProduction(t.db, 'demo', { kind, title: '', data })
    t.fal.script = () => ({ output: JSON.stringify({ refus: '', titre: 'Épisode 1 : La valise', parties: Array.from({ length: parts.length }, () => 'Karim : Ouvre.') }) })
    const go = (launch) => t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', { model: 'happy-wan', async: true, launch: { requestId: `saison-${kind}-1`, resolution: '480p', expectedCost: cost, ...launch } }))
    // Seulement les images de ses personnages et décors, ou de ses animateurs (`ref`).
    assert.deepEqual((await go({ files: PHOTOS })).body, { error: 'invalid_references' })
    await t.balance()
    t.store.set('wallet', { ...t.store.get('wallet'), balance: 500 })
    const r = await go()
    assert.equal(r.status, 202, JSON.stringify(r.body))
    const w = r.body.write
    assert.deepEqual([w.status, w.title, w.launch.ok, w.launch.cost], ['done', 'La valise', true, cost], JSON.stringify(w))
    const view = (await t.episodes(id)).body
    assert.equal(view.episodes[0].status, 'busy')
    const production = (await t.req(`/productions/${id}`)).body.production
    const brief = (over = {}) => scriptBrief({ kind, data: { ...production.data, ...over }, ep: production.data.season[0], modelId: 'happy-wan' })
    assert.deepEqual(readBrief(view.briefs.ep1, view.episodes[0].script), { brief: brief(), edited: false })
    // Un personnage ou un animateur nommé change le texte à dire.
    assert.notEqual(brief(kind === 'drama' ? { cast: [{ name: 'Karim', role: 'le chef' }] } : { hosts: [{ name: 'Awa' }, { name: 'Koffi' }] }), brief())
    assert.deepEqual((await go({ requestId: `saison-${kind}-2` })).body, { error: 'running' })
    // Le site pose ensuite le titre : la vidéo reste à jour.
    await t.req(`/productions/${id}`, t.json('PATCH', { rev: production.rev, data: { ...production.data, season: [{ ...production.data.season[0], title: 'La valise' }] } }))
    assert.equal((await t.episode(id, 'ep1')).stale, false)
  } finally { t.restore() }
})

for (const [kind, to] of [['faceless'], ['conte'], ['conte', 'A market seller says: « Le riz a doublé ! » in French. The crowd stops.']]) test(`un clic (${kind}${to ? ', demande améliorée : en anglais au modèle' : ''}), un seul clip : la demande part telle quelle, aucune IA de texte, titre tiré d’elle`, async () => {
  const t = setup({ MAX_SCRIPT_PER_DAY: '0' }, { writer: 'launch' }) // aucun quota d'écriture en jeu
  try {
    const ask = 'Une vendeuse au marché dit : « Le riz a doublé ! » La foule s’arrête.\nPartie 2 :\nNarrateur : le marché reprend.'
    const { cost } = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds: 10 })
    const data = { format: { episodes: 10, ratio: '16:9', seconds: 10 }, ...(kind === 'conte' ? { recit: 'libre' } : {}), season: [{ id: 'ep1', title: '', summary: ask }] }
    const { production: { id } } = await createProduction(t.db, 'demo', { kind, title: '', data })
    t.fal.script = () => { throw new Error('aucun appel attendu') }
    await t.balance()
    t.store.set('wallet', { ...t.store.get('wallet'), balance: 500 })
    const r = await t.req(`/productions/${id}/episodes/ep1/script`, t.json('POST', { model: 'happy-wan', async: true, launch: { requestId: `clip-${kind}-001`, resolution: '480p', expectedCost: cost, ...(to ? { english: [{ from: ask, to }] } : {}) } }))
    assert.equal(r.status, 202, JSON.stringify(r.body))
    const w = r.body.write
    assert.deepEqual([w.status, w.script, w.launch.ok, w.launch.cost], ['done', ask, true, cost], JSON.stringify(w))
    assert.equal(w.title, 'Une vendeuse au marché dit : « Le riz a doublé ! » La foule s’arrête')
    assert.equal(t.fal.runs.length, 0)
    const sent = t.sent('alibaba/happy-wan').map((x) => x.input.prompt)
    assert.equal(sent.length, 1)
    assert.ok(sent[0].startsWith(`${to ?? ask}\n\n`), sent[0])
    const kept = [...t.store.values()].filter((v) => v?.kind === 'video' && v.prompt)
    assert.deepEqual([kept.length, kept.every((v) => v.prompt.startsWith(ask))], [1, true]) // l'historique garde le texte de l'utilisateur, même traduit
    assert.doesNotMatch(sent[0], /Voix (?:off|du)|documentaire|Script :/i)
    // L'empreinte est celle du site : la même demande ne repart pas d'un nouveau texte, et le titre posé ensuite ne périme rien.
    const production = (await t.req(`/productions/${id}`)).body.production
    const view = (await t.episodes(id)).body
    assert.deepEqual(readBrief(view.briefs.ep1, ask), { brief: scriptBrief({ kind, data: production.data, ep: production.data.season[0], modelId: 'happy-wan' }), edited: false })
    await t.req(`/productions/${id}`, t.json('PATCH', { rev: production.rev, data: { ...production.data, season: [{ ...production.data.season[0], title: w.title }] } }))
    assert.equal((await t.episode(id, 'ep1')).stale, false)
  } finally { t.restore() }
})

for (const kind of ['faceless', 'conte']) test(`un clic (${kind}) : script écrit puis vidéo lancée par le compte, avec le titre proposé ; empreinte de la demande rendue`, async () => {
  const t = setup({}, { writer: 'launch' })
  try {
    const id = await t[kind](3, { season: IDEA })
    t.fal.script = () => ({ output: JSON.stringify({ refus: '', titre: 'La route du sel', parties: [1, 2, 3].map((k) => part(k).replace(/^\[Partie \d+\]\n/, '')) }) })
    const r = await write(t, id, LAUNCH)
    assert.equal(r.status, 202, JSON.stringify(r.body))
    const w = r.body.write
    assert.equal(w.status, 'done')
    assert.equal(w.title, 'La route du sel')
    assert.deepEqual({ ...w.launch }, { ok: true, cost: PLAN3.cost, mode: 'fresh', balance: Math.round((240 - PLAN3.cost) * 10) / 10 })
    const view = (await t.episodes(id)).body
    const e = view.episodes.find((x) => x.id === 'ep3')
    assert.equal(e.status, 'busy')
    assert.equal(e.requestId, LAUNCH.requestId)
    assert.equal(t.sent('fal-ai/elevenlabs/').length, 3)
    assert.match(t.sent('fal-ai/nano-banana-2')[0].input.prompt, /La route du sel/)
    // L'empreinte est celle que calcule le site pour la même demande.
    const production = (await t.req(`/productions/${id}`)).body.production
    const brief = (over = {}) => scriptBrief({ kind, data: production.data, ep: { ...production.data.season[2], ...over }, modelId: 'stills' })
    assert.deepEqual(readBrief(view.briefs.ep3, e.script), { brief: brief(), edited: false })
    assert.deepEqual(readBrief(w.brief, `${e.script} Fin.`), { brief: brief(), edited: true }) // modifié à la main depuis
    assert.equal(readBrief(undefined, 'x'), null)
    assert.equal(brief({ title: 'Autre', files: [] }), brief()) // titre et fichiers : pas dans le texte à dire
    assert.notEqual(brief({ summary: 'Autre sujet.' }), brief())
    // Déjà en cours : refusé avant d'écrire quoi que ce soit.
    assert.deepEqual((await write(t, id, { ...LAUNCH, requestId: 'panneau-00002' })).body, { error: 'running' })
    assert.equal(t.fal.runs.length, 1)
    // Le site pose ensuite le titre : la vidéo reste à jour.
    const season = production.data.season.map((x) => (x.id === 'ep3' ? { ...x, title: 'La route du sel' } : x))
    await t.req(`/productions/${id}`, t.json('PATCH', { rev: production.rev, data: { ...production.data, season } }))
    assert.equal((await t.episode(id, 'ep3')).stale, false)
  } finally { t.restore() }
})

test('animation : un script d’avant les empreintes garde la demande de la première lecture ; remplacé puis remis, il retrouve la sienne', async () => {
  const t = setup({}, { writer: 'launch' })
  try {
    const id = await t.conte(3, { season: IDEA })
    const old = [1, 2, 3].map((k) => part(k)).join('\n\n')
    assert.equal((await t.req(`/productions/${id}/episodes/ep3/script`, t.json('PUT', { script: old }))).status, 200)
    const read = async () => (await t.req(`/productions/${id}`)).body.production
    const briefOf = (p) => scriptBrief({ kind: 'conte', data: p.data, ep: p.data.season[2], modelId: 'stills' })
    const p = await read()
    const first = (await t.episodes(id)).body.briefs
    assert.deepEqual(readBrief(first.ep3, old), { brief: briefOf(p), edited: true }) // peut-être écrit à la main
    // Récit, durée et description changés, projet rouvert : la demande gardée reste celle du script.
    const season = p.data.season.map((x) => (x.id === 'ep3' ? { ...x, summary: 'Leuk et le puits.' } : x))
    await t.req(`/productions/${id}`, t.json('PATCH', { rev: p.rev, data: { ...p.data, recit: 'libre', season } }))
    const now = briefOf(await read())
    assert.notEqual(now, briefOf(p))
    assert.deepEqual((await t.episodes(id)).body.briefs, first)
    // Nouveau script, lancement refusé : il a sa demande, l'ancien garde la sienne s'il est remis en place.
    t.fal.script = () => ({ output: JSON.stringify({ refus: '', parties: [1, 2, 3].map((k) => part(k).replace(/^\[Partie \d+\]\n/, 'Leuk. ')) }) })
    const w = (await write(t, id, { ...LAUNCH, expectedCost: 50 })).body.write
    assert.equal(w.launch.ok, false)
    const { briefs } = (await t.episodes(id)).body
    assert.equal(briefs.ep3, w.brief)
    assert.deepEqual(readBrief(briefs.ep3, w.script ?? w.episode.script), { brief: now, edited: false })
    assert.deepEqual(readBrief(briefs.ep3, old), { brief: briefOf(p), edited: true })
  } finally { t.restore() }
})

test('un clic : solde court ou fichier refusé avant d’écrire ; lancement refusé après le script, le script reste', async () => {
  const t = setup({}, { writer: 'launch' })
  try {
    const id = await t.faceless(3, { season: IDEA })
    const poor = await write(t, id, { ...LAUNCH, expectedCost: 1000 })
    assert.deepEqual([poor.status, poor.body], [402, { error: 'insufficient', balance: 240, cost: 1000 }])
    assert.equal((await write(t, id, { ...LAUNCH, files: [{ kind: 'image', url: 'https://example.com/x.jpg' }] })).status, 400)
    assert.equal((await write(t, id, { ...LAUNCH, requestId: 'x' })).body.error, 'invalid_request_id')
    assert.equal((await write(t, id, LAUNCH, { async: false })).status, 400)
    assert.equal(t.fal.runs.length, 0)
    t.fal.script = () => ({ output: JSON.stringify({ refus: '', parties: [1, 2, 3].map((k) => part(k).replace(/^\[Partie \d+\]\n/, '')) }) })
    const r = await write(t, id, { ...LAUNCH, expectedCost: 50 })
    assert.deepEqual(r.body.write.launch, { cost: PLAN3.cost, mode: 'fresh', ok: false, status: 409, error: 'price_changed' })
    const e = await t.episode(id, 'ep3')
    assert.deepEqual([e.status, e.run], ['idle', null])
    assert.match(e.script, /\[Partie 3\]/)
    assert.equal(await t.balance(), 240)
  } finally { t.restore() }
})

test('un clic : ce qui change pendant l’écriture du script (durée, cadre, description) ne change ni le prix ni la vidéo demandés', async () => {
  const t = setup({}, { writer: 'launch' })
  try {
    const id = await t.faceless(3, { season: IDEA })
    t.fal.script = () => {
      const { data } = t.db.raw.prepare('SELECT data FROM productions WHERE id = ?').get(id)
      const d = JSON.parse(data)
      const season = d.season.map((x) => (x.id === 'ep3' ? { ...x, summary: 'Tout autre chose.' } : x))
      t.db.raw.prepare('UPDATE productions SET data = ? WHERE id = ?').run(JSON.stringify({ ...d, format: { ...d.format, minutes: 5, ratio: '9:16' }, season }), id)
      return { output: JSON.stringify({ refus: '', titre: 'La route du sel', parties: [1, 2, 3].map((k) => part(k).replace(/^\[Partie \d+\]\n/, '')) }) }
    }
    const w = (await write(t, id, LAUNCH)).body.write
    assert.deepEqual([w.launch.ok, w.launch.cost], [true, PLAN3.cost])
    const e = await t.episode(id, 'ep3')
    assert.deepEqual([e.run.seconds, e.run.ratio, e.requestId], [180, '16:9', LAUNCH.requestId])
    assert.equal(e.stale, true) // la description a changé depuis : la vidéo est celle d'avant
    assert.equal(t.fal.runs.length, 1)
  } finally { t.restore() }
})

/* Pub produit : toujours en clip vidéo, sur la demande de l'utilisateur ------------------------------------------------------ */

const pubProd = (data = {}) => ({ kind: 'pub', title: '', data: normalizePub(data) })
const pubText = (text, data, files = []) => clipPrompt({ production: pubProd(data), ep: { title: 'Un titre', summary: text }, epNumber: 1, index: 0, count: 1, secs: 15, text, files })
const photo = (k) => ({ kind: 'image', url: `https://v3.fal.media/files/b/x/${k}.jpg` })

test('pub, texte envoyé : la demande d’abord, le style, le vrai produit des photos, et rien d’autre d’imposé', () => {
  const ask = 'Une vendeuse à Abidjan sort une bouteille de bissap de la glacière et la tend à un client.'
  assert.equal(pubText(ask, { style: 'rue' }, [photo(1), photo(2)]), [
    ask, '', 'Publicité pour un produit.', 'Style visuel : ambiance de rue en Afrique de l’Ouest : marché, passants, vie du quartier, sons de la rue.',
    'Le produit est celui des photos fournies (@Image1, @Image2) : même forme, mêmes couleurs, même étiquette, sans rien y changer.',
    'Toute parole est en français, synchronisée aux lèvres.', "Aucun texte ni sous-titre ajouté à l'écran, en dehors de ce qui est écrit sur le produit.",
  ].join('\n'))
  assert.doesNotMatch(pubText(ask), /photos fournies|narrateur|voix off|musique|Un titre/i)
  // Ce que la demande dit n'est pas contredit : une autre langue, un texte à l'écran. Un script de narrateur reste une demande.
  for (const text of ['La vendeuse parle en dioula.', 'Elle parle malinké au client.', 'Le client répond en wolof.', 'The seller speaks English.', 'Il parle français et bambara.', 'Une scène sans paroles.']) assert.doesNotMatch(pubText(text), /Toute parole/, text)
  // Un nom de peuple ou de pays n'est pas une langue parlée.
  for (const text of ['Une cliente essaie mon pagne baoulé et dit « Il est beau ! »', 'Une femme peul présente mon lait caillé.', 'Un thé anglais en boutique.', 'Une couturière en tissu bambara.']) assert.match(pubText(text), /\nToute parole est en français, synchronisée aux lèvres\.\n/, text)
  // Une voix off n'est sur les lèvres de personne.
  assert.match(pubText('Une femme montre le savon. Voix off : « Doux et frais ».'), /\nToute parole est en français\.\n/)
  assert.doesNotMatch(pubText('À la fin, le texte « 500 F » s’affiche.'), /Aucun texte/)
  assert.ok(pubText('Narrateur : le bissap de Mariam.').startsWith('Narrateur : le bissap de Mariam.\n\nPublicité'))
})

test('pub : photos seulement (9 au plus avec Kling 4.5), nom « Pub · Version B » dans Créations', () => {
  const many = Array.from({ length: 10 }, (_, k) => photo(k))
  assert.equal(launchFiles(pubProd(), 'happy-wan', many).files.length, 10)
  assert.equal(launchFiles(pubProd(), 'kling-4-5', many).error.body.error, 'too_many_references')
  assert.ok(launchFiles(pubProd(), 'happy-wan', [{ kind: 'audio', url: 'https://v3.fal.media/files/b/x/a.mp3' }]).error)
  const p = pubProd({ season: [{ id: 'a', summary: 'x' }, { id: 'b', title: 'Titre', summary: 'y' }] })
  assert.deepEqual([label(p, { ep_id: 'a' }), label({ ...p, title: 'Bissap Mariam' }, { ep_id: 'b' })], ['Pub · Version A', 'Bissap Mariam · Version B'])
})

test('pub en un clic : un seul clip de 15 s à 27 cauris, sans IA de script ; sans « Images + voix off » ni modèle sans photos', async () => {
  const t = setup({ MAX_SCRIPT_PER_DAY: '0' }, { writer: 'launch' })
  try {
    const ask = 'Le bissap de Mariam, bien frais.\nNarrateur : goûte-moi ça.'
    const data = { style: 'tele', season: [{ id: 'a', summary: ask }, { id: 'vide', files: ['p1'] }] }
    const { production: { id } } = await createProduction(t.db, 'demo', { kind: 'pub', title: '', data })
    t.fal.script = () => { throw new Error('aucun appel attendu') }
    await t.balance()
    t.store.set('wallet', { ...t.store.get('wallet'), balance: 500 })
    const view = (await t.episodes(id)).body
    assert.deepEqual([view.models.map((m) => m.id).sort(), view.defaultModel], [['happy-wan', 'kling-4-5', 'seedance-2-5'], 'happy-wan'])
    assert.deepEqual([Object.keys(view.quotes).sort(), view.quotes['happy-wan']['480p'].cost, view.quotes['happy-wan']['480p'].seconds], [['happy-wan', 'kling-4-5', 'seedance-2-5'], 27, 15])
    const go = (ep, model, n, over = {}) => t.req(`/productions/${id}/episodes/${ep}/script`, t.json('POST', { model, async: true, launch: { requestId: `pub-essai-${n}`, resolution: '480p', expectedCost: 27, ...over } }))
    const empty = await go('vide', 'happy-wan', 1)
    assert.deepEqual([empty.status, empty.body.error], [400, 'episode_empty'])
    const stills = await go('a', 'stills', 2, { resolution: '1K' })
    assert.deepEqual([stills.body.write.launch.ok, stills.body.write.launch.error], [false, 'unknown_model'])
    const other = await t.req(`/productions/${id}/episodes/a`, t.json('POST', { requestId: 'pub-essai-3', model: 'kling-4', resolution: '720p', expectedCost: 27 }))
    assert.equal(other.body.error, 'unknown_model')
    assert.equal(t.sent('alibaba/happy-wan').length, 0)
    const r = await go('a', 'happy-wan', 4)
    assert.equal(r.status, 202, JSON.stringify(r.body))
    assert.deepEqual([r.body.write.launch.ok, r.body.write.launch.cost, r.body.write.script], [true, 27, ask], JSON.stringify(r.body.write))
    const sent = t.sent('alibaba/happy-wan').map((x) => x.input)
    assert.equal(sent.length, 1)
    assert.ok(sent[0].prompt.startsWith(`${ask}\n\nPublicité pour un produit.\nStyle visuel : publicité télévisée`), sent[0].prompt)
    assert.equal(sent[0].aspect_ratio, '9:16')
    // L'empreinte est celle du site ; titre et style notés ensuite : la pub reste à jour.
    const { production } = (await t.req(`/productions/${id}`)).body
    const after = (await t.episodes(id)).body
    assert.deepEqual(readBrief(after.briefs.a, ask), { brief: scriptBrief({ kind: 'pub', data: production.data, ep: production.data.season[0], modelId: 'happy-wan' }), edited: false })
    await t.req(`/productions/${id}`, t.json('PATCH', { rev: production.rev, data: { ...production.data, season: production.data.season.map((x) => (x.id === 'a' ? { ...x, title: r.body.write.title, style: 'tele' } : x)) } }))
    assert.equal((await t.episode(id, 'a')).stale, false)
    // Ni saison ni idée à faire écrire.
    for (const route of ['season', 'idea']) assert.equal((await t.req(`/productions/${id}/${route}`, t.json('POST', {}))).status, 400, route)
    assert.equal(t.fal.runs.length, 0)
  } finally { t.restore() }
})
