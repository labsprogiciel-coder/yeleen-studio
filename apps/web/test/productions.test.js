import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, api } from '../src/lib/api.js'
import {
  PRODUCTIONS_KEY, episodesAvailable, generateEpisode, listEpisodes, localProductions, normalizeProductionData, productionWrite, saveEpisodeScript,
  seenProductionWrite, writeEpisodeScript,
} from '../src/lib/productions.js'
import { normalizeDrama } from '../src/lib/dramaData.js'
import { normalizePodcast } from '../src/lib/podcastData.js'
import { normalizeFaceless } from '../src/lib/facelessData.js'
import { normalizeConte } from '../src/lib/conteData.js'

/** Faux stockage (localStorage) : un objet { getItem, setItem }, `fail` pour simuler un stockage refusé. */
function fakeStorage() {
  const m = new Map()
  return { m, fail: false, getItem(k) { if (this.fail) throw new Error('denied'); return m.has(k) ? m.get(k) : null }, setItem(k, v) { if (this.fail) throw new Error('denied'); m.set(k, String(v)) } }
}
function setup(opts = {}) {
  let t = 1_000
  let n = 0
  const storage = opts.storage === undefined ? fakeStorage() : opts.storage
  const store = localProductions({ storage, now: () => (t += 10), newId: () => `prod-${++n}`, ...opts })
  return { store, storage }
}
const rejects = (p, status, error) => assert.rejects(p, (e) => e.status === status && e.body.error === error && e.message === error)

test('création : données normalisées, rev 1, gardée dans le stockage local', async () => {
  const { store, storage } = setup()
  const p = await store.create('podcast', { title: 'Le\nGrin', data: { concept: 'Deux amis', format: { episodes: 8 }, inconnu: 1 } })
  assert.deepEqual(Object.keys(p).sort(), ['created_at', 'data', 'id', 'kind', 'rev', 'title', 'updated_at'])
  assert.equal(p.id, 'prod-1')
  assert.equal(p.title, 'LeGrin')
  assert.equal(p.rev, 1)
  assert.equal(p.created_at, p.updated_at)
  assert.deepEqual(p.data, normalizePodcast({ concept: 'Deux amis', format: { episodes: 8 } }))
  assert.deepEqual(await store.get('prod-1'), p)
  assert.equal(JSON.parse(storage.m.get(PRODUCTIONS_KEY)).productions.length, 1)
  // Sans titre ni données : le podcast vide.
  assert.deepEqual((await store.create('podcast')).data, normalizeProductionData('podcast'))
})

test('kind inconnu, introuvable, trop de productions', async () => {
  const { store } = setup({ max: 2 })
  await rejects(store.create('serie'), 400, 'bad_kind')
  await rejects(store.list('serie'), 400, 'bad_kind')
  await rejects(store.get('prod-9'), 404, 'not_found')
  await rejects(store.save('prod-9', { rev: 1 }), 404, 'not_found')
  await rejects(store.remove('prod-9'), 404, 'not_found')
  await store.create('podcast')
  await store.create('podcast')
  await rejects(store.create('podcast'), 409, 'too_many')
})

test('série courte (kind drama) : sa propre forme, listée à part du podcast, enregistrée normalisée', async () => {
  const { store } = setup()
  const pod = await store.create('podcast', { title: 'Le Grin' })
  const dr = await store.create('drama', { title: 'Feu Ami', data: { concept: 'Un mariage', hosts: [{ name: 'x' }], format: { ratio: '16:9' } } })
  assert.equal(dr.kind, 'drama')
  assert.deepEqual(dr.data, normalizeDrama({ concept: 'Un mariage', format: { ratio: '16:9' } }))
  assert.deepEqual((await store.create('drama')).data, normalizeProductionData('drama'))
  assert.deepEqual((await store.list('drama')).map((p) => p.kind), ['drama', 'drama'])
  assert.deepEqual((await store.list('podcast')).map((p) => p.id), [pod.id])
  const saved = await store.save(dr.id, { rev: 1, data: { ...dr.data, studio: 'tv', season: [{ title: 'Le verre' }] } })
  assert.deepEqual([saved.rev, saved.data.studio, saved.data.season], [2, undefined, [{ id: 'ep1', title: 'Le verre', summary: '' }]])
})

