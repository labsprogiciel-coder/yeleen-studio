import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DRAMA } from '../src/components/project/examples.js'
import {
  DRAMA_FORMAT, DRAMA_FORMAT_DEFAULT, DRAMA_LIMITS, DRAMA_SUBTITLES, MAX_DATA_BYTES, castTiles, dataBytes, normalizeDrama, normalizeTitle, setTiles,
  freeId, seriesName,
  dramaImages, nameFromFile, swapImages, withImages,
} from '../src/lib/dramaData.js'
import { PRODUCTION_KINDS, normalizeProductionData } from '../src/lib/productions.js'

const EMPTY = { concept: '', format: { ratio: '9:16', episodes: 30, seconds: 30 }, cast: [], sets: [], subtitles: '', options: {}, exports: {}, season: [] }

/* Normalisation ------------------------------------------------------------------------------------------------------------- */

test('série vide : défauts (9:16, 30 épisodes de 30 s), rien d’inventé', () => {
  for (const v of [undefined, null, 'x', [1], 3]) assert.deepEqual(normalizeDrama(v), EMPTY, String(v))
  assert.deepEqual(DRAMA_FORMAT_DEFAULT, EMPTY.format)
  assert.deepEqual(normalizeProductionData('drama', { concept: 'Awa', hosts: [] }), { ...EMPTY, concept: 'Awa' })
  assert.equal(normalizeProductionData('clip', {}), null)
  assert.deepEqual(PRODUCTION_KINDS, ['podcast', 'drama', 'faceless', 'conte', 'pub'])
  // Les choix de format sont ceux de la maquette ; les sous-titres, ceux de la série d'exemple.
  assert.deepEqual(DRAMA_FORMAT, { ratio: ['9:16', '16:9'], episodes: [6, 10, 20, 30], seconds: [10, 15, 20, 30, 45] })
  assert.deepEqual(DRAMA_SUBTITLES, ['outline', 'bold', 'none'])
  assert.deepEqual(DRAMA.formats.map((f) => f.id).sort(), [...DRAMA_FORMAT.ratio].sort())
})

test('format : choix connus seulement, nombres en texte acceptés', () => {
  assert.deepEqual(normalizeDrama({ format: { ratio: '16:9', episodes: '6', seconds: '20' } }).format, { ratio: '16:9', episodes: 6, seconds: 20 })
  assert.equal(normalizeDrama({ format: { seconds: 90 } }).format.seconds, 45) // projet d'avant : la plus longue
  assert.deepEqual(normalizeDrama({ format: { ratio: '1:1', episodes: 12, seconds: 4, extra: 1 } }).format, EMPTY.format)
  assert.deepEqual(normalizeDrama({ format: [] }).format, EMPTY.format)
  assert.equal(normalizeDrama({ subtitles: 'bold' }).subtitles, 'bold')
  assert.equal(normalizeDrama({ subtitles: 'rose' }).subtitles, '')
})

test('bornes : pitch 600, 12 personnages (nom 40, rôle 50), 6 décors (description 60), cases 20 et 10, identifiants uniques', () => {
  const d = normalizeDrama({
    concept: `${'😀'.repeat(700)}`,
    cast: [{ id: 'awa', name: 'A'.repeat(60), role: 'R'.repeat(80), photo: 'x' }, { id: 'awa' }, 'x', null, ...Array.from({ length: 20 }, (_, i) => ({ name: `P${i}` }))],
    sets: [{ id: 'é t', name: 'Tente', desc: 'D'.repeat(90) }, ...Array.from({ length: 10 }, () => ({ id: 'x' }))],
    options: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`o${i}`, i % 2 === 0])),
    exports: { tiktok: true, reels: 'oui', ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`e${i}`, true])) },
    hosts: [{ name: 'ignoré' }], studio: 'tv',
  })
  assert.deepEqual(Object.keys(d), Object.keys(EMPTY))
  assert.equal([...d.concept].length, DRAMA_LIMITS.concept)
  assert.ok(!/[\ud800-\udbff]$/.test(d.concept))
  assert.equal(d.cast.length, DRAMA_LIMITS.cast)
  assert.deepEqual(d.cast[0], { id: 'awa', name: 'A'.repeat(40), role: 'R'.repeat(50) })
  assert.deepEqual(d.cast[1], { id: 'perso-2', name: '', role: '' })
  assert.equal(new Set(d.cast.map((c) => c.id)).size, 12)
  assert.equal(d.sets.length, DRAMA_LIMITS.sets)
  assert.deepEqual(d.sets[0], { id: 't', name: 'Tente', desc: 'D'.repeat(60) })
  assert.equal(new Set(d.sets.map((s) => s.id)).size, 6)
  assert.equal(Object.keys(d.options).length, 20)
  assert.deepEqual([d.exports.tiktok, d.exports.reels, Object.keys(d.exports).length], [true, false, 10])
  assert.deepEqual(normalizeDrama(d), d) // idempotente
})

