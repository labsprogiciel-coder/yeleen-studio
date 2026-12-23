import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/lib/api.js'
import {
  APPLIED_KEY, APPLIED_MAX, NEWEST_KEY, WRITE_GIVE_UP, WRITE_POLL, WRITE_POLL_SLOW, WRITE_REPLY_WAIT, WRITE_SLOW_AFTER, ackTitles, appliedStore, awaitedScript,
  followWrite, isFinished, isOutcome, isPending, isStopped, lastOutcomes, newestStore, olderThan, recentIds, refusalCount, refusedWrites, resumeWrite, scriptPlan, seasonArrival,
  seasonPlan, settledWrites, writeError,
  writePollDelay, writeReplyWait, writeResult, writesOf,
} from '../src/lib/aiWrites.js'
import { seasonErrorText } from '../src/lib/seasonWriter.js'
import { scriptErrorText } from '../src/lib/episodeRun.js'

/**
 * Horloge et attente factices : `sleep(ms)` avance l'horloge de `ms` (ou de `jump(ms)` : page gelée) et note chaque attente (`sleeps`).
 * Appelée avec un `signal`, c'est la minuterie d'une relecture (`writeReplyWait`) : le faux serveur répondant tout de suite, elle ne
 * tombe jamais (elle rend la main quand la réponse l'annule), n'avance pas l'horloge et se note à part (`waits`). Les relectures
 * bloquées ont leurs propres horloges, plus bas.
 */
function clock({ jump = (ms) => ms } = {}) {
  let t = 1_000
  const sleeps = []
  const waits = []
  const sleep = async (ms, signal) => {
    if (signal) {
      waits.push(ms)
      await new Promise((resolve) => { signal.addEventListener('abort', resolve, { once: true }) })
      return
    }
    sleeps.push(ms)
    t += jump(ms)
  }
  return { now: () => t, sleep, sleeps, waits }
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
    assert.ok(isOutcome(e)) // l'issue de l'écriture elle-même : close, elle ne sera pas reprise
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
    assert.ok(isOutcome(e)) // le serveur ne la connaît plus : elle n'aboutira pas
  }
  for (const err of [new ApiError(404, { error: 'not_found' }), new ApiError(401, { error: 'unauthorized' }), new ApiError(403, { error: 'account_blocked' })]) {
    const s = server([err, doneSeason])
    assert.equal(await followWrite({ start: async () => ({ write: running }), get: s.get, ...clock() }).catch((x) => x), err)
    assert.equal(s.calls.length, 1)
    // La relecture est refusée, l'écriture n'a rien dit : elle court peut-être encore (session perdue), une liste la fera reprendre.
    assert.equal(isOutcome(err), false)
  }
})

