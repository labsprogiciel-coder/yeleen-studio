import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { Account } from '../src/account-do.js'
import app from '../src/index.js'
import { ENHANCE_MODEL, REFS_TIMEOUT, today } from '../src/enhance.js'
import { META_KEEP } from '../src/meta.js'
import { SCRIPT_TIMEOUT, SCRIPT_TIMEOUT_STILLS, getEpisode } from '../src/episodes.js'
import { createProduction } from '../src/productions.js'
import { SEASON_TIMEOUT, SEASON_WRITERS } from '../src/season.js'
import { resetUserCache } from '../src/users.js'
import { WRITE_KEEP, WRITE_MARGIN, WRITE_MAX_ATTEMPTS, WRITE_MAX_RECORDS, WRITE_QUEUED_MAX, WRITE_SEEN_KEEP, createWrites, writeView } from '../src/writes.js'
import { testD1 } from './d1.js'
import { memoryStorage } from './storage.js'

beforeEach(() => resetUserCache())

const CONCEPT = 'Deux amis commentent la vie quotidienne à Abidjan autour d’un thé, avec humour.'
const SEASON = [{ id: 'ep1', title: 'Le secret', summary: 'Awa découvre le secret de son fiancé.' }, { id: 'ep2', title: 'La fuite', summary: 'Awa quitte la mairie.' }]
const season = (n = 6) => ({ output: JSON.stringify({ episodes: Array.from({ length: n }, (_, i) => ({ title: `Sujet ${i + 1}`, summary: `Awa et Koffi parlent du sujet ${i + 1}.` })) }) })
const script = (parts = ['Awa : Je ne peux pas.', 'Koffi : Attends !']) => ({ output: JSON.stringify({ refus: '', parties: parts }) })
const SCRIPT = '[Partie 1]\nAwa : Je ne peux pas.\n\n[Partie 2]\nKoffi : Attends !'
const tick = (ms = 20) => new Promise((r) => { setTimeout(r, ms) })
/** Une réponse de fal retenue jusqu'à `open()` : l'appel est en cours tant qu'elle n'est pas ouverte. */
/**
 * Compte les minuteries d'une minute (l'attente du réveil entre deux passages) posées et pas encore retirées ni échues. À créer
 * après `mock.timers.enable` ; `restore()` avant la fin du test.
 */
function minuteTimers() {
  const { setTimeout: set, clearTimeout: clear } = globalThis
  const pending = new Set()
  globalThis.setTimeout = (fn, ms, ...args) => {
    if (ms !== 60_000) return set(fn, ms, ...args)
    const h = set(() => { pending.delete(h); fn(...args) }, ms)
    pending.add(h)
    return h
  }
  globalThis.clearTimeout = (h) => { pending.delete(h); return clear(h) }
  return { live: () => pending.size, restore() { globalThis.setTimeout = set; globalThis.clearTimeout = clear } }
}

function held(reply) {
  let open
  const gate = new Promise((r) => { open = r })
  return { answer: async () => { await gate; return reply }, open }
}

/**
 * L'API en local (compte `demo`) avec le vrai Account, une vraie base D1 et un faux fal. Le stockage du compte a une alarme, que rien ne
 * déclenche : comme en production, la demande répond sans attendre et c'est `t.wake()` (le réveil du compte) qui fait l'appel à fal.
 * `fal.answer(n, body)` : la réponse du n-ième appel, d'entrée `body` ({ output, … } ; `status` pour une panne ; peut attendre ou
 * rejeter) ; `fal.calls` : les appels reçus ; `timeouts` : les délais demandés. `t.restart()` : le Durable Object redémarre (mémoire perdue, stockage gardé), comme
 * après une mise à jour du runtime qui a tué un réveil en plein appel.
 */
function setup(vars = {}, { doVars = {} } = {}) {
  const db = testD1()
  const mem = memoryStorage({ alarms: true })
  const doEnv = { ENV: 'dev', FAL_KEY: 'test', DB: db, ...doVars }
  let account = new Account({ storage: mem.storage }, doEnv)
  const env = {
    FAL_KEY: 'test', ENV: 'dev', ALLOWED_ORIGINS: 'http://localhost:5174', DB: db, REFS_ALLOW: '*', ...vars,
    ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => account.fetch(new Request(url, init)) }) },
  }
  const fal = { calls: [], answer: () => season() }
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    fal.calls.push({ url: String(url), body: JSON.parse(init.body) })
    const { status = 200, ...body } = await fal.answer(fal.calls.length, fal.calls.at(-1).body)
    return new Response(JSON.stringify(body), { status })
  }
  const timeouts = []
  const realTimeout = AbortSignal.timeout
  AbortSignal.timeout = (ms) => { timeouts.push(ms); return realTimeout.call(AbortSignal, ms) }
  /** La réponse telle que le Worker la rend, corps pas encore lu (un client qui a coupé ne le lit jamais). */
  const raw = (path, init) => app.fetch(new Request(`http://api${path}`, init), env)
  const req = async (path, init) => {
    const res = await raw(path, init)
    return { status: res.status, body: await res.json() }
  }
  const post = (path, body) => req(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
  /** Appel direct au Durable Object du compte (comme le Worker) : POST avec un corps, GET sans. */
  const acct = async (path, body) => {
    const res = await account.fetch(new Request(`https://account${path}`, { headers: { 'x-account': 'demo' }, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) }))
    return { status: res.status, body: await res.json() }
  }
  const podcast = async (data = {}, title = 'Le Grin') => (await createProduction(db, 'demo', { kind: 'podcast', title, data: { concept: CONCEPT, format: { episodes: 6, minutes: 5 }, ...data } })).production.id
  const drama = async (data = {}, title = 'Feu Ami') => (await createProduction(db, 'demo', {
    kind: 'drama', title, data: { concept: 'Un mariage qui tourne mal à Abidjan, entre secrets et trahisons.', format: { episodes: 6, seconds: 60 }, cast: [{ name: 'Awa', role: 'la mariée' }], season: SEASON, ...data },
  })).production.id
  const quotas = (name) => [mem.store.get(`quota:${name}:${today()}`) ?? 0, mem.store.get(`quota:${name}-fail:${today()}`) ?? 0]
  return {
    db, env, mem, fal, timeouts, raw, req, post, acct, podcast, drama, quotas,
    get account() { return account },
    /** Demande d'écriture d'un site à jour (`async`) : la fiche rendue par le 202. */
    writeSeason: async (id) => post(`/productions/${id}/season`, { async: true }),
    writeScript: async (id, ep = 'ep1', body = {}) => post(`/productions/${id}/episodes/${ep}/script`, { ...body, async: true }),
    follow: (id, wid) => req(`/productions/${id}/writes/${wid}`),
    rec: (wid) => mem.store.get(`write:${wid}`),
    wake: async () => { mem.clearAlarm(); await account.alarm() },
    restart: () => { account = new Account({ storage: mem.storage }, doEnv) },
    remove: (id) => db.raw.prepare('DELETE FROM productions WHERE id = ?').run(id),
    restore: () => { globalThis.fetch = real; AbortSignal.timeout = realTimeout },
  }
}

/* Demande, exécution par le réveil, règlement ---------------------------------------------------------------------------------- */

test('demande : 202 aussitôt avec une fiche en cours, les deux compteurs pris, réveil programmé, fal pas encore appelé', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    const before = Date.now()
    const r = await t.writeSeason(id)
    assert.equal(r.status, 202)
    assert.deepEqual(Object.keys(r.body), ['write'])
    const w = r.body.write
    assert.deepEqual({ ...w, id: 'x', startedAt: 0 }, { id: 'x', name: 'season', ep: null, status: 'running', startedAt: 0 })
    assert.match(w.id, /^[\w-]{1,64}$/)
    assert.ok(w.startedAt >= before && w.startedAt <= Date.now())
    assert.deepEqual(t.quotas('season'), [1, 1]) // l'écriture du jour, et l'échec compté d'avance
    assert.equal(t.fal.calls.length, 0) // rien n'attend fal dans la demande
    assert.ok(t.mem.alarm() != null && t.mem.alarm() <= Date.now()) // le réveil est demandé pour tout de suite
    const rec = t.rec(w.id)
    assert.deepEqual([rec.status, rec.attempts, rec.settled, rec.production, rec.day, rec.max, rec.failures], ['queued', 0, false, id, today(), 5, 5])
    assert.deepEqual(t.mem.store.get('writes'), [w.id])
    // Ce que le réveil enverra à fal : l'entrée et le délai d'avant, tels quels.
    assert.equal(rec.task.timeout, SEASON_TIMEOUT)
    assert.deepEqual([rec.task.kind, rec.task.n], ['podcast', 6])
    assert.equal(rec.task.input.model, ENHANCE_MODEL)
    // Suivie avant le réveil : toujours en cours.
    assert.deepEqual(await t.follow(id, w.id), { status: 200, body: { write: w } })
  } finally { t.restore() }
})

