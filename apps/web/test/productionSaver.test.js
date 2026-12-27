import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError, api, keepaliveOf } from '../src/lib/api.js'
import { localProductions } from '../src/lib/productions.js'
import { PENDING_KEY, contentKey, pendingBackup, productionSaver, shouldRestore } from '../src/lib/productionSaver.js'
import { applySeason, seasonInbox } from '../src/lib/seasonWriter.js'

/*
 * Moteur d'enregistrement (lib/productionSaver.js) contre un faux serveur : le repli local de lib/productions.js (mêmes règles que
 * l'API : rev, 409 conflict avec la version courante). Chaque requête attend qu'on la libère (`release`), dans l'ordre d'arrivée ou
 * non ; `lose` : la requête est appliquée côté serveur mais sa réponse se perd (coupure réseau après l'écriture).
 */
function harness({ storage = memStorage() } = {}) {
  let n = 0
  const server = localProductions({ storage: null, newId: () => `prod-${++n}` })
  const queue = []
  const calls = []
  const h = { gone: false } // `gone` : la page est fermée, ses nouvelles requêtes ne partent plus
  const call = (name, args, run) => (h.gone ? new Promise(() => {}) : new Promise((resolve, reject) => {
    calls.push({ name, args })
    queue.push({ name, args, go: async ({ lose = false, fail = false } = {}) => {
      if (fail) return reject(new ApiError(0, { error: 'unreachable' })) // jamais arrivée
      try {
        const out = await run()
        if (lose) reject(new ApiError(0, { error: 'unreachable' }))
        else resolve(out)
      } catch (e) { reject(e) }
    } })
  }))
  const ops = {
    list: (kind) => server.list(kind),
    get: (id) => server.get(id),
    create: (kind, init, opts) => call('create', [kind, init, opts], () => server.create(kind, init)),
    save: (id, patch, opts) => call('save', [id, patch, opts], () => server.save(id, patch)),
  }
  const timers = { pending: new Set(), setTimeout(fn) { const t = { fn }; this.pending.add(t); return t }, clearTimeout(t) { this.pending.delete(t) } }
  const tick = () => { for (const t of [...timers.pending]) { timers.pending.delete(t); t.fn() } }
  const events = { conflict: 0, saves: [] }
  const make = () => productionSaver('podcast', {
    ops, timers, backup: pendingBackup(storage), delay: 10,
    on: { save: (st, err) => events.saves.push(err ? `${st}:${err}` : st), conflict: () => { events.conflict++ } },
  })
  // Libère la requête `i` de la file (par défaut la plus ancienne) et laisse les suites s'exécuter.
  const release = async (opts, i = 0) => { const [q] = queue.splice(i, 1); await q.go(opts); await settle() }
  return Object.assign(h, { server, ops, queue, calls, tick, events, make, release, storage })
}
const settle = () => new Promise((r) => setTimeout(r, 0))
function memStorage() {
  const m = new Map()
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: (k) => { m.delete(k) } }
}
const concept = (v) => (doc) => ({ ...doc, data: { ...doc.data, concept: v } })

test('réponse perdue : le 409 qui suit est reconnu comme notre écriture, rien de ce qui a été tapé après n’est perdu', async () => {
  const h = harness()
  const first = await h.server.create('podcast', { title: 'Le Grin' }) // rev 1
  await h.server.save(first.id, { rev: 1, title: 'Le Grin' }) // rev 2
  const s = h.make()
  await s.load()
  assert.equal(s.state.rev, 2)

  s.update(concept('Premier jet'))
  h.tick()
  await h.release({ lose: true }) // appliqué (rev 3), réponse perdue
  assert.equal((await h.server.get(first.id)).rev, 3)
  assert.equal(h.events.saves.at(-1), 'error:unreachable')
  assert.equal(s.state.rev, 2)

  s.update(concept('Premier jet, puis une longue suite écrite après la coupure'))
  h.tick()
  assert.deepEqual(h.calls.at(-1).args[1].rev, 2)
  await h.release() // 409 : la version stockée est « Premier jet », que l'on a envoyé nous-mêmes
  assert.equal(h.events.conflict, 0)
  assert.equal(s.doc().data.concept, 'Premier jet, puis une longue suite écrite après la coupure')
  assert.equal(h.calls.at(-1).args[1].rev, 3) // renvoyé aussitôt à la bonne version
  await h.release()
  const stored = await h.server.get(first.id)
  assert.deepEqual([stored.rev, stored.data.concept], [4, 'Premier jet, puis une longue suite écrite après la coupure'])
  assert.equal(h.events.saves.at(-1), 'saved')
  assert.equal(s.state.saved, s.state.seq)
})

