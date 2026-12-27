import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Account } from '../src/account-do.js'
import { resetAuthCache } from '../src/auth.js'
import app from '../src/index.js'
import {
  CONTE_FORMAT, CONTE_FORMAT_DEFAULT, CONTE_MUSIC, CONTE_NARRATOR, CONTE_OUTLINE, CONTE_RECITS, CONTE_SEASON_LIMITS, LIBRE_OUTLINE, CONTE_STYLES, CONTE_SUBTITLES, CONTE_SUBTITLES_DEFAULT,
  CONTE_VOICES, DRAMA_CAST, DRAMA_FORMAT, DRAMA_SEASON_LIMITS, DRAMA_SUBTITLES, FACELESS_FORMAT, FACELESS_MUSIC, FACELESS_NARRATOR, FACELESS_OUTLINE, FACELESS_SEASON_LIMITS,
  FACELESS_STYLES, FACELESS_SUBTITLES, FACELESS_VOICES, KINDS, MAX_DATA_BYTES, PODCAST_HOSTS, PODCAST_OUTLINE, SEASON_LIMITS, createProduction, dataBytes, deleteProduction,
  getProduction, listProductions, normalizeConte, normalizeDrama, normalizeFaceless, normalizePodcast, normalizeProduction, updateProduction,
} from '../src/productions.js'
import { resetUserCache } from '../src/users.js'
import { testD1 } from './d1.js'

beforeEach(() => resetUserCache())

const DEFAULTS = {
  concept: '', format: { episodes: 12, seconds: 45, sequences: 1, ratio: '16:9' }, outline: PODCAST_OUTLINE, hosts: PODCAST_HOSTS, studio: 'salon', subtitles: 'none', options: {}, exports: {}, season: [],
}

const sqlOf = (f) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8')

/* Normalisation ------------------------------------------------------------------------------------------------------------- */

test('normalisation : défauts du podcast, et `kind` inconnu refusé', () => {
  assert.deepEqual(KINDS, ['podcast', 'drama', 'faceless', 'conte', 'pub'])
  assert.deepEqual(normalizePodcast(undefined), DEFAULTS)
  assert.deepEqual(normalizePodcast('n’importe quoi'), DEFAULTS)
  assert.deepEqual(normalizePodcast([1, 2]), DEFAULTS)
  assert.deepEqual(normalizeProduction('podcast'), { title: '', data: DEFAULTS })
  assert.deepEqual(PODCAST_OUTLINE.map((o) => [o.title, o.duration]), [['Le thé', '5 s'], ['Le sujet', '25 s'], ['La question des auditeurs', '10 s'], ['Le mot de la fin', '5 s']])
  for (const k of ['clip', '', null, undefined, 'constructor', '__proto__', 'toString']) assert.equal(normalizeProduction(k, 't', {}), null, String(k))
  // Les défauts rendus sont des copies : les modifier ne touche pas les constantes.
  const a = normalizePodcast({}); a.outline[0].title = 'changé'; a.hosts[0].name = 'changé'
  assert.equal(PODCAST_OUTLINE[0].title, 'Le thé'); assert.equal(PODCAST_HOSTS[0].name, '')
})

test('normalisation : bornes, types forcés, champs inconnus retirés', () => {
  const emoji = '😀'.repeat(700)
  const out = normalizeProduction('podcast', `Le Grin\n\u0000${'x'.repeat(100)}`, {
    concept: `Deux amis,\nun thé\t\u0007${emoji}`,
    format: { episodes: '20', seconds: 60, ratio: '4:3', fps: 60 },
    outline: [
      { id: 'a b!', title: 'T'.repeat(80), duration: 'd'.repeat(20), extra: 1 },
      'pas un objet', null,
      { id: 'a', title: 42, duration: { x: 1 } },
      { title: 'sans id' },
      ...Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, title: `N${i}` })),
    ],
    hosts: [{ id: 'aminata', name: 'Aminata', voice: 'posée, rire facile', color: '#ff5a1f' }, { id: 'aminata', name: ['K'], voice: 3 }, { id: 'trop', name: 'Trois' }],
    studio: 'lune',
    subtitles: 'word',
    options: { intro: true, names: 'oui', 'clé invalide': true, ['k'.repeat(41)]: true, ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`o${i}`, true])) },
    exports: { youtube: true, mp3: false, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`e${i}`, 1])) },
    secret: 'retiré',
    __proto__: { pollue: true },
  })
  assert.equal(out.title, `Le Grin${'x'.repeat(73)}`) // contrôles retirés (retour à la ligne compris), 80 caractères
  const d = out.data
  assert.deepEqual(Object.keys(d), ['concept', 'format', 'outline', 'hosts', 'studio', 'subtitles', 'options', 'exports', 'season'])
  assert.ok(d.concept.startsWith('Deux amis,\nun thé\t😀')) // retour à la ligne et tabulation gardés dans le concept, \u0007 retiré
  assert.equal([...d.concept].length, 600)
  assert.ok(!/[\ud800-\udbff]$/.test(d.concept)) // jamais une moitié d'emoji
  assert.deepEqual(d.format, { episodes: 20, seconds: 45, sequences: 1, ratio: '16:9' })
  assert.equal(d.outline.length, 8)
  assert.deepEqual(d.outline[0], { id: 'ab', title: 'T'.repeat(60), duration: 'd'.repeat(12) })
  assert.deepEqual(d.outline[1], { id: 'a', title: '42', duration: '' })
  assert.deepEqual(d.outline[2], { id: 'o3', title: 'sans id', duration: '' })
  assert.equal(new Set(d.outline.map((o) => o.id)).size, 8)
  assert.deepEqual(d.hosts, [{ id: 'aminata', name: 'Aminata', voice: 'posée, rire facile' }, { id: 'host-2', name: '', voice: '3' }])
  assert.equal(d.studio, 'salon')
  assert.equal(d.subtitles, 'none') // sous-titres inconnus : « Aucun », le défaut
  assert.equal(Object.keys(d.options).length, 20)
  assert.equal(d.options.intro, true)
  assert.equal(d.options.names, false) // `true` strict
  assert.ok(!('clé invalide' in d.options) && !('k'.repeat(41) in d.options))
  assert.equal(Object.keys(d.exports).length, 10)
  assert.deepEqual([d.exports.youtube, d.exports.mp3, d.exports.e0], [true, false, false])
  assert.equal(d.pollue, undefined)
  assert.ok(dataBytes(d) <= MAX_DATA_BYTES)
})

test('normalisation : liste vide gardée, animateurs complétés, valeurs valides intactes', () => {
  const good = { concept: 'x', format: { episodes: 24, seconds: 20, sequences: 2, ratio: '9:16' }, outline: [], hosts: [{ id: 'k', name: 'Koffi', voice: 'grave', image: 'f-1' }], studio: 'maquis', subtitles: 'bold', options: { a: true }, exports: { b: false }, season: [{ id: 'ep1', title: 'Le prix du riz', summary: 'Awa et Koffi parlent du marché.' }] }
  const d = normalizePodcast(good)
  assert.deepEqual(d.outline, [])
  assert.deepEqual(d.hosts, [{ id: 'k', name: 'Koffi', voice: 'grave', image: 'f-1' }, PODCAST_HOSTS[1]])
  assert.deepEqual({ ...d, hosts: undefined }, { ...good, hosts: undefined })
  assert.deepEqual(normalizePodcast(d), d) // idempotente
})

