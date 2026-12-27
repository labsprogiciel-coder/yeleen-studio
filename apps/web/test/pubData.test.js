import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { episodeModelsFor } from '@studio/catalog/episodes'
import { PUB_STYLES } from '@studio/catalog/stills'
import { normalizePub, pubName, pubStyle } from '../src/lib/pubData.js'
import { PUB } from '../src/components/project/examples.js'
import { episodeModels, episodeQuote, isAsked, noApiText, settledText, unitName } from '../src/lib/episodeRun.js'
import { filesAccept, filesMax, filesNotice, launchErrorText, requestLine, splitFiles, withRun } from '../src/lib/narratedPanel.js'
import { currentTale, newTale, nextVersion, readyLabel, startTale, taleList, taleName, taleWords, tileTale } from '../src/lib/tales.js'

const BASE = normalizePub()
const happy = episodeModels(null, 'pub')[0]
const image = (id) => ({ id, kind: 'image', name: `${id}.jpg`, asset: { id } })

test('pub neuve : 15 s en vertical, style « Spot classique », aucune version', () => {
  assert.deepEqual(BASE, { format: { seconds: 15, ratio: '9:16' }, style: 'spot', season: [] })
  assert.deepEqual(PUB.styles.map((s) => s.name), ['Spot classique', 'UGC', 'Démonstration', 'Motion design', 'Témoignage', 'Coulisses', 'Storytelling'])
  for (const s of PUB.styles) {
    assert.ok(s.swatch && s.stage && pubStyle(s.id) === s)
    assert.ok(existsSync(new URL(`../public${s.image}`, import.meta.url)), s.image)
  }
  assert.deepEqual([pubStyle('x').id, pubName(''), pubName(' Bissap ')], ['spot', 'Pub', 'Bissap'])
})

test('même normalisation que l’API (apps/api/src/productions.js)', async () => {
  const server = await import('../../api/src/productions.js')
  const cases = [undefined, null, [], 'x', {}, { format: { seconds: 45, ratio: '1:1' }, style: 'rue' }, { format: { seconds: '20', ratio: '4:3' }, style: 'peinture', narrator: { voice: 'x' }, music: 'kora' },
    { season: [{ id: 'a', title: 't'.repeat(90), summary: 'Une\nligne\u0007', files: ['p1', 'p1', '<x>', 3], carried: true, style: 'tele' }, { id: 'a', style: 'peinture', files: [], carried: true }, null, 'x', {}] },
    { season: Array.from({ length: 30 }, (_, i) => ({ id: `v${i}`, summary: 'é'.repeat(6000), files: Array.from({ length: 40 }, (_, k) => `f${k}`) })) }]
  for (const c of cases) assert.equal(JSON.stringify(normalizePub(c)), JSON.stringify(server.normalizePub(c)), JSON.stringify(c)?.slice(0, 80))
  const d = normalizePub(cases[7])
  assert.deepEqual([d.season.length, d.season[0].files, d.season[0].style, 'files' in d.season[1], 'style' in d.season[1]], [3, ['p1'], 'spot', false, false])
  assert.deepEqual([PUB_STYLES, server.PUB_FORMAT.ratio], [PUB.styles.map((s) => s.id), PUB.ratios.map((r) => r.id)])
})

test('styles d’avant : une pub enregistrée garde le plus proche, comme style courant et par version', () => {
  const of = (style) => normalizePub({ style, season: [{ id: 'a', style }] })
  for (const [was, now] of Object.entries({ ugc: 'ugc', tele: 'spot', studio: 'spot', rue: 'ugc', anim: 'motion', demo: 'demo' })) assert.deepEqual([of(was).style, of(was).season[0].style], [now, now], was)
  for (const bad of ['peinture', 'constructor', 3, null]) assert.deepEqual([of(bad).style, 'style' in of(bad).season[0]], ['spot', false], String(bad))
})

test('modèles : ceux qui prennent des photos, sans « Images + voix off » ; 27 cauris pour 15 s avec Happy Wan', () => {
  assert.deepEqual(episodeModels(null, 'pub').map((m) => m.name).sort(), ['Happy Wan', 'Kling 4.5', 'Seedance 2.5'])
  assert.ok(episodeModelsFor('pub').every((m) => m.caps.references.images > 0 && ['9:16', '1:1', '16:9'].every((r) => m.caps.ratios.includes(r))))
  const q = episodeQuote({ kind: 'pub', data: BASE, model: happy, resolution: '480p' })
  assert.deepEqual([happy.id, q.ok, q.seconds, q.parts, q.cost], ['happy-wan', true, 15, 1, 27])
})

test('photos du produit : des images seulement, le reste ne sert pas', () => {
  assert.equal(filesAccept('happy-wan', 15, 'pub'), 'image/*')
  assert.equal(filesAccept('happy-wan', 15, 'faceless'), 'image/*,audio/*')
  assert.deepEqual(['happy-wan', 'kling-4-5', 'seedance-2-5'].map((m) => filesMax(m, 15, 'pub')), [20, 9, 20])
  const files = [image('p1'), { id: 's1', kind: 'audio', name: 'Son.mp3', asset: { id: 's1' } }]
  assert.deepEqual(splitFiles(files, 'happy-wan', 15, 'pub').used.map((f) => f.id), ['p1'])
  const models = episodeModels(null, 'pub')
  const kling = models.find((m) => m.id === 'kling-4-5')
  const notice = (list, model = happy) => filesNotice({ kind: 'pub', files: list, model, models, view: null, data: BASE })
  assert.equal(notice([image('p1')]), '')
  assert.equal(notice(Array.from({ length: 11 }, (_, i) => image(`p${i}`)), kling), 'Kling 4.5 prend 9 photos au plus\u00a0: 2 photos ne serviront pas.')
  assert.equal(notice([{ id: 'x', asset: null, kind: null, name: 'Fichier introuvable' }]), 'Une photo est introuvable\u00a0: elle ne servira pas.')
})