test('saison : 30 épisodes au plus, titre 60 sur une ligne, demande de 5 000 sur plusieurs ; pleine, elle tient dans MAX_DATA_BYTES', () => {
  const d = normalizeDrama({ season: [{ id: 'ep1', title: 'Le\nverre', summary: 'a\nb' }, { id: 'ep1', title: 'T'.repeat(90), summary: 'é'.repeat(6000) }, ...Array.from({ length: 40 }, (_, i) => ({ title: `${i}` }))] })
  assert.equal(d.season.length, 30)
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'Leverre', summary: 'a\nb' })
  assert.deepEqual(d.season[1], { id: 'ep2', title: 'T'.repeat(60), summary: 'é'.repeat(5000) })
  assert.equal(new Set(d.season.map((e) => e.id)).size, 30)
  const full = normalizeDrama({
    concept: 'é'.repeat(600),
    cast: Array.from({ length: 12 }, (_, i) => ({ id: `${i}`.padEnd(24, 'c'), name: 'é'.repeat(40), role: 'é'.repeat(50), image: `${i}`.padEnd(80, 'f') })),
    sets: Array.from({ length: 6 }, (_, i) => ({ id: `${i}`.padEnd(24, 's'), name: 'é'.repeat(40), desc: 'é'.repeat(60), image: `${i}`.padEnd(80, 'f') })),
    options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${'o'.repeat(38)}${i}`.slice(-40), true])),
    exports: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${'e'.repeat(38)}${i}`.slice(-40), true])),
    season: Array.from({ length: 30 }, (_, i) => ({ id: `${i}`.padEnd(24, 'p'), title: 'é'.repeat(60), summary: '😀'.repeat(5000) })),
  })
  assert.ok(dataBytes(full) < MAX_DATA_BYTES, String(dataBytes(full)))
})

/* Affichage ---------------------------------------------------------------------------------------------------------------- */

test('casting : initiales sur la couleur du personnage, homonymes départagés, sans nom « Personnage n » ; décors en dégradés', () => {
  const tiles = castTiles(normalizeDrama({ cast: [{ name: 'Karim' }, { name: 'Diop' }, { name: 'Doumbia' }, { name: '  ' }, { name: 'Mama Aïcha' }] }).cast)
  assert.deepEqual(tiles.map((t) => [t.name, t.label, t.initials]), [
    ['Karim', undefined, 'K'], ['Diop', undefined, 'Di'], ['Doumbia', undefined, 'Do'], ['Personnage 4', 'Personnage 4', '?'], ['Mama Aïcha', undefined, 'MA'],
  ])
  assert.deepEqual(tiles.map((t) => t.color), DRAMA.castColors.slice(0, 5).map((c) => c.color))
  const nine = castTiles(Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, name: `N${i}` })))
  assert.equal(nine[8].color, DRAMA.castColors[0].color) // les couleurs reprennent au début
  const sets = setTiles(normalizeDrama({ sets: [{ name: 'Tente' }, { name: '' }] }).sets)
  assert.deepEqual(sets.map((s) => [s.name, s.label, s.initials, s.ink]), [['Tente', undefined, '', '#ffffff'], ['Décor 2', 'Décor 2', '', '#ffffff']])
  assert.deepEqual(sets.map((s) => s.color), DRAMA.setSwatches.slice(0, 2))
})

