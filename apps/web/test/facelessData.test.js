import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { FACELESS } from '../src/components/project/examples.js'
import { VOICES } from '@studio/catalog/voices'
import {
  FACELESS_FORMAT, FACELESS_FORMAT_DEFAULT, FACELESS_LIMITS, FACELESS_MUSIC, FACELESS_OUTLINE, FACELESS_STYLES, FACELESS_SUBTITLES, FACELESS_VOICES,
  FACELESS_VOICE_DEFAULT, MAX_DATA_BYTES, RATIO_LABELS, dataBytes, facelessChapters, facelessEpisodes, facelessExports, facelessFinishes, facelessMusic,
  facelessStyle, facelessTodoText, minutesLabel, narratorTile, narratorVoice, normalizeFaceless, normalizeTitle, seriesName, shortTitle, voiceLine,
  FACELESS_SUBTITLES_DEFAULT,
} from '../src/lib/facelessData.js'
import { PRODUCTION_KINDS, normalizeProductionData } from '../src/lib/productions.js'

const OUTLINE = [
  { id: 'accroche', title: 'L’accroche', duration: '30 s' },
  { id: 'contexte', title: 'Le contexte', duration: '1 min 30' },
  { id: 'recit', title: 'Le récit', duration: '≈ 5 min' },
  { id: 'lecon', title: 'La leçon et la suite', duration: '1 min' },
]
const EMPTY = {
  concept: '', format: { episodes: 20, minutes: 8, ratio: '16:9' }, outline: OUTLINE, narrator: { name: '', voice: '', voiceId: '' }, style: 'peinture', music: 'kora',
  subtitles: 'bold', options: {}, exports: {}, season: [],
}

/* Normalisation ------------------------------------------------------------------------------------------------------------- */

test('série faceless vide : défauts de la maquette (20 vidéos de 8 min en 16:9, peinture, kora), déroulé par défaut, rien d’inventé', () => {
  for (const v of [undefined, null, 'x', [1], 3]) assert.deepEqual(normalizeFaceless(v), EMPTY, String(v))
  assert.equal(JSON.stringify(Object.keys(normalizeFaceless())), JSON.stringify(Object.keys(EMPTY))) // ordre des clés
  assert.deepEqual(FACELESS_FORMAT_DEFAULT, EMPTY.format)
  assert.deepEqual(FACELESS_FORMAT, { episodes: [6, 10, 12, 20], minutes: [3, 5, 8, 10], ratio: ['16:9', '9:16'] })
  assert.deepEqual(FACELESS_STYLES, ['peinture', 'gravure', 'cinema', 'anim2d', 'papier'])
  assert.deepEqual(FACELESS_MUSIC, ['kora', 'orchestre', 'balafon', 'none'])
  assert.deepEqual(FACELESS_SUBTITLES, ['outline', 'bold', 'none'])
  assert.deepEqual(FACELESS_OUTLINE, OUTLINE)
  assert.deepEqual(PRODUCTION_KINDS, ['podcast', 'drama', 'faceless', 'conte'])
  assert.deepEqual(normalizeProductionData('faceless', { concept: 'Empires', hosts: [] }), { ...EMPTY, concept: 'Empires' })
  // Une copie du déroulé par défaut à chaque fois (modifier l'un ne touche pas l'autre).
  const a = normalizeFaceless()
  a.outline[0].title = 'x'
  assert.equal(normalizeFaceless().outline[0].title, 'L’accroche')
})

test('format, style, musique, sous-titres : choix connus seulement (nombres en texte acceptés), sinon le défaut', () => {
  assert.deepEqual(normalizeFaceless({ format: { episodes: '6', minutes: '3', ratio: '9:16' } }).format, { episodes: 6, minutes: 3, ratio: '9:16' })
  assert.deepEqual(normalizeFaceless({ format: { episodes: 24, minutes: 15, ratio: '1:1', extra: 1 } }).format, EMPTY.format)
  assert.deepEqual(normalizeFaceless({ format: [] }).format, EMPTY.format)
  const d = normalizeFaceless({ style: 'gravure', music: 'none', subtitles: 'bold' })
  assert.deepEqual([d.style, d.music, d.subtitles], ['gravure', 'none', 'bold'])
  const x = normalizeFaceless({ style: 'constructor', music: 'afrobeat', subtitles: '' })
  assert.deepEqual([x.style, x.music, x.subtitles], ['peinture', 'kora', 'bold']) // « Jaune gras » par défaut, comme la maquette
  // Une série enregistrée garde ses sous-titres.
  assert.equal(normalizeFaceless({ subtitles: 'outline' }).subtitles, 'outline')
})

