import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EPISODE_MODELS, episodePlan } from '@studio/catalog/episodes'
import { ApiError } from '../src/lib/api.js'
import { normalizeDrama } from '../src/lib/dramaData.js'
import { normalizePodcast } from '../src/lib/podcastData.js'
import { normalizeFaceless } from '../src/lib/facelessData.js'
import {
  EMPTY_SCRIPT_TEXT, NO_API_TEXT, SCRIPT_BUSY_TEXT, SOON, allowedText, byId, caurisWord, chaptersWithin, confirmText, durationChoices, episodeChoice, episodeCta, episodeErrorText,
  episodeModels, episodeQuote, episodeTodoText, episodeWords, failureText, isReady, isRunning, launchedText, montageCta, partsWord, pollEvery, progressShort, progressText, refusedText,
  randomRequestId, realExports, rechargeLabel, requestIds, scriptErrorText, scriptFields, scriptStateText, scriptWrittenText, secsText, settledText,
  soonItems, splitText, stageMeta, videoAsset, videoRatio, videoSize, withRuns, MONTAGE_TEXT, NOT_WRITTEN_TEXT, STALE_TEXT, VOICES_NOTE, montageText,
  notWrittenText, quoteErrorText, staleText, unitOf, voicesNote,
} from '../src/lib/episodeRun.js'

const drama = (format = {}) => normalizeDrama({ format: { ratio: '9:16', episodes: 6, seconds: 60, ...format } })
const podcast = (format = {}) => normalizePodcast({ format: { ratio: '16:9', episodes: 6, minutes: 5, ...format } })
const HAPPY = { id: 'happy-wan', name: 'Happy Wan', provider: 'fal', resolutions: ['480p', '720p'], clip: { min: 2, max: 45 }, promptMax: 25000, available: true, defaultResolution: '720p' }
const OTHER = { id: 'autre', name: 'Autre', provider: 'x', resolutions: ['720p', '1080p'], clip: { min: 4, max: 30 }, promptMax: 2500, available: true, defaultResolution: '720p' }
const run = { id: 'r1', model: 'happy-wan', resolution: '720p', ratio: '9:16', seconds: 60 }
const quoteOk = { cost: 216.2, parts: 2, merges: 1, ok: true, error: null, secs: [30, 30], seconds: 60, local: false }
const choice = { model: HAPPY, resolution: '720p' }
// Typographie française des messages : espace insécable avant « : », « ; », « ? » (jamais une espace ordinaire).
const typo = (t) => assert.doesNotMatch(t, / [:;?]/, t)

test('modèles : ceux du serveur, sinon ceux du catalogue (disponibles, résolution par défaut selon la production)', () => {
  assert.deepEqual(episodeModels({ models: [HAPPY] }, 'drama'), [HAPPY])
  const local = episodeModels(null, 'drama')
  assert.equal(local.length, EPISODE_MODELS.length)
  assert.equal(local[0].id, 'happy-wan')
  assert.ok(local.every((m) => m.available === true && m.resolutions.includes(m.defaultResolution)))
  assert.equal(episodeModels(null, 'drama')[0].defaultResolution, '720p')
  assert.equal(episodeModels(null, 'podcast')[0].defaultResolution, '480p')
  assert.deepEqual(episodeModels({ models: [] }, 'drama').map((m) => m.id), local.map((m) => m.id))
})

test('choix du modèle et de la résolution : choix de l’utilisateur, puis génération précédente, puis défaut', () => {
  const models = [HAPPY, OTHER]
  assert.deepEqual(episodeChoice({ models }), { model: HAPPY, resolution: '720p' })
  assert.deepEqual(episodeChoice({ models, run: { model: 'autre', resolution: '1080p' } }), { model: OTHER, resolution: '1080p' })
  assert.deepEqual(episodeChoice({ models, picked: { model: 'happy-wan', resolution: '480p' }, run: { model: 'autre', resolution: '1080p' } }), { model: HAPPY, resolution: '480p' })
  // Résolution que le modèle n'a pas : ignorée ; modèle inconnu : le défaut ; aucun modèle : rien.
  assert.deepEqual(episodeChoice({ models, picked: { model: 'happy-wan', resolution: '1080p' } }), { model: HAPPY, resolution: '720p' })
  assert.deepEqual(episodeChoice({ models, picked: { model: 'disparu', resolution: '720p' } }), { model: HAPPY, resolution: '720p' })
  assert.deepEqual(episodeChoice({ models: [OTHER], defaultModel: 'happy-wan' }), { model: OTHER, resolution: '720p' })
  assert.deepEqual(episodeChoice({ models: [] }), { model: null, resolution: null })
})