test('succès : le réveil appelle fal (même point d’accès, même entrée, même délai), la saison est gardée, l’échec compté d’avance rendu', async () => {
  const t = setup()
  try {
    const id = await t.podcast({ hosts: [{ name: 'Awa' }, { name: 'Koffi' }] })
    const { write } = (await t.writeSeason(id)).body
    await t.wake()
    assert.equal(t.fal.calls.length, 1)
    assert.equal(t.fal.calls[0].url, 'https://fal.run/openrouter/router')
    const production = (await t.req(`/productions/${id}`)).body.production
    assert.deepEqual(t.fal.calls[0].body, SEASON_WRITERS.podcast.input(production, ENHANCE_MODEL))
    assert.deepEqual(t.timeouts, [SEASON_TIMEOUT])
    const r = await t.follow(id, write.id)
    assert.equal(r.status, 200)
    assert.deepEqual(r.body.write, {
      id: write.id, name: 'season', ep: null, status: 'done', startedAt: write.startedAt,
      season: JSON.parse(season().output).episodes.map((e, i) => ({ id: `ep${i + 1}`, ...e })), remaining: 4,
    })
    assert.deepEqual(t.quotas('season'), [1, 0])
    const rec = t.rec(write.id)
    assert.deepEqual([rec.status, rec.settled, rec.attempts, rec.task, rec.seenAt], ['done', true, 1, null, null])
    assert.ok(rec.endedAt >= rec.startedAt && rec.deadline === rec.startedAt + SEASON_TIMEOUT + WRITE_MARGIN)
    // Le réveil de secours prévu avant l'attente de l'appel (au cas où celui-ci serait tué, 15 s plus tard au plus) passe encore une
    // fois, sans rien trouver : plus de réveil.
    assert.ok(t.mem.alarm() == null || t.mem.alarm() <= Date.now() + 15_000)
    await t.wake()
    assert.equal(t.fal.calls.length, 1)
    assert.equal(t.mem.alarm(), null)
    assert.deepEqual((await t.req(`/productions/${id}`)).body.production.data.season, []) // le site l'intègre lui-même (PATCH)
  } finally { t.restore() }
})

test('script : le réveil l’enregistre dans D1, la fiche rend { episode, script, remaining } ; délai de 150 s pour « Images + voix off »', async () => {
  const t = setup()
  try {
    t.fal.answer = () => script()
    const id = await t.drama()
    const r = await t.writeScript(id)
    assert.equal(r.status, 202)
    assert.deepEqual([r.body.write.name, r.body.write.ep, r.body.write.status], ['script', 'ep1', 'running'])
    assert.equal(await getEpisode(t.db, 'demo', id, 'ep1'), null) // rien n'est enregistré avant l'appel
    assert.deepEqual(t.quotas('script'), [1, 1])
    await t.wake()
    assert.match(t.fal.calls[0].body.prompt, /Épisode 1 : « Le secret »/)
    assert.deepEqual(t.timeouts, [SCRIPT_TIMEOUT])
    assert.equal((await getEpisode(t.db, 'demo', id, 'ep1')).script, SCRIPT)
    const w = (await t.follow(id, r.body.write.id)).body.write
    assert.deepEqual([w.status, w.script, w.episode.script, w.episode.id, w.remaining], ['done', SCRIPT, SCRIPT, 'ep1', 29])
    assert.deepEqual(t.quotas('script'), [1, 0])
    // « Images + voix off » (vidéo faceless) : l'entrée et le délai de ce moteur.
    const f = (await createProduction(t.db, 'demo', { kind: 'faceless', title: 'Empires', data: { concept: 'L’histoire des grands empires d’Afrique racontée comme un film.', format: { episodes: 6, minutes: 3 }, season: SEASON } })).production.id
    t.fal.answer = () => script(['(Image.)\nNarrateur : un.', '(Image.)\nNarrateur : deux.', '(Image.)\nNarrateur : trois.'])
    const st = (await t.writeScript(f, 'ep1', { model: 'stills' })).body.write
    assert.deepEqual([t.rec(st.id).task.timeout, t.rec(st.id).task.engine, t.rec(st.id).task.n], [SCRIPT_TIMEOUT_STILLS, 'stills', 3])
    await t.wake()
    assert.deepEqual(t.timeouts, [SCRIPT_TIMEOUT, SCRIPT_TIMEOUT_STILLS])
    assert.equal((await t.follow(f, st.id)).body.write.status, 'done')
  } finally { t.restore() }
})

test('le client n’interroge jamais : le réveil seul termine l’écriture, enregistre le script et règle les quotas', async () => {
  const t = setup()
  try {
    t.fal.answer = () => script()
    const id = await t.drama()
    const { write } = (await t.writeScript(id)).body // puis plus aucune requête du client (connexion coupée)
    await t.wake()
    const rec = t.rec(write.id)
    assert.deepEqual([rec.status, rec.settled, rec.result.script, rec.remaining], ['done', true, SCRIPT, 29])
    assert.equal((await getEpisode(t.db, 'demo', id, 'ep1')).script, SCRIPT)
    assert.deepEqual(t.quotas('script'), [1, 0])
    await t.wake()
    assert.equal(t.mem.alarm(), null) // plus rien à faire
    // Un échec non plus n'attend personne : l'écriture du jour est rendue, la place « en cours » aussi.
    t.fal.answer = () => ({ output: 'pas de JSON' })
    const second = (await t.writeScript(id, 'ep2')).body.write
    await t.wake()
    assert.deepEqual([t.rec(second.id).status, t.rec(second.id).error], ['failed', { error: 'provider', status: 502 }])
    assert.deepEqual(t.quotas('script'), [1, 1])
    assert.equal(await t.account.writes.pending(), false)
  } finally { t.restore() }
})

test('échec après l’appel (panne, `error`, délai dépassé, réponse coupée ou illisible, refus, sortie bloquée) : écriture du jour rendue, échec compté', async () => {
  const t = setup({ MAX_SCRIPT_FAILURES_PER_DAY: '20' })
  try {
    const id = await t.drama()
    const cases = [
      [() => ({ status: 500, detail: 'boom' }), { error: 'provider', status: 502 }],
      [() => ({ ...script(), error: 'upstream' }), { error: 'provider', status: 502 }],
      [() => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }, { error: 'provider', status: 502 }],
      [() => ({ ...script(), partial: true }), { error: 'provider', status: 502 }],
      [() => ({ output: 'Je ne peux pas répondre en JSON.' }), { error: 'provider', status: 502 }],
      [() => ({ output: JSON.stringify({ refus: 'Personne réelle.', parties: [] }) }), { error: 'refused', status: 422, reason: 'Personne réelle.' }],
      [() => ({ output: JSON.stringify({ parties: ['nsfw'] }) }), { error: 'moderation', status: 422 }],
    ]
    for (const [i, [answer, error]] of cases.entries()) {
      t.fal.answer = answer
      const { write } = (await t.writeScript(id)).body
      assert.deepEqual(t.quotas('script'), [1, i + 1])
      await t.wake()
      const w = (await t.follow(id, write.id)).body.write
      assert.deepEqual(w, { id: write.id, name: 'script', ep: 'ep1', status: 'failed', startedAt: write.startedAt, error }, JSON.stringify(error))
      assert.deepEqual(t.quotas('script'), [0, i + 1], JSON.stringify(error))
    }
    assert.equal(t.fal.calls.length, cases.length)
    assert.equal(await getEpisode(t.db, 'demo', id, 'ep1'), null) // aucun script enregistré
  } finally { t.restore() }
})

test('saison : réponse trop courte → provider, sortie bloquée → moderation ; la saison d’un kind garde ses bornes', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    t.fal.answer = () => season(5)
    let w = (await t.writeSeason(id)).body.write
    await t.wake()
    assert.deepEqual((await t.follow(id, w.id)).body.write.error, { error: 'provider', status: 502 })
    t.fal.answer = () => ({ output: JSON.stringify({ episodes: Array.from({ length: 6 }, (_, i) => ({ title: `Sujet ${i}`, summary: i === 3 ? 'Un épisode nsfw.' : 'Awa et Koffi parlent.' })) }) })
    w = (await t.writeSeason(id)).body.write
    await t.wake()
    assert.deepEqual((await t.follow(id, w.id)).body.write.error, { error: 'moderation', status: 422 })
    assert.deepEqual(t.quotas('season'), [0, 2])
    // Recueil de contes : « Conte 3 : » retiré des titres, comme dans la route d'avant (SEASON_WRITERS.conte.numbered).
    const conte = (await createProduction(t.db, 'demo', { kind: 'conte', title: 'Contes', data: { concept: 'Des contes de la savane racontés à la veillée, chacun avec sa morale.', format: { episodes: 6, minutes: 5 } } })).production.id
    t.fal.answer = () => ({ output: JSON.stringify({ episodes: Array.from({ length: 6 }, (_, i) => ({ title: `Conte ${i + 1} : Leuk et Bouki`, summary: 'Leuk apprend la patience.' })) }) })
    w = (await t.writeSeason(conte)).body.write
    await t.wake()
    assert.equal((await t.follow(conte, w.id)).body.write.season[2].title, 'Leuk et Bouki')
  } finally { t.restore() }
})

/* Même cible, « en cours », plafonds ------------------------------------------------------------------------------------------ */

