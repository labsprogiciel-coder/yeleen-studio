import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/lib/api.js'
import {
  APPLIED_KEY, APPLIED_MAX, WRITE_GIVE_UP, WRITE_POLL, WRITE_POLL_SLOW, WRITE_SLOW_AFTER, appliedStore, followWrite, isFinished, isPending, isStopped,
  resumeWrite, scriptPlan, seasonPlan, writeError, writePollDelay, writeResult, writesOf,
} from '../src/lib/aiWrites.js'
import { seasonErrorText } from '../src/lib/seasonWriter.js'
import { scriptErrorText } from '../src/lib/episodeRun.js'

/** Horloge et attente factices : `sleep(ms)` avance l'horloge de `ms` (ou de `jump(ms)` : page gelée) et note chaque attente. */
function clock({ jump = (ms) => ms } = {}) {
  let t = 1_000
  const sleeps = []
  return { now: () => t, sleep: async (ms) => { sleeps.push(ms); t += jump(ms) }, sleeps }
}
/** Faux serveur d'une écriture : `get(id)` rend la vue suivante de `views` (la dernière se répète ; une Error est jetée), et note ses appels. */
function server(views) {
  const calls = []
  let n = 0
  return {
    calls,
    get: async (id) => {
      calls.push(id)
      const v = views[Math.min(n++, views.length - 1)]
      if (v instanceof Error) throw v
      return { write: v }
    },
  }
}
const running = { id: 'w1', name: 'season', ep: null, status: 'running', startedAt: 10 }
const season = [{ id: 'ep1', title: 'Le prix du riz', summary: 'Ils comparent les marchés.' }]
const doneSeason = { ...running, status: 'done', season, remaining: 4 }
const flush = () => new Promise((r) => { setImmediate(r) })

test('API d’avant ce changement : la réponse sans `write` est rendue telle quelle, sans relecture ni accusé', async () => {
  const c = clock()
  const s = server([doneSeason])
  const seen = []
  const old = { season, remaining: 3 }
  const out = await followWrite({ start: async () => old, get: s.get, seen: (id) => seen.push(id), ...c })
  assert.equal(out, old)
  const script = { episode: { id: 'ep1', script: 'Karim : Non.' }, script: 'Karim : Non.', remaining: 9 }
  assert.equal(await followWrite({ start: async () => script, get: s.get, ...c }), script)
  assert.deepEqual([s.calls, seen, c.sleeps], [[], [], []])
})

test('refus de la demande (quota, concept trop court, réseau) : remonte tel quel, rien n’est relu', async () => {
  const s = server([doneSeason])
  for (const err of [new ApiError(429, { error: 'busy' }), new ApiError(429, { error: 'daily_limit', max: 5 }), new ApiError(400, { error: 'concept_too_short', min: 20 }), new ApiError(0, { error: 'unreachable' })]) {
    const got = await followWrite({ start: async () => { throw err }, get: s.get, ...clock() }).catch((e) => e)
    assert.equal(got, err)
  }
  assert.deepEqual(s.calls, [])
  // Une écriture rendue sans id ne peut pas être relue : la panne du fournisseur, pas une attente sans fin.
  await assert.rejects(followWrite({ start: async () => ({ write: { status: 'running' } }), get: s.get, ...clock() }), (e) => e.status === 502 && e.body.error === 'provider')
})