test('casting : « @nom » (12 px gras) lisible sur chaque couleur de personnage, contraste d’au moins 4,5:1', () => {
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const { color, ink } of DRAMA.castColors) {
    const [hi, lo] = [lum(color), lum(ink)].sort((a, b) => b - a)
    assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `${ink} sur ${color}`)
  }
})

test('série d’exemple « Feu Ami » : quatre étapes, casting de 8, pas de prix', () => {
  assert.equal(DRAMA.project, 'Feu Ami')
  assert.deepEqual(DRAMA.steps.map((s) => s.label), ['Bible', 'Casting', 'Épisodes', 'Montage'])
  assert.equal(DRAMA.cast.length, 8)
  assert.equal(DRAMA.price, null)
  assert.equal(DRAMA.unitsTotal, 30)
})

/* Même normalisation que l'API -------------------------------------------------------------------------------------------- */

// Le site et l'API normalisent chacun de leur côté (pas de paquet partagé) : quand l'API est dans le même dépôt, les deux doivent
// rendre exactement la même chose.
const API = fileURLToPath(new URL('../../api/src/productions.js', import.meta.url))

test('même normalisation que l’API (apps/api/src/productions.js)', { skip: !existsSync(API) && 'API absente' }, async () => {
  const server = await import(pathToFileURL(API).href)
  const inputs = [
    undefined, {}, EMPTY, 'x', [1],
    { concept: 'a\u0000b\nc\td', format: { ratio: '16:9', episodes: '10', seconds: 45 }, subtitles: 'none', title: 'ignoré' },
    { format: { ratio: ['9:16'], episodes: [6], seconds: true } },
    { format: { seconds: 60 } },
    { cast: [{ id: 'é t', name: 1, role: null }, { id: 'é t' }, 'x', ...Array.from({ length: 15 }, () => ({ id: 'x', name: '😀'.repeat(50), role: '😀'.repeat(60) }))] },
    { sets: [{ id: '', name: 'Tente', desc: 'é'.repeat(80), image: 'x' }, ...Array.from({ length: 8 }, () => ({}))] },
    { options: { a: true, b: 'oui', ['c'.repeat(41)]: true }, exports: { tiktok: false, reels: true }, extra: { x: 1 } },
    { concept: '😀'.repeat(700), subtitles: 'constructor' },
    { season: [{ id: 'ep1', title: 'a\nb', summary: 'é'.repeat(300), x: 1 }, null, { id: 'ep1', title: 3 }, ...Array.from({ length: 40 }, () => ({ title: '😀'.repeat(90), summary: 's' }))] },
    { season: 'pas une liste', cast: { a: 1 }, sets: 'x' },
    { format: { sound: false }, cast: [{ name: 'Awa', image: 'a-mjf:1.2' }, { name: 'B', image: 'non valide' }, { image: 7 }], sets: [{ image: 'l-2' }] },
    { format: { sound: 'false' } }, { format: { sound: true } },
  ]
  for (const v of inputs) {
    assert.deepEqual(normalizeDrama(v), server.normalizeDrama(v))
    assert.equal(JSON.stringify(normalizeDrama(v)), JSON.stringify(server.normalizeDrama(v))) // à l'octet près (ordre des clés compris)
  }
  assert.deepEqual(server.DRAMA_FORMAT, DRAMA_FORMAT)
  assert.deepEqual(server.DRAMA_SUBTITLES, DRAMA_SUBTITLES)
  assert.deepEqual(server.DRAMA_CAST, { cast: DRAMA_LIMITS.cast, sets: DRAMA_LIMITS.sets, name: DRAMA_LIMITS.name, role: DRAMA_LIMITS.role, setDesc: DRAMA_LIMITS.setDesc })
  assert.deepEqual(server.DRAMA_SEASON_LIMITS, { episodes: DRAMA_LIMITS.season, title: DRAMA_LIMITS.episodeTitle, summary: DRAMA_LIMITS.episodeSummary })
  assert.equal(server.MAX_DATA_BYTES, MAX_DATA_BYTES)
  assert.deepEqual(server.KINDS, ['podcast', 'drama', 'faceless', 'conte', 'pub'])
  assert.deepEqual(server.KINDS, PRODUCTION_KINDS)
  assert.deepEqual(server.normalizeProduction('drama', 'Feu\nAmi', { concept: 'x' }), { title: normalizeTitle('Feu\nAmi'), data: normalizeProductionData('drama', { concept: 'x' }) })
  assert.equal(normalizeTitle('Feu\nAmi'), 'FeuAmi')
})


