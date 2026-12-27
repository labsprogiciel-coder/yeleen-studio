import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PODCAST } from '../src/components/project/examples.js'
import {
  MAX_DATA_BYTES, PODCAST_FORMAT, PODCAST_HOSTS, PODCAST_LIMITS, PODCAST_OUTLINE, PODCAST_STUDIOS, PODCAST_SUBTITLES, dataBytes, normalizePodcast, normalizeTitle, text,
  hostImages, hostTiles, podcastStudio, showName, studioThumb, swapHostImages, withHostImages, withoutHost,
} from '../src/lib/podcastData.js'

const EMPTY = {
  concept: '',
  format: { episodes: 12, seconds: 45, sequences: 1, ratio: '16:9' },
  outline: [
    { id: 'the', title: 'Le thé', duration: '5 s' },
    { id: 'sujet', title: 'Le sujet', duration: '25 s' },
    { id: 'question', title: 'La question des auditeurs', duration: '10 s' },
    { id: 'fin', title: 'Le mot de la fin', duration: '5 s' },
  ],
  hosts: [{ id: 'host-1', name: '', voice: '' }, { id: 'host-2', name: '', voice: '' }],
  studio: 'salon',
  subtitles: 'none',
  options: {},
  exports: {},
  season: [],
}

// Le déroulé par défaut du temps des épisodes de plusieurs minutes.
const LONG = ['0:40', '≈ 3 min', '1 min', '30 s'].map((duration, i) => ({ ...PODCAST_OUTLINE[i], duration }))

test('podcast d’avant : un déroulé jamais retouché prend les durées d’aujourd’hui, un déroulé retouché reste', () => {
  assert.deepEqual(normalizePodcast({ outline: LONG }).outline, PODCAST_OUTLINE)
  const mine = [{ ...LONG[0], title: 'Bonjour' }, ...LONG.slice(1)]
  assert.deepEqual(normalizePodcast({ outline: mine }).outline, mine)
})

test('podcast vide : défauts du contrat, libellés et plateaux du podcast d’exemple', () => {
  for (const v of [undefined, null, {}, [], 'x', 42]) assert.deepEqual(normalizePodcast(v), EMPTY)
  assert.deepEqual(PODCAST_OUTLINE.map((o) => [o.title, o.duration]), PODCAST.concept.outline.map((o) => [o.title, o.meta]))
  assert.deepEqual(PODCAST_STUDIOS, PODCAST.studios.map((s) => s.id))
  assert.deepEqual(PODCAST_SUBTITLES, PODCAST.subtitles.options.map((o) => o.id))
  assert.deepEqual(PODCAST_FORMAT, { episodes: [6, 8, 10, 12, 20, 24], seconds: [10, 15, 20, 30, 45], sequences: [1, 2, 4, 6], ratio: ['16:9', '9:16'] })
  // Les défauts ne sont pas partagés : modifier un podcast ne change pas le suivant.
  const a = normalizePodcast()
  a.outline[0].title = 'x'
  a.hosts[0].name = 'y'
  assert.deepEqual(normalizePodcast(), EMPTY)
  assert.equal(PODCAST_HOSTS[0].name, '')
})

