import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { DRAMA } from '../src/components/project/examples.js'
import {
  DRAMA_FORMAT, DRAMA_FORMAT_DEFAULT, DRAMA_LIMITS, DRAMA_SUBTITLES, MAX_DATA_BYTES, PROMPT_FROM_BIBLE, castTiles, citedText, dataBytes,
  dramaEpisodePrompt, dramaEpisodes, dramaExports, dramaFinishes, dramaFormat, dramaMentions, dramaPromptEmpty, dramaSpecs, dramaStartStep,
  dramaSubtitles, dramaTodoText, fichesLabel, isTall, normalizeDrama, normalizeTitle, secondsLabel, setTiles,
} from '../src/lib/dramaData.js'
import { PRODUCTION_KINDS, normalizeProductionData } from '../src/lib/productions.js'
import { mentionParts } from '../src/lib/projectKit.js'

const EMPTY = { concept: '', format: { ratio: '9:16', episodes: 30, seconds: 60 }, cast: [], sets: [], subtitles: '', options: {}, exports: {}, season: [] }

/* Normalisation ------------------------------------------------------------------------------------------------------------- */

test('série vide : défauts (9:16, 30 épisodes d’une minute), rien d’inventé', () => {
  for (const v of [undefined, null, 'x', [1], 3]) assert.deepEqual(normalizeDrama(v), EMPTY, String(v))
  assert.deepEqual(DRAMA_FORMAT_DEFAULT, EMPTY.format)
  assert.deepEqual(normalizeProductionData('drama', { concept: 'Awa', hosts: [] }), { ...EMPTY, concept: 'Awa' })
  assert.equal(normalizeProductionData('clip', {}), null)
  assert.deepEqual(PRODUCTION_KINDS, ['podcast', 'drama', 'faceless', 'conte'])
  // Les choix de format sont ceux de la maquette ; les sous-titres, ceux de la série d'exemple.
  assert.deepEqual(DRAMA_FORMAT, { ratio: ['9:16', '16:9'], episodes: [6, 10, 20, 30], seconds: [30, 45, 60, 90] })
  assert.deepEqual(DRAMA_SUBTITLES, ['outline', 'bold', 'none'])
  assert.deepEqual(DRAMA.formats.map((f) => f.id).sort(), [...DRAMA_FORMAT.ratio].sort())
})

test('format : choix connus seulement, nombres en texte acceptés', () => {
  assert.deepEqual(normalizeDrama({ format: { ratio: '16:9', episodes: '6', seconds: '90' } }).format, { ratio: '16:9', episodes: 6, seconds: 90 })
  assert.deepEqual(normalizeDrama({ format: { ratio: '1:1', episodes: 12, seconds: 61, extra: 1 } }).format, EMPTY.format)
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

test('saison : 30 épisodes au plus, titre 60 et résumé 200 sur une ligne ; pleine, elle tient dans MAX_DATA_BYTES', () => {
  const d = normalizeDrama({ season: [{ id: 'ep1', title: 'Le\nverre', summary: 'a\nb' }, { id: 'ep1', title: 'T'.repeat(90), summary: 'é'.repeat(250) }, ...Array.from({ length: 40 }, (_, i) => ({ title: `${i}` }))] })
  assert.equal(d.season.length, 30)
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'Leverre', summary: 'ab' })
  assert.deepEqual(d.season[1], { id: 'ep2', title: 'T'.repeat(60), summary: 'é'.repeat(200) })
  assert.equal(new Set(d.season.map((e) => e.id)).size, 30)
  const full = normalizeDrama({
    concept: 'é'.repeat(600),
    cast: Array.from({ length: 12 }, (_, i) => ({ id: `${i}`.padEnd(24, 'c'), name: 'é'.repeat(40), role: 'é'.repeat(50) })),
    sets: Array.from({ length: 6 }, (_, i) => ({ id: `${i}`.padEnd(24, 's'), name: 'é'.repeat(40), desc: 'é'.repeat(60) })),
    options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${'o'.repeat(38)}${i}`.slice(-40), true])),
    exports: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${'e'.repeat(38)}${i}`.slice(-40), true])),
    season: Array.from({ length: 30 }, (_, i) => ({ id: `${i}`.padEnd(24, 'p'), title: 'é'.repeat(60), summary: 'é'.repeat(200) })),
  })
  assert.ok(dataBytes(full) < MAX_DATA_BYTES, String(dataBytes(full)))
})

/* Affichage ---------------------------------------------------------------------------------------------------------------- */

