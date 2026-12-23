import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/lib/api.js'
import { failureHead, ideaErrorText, progressHead, stageMeta } from '../src/lib/episodeRun.js'
import {
  IDEA_MAX, TALES_MAX, TALE_STATUSES, TALE_TITLE_MAX, applyTitle, canHoldTale, cleanIdea, cleanTitle, counterText, currentTale, failedPart, hasIdea, hasOtherTale, hasVideo,
  ideaProposedText, isFullDraft, keptText, listSummary, newTale, nextTale, noticeShown, readyLabel, retiredSeasonWrites, runShort, stageTales, startTale, startedTales, statusPill, statusText, taleId, taleLabel, taleList, taleSteps, tileTale,
  taleName, taleStatus, taleSub, taleWords, upsertTale,
} from '../src/lib/tales.js'
import { CONTE, FACELESS } from '../src/components/project/examples.js'

test('hasOtherTale : le sélecteur de l’onglet Idée ne dépend pas de ce qu’on tape dans le conte ouvert', () => {
  const one = taleList(season(['a', '', 'idée a']), {})
  assert.equal(hasOtherTale(one, one[0]), false) // un seul conte, commencé
  const fresh = taleList(season(['a']), {})
  assert.equal(hasOtherTale(fresh, fresh[0]), false) // un seul conte, neuf
  // Un conte neuf ouvert à côté d'un conte commencé : montré avant comme après la première lettre de son idée.
  const draft = taleList(season(['a', '', 'idée a'], ['b']), {})
  assert.equal(hasOtherTale(draft, draft[1]), true)
  const typed = taleList(season(['a', '', 'idée a'], ['b', '', 'L']), {})
  assert.equal(hasOtherTale(typed, typed[1]), true)
  assert.equal(hasOtherTale(typed, typed[0]), true)
  // Le conte commencé à côté d'un conte encore vide : rien d'autre à choisir.
  assert.equal(hasOtherTale(draft, draft[0]), false)
  assert.equal(hasOtherTale(null, null), false)
  assert.equal(hasOtherTale(draft, null), true)
})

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

test('cleanIdea : retours à la ligne en espaces, 220 caractères au plus ; cleanTitle : une ligne de 70 au plus', () => {
  assert.equal(cleanIdea('Leuk le lièvre\nrend l’eau.'), 'Leuk le lièvre rend l’eau.')
  assert.equal(cleanIdea('a \r\n\r\n b'), 'a b')
  assert.equal(cleanIdea('fin \n'), 'fin ') // l'espace de fin reste : on peut continuer à taper
  assert.equal(cleanIdea('  début'), '  début')
  assert.equal(cleanIdea('x'.repeat(300)).length, IDEA_MAX)
  assert.equal(cleanIdea('x'.repeat(300), 10), 'xxxxxxxxxx')
  assert.equal([...cleanIdea('🦁'.repeat(300))].length, IDEA_MAX) // compté en caractères, pas en demi-codes : aucun emoji coupé en deux
  for (const bad of [null, undefined, 42, {}]) assert.equal(cleanIdea(bad), '')
  assert.equal(cleanTitle('  Leuk et\n le puits   magique  '), 'Leuk et le puits magique')
  assert.equal(cleanTitle('x'.repeat(100)).length, TALE_TITLE_MAX)
  assert.equal(cleanTitle(`${'x'.repeat(69)} y`), 'x'.repeat(69)) // coupé sur une espace : pas d'espace en fin de titre
  for (const bad of [null, undefined, 7, '   ']) assert.equal(cleanTitle(bad), '')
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
  assert.equal(canHoldTale(full, 'e4'), true) // déjà dans la saison : se modifie toujours
  assert.equal(canHoldTale(full, 'neuf'), false)
  assert.equal(canHoldTale(full.slice(0, 19), 'neuf'), true)
  assert.equal(canHoldTale(null, 'neuf'), true)
  const tales = taleList(full)
  assert.equal(isFullDraft(tales, currentTale(tales, 'neuf')), true) // saison remplie ailleurs sous un brouillon ouvert
  assert.equal(isFullDraft(tales, currentTale(tales, 'e4')), false)
  const less = taleList(full.slice(0, 19))
  assert.equal(isFullDraft(less, currentTale(less, 'neuf')), false)
  // « Épisode suivant », « Préparer l’épisode N+1 », « Nouvel épisode », ouverture : jamais un brouillon à 20 entrées, prêtes ou non.
  for (const byId of [{}, Object.fromEntries(full.map((e) => [e.id, ready()]))]) {
    const all = taleList(full, byId)
    const opened = [newTale(all, CLOCK), ...all.map((t) => nextTale(all, t.id, CLOCK)), nextTale(all, 'neuf', CLOCK)].filter(Boolean)
    for (const t of opened) assert.equal(isFullDraft(all, currentTale(all, t.id)), false, t.id)
    assert.equal(isFullDraft(all, currentTale(all, startTale(all, CLOCK))), false)
  }
  assert.equal(taleWords('conte').fullWhy, '20 épisodes au plus.')
  assert.equal(taleWords('faceless').fullWhy, '20 vidéos au plus.')
})