test('vrai conflit (autre appareil) : la version du serveur remplace l’écran et le conflit est annoncé', async () => {
  const h = harness()
  const p = await h.server.create('podcast', { title: 'Le Grin' })
  const s = h.make()
  await s.load()
  await h.server.save(p.id, { rev: 1, title: 'Titre de l’autre appareil' })
  s.update((d) => ({ ...d, title: 'Mon titre' }))
  h.tick()
  await h.release()
  assert.equal(h.events.conflict, 1)
  assert.equal(s.state.conflicts, 1) // une action payante demandée avant ne part pas (useEpisodes.js)
  assert.equal(s.doc().title, 'Titre de l’autre appareil')
  assert.equal(s.state.rev, 2)
  assert.equal(h.queue.length, 0) // rien n'est renvoyé par-dessus
})

test('fermeture pendant un PATCH : pas de second PATCH à une version prédite ; la dernière frappe suit, ou la page suivante la reprend', async () => {
  const h = harness()
  const p = await h.server.create('podcast', {})
  const s = h.make()
  await s.load()
  s.update(concept('v2'))
  h.tick()
  assert.equal(h.queue.length, 1) // le PATCH de « v2 » est en route (lent)
  s.update(concept('v3 dernière frappe'))
  s.hide() // pagehide
  s.hide() // puis visibilitychange
  assert.equal(h.queue.length, 1) // rien d'autre ne part tant que « v2 » n'a pas de réponse
  const backup = JSON.parse(h.storage.m.get(PENDING_KEY)).podcast
  assert.deepEqual([backup.rev, backup.data.concept, backup.sent], [1, 'v3 dernière frappe', [contentKey('podcast', '', { concept: 'v2' })]])

  // Page restée (onglet seulement caché) : « v3 » part à la suite de « v2 », tout est confirmé, plus de copie de secours.
  await h.release()
  assert.equal(h.calls.at(-1).args[1].rev, 2)
  await h.release()
  const stored = await h.server.get(p.id)
  assert.deepEqual([stored.rev, stored.data.concept], [3, 'v3 dernière frappe'])
  assert.equal(h.events.saves.at(-1), 'saved')
  assert.ok(!h.storage.m.has(PENDING_KEY))
})

test('fermeture pendant un PATCH : « v2 » arrive après le départ de la page, la page suivante reprend « v3 » par-dessus', async () => {
  const h = harness()
  const p = await h.server.create('podcast', {})
  const s = h.make()
  await s.load()
  s.update(concept('v2'))
  h.tick()
  s.update(concept('v3'))
  s.hide()
  h.gone = true
  await h.release({ lose: true }) // « v2 » écrit (rev 2), la page est partie
  h.gone = false
  const again = h.make()
  await again.load()
  assert.equal(again.doc().data.concept, 'v3') // rev 2 = notre envoi en route (son contenu est dans la copie)
  h.tick()
  assert.equal(h.calls.at(-1).args[1].rev, 2)
  await h.release()
  const stored = await h.server.get(p.id)
  assert.deepEqual([stored.rev, stored.data.concept], [3, 'v3'])
  assert.equal(h.events.conflict, 0)
})

test('écriture d’ailleurs avant notre PATCH, onglet caché avec une frappe en attente : rien n’écrase l’autre version', async () => {
  const h = harness()
  const p = await h.server.create('podcast', {})
  const s = h.make()
  await s.load()
  await h.server.save(p.id, { rev: 1, data: { concept: 'autre appareil' } }) // rev 2
  s.update(concept('v-a'))
  h.tick()
  s.update(concept('v-b'))
  s.hide() // visibilitychange
  assert.equal(h.queue.length, 1) // pas de PATCH de secours citant rev 2
  assert.ok(h.storage.m.has(PENDING_KEY))
  await h.release() // 409 : vrai conflit
  assert.equal(h.events.conflict, 1)
  assert.equal(h.queue.length, 0)
  const stored = await h.server.get(p.id)
  assert.deepEqual([stored.rev, stored.data.concept], [2, 'autre appareil'])
  assert.deepEqual([s.doc().data.concept, s.state.rev], ['autre appareil', 2])
  assert.ok(!h.storage.m.has(PENDING_KEY), 'la copie de secours perd avec l’écran : elle n’écrasera pas l’autre version plus tard')
})