test('format affiché : cadre, libellés, épisodes de la saison et note de ce qui reste à écrire', () => {
  assert.equal(dramaFormat('16:9').label, 'Épisodes · 16:9')
  assert.equal(dramaFormat('9:16').label, 'Short drama · 9:16')
  assert.equal(dramaFormat('4:3').id, '9:16')
  assert.deepEqual([isTall('9:16'), isTall('16:9'), isTall(undefined)], [true, false, true])
  assert.equal(secondsLabel(60), '≈\u00a060\u00a0s') // insécables : « ≈ 60 s » reste sur une ligne
  const eps = dramaEpisodes({ episodes: 30 }, 6, [{ id: 'ep1', title: 'Le verre de trop', summary: 'Karim boit.' }, { id: 'ep2', title: '', summary: '' }])
  assert.deepEqual(eps.items.map((e) => [e.id, e.title, e.status]), [
    ['ep1', 'Le verre de trop', 'written'], ['ep2', 'Épisode 2', 'written'],
    ['ep3', 'Suite à venir', 'todo'], ['ep4', 'Suite à venir', 'todo'], ['ep5', 'Suite à venir', 'todo'], ['ep6', 'Suite à venir', 'todo'],
  ])
  assert.deepEqual([eps.total, eps.written, eps.rest, eps.meta, eps.more], [30, 2, 24, '2 écrits · 28 à écrire', '+ 24 épisodes à écrire'])
  assert.equal(dramaEpisodes({ episodes: 7 }).total, 30) // nombre inconnu : le défaut
  // Avec le nombre d'épisodes générés : « N prêt(s) sur 30 », comme la maquette (épisode au masculin).
  assert.deepEqual([0, 1, 2].map((ready) => dramaEpisodes({ episodes: 30 }, 6, [], { ready }).meta), ['0 prêt sur 30', '1 prêt sur 30', '2 prêts sur 30'])
  assert.equal(dramaEpisodes({ episodes: 6 }, 6, [], { ready: 1 }).meta, '1 prêt sur 6')
  assert.equal(dramaEpisodes({ episodes: 6 }, 6).more ?? null, null)
  assert.equal(dramaTodoText(6, 30), 'Épisodes 7 à 30 : à écrire dans la Bible')
  assert.equal(dramaTodoText(29, 30), 'Épisode 30 : à écrire dans la Bible')
  assert.equal(dramaTodoText(30, 30), null)
  assert.equal(dramaTodoText(10, 6), null)
})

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
  assert.deepEqual([fichesLabel(8), fichesLabel(1), fichesLabel(0)], ['Créer les 8 fiches', 'Créer la fiche', 'Créer les fiches'])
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

test('prompt d’un épisode écrit : genre et cadre, titre, résumé, personnages et décors en mentions, règles du 9:16, durée', () => {
  const data = normalizeDrama({
    format: { seconds: 45 },
    cast: [{ name: 'Karim', role: 'Le chef' }, { name: 'Mama Aïcha', role: 'la tante' }, { name: '' , role: 'ignoré' }],
    sets: [{ name: 'Tente', desc: 'Mariage, guirlandes' }],
    season: [{ title: 'Le verre de trop', summary: 'Karim boit le verre' }, { title: '', summary: '' }],
  })
  assert.equal(dramaEpisodePrompt(data, 0),
    'Short drama, vertical 9:16, gros plans. Épisode 1\u00a0: «\u00a0Le verre de trop\u00a0». Karim boit le verre. '
    + 'Personnages\u00a0: @Karim (le chef), @Mama-Aïcha (la tante). Décors\u00a0: @Tente (mariage, guirlandes). '
    + 'Accroche dans les 3 premières secondes, cliffhanger à la fin. Durée ≈\u00a045\u00a0s.')
  assert.equal(dramaEpisodePrompt({ ...data, format: { ...data.format, ratio: '16:9' } }, 1),
    'Série, cinéma 16:9. Épisode 2. Personnages\u00a0: @Karim (le chef), @Mama-Aïcha (la tante). Décors\u00a0: @Tente (mariage, guirlandes). Durée ≈\u00a045\u00a0s.')
  for (const i of [2, -1, 0.5, '0', undefined]) assert.equal(dramaEpisodePrompt(data, i), '')
  // Résumé saisi avec des espaces ordinaires : guillemets et « : » ne se séparent pas de leur mot en fin de ligne.
  assert.match(dramaEpisodePrompt(normalizeDrama({ season: [{ title: 'L’Ordre', summary: 'Il appelle : « Qu’aucun ne revienne. »' }] }), 0),
    /Il appelle\u00a0: «\u00a0Qu’aucun ne revienne\.\u00a0»/)
  assert.equal(dramaEpisodePrompt(undefined, 0), '')
  // Mentions surlignées : personnages et décors nommés seulement.
  const known = dramaMentions(data)
  assert.deepEqual(known, ['Karim', 'Mama-Aïcha', 'Tente'])
  assert.deepEqual(mentionParts(dramaEpisodePrompt(data, 0), known).filter((p) => p.mention).map((p) => p.text), ['@Karim', '@Mama-Aïcha', '@Tente'])
  assert.equal(citedText(dramaEpisodePrompt(data, 0), known), '3 personnages et décors cités')
  assert.equal(citedText('Avec @Karim et @Karim.', known), '1 personnage ou décor cité')
  assert.equal(citedText('Personne.', known), 'Aucun personnage ni décor cité')
  assert.equal(PROMPT_FROM_BIBLE, 'Écrit par l’IA à partir de la Bible')
  assert.equal(dramaPromptEmpty(), 'Pas encore de prompt. Écris la saison dans la Bible. Le prompt est écrit avec l’épisode.')
  assert.equal(dramaPromptEmpty(' Awa fuit la fête '), 'Pas encore de prompt. Idée\u00a0: Awa fuit la fête. Le prompt est écrit avec l’épisode.')
})