test('bornes : concept 600, déroulé 8 (60, 12), narrateur (40, 60, une ligne), cases 20 et 10, 20 vidéos (70, 220), identifiants uniques', () => {
  const d = normalizeFaceless({
    concept: `a\u0000b\nc${'😀'.repeat(700)}`,
    outline: [{ id: 'é t', title: 'é'.repeat(80), duration: 'x'.repeat(20) }, { id: 'é t' }, 'x', ...Array.from({ length: 10 }, () => ({}))],
    narrator: { name: 'Ibra\nhim'.padEnd(60, 'x'), voice: '😀'.repeat(90), extra: 1 },
    options: { a: true, b: 'oui', ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`o${i}`, true])) },
    exports: Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`x${i}`, true])),
    season: [{ id: 'ep1', title: 'a\nb', summary: 'é'.repeat(300) }, { id: 'ep1' }, null, ...Array.from({ length: 30 }, () => ({ title: '😀'.repeat(90) }))],
  })
  assert.equal([...d.concept].length, 600)
  assert.ok(d.concept.startsWith('ab\nc'))
  assert.equal(d.outline.length, 8)
  assert.deepEqual(d.outline[0], { id: 't', title: 'é'.repeat(60), duration: 'x'.repeat(12) })
  assert.equal(d.outline[1].id, 'o2')
  assert.equal(new Set(d.outline.map((o) => o.id)).size, 8)
  assert.deepEqual(Object.keys(d.narrator), ['name', 'voice', 'voiceId'])
  assert.equal([...d.narrator.name].length, 40)
  assert.ok(!d.narrator.name.includes('\n'))
  assert.equal([...d.narrator.voice].length, 60)
  assert.equal(Object.keys(d.options).length, 20)
  assert.equal(d.options.b, false)
  assert.equal(Object.keys(d.exports).length, 10)
  assert.equal(d.season.length, 20)
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'ab', summary: 'é'.repeat(220) })
  assert.equal(d.season[1].id, 'ep2')
  assert.equal([...d.season[19].title].length, 70)
  assert.equal(new Set(d.season.map((e) => e.id)).size, 20)
  // Déroulé vide gardé vide ; narrateur pas un objet → vide ; saison pas une liste → [].
  const e = normalizeFaceless({ outline: [], narrator: 'Ibrahim', season: 'x' })
  assert.deepEqual([e.outline, e.narrator, e.season], [[], { name: '', voice: '', voiceId: '' }, []])
  assert.deepEqual(FACELESS_LIMITS, {
    title: 80, concept: 600, outline: 8, segmentTitle: 60, segmentDuration: 12, narratorName: 40, narratorVoice: 60, options: 20, exports: 10,
    season: 20, episodeTitle: 70, episodeSummary: 220,
  })
  assert.equal(normalizeTitle('Empires\nd’Afrique'), 'Empiresd’Afrique')
})

test('taille : une série pleine (accents, puis emoji), 20 vidéos comprises, reste sous 32 Ko', () => {
  for (const c of ['é', '😀']) {
    const full = normalizeFaceless({
      concept: c.repeat(600),
      outline: Array.from({ length: 8 }, (_, i) => ({ id: `o${i}`.padEnd(24, 'x'), title: c.repeat(60), duration: c.repeat(12) })),
      narrator: { name: c.repeat(40), voice: c.repeat(60), voiceId: 'Charlie' },
      options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${i}`.padEnd(40, 'o'), true])),
      exports: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${i}`.padEnd(40, 'x'), true])),
      season: Array.from({ length: 20 }, (_, i) => ({ id: `ep${i + 1}`, title: c.repeat(70), summary: c.repeat(220) })),
    })
    assert.ok(dataBytes(full) < MAX_DATA_BYTES, `${c} : ${dataBytes(full)}`)
  }
})

