import test from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../src/lib/api.js'
import { keptBrief } from '@studio/catalog/episodes'
import { episodeModels, isAsked } from '../src/lib/episodeRun.js'
import { normalizeConte, withRecit } from '../src/lib/conteData.js'
import { normalizeFaceless } from '../src/lib/facelessData.js'
import { placement } from '../src/lib/launchFiles.js'
import { hostCites, normalizePodcast } from '../src/lib/podcastData.js'
import { dramaCites } from '../src/lib/dramaData.js'
import {
  citeItems, citePattern,
  briefOf, cleanRequest, durationRows, fileId, filesAccept, filesHint, filesMax, filesNotice, handWritten, launchErrorText, modelRows, needsScript, panelChoice, panelView, qualitiesAt,
  qualityRows, quoteAt, requestLine, resolveFiles, resolveImages, rewriteText, shortText, splitFiles, subjectOf, taskRows, unknownOutcome, withRun, withRunRecit,
  secondsOf, withDuration, durationText, clipOf, fitSequences, lengthText, sequenceChoices,
} from '../src/lib/narratedPanel.js'

const view = null // sans API : les prix du catalogue
const at = (minutes, seconds = 30) => { const d = normalizeFaceless({}); return { ...d, format: { ...d.format, minutes, seconds } } }
const models = episodeModels(null, 'faceless')
const by = (id) => models.find((m) => m.id === id)
const stills = by('stills')
const wan = by('happy-wan')
const photo = (id, extra = {}) => ({ id, asset: { id }, kind: 'image', name: `${id}.jpg`, ...extra })
const kind = 'faceless'
const plain = (t) => t.replace(/\u00a0/g, ' ')

test('prix : ceux du catalogue ; « Images + voix off » baisse avec chaque photo, les clips non', () => {
  const q = (o) => quoteAt({ kind, view, ...o }).cost
  assert.deepEqual([3, 5, 8, 10].map((m) => q({ data: at(m), model: stills, resolution: '1K' })), [64.9, 108.2, 173.2, 216.5])
  const three = q({ data: at(3), model: stills, resolution: '1K', photos: 3 })
  assert.ok(three < 64.9 && three > 64.9 - 3 * 3, String(three))
  assert.equal(q({ data: at(3), model: wan, resolution: '480p', photos: 3 }), q({ data: at(3), model: wan, resolution: '480p' }))
})

test('choix : « Images + voix off » par défaut ; une longue durée ne ferme aucun modèle ; qualité la moins chère', () => {
  const c = (minutes, o = {}) => { const r = panelChoice({ kind, view, data: at(minutes), models, ...o }); return [r.model?.id, r.resolution] }
  assert.deepEqual(c(3), ['stills', '1K'])
  assert.deepEqual(c(3, { picked: { model: 'happy-wan', resolution: null } }), ['happy-wan', '480p'])
  assert.deepEqual(c(3, { picked: { model: 'happy-wan', resolution: '720p' } }), ['happy-wan', '720p'])
  assert.deepEqual(c(10, { picked: { model: 'happy-wan', resolution: '720p' } }), ['happy-wan', '720p']) // le clip a sa propre durée
  // Dernière génération : ses réglages, tant que rien n'est choisi (l'identifiant porte la voix du narrateur).
  assert.deepEqual(c(3, { run: { model: 'stills:Brian', resolution: '2K' } }), ['stills', '2K'])
  // Qualité trop chère pour la durée : la moins chère des autres.
  assert.deepEqual(qualitiesAt({ kind, view, data: at(3), model: by('kling-4') ?? wan }).length > 0, true)
  assert.deepEqual(panelChoice({ kind, view, data: at(3), models: [] }), { model: null, resolution: null })
})