test('montage : sous-titres du cadre par défaut, ouverture et fin (rappel désactivé à l’épisode 1), exports du cadre', () => {
  assert.deepEqual([dramaSubtitles(normalizeDrama()), dramaSubtitles({ format: { ratio: '16:9' } }), dramaSubtitles({ subtitles: 'bold' })], ['outline', 'none', 'bold'])
  const first = dramaFinishes(normalizeDrama(), { index: 0, name: ' Feu Ami ' })
  assert.deepEqual(first.map((f) => [f.id, f.checked, Boolean(f.disabled)]), [['title', true, false], ['recap', false, true], ['end', true, false], ['logo', false, false]])
  assert.equal(first[0].label, 'Titre « Feu Ami » en ouverture')
  assert.equal(first[1].hint, 'Dès l’épisode 2')
  assert.ok(first[3].pro)
  const later = dramaFinishes({ options: { recap: false, end: false, logo: true } }, { index: 3 })
  assert.deepEqual(later.map((f) => [f.id, f.checked, Boolean(f.disabled), f.hint]), [['title', true, false, undefined], ['recap', false, false, undefined], ['end', false, false, undefined], ['logo', true, false, undefined]])
  assert.equal(later[0].label, 'Titre de la série en ouverture')
  assert.equal(dramaFinishes({}, { index: 1 })[1].checked, true)
  assert.deepEqual(dramaExports(normalizeDrama()).map((x) => x.id), ['tiktok', 'reels', 'shorts'])
  assert.deepEqual(dramaExports({ format: { ratio: '16:9' }, exports: { youtube: false, mp4: true } }).map((x) => [x.id, x.checked]), [['youtube', false], ['facebook', undefined], ['mp4', true]])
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
    { cast: [{ id: 'é t', name: 1, role: null }, { id: 'é t' }, 'x', ...Array.from({ length: 15 }, () => ({ id: 'x', name: '😀'.repeat(50), role: '😀'.repeat(60) }))] },
    { sets: [{ id: '', name: 'Tente', desc: 'é'.repeat(80), image: 'x' }, ...Array.from({ length: 8 }, () => ({}))] },
    { options: { a: true, b: 'oui', ['c'.repeat(41)]: true }, exports: { tiktok: false, reels: true }, extra: { x: 1 } },
    { concept: '😀'.repeat(700), subtitles: 'constructor' },
    { season: [{ id: 'ep1', title: 'a\nb', summary: 'é'.repeat(300), x: 1 }, null, { id: 'ep1', title: 3 }, ...Array.from({ length: 40 }, () => ({ title: '😀'.repeat(90), summary: 's' }))] },
    { season: 'pas une liste', cast: { a: 1 }, sets: 'x' },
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
  assert.deepEqual(server.KINDS, ['podcast', 'drama', 'faceless', 'conte'])
  assert.deepEqual(server.KINDS, PRODUCTION_KINDS)
  assert.deepEqual(server.normalizeProduction('drama', 'Feu\nAmi', { concept: 'x' }), { title: normalizeTitle('Feu\nAmi'), data: normalizeProductionData('drama', { concept: 'x' }) })
  assert.equal(normalizeTitle('Feu\nAmi'), 'FeuAmi')
})

test('étape d’ouverture et puces du cadre : Épisodes dès que la saison est écrite, « 9:16 » et « Son ON »', () => {
  assert.equal(dramaStartStep(normalizeDrama({ season: [{ id: 'ep1', title: 'L’Ordre', summary: '' }] })), 'units')
  assert.equal(dramaStartStep(normalizeDrama()), 'concept') // série neuve : rien à montrer à l'étape Épisodes
  assert.equal(dramaStartStep(undefined), 'concept') // pas encore chargée
  assert.deepEqual(dramaSpecs('9:16', true), ['9:16', 'Son ON'])
  assert.deepEqual(dramaSpecs('16:9', true), ['16:9', 'Son ON'])
  assert.deepEqual(dramaSpecs('16:9', false), ['16:9']) // pas de son natif : rien plutôt qu'un « Son ON » faux
  assert.deepEqual(dramaSpecs(undefined), ['9:16'])
})
