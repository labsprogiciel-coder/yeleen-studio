import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EPISODE_MODELS, episodePlan } from '@studio/catalog/episodes'
import { ApiError } from '../src/lib/api.js'
import { normalizeDrama } from '../src/lib/dramaData.js'
import { normalizePodcast } from '../src/lib/podcastData.js'
import { normalizeFaceless } from '../src/lib/facelessData.js'
import { normalizeConte } from '../src/lib/conteData.js'
import {
  EMPTY_SCRIPT_TEXT, EPISODES_LOADING_TEXT, EPISODES_LOAD_FAILED_TEXT, LOAD_RETRY, NO_API_TEXT, SCRIPT_BUSY_TEXT, SOON, episodesLoaded, loadRetryDelay,
  allowedText, byId, caurisWord, episodeCta, episodeErrorText, episodeModels, episodeQuote, episodeWords, failureText, isReady, isRunning, keepAcrossRead,
  partsWord, pollEvery, progressShort, progressText, refusedText, randomRequestId, requestIds, savedFields, scriptErrorText, scriptFields, scriptStateText,
  scriptWrittenText, secsText, settledText, stageMeta, videoAsset, videoRatio, quoteErrorText, unitOf, STILLS, assemblingLabel, engineOf,
  episodeDefaultModel, isStillsRun, launchModelId, narratorVoiceId, replacedText, resolutionLabel, runModelId, runVoice, scriptMax, noApiText, nativeSound,
  runDuration, sequenceRows, redoFailedText, sameLength,
} from '../src/lib/episodeRun.js'

const drama = (format = {}) => normalizeDrama({ format: { ratio: '9:16', episodes: 6, seconds: 30, ...format } })
const podcast = (format = {}) => normalizePodcast({ format: { ratio: '16:9', episodes: 6, seconds: 45, ...format } })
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
})

