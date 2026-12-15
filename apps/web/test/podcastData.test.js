import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { PODCAST } from '../src/components/project/examples.js'
import {
  MAX_DATA_BYTES, PODCAST_FORMAT, PODCAST_HOSTS, PODCAST_LIMITS, PODCAST_OUTLINE, PODCAST_STUDIOS, PODCAST_SUBTITLES, dataBytes, durationSeconds, episodesTodoText,
  hostMention, introLabel, namedHosts, normalizePodcast, normalizeTitle, podcastChapters, podcastEpisodePrompt, podcastEpisodes, podcastMentions, podcastPromptEmpty,
  podcastWaitText, text,
} from '../src/lib/podcastData.js'
import { mentionParts } from '../src/lib/projectKit.js'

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
  subtitles: 'none',
  options: {},
  exports: {},
  season: [],
}

test('podcast vide : défauts du contrat, libellés et plateaux du podcast d’exemple', () => {
  for (const v of [undefined, null, {}, [], 'x', 42]) assert.deepEqual(normalizePodcast(v), EMPTY)
  assert.deepEqual(PODCAST_OUTLINE.map((o) => [o.title, o.duration]), PODCAST.concept.outline.map((o) => [o.title, o.meta]))
  assert.deepEqual(PODCAST_STUDIOS, PODCAST.studios.map((s) => s.id))
  assert.deepEqual(PODCAST_SUBTITLES, PODCAST.subtitles.options.map((o) => o.id))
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

test('saison écrite : 24 épisodes au plus, titre 70 et résumé 220 sur une ligne, identifiants uniques, absente → []', () => {
  for (const v of [undefined, null, 'x', { ep1: {} }]) assert.deepEqual(normalizePodcast({ season: v }).season, [])
  const d = normalizePodcast({ season: [
    { id: 'ep1', title: 'Le prix\n du riz', summary: 'Ligne 1\nligne 2', extra: true }, 'x', null,
    { id: 'ep1', title: 42 }, { title: '😀'.repeat(80), summary: 'é'.repeat(300) },
    ...Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, title: `T${i}`, summary: `S${i}` })),
  ] })
  assert.equal(d.season.length, PODCAST_LIMITS.season)
  assert.deepEqual(d.season.slice(0, 2), [{ id: 'ep1', title: 'Le prix du riz', summary: 'Ligne 1ligne 2' }, { id: 'ep2', title: '42', summary: '' }])
  assert.deepEqual([[...d.season[2].title].length, d.season[2].summary.length], [PODCAST_LIMITS.episodeTitle, PODCAST_LIMITS.episodeSummary])
  assert.deepEqual([PODCAST_LIMITS.season, PODCAST_LIMITS.episodeTitle, PODCAST_LIMITS.episodeSummary], [24, 70, 220])
  assert.deepEqual(normalizePodcast(d), d) // idempotente
})

