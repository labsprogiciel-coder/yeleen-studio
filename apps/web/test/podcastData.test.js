import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PODCAST } from '../src/components/project/examples.js'
import {
  MAX_DATA_BYTES, PODCAST_FORMAT, PODCAST_HOSTS, PODCAST_OUTLINE, PODCAST_STUDIOS, dataBytes, durationSeconds, namedHosts, normalizePodcast,
  normalizeTitle, podcastChapters, podcastEpisodes, text,
} from '../src/lib/podcastData.js'

const EMPTY = {
  concept: '',
  format: { episodes: 12, minutes: 5, ratio: '16:9' },
  outline: [
    { id: 'the', title: 'Le thé', duration: '0:40' },
    { id: 'sujet', title: 'Le sujet', duration: '≈ 3 min' },
    { id: 'question', title: 'La question des auditeurs', duration: '1 min' },
    { id: 'fin', title: 'Le mot de la fin', duration: '30 s' },
  ],
  hosts: [{ id: 'host-1', name: '', voice: '' }, { id: 'host-2', name: '', voice: '' }],
  studio: 'salon',
  options: {},
  exports: {},
}

test('podcast vide : défauts du contrat, libellés et plateaux du podcast d’exemple', () => {
  for (const v of [undefined, null, {}, [], 'x', 42]) assert.deepEqual(normalizePodcast(v), EMPTY)
  assert.deepEqual(PODCAST_OUTLINE.map((o) => [o.title, o.duration]), PODCAST.concept.outline.map((o) => [o.title, o.meta]))
  assert.deepEqual(PODCAST_STUDIOS, PODCAST.studios.map((s) => s.id))
  assert.deepEqual(PODCAST_FORMAT, { episodes: [6, 8, 10, 12, 20, 24], minutes: [3, 5, 10, 15, 20], ratio: ['16:9', '9:16'] })
  // Les défauts ne sont pas partagés : modifier un podcast ne change pas le suivant.
  const a = normalizePodcast()
  a.outline[0].title = 'x'
  a.hosts[0].name = 'y'
  assert.deepEqual(normalizePodcast(), EMPTY)
  assert.equal(PODCAST_HOSTS[0].name, '')
})

test('format : valeurs de la liste seulement (nombre en texte accepté), sinon le défaut', () => {
  assert.deepEqual(normalizePodcast({ format: { episodes: 24, minutes: 20, ratio: '9:16' } }).format, { episodes: 24, minutes: 20, ratio: '9:16' })
  assert.deepEqual(normalizePodcast({ format: { episodes: '6', minutes: '3' } }).format, { episodes: 6, minutes: 3, ratio: '16:9' })
  assert.deepEqual(normalizePodcast({ format: { episodes: 7, minutes: 4, ratio: '4:3' } }).format, EMPTY.format)
  assert.deepEqual(normalizePodcast({ format: [12] }).format, EMPTY.format)
  // Seuls un nombre ou un texte se convertissent : un tableau ou un booléen ne passe pas pour un nombre.
  assert.deepEqual(normalizePodcast({ format: { episodes: [6], minutes: true } }).format, EMPTY.format)
  assert.deepEqual(normalizePodcast({ format: { episodes: [[20]], minutes: ['3'] } }).format, EMPTY.format)
})

test('textes : longueurs bornées, types forcés, contrôles retirés, jamais rognés ni coupés au milieu d’un emoji', () => {
  const d = normalizePodcast({ concept: `${'a'.repeat(700)}`, studio: 'radio', hosts: [{ name: 'Awa  ', voice: 12 }, { name: { x: 1 } }] })
  assert.equal(d.concept.length, 600)
  assert.equal(d.studio, 'radio')
  assert.deepEqual(d.hosts, [{ id: 'host-1', name: 'Awa  ', voice: '12' }, { id: 'host-2', name: '', voice: '' }])
  assert.equal(normalizePodcast({ concept: 'ligne 1\nligne 2\u0007' }).concept, 'ligne 1\nligne 2')
  assert.equal(normalizeTitle('Le\nGrin'), 'LeGrin')
  assert.equal(normalizeTitle('x'.repeat(90)).length, 80)
  assert.equal(normalizeTitle(null), '')
  assert.equal(text('😀'.repeat(50), 40), '😀'.repeat(40)) // en points de code
  assert.equal(normalizePodcast({ studio: 'plage' }).studio, 'salon')
})

test('déroulé : 8 parties au plus, champs inconnus retirés, identifiants propres et uniques ; liste vide gardée', () => {
  const outline = Array.from({ length: 10 }, (_, i) => ({ id: i < 2 ? 'dup' : `p ${i}!`, title: `T${i}`, duration: 5, extra: true }))
  const d = normalizePodcast({ outline: [...outline.slice(0, 1), 'x', null, ...outline.slice(1)] })
  assert.equal(d.outline.length, 8)
  assert.deepEqual(d.outline.slice(0, 3), [{ id: 'dup', title: 'T0', duration: '5' }, { id: 'o2', title: 'T1', duration: '5' }, { id: 'p2', title: 'T2', duration: '5' }])
  assert.deepEqual(normalizePodcast({ outline: [] }).outline, [])
  assert.equal(normalizePodcast({ outline: [{ id: 'x'.repeat(30), title: 'y'.repeat(70), duration: 'z'.repeat(20) }] }).outline[0].id.length, 24)
})

test('animateurs : exactement deux, ceux en trop retirés, identifiants complétés', () => {
  const d = normalizePodcast({ hosts: [{ id: 'a', name: 'Awa' }, { id: 'a', name: 'Koffi' }, { name: 'Trop' }] })
  assert.deepEqual(d.hosts, [{ id: 'a', name: 'Awa', voice: '' }, { id: 'host-2', name: 'Koffi', voice: '' }])
})