test('liste des modèles : ce que chacun fait, sa durée et son prix ; aucun éteint pour une longue durée', () => {
  const data = at(10, 45)
  const rows = modelRows({ kind, view, data, models, choice: panelChoice({ kind, view, data, models }) })
  assert.deepEqual([rows[0].id, plain(rows[0].text), rows[0].off, plain(rows[0].length), rows[0].cost], ['stills', 'Images fixes, de 3 à 10 min', false, '10 min', 216.5])
  const row = (id) => rows.find((r) => r.id === id)
  assert.deepEqual(['happy-wan', 'kling-4', 'flux-3-max'].map((id) => [plain(row(id).text), plain(row(id).length), row(id).off]), [
    ['Jusqu’à 45 s, son inclus', '45 s', false], ['Jusqu’à 30 s, son inclus', '30 s', false], ['Jusqu’à 20 s, son inclus', '20 s', false],
  ])
  for (const r of rows.slice(1)) assert.equal(r.cost, quoteAt({ kind, view, data, model: by(r.id), resolution: qualitiesAt({ kind, view, data, model: by(r.id) })[0] }).cost, r.id)
  const picked = modelRows({ kind, view, data, models, choice: { model: wan, resolution: '720p' } }).find((r) => r.id === 'happy-wan')
  assert.equal(picked.cost, quoteAt({ kind, view, data, model: wan, resolution: '720p' }).cost) // la qualité choisie pour le modèle ouvert
  const off = modelRows({ kind, view, data, models: [{ ...wan, available: false }], choice: {} })[0]
  assert.deepEqual([off.off, off.text, off.length, off.cost], [true, 'Indisponible pour l’instant', '', null])
  assert.deepEqual(durationRows(wan).map((d) => [d.id, plain(d.label)]), [[10, '10 s'], [15, '15 s'], [20, '20 s'], [30, '30 s'], [45, '45 s']])
  assert.deepEqual(durationRows(stills).map((d) => plain(d.label)), ['3 min', '5 min', '8 min', '10 min'])
  assert.deepEqual(qualityRows({ kind, view, data, model: stills }).map((r) => r.label), ['Standard', 'HD'])
})

test('fichiers : 20 au plus (4 rangées de 5), moins si le modèle en prend moins ; aucun pour certains', () => {
  assert.deepEqual([filesMax('stills', 180), filesMax('stills', 300), filesMax('happy-wan', 180), filesMax('wan-3', 180)], [18, 20, 20, 0])
  assert.deepEqual([filesAccept('stills', 180), filesAccept('happy-wan', 180), filesAccept('wan-3', 180)], ['image/*', 'image/*,audio/*', null])
  assert.equal(plain(filesHint(stills, 180)), 'Facultatif : photos, logo')
  assert.equal(plain(filesHint(wan, 180)), 'Facultatif : photos, logo, son')
  assert.equal(filesHint({ id: 'wan-3', name: 'Wan 3.0' }, 180), 'Wan 3.0 ne prend pas de fichiers')
})

test('fichiers retrouvés dans la bibliothèque : par identifiant du compte ou du navigateur, sans doublon ; introuvable gardé', () => {
  const pool = [{ id: 'l1', remoteId: 'r1', kind: 'image', name: 'Marché' }, { id: 'l2', kind: 'audio', name: 'Kora', fileName: 'kora.mp3' }]
  assert.deepEqual(pool.map(fileId), ['r1', 'l2'])
  const f = resolveFiles(['r1', 'l1', 'l2', 'zz'], pool)
  assert.deepEqual(f.map((x) => [x.id, x.kind, x.name]), [['r1', 'image', 'Marché'], ['l2', 'audio', 'kora.mp3'], ['zz', null, 'Fichier introuvable']])
  const { used, unused } = splitFiles(f, 'stills', 180)
  assert.deepEqual([used.map((x) => x.id), unused.map((x) => x.id)], [['r1'], ['l2', 'zz']])
  assert.deepEqual(resolveFiles(undefined, pool), [])
})

test('avis : ce que le modèle ne prend pas, et vers quels modèles aller', () => {
  const say = (files, model, minutes = 3) => plain(filesNotice({ kind, files, model, models, view, data: at(minutes) }))
  assert.equal(say([], stills), '')
  assert.equal(say([photo('a')], stills), '')
  assert.match(say([photo('a')], by('wan-3')), /^Wan 3\.0 ne prend pas de fichiers\. Pour t’en servir, choisis .*Happy Wan.* ou .+\.$/)
  assert.equal(say([photo('a'), { ...photo('v'), kind: 'video', name: 'danse.mp4' }], wan), 'Happy Wan ne prend pas de vidéos : danse.mp4 ne servira pas.')
  assert.equal(say(Array.from({ length: 20 }, (_, i) => photo(`p${i}`)), stills), 'Images + voix off prend 18 photos au plus pour 3 min : 2 fichiers ne serviront pas.')
  assert.equal(say([{ id: 'x', asset: null, kind: null, name: 'Fichier introuvable' }], stills), 'Un fichier est introuvable : il ne servira pas.')
})

