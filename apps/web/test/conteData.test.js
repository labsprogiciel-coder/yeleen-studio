import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { CONTE, FACELESS } from '../src/components/project/examples.js'
import { VOICES } from '@studio/catalog/voices'
import {
  CONTE_FORMAT, CONTE_FORMAT_DEFAULT, CONTE_LIMITS, CONTE_MUSIC, CONTE_OUTLINE, CONTE_STYLES, CONTE_SUBTITLES, CONTE_SUBTITLES_DEFAULT, CONTE_VOICES,
  CONTE_VOICE_DEFAULT, MAX_DATA_BYTES, RATIO_LABELS, collectionName, conteChapters, conteEpisodes, conteExports, conteFinishes, conteMusic,
  conteNarratorTile, conteNarratorVoice, conteStyle, conteTodoText, dataBytes, minutesLabel, normalizeConte, normalizeTitle, shortTitle, voiceLine,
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
  concept: '', format: { episodes: 10, minutes: 5, ratio: '16:9' }, outline: OUTLINE, narrator: { name: '', voice: '', voiceId: '' }, style: 'aquarelle', music: 'kora',
  subtitles: 'bold', options: {}, exports: {}, season: [],
}

/* Normalisation ------------------------------------------------------------------------------------------------------------- */

test('recueil vide : 10 contes de 5 min en 16:9, aquarelle, kora, déroulé « Il était une fois… la morale », rien d’inventé', () => {
  for (const v of [undefined, null, 'x', [1], 3]) assert.deepEqual(normalizeConte(v), EMPTY, String(v))
  assert.equal(JSON.stringify(Object.keys(normalizeConte())), JSON.stringify(Object.keys(EMPTY))) // ordre des clés
  assert.equal(JSON.stringify(Object.keys(normalizeConte())), JSON.stringify(Object.keys(normalizeFaceless()))) // la même forme que la faceless
  assert.deepEqual(CONTE_FORMAT_DEFAULT, EMPTY.format)
  assert.deepEqual(CONTE_FORMAT, { episodes: [6, 10, 12, 20], minutes: [3, 5], ratio: ['16:9', '9:16'] })
  assert.deepEqual(CONTE_STYLES, ['aquarelle', 'album', 'decoupage', 'pastel', 'ombres'])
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
  assert.deepEqual(normalizeConte({ format: { episodes: '6', minutes: '3', ratio: '9:16' } }).format, { episodes: 6, minutes: 3, ratio: '9:16' })
  assert.deepEqual(normalizeConte({ format: { episodes: 20, minutes: 5 } }).format, { episodes: 20, minutes: 5, ratio: '16:9' })
  for (const minutes of [8, 10, '8', 1]) assert.equal(normalizeConte({ format: { minutes } }).format.minutes, 5, String(minutes))
  assert.deepEqual(normalizeConte({ format: { episodes: 24, ratio: '1:1', extra: 1 } }).format, EMPTY.format)
  assert.deepEqual(normalizeConte({ format: [] }).format, EMPTY.format)
  const d = normalizeConte({ style: 'ombres', music: 'djembe', subtitles: 'none' })
  assert.deepEqual([d.style, d.music, d.subtitles], ['ombres', 'djembe', 'none'])
  const x = normalizeConte({ style: 'peinture', music: 'orchestre', subtitles: '' })
  assert.deepEqual([x.style, x.music, x.subtitles], ['aquarelle', 'kora', 'bold'])
  assert.equal(normalizeConte({ style: 'constructor' }).style, 'aquarelle')
})