test('même cible : second clic, requête rejouée ou second onglet → la même fiche, rien n’est compté deux fois, un seul appel', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    const [a, b] = await Promise.all([t.writeSeason(id), t.writeSeason(id)]) // deux demandes simultanées
    assert.deepEqual([a.status, b.status], [202, 202])
    assert.equal(a.body.write.id, b.body.write.id)
    const c = await t.writeSeason(id) // puis une troisième, la première réponse perdue
    assert.deepEqual(c.body.write, a.body.write)
    assert.deepEqual(t.quotas('season'), [1, 1])
    assert.equal(t.mem.store.get('writes').length, 1)
    await t.wake()
    assert.equal(t.fal.calls.length, 1)
    assert.deepEqual(t.quotas('season'), [1, 0])
    // Terminée : une nouvelle demande est une nouvelle écriture.
    const d = await t.writeSeason(id)
    assert.notEqual(d.body.write.id, a.body.write.id)
    assert.deepEqual(t.quotas('season'), [2, 1])
    // Script : la cible est l'épisode ; un autre épisode ou une autre production ne s'y joint pas.
    const s = await t.drama()
    const e1 = (await t.writeScript(s, 'ep1')).body.write
    assert.equal((await t.writeScript(s, 'ep1', { model: 'happy-wan' })).body.write.id, e1.id)
    assert.notEqual((await t.writeScript(s, 'ep2')).body.write.id, e1.id)
    assert.deepEqual(t.quotas('script'), [2, 2])
  } finally { t.restore() }
})

test('plafond des échecs : 429 busy tant qu’une autre écriture du même nom est en cours, daily_failures sinon ; daily_limit avec le corps d’avant', async () => {
  const t = setup({ MAX_SEASON_FAILURES_PER_DAY: '1', MAX_SEASON_PER_DAY: '3' })
  try {
    const [a, b] = [await t.podcast(), await t.podcast({}, 'Le Maquis')]
    assert.equal((await t.writeSeason(a)).status, 202)
    // L'échec compté d'avance par l'écriture en cours occupe le plafond : « en cours », pas « revenez demain ».
    assert.deepEqual(await t.writeSeason(b), { status: 429, body: { error: 'busy' } })
    await t.wake()
    assert.equal((await t.writeSeason(b)).status, 202) // rendu au succès : libre
    t.fal.answer = () => ({ output: 'illisible' })
    await t.wake()
    assert.deepEqual(t.quotas('season'), [1, 1])
    assert.deepEqual(await t.writeSeason(a), { status: 429, body: { error: 'daily_failures', max: 1 } }) // un vrai échec, rien en cours
    assert.equal(t.fal.calls.length, 2)
    // Quota du jour : le corps d'avant (`ok: false` compris), sans toucher au plafond des échecs.
    t.env.MAX_SEASON_FAILURES_PER_DAY = '5'
    t.env.MAX_SEASON_PER_DAY = '1'
    assert.deepEqual(await t.writeSeason(a), { status: 429, body: { ok: false, error: 'daily_limit', max: 1 } })
    assert.deepEqual(t.quotas('season'), [1, 1])
    // Sans `async` (ancien site) : les mêmes refus, tout de suite.
    assert.deepEqual(await t.post(`/productions/${a}/season`), { status: 429, body: { ok: false, error: 'daily_limit', max: 1 } })
  } finally { t.restore() }
})

test('compteurs du jour repris tels quels ; l’ancien compteur `-busy`, resté pris par une requête coupée, n’est plus lu', async () => {
  const t = setup({ MAX_SEASON_FAILURES_PER_DAY: '2' })
  try {
    const id = await t.podcast()
    const day = today()
    // Avant ce code : 4 écritures réussies aujourd'hui, 1 échec, et 3 places « en cours » jamais rendues (clients déconnectés).
    t.mem.store.set(`quota:season:${day}`, 4)
    t.mem.store.set(`quota:season-fail:${day}`, 1)
    t.mem.store.set(`quota:season-busy:${day}`, 3)
    const w = (await t.writeSeason(id)).body.write
    assert.deepEqual(t.quotas('season'), [5, 2])
    await t.wake()
    assert.equal((await t.follow(id, w.id)).body.write.remaining, 0)
    assert.deepEqual(t.quotas('season'), [5, 1])
    assert.deepEqual((await t.writeSeason(id)).body, { ok: false, error: 'daily_limit', max: 5 })
    // Plafond des échecs atteint sans rien en cours : daily_failures, malgré l'ancien compteur encore à 3.
    t.mem.store.set(`quota:season:${day}`, 0)
    t.mem.store.set(`quota:season-fail:${day}`, 2)
    assert.deepEqual((await t.writeSeason(id)).body, { error: 'daily_failures', max: 2 })
    assert.equal(t.mem.store.get(`quota:season-busy:${day}`), 3)
  } finally { t.restore() }
})

/* Échéances : les comptes se réparent seuls ----------------------------------------------------------------------------------- */

test('fiche jamais lancée (réveil perdu) : passé 5 min elle échoue, tout est rendu, « en cours » est libre', async () => {
  const t = setup({ MAX_SEASON_FAILURES_PER_DAY: '1' })
  try {
    const [a, b] = [await t.podcast(), await t.podcast({}, 'Le Maquis')]
    const w = (await t.writeSeason(a)).body.write
    assert.deepEqual((await t.writeSeason(b)).body, { error: 'busy' })
    // Le réveil ne vient jamais. Tant que l'échéance n'est pas passée, la fiche tient sa place.
    Object.assign(t.rec(w.id), { createdAt: Date.now() - WRITE_QUEUED_MAX + 5000 })
    assert.deepEqual((await t.writeSeason(b)).body, { error: 'busy' })
    Object.assign(t.rec(w.id), { createdAt: Date.now() - WRITE_QUEUED_MAX - 1 })
    // La demande suivante la constate : échec `provider`, rien n'a été appelé donc l'écriture du jour ET l'échec sont rendus.
    const next = await t.writeSeason(b)
    assert.equal(next.status, 202)
    const rec = t.rec(w.id)
    assert.deepEqual([rec.status, rec.settled, rec.attempts, rec.error], ['failed', true, 0, { error: 'provider', status: 502 }])
    assert.deepEqual(t.quotas('season'), [1, 1]) // ceux de la nouvelle demande seulement
    assert.deepEqual((await t.follow(a, w.id)).body.write.error, { error: 'provider', status: 502 })
    assert.equal(t.fal.calls.length, 0)
  } finally { t.restore() }
})

test('fiche lancée puis abandonnée (réveil mort, jamais revenu) : à l’échéance la lecture la met en échec, écriture du jour rendue, échec compté', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    t.fal.answer = () => new Promise(() => {}) // fal ne répond jamais à ce réveil
    const w = (await t.writeSeason(id)).body.write
    t.wake() // jamais terminé
    await tick()
    assert.deepEqual([t.rec(w.id).status, t.rec(w.id).attempts], ['running', 1])
    t.restart() // le Durable Object redémarre : plus rien n'écrit cette fiche
    // Avant l'échéance : toujours en cours pour qui interroge (et le réveil est redemandé).
    t.mem.clearAlarm()
    assert.equal((await t.follow(id, w.id)).body.write.status, 'running')
    assert.ok(t.mem.alarm() != null && t.mem.alarm() <= Date.now())
    assert.deepEqual(t.quotas('season'), [1, 1])
    // Échéance passée, toujours pas de réveil : la simple lecture règle la fiche.
    Object.assign(t.rec(w.id), { deadline: Date.now() - 1 })
    assert.deepEqual((await t.follow(id, w.id)).body.write, { id: w.id, name: 'season', ep: null, status: 'failed', startedAt: w.startedAt, error: { error: 'provider', status: 502 } })
    assert.deepEqual(t.quotas('season'), [0, 1]) // fal a été appelé : l'échec reste compté
    // Relue, ou réveil tardif : rien n'est rendu une seconde fois.
    await t.follow(id, w.id)
    await t.wake()
    assert.deepEqual(t.quotas('season'), [0, 1])
    assert.equal(t.fal.calls.length, 1)
  } finally { t.restore() }
})

test('échéance constatée pendant que l’appel dure encore : l’issue tardive est abandonnée, rien n’est compté ni rendu deux fois', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    const gate = held(script())
    t.fal.answer = gate.answer
    const w = (await t.writeScript(id)).body.write
    const alarm = t.wake()
    await tick()
    // L'appel en cours dans cette instance protège la fiche à son échéance, mais plus au-delà de la marge (appel resté bloqué).
    const { deadline } = t.rec(w.id)
    assert.equal((await t.account.writes.get(w.id, { now: deadline + 1 })).status, 'running')
    assert.equal((await t.account.writes.get(w.id, { now: deadline + WRITE_MARGIN + 1 })).status, 'failed')
    assert.deepEqual(t.quotas('script'), [0, 1])
    gate.open() // fal répond enfin
    await alarm
    assert.deepEqual([t.rec(w.id).status, t.rec(w.id).error], ['failed', { error: 'provider', status: 502 }])
    assert.deepEqual(t.quotas('script'), [0, 1]) // ni rendu deux fois, ni changé en succès
  } finally { t.restore() }
})

test('règlement sur le jour de la fiche : terminée après minuit, elle rend les compteurs de la veille', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    const task = { input: { model: 'm', prompt: 'p' }, timeout: SEASON_TIMEOUT, kind: 'podcast', n: 6 }
    const r = await t.acct('/write/start', { name: 'season', production: id, ep: null, day: '2020-01-01', max: 5, failures: 5, task })
    assert.deepEqual([r.status, r.body.ok, r.body.write.status], [200, true, 'running'])
    await t.wake()
    assert.deepEqual([t.mem.store.get('quota:season:2020-01-01'), t.mem.store.get('quota:season-fail:2020-01-01')], [1, 0])
    assert.deepEqual(t.quotas('season'), [0, 0]) // ceux d'aujourd'hui ne sont pas touchés
    assert.deepEqual(t.fal.calls[0].body, task.input)
    // Demande mal formée : refusée, rien n'est écrit.
    for (const bad of [{}, { name: 'refs', production: id, day: 'x', max: 1, failures: 1, task }, { name: 'season', production: id, day: 'x', max: 1, failures: 1, task: { input: {} } }]) {
      assert.deepEqual(await t.acct('/write/start', bad), { status: 400, body: { ok: false, status: 400, error: 'invalid_write' } })
    }
    assert.equal(t.mem.store.get('writes').length, 1)
  } finally { t.restore() }
})