test('voix ElevenLabs du narrateur : une voix du catalogue, sinon vide (Brian, la voix par défaut)', () => {
  assert.deepEqual(FACELESS_VOICES, VOICES.map((v) => v.id))
  assert.equal(FACELESS_VOICES.length, 8)
  assert.equal(FACELESS_VOICE_DEFAULT, 'Brian')
  for (const id of FACELESS_VOICES) assert.equal(normalizeFaceless({ narrator: { voiceId: id } }).narrator.voiceId, id)
  // Voix inconnue, casse différente, autre type : vide (la voix par défaut au lancement) ; les autres champs du narrateur, inchangés.
  for (const v of ['brian', 'Bob', ' Brian', 3, null, ['Brian'], { id: 'Brian' }]) assert.equal(normalizeFaceless({ narrator: { voiceId: v } }).narrator.voiceId, '', String(v))
  assert.deepEqual(normalizeFaceless({ narrator: { name: 'Awa', voice: 'douce', voiceId: 'Sarah' } }).narrator, { name: 'Awa', voice: 'douce', voiceId: 'Sarah' })
  // Une production enregistrée avant le choix de la voix (sans `voiceId`) : vide, donc Brian.
  assert.equal(normalizeFaceless({ narrator: { name: 'Ibrahim', voice: 'grave' } }).narrator.voiceId, '')
  assert.equal(narratorVoice('').id, 'Brian')
  assert.equal(narratorVoice('inconnue').id, 'Brian')
  assert.equal(narratorVoice('Aria').trait, 'Expressive, vive')
  assert.equal(voiceLine(narratorVoice('Laura')), 'Laura · pétillante, jeune')
})

/* Affichage ----------------------------------------------------------------------------------------------------------------- */

test('vidéos : « Sujet à venir », compte au féminin, case finale « + 14 vidéos à écrire », « Vidéo 3 » sans titre', () => {
  const none = facelessEpisodes(EMPTY.format)
  assert.equal(none.items.length, 6)
  assert.equal(none.total, 20)
  assert.equal(none.meta, '20 à écrire')
  assert.equal(none.more, '+ 14 vidéos à écrire')
  assert.deepEqual(none.items[0], { id: 'ep1', title: 'Sujet à venir', status: 'todo' })
  const season = [{ title: 'Mansa Musa', summary: ' 1324 ' }, { title: 'Soundiata', summary: '' }, { title: ' ', summary: '' }, ...Array.from({ length: 3 }, (_, i) => ({ title: `V${i}`, summary: '' }))]
  const some = facelessEpisodes(EMPTY.format, 6, season)
  assert.equal(some.meta, '6 écrites · 14 à écrire')
  assert.equal(some.more, '+ 14 vidéos à écrire')
  assert.deepEqual(some.items[0], { id: 'ep1', title: 'Mansa Musa', summary: '1324', status: 'written' })
  assert.equal(some.items[2].title, 'Vidéo 3')
  assert.equal(facelessEpisodes({ episodes: 6 }, 6, season.slice(0, 1)).meta, '1 écrite · 5 à écrire')
  const all = facelessEpisodes({ episodes: 10 }, 6, Array.from({ length: 10 }, () => ({ title: 'x', summary: '' })))
  assert.deepEqual([all.meta, all.more], ['10 écrites', '+ 4 vidéos écrites'])
  assert.equal(facelessEpisodes({ episodes: 7 }).total, 20) // format inconnu : le défaut
  assert.equal(facelessTodoText(6, 20), 'Vidéos 7 à 20 : à écrire dans l’onglet Chaîne')
  assert.equal(facelessTodoText(19, 20), 'Vidéo 20 : à écrire dans l’onglet Chaîne')
  assert.equal(facelessTodoText(20, 20), null)
  assert.equal(FACELESS.unitsFootnote, facelessTodoText(6, 20))
  assert.equal(FACELESS.more, none.more)
})

