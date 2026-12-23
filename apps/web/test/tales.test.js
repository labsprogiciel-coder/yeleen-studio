import { test } from 'node:test'
import assert from 'node:assert/strict'
import { failureHead, progressHead, stageMeta } from '../src/lib/episodeRun.js'
import {
  TALES_MAX, TALE_STATUSES, TALE_TITLE_MAX, applyTitle, cleanTitle, counterText, currentTale, hasVideo, isFullDraft, keptText, newTale, noticeShown, readyLabel, retiredSeasonWrites, stageTales,
  startTale, startedTales, statusPill, statusText, taleId, taleList, taleName, taleStatus, taleWords, tileTale, upsertTale,
  talesMax, nextTale, seasonWritten,
} from '../src/lib/tales.js'
import { CONTE, FACELESS } from '../src/components/project/examples.js'

// Typographie française : espace insécable avant « : », « ; », « ? », « ! » (jamais une espace ordinaire), apostrophe typographique.
const typo = (t) => { assert.doesNotMatch(t, / [:;?!]/, t); assert.doesNotMatch(t, /'/, t) }
const ready = (extra = {}) => ({ status: 'ready', video: { url: 'u' }, run: { seconds: 302, engine: 'stills' }, ...extra })
const season = (...items) => items.map(([id, title = '', summary = '']) => ({ id, title, summary }))
const CLOCK = 1797810519792 // une horloge fixe : « tmxwhw7c0 »

test('taleId : « t » puis l’horloge en base 36, jamais repris dans la saison, 24 caractères au plus', () => {
  assert.equal(taleId(CLOCK), `t${CLOCK.toString(36)}`)
  assert.match(taleId(CLOCK), /^t[0-9a-z]+$/)
  assert.equal(taleId(0), 't0')
  // Déjà pris : l'horloge avance d'un cran, jusqu'à un identifiant libre.
  assert.equal(taleId(10, season(['ta'])), 'tb')
  assert.equal(taleId(10, season(['ta'], ['tb'], ['tc'])), 'td')
  assert.equal(taleId(10, season(['e1'], ['e2'])), 'ta')
  // Horloge illisible ou négative : zéro, sans jamais rendre « tNaN ».
  for (const bad of [NaN, undefined, null, 'x', -5]) assert.equal(taleId(bad), 't0')
  assert.equal(taleId(12.9), 'tc')
  assert.ok(taleId(Number.MAX_SAFE_INTEGER).length <= 24)
  assert.equal(taleId(10, null), 'ta')
  assert.equal(taleId(10, [null, { id: 'ta' }]), 'tb')
})

test('counterText : « 64 / 220 », milliers séparés', () => {
  assert.equal(counterText(64, 220), '64 / 220')
  assert.equal(counterText(0, 220), '0 / 220')
  assert.match(counterText(5840, 15000), /^5\s840 \/ 15\s000$/)
})

test('upsertTale : modifie le conte, ou l’ajoute en fin de saison à la première frappe ; saison pleine : rien', () => {
  const s = season(['a', 'Leuk', 'x'], ['b'])
  assert.deepEqual(upsertTale(s, 'b', { summary: 'idée' }), season(['a', 'Leuk', 'x'], ['b', '', 'idée']))
  assert.deepEqual(upsertTale(s, 'a', { summary: '' }), season(['a', 'Leuk', ''], ['b'])) // l'idée effacée à la main garde le titre
  assert.deepEqual(upsertTale(s, 'c', { summary: 'neuf' }), [...s, { id: 'c', title: '', summary: 'neuf' }])
  assert.deepEqual(upsertTale(s, 'c'), [...s, { id: 'c', title: '', summary: '' }])
  assert.deepEqual(upsertTale(null, 'c', { summary: 'x' }), [{ id: 'c', title: '', summary: 'x' }])
  assert.notEqual(upsertTale(s, 'b', { summary: 'idée' }), s) // jamais modifiée sur place
  assert.deepEqual(s, season(['a', 'Leuk', 'x'], ['b']))
  const full = Array.from({ length: TALES_MAX }, (_, i) => ({ id: `e${i}`, title: '', summary: '' }))
  assert.equal(upsertTale(full, 'neuf', { summary: 'x' }), full)
  assert.equal(upsertTale(full, 'e3', { summary: 'x' })[3].summary, 'x') // un conte déjà là se modifie toujours
  for (const bad of ['', null, undefined, 5]) assert.deepEqual(upsertTale(s, bad, { summary: 'x' }), s)
})

test('saison pleine : un brouillon n’y peut rien recevoir ; aucun chemin du parcours n’y ouvre de brouillon', () => {
  const entries = (k) => Array.from({ length: k }, (_, i) => ({ id: `e${i}`, title: i % 3 ? `T${i}` : '', summary: i % 2 ? 'idée' : '' }))
  const full = entries(TALES_MAX)
  const tales = taleList(full)
  assert.equal(isFullDraft(tales, currentTale(tales, 'neuf')), true) // saison remplie ailleurs sous un brouillon ouvert
  assert.equal(isFullDraft(tales, currentTale(tales, 'e4')), false)
  const less = taleList(full.slice(0, 19))
  assert.equal(isFullDraft(less, currentTale(less, 'neuf')), false)
  // « Faire un autre épisode », tuile « + », ouverture : jamais un brouillon à 20 entrées, prêtes ou non.
  for (const byId of [{}, Object.fromEntries(full.map((e) => [e.id, ready()]))]) {
    const all = taleList(full, byId)
    const opened = [newTale(all, CLOCK), ...all.map((t) => tileTale(all, t, CLOCK)), tileTale(all, currentTale(all, 'neuf'), CLOCK)].filter(Boolean)
    for (const t of opened) assert.equal(isFullDraft(all, currentTale(all, t.id)), false, t.id)
    assert.equal(isFullDraft(all, currentTale(all, startTale(all, CLOCK))), false)
  }
  assert.equal(taleWords('conte').fullWhy, '20 épisodes au plus.')
  assert.equal(taleWords('faceless').fullWhy, '20 vidéos au plus.')
})

test('applyTitle : le titre de l’IA seulement si le conte n’en a pas et n’a pas encore de génération', () => {
  const s = season(['a', '', 'idée'], ['b', 'Bouki', 'idée'])
  assert.deepEqual(applyTitle(s, 'a', '  Leuk et le puits\n'), season(['a', 'Leuk et le puits', 'idée'], ['b', 'Bouki', 'idée']))
  assert.equal(applyTitle(s, 'b', 'Autre'), s) // déjà titré
  assert.equal(applyTitle(s, 'a', 'Leuk', { run: true }), s) // déjà généré : le changer périmerait la vidéo
  assert.equal(applyTitle(s, 'zz', 'Leuk'), s) // conte inconnu
  for (const bad of ['', '   ', null, undefined, 3]) assert.equal(applyTitle(s, 'a', bad), s)
  assert.equal(applyTitle(season(['a', '   ']), 'a', 'Leuk')[0].title, 'Leuk') // un titre d'espaces n'en est pas un
  assert.equal(applyTitle(s, 'a', 'x'.repeat(100))[0].title.length, TALE_TITLE_MAX)
  assert.deepEqual(applyTitle(null, 'a', 'Leuk'), [])
})

test('taleStatus : Idée, Écrit, En cours, Prêt, Échec, À régénérer (une vidéo prête que le serveur dit périmée)', () => {
  assert.equal(taleStatus(null, ''), 'idea')
  assert.equal(taleStatus(undefined), 'idea')
  assert.equal(taleStatus({ status: 'idle' }, '   '), 'idea')
  assert.equal(taleStatus({ status: 'idle' }, '[Partie 1]'), 'written')
  assert.equal(taleStatus(null, 'texte'), 'written')
  assert.equal(taleStatus({ status: 'busy' }, 'texte'), 'busy')
  assert.equal(taleStatus({ status: 'assembling' }, 'texte'), 'busy')
  assert.equal(taleStatus(ready(), 'texte'), 'ready')
  assert.equal(taleStatus(ready({ stale: true }), 'texte'), 'stale')
  assert.equal(taleStatus({ status: 'failed' }, 'texte'), 'failed')
  // `stale` peut être vrai sur une ligne en échec ou en cours : « À régénérer » ne vaut que pour une vidéo prête.
  assert.equal(taleStatus({ status: 'failed', stale: true }, 'texte'), 'failed')
  assert.equal(taleStatus({ status: 'busy', stale: true }, 'texte'), 'busy')
  assert.equal(taleStatus({ status: 'ready', stale: true }, 'texte'), 'written') // « prêt » sans vidéo lisible : pas une vidéo
  for (const st of ['idea', 'written', 'busy', 'ready', 'failed', 'stale']) assert.ok(TALE_STATUSES.includes(st))
  assert.equal(TALE_STATUSES.length, 6)
})

test('statusText et statusPill : libellés accordés, « À régénérer » en ton périmé', () => {
  assert.deepEqual(TALE_STATUSES.map((s) => statusText(s, 'conte')), ['Idée', 'Écrit', 'En cours', 'Prêt', 'Échec', 'À régénérer'])
  assert.deepEqual(TALE_STATUSES.map((s) => statusText(s, 'faceless')), ['Idée', 'Écrite', 'En cours', 'Prête', 'Échec', 'À régénérer'])
  assert.equal(statusText('inconnu'), 'Idée')
  assert.equal(statusText('ready'), 'Prêt')
  assert.deepEqual(statusPill('idea', 'conte'), { status: 'todo', statusLabel: 'Idée' })
  assert.deepEqual(statusPill('written', 'faceless'), { status: 'written', statusLabel: 'Écrite' })
  assert.deepEqual(statusPill('busy'), { status: 'busy', statusLabel: 'En cours' })
  assert.deepEqual(statusPill('ready', 'faceless'), { status: 'ready', statusLabel: 'Prête' })
  assert.deepEqual(statusPill('failed'), { status: 'failed', statusLabel: 'Échec' })
  assert.deepEqual(statusPill('stale'), { status: 'ready', tone: 'stale', statusLabel: 'À régénérer' })
})

test('taleList : rang, état et « commencé » de chaque conte ; le script du champ passe avant celui du serveur', () => {
  const s = season(['a', 'Leuk', 'idée a'], ['b', '', ''], ['c', '', 'idée c'], ['d'], ['e'], ['f', ' '])
  const byId = { a: ready({ script: 'serveur' }), b: { status: 'idle', script: 'script b' }, d: { status: 'failed', run: { engine: 'stills' } }, e: { status: 'idle', script: '' } }
  const tales = taleList(s, byId, { a: { text: 'champ' }, c: { text: '' } })
  assert.deepEqual(tales.map((t) => t.n), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(tales.map((t) => t.status), ['ready', 'written', 'idea', 'failed', 'idea', 'idea'])
  assert.deepEqual(tales.map((t) => t.started), [true, true, true, true, false, false])
  assert.equal(tales[0].script, 'champ')
  assert.equal(tales[1].script, 'script b')
  assert.equal(tales[0].title, 'Leuk')
  assert.equal(tales[5].title, '') // titre d'espaces : vide
  assert.equal(tales[0].e, byId.a)
  assert.equal(tales[2].e, null)
  assert.deepEqual(startedTales(tales).map((t) => t.id), ['a', 'b', 'c', 'd'])
  // Une génération en cours sans idée ni script (cas limite) compte comme commencée ; une ligne « idle » vide, non.
  assert.equal(taleList(season(['x']), { x: { status: 'busy' } })[0].started, true)
  assert.equal(taleList(season(['x']), { x: { status: 'idle' } })[0].started, false)
  assert.equal(taleList(season(['x']), { x: { status: 'idle', run: { id: 'r' } } })[0].started, true)
  assert.deepEqual(taleList(null), [])
  assert.deepEqual(taleList(undefined, null, null), [])
  assert.deepEqual(startedTales(null), [])
  // Valeurs mal formées dans la saison : jamais d'exception, jamais « undefined » affiché.
  const odd = taleList([{ id: 'o', title: 5, summary: null }], { o: { status: 'idle', script: 9 } })
  assert.deepEqual({ title: odd[0].title, summary: odd[0].summary, script: odd[0].script, started: odd[0].started }, { title: '', summary: '', script: '', started: false })
})

test('currentTale : le conte de la saison, sinon le brouillon de la page (rang suivant, tout vide)', () => {
  const tales = taleList(season(['a', 'Leuk', 'x'], ['b']))
  assert.equal(currentTale(tales, 'a'), tales[0])
  assert.deepEqual(currentTale(tales, 'neuf'), { id: 'neuf', n: 3, title: '', summary: '', script: '', status: 'idea', started: false, e: null, draft: true })
  assert.equal(currentTale([], 't1').n, 1)
  assert.equal(currentTale(null, 't1').n, 1)
  assert.equal(currentTale(tales, null).draft, true)
})

test('newTale : une entrée restée vide de la saison, sinon un brouillon ; null à 20 contes', () => {
  const tales = taleList(season(['a', 'A'], ['b'], ['c', '', 'x']))
  assert.deepEqual(newTale(tales, CLOCK), { id: 'b', n: 2, draft: false })
  const all = taleList(season(['a', 'A'], ['c', '', 'x']))
  assert.deepEqual(newTale(all, CLOCK), { id: taleId(CLOCK), n: 3, draft: true })
  assert.deepEqual(newTale([], 7), { id: 't7', n: 1, draft: true })
  assert.deepEqual(newTale(null, 7), { id: 't7', n: 1, draft: true })
  const full = taleList(Array.from({ length: TALES_MAX }, (_, i) => ({ id: `e${i}`, title: 'T', summary: '' })))
  assert.equal(newTale(full, CLOCK), null)
  // 19 contes : encore un ; le vingtième est le dernier.
  assert.equal(newTale(full.slice(0, 19), CLOCK).n, 20)
})

test('startTale : le premier conte commencé sans vidéo, sinon le dernier commencé, sinon un conte neuf', () => {
  const s = season(['a', 'A'], ['b', 'B'], ['c', '', 'idée'], ['d', 'D'])
  assert.equal(startTale(taleList(s, { a: ready(), b: ready() }), CLOCK), 'c')
  assert.equal(startTale(taleList(s, { a: ready(), b: { status: 'failed' } }), CLOCK), 'b') // en échec : pas prêt
  assert.equal(startTale(taleList(s, { a: ready(), b: { status: 'busy' } }), CLOCK), 'b')
  assert.equal(startTale(taleList(s, { a: ready(), b: ready(), c: ready({ stale: true }), d: ready() }), CLOCK), 'd') // tout a sa vidéo : le dernier
  assert.equal(startTale(taleList(season(['a'], ['b'])), CLOCK), 'a') // rien de commencé : une entrée vide de la saison
  assert.equal(startTale([], 7), 't7') // saison vide : un brouillon
  assert.equal(startTale(null, 7), 't7')
  // Saison pleine d'entrées vides (n'existe pas en pratique) : la première entrée vide est reprise.
  assert.equal(startTale(taleList(Array.from({ length: TALES_MAX }, (_, i) => ({ id: `e${i}`, title: '', summary: '' }))), CLOCK), 'e0')
})

test('cartes du Résultat : progressHead et failureHead en une phrase, sans l’argent ; la scène dit « à régénérer »', () => {
  const stills = (extra) => ({ run: { engine: 'stills', seconds: 300, resolution: '1K' }, images: { done: 12, total: 30 }, voices: { done: 2, total: 5 }, ...extra })
  assert.equal(progressHead(stills({ status: 'busy' })), 'Images 12/30 · voix 2/5.')
  assert.equal(progressHead(stills({ status: 'assembling' })), 'Assemblage des images et de la voix off…')
  assert.equal(progressHead({ run: { engine: 'stills' }, status: 'busy' }), 'Génération des images et de la voix off.')
  assert.equal(progressHead({ status: 'busy', parts: [{ status: 'done' }, { status: 'busy' }, { status: 'queued' }] }), 'Génération des clips\u00a0: 1 sur 3 prêt.')
  assert.equal(progressHead({ status: 'busy', parts: [{ status: 'done' }, { status: 'done' }, { status: 'queued' }] }), 'Génération des clips\u00a0: 2 sur 3 prêts.')
  assert.equal(progressHead({ status: 'busy', parts: [{ status: 'busy' }] }), 'Génération du clip en cours.')
  assert.equal(progressHead({ status: 'assembling', merges: [] }), 'Assemblage des clips…')
  for (const e of [null, { status: 'ready', video: { url: 'u' } }, { status: 'failed' }, { status: 'idle' }]) assert.equal(progressHead(e), '')

  assert.equal(failureHead(stills({ status: 'failed', failure: 'part_failed', failedPart: 3, failedItem: 'voice' })), 'La voix de la partie 4 n’a pas abouti.')
  assert.equal(failureHead(stills({ status: 'failed', failure: 'part_failed', failedPart: 0, failedItem: 'images' })), 'Trop d’images de la partie 1 ont échoué.')
  assert.equal(failureHead(stills({ status: 'failed', failure: 'merge_failed' })), 'L’assemblage des images et de la voix off n’a pas abouti.')
  assert.equal(failureHead({ status: 'failed', failure: 'merge_failed' }), 'L’assemblage des clips n’a pas abouti.')
  assert.equal(failureHead({ status: 'failed' }), 'La génération n’a pas abouti.')
  // Ni l'argent ni la relance : la carte les montre à part (le registre, l'action du pied).
  const paid = stills({ status: 'failed', failure: 'part_failed', failedPart: 3, failedItem: 'voice', paid: 86.6, refunded: 21.6, resume: { cost: 21.6 } })
  assert.doesNotMatch(failureHead(paid), /cauris|Relancer|rembours/i)
  for (const t of [progressHead(stills({ status: 'busy' })), failureHead(paid), failureHead({ status: 'failed' })]) { typo(t); assert.doesNotMatch(t, /\n/) }

  // Méta du lecteur de la scène : une vidéo périmée d'un format raconté est « à régénérer » ; série et podcast : « ancienne version ».
  const stale = { status: 'ready', video: { url: 'u' }, stale: true, run: { resolution: '1K', seconds: 300 } }
  assert.match(stageMeta(stale, '', 'conte'), / · à régénérer$/)
  assert.match(stageMeta(stale, '', 'faceless'), / · à régénérer$/)
  assert.match(stageMeta(stale, '', 'drama'), / · ancienne version$/)
  assert.match(stageMeta(stale, '', 'podcast'), / · ancienne version$/)
  assert.match(stageMeta({ ...stale, stale: false }, '', 'drama'), / · prêt$/)
  assert.doesNotMatch(stageMeta({ ...stale, stale: false }, '', 'conte'), /prêt/)
})

test('retiredSeasonWrites : les écritures de saison terminées sont accusées une fois, jamais intégrées', () => {
  const writes = [
    { id: 'w1', name: 'season', status: 'done', season: [{ id: 'e1', title: 'T', summary: 'S' }] },
    { id: 'w2', name: 'season', status: 'failed' },
    { id: 'w3', name: 'season', status: 'pending' }, // encore en cours : laissée, accusée à la lecture qui la dira terminée
    { id: 'w4', name: 'script', status: 'done' }, // une écriture de script : pas l'affaire de cette fonction
    { id: '', name: 'season', status: 'done' },
    { name: 'season', status: 'done' },
    null, 'x', 4,
  ]
  assert.deepEqual(retiredSeasonWrites(writes), ['w1', 'w2'])
  assert.deepEqual(retiredSeasonWrites(writes, new Set(['w1'])), ['w2'])
  assert.deepEqual(retiredSeasonWrites(writes, new Set(['w1', 'w2'])), [])
  for (const bad of [null, undefined, {}, 'x']) assert.deepEqual(retiredSeasonWrites(bad), [])
})

test('scène avec la tuile « + » : les vidéos commencées et celle qui est ouverte, même vide', () => {
  const ids = (list) => list.map((t) => t.id)
  assert.deepEqual(ids(stageTales([], currentTale([], 'n'))), ['n'])
  const tales = taleList([{ id: 'a', summary: 'Mansa Musa' }, { id: 'b' }, { id: 'c', title: 'Les griots' }])
  assert.deepEqual(ids(stageTales(tales, currentTale(tales, 'a'))), ['a', 'c'])
  assert.deepEqual(ids(stageTales(tales, currentTale(tales, 'b'))), ['a', 'b', 'c'])
  assert.deepEqual(stageTales(tales, currentTale(tales, 'n')).map((t) => t.n), [1, 3, 4])
  const full = taleList(Array.from({ length: TALES_MAX }, (_, i) => ({ id: `t${i}`, title: 'x' })))
  assert.equal(stageTales(full, currentTale(full, 'n')).length, TALES_MAX)
})

test('tuile « + » : la vidéo ouverte encore vide sert, sinon une neuve, rien quand la chaîne est pleine', () => {
  const tales = taleList([{ id: 'a', summary: 'Mansa Musa' }])
  const next = tileTale(tales, currentTale(tales, 'a'), 5)
  assert.equal(next.draft, true)
  assert.equal(next.n, 2)
  assert.equal(tileTale(tales, currentTale(tales, 'n'), 5).id, 'n')
  const blank = taleList([{ id: 'a', summary: 'x' }, { id: 'b' }])
  assert.equal(tileTale(blank, currentTale(blank, 'a'), 5).id, 'b')
  const full = taleList(Array.from({ length: TALES_MAX }, (_, i) => ({ id: `t${i}`, title: 'x' })))
  assert.equal(tileTale(full, currentTale(full, 't0'), 5), null)
  assert.equal(tileTale(full, currentTale(full, 'n'), 5), null)
})

test('cleanTitle : une ligne de 70 caractères au plus', () => {
  assert.equal(cleanTitle('  Leuk et\n le puits   magique  '), 'Leuk et le puits magique')
  assert.equal(cleanTitle('x'.repeat(100)).length, TALE_TITLE_MAX)
  assert.equal(cleanTitle(`${'x'.repeat(69)} y`), 'x'.repeat(69)) // coupé sur une espace : pas d'espace en fin de titre
  for (const bad of [null, undefined, 7, '   ']) assert.equal(cleanTitle(bad), '')
})

test('taleName, hasVideo, readyLabel : nom, vidéo existante, compteur accordé des épisodes commencés', () => {
  assert.equal(taleName('conte', 'Kacou Ananzè', 3), 'Kacou Ananzè')
  assert.equal(taleName('conte', '   ', 3), 'Épisode 3')
  assert.equal(taleName('faceless', null, 2), 'Vidéo 2')
  assert.deepEqual(TALE_STATUSES.map((status) => hasVideo({ status })), [false, false, false, true, false, true])
  assert.equal(hasVideo(null), false)
  const tales = taleList(season(['a', 'A'], ['b', 'B'], ['c', 'C'], ['d']), { a: ready(), b: ready({ stale: true }), c: { status: 'failed' } })
  assert.equal(readyLabel(tales, 'conte'), '2 prêts')
  assert.equal(readyLabel(tales, 'faceless'), '2 prêtes')
  assert.equal(readyLabel(taleList(season(['a', 'A']), { a: ready() }), 'conte'), '1 prêt')
  assert.equal(readyLabel(taleList(season(['a', 'A'])), 'conte'), 'Aucun épisode prêt')
  assert.equal(readyLabel([], 'faceless'), 'Aucune vidéo prête')
  assert.equal(readyLabel(null), 'Aucun épisode prêt')
})

test('noticeShown : l’annonce d’un lancement ou d’un échec ne redit pas la carte du même épisode', () => {
  const failed = { status: 'failed', failure: 'part_failed' }
  const busy = { status: 'busy' }
  const fail2 = 'L’épisode 2 n’a pas abouti.'
  const shown = (text, n, e, kind = 'conte') => noticeShown(text, { kind, n, e })
  assert.equal(shown(fail2, 2, failed), false)
  assert.equal(shown(fail2, 3, failed), true) // un autre épisode
  assert.equal(shown(fail2, 2, busy), true)
  assert.equal(shown(fail2, 2, null), true)
  assert.equal(shown('La vidéo 4 n’a pas abouti.', 4, failed, 'faceless'), false)
  // Lancement : la carte de génération le dit déjà (le débit compris dans la même ligne).
  for (const text of ['Génération de l’épisode 2 lancée. 6,8 cauris débités.', 'Relance de l’épisode 2 lancée. 2 cauris débités (seulement ce qui manquait).']) {
    assert.equal(shown(text, 2, busy), false, text)
    assert.equal(shown(text, 2, { status: 'assembling' }), false, text)
    assert.equal(shown(text, 2, failed), true, text) // échec dès le lancement : pas de carte de génération
  }
  assert.equal(shown('Génération de l’épisode 12 lancée.', 1, busy), true)
  assert.equal(shown('Épisode 2 prêt\u00a0: il est dans le lecteur et dans Mes générations.', 2, { status: 'ready' }), true)
  for (const none of ['', null, undefined]) assert.equal(shown(none, 2, failed), false)
})

test('keptText : ce qui a été gardé d’une génération en échec', () => {
  const stills = (extra) => ({ run: { engine: 'stills', seconds: 302 }, images: { done: 12, total: 30 }, voices: { done: 2, total: 5 }, ...extra })
  assert.equal(keptText(null), '')
  assert.equal(keptText(stills({ status: 'failed', images: { done: 30, total: 30 }, voices: { done: 3, total: 5 } })), 'Gardé\u00a0: images 30/30 · voix 3/5.')
  assert.equal(keptText({ run: { engine: 'stills' }, status: 'failed' }), '')
  assert.equal(keptText({ status: 'failed', parts: [{ status: 'done' }, { status: 'done' }, { status: 'failed' }] }), 'Gardé\u00a0: 2 clips sur 3.')
  assert.equal(keptText({ status: 'failed', parts: [{ status: 'done' }, { status: 'failed' }] }), 'Gardé\u00a0: 1 clip sur 2.')
  assert.equal(keptText({ status: 'failed', parts: [{ status: 'failed' }, { status: 'failed' }] }), '') // rien de gardé : rien à dire
  assert.equal(keptText({ status: 'failed', parts: [{ status: 'done' }] }), '')
})

test('taleWords : « la vidéo » pour la faceless, « l’épisode » pour l’animation, accordés partout, textes d’une ligne', () => {
  const c = taleWords('conte')
  const f = taleWords('faceless')
  assert.deepEqual(Object.keys(c), Object.keys(f))
  for (const w of [c, f]) for (const [k, v] of Object.entries(w)) { typo(v); assert.ok(v.trim() && !/\n|undefined/.test(v), k) }
  const { staleTitle, ...own } = c
  for (const [k, v] of Object.entries(own)) assert.doesNotMatch(v, /vidéo|prête|\bUne\b|\bune\b/, k) // jamais au féminin
  assert.match(staleTitle, /depuis cette vidéo/)
  assert.deepEqual([f.ask, c.ask], ['Décris ta vidéo', 'Décris ton épisode'])
  assert.deepEqual([f.make, c.make], ['Générer la vidéo', 'Générer l’épisode'])
  assert.deepEqual([f.making, c.making], ['Génération de la vidéo…', 'Génération de l’épisode…'])
  assert.deepEqual([f.remake, c.remake], ['Refaire la vidéo', 'Refaire l’épisode'])
  assert.deepEqual([f.relaunch, c.relaunch], ['Relancer la vidéo', 'Relancer l’épisode'])
  assert.deepEqual([f.another, c.another], ['Faire une autre vidéo', 'Faire un autre épisode'])
  assert.deepEqual([f.readyTitle, c.readyTitle], ['Ta vidéo est prête', 'Ton épisode est prêt'])
  assert.deepEqual([f.preparing, c.preparing], ['Ta vidéo se prépare', 'Ton épisode se prépare'])
  assert.deepEqual([f.scriptOf, c.scriptOf], ['Script de la vidéo', 'Script de l’épisode'])
  assert.deepEqual([f.fresh, c.fresh], ['Nouvelle vidéo', 'Nouvel épisode'])
})

test('kits Animation et Faceless : mêmes libellés `ui`, tous remplis', () => {
  assert.deepEqual(Object.keys(CONTE.ui).sort(), Object.keys(FACELESS.ui).sort())
  for (const kit of [CONTE, FACELESS]) {
    for (const [k, v] of Object.entries(kit.ui)) { assert.equal(typeof v, 'string', k); assert.ok(v.trim(), k) }
    assert.ok(kit.styles.length >= 2 && kit.styles.every((s) => s.id && s.name && s.swatch))
  }
})

test('podcast et série : saison plus longue, « 1 prêt sur 30 », numéro de l’épisode', () => {
  assert.deepEqual(['conte', 'faceless', 'podcast', 'drama'].map(talesMax), [20, 20, 24, 30])
  const at = (n, status, title = 'T') => ({ id: `ep${n}`, n, title, status, started: true })
  const season = [at(1, 'ready'), at(2, 'written'), at(3, 'idea')]
  assert.equal(readyLabel(season, 'drama'), '1 prêt sur 3')
  assert.equal(readyLabel(season, 'conte'), '1 prêt')
  assert.equal(readyLabel([at(1, 'ready')], 'podcast'), '1 prêt')
  assert.match(taleWords('drama', 2).full, /^30 épisodes/)
})

test('épisode suivant : le premier de la saison pas encore fait, après celui-ci, sinon un neuf', () => {
  const at = (n, status) => ({ id: `ep${n}`, n, title: 'T', status, started: true })
  const season = [at(1, 'idea'), at(2, 'ready'), at(3, 'ready'), at(4, 'written')]
  assert.equal(nextTale(season, season[1], 1e12, 30).id, 'ep4')
  const fresh = nextTale(season, season[3], 1e12, 30)
  assert.equal(season.some((t) => t.id === fresh.id), false)
})

test('saison écrite : un titre sans script, ou six titres ; un seul épisode titré par l’IA ne suffit pas', () => {
  const at = (n, status, title = 'T') => ({ id: `ep${n}`, n, title, status, started: true })
  assert.equal(seasonWritten([at(1, 'ready')]), false)
  assert.equal(seasonWritten([at(1, 'ready'), at(2, 'idea', '')]), false)
  assert.equal(seasonWritten([at(1, 'ready'), at(2, 'idea')]), true)
  assert.equal(seasonWritten([1, 2, 3, 4, 5, 6].map((n) => at(n, 'ready'))), true)
})