test('bornes : celles de la faceless (concept 600, déroulé 8, conteur 40 et 60, 20 contes de 70 et 220), identifiants uniques', () => {
  assert.deepEqual(CONTE_LIMITS, FACELESS_LIMITS)
  const d = normalizeConte({
    concept: `a\u0000b\nc${'😀'.repeat(700)}`,
    outline: [{ id: 'é t', title: 'é'.repeat(80), duration: 'x'.repeat(20) }, { id: 'é t' }, 'x', ...Array.from({ length: 10 }, () => ({}))],
    narrator: { name: 'Mou\nssa'.padEnd(60, 'x'), voice: '😀'.repeat(90), extra: 1 },
    options: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`o${i}`, true])),
    exports: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`x${i}`, true])),
    season: [{ id: 'ep1', title: 'a\nb', summary: 'é'.repeat(300) }, { id: 'ep1' }, null, ...Array.from({ length: 30 }, () => ({ title: '😀'.repeat(90) }))],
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
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'ab', summary: 'é'.repeat(220) })
  assert.equal(d.season[1].id, 'ep2')
  assert.equal(new Set(d.season.map((e) => e.id)).size, 20)
  const e = normalizeConte({ outline: [], narrator: 'Moussa', season: 'x' })
  assert.deepEqual([e.outline, e.narrator, e.season], [[], { name: '', voice: '', voiceId: '' }, []])
  assert.equal(normalizeTitle('Contes\nde la savane'), 'Contesde la savane')
})

test('taille : un recueil plein (accents, puis emoji), 20 contes compris, reste sous 32 Ko', () => {
  for (const c of ['é', '😀']) {
    const full = normalizeConte({
      concept: c.repeat(600),
      outline: Array.from({ length: 8 }, (_, i) => ({ id: `o${i}`.padEnd(24, 'x'), title: c.repeat(60), duration: c.repeat(12) })),
      narrator: { name: c.repeat(40), voice: c.repeat(60), voiceId: 'George' },
      options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${i}`.padEnd(40, 'o'), true])),
      exports: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${i}`.padEnd(40, 'x'), true])),
      season: Array.from({ length: 20 }, (_, i) => ({ id: `ep${i + 1}`, title: c.repeat(70), summary: c.repeat(220) })),
    })
    assert.ok(dataBytes(full) < MAX_DATA_BYTES, `${c} : ${dataBytes(full)}`)
  }
})

test('voix ElevenLabs du conteur : une voix du catalogue, sinon vide (George, chaleureux, la voix par défaut du conte)', () => {
  assert.deepEqual(CONTE_VOICES, VOICES.map((v) => v.id))
  assert.equal(CONTE_VOICE_DEFAULT, 'George')
  for (const id of CONTE_VOICES) assert.equal(normalizeConte({ narrator: { voiceId: id } }).narrator.voiceId, id)
  for (const v of ['george', 'Bob', ' George', 3, null, ['George']]) assert.equal(normalizeConte({ narrator: { voiceId: v } }).narrator.voiceId, '', String(v))
  assert.equal(conteNarratorVoice('').id, 'George')
  assert.equal(conteNarratorVoice('inconnue').id, 'George')
  assert.equal(conteNarratorVoice('Brian').id, 'Brian')
  assert.equal(voiceLine(conteNarratorVoice('')), 'George · chaleureux, narrateur')
  // Tuile : « Conteur », « du conteur », George par défaut ; clips animés : la voix décrite. Un ancien prénom enregistré n'est plus affiché.
  assert.deepEqual(conteNarratorTile({ name: ' Moussa ', voice: 'chaleureuse', voiceId: '' }), { id: 'narrator', name: 'Conteur', whose: 'du conteur', voice: 'George · chaleureux, narrateur', voiceId: 'George' })
  assert.deepEqual(conteNarratorTile(undefined), { id: 'narrator', name: 'Conteur', whose: 'du conteur', voice: 'George · chaleureux, narrateur', voiceId: 'George' })
  assert.deepEqual(conteNarratorTile({ name: 'Awa', voiceId: 'Sarah' }).whose, 'du conteur')
  assert.equal(conteNarratorTile({ voiceId: 'Laura' }).voiceId, 'Laura')
  assert.deepEqual(conteNarratorTile({ name: '', voice: ' ' }, { engine: 'clips' }), { id: 'narrator', name: 'Conteur', whose: 'du conteur', voice: 'à décrire' })
  // Le narrateur de la faceless ne change pas (Brian, « Narrateur »).
  assert.deepEqual(narratorTile(undefined), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'Brian · grave, profond', voiceId: 'Brian' })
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
  assert.deepEqual(server.CONTE_NARRATOR, { name: CONTE_LIMITS.narratorName, voice: CONTE_LIMITS.narratorVoice })
  assert.deepEqual(server.CONTE_VOICES, CONTE_VOICES)
  assert.deepEqual(server.CONTE_SEASON_LIMITS, { episodes: CONTE_LIMITS.season, title: CONTE_LIMITS.episodeTitle, summary: CONTE_LIMITS.episodeSummary })
  assert.equal(server.MAX_DATA_BYTES, MAX_DATA_BYTES)
  assert.deepEqual(server.KINDS, PRODUCTION_KINDS)
  assert.deepEqual(server.normalizeProduction('conte', 'Contes\nde la savane', { concept: 'x' }), { title: normalizeTitle('Contes\nde la savane'), data: normalizeProductionData('conte', { concept: 'x' }) })
})