/* Réveil tué en plein appel ---------------------------------------------------------------------------------------------------- */

test('réveil tué pendant l’appel : le suivant relance l’écriture une fois ; tué encore, elle échoue (2 appels au plus, comptée une fois)', async () => {
  const t = setup()
  try {
    assert.equal(WRITE_MAX_ATTEMPTS, 2)
    const id = await t.podcast()
    t.fal.answer = () => new Promise(() => {})
    const w = (await t.writeSeason(id)).body.write
    t.wake() // mise à jour du runtime pendant l'appel : ce réveil ne finira jamais
    await tick()
    assert.ok(t.mem.alarm() != null && t.mem.alarm() <= Date.now() + 15_000) // le réveil de secours a été programmé avant d'attendre fal
    t.restart()
    t.wake() // le runtime relance le réveil : la fiche `running` est reprise (personne d'autre ne peut l'écrire)
    await tick()
    assert.equal(t.fal.calls.length, 2)
    assert.deepEqual([t.rec(w.id).status, t.rec(w.id).attempts], ['running', 2])
    assert.deepEqual(t.quotas('season'), [1, 1]) // rien de plus n'est compté pour la reprise
    assert.equal((await t.follow(id, w.id)).body.write.status, 'running')
    t.restart()
    await t.wake() // tué une seconde fois : plus de tentative
    assert.equal(t.fal.calls.length, 2)
    assert.deepEqual([t.rec(w.id).status, t.rec(w.id).attempts, t.rec(w.id).error], ['failed', 2, { error: 'provider', status: 502 }])
    assert.deepEqual(t.quotas('season'), [0, 1])
    await t.wake()
    assert.equal(t.mem.alarm(), null)
  } finally { t.restore() }
})

test('réveil tué pendant l’appel puis reprise réussie : un seul succès compté, l’échec d’avance rendu une fois', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    t.fal.answer = (n) => (n === 1 ? new Promise(() => {}) : season())
    const w = (await t.writeSeason(id)).body.write
    t.wake()
    await tick()
    t.restart()
    await t.wake()
    assert.equal(t.fal.calls.length, 2)
    assert.deepEqual([t.rec(w.id).status, t.rec(w.id).attempts, t.rec(w.id).remaining], ['done', 2, 4])
    assert.deepEqual(t.quotas('season'), [1, 0])
    await t.wake() // rejoué (un réveil est livré au moins une fois) : rien de plus
    assert.equal(t.fal.calls.length, 2)
    assert.deepEqual(t.quotas('season'), [1, 0])
  } finally { t.restore() }
})

test('réveil tué pendant l’appel, puis reprise qui échoue avant d’appeler fal (production supprimée, D1 en panne) : l’échec reste compté', async () => {
  const t = setup()
  try {
    const [a, b] = [await t.podcast(), await t.podcast({}, 'Le Maquis')]
    t.fal.answer = () => new Promise(() => {})
    const w = (await t.writeSeason(a)).body.write
    t.wake() // tué pendant l'appel
    await tick()
    assert.equal(t.fal.calls.length, 1) // fal a été appelé (et l'appel facturé)
    t.restart()
    t.remove(a) // la production disparaît avant la reprise
    await t.wake()
    assert.deepEqual([t.rec(w.id).status, t.rec(w.id).attempts, t.rec(w.id).error], ['failed', 2, { error: 'not_found', status: 404 }])
    assert.equal(t.fal.calls.length, 1) // la reprise n'a rien appelé…
    assert.deepEqual(t.quotas('season'), [0, 1]) // … mais la première tentative, si : l'écriture du jour est rendue, pas l'échec
    // Même chose quand c'est D1 qui ne répond pas au moment de la reprise.
    const w2 = (await t.writeSeason(b)).body.write
    t.wake()
    await tick()
    assert.equal(t.fal.calls.length, 2)
    t.restart()
    t.db.failing = true
    await t.wake()
    t.db.failing = false
    assert.deepEqual([t.rec(w2.id).status, t.rec(w2.id).attempts, t.rec(w2.id).error], ['failed', 2, { error: 'provider', status: 502 }])
    assert.equal(t.fal.calls.length, 2)
    assert.deepEqual(t.quotas('season'), [0, 2])
    // Rejoué : rien n'est rendu ni compté une seconde fois.
    await t.wake()
    assert.deepEqual(t.quotas('season'), [0, 2])
  } finally { t.db.failing = false; t.restore() }
})

test('mort après la réponse de fal mais avant l’écriture de la fiche, script déjà dans D1 : reprise, réglée une seule fois', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    t.fal.answer = (n) => script(n === 1 ? ['Awa : Premier jet.', 'Koffi : Oui.'] : undefined)
    const w = (await t.writeScript(id)).body.write
    // Le règlement (fiche terminée et compteurs, d'un bloc) n'est jamais écrit : le processus meurt juste avant.
    const put = t.mem.storage.put
    t.mem.storage.put = async (k, v) => {
      if (typeof k !== 'string' && Object.values(k).some((x) => x?.settled)) throw new Error('processus arrêté')
      return put(k, v)
    }
    await t.wake()
    t.mem.storage.put = put
    assert.match((await getEpisode(t.db, 'demo', id, 'ep1')).script, /Premier jet/) // le script est dans D1…
    assert.deepEqual([t.rec(w.id).status, t.rec(w.id).settled, t.rec(w.id).attempts], ['running', false, 1]) // … mais rien n'est réglé
    assert.deepEqual(t.quotas('script'), [1, 1])
    assert.ok(t.mem.alarm() != null && t.mem.alarm() <= Date.now() + 1000) // encore à faire : le réveil suivant arrive dans la seconde
    t.restart()
    await t.wake()
    assert.equal(t.fal.calls.length, 2)
    assert.equal((await getEpisode(t.db, 'demo', id, 'ep1')).script, SCRIPT)
    assert.deepEqual([t.rec(w.id).status, t.rec(w.id).settled, t.rec(w.id).result.script], ['done', true, SCRIPT])
    assert.deepEqual(t.quotas('script'), [1, 0])
  } finally { t.restore() }
})

/* Production ou épisode disparu, configuration --------------------------------------------------------------------------------- */

test('production ou épisode disparu avant l’appel, clé fal absente : rien n’est appelé, tout est rendu', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    let w = (await t.writeSeason(id)).body.write
    t.remove(id)
    await t.wake()
    assert.deepEqual(t.rec(w.id).error, { error: 'not_found', status: 404 })
    assert.deepEqual(t.quotas('season'), [0, 0])
    // Épisode retiré de la saison entre la demande et le réveil.
    const s = await t.drama()
    w = (await t.writeScript(s, 'ep2')).body.write
    t.db.raw.prepare('UPDATE productions SET data = json_set(data, \'$.season\', json(?)) WHERE id = ?').run(JSON.stringify([SEASON[0]]), s)
    await t.wake()
    assert.deepEqual((await t.follow(s, w.id)).body.write.error, { error: 'episode_not_found', status: 404 })
    assert.deepEqual(t.quotas('script'), [0, 0])
    assert.equal(t.fal.calls.length, 0)
  } finally { t.restore() }
  const u = setup({}, { doVars: { FAL_KEY: undefined } })
  try {
    const id = await u.podcast()
    const w = (await u.writeSeason(id)).body.write
    await u.wake()
    assert.deepEqual(u.rec(w.id).error, { error: 'provider', status: 502 })
    assert.deepEqual(u.quotas('season'), [0, 0])
    assert.equal(u.fal.calls.length, 0)
  } finally { u.restore() }
})

test('production supprimée pendant l’appel : le script n’est pas enregistré, 404 not_found, l’échec reste compté (fal a été appelé)', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    const gate = held(script())
    t.fal.answer = gate.answer
    const w = (await t.writeScript(id)).body.write
    const alarm = t.wake()
    await tick()
    t.remove(id)
    gate.open()
    await alarm
    assert.deepEqual(t.rec(w.id).error, { error: 'not_found', status: 404 })
    assert.deepEqual(t.quotas('script'), [0, 1])
    assert.equal(t.db.raw.prepare('SELECT COUNT(*) AS n FROM episodes').get().n, 0)
  } finally { t.restore() }
})

test('épisode retiré de la saison pendant l’appel : le script n’est pas enregistré, 404 episode_not_found, l’échec reste compté', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    const gate = held(script())
    t.fal.answer = gate.answer
    const w = (await t.writeScript(id, 'ep2')).body.write
    const alarm = t.wake()
    await tick()
    const cur = (await t.req(`/productions/${id}`)).body.production
    const patch = await t.req(`/productions/${id}`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rev: cur.rev, data: { ...cur.data, season: cur.data.season.filter((e) => e.id !== 'ep2') } }),
    })
    assert.equal(patch.status, 200)
    gate.open()
    await alarm
    assert.equal(t.fal.calls.length, 1)
    const got = (await t.follow(id, w.id)).body.write
    assert.deepEqual([got.status, got.error], ['failed', { error: 'episode_not_found', status: 404 }])
    assert.ok(!(await getEpisode(t.db, 'demo', id, 'ep2'))?.script) // rien d'enregistré pour un épisode qui n'est plus dans la saison
    assert.deepEqual(t.quotas('script'), [0, 1]) // fal a été appelé : écriture du jour rendue, échec compté
  } finally { t.restore() }
})

