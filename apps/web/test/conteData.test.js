import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { CONTE, FACELESS } from '../src/components/project/examples.js'
import { VOICES } from '@studio/catalog/voices'
import {
  CONTE_FORMAT, CONTE_FORMAT_DEFAULT, CONTE_LIMITS, CONTE_MUSIC, CONTE_OUTLINE, CONTE_STYLES, CONTE_SUBTITLES, CONTE_SUBTITLES_DEFAULT, CONTE_VOICES,
  CONTE_VOICE_DEFAULT, MAX_DATA_BYTES, RATIO_LABELS, collectionName, conteExports, conteFinishes, conteMusic,
  conteNarratorTile, conteNarratorVoice, conteStyle, dataBytes, normalizeConte, normalizeTitle, shortTitle, voiceLine,
  CONTE_RECITS, LIBRE_OUTLINE, withRecit,
} from '../src/lib/conteData.js'
import { FACELESS_LIMITS, normalizeFaceless, narratorTile } from '../src/lib/facelessData.js'
import { PRODUCTION_KINDS, isProductionKind, normalizeProductionData } from '../src/lib/productions.js'

const OUTLINE = [
  { id: 'ouverture', title: 'Il était une fois', duration: '20 s' },
  { id: 'personnages', title: 'Les personnages', duration: '1 min' },
  { id: 'epreuve', title: 'L’épreuve', duration: '≈ 2 min' },
  { id: 'denouement', title: 'Le dénouement', duration: '1 min' },
  { id: 'morale', title: 'La morale', duration: '20 s' },
]
const EMPTY = {
  concept: '', format: { episodes: 10, minutes: 3, seconds: 30, ratio: '16:9' }, outline: OUTLINE, narrator: { name: '', voice: '', voiceId: '' }, style: 'dessin2d', music: 'kora',
  subtitles: 'bold', options: {}, exports: {}, season: [], recit: 'conte',
}

/* Normalisation ------------------------------------------------------------------------------------------------------------- */

test('série vide : 10 épisodes de 3 min en 16:9, dessin animé 2D, kora, déroulé « Il était une fois… la morale », rien d’inventé', () => {
  for (const v of [undefined, null, 'x', [1], 3]) assert.deepEqual(normalizeConte(v), EMPTY, String(v))
  assert.equal(JSON.stringify(Object.keys(normalizeConte())), JSON.stringify(Object.keys(EMPTY))) // ordre des clés
  assert.equal(JSON.stringify(Object.keys(normalizeConte())), JSON.stringify([...Object.keys(normalizeFaceless()), 'recit'])) // la forme de la faceless, plus le récit en dernier
  assert.deepEqual(CONTE_FORMAT_DEFAULT, EMPTY.format)
  assert.deepEqual(CONTE_FORMAT, { episodes: [6, 10, 12, 20], minutes: [3, 5], seconds: [10, 15, 20, 30, 45], ratio: ['16:9', '9:16'] })
  assert.deepEqual(CONTE_STYLES, ['dessin2d', 'anime', 'chibi', 'bd', 'retro', 'dessin3d', 'pate', 'aquarelle', 'album', 'decoupage', 'pastel', 'ombres'])
  assert.deepEqual(CONTE_MUSIC, ['kora', 'balafon', 'djembe', 'none'])
  assert.deepEqual(CONTE_SUBTITLES, ['outline', 'bold', 'none'])
  assert.equal(CONTE_SUBTITLES_DEFAULT, 'bold')
  assert.deepEqual(CONTE_OUTLINE, OUTLINE)
  assert.ok(PRODUCTION_KINDS.includes('conte'))
  assert.ok(isProductionKind('conte'))
  assert.deepEqual(normalizeProductionData('conte', { concept: 'Contes', hosts: [], cast: [] }), { ...EMPTY, concept: 'Contes' })
  // Une copie du déroulé par défaut à chaque fois.
  const a = normalizeConte()
  a.outline[0].title = 'x'
  assert.equal(normalizeConte().outline[0].title, 'Il était une fois')
})