test('écriture d’ailleurs à rev + 1 puis page fermée : la copie de secours n’est pas reprise par-dessus', async () => {
  const h = harness()
  const p = await h.server.create('podcast', {})
  const s = h.make()
  await s.load()
  s.update(concept('à moi'))
  h.tick() // PATCH rev 1 en route
  await h.server.save(p.id, { rev: 1, data: { concept: 'autre appareil' } }) // rev 2, d'ailleurs, avant lui
  s.hide()
  assert.equal(JSON.parse(h.storage.m.get(PENDING_KEY)).podcast.rev, 1)
  // La page est partie avant la réponse (le PATCH prend un 409 côté serveur, sans effet).
  const again = h.make()
  await again.load()
  assert.equal(again.doc().data.concept, 'autre appareil')
  h.tick()
  await settle()
  assert.equal(h.queue.length, 1) // seulement le PATCH de l'ancienne page, jamais libéré
  const stored = await h.server.get(p.id)
  assert.deepEqual([stored.rev, stored.data.concept], [2, 'autre appareil'])
  assert.ok(!h.storage.m.has(PENDING_KEY))
})

test('démontage hors ligne : la modification non enregistrée est gardée en copie de secours et reprise au montage suivant', async () => {
  const h = harness()
  const p = await h.server.create('podcast', { data: { concept: 'serveur' } })
  const s = h.make()
  await s.load()
  s.update(concept('non enregistré'))
  s.stop() // retour aux outils : l'envoi part, sans plus de pagehide pour ce moteur
  assert.ok(h.storage.m.has(PENDING_KEY))
  await h.release({ fail: true })
  assert.equal(JSON.parse(h.storage.m.get(PENDING_KEY)).podcast.data.concept, 'non enregistré')
  const again = h.make()
  await again.load()
  assert.equal(again.doc().data.concept, 'non enregistré')
  h.tick()
  await h.release()
  assert.deepEqual([(await h.server.get(p.id)).data.concept, h.storage.m.has(PENDING_KEY)], ['non enregistré', false])

  // Démontage dont l'envoi réussit : plus de copie.
  again.update(concept('puis confirmé'))
  again.stop()
  await h.release()
  assert.ok(!h.storage.m.has(PENDING_KEY))
})

test('fermeture pendant la création : la copie de secours est reprise au chargement suivant et enregistrée', async () => {
  const h = harness()
  const s = h.make()
  await s.load()
  assert.equal(h.events.saves.at(-1), 'new')
  s.update(concept('début'))
  h.tick() // POST en route
  s.update(concept('début et la suite'))
  s.hide()
  assert.equal(h.queue.length, 1) // la suite attend la réponse de la création
  h.gone = true
  await h.release({ lose: true }) // la création arrive, la page est déjà partie
  const backup = JSON.parse(h.storage.m.get(PENDING_KEY)).podcast
  assert.deepEqual([backup.id, backup.rev, backup.data.concept], [null, 0, 'début et la suite'])

  // Page suivante.
  h.gone = false
  const again = h.make()
  await again.load()
  assert.equal(again.doc().data.concept, 'début et la suite')
  assert.equal(h.events.saves.at(-1), 'pending')
  h.tick()
  await h.release()
  const [only] = await h.server.list('podcast')
  const stored = await h.server.get(only.id)
  assert.deepEqual([stored.rev, stored.data.concept], [2, 'début et la suite'])
  assert.ok(!h.storage.m.has(PENDING_KEY))
  assert.equal((await h.server.list('podcast')).length, 1)
})

test('copie de secours : oubliée si le serveur a bougé ailleurs depuis, ou s’il a déjà le même contenu', async () => {
  const k = 'podcast'
  const at = (rev, concept, id = 'p1') => ({ id, rev, title: '', data: { concept } })
  assert.equal(shouldRestore(k, null, at(1, 'a')), false)
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(3, 'a')), true) // rien n'est arrivé
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' }, sent: [contentKey(k, '', { concept: 'a' })] }, at(4, 'a')), true) // notre envoi en route est arrivé
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' }, sent: [contentKey(k, '', { concept: 'z' })] }, at(4, 'a')), false) // rev + 1 d'ailleurs
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(4, 'a')), false) // rien ne prouve que c'est le nôtre
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(5, 'a')), false) // écrit ailleurs depuis
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(5, 'b')), false) // déjà enregistré
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(3, 'a', 'p2')), false) // une autre production
  assert.equal(shouldRestore(k, { id: null, rev: 0, title: '', data: { concept: 'b' } }, null), true) // brouillon jamais créé
  assert.equal(shouldRestore(k, { id: null, rev: 0, title: '', data: { concept: 'b' }, sent: [contentKey(k, '', { concept: 'a' })] }, at(1, 'a')), true) // créée par nous, réponse perdue
  assert.equal(shouldRestore(k, { id: null, rev: 0, title: '', data: { concept: 'b' } }, at(1, 'a')), 'new') // créée ailleurs : à part
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, null), false) // supprimée depuis
  // Empreinte après normalisation : champs inconnus et défauts ne font pas de différence.
  assert.equal(contentKey(k, 'T', { concept: 'x', bidule: 1 }), contentKey(k, 'T', { concept: 'x', format: { episodes: 12 } }))

  const h = harness()
  const p = await h.server.create('podcast', { data: { concept: 'a' } })
  await h.server.save(p.id, { rev: 1, data: { concept: 'autre appareil' } })
  await h.server.save(p.id, { rev: 2, data: { concept: 'autre appareil, encore' } })
  h.storage.setItem(PENDING_KEY, JSON.stringify({ podcast: { id: p.id, rev: 1, title: '', data: { concept: 'vieux brouillon' } } }))
  const s = h.make()
  await s.load()
  assert.equal(s.doc().data.concept, 'autre appareil, encore')
  assert.equal(h.events.saves.at(-1), 'saved')
  assert.ok(!h.storage.m.has(PENDING_KEY))
})