test('options et exports : clés valides, `true` strict, 20 et 10 entrées au plus', () => {
  const opts = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`o${i}`, i % 2 === 0]))
  const d = normalizePodcast({ options: { ...opts, ['k'.repeat(41)]: true, 'a b': true }, exports: { youtube: true, shorts: 'true', mp3: 1 } })
  assert.equal(Object.keys(d.options).length, 20)
  assert.equal(d.options.o0, true)
  assert.equal(d.options.o1, false)
  assert.deepEqual(d.exports, { youtube: true, shorts: false, mp3: false })
  assert.deepEqual(normalizePodcast({ options: [true] }).options, {})
  assert.deepEqual(normalizePodcast({ options: JSON.parse('{"__proto__": true}') }).options, JSON.parse('{"__proto__": true}'))
})

test('taille : un podcast plein reste bien sous 16 Ko', () => {
  const big = normalizePodcast({
    concept: '😀'.repeat(600), outline: Array.from({ length: 8 }, (_, i) => ({ id: `${i}`.repeat(24), title: '😀'.repeat(60), duration: '😀'.repeat(12) })),
    hosts: [{ name: '😀'.repeat(40), voice: '😀'.repeat(40) }, { name: '😀'.repeat(40), voice: '😀'.repeat(40) }],
  })
  assert.ok(dataBytes(big) < MAX_DATA_BYTES, String(dataBytes(big)))
})

test('durées écrites à la main et chapitres déduits du déroulé', () => {
  const cases = { '0:40': 40, '1:02:05': 3725, '≈ 3 min': 180, '1 min': 60, '30 s': 30, '1 min 30': 90, '1h20': 4800, '1,5 min': 90, 3: 180, '0 s': 0, '0 min': 0, '0:00': 0, '0 h 0': 0, '': null, 'bientôt': null, '3 jours': null }
  for (const [v, n] of Object.entries(cases)) assert.equal(durationSeconds(v), n, v)
  assert.deepEqual(podcastChapters(EMPTY.outline), [{ t: 0, label: 'Le thé' }, { t: 40, label: 'Le sujet' }, { t: 220, label: 'La question des auditeurs' }, { t: 280, label: 'Le mot de la fin' }])
  assert.deepEqual(podcastChapters([{ title: ' ', duration: '?' }, { title: 'B', duration: '1 min' }, { title: 'C', duration: '' }]), [{ t: 0, label: 'Partie 1' }, { t: '–', label: 'B' }, { t: '–', label: 'C' }])
  // Une durée nulle se lit : elle ne coupe pas les temps qui suivent.
  assert.deepEqual(podcastChapters([{ title: 'Intro', duration: '0 s' }, { title: 'Sujet', duration: '3 min' }, { title: 'Fin' }]), [{ t: 0, label: 'Intro' }, { t: 0, label: 'Sujet' }, { t: 180, label: 'Fin' }])
})

test('épisodes à écrire : la grille en montre douze au plus, le reste est compté', () => {
  assert.deepEqual(podcastEpisodes({ episodes: 6 }).items.map((e) => [e.id, e.status]), [1, 2, 3, 4, 5, 6].map((n) => [`ep${n}`, 'todo']))
  const e = podcastEpisodes({ episodes: 24 }, 12)
  assert.equal(e.items.length, 12)
  assert.deepEqual([e.total, e.rest], [24, 12])
  assert.equal(podcastEpisodes({ episodes: 7 }).total, 12)
  assert.deepEqual(namedHosts([{ id: 'a', name: ' Awa Diop ' }, { id: 'b', name: '  ' }]), [{ id: 'a', name: 'Awa Diop', initials: 'AD' }])
})

// Le site et l'API normalisent chacun de leur côté (pas de paquet partagé) : quand l'API est dans le même dépôt, les deux doivent
// rendre exactement la même chose.
const API = fileURLToPath(new URL('../../api/src/productions.js', import.meta.url))
test('même normalisation que l’API (apps/api/src/productions.js)', { skip: !existsSync(API) && 'API absente' }, async () => {
  const server = await import(pathToFileURL(API).href)
  const inputs = [
    undefined, {}, EMPTY,
    { concept: 'a\u0000b\nc', format: { episodes: '20', minutes: 15, ratio: '9:16' }, studio: 'tv', title: 'ignoré' },
    { format: { episodes: [6], minutes: true, ratio: ['9:16'] } },
    { outline: [{ id: 'é t', title: 1, duration: null }, { id: 'é t' }, 'x'], hosts: [{ id: '', name: 'Awa', voice: 'grave' }] },
    { options: { a: true, b: 'oui', ['c'.repeat(41)]: true }, exports: { youtube: false, mp3: true }, extra: { x: 1 } },
    { concept: '😀'.repeat(700), outline: Array.from({ length: 12 }, (_, i) => ({ id: 'x', title: '😀'.repeat(80), duration: i })) },
  ]
  for (const v of inputs) assert.deepEqual(normalizePodcast(v), server.normalizePodcast(v))
  assert.deepEqual(server.PODCAST_STUDIOS, PODCAST_STUDIOS)
  assert.deepEqual(server.PODCAST_OUTLINE, PODCAST_OUTLINE)
  assert.deepEqual(server.PODCAST_FORMAT, PODCAST_FORMAT)
  assert.equal(server.MAX_DATA_BYTES, MAX_DATA_BYTES)
  assert.deepEqual(server.normalizeProduction('podcast', 'Le\nGrin', {}).title, normalizeTitle('Le\nGrin'))
})