test('issue de l’écriture ou non : seul l’échec dit par le serveur la clôt (pas un refus de la demande, un abandon, un suivi arrêté)', async () => {
  const refused = new ApiError(429, { error: 'busy' })
  assert.equal(isOutcome(await followWrite({ start: async () => { throw refused }, get: async () => ({}), ...clock() }).catch((x) => x)), false)
  const pending = await followWrite({ start: async () => ({ write: running }), get: server([running]).get, ...clock() }).catch((x) => x)
  assert.deepEqual([isPending(pending), isOutcome(pending)], [true, false])
  let on = true
  const stopped = await followWrite({ start: async () => ({ write: running }), get: async () => { on = false; return { write: running } }, active: () => on, ...clock() }).catch((x) => x)
  assert.deepEqual([isStopped(stopped), isOutcome(stopped)], [true, false])
  for (const x of [null, undefined, 'provider', new Error('x'), new ApiError(502, { error: 'provider' })]) assert.equal(isOutcome(x), false)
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
  assert.equal(scriptErrorText(e, { kind: 'faceless' }), 'La préparation prend plus de temps que prévu. Elle continue\u00a0: ta vidéo apparaîtra ici.')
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
  const sleep = async (ms, signal) => { await c.sleep(ms, signal); if (!signal && c.sleeps.length === 3) on = false }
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

test('ackTitles : le titre d’une écriture de script retrouvée terminée est remis avant l’accusé, une fois, jamais après une génération', () => {
  const done = (id, ep, title, extra = {}) => ({ id, name: 'script', ep, status: 'done', startedAt: 5, episode: { id: ep, script: 'x', scriptAt: 500 }, script: 'x', title, ...extra })
  const w1 = done('s1', 'e1', 'Leuk et le puits')
  const eps = { e1: { id: 'e1', script: 'x', scriptAt: 500 } }
  // Terminée pendant que la page ne la suivait pas : scriptPlan ne fait que l'accuser ; son titre part avec.
  const plan = scriptPlan([w1], eps)
  assert.deepEqual(plan.ack, ['s1'])
  assert.deepEqual(ackTitles([w1], plan.ack, { episodes: eps }), [{ ep: 'e1', title: 'Leuk et le puits' }])
  // Déjà remis ici (suivie jusqu'au bout, ou accusé perdu puis relu) : rien.
  assert.deepEqual(ackTitles([w1], ['s1'], { episodes: eps, given: (id) => id === 's1' }), [])
  // Conte déjà généré dans la même lecture : le titre périmerait la vidéo.
  assert.deepEqual(ackTitles([w1], ['s1'], { episodes: { e1: { ...eps.e1, run: { seconds: 30 } } } }), [])
  // Sauf si c'est cette écriture qui a lancé la vidéo (`launch`) : elle est faite avec ce titre. Lancement refusé : la règle d'avant.
  const ran = { episodes: { e1: { ...eps.e1, run: { seconds: 180 } } } }
  assert.deepEqual(ackTitles([done('s1', 'e1', 'Leuk', { launch: { ok: true, cost: 64.9 } })], ['s1'], ran), [{ ep: 'e1', title: 'Leuk', launched: true }])
  assert.deepEqual(ackTitles([done('s1', 'e1', 'Leuk', { launch: { ok: false, error: 'running' } })], ['s1'], ran), [])
  // Sans titre utilisable, en échec, pas accusée (relue d'abord), écriture de saison, épisode illisible : rien.
  const failed = { id: 's2', name: 'script', ep: 'e2', status: 'failed', title: 'T', error: { error: 'provider' } }
  const season = { id: 'w1', name: 'season', status: 'done', title: 'T', ep: 'e1' }
  const noEp = done('s3', null, 'T')
  const list = [done('s4', 'e4', ''), done('s5', 'e5', '   '), done('s6', 'e6'), failed, season, noEp, done('s7', 'e7', 'Pas accusée')]
  assert.deepEqual(ackTitles(list, ['s4', 's5', 's6', 's2', 'w1', 's3'], { episodes: {} }), [])
  // Lecture partie juste avant l'enregistrement : relue d'abord, le titre viendra avec l'accusé suivant.
  const early = scriptPlan([w1], { e1: { id: 'e1', script: '', scriptAt: 100 } })
  assert.deepEqual(early.ack, [])
  assert.deepEqual(ackTitles([w1], early.ack, { episodes: {} }), [])
  for (const none of [undefined, null, []]) assert.deepEqual(ackTitles(none, ['s1']), [])
  assert.deepEqual(ackTitles([w1], null), [])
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

/* Relecture restée sans réponse ------------------------------------------------------------------------------------------------ */

/**
 * Horloge où la minuterie d'une relecture compte : `sleep(ms, signal)` laisse d'abord arriver ce qui était en route (une réponse déjà
 * là, le rejet d'une requête annulée), puis avance l'horloge de `ms` ; la minuterie d'une relecture qui a répondu entre-temps
 * (`signal` annulé) ne fait passer aucun temps. Les attentes entre deux relectures sont notées dans `sleeps`, les minuteries dans
 * `waits` ({ ms, signal }). Un faux `get` qui ne répond pas laisse donc tomber sa minuterie, comme si `ms` s'étaient écoulées.
 */
function stalledClock() {
  let t = 0
  const sleeps = []
  const waits = []
  const sleep = async (ms, signal) => {
    if (signal) waits.push({ ms, signal })
    else sleeps.push(ms)
    await flush()
    if (!signal?.aborted) t += ms
  }
  return { now: () => t, sleep, sleeps, waits }
}

test('relecture sans réponse (requête bloquée) : attendue 15 s au plus, annulée, comptée comme une coupure ; le suivi continue', { timeout: 10_000 }, async () => {
  assert.equal(WRITE_REPLY_WAIT, 15_000)
  // Le temps laissé : 15 s, moins quand l'abandon approche, jamais moins de 4 s (la relecture du réveil d'une page gelée).
  assert.deepEqual(
    [0, 100_000, WRITE_GIVE_UP - 15_000, WRITE_GIVE_UP - 9_000, WRITE_GIVE_UP - 4_000, WRITE_GIVE_UP - 1, WRITE_GIVE_UP + 600_000].map(writeReplyWait),
    [15_000, 15_000, 15_000, 9_000, 4_000, 4_000, 4_000],
  )
  // `get` sait annuler (lib/api.js : la requête rejette `aborted`) : la première relecture reste bloquée, la suivante rend la saison.
  const c = stalledClock()
  const signals = []
  const get = (id, { signal }) => {
    signals.push(signal)
    if (signals.length > 1) return Promise.resolve({ write: doneSeason })
    return new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new ApiError(0, { error: 'aborted' })), { once: true }) })
  }
  const seen = []
  assert.deepEqual(await followWrite({ start: async () => ({ write: running }), get, seen: (id) => seen.push(id), ...c }), { season, remaining: 4 })
  assert.deepEqual([signals.length, signals[0].aborted, seen], [2, true, ['w1']])
  assert.deepEqual([c.sleeps, c.waits.map((w) => w.ms)], [[2_000, 2_000], [15_000, 15_000]])
  // Suivi terminé : aucune minuterie ne reste armée (chacune est rendue dès que la réponse est là, ou tombée).
  assert.ok(c.waits.every((w) => w.signal.aborted))
})