test('échéance constatée après la réponse de fal, avant l’enregistrement (D1 lent) : le script d’une fiche déjà en échec n’est plus enregistré', async (ctx) => {
  const t = setup()
  ctx.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  try {
    const id = await t.drama()
    let armed = false
    let open
    const gate = new Promise((r) => { open = r })
    t.fal.answer = () => { armed = true; return script() }
    // La relecture de la production qui suit la réponse de fal est retenue : l'appel est fini, l'enregistrement pas encore fait.
    const prepare = t.db.prepare.bind(t.db)
    t.db.prepare = (sql) => {
      const st = prepare(sql)
      if (!/FROM productions/i.test(sql)) return st
      return { bind: (...a) => { const b = st.bind(...a); return { ...b, first: async () => { if (armed) { armed = false; await gate } return b.first() } } } }
    }
    const w = (await t.writeScript(id)).body.write
    const alarm = t.wake()
    await tick(50)
    assert.equal(t.fal.calls.length, 1)
    ctx.mock.timers.tick(SCRIPT_TIMEOUT + 2 * WRITE_MARGIN + 1) // échéance et marge passées
    const late = (await t.follow(id, w.id)).body.write
    assert.deepEqual([late.status, late.error], ['failed', { error: 'provider', status: 502 }]) // dit au site : il rend le texte tapé
    open()
    await alarm
    assert.equal(t.rec(w.id).status, 'failed')
    assert.ok(!(await getEpisode(t.db, 'demo', id, 'ep1'))?.script) // l'échec annoncé n'est pas suivi d'un script enregistré
    assert.deepEqual(t.quotas('script'), [0, 1]) // réglée une seule fois
  } finally { t.restore() }
})

test('fiche illisible une fois juste après la réponse de fal : rien n’en est conclu, le script reçu est enregistré et compté comme un succès', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    let answered = false
    let armed = false
    let thrown = 0
    t.fal.answer = () => { answered = true; return script() }
    // La relecture de la fiche visée est celle qui suit la relecture de la production, après la réponse de fal.
    const prepare = t.db.prepare.bind(t.db)
    t.db.prepare = (sql) => {
      const st = prepare(sql)
      if (!/FROM productions/i.test(sql)) return st
      return { bind: (...a) => { const b = st.bind(...a); return { ...b, first: async () => { const row = await b.first(); if (answered) { answered = false; armed = true } return row } } } }
    }
    const w = (await t.writeScript(id)).body.write
    const get = t.mem.storage.get
    t.mem.storage.get = async (k) => {
      if (armed && k === `write:${w.id}`) { armed = false; thrown += 1; throw new Error('stockage indisponible') }
      return get(k)
    }
    await t.wake()
    t.mem.storage.get = get
    assert.equal(thrown, 1)
    assert.equal(t.rec(w.id).status, 'done')
    assert.equal((await getEpisode(t.db, 'demo', id, 'ep1')).script, SCRIPT)
    assert.deepEqual(t.quotas('script'), [1, 0])
  } finally { t.restore() }
})

/* Réveil : plusieurs écritures, demandes pendant un réveil ---------------------------------------------------------------------- */

test('réveil : les écritures partent ensemble, l’échec de l’une ne touche pas l’autre ; une demande arrivée pendant le réveil est prise sans attendre', async () => {
  const t = setup()
  try {
    const [p, d, d2] = [await t.podcast(), await t.drama(), await t.drama({}, 'Autre série')]
    const gates = [held(season()), held({ output: 'illisible' }), held(script())]
    // La saison du podcast, le script de la première série (illisible), celui de la seconde.
    t.fal.answer = (n, body) => gates[body.prompt.startsWith('Émission') ? 0 : body.prompt.includes('Autre série') ? 2 : 1].answer()
    const a = (await t.writeSeason(p)).body.write
    const b = (await t.writeScript(d)).body.write
    const alarm = t.wake()
    await tick()
    assert.equal(t.fal.calls.length, 2) // les deux appels sont en cours en même temps
    // Une troisième demande pendant ce réveil : son appel part tout de suite (le réveil suivant n'arriverait qu'après celui-ci).
    const c = (await t.writeScript(d2)).body.write
    await tick()
    assert.equal(t.fal.calls.length, 3)
    assert.deepEqual([a, b, c].map((w) => t.rec(w.id).status), ['running', 'running', 'running'])
    gates[1].open()
    await tick()
    assert.deepEqual([a, b, c].map((w) => t.rec(w.id).status), ['running', 'failed', 'running']) // réglée sans attendre les autres
    gates[2].open()
    gates[0].open()
    await alarm
    assert.deepEqual([a, b, c].map((w) => t.rec(w.id).status), ['done', 'failed', 'done'])
    assert.deepEqual([t.quotas('season'), t.quotas('script')], [[1, 0], [1, 1]])
    assert.equal((await getEpisode(t.db, 'demo', d2, 'ep1')).script, SCRIPT)
  } finally { t.restore() }
})

test('réveil : pendant une écriture, ses autres tâches repassent chaque minute, et une demande arrivée tard est prise sans attendre le réveil suivant', async (ctx) => {
  // La minuterie et l'horloge du réveil sont celles du test ; les attentes du test passent par setImmediate, qui reste réel.
  ctx.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const settle = async () => { for (let i = 0; i < 30; i += 1) await new Promise((r) => { setImmediate(r) }) }
  const waits = minuteTimers()
  const t = setup()
  try {
    const [a, b] = [await t.podcast(), await t.podcast({}, 'Le Maquis')]
    const gates = [held(season()), held(season())]
    t.fal.answer = (n) => gates[n - 1].answer()
    // Une génération active : chaque passage des autres tâches la suit (ici, ses lectures sont comptées).
    t.mem.store.set('active', { job1: Date.now() })
    let followed = 0
    const get = t.mem.storage.get
    t.mem.storage.get = async (k) => { if (k === 'job:job1') followed += 1; return get(k) }
    const status = (w) => t.rec(w.id).status
    const wa = (await t.writeSeason(a)).body.write
    let ended = false
    const alarm = t.wake().then(() => { ended = true })
    await settle()
    assert.deepEqual([t.fal.calls.length, followed, ended, waits.live()], [1, 1, false, 1])
    // Si ce réveil meurt pendant l'appel, le suivant est déjà prévu, et il reprendra l'écriture.
    assert.ok(t.mem.alarm() != null && t.mem.alarm() <= Date.now() + 15_000)
    // L'écriture dure : à 59 s rien de plus, à 60 s les autres tâches repassent (la génération est suivie une seconde fois).
    ctx.mock.timers.tick(59_000)
    await settle()
    assert.equal(followed, 1)
    ctx.mock.timers.tick(1000)
    await settle()
    assert.deepEqual([followed, ended, t.fal.calls.length], [2, false, 1])
    // Une demande arrivée plus d'une minute après le début du réveil (à son horloge) : il la prend tout de suite, sans attendre la
    // fin de la première.
    const wb = (await t.writeSeason(b)).body.write
    await settle()
    assert.deepEqual([t.fal.calls.length, status(wa), status(wb)], [2, 'running', 'running'])
    // Les écritures se chevauchent, le réveil dure : les autres tâches continuent de passer chaque minute.
    gates[0].open()
    await settle()
    assert.deepEqual([status(wa), ended], ['done', false])
    ctx.mock.timers.tick(60_000)
    await settle()
    assert.deepEqual([followed, ended], [3, false])
    // La dernière écriture terminée, le réveil s'arrête là, sans passage de plus ni minuterie laissée derrière lui.
    gates[1].open()
    await alarm
    assert.deepEqual([status(wa), status(wb), followed, t.fal.calls.length], ['done', 'done', 3, 2])
    assert.deepEqual(t.quotas('season'), [2, 0])
    assert.equal(waits.live(), 0)
    ctx.mock.timers.tick(10 * 60_000)
    await settle()
    assert.equal(followed, 3)
  } finally { waits.restore(); t.restore() }
})

test('réveil : un passage de ses autres tâches qui lève n’arrête pas les suivants, et le réveil n’échoue que si le dernier a levé', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() })
  const settle = async () => { for (let i = 0; i < 30; i += 1) await new Promise((r) => { setImmediate(r) }) }
  const t = setup()
  try {
    const id = await t.podcast()
    const gate = held(season())
    t.fal.answer = gate.answer
    t.mem.store.set('active', { job1: Date.now() })
    // Le stockage refuse de lire les générations actives pendant le premier passage, puis se remet.
    let broken = true
    let followed = 0
    const get = t.mem.storage.get
    t.mem.storage.get = async (k) => {
      if (k === 'active' && broken) throw new Error('stockage en panne')
      if (k === 'job:job1') followed += 1
      return get(k)
    }
    const w = (await t.writeSeason(id)).body.write
    let out = null
    const alarm = t.wake().then(() => { out = 'ok' }, (e) => { out = e.message })
    await settle()
    assert.deepEqual([t.fal.calls.length, followed, out], [1, 0, null]) // le passage a levé, le réveil attend toujours son écriture
    broken = false
    ctx.mock.timers.tick(60_000)
    await settle()
    assert.deepEqual([followed, out], [1, null]) // une minute plus tard, le passage suivant a bien lieu
    gate.open()
    await alarm
    assert.deepEqual([out, t.rec(w.id).status, followed], ['ok', 'done', 1]) // dernier passage réussi : rien à rejouer
  } finally { t.restore() }
})

