import { test } from 'node:test'
import assert from 'node:assert/strict'
import { durationLabel, initials, itemLabel, mentionNames, mentionOf, mentionParts, mmss, seasonEpisodes, proChecked, projectCrumb, rangeLabel, readySummary, readyText, statusLabel, stepNav, timelineSegments, timelineTail, unitWords, nounForms, withProDefaults } from '../src/lib/projectKit.js'

test('les mentions @ sont isolées, lettres accentuées comprises', () => {
  assert.deepEqual(mentionParts('@Inès parle à @Gaïndé.'), [
    { text: '@Inès', mention: true },
    { text: ' parle à ', mention: false },
    { text: '@Gaïndé', mention: true },
    { text: '.', mention: false },
  ])
  assert.deepEqual(mentionParts('Plan large, @Studio · Grin'), [
    { text: 'Plan large, ', mention: false },
    { text: '@Studio', mention: true },
    { text: ' · Grin', mention: false },
  ])
})

test('texte sans mention, chaîne vide, valeur absente', () => {
  assert.deepEqual(mentionParts('Deux amis, un thé.'), [{ text: 'Deux amis, un thé.', mention: false }])
  assert.deepEqual(mentionParts(''), [])
  assert.deepEqual(mentionParts(null), [])
  assert.deepEqual(mentionParts(undefined), [])
})

test('un @ seul, suivi d’un chiffre ou collé à un mot n’est pas une mention', () => {
  assert.deepEqual(mentionParts('écris à awa@qreativ.com @ 12h, @3'), [{ text: 'écris à awa@qreativ.com @ 12h, @3', mention: false }])
  assert.deepEqual(mentionParts('@@Awa'), [{ text: '@', mention: false }, { text: '@Awa', mention: true }])
})

test('avec une liste de noms connus, seules ces mentions sont surlignées (casse et accents ignorés)', () => {
  assert.deepEqual(mentionParts('@Ines et @Bouki', ['@Inès']), [
    { text: '@Ines', mention: true },
    { text: ' et @Bouki', mention: false },
  ])
  assert.deepEqual(mentionNames('@Awa, @Kofi puis @awa', null), ['Awa', 'Kofi'])
})

test('mentions composées : trait d’union ou tiret bas à l’intérieur du nom, jamais en fin (comme lib/mentions.js)', () => {
  assert.deepEqual(mentionParts('@Mame-Coumba et @flux-3 et @Jean_Paul'), [
    { text: '@Mame-Coumba', mention: true },
    { text: ' et ', mention: false },
    { text: '@flux-3', mention: true },
    { text: ' et ', mention: false },
    { text: '@Jean_Paul', mention: true },
  ])
  assert.deepEqual(mentionParts('@Awa- et @Kofi--x'), [
    { text: '@Awa', mention: true },
    { text: '- et ', mention: false },
    { text: '@Kofi', mention: true },
    { text: '--x', mention: false },
  ])
  assert.deepEqual(mentionParts('@Mame-Coumba et @Mame', ['Mame-Coumba']), [
    { text: '@Mame-Coumba', mention: true },
    { text: ' et @Mame', mention: false },
  ])
  assert.deepEqual(mentionNames('@neons-de-nuit puis @Neons-de-Nuit'), ['neons-de-nuit'])
})

test('mmss : minutes:secondes, heures au besoin, valeurs invalides à zéro', () => {
  assert.equal(mmss(0), '0:00')
  assert.equal(mmss(64), '1:04')
  assert.equal(mmss(200), '3:20')
  assert.equal(mmss(59.9), '0:59')
  assert.equal(mmss(3725), '1:02:05')
  assert.equal(mmss(-3), '0:00')
  assert.equal(mmss('abc'), '0:00')
  assert.equal(mmss(undefined), '0:00')
})