test('devis : celui du serveur pour la même durée, sinon le même calcul que le catalogue, avec les plafonds', () => {
  const view = { seconds: 60, quotes: { 'happy-wan': { '720p': { cost: 216.2, parts: 2, merges: 1, ok: true } } } }
  const server = episodeQuote({ view, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' })
  assert.deepEqual(server, { cost: 216.2, parts: 2, merges: 1, ok: true, error: null, secs: [30, 30], seconds: 60, local: false })
  // Durée changée (pas encore relue) : calcul local, identique au plan du catalogue.
  const local = episodeQuote({ view, kind: 'drama', data: drama({ seconds: 90 }), model: HAPPY, resolution: '720p' })
  const plan = episodePlan({ modelId: 'happy-wan', resolution: '720p', seconds: 90 })
  assert.deepEqual([local.cost, local.parts, local.merges, local.ok, local.local, local.seconds], [plan.cost, plan.parts.length, plan.merges.length, true, true, 90])
  // Refus du serveur : son code.
  const refused = episodeQuote({ view: { seconds: 60, quotes: { 'happy-wan': { '720p': { ok: false, error: 'too_expensive', cost: 2000 } } } }, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' })
  assert.deepEqual([refused.ok, refused.error, refused.cost], [false, 'too_expensive', 2000])
  // Podcast de 10 min : pas encore généré ; modèle indisponible ; plafond du serveur plus bas.
  assert.equal(episodeQuote({ kind: 'podcast', data: podcast({ minutes: 10 }), model: HAPPY, resolution: '480p' }).error, 'duration_not_allowed')
  assert.equal(episodeQuote({ kind: 'drama', data: drama(), model: { ...HAPPY, available: false }, resolution: '720p' }).error, 'provider_unavailable')
  assert.equal(episodeQuote({ view: { limits: { cost: 100 } }, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' }).error, 'too_expensive')
  assert.equal(episodeQuote({ view: { limits: { parts: 1 } }, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' }).error, 'too_many_parts')
  assert.equal(episodeQuote({ view: { limits: { clip: 50 } }, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' }).error, 'clip_too_expensive')
  assert.equal(episodeQuote({ kind: 'drama', data: drama(), model: null, resolution: null }).error, 'unknown_model')
  // Le podcast de 5 min en 720p tient sous le plafond d'un épisode.
  const five = episodeQuote({ kind: 'podcast', data: podcast(), model: HAPPY, resolution: '720p' })
  assert.deepEqual([five.ok, five.parts, five.seconds], [true, 7, 300])
})

test('découpage, durées, tailles réelles', () => {
  assert.equal(splitText({ secs: [45] }), '1 clip de 45 s')
  assert.equal(splitText({ secs: [30, 30] }), '2 clips de 30 s, assemblés automatiquement')
  assert.equal(splitText({ secs: [43, 43, 42] }), '3 clips de 42 à 43 s, assemblés automatiquement')
  assert.equal(splitText({ secs: [] }), '')
  assert.deepEqual(durationChoices('drama').map((d) => [d.id, d.allowed]), [[30, true], [45, true], [60, true], [90, true]])
  assert.deepEqual(durationChoices('podcast').map((d) => [d.id, d.seconds, d.allowed]), [[3, 180, true], [5, 300, true], [10, 600, false], [15, 900, false], [20, 1200, false]])
  assert.equal(allowedText('podcast'), '3 ou 5 min')
  assert.equal(allowedText('drama'), '30, 45, 60 ou 90 s')
  assert.equal(videoSize('720p', '9:16'), '720 × 1280')
  assert.equal(videoSize('480p', '16:9'), '854 × 480')
  assert.equal(videoSize('1080p', '16:9'), '1920 × 1080')
  assert.equal(videoSize(undefined, '16:9'), '')
  // Cadre d'une vidéo prête : celui de sa génération (9:16), même si le format choisi est passé en 16:9 depuis ; sinon celui choisi.
  const done = { status: 'ready', video: { url: 'https://x/v.mp4' }, run }
  assert.equal(videoRatio(done, '16:9'), '9:16')
  assert.equal(realExports([{ id: 'youtube', meta: '1920 × 1080' }], { resolution: run.resolution, ratio: videoRatio(done, '16:9') })[0].meta, '720 × 1280')
  assert.equal(videoRatio({ status: 'busy', run }, '16:9'), '16:9')
  assert.equal(videoRatio({ status: 'ready', video: { url: 'https://x/v.mp4' }, run: { ...run, ratio: undefined } }, '16:9'), '16:9')
  assert.equal(videoRatio(null, '9:16'), '9:16')
  assert.deepEqual([secsText(45), secsText(60), secsText(300)], ['45 s', '60 s', '5 min'])
  assert.equal(caurisWord(216.2), '216,2 cauris')
  assert.equal(caurisWord(1), '1 cauri')
})

test('états d’une génération : en cours, prête, en échec (avancement, ce qui est payé, remboursé, et la relance)', () => {
  const busy = { id: 'ep1', status: 'busy', parts: [{ index: 0, status: 'done' }, { index: 1, status: 'running' }, { index: 2, status: 'queued' }] }
  assert.ok(isRunning(busy) && isRunning({ status: 'assembling' }) && !isRunning({ status: 'ready' }) && !isRunning(null))
  assert.equal(progressShort(busy), '1/3 clips')
  // Assemblage : le libellé dit déjà « Assemblage des clips… » ; la note ne répète pas le mot (l'étape seule, s'il y en a plusieurs).
  assert.equal(progressShort({ status: 'assembling', merges: [{ status: 'done' }, { status: 'running' }] }), '2/2')
  assert.equal(progressShort({ status: 'assembling', merges: [{ status: 'running' }] }), '')
  const assembling = episodeCta({ n: 1, episode: { status: 'assembling', merges: [{ status: 'running' }] } })
  assert.equal(assembling.label, 'Assemblage des clips…')
  assert.doesNotMatch(assembling.note, /assemblage/i)
  assert.match(progressText(busy), /^Génération des clips : 1 sur 3 prêt\. /)
  assert.match(progressText({ status: 'busy', parts: [{ index: 0, status: 'running' }] }), /^Génération du clip en cours\./)
  assert.equal(progressText({ status: 'assembling', merges: [] }), 'Assemblage des clips…')
  assert.equal(progressText({ status: 'ready' }), '')
  assert.ok(isReady({ status: 'ready', video: { url: 'u' } }))
  assert.ok(!isReady({ status: 'ready', video: null }))
  const failed = { status: 'failed', failure: 'part_failed', failedPart: 1, parts: [{ index: 1, status: 'failed', failure: 'moderation' }], paid: 100, refunded: 108, resume: { cost: 108 } }
  assert.equal(failureText(failed), 'Le clip 2 n’a pas abouti : refusé par le modèle pour son contenu (partie 2 du script). 100 cauris payés pour les clips réussis (gardés dans Créations), 108 cauris remboursés. Relancer ne facture que ce qui manque : 108 cauris.')
  // Partie encore inchangée (`resume.refused`) : la modifier d'abord.
  const blocked = { ...failed, resume: { cost: 54.4, refused: [1] } }
  assert.match(failureText(blocked), /Modifie la partie 2 du script : le modèle l’a refusée pour son contenu, et la relance renverrait le même texte\. Ensuite, relancer ne facturera que ce qui manque : 54,4 cauris\.$/)
  assert.equal(partsWord([0, 2, 3]), 'les parties 1, 3 et 4')
  assert.match(refusedText([0, 2]), /^Modifie les parties 1 et 3 du script : le modèle les a refusées/)
  typo(failureText(blocked))
  assert.equal(failureText({ status: 'failed', failure: 'merge_failed' }), 'L’assemblage des clips n’a pas abouti.')
  assert.equal(failureText({ status: 'failed' }), 'La génération n’a pas abouti.')
  assert.equal(failureText({ status: 'failed', failure: 'store_failed', resume: { cost: 0.4 } }), 'La vidéo assemblée n’a pas pu être enregistrée dans ta bibliothèque. Relancer ne facture que ce qui manque\u00a0: 0,4 cauri.')
  assert.equal(settledText({ status: 'ready', video: { url: 'u' } }, 3), 'Épisode 3 prêt : il est dans le lecteur et dans Mes générations.')
  assert.match(settledText({ status: 'failed', failure: 'merge_failed' }, 2), /^L’épisode 2 n’a pas abouti\. L’assemblage/)
  assert.equal(settledText({ status: 'busy' }, 1), '')
  for (const t of [failureText(failed), progressText(busy), settledText({ status: 'ready', video: { url: 'u' } }, 1)]) typo(t)
})

test('liste et grille : l’état des générations remplace « Écrit » (en cours, prêt, ancienne version, échec)', () => {
  const items = [{ id: 'ep1', status: 'written' }, { id: 'ep2', status: 'written' }, { id: 'ep3', status: 'written' }, { id: 'ep4', status: 'written' }, { id: 'ep5', status: 'todo' }, { id: 'ep6', status: 'written' }]
  const runs = byId([
    { id: 'ep1', status: 'busy' }, { id: 'ep2', status: 'ready', video: { url: 'u' } }, { id: 'ep3', status: 'ready', video: { url: 'u' }, stale: true },
    { id: 'ep4', status: 'failed' }, { id: 'ep5', status: 'ready', video: { url: 'u' } }, { id: 'ep6', status: 'idle', script: 'x' }, null, { status: 'busy' },
  ])
  // « Ancienne version » : une mise en garde (`tone: 'stale'`), pas le vert de « Prêt ».
  assert.deepEqual(withRuns(items, runs).map((it) => [it.status, it.statusLabel, it.tone]), [
    ['busy', 'En cours', undefined], ['ready', undefined, undefined], ['ready', 'Ancienne version', 'stale'], ['failed', 'Échec', undefined], ['todo', undefined, undefined], ['written', undefined, undefined],
  ])
  assert.equal(withRuns(items, { ep1: { id: 'ep1', status: 'assembling' } })[0].statusLabel, 'Assemblage')
  assert.deepEqual(withRuns(items, {}), items)
  assert.deepEqual(withRuns(undefined, runs), [])
})

test('action « Générer l’épisode N » : prix réel, script vide, solde court, relance, régénération, sans API', () => {
  const base = { n: 2, quote: quoteOk, choice, ratio: '9:16', script: 'Karim : Non.', balance: 1000 }
  // Sans API : éteinte, pourquoi, rien de facturé.
  assert.deepEqual(episodeCta({ ...base, available: false }), { action: 'none', label: 'Générer l’épisode 2', price: null, note: SOON, disabled: true, why: NO_API_TEXT })
  // Première génération : le prix du serveur, pas de confirmation.
  assert.deepEqual(episodeCta(base), { action: 'generate', label: 'Générer l’épisode 2', price: 216.2, disabled: false, fresh: false, expectedCost: 216.2, confirm: false })
  // Script vide (ou blanc) : éteinte, avec le prix.
  const empty = episodeCta({ ...base, script: '  \n' })
  assert.deepEqual([empty.disabled, empty.why, empty.price, empty.action], [true, EMPTY_SCRIPT_TEXT, 216.2, 'none'])
  // Script en cours de réécriture par l'IA : éteinte (on paierait l'ancien script), avec le prix ; aussi pour une régénération.
  const writing = episodeCta({ ...base, writing: true })
  assert.deepEqual([writing.disabled, writing.why, writing.price, writing.action], [true, SCRIPT_BUSY_TEXT, 216.2, 'none'])
  typo(SCRIPT_BUSY_TEXT)
  const rewriting = episodeCta({ ...base, kind: 'faceless', writing: true, episode: { status: 'ready', video: { url: 'https://x/v.mp4' }, run } })
  assert.deepEqual([rewriting.disabled, rewriting.why, rewriting.label], [true, SCRIPT_BUSY_TEXT, 'Régénérer la vidéo 2'])
  assert.equal(episodeCta({ ...base, writing: false }).disabled, false)
  // Solde trop court : ce qui manque, et le pack conseillé pour « Recharger ».
  const short = episodeCta({ ...base, balance: 10 })
  assert.equal(short.disabled, true)
  assert.equal(short.why, 'Solde insuffisant : il manque 206,2 cauris.')
  assert.equal(short.short.missing, 206.2)
  assert.match(rechargeLabel(short.short), /^Recharger · dès /)
  // Solde inconnu : rien n'est bloqué ici (le serveur vérifie).
  assert.equal(episodeCta({ ...base, balance: null }).disabled, false)
  // Devis refusé : le message du devis.
  const refused = episodeCta({ ...base, quote: { ...quoteOk, ok: false, error: 'duration_not_allowed', cost: null } })
  assert.equal(refused.disabled, true)
  assert.match(refused.why, /^Pour l’instant, un épisode se génère en/)
  // Podcast de 10 min (600 s) : les durées du podcast en minutes (pas celles de la série), et pas de prix pour une durée qui ne se
  // génère pas encore.
  const pod = { ...base, kind: 'podcast', quote: { ...quoteOk, cost: 5073.6, ok: false, error: 'duration_not_allowed', seconds: 600 } }
  const tenMin = episodeCta(pod)
  assert.equal(tenMin.why, 'Pour l’instant, un épisode se génère en 3 ou 5\u00a0min\u00a0: choisis l’une de ces durées.')
  assert.equal(tenMin.price, null)
  assert.equal(tenMin.disabled, true)
  assert.match(episodeCta({ ...base, quote: { ...quoteOk, ok: false, error: 'duration_not_allowed', cost: 400 } }).why, /30, 45, 60 ou 90\u00a0s/)
  // Plafond : celui du serveur (`view.limits`), pas celui du catalogue.
  const over = episodeCta({ ...base, limits: { cost: 2000 }, quote: { ...quoteOk, cost: 2159.8, ok: false, error: 'too_expensive' } })
  assert.match(over.why, /2\u202f159,8 cauris, au-delà du plafond de 2\u202f000 cauris par épisode/)
  assert.equal(over.price, 2159.8)
  // Pas encore de devis : en calcul.
  assert.deepEqual(episodeCta({ ...base, quote: null }).why, 'Calcul du prix…')
  // En cours : occupée, avancement en note.
  const busy = episodeCta({ ...base, episode: { status: 'busy', parts: [{ index: 0, status: 'done' }, { index: 1, status: 'running' }] } })
  assert.deepEqual([busy.action, busy.label, busy.busy, busy.note, busy.price], ['none', 'Génération de l’épisode 2…', true, '1/2 clips', null])
  assert.equal(episodeCta({ ...base, episode: { status: 'assembling', merges: [] } }).label, 'Assemblage des clips…')
  // Échec, mêmes réglages : relance au prix de ce qui manque, sans confirmation.
  const failed = { status: 'failed', run, resume: { cost: 108, parts: 1, merges: 1 } }
  assert.deepEqual(episodeCta({ ...base, episode: failed }), { action: 'resume', label: 'Relancer l’épisode 2', price: 108, disabled: false, fresh: false, expectedCost: 108, confirm: false })
  // La relance ne demande que ce qui manque : un solde de 120 suffit.
  assert.equal(episodeCta({ ...base, episode: failed, balance: 120 }).disabled, false)
  // Clip refusé pour son contenu, script inchangé depuis la relecture du serveur : relance éteinte, la partie à modifier est nommée ;
  // script modifié dans le champ : relance permise (le serveur relit et tranche).
  const contentRefused = { ...failed, script: base.script, resume: { ...failed.resume, refused: [1] } }
  const off = episodeCta({ ...base, episode: contentRefused })
  assert.deepEqual([off.action, off.disabled, off.label, off.price], ['none', true, 'Relancer l’épisode 2', 108])
  assert.match(off.why, /^Modifie la partie 2 du script/)
  assert.equal(episodeCta({ ...base, episode: contentRefused, script: `${base.script} (modifié)` }).action, 'resume')
  // Échec avec d'autres réglages (résolution, cadre ou durée) : tout est refait, à confirmer.
  for (const other of [{ ...run, resolution: '480p' }, { ...run, ratio: '16:9' }, { ...run, seconds: 90 }]) {
    const c = episodeCta({ ...base, episode: { ...failed, run: other } })
    assert.deepEqual([c.action, c.price, c.fresh, c.confirm], ['generate', 216.2, true, true])
  }
  // Vidéo prête : régénérer, à confirmer d'un second clic.
  const ready = { status: 'ready', run, video: { url: 'u' } }
  const regen = episodeCta({ ...base, episode: ready })
  assert.deepEqual([regen.action, regen.label, regen.fresh, regen.confirm], ['regenerate', 'Régénérer l’épisode 2', true, true])
  assert.equal(episodeCta({ ...base, episode: ready, confirming: true }).label, 'Confirmer : régénérer l’épisode 2')
  assert.equal(episodeCta({ ...base, episode: { ...failed, run: { ...run, resolution: '480p' } }, confirming: true }).label, 'Confirmer : refaire l’épisode 2')
  assert.equal(confirmText(regen, 2), 'La vidéo actuelle reste dans Créations. Clique encore pour régénérer l’épisode 2 (216,2 cauris).')
  typo(confirmText({ action: 'generate', price: 216.2 }, 2))
})

test('chapitres sous la scène : avec une vidéo prête, seulement ceux qui commencent avant sa fin', () => {
  const items = [{ t: 0, label: 'Intro' }, { t: 100, label: 'Sujet' }, { t: 220, label: 'Débat' }, { t: 280, label: 'Fin' }, { t: '–', label: 'Inconnu' }]
  assert.deepEqual(chaptersWithin(items, 180).map((c) => c.label), ['Intro', 'Sujet', 'Inconnu'])
  assert.deepEqual(chaptersWithin(items, null), items)
  assert.deepEqual(chaptersWithin(undefined, 180), [])
})

test('action du Montage : télécharger la vidéo prête, sinon aller la générer ; sans API, rien', () => {
  assert.deepEqual(montageCta({ n: 1, episode: { status: 'ready', video: { url: 'u' } } }), { action: 'download', label: 'Télécharger l’épisode 1', price: null, note: 'Assemblé' })
  assert.deepEqual(montageCta({ n: 1, episode: null }), { action: 'units', label: 'Générer l’épisode 1 d’abord', price: null, note: 'Étape Épisodes' })
  assert.equal(montageCta({ n: 1, episode: { status: 'busy', parts: [] } }).busy, true)
  assert.deepEqual(montageCta({ n: 1, available: false }).why, NO_API_TEXT)
})

test('lecteur, montage et exports : méta de la vidéo, options « bientôt », taille réelle des exports', () => {
  assert.equal(stageMeta({ status: 'ready', video: { url: 'u' }, run }, 'x'), '720p · 60 s · prêt')
  assert.equal(stageMeta({ status: 'ready', video: { url: 'u' }, run: { ...run, seconds: 300 }, stale: true }, 'x'), '720p · 5 min · ancienne version')
  assert.equal(stageMeta({ status: 'busy', parts: [{ index: 0, status: 'done' }, { index: 1, status: 'queued' }] }, 'x'), 'Génération · 1/2 clips')
  assert.equal(stageMeta({ status: 'assembling' }, 'x'), 'Assemblage des clips')
  assert.equal(stageMeta({ status: 'failed' }, 'x'), 'Génération en échec')
  assert.equal(stageMeta(null, 'écrit, pas encore généré'), 'écrit, pas encore généré')
  assert.deepEqual(soonItems([{ id: 'a' }, { id: 'b', hint: 'Dès l’épisode 2' }]).map((x) => x.hint), [SOON, 'Dès l’épisode 2'])
  const exports = realExports([{ id: 'youtube', meta: '1920 × 1080' }, { id: 'shorts', meta: '9:16' }, { id: 'mp3', meta: 'MP3' }], { resolution: '720p', ratio: '16:9' })
  assert.deepEqual(exports.map((x) => [x.meta, x.hint]), [['1280 × 720', undefined], ['9:16', SOON], ['MP3', SOON]])
  assert.deepEqual(realExports([{ id: 'tiktok', meta: '1080 × 1920' }], { resolution: '480p', ratio: '9:16' })[0].meta, '480 × 854')
  assert.equal(episodeTodoText('drama', ''), 'Épisode pas encore écrit : écris la suite de la saison dans la Bible, puis son script ici.')
  assert.equal(episodeTodoText('podcast', 'Le mobile money'), 'Épisode pas encore écrit (idée : Le mobile money) : écris la suite de la saison dans l’onglet Émission, puis son script ici.')
})

test('messages d’un refus du lancement : chaque code, avec les bornes du corps, rien de facturé', () => {
  assert.equal(episodeErrorText(new ApiError(402, { error: 'insufficient', missing: 12.5, balance: 3 })), 'Solde insuffisant : il manque 12,5 cauris. Rien n’a été facturé.')
  assert.equal(episodeErrorText(new ApiError(409, { error: 'price_changed', cost: 220, mode: 'fresh' })), 'Le prix a changé : 220 cauris. Vérifie, puis clique de nouveau. Rien n’a été facturé.')
  assert.equal(episodeErrorText(new ApiError(409, { error: 'running' })), 'Une génération de cet épisode est déjà en cours.')
  assert.equal(episodeErrorText(new ApiError(422, { error: 'part_refused', part: 1, parts: [1] })), 'Modifie la partie 2 du script : le modèle l’a refusée pour son contenu, et la relance renverrait le même texte. Rien n’a été facturé.')
  assert.match(episodeErrorText(new ApiError(422, { error: 'part_refused' })), /^Une partie du script a été refusée/)
  assert.match(episodeErrorText(new ApiError(400, { error: 'too_expensive', max: 1100, cost: 1300 })), /^Cet épisode coûterait 1 ?300 cauris, au-delà du plafond de 1 ?100 cauris par épisode/)
  assert.equal(episodeErrorText(new ApiError(422, { error: 'script_too_short', parts: 2 })), 'Le script est trop court pour 2 clips : écris au moins une phrase par partie.')
  assert.match(episodeErrorText(new ApiError(422, { error: 'script_too_long', part: 1, max: 2500 })), /^La partie 2 du script est trop longue pour ce modèle \(2500 caractères au plus/)
  assert.match(episodeErrorText(new ApiError(429, { error: 'too_many_active', max: 6 })), /\(6 au plus\)/)
  assert.equal(episodeErrorText(new ApiError(400, { error: 'empty_script' })), EMPTY_SCRIPT_TEXT)
  assert.match(episodeErrorText(new ApiError(400, { error: 'duration_not_allowed' }), { kind: 'podcast' }), /3 ou 5 min/)
  assert.equal(episodeErrorText(new ApiError(0, { error: 'unavailable' })), NO_API_TEXT)
  assert.equal(episodeErrorText(new ApiError(401, {})), NO_API_TEXT)
  assert.match(episodeErrorText(new ApiError(0, { error: 'unreachable' })), /ne sera pas facturée deux fois/)
  assert.match(episodeErrorText(new ApiError(403, { error: 'account_blocked' })), /suspendu/)
  // Inconnu, ou une erreur sans corps : message générique, rien de facturé.
  assert.match(episodeErrorText(new ApiError(500, {})), /Rien n’a été facturé\.$/)
  assert.match(episodeErrorText(new Error('boom')), /Rien n’a été facturé\.$/)
  // Un code qui serait une clé d'Object.prototype ne donne pas une fonction.
  assert.equal(typeof episodeErrorText('constructor'), 'string')
  const codes = ['running', 'unknown_model', 'provider_unavailable', 'unsupported_resolution', 'unsupported_ratio', 'duration_not_allowed', 'storage_unavailable',
    'too_many_parts', 'too_expensive', 'empty_script', 'script_too_short', 'script_too_long', 'moderation', 'already_ready', 'run_mismatch', 'clip_too_expensive',
    'price_changed', 'insufficient', 'too_many_active', 'account_blocked', 'invalid_request_id', 'not_found', 'episode_not_found', 'not_generable']
  for (const c of codes) {
    const t = episodeErrorText(new ApiError(400, { error: c }))
    assert.ok(t && !/undefined|NaN|null/.test(t), `${c} : ${t}`)
    typo(t)
  }
})

test('messages du script : écriture par l’IA et enregistrement', () => {
  assert.match(scriptErrorText(new ApiError(400, { error: 'episode_empty' })), /titre ou un résumé/)
  assert.equal(scriptErrorText(new ApiError(429, { error: 'daily_limit', max: 30 })), 'Limite du jour atteinte : 30 scripts écrits par l’IA. Reviens demain, ou écris-le toi-même.')
  assert.equal(scriptErrorText(new ApiError(422, { error: 'refused', reason: 'violence explicite' })), 'L’IA refuse d’écrire ce script : violence explicite')
  assert.match(scriptErrorText(new ApiError(422, { error: 'moderation' }), { kind: 'podcast' }), /concept de l’émission/)
  assert.match(scriptErrorText(new ApiError(422, { error: 'moderation' }), { kind: 'drama' }), /la Bible/)
  assert.match(scriptErrorText(new ApiError(0, { error: 'unavailable' })), /connecté au studio/)
  assert.match(scriptErrorText(new ApiError(502, { error: 'provider' })), /n’a pas abouti/)
  assert.match(scriptErrorText(new ApiError(500, {})), /n’a pas abouti/)
  assert.equal(scriptWrittenText(3), 'Script écrit par l’IA : relis-le et modifie-le si besoin. Encore 3 écritures aujourd’hui.')
  assert.equal(scriptWrittenText(1), 'Script écrit par l’IA : relis-le et modifie-le si besoin. Encore 1 écriture aujourd’hui.')
  assert.match(scriptWrittenText(0), /Plus d’écriture possible aujourd’hui\.$/)
  assert.equal(scriptWrittenText(undefined), 'Script écrit par l’IA : relis-le et modifie-le si besoin.')
  assert.deepEqual(['pending', 'saving', 'saved', 'error', 'x'].map(scriptStateText), ['Modifié', 'Enregistrement…', 'Enregistré', 'Non enregistré', ''])
  for (const c of ['episode_empty', 'duration_not_allowed', 'moderation', 'refused', 'daily_limit', 'daily_failures', 'busy', 'script_too_long', 'unavailable', 'provider', 'unreachable']) {
    typo(scriptErrorText(new ApiError(400, { error: c })))
  }
})

test('annonce du lancement : débité, et seulement ce qui manquait à la relance', () => {
  assert.equal(launchedText({ mode: 'fresh', cost: 216.2, n: 1 }), 'Génération de l’épisode 1 lancée. 216,2 cauris débités. Compte plusieurs minutes par clip ; la vidéo arrivera ici et dans Mes générations.')
  assert.match(launchedText({ mode: 'resume', cost: 108, n: 2 }), /^Relance de l’épisode 2 lancée\. 108 cauris débités \(seulement ce qui manquait\)\./)
  assert.match(launchedText({ mode: 'resume', cost: 0, n: 2 }), /^Relance de l’épisode 2 lancée\. Compte/)
})

test('vidéo prête au format d’un fichier de la bibliothèque (téléchargement, partage)', () => {
  const e = { id: 'ep1', status: 'ready', run, video: { url: 'https://r2/v.mp4', key: 'k', jobId: 'job-9' }, updatedAt: 5 }
  assert.deepEqual(videoAsset(e, 'Feu Ami · Épisode 1.mp4'), {
    id: 'job-9:0', remoteId: 'job-9:0', kind: 'video', source: 'generated', name: 'Feu Ami · Épisode 1.mp4', url: 'https://r2/v.mp4', contentType: 'video/mp4',
    createdAt: 5, starred: false, origin: null, secs: 60,
  })
  assert.equal(videoAsset({ ...e, video: { url: 'u' } }, 'n').id, 'episode-ep1')
  assert.equal(videoAsset({ ...e, status: 'busy' }, 'n'), null)
  assert.equal(videoAsset(null, 'n'), null)
})

test('identifiants de demande : les mêmes réglages réutilisent la demande tant qu’elle n’est pas acceptée', () => {
  let k = 0
  const ids = requestIds(() => `ep-test-${++k}`)
  const a = ids.take({ id: 'p', ep: 'ep1', model: 'happy-wan', resolution: '720p', expectedCost: 216.2 })
  assert.equal(ids.take({ id: 'p', ep: 'ep1', model: 'happy-wan', resolution: '720p', expectedCost: 216.2 }), a)
  const b = ids.take({ id: 'p', ep: 'ep1', model: 'happy-wan', resolution: '480p', expectedCost: 100 })
  assert.notEqual(b, a)
  ids.settle()
  assert.notEqual(ids.take({ id: 'p', ep: 'ep1', model: 'happy-wan', resolution: '480p', expectedCost: 100 }), b)
  // Forme acceptée par l'API (8 à 80 caractères [A-Za-z0-9_.-]).
  for (let i = 0; i < 5; i++) assert.match(randomRequestId(), /^[\w.-]{8,80}$/)
})

test('divers : relecture régulière, champs du script, index des épisodes', () => {
  assert.equal(pollEvery(false), 15_000)
  assert.equal(pollEvery(true), 60_000)
  assert.deepEqual(scriptFields({ id: 'ep1', status: 'idle', script: 'x', scriptAt: 2, updatedAt: 3 }), { script: 'x', scriptAt: 2, updatedAt: 3 })
  assert.deepEqual(scriptFields(null), { script: '', scriptAt: null, updatedAt: null })
  assert.deepEqual(Object.keys(byId([{ id: 'a' }, { id: 'b' }, {}, null])), ['a', 'b'])
  assert.deepEqual(byId(undefined), {})
})

/* Vidéo faceless (kind 'faceless') : le moteur des épisodes, « la vidéo » à l'écran ------------------------------------------ */

const faceless = (format = {}) => normalizeFaceless({ format: { ratio: '16:9', episodes: 20, minutes: 8, ...format } })

test('faceless : durées 3, 5 et 8 min (10 min « bientôt »), devis local de 8 min (Happy Wan 480p : 863,7 ; 720p : 1 727,7)', () => {
  assert.deepEqual(durationChoices('faceless').map((d) => [d.id, d.seconds, d.allowed]), [[3, 180, true], [5, 300, true], [8, 480, true], [10, 600, false]])
  assert.equal(allowedText('faceless'), '3, 5 ou 8\u00a0min')
  assert.equal(allowedText('podcast'), '3 ou 5\u00a0min') // inchangé
  const models = episodeModels(null, 'faceless')
  const happy = models.find((m) => m.id === 'happy-wan')
  assert.equal(happy.defaultResolution, '480p')
  assert.deepEqual(episodeChoice({ models }), { model: happy, resolution: '480p' })
  const ok = episodeQuote({ kind: 'faceless', data: faceless(), model: happy, resolution: '480p' })
  assert.deepEqual([ok.cost, ok.parts, ok.merges, ok.ok, ok.error, ok.seconds, ok.local], [863.7, 11, 2, true, null, 480, true])
  assert.equal(splitText(ok), '11 clips de 43 à 44\u00a0s, assemblés automatiquement')
  const hd = episodeQuote({ kind: 'faceless', data: faceless(), model: happy, resolution: '720p' })
  assert.deepEqual([hd.cost, hd.ok, hd.error], [1727.7, true, null])
  assert.equal(episodeQuote({ kind: 'faceless', data: faceless({ minutes: 10 }), model: happy, resolution: '480p' }).error, 'duration_not_allowed')
  for (const minutes of [3, 5]) assert.equal(episodeQuote({ kind: 'faceless', data: faceless({ minutes }), model: happy, resolution: '480p' }).ok, true, `${minutes} min`)
  // Devis du serveur pour la même durée : le sien.
  const view = { seconds: 480, quotes: { 'happy-wan': { '480p': { cost: 863.7, parts: 11, merges: 2, ok: true } } } }
  assert.equal(episodeQuote({ view, kind: 'faceless', data: faceless(), model: happy, resolution: '480p' }).local, false)
})

test('faceless : messages du devis et des refus en « vidéo » ; podcast et série inchangés', () => {
  assert.equal(quoteErrorText('duration_not_allowed', { kind: 'faceless' }), 'Pour l’instant, une vidéo se génère en 3, 5 ou 8\u00a0min\u00a0: choisis l’une de ces durées.')
  assert.equal(quoteErrorText('too_expensive', { kind: 'faceless', quote: { cost: 1727.7 }, limits: { cost: 1100 } }),
    'Cette vidéo coûterait 1\u202f727,7 cauris, au-delà du plafond de 1\u202f100 cauris par vidéo\u00a0: choisis une résolution plus basse, une durée plus courte ou un autre modèle.')
  assert.equal(quoteErrorText('constructor', { kind: 'faceless' }), 'Cette vidéo ne peut pas être générée avec ces réglages.')
  assert.equal(quoteErrorText('constructor'), 'Cet épisode ne peut pas être généré avec ces réglages.')
  assert.match(quoteErrorText('too_expensive', { kind: 'podcast', quote: { cost: 1300 } }), /^Cet épisode coûterait .* par épisode/)
  assert.match(episodeErrorText(new ApiError(400, { error: 'too_expensive', max: 1100, cost: 1727.7 }), { kind: 'faceless' }), /^Cette vidéo coûterait 1\u202f727,7 cauris, au-delà du plafond de 1\u202f100 cauris par vidéo/)
  assert.equal(episodeErrorText(new ApiError(409, { error: 'running' }), { kind: 'faceless' }), 'Une génération de cette vidéo est déjà en cours.')
  assert.equal(episodeErrorText(new ApiError(409, { error: 'already_ready' }), { kind: 'faceless' }), 'Cette vidéo est déjà prête.')
  assert.equal(episodeErrorText(new ApiError(409, { error: 'already_ready' }), { kind: 'drama' }), 'Cet épisode est déjà prêt.')
  assert.match(episodeErrorText(new ApiError(400, { error: 'duration_not_allowed' }), { kind: 'faceless' }), /3, 5 ou 8\u00a0min/)
  assert.equal(episodeErrorText(new ApiError(404, { error: 'episode_not_found' }), { kind: 'faceless' }), 'Cette vidéo n’est pas encore enregistrée. Attends un instant, puis réessaie.')
  assert.equal(episodeErrorText(new ApiError(404, { error: 'episode_not_found' })), 'Cet épisode n’est pas encore enregistré. Attends un instant, puis réessaie.')
  assert.equal(scriptErrorText(new ApiError(400, { error: 'episode_empty' }), { kind: 'faceless' }), 'Donne d’abord un titre ou un résumé à cette vidéo (« Modifier le titre et le résumé »).')
  assert.equal(scriptErrorText(new ApiError(422, { error: 'moderation' }), { kind: 'faceless' }), 'L’IA ne peut pas écrire ce script. Reformule le titre, le résumé, le concept, le déroulé ou la voix off, puis réessaie.')
  assert.equal(scriptErrorText(new ApiError(422, { error: 'refused' }), { kind: 'faceless' }), 'L’IA refuse d’écrire ce script. Reformule la vidéo, puis réessaie.')
  assert.equal(scriptErrorText(new ApiError(422, { error: 'refused' })), 'L’IA refuse d’écrire ce script. Reformule l’épisode, puis réessaie.')
  for (const c of ['running', 'too_expensive', 'already_ready', 'duration_not_allowed', 'episode_not_found']) typo(episodeErrorText(new ApiError(400, { error: c }), { kind: 'faceless' }))
  for (const c of ['episode_empty', 'moderation', 'refused', 'duration_not_allowed']) typo(scriptErrorText(new ApiError(400, { error: c }), { kind: 'faceless' }))
})

test('faceless : actions « Générer la vidéo N », montage, annonces, textes à l’écran ; podcast et série inchangés', () => {
  const base = { n: 3, kind: 'faceless', quote: { ...quoteOk, cost: 863.7, secs: [44], seconds: 480 }, choice, ratio: '16:9', script: 'Narrateur : En 1324…', balance: 2000 }
  assert.equal(episodeCta({ ...base, available: false }).label, 'Générer la vidéo 3')
  assert.deepEqual(episodeCta(base), { action: 'generate', label: 'Générer la vidéo 3', price: 863.7, disabled: false, fresh: false, expectedCost: 863.7, confirm: false })
  assert.equal(episodeCta({ ...base, episode: { status: 'busy', parts: [] } }).label, 'Génération de la vidéo 3…')
  const frun = { ...run, ratio: '16:9', seconds: 480 }
  assert.equal(episodeCta({ ...base, episode: { status: 'failed', run: frun, resume: { cost: 80 } } }).label, 'Relancer la vidéo 3')
  const ready = { status: 'ready', run: frun, video: { url: 'u' } }
  const regen = episodeCta({ ...base, episode: ready })
  assert.equal(regen.label, 'Régénérer la vidéo 3')
  assert.equal(episodeCta({ ...base, episode: ready, confirming: true }).label, 'Confirmer\u00a0: régénérer la vidéo 3')
  assert.equal(episodeCta({ ...base, episode: { status: 'failed', run: { ...frun, resolution: '480p' } }, confirming: true }).label, 'Confirmer\u00a0: refaire la vidéo 3')
  assert.equal(confirmText(regen, 3, 'faceless'), 'La vidéo actuelle reste dans Créations. Clique encore pour régénérer la vidéo 3 (863,7 cauris).')
  assert.equal(confirmText({ action: 'generate', price: 863.7 }, 3, 'faceless'),
    'Réglages différents de l’essai précédent\u00a0: toute la vidéo 3 sera refaite (863,7 cauris)\u00a0; les clips déjà payés restent dans Créations. Clique encore pour confirmer.')
  assert.equal(confirmText({ action: 'generate', price: 216.2 }, 2), 'Réglages différents de l’essai précédent\u00a0: tout l’épisode 2 sera refait (216,2 cauris)\u00a0; les clips déjà payés restent dans Créations. Clique encore pour confirmer.')
  // Montage.
  assert.deepEqual(montageCta({ n: 1, kind: 'faceless', episode: ready }), { action: 'download', label: 'Télécharger la vidéo 1', price: null, note: 'Assemblé' })
  assert.deepEqual(montageCta({ n: 1, kind: 'faceless' }), { action: 'units', label: 'Générer la vidéo 1 d’abord', price: null, note: 'Étape Vidéos' })
  assert.equal(montageCta({ n: 1, kind: 'faceless', available: false }).label, 'Monter la vidéo 1')
  assert.equal(montageCta({ n: 1, kind: 'faceless', episode: { status: 'busy', parts: [] } }).label, 'Génération de la vidéo 1…')
  // Annonces.
  assert.equal(launchedText({ mode: 'fresh', cost: 863.7, n: 1, kind: 'faceless' }), 'Génération de la vidéo 1 lancée. 863,7 cauris débités. Compte plusieurs minutes par clip\u00a0; la vidéo arrivera ici et dans Mes générations.')
  assert.equal(settledText(ready, 1, 'faceless'), 'Vidéo 1 prête\u00a0: elle est dans le lecteur et dans Mes générations.')
  assert.match(settledText({ status: 'failed', failure: 'merge_failed' }, 2, 'faceless'), /^La vidéo 2 n’a pas abouti\. L’assemblage des clips n’a pas abouti\./)
  assert.equal(settledText(ready, 1), 'Épisode 1 prêt\u00a0: il est dans le lecteur et dans Mes générations.')
  assert.match(settledText({ status: 'failed' }, 2), /^L’épisode 2 n’a pas abouti\./)
  // Textes à l'écran : nouveaux selon le `kind`, anciens gardés.
  assert.equal(staleText('faceless'), 'Le titre ou le résumé a changé depuis la génération\u00a0: régénère la vidéo pour suivre la nouvelle version.')
  assert.equal(staleText('drama'), STALE_TEXT)
  assert.match(montageText('faceless'), /^Les clips de la vidéo sont assemblés automatiquement/)
  assert.equal(montageText('podcast'), MONTAGE_TEXT)
  assert.equal(notWrittenText('faceless'), 'Vidéo pas encore écrite\u00a0: écris les vidéos, puis son script.')
  // Série écrite en partie : l'écriture refait toute la série, il n'y a pas de « suite » seule.
  assert.equal(notWrittenText('faceless', 6), 'Vidéo pas encore écrite\u00a0: réécris les vidéos (toute la série est réécrite), puis son script.')
  assert.equal(notWrittenText('drama', 6), NOT_WRITTEN_TEXT)
  assert.equal(notWrittenText('drama'), NOT_WRITTEN_TEXT)
  assert.equal(voicesNote('faceless'), 'Voix off générée par le modèle vidéo (son natif)\u00a0; le choix d’une voix ElevenLabs pour le narrateur arrive bientôt.')
  assert.equal(voicesNote('podcast'), VOICES_NOTE)
  assert.equal(episodeTodoText('faceless', 'le pèlerinage de 1324'), 'Vidéo pas encore écrite (idée\u00a0: le pèlerinage de 1324)\u00a0: écris les vidéos dans l’onglet Prompt, puis son script ici.')
  assert.equal(episodeTodoText('faceless'), 'Vidéo pas encore écrite\u00a0: écris les vidéos dans l’onglet Prompt, puis son script ici.')
  assert.equal(episodeTodoText('faceless', '', 6), 'Vidéo pas encore écrite\u00a0: réécris les vidéos dans l’onglet Prompt (toute la série est réécrite), puis son script ici.')
  assert.equal(episodeTodoText('podcast', '', 6), 'Épisode pas encore écrit\u00a0: écris la suite de la saison dans l’onglet Émission, puis son script ici.')
  assert.equal(stageMeta(ready, 'x', 'faceless'), '720p · 8\u00a0min · prête')
  assert.equal(stageMeta(ready, 'x'), '720p · 8\u00a0min · prêt')
  assert.deepEqual(unitOf('faceless'), { noun: 'vidéo', feminine: true })
  assert.deepEqual(unitOf('podcast'), { noun: 'épisode', feminine: false })
  assert.equal(episodeWords('drama').where, 'la Bible')
  assert.equal(episodeWords('podcast').where, 'l’onglet Émission')
  assert.equal(episodeWords('faceless').step, 'Étape Vidéos')
  for (const t of [staleText('faceless'), montageText('faceless'), notWrittenText('faceless'), voicesNote('faceless'), episodeTodoText('faceless', 'x')]) typo(t)
})

test('exports : une image (`still`, la miniature YouTube) garde sa taille et passe « bientôt »', () => {
  const items = [{ id: 'youtube', meta: '1920 × 1080' }, { id: 'shorts', meta: '9:16' }, { id: 'thumb', meta: '1280 × 720', still: true }]
  assert.deepEqual(realExports(items, { resolution: '480p', ratio: '16:9' }).map((x) => [x.id, x.meta, x.hint]), [
    ['youtube', '854 × 480', undefined], ['shorts', '9:16', SOON], ['thumb', '1280 × 720', SOON],
  ])
})