test('suivi jusqu’à `done` : relu toutes les 2 s, puis toutes les 4 s après 30 s ; l’ancienne réponse est rendue et l’accusé part', async () => {
  assert.deepEqual([WRITE_POLL, WRITE_POLL_SLOW, WRITE_SLOW_AFTER, WRITE_GIVE_UP], [2_000, 4_000, 30_000, 360_000])
  assert.deepEqual([writePollDelay(0), writePollDelay(29_999), writePollDelay(30_000), writePollDelay(200_000)], [2_000, 2_000, 4_000, 4_000])
  const c = clock()
  // 17 relectures « en cours » (queued est montré running par l'API ; un état inconnu se suit pareil), la 18e rend la saison.
  const s = server([...Array.from({ length: 16 }, () => running), { ...running, status: 'queued' }, doneSeason])
  const seen = []
  const got = []
  const out = await followWrite({ start: async () => ({ write: running }), get: s.get, seen: async (id) => { seen.push(id) }, onWrite: (w) => got.push(w.id), ...c })
  assert.deepEqual(out, { season, remaining: 4 })
  assert.deepEqual(got, ['w1'])
  assert.equal(s.calls.length, 18)
  assert.ok(s.calls.every((id) => id === 'w1'))
  assert.deepEqual(c.sleeps, [...Array.from({ length: 15 }, () => 2_000), 4_000, 4_000, 4_000])
  assert.deepEqual(seen, ['w1'])
})

test('script : la réponse rendue est celle de l’ancienne route ({ episode, script, remaining }), sans l’enveloppe de l’écriture', async () => {
  const w = { id: 'w2', name: 'script', ep: 'ep3', status: 'running', startedAt: 20 }
  const episode = { id: 'ep3', status: 'idle', script: 'Awa : Bonjour.', scriptAt: 99 }
  const s = server([{ ...w, status: 'done', episode, script: 'Awa : Bonjour.', remaining: 0 }])
  const out = await followWrite({ start: async () => ({ write: w }), get: s.get, seen: async () => {}, ...clock() })
  assert.deepEqual(out, { episode, script: 'Awa : Bonjour.', remaining: 0 })
  assert.deepEqual(writeResult({ ...w, status: 'done', episode, script: 'x', remaining: 2, error: null }), { episode, script: 'x', remaining: 2 })
  // Écriture déjà terminée dans la réponse de la demande (exécutée sur place par l'API) : aucune relecture.
  const t = server([running])
  assert.deepEqual(await followWrite({ start: async () => ({ write: doneSeason }), get: t.get, ...clock() }), { season, remaining: 4 })
  assert.deepEqual(t.calls, [])
})

test('écriture ratée : ApiError avec le statut et le corps du serveur, les textes d’échec existants s’appliquent', async () => {
  const fail = async (error) => {
    const seen = []
    const s = server([running, { ...running, status: 'failed', error }])
    const e = await followWrite({ start: async () => ({ write: running }), get: s.get, seen: (id) => seen.push(id), ...clock() }).catch((x) => x)
    assert.ok(e instanceof ApiError)
    assert.deepEqual(seen, ['w1']) // l'échec a été montré : accusé, pour qu'il ne soit pas annoncé de nouveau à la réouverture
    return e
  }
  const refused = await fail({ error: 'refused', status: 422, reason: 'violence explicite' })
  assert.deepEqual([refused.status, refused.body.error, refused.body.reason, refused.message], [422, 'refused', 'violence explicite', 'refused'])
  assert.equal(scriptErrorText(refused), 'L’IA refuse d’écrire ce script\u00a0: violence explicite')
  const moderation = await fail({ error: 'moderation', status: 422 })
  assert.equal(moderation.status, 422)
  assert.equal(seasonErrorText(moderation), seasonErrorText(new ApiError(422, { error: 'moderation' })))
  const provider = await fail({ error: 'provider', status: 502 })
  assert.deepEqual([provider.status, seasonErrorText(provider)], [502, seasonErrorText('provider')])
  const gone = await fail({ error: 'not_found', status: 404 })
  assert.deepEqual([gone.status, seasonErrorText(gone)], [404, seasonErrorText('not_saved')])
  // Erreur absente ou illisible : la panne du fournisseur.
  for (const error of [undefined, null, 'boom', { status: 500 }]) {
    const e = await fail(error)
    assert.deepEqual([e.status, e.body.error], [502, 'provider'])
  }
  assert.deepEqual([writeError({ error: { error: 'moderation' } }).status, writeError(null).body.error], [502, 'provider'])
})