test('versions : A, B, C, quel que soit leur titre ; textes de la pub', () => {
  assert.deepEqual([1, 2, 20].map((n) => unitName('pub', n)), ['Version A', 'Version B', 'Version T'])
  assert.equal(taleName('pub', 'Un titre proposé', 2), 'Version B')
  assert.equal(taleName('faceless', '', 2), 'Vidéo 2')
  const w = taleWords('pub', 2)
  assert.deepEqual([w.ask, w.make, w.preparing, w.readyTitle, w.another, w.fresh, w.keep, w.downloadOld], ['Décris ta pub', 'Générer la pub', 'Ta pub se prépare', 'Ta pub est prête', 'Faire une autre version', 'Nouvelle version', 'Garder la pub actuelle', 'Télécharger la pub actuelle'])
  assert.equal(taleWords('conte').keep, 'Garder l’épisode actuel')
  assert.equal(taleWords('faceless').downloadOld, 'Télécharger la vidéo actuelle')
  assert.equal(settledText({ status: 'failed' }, 2, 'pub'), 'La version B n’a pas abouti.')
  assert.match(settledText({ status: 'ready', video: { url: 'https://x/v.mp4' } }, 1, 'pub'), /^Version A prête\u00a0: elle est dans le lecteur/)
  assert.match(noApiText('pub'), /génération des pubs/)
  assert.equal(launchErrorText('moderation', { kind: 'pub', asked: true }), 'La modération a refusé ta demande. Reformule, puis réessaie. Rien n’a été facturé.')
  assert.equal(requestLine({ text: 'Le bissap de Mariam, bien frais.', style: 'UGC', model: 'Happy Wan', seconds: 15, cost: 27, photos: 3 }), 'Le bissap de Mariam, bien frais. UGC, Happy Wan, 15\u00a0s, 27 cauris, 3 photos')
  // Le texte d'une pub est toujours la demande, même avec des lignes de narrateur : jamais de carte « Le script ».
  assert.equal(isAsked({ kind: 'pub', script: 'Narrateur : le bissap.', ep: { summary: 'Autre chose' }, edited: true }), true)
  assert.equal(isAsked({ kind: 'faceless', script: 'Narrateur : le bissap.', ep: { summary: 'Autre chose' }, edited: true }), false)
})

test('nouvelle version : photos, style et format de celle d’où on vient, demande vide ; rien n’est enregistré si rien ne change', () => {
  const run = { seconds: 15, ratio: '1:1' }
  const byId = { a: { status: 'ready', run, video: { url: 'https://x/a.mp4' } } }
  const listOf = (d) => taleList(d.season, byId, {}, 'pub')
  const data = normalizePub({ style: 'spot', season: [{ id: 'a', summary: 'Le bissap', files: ['p1', 'p2'], style: 'coulisses' }] })
  const tales = listOf(data)
  assert.deepEqual([tales[0].style, readyLabel(tales, 'pub'), readyLabel([], 'pub')], ['coulisses', '1 prête', 'Aucune version prête'])
  const next = newTale(tales, 1000)
  const format = { seconds: 15, ratio: '1:1' }
  const after = normalizePub(nextVersion(data, tales[0], next.id, { format }))
  assert.deepEqual([after.style, after.format], ['coulisses', format])
  assert.deepEqual(after.season[1], { id: next.id, title: '', summary: '', files: ['p1', 'p2'], carried: true, style: 'coulisses' })
  // Des photos seulement reprises : pas commencée, la même est rouverte, avec les photos d'aujourd'hui.
  const two = listOf(after)
  assert.equal(two[1].started, false)
  assert.equal(tileTale(two, two[1], 2000).id, next.id)
  assert.equal(newTale(two, 2000).id, next.id)
  assert.equal(startTale(two, 2000), 'a')
  const swapped = { ...after, season: after.season.map((s) => (s.id === 'a' ? { ...s, files: ['p3'] } : s)) }
  assert.deepEqual(nextVersion(swapped, listOf(swapped)[0], next.id).season[1].files, ['p3'])
  // Photos choisies à la main : une vraie version, jamais remplacée.
  const { carried: _, ...mine } = after.season[1]
  const own = listOf({ ...after, season: [after.season[0], mine] })
  assert.equal(own[1].started, true)
  assert.notEqual(newTale(own, 2000).id, next.id)
  // Rien à reprendre ou rien de changé : les mêmes données.
  assert.equal(nextVersion(after, two[0], next.id, { format }), after)
  assert.equal(nextVersion(BASE, currentTale([], 'x'), 'y'), BASE)
  assert.equal(nextVersion(data, tales[0], 'a'), data)
})

test('cadre d’une version déjà lancée : le carré aussi, pour une pub seulement', () => {
  assert.equal(withRun('pub', BASE, { model: 'happy-wan', seconds: 15, ratio: '1:1' }).format.ratio, '1:1')
  const other = { ...BASE, format: { ...BASE.format, ratio: '16:9' } }
  assert.equal(withRun('faceless', other, { model: 'happy-wan', seconds: 15, ratio: '1:1' }).format.ratio, '16:9')
})