test('durée lisible comme dans les maquettes', () => {
  assert.equal(durationLabel(48), '48 s')
  assert.equal(durationLabel(300), '5 min')
  assert.equal(durationLabel(484), '8 min 04')
  assert.equal(durationLabel(92), '1 min 32')
  assert.equal(durationLabel(3720), '1 h 02')
  assert.equal(durationLabel(0), '0 s')
  assert.equal(rangeLabel(44, 68), '0:44–1:08')
})

test('frise : parts proportionnelles, plages et libellés à partir des durées', () => {
  const segs = timelineSegments([
    { id: 'a', title: 'Intro', duration: 12 },
    { id: 'b', title: 'Couplet 1', duration: 32 },
    { id: 'c', title: 'Refrain', duration: 24 },
  ])
  assert.deepEqual(segs.map((s) => [s.start, s.end, s.flex, s.range]), [[0, 12, 12, '0:00–0:12'], [12, 44, 32, '0:12–0:44'], [44, 68, 24, '0:44–1:08']])
  assert.equal(segs[2].label, 'Refrain · 0:44–1:08')
  assert.equal(segs[0].id, 'a')
  assert.ok(Math.abs(segs.reduce((n, s) => n + s.share, 0) - 1) < 1e-9)
})

test('frise : bornes explicites, total imposé, total nul et liste vide', () => {
  const segs = timelineSegments([{ title: 'Pont', start: 150, end: 176 }], 200)
  assert.equal(segs[0].duration, 26)
  assert.equal(segs[0].share, 0.13)
  assert.equal(segs[0].range, '2:30–2:56')
  const zero = timelineSegments([{ title: 'A' }, { title: 'B', duration: 0 }])
  assert.deepEqual(zero.map((s) => [s.share, s.flex]), [[0, 1], [0, 1]])
  assert.deepEqual(timelineSegments([]), [])
  assert.deepEqual(timelineSegments(null), [])
  // Une fin avant le début est ramenée au début : jamais de durée négative.
  assert.equal(timelineSegments([{ start: 10, end: 4 }])[0].duration, 0)
})

test('repères des unités : numéros ou lettres', () => {
  assert.deepEqual([0, 1, 2].map((i) => itemLabel(i)), ['1', '2', '3'])
  assert.deepEqual([0, 1, 2].map((i) => itemLabel(i, 'letter')), ['A', 'B', 'C'])
  assert.equal(itemLabel(25, 'letter'), 'Z')
  assert.equal(itemLabel(26, 'letter'), 'AA')
  assert.equal(itemLabel(-1), '')
  assert.equal(itemLabel(1.5), '')
})

test('initiales d’un personnage', () => {
  assert.equal(initials('Mame Coumba'), 'MC')
  assert.equal(initials('Leuk'), 'L')
  assert.equal(initials('@gaïndé'), 'G')
  assert.equal(initials(''), '')
})

test('accords selon le genre de l’unité', () => {
  assert.deepEqual(unitWords({ noun: 'épisode' }), { noun: 'épisode', the: 'l’épisode', pronoun: 'le', ready: 'prêt', readyPlural: 'prêts', written: 'écrit', generated: 'généré' })
  const v = unitWords({ noun: 'vidéo', feminine: true })
  assert.equal(v.the, 'la vidéo')
  assert.equal(v.generated, 'générée')
  assert.equal(unitWords({ noun: 'scène', feminine: true }).the, 'la scène')
})

test('libellés d’état et résumé « n prêts sur N »', () => {
  assert.equal(statusLabel('ready', { noun: 'épisode' }), 'Prêt')
  assert.equal(statusLabel('ready', { noun: 'version', feminine: true }), 'Prête')
  assert.equal(statusLabel('todo', {}), 'À écrire')
  assert.equal(statusLabel('todo', { todo: 'À générer' }), 'À générer')
  assert.equal(statusLabel('busy'), 'En cours')
  assert.equal(statusLabel('written', { noun: 'épisode' }), 'Écrit')
  assert.equal(statusLabel('written', { noun: 'version', feminine: true }), 'Écrite')
  const eps = [{ status: 'ready' }, { status: 'todo' }, { status: 'todo' }]
  assert.equal(readySummary(eps, { noun: 'épisode' }), '1 prêt sur 3')
  assert.equal(readySummary([{ status: 'ready' }, { status: 'ready' }, { status: 'ready' }, {}], { noun: 'scène', feminine: true }), '3 prêtes sur 4')
  assert.equal(readySummary([], {}), '0 prêt sur 0')
})