test('vidéos : une vidéo écrite garde l’identifiant enregistré (celui de l’API), seules celles à écrire prennent leur rang', () => {
  // Saison enregistrée avec d'autres identifiants que les rangs (normalisée comme par l'API) : le script et la génération de la
  // vidéo 1 visent `mansa`, pas `ep1` ; une vidéo à écrire ne reprend pas un identifiant déjà pris (`ep3` est la vidéo 2).
  const d = normalizeFaceless({ format: { episodes: 6 }, season: [{ id: 'mansa', title: 'Mansa Musa', summary: '1324' }, { id: 'ep3', title: 'Soundiata', summary: '' }] })
  const r = facelessEpisodes(d.format, 6, d.season)
  assert.deepEqual(r.items.map((it) => [it.id, it.status]), [['mansa', 'written'], ['ep3', 'written'], ['ep3-2', 'todo'], ['ep4', 'todo'], ['ep5', 'todo'], ['ep6', 'todo']])
  assert.equal(new Set(r.items.map((it) => it.id)).size, r.items.length)
  // Saison écrite par l'IA (ep1, ep2…) : les identifiants ne changent pas.
  const w = normalizeFaceless({ format: { episodes: 6 }, season: [{ id: 'ep1', title: 'A', summary: '' }, { id: 'ep2', title: 'B', summary: '' }] })
  assert.deepEqual(facelessEpisodes(w.format, 6, w.season).items.map((it) => it.id), ['ep1', 'ep2', 'ep3', 'ep4', 'ep5', 'ep6'])
})

test('chapitres du déroulé par défaut : 0:00, 0:30, 2:00, 7:00 ; narrateur, style, musique, nom de la série', () => {
  assert.deepEqual(facelessChapters(FACELESS_OUTLINE).map((c) => c.t), [0, 30, 120, 420])
  assert.deepEqual(facelessChapters(FACELESS_OUTLINE).map((c) => c.label), OUTLINE.map((o) => o.title))
  // « Images + voix off » (par défaut) : la voix ElevenLabs choisie, Brian sans choix ; clips animés : la voix décrite. Un ancien prénom
  // enregistré (`name`) n'est plus affiché : ni en second sur la tuile (`role`), ni dans les libellés (`whose`).
  assert.deepEqual(narratorTile({ name: ' Ibrahim ', voice: 'grave de conteur', voiceId: 'George' }), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'George · chaleureux, narrateur', voiceId: 'George' })
  assert.deepEqual(narratorTile({ name: '', voice: ' ', voiceId: '' }), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'Brian · grave, profond', voiceId: 'Brian' })
  assert.deepEqual(narratorTile(undefined), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'Brian · grave, profond', voiceId: 'Brian' })
  assert.deepEqual(narratorTile({ name: ' Ibrahim ', voice: 'grave de conteur', voiceId: 'George' }, { engine: 'clips' }), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'grave de conteur' })
  assert.deepEqual(narratorTile({ name: '', voice: ' ' }, { engine: 'clips' }), { id: 'narrator', name: 'Narrateur', whose: 'du narrateur', voice: 'à décrire' })
  assert.equal(narratorTile({ name: 'Moussa' }).whose, 'du narrateur') // libellés « Écouter la voix du narrateur »
  assert.equal(facelessStyle('gravure').name, 'Gravure ancienne')
  assert.equal(facelessStyle('x').id, 'peinture')
  assert.match(facelessStyle('papier').stage, /^linear-gradient\(/)
  assert.equal(facelessMusic('none').name, 'Sans musique')
  assert.equal(facelessMusic(undefined).id, 'kora')
  assert.equal(seriesName('  '), 'Ta série')
  assert.equal(seriesName(' Empires '), 'Empires')
  assert.equal(minutesLabel(8), '≈ 8 min')
  assert.equal(RATIO_LABELS['16:9'], '16:9 · YouTube')
  // Chaque style a sa pastille et son décor du lecteur ; chaque musique, sa pastille.
  for (const s of FACELESS.styles) assert.ok(s.name && s.desc && s.swatch && s.stage, s.id)
  for (const m of FACELESS.music) assert.ok(m.name && m.desc && m.swatch, m.id)
})