test('images d’une série : une par personnage ou décor, même si la photo est la même ; avis selon le modèle', () => {
  const pool = [{ id: 'l1', remoteId: 'r1', kind: 'image', name: 'IMG' }]
  const files = resolveImages([{ image: 'l1', name: 'Karim', ref: 'cast:a' }, { image: 'r1', name: 'La cour', ref: 'sets:b' }, { image: 'zz', name: 'Awa', ref: 'cast:c' }], pool)
  assert.deepEqual(files.map((f) => [f.name, f.ref, f.kind]), [['Karim', 'cast:a', 'image'], ['La cour', 'sets:b', 'image'], ['Awa', 'cast:c', null]])
  assert.deepEqual(splitFiles(files, 'happy-wan', 30).used.map((f) => f.ref), ['cast:a', 'sets:b'])
  const drama = episodeModels(null, 'drama')
  const say = (list, id) => plain(filesNotice({ kind: 'drama', files: list, model: drama.find((m) => m.id === id), models: drama, view, data: { format: { ratio: '9:16', episodes: 30, seconds: 30 } } }))
  assert.equal(say(files.slice(0, 2), 'happy-wan'), '')
  assert.equal(say(files, 'happy-wan'), 'L’image « Awa » est introuvable : elle ne servira pas.')
  assert.match(say(files.slice(0, 2), 'wan-3'), /^Wan 3\.0 ne prend pas d’images\. Pour t’en servir, choisis .*Happy Wan/)
})

test('demande : retours à la ligne gardés, 5 000 caractères ; script à réécrire seulement si la demande a changé', () => {
  assert.equal(cleanRequest('a\nb'), 'a\nb')
  assert.equal([...cleanRequest('😀'.repeat(6000))].length, 5000)
  const brief = briefOf({ kind, data: at(3), summary: 'Mansa Musa', modelId: 'stills' })
  assert.notEqual(brief, briefOf({ kind, data: at(5), summary: 'Mansa Musa', modelId: 'stills' }))
  assert.notEqual(brief, briefOf({ kind, data: at(3), summary: 'Soundiata', modelId: 'stills' }))
  assert.equal(needsScript({ script: '  ', brief, known: keptBrief(brief, 'x') }), true)
  assert.equal(needsScript({ script: 'x', brief, known: keptBrief(brief, 'x') }), false)
  assert.equal(needsScript({ script: 'x', brief, known: keptBrief('autre', 'x'), opened: brief }), true)
  // Série : un personnage ajouté ne demande un nouveau script qu'à un épisode pas encore lancé, ou rouvert.
  const show = (cast, summary = 'Le camp') => briefOf({ kind: 'drama', data: { format: { seconds: 30 }, concept: 'Un mensonge', cast, sets: [] }, summary, modelId: 'happy-wan-1-1' })
  const alone = show([])
  const joined = show([{ name: 'Karim', role: 'chef' }])
  assert.equal(needsScript({ script: 'x', brief: joined, known: keptBrief(alone, 'x') }), true)
  assert.equal(needsScript({ script: 'x', brief: joined, known: keptBrief(alone, 'x'), own: true }), false)
  assert.equal(needsScript({ script: 'x', brief: show([], 'La fuite'), known: keptBrief(alone, 'x'), own: true }), true)
  assert.equal(needsScript({ script: 'x', brief: alone, known: '?.y.?', own: true }), true)
  // Script retouché à la main : il sert toujours à la même demande ; le remplacer se dit avant.
  assert.equal(needsScript({ script: 'x modifié', brief, known: keptBrief(brief, 'x') }), false)
  assert.deepEqual([handWritten({ script: 'x', known: keptBrief(brief, 'x') }), handWritten({ script: 'x modifié', known: keptBrief(brief, 'x') }), handWritten({ script: 'x' }), handWritten({ script: '' })], [false, true, true, false])
  assert.equal(needsScript({ script: 'x', brief, opened: brief }), false) // script d'avant ce panneau : gardé tant que rien ne change
  assert.equal(needsScript({ script: 'x', brief, opened: 'avant' }), true)
})