test('réveil : une tâche qui lève pendant l’attente n’abandonne pas l’écriture (le réveil l’attend, puis échoue pour être rejoué)', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    const gate = held(season())
    t.fal.answer = gate.answer
    const w = (await t.writeSeason(id)).body.write
    // Le stockage refuse de lire les générations actives : les autres tâches du réveil lèvent.
    const get = t.mem.storage.get
    t.mem.storage.get = async (k) => { if (k === 'active') throw new Error('stockage en panne'); return get(k) }
    let out = null
    const alarm = t.wake().then(() => { out = 'ok' }, (e) => { out = e.message })
    await tick()
    assert.deepEqual([t.fal.calls.length, out], [1, null]) // l'appel est parti, et le réveil attend toujours
    gate.open()
    await alarm
    assert.equal(out, 'stockage en panne')
    assert.deepEqual([t.rec(w.id).status, t.quotas('season')], ['done', [1, 0]])
  } finally { t.restore() }
})

test('réveil : ses autres tâches n’attendent pas l’écriture (lancée dès le début), et il ne se termine qu’après elle', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    const gate = held(season())
    t.fal.answer = gate.answer
    // Une autre tâche du réveil : effacer le contexte publicitaire d'une recharge abandonnée depuis plus de 24 h.
    t.mem.store.set('metaHeld', { r1: Date.now() - META_KEEP - 1000 })
    t.mem.store.set('topup:r1', { reference: 'r1', status: 'pending', meta: { at: 1, ip: '1.2.3.4' } })
    const w = (await t.writeSeason(id)).body.write
    let ended = false
    const alarm = t.wake().then(() => { ended = true })
    await tick()
    assert.equal(t.fal.calls.length, 1) // l'appel est parti…
    assert.deepEqual([t.mem.store.get('metaHeld'), t.mem.store.get('topup:r1').meta], [{}, undefined]) // … et le reste est fait sans l'attendre
    assert.equal(ended, false) // le réveil garde l'écriture en vie jusqu'au bout
    assert.equal(t.rec(w.id).status, 'running')
    gate.open()
    await alarm
    assert.equal(t.rec(w.id).status, 'done')
  } finally { t.restore() }
})

test('réveil : stockage en panne au moment de lancer → la fiche attend, le réveil est reprogrammé dans la seconde, puis elle s’écrit', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    const w = (await t.writeSeason(id)).body.write
    const put = t.mem.storage.put
    t.mem.storage.put = async (k, v) => { if (k === `write:${w.id}`) throw new Error('stockage indisponible'); return put(k, v) }
    await t.wake() // ne rejette pas
    t.mem.storage.put = put
    assert.equal(t.rec(w.id).status, 'queued')
    assert.equal(t.fal.calls.length, 0)
    assert.ok(t.mem.alarm() > Date.now() - 1000 && t.mem.alarm() <= Date.now() + 1000)
    await t.wake()
    assert.equal(t.rec(w.id).status, 'done')
    assert.deepEqual(t.quotas('season'), [1, 0])
  } finally { t.restore() }
})

/* Suivi, vue, ménage ----------------------------------------------------------------------------------------------------------- */

test('GET …/writes/:wid : la fiche de cette production seulement ; inconnue, d’une autre production ou identifiant invalide → 404 write_not_found', async () => {
  const t = setup()
  try {
    const [a, b] = [await t.podcast(), await t.podcast({}, 'Le Maquis')]
    const w = (await t.writeSeason(a)).body.write
    assert.equal((await t.follow(a, w.id)).status, 200)
    for (const [id, wid] of [[b, w.id], [a, 'inconnue'], ['prod-absente', w.id], [a, 'é%20x'], ['é%20x', w.id]]) {
      assert.deepEqual(await t.follow(id, wid), { status: 404, body: { error: 'write_not_found' } }, `${id}/${wid}`)
    }
    // Vue par un autre que sa production : rien ne change non plus.
    await t.wake()
    assert.deepEqual(await t.post(`/productions/${b}/writes/${w.id}/seen`), { status: 200, body: { ok: true } })
    assert.equal(t.rec(w.id).seenAt, null)
    // Compte bloqué : la lecture reste permise (l'écriture demandée avant le blocage se termine et se lit).
    await t.acct('/admin/block', { blocked: true, reason: 'test', actor: 'adm' })
    assert.equal((await t.follow(a, w.id)).body.write.status, 'done')
    assert.deepEqual((await t.writeSeason(a)).body, { error: 'account_blocked' })
  } finally { t.restore() }
})

test('vue et ménage : `seen` (rejouable, inconnue acceptée), effacée 10 min après, ou 24 h après la fin ; 20 fiches au plus, jamais une en cours', async () => {
  const t = setup({ MAX_SEASON_PER_DAY: '100', MAX_SEASON_FAILURES_PER_DAY: '100' })
  try {
    const id = await t.podcast()
    const w = (await t.writeSeason(id)).body.write
    // Pas encore terminée : `seen` ne la marque pas (elle doit rester listée).
    assert.deepEqual(await t.post(`/productions/${id}/writes/${w.id}/seen`), { status: 200, body: { ok: true } })
    assert.equal(t.rec(w.id).seenAt, null)
    await t.wake()
    assert.deepEqual(await t.post(`/productions/${id}/writes/${w.id}/seen`), { status: 200, body: { ok: true } })
    const at = t.rec(w.id).seenAt
    assert.ok(at > 0)
    await t.post(`/productions/${id}/writes/${w.id}/seen`)
    assert.equal(t.rec(w.id).seenAt, at) // rejouée : rien ne change
    assert.deepEqual(await t.post(`/productions/${id}/writes/inconnue/seen`), { status: 200, body: { ok: true } })
    assert.equal((await t.follow(id, w.id)).body.write.status, 'done') // encore lisible (second onglet)
    // 10 min après avoir été vue : effacée au prochain passage.
    const list = (now) => t.account.writes.list(id, { now })
    assert.deepEqual(await list(at + WRITE_SEEN_KEEP - 1000), []) // vue : plus listée, mais gardée
    assert.ok(t.rec(w.id))
    await list(at + WRITE_SEEN_KEEP + 1000)
    assert.equal(t.rec(w.id), undefined)
    assert.deepEqual(t.mem.store.get('writes'), [])
    assert.deepEqual(await t.follow(id, w.id), { status: 404, body: { error: 'write_not_found' } })
    // Jamais vue : gardée 24 h après sa fin.
    const x = (await t.writeSeason(id)).body.write
    await t.wake()
    const ended = t.rec(x.id).endedAt
    assert.equal((await list(ended + WRITE_KEEP - 1000)).length, 1)
    assert.deepEqual(await list(ended + WRITE_KEEP + 1000), [])
    assert.equal(t.rec(x.id), undefined)
    // 20 fiches au plus : les terminées les plus anciennes partent d'abord, une fiche en cours jamais.
    const first = (await t.writeSeason(await t.podcast({}, 'En cours'))).body.write // reste en attente : aucun réveil d'ici la fin
    const done = [] // les suivantes sont terminées à la main : seul le ménage est observé
    for (let i = 0; i < WRITE_MAX_RECORDS + 2; i++) {
      const wi = (await t.writeSeason(id)).body.write
      Object.assign(t.rec(wi.id), { status: 'done', settled: true, result: { season: [] }, remaining: 0, endedAt: Date.now() })
      done.push(wi.id)
    }
    const ids = t.mem.store.get('writes')
    assert.equal(ids.length, WRITE_MAX_RECORDS)
    assert.ok(ids.includes(first.id)) // la plus ancienne de toutes, mais en cours
    assert.deepEqual(ids.filter((i) => i !== first.id), done.slice(-(WRITE_MAX_RECORDS - 1)).reverse()) // les plus récentes d'abord
    for (const gone of done.slice(0, 3)) assert.equal(t.rec(gone), undefined)
  } finally { t.restore() }
})

test('writeView : en attente montrée « running », résultat et `remaining` seulement terminée, `error` seulement en échec', () => {
  const base = { id: 'w1', name: 'script', production: 'p', ep: 'ep1', day: '2026-01-01', max: 30, failures: 5, task: { input: {}, timeout: 1 }, createdAt: 10, startedAt: 20, deadline: 30, attempts: 1, settled: false, result: null, remaining: null, error: null, endedAt: null, seenAt: null }
  assert.deepEqual(writeView({ ...base, status: 'queued' }), { id: 'w1', name: 'script', ep: 'ep1', status: 'running', startedAt: 10 })
  assert.deepEqual(writeView({ ...base, status: 'running' }), { id: 'w1', name: 'script', ep: 'ep1', status: 'running', startedAt: 10 })
  assert.deepEqual(writeView({ ...base, status: 'done', result: { episode: { id: 'ep1' }, script: 'x' }, remaining: 3 }), { id: 'w1', name: 'script', ep: 'ep1', status: 'done', startedAt: 10, episode: { id: 'ep1' }, script: 'x', remaining: 3 })
  assert.deepEqual(writeView({ ...base, status: 'failed', error: { error: 'refused', status: 422, reason: 'non' } }), { id: 'w1', name: 'script', ep: 'ep1', status: 'failed', startedAt: 10, error: { error: 'refused', status: 422, reason: 'non' } })
})

/* Ancien site (sans `async`) -------------------------------------------------------------------------------------------------- */