test('normalisation : saison écrite (24 épisodes au plus, titre 70 sur une ligne, demande de 5 000 sur plusieurs, identifiants uniques)', () => {
  assert.deepEqual(normalizePodcast({ season: 'x' }).season, [])
  assert.deepEqual(normalizePodcast({ season: { ep1: {} } }).season, [])
  const season = [
    { id: 'ep1', title: 'Le prix\n du riz', summary: 'Ligne 1\nligne 2\u0007', extra: true },
    'pas un objet', null, [1],
    { id: 'ep1', title: 42, summary: null },
    { title: 'T'.repeat(80), summary: 'é'.repeat(6000) },
    ...Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, title: `T${i}`, summary: `S${i}` })),
  ]
  const d = normalizePodcast({ season })
  assert.equal(d.season.length, 24)
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'Le prix du riz', summary: 'Ligne 1\nligne 2' })
  assert.deepEqual(d.season[1], { id: 'ep2', title: '42', summary: '' })
  assert.deepEqual(d.season[2], { id: 'ep3', title: 'T'.repeat(70), summary: 'é'.repeat(5000) })
  assert.equal(new Set(d.season.map((e) => e.id)).size, 24)
  assert.deepEqual(normalizePodcast(d), d) // idempotente
  assert.deepEqual(SEASON_LIMITS, { episodes: 24, title: 70, summary: 5000 })
  // 24 épisodes accentués aux bornes, avec un podcast plein : sous MAX_DATA_BYTES.
  const full = normalizePodcast({
    concept: 'é'.repeat(600), outline: Array.from({ length: 8 }, (_, i) => ({ id: `${i}`.repeat(24), title: 'é'.repeat(60), duration: 'é'.repeat(12) })),
    hosts: [{ name: 'é'.repeat(40), voice: 'é'.repeat(40) }, { name: 'é'.repeat(40), voice: 'é'.repeat(40) }],
    options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${'o'.repeat(38)}${i}`.slice(-40), true])),
    season: Array.from({ length: 24 }, (_, i) => ({ id: `ep${i + 1}`, title: 'é'.repeat(70), summary: 'é'.repeat(5000) })),
  })
  assert.ok(dataBytes(full) > 200 * 1024 && dataBytes(full) < MAX_DATA_BYTES, String(dataBytes(full)))
  assert.equal(MAX_DATA_BYTES, 640 * 1024)
})

/* Série courte (kind 'drama') ---------------------------------------------------------------------------------------------- */

const DRAMA_DEFAULTS = { concept: '', format: { ratio: '9:16', episodes: 30, seconds: 30 }, cast: [], sets: [], subtitles: '', options: {}, exports: {}, season: [] }

test('série courte : défauts, choix du format, constantes', () => {
  for (const v of [undefined, null, 'x', [1], 42]) assert.deepEqual(normalizeDrama(v), DRAMA_DEFAULTS, String(v))
  assert.deepEqual(normalizeProduction('drama'), { title: '', data: DRAMA_DEFAULTS })
  assert.deepEqual(normalizeProduction('drama', 'Feu Ami', { concept: 'Awa' }), { title: 'Feu Ami', data: { ...DRAMA_DEFAULTS, concept: 'Awa' } })
  assert.deepEqual(DRAMA_FORMAT, { ratio: ['9:16', '16:9'], episodes: [6, 10, 20, 30], seconds: [10, 15, 20, 30, 45] })
  assert.deepEqual(DRAMA_SUBTITLES, ['outline', 'bold', 'none'])
  assert.deepEqual(DRAMA_CAST, { cast: 12, sets: 6, name: 40, role: 50, setDesc: 60 })
  assert.deepEqual(DRAMA_SEASON_LIMITS, { episodes: 30, title: 60, summary: 5000 })
  // Choix connus seulement ; nombres envoyés en texte acceptés, comme pour le podcast.
  assert.deepEqual(normalizeDrama({ format: { ratio: '16:9', episodes: '10', seconds: 45 } }).format, { ratio: '16:9', episodes: 10, seconds: 45 })
  assert.deepEqual(normalizeDrama({ format: { ratio: '4:3', episodes: 12, seconds: '4', fps: 24 } }).format, DRAMA_DEFAULTS.format)
  assert.deepEqual(normalizeDrama({ format: 'vertical' }).format, DRAMA_DEFAULTS.format)
  for (const v of DRAMA_SUBTITLES) assert.equal(normalizeDrama({ subtitles: v }).subtitles, v)
  for (const v of ['jaune', 1, null, 'constructor']) assert.equal(normalizeDrama({ subtitles: v }).subtitles, '', String(v))
})

test('série courte : casting, décors et cases bornés, identifiants uniques, champs inconnus retirés', () => {
  const d = normalizeDrama({
    concept: `Une mariée,\nun secret\u0007${'é'.repeat(700)}`,
    cast: [
      { id: 'awa', name: 'Awa\nDiallo', role: 'la mariée', color: '#f00', photo: 'x' },
      'pas un objet', null, [1],
      { id: 'awa', name: 'N'.repeat(50), role: 'R'.repeat(60) },
      { name: 42, role: { x: 1 } },
      ...Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })),
    ],
    sets: [{ id: 'tente', name: 'La tente', desc: 'D'.repeat(80), image: 'a-1', photo: 'x' }, { id: 'tente', image: 'pas valide' }, ...Array.from({ length: 10 }, (_, i) => ({ name: `S${i}` }))],
    options: { title: true, recap: 'oui', 'clé invalide': true, ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`o${i}`, true])) },
    exports: { tiktok: true, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`e${i}`, true])) },
    outline: [{ id: 'x' }], hosts: [], secret: 1,
  })
  assert.deepEqual(Object.keys(d), ['concept', 'format', 'cast', 'sets', 'subtitles', 'options', 'exports', 'season'])
  assert.ok(d.concept.startsWith('Une mariée,\nun secretéé'))
  assert.equal([...d.concept].length, 600)
  assert.equal(d.cast.length, 12)
  assert.deepEqual(d.cast[0], { id: 'awa', name: 'AwaDiallo', role: 'la mariée' })
  assert.deepEqual(d.cast[1], { id: 'perso-2', name: 'N'.repeat(40), role: 'R'.repeat(50) })
  assert.deepEqual(d.cast[2], { id: 'perso-3', name: '42', role: '' })
  assert.equal(new Set(d.cast.map((c) => c.id)).size, 12)
  assert.equal(d.sets.length, 6)
  assert.deepEqual(d.sets[0], { id: 'tente', name: 'La tente', desc: 'D'.repeat(60), image: 'a-1' })
  assert.deepEqual(d.sets[1], { id: 'decor-2', name: '', desc: '' })
  assert.equal(new Set(d.sets.map((x) => x.id)).size, 6)
  assert.equal(Object.keys(d.options).length, 20)
  assert.deepEqual([d.options.title, d.options.recap, 'clé invalide' in d.options], [true, false, false])
  assert.equal(Object.keys(d.exports).length, 10)
  assert.equal(d.exports.tiktok, true)
  assert.equal(normalizeDrama({ cast: [] }).cast.length, 0) // casting vide gardé (pas de personnages imposés)
  assert.deepEqual(normalizeDrama(d), d) // idempotente
})

test('série courte : saison de 30 épisodes au plus (titre 60, demande de 5 000 sur plusieurs lignes), sous MAX_DATA_BYTES pleine (accents et emoji)', () => {
  const d = normalizeDrama({ season: [
    { id: 'ep1', title: 'Le dernier\n verre', summary: 'Ligne 1\nligne 2', extra: 1 },
    'x', { id: 'ep1', title: 7 }, { title: 'T'.repeat(80), summary: 'é'.repeat(6000) },
    ...Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, title: `T${i}`, summary: `S${i}` })),
  ] })
  assert.equal(d.season.length, 30)
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'Le dernier verre', summary: 'Ligne 1\nligne 2' })
  assert.deepEqual(d.season[1], { id: 'ep2', title: '7', summary: '' })
  assert.deepEqual(d.season[2], { id: 'ep3', title: 'T'.repeat(60), summary: 'é'.repeat(5000) })
  assert.equal(new Set(d.season.map((e) => e.id)).size, 30)
  // Série pleine aux bornes, accents puis emoji partout : elle tient dans une production.
  const full = (c) => normalizeDrama({
    concept: c.repeat(600),
    cast: Array.from({ length: 12 }, (_, i) => ({ id: `${i}`.padEnd(24, 'c'), name: c.repeat(40), role: c.repeat(50) })),
    sets: Array.from({ length: 6 }, (_, i) => ({ id: `${i}`.padEnd(24, 's'), name: c.repeat(40), desc: c.repeat(60) })),
    options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${'o'.repeat(38)}${i}`.slice(-40), true])),
    exports: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${'e'.repeat(38)}${i}`.slice(-40), true])),
    season: Array.from({ length: 30 }, (_, i) => ({ id: `${i}`.padEnd(24, 'p'), title: c.repeat(60), summary: c.repeat(5000) })),
  })
  for (const c of ['é', '😀']) {
    const f = full(c)
    assert.equal(f.season.length, 30)
    assert.ok(dataBytes(f) > 200 * 1024 && dataBytes(f) < MAX_DATA_BYTES, `${c} ${dataBytes(f)}`)
  }
})

const FACELESS_DEFAULTS = {
  concept: '', format: { episodes: 20, minutes: 3, seconds: 30, ratio: '16:9' }, outline: FACELESS_OUTLINE, narrator: { name: '', voice: '', voiceId: '' }, style: 'peinture', music: 'kora',
  subtitles: 'bold', options: {}, exports: {}, season: [],
}

test('faceless : défauts, choix du format, constantes', () => {
  for (const v of [undefined, null, 'x', [1], 42]) assert.deepEqual(normalizeFaceless(v), FACELESS_DEFAULTS, String(v))
  assert.deepEqual(normalizeProduction('faceless'), { title: '', data: FACELESS_DEFAULTS })
  assert.deepEqual(normalizeProduction('faceless', 'Empires d’Afrique', { concept: 'Mansa Musa' }), { title: 'Empires d’Afrique', data: { ...FACELESS_DEFAULTS, concept: 'Mansa Musa' } })
  assert.deepEqual(FACELESS_FORMAT, { episodes: [6, 10, 12, 20], minutes: [3, 5, 8, 10], seconds: [10, 15, 20, 30, 45], ratio: ['16:9', '9:16'] })
  assert.deepEqual(FACELESS_STYLES, ['peinture', 'gravure', 'cinema', 'anim2d', 'papier'])
  assert.deepEqual(FACELESS_MUSIC, ['kora', 'orchestre', 'balafon', 'none'])
  assert.deepEqual(FACELESS_SUBTITLES, ['outline', 'bold', 'none'])
  assert.deepEqual(FACELESS_NARRATOR, { name: 40, voice: 60 })
  assert.deepEqual(FACELESS_SEASON_LIMITS, { episodes: 20, title: 70, summary: 5000, files: 20 })
  assert.deepEqual(FACELESS_OUTLINE.map((o) => [o.id, o.title, o.duration]), [['accroche', 'L’accroche', '30 s'], ['contexte', 'Le contexte', '1 min 30'], ['recit', 'Le récit', '≈ 5 min'], ['lecon', 'La leçon et la suite', '1 min']])
  // Choix connus seulement ; nombres envoyés en texte acceptés.
  assert.deepEqual(normalizeFaceless({ format: { episodes: '6', minutes: '8', seconds: '45', ratio: '9:16' } }).format, { episodes: 6, minutes: 8, seconds: 45, ratio: '9:16' })
  assert.deepEqual(normalizeFaceless({ format: { episodes: 24, minutes: 15, ratio: '4:3', fps: 24 } }).format, FACELESS_DEFAULTS.format)
  assert.deepEqual(normalizeFaceless({ format: 'long' }).format, FACELESS_DEFAULTS.format)
  for (const v of FACELESS_STYLES) assert.equal(normalizeFaceless({ style: v }).style, v)
  for (const v of FACELESS_MUSIC) assert.equal(normalizeFaceless({ music: v }).music, v)
  for (const v of FACELESS_SUBTITLES) assert.equal(normalizeFaceless({ subtitles: v }).subtitles, v)
  for (const v of ['aquarelle', 1, null, 'constructor', '']) {
    assert.equal(normalizeFaceless({ style: v }).style, 'peinture', String(v))
    assert.equal(normalizeFaceless({ music: v }).music, 'kora', String(v))
    assert.equal(normalizeFaceless({ subtitles: v }).subtitles, 'bold', String(v)) // « Jaune gras » par défaut
  }
  // Les défauts rendus sont des copies.
  const a = normalizeFaceless({}); a.outline[0].title = 'changé'
  assert.equal(FACELESS_OUTLINE[0].title, 'L’accroche')
})

test('faceless : bornes, déroulé, narrateur, cases, identifiants uniques, champs inconnus retirés', () => {
  const d = normalizeFaceless({
    concept: `Les empires,\nracontés\u0007${'é'.repeat(700)}`,
    outline: [{ id: 'accroche', title: 'T'.repeat(80), duration: 'D'.repeat(20), x: 1 }, 'x', { id: 'accroche' }, ...Array.from({ length: 10 }, (_, i) => ({ title: `S${i}` }))],
    narrator: { name: 'Ibra\nhim'.padEnd(60, 'm'), voice: 'V'.repeat(80), photo: 'x' },
    options: { title: true, maps: 'oui', 'clé invalide': true, ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`o${i}`, true])) },
    exports: { youtube: true, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`e${i}`, true])) },
    hosts: [], cast: [], studio: 'tv', secret: 1,
  })
  assert.deepEqual(Object.keys(d), ['concept', 'format', 'outline', 'narrator', 'style', 'music', 'subtitles', 'options', 'exports', 'season'])
  assert.ok(d.concept.startsWith('Les empires,\nracontésé'))
  assert.equal([...d.concept].length, 600)
  assert.equal(d.outline.length, 8)
  assert.deepEqual(d.outline[0], { id: 'accroche', title: 'T'.repeat(60), duration: 'D'.repeat(12) })
  assert.deepEqual(d.outline[1], { id: 'o2', title: '', duration: '' })
  assert.equal(new Set(d.outline.map((o) => o.id)).size, 8)
  assert.equal(d.narrator.name, 'Ibrahim'.padEnd(40, 'm'))
  assert.equal(d.narrator.voice, 'V'.repeat(60))
  assert.deepEqual(Object.keys(d.narrator), ['name', 'voice', 'voiceId'])
  assert.equal(d.narrator.voiceId, '')
  assert.equal(Object.keys(d.options).length, 20)
  assert.deepEqual([d.options.title, d.options.maps, 'clé invalide' in d.options], [true, false, false])
  assert.equal(Object.keys(d.exports).length, 10)
  assert.deepEqual(normalizeFaceless(d), d) // idempotente
  assert.deepEqual(normalizeFaceless({ outline: [] }).outline, []) // déroulé vidé : gardé vide
  for (const v of [null, 'Ibrahim', [1], 3]) assert.deepEqual(normalizeFaceless({ narrator: v }).narrator, { name: '', voice: '', voiceId: '' }, String(v))
  assert.deepEqual(normalizeFaceless({ narrator: { name: 12, voice: true } }).narrator, { name: '12', voice: '', voiceId: '' })
})

test('faceless : voix ElevenLabs du narrateur (`voiceId`), une des voix du catalogue, sinon vide (Brian au lancement)', () => {
  assert.deepEqual(FACELESS_VOICES, ['Rachel', 'Aria', 'Sarah', 'Laura', 'Roger', 'George', 'Charlie', 'Brian'])
  for (const id of FACELESS_VOICES) assert.equal(normalizeFaceless({ narrator: { voiceId: id } }).narrator.voiceId, id)
  for (const v of ['brian', 'Inconnue', ' Brian', '', 7, null, true, ['Brian'], { id: 'Brian' }]) {
    assert.equal(normalizeFaceless({ narrator: { voiceId: v } }).narrator.voiceId, '', String(v))
  }
  // Production d'avant le choix de la voix : vide ; le reste du narrateur gardé ; idempotente.
  assert.deepEqual(normalizeFaceless({ narrator: { name: 'Ibrahim', voice: 'grave de conteur' } }).narrator, { name: 'Ibrahim', voice: 'grave de conteur', voiceId: '' })
  const d = normalizeFaceless({ narrator: { name: 'Awa', voice: 'douce', voiceId: 'Sarah', accent: 'fr' } })
  assert.deepEqual(d.narrator, { name: 'Awa', voice: 'douce', voiceId: 'Sarah' })
  assert.deepEqual(normalizeFaceless(d), d)
})

test('faceless : saison de 20 vidéos au plus (titre 70, demande 5 000 sur plusieurs lignes, 20 fichiers), sous MAX_DATA_BYTES pleine (accents et emoji)', () => {
  const d = normalizeFaceless({ season: [
    { id: 'ep1', title: 'Mansa\n Musa', summary: 'Ligne 1\nligne 2', extra: 1 },
    'x', { id: 'ep1', title: 7 }, { title: 'T'.repeat(80), summary: 'é'.repeat(6000) },
    ...Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, title: `T${i}`, summary: `S${i}` })),
  ] })
  assert.equal(d.season.length, 20)
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'Mansa Musa', summary: 'Ligne 1\nligne 2' })
  assert.deepEqual(d.season[1], { id: 'ep2', title: '7', summary: '' })
  assert.deepEqual(d.season[2], { id: 'ep3', title: 'T'.repeat(70), summary: 'é'.repeat(5000) })
  assert.equal(new Set(d.season.map((e) => e.id)).size, 20)
  assert.deepEqual(normalizeFaceless({ season: 'non' }).season, [])
  // Série pleine aux bornes : accents (2 octets) puis emoji (4 octets) partout ; elle tient dans une production.
  const full = (c) => normalizeFaceless({
    concept: c.repeat(600),
    outline: Array.from({ length: 8 }, (_, i) => ({ id: `${i}`.padEnd(24, 'o'), title: c.repeat(60), duration: c.repeat(12) })),
    narrator: { name: c.repeat(40), voice: c.repeat(60), voiceId: 'Charlie' },
    options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${'o'.repeat(38)}${i}`.slice(-40), true])),
    exports: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${'e'.repeat(38)}${i}`.slice(-40), true])),
    season: Array.from({ length: 20 }, (_, i) => ({ id: `${i}`.padEnd(24, 'p'), title: c.repeat(70), summary: c.repeat(5000), files: Array.from({ length: 25 }, (_, k) => `a-mjf0000${i}-${k}`.padEnd(40, 'z')) })),
  })
  for (const c of ['é', '😀']) {
    const f = full(c)
    assert.equal(f.season.length, 20)
    assert.equal(f.season[0].files.length, 20)
    assert.ok(dataBytes(f) < MAX_DATA_BYTES, `${c} ${dataBytes(f)}`)
  }
  // Fichiers joints : identifiants valides et sans doublon ; pas de clé quand il n'y en a pas.
  assert.deepEqual(normalizeFaceless({ season: [{ id: 'a', files: ['x-1', 'x-1', 'non valide', 7, 'x:2'] }, { id: 'b', files: [] }, { id: 'c', files: 'x' }] }).season.map((e) => e.files), [['x-1', 'x:2'], undefined, undefined])
})

const CONTE_DEFAULTS = {
  concept: '', format: { episodes: 10, minutes: 3, seconds: 30, ratio: '16:9' }, outline: CONTE_OUTLINE, narrator: { name: '', voice: '', voiceId: '' }, style: 'dessin2d', music: 'kora',
  subtitles: 'bold', options: {}, exports: {}, season: [], recit: 'conte',
}

test('conte animé : défauts, choix du format (3 ou 5 min), constantes', () => {
  for (const v of [undefined, null, 'x', [1], 42]) assert.deepEqual(normalizeConte(v), CONTE_DEFAULTS, String(v))
  assert.deepEqual(normalizeProduction('conte'), { title: '', data: CONTE_DEFAULTS })
  assert.deepEqual(normalizeProduction('conte', 'Contes de la savane', { concept: 'Leuk le lièvre' }), { title: 'Contes de la savane', data: { ...CONTE_DEFAULTS, concept: 'Leuk le lièvre' } })
  assert.deepEqual(CONTE_FORMAT, { episodes: [6, 10, 12, 20], minutes: [3, 5], seconds: [10, 15, 20, 30, 45], ratio: ['16:9', '9:16'] })
  assert.deepEqual(CONTE_FORMAT_DEFAULT, { episodes: 10, minutes: 3, seconds: 30, ratio: '16:9' })
  assert.deepEqual(CONTE_STYLES, ['dessin2d', 'anime', 'chibi', 'bd', 'retro', 'dessin3d', 'pate', 'aquarelle', 'album', 'decoupage', 'pastel', 'ombres'])
  assert.deepEqual(CONTE_MUSIC, ['kora', 'balafon', 'djembe', 'none'])
  assert.deepEqual([CONTE_SUBTITLES, CONTE_SUBTITLES_DEFAULT], [FACELESS_SUBTITLES, 'bold'])
  assert.deepEqual([CONTE_NARRATOR, CONTE_VOICES], [FACELESS_NARRATOR, FACELESS_VOICES])
  assert.deepEqual(CONTE_SEASON_LIMITS, { episodes: 20, title: 70, summary: 5000, files: 20 })
  assert.deepEqual(CONTE_OUTLINE.map((o) => [o.id, o.title, o.duration]), [
    ['ouverture', 'Il était une fois', '20 s'], ['personnages', 'Les personnages', '1 min'], ['epreuve', 'L’épreuve', '≈ 2 min'],
    ['denouement', 'Le dénouement', '1 min'], ['morale', 'La morale', '20 s'],
  ])
  // Choix connus seulement ; nombres envoyés en texte acceptés ; 8 et 10 min (faceless) refusées.
  assert.deepEqual(normalizeConte({ format: { episodes: '6', minutes: '5', ratio: '9:16' } }).format, { episodes: 6, minutes: 5, seconds: 30, ratio: '9:16' })
  for (const minutes of [8, 10, '8', 1]) assert.equal(normalizeConte({ format: { minutes } }).format.minutes, 3, String(minutes))
  assert.deepEqual(normalizeConte({ format: { episodes: 24, minutes: 15, ratio: '4:3', fps: 24 } }).format, CONTE_DEFAULTS.format)
  assert.deepEqual(normalizeConte({ format: 'long' }).format, CONTE_DEFAULTS.format)
  for (const v of CONTE_STYLES) assert.equal(normalizeConte({ style: v }).style, v)
  for (const v of CONTE_MUSIC) assert.equal(normalizeConte({ music: v }).music, v)
  for (const v of CONTE_SUBTITLES) assert.equal(normalizeConte({ subtitles: v }).subtitles, v)
  // Les choix de la série faceless ne passent pas (et inversement).
  for (const v of ['peinture', 'orchestre', 1, null, 'constructor', '']) {
    assert.equal(normalizeConte({ style: v }).style, 'dessin2d', String(v))
    assert.equal(normalizeConte({ music: v }).music, 'kora', String(v))
    assert.equal(normalizeConte({ subtitles: v }).subtitles, 'bold', String(v))
  }
  assert.deepEqual([normalizeFaceless({ style: 'ombres' }).style, normalizeFaceless({ music: 'djembe' }).music], ['peinture', 'kora'])
  // Les défauts rendus sont des copies.
  const a = normalizeConte({}); a.outline[0].title = 'changé'
  assert.equal(CONTE_OUTLINE[0].title, 'Il était une fois')
})

test('conte animé : même forme que la série faceless (bornes, déroulé, conteur et sa voix, cases), idempotente', () => {
  const raw = {
    concept: `Contes,\nde la savane\u0007${'é'.repeat(700)}`,
    outline: [{ id: 'ouverture', title: 'T'.repeat(80), duration: 'D'.repeat(20), x: 1 }, 'x', { id: 'ouverture' }, ...Array.from({ length: 10 }, (_, i) => ({ title: `S${i}` }))],
    narrator: { name: 'Vieux\nMoussa'.padEnd(60, 'a'), voice: 'V'.repeat(80), voiceId: 'George', photo: 'x' },
    options: { title: true, morale: 'oui', 'clé invalide': true, ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`o${i}`, true])) },
    exports: { youtube: true, ...Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`e${i}`, true])) },
    hosts: [], cast: [], studio: 'tv', secret: 1,
  }
  const d = normalizeConte(raw)
  assert.deepEqual(Object.keys(d), ['concept', 'format', 'outline', 'narrator', 'style', 'music', 'subtitles', 'options', 'exports', 'season', 'recit'])
  assert.deepEqual(Object.keys(normalizeFaceless(raw)), Object.keys(d).slice(0, -1)) // la faceless n'a pas de récit
  // Mêmes bornes que la série faceless : seuls le format, le style et la musique diffèrent.
  const f = normalizeFaceless(raw)
  for (const k of ['concept', 'outline', 'narrator', 'options', 'exports', 'season']) assert.deepEqual(d[k], f[k], k)
  assert.deepEqual(d.narrator, { name: 'VieuxMoussa'.padEnd(40, 'a'), voice: 'V'.repeat(60), voiceId: 'George' })
  assert.equal(d.outline.length, 8)
  assert.deepEqual(normalizeConte(d), d)
  assert.deepEqual(normalizeConte({ outline: [] }).outline, [])
  for (const v of ['george', 'Inconnue', 7, null]) assert.equal(normalizeConte({ narrator: { voiceId: v } }).narrator.voiceId, '', String(v))
})

test('animation : récit « conte » par défaut ou « libre », jamais pour la faceless ; le déroulé par défaut suit le récit', () => {
  assert.deepEqual(CONTE_RECITS, ['conte', 'libre'])
  assert.deepEqual(LIBRE_OUTLINE.map((o) => [o.id, o.title, o.duration]), [
    ['ouverture', 'L’ouverture', '20 s'], ['personnage', 'Le personnage', '1 min'], ['probleme', 'Le problème', '≈ 2 min'],
    ['tournant', 'Le tournant', '1 min'], ['fin', 'La fin', '20 s'],
  ])
  // Inconnu, absent ou mal typé : « conte », le comportement d'avant (déroulé « Il était une fois… la morale »).
  for (const v of [undefined, null, '', 'Libre', 'conte ', 1, ['libre'], { libre: 1 }, 'constructor']) {
    assert.deepEqual(normalizeConte({ recit: v }), CONTE_DEFAULTS, String(v))
  }
  // « Libre » : son propre déroulé neutre, de la même durée totale, quand le déroulé n'est pas donné.
  const libre = normalizeConte({ recit: 'libre' })
  assert.deepEqual(libre, { ...CONTE_DEFAULTS, outline: LIBRE_OUTLINE, recit: 'libre' })
  assert.deepEqual(normalizeConte(libre), libre)
  // Le déroulé par défaut d'un récit, jamais retouché, suit le changement de récit, dans les deux sens.
  assert.deepEqual(normalizeConte({ ...CONTE_DEFAULTS, recit: 'libre' }).outline, LIBRE_OUTLINE)
  assert.deepEqual(normalizeConte({ ...libre, recit: 'conte' }).outline, CONTE_OUTLINE)
  // Un déroulé retouché (une ligne de plus ou de moins, un titre, une durée) reste tel quel, et une liste vide reste vide.
  const mine = [...CONTE_OUTLINE.slice(0, 4), { id: 'morale', title: 'La morale', duration: '30 s' }]
  assert.deepEqual(normalizeConte({ recit: 'libre', outline: mine }).outline, mine)
  assert.deepEqual(normalizeConte({ recit: 'libre', outline: CONTE_OUTLINE.slice(1) }).outline, CONTE_OUTLINE.slice(1))
  assert.deepEqual(normalizeConte({ recit: 'conte', outline: [{ ...LIBRE_OUTLINE[0], title: 'Le début' }, ...LIBRE_OUTLINE.slice(1)] }).outline[0].title, 'Le début')
  assert.deepEqual(normalizeConte({ recit: 'libre', outline: [] }).outline, [])
  // Copies : le déroulé rendu ne touche pas celui par défaut.
  normalizeConte({ recit: 'libre' }).outline[0].title = 'x'
  assert.equal(LIBRE_OUTLINE[0].title, 'L’ouverture')
  // La faceless ne reçoit ni ne garde de récit : sa forme est la même, à l'octet près, avec ou sans.
  for (const recit of ['libre', 'conte', 'x']) {
    assert.equal(JSON.stringify(normalizeFaceless({ recit })), JSON.stringify(normalizeFaceless({})))
    assert.equal(JSON.stringify(normalizeFaceless({ recit, outline: CONTE_OUTLINE })), JSON.stringify(normalizeFaceless({ outline: CONTE_OUTLINE })))
  }
  assert.ok(!Object.hasOwn(normalizeProduction('faceless', '', { recit: 'libre' }).data, 'recit'))
  assert.equal(normalizeProduction('conte', '', { recit: 'libre' }).data.recit, 'libre')
})

test('conte animé : recueil de 20 contes au plus (titre 70, demande de 5 000 sur plusieurs lignes, 20 fichiers), sous MAX_DATA_BYTES plein (accents et emoji)', () => {
  const d = normalizeConte({ season: [
    { id: 'ep1', title: 'Leuk et\n le puits', summary: 'Ligne 1\nligne 2', files: ['a-1', 'a-1', 5], extra: 1 },
    ...Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, title: `T${i}`, summary: `S${i}` })),
  ] })
  assert.equal(d.season.length, 20)
  assert.deepEqual(d.season[0], { id: 'ep1', title: 'Leuk et le puits', summary: 'Ligne 1\nligne 2', files: ['a-1'] })
  assert.deepEqual(normalizeConte({ season: 'non' }).season, [])
  const full = (c) => normalizeConte({
    concept: c.repeat(600),
    outline: Array.from({ length: 8 }, (_, i) => ({ id: `${i}`.padEnd(24, 'o'), title: c.repeat(60), duration: c.repeat(12) })),
    narrator: { name: c.repeat(40), voice: c.repeat(60), voiceId: 'Charlie' },
    options: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`${'o'.repeat(38)}${i}`.slice(-40), true])),
    exports: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`${'e'.repeat(38)}${i}`.slice(-40), true])),
    season: Array.from({ length: 20 }, (_, i) => ({ id: `${i}`.padEnd(24, 'p'), title: c.repeat(70), summary: c.repeat(5000), files: Array.from({ length: 20 }, (_, k) => `${i}-${k}`.padEnd(80, 'f')) })),
  })
  for (const c of ['é', '😀']) {
    const f = full(c)
    assert.equal(f.season.length, 20)
    assert.ok(dataBytes(f) < MAX_DATA_BYTES, `${c} ${dataBytes(f)}`)
  }
})

/* D1 ------------------------------------------------------------------------------------------------------------------------ */

test('D1 : créer, lire, lister (les plus récentes d’abord, sans data), modifier, supprimer', async () => {
  const db = testD1()
  const a = await createProduction(db, 'user_a', { kind: 'podcast', title: 'Le Grin', data: { concept: 'Deux amis' } }, { now: 1000 })
  assert.equal(a.production.rev, 1)
  assert.match(a.production.id, /^prod-[0-9a-f-]{36}$/)
  assert.deepEqual(a.production, { id: a.production.id, kind: 'podcast', title: 'Le Grin', data: { ...DEFAULTS, concept: 'Deux amis' }, rev: 1, created_at: 1000, updated_at: 1000 })
  assert.deepEqual(await getProduction(db, 'user_a', a.production.id), a.production)
  const b = await createProduction(db, 'user_a', { kind: 'podcast' }, { now: 2000 })
  assert.deepEqual(b.production.data, DEFAULTS)
  const list = await listProductions(db, 'user_a', 'podcast')
  assert.deepEqual(list.map((p) => p.id), [b.production.id, a.production.id])
  assert.deepEqual(Object.keys(list[0]).sort(), ['created_at', 'id', 'kind', 'rev', 'title', 'updated_at'])
  assert.equal((await listProductions(db, 'user_a')).length, 2)

  // Titre seul : data inchangé ; data seul : titre inchangé, data remplacé en entier (pas fusionné).
  const t1 = await updateProduction(db, 'user_a', a.production.id, { rev: 1, title: 'Le Grin, saison 2' }, { now: 3000 })
  assert.deepEqual([t1.production.rev, t1.production.title, t1.production.data.concept, t1.production.updated_at], [2, 'Le Grin, saison 2', 'Deux amis', 3000])
  const t2 = await updateProduction(db, 'user_a', a.production.id, { rev: 2, data: { studio: 'tv', inconnu: 1 } }, { now: 4000 })
  assert.deepEqual([t2.production.rev, t2.production.title, t2.production.data], [3, 'Le Grin, saison 2', { ...DEFAULTS, studio: 'tv' }])
  assert.equal(JSON.parse(db.raw.prepare('SELECT data FROM productions WHERE id = ?').get(a.production.id).data).inconnu, undefined)
  assert.deepEqual((await listProductions(db, 'user_a', 'podcast')).map((p) => p.id), [a.production.id, b.production.id]) // modifiée : remonte

  assert.equal(await deleteProduction(db, 'user_a', a.production.id), true)
  assert.equal(await deleteProduction(db, 'user_a', a.production.id), false)
  assert.equal(await getProduction(db, 'user_a', a.production.id), null)
  assert.deepEqual(await updateProduction(db, 'user_a', a.production.id, { rev: 3, title: 'x' }), { error: 'not_found' })
})

test('D1 : séries courtes et podcasts rangés à part (liste par kind), data de la série normalisée', async () => {
  const db = testD1()
  const pod = await createProduction(db, 'user_a', { kind: 'podcast', title: 'Le Grin' }, { now: 1000 })
  const dr = await createProduction(db, 'user_a', { kind: 'drama', title: 'Feu Ami', data: { concept: 'Un mariage', format: { ratio: '16:9' }, hosts: [1] } }, { now: 2000 })
  assert.deepEqual(dr.production.data, { ...DRAMA_DEFAULTS, concept: 'Un mariage', format: { ...DRAMA_DEFAULTS.format, ratio: '16:9' } })
  assert.deepEqual((await listProductions(db, 'user_a', 'drama')).map((p) => [p.id, p.kind]), [[dr.production.id, 'drama']])
  assert.deepEqual((await listProductions(db, 'user_a', 'podcast')).map((p) => p.id), [pod.production.id])
  assert.equal((await listProductions(db, 'user_a')).length, 2)
  // Modifier une série garde sa forme : les champs du podcast n'y entrent pas.
  const up = await updateProduction(db, 'user_a', dr.production.id, { rev: 1, data: { ...dr.production.data, studio: 'tv', season: [{ title: 'Le verre' }] } }, { now: 3000 })
  assert.deepEqual([up.production.kind, up.production.data.studio, up.production.data.season], ['drama', undefined, [{ id: 'ep1', title: 'Le verre', summary: '' }]])
})

test('D1 : un onglet d’avant les durées d’un clip ne ramène pas la durée choisie à celle par défaut', async () => {
  const db = testD1()
  for (const [kind, format] of [['podcast', { minutes: 3 }], ['faceless', { minutes: 5 }], ['conte', { minutes: 3 }], ['drama', { seconds: 60 }]]) {
    const { production: p } = await createProduction(db, 'user_a', { kind, data: { format: { seconds: 10 } } })
    const { seconds, ...rest } = p.data.format
    const up = await updateProduction(db, 'user_a', p.id, { rev: 1, data: { ...p.data, format: { ...rest, ...format } } })
    assert.deepEqual([seconds, up.production.data.format.seconds], [10, 10], kind)
    const mine = await updateProduction(db, 'user_a', p.id, { rev: 2, data: { ...p.data, format: { ...rest, seconds: 20 } } })
    assert.equal(mine.production.data.format.seconds, 20, kind)
  }
})

test('D1 : un onglet d’avant les séquences garde le nombre choisi ; un nouveau choix, même d’une seule, est suivi', async () => {
  const db = testD1()
  const { production: p } = await createProduction(db, 'user_a', { kind: 'podcast', data: { format: { sequences: 4 } } })
  const { sequences, ...rest } = p.data.format
  const old = await updateProduction(db, 'user_a', p.id, { rev: 1, data: { ...p.data, format: rest } })
  assert.deepEqual([sequences, old.production.data.format.sequences], [4, 4])
  const one = await updateProduction(db, 'user_a', p.id, { rev: 2, data: { ...p.data, format: { ...rest, sequences: 1 } } })
  assert.equal(one.production.data.format.sequences, 1)
})

test('D1 : série faceless rangée à part (liste par kind), data normalisée et gardée à la modification', async () => {
  const db = testD1()
  await createProduction(db, 'user_a', { kind: 'drama', title: 'Feu Ami' }, { now: 1000 })
  const fl = await createProduction(db, 'user_a', { kind: 'faceless', title: 'Empires d’Afrique', data: { concept: 'Les empires', narrator: { name: 'Ibrahim' }, cast: [1] } }, { now: 2000 })
  assert.deepEqual(fl.production.data, { ...FACELESS_DEFAULTS, concept: 'Les empires', narrator: { name: 'Ibrahim', voice: '', voiceId: '' } })
  assert.deepEqual((await listProductions(db, 'user_a', 'faceless')).map((p) => [p.id, p.kind]), [[fl.production.id, 'faceless']])
  assert.equal((await listProductions(db, 'user_a')).length, 2)
  const up = await updateProduction(db, 'user_a', fl.production.id, { rev: 1, data: { ...fl.production.data, style: 'gravure', studio: 'tv', season: [{ title: 'Mansa Musa' }] } }, { now: 3000 })
  assert.deepEqual([up.production.kind, up.production.data.style, up.production.data.studio, up.production.data.season], ['faceless', 'gravure', undefined, [{ id: 'ep1', title: 'Mansa Musa', summary: '' }]])
})

test('D1 : recueil de contes rangé à part (liste par kind), data normalisée et gardée à la modification', async () => {
  const db = testD1()
  await createProduction(db, 'user_a', { kind: 'faceless', title: 'Empires d’Afrique' }, { now: 1000 })
  const ct = await createProduction(db, 'user_a', { kind: 'conte', title: 'Contes de la savane', data: { concept: 'Leuk le lièvre', narrator: { name: 'Vieux Moussa' }, cast: [1] } }, { now: 2000 })
  assert.deepEqual(ct.production.data, { ...CONTE_DEFAULTS, concept: 'Leuk le lièvre', narrator: { name: 'Vieux Moussa', voice: '', voiceId: '' } })
  assert.deepEqual((await listProductions(db, 'user_a', 'conte')).map((p) => [p.id, p.kind]), [[ct.production.id, 'conte']])
  assert.equal((await listProductions(db, 'user_a', 'faceless')).length, 1)
  assert.equal((await listProductions(db, 'user_a')).length, 2)
  const up = await updateProduction(db, 'user_a', ct.production.id, { rev: 1, data: { ...ct.production.data, style: 'ombres', format: { minutes: 8 }, season: [{ title: 'Leuk et le puits' }] } }, { now: 3000 })
  assert.deepEqual([up.production.kind, up.production.data.style, up.production.data.format, up.production.data.season], ['conte', 'ombres', CONTE_DEFAULTS.format, [{ id: 'ep1', title: 'Leuk et le puits', summary: '' }]])
})

test('D1 : isolation entre comptes (introuvable, jamais interdit)', async () => {
  const db = testD1()
  const { production } = await createProduction(db, 'user_a', { kind: 'podcast', title: 'À moi' })
  assert.equal(await getProduction(db, 'user_b', production.id), null)
  assert.deepEqual(await listProductions(db, 'user_b', 'podcast'), [])
  assert.deepEqual(await updateProduction(db, 'user_b', production.id, { rev: 1, title: 'volé' }), { error: 'not_found' })
  assert.equal(await deleteProduction(db, 'user_b', production.id), false)
  assert.equal((await getProduction(db, 'user_a', production.id)).title, 'À moi')
})

test('D1 : conflit de version, rien n’est écrasé, la version courante est rendue', async () => {
  const db = testD1()
  const { production } = await createProduction(db, 'user_a', { kind: 'podcast', title: 'v1' })
  const first = await updateProduction(db, 'user_a', production.id, { rev: 1, title: 'appareil A' })
  assert.equal(first.production.rev, 2)
  const late = await updateProduction(db, 'user_a', production.id, { rev: 1, title: 'appareil B' })
  assert.equal(late.error, 'conflict')
  assert.deepEqual([late.production.rev, late.production.title], [2, 'appareil A'])
  // Écriture glissée entre la lecture et l'UPDATE : la condition sur `rev` de l'UPDATE la voit, relue en conflit.
  const racing = {
    raw: db.raw,
    prepare(sql) {
      if (/^UPDATE productions/.test(sql)) db.raw.prepare("UPDATE productions SET rev = rev + 1, title = 'devancé' WHERE id = ?").run(production.id)
      return db.prepare(sql)
    },
  }
  const raced = await updateProduction(racing, 'user_a', production.id, { rev: 2, title: 'trop tard' })
  assert.equal(raced.error, 'conflict')
  assert.deepEqual([raced.production.rev, raced.production.title], [3, 'devancé'])
})

test('D1 : 50 productions par compte au plus, `kind` inconnu, data trop grand', async () => {
  const db = testD1()
  for (let i = 0; i < 50; i++) assert.ok((await createProduction(db, 'user_a', { kind: 'podcast', title: `n${i}` }, { now: i })).production)
  assert.deepEqual(await createProduction(db, 'user_a', { kind: 'podcast' }), { error: 'too_many' })
  assert.ok((await createProduction(db, 'user_b', { kind: 'podcast' })).production) // la limite est par compte
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM productions WHERE user_id = 'user_a'").get().n, 50)
  assert.equal((await listProductions(db, 'user_a', 'podcast')).length, 50)
  assert.deepEqual(await createProduction(db, 'user_c', { kind: 'clip' }), { error: 'bad_kind' })
  // La forme du podcast tient sous 32 Ko (saison accentuée comprise) : la limite est essayée ici avec un plafond abaissé.
  assert.deepEqual(await createProduction(db, 'user_c', { kind: 'podcast', data: { concept: 'x'.repeat(600) } }, { maxBytes: 500 }), { error: 'too_large' })
  const { production } = await createProduction(db, 'user_c', { kind: 'podcast' })
  assert.deepEqual(await updateProduction(db, 'user_c', production.id, { rev: 1, data: { concept: 'x'.repeat(600) } }, { maxBytes: 500 }), { error: 'too_large' })
  assert.equal((await updateProduction(db, 'user_c', production.id, { rev: 1, title: 'titre seul' }, { maxBytes: 500 })).production.rev, 2)
  assert.equal(dataBytes(normalizePodcast({ concept: '😀'.repeat(5000), outline: Array.from({ length: 20 }, () => ({ id: 'é'.repeat(50), title: '"'.repeat(100), duration: '\\'.repeat(50) })) })) < MAX_DATA_BYTES, true)
})

test('migration 0015 : se rejoue sans erreur', () => {
  const db = testD1() // déjà appliquée une fois par testD1
  db.exec(sqlOf('0015_productions.sql'))
  db.exec(sqlOf('0015_productions.sql'))
  assert.ok(db.raw.prepare("SELECT name FROM sqlite_master WHERE name = 'productions_user'").get())
})

/* HTTP ---------------------------------------------------------------------------------------------------------------------- */

const ISSUER = 'https://clerk.example.test'
const ORIGIN = 'https://qreativ.example.test'
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])
const JWKS = { keys: [{ ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }] }
async function sign(sub) {
  const now = Math.floor(Date.now() / 1000)
  const head = enc({ alg: 'RS256', typ: 'JWT', kid: 'k1' })
  const body = enc({ iss: ISSUER, azp: ORIGIN, iat: now, nbf: now - 1, exp: now + 600, sub })
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`))).toString('base64url')
  return `${head}.${body}.${sig}`
}