test('écran montré : demande, préparation, échec, prête ; « Modifier » rouvre la demande', () => {
  assert.equal(panelView({ e: null }), 'input')
  assert.equal(panelView({ e: null, busy: true }), 'running')
  for (const status of ['busy', 'assembling']) assert.equal(panelView({ e: { status } }), 'running', status)
  assert.equal(panelView({ e: { status: 'failed' } }), 'failed')
  const ready = { status: 'ready', video: { url: 'https://x/v.mp4' } }
  assert.equal(panelView({ e: ready }), 'ready')
  assert.equal(panelView({ e: ready, editing: true }), 'input')
})

test('étapes : script, images et voix comptées, montage ; clips animés', () => {
  const row = (t) => [t.name, t.state, t.count]
  assert.deepEqual(taskRows({ kind, scripting: true }).map(row), [['Script', 'on', ''], ['Images', 'todo', ''], ['Voix off', 'todo', ''], ['Montage', 'todo', '']])
  const run = { id: 'r', model: 'stills:Brian' }
  assert.deepEqual(taskRows({ e: { status: 'busy', run, images: { done: 11, total: 18 }, voices: { done: 6, total: 6 } } }).map(row),
    [['Script', 'done', ''], ['Images', 'on', '11 sur 18'], ['Voix off', 'done', ''], ['Montage', 'todo', '']])
  assert.deepEqual(taskRows({ e: { status: 'assembling', run, images: { done: 18, total: 18 } } }).map((t) => t.state), ['done', 'done', 'done', 'on'])
  // Un clip animé est toute la vidéo : ni compte ni montage ; une vidéo d'avant, faite de plusieurs clips, garde les siens.
  const one = { status: 'busy', run: { id: 'r', model: 'happy-wan' }, parts: [{ status: 'running' }] }
  assert.deepEqual(taskRows({ e: one }).map(row), [['Script', 'done', ''], ['Clip animé', 'on', '']])
  const clips = { status: 'busy', run: { id: 'r', model: 'happy-wan' }, parts: [{ status: 'done' }, { status: 'running' }] }
  assert.deepEqual(taskRows({ e: clips }).map(row), [['Script', 'done', ''], ['Clips animés', 'on', '1 sur 2'], ['Montage', 'todo', '']])
  // Génération lancée, pas encore relue : le moteur choisi.
  assert.deepEqual(taskRows({ e: { status: 'busy' }, stills: false }).map((t) => t.id), ['script', 'clips'])
  // Demande partie telle quelle : aucune étape de script, de l'envoi à la génération ; « Images + voix off » garde la sienne.
  for (const o of [{ scripting: true }, { e: one }]) assert.deepEqual(taskRows({ ...o, stills: false, asked: true }).map(row), [['Clip animé', 'on', '']])
  assert.equal(taskRows({ scripting: true, asked: true })[0].id, 'script')
})

test('un seul clip : la demande n’est pas un script, et ses refus parlent d’elle', () => {
  const told = '(Leuk.)\nConteur : Il était une fois.'
  const ep = { title: 'T', summary: 'Un marché.\nVoix off : Bienvenue.' }
  assert.equal(isAsked({ kind: 'conte', script: 'Leuk partage l’eau.', edited: false }), true)
  assert.equal(isAsked({ kind: 'conte', script: ep.summary, ep }), true)
  assert.equal(isAsked({ kind: 'faceless', script: 'Leuk', ep: { title: 'Leuk', summary: ' ' } }), true)
  // Un script retouché à la main, ses « Narrateur : » retirés, reste un script à montrer : c'est lui qui part.
  assert.equal(isAsked({ kind: 'faceless', script: 'Le jour se lève sur Sandaga.', ep }), false)
  assert.equal(isAsked({ kind: 'conte', script: told, edited: false }), false)
  assert.equal(isAsked({ kind: 'faceless', script: 'Narrateur\u00a0: Bonjour.', edited: false }), false)
  assert.equal(isAsked({ kind: 'faceless', script: 'Sans étiquette.', edited: false, stills: true }), false)
  assert.equal(isAsked({ kind: 'podcast', script: 'Awa : Bonjour.', edited: false }), false)
  const err = (error, o = {}) => plain(launchErrorText(new ApiError(400, { error, ...o }), { kind, scripting: true, asked: true }))
  for (const [c, o] of [['provider'], ['moderation'], ['script_too_long', { max: 2500, part: 0, count: 1 }], ['part_refused', { parts: [0], count: 1 }], ['episode_empty'], ['write_pending'], ['running'], ['price_changed', { cost: 7 }]]) {
    assert.doesNotMatch(err(c, o), /script/i, c)
  }
  assert.match(err('script_too_long', { max: 2500 }), /2500 caractères au plus/)
  assert.match(plain(launchErrorText(null, { kind, scripting: true, asked: true })), /n’a pas pu partir/)
  assert.match(plain(rewriteText({ script: told, known: undefined, asked: true })), /partira telle quelle : elle remplacera le script actuel/)
})