test('montage : habillage coché par défaut (logo PRO décoché), exports cochés selon les choix, YouTube vertical en 9:16', () => {
  const f = facelessFinishes(EMPTY)
  assert.deepEqual(f.map((x) => x.id), ['title', 'maps', 'chapters', 'logo'])
  assert.deepEqual(f.map((x) => x.checked), [true, true, true, false])
  assert.ok(f[3].pro)
  assert.deepEqual(facelessFinishes({ ...EMPTY, options: { maps: false, logo: true } }).map((x) => x.checked), [true, false, true, true])
  const x = facelessExports(EMPTY)
  assert.deepEqual(x.map((e) => [e.id, e.meta]), [['youtube', '1920 × 1080'], ['shorts', '9:16'], ['thumb', '1280 × 720']])
  assert.ok(x.every((e) => !Object.hasOwn(e, 'checked')))
  assert.ok(x[2].still)
  const tall = facelessExports({ ...EMPTY, format: { ...EMPTY.format, ratio: '9:16' }, exports: { shorts: true } })
  assert.equal(tall[0].meta, '1080 × 1920')
  assert.equal(tall[1].checked, true)
  assert.equal(FACELESS.exports[0].meta, '1920 × 1080') // l'exemple n'est pas modifié
})

/* Parité avec l'API --------------------------------------------------------------------------------------------------------- */

// Le site et l'API normalisent chacun de leur côté (pas de paquet partagé) : quand l'API est dans le même dépôt, les deux doivent
// rendre exactement la même chose.
const API = fileURLToPath(new URL('../../api/src/productions.js', import.meta.url))

test('même normalisation que l’API (apps/api/src/productions.js)', { skip: !existsSync(API) && 'API absente' }, async () => {
  const server = await import(pathToFileURL(API).href)
  const inputs = [
    undefined, {}, EMPTY, 'x', [1],
    { concept: 'a\u0000b\nc\td', format: { episodes: '10', minutes: 5, ratio: '9:16' }, style: 'cinema', music: 'none', subtitles: 'none', title: 'ignoré' },
    { format: { episodes: [6], minutes: true, ratio: ['9:16'] }, style: 'constructor', music: {}, subtitles: '' },
    { outline: [{ id: 'é t', title: 1, duration: null }, { id: 'é t' }, 'x', ...Array.from({ length: 12 }, () => ({ id: 'x', title: '😀'.repeat(70), duration: '😀'.repeat(20) }))] },
    { outline: [], narrator: { name: 'Ibra\nhim', voice: 'é'.repeat(80), x: 1 } },
    { narrator: 'Ibrahim' }, { narrator: [] }, { narrator: { name: 3, voice: null } },
    { narrator: { voiceId: 'George' } }, { narrator: { name: 'Awa', voiceId: 'brian' } }, { narrator: { voiceId: 7 } }, { narrator: { voiceId: ['Brian'] } },
    { options: { a: true, b: 'oui', ['c'.repeat(41)]: true }, exports: { youtube: false, thumb: true }, extra: { x: 1 } },
    { concept: '😀'.repeat(700) },
    { season: [{ id: 'ep1', title: 'a\nb', summary: 'é'.repeat(300), x: 1 }, null, { id: 'ep1', title: 3 }, ...Array.from({ length: 30 }, () => ({ title: '😀'.repeat(90), summary: 's' }))] },
    { season: 'pas une liste', outline: { a: 1 } },
  ]
  for (const v of inputs) {
    assert.deepEqual(normalizeFaceless(v), server.normalizeFaceless(v))
    assert.equal(JSON.stringify(normalizeFaceless(v)), JSON.stringify(server.normalizeFaceless(v))) // à l'octet près (ordre des clés compris)
  }
  assert.deepEqual(server.FACELESS_FORMAT, FACELESS_FORMAT)
  assert.deepEqual(server.FACELESS_STYLES, FACELESS_STYLES)
  assert.deepEqual(server.FACELESS_MUSIC, FACELESS_MUSIC)
  assert.deepEqual(server.FACELESS_SUBTITLES, FACELESS_SUBTITLES)
  assert.deepEqual(server.FACELESS_OUTLINE, FACELESS_OUTLINE)
  assert.deepEqual(server.FACELESS_NARRATOR, { name: FACELESS_LIMITS.narratorName, voice: FACELESS_LIMITS.narratorVoice })
  assert.deepEqual(server.FACELESS_VOICES, FACELESS_VOICES)
  assert.deepEqual(server.FACELESS_SEASON_LIMITS, { episodes: FACELESS_LIMITS.season, title: FACELESS_LIMITS.episodeTitle, summary: FACELESS_LIMITS.episodeSummary })
  assert.equal(server.MAX_DATA_BYTES, MAX_DATA_BYTES)
  assert.deepEqual(server.KINDS, PRODUCTION_KINDS)
  assert.deepEqual(server.normalizeProduction('faceless', 'Empires\nd’Afrique', { concept: 'x' }), { title: normalizeTitle('Empires\nd’Afrique'), data: normalizeProductionData('faceless', { concept: 'x' }) })
})