/* Affichage ----------------------------------------------------------------------------------------------------------------- */

test('contes : « Conte à venir », compte au masculin, « + 4 contes à écrire », « Conte 3 » sans titre, « 1 prêt sur 10 »', () => {
  const none = conteEpisodes(EMPTY.format)
  assert.equal(none.items.length, 6)
  assert.equal(none.total, 10)
  assert.equal(none.meta, '10 à écrire')
  assert.equal(none.more, '+ 4 contes à écrire')
  assert.deepEqual(none.items[0], { id: 'ep1', title: 'Conte à venir', status: 'todo' })
  const season = [{ title: 'Leuk et le puits magique', summary: ' Leuk ' }, { title: 'Bouki', summary: '' }, { title: ' ', summary: '' }, ...Array.from({ length: 3 }, (_, i) => ({ title: `C${i}`, summary: '' }))]
  const some = conteEpisodes(EMPTY.format, 6, season)
  assert.equal(some.meta, '6 écrits · 4 à écrire')
  assert.deepEqual(some.items[0], { id: 'ep1', title: 'Leuk et le puits magique', summary: 'Leuk', status: 'written' })
  assert.equal(some.items[2].title, 'Conte 3')
  assert.equal(conteEpisodes({ episodes: 6 }, 6, season.slice(0, 1)).meta, '1 écrit · 5 à écrire')
  assert.equal(conteEpisodes({ episodes: 7 }).total, 10) // format inconnu : le défaut
  assert.equal(conteEpisodes(EMPTY.format, 6, season.slice(0, 1), { ready: 1 }).meta, '1 prêt sur 10')
  assert.equal(conteEpisodes(EMPTY.format, 6, season.slice(0, 2), { ready: 2 }).meta, '2 prêts sur 10')
  assert.equal(conteTodoText(6, 10), 'Contes 7 à 10 : à écrire dans l’onglet Recueil')
  assert.equal(conteTodoText(9, 10), 'Conte 10 : à écrire dans l’onglet Recueil')
  assert.equal(conteTodoText(10, 10), null)
  assert.equal(CONTE.unitsFootnote, conteTodoText(6, 10))
  assert.equal(CONTE.more, none.more)
  assert.equal(CONTE.unitsTotal, CONTE_FORMAT_DEFAULT.episodes)
})