test('réseau coupé ou API en panne pendant les relectures : pas un échec, le suivi continue jusqu’à l’issue', async () => {
  const c = clock()
  const s = server([
    new ApiError(0, { error: 'unreachable' }), new ApiError(503, {}), new ApiError(500, { error: 'internal' }), new ApiError(429, { error: 'rate_limited' }),
    new Error('boom'), running, new ApiError(0, { error: 'unreachable' }), doneSeason,
  ])
  const out = await followWrite({ start: async () => ({ write: running }), get: s.get, seen: async () => {}, ...c })
  assert.deepEqual(out, { season, remaining: 4 })
  assert.equal(s.calls.length, 8)
  // Une réponse sans écriture lisible ne change rien non plus : l'écriture est relue.
  const replies = [{}, null, { write: 'x' }, { write: doneSeason }]
  let n = 0
  assert.deepEqual(await followWrite({ start: async () => ({ write: running }), get: async () => replies[n++], ...clock() }), { season, remaining: 4 })
  assert.equal(n, 4)
})

test('écriture inconnue du serveur (404 write_not_found, route absente) : provider 502 ; un refus net remonte tel quel', async () => {
  for (const err of [new ApiError(404, { error: 'write_not_found' }), new ApiError(404, {})]) {
    const s = server([running, err, doneSeason])
    const e = await followWrite({ start: async () => ({ write: running }), get: s.get, ...clock() }).catch((x) => x)
    assert.deepEqual([e.status, e.body.error, s.calls.length], [502, 'provider', 2])
    assert.equal(seasonErrorText(e), seasonErrorText('provider'))
  }
  for (const err of [new ApiError(404, { error: 'not_found' }), new ApiError(401, { error: 'unauthorized' }), new ApiError(403, { error: 'account_blocked' })]) {
    const s = server([err, doneSeason])
    assert.equal(await followWrite({ start: async () => ({ write: running }), get: s.get, ...clock() }).catch((x) => x), err)
    assert.equal(s.calls.length, 1)
  }
})