test('ancien site (sans `async`) : la route attend la fiche et répond comme avant, 200 { season, remaining } ; l’erreur garde son corps et son code', async () => {
  const t = setup()
  try {
    const id = await t.podcast()
    const old = t.post(`/productions/${id}/season`)
    await tick()
    assert.equal(t.fal.calls.length, 0) // la route attend ; c'est le réveil qui appelle
    await t.wake()
    const r = await old
    assert.equal(r.status, 200)
    assert.deepEqual(r.body, { season: JSON.parse(season().output).episodes.map((e, i) => ({ id: `ep${i + 1}`, ...e })), remaining: 4 })
    // Lue par ce client : marquée vue, elle ne sera pas reproposée à la réouverture du projet.
    const [wid] = t.mem.store.get('writes')
    assert.ok(t.rec(wid).seenAt > 0)
    // Script refusé par le modèle : 422 { reason, error: 'refused' }, sans `status` dans le corps.
    const s = await t.drama()
    t.fal.answer = () => ({ output: JSON.stringify({ refus: 'Personne réelle.', parties: [] }) })
    const refused = t.post(`/productions/${s}/episodes/ep1/script`, {})
    await tick()
    await t.wake()
    assert.deepEqual(await refused, { status: 422, body: { reason: 'Personne réelle.', error: 'refused' } })
    // Script écrit : 200 { episode, script, remaining }.
    t.fal.answer = () => script()
    const written = t.post(`/productions/${s}/episodes/ep1/script`, { model: 'happy-wan' })
    await tick()
    await t.wake()
    const w = await written
    assert.deepEqual([w.status, Object.keys(w.body).sort(), w.body.script, w.body.episode.script, w.body.remaining], [200, ['episode', 'remaining', 'script'], SCRIPT, SCRIPT, 29])
  } finally { t.restore() }
})

test('ancien site qui coupe pendant l’attente : l’écriture se termine, script enregistré, quotas réglés ; la fiche n’est marquée vue que si la réponse est lue', async () => {
  const t = setup()
  try {
    t.fal.answer = () => script()
    const id = await t.drama()
    const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }
    // La vraie route, sans `async` : elle enregistre la demande, puis attend la fiche. Le client coupe : plus personne n'attend la réponse.
    const gone = t.raw(`/productions/${id}/episodes/ep1/script`, init)
    await tick()
    const [wid] = t.mem.store.get('writes')
    assert.deepEqual([t.rec(wid).status, t.quotas('script'), t.fal.calls.length], ['queued', [1, 1], 0])
    await t.wake()
    // Sans lui, tout est fait : fiche terminée, script dans D1, quotas réglés.
    assert.deepEqual([t.rec(wid).status, t.rec(wid).settled], ['done', true])
    assert.equal((await getEpisode(t.db, 'demo', id, 'ep1')).script, SCRIPT)
    assert.deepEqual(t.quotas('script'), [1, 0])
    // La route finit d'attendre et rend sa réponse, que personne ne lit (le runtime annule le corps d'un client parti) : pas marquée vue.
    const lost = await gone
    assert.equal(lost.status, 200)
    assert.equal(t.rec(wid).seenAt, null)
    await lost.body.cancel()
    await tick()
    assert.equal(t.rec(wid).seenAt, null)
    // Revenu, le site (ancien ou nouveau) trouve le script dans les épisodes, et la fiche terminée, encore à voir, dans `writes`.
    const eps = (await t.req(`/productions/${id}/episodes`)).body
    assert.equal(eps.episodes[0].script, SCRIPT)
    assert.deepEqual(eps.writes.map((w) => [w.id, w.status]), [[wid, 'done']])
    // Client resté là : la fiche est marquée vue quand le runtime, le JSON pris, revient chercher la fin du corps ; ni avant, ni sans lui.
    const stay = t.raw(`/productions/${id}/episodes/ep2/script`, init)
    await tick()
    const [wid2] = t.mem.store.get('writes')
    assert.notEqual(wid2, wid)
    await t.wake()
    const res = await stay
    assert.deepEqual([res.status, res.headers.get('content-type')], [200, 'application/json'])
    const reader = res.body.getReader()
    const first = await reader.read()
    assert.deepEqual(Object.keys(JSON.parse(new TextDecoder().decode(first.value))).sort(), ['episode', 'remaining', 'script'])
    await tick() // rien n'est préparé d'avance : tant que la suite n'est pas demandée, la fiche n'est pas marquée
    assert.equal(t.rec(wid2).seenAt, null)
    assert.equal((await reader.read()).done, true)
    assert.ok(t.rec(wid2).seenAt > 0)
    assert.deepEqual((await t.req(`/productions/${id}/episodes`)).body.writes.map((w) => w.id), [wid]) // seule celle jamais reçue est reproposée
  } finally { t.restore() }
})

/* GET …/episodes : `writes` ------------------------------------------------------------------------------------------------------ */

test('GET …/episodes : `writes` liste les écritures de la production, en cours ou terminées non vues (saison comprise), pas celles des autres', async () => {
  const t = setup()
  try {
    const [id, other] = [await t.drama(), await t.drama({}, 'Autre série')]
    assert.deepEqual((await t.req(`/productions/${id}/episodes`)).body.writes, [])
    t.fal.answer = (n, body) => (body.prompt.startsWith('Série :') && body.prompt.includes('Écris les 6 épisodes') ? season() : script())
    const s = (await t.writeScript(id)).body.write
    await t.writeScript(other)
    let eps = (await t.req(`/productions/${id}/episodes`)).body
    assert.deepEqual(eps.writes, [s]) // en cours : le site reprend son suivi
    assert.deepEqual(eps.episodes, [])
    await t.wake()
    const se = (await t.writeSeason(id)).body.write
    eps = (await t.req(`/productions/${id}/episodes`)).body
    // Les plus récentes d'abord ; terminée : avec son résultat, et le script est déjà dans les épisodes rendus avec elle.
    assert.deepEqual(eps.writes.map((w) => [w.id, w.name, w.status]), [[se.id, 'season', 'running'], [s.id, 'script', 'done']])
    assert.equal(eps.writes[1].script, SCRIPT)
    assert.equal(eps.episodes[0].script, SCRIPT)
    // Vue : elle n'est plus listée.
    await t.post(`/productions/${id}/writes/${s.id}/seen`)
    eps = (await t.req(`/productions/${id}/episodes`)).body
    assert.deepEqual(eps.writes.map((w) => w.id), [se.id])
    // La lecture constate aussi les échéances (réveil perdu) : l'écriture abandonnée est rendue en échec, à annoncer une fois.
    Object.assign(t.rec(se.id), { createdAt: Date.now() - WRITE_QUEUED_MAX - 1 })
    eps = (await t.req(`/productions/${id}/episodes`)).body
    assert.deepEqual(eps.writes.map((w) => [w.id, w.status, w.error]), [[se.id, 'failed', { error: 'provider', status: 502 }]])
    assert.deepEqual(t.quotas('season'), [0, 0])
  } finally { t.restore() }
})

/* Stockage sans alarme, baux des références ------------------------------------------------------------------------------------- */

test('GET …/episodes : liste des écritures illisible → relue une fois ; encore illisible, 503 (jamais `writes: []`, que le site lirait « plus rien en cours »)', async () => {
  const t = setup()
  try {
    const id = await t.drama()
    const gate = held(script())
    t.fal.answer = gate.answer
    const w = (await t.writeScript(id)).body.write
    const alarm = t.wake()
    await tick()
    const real = t.account.fetch.bind(t.account)
    let fails = 1
    let reads = 0
    t.account.fetch = (req) => {
      if (new URL(req.url).pathname !== '/write/list') return real(req)
      reads += 1
      return fails-- > 0 ? Promise.reject(new Error('DO indisponible')) : real(req)
    }
    const once = await t.req(`/productions/${id}/episodes`)
    assert.equal(once.status, 200)
    assert.deepEqual(once.body.writes.map((x) => [x.id, x.status]), [[w.id, 'running']]) // une panne passagère ne se voit pas
    assert.equal(reads, 2)
    fails = 2
    const twice = await t.req(`/productions/${id}/episodes`)
    assert.deepEqual([twice.status, twice.body], [503, { error: 'db_unavailable' }]) // le site réessaie, le texte retenu le reste
    t.account.fetch = real
    gate.open()
    await alarm
  } finally { t.restore() }
})

test('stockage sans alarme : la demande fait l’appel avant de répondre (fiche déjà terminée dans le 202)', async () => {
  const db = testD1()
  const { storage, store } = memoryStorage()
  const account = new Account({ storage }, { ENV: 'dev', FAL_KEY: 'test', DB: db })
  const env = { FAL_KEY: 'test', ENV: 'dev', ALLOWED_ORIGINS: 'http://localhost:5174', DB: db, ACCOUNT: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => account.fetch(new Request(url, init)) }) } }
  const real = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify(season()))
  try {
    const id = (await createProduction(db, 'demo', { kind: 'podcast', title: 'Le Grin', data: { concept: CONCEPT, format: { episodes: 6, minutes: 5 } } })).production.id
    const res = await app.fetch(new Request(`http://api/productions/${id}/season`, { method: 'POST', body: JSON.stringify({ async: true }) }), env)
    const { write } = await res.json()
    assert.deepEqual([res.status, write.status, write.season.length, write.remaining], [202, 'done', 6, 4])
    assert.deepEqual([store.get(`quota:season:${today()}`), store.get(`quota:season-fail:${today()}`)], [1, 0])
  } finally { globalThis.fetch = real }
})