test('format : valeurs de la liste seulement (nombre en texte accepté), sinon le défaut', () => {
  assert.deepEqual(normalizePodcast({ format: { episodes: 24, seconds: 20, sequences: 4, ratio: '9:16' } }).format, { episodes: 24, seconds: 20, sequences: 4, ratio: '9:16' })
  assert.equal(normalizePodcast({ format: { sequences: 3 } }).format.sequences, 1) // hors de la liste
  assert.equal(normalizePodcast({ format: { sequences: '6' } }).format.sequences, 6)
  assert.deepEqual(normalizePodcast({ format: { episodes: '6', seconds: '30' } }).format, { episodes: 6, seconds: 30, sequences: 1, ratio: '16:9' })
  assert.deepEqual(normalizePodcast({ format: { episodes: 6, minutes: 20 } }).format, { episodes: 6, seconds: 45, sequences: 1, ratio: '16:9' }) // projet d'avant : en minutes
  assert.deepEqual(normalizePodcast({ format: { episodes: 7, seconds: 4, ratio: '4:3' } }).format, EMPTY.format)
  assert.deepEqual(normalizePodcast({ format: [12] }).format, EMPTY.format)
  // Seuls un nombre ou un texte se convertissent : un tableau ou un booléen ne passe pas pour un nombre.
  assert.deepEqual(normalizePodcast({ format: { episodes: [6], seconds: true } }).format, EMPTY.format)
  assert.deepEqual(normalizePodcast({ format: { episodes: [[20]], seconds: ['30'] } }).format, EMPTY.format)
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

test('saison écrite : 24 épisodes au plus, titre 70 sur une ligne, demande de 5 000 sur plusieurs, identifiants uniques, absente → []', () => {
  for (const v of [undefined, null, 'x', { ep1: {} }]) assert.deepEqual(normalizePodcast({ season: v }).season, [])
  const d = normalizePodcast({ season: [
    { id: 'ep1', title: 'Le prix\n du riz', summary: 'Ligne 1\nligne 2', extra: true }, 'x', null,
    { id: 'ep1', title: 42 }, { title: '😀'.repeat(80), summary: 'é'.repeat(6000) },
    ...Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, title: `T${i}`, summary: `S${i}` })),
  ] })
  assert.equal(d.season.length, PODCAST_LIMITS.season)
  assert.deepEqual(d.season.slice(0, 2), [{ id: 'ep1', title: 'Le prix du riz', summary: 'Ligne 1\nligne 2' }, { id: 'ep2', title: '42', summary: '' }])
  assert.deepEqual([[...d.season[2].title].length, d.season[2].summary.length], [PODCAST_LIMITS.episodeTitle, PODCAST_LIMITS.episodeSummary])
  assert.deepEqual([PODCAST_LIMITS.season, PODCAST_LIMITS.episodeTitle, PODCAST_LIMITS.episodeSummary], [24, 70, 5000])
  assert.deepEqual(normalizePodcast(d), d) // idempotente
})

test('taille : un podcast plein, saison accentuée de 24 épisodes comprise, reste sous MAX_DATA_BYTES', () => {
  const big = normalizePodcast({
    concept: '😀'.repeat(600), outline: Array.from({ length: 8 }, (_, i) => ({ id: `${i}`.repeat(24), title: '😀'.repeat(60), duration: '😀'.repeat(12) })),
    hosts: [{ name: '😀'.repeat(40), voice: '😀'.repeat(40) }, { name: '😀'.repeat(40), voice: '😀'.repeat(40) }],
    season: Array.from({ length: 24 }, (_, i) => ({ id: `ep${i + 1}`, title: 'é'.repeat(70), summary: '😀'.repeat(5000) })),
  })
  assert.equal(MAX_DATA_BYTES, 640 * 1024)
  assert.ok(dataBytes(big) > 400 * 1024 && dataBytes(big) < MAX_DATA_BYTES, String(dataBytes(big)))
})

// Le site et l'API normalisent chacun de leur côté (pas de paquet partagé) : quand l'API est dans le même dépôt, les deux doivent
// rendre exactement la même chose.
const API = fileURLToPath(new URL('../../api/src/productions.js', import.meta.url))
test('même normalisation que l’API (apps/api/src/productions.js)', { skip: !existsSync(API) && 'API absente' }, async () => {
  const server = await import(pathToFileURL(API).href)
  const inputs = [
    undefined, {}, EMPTY,
    { concept: 'a\u0000b\nc', format: { episodes: '20', seconds: 15, ratio: '9:16' }, studio: 'tv', title: 'ignoré' },
    { format: { episodes: [6], seconds: true, ratio: ['9:16'] } },
    { format: { minutes: 5 }, outline: LONG },
    { format: { seconds: 60 }, outline: LONG.slice(1) },
    { outline: [{ id: 'é t', title: 1, duration: null }, { id: 'é t' }, 'x'], hosts: [{ id: '', name: 'Awa', voice: 'grave' }] },
    { hosts: [{ id: 'host-1', image: 'c0ffee:1', name: 'Awa', x: 1 }, { image: 'a b', voice: 2 }] }, { hosts: [{ image: 12 }, { image: 'x'.repeat(81) }] },
    { options: { a: true, b: 'oui', ['c'.repeat(41)]: true }, exports: { youtube: false, mp3: true }, extra: { x: 1 } },
    { concept: '😀'.repeat(700), outline: Array.from({ length: 12 }, (_, i) => ({ id: 'x', title: '😀'.repeat(80), duration: i })) },
    { season: [{ id: 'ep1', title: 'a\nb', summary: 'é'.repeat(300), x: 1 }, null, { id: 'ep1', title: 3 }, ...Array.from({ length: 30 }, () => ({ title: '😀'.repeat(90), summary: 's' }))] },
    { season: 'pas une liste' },
    { subtitles: 'bold' }, { subtitles: 'word' }, { subtitles: ['none'] }, { subtitles: '' },
  ]
  for (const v of inputs) {
    assert.deepEqual(normalizePodcast(v), server.normalizePodcast(v))
    assert.equal(JSON.stringify(normalizePodcast(v)), JSON.stringify(server.normalizePodcast(v))) // à l'octet près (ordre des clés compris)
  }
  assert.deepEqual(server.PODCAST_SUBTITLES, PODCAST_SUBTITLES)
  assert.deepEqual(server.PODCAST_STUDIOS, PODCAST_STUDIOS)
  assert.deepEqual(server.PODCAST_OUTLINE, PODCAST_OUTLINE)
  assert.deepEqual(server.PODCAST_FORMAT, PODCAST_FORMAT)
  assert.equal(server.MAX_DATA_BYTES, MAX_DATA_BYTES)
  assert.deepEqual(server.SEASON_LIMITS, { episodes: PODCAST_LIMITS.season, title: PODCAST_LIMITS.episodeTitle, summary: PODCAST_LIMITS.episodeSummary })
  assert.deepEqual(server.normalizeProduction('podcast', 'Le\nGrin', {}).title, normalizeTitle('Le\nGrin'))
})