/** L'API entière, plusieurs comptes authentifiés (un vrai Account chacun), une vraie base D1 (SQLite). */
function setup() {
  const db = testD1()
  const stores = new Map()
  const accounts = new Map()
  const account = (name) => {
    if (!accounts.has(name)) {
      const m = new Map(); stores.set(name, m)
      accounts.set(name, new Account({ storage: { get: async (k) => structuredClone(m.get(k)), put: async (k, v) => { m.set(k, structuredClone(v)) } } }, { ENV: 'dev', DB: db }))
    }
    return accounts.get(name)
  }
  const env = {
    ENV: 'production', CLERK_ISSUER: ISSUER, ALLOWED_ORIGINS: ORIGIN, DB: db, FAL_KEY: 'test',
    ACCOUNT: { idFromName: (n) => n, get: (name) => ({ fetch: (url, init) => account(name).fetch(new Request(url, init)) }) },
  }
  const real = globalThis.fetch
  globalThis.fetch = async (url) => (String(url).endsWith('/.well-known/jwks.json') ? Response.json(JWKS) : Response.json({}, { status: 500 }))
  resetAuthCache()
  const tokens = {}
  const as = async (sub, path, { method = 'GET', body, raw, headers = {} } = {}) => {
    tokens[sub] ??= await sign(sub)
    const init = { method, headers: { authorization: `Bearer ${tokens[sub]}`, ...(body !== undefined || raw !== undefined ? { 'content-type': 'application/json' } : {}), ...headers } }
    if (body !== undefined) init.body = JSON.stringify(body)
    if (raw !== undefined) init.body = raw
    if (raw instanceof ReadableStream) init.duplex = 'half' // corps envoyé par morceaux, sans content-length
    const res = await app.fetch(new Request(`http://api${path}`, init), env)
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* texte */ }
    return { status: res.status, body: json, headers: res.headers }
  }
  const block = (name) => { account(name); stores.get(name).set('blocked', { at: 1, actor: 'user_admin', reason: 'test' }) }
  return { db, env, as, block, restore: () => { globalThis.fetch = real } }
}