test('noticeShown : l’annonce d’un lancement ou d’un échec ne redit pas la carte du Résultat du même épisode', () => {
  const failed = { status: 'failed', failure: 'part_failed' }
  const busy = { status: 'busy' }
  const fail2 = 'L’épisode 2 n’a pas abouti.'
  // Résultat de l’épisode 2 : sa carte d'échec le dit déjà.
  assert.equal(noticeShown(fail2, { kind: 'conte', step: 'edit', n: 2, e: failed }), false)
  // Ailleurs (Idée, Script), ou sur un autre épisode, ou sans carte : l'annonce reste.
  assert.equal(noticeShown(fail2, { kind: 'conte', step: 'script', n: 2, e: failed }), true)
  assert.equal(noticeShown(fail2, { kind: 'conte', step: 'idea', n: 2, e: failed }), true)
  assert.equal(noticeShown(fail2, { kind: 'conte', step: 'edit', n: 3, e: failed }), true)
  assert.equal(noticeShown(fail2, { kind: 'conte', step: 'edit', n: 2, e: busy }), true)
  assert.equal(noticeShown(fail2, { kind: 'conte', step: 'edit', n: 2, e: null }), true)
  assert.equal(noticeShown('La vidéo 4 n’a pas abouti.', { kind: 'faceless', step: 'edit', n: 4, e: failed }), false)
  // Lancement : la carte de génération le dit déjà (le débit compris dans la même ligne).
  for (const text of ['Génération de l’épisode 2 lancée. 6,8 cauris débités.', 'Relance de l’épisode 2 lancée. 2 cauris débités (seulement ce qui manquait).', 'Génération de l’épisode 2 lancée.']) {
    assert.equal(noticeShown(text, { kind: 'conte', step: 'edit', n: 2, e: busy }), false, text)
    assert.equal(noticeShown(text, { kind: 'conte', step: 'edit', n: 2, e: { status: 'assembling' } }), false, text)
    assert.equal(noticeShown(text, { kind: 'conte', step: 'script', n: 2, e: busy }), true, text)
    assert.equal(noticeShown(text, { kind: 'conte', step: 'edit', n: 2, e: failed }), true, text) // échec dès le lancement : pas de carte de génération
  }
  assert.equal(noticeShown('Génération de l’épisode 12 lancée.', { kind: 'conte', step: 'edit', n: 1, e: busy }), true)
  assert.equal(noticeShown('Génération de la vidéo 3 lancée.', { kind: 'faceless', step: 'edit', n: 3, e: busy }), false)
  // Les autres annonces restent.
  assert.equal(noticeShown('Épisode 2 prêt\u00a0: il est dans le lecteur et dans Mes générations.', { kind: 'conte', step: 'edit', n: 2, e: { status: 'ready' } }), true)
  assert.equal(noticeShown('Ton idée actuelle sera remplacée.', { kind: 'conte', step: 'edit', n: 2, e: failed }), true)
  for (const none of ['', null, undefined]) assert.equal(noticeShown(none, { kind: 'conte', step: 'edit', n: 2, e: failed }), false)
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

test('taleName et taleLabel : le titre, sinon « Épisode N » ; jamais « Épisode 3 · Épisode 3 »', () => {
  assert.equal(taleName('conte', 'Kacou Ananzè', 3), 'Kacou Ananzè')
  assert.equal(taleName('conte', '', 3), 'Épisode 3')
  assert.equal(taleName('conte', '   ', 3), 'Épisode 3')
  assert.equal(taleName('faceless', null, 2), 'Vidéo 2')
  assert.equal(taleLabel('conte', 'Kacou Ananzè', 3), 'Épisode 3 · Kacou Ananzè')
  assert.equal(taleLabel('conte', '', 3), 'Épisode 3')
  assert.equal(taleLabel('faceless', '  ', 1), 'Vidéo 1')
  assert.equal(taleLabel('faceless', ' Mansa Musa ', 1), 'Vidéo 1 · Mansa Musa')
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

test('hasIdea, hasVideo', () => {
  assert.equal(hasIdea({ title: '', summary: 'x' }), true)
  assert.equal(hasIdea({ title: 'T', summary: '' }), true)
  assert.equal(hasIdea({ title: ' ', summary: '  ' }), false)
  assert.equal(hasIdea(null), false)
  assert.deepEqual(TALE_STATUSES.map((status) => hasVideo({ status })), [false, false, false, true, false, true])
  assert.equal(hasVideo(null), false)
})

test('currentTale : le conte de la saison, sinon le brouillon de la page (rang suivant, tout vide)', () => {
  const tales = taleList(season(['a', 'Leuk', 'x'], ['b']))
  assert.equal(currentTale(tales, 'a'), tales[0])
  assert.deepEqual(currentTale(tales, 'neuf'), { id: 'neuf', n: 3, title: '', summary: '', script: '', status: 'idea', started: false, e: null, draft: true })
  assert.equal(currentTale([], 't1').n, 1)
  assert.equal(currentTale(null, 't1').n, 1)
  assert.equal(currentTale(tales, null).draft, true)
})

test('nextTale : le premier conte après celui-ci qui n’a pas de vidéo, sinon un brouillon neuf ; saison pleine : null', () => {
  const s = season(['a', 'A', 'x'], ['b', 'B', 'x'], ['c', '', 'idée'], ['d'])
  const tales = taleList(s, { a: ready(), b: ready({ stale: true }) })
  assert.deepEqual(nextTale(tales, 'a', CLOCK), { id: 'c', n: 3, draft: false }) // b a sa vidéo (même à régénérer) : on passe
  assert.deepEqual(nextTale(tales, 'c', CLOCK), { id: 'd', n: 4, draft: false }) // une entrée restée vide est reprise
  assert.deepEqual(nextTale(tales, 'd', CLOCK), { id: taleId(CLOCK), n: 5, draft: true })
  // En échec ou en cours : pas encore prêt, donc le suivant à préparer.
  const mixed = taleList(season(['a', 'A'], ['b', 'B'], ['c', 'C']), { a: ready(), b: { status: 'failed' }, c: { status: 'busy' } })
  assert.deepEqual(nextTale(mixed, 'a', CLOCK), { id: 'b', n: 2, draft: false })
  assert.deepEqual(nextTale(mixed, 'b', CLOCK), { id: 'c', n: 3, draft: false })
  // Depuis un brouillon (pas encore dans la saison) : le même brouillon.
  assert.deepEqual(nextTale(tales, 'brouillon', CLOCK), { id: 'brouillon', n: 5, draft: true })
  // Jamais un conte d'avant : tout est prêt après → un neuf, dont l'identifiant n'est pas dans la saison.
  const done = taleList(season(['a', 'A'], [`t${(5).toString(36)}`, 'B']), { a: ready(), t5: ready() })
  assert.deepEqual(nextTale(done, 'a', 5), { id: 't6', n: 3, draft: true })
  // Saison pleine.
  const full = taleList(Array.from({ length: TALES_MAX }, (_, i) => ({ id: `e${i}`, title: 'T', summary: '' })), Object.fromEntries(Array.from({ length: TALES_MAX }, (_, i) => [`e${i}`, ready()])))
  assert.equal(nextTale(full, 'e19', CLOCK), null)
  assert.equal(nextTale(full, 'e3', CLOCK), null)
  assert.equal(nextTale(full, 'brouillon', CLOCK), null)
  assert.deepEqual(nextTale([], 'x', CLOCK), { id: 'x', n: 1, draft: true })
  assert.deepEqual(nextTale(null, 'x', CLOCK), { id: 'x', n: 1, draft: true })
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

test('readyLabel et listSummary : compteurs accordés, sur une ligne, épisodes commencés seulement', () => {
  const s = season(['a', 'A'], ['b', 'B'], ['c', 'C'], ['d', '', 'idée'], ['e', '', 'idée'], ['f'])
  const byId = { a: ready(), b: ready({ stale: true }), c: { status: 'failed' }, e: { status: 'busy' } }
  const tales = taleList(s, byId, { d: { text: 'script' } })
  assert.equal(readyLabel(tales, 'conte'), '2 prêts')
  assert.equal(readyLabel(tales, 'faceless'), '2 prêtes')
  assert.equal(readyLabel(taleList(season(['a', 'A']), { a: ready() }), 'conte'), '1 prêt')
  assert.equal(readyLabel(taleList(season(['a', 'A']), { a: ready() }), 'faceless'), '1 prête')
  assert.equal(readyLabel(taleList(season(['a', 'A'])), 'conte'), 'Aucun épisode prêt')
  assert.equal(readyLabel([], 'faceless'), 'Aucune vidéo prête')
  assert.equal(readyLabel(null), 'Aucun épisode prêt')
  assert.equal(listSummary(tales, 'conte'), '2 prêts, dont 1 à régénérer · 1 en cours · 1 en échec · 1 en cours d’écriture')
  assert.equal(listSummary(tales, 'faceless'), '2 prêtes, dont 1 à régénérer · 1 en cours · 1 en échec · 1 en cours d’écriture')
  const calm = taleList(season(['a', 'A'], ['b', 'B'], ['c', 'C'], ['d', '', 'idée']), { a: ready(), b: ready(), c: ready() })
  assert.equal(listSummary(calm, 'conte'), '3 prêts · 1 en cours d’écriture') // la maquette Ep-Liste
  assert.equal(listSummary(taleList(season(['a', 'A'])), 'conte'), '1 en cours d’écriture')
  assert.equal(listSummary([], 'conte'), 'Aucun épisode pour l’instant')
  assert.equal(listSummary(taleList(season(['a'], ['b'])), 'faceless'), 'Aucune vidéo pour l’instant') // des entrées vides ne comptent pas
  for (const t of [listSummary(tales), listSummary([]), readyLabel(tales), readyLabel([])]) { typo(t); assert.doesNotMatch(t, /\n/) }
})

test('runShort, taleSub, keptText, failedPart : où en est la génération, en quelques signes', () => {
  const stills = (extra) => ({ run: { engine: 'stills', seconds: 302 }, images: { done: 12, total: 30 }, voices: { done: 2, total: 5 }, ...extra })
  assert.equal(runShort(null), '')
  assert.equal(runShort(stills({ status: 'busy' })), 'Images 12/30')
  assert.equal(runShort(stills({ status: 'busy', images: { done: 30, total: 30 } })), 'Voix 2/5')
  assert.equal(runShort(stills({ status: 'failed' }), 'voice'), 'Voix 2/5')
  assert.equal(runShort(stills({ status: 'failed' }), 'images'), 'Images 12/30')
  assert.equal(runShort({ run: { engine: 'stills' }, status: 'busy' }), '') // le serveur ne dit pas le compte
  assert.equal(runShort({ run: { engine: 'stills' }, images: { done: 3, total: 0 }, voices: { done: 0, total: 5 } }), 'Voix 0/5')
  assert.equal(runShort({ status: 'busy', parts: [{ status: 'done' }, { status: 'busy' }, { status: 'queued' }] }), '1/3 clips')
  assert.equal(runShort({ status: 'busy', parts: [{ status: 'done' }] }), '1/1 clip')
  assert.equal(runShort({ status: 'busy' }), '')

  const tale = (status, e) => ({ status, e })
  assert.deepEqual(taleSub(tale('ready', ready()), 'conte'), { text: '5\u00a0min\u00a002' })
  assert.deepEqual(taleSub(tale('ready', { status: 'ready', video: { url: 'u' } }), 'conte'), { text: 'Vidéo prête' })
  assert.deepEqual(taleSub(tale('stale', ready({ stale: true })), 'conte'), { text: 'Modifié depuis la vidéo' })
  assert.deepEqual(taleSub(tale('stale', ready({ stale: true })), 'faceless'), { text: 'Texte modifié depuis la vidéo' })
  assert.deepEqual(taleSub(tale('failed', stills({ status: 'failed', failedItem: 'voice', voices: { done: 3, total: 5 } }))), { text: 'Voix 3/5 · à relancer', tone: 'failed' })
  assert.deepEqual(taleSub(tale('failed', { status: 'failed' })), { text: 'À relancer', tone: 'failed' })
  assert.deepEqual(taleSub(tale('busy', stills({ status: 'busy' }))), { text: 'Images 12/30' })
  assert.deepEqual(taleSub(tale('busy', stills({ status: 'assembling' }))), { text: 'Assemblage de la vidéo' })
  assert.deepEqual(taleSub(tale('busy', { status: 'busy' })), { text: 'Génération en cours' })
  assert.deepEqual(taleSub(tale('written', null)), { text: 'Vidéo à générer' })
  assert.deepEqual(taleSub(tale('idea', null)), { text: 'Script à écrire' })
  assert.deepEqual(taleSub(null), { text: 'Script à écrire' })
  for (const st of TALE_STATUSES) assert.doesNotMatch(taleSub(tale(st, st === 'ready' || st === 'stale' ? ready() : null)).text, /\n/)

  assert.equal(keptText(null), '')
  assert.equal(keptText(stills({ status: 'failed', images: { done: 30, total: 30 }, voices: { done: 3, total: 5 } })), 'Gardé\u00a0: images 30/30 · voix 3/5.')
  assert.equal(keptText({ run: { engine: 'stills' }, status: 'failed' }), '')
  assert.equal(keptText({ status: 'failed', parts: [{ status: 'done' }, { status: 'done' }, { status: 'failed' }] }), 'Gardé\u00a0: 2 clips sur 3.')
  assert.equal(keptText({ status: 'failed', parts: [{ status: 'done' }, { status: 'failed' }] }), 'Gardé\u00a0: 1 clip sur 2.')
  assert.equal(keptText({ status: 'failed', parts: [{ status: 'failed' }, { status: 'failed' }] }), '') // rien de gardé : rien à dire
  assert.equal(keptText({ status: 'failed', parts: [{ status: 'done' }] }), '')
  typo(keptText(stills({ status: 'failed' })))

  assert.equal(failedPart({ failedPart: 3 }), 4)
  assert.equal(failedPart({ failedPart: 0 }), 1)
  for (const bad of [null, {}, { failedPart: null }, { failedPart: '3' }, { failedPart: 1.5 }]) assert.equal(failedPart(bad), null)
})

test('taleWords : les mêmes clés pour l’animation (épisode) et la vidéo faceless, textes d’une ligne, typographie française', () => {
  const c = taleWords('conte')
  const f = taleWords('faceless')
  assert.deepEqual(Object.keys(c).sort(), Object.keys(f).sort())
  const flat = (w) => Object.entries(w).flatMap(([k, v]) => (typeof v === 'function' ? [[k, v(3)], [k, v(0)], [k, v(true)], [k, v(false)]] : [[k, v]]))
  for (const [k, v] of [...flat(c), ...flat(f)]) {
    assert.equal(typeof v, 'string', k)
    typo(v)
    if (k !== 'scriptShape') assert.doesNotMatch(v, /\n/, k)
  }
  // Seul un texte peut être vide : la sous-ligne de « Modifier le script » quand la partie en cause n'est pas connue.
  for (const [k, v] of [...flat(c), ...flat(f)]) if (k !== 'editScriptSub') assert.ok(v.trim(), k)
  assert.equal(c.editScriptSub(null), '')
  assert.equal(c.editScriptSub(4), 'Si un passage de la partie 4 pose problème')
  // Les textes des maquettes (Express-Depart, Ep-*, Etat-*), sans champ de titre.
  assert.equal(c.ideaLabel, 'De quoi parle ton histoire\u00a0?')
  assert.equal(f.ideaLabel, 'De quoi parle ta vidéo\u00a0?')
  assert.equal(c.ideaPlaceholder, 'Qui, où, et ce qui arrive.')
  assert.equal(c.ideaWhy, 'Écris quelques mots\u00a0: le script part de là.')
  assert.equal(c.propose, 'Proposer une idée avec l’IA')
  assert.equal(c.proposeAgain, 'Proposer une autre idée avec l’IA')
  assert.equal(c.writeAi, 'Écrire le script avec l’IA')
  assert.equal(c.writeSelf, 'Écrire le script moi-même')
  assert.equal(c.free, 'Gratuit')
  assert.equal(c.rewriteAi, 'Réécrire avec l’IA')
  assert.equal(c.editIdea, 'Modifier l’idée')
  assert.equal(c.settings, 'Modèle et réglages')
  assert.equal(c.scriptLabel(3), 'Script de l’épisode 3')
  assert.equal(f.scriptLabel(3), 'Script de la vidéo 3')
  assert.equal(c.scriptShape, '[Partie 1]\n(Une image, entre parenthèses)\nNarrateur\u00a0: la première phrase de ton épisode…')
  assert.match(f.scriptShape, /^\[Partie 1\]\n\(Une image, entre parenthèses\)\nNarrateur\u00a0: /)
  assert.equal(c.noIdeaTitle, 'Cet épisode n’a pas encore d’idée')
  assert.equal(f.noIdeaTitle, 'Cette vidéo n’a pas encore d’idée')
  assert.equal(c.toIdea, 'Aller à l’idée')
  assert.equal(c.noVideoTitle, 'Pas encore de vidéo pour cet épisode')
  assert.doesNotMatch(f.noVideoTitle, /vidéo.*vidéo/) // pas « de vidéo pour cette vidéo »
  assert.equal(c.noScriptText, 'Il lui manque un script.')
  assert.equal(c.toScript, 'Aller au script')
  assert.equal(c.waitText(true), 'Quelques minutes. Tu peux quitter la page.')
  assert.equal(c.waitText(false), 'Plusieurs minutes par clip. Tu peux quitter la page.')
  assert.equal(c.prepare(4), 'Préparer l’épisode 4')
  assert.equal(f.prepare(4), 'Préparer la vidéo 4')
  assert.equal(c.prepareSub(true), 'Son idée et son script, en attendant')
  assert.equal(c.prepareSub(false), 'Son idée et son script')
  assert.equal(c.editScript, 'Modifier le script')
  assert.equal(c.regen, 'Régénérer la vidéo')
  assert.equal(f.regen, 'Régénérer la vidéo')
  assert.equal(c.next, 'Épisode suivant')
  assert.equal(f.next, 'Vidéo suivante')
  assert.equal(c.nextTarget(4), 'Épisode 4')
  assert.equal(f.nextTarget(4), 'Vidéo 4')
  assert.equal(c.paid, 'Payé pour ce qui est réussi')
  assert.equal(c.refunded, 'Remboursé sur ton solde')
  assert.equal(c.staleTitle, 'Le texte a changé depuis cette vidéo.')
  assert.equal(f.staleTitle, 'Le texte a changé depuis cette vidéo.')
  assert.equal(c.staleText, 'La vidéo montre l’ancienne version.')
  assert.equal(c.listTitle, 'Épisodes de la série')
  assert.equal(f.listTitle, 'Vidéos de la chaîne')
  assert.equal(c.fresh, 'Nouvel épisode')
  assert.equal(f.fresh, 'Nouvelle vidéo')
  assert.equal(c.full, '20 épisodes au plus')
  assert.equal(f.full, '20 vidéos au plus')
  assert.equal(c.download, 'Télécharger')
  assert.equal(c.share, 'Partager')
  assert.equal(c.pick, 'Changer d’épisode')
  assert.equal(f.pick, 'Changer de vidéo')
  assert.equal(f.noVideoTitle, 'Vidéo pas encore générée')
  // Un format inconnu ou absent : les mots de l’animation.
  assert.deepEqual(Object.keys(taleWords()).sort(), Object.keys(c).sort())
})

test('ideaProposedText et ideaErrorText : annonces d’une ligne de « Proposer une idée avec l’IA »', () => {
  assert.equal(ideaProposedText(4), 'Idée proposée par l’IA.')
  assert.equal(ideaProposedText(undefined), 'Idée proposée par l’IA.')
  assert.equal(ideaProposedText(0), 'Idée proposée par l’IA. Plus de proposition possible aujourd’hui.')
  const err = (status, body) => ideaErrorText(new ApiError(status, body))
  assert.equal(err(429, { error: 'daily_limit', max: 20 }), 'Limite du jour atteinte\u00a0: 20 idées proposées par l’IA. Reviens demain, ou écris la tienne.')
  assert.equal(err(429, { error: 'daily_limit', max: 1 }), 'Limite du jour atteinte\u00a0: 1 idée proposée par l’IA. Reviens demain, ou écris la tienne.')
  assert.equal(err(429, { error: 'daily_limit' }), 'Limite du jour atteinte. Reviens demain, ou écris ton idée toi-même.')
  assert.equal(err(429, { error: 'daily_failures' }), 'Trop de propositions ont échoué aujourd’hui. Reviens demain, ou écris ton idée toi-même.')
  assert.equal(err(429, { error: 'busy' }), 'Une autre écriture est en cours. Réessaie dans un instant.')
  assert.equal(err(422, { error: 'moderation' }), 'L’IA ne peut pas proposer d’idée ici. Reformule le concept dans les Réglages, puis réessaie.')
  assert.equal(err(502, { error: 'provider' }), 'La proposition n’a pas abouti. Réessaie dans un instant.')
  assert.equal(err(500, {}), 'La proposition n’a pas abouti. Réessaie dans un instant.')
  assert.equal(err(400, { error: 'not_writable' }), 'La proposition n’a pas abouti. Réessaie dans un instant.')
  assert.equal(ideaErrorText('unavailable'), 'Les idées de l’IA demandent d’être connecté au studio.')
  assert.equal(err(401, {}), 'Les idées de l’IA demandent d’être connecté au studio.')
  assert.match(err(0, { error: 'unreachable' }), /^Impossible de joindre le studio\./)
  assert.match(err(404, { error: 'not_found' }), /pas encore enregistrée/)
  assert.match(err(0, { error: 'not_saved' }), /pas encore enregistrée/)
  for (const [s, b] of [[429, { error: 'daily_limit', max: 20 }], [429, { error: 'daily_limit' }], [429, { error: 'daily_failures' }], [429, { error: 'busy' }], [422, { error: 'moderation' }], [502, { error: 'provider' }], [404, { error: 'not_found' }], [0, { error: 'unreachable' }]]) {
    typo(err(s, b))
    assert.doesNotMatch(err(s, b), /\n/)
  }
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
  assert.match(stageMeta({ ...stale, stale: false }, '', 'conte'), / · prêt$/)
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

test('kits Animation et Faceless : trois étapes (Idée, Script, Résultat), mêmes libellés `ui`, tous remplis', () => {
  for (const kit of [CONTE, FACELESS]) {
    assert.deepEqual(kit.steps.map((s) => s.key ?? s.id), ['idea', 'script', 'edit'])
    assert.deepEqual(kit.steps.map((s) => s.label), ['Idée', 'Script', 'Résultat'])
    for (const [k, v] of Object.entries(kit.ui)) { assert.equal(typeof v, 'string', k); assert.ok(v.trim(), k) }
    assert.ok(kit.styles.length >= 2 && kit.styles.every((s) => s.id && s.name && s.swatch))
  }
  assert.equal(CONTE.stepsLabel, 'Étapes de l’épisode')
  assert.equal(FACELESS.stepsLabel, 'Étapes de la vidéo')
  assert.deepEqual(Object.keys(CONTE.ui).sort(), Object.keys(FACELESS.ui).sort())
})

test('taleSteps : « Résultat » ne paraît qu’avec une génération, et ne disparaît pas quand il est ouvert', () => {
  const keys = (o) => taleSteps(FACELESS.steps, o).map((s) => s.key)
  assert.deepEqual(keys(), ['idea', 'script'])
  assert.deepEqual(keys({ step: 'script', run: null }), ['idea', 'script'])
  assert.deepEqual(keys({ step: 'idea', run: { id: 'r1' } }), ['idea', 'script', 'edit'])
  assert.deepEqual(keys({ step: 'edit', run: undefined }), ['idea', 'script', 'edit'])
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