test('images des animateurs : posées dans les places libres, nommées, retirées, remplacées par celles du compte', () => {
  const empty = normalizePodcast({})
  assert.deepEqual([hostTiles(empty.hosts), hostImages(empty)], [[], []])
  const d = withHostImages(empty, [{ image: 'a', name: 'Awa' }, { image: 'a', name: 'Awa' }, { image: 'b', name: 'awa' }, { image: 'c', name: 'Trop' }])
  assert.deepEqual(d.hosts, [{ id: 'host-1', name: 'Awa', voice: '', image: 'a' }, { id: 'host-2', name: 'awa 2', voice: '', image: 'b' }])
  assert.deepEqual(normalizePodcast(d), d)
  assert.equal(withHostImages(d, [{ image: 'c', name: 'Trop' }]), d) // plus de place : mêmes données, rien à enregistrer
  assert.deepEqual(hostImages(d), [{ image: 'a', name: 'Awa', ref: 'hosts:host-1' }, { image: 'b', name: 'awa 2', ref: 'hosts:host-2' }])
  assert.deepEqual(swapHostImages(d, [['a', 'compte-1']]).hosts.map((h) => h.image), ['compte-1', 'b'])
  assert.ok(!('image' in swapHostImages(empty, [['a', 'z']]).hosts[0]))
  const one = withoutHost(d, 'host-1')
  assert.deepEqual([hostTiles(one.hosts).map((t) => t.name), hostImages(one).map((x) => x.ref)], [['awa 2'], ['hosts:host-2']])
  assert.deepEqual(withHostImages(one, [{ image: 'c', name: '' }]).hosts[0], { id: 'host-1', name: 'Animateur 1', voice: '', image: 'c' })
  // Émission d'avant : un animateur nommé garde sa place et sa voix ; une voix seule n'en prend pas, et ne reste pas à celui qui arrive.
  const old = normalizePodcast({ hosts: [{ name: 'Koffi', voice: 'grave' }, { voice: 'aiguë' }] })
  assert.deepEqual(withHostImages(old, [{ image: 'c', name: 'Awa' }]).hosts, [{ id: 'host-1', name: 'Koffi', voice: 'grave' }, { id: 'host-2', name: 'Awa', voice: '', image: 'c' }])
})

test('animateurs et émission : tuiles, plateau inconnu, nom affiché', () => {
  const [a, b] = hostTiles([{ id: 'h1', name: ' Awa Diop ', voice: 'posée' }, { id: 'h2', name: '', voice: ' ', image: 'x' }])
  assert.deepEqual([a.name, a.initials], ['Awa Diop', 'AD'])
  assert.deepEqual([b.name, b.initials], ['Animateur 2', '2'])
  assert.equal(podcastStudio('inconnu').id, PODCAST.studios[0].id)
  assert.deepEqual([showName(''), showName(' Le Grin ')], ['Ton émission', 'Le Grin'])
})

test('chaque plateau a sa photo et sa miniature dans public/, et la vignette prend celle du plateau choisi', () => {
  for (const s of PODCAST.studios) {
    for (const src of [s.image, s.mini]) assert.ok(existsSync(new URL(`../public${src}`, import.meta.url)), src)
    assert.ok(studioThumb(s.id).includes(s.mini))
  }
  assert.equal(studioThumb('inconnu'), studioThumb(PODCAST.studios[0].id))
})