test('format, style, musique, sous-titres : choix du conte seulement (8 min, peinture, orchestre de la faceless refusés), sinon le défaut', () => {
  assert.deepEqual(normalizeConte({ format: { episodes: '6', minutes: '3', ratio: '9:16' } }).format, { episodes: 6, minutes: 3, seconds: 30, ratio: '9:16' })
  assert.deepEqual(normalizeConte({ format: { episodes: 20, minutes: 5, seconds: 15 } }).format, { episodes: 20, minutes: 5, seconds: 15, ratio: '16:9' })
  for (const minutes of [8, 10, '8', 1]) assert.equal(normalizeConte({ format: { minutes } }).format.minutes, 3, String(minutes))
  assert.deepEqual(normalizeConte({ format: { episodes: 24, ratio: '1:1', extra: 1 } }).format, EMPTY.format)
  assert.deepEqual(normalizeConte({ format: [] }).format, EMPTY.format)
  const d = normalizeConte({ style: 'ombres', music: 'djembe', subtitles: 'none' })
  assert.deepEqual([d.style, d.music, d.subtitles], ['ombres', 'djembe', 'none'])
  const x = normalizeConte({ style: 'peinture', music: 'orchestre', subtitles: '' })
  assert.deepEqual([x.style, x.music, x.subtitles], ['dessin2d', 'kora', 'bold'])
  assert.equal(normalizeConte({ style: 'constructor' }).style, 'dessin2d')
})

test('bornes : celles de la faceless (concept 600, déroulé 8, conteur 40 et 60, 20 épisodes de 70 et 5 000), identifiants uniques', () => {
  assert.deepEqual(CONTE_LIMITS, FACELESS_LIMITS)
  assert.deepEqual([CONTE_LIMITS.episodeSummary, CONTE_LIMITS.files], [5000, 20])
  const d = normalizeConte({
    concept: `a\u0000b\nc${'😀'.repeat(700)}`,
    outline: [{ id: 'é t', title: 'é'.repeat(80), duration: 'x'.repeat(20) }, { id: 'é t' }, 'x', ...Array.from({ length: 10 }, () => ({}))],
    narrator: { name: 'Mou\nssa'.padEnd(60, 'x'), voice: '😀'.repeat(90), extra: 1 },
    options: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`o${i}`, true])),
    exports: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`x${i}`, true])),
    season: [{ id: 'ep1', title: 'a\nb', summary: `l1\n${'é'.repeat(6000)}`, files: ['f1', 'f1'] }, { id: 'ep1' }, null, ...Array.from({ length: 30 }, () => ({ title: '😀'.repeat(90) }))],
  })
  assert.equal([...d.concept].length, 600)
  assert.ok(d.concept.startsWith('ab\nc'))
  assert.equal(d.outline.length, 8)
  assert.deepEqual(d.outline[0], { id: 't', title: 'é'.repeat(60), duration: 'x'.repeat(12) })
  assert.equal(new Set(d.outline.map((o) => o.id)).size, 8)
  assert.deepEqual(Object.keys(d.narrator), ['name', 'voice', 'voiceId'])
  assert.equal([...d.narrator.name].length, 40)
  assert.ok(!d.narrator.name.includes('\n'))
  assert.equal([...d.narrator.voice].length, 60)
  assert.equal(Object.keys(d.options).length, 20)
  assert.equal(Object.keys(d.exports).length, 10)
  assert.equal(d.season.length, 20)
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'ab', summary: `l1\n${'é'.repeat(4997)}`, files: ['f1'] })
  assert.equal(d.season[1].id, 'ep2')
  assert.equal(new Set(d.season.map((e) => e.id)).size, 20)
  const e = normalizeConte({ outline: [], narrator: 'Moussa', season: 'x' })
  assert.deepEqual([e.outline, e.narrator, e.season], [[], { name: '', voice: '', voiceId: '' }, []])
  assert.equal(normalizeTitle('Contes\nde la savane'), 'Contesde la savane')
})