test('relectures toutes bloquées : l’abandon (`write_pending`) tombe à l’heure, sans jamais deux relectures en route', { timeout: 10_000 }, async () => {
  // `get` ne sait pas annuler et ne répond jamais : c'est la même relecture qui est attendue de tour en tour, aucune autre ne part.
  const c = stalledClock()
  let gets = 0
  const e = await followWrite({ start: async () => ({ write: running }), get: () => { gets++; return new Promise(() => {}) }, seen: () => assert.fail('aucun accusé'), ...c }).catch((x) => x)
  assert.ok(isPending(e), String(e?.body?.error))
  assert.equal(gets, 1)
  // À l'heure : pas avant les 6 min, et au plus une attente et un temps de réponse minimal après.
  assert.ok(c.now() >= WRITE_GIVE_UP && c.now() <= WRITE_GIVE_UP + 2 * WRITE_POLL_SLOW, String(c.now()))
  assert.ok(c.waits.every((w) => w.ms <= WRITE_REPLY_WAIT && w.ms >= WRITE_POLL_SLOW))
  assert.ok(c.waits.at(-1).ms < WRITE_REPLY_WAIT) // la dernière ne dépasse pas l'abandon
  // `get` sait annuler : chaque relecture bloquée est annulée et la suivante part, jusqu'au même abandon.
  const d = stalledClock()
  const signals = []
  const stuck = (id, { signal }) => {
    signals.push(signal)
    return new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new ApiError(0, { error: 'aborted' })), { once: true }) })
  }
  assert.ok(isPending(await resumeWrite({ write: running, get: stuck, ...d }).catch((x) => x)))
  assert.ok(signals.length > 15 && signals.every((x) => x.aborted), String(signals.length))
  assert.ok(d.now() >= WRITE_GIVE_UP && d.now() <= WRITE_GIVE_UP + 2 * WRITE_POLL_SLOW, String(d.now()))
})

test('relecture bloquée qui finit par répondre : sa réponse est prise, aucune relecture en double', { timeout: 10_000 }, async () => {
  const c = stalledClock()
  let answer = null
  let gets = 0
  const get = () => { gets++; return new Promise((resolve) => { answer = resolve }) } // ne sait pas annuler
  // Elle répond pendant la troisième attente entre deux relectures.
  const sleep = async (ms, signal) => { await c.sleep(ms, signal); if (!signal && c.sleeps.length === 3) answer({ write: doneSeason }) }
  assert.deepEqual(await followWrite({ start: async () => ({ write: running }), get, now: c.now, sleep }), { season, remaining: 4 })
  assert.deepEqual([gets, c.sleeps.length], [1, 3])
  // Appelant parti pendant qu'une relecture est bloquée : le suivi s'arrête et l'annule.
  let on = true
  const signals = []
  const d = stalledClock()
  const hang = (id, { signal }) => { signals.push(signal); on = false; return new Promise(() => {}) }
  const e = await followWrite({ start: async () => ({ write: running }), get: hang, active: () => on, ...d }).catch((x) => x)
  assert.ok(isStopped(e))
  assert.deepEqual([signals.length, signals[0].aborted], [1, true])
})

test('relecture bornée avec l’horloge de la page : la requête bloquée est annulée à 15 s, la minuterie d’une réponse arrivée est rendue', { timeout: 10_000 }, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const tick = async (ms) => { t.mock.timers.tick(ms); for (let i = 0; i < 5; i++) await flush() }
  const signals = []
  const get = (id, { signal }) => {
    signals.push(signal)
    if (signals.length > 1) return Promise.resolve({ write: doneSeason })
    return new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new ApiError(0, { error: 'aborted' })), { once: true }) })
  }
  let out = null
  let now = 0
  followWrite({ start: async () => ({ write: running }), get, now: () => now }).then((r) => { out = r })
  const step = async (ms) => { now += ms; await tick(ms) }
  await step(0)
  assert.equal(signals.length, 0)
  await step(WRITE_POLL)
  assert.deepEqual([signals.length, signals[0].aborted], [1, false])
  await step(WRITE_REPLY_WAIT - 1)
  assert.equal(signals[0].aborted, false)
  await step(1)
  assert.equal(signals[0].aborted, true)
  await step(WRITE_POLL)
  assert.deepEqual([signals.length, out], [2, { season, remaining: 4 }])
  // La seconde a répondu tout de suite : sa minuterie de 15 s n'attend plus (rien ne retient la page, ni le processus de test).
  t.mock.timers.reset()
})

/* Ordre des saisons, écritures déjà suivies ------------------------------------------------------------------------------------ */