test('chapitres du déroulé par défaut : 0:00, 0:20, 1:20, 3:20, 4:20 ; style, musique, nom du recueil, titre court', () => {
  assert.deepEqual(conteChapters(CONTE_OUTLINE).map((c) => c.t), [0, 20, 80, 200, 260])
  assert.deepEqual(conteChapters(CONTE_OUTLINE).map((c) => c.label), OUTLINE.map((o) => o.title))
  assert.equal(conteStyle('ombres').name, 'Ombres chinoises')
  assert.equal(conteStyle('peinture').id, 'aquarelle')
  assert.match(conteStyle('pastel').stage, /^linear-gradient\(/)
  assert.equal(conteMusic('none').name, 'Sans musique')
  assert.equal(conteMusic('orchestre').id, 'kora')
  assert.equal(collectionName('  '), 'Ton recueil')
  assert.equal(collectionName(' Contes de la savane '), 'Contes de la savane')
  assert.equal(shortTitle('Leuk et le puits magique'), 'Leuk et le puits magique')
  assert.equal(shortTitle('Kacou Ananzè, l’araignée'), 'Kacou Ananzè')
  assert.equal(minutesLabel(5), '≈ 5 min')
  assert.equal(RATIO_LABELS['16:9'], '16:9 · YouTube')
  for (const s of CONTE.styles) assert.ok(s.name && s.desc && s.swatch && s.stage, s.id)
  for (const m of CONTE.music) assert.ok(m.name && m.desc && m.swatch, m.id)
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

test('libellés du kit : onglet « Recueil », titre « Conte animé », conteur, unité masculine, mêmes clés `ui` que la faceless', () => {
  assert.equal(CONTE.id, 'conte')
  assert.equal(CONTE.title, 'Conte animé')
  assert.equal(CONTE.panelTitle, 'Conte')
  assert.equal(CONTE.crumb, 'Conte')
  assert.deepEqual(CONTE.icon, { name: 'book', bg: '#ff5a1f', ink: '#ffffff' })
  assert.deepEqual(CONTE.steps.map((s) => [s.key, s.label]), [['concept', 'Recueil'], ['cast', 'Style'], ['units', 'Contes'], ['edit', 'Montage']])
  assert.equal(CONTE.stepsLabel, 'Étapes du recueil')
  assert.deepEqual(CONTE.unit, { noun: 'conte', feminine: false, plural: 'Contes', todo: 'À écrire' })
  assert.deepEqual(CONTE.concept.format, ['10 contes', '≈ 5 min', '16:9'])
  assert.equal(CONTE.concept.aiLabel, 'Écrire les 10 contes avec l’IA')
  assert.equal(CONTE.units.length, 6)
  assert.equal(CONTE.price, null)
  assert.equal(CONTE.subtitles.options.find((o) => o.id === CONTE_SUBTITLES_DEFAULT).label, 'Jaune gras')
  // L'éditeur partagé lit les mêmes clés dans les deux kits ; chaque libellé du conte est rempli.
  assert.deepEqual(Object.keys(CONTE.ui), Object.keys(FACELESS.ui))
  for (const [k, v] of Object.entries(CONTE.ui)) assert.ok(typeof v === 'string' && v.trim(), k)
  assert.equal(CONTE.ui.nameLabel, 'Nom du recueil')
  assert.ok(!('narratorNameLabel' in CONTE.ui) && !('narratorNamePlaceholder' in CONTE.ui)) // plus de prénom du conteur à saisir
  assert.equal(CONTE.ui.narratorVoiceLabel, 'Voix')
  assert.equal(CONTE.ui.file, '{name} · Conte {n}.mp4')
  // Ni « vidéo » au féminin ni « série » dans les libellés du conte (tout est accordé au conte, masculin, et au recueil).
  for (const [k, v] of Object.entries(CONTE.ui)) assert.doesNotMatch(v, /\bsérie\b|génère-la|écrite\b/, k)
  for (const t of [CONTE.unitsFootnote, CONTE.cta.unitsTodo, CONTE.ui.emptyWrite]) assert.doesNotMatch(t, /'/, t) // apostrophes typographiques
})

test('kit faceless : libellés `ui` de l’éditeur', () => {
  assert.equal(FACELESS.ui.nameLabel, 'Nom de la série')
  assert.equal(FACELESS.ui.episodesLabel, 'Vidéos par série')
  assert.equal(FACELESS.ui.durationLabel, 'Durée d’une vidéo')
  assert.equal(FACELESS.ui.outlineTitle, 'Déroulé de chaque vidéo')
  assert.ok(!('narratorNameLabel' in FACELESS.ui) && !('narratorNamePlaceholder' in FACELESS.ui)) // plus de prénom du narrateur à saisir
  assert.equal(FACELESS.ui.narratorVoiceLabel, 'Voix')
  assert.equal(FACELESS.ui.voiceListLabel, 'Choisir la voix du narrateur')
  assert.equal(FACELESS.ui.file, '{name} · Vidéo {n}.mp4')
  assert.equal(FACELESS.ui.emptyRewrite, 'Réécris les vidéos dans l’onglet Chaîne (toute la série est réécrite), puis génère-la.')
})