test('« Ta demande » : le sujet puis les réglages ; solde insuffisant', () => {
  assert.equal(subjectOf('L’histoire de Mansa Musa. Ambiance  chaude.'), 'L’histoire de Mansa Musa')
  assert.equal(plain(requestLine({ text: 'L’histoire de Mansa Musa. Ambiance chaude.', model: 'Images + voix off', seconds: 180, cost: 64.9, files: 2 })),
    'L’histoire de Mansa Musa. Images + voix off, 3 min, 64,9 cauris, 2 fichiers')
  assert.equal(plain(requestLine({ text: 'Pourquoi le ciel est bleu ?', model: 'Happy Wan', seconds: 30 })), 'Pourquoi le ciel est bleu ? Happy Wan, 30 s')
  assert.equal(plain(shortText(12.4)), 'Solde insuffisant : il manque 12,4 cauris.')
  assert.equal(plain(shortText(1)), 'Solde insuffisant : il manque 1 cauri.')
})

test('refus : script ou lancement, jamais un onglet qui n’existe plus', () => {
  const err = (error, o = {}, scripting = true) => plain(launchErrorText(new ApiError(400, { error, ...o }), { kind, scripting }))
  assert.equal(err('daily_limit', { max: 30 }), 'Limite du jour atteinte : 30 scripts écrits par l’IA. Reviens demain.')
  assert.match(err('price_changed', { cost: 70 }), /^Le prix a changé/)
  assert.match(err('too_many_references', { max: 18 }, false), /18 au plus/)
  for (const c of ['episode_empty', 'daily_limit', 'daily_failures', 'busy', 'refused', 'moderation', 'provider', 'write_pending', 'unavailable', 'insufficient', 'price_changed', 'running',
    'references_unsupported', 'too_many_references', 'invalid_references', 'empty_script']) {
    for (const s of [true, false]) assert.doesNotMatch(err(c, {}, s), /onglet|écris-le toi-même|undefined/i, c)
  }
})

test('photo au cadre : remplie si elle perd peu, entière sinon', () => {
  assert.deepEqual(placement(1920, 1080, 1920, 1080), { x: 0, y: 0, w: 1920, h: 1080, whole: false })
  assert.equal(placement(1600, 1200, 1920, 1080).whole, false) // 4:3 dans 16:9 : un quart de perdu
  const tall = placement(1080, 1920, 1920, 1080)
  assert.deepEqual([tall.whole, tall.h, tall.y], [true, 1080, 0])
})

test('vidéo déjà lancée : elle garde sa durée et son cadre, quels que soient ceux choisis pour une autre', () => {
  const d = at(5)
  const mine = withRun(kind, d, { model: 'stills:Brian', seconds: 180, ratio: '9:16' })
  assert.deepEqual([mine.format.minutes, mine.format.ratio, d.format.minutes], [3, '9:16', 5])
  assert.equal(withRun(kind, d, { model: 'stills', seconds: 300, ratio: d.format.ratio }), d)
  // Clip : sa durée, sans toucher aux minutes ; celle d'une longue vidéo d'avant devient la plus longue d'un clip.
  const clip = withRun(kind, d, { model: 'happy-wan', seconds: 20, ratio: '16:9' })
  assert.deepEqual([clip.format.seconds, clip.format.minutes], [20, 5])
  assert.equal(withRun(kind, d, { model: 'happy-wan', seconds: 480, ratio: '16:9' }).format.seconds, 45)
  assert.equal(withRun(kind, d, { ratio: 'x' }), d) // réglages disparus : ceux du panneau
  assert.equal(withRun(kind, d, null), d)
})