test('saisons d’une lecture, par âge : une écriture plus ancienne que la dernière intégrée ou suivie ici est dépassée (retenue, accusée, ni intégrée ni annoncée)', () => {
  const done = (id, startedAt) => ({ id, name: 'season', status: 'done', startedAt, season, remaining: 2 })
  const failed = (id, startedAt) => ({ id, name: 'season', status: 'failed', startedAt, error: { error: 'provider', status: 502 } })
  // A (réponse de sa demande perdue) s'est terminée sans accusé ; B, demandée ensuite, a été suivie et intégrée ici (`floor` : son âge).
  // La lecture des épisodes qui suit ne liste plus que A : elle ne remplace pas B.
  assert.deepEqual(seasonPlan([done('A', 1_000)], { floor: 2_000 }), { integrate: null, retire: ['A'], failures: [], ack: ['A'], resume: null })
  // Même chose si A a échoué : son échec ne s'annonce pas par-dessus le succès de B.
  assert.deepEqual(seasonPlan([failed('A', 1_000)], { floor: 2_000 }), { integrate: null, retire: [], failures: [], ack: ['A'], resume: null })
  // Du même âge que le repère (l'écriture suivie ici puis abandonnée, `write_pending`, retrouvée terminée) ou plus récente : intégrée.
  assert.equal(seasonPlan([done('B', 2_000)], { floor: 2_000 }).integrate.id, 'B')
  assert.equal(seasonPlan([done('C', 3_000)], { floor: 2_000 }).integrate.id, 'C')
  assert.deepEqual(seasonPlan([failed('B', 2_000)], { floor: 2_000 }).failures.map((w) => w.id), ['B'])
  // Dans une même liste : la plus récente l'emporte si elle n'est pas dépassée ; sinon aucune n'est intégrée.
  const both = seasonPlan([done('A', 1_000), done('C', 3_000)], { floor: 2_000 })
  assert.deepEqual([both.integrate.id, both.retire, both.ack], ['C', ['A'], ['A', 'C']])
  assert.deepEqual(seasonPlan([done('A', 1_000), done('A2', 1_500)], { floor: 2_000 }), { integrate: null, retire: ['A', 'A2'], failures: [], ack: ['A', 'A2'], resume: null })
  // Âge illisible : tenu pour le plus ancien.
  assert.equal(seasonPlan([{ ...done('X'), startedAt: 'hier' }], { floor: 2_000 }).integrate, null)
  // Sans repère (rien d'intégré ni de suivi ici pour cette production) : comme avant.
  assert.equal(seasonPlan([done('A', 1_000)], { floor: null }).integrate.id, 'A')
})

test('saisons d’une lecture après une demande ratée : son échec fait taire un échec plus ancien, pas une saison réussie plus ancienne', () => {
  const done = (id, startedAt) => ({ id, name: 'season', status: 'done', startedAt, season, remaining: 2 })
  const failed = (id, startedAt) => ({ id, name: 'season', status: 'failed', startedAt, error: { error: 'provider', status: 502 } })
  // A (réponse de sa demande perdue) a réussi sans être montrée ; B, demandée ensuite et suivie ici, a échoué (`quiet` : son âge,
  // le repère des saisons intégrées n'a pas bougé). La lecture suivante liste A : elle est intégrée, la demande avait coûté une écriture.
  assert.deepEqual(seasonPlan([done('A', 1_000)], { quiet: 2_000 }), { integrate: done('A', 1_000), retire: [], failures: [], ack: ['A'], resume: null })
  // L'échec d'une demande plus ancienne que B, lui, ne se dit plus ; celui d'une demande plus récente, si.
  assert.deepEqual(seasonPlan([failed('A', 1_000)], { quiet: 2_000 }).failures, [])
  assert.deepEqual(seasonPlan([failed('C', 3_000)], { quiet: 2_000 }).failures.map((w) => w.id), ['C'])
  assert.deepEqual(seasonPlan([failed('B', 2_000)], { quiet: 2_000 }).failures.map((w) => w.id), ['B'])
  // Les deux repères ensemble : le plus récent des deux fait taire les échecs, seul celui des saisons dépasse une saison.
  assert.deepEqual(seasonPlan([failed('A', 1_500)], { floor: 1_000, quiet: 2_000 }).failures, [])
  assert.deepEqual(seasonPlan([failed('A', 1_500)], { floor: 2_000, quiet: 1_000 }).failures, [])
  assert.equal(seasonPlan([done('A', 1_500)], { floor: 1_000, quiet: 2_000 }).integrate.id, 'A')
  // Le repère des issues de la page : en mémoire seulement, jamais abaissé, par production.
  lastOutcomes.raise('p-quiet', 2_000)
  lastOutcomes.raise('p-quiet', 1_000)
  assert.deepEqual([lastOutcomes.get('p-quiet'), lastOutcomes.get('p-autre')], [2_000, null])
})

test('saisons d’une lecture pendant qu’une écriture est suivie ici : la saison listée ne passe pas devant elle, aucun ancien échec n’est dit', () => {
  const done = (id, startedAt) => ({ id, name: 'season', status: 'done', startedAt, season, remaining: 2 })
  const failed = (id, startedAt) => ({ id, name: 'season', status: 'failed', startedAt, error: { error: 'provider', status: 502 } })
  const mine = { id: 'B', name: 'season', status: 'running', startedAt: 2_000 }
  // W0 terminée et jamais vue, listée pendant le suivi de B : proposée à l'intégration (le panneau la pose sans rang, B la remplacera),
  // B elle-même laissée à son suivi, pas de second suivi.
  const plan = seasonPlan([mine, done('W0', 1_000)], { skip: 'B', busy: true })
  assert.deepEqual(plan, { integrate: done('W0', 1_000), retire: [], failures: [], ack: ['W0'], resume: null })
  // L'échec d'une demande plus ancienne ne remplace pas l'annonce de l'attente : seulement accusé.
  assert.deepEqual(seasonPlan([mine, failed('W0', 1_000)], { skip: 'B', busy: true }), { integrate: null, retire: [], failures: [], ack: ['W0'], resume: null })
  // Avant que l'id de B soit connu (demande en route) : rien n'est repris non plus.
  assert.equal(seasonPlan([{ ...mine, id: 'autre' }], { busy: true }).resume, null)
})