test('taille : un podcast plein, saison accentuée de 24 épisodes comprise, reste sous 32 Ko', () => {
  const big = normalizePodcast({
    concept: '😀'.repeat(600), outline: Array.from({ length: 8 }, (_, i) => ({ id: `${i}`.repeat(24), title: '😀'.repeat(60), duration: '😀'.repeat(12) })),
    hosts: [{ name: '😀'.repeat(40), voice: '😀'.repeat(40) }, { name: '😀'.repeat(40), voice: '😀'.repeat(40) }],
    season: Array.from({ length: 24 }, (_, i) => ({ id: `ep${i + 1}`, title: 'é'.repeat(70), summary: 'é'.repeat(220) })),
  })
  assert.equal(MAX_DATA_BYTES, 32 * 1024)
  assert.ok(dataBytes(big) > 16 * 1024 && dataBytes(big) < MAX_DATA_BYTES, String(dataBytes(big)))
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

test('épisodes avec une saison écrite : titres écrits, puis « Sujet à venir » ; résumés, compte et case finale', () => {
  const season = normalizePodcast({ season: Array.from({ length: 6 }, (_, i) => ({ title: ` Titre ${i + 1} `, summary: `Résumé ${i + 1}` })) }).season
  season[1].title = '  '
  const e = podcastEpisodes({ episodes: 12 }, 12, season)
  assert.deepEqual(e.items.slice(0, 2), [
    { id: 'ep1', title: 'Titre 1', summary: 'Résumé 1', status: 'written' },
    { id: 'ep2', title: 'Épisode 2', summary: 'Résumé 2', status: 'written' },
  ])
  assert.deepEqual(e.items.slice(5, 7).map((x) => [x.id, x.title, x.status]), [['ep6', 'Titre 6', 'written'], ['ep7', 'Sujet à venir', 'todo']])
  assert.deepEqual([e.total, e.rest, e.written, e.meta, e.more], [12, 0, 6, '6 écrits · 6 à écrire', null])
  // Pas de saison : comme avant.
  const none = podcastEpisodes({ episodes: 24 }, 12)
  assert.deepEqual([none.written, none.meta, none.more], [0, '24 à écrire', '+ 12 épisodes à écrire'])
  // Saison complète au-delà de la grille ; saison plus longue que le format : rien d'écrit n'est caché.
  const full = normalizePodcast({ season: Array.from({ length: 24 }, (_, i) => ({ title: `T${i}` })) }).season
  const f = podcastEpisodes({ episodes: 24 }, 12, full)
  assert.deepEqual([f.items.length, f.meta, f.more], [12, '24 écrits', '+ 12 épisodes écrits'])
  const longer = podcastEpisodes({ episodes: 6 }, 12, season.slice(0, 1).concat(full.slice(0, 7)))
  assert.deepEqual([longer.total, longer.meta, longer.more], [8, '8 écrits', null])
  const mixed = podcastEpisodes({ episodes: 20 }, 12, full.slice(0, 13))
  assert.deepEqual([mixed.meta, mixed.more], ['13 écrits · 7 à écrire', '+ 8 épisodes'])
  assert.equal(podcastEpisodes({ episodes: 6 }, 12, normalizePodcast({ season: [{ title: 'A' }] }).season).meta, '1 écrit · 5 à écrire')
  assert.equal(podcastEpisodes({ episodes: 12 }, 11, []).more, '+ 1 épisode à écrire')
})

test('épisodes prêts : « 1 prêt sur 12 » à côté du sélecteur et de la grille (comme la maquette), pluriel, zéro', () => {
  const season = normalizePodcast({ season: Array.from({ length: 12 }, (_, i) => ({ title: `T${i}` })) }).season
  assert.equal(podcastEpisodes({ episodes: 12 }, 12, season, { ready: 1 }).meta, '1 prêt sur 12')
  assert.equal(podcastEpisodes({ episodes: 12 }, 12, season, { ready: 3 }).meta, '3 prêts sur 12')
  assert.equal(podcastEpisodes({ episodes: 24 }, 12, [], { ready: 0 }).meta, '0 prêt sur 24')
  // Le total est celui de la saison, pas de la grille ; sans `ready`, le compte des épisodes écrits reste.
  assert.equal(podcastEpisodes({ episodes: 20 }, 12, season, { ready: 2 }).meta, '2 prêts sur 20')
  assert.equal(podcastEpisodes({ episodes: 12 }, 12, season).meta, '12 écrits')
})

test('montage et lecteur : générique au nom de l’émission, sous-titres « Aucun » par défaut, texte du lecteur vide', () => {
  assert.equal(introLabel(' Le Grin '), 'Générique «\u00a0Le Grin\u00a0» (5\u00a0s)')
  assert.equal(introLabel(''), 'Générique de l’émission (5\u00a0s)')
  assert.equal(introLabel(undefined), 'Générique de l’émission (5\u00a0s)')
  assert.equal(normalizePodcast().subtitles, 'none')
  assert.equal(normalizePodcast({ subtitles: 'bold' }).subtitles, 'bold')
  assert.equal(normalizePodcast({ subtitles: 'word' }).subtitles, 'none')
  // Lecteur sans vidéo : texte seul, comme la maquette ; vrai selon l'état (rien n'est écrit dans l'onglet Émission pour un épisode écrit).
  assert.deepEqual(podcastWaitText(3), ['Épisode 3 pas encore écrit.', 'Écris la saison depuis l’onglet Émission.'])
  assert.deepEqual(podcastWaitText(9, { written: 6 }), ['Épisode 9 pas encore écrit.', 'Réécris la saison depuis l’onglet Émission.'])
  assert.deepEqual(podcastWaitText(1, { isWritten: true, written: 12 }), ['Épisode 1 pas encore généré.', 'Écris son script dans l’onglet Épisodes, puis génère-le.'])
  assert.deepEqual(podcastWaitText(1, { isWritten: true, written: 12, script: true }), ['Épisode 1 pas encore généré.', 'Génère-le depuis l’onglet Épisodes.'])
})

// Le site et l'API normalisent chacun de leur côté (pas de paquet partagé) : quand l'API est dans le même dépôt, les deux doivent
// rendre exactement la même chose.
const API = fileURLToPath(new URL('../../api/src/productions.js', import.meta.url))
test('prompt d’un épisode écrit : @Studio, animateurs en mentions, titre, résumé, déroulé, durée et cadre', () => {
  const data = normalizePodcast({
    hosts: [{ name: 'Aminata' }, { name: 'Koffi' }],
    season: [{ title: 'Mobile Money : qui gagne vraiment ?', summary: 'Le calcul des frais, opérateur par opérateur' }, { title: 'La tontine', summary: '' }],
  })
  assert.equal(podcastEpisodePrompt(data, 0),
    'Podcast vidéo, plateau @Studio : salon, table basse, deux micros, thé à la menthe. @Aminata et @Koffi, face à face. '
    + 'Épisode 1 : « Mobile Money : qui gagne vraiment ? ». Le calcul des frais, opérateur par opérateur. '
    + 'Déroulé : Le thé (0:40), Le sujet (≈ 3 min), La question des auditeurs (1 min), Le mot de la fin (30 s). Durée ≈ 5 min, cadre 16:9.')
  // Rien d'inventé : résumé vide omis, plateau et format suivis.
  const other = { ...data, studio: 'tv', format: { episodes: 6, minutes: 10, ratio: '9:16' }, outline: [{ id: 'a', title: ' Intro ', duration: '' }, { id: 'b', title: '  ', duration: '1 min' }] }
  assert.equal(podcastEpisodePrompt(other, 1),
    'Podcast vidéo, plateau @Studio : plateau TV, fond LED, bureau en arc, deux caméras. @Aminata et @Koffi, face à face. Épisode 2 : « La tontine ». Déroulé : Intro. Durée ≈ 10 min, cadre 9:16.')
  // Épisode pas encore écrit, index invalide : pas de prompt.
  for (const i of [2, -1, 1.5, '0', undefined]) assert.equal(podcastEpisodePrompt(data, i), '')
  assert.equal(podcastEpisodePrompt(undefined, 0), '')
})

test('prompt : seuls les animateurs nommés sont mentionnés, et seules ces mentions sont surlignées', () => {
  const season = [{ title: '', summary: 'Écrire à @Koffi@mail ou à moi@exemple.ci ?' }]
  const none = normalizePodcast({ season, outline: [] })
  assert.equal(podcastEpisodePrompt(none, 0), 'Podcast vidéo, plateau @Studio : salon, table basse, deux micros, thé à la menthe. Deux animateurs, face à face. Épisode 1. Écrire à @Koffi@mail ou à moi@exemple.ci ? Durée ≈ 5 min, cadre 16:9.')
  assert.deepEqual(podcastMentions(none.hosts), ['Studio'])
  const one = normalizePodcast({ season, outline: [], hosts: [{ name: '' }, { name: ' Mame Coumba ' }] })
  assert.match(podcastEpisodePrompt(one, 0), /\. @Mame-Coumba et son co-animateur, face à face\. /)
  assert.deepEqual(podcastMentions(one.hosts), ['Studio', 'Mame-Coumba'])
  const marked = (d) => mentionParts(podcastEpisodePrompt(d, 0), podcastMentions(d.hosts)).filter((p) => p.mention).map((p) => p.text)
  assert.deepEqual(marked(none), ['@Studio']) // @Koffi n'est pas un animateur : pas surligné
  assert.deepEqual(marked(normalizePodcast({ season, hosts: [{ name: 'Koffi' }, { name: 'Awa' }] })), ['@Studio', '@Koffi', '@Awa', '@Koffi'])
  assert.equal(hostMention('N’Golo Kanté'), '@N-Golo-Kanté')
  assert.equal(hostMention('2Pac'), null)
  assert.equal(hostMention('  '), null)
  assert.equal(hostMention(undefined), null)
})

test('épisode pas écrit : texte du prompt absent ; note des épisodes à écrire', () => {
  assert.equal(podcastPromptEmpty(), 'Pas encore de prompt. Écris la saison dans l’onglet Émission. Le prompt est écrit avec l’épisode.')
  assert.equal(podcastPromptEmpty(' Le match des trois villes '), 'Pas encore de prompt. Idée : Le match des trois villes. Le prompt est écrit avec l’épisode.')
  assert.equal(podcastPromptEmpty('Qui gagne ?'), 'Pas encore de prompt. Idée : Qui gagne ? Le prompt est écrit avec l’épisode.')
  assert.equal(episodesTodoText(6, 12), 'Épisodes 7 à 12 : à écrire dans l’onglet Émission')
  assert.equal(episodesTodoText(0, 12), 'Épisodes 1 à 12 : à écrire dans l’onglet Émission')
  assert.equal(episodesTodoText(11, 12), 'Épisode 12 : à écrire dans l’onglet Émission')
  assert.equal(episodesTodoText(12, 12), null)
  assert.equal(episodesTodoText(12, 6), null)
})

test('même normalisation que l’API (apps/api/src/productions.js)', { skip: !existsSync(API) && 'API absente' }, async () => {
  const server = await import(pathToFileURL(API).href)
  const inputs = [
    undefined, {}, EMPTY,
    { concept: 'a\u0000b\nc', format: { episodes: '20', minutes: 15, ratio: '9:16' }, studio: 'tv', title: 'ignoré' },
    { format: { episodes: [6], minutes: true, ratio: ['9:16'] } },
    { outline: [{ id: 'é t', title: 1, duration: null }, { id: 'é t' }, 'x'], hosts: [{ id: '', name: 'Awa', voice: 'grave' }] },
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