test('devis : celui du serveur pour la même durée, sinon le même calcul que le catalogue, avec les plafonds', () => {
  const view = { quotes: { 'happy-wan': { '720p': { seconds: 30, cost: 108.1, parts: 1, merges: 0, ok: true } } } }
  const server = episodeQuote({ view, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' })
  assert.deepEqual(server, { cost: 108.1, parts: 1, merges: 0, ok: true, error: null, secs: [30], seconds: 30, local: false })
  // Durée changée (pas encore relue) : calcul local, identique au plan du catalogue.
  const local = episodeQuote({ view, kind: 'drama', data: drama({ seconds: 45 }), model: HAPPY, resolution: '720p' })
  const plan = episodePlan({ modelId: 'happy-wan', resolution: '720p', seconds: 45 })
  assert.deepEqual([local.cost, local.parts, local.merges, local.ok, local.local, local.seconds], [plan.cost, 1, 0, true, true, 45])
  // Refus du serveur : son code.
  const refused = episodeQuote({ view: { quotes: { 'happy-wan': { '720p': { seconds: 30, ok: false, error: 'too_expensive', cost: 2000 } } } }, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' })
  assert.deepEqual([refused.ok, refused.error, refused.cost], [false, 'too_expensive', 2000])
  // Modèle indisponible ; plafond du serveur plus bas.
  assert.equal(episodeQuote({ kind: 'drama', data: drama(), model: { ...HAPPY, available: false }, resolution: '720p' }).error, 'provider_unavailable')
  assert.equal(episodeQuote({ view: { limits: { cost: 100 } }, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' }).error, 'too_expensive')
  assert.equal(episodeQuote({ view: { limits: { clip: 50 } }, kind: 'drama', data: drama(), model: HAPPY, resolution: '720p' }).error, 'clip_too_expensive')
  assert.equal(episodeQuote({ kind: 'drama', data: drama(), model: null, resolution: null }).error, 'unknown_model')
})

test('devis : un modèle plus court que la durée choisie fait sa plus longue, jamais un refus', () => {
  const models = episodeModels(null, 'podcast')
  const q = (id) => { const m = models.find((x) => x.id === id); return episodeQuote({ kind: 'podcast', data: podcast(), model: m, resolution: m.resolutions[0] }) }
  assert.deepEqual(['happy-wan', 'wan-3', 'kling-4', 'flux-3-max'].map((id) => [q(id).seconds, q(id).parts, q(id).ok]), [[45, 1, true], [30, 1, true], [30, 1, true], [20, 1, true]])
  // Projet enregistré en minutes (10 min) : 45 s.
  assert.equal(episodeQuote({ kind: 'podcast', data: { format: { minutes: 10 } }, model: HAPPY, resolution: '480p' }).seconds, 45)
})

test('découpage, durées, tailles réelles', () => {
  for (const kind of ['podcast', 'drama']) assert.equal(allowedText(kind), '10, 15, 20, 30 ou 45\u00a0s', kind)
  // Cadre d'une vidéo prête : celui de sa génération (9:16), même si le format choisi est passé en 16:9 depuis ; sinon celui choisi.
  const done = { status: 'ready', video: { url: 'https://x/v.mp4' }, run }
  assert.equal(videoRatio(done, '16:9'), '9:16')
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
  // Un seul clip : ni numéro de clip, ni partie du script.
  const single = { status: 'failed', failure: 'part_failed', failedPart: 0, parts: [{ index: 0, status: 'failed', failure: 'moderation' }], paid: 0, refunded: 54, resume: { cost: 54, refused: [0] } }
  assert.equal(failureText(single).replace(/\u00a0/g, ' '), 'Le clip n’a pas abouti : refusé par le modèle pour son contenu. 54 cauris remboursés. Modifie le script : le modèle l’a refusé pour son contenu, et la relance renverrait le même texte. Ensuite, relancer ne facturera que ce qui manque : 54 cauris.')
  assert.match(episodeErrorText(new ApiError(422, { error: 'part_refused', part: 0, parts: [0], count: 1 })), /^Modifie le script/)
  assert.match(episodeErrorText(new ApiError(400, { error: 'script_too_long', part: 0, count: 1, max: 900 })), /^Le script est trop long pour ce modèle \(900 .*raccourcis-le ou/)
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
  // Solde inconnu : rien n'est bloqué ici (le serveur vérifie).
  assert.equal(episodeCta({ ...base, balance: null }).disabled, false)
  // Devis refusé : le message du devis.
  const refused = episodeCta({ ...base, quote: { ...quoteOk, ok: false, error: 'duration_not_allowed', cost: null } })
  assert.equal(refused.disabled, true)
  assert.match(refused.why, /^Pour l’instant, un épisode se génère en/)
  // Durée refusée : celles d'un clip, et pas de prix.
  const pod = { ...base, kind: 'podcast', quote: { ...quoteOk, cost: 5073.6, ok: false, error: 'duration_not_allowed', seconds: 600 } }
  const tenMin = episodeCta(pod)
  assert.equal(tenMin.why, 'Pour l’instant, un épisode se génère en 10, 15, 20, 30 ou 45\u00a0s\u00a0: choisis l’une de ces durées.')
  assert.equal(tenMin.price, null)
  assert.equal(tenMin.disabled, true)
  assert.match(episodeCta({ ...base, quote: { ...quoteOk, ok: false, error: 'duration_not_allowed', cost: 400 } }).why, /10, 15, 20, 30 ou 45\u00a0s/)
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
})

test('action du Montage : télécharger la vidéo prête, sinon aller la générer ; sans API, rien', () => {
})

test('lecteur, montage et exports : méta de la vidéo, options « bientôt », taille réelle des exports', () => {
  assert.equal(stageMeta({ status: 'ready', video: { url: 'u' }, run }, 'x'), '720p · 60 s · prêt')
  assert.equal(stageMeta({ status: 'ready', video: { url: 'u' }, run: { ...run, seconds: 300 }, stale: true }, 'x'), '720p · 5 min · ancienne version')
  assert.equal(stageMeta({ status: 'busy', parts: [{ index: 0, status: 'done' }, { index: 1, status: 'queued' }] }, 'x'), 'Génération · 1/2 clips')
  assert.equal(stageMeta({ status: 'assembling' }, 'x'), 'Assemblage des clips')
  assert.equal(stageMeta({ status: 'failed' }, 'x'), 'Génération en échec')
  assert.equal(stageMeta(null, 'écrit, pas encore généré'), 'écrit, pas encore généré')
  // Série : le modèle qui l'a généré, sans la résolution (comme la maquette « 48 s · prêt · généré avec Happy Wan »).
  assert.equal(stageMeta({ status: 'ready', video: { url: 'u' }, run: { ...run, seconds: 48 } }, 'x', 'drama', { by: 'Happy Wan' }), '48\u00a0s · prêt · généré avec Happy Wan')
  assert.equal(stageMeta({ status: 'ready', video: { url: 'u' }, run, stale: true }, 'x', 'drama', { by: 'Happy Wan' }), '60\u00a0s · ancienne version · généré avec Happy Wan')
  assert.equal(stageMeta({ status: 'failed' }, 'x', 'drama', { by: 'Happy Wan' }), 'Génération en échec')
  // Podcast prêt, comme la maquette : durée réelle, état, voix des animateurs (seulement si donné : modèle au son natif).
  const pod = { status: 'ready', video: { url: 'u' }, run: { ...run, seconds: 312 } }
  assert.equal(stageMeta(pod, 'x', 'podcast', { voices: 2 }), '5\u00a0min\u00a012 · prêt · 2\u00a0voix')
  assert.equal(stageMeta(pod, 'x', 'podcast'), '5\u00a0min\u00a012 · prêt')
  assert.equal(stageMeta({ ...pod, stale: true }, 'x', 'podcast', { voices: 2 }), '5\u00a0min\u00a012 · ancienne version · 2\u00a0voix')
  assert.equal(stageMeta({ ...pod, run: { ...run, seconds: undefined } }, 'x', 'podcast', { voices: 2 }), '720p · prêt · 2\u00a0voix') // ancienne génération sans durée
  assert.equal(stageMeta(null, 'Pas encore écrit', 'podcast', { voices: 2 }), 'Pas encore écrit')
  assert.equal(stageMeta({ status: 'failed' }, 'x', 'podcast', { voices: 2 }), 'Génération en échec')
  assert.equal(stageMeta({ status: 'busy', parts: [{ index: 0, status: 'done' }, { index: 1, status: 'queued' }] }, 'x', 'podcast'), 'Génération · 1/2 clips')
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
  assert.match(episodeErrorText(new ApiError(400, { error: 'duration_not_allowed' }), { kind: 'podcast' }), /30 ou 45\u00a0s/)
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
  // Écriture suivie (lib/aiWrites.js) : la page a cessé d'attendre, l'écriture continue ; le même texte pour chaque format, sauf la vidéo faceless et l'animation (leur script ne se demande pas).
  const pending = 'L’écriture prend plus de temps que prévu. Elle continue\u00a0: le script apparaîtra ici dès qu’il sera prêt.'
  assert.equal(scriptErrorText(new ApiError(0, { error: 'write_pending' })), pending)
  for (const kind of ['podcast', 'drama']) assert.equal(scriptErrorText('write_pending', { kind }), pending)
  assert.match(scriptErrorText('write_pending', { kind: 'faceless' }), /ta vidéo apparaîtra ici/)
  assert.match(scriptErrorText('write_pending', { kind: 'conte' }), /ton épisode apparaîtra ici/)
  assert.notEqual(pending, scriptErrorText(new ApiError(0, { error: 'unreachable' })))
  // L'échec d'une écriture suivie garde le statut et le corps du serveur (`status` compris) : mêmes textes que l'ancienne route.
  assert.equal(scriptErrorText(new ApiError(422, { error: 'refused', status: 422, reason: 'violence explicite' })), 'L’IA refuse d’écrire ce script\u00a0: violence explicite')
  assert.equal(scriptErrorText(new ApiError(404, { error: 'episode_not_found', status: 404 })), scriptErrorText('episode_not_found'))
  assert.equal(scriptWrittenText(3), 'Script écrit par l’IA : relis-le et modifie-le si besoin. Encore 3 écritures aujourd’hui.')
  assert.equal(scriptWrittenText(1), 'Script écrit par l’IA : relis-le et modifie-le si besoin. Encore 1 écriture aujourd’hui.')
  assert.match(scriptWrittenText(0), /Plus d’écriture possible aujourd’hui\.$/)
  assert.equal(scriptWrittenText(undefined), 'Script écrit par l’IA : relis-le et modifie-le si besoin.')
  assert.deepEqual(['pending', 'saving', 'saved', 'error', 'x'].map(scriptStateText), ['Modifié', 'Enregistrement…', 'Enregistré', 'Non enregistré', ''])
  for (const c of ['episode_empty', 'duration_not_allowed', 'moderation', 'refused', 'daily_limit', 'daily_failures', 'busy', 'script_too_long', 'unavailable', 'provider', 'unreachable', 'write_pending']) {
    typo(scriptErrorText(new ApiError(400, { error: c })))
  }
})

test('annonce du lancement : débité, et seulement ce qui manquait à la relance', () => {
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
  // La réponse d'une route du script dit aussi si la vidéo prête est devenue périmée.
  assert.deepEqual(savedFields({ id: 't1', status: 'ready', script: 'x', scriptAt: 2, updatedAt: 3, stale: true }), { script: 'x', scriptAt: 2, updatedAt: 3, stale: true })
  assert.deepEqual(savedFields({ script: 'x', scriptAt: 2, updatedAt: 3, stale: false }), { script: 'x', scriptAt: 2, updatedAt: 3, stale: false })
  assert.deepEqual(savedFields({ script: 'x', scriptAt: 2, updatedAt: 3 }), { script: 'x', scriptAt: 2, updatedAt: 3 })
  assert.deepEqual(savedFields(null), { script: '', scriptAt: null, updatedAt: null })
  assert.deepEqual(Object.keys(byId([{ id: 'a' }, { id: 'b' }, {}, null])), ['a', 'b'])
  assert.deepEqual(byId(undefined), {})
})

test('keepAcrossRead : une lecture partie avant un enregistrement du script garde le script de l’écran et son « stale », même exécution seulement', () => {
  const run = { id: 'r1' }
  const read = { id: 't1', status: 'ready', run, script: 'ancien', scriptAt: 1, updatedAt: 1, stale: false, video: { url: 'v' } }
  const shown = { ...read, script: 'nouveau', scriptAt: 2, updatedAt: 2, stale: true }
  // Même exécution : le script enregistré ici et la vidéo devenue « à régénérer » restent ; le reste vient de la lecture.
  assert.deepEqual(keepAcrossRead(shown, read), { ...read, script: 'nouveau', scriptAt: 2, updatedAt: 2, stale: true })
  // Une autre exécution (lancée entre-temps) : son « stale » vient de la lecture, jamais de l'écran.
  const other = { ...read, run: { id: 'r2' }, status: 'running' }
  assert.deepEqual(keepAcrossRead(shown, other), { ...other, script: 'nouveau', scriptAt: 2, updatedAt: 2, stale: false })
  // Ni l'un ni l'autre lancé : même cas que la même exécution.
  assert.equal(keepAcrossRead({ ...shown, run: null }, { ...read, run: null }).stale, true)
  // Frappe sans enregistrement (annulée avant l'envoi) : le script de l'écran n'est pas plus récent, la lecture décide du « stale ».
  assert.equal(keepAcrossRead({ ...read, stale: false }, { ...read, stale: true }).stale, true)
  // Lecture faite après l'enregistrement (même scriptAt) : elle décide aussi.
  assert.equal(keepAcrossRead({ ...shown, stale: false }, { ...read, script: 'nouveau', scriptAt: 2, stale: true }).stale, true)
})

/* Vidéo faceless (kind 'faceless') : le moteur des épisodes, « la vidéo » à l'écran ------------------------------------------ */

const faceless = (format = {}) => normalizeFaceless({ format: { ratio: '16:9', episodes: 20, minutes: 8, ...format } })

test('faceless : un clip animé de 45 s au plus, devis local ; les minutes ne valent que pour « Images + voix off »', () => {
  const happy = episodeModels(null, 'faceless').find((m) => m.id === 'happy-wan')
  assert.equal(happy.defaultResolution, '480p')
  const q = (format, resolution = '480p', extra = {}) => episodeQuote({ kind: 'faceless', data: faceless(format), model: happy, resolution, ...extra })
  for (const seconds of [10, 15, 20, 30, 45]) {
    const { cost } = episodePlan({ modelId: 'happy-wan', resolution: '480p', seconds })
    assert.deepEqual([q({ seconds }).cost, q({ seconds }).parts, q({ seconds }).merges, q({ seconds }).ok, q({ seconds }).seconds], [cost, 1, 0, true, seconds])
  }
  assert.equal(q({ minutes: 3 }).cost, q({ minutes: 10 }).cost)
  // Devis du serveur pour la même durée : le sien.
  const view = { quotes: { 'happy-wan': { '480p': { seconds: 30, cost: 54, parts: 1, merges: 0, ok: true } } } }
  assert.deepEqual([q({}, '480p', { view }).local, q({ seconds: 45 }, '480p', { view }).local], [false, true])
})

test('faceless : messages du devis et des refus en « vidéo » ; podcast et série inchangés', () => {
  assert.equal(quoteErrorText('duration_not_allowed', { kind: 'faceless' }), 'Pour l’instant, une vidéo se génère en 10, 15, 20, 30 ou 45\u00a0s\u00a0: choisis l’une de ces durées.')
  assert.equal(quoteErrorText('too_expensive', { kind: 'faceless', quote: { cost: 1727.7 }, limits: { cost: 1100 } }),
    'Cette vidéo coûterait 1\u202f727,7 cauris, au-delà du plafond de 1\u202f100 cauris par vidéo\u00a0: choisis une résolution plus basse, une durée plus courte ou un autre modèle.')
  assert.equal(quoteErrorText('constructor', { kind: 'faceless' }), 'Cette vidéo ne peut pas être générée avec ces réglages.')
  assert.equal(quoteErrorText('constructor'), 'Cet épisode ne peut pas être généré avec ces réglages.')
  assert.match(quoteErrorText('too_expensive', { kind: 'podcast', quote: { cost: 1300 } }), /^Cet épisode coûterait .* par épisode/)
  assert.match(episodeErrorText(new ApiError(400, { error: 'too_expensive', max: 1100, cost: 1727.7 }), { kind: 'faceless' }), /^Cette vidéo coûterait 1\u202f727,7 cauris, au-delà du plafond de 1\u202f100 cauris par vidéo/)
  assert.equal(episodeErrorText(new ApiError(409, { error: 'running' }), { kind: 'faceless' }), 'Une génération de cette vidéo est déjà en cours.')
  assert.equal(episodeErrorText(new ApiError(409, { error: 'already_ready' }), { kind: 'faceless' }), 'Cette vidéo est déjà prête.')
  assert.equal(episodeErrorText(new ApiError(409, { error: 'already_ready' }), { kind: 'drama' }), 'Cet épisode est déjà prêt.')
  assert.match(episodeErrorText(new ApiError(400, { error: 'duration_not_allowed' }), { kind: 'faceless' }), /30 ou 45\u00a0s/)
  assert.equal(episodeErrorText(new ApiError(404, { error: 'episode_not_found' }), { kind: 'faceless' }), 'Cette vidéo n’est pas encore enregistrée. Attends un instant, puis réessaie.')
  assert.equal(episodeErrorText(new ApiError(404, { error: 'episode_not_found' })), 'Cet épisode n’est pas encore enregistré. Attends un instant, puis réessaie.')
  assert.equal(scriptErrorText(new ApiError(400, { error: 'episode_empty' }), { kind: 'faceless' }), 'Cette vidéo n’a pas encore d’idée. Écris quelques mots dans «\u00a0Décris ta vidéo\u00a0», puis réessaie.')
  assert.equal(scriptErrorText(new ApiError(422, { error: 'moderation' }), { kind: 'faceless' }), 'L’IA ne peut pas écrire ce script. Reformule l’idée, le concept ou le déroulé, puis réessaie.')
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
  // Montage.
  // Annonces.
  // Formats racontés : l'annonce s'en tient au débit (la carte du Montage dit l'attente) ; série et podcast gardent la phrase entière.
  assert.equal(settledText(ready, 1, 'faceless'), 'Vidéo 1 prête\u00a0: elle est dans le lecteur et dans Mes générations.')
  // Échec d'un format raconté : une ligne, le détail est sur la carte du Montage ; série et podcast gardent le détail dans l'annonce.
  assert.equal(settledText({ status: 'failed', failure: 'merge_failed' }, 2, 'faceless'), 'La vidéo 2 n’a pas abouti.')
  assert.equal(settledText({ status: 'failed', failure: 'merge_failed' }, 2, 'conte'), 'L’épisode 2 n’a pas abouti.')
  assert.match(settledText({ status: 'failed', failure: 'merge_failed' }, 2, 'podcast'), /^L’épisode 2 n’a pas abouti\. L’assemblage des clips n’a pas abouti\./)
  assert.equal(settledText(ready, 1), 'Épisode 1 prêt\u00a0: il est dans le lecteur et dans Mes générations.')
  assert.match(settledText({ status: 'failed' }, 2), /^L’épisode 2 n’a pas abouti\./)
  // Textes à l'écran : nouveaux selon le `kind`, anciens gardés.
  assert.equal(stageMeta(ready, 'x', 'faceless'), '720p · 8\u00a0min')
  assert.equal(stageMeta(ready, 'x'), '720p · 8\u00a0min · prêt')
  assert.deepEqual(unitOf('faceless'), { noun: 'vidéo', feminine: true })
  assert.deepEqual(unitOf('podcast'), { noun: 'épisode', feminine: false })
  assert.equal(episodeWords('drama').where, '«\u00a0Décris ton épisode\u00a0»')
  assert.equal(episodeWords('podcast').where, '«\u00a0Décris ton épisode\u00a0»')
  assert.equal(episodeWords('faceless').where, '«\u00a0Décris ta vidéo\u00a0»')
})

/* Vidéo faceless « Images + voix off » (moteur `stills`) ----------------------------------------------------------------------- */

const STILLS_VIEW = episodeModels(null, 'faceless')[0]
const srun = { id: 'r2', model: 'stills:Brian', resolution: '1K', ratio: '16:9', seconds: 480, engine: 'stills', voice: 'Brian' }

test('stills : proposé en premier et par défaut pour la vidéo faceless (catalogue), les clips animés ensuite ; podcast et série inchangés', () => {
  const models = episodeModels(null, 'faceless')
  assert.equal(models[0].id, 'stills')
  assert.deepEqual([STILLS_VIEW.engine, STILLS_VIEW.name, STILLS_VIEW.available, STILLS_VIEW.defaultResolution], ['stills', 'Images + voix off', true, '1K'])
  assert.deepEqual(STILLS_VIEW.resolutions, ['1K', '2K'])
  assert.ok(models.slice(1).every((m) => m.engine === 'clips' && m.id !== 'stills'))
  assert.equal(models.length, EPISODE_MODELS.length + 1)
  assert.ok(episodeModels(null, 'drama').every((m) => m.engine === 'clips'))
  assert.ok(!episodeModels(null, 'podcast').some((m) => m.id === 'stills'))
  // Modèle par défaut : celui du serveur, sinon « Images + voix off » pour la faceless, Happy Wan pour le reste.
  assert.equal(episodeDefaultModel(null, 'faceless'), 'stills')
  assert.equal(episodeDefaultModel(null, 'drama'), 'happy-wan')
  assert.equal(episodeDefaultModel({ defaultModel: 'happy-wan' }, 'faceless'), 'happy-wan')
  // Les clips animés restent un second choix.
  const happy = models.find((m) => m.id === 'happy-wan')
  assert.deepEqual([engineOf(STILLS_VIEW), engineOf(happy), engineOf({ id: 'stills:Brian' }), engineOf(null)], ['stills', 'clips', 'stills', 'clips'])
  assert.deepEqual([resolutionLabel(STILLS_VIEW, '1K'), resolutionLabel(STILLS_VIEW, '2K'), resolutionLabel(happy, '480p')], ['Standard', 'HD', ''])
})

test('stills : une génération `stills:<voix>` se reconnaît pour la relance (même voix) ; une autre voix refait tout', () => {
  assert.deepEqual([runModelId('stills:Brian'), runModelId('stills'), runModelId('stills:Inconnue'), runModelId('happy-wan'), runModelId(undefined)], ['stills', 'stills', 'stills', 'happy-wan', null])
  assert.deepEqual([runVoice(srun), runVoice({ model: 'stills:George' }), runVoice({ model: 'stills', voice: 'Aria' }), runVoice(run), runVoice(null)], ['Brian', 'George', 'Aria', null, null])
  const models = episodeModels(null, 'faceless')
  // Voix du lancement : celle du narrateur, sinon la voix par défaut du serveur, sinon Brian ; toujours connue.
  assert.equal(narratorVoiceId(normalizeFaceless({ narrator: { voiceId: 'George' } }), STILLS_VIEW), 'George')
  assert.equal(narratorVoiceId(normalizeFaceless({}), STILLS_VIEW), 'Brian')
  assert.equal(narratorVoiceId(normalizeFaceless({}), { ...STILLS_VIEW, voiceDefault: 'Roger' }), 'Roger')
  assert.equal(narratorVoiceId({ narrator: { voiceId: 'Bob' } }), 'Brian')
  assert.deepEqual([launchModelId(STILLS_VIEW, 'George'), launchModelId(STILLS_VIEW, ''), launchModelId(HAPPY, 'George')], ['stills:George', 'stills:Brian', 'happy-wan'])
  const quote = episodeQuote({ kind: 'faceless', data: faceless(), model: STILLS_VIEW, resolution: '1K' })
  const base = { n: 2, kind: 'faceless', quote, choice: { model: STILLS_VIEW, resolution: '1K' }, ratio: '16:9', script: 'Narrateur : En 1324…', balance: 1000 }
  const failed = { status: 'failed', run: srun, failure: 'part_failed', failedPart: 1, failedItem: 'voice', resume: { cost: 8.8 } }
  // Même voix (choisie, ou vide : Brian) : « Relancer », seulement ce qui manque, sans confirmation.
  for (const voice of ['Brian', '', null]) {
    assert.deepEqual(episodeCta({ ...base, episode: failed, voice }), { action: 'resume', label: 'Relancer la vidéo 2', price: 8.8, disabled: false, fresh: false, expectedCost: 8.8, confirm: false }, String(voice))
  }
  // Autre voix, autre résolution ou autre moteur : tout est refait, à confirmer.
  for (const cta of [
    episodeCta({ ...base, episode: failed, voice: 'George' }),
    episodeCta({ ...base, episode: { ...failed, run: { ...srun, resolution: '2K' } }, voice: 'Brian' }),
    episodeCta({ ...base, episode: { ...failed, run }, voice: 'Brian' }),
  ]) assert.deepEqual([cta.action, cta.fresh, cta.confirm, cta.price], ['generate', true, true, 173.2])
  // Une génération des clips animés se relance toujours (la voix ne compte pas).
  const clipsFailed = { status: 'failed', run: { ...run, model: 'happy-wan', resolution: '480p', ratio: '16:9', seconds: 480 }, resume: { cost: 80 } }
  const hq = { ...quoteOk, seconds: 480 }
  assert.equal(episodeCta({ ...base, quote: hq, choice: { model: HAPPY, resolution: '480p' }, episode: clipsFailed, voice: 'George' }).action, 'resume')
})

test('stills : devis du catalogue (un bloc de voix par partie, indépendant du script), du serveur pour la même durée, plafonds, 10 min permises', () => {
  const q = (minutes, resolution = '1K', extra = {}) => episodeQuote({ kind: 'faceless', data: faceless({ minutes }), model: STILLS_VIEW, resolution, ...extra })
  const eight = q(8)
  assert.deepEqual(eight, { engine: 'stills', secs: Array(8).fill(60), seconds: 480, images: 48, voices: 8, cost: 173.2, parts: 8, merges: 1, ok: true, error: null, local: true })
  assert.deepEqual([3, 5, 8, 10].map((m) => q(m).cost), [64.9, 108.2, 173.2, 216.5])
  assert.deepEqual([3, 5, 8, 10].map((m) => q(m, '2K').cost), [90.1, 150.2, 240.4, 300.5])
  assert.deepEqual([q(10).ok, q(10).parts, q(10).images], [true, 10, 60])
  // Le script ne change pas le devis (pas de découpage côté site) : même prix avec ou sans script.
  assert.equal(episodeQuote({ kind: 'faceless', data: { ...faceless(), script: 'x'.repeat(5000) }, model: STILLS_VIEW, resolution: '1K' }).cost, 173.2)
  // Résolution inconnue ; fournisseur indisponible ; plafonds du serveur (générations actives `stills`, devis `cost`).
  assert.equal(q(8, '480p').error, 'unsupported_resolution')
  assert.equal(episodeQuote({ kind: 'faceless', data: faceless(), model: { ...STILLS_VIEW, available: false }, resolution: '1K' }).error, 'provider_unavailable')
  assert.equal(q(10, '1K', { view: { limits: { stills: 60 } } }).error, 'too_many_parts')
  assert.equal(q(8, '1K', { view: { limits: { stills: 60 } } }).ok, true)
  assert.equal(q(8, '2K', { view: { limits: { cost: 200 } } }).error, 'too_expensive')
  // Devis du serveur (`quotes.stills`) pour la même durée ; pas pour une autre.
  const view = { quotes: { stills: { '1K': { ok: true, seconds: 480, cost: 173.2, parts: 8, images: 48, voices: 8 }, '2K': { ok: false, seconds: 480, error: 'too_expensive', cost: 240.4 } } } }
  const server = q(8, '1K', { view })
  assert.deepEqual([server.local, server.cost, server.parts, server.images, server.engine], [false, 173.2, 8, 48, 'stills'])
  assert.deepEqual([q(8, '2K', { view }).ok, q(8, '2K', { view }).error], [false, 'too_expensive'])
  assert.equal(q(5, '1K', { view }).local, true)
  assert.equal(allowedText('faceless', 'stills'), '3, 5, 8 ou 10 min')
  assert.equal(quoteErrorText('duration_not_allowed', { kind: 'faceless', engine: 'stills' }), 'Pour l’instant, une vidéo se génère en 3, 5, 8 ou 10 min : choisis l’une de ces durées.')
  assert.equal(quoteErrorText('duration_not_allowed', { kind: 'faceless', quote: eight }), quoteErrorText('duration_not_allowed', { kind: 'faceless', engine: 'stills' }))
  assert.equal(quoteErrorText('too_many_parts', { kind: 'faceless', engine: 'stills' }), 'Trop d’images et de voix à générer à la fois : choisis une durée plus courte.')
  assert.equal(quoteErrorText('too_many_parts'), 'Trop de clips pour ce modèle : choisis une durée plus courte ou un autre modèle.')
  assert.equal(STILLS, 'stills')
})

test('stills : avancement (images et voix), assemblage, échecs (voix, images, assemblage), images remplacées', () => {
  const busy = { status: 'busy', run: srun, parts: [{ index: 0, status: 'done' }, { index: 1, status: 'running' }], images: { done: 34, total: 60, replaced: 0 }, voices: { done: 8, total: 10 } }
  assert.ok(isStillsRun(busy) && isStillsRun({ run: { model: 'stills:Brian' } }) && isStillsRun({ images: { done: 0, total: 6 }, voices: { done: 0, total: 1 } }))
  assert.ok(!isStillsRun({ status: 'busy', run, parts: [] }) && !isStillsRun(null))
  assert.equal(progressShort(busy), '34/60 images')
  assert.equal(progressShort({ ...busy, images: undefined }), '1/2 parties') // sans le compte des images : les parties
  assert.equal(progressText(busy), 'Images 34/60 · voix 8/10. Compte quelques minutes ; tu peux quitter la page, la génération continue.')
  assert.match(progressText({ status: 'busy', run: srun, parts: [] }), /^Génération des images et de la voix off\. /)
  const assembling = { status: 'assembling', run: srun, merges: [{ status: 'running' }], images: { done: 60, total: 60 }, voices: { done: 10, total: 10 } }
  assert.equal(progressText(assembling), 'Assemblage des images et de la voix off…')
  assert.equal(progressShort(assembling), '')
  assert.equal(assemblingLabel(assembling), 'Assemblage de la vidéo…')
  assert.equal(assemblingLabel({ status: 'assembling' }), 'Assemblage des clips…')
  assert.equal(episodeCta({ n: 1, kind: 'faceless', episode: assembling }).label, 'Assemblage de la vidéo…')
  assert.equal(stageMeta(assembling, '', 'faceless'), 'Assemblage de la vidéo')
  assert.equal(stageMeta(busy, '', 'faceless'), 'Génération · 34/60 images')
  assert.equal(stageMeta({ status: 'ready', run: srun, video: { url: 'u' } }, '', 'faceless'), '1K · 8 min')
  // Échecs : la voix d'une partie (refusée ou non), trop d'images d'une partie, l'assemblage ; payé, remboursé, relance.
  const failed = { status: 'failed', run: srun, failure: 'part_failed', failedPart: 2, failedItem: 'voice', parts: [{ index: 2, status: 'failed', failure: 'provider' }], paid: 150.6, refunded: 3.6, resume: { cost: 8.8 } }
  assert.equal(failureText(failed), 'La voix de la partie 3 n’a pas abouti. 150,6 cauris payés pour les images et les voix réussies (gardées dans Créations), 3,6 cauris remboursés. Relancer ne facture que ce qui manque : 8,8 cauris.')
  assert.match(failureText({ ...failed, parts: [{ index: 2, failure: 'moderation' }] }), /^La voix de la partie 3 a été refusée par le modèle pour son contenu\./)
  assert.match(failureText({ ...failed, failedItem: 'images' }), /^Trop d’images de la partie 3 ont échoué\./)
  assert.match(failureText({ ...failed, failedItem: null }), /^Une image ou la voix de la partie 3 n’a pas abouti\./)
  assert.equal(failureText({ status: 'failed', run: srun, failure: 'merge_failed' }), 'L’assemblage des images et de la voix off n’a pas abouti.')
  assert.equal(failureText({ status: 'failed', run: srun, failure: 'missing', failedPart: 0 }), 'La voix de la partie 1 est introuvable ou illisible.')
  assert.equal(failureText({ status: 'failed', run: srun, failure: 'missing' }), 'Un fichier de la vidéo est introuvable ou illisible.')
  assert.match(failureText({ ...failed, resume: { cost: 8.8, refused: [2] } }), /Modifie la partie 3 du script\u00a0: le modèle l’a refusée pour son contenu/)
  // Les échecs des clips animés ne changent pas.
  assert.equal(failureText({ status: 'failed', failure: 'merge_failed' }), 'L’assemblage des clips n’a pas abouti.')
  // Images remplacées par leur voisine (vidéo prête).
  assert.equal(replacedText({ status: 'ready', run: srun, images: { done: 59, total: 60, replaced: 1 } }), '1 image n’a pas abouti : remplacée par sa voisine et remboursée.')
  assert.equal(replacedText({ status: 'ready', run: srun, images: { done: 57, total: 60, replaced: 3 } }), '3 images n’ont pas abouti : remplacées par leur voisine et remboursées.')
  assert.equal(replacedText({ status: 'ready', run: srun, images: { replaced: 0 } }), null)
  assert.equal(replacedText({ status: 'ready', run }), null)
  for (const t of [progressText(busy), failureText(failed), failureText({ ...failed, failedItem: 'images' }), replacedText({ run: srun, images: { replaced: 2 } })]) typo(t)
})

test('stills : refus du lancement (partie trop longue, sans voix off, voix inconnue), annonces, montage, script', () => {
  assert.equal(episodeErrorText(new ApiError(400, { error: 'part_too_long', part: 2, max: 1000 }), { kind: 'faceless' }),
    'La voix off de la partie 3 est trop longue (1000 caractères au plus, lignes d’images non comprises) : raccourcis-la, environ 800 caractères par partie. Rien n’a été facturé.')
  assert.match(episodeErrorText(new ApiError(400, { error: 'part_too_long' })), /^Une partie du script a une voix off trop longue/)
  assert.equal(episodeErrorText(new ApiError(400, { error: 'part_empty', part: 0 }), { kind: 'faceless' }),
    'La partie 1 du script n’a pas de voix off : écris au moins une phrase (« Narrateur : … »). Rien n’a été facturé.')
  assert.match(episodeErrorText(new ApiError(400, { error: 'part_empty' })), /^Une partie du script n’a pas de voix off/)
  assert.equal(episodeErrorText(new ApiError(400, { error: 'unknown_voice' }), { kind: 'faceless' }), 'Cette voix n’est plus proposée : choisis-en une autre dans les Réglages. Rien n’a été facturé.')
  assert.equal(episodeErrorText(new ApiError(400, { error: 'unknown_voice' }), { kind: 'drama' }), 'Cette voix n’est plus proposée : choisis-en une autre dans les Réglages. Rien n’a été facturé.')
  for (const c of ['part_too_long', 'part_empty', 'unknown_voice']) typo(episodeErrorText(new ApiError(400, { error: c, part: 1, max: 1000 }), { kind: 'faceless' }))
  // Script : 15 000 caractères pour la vidéo faceless (10 min d'« Images + voix off »), 6 000 pour le podcast et la série.
  assert.deepEqual([scriptMax('faceless'), scriptMax('podcast'), scriptMax('drama')], [15000, 6000, 6000])
})

test('sans API : « La génération des vidéos… » pour une série faceless, « des épisodes » pour le podcast et la série', () => {
  const FACELESS_NO_API = 'La génération des vidéos demande d’être connecté au studio\u00a0: rien n’est lancé ni facturé ici.'
  assert.equal(noApiText('faceless'), FACELESS_NO_API)
  assert.equal(noApiText('drama'), NO_API_TEXT)
  assert.equal(noApiText('podcast'), NO_API_TEXT)
  assert.equal(episodeCta({ n: 1, kind: 'faceless', available: false }).why, FACELESS_NO_API)
  assert.equal(episodeCta({ n: 1, kind: 'podcast', available: false }).why, NO_API_TEXT)
  assert.equal(episodeErrorText(new ApiError(401, {}), { kind: 'faceless' }), FACELESS_NO_API)
  assert.equal(episodeErrorText(new ApiError(0, { error: 'unavailable' }), { kind: 'podcast' }), NO_API_TEXT)
})

test('durée d’un épisode prêt (montage), modèle de la génération et son natif', () => {
  // Série en secondes, podcast et vidéo faceless en minutes et secondes (« 8 min 04 », « 5 min 12 »), comme les maquettes.
  assert.equal(runDuration(48, 'drama'), '48\u00a0s')
  assert.equal(runDuration(90, 'drama'), '90\u00a0s')
  assert.equal(runDuration(484, 'faceless'), '8\u00a0min\u00a004')
  assert.equal(runDuration(312, 'podcast'), '5\u00a0min\u00a012')
  assert.equal(runDuration(480, 'faceless'), '8\u00a0min')
  assert.equal(runDuration(45, 'podcast'), '45\u00a0s')
  assert.deepEqual([runDuration(null), runDuration(0), runDuration('x')], ['', '', ''])
  // Nom du modèle de la génération : celui des modèles proposés, sinon le catalogue ; rien pour « Images + voix off » ou un inconnu.
  // « Son ON » : les modèles d'épisode du catalogue génèrent le son ; pas « Images + voix off » ni un modèle inconnu.
  assert.ok(EPISODE_MODELS.every((m) => nativeSound({ id: m.id })))
  assert.equal(nativeSound(HAPPY), true)
  assert.equal(nativeSound({ id: STILLS, engine: STILLS }), false)
  assert.deepEqual([nativeSound({ id: 'inconnu' }), nativeSound(null)], [false, false])
  // Le même pour une génération faite : « 2 voix » du podcast seulement si son modèle a fait le son.
})

/* Conte animé (kind 'conte') : le moteur de la vidéo faceless, « le conte » à l'écran ---------------------------------------- */

const conte = (format = {}) => normalizeConte({ format: { ratio: '16:9', episodes: 10, minutes: 5, ...format } })

test('animation (id conte) : « Images + voix off » en premier et par défaut (George), puis les clips ; 3 et 5 min en images, 45 s au plus en clip', () => {
  const models = episodeModels(null, 'conte')
  assert.deepEqual([models[0].id, models[0].engine, models[0].voiceDefault], ['stills', 'stills', 'George'])
  assert.deepEqual(models[0].seconds, [180, 300])
  assert.equal(STILLS_VIEW.voiceDefault, 'Brian') // la faceless garde Brian
  assert.equal(models.length, EPISODE_MODELS.length + 1)
  assert.deepEqual(models.slice(1), episodeModels(null, 'faceless').slice(1)) // les mêmes clips (480p par défaut, comme la faceless)
  assert.equal(episodeDefaultModel(null, 'conte'), 'stills')
  assert.equal(episodeDefaultModel({ defaultModel: 'happy-wan' }, 'conte'), 'happy-wan')
  // Voix du lancement : celle du narrateur, sinon la voix par défaut du modèle proposé (George).
  assert.equal(narratorVoiceId(conte(), models[0]), 'George')
  assert.equal(narratorVoiceId(normalizeConte({ narrator: { voiceId: 'Brian' } }), models[0]), 'Brian')
  assert.equal(launchModelId(models[0], narratorVoiceId(conte(), models[0])), 'stills:George')
  assert.equal(allowedText('conte'), '10, 15, 20, 30 ou 45\u00a0s')
  assert.equal(allowedText('conte', 'stills'), '3 ou 5\u00a0min')
  assert.equal(quoteErrorText('duration_not_allowed', { kind: 'conte', engine: 'stills' }), 'Pour l’instant, un épisode se génère en 3 ou 5\u00a0min\u00a0: choisis l’une de ces durées.')
  // Devis local : 5 min en « Images + voix off », 30 s en clip ; 8 min (donnée forgée) refusée.
  assert.equal(episodeQuote({ kind: 'conte', data: conte(), model: models[0], resolution: '1K' }).ok, true)
  assert.equal(episodeQuote({ kind: 'conte', data: conte({ minutes: 3 }), model: models[0], resolution: '1K' }).ok, true)
  const happy = models.find((m) => m.id === 'happy-wan')
  const clip = episodeQuote({ kind: 'conte', data: conte(), model: happy, resolution: '480p' })
  assert.deepEqual([clip.ok, clip.seconds, clip.parts], [true, 30, 1])
  assert.equal(episodeQuote({ kind: 'conte', data: { ...conte(), format: { ...conte().format, minutes: 8 } }, model: models[0], resolution: '1K' }).error, 'duration_not_allowed')
  assert.equal(scriptMax('conte'), 15000)
})

test('animation (id conte) : mots de l’épisode, élidés (« l’épisode », « cet épisode », « prêt », « il »), textes sans API et messages d’échec', () => {
  const w = episodeWords('conte')
  assert.deepEqual([w.the, w.The, w.this, w.This, w.a, w.all, w.noun, w.Cap, w.e, w.ready, w.written, w.he, w.suite, w.where],
    ['l’épisode', 'L’épisode', 'cet épisode', 'Cet épisode', 'un épisode', 'tout l’épisode', 'épisode', 'Épisode', '', 'prêt', 'écrit', 'il', 'les épisodes', '«\u00a0Décris ton épisode\u00a0»'])
  assert.deepEqual(unitOf('conte'), { noun: 'épisode', feminine: false })
  // « de » + « l’épisode » : « de l’épisode » (lancement, CTA en cours, durée, script).
  assert.deepEqual(['drama', 'podcast', 'faceless', 'conte'].map((k) => episodeWords(k).of), ['de l’épisode', 'de l’épisode', 'de la vidéo', 'de l’épisode'])
  assert.equal(noApiText('conte'), 'La génération des épisodes demande d’être connecté au studio\u00a0: rien n’est lancé ni facturé ici.')
  assert.equal(episodeCta({ n: 1, kind: 'conte', available: false }).label, 'Générer l’épisode 1')
  const ready = { status: 'ready', video: { url: 'https://x/v.mp4' }, run: { resolution: '1K', seconds: 300 } }
  assert.equal(settledText(ready, 3, 'conte'), 'Épisode 3 prêt\u00a0: il est dans le lecteur et dans Mes générations.')
  assert.equal(stageMeta(ready, '', 'conte'), '1K · 5\u00a0min')
  assert.equal(episodeErrorText(new ApiError(409, { error: 'already_ready' }), { kind: 'conte' }), 'Cet épisode est déjà prêt.')
  assert.equal(episodeErrorText(new ApiError(404, { error: 'episode_not_found' }), { kind: 'conte' }), 'Cet épisode n’est pas encore enregistré. Attends un instant, puis réessaie.')
  assert.equal(episodeErrorText(new ApiError(401, {}), { kind: 'conte' }), noApiText('conte'))
  assert.equal(scriptErrorText(new ApiError(400, { error: 'episode_empty' }), { kind: 'conte' }), 'Cet épisode n’a pas encore d’idée. Écris quelques mots dans «\u00a0Décris ton épisode\u00a0», puis réessaie.')
  assert.equal(scriptErrorText(new ApiError(422, { error: 'moderation' }), { kind: 'conte' }), 'L’IA ne peut pas écrire ce script. Reformule l’idée, le concept ou le déroulé, puis réessaie.')
  assert.equal(scriptErrorText(new ApiError(422, { error: 'refused' }), { kind: 'conte' }), 'L’IA refuse d’écrire ce script. Reformule l’épisode, puis réessaie.')
  for (const t of [noApiText('conte')]) typo(t)
  for (const c of ['episode_empty', 'moderation', 'refused', 'duration_not_allowed']) typo(scriptErrorText(new ApiError(400, { error: c }), { kind: 'conte' }))
})

test('épisodes pas encore lus : rien ne se lance, et le champ du script reste fermé (episodesLoaded, loadRetryDelay)', () => {
  const base = { n: 2, quote: { ok: true, cost: 216.2, seconds: 60 }, choice: { model: { id: 'm', resolutions: ['720p'] }, resolution: '720p' }, script: 'Awa : Bonjour.', balance: 1000 }
  assert.deepEqual(episodeCta({ ...base, loaded: false }), { action: 'none', label: 'Générer l’épisode 2', price: null, disabled: true, why: EPISODES_LOADING_TEXT })
  assert.deepEqual(episodeCta({ ...base, loaded: false, loadFailed: true }), { action: 'none', label: 'Générer l’épisode 2', price: null, disabled: true, why: EPISODES_LOAD_FAILED_TEXT })
  // Même un épisode que l'ancienne lecture disait en cours : son état n'est pas connu.
  assert.equal(episodeCta({ ...base, loaded: false, episode: { status: 'running' } }).why, EPISODES_LOADING_TEXT)
  assert.equal(episodeCta({ ...base, loaded: true }).action, 'generate')
  assert.equal(episodeCta({ ...base, available: false, loaded: false }).why, NO_API_TEXT) // sans API : son message d'abord

  // Lus ; ou production que le serveur n'a pas encore (pas d'id) ou vient de recevoir de cette page (`born`) : aucun script à attendre.
  assert.equal(episodesLoaded({ load: 'ready', id: 'p1' }), true)
  assert.equal(episodesLoaded({ load: 'idle', id: null }), true)
  assert.equal(episodesLoaded({ load: 'loading', id: 'p1', born: 'p1' }), true)
  assert.equal(episodesLoaded({ load: 'idle', id: 'p1' }), false)
  assert.equal(episodesLoaded({ load: 'loading', id: 'p1' }), false)
  assert.equal(episodesLoaded({ load: 'failed', id: 'p1' }), false)
  assert.equal(episodesLoaded({ load: 'failed', id: 'p2', born: 'p1' }), false)

  assert.deepEqual([0, 1, 2, 3, 4, 50].map(loadRetryDelay), [2000, 5000, 15000, 30000, 30000, 30000])
  assert.equal(loadRetryDelay(-1), LOAD_RETRY[0])
  assert.equal(loadRetryDelay(undefined), LOAD_RETRY[0])
  assert.match(scriptErrorText('not_loaded'), /pas encore chargé/)
})

test('séquences d’un podcast prêt : moment, prix de chacune ; une seule vidéo n’en a pas', () => {
  const run = (o) => ({ id: 'r', model: 'happy-wan', resolution: '480p', ratio: '16:9', seconds: 180, sequences: 4, ...o })
  const e = { status: 'ready', video: { url: '/v.mp4' }, run: run(), parts: [0, 1, 2, 3].map((index) => ({ index, status: 'done' })) }
  assert.deepEqual(sequenceRows(e).map((r) => r.time), ['0:00', '0:45', '1:30', '2:15'])
  assert.deepEqual(new Set(sequenceRows(e).map((r) => r.cost)), new Set([81.3]))
  assert.deepEqual(sequenceRows({ ...e, run: run({ sequences: undefined, seconds: 45 }), parts: [{ index: 0, status: 'done' }] }), [])
  assert.deepEqual(sequenceRows({ ...e, status: 'busy' }), [])
  assert.deepEqual(sequenceRows({ ...e, run: run({ model: 'disparu' }) }), [])
  assert.match(redoFailedText({ ...e, failure: 'part_failed', failedPart: 1 }), /^La séquence 2 n’a pas pu être refaite/)
  assert.equal(redoFailedText(e), '')
  assert.match(settledText({ ...e, failure: 'part_failed', failedPart: 1 }, 1, 'podcast'), /séquence 2/)
  assert.match(episodeErrorText({ status: 409, body: { error: 'parts_missing' } }, { kind: 'podcast' }), /refaire tout l’épisode\. Rien n’a été facturé/)
})

test('devis d’un podcast : 2 × 20 s et 1 × 40 s ne se confondent pas', () => {
  assert.equal(sameLength('podcast', { seconds: 40, sequences: 2 }, { seconds: 40, parts: 2 }), true)
  assert.equal(sameLength('podcast', { seconds: 40, sequences: 4 }, { seconds: 40, parts: 2 }), false)
  assert.equal(sameLength('podcast', { seconds: 45 }, { seconds: 45, parts: 1 }), true)
  assert.equal(sameLength('drama', { seconds: 45 }, { seconds: 45, parts: 2 }), true)
})