test('série faceless (kind faceless) : sa propre forme, listée à part, relue et enregistrée normalisée', async () => {
  const { store } = setup()
  await store.create('drama', { title: 'Feu Ami' })
  const f = await store.create('faceless', { title: 'Empires d’Afrique', data: { concept: 'Les empires', hosts: [{ name: 'x' }], narrator: { name: 'Ibrahim' }, format: { minutes: '5' } } })
  assert.equal(f.kind, 'faceless')
  assert.deepEqual(f.data, normalizeFaceless({ concept: 'Les empires', narrator: { name: 'Ibrahim' }, format: { minutes: 5 } }))
  assert.equal(f.data.format.minutes, 5)
  assert.deepEqual((await store.create('faceless')).data, normalizeProductionData('faceless'))
  assert.deepEqual((await store.list('faceless')).map((p) => p.kind), ['faceless', 'faceless'])
  assert.deepEqual((await store.get(f.id)).data, f.data)
  const saved = await store.save(f.id, { rev: 1, data: { ...f.data, style: 'gravure', cast: [], season: Array.from({ length: 25 }, () => ({ title: 'Mansa Musa' })) } })
  assert.deepEqual([saved.rev, saved.data.style, saved.data.cast, saved.data.season.length, saved.data.season[0]], [2, 'gravure', undefined, 20, { id: 'ep1', title: 'Mansa Musa', summary: '' }])
})

test('conte animé (kind conte) : sa propre forme, listée à part, relue et enregistrée normalisée', async () => {
  const { store } = setup()
  await store.create('faceless', { title: 'Empires d’Afrique' })
  const c = await store.create('conte', { title: 'Contes de la savane', data: { concept: 'Les contes', cast: [{ name: 'x' }], narrator: { name: 'Moussa' }, format: { minutes: '3' }, style: 'peinture' } })
  assert.equal(c.kind, 'conte')
  assert.deepEqual(c.data, normalizeConte({ concept: 'Les contes', narrator: { name: 'Moussa' }, format: { minutes: 3 } }))
  assert.deepEqual([c.data.format, c.data.style], [{ episodes: 10, minutes: 3, seconds: 30, ratio: '16:9' }, 'aquarelle'])
  assert.deepEqual((await store.create('conte')).data, normalizeProductionData('conte'))
  assert.deepEqual((await store.list('conte')).map((p) => p.kind), ['conte', 'conte'])
  assert.deepEqual((await store.list('faceless')).map((p) => p.kind), ['faceless'])
  assert.deepEqual((await store.get(c.id)).data, c.data)
  const saved = await store.save(c.id, { rev: 1, data: { ...c.data, style: 'ombres', format: { minutes: 8 }, season: Array.from({ length: 25 }, () => ({ title: 'Leuk' })) } })
  assert.deepEqual([saved.rev, saved.data.style, saved.data.format.minutes, saved.data.season.length, saved.data.season[0]], [2, 'ombres', 3, 20, { id: 'ep1', title: 'Leuk', summary: '' }])
})

test('liste : les plus récentes d’abord, sans données', async () => {
  const { store } = setup()
  const a = await store.create('podcast', { title: 'A' })
  const b = await store.create('podcast', { title: 'B' })
  await store.save(a.id, { rev: 1, title: 'A2' })
  const list = await store.list('podcast')
  assert.deepEqual(list.map((p) => [p.id, p.title, p.rev]), [[a.id, 'A2', 2], [b.id, 'B', 1]])
  assert.ok(list.every((p) => !('data' in p)))
  assert.deepEqual(await store.list(), list)
})

test('enregistrement : rev + 1, titre ou données seuls, rev manquant refusé', async () => {
  const { store } = setup()
  const p = await store.create('podcast', { title: 'Le Grin' })
  const q = await store.save(p.id, { rev: 1, data: { ...p.data, concept: 'Un thé' } })
  assert.equal(q.rev, 2)
  assert.equal(q.title, 'Le Grin') // titre absent : inchangé
  assert.equal(q.data.concept, 'Un thé')
  assert.ok(q.updated_at > p.updated_at)
  const r = await store.save(p.id, { rev: 2, title: 'Le Grin du soir' })
  assert.equal(r.data.concept, 'Un thé') // données absentes : inchangées
  for (const rev of [undefined, '3', 3.5, null]) await rejects(store.save(p.id, { rev, title: 'x' }), 400, 'bad_request')
})

test('conflit : une version périmée ne remplace rien et reçoit la version courante', async () => {
  const { store, storage } = setup()
  const p = await store.create('podcast', { title: 'Le Grin' })
  // Un autre onglet (même stockage, autre instance) enregistre d'abord.
  const other = localProductions({ storage, now: () => 5_000 })
  await other.save(p.id, { rev: 1, title: 'Ailleurs' })
  await assert.rejects(store.save(p.id, { rev: 1, title: 'Ici' }), (e) => {
    assert.equal(e.status, 409)
    assert.equal(e.body.error, 'conflict')
    assert.equal(e.body.production.title, 'Ailleurs')
    assert.equal(e.body.production.rev, 2)
    return true
  })
  assert.equal((await store.get(p.id)).title, 'Ailleurs')
  assert.equal((await store.save(p.id, { rev: 2, title: 'Ici' })).rev, 3)
})

test('suppression ; les copies rendues sont détachées du stockage', async () => {
  const { store } = setup()
  const p = await store.create('podcast')
  p.data.hosts[0].name = 'modifié à la main'
  assert.equal((await store.get(p.id)).data.hosts[0].name, '')
  assert.equal(await store.remove(p.id), true)
  assert.deepEqual(await store.list('podcast'), [])
})