test('copie de secours : stockage refusé ou abîmé, rien ne casse', async () => {
  const denied = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } }
  const b = pendingBackup(denied)
  b.keep('podcast', { id: null, rev: 0, title: '', data: {} })
  assert.equal(b.read('podcast'), null)
  b.drop('podcast')
  const broken = memStorage()
  broken.setItem(PENDING_KEY, '{pas du json')
  assert.equal(pendingBackup(broken).read('podcast'), null)
  broken.setItem(PENDING_KEY, JSON.stringify({ podcast: { rev: 'x' } }))
  assert.equal(pendingBackup(broken).read('podcast'), null)
  assert.equal(pendingBackup(null).read('podcast'), null)
})

test('supprimée ailleurs : recréée une fois ; panne : pas de nouvel essai tout seul', async () => {
  const h = harness()
  const p = await h.server.create('podcast', {})
  const s = h.make()
  await s.load()
  await h.server.remove(p.id)
  s.update(concept('après suppression'))
  h.tick()
  await h.release() // 404
  assert.equal(h.calls.at(-1).name, 'create')
  await h.release()
  assert.equal((await h.server.list('podcast')).length, 1)
  assert.notEqual(s.state.id, p.id)

  s.update(concept('hors ligne'))
  h.tick()
  await h.release({ fail: true })
  assert.equal(h.events.saves.at(-1), 'error:unreachable')
  h.tick()
  await settle()
  assert.equal(h.queue.length, 0) // aucun nouvel essai tout seul
  s.update(concept('hors ligne, puis de retour'))
  h.tick()
  await h.release()
  assert.equal((await h.server.get(s.state.id)).data.concept, 'hors ligne, puis de retour')
})

test('création sans réponse : la suivante retrouve la production créée au lieu d’en faire une seconde', async () => {
  const h = harness()
  const s = h.make()
  await s.load()
  s.update(concept('premier'))
  h.tick()
  await h.release({ lose: true }) // créée, réponse perdue
  assert.equal(h.events.saves.at(-1), 'error:unreachable')
  s.update(concept('premier, puis second'))
  h.tick()
  await settle()
  assert.equal(h.calls.at(-1).name, 'save') // reprise de la production trouvée, pas de nouvelle création
  await h.release()
  const list = await h.server.list('podcast')
  assert.equal(list.length, 1)
  assert.deepEqual([(await h.server.get(list[0].id)).data.concept, s.state.rev], ['premier, puis second', 2])
})

test('brouillon de la page précédente alors qu’une autre production a été créée ailleurs : repris à part, l’autre est intacte', async () => {
  const h = harness()
  const other = await h.server.create('podcast', { data: { concept: 'autre appareil' } })
  h.storage.setItem(PENDING_KEY, JSON.stringify({ podcast: { id: null, rev: 0, title: '', data: { concept: 'mon brouillon' }, sent: [] } }))
  const s = h.make()
  await s.load()
  assert.deepEqual([s.doc().data.concept, s.state.id], ['mon brouillon', null])
  h.tick()
  assert.equal(h.calls.at(-1).name, 'create')
  await h.release()
  assert.equal((await h.server.list('podcast')).length, 2)
  assert.deepEqual([(await h.server.get(other.id)).data.concept, (await h.server.get(other.id)).rev], ['autre appareil', 1])
  assert.equal((await h.server.get(s.state.id)).data.concept, 'mon brouillon')
})