test('liste en retard : une écriture déjà suivie ici jusqu’à son issue n’est pas reprise (saison et script)', () => {
  const live = { id: 'w9', name: 'season', status: 'running', startedAt: 90 }
  const settled = (id) => id === 'w9' || id === 's1'
  // La lecture est partie pendant l'écriture (elle la liste « en cours ») et arrive après la fin du suivi.
  assert.equal(seasonPlan([live], { settled }).resume, null)
  assert.equal(seasonPlan([live]).resume, live)
  assert.equal(seasonPlan([{ ...live, id: 'w10' }], { settled }).resume.id, 'w10')
  const script = { id: 's1', name: 'script', ep: 'ep2', status: 'running', startedAt: 10 }
  assert.equal(scriptPlan([script], {}, { settled }).resume, null)
  assert.equal(scriptPlan([script], {}).resume, script)
  assert.equal(scriptPlan([{ ...script, id: 's2' }], {}, { settled }).resume.id, 's2')
  // La mémoire de la page : les derniers ids seulement, rien d'autre qu'un id.
  const ids = recentIds(3)
  for (const id of ['a', 'b', 'c', 'a', 'd', '', null, 7]) ids.add(id)
  assert.deepEqual(['a', 'b', 'c', 'd', '', null].map((id) => ids.has(id)), [true, false, true, true, false, false])
  assert.deepEqual([typeof settledWrites.has, settledWrites.has('jamais-suivie')], ['function', false])
})

test('âge des saisons : plus ancienne seulement avec deux âges lisibles ; refus répétés : la reprise s’arrête au second', () => {
  assert.deepEqual([olderThan(2000, 3000), olderThan(3000, 3000), olderThan(3000, 2000), olderThan('2000', 3000)], [true, false, false, true])
  // Sans âge (API d'avant) ou sans saison déjà intégrée : jamais dépassée.
  for (const [age, newest] of [[null, 3000], [undefined, 3000], ['x', 3000], [2000, null], [2000, undefined], [2000, NaN]]) {
    assert.equal(olderThan(age, newest), false)
  }
  // Un refus (session perdue) : l'écriture est encore reprise ; au second, plus pour cette page. Chaque écriture a son compte.
  const refused = refusalCount()
  const running = { id: 'w1', name: 'season', status: 'running', startedAt: 10 }
  const settled = (id) => refused.spent(id)
  assert.equal(seasonPlan([running], { settled }).resume, running)
  refused.note('w1')
  assert.deepEqual([refused.spent('w1'), seasonPlan([running], { settled }).resume], [false, running])
  refused.note('w1')
  assert.deepEqual([refused.spent('w1'), refused.spent('w2'), seasonPlan([running], { settled }).resume], [true, false, null])
  const script = { id: 'w1', name: 'script', ep: 'ep1', status: 'running', startedAt: 10 }
  assert.deepEqual([scriptPlan([script], {}, { settled }).resume, scriptPlan([{ ...script, id: 'w2' }], {}, { settled }).resume.id], [null, 'w2'])
  // Terminée, elle n'est pas cachée pour autant : la liste l'intègre encore.
  const done = { ...running, status: 'done', season: [{ id: 'e1' }], remaining: 1 }
  assert.equal(seasonPlan([done], { settled }).integrate?.id, 'w1')
  // Rien d'autre qu'un id, et les plus anciens comptes s'effacent.
  const few = refusalCount({ limit: 1, max: 2 })
  for (const id of ['a', 'b', '', null, 7, 'c']) few.note(id)
  assert.deepEqual(['a', 'b', 'c', '', null].map((id) => few.spent(id)), [false, true, true, false, false])
  assert.deepEqual([typeof refusedWrites.note, refusedWrites.spent('jamais-suivie')], ['function', false])
})