test('HTTP : les cinq routes, de la création à la suppression', async () => {
  const t = setup()
  try {
    const created = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast', title: 'Le Grin', data: { concept: 'Deux amis', studio: 'radio', bidule: 1 } } })
    assert.equal(created.status, 201)
    const p = created.body.production
    assert.deepEqual(Object.keys(p).sort(), ['created_at', 'data', 'id', 'kind', 'rev', 'title', 'updated_at'])
    assert.deepEqual([p.kind, p.title, p.rev, p.data.concept, p.data.studio, p.data.bidule], ['podcast', 'Le Grin', 1, 'Deux amis', 'radio', undefined])

    const list = await t.as('user_a', '/productions?kind=podcast')
    assert.equal(list.status, 200)
    assert.deepEqual(list.body.productions, [{ id: p.id, kind: 'podcast', title: 'Le Grin', rev: 1, created_at: p.created_at, updated_at: p.updated_at }])
    assert.equal((await t.as('user_a', '/productions')).body.productions.length, 1)

    const got = await t.as('user_a', `/productions/${p.id}`)
    assert.deepEqual([got.status, got.body.production], [200, p])

    const patched = await t.as('user_a', `/productions/${p.id}`, { method: 'PATCH', body: { rev: 1, title: 'Le Grin 2', data: { ...p.data, concept: 'Trois amis' } } })
    assert.equal(patched.status, 200)
    assert.deepEqual([patched.body.production.rev, patched.body.production.title, patched.body.production.data.concept, patched.body.production.data.studio], [2, 'Le Grin 2', 'Trois amis', 'radio'])

    const conflict = await t.as('user_a', `/productions/${p.id}`, { method: 'PATCH', body: { rev: 1, title: 'ancien onglet' } })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error, 'conflict')
    assert.deepEqual(conflict.body.production, patched.body.production)

    const del = await t.as('user_a', `/productions/${p.id}`, { method: 'DELETE' })
    assert.deepEqual([del.status, del.body], [200, { ok: true }])
    assert.deepEqual([(await t.as('user_a', `/productions/${p.id}`)).status, (await t.as('user_a', `/productions/${p.id}`, { method: 'DELETE' })).status], [404, 404])
  } finally { t.restore() }
})