test('personnage ajouté : premier identifiant libre ; nom affiché de la série', () => {
  assert.equal(freeId('perso', []), 'perso-1')
  assert.equal(freeId('perso', [{ id: 'perso-2' }]), 'perso-3')
  assert.equal(freeId('decor', [{ id: 'a' }, { id: 'decor-3' }]), 'decor-4')
  assert.deepEqual([seriesName('  '), seriesName(' Feu Ami ')], ['Ta série', 'Feu Ami'])
})

test('son : coupé seulement par `false`, absent sinon (les séries d’avant ne changent pas)', () => {
  assert.equal(normalizeDrama({ format: { sound: false } }).format.sound, false)
  for (const sound of [true, undefined, 0, 'false']) assert.ok(!('sound' in normalizeDrama({ format: { sound } }).format))
})

test('nom tiré du fichier : celui que la personne a donné ; rien pour un nom d’appareil ou une création', () => {
  const names = { 'karim.jpg': 'Karim', 'karim_01.jpg': 'Karim 01', 'mama aïcha.webp': 'Mama aïcha', 'élodie.png': 'Élodie', '@Awa.png': 'Awa', 'Photo de Karim.png': 'Photo de Karim' }
  for (const [fileName, name] of Object.entries(names)) assert.equal(nameFromFile({ fileName }), name)
  for (const fileName of ['IMG_2034.HEIC', 'DSC0012.JPG', 'WhatsApp Image 2026-12-26 at 10.12.33.jpeg', 'Capture d’écran 2026.png', '1.jpg', '20261226_101500.jpg', '3f2a9c1e-11aa-4bcd-9f00-1234567890ab.png', '']) assert.equal(nameFromFile({ fileName }), '', fileName)
  assert.equal(nameFromFile({ source: 'generated', name: 'Nano Banana · 2' }), '')
  assert.equal([...nameFromFile({ fileName: `${'é'.repeat(60)}.png` })].length, 40)
  assert.equal(nameFromFile(null), '')
})

test('images ajoutées : une par personnage ou décor, noms uniques et jamais vides, au plus la place ; même image une fois par liste', () => {
  const d = withImages(normalizeDrama({}), 'cast', [{ image: 'a', name: 'Karim' }, { image: 'b', name: 'karim' }, { image: 'c', name: '' }, { image: 'a', name: 'X' }])
  assert.deepEqual(d.cast, [
    { id: 'perso-1', name: 'Karim', role: '', image: 'a' }, { id: 'perso-2', name: 'karim 2', role: '', image: 'b' }, { id: 'perso-3', name: 'Personnage 1', role: '', image: 'c' },
  ])
  const all = withImages(d, 'sets', Array.from({ length: 9 }, (_, i) => ({ image: i ? `s${i}` : 'a', name: '' })))
  assert.deepEqual(all.sets.map((s) => s.name), ['Décor 1', 'Décor 2', 'Décor 3', 'Décor 4', 'Décor 5', 'Décor 6'])
  assert.deepEqual(normalizeDrama(all), all)
  assert.equal(withImages(d, 'cast', [{ image: 'a', name: '' }]), d) // rien de neuf : mêmes données, rien à enregistrer
  assert.deepEqual(dramaImages({ ...all, sets: [{ id: 'vieux', name: 'Tente', desc: '' }, all.sets[0]] }).map((x) => [x.image, x.ref]), [['a', 'cast:perso-1'], ['b', 'cast:perso-2'], ['c', 'cast:perso-3'], ['a', 'sets:decor-1']])
  const swapped = swapImages(all, [['a', 'compte-1'], ['b', 'b']])
  assert.deepEqual([swapped.cast[0].image, swapped.cast[1].image, swapped.sets[0].image], ['compte-1', 'b', 'compte-1'])
})