test('une saison arrive au panneau : déjà intégrée ici → rien ; panneau démonté → confiée au suivant ; dépassée → jamais ; sinon intégrée', () => {
  const calls = []
  const claim = (ok) => () => { calls.push('claim'); return ok }
  const here = new Set(['w1'])
  const integrated = (id) => here.has(id)
  // Déjà intégrée par ce panneau (la même écriture lui est arrivée par l'autre chemin) : pas une seconde fois, et son rang n'est pas pris.
  assert.equal(seasonArrival({ write: 'w1', integrated, claim: claim(true) }), 'already')
  assert.equal(seasonArrival({ write: 'w1', integrated, alive: false, claim: claim(true) }), 'already')
  assert.deepEqual(calls, [])
  // Panneau démonté : la saison attend le prochain panneau, sans prendre de rang ici.
  assert.equal(seasonArrival({ write: 'w2', integrated, alive: false, claim: claim(true) }), 'later')
  assert.deepEqual(calls, [])
  // Une demande plus récente a déjà été intégrée : dépassée. Sinon : intégrée.
  assert.equal(seasonArrival({ write: 'w2', integrated, claim: claim(false) }), 'passed')
  assert.equal(seasonArrival({ write: 'w2', integrated, claim: claim(true) }), 'apply')
  // Deux onglets suivent la même écriture : ce que l'autre a retenu (stockage partagé) ne compte pas pour l'écriture suivie ici,
  // seul compte ce que ce panneau a intégré ; pour une saison retrouvée (liste, panneau parti), le stockage compte.
  const shared = appliedStore({ storage: () => ({ getItem: () => JSON.stringify(['w3']), setItem: () => {} }) })
  assert.equal(seasonArrival({ write: 'w3', integrated }), 'apply')
  assert.equal(seasonArrival({ write: 'w3', integrated: (id) => shared.has(id) }), 'already')
  // Réponse directe d'une API d'avant les écritures suivies (pas d'id) : seul l'ordre des demandes décide.
  assert.equal(seasonArrival({ integrated: () => true }), 'apply')
  assert.equal(seasonArrival({ write: null, integrated: () => true, claim: claim(false) }), 'passed')
  assert.equal(seasonArrival(), 'apply')
})

test('âge de la dernière saison par production : retenu en mémoire et dans le stockage, jamais abaissé, 20 productions au plus', () => {
  const items = new Map()
  const storage = { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => { items.set(k, String(v)) } }
  assert.equal(NEWEST_KEY, 'qv.writes.newest')
  const page = newestStore({ storage: () => storage })
  assert.equal(page.get('p1'), null)
  page.raise('p1', 2_000)
  page.raise('p1', 1_000) // plus ancienne : le repère ne recule pas
  page.raise('p2', '3000') // l'âge tel que la vue le donne
  assert.deepEqual([page.get('p1'), page.get('p2'), page.get('p3')], [2_000, 3_000, null])
  assert.deepEqual(JSON.parse(items.get(NEWEST_KEY)), [['p1', 2_000], ['p2', 3_000]])
  // Page rechargée : le repère est toujours là ; un autre onglet le relève, vu ici sans rechargement.
  const reloaded = newestStore({ storage: () => storage })
  assert.equal(reloaded.get('p1'), 2_000)
  reloaded.raise('p1', 5_000)
  assert.equal(page.get('p1'), 5_000)
  // Rien sans production ni âge lisible.
  for (const [p, at] of [[null, 1], [undefined, 1], ['', 1], ['p9', null], ['p9', undefined], ['p9', 'hier'], ['p9', NaN]]) page.raise(p, at)
  assert.deepEqual([page.get('p9'), page.get(null), page.get('')], [null, null, null])
  // Les 20 dernières productions seulement.
  for (let i = 10; i < 40; i++) page.raise(`q${i}`, i)
  const kept = JSON.parse(items.get(NEWEST_KEY))
  assert.deepEqual([kept.length, kept[0], kept.at(-1), page.get('p1'), page.get('q39')], [20, ['q20', 20], ['q39', 39], null, 39])
  // Stockage refusé, plein, abîmé ou absent : la mémoire seule.
  const refused = newestStore({ storage: () => { throw new Error('SecurityError') } })
  refused.raise('p1', 7)
  assert.equal(refused.get('p1'), 7)
  const full = newestStore({ storage: () => ({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }) })
  full.raise('p1', 7)
  assert.equal(full.get('p1'), 7)
  for (const raw of ['{', '"x"', '{"a":1}', '[1,null,["p8"],["p7","x"],["p9",9]]']) {
    const broken = newestStore({ storage: () => ({ getItem: () => raw, setItem: () => {} }) })
    assert.deepEqual([broken.get('p1'), broken.get('p7'), broken.get('p8'), broken.get('p9')], [null, null, null, raw.includes('"p9"') ? 9 : null])
  }
  const plain = newestStore()
  plain.raise('p1', 1)
  assert.equal(plain.get('p1'), 1)
})