test('HTTP : série courte (kind drama) créée, listée à part, relue et modifiée', async () => {
  const t = setup()
  try {
    await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast', title: 'Le Grin' } })
    const created = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'drama', title: 'Feu Ami', data: { concept: 'Un mariage', cast: [{ id: 'awa', name: 'Awa', role: 'la mariée' }], studio: 'radio' } } })
    assert.equal(created.status, 201)
    const p = created.body.production
    assert.deepEqual([p.kind, p.title, p.rev, p.data.format, p.data.cast, p.data.studio], ['drama', 'Feu Ami', 1, DRAMA_DEFAULTS.format, [{ id: 'awa', name: 'Awa', role: 'la mariée' }], undefined])
    const list = await t.as('user_a', '/productions?kind=drama')
    assert.equal(list.status, 200)
    assert.deepEqual(list.body.productions.map((x) => [x.id, x.kind, x.title]), [[p.id, 'drama', 'Feu Ami']])
    assert.equal((await t.as('user_a', '/productions?kind=podcast')).body.productions.length, 1)
    assert.deepEqual((await t.as('user_a', `/productions/${p.id}`)).body.production, p)
    const patched = await t.as('user_a', `/productions/${p.id}`, { method: 'PATCH', body: { rev: 1, data: { ...p.data, format: { ratio: '16:9', episodes: 10, seconds: 20 }, subtitles: 'bold' } } })
    assert.equal(patched.status, 200)
    assert.deepEqual([patched.body.production.rev, patched.body.production.data.format, patched.body.production.data.subtitles], [2, { ratio: '16:9', episodes: 10, seconds: 20 }, 'bold'])
  } finally { t.restore() }
})