test('issue inconnue d’un lancement : pas de réponse ou attente abandonnée, jamais un refus', () => {
  const e = (error) => new ApiError(0, { error })
  assert.deepEqual([e('write_pending'), e('unreachable'), e('price_changed'), 'busy_local', null].map(unknownOutcome), [true, true, false, false, false])
  assert.match(launchErrorText('changed_elsewhere'), /autre appareil/)
  assert.match(launchErrorText(e('changed_elsewhere'), { kind, scripting: true }), /autre appareil/)
})

/* Animation : le même panneau ------------------------------------------------------------------------------------------------- */

test('animation : 3 ou 5 min, mêmes modèles et mêmes prix que la vidéo faceless, photos déduites', () => {
  const data = normalizeConte({ format: { minutes: 3 } })
  const mine = episodeModels(null, 'conte')
  const o = { kind: 'conte', view, data }
  const choice = panelChoice({ ...o, models: mine })
  assert.deepEqual([choice.model.id, choice.resolution], ['stills', '1K'])
  assert.deepEqual(durationRows(choice.model).map((d) => [d.id, plain(d.label)]), [[180, '3 min'], [300, '5 min']])
  assert.equal(quoteAt({ ...o, model: choice.model, resolution: '1K' }).cost, 64.9)
  assert.ok(quoteAt({ ...o, model: choice.model, resolution: '1K', photos: 3 }).cost < 64.9)
  assert.equal(modelRows({ ...o, models: mine, choice }).find((r) => r.id === 'stills').cost, 64.9)
  assert.equal(plain(modelRows({ ...o, models: mine, choice }).find((r) => r.id === 'stills').text), 'Images fixes, de 3 à 5 min')
  assert.equal(withRun('conte', data, { model: 'stills', seconds: 300, ratio: '16:9' }).format.minutes, 5)
})

test('animation : changer le récit (Conte, Libre) demande un nouveau script ; refus dits pour un épisode', () => {
  const at3 = (recit) => briefOf({ kind: 'conte', data: normalizeConte({ recit, outline: [] }), summary: 'Leuk et le puits', modelId: 'stills' })
  const brief = at3('conte')
  assert.equal(needsScript({ script: 'x', brief: at3('libre'), known: keptBrief(brief, 'x') }), true)
  assert.equal(needsScript({ script: 'x', brief, known: keptBrief(brief, 'x') }), false)
  for (const code of ['episode_empty', 'daily_limit', 'refused', 'moderation', 'write_pending', 'insufficient', 'price_changed', 'running', 'references_unsupported', 'empty_script']) {
    for (const scripting of [true, false]) {
      const t = launchErrorText(new ApiError(400, { error: code }), { kind: 'conte', scripting })
      assert.doesNotMatch(t, /onglet|écris-le toi-même|undefined|la vidéo faceless|ta vidéo/i, `${code} ${t}`)
    }
  }
})

test('animation : un épisode déjà lancé garde son récit, quel que soit celui choisi pour un autre', () => {
  const conte = normalizeConte({})
  const libre = withRecit(conte, 'libre')
  const o = { kind: 'conte', recits: [{ id: 'conte' }, { id: 'libre' }], withRecit, script: 'x', summary: 'Leuk', modelId: 'stills' }
  const known = keptBrief(briefOf({ kind: 'conte', data: libre, summary: 'Leuk', modelId: 'stills' }), 'x')
  const mine = withRunRecit({ ...o, data: conte, known })
  assert.deepEqual([mine.recit, mine.outline], ['libre', libre.outline])
  assert.equal(withRunRecit({ ...o, data: libre, known }), libre)
  assert.equal(withRunRecit({ ...o, data: conte, known: undefined }), conte)
  assert.equal(withRunRecit({ ...o, data: conte, known: keptBrief('autre', 'x') }), conte) // texte changé depuis : le récit de la série
  assert.equal(withRunRecit({ ...o, data: conte, recits: undefined, known }), conte) // vidéo faceless
  // Refait en « Libre », refusé, puis l'ancien script remis : son récit revient avec lui.
  const past = keptBrief(briefOf({ kind: 'conte', data: conte, summary: 'Leuk', modelId: 'stills' }), 'x')
  const redone = keptBrief(briefOf({ kind: 'conte', data: libre, summary: 'Leuk', modelId: 'stills' }), 'y', { past, before: 'x' })
  assert.equal(withRunRecit({ ...o, data: conte, known: redone }), conte)
  assert.equal(withRunRecit({ ...o, data: conte, known: redone, script: 'y' }).recit, 'libre')
})