test('script dont l’écriture est restée sans issue connue : la lecture suivante pose le script de l’IA, attend, ou rend le texte tapé', () => {
  const view = (id, status, more = {}) => ({ id, name: 'script', ep: 'ep1', status, startedAt: 10, ...more })
  const ai = (id, scriptAt, more = {}) => view(id, 'done', { episode: { id: 'ep1', script: 'Script de l’IA.', scriptAt }, script: 'Script de l’IA.', remaining: 7, ...more })
  const failed = view('f1', 'failed', { error: { error: 'provider', status: 502 } })
  // Au clic, la page connaissait le script daté 100 (`base`).
  // La demande est arrivée et l'écriture a fini (script daté 200) : c'est le script de l'IA, quel que soit le texte retenu.
  assert.deepEqual(awaitedScript([ai('s1', 200)], 'ep1', { base: 100, scriptAt: 200 }), { write: ai('s1', 200) })
  // … même si la lecture a précédé son enregistrement.
  assert.deepEqual(awaitedScript([ai('s1', 200)], 'ep1', { base: 100, scriptAt: 100 }), { write: ai('s1', 200) })
  // Quelque chose a été tapé ici depuis (envoi raté hors ligne, ou enregistré pendant que cette lecture était en route) : ce texte est
  // plus récent que la demande, le script de l'IA ne passe pas par-dessus ; le texte tapé redevient envoyable.
  assert.deepEqual(awaitedScript([ai('s1', 200)], 'ep1', { base: 100, scriptAt: 200, touched: true }), { release: true })
  assert.deepEqual(awaitedScript([ai('s1', 200)], 'ep1', { base: 100, scriptAt: 100, touched: true }), { release: true })
  assert.deepEqual(awaitedScript([{ ...ai('s1', 0), episode: { id: 'ep1', script: 'Script de l’IA.' } }], 'ep1', { base: 100, scriptAt: 100, touched: true }), { release: true })
  // … mais une écriture encore en cours est attendue quand même (elle sera reprise : le serveur réécrira le script de toute façon).
  assert.deepEqual(awaitedScript([view('s1', 'running')], 'ep1', { base: 100, scriptAt: 100, touched: true }), { wait: true })
  // Elle court encore : le texte reste retenu, elle sera reprise.
  assert.deepEqual(awaitedScript([view('s1', 'running')], 'ep1', { base: 100, scriptAt: 100 }), { wait: true })
  assert.deepEqual(awaitedScript([ai('s0', 150), view('s1', 'queued', { startedAt: 20 })], 'ep1', { base: 100 }), { wait: true })
  // Échec, ou demande jamais arrivée : rien n'a été réécrit, le texte tapé redevient envoyable (il n'est pas perdu).
  assert.deepEqual(awaitedScript([failed], 'ep1', { base: 100, scriptAt: 100 }), { release: true })
  for (const none of [[], null, undefined]) assert.deepEqual(awaitedScript(none, 'ep1', { base: 100, scriptAt: 100 }), { release: true })
  // Les écritures des autres épisodes, de la saison, ou illisibles ne comptent pas.
  assert.deepEqual(awaitedScript([{ ...ai('s1', 200), ep: 'ep2' }, { ...view('w1', 'running'), name: 'season', ep: null }, null, 'x', { name: 'script', ep: 'ep1' }], 'ep1', { base: 100, scriptAt: 100 }), { release: true })
  // Une écriture terminée AVANT le clic, restée sans accusé de réception : pas celle qu'on attend.
  assert.deepEqual(awaitedScript([ai('s0', 100)], 'ep1', { base: 100, scriptAt: 100 }), { release: true })
  assert.deepEqual(awaitedScript([ai('s0', 90), failed], 'ep1', { base: 100, scriptAt: 100 }), { release: true })
  // Nouvel essai en échec alors que la première demande, restée sans réponse, avait abouti : son script est là.
  assert.deepEqual(awaitedScript([ai('s1', 200), { ...failed, startedAt: 30 }], 'ep1', { base: 100, scriptAt: 200 }), { write: ai('s1', 200) })
  // Plusieurs depuis le clic : la plus récente.
  assert.deepEqual(awaitedScript([ai('s2', 300, { startedAt: 30 }), ai('s1', 200)], 'ep1', { base: 100, scriptAt: 300 }).write.id, 's2')
  // Aucune écriture listée mais le script du serveur a changé depuis le clic (écriture accusée par une autre page) : il est pris,
  // sauf si le champ a changé ici depuis (le texte est alors celui de l'utilisateur).
  assert.deepEqual(awaitedScript([], 'ep1', { base: 100, scriptAt: 200 }), { take: true })
  assert.deepEqual(awaitedScript([], 'ep1', { base: 100, scriptAt: 200, touched: true }), { release: true })
  // Script encore changé après celui de l'IA (enregistré ailleurs, ou d'ici) : celui de l'IA n'est plus celui du serveur.
  assert.deepEqual(awaitedScript([ai('s1', 200)], 'ep1', { base: 100, scriptAt: 250 }), { take: true })
  assert.deepEqual(awaitedScript([ai('s1', 200)], 'ep1', { base: 100, scriptAt: 250, touched: true }), { release: true })
  // Écriture sans date de script lisible : rien ne la dit ancienne, elle est prise.
  const undated = view('s1', 'done', { episode: { id: 'ep1', script: 'x' }, script: 'x' })
  assert.deepEqual(awaitedScript([undated], 'ep1', { base: 100, scriptAt: 100 }), { write: undated })
  // Épisode sans script au clic (aucune date).
  assert.deepEqual(awaitedScript([ai('s1', 200)], 'ep1').write.id, 's1')
  assert.deepEqual(awaitedScript([], 'ep1'), { release: true })
})

