import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/lib/api.js'
import { localProductions } from '../src/lib/productions.js'
import { PENDING_KEY, contentKey, pendingBackup, productionSaver, shouldRestore } from '../src/lib/productionSaver.js'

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
    create: (kind, init) => call('create', [kind, init], () => server.create(kind, init)),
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
  assert.equal(s.doc().title, 'Titre de l’autre appareil')
  assert.equal(s.state.rev, 2)
  assert.equal(h.queue.length, 0) // rien n'est renvoyé par-dessus
})

test('fermeture pendant un PATCH : un second PATCH keepalive part tout de suite, à la version que le premier produira', async () => {
  const h = harness()
  const p = await h.server.create('podcast', {})
  const s = h.make()
  await s.load()
  s.update(concept('v2'))
  h.tick()
  assert.equal(h.queue.length, 1) // le PATCH de « v2 » est en route (lent)
  s.update(concept('v3 dernière frappe'))
  s.hide() // pagehide
  s.hide() // puis visibilitychange : pas de doublon
  assert.equal(h.queue.length, 2)
  assert.deepEqual([h.calls[1].args[1].rev, h.calls[1].args[1].data.concept, h.calls[1].args[2]], [2, 'v3 dernière frappe', { keepalive: true }])
  assert.ok(h.storage.m.has(PENDING_KEY), 'copie de secours tant que rien n’est confirmé')
  // La page est partie : seules les deux requêtes déjà envoyées arrivent, dans l'ordre.
  await h.release()
  await h.release()
  const stored = await h.server.get(p.id)
  assert.deepEqual([stored.rev, stored.data.concept], [3, 'v3 dernière frappe'])
  // Si la page est restée (onglet seulement caché) : tout est confirmé, plus de copie de secours, aucun envoi de plus.
  assert.equal(h.queue.length, 0)
  assert.equal(s.state.rev, 3)
  assert.equal(h.events.saves.at(-1), 'saved')
  assert.ok(!h.storage.m.has(PENDING_KEY))
})

test('fermeture pendant un PATCH : le secours arrivé avant l’autre prend un 409 sans suite, l’envoi normal le rattrape', async () => {
  const h = harness()
  const p = await h.server.create('podcast', {})
  const s = h.make()
  await s.load()
  s.update(concept('v2'))
  h.tick()
  s.update(concept('v3'))
  s.hide()
  await h.release(undefined, 1) // le secours d'abord : 409 ignoré
  assert.equal(h.events.conflict, 0)
  await h.release() // puis « v2 » : rev 2, et « v3 » repart à la suite
  assert.equal(h.calls.at(-1).args[1].rev, 2)
  await h.release()
  const stored = await h.server.get(p.id)
  assert.deepEqual([stored.rev, stored.data.concept], [3, 'v3'])
  assert.equal(s.doc().data.concept, 'v3')
  assert.equal(h.events.conflict, 0)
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
  assert.equal(h.queue.length, 1) // pas de PATCH de secours possible sans id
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
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(4, 'a')), true) // notre envoi en route est arrivé
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(5, 'a')), false) // écrit ailleurs depuis
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(5, 'b')), false) // déjà enregistré
  assert.equal(shouldRestore(k, { id: 'p1', rev: 3, title: '', data: { concept: 'b' } }, at(3, 'a', 'p2')), false) // une autre production
  assert.equal(shouldRestore(k, { id: null, rev: 0, title: '', data: { concept: 'b' } }, null), true) // brouillon jamais créé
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