test('durée : chaque modèle la sienne ; celle choisie revient quand on change de modèle, minutes et secondes à part', () => {
  const data = at(8, 45)
  assert.deepEqual([wan, by('kling-4'), by('flux-3-max'), wan, stills].map((m) => secondsOf(kind, data, m)), [45, 30, 20, 45, 480])
  assert.equal(withDuration(data, 45, wan), data)
  // Vidéo faite à la durée que son modèle donne au choix : le choix reste ; faite à une autre durée : la sienne.
  assert.equal(withRun(kind, data, { model: 'kling-4', seconds: 30, ratio: data.format.ratio }), data)
  assert.equal(withRun(kind, data, { model: 'kling-4', seconds: 10, ratio: data.format.ratio }).format.seconds, 10)
  assert.deepEqual(withDuration(data, 10, wan).format, { ...data.format, seconds: 10 })
  assert.deepEqual(withDuration(data, 180, stills).format, { ...data.format, minutes: 3 })
  assert.deepEqual([30, 180, 90].map((s) => plain(durationText(s))), ['30 s', '3 min', '1 min 30'])
})

test('avis de réécriture : un script d’aucune demande connue n’accuse pas la demande', () => {
  assert.equal(rewriteText({ script: 'x', known: keptBrief('?', 'x') }), 'Un nouveau script remplacera l’actuel.')
  assert.match(rewriteText({ script: 'x', known: keptBrief('autre', 'x') }), /^Ta demande a changé/)
})

test('« @ » propose les animateurs, les personnages et les décors par leur nom, avec leur image', () => {
  const asset = { id: 'a1', kind: 'image' }
  const hosts = hostCites({ hosts: [{ id: 'host-1', name: ' Aminata ', image: 'a1' }, { id: 'host-2', name: '', voice: '' }] })
  assert.deepEqual(citeItems(hosts, [{ ref: 'hosts:host-1', asset }]), [{ key: 'hosts-host-1', token: 'Aminata', label: 'Aminata', sub: 'Animateur', asset }])
  assert.deepEqual(citeItems([{ ref: 'hosts:h', name: 'Animateur 1', noun: 'Animateur' }]), [{ key: 'hosts-h', token: 'Animateur 1', label: 'Animateur 1', asset: null }])
  const drama = citeItems(dramaCites({ cast: [{ id: 'c1', name: 'Karim 01' }], sets: [{ id: 's1', name: 'Marché @Treichville' }] }))
  assert.deepEqual(drama.map((x) => [x.key, x.token, x.sub]), [['cast-c1', 'Karim 01', 'Personnage'], ['sets-s1', 'Marché Treichville', 'Décor']])
})

test('un nom cité est reconnu en entier : espaces, accents, signes, et le plus long d’abord', () => {
  const found = (names, text) => text.match(new RegExp(`(@${citePattern(names)})`, 'g')) ?? []
  assert.deepEqual(found(['Karim', 'Karim 2'], '@Karim 2 salue @Karim, puis @Karima et @Karimé.'), ['@Karim 2', '@Karim'])
  assert.deepEqual(found(['Awa (mère)', 'Zoé'], '@Awa (mère) et @Zoé'), ['@Awa (mère)', '@Zoé'])
  assert.deepEqual(found([], '@Karim et @'), [])
})

const pod = (sequences = 1, seconds = 45) => { const d = normalizePodcast({}); return { ...d, format: { ...d.format, seconds, sequences } } }
const podModels = episodeModels(null, 'podcast')
const podModel = (id) => podModels.find((m) => m.id === id)

test('podcast : séquences proposées avec leur durée totale, « Trop cher » au-dessus du plafond', () => {
  const rows = (o) => sequenceChoices({ kind: 'podcast', view, data: pod(), ...o }).map((r) => [plain(r.label), plain(r.note), r.off])
  assert.deepEqual(rows({ model: podModel('happy-wan'), resolution: '480p' }), [['1 séquence', '45 s', false], ['2 séquences', '1 min 30', false], ['4 séquences', '3 min', false], ['6 séquences', '4 min 30', false]])
  assert.deepEqual(rows({ model: podModel('kling-4-5'), resolution: '1080p' }).at(-1), ['6 séquences', 'Trop cher', true])
  // Le plafond du serveur l'emporte ; une séquence reste toujours possible.
  assert.deepEqual(rows({ model: podModel('happy-wan'), resolution: '480p', view: { limits: { cost: 100 } } }).map((r) => r[2]), [false, true, true, true])
})