test('taille : un recueil plein (accents, puis emoji), 20 contes compris, fichiers compris, reste sous la limite du serveur', () => {
  for (const c of ['é', '😀']) {
    const full = normalizeConte({
      concept: c.repeat(600),
      outline: Array.from({ length: 8 }, (_, i) => ({ id: `o${i}`.padEnd(24, 'x'), title: c.repeat(60), duration: c.repeat(12) })),
      narrator: { name: c.repeat(40), voice: c.repeat(60), voiceId: 'George' },
      options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${i}`.padEnd(40, 'o'), true])),
      exports: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${i}`.padEnd(40, 'x'), true])),
      season: Array.from({ length: 20 }, (_, i) => ({ id: `ep${i + 1}`, title: c.repeat(70), summary: c.repeat(5000), files: Array.from({ length: 20 }, (_, k) => `${i}-${k}`.padEnd(80, 'f')) })),
    })
    assert.ok(dataBytes(full) < MAX_DATA_BYTES, `${c} : ${dataBytes(full)}`)
  }
})

test('voix ElevenLabs du narrateur : une voix du catalogue, sinon vide (George, chaleureux, la voix par défaut de l’animation)', () => {
  assert.deepEqual(CONTE_VOICES, VOICES.map((v) => v.id))
  assert.equal(CONTE_VOICE_DEFAULT, 'George')
  for (const id of CONTE_VOICES) assert.equal(normalizeConte({ narrator: { voiceId: id } }).narrator.voiceId, id)
  for (const v of ['george', 'Bob', ' George', 3, null, ['George']]) assert.equal(normalizeConte({ narrator: { voiceId: v } }).narrator.voiceId, '', String(v))
  assert.equal(conteNarratorVoice('').id, 'George')
  assert.equal(conteNarratorVoice('inconnue').id, 'George')
  assert.equal(conteNarratorVoice('Brian').id, 'Brian')
  assert.equal(voiceLine(conteNarratorVoice('')), 'George · chaleureux, narrateur')
  // Tuile : « Narrateur », « du narrateur », George par défaut ; clips animés : la voix décrite. Un ancien prénom enregistré n'est plus affiché.
  assert.deepEqual(conteNarratorTile({ name: ' Moussa ', voice: 'chaleureuse', voiceId: '' }), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'George · chaleureux, narrateur', voiceId: 'George' })
  assert.deepEqual(conteNarratorTile(undefined), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'George · chaleureux, narrateur', voiceId: 'George' })
  assert.deepEqual(conteNarratorTile({ name: 'Awa', voiceId: 'Sarah' }).whose, 'du narrateur')
  assert.equal(conteNarratorTile({ voiceId: 'Laura' }).voiceId, 'Laura')
  assert.deepEqual(conteNarratorTile({ name: '', voice: ' ' }, { engine: 'clips' }), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'à décrire' })
  // Le narrateur de la faceless ne change pas (Brian, « Narrateur »).
  assert.deepEqual(narratorTile(undefined), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'Brian · grave, profond', voiceId: 'Brian' })
})