test('HTTP : série faceless créée, listée à part, relue et modifiée', async () => {
  const t = setup()
  try {
    await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'drama', title: 'Feu Ami' } })
    const created = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'faceless', title: 'Empires d’Afrique', data: { concept: 'Les empires', narrator: { name: 'Ibrahim', voice: 'grave' }, studio: 'radio' } } })
    assert.equal(created.status, 201)
    const p = created.body.production
    assert.deepEqual([p.kind, p.title, p.rev, p.data.format, p.data.narrator, p.data.studio], ['faceless', 'Empires d’Afrique', 1, FACELESS_DEFAULTS.format, { name: 'Ibrahim', voice: 'grave', voiceId: '' }, undefined])
    const list = await t.as('user_a', '/productions?kind=faceless')
    assert.equal(list.status, 200)
    assert.deepEqual(list.body.productions.map((x) => [x.id, x.kind]), [[p.id, 'faceless']])
    assert.deepEqual((await t.as('user_a', `/productions/${p.id}`)).body.production, p)
    const patched = await t.as('user_a', `/productions/${p.id}`, { method: 'PATCH', body: { rev: 1, data: { ...p.data, format: { episodes: 6, minutes: 5, seconds: 45, ratio: '9:16' }, music: 'none' } } })
    assert.equal(patched.status, 200)
    assert.deepEqual([patched.body.production.rev, patched.body.production.data.format, patched.body.production.data.music], [2, { episodes: 6, minutes: 5, seconds: 45, ratio: '9:16' }, 'none'])
  } finally { t.restore() }
})