test('baux : les autres appels en cours sont comptés, un bail rendu ou expiré ne l’est plus', async () => {
  const { storage, store } = memoryStorage()
  const writes = createWrites({ storage, env: {}, account: async () => 'demo', wake: async () => {} })
  const a = await writes.takeLease({ name: 'refs', ttl: 90_000, now: 1000 })
  assert.deepEqual([a.ok, a.others], [true, 0])
  const b = await writes.takeLease({ name: 'refs', ttl: 90_000, now: 2000 })
  assert.equal(b.others, 1)
  assert.equal((await writes.takeLease({ name: 'autre', ttl: 90_000, now: 2000 })).others, 0) // un nom, ses baux
  assert.deepEqual(await writes.dropLease({ name: 'refs', id: b.id, now: 3000 }), { ok: true })
  assert.deepEqual(await writes.dropLease({ name: 'refs', id: b.id, now: 3000 }), { ok: true }) // rejoué : rien
  assert.equal((await writes.takeLease({ name: 'refs', ttl: 90_000, now: 4000 })).others, 1) // `a` court toujours
  // `a` n'est jamais rendu (requête interrompue) : passé son délai il ne compte plus, et il est retiré de la liste.
  const late = await writes.takeLease({ name: 'refs', ttl: 90_000, now: 1000 + 90_000 + 4000 })
  assert.equal(late.others, 0)
  assert.deepEqual(store.get('lease:refs').map((l) => l.id), [late.id])
  assert.equal((await writes.takeLease({ name: 'refs' })).ok, false)
})

test('refs : un appel abandonné (bail jamais rendu) fait répondre busy tant qu’il court, puis daily_failures ; l’ancien compteur n’est plus lu', async () => {
  const t = setup({ MAX_REFS_FAILURES_PER_DAY: '1' })
  try {
    const refs = () => t.post('/enhance', { kind: 'refs', modelId: 'happy-wan', ratio: '16:9', have: { images: 0, audios: 0 }, existing: [], text: 'Awa, 30 ans, tient une boutique de pagnes au marché de Treichville. Koffi, son frère, revient de Paris. '.repeat(3) })
    const day = today()
    t.mem.store.set(`quota:refs-fail:${day}`, 1) // plafond des échecs atteint
    // Une requête coupée pendant son appel : elle n'a rendu ni son échec compté d'avance ni son bail.
    const taken = await t.acct('/lease/take', { name: 'refs', ttl: REFS_TIMEOUT + 30_000 })
    assert.deepEqual([taken.body.ok, taken.body.others], [true, 0])
    assert.deepEqual(await refs(), { status: 429, body: { error: 'busy' } })
    assert.equal(t.mem.store.get('lease:refs').length, 1) // le bail de la demande refusée est rendu, l'abandonné reste
    // Son délai passé : plus rien n'est « en cours ». Avant, la place restait prise jusqu'au lendemain.
    t.mem.store.get('lease:refs')[0].until = Date.now() - 1
    assert.deepEqual(await refs(), { status: 429, body: { error: 'daily_failures', max: 1 } })
    assert.deepEqual(t.mem.store.get('lease:refs'), [])
    // L'ancien compteur `refs-busy`, resté à 2 : ignoré.
    t.mem.store.set(`quota:refs-busy:${day}`, 2)
    assert.deepEqual(await refs(), { status: 429, body: { error: 'daily_failures', max: 1 } })
    assert.equal(t.fal.calls.length, 0)
  } finally { t.restore() }
})

/* Titre proposé avec le script (vidéo faceless et conte animé) -------------------------------------------------------------------- */

test('script d’un conte ou d’une vidéo faceless : le titre proposé est rendu dans la fiche, jamais écrit dans la production ; série courte : jamais de titre', async () => {
  const t = setup()
  try {
    const idea = 'Leuk le lièvre malin rend l’eau du puits à tout le village.'
    const made = await createProduction(t.db, 'demo', { kind: 'conte', title: '', data: { format: { minutes: 3 }, season: [{ id: 'c-a1', title: '', summary: idea }] } })
    const id = made.production.id
    const parts = ['(Leuk.)\nConteur : un.', '(Leuk.)\nConteur : deux.', '(Leuk.)\nConteur : trois.']
    t.fal.answer = () => ({ output: JSON.stringify({ refus: '', titre: ' « Conte 1 : Leuk et le puits » ', parties: parts }) })
    const r = await t.writeScript(id, 'c-a1', { model: 'stills' })
    assert.equal(r.status, 202)
    assert.deepEqual(Object.keys(r.body.write).sort(), ['ep', 'id', 'name', 'startedAt', 'status']) // en cours : pas encore de résultat
    await t.wake()
    assert.ok(t.fal.calls[0].body.prompt.startsWith(`Conte 1 : ${idea}\nDurée : 180 secondes`), t.fal.calls[0].body.prompt)
    assert.doesNotMatch(t.fal.calls[0].body.prompt, /«\s*»|Concept|sans nom/)
    const w = (await t.follow(id, r.body.write.id)).body.write
    assert.deepEqual([w.status, w.title, w.remaining, w.episode.id, w.episode.script], ['done', 'Leuk et le puits', 29, 'c-a1', w.script])
    assert.deepEqual(Object.keys(w).sort(), ['brief', 'ep', 'episode', 'id', 'name', 'remaining', 'script', 'startedAt', 'status', 'title'])
    assert.equal(t.rec(r.body.write.id).result.title, 'Leuk et le puits')
    const kept = (await t.req(`/productions/${id}`)).body.production
    assert.deepEqual([kept.rev, kept.data.season[0].title], [made.production.rev, '']) // le site l'intègre lui-même (PATCH)
    // Listée par GET …/episodes tant qu'elle n'est pas vue : le titre y est aussi (projet rouvert après une coupure).
    const listed = (await t.req(`/productions/${id}/episodes`)).body.writes.find((x) => x.id === r.body.write.id)
    assert.equal(listed.title, 'Leuk et le puits')
    // Sans titre utilisable : la fiche d'avant, sans clé `title`.
    t.fal.answer = () => ({ output: JSON.stringify({ refus: '', titre: '', parties: parts }) })
    const again = await t.writeScript(id, 'c-a1', { model: 'stills' })
    await t.wake()
    assert.equal('title' in (await t.follow(id, again.body.write.id)).body.write, false)
    // Série courte : son prompt ne demande pas de titre ; glissé par le modèle, il n'est pas rendu.
    t.fal.answer = () => ({ output: JSON.stringify({ refus: '', titre: 'Un titre', parties: ['Awa : Je ne peux pas.', 'Koffi : Attends !'] }) })
    const d = await t.drama()
    const dw = await t.writeScript(d)
    await t.wake()
    const done = (await t.follow(d, dw.body.write.id)).body.write
    assert.deepEqual([done.status, done.script, 'title' in done], ['done', SCRIPT, false])
  } finally { t.restore() }
})

test('écriture qui lance une vidéo : une autre demande est refusée, la même s’y rattache ; reprise après le lancement, titre compris', async () => {
  const t = setup()
  try {
    const id = (await createProduction(t.db, 'demo', { kind: 'faceless', title: 'Empires', data: { format: { minutes: 3 }, season: [{ id: 'ep1', title: '', summary: 'Le sel.' }] } })).production.id
    const { storage, store } = memoryStorage({ alarms: true })
    const launched = []
    // Le réveil meurt juste après le lancement : la vidéo est prise, l'issue de l'écriture n'est jamais rangée.
    const launch = async ({ db, ep, body, title }) => {
      launched.push(title)
      db.raw.prepare('UPDATE episodes SET request_id = ? WHERE production_id = ? AND ep_id = ?').run(body.requestId, id, ep)
      return new Promise(() => {})
    }
    const make = () => createWrites({ storage, env: { FAL_KEY: 'test', DB: t.db }, account: async () => 'demo', wake: async () => {}, launch })
    t.fal.answer = () => ({ output: JSON.stringify({ refus: '', titre: 'La route du sel', parties: ['(Tombouctou, une caravane.)\nLe griot raconte le sel.'] }) })
    const ask = (requestId) => ({ name: 'script', production: id, ep: 'ep1', day: today(), max: 5, failures: 5,
      task: { input: { prompt: 'p' }, timeout: SCRIPT_TIMEOUT, kind: 'faceless', n: 1, brief: 'b', ...(requestId ? { launch: { requestId } } : {}) } })
    let writes = make()
    const a = await writes.start(ask('demande-1'))
    assert.equal(a.ok, true)
    assert.deepEqual(await writes.start(ask('demande-2')), { ok: false, status: 409, error: 'running' })
    const again = await writes.start(ask('demande-1'))
    assert.deepEqual([again.attached, again.write.id], [true, a.write.id])
    assert.equal((await writes.start(ask(null))).attached, true) // simple écriture : comme avant
    writes.flush()
    for (let i = 0; i < 20 && !launched.length; i++) await tick()
    assert.deepEqual(launched, ['La route du sel'])
    writes = make() // nouvelle instance
    await writes.flush()
    const w = await writes.get(a.write.id, { production: id })
    assert.deepEqual([w.status, w.title, w.launch.ok], ['done', 'La route du sel', true])
    assert.deepEqual([launched.length, t.fal.calls.length], [1, 1]) // ni réécrit, ni relancé
    assert.ok(store.get(`write:${a.write.id}`))
  } finally { t.restore() }
})