test('récit : « conte » par défaut, « libre » au choix ; le déroulé par défaut suit le récit, un déroulé retouché reste', () => {
  assert.deepEqual(CONTE_RECITS, ['conte', 'libre'])
  for (const recit of [undefined, null, '', 'Libre', 'fable', 3, ['libre'], { x: 1 }]) assert.equal(normalizeConte({ recit }).recit, 'conte', String(recit))
  assert.equal(normalizeConte({ recit: 'libre' }).recit, 'libre')
  // Déroulé neutre en cinq parties, même durée totale que celui du conte (0:00, 0:20, 1:20, 3:20, 4:20).
  assert.deepEqual(LIBRE_OUTLINE.map((o) => o.id), ['ouverture', 'personnage', 'probleme', 'tournant', 'fin'])
  assert.deepEqual(LIBRE_OUTLINE.map((o) => o.title), ['L’ouverture', 'Le personnage', 'Le problème', 'Le tournant', 'La fin'])
  assert.deepEqual(LIBRE_OUTLINE.map((o) => o.duration), OUTLINE.map((o) => o.duration))
  assert.deepEqual(normalizeConte({ recit: 'libre' }).outline, LIBRE_OUTLINE)
  // Pas retouché : le déroulé de l'autre récit devient celui du récit choisi, dans les deux sens.
  assert.deepEqual(normalizeConte({ recit: 'libre', outline: OUTLINE }).outline, LIBRE_OUTLINE)
  assert.deepEqual(normalizeConte({ recit: 'conte', outline: LIBRE_OUTLINE }).outline, OUTLINE)
  // Retouché : il reste tel quel.
  const edited = [{ id: 'ouverture', title: 'Au marché', duration: '20 s' }, ...OUTLINE.slice(1)]
  assert.deepEqual(normalizeConte({ recit: 'libre', outline: edited }).outline, edited)
  assert.deepEqual(normalizeConte({ recit: 'libre', outline: OUTLINE.slice(0, 4) }).outline, OUTLINE.slice(0, 4))
  // Le choix du récit dans l'Idée : withRecit garde le reste et applique la même règle.
  const d = normalizeConte({ concept: 'Contes', style: 'ombres' })
  const l = withRecit(d, 'libre')
  assert.deepEqual([l.recit, l.concept, l.style, l.outline], ['libre', 'Contes', 'ombres', LIBRE_OUTLINE])
  assert.deepEqual(withRecit(l, 'conte'), d)
  assert.equal(withRecit(d, 'autre').recit, 'conte')
  // La faceless n'a pas de récit : sa forme ne change pas.
  assert.ok(!('recit' in normalizeFaceless({ recit: 'libre' })))
  assert.equal(JSON.stringify(normalizeFaceless({ recit: 'libre' })), JSON.stringify(normalizeFaceless()))
})

/* Parité avec l'API --------------------------------------------------------------------------------------------------------- */

// Comme la faceless (test/facelessData.test.js) : le site et l'API normalisent chacun de leur côté ; quand l'API est dans le même
// dépôt, les deux doivent rendre exactement la même chose.
const API = fileURLToPath(new URL('../../api/src/productions.js', import.meta.url))