test('HTTP : recueil de contes créé, listé à part, relu et modifié', async () => {
  const t = setup()
  try {
    await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'faceless', title: 'Empires d’Afrique' } })
    const created = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'conte', title: 'Contes de la savane', data: { concept: 'Leuk le lièvre', narrator: { name: 'Vieux Moussa', voice: 'chaleureuse' }, studio: 'radio' } } })
    assert.equal(created.status, 201)
    const p = created.body.production
    assert.deepEqual([p.kind, p.title, p.rev, p.data.format, p.data.narrator, p.data.style, p.data.studio], ['conte', 'Contes de la savane', 1, CONTE_DEFAULTS.format, { name: 'Vieux Moussa', voice: 'chaleureuse', voiceId: '' }, 'dessin2d', undefined])
    const list = await t.as('user_a', '/productions?kind=conte')
    assert.equal(list.status, 200)
    assert.deepEqual(list.body.productions.map((x) => [x.id, x.kind]), [[p.id, 'conte']])
    assert.deepEqual((await t.as('user_a', `/productions/${p.id}`)).body.production, p)
    const patched = await t.as('user_a', `/productions/${p.id}`, { method: 'PATCH', body: { rev: 1, data: { ...p.data, format: { episodes: 6, minutes: 3, seconds: 45, ratio: '9:16' }, music: 'djembe' } } })
    assert.equal(patched.status, 200)
    assert.deepEqual([patched.body.production.rev, patched.body.production.data.format, patched.body.production.data.music], [2, { episodes: 6, minutes: 3, seconds: 45, ratio: '9:16' }, 'djembe'])
  } finally { t.restore() }
})