test('vidéos prêtes : « 1 prête sur 20 » à côté du sélecteur et de la grille (comme la maquette), pluriel, zéro', () => {
  const season = [{ id: 'ep1', title: 'Mansa Musa', summary: '' }]
  assert.equal(facelessEpisodes(EMPTY.format, 6, season, { ready: 1 }).meta, '1 prête sur 20')
  assert.equal(facelessEpisodes(EMPTY.format, 6, season, { ready: 2 }).meta, '2 prêtes sur 20')
  assert.equal(facelessEpisodes(EMPTY.format, 20, [], { ready: 0 }).meta, '0 prête sur 20')
  assert.equal(facelessEpisodes({ episodes: 6 }, 6, season, { ready: 0 }).meta, '0 prête sur 6')
  assert.equal(facelessEpisodes(EMPTY.format, 6, season).meta, '1 écrite · 19 à écrire') // sans `ready` : inchangé
})

test('titre court de la vignette d’une vidéo prête (« MANSA MUSA » en capitales par la feuille de style)', () => {
  assert.equal(shortTitle('Mansa Musa, l’homme le plus riche de l’histoire'), 'Mansa Musa')
  assert.equal(shortTitle('Soundiata Keïta, le roi lion du Mandé'), 'Soundiata Keïta')
  assert.equal(shortTitle('Tombouctou\u00a0: la ville du savoir'), 'Tombouctou')
  assert.equal(shortTitle('Kong – la ville des marchands'), 'Kong')
  assert.equal(shortTitle('Le Mogho Naba et le royaume mossi'), 'Le Mogho Naba et le royaume mossi')
  assert.equal(shortTitle(', rien avant'), ', rien avant')
  assert.equal(shortTitle(undefined), '')
})

test('libellés du panneau : onglet « Chaîne », titre « Faceless », sous-titres « Jaune gras » par défaut', () => {
  assert.deepEqual(FACELESS.steps.map((s) => [s.key, s.label]), [['concept', 'Chaîne'], ['cast', 'Style'], ['units', 'Vidéos'], ['edit', 'Montage']])
  assert.equal(FACELESS.stepsLabel, 'Étapes de la chaîne')
  assert.equal(FACELESS.panelTitle, 'Faceless')
  assert.equal(FACELESS.title, 'Vidéo faceless') // nom accessible du panneau, comme la liste des formats
  assert.equal(FACELESS_SUBTITLES_DEFAULT, 'bold')
  assert.equal(FACELESS.subtitles.options.find((o) => o.id === FACELESS_SUBTITLES_DEFAULT).label, 'Jaune gras')
  assert.ok(!/Prompt/.test(FACELESS.unitsFootnote))
})