test('même normalisation du conte que l’API (apps/api/src/productions.js)', { skip: !existsSync(API) && 'API absente' }, async () => {
  const server = await import(pathToFileURL(API).href)
  const inputs = [
    undefined, {}, EMPTY, 'x', [1],
    { concept: 'a\u0000b\nc\td', format: { episodes: '10', minutes: 3, ratio: '9:16' }, style: 'ombres', music: 'djembe', subtitles: 'none', title: 'ignoré' },
    { format: { episodes: 20, minutes: 8, ratio: '1:1' }, style: 'peinture', music: 'orchestre', subtitles: 'bold' },
    { format: { episodes: [6], minutes: true, ratio: ['9:16'] }, style: 'constructor', music: {}, subtitles: '' },
    { outline: [{ id: 'é t', title: 1, duration: null }, { id: 'é t' }, 'x', ...Array.from({ length: 12 }, () => ({ id: 'x', title: '😀'.repeat(70), duration: '😀'.repeat(20) }))] },
    { outline: [], narrator: { name: 'Mou\nssa', voice: 'é'.repeat(80), x: 1 } },
    { narrator: 'Moussa' }, { narrator: [] }, { narrator: { name: 3, voice: null } },
    { narrator: { voiceId: 'George' } }, { narrator: { name: 'Awa', voiceId: 'george' } }, { narrator: { voiceId: 7 } }, { narrator: { voiceId: ['George'] } },
    { options: { morale: false, b: 'oui', ['c'.repeat(41)]: true }, exports: { youtube: false, thumb: true }, extra: { x: 1 } },
    { concept: '😀'.repeat(700) },
    { season: [{ id: 'ep1', title: 'a\nb', summary: 'é'.repeat(300), x: 1 }, null, { id: 'ep1', title: 3 }, ...Array.from({ length: 30 }, () => ({ title: '😀'.repeat(90), summary: 's' }))] },
    { season: 'pas une liste', outline: { a: 1 } },
    { recit: 'libre' }, { recit: 'Libre' }, { recit: ['libre'] }, { recit: 'libre', outline: OUTLINE }, { recit: 'conte', outline: LIBRE_OUTLINE },
    { recit: 'libre', outline: [{ id: 'ouverture', title: 'Au marché', duration: '20 s' }] },
  ]
  for (const v of inputs) {
    assert.deepEqual(normalizeConte(v), server.normalizeConte(v))
    assert.equal(JSON.stringify(normalizeConte(v)), JSON.stringify(server.normalizeConte(v))) // à l'octet près (ordre des clés compris)
  }
  assert.deepEqual(server.CONTE_FORMAT, CONTE_FORMAT)
  assert.deepEqual(server.CONTE_FORMAT_DEFAULT, CONTE_FORMAT_DEFAULT)
  assert.deepEqual(server.CONTE_STYLES, CONTE_STYLES)
  assert.deepEqual(server.CONTE_MUSIC, CONTE_MUSIC)
  assert.deepEqual(server.CONTE_SUBTITLES, CONTE_SUBTITLES)
  assert.equal(server.CONTE_SUBTITLES_DEFAULT, CONTE_SUBTITLES_DEFAULT)
  assert.deepEqual(server.CONTE_OUTLINE, CONTE_OUTLINE)
  assert.deepEqual(server.LIBRE_OUTLINE, LIBRE_OUTLINE)
  assert.deepEqual(server.CONTE_RECITS, CONTE_RECITS)
  assert.deepEqual(server.CONTE_NARRATOR, { name: CONTE_LIMITS.narratorName, voice: CONTE_LIMITS.narratorVoice })
  assert.deepEqual(server.CONTE_VOICES, CONTE_VOICES)
  assert.deepEqual(server.CONTE_SEASON_LIMITS, { episodes: CONTE_LIMITS.season, title: CONTE_LIMITS.episodeTitle, summary: CONTE_LIMITS.episodeSummary, files: CONTE_LIMITS.files })
  assert.equal(server.MAX_DATA_BYTES, MAX_DATA_BYTES)
  assert.deepEqual(server.KINDS, PRODUCTION_KINDS)
  assert.deepEqual(server.normalizeProduction('conte', 'Contes\nde la savane', { concept: 'x' }), { title: normalizeTitle('Contes\nde la savane'), data: normalizeProductionData('conte', { concept: 'x' }) })
})

/* Affichage ----------------------------------------------------------------------------------------------------------------- */

test('contes : plus de liste complétée jusqu’au nombre du format (un conte à la fois, lib/tales.js) ; le kit garde son total d’exemple', () => {
  assert.equal(CONTE.unitsTotal, CONTE_FORMAT_DEFAULT.episodes)
  for (const k of ['unitsFootnote', 'more', 'cta', 'styleAiLabel']) assert.ok(!(k in CONTE) && !(k in FACELESS), k) // libellés des anciens onglets
  assert.ok(!('aiLabel' in CONTE.concept) && !('aiLabel' in FACELESS.concept)) // plus d'écriture de tout le recueil
})