test('abandon : après 6 min sans issue, `write_pending` (l’écriture continue) ; textes de la saison et du script', async () => {
  const c = clock()
  const s = server([running])
  const seen = []
  const e = await followWrite({ start: async () => ({ write: running }), get: s.get, seen: (id) => seen.push(id), ...c }).catch((x) => x)
  assert.ok(e instanceof ApiError && isPending(e) && !isStopped(e))
  assert.deepEqual([e.status, e.body.error], [0, 'write_pending'])
  const waited = c.sleeps.reduce((a, b) => a + b, 0)
  assert.ok(waited >= WRITE_GIVE_UP && waited < WRITE_GIVE_UP + WRITE_POLL_SLOW, String(waited))
  assert.deepEqual([s.calls.length, seen], [c.sleeps.length, []]) // relue jusqu'au bout, jamais accusée
  // Relectures toutes en échec (réseau coupé six minutes) : même abandon, pas « unreachable ».
  const down = await followWrite({ start: async () => ({ write: running }), get: server([new ApiError(0, { error: 'unreachable' })]).get, ...clock() }).catch((x) => x)
  assert.ok(isPending(down))
  assert.equal(seasonErrorText(e), 'L’écriture prend plus de temps que prévu. Elle continue\u00a0: tu la retrouveras en rouvrant ce projet.')
  assert.equal(seasonErrorText(e, 'conte'), seasonErrorText(e))
  assert.equal(scriptErrorText(e), 'L’écriture prend plus de temps que prévu. Elle continue\u00a0: le script apparaîtra ici dès qu’il sera prêt.')
  assert.equal(scriptErrorText(e, { kind: 'faceless' }), scriptErrorText(e))
  for (const t of [seasonErrorText(e), scriptErrorText(e)]) { assert.doesNotMatch(t, /'/); assert.doesNotMatch(t, / [:;?!]/) }
  // Page gelée pendant une attente (téléphone verrouillé dix minutes) : la relecture du réveil passe avant l'abandon.
  const frozen = clock({ jump: () => 10 * 60_000 })
  assert.deepEqual(await followWrite({ start: async () => ({ write: running }), get: server([doneSeason]).get, ...frozen }), { season, remaining: 4 })
})

test('accusé de réception raté (rejet, exception, absent) : ignoré, le résultat est rendu', async () => {
  const start = async () => ({ write: running })
  const unhandled = []
  const onUnhandled = (e) => unhandled.push(e)
  process.on('unhandledRejection', onUnhandled)
  try {
    assert.deepEqual(await followWrite({ start, get: server([doneSeason]).get, seen: async () => { throw new ApiError(0, { error: 'unreachable' }) }, ...clock() }), { season, remaining: 4 })
    assert.deepEqual(await followWrite({ start, get: server([doneSeason]).get, seen: () => { throw new Error('boom') }, ...clock() }), { season, remaining: 4 })
    assert.deepEqual(await followWrite({ start, get: server([doneSeason]).get, ...clock() }), { season, remaining: 4 })
    // L'accusé n'est pas attendu : un accusé qui ne répond jamais ne retient pas le résultat.
    assert.deepEqual(await followWrite({ start, get: server([doneSeason]).get, seen: () => new Promise(() => {}), ...clock() }), { season, remaining: 4 })
    await flush()
    assert.deepEqual(unhandled, [])
  } finally { process.off('unhandledRejection', onUnhandled) }
})

test('resumeWrite : la même boucle depuis une écriture déjà connue (réouverture du projet)', async () => {
  const c = clock()
  const s = server([running, running, doneSeason])
  const seen = []
  assert.deepEqual(await resumeWrite({ write: running, get: s.get, seen: (id) => seen.push(id), ...c }), { season, remaining: 4 })
  assert.deepEqual([s.calls, c.sleeps, seen], [['w1', 'w1', 'w1'], [2_000, 2_000, 2_000], ['w1']])
  // Échec, abandon (compté depuis la reprise, pas depuis `startedAt` : l'horloge du serveur n'est pas celle de la page).
  const failed = await resumeWrite({ write: running, get: server([{ ...running, status: 'failed', error: { error: 'provider', status: 502 } }]).get, ...clock() }).catch((x) => x)
  assert.deepEqual([failed.status, failed.body.error], [502, 'provider'])
  const late = clock()
  const pending = await resumeWrite({ write: { ...running, startedAt: -1e12 }, get: server([running]).get, ...late }).catch((x) => x)
  assert.ok(isPending(pending))
  assert.ok(late.sleeps.length > 80)
  // Vue déjà terminée : rendue (ou rejetée) sans relecture ; sans id : rien à suivre.
  const idle = server([running])
  assert.deepEqual(await resumeWrite({ write: doneSeason, get: idle.get, seen: (id) => seen.push(id), ...clock() }), { season, remaining: 4 })
  await assert.rejects(resumeWrite({ write: { ...running, status: 'failed', error: { error: 'moderation', status: 422 } }, get: idle.get, ...clock() }), (e) => e.status === 422)
  await assert.rejects(resumeWrite({ write: { status: 'running' }, get: idle.get, ...clock() }), (e) => e.status === 502)
  await assert.rejects(resumeWrite({ write: null, get: idle.get, ...clock() }), (e) => e.status === 502)
  assert.deepEqual([idle.calls, seen], [[], ['w1', 'w1']])
})

test('appelant parti (`active` faux, panneau démonté) : plus aucune relecture ; une issue déjà reçue est rendue sans accusé', async () => {
  // Parti pendant l'attente : le suivi s'arrête au réveil, sans relire.
  let on = true
  const c = clock()
  const s = server([running])
  const sleep = async (ms) => { await c.sleep(ms); if (c.sleeps.length === 3) on = false }
  const e = await followWrite({ start: async () => ({ write: running }), get: s.get, seen: () => assert.fail('aucun accusé'), now: c.now, sleep, active: () => on }).catch((x) => x)
  assert.ok(isStopped(e) && !isPending(e))
  assert.deepEqual([s.calls.length, c.sleeps.length], [2, 3])
  // Parti pendant la demande : l'écriture est lancée (elle continue côté serveur), mais n'est pas relue.
  const t = server([doneSeason])
  const got = []
  const gone = await followWrite({ start: async () => ({ write: running }), get: t.get, onWrite: (w) => got.push(w.id), active: () => false, ...clock() }).catch((x) => x)
  assert.ok(isStopped(gone))
  assert.deepEqual([t.calls, got], [[], ['w1']])
  // Parti pendant une relecture qui rend l'issue : la saison est rendue (à l'appelant de la confier au prochain panneau), l'échec jeté,
  // et aucun accusé ne part : l'issue n'a pas été montrée, elle doit revenir dans `writes`.
  for (const last of [doneSeason, { ...running, status: 'failed', error: { error: 'provider', status: 502 } }]) {
    let alive = true
    const seen = []
    const get = async () => { alive = false; return { write: last } }
    const r = await followWrite({ start: async () => ({ write: running }), get, seen: (id) => seen.push(id), active: () => alive, ...clock() }).then((v) => v, (x) => x)
    if (last.status === 'done') assert.deepEqual(r, { season, remaining: 4 })
    else assert.deepEqual([r.status, isStopped(r)], [502, false])
    assert.deepEqual(seen, [])
  }
  // Réponse d'une API d'avant ce changement arrivée après le départ : rendue telle quelle.
  assert.deepEqual(await followWrite({ start: async () => ({ season, remaining: 1 }), active: () => false, ...clock() }), { season, remaining: 1 })
})

test('writesOf : les écritures d’un type, de la plus ancienne à la plus récente, terminées d’un côté, en cours de l’autre', () => {
  const list = [
    { id: 'c', name: 'season', status: 'done', startedAt: 30, season },
    { id: 's1', name: 'script', ep: 'ep1', status: 'running', startedAt: 5 },
    { id: 'a', name: 'season', status: 'failed', startedAt: 10, error: { error: 'provider', status: 502 } },
    { id: 'd', name: 'season', status: 'running', startedAt: 40 },
    { id: 'b', name: 'season', status: 'done', startedAt: 20, season },
    null, 'x', { name: 'season', status: 'done' }, { id: '', name: 'season' },
  ]
  const s = writesOf(list, 'season')
  assert.deepEqual([s.finished.map((w) => w.id), s.running?.id], [['a', 'b', 'c'], 'd'])
  assert.deepEqual(writesOf(list, 'script'), { finished: [], running: list[1] })
  // L'écriture déjà suivie par la page est laissée de côté, quel que soit son état.
  assert.deepEqual([writesOf(list, 'season', { skip: 'd' }).running, writesOf(list, 'season', { skip: 'b' }).finished.map((w) => w.id)], [null, ['a', 'c']])
  for (const none of [undefined, null, {}, 'x', []]) assert.deepEqual(writesOf(none, 'season'), { finished: [], running: null })
  assert.deepEqual([isFinished({ status: 'done' }), isFinished({ status: 'failed' }), isFinished({ status: 'running' }), isFinished({ status: 'queued' }), isFinished(null)], [true, true, false, false, false])
})

test('écritures de saison d’une lecture : la plus récente terminée est intégrée une seule fois, les échecs annoncés une fois, celle en cours reprise', () => {
  const failed = (id, startedAt) => ({ id, name: 'season', status: 'failed', startedAt, error: { error: 'provider', status: 502 } })
  const done = (id, startedAt) => ({ id, name: 'season', status: 'done', startedAt, season, remaining: 2 })
  const live = { id: 'w9', name: 'season', status: 'running', startedAt: 90 }
  const script = { id: 's1', name: 'script', ep: 'ep1', status: 'running', startedAt: 95 }
  // Réouverture du projet : une écriture en cours, rien d'autre → elle est reprise.
  assert.deepEqual(seasonPlan([script, live]), { integrate: null, retire: [], failures: [], ack: [], resume: live })
  // Une écriture est déjà suivie ici (demande en route, ou reprise) : pas de second suivi de la même écriture.
  assert.equal(seasonPlan([live], { busy: true }).resume, null)
  assert.equal(seasonPlan([live], { skip: 'w9' }).resume, null)
  // Saison terminée pendant que le projet était fermé : intégrée, accusée.
  assert.deepEqual(seasonPlan([done('w1', 10)]), { integrate: done('w1', 10), retire: [], failures: [], ack: ['w1'], resume: null })
  // Déjà intégrée (accusé de réception perdu, page rechargée) : plus jamais intégrée, l'accusé repart.
  const applied = new Set(['w1'])
  assert.deepEqual(seasonPlan([done('w1', 10)], { applied: (id) => applied.has(id) }), { integrate: null, retire: [], failures: [], ack: ['w1'], resume: null })
  // Celle que cette page suit et vient de recevoir est laissée à son suivi.
  assert.deepEqual(seasonPlan([done('w1', 10)], { skip: 'w1' }), { integrate: null, retire: [], failures: [], ack: [], resume: null })
  // Deux saisons terminées : seule la plus récente est intégrée, l'ancienne est retirée (jamais intégrée), quel que soit l'ordre reçu.
  const two = seasonPlan([done('w3', 30), done('w2', 20), live])
  assert.deepEqual([two.integrate.id, two.retire, two.ack, two.resume], ['w3', ['w2'], ['w2', 'w3'], live])
  // Échecs : annoncés s'ils sont plus récents que la dernière saison réussie, une seule fois ; un échec plus ancien est seulement accusé.
  const mixed = seasonPlan([failed('w5', 50), done('w4', 40), failed('w3', 30)])
  assert.deepEqual([mixed.integrate.id, mixed.failures.map((w) => w.id), mixed.ack], ['w4', ['w5'], ['w3', 'w4', 'w5']])
  const told = new Set(['w5'])
  assert.deepEqual(seasonPlan([failed('w5', 50)], { told: (id) => told.has(id) }), { integrate: null, retire: [], failures: [], ack: ['w5'], resume: null })
  assert.deepEqual(seasonPlan([failed('w5', 50)]).failures, [failed('w5', 50)])
  // Liste absente (API d'avant ce changement, épisodes pas encore lus) : rien.
  for (const none of [undefined, null, []]) assert.deepEqual(seasonPlan(none), { integrate: null, retire: [], failures: [], ack: [], resume: null })
})

test('écritures de script d’une lecture : en cours reprise sur son épisode, terminée seulement accusée (relue une fois si la lecture la précède)', () => {
  const live = { id: 's1', name: 'script', ep: 'ep2', status: 'running', startedAt: 10 }
  const done = { id: 's2', name: 'script', ep: 'ep1', status: 'done', startedAt: 5, episode: { id: 'ep1', script: 'Awa : Oui.', scriptAt: 500 }, script: 'Awa : Oui.', remaining: 3 }
  const failed = { id: 's3', name: 'script', ep: 'ep3', status: 'failed', startedAt: 7, error: { error: 'refused', status: 422, reason: 'trop violent' } }
  const eps = { ep1: { id: 'ep1', script: 'Awa : Oui.', scriptAt: 500 }, ep2: { id: 'ep2', script: '' } }
  const season = { id: 'w1', name: 'season', status: 'running', startedAt: 1 }
  assert.deepEqual(scriptPlan([season, live, done, failed], eps), { reread: [], failures: [failed], ack: ['s2', 's3'], resume: live })
  // Une écriture suivie ici : pas de reprise ; celle-là même : ignorée quel que soit son état.
  assert.equal(scriptPlan([live], eps, { busy: true }).resume, null)
  assert.deepEqual(scriptPlan([live, done], eps, { skip: 's2' }), { reread: [], failures: [], ack: [], resume: live })
  // En cours sans épisode lisible : rien à fermer, rien à suivre.
  assert.equal(scriptPlan([{ ...live, ep: null }], eps).resume, null)
  // Échec déjà annoncé (accusé perdu) : seulement l'accusé.
  assert.deepEqual(scriptPlan([failed], eps, { told: (id) => id === 's3' }), { reread: [], failures: [], ack: ['s3'], resume: null })
  // Lecture partie avant l'enregistrement du script (son `scriptAt` est plus ancien, ou absent) : une relecture, pas encore d'accusé…
  for (const stale of [{ ep1: { id: 'ep1', script: 'ancien', scriptAt: 400 } }, { ep1: { id: 'ep1', script: '' } }, {}, null]) {
    assert.deepEqual(scriptPlan([done], stale), { reread: ['s2'], failures: [], ack: [], resume: null })
    // … une seule : à la relecture, l'accusé part quoi qu'elle rende (script effacé depuis, épisode disparu).
    assert.deepEqual(scriptPlan([done], stale, { reread: (id) => id === 's2' }), { reread: [], failures: [], ack: ['s2'], resume: null })
  }
  // Script modifié depuis l'écriture (plus récent dans la lecture) : la lecture fait foi, seulement l'accusé.
  assert.deepEqual(scriptPlan([done], { ep1: { id: 'ep1', script: 'retouché', scriptAt: 900 } }).ack, ['s2'])
  for (const none of [undefined, null, []]) assert.deepEqual(scriptPlan(none, eps), { reread: [], failures: [], ack: [], resume: null })
})

test('saisons déjà intégrées : retenues en mémoire et dans le stockage (20 au plus), relues d’une page à l’autre', () => {
  const items = new Map()
  const storage = { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => { items.set(k, String(v)) } }
  assert.deepEqual([APPLIED_KEY, APPLIED_MAX], ['qv.writes.applied', 20])
  const page = appliedStore({ storage: () => storage })
  assert.equal(page.has('w1'), false)
  page.add('w1')
  page.add('w1')
  assert.equal(page.has('w1'), true)
  assert.deepEqual(JSON.parse(items.get(APPLIED_KEY)), ['w1'])
  // Page rechargée (autre mémoire, même stockage) : l'écriture est toujours connue, elle ne sera pas intégrée une seconde fois.
  const reloaded = appliedStore({ storage: () => storage })
  assert.equal(reloaded.has('w1'), true)
  // Un autre onglet en ajoute une : vue ici sans rechargement.
  reloaded.add('w2')
  assert.equal(page.has('w2'), true)
  // Les 20 dernières seulement.
  for (let i = 3; i <= 25; i++) page.add(`w${i}`)
  const kept = JSON.parse(items.get(APPLIED_KEY))
  assert.deepEqual([kept.length, kept[0], kept.at(-1)], [20, 'w6', 'w25'])
  assert.deepEqual([page.has('w5'), page.has('w6'), page.has('w25')], [false, true, true])
  // Rien d'autre qu'un id n'est retenu.
  for (const bad of [null, undefined, '', 7, {}]) { page.add(bad); assert.equal(page.has(bad), false) }
  assert.equal(JSON.parse(items.get(APPLIED_KEY)).length, 20)
})

test('saisons déjà intégrées : stockage refusé, plein, abîmé ou absent, la mémoire seule fait le travail', () => {
  const refused = appliedStore({ storage: () => { throw new Error('SecurityError') } })
  refused.add('w1')
  assert.deepEqual([refused.has('w1'), refused.has('w2')], [true, false])
  const full = appliedStore({ storage: () => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }) })
  full.add('w1')
  assert.equal(full.has('w1'), true)
  for (const raw of ['{', '"x"', '{"a":1}', '[1,null,"w9"]']) {
    const broken = appliedStore({ storage: () => ({ getItem: () => raw, setItem: () => {} }) })
    assert.equal(broken.has('w1'), false)
    assert.equal(broken.has('w9'), raw.includes('w9'))
    broken.add('w1')
    assert.equal(broken.has('w1'), true)
  }
  const none = appliedStore({ storage: () => null })
  none.add('w1')
  assert.equal(none.has('w1'), true)
  // Par défaut (sous Node : pas de localStorage) : en mémoire, sans erreur.
  const plain = appliedStore()
  plain.add('w1')
  assert.equal(plain.has('w1'), true)
})
