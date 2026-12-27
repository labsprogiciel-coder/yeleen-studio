import test from 'node:test'
import assert from 'node:assert/strict'
import { askText, ctaLabel, demandLine, redoSpec, screenBadge, screenFamily, screenItems, screenJobs, shownAgain, sizeBadge } from '../src/lib/toolScreen.js'

const job = (o = {}) => ({ id: 'job-1', key: 'k1', kind: 'image', status: 'COMPLETED', count: 1, cost: 5.4, title: 'Nano Banana Pro', prompt: 'Deux femmes', spec: { live: { kind: 'image', modelId: 'nano', resolution: '1K' } }, ...o })
const file = (i) => ({ id: `a${i}`, origin: { index: i } })

test('famille de l’écran : image, vidéo, photo, sinon l’écran d’avant', () => {
  assert.equal(screenFamily('image'), 'image')
  assert.equal(screenFamily('video-refs'), 'video')
  assert.equal(screenFamily('modify-video'), 'video')
  assert.equal(screenFamily('upscaler', 'image'), 'photo')
  assert.equal(screenFamily('motion-transfer', 'video'), 'video')
  assert.equal(screenFamily('voice-generator', 'audio'), null)
  assert.equal(screenFamily('faceless', undefined), null)
})

test('le bouton dit ce qu’il fait', () => {
  assert.equal(ctaLabel('image'), 'Générer l’image')
  assert.equal(ctaLabel('image', { count: 4 }), 'Générer 4 images')
  assert.equal(ctaLabel('video-refs'), 'Générer la vidéo')
  assert.equal(ctaLabel('video-refs', { task: 'next' }), 'Générer la suite')
  assert.equal(ctaLabel('video-refs', { task: 'edit' }), 'Modifier la vidéo')
  assert.equal(ctaLabel('remove-background'), 'Supprimer l’arrière-plan')
  assert.equal(ctaLabel('inconnu'), 'Générer')
  assert.equal(askText('video-refs', 'next').placeholder, 'Ce qui se passe ensuite.')
})

test('chaque écran montre ses générations', () => {
  const tool = job({ id: 'job-2', spec: { live: { kind: 'tool', modelId: 'upscaler' } } })
  const clip = job({ id: 'job-3', kind: 'video', spec: { live: { kind: 'video' } } })
  const all = [job(), tool, clip]
  assert.deepEqual(screenJobs(all, 'image').map((j) => j.id), ['job-1'])
  assert.deepEqual(screenJobs(all, 'photo', ['upscaler']).map((j) => j.id), ['job-2'])
  assert.deepEqual(screenJobs(all, 'video').map((j) => j.id), ['job-3'])
  assert.deepEqual(screenJobs(all, 'photo', ['remove-background']), [])
})

test('une miniature par image, et la même clé avant et après', () => {
  const run = screenItems([job({ status: 'IN_PROGRESS', count: 3 })], () => [])
  assert.deepEqual(run.map((x) => [x.key, x.state]), [['job-1:0', 'run'], ['job-1:1', 'run'], ['job-1:2', 'run']])
  const done = screenItems([job({ count: 3 })], () => [file(0), file(2)]) // la deuxième a été supprimée
  assert.deepEqual(done.map((x) => [x.key, x.asset.id]), [['job-1:0', 'a0'], ['job-1:2', 'a2']])
  assert.equal(screenItems([job({ status: 'FAILED', count: 4 })], () => []).length, 1)
  assert.equal(screenItems([job()], () => [])[0].asset, null) // prête, fichier pas encore dans la bibliothèque
})

test('lien de l’en-tête', () => {
  assert.equal(screenBadge([]), '')
  assert.equal(screenBadge([{ state: 'ok' }]), '1 prête')
  assert.equal(screenBadge([{ state: 'ok' }, { state: 'ok' }, { state: 'fail' }]), '2 prêtes')
  assert.equal(screenBadge([{ state: 'ok' }, { state: 'run', job: { progress: 20 } }, { state: 'run', job: { progress: 64.8 } }]), '64\u00a0%') // la dernière lancée
  assert.equal(screenBadge([{ state: 'run', job: { progress: 0 } }]), '0\u00a0%')
  assert.equal(screenBadge([{ state: 'fail' }]), 'Voir')
})

test('« Ta demande » en une ligne', () => {
  assert.equal(demandLine(job(), (n) => String(n).replace('.', ',')), 'Nano Banana Pro, 1K, 5,4 cauris. Deux femmes')
  assert.equal(demandLine(job({ title: 'Supprimer l’arrière-plan', prompt: 'Supprimer l’arrière-plan', cost: 1, spec: { live: { kind: 'tool', inputs: {} } } })), 'Supprimer l’arrière-plan, 1 cauris')
})

test('« Refaire » relance une seule image, à son prix', () => {
  const four = job({ spec: { count: 4, cost: 21.6, meta: '4 × 1K · 16:9', live: { kind: 'image', count: 4 } } })
  assert.deepEqual(redoSpec(four, 5.4), { count: 1, cost: 5.4, meta: '1 × 1K · 16:9', live: { kind: 'image', count: 1 } })
  assert.equal(four.spec.count, 4)
  const tool = job({ spec: { count: 2, cost: 3, live: { kind: 'tool' } } })
  assert.equal(redoSpec(tool, 1), tool.spec)
  const one = job()
  assert.equal(redoSpec(one, 5.4), one.spec)
})

test('taille écrite sur une photo agrandie', () => {
  const options = [{ id: '1080p', label: 'HD' }, { id: '2160p', label: '4K' }]
  assert.equal(sizeBadge(job({ spec: { live: { modelId: 'upscaler', inputs: { target: '2160p' } } } }), options), '4K')
  assert.equal(sizeBadge(job({ spec: { live: { modelId: 'upscaler', inputs: {} } } }), options), 'HD')
  assert.equal(sizeBadge(job(), options), '')
})

test('un lot regardé qui échoue reste à l’écran, avec son message', () => {
  const items = [{ key: 'a:0', job: { id: 'a' }, state: 'fail' }, { key: 'b:0', job: { id: 'b' }, state: 'run' }]
  assert.equal(shownAgain(items, 'a:2'), 0)
  assert.equal(shownAgain([{ key: 'a:0', job: { id: 'a' }, state: 'ok' }], 'a:1'), -1) // image supprimée : sa voisine, par sa place
})