test('style, musique, nom de la série, titre court', () => {
  assert.equal(conteStyle('ombres').name, 'Ombres chinoises')
  assert.equal(conteStyle('peinture').id, 'dessin2d')
  assert.match(conteStyle('pastel').stage, /^linear-gradient\(/)
  assert.equal(conteMusic('none').name, 'Sans musique')
  assert.equal(conteMusic('orchestre').id, 'kora')
  assert.equal(collectionName('  '), 'Ta série')
  assert.equal(collectionName(' Contes de la savane '), 'Contes de la savane')
  assert.equal(shortTitle('Leuk et le puits magique'), 'Leuk et le puits magique')
  assert.equal(shortTitle('Kacou Ananzè, l’araignée'), 'Kacou Ananzè')
  assert.equal(RATIO_LABELS['16:9'], '16:9 · YouTube')
  for (const s of CONTE.styles) assert.ok(s.name && s.desc && s.best && s.swatch && s.stage, s.id)
  for (const m of CONTE.music) assert.ok(m.name && m.desc && m.swatch, m.id)
})

test('styles : trois familles (5, 2 et 5), un aperçu par style, une série d’avant garde le sien', () => {
  assert.deepEqual(CONTE.styleFamilies.map((f) => [f.label, CONTE.styles.filter((s) => s.family === f.id).length]), [['Dessin animé', 5], ['Volume', 2], ['Livre illustré', 5]])
  assert.equal(new Set(CONTE.styles.map((s) => s.name)).size, 12)
  for (const s of CONTE.styles) {
    assert.equal(s.image, `/styles/${s.id}.webp`)
    assert.ok(existsSync(new URL(`../public${s.image}`, import.meta.url)), s.image)
    assert.equal(normalizeConte({ style: s.id }).style, s.id)
    assert.match(`Idéal pour ${s.best}.`, /^Idéal pour (les|la|le|l’)/)
  }
  // La faceless garde ses styles dans « Style et voix », sans familles ni aperçus.
  assert.ok(!('styleFamilies' in FACELESS))
  assert.deepEqual([CONTE.ui.settingsTitle, FACELESS.ui.settingsTitle], ['Série et voix', 'Style et voix'])
})

test('montage : habillage coché par défaut (morale à l’écran, logo PRO décoché), exports cochés selon les choix, YouTube vertical en 9:16', () => {
  const f = conteFinishes(EMPTY)
  assert.deepEqual(f.map((x) => x.id), ['title', 'morale', 'chapters', 'logo'])
  assert.deepEqual(f.map((x) => x.checked), [true, true, true, false])
  assert.ok(f[3].pro)
  assert.deepEqual(conteFinishes({ ...EMPTY, options: { morale: false, logo: true } }).map((x) => x.checked), [true, false, true, true])
  const x = conteExports(EMPTY)
  assert.deepEqual(x.map((e) => [e.id, e.meta]), [['youtube', '1920 × 1080'], ['shorts', '9:16'], ['thumb', '1280 × 720']])
  assert.ok(x.every((e) => !Object.hasOwn(e, 'checked')))
  const tall = conteExports({ ...EMPTY, format: { ...EMPTY.format, ratio: '9:16' }, exports: { shorts: true } })
  assert.equal(tall[0].meta, '1080 × 1920')
  assert.equal(tall[1].checked, true)
  assert.equal(CONTE.exports[0].meta, '1920 × 1080') // l'exemple n'est pas modifié
})

test('libellés du kit : un seul écran (pas d’étapes), titre « Animation », narrateur, épisode au masculin, mêmes clés `ui` que la faceless', () => {
  assert.equal(CONTE.id, 'conte')
  assert.equal(CONTE.title, 'Animation')
  assert.equal(CONTE.panelTitle, 'Animation')
  assert.equal(CONTE.crumb, 'Animation')
  assert.deepEqual(CONTE.icon, { name: 'book', bg: '#ff5a1f', ink: '#ffffff' })
  assert.ok(!('steps' in CONTE) && !('steps' in FACELESS))
  assert.equal(CONTE.ui.emptyWrite, 'Décris-le dans le panneau.')
  assert.deepEqual(CONTE.unit, { noun: 'épisode', feminine: false, plural: 'Épisodes', todo: 'À écrire' })
  assert.deepEqual(CONTE.concept.format, ['10 épisodes', '≈ 5 min', '16:9'])
  assert.equal(CONTE.units.length, 6)
  assert.equal(CONTE.price, null)
  assert.equal(CONTE.subtitles.options.find((o) => o.id === CONTE_SUBTITLES_DEFAULT).label, 'Jaune gras')
  // L'éditeur partagé lit les mêmes clés dans les deux kits ; chaque libellé du conte est rempli.
  assert.deepEqual(Object.keys(CONTE.ui), Object.keys(FACELESS.ui))
  for (const [k, v] of Object.entries(CONTE.ui)) assert.ok(typeof v === 'string' && v.trim(), k)
  assert.equal(CONTE.ui.nameLabel, 'Nom de la série')
  assert.equal(CONTE.ui.nameEmpty, 'Sans nom')
  assert.equal(CONTE.ui.conceptEmpty, 'Aucun')
  assert.equal(CONTE.ui.voiceTitle, 'Voix du narrateur')
  assert.equal(CONTE.ui.outlineTitle, 'Déroulé de chaque épisode')
  assert.ok(!('narratorNameLabel' in CONTE.ui) && !('narratorNamePlaceholder' in CONTE.ui)) // plus de prénom du narrateur à saisir
  assert.equal(CONTE.ui.narratorVoiceLabel, 'Voix décrite')
  assert.equal(CONTE.ui.musicTitle, 'Musique')
  assert.equal(CONTE.ui.styleTitle, 'Style')
  assert.equal(CONTE.ui.file, '{name} · Épisode {n}.mp4')
  assert.equal(CONTE.ui.eyebrow, '{name} · Épisode {n}') // plus de « sur 10 » : les épisodes se font un par un
  // Le format s'appelle « Animation » : ni « recueil » ni « conteur », ni « le conte » comme unité ; tout est accordé à l'épisode (masculin) et à la série.
  for (const [k, v] of Object.entries(CONTE.ui)) assert.doesNotMatch(v, /recueil|conteur|Conte animé|\b(le|du|ce|un|Le|Ce|Un) conte\b|génère-la|(?<!d)écrite\b/, k) // « Voix décrite » : la voix
  // Le récit, à côté du style visuel : « Conte » ou « Libre ».
  assert.equal(CONTE.recitTitle, 'Récit')
  assert.deepEqual(CONTE.recits, [{ id: 'conte', label: 'Conte' }, { id: 'libre', label: 'Libre' }])
  assert.ok(!('recits' in FACELESS) && !('recitTitle' in FACELESS))
  // Plus aucun libellé des anciens onglets (Recueil, Chaîne, Contes, Vidéos) ni de l'écriture de tout le recueil, dans les deux kits.
  for (const kit of [CONTE, FACELESS]) {
    for (const [k, v] of Object.entries(kit.ui)) {
      assert.doesNotMatch(v, /onglet (Recueil|Chaîne|Style|Contes|Vidéos)|bientôt|sur \{total\}/, `${kit.id}.${k}`)
      assert.doesNotMatch(v, /'/, `${kit.id}.${k}`) // apostrophes typographiques
      assert.doesNotMatch(v, /[^\u00a0\s] ?[?!;]|[^\u00a0] :(?!\/)/, `${kit.id}.${k}`) // espace insécable avant « ? », « ! », « ; », « : »
    }
  }
  for (const k of ['soon', 'voiceSoon', 'voiceSoonClips', 'episodesLabel', 'durationLabel', 'writing', 'styleListLabel', 'pickerListLabel', 'emptyRewrite']) assert.ok(!(k in CONTE.ui), k)
})

test('kit faceless : libellés `ui` de l’éditeur', () => {
  assert.equal(FACELESS.ui.nameLabel, 'Nom de la chaîne')
  assert.equal(FACELESS.ui.outlineTitle, 'Déroulé de chaque vidéo')
  assert.equal(FACELESS.ui.voiceTitle, 'Voix du narrateur')
  assert.ok(!('narratorNameLabel' in FACELESS.ui) && !('narratorNamePlaceholder' in FACELESS.ui)) // plus de prénom du narrateur à saisir
  assert.equal(FACELESS.ui.narratorVoiceLabel, 'Voix décrite')
  assert.equal(FACELESS.ui.voiceListLabel, 'Choisir la voix du narrateur')
  assert.equal(FACELESS.ui.file, '{name} · Vidéo {n}.mp4')
  assert.equal(FACELESS.ui.emptyWrite, 'Décris-la dans le panneau.')
})