test('podcast : un modèle ou une qualité trop chers ramènent au plus grand nombre possible, sans jamais l’augmenter', () => {
  const fit = (data, id, resolution) => fitSequences({ kind: 'podcast', view, data, model: podModel(id), resolution })
  assert.equal(fit(pod(6), 'kling-4-5', '1080p').format.sequences, 4)
  const same = pod(6)
  assert.equal(fit(same, 'happy-wan', '480p'), same)
  const one = pod(1)
  assert.equal(fit(one, 'kling-4-5', '1080p'), one)
  // La qualité trop chère à 6 reste donc au menu, et le choix la garde ; la liste des modèles montre ce qui serait lancé.
  const at = { kind: 'podcast', view, data: pod(6), models: podModels }
  assert.deepEqual(qualityRows({ ...at, model: podModel('kling-4-5') }).map((r) => r.id), ['480p', '1080p'])
  const choice = panelChoice({ ...at, picked: { model: 'kling-4-5', resolution: '1080p' } })
  assert.deepEqual([choice.model.id, choice.resolution], ['kling-4-5', '1080p'])
  const row = modelRows({ ...at, choice }).find((r) => r.id === 'kling-4-5')
  assert.deepEqual([row.off, plain(row.length), row.cost], [false, '4 × 45 s', 1593.2])
})

test('podcast : « 4 × 45 s » par modèle, durée d’une séquence au réglage, prix du total', () => {
  const m = podModel('happy-wan')
  assert.equal(plain(lengthText('podcast', pod(4), m)), '4 × 45 s')
  assert.equal(plain(lengthText('podcast', pod(1), m)), '45 s')
  assert.equal(clipOf('podcast', pod(4), m), 45)
  assert.equal(secondsOf('podcast', pod(4), m), 180)
  assert.equal(quoteAt({ kind: 'podcast', view, data: pod(2), model: m, resolution: '480p' }).cost, 162.2)
  assert.equal(quoteAt({ kind: 'podcast', view, data: pod(1), model: m, resolution: '480p' }).cost, 80.9)
})

test('podcast : la vidéo faite revient avec ses séquences', () => {
  const back = (run) => withRun('podcast', pod(1), { model: 'happy-wan', resolution: '480p', ratio: '16:9', ...run }).format
  assert.deepEqual([back({ seconds: 180, sequences: 4 }).sequences, back({ seconds: 180, sequences: 4 }).seconds], [4, 45])
  assert.deepEqual([back({ seconds: 40, sequences: 2 }).sequences, back({ seconds: 40, sequences: 2 }).seconds], [2, 20])
  assert.equal(back({ seconds: 45 }).sequences, 1)
})

test('avancement d’un podcast : une ligne par séquence puis le collage ; refaire n’en rallume qu’une', () => {
  const list = (o) => taskRows({ stills: false, sequences: 2, percent: () => '12 %', ...o }).map((r) => [r.name, r.state, r.count ?? ''])
  const run = { id: 'r1', model: 'happy-wan', sequences: 2 }
  const e = { status: 'busy', run, parts: [{ index: 0, status: 'done' }, { index: 1, status: 'running' }] }
  assert.deepEqual(list({ e }).slice(1), [['Séquence 1', 'done', ''], ['Séquence 2', 'on', '12 %'], ['Collage', 'todo', '']])
  assert.deepEqual(list({ e: { ...e, redo: 1 } }).slice(1).map((r) => r[1]), ['done', 'on', 'todo'])
  assert.deepEqual(list({ e: { ...e, status: 'assembling', parts: e.parts.map((p) => ({ ...p, status: 'done' })) } }).slice(1).map((r) => r[1]), ['done', 'done', 'on'])
  assert.deepEqual(list({ e: null, scripting: true }).slice(1).map((r) => r[1]), ['todo', 'todo', 'todo'])
})