test('exports : le premier gratuit et coché, les suivants PRO et décochés, sauf choix explicite', () => {
  const out = withProDefaults([{ id: 'yt' }, { id: 'shorts' }, { id: 'mp3', checked: true }])
  assert.deepEqual(out.map((o) => [o.id, o.pro, o.checked]), [['yt', false, true], ['shorts', true, false], ['mp3', true, true]])
  assert.deepEqual(withProDefaults([{ id: 'a' }, { id: 'b', pro: false }], 0).map((o) => o.pro), [true, false])
  assert.equal(proChecked(out), 1)
  assert.deepEqual(withProDefaults(undefined), [])
})

test('frise : total connu mais scènes pas encore minutées → largeurs égales, sans plage « 0:00–0:00 »', () => {
  const segs = timelineSegments([{ id: 's1', title: 'Intro' }, { id: 's2', title: 'Refrain' }], 200)
  assert.deepEqual(segs.map((s) => [s.flex, s.share, s.gap, s.range, s.label]), [[1, 0, 0, '', 'Intro'], [1, 0, 0, '', 'Refrain']])
  assert.equal(timelineTail(segs, 200), 0)
})

test('frise : scènes données par leur seul début, chacune va jusqu’au début de la suivante (la dernière jusqu’au total)', () => {
  const segs = timelineSegments([{ start: 0 }, { start: 12 }, { start: 44 }], 60)
  assert.deepEqual(segs.map((s) => [s.flex, s.range]), [[12, '0:00–0:12'], [32, '0:12–0:44'], [16, '0:44–1:00']])
  // Sans total, la dernière reste de durée nulle (la largeur minimale de .pk-scene la garde cliquable).
  assert.deepEqual(timelineSegments([{ start: 0 }, { start: 12 }]).map((s) => s.flex), [12, 0])
})

test('frise : trous du découpage et fin non découpée représentés en vide', () => {
  const segs = timelineSegments([{ start: 0, end: 12 }, { start: 150, end: 170 }], 200)
  assert.deepEqual(segs.map((s) => [s.flex, s.gap]), [[12, 0], [20, 138]])
  assert.equal(timelineTail(segs, 200), 30)
  // Somme scènes + trous + fin = total : chaque passage garde sa part exacte de la largeur.
  assert.equal(segs.reduce((n, s) => n + s.flex + s.gap, 0) + timelineTail(segs, 200), 200)
  // Sans total, ni fin vide ; scènes qui se chevauchent : pas de trou négatif.
  assert.equal(timelineTail(segs), 0)
  assert.deepEqual(timelineSegments([{ start: 0, end: 20 }, { start: 10, end: 30 }]).map((s) => s.gap), [0, 0])
  assert.equal(timelineTail([], 200), 0)
})

test('mentionOf : un nom devient une mention (espaces et apostrophes en traits d’union), sinon null', () => {
  assert.equal(mentionOf('Karim'), '@Karim')
  assert.equal(mentionOf(' Mama Aïcha '), '@Mama-Aïcha')
  assert.equal(mentionOf('N’Golo Kanté'), '@N-Golo-Kanté')
  for (const v of ['2Pac', '  ', '', null, undefined, '@@']) assert.equal(mentionOf(v), null, String(v))
})