test('mémoires du navigateur à plusieurs onglets : l’ordre est celui du stockage partagé, une page restée ouverte ne chasse pas les ajouts récents d’un autre onglet', () => {
  const items = new Map()
  const storage = { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => { items.set(k, String(v)) } }
  // Saisons intégrées : l'onglet A en a noté trois il y a longtemps, l'onglet B vingt depuis.
  const a = appliedStore({ storage: () => storage })
  for (const id of ['a1', 'a2', 'a3']) a.add(id)
  const b = appliedStore({ storage: () => storage })
  const recent = Array.from({ length: 20 }, (_, i) => `b${i + 1}`)
  for (const id of recent) b.add(id)
  assert.deepEqual(JSON.parse(items.get(APPLIED_KEY)), recent)
  assert.deepEqual(recent.map((id) => a.has(id)), recent.map(() => true)) // A les connaît toutes, ses trois anciennes ne passent pas devant
  a.add('a4')
  assert.deepEqual(JSON.parse(items.get(APPLIED_KEY)), [...recent.slice(1), 'a4']) // seule la plus ancienne sort
  assert.equal(appliedStore({ storage: () => storage }).has('b2'), true)
  // Stockage plein (lecture possible, écriture refusée) : ce que la page vient d'ajouter reste le plus récent, pas chassé par la lecture.
  const full = appliedStore({ storage: () => ({ getItem: () => JSON.stringify(recent), setItem: () => { throw new Error('QuotaExceededError') } }) })
  full.add('m1')
  full.add('m2')
  assert.deepEqual([full.has('m1'), full.has('m2'), full.has('b1'), full.has('b2'), full.has('b3')], [true, true, false, false, true])
  // Âge de la dernière saison : même règle, et l'âge le plus récent des deux onglets est gardé.
  const pa = newestStore({ storage: () => storage })
  pa.raise('p0', 1_000)
  const pb = newestStore({ storage: () => storage })
  for (let i = 1; i <= 20; i++) pb.raise(`p${i}`, 2_000 + i)
  assert.equal(JSON.parse(items.get(NEWEST_KEY)).length, 20)
  assert.deepEqual([pa.get('p1'), pa.get('p20')], [2_001, 2_020]) // la vieille production de A ne chasse pas celles de B
  pa.raise('p5', 9_000)
  assert.deepEqual([pb.get('p5'), pb.get('p1'), pb.get('p2')], [9_000, 2_001, 2_002]) // p5 relevée (la plus récente désormais), rien d'autre ne sort
  pb.raise('p5', 8_000)
  assert.equal(pa.get('p5'), 9_000) // jamais abaissé par l'autre onglet
  const shared = JSON.stringify(Array.from({ length: 20 }, (_, i) => [`q${i + 1}`, 100 + i]))
  const pfull = newestStore({ storage: () => ({ getItem: () => shared, setItem: () => { throw new Error('QuotaExceededError') } }) })
  pfull.raise('mine', 5_000)
  pfull.raise('q3', 7_000)
  assert.deepEqual([pfull.get('mine'), pfull.get('q3'), pfull.get('q20'), pfull.get('q1')], [5_000, 7_000, 119, null])
})

test('mémoires du navigateur : la page n’oublie pas ses propres ajouts si le stockage les perd (vidé, ou réécrit par un onglet qui ne les connaissait pas)', () => {
  const items = new Map()
  const storage = { getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => { items.set(k, String(v)) } }
  const full = Array.from({ length: 20 }, (_, i) => `s${i + 1}`)
  // Stockage vidé pendant que deux onglets sont ouverts, puis réécrit par l'autre onglet depuis sa mémoire.
  items.set(APPLIED_KEY, JSON.stringify(full))
  const a = appliedStore({ storage: () => storage })
  const b = appliedStore({ storage: () => storage })
  b.has('s1')
  a.add('x')
  items.delete(APPLIED_KEY)
  b.add('b1')
  assert.equal(JSON.parse(items.get(APPLIED_KEY)).includes('x'), false)
  assert.equal(a.has('x'), true) // la saison que A vient d'intégrer ne lui sera pas reproposée
  assert.equal(a.has('b1'), true)
  // Course entre onglets : A avait lu avant l'ajout de B, et écrit après.
  items.set(APPLIED_KEY, JSON.stringify(full))
  const c = appliedStore({ storage: () => storage })
  c.add('c1')
  items.set(APPLIED_KEY, JSON.stringify([...full.slice(1), 'autre']))
  assert.equal(c.has('c1'), true)
  // Même chose pour l'âge de la dernière saison, jamais abaissé par ce que le stockage rend.
  items.set(NEWEST_KEY, JSON.stringify(Array.from({ length: 20 }, (_, i) => [`q${i + 1}`, 100 + i])))
  const na = newestStore({ storage: () => storage })
  const nb = newestStore({ storage: () => storage })
  nb.get('q1')
  na.raise('mine', 9_000)
  items.delete(NEWEST_KEY)
  nb.raise('other', 50)
  assert.equal(na.get('mine'), 9_000)
  items.set(NEWEST_KEY, JSON.stringify([['mine', 4_000]])) // un onglet plus ancien a réécrit un âge plus bas
  assert.equal(na.get('mine'), 9_000)
  items.set(NEWEST_KEY, JSON.stringify([['mine', 9_500]]))
  assert.equal(na.get('mine'), 9_500)
})