test('stockage refusé ou abîmé : tout marche en mémoire', async () => {
  const storage = fakeStorage()
  storage.setItem(PRODUCTIONS_KEY, '{abîmé')
  const { store } = setup({ storage })
  assert.deepEqual(await store.list('podcast'), [])
  storage.fail = true
  const p = await store.create('podcast', { title: 'Hors stockage' })
  assert.equal((await store.save(p.id, { rev: 1, title: 'Encore' })).rev, 2)
  assert.equal((await store.list('podcast'))[0].title, 'Encore')
  const { store: none } = setup({ storage: null })
  assert.equal((await none.create('podcast')).rev, 1)
})

test('stockage plein : la mémoire fait foi, l’ancienne version du stockage n’est pas relue', async () => {
  const storage = fakeStorage()
  const { store } = setup({ storage })
  const p = await store.create('podcast', { title: 'A' }) // gardée dans le stockage
  // Le stockage se lit encore mais refuse toute écriture (quota atteint).
  const setItem = storage.setItem
  storage.setItem = () => { throw new Error('quota') }
  assert.equal((await store.save(p.id, { rev: 1, title: 'B' })).rev, 2)
  assert.deepEqual([(await store.get(p.id)).title, (await store.get(p.id)).rev], ['B', 2])
  assert.equal((await store.save(p.id, { rev: 2, title: 'C' })).rev, 3) // pas de conflit avec la version 1 du stockage
  const q = await store.create('podcast', { title: 'D' })
  assert.equal((await store.get(q.id)).title, 'D')
  assert.deepEqual((await store.list('podcast')).map((x) => x.title).sort(), ['C', 'D'])
  // Le stockage accepte de nouveau : la prochaine écriture y remet tout.
  storage.setItem = setItem
  await store.save(p.id, { rev: 3, title: 'E' })
  assert.deepEqual(JSON.parse(storage.m.get(PRODUCTIONS_KEY)).productions.map((x) => x.title), ['E', 'D'])
})

test('écriture locale sans attente : elle est faite avant que la promesse ne se règle (fermeture de la page)', () => {
  const { store, storage } = setup()
  store.create('podcast', { title: 'Vite' })
  assert.equal(JSON.parse(storage.m.get(PRODUCTIONS_KEY)).productions[0].title, 'Vite')
})

/** Faux fetch : note adresse, méthode et corps ; répond `reply(appel)`. */
function fakeFetch(reply) {
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const call = { url: new URL(String(url).replace(/^undefined/, ''), 'http://api'), method: init.method ?? 'GET', body: init.body === undefined ? undefined : JSON.parse(init.body), keepalive: init.keepalive }
    calls.push(call)
    const { status = 200, body = {} } = reply(call)
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }
  return { calls, restore: () => { globalThis.fetch = real } }
}

test('api : routes, méthodes et corps des productions ; conflit rendu avec la version courante', async () => {
  const f = fakeFetch((c) => (c.method === 'PATCH' && c.body.rev === 1 ? { status: 409, body: { error: 'conflict', production: { id: 'p/1', rev: 2 } } } : { body: { ok: true } }))
  try {
    await api.productions('podcast')
    await api.productions()
    await api.createProduction({ kind: 'podcast', title: 'T' })
    await api.production('p/1')
    await api.saveProduction('p/1', { rev: 3, title: 'T', data: {} }, { keepalive: true })
    await api.deleteProduction('p/1')
    assert.deepEqual(f.calls.map((c) => [c.method, c.url.pathname + c.url.search]), [
      ['GET', '/productions?kind=podcast'], ['GET', '/productions'], ['POST', '/productions'], ['GET', '/productions/p%2F1'], ['PATCH', '/productions/p%2F1'], ['DELETE', '/productions/p%2F1'],
    ])
    assert.deepEqual(f.calls[2].body, { kind: 'podcast', title: 'T' })
    assert.deepEqual([f.calls[4].body, f.calls[4].keepalive], [{ rev: 3, title: 'T', data: {} }, true])
    await assert.rejects(api.saveProduction('p/1', { rev: 1 }), (e) => e.status === 409 && e.body.production.rev === 2)
  } finally { f.restore() }
})

test('épisodes sans API (moteur simulé) : rien n’est envoyé, chaque appel refuse avec « unavailable »', async () => {
  const real = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => { calls++; return new Response('{}') }
  try {
    assert.equal(episodesAvailable(), false)
    for (const p of [listEpisodes('p1'), saveEpisodeScript('p1', 'ep1', 'x'), writeEpisodeScript('p1', 'ep1'), generateEpisode('p1', 'ep1', { requestId: 'ep-12345678' }), productionWrite('p1', 'w1'), seenProductionWrite('p1', 'w1')]) {
      await assert.rejects(p, (e) => e instanceof ApiError && e.status === 0 && e.body.error === 'unavailable')
    }
    assert.equal(calls, 0)
  } finally { globalThis.fetch = real }
})