test('seasonEpisodes : épisodes écrits puis à venir, total, méta et case finale (partagé par le podcast et la série courte)', () => {
  const season = [{ id: 'a', title: ' Le verre ', summary: ' Karim boit. ' }, { id: 'b', title: '', summary: '' }]
  const r = seasonEpisodes(10, 4, season, { todoTitle: 'Suite à venir' })
  // Les épisodes écrits gardent l'identifiant de la saison (celui de l'API) ; ceux à venir prennent leur rang.
  assert.deepEqual(r.items, [
    { id: 'a', title: 'Le verre', summary: 'Karim boit.', status: 'written' },
    { id: 'b', title: 'Épisode 2', summary: '', status: 'written' },
    { id: 'ep3', title: 'Suite à venir', status: 'todo' },
    { id: 'ep4', title: 'Suite à venir', status: 'todo' },
  ])
  assert.deepEqual([r.total, r.rest, r.written, r.meta, r.more], [10, 6, 2, '2 écrits · 8 à écrire', '+ 6 épisodes à écrire'])
  assert.equal(seasonEpisodes(3, 6).items[0].title, 'À venir')
  assert.deepEqual([seasonEpisodes(3, 6).more, seasonEpisodes(3, 6).meta], [null, '3 à écrire'])
  // Saison plus longue que le nombre choisi : tout est montré ; épisodes cachés tous écrits, ou mêlés.
  const long = Array.from({ length: 8 }, (_, i) => ({ title: `T${i}`, summary: '' }))
  assert.deepEqual([seasonEpisodes(6, 6, long).total, seasonEpisodes(6, 6, long).more], [8, '+ 2 épisodes écrits'])
  assert.equal(seasonEpisodes(10, 6, long).more, '+ 4 épisodes')
  assert.equal(seasonEpisodes(0, 6, 'x').total, 0)
  // Sans `unit` ou avec l'unité épisode : sorties identiques.
  const ep = { noun: 'épisode', feminine: false }
  assert.deepEqual(seasonEpisodes(10, 4, season, { todoTitle: 'Suite à venir', unit: ep }), r)
  assert.deepEqual(seasonEpisodes(10, 6, long, { unit: ep }), seasonEpisodes(10, 6, long))
})

test('seasonEpisodes avec une unité au féminin (vidéo faceless) : « Vidéo 2 », « 2 écrites », « + 6 vidéos à écrire »', () => {
  const unit = { noun: 'vidéo', feminine: true }
  const season = [{ title: 'Mansa Musa', summary: '' }, { title: ' ', summary: '' }]
  const r = seasonEpisodes(10, 4, season, { todoTitle: 'Sujet à venir', unit })
  assert.deepEqual(r.items.map((it) => it.title), ['Mansa Musa', 'Vidéo 2', 'Sujet à venir', 'Sujet à venir'])
  assert.deepEqual([r.meta, r.more], ['2 écrites · 8 à écrire', '+ 6 vidéos à écrire'])
  assert.equal(seasonEpisodes(3, 6, season.slice(0, 1), { unit }).meta, '1 écrite · 2 à écrire')
  const long = Array.from({ length: 8 }, (_, i) => ({ title: `T${i}`, summary: '' }))
  assert.equal(seasonEpisodes(6, 6, long, { unit }).more, '+ 2 vidéos écrites')
  assert.equal(seasonEpisodes(7, 6, long, { unit }).more, '+ 2 vidéos écrites')
  assert.equal(seasonEpisodes(10, 6, long, { unit }).more, '+ 4 vidéos')
  assert.equal(seasonEpisodes(10, 9, long, { unit }).more, '+ 1 vidéo à écrire')
})