test('HTTP : la production d’un autre compte est introuvable (404 partout, jamais 403)', async () => {
  const t = setup()
  try {
    const { body } = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast', title: 'Secret' } })
    const id = body.production.id
    assert.deepEqual((await t.as('user_b', '/productions?kind=podcast')).body.productions, [])
    for (const [method, payload] of [['GET'], ['PATCH', { rev: 1, title: 'volé' }], ['DELETE']]) {
      const r = await t.as('user_b', `/productions/${id}`, { method, body: payload })
      assert.deepEqual([r.status, r.body], [404, { error: 'not_found' }], method)
    }
    const unknown = await t.as('user_a', '/productions/prod-inexistante')
    assert.deepEqual([unknown.status, unknown.body], [404, { error: 'not_found' }])
    assert.equal((await t.as('user_a', '/productions/a%20b%3B')).status, 404) // identifiant invalide : 404 sans interroger D1
    assert.equal((await t.as('user_a', `/productions/${id}`)).body.production.title, 'Secret')
    assert.equal((await t.as('user_a', '/productions')).status, 200)
    const anon = await app.fetch(new Request('http://api/productions'), t.env)
    assert.equal(anon.status, 401)
  } finally { t.restore() }
})

test('HTTP : corps invalide (400, jamais 500), bad_kind, rev manquant, too_large, too_many', async () => {
  const t = setup()
  try {
    for (const raw of ['{pas du json', '[1,2]', '"texte"', 'null', '']) {
      const r = await t.as('user_a', '/productions', { method: 'POST', raw })
      assert.deepEqual([r.status, r.body], [400, { error: 'bad_request' }], raw)
    }
    assert.deepEqual((await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'clip' } })).body, { error: 'bad_kind' })
    assert.equal((await t.as('user_a', '/productions', { method: 'POST', body: { title: 'sans kind' } })).status, 400)
    assert.deepEqual([(await t.as('user_a', '/productions?kind=clip')).status, (await t.as('user_a', '/productions?kind=clip')).body], [400, { error: 'bad_kind' }])

    const { body } = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast' } })
    const id = body.production.id
    for (const payload of [{ title: 'sans rev' }, { rev: '1', title: 'x' }, { rev: 1.5 }, { rev: null }]) {
      const r = await t.as('user_a', `/productions/${id}`, { method: 'PATCH', body: payload })
      assert.deepEqual([r.status, r.body], [400, { error: 'bad_request' }], JSON.stringify(payload))
    }
    assert.equal((await t.as('user_a', `/productions/${id}`, { method: 'PATCH', raw: '{"rev":' })).status, 400)
    assert.equal((await t.as('user_a', `/productions/${id}`)).body.production.rev, 1) // rien n'a été écrit

    const huge = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast', data: { concept: 'x'.repeat(1030 * 1024) } } })
    assert.deepEqual([huge.status, huge.body], [413, { error: 'too_large' }])
    const hugePatch = await t.as('user_a', `/productions/${id}`, { method: 'PATCH', body: { rev: 1, data: { concept: 'x'.repeat(1030 * 1024) } } })
    assert.deepEqual([hugePatch.status, hugePatch.body], [413, { error: 'too_large' }])
    // La borne compte des octets : 600 000 « é » font 600 000 caractères mais 1 200 000 octets.
    const accents = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast', data: { concept: 'é'.repeat(600_000) } } })
    assert.deepEqual([accents.status, accents.body], [413, { error: 'too_large' }])
    // Sans content-length (envoi par morceaux) : lecture coupée dès que 1 Mo est dépassé, le reste du flux n'est jamais lu.
    let pulled = 0
    const chunk = new TextEncoder().encode('x'.repeat(64 * 1024))
    const endless = new ReadableStream({ pull(ctl) { pulled++; ctl.enqueue(pulled === 1 ? new TextEncoder().encode('{"kind":"podcast","title":"') : chunk) } })
    const streamed = await t.as('user_a', '/productions', { method: 'POST', raw: endless })
    assert.deepEqual([streamed.status, streamed.body], [413, { error: 'too_large' }])
    assert.ok(pulled <= 20, `morceaux lus : ${pulled}`)
    const small = new ReadableStream({ start(ctl) { ctl.enqueue(new TextEncoder().encode('{"kind":"podcast",')); ctl.enqueue(new TextEncoder().encode('"title":"Par morceaux · é"}')); ctl.close() } })
    const ok = await t.as('user_a', '/productions', { method: 'POST', raw: small })
    assert.deepEqual([ok.status, ok.body.production.title], [201, 'Par morceaux · é'])
    assert.equal((await t.as('user_a', `/productions/${ok.body.production.id}`, { method: 'DELETE' })).status, 200)
    // Sous la limite du corps, un concept trop long est simplement coupé à 600 caractères.
    const cut = await t.as('user_a', `/productions/${id}`, { method: 'PATCH', body: { rev: 1, data: { concept: 'x'.repeat(10_000) } } })
    assert.deepEqual([cut.status, cut.body.production.data.concept.length], [200, 600])

    for (let i = 1; i < 50; i++) assert.equal((await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast', title: `n${i}` } })).status, 201)
    const tooMany = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast' } })
    assert.deepEqual([tooMany.status, tooMany.body], [409, { error: 'too_many' }])
    assert.equal((await t.as('user_a', '/productions?kind=podcast')).body.productions.length, 50)
  } finally { t.restore() }
})

test('HTTP : compte bloqué, lecture permise, écritures refusées ; D1 absente ou en panne : 503', async () => {
  const t = setup()
  try {
    const { body } = await t.as('user_a', '/productions', { method: 'POST', body: { kind: 'podcast', title: 'Avant' } })
    const id = body.production.id
    t.block('user_a')
    for (const [method, path, payload] of [['POST', '/productions', { kind: 'podcast' }], ['PATCH', `/productions/${id}`, { rev: 1, title: 'x' }], ['DELETE', `/productions/${id}`]]) {
      const r = await t.as('user_a', path, { method, body: payload })
      assert.deepEqual([r.status, r.body.error], [403, 'account_blocked'], method)
    }
    assert.equal((await t.as('user_a', `/productions/${id}`)).body.production.title, 'Avant')
    assert.equal((await t.as('user_a', '/productions')).status, 200)
    t.db.failing = true
    assert.deepEqual([(await t.as('user_b', `/productions/${id}`)).status, (await t.as('user_b', `/productions/${id}`)).body], [503, { error: 'db_unavailable' }])
    t.db.failing = false
    const noDb = await app.fetch(new Request('http://api/productions', { headers: { authorization: `Bearer ${await sign('user_c')}` } }), { ...t.env, DB: undefined })
    assert.equal(noDb.status, 503)
  } finally { t.restore() }
})

test('HTTP : PATCH autorisé par CORS', async () => {
  const t = setup()
  try {
    const res = await app.fetch(new Request('http://api/productions/x', { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'PATCH' } }), t.env)
    assert.match(res.headers.get('access-control-allow-methods') ?? '', /PATCH/)
  } finally { t.restore() }
})

test('D1 : une sauvegarde sans `recit` (onglet d’avant le récit) garde le récit enregistré et son déroulé', async () => {
  const db = testD1()
  const an = await createProduction(db, 'user_a', { kind: 'conte', title: 'Ma série', data: { recit: 'libre' } }, { now: 1000 })
  assert.equal(an.production.data.recit, 'libre')
  const { recit, ...old } = an.production.data
  const up = await updateProduction(db, 'user_a', an.production.id, { rev: 1, data: { ...old, concept: 'Une ville la nuit' } }, { now: 2000 })
  assert.deepEqual([up.production.data.recit, up.production.data.outline, up.production.data.concept], ['libre', an.production.data.outline, 'Une ville la nuit'])
  const back = await updateProduction(db, 'user_a', an.production.id, { rev: 2, data: { ...up.production.data, recit: 'conte' } }, { now: 3000 })
  assert.equal(back.production.data.recit, 'conte')
  const fl = await createProduction(db, 'user_a', { kind: 'faceless', title: 'Empires' }, { now: 4000 })
  const fu = await updateProduction(db, 'user_a', fl.production.id, { rev: 1, data: { ...fl.production.data } }, { now: 5000 })
  assert.equal('recit' in fu.production.data, false)
})