test('création sans réponse puis longue frappe hors ligne : au retour du réseau, la production créée est retrouvée (pas de doublon)', async () => {
  const h = harness()
  const s = h.make()
  await s.load()
  s.update(concept('premier'))
  h.tick()
  await h.release({ lose: true }) // créée, réponse perdue
  const list = h.ops.list
  h.ops.list = async () => { throw new ApiError(0, { error: 'unreachable' }) } // hors ligne
  for (let i = 0; i < 12; i++) { // plus de pauses que de contenus gardés dans `sent`
    s.update(concept(`hors ligne ${i}`))
    h.tick()
    await settle()
    assert.equal(h.events.saves.at(-1), 'error:unreachable')
  }
  assert.equal(h.queue.length, 0)
  h.ops.list = list
  s.update(concept('de retour'))
  h.tick()
  await settle()
  assert.equal(h.calls.at(-1).name, 'save')
  await h.release()
  const all = await h.server.list('podcast')
  assert.equal(all.length, 1)
  assert.equal((await h.server.get(all[0].id)).data.concept, 'de retour')
})

test('envoi de fermeture : keepalive jusqu’à 60 Ko, envoi ordinaire au-delà (refusé par les navigateurs)', () => {
  assert.deepEqual(keepaliveOf('x'.repeat(60_000), true), { keepalive: true })
  assert.deepEqual(keepaliveOf('é'.repeat(30_001), true), {})
  assert.deepEqual(keepaliveOf('x', false), {})
})

test('nouvelle production fermée avant la réponse : la création part en keepalive, jusqu’à fetch', async () => {
  const h = harness()
  const s = h.make()
  await s.load()
  s.update(concept('vite'))
  s.hide()
  assert.deepEqual([h.calls[0].name, h.calls[0].args[2]], ['create', { keepalive: true }])

  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => { calls.push(init); return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }) }
  try {
    await api.createProduction({ kind: 'podcast' }, { keepalive: true })
    await api.createProduction({ kind: 'podcast' })
  } finally { globalThis.fetch = real }
  assert.deepEqual(calls.map((c) => [c.method, c.keepalive]), [['POST', true], ['POST', undefined]])
})

test('sync : enregistre ce qui attend (création, puis la frappe arrivée pendant l’envoi) et rend l’id ; panne : null', async () => {
  const h = harness()
  const s = h.make()
  await s.load()
  assert.equal(await s.sync(), null) // rien à enregistrer, aucune production : pas d'id
  s.update(concept('Deux amis parlent d’argent'))
  const done = s.sync()
  await settle()
  assert.equal(h.calls.at(-1).name, 'create') // parti tout de suite, sans attendre le délai
  await h.release()
  assert.equal(await done, 'prod-1')

  s.update(concept('Premier jet'))
  h.tick()
  await settle()
  s.update(concept('Premier jet, puis la suite')) // tapé pendant l'envoi : part à la suite, sync attend les deux
  const later = s.sync()
  await h.release()
  await h.release()
  assert.equal(await later, 'prod-1')
  assert.equal((await h.server.get('prod-1')).data.concept, 'Premier jet, puis la suite')

  s.update(concept('hors ligne'))
  const lost = s.sync()
  await settle()
  await h.release({ fail: true })
  assert.equal(await lost, null)
})

test('saison reçue après le départ du panneau : confiée au panneau rouvert, ni perdue ni en conflit avec ses modifications', async () => {
  const h = harness()
  const p = await h.server.create('podcast', { title: 'Le Grin' }) // rev 1
  const a = h.make()
  await a.load()
  a.stop() // retour aux outils pendant l'écriture : la sauvegarde A est arrêtée
  const b = h.make() // podcast rouvert : nouvelle sauvegarde B
  await b.load()
  b.update((doc) => ({ ...doc, title: 'Nouveau nom' }))
  h.tick()
  await h.release() // rev 2
  // La réponse de l'écriture arrive : pas appliquée à A (orpheline), mais confiée au panneau ouvert (PodcastEditor.jsx).
  const inbox = seasonInbox()
  const season = [{ id: 'ep1', title: 'Le prix du riz', summary: 'Awa et Koffi parlent du marché.' }]
  inbox.put(p.id, { season, remaining: 4 })
  const late = inbox.take(b.state.id)
  b.update((doc) => ({ ...doc, data: applySeason(doc.data, late.season) }))
  h.tick()
  await h.release()
  const stored = await h.server.get(p.id)
  assert.equal(stored.rev, 3)
  assert.equal(stored.title, 'Nouveau nom')
  assert.deepEqual(stored.data.season, season)
  assert.equal(h.events.conflict, 0)
  assert.equal(a.state.seq, 0) // rien n'est passé par A
})