test('« N prête(s) sur 20 » : readyText, et seasonEpisodes avec `ready` (sans `ready`, le résumé écrit/à écrire reste le même)', () => {
  const vid = { noun: 'vidéo', feminine: true }
  assert.equal(readyText(1, 20, vid), '1 prête sur 20')
  assert.equal(readyText(2, 20, vid), '2 prêtes sur 20')
  assert.equal(readyText(0, 20, vid), '0 prête sur 20')
  assert.equal(readyText(3, 12), '3 prêts sur 12')
  const season = [{ id: 'ep1', title: 'A', summary: '' }, { id: 'ep2', title: 'B', summary: '' }]
  assert.equal(seasonEpisodes(20, 6, season, { unit: vid }).meta, '2 écrites · 18 à écrire')
  assert.equal(seasonEpisodes(20, 6, season, { unit: vid, ready: 1 }).meta, '1 prête sur 20')
  assert.equal(seasonEpisodes(20, 6, season, { unit: vid, ready: 0 }).meta, '0 prête sur 20')
  assert.equal(seasonEpisodes(6, 12, season).meta, '2 écrits · 4 à écrire') // podcast et série : inchangé
  assert.equal(seasonEpisodes(6, 12, season, { ready: null }).meta, '2 écrits · 4 à écrire')
})

test('fil d’Ariane d’un projet : « nom · format », le format seul sans nom', () => {
  assert.equal(projectCrumb('Empires d’Afrique', 'Faceless'), 'Empires d’Afrique · Faceless')
  assert.equal(projectCrumb('  Le Grin ', 'Podcast'), 'Le Grin · Podcast')
  assert.equal(projectCrumb('   ', 'Faceless'), 'Faceless')
  assert.equal(projectCrumb(undefined, 'Short drama'), 'Short drama')
})

test('étapes voisines : précédente et suivante, rien au bord ni pour une étape inconnue', () => {
  const steps = [{ key: 'concept', label: 'Recueil' }, { key: 'cast', label: 'Style' }, { key: 'units', label: 'Contes' }, { key: 'edit', label: 'Montage' }]
  assert.deepEqual(stepNav(steps, 'cast'), { prev: steps[0], next: steps[2] })
  assert.deepEqual(stepNav(steps, 'concept'), { prev: null, next: steps[1] })
  assert.deepEqual(stepNav(steps, 'edit'), { prev: steps[2], next: null })
  assert.deepEqual(stepNav(steps, 'ailleurs'), { prev: null, next: null })
  assert.deepEqual(stepNav(undefined, 'cast'), { prev: null, next: null })
})

test('nounForms : articles et accords du nom de l’unité, élision devant une voyelle (« l’épisode », « cet épisode », « Nouvel épisode »)', () => {
  const keys = (w) => [w.noun, w.Cap, w.the, w.The, w.of, w.this, w.This, w.de, w.a, w.all, w.New, w.e, w.he]
  assert.deepEqual(keys(nounForms({ noun: 'épisode', feminine: false })),
    ['épisode', 'Épisode', 'l’épisode', 'L’épisode', 'de l’épisode', 'cet épisode', 'Cet épisode', 'd’épisode', 'un épisode', 'tout l’épisode', 'Nouvel épisode', '', 'il'])
  assert.deepEqual(keys(nounForms({ noun: 'vidéo', feminine: true })),
    ['vidéo', 'Vidéo', 'la vidéo', 'La vidéo', 'de la vidéo', 'cette vidéo', 'Cette vidéo', 'de vidéo', 'une vidéo', 'toute la vidéo', 'Nouvelle vidéo', 'e', 'elle'])
  assert.deepEqual(keys(nounForms({ noun: 'clip', feminine: false })),
    ['clip', 'Clip', 'le clip', 'Le clip', 'du clip', 'ce clip', 'Ce clip', 'de clip', 'un clip', 'tout le clip', 'Nouveau clip', '', 'il'])
  assert.deepEqual(keys(nounForms({ noun: 'histoire', feminine: true })).slice(2, 11),
    ['l’histoire', 'L’histoire', 'de l’histoire', 'cette histoire', 'Cette histoire', 'd’histoire', 'une histoire', 'toute l’histoire', 'Nouvelle histoire'])
  assert.equal(nounForms().noun, 'épisode') // sans unité : l'épisode
  for (const v of Object.values(nounForms({ noun: 'épisode' }))) assert.doesNotMatch(v, /'/) // apostrophe typographique
})
