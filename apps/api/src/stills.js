/**
 * Vidéo faceless et conte animé « Images + voix off » (moteur `stills`, règles pures dans @studio/catalog/stills) : pour chaque
 * partie d'environ une minute, une voix off ElevenLabs v3 en français (`v<p>`) et STILLS_IMAGES_PER_PART images fixes Nano Banana 2
 * (`i<p>_<k>`), puis un seul assemblage `faceless-compose` (`c0`, fal-ai/ffmpeg-api/compose) : les images bout à bout sur une piste,
 * les voix sur une autre, la durée de chaque image suivant la durée mesurée de la voix de sa partie. Branché par episodes.js sur le
 * modèle figé de l'exécution (`episodes.model = 'stills:<voix>'`) ; les exécutions en clips animés (`happy-wan`…) ne passent jamais ici.
 *
 * Mêmes règles d'argent que les clips (voir episodes.js) : le serveur fixe le prix, chaque voix et chaque image est une génération
 * ordinaire (débit, remboursement si elle échoue, copie dans R2), tout est réservé au lancement en une requête au Durable Object
 * (`/job/reserve-many`, tout ou rien), l'assemblage ne prend que sa réservation (`ephold.<exécution>.c0.<demande>`), chaque tentative
 * a sa ligne dans `episode_parts` écrite avant la réservation et sa clé de demande `ep.<exécution>.<slot>.a<n>`.
 *
 * Par vagues : au plus STILLS_MAX_ACTIVE générations de l'exécution chez fal à la fois (une seule clé fal pour tous les comptes). Les
 * voix partent toutes au lancement, puis les images jusqu'à la limite ; les autres images sont réservées comme l'assemblage (une
 * réservation chacune, sous leur propre clé) et leur tentative est écrite d'avance, marquée `held` avec son texte : un passage
 * (webhook, réveil du compte, lecture) les lance au fil des places libérées, avec leur réservation, jamais par un nouveau débit.
 *
 * Images échouées : remplacées sans bruit par la plus proche réussie de leur partie (remboursées), dans la limite de
 * STILLS_IMAGE_TOLERANCE ; la liste des remplacements est figée dans la tentative d'assemblage (`c0.inputs`), retrouvée ensuite par
 * sa dernière tentative sous la demande actuelle. Une voix échouée arrête la vidéo (la reprise ne refait qu'elle et l'assemblage).
 */
import { AUDIO_MODELS, IMAGE_MODELS } from '@studio/catalog'
import { allowedSeconds, episodeSeconds, stillsSecondsFor } from '@studio/catalog/episodes'
import {
  STILLS_DEFAULT_RESOLUTION, STILLS_ENGINE, STILLS_IMAGES_PER_PART, STILLS_MAX_ACTIVE, STILLS_NARRATION_MAX, STILLS_PART_SECS, STILLS_RESOLUTIONS,
  composeInputs, imagePrompt, imageSlots, imageSubstitutes, legacyImagePrompt, legacyStillsScene, narrationOf, parseStillsModel, partBlocks, photoSlots, stillsImageJob,
  stillsModelId, stillsModelView, stillsPartsIssue, stillsPlan, stillsQuote, stillsScene, stillsSeed, stillsTimeline, stillsVoiceJob, timelineIssue,
} from '@studio/catalog/stills'
import { REQUEST_KEY, createJob, draftOf, measureAudio, prepareJob, providerReady, settled, submitJob } from './createJob.js'
import { advanceJob, isActive } from './jobs.js'
import { isBlocked } from './moderation.js'
import { getProduction } from './productions.js'
import {
  LOST_AFTER, ageOf, SOURCE_V2, dropParts, episodeLimits, failureOf, finishRun, getEpisode, holdEpisode, holdKey, insertPart, label, launchFiles, launchHash, out, output,
  partInsert, partsOf, present, readJob, releaseHolds, restoreRun, resumeHash, settle, splitScript, startRun, stateOf, stopper, textHash,
} from './episodes.js'

/** Générations actives relues chez le fournisseur par passage (les plus anciennes d'abord) : le webhook et le réveil font le reste. */
export const POLL_MAX = 10
const GET_MANY = 200 // générations par `/job/get-many` (limite du Durable Object)
const COMPOSE = 'c0'
const BAD = ['failed', 'lost', 'missing'] // terminé sans fichier utilisable
const IN_FLIGHT = ['pending', 'queued', 'running']
const REDO = ['todo', 'failed', 'lost', 'missing'] // à refaire par une reprise
const round = (n) => Math.round(n * 10) / 10
const sum = (xs) => xs.reduce((a, b) => a + b, 0)
const voiceSlot = (p) => `v${p}`
const imageSlot = (p, k) => `i${p}_${k}`
const IMAGE_MODEL = IMAGE_MODELS.find((m) => m.id === STILLS_ENGINE.image)
const TTS_MODEL = AUDIO_MODELS.find((m) => m.id === STILLS_ENGINE.tts)
/** Les deux fournisseurs du moteur sont-ils utilisables ici ? (Tous deux chez fal aujourd'hui.) */
const ready = (env) => Boolean(IMAGE_MODEL && TTS_MODEL) && providerReady(env, IMAGE_MODEL) && providerReady(env, TTS_MODEL)
const inputsOf = (r) => {
  if (!r?.inputs) return null
  try { return JSON.parse(r.inputs) } catch { return null }
}

/* Script ------------------------------------------------------------------------------------------------------------------- */

/**
 * Le script d'une vidéo découpé pour ce moteur, en `n` parties (marqueurs « [Partie k] », sinon au prorata, comme les clips) : par
 * partie, la narration (texte lu par la voix) et ses K images ({ prompt, w }). { texts, parts } ou { error: { status, body } } :
 * `script_too_short { parts }`, `part_empty { part }`, `part_too_long { part, max }` (narration de plus de STILLS_NARRATION_MAX).
 */
export function stillsTexts(production, ep, script, n, ratio) {
  const texts = splitScript(script, Array.from({ length: n }, () => STILLS_PART_SECS))
  if (!texts) return { error: out(400, { error: 'script_too_short', parts: n }) }
  const issue = stillsPartsIssue(texts)
  if (issue) return { error: out(400, issue) }
  const scene = stillsScene(production, ep)
  const before = legacyStillsScene(production, ep)
  const parts = texts.map((t) => ({
    narration: narrationOf(t),
    images: imageSlots(partBlocks(t), STILLS_IMAGES_PER_PART, scene).map((s) => ({ prompt: imagePrompt({ production, ep, line: s.line, shot: s.shot, ratio }), w: round(s.w) })),
    // Textes des mêmes images selon l’ancienne formule (voir imageHash) : jamais envoyés, seulement comparés.
    legacy: imageSlots(partBlocks(t), STILLS_IMAGES_PER_PART, before).map((s) => legacyImagePrompt({ production, ep, line: s.line, shot: s.shot, ratio })),
  }))
  return { texts, parts }
}

/**
 * Empreinte du texte d’une image, gardée avec sa tentative : préfixée (`v2:`) depuis « Départ express », qui a changé la formulation
 * de ce texte (série sans nom, scène de repli avec le résumé). Une tentative écrite par l’ancien code garde une empreinte sans préfixe,
 * celle du texte selon l’ancienne formule (legacyImagePrompt) : elle est comparée à cette formule appliquée au texte actuel, exactement
 * comme le faisait l’ancien code (refus sur un texte inchangé, images gardées par une reprise). Les voix (narration seule) et les clips
 * n’ont pas changé de formule : leur empreinte reste sans préfixe.
 */
const imageHash = async (prompt) => `${SOURCE_V2}${await textHash(prompt)}`

/**
 * Empreintes des textes envoyés (narration de chaque voix, prompt de chaque image) : un refus pour le contenu sur un texte inchangé,
 * une partie gardée par une reprise faite du texte actuel. `legacy` : celles des images selon l’ancienne formule (voir imageHash).
 */
const hashesOf = async (cut) => ({
  voices: await Promise.all(cut.parts.map((p) => textHash(p.narration))),
  images: await Promise.all(cut.parts.map((p) => Promise.all(p.images.map((i) => imageHash(i.prompt))))),
  legacy: await Promise.all(cut.parts.map((p) => Promise.all(p.legacy.map((t) => textHash(t))))),
})

/* État d'une exécution ----------------------------------------------------------------------------------------------------- */

/** Les générations de ces identifiants, lues dans le Durable Object par paquets (`/job/get-many`) : Map id → génération ou null. */
async function readJobs(ctx, ids) {
  const jobs = new Map()
  for (let i = 0; i < ids.length; i += GET_MANY) {
    const chunk = ids.slice(i, i + GET_MANY)
    const r = await ctx.acct('/job/get-many', { ids: chunk })
    if (!Array.isArray(r?.jobs)) throw new Error(`lecture des générations : ${r?.error ?? 'réponse illisible'}`)
    chunk.forEach((id, k) => jobs.set(id, r.jobs[k] ?? null))
  }
  return jobs
}

/**
 * Où en est une exécution « Images + voix off » : chaque voix et chaque image (dernière tentative), l'assemblage (dernière tentative
 * sous la demande actuelle : une reprise le refait toujours), ce qui a été payé et remboursé. Toutes les générations sont lues en une
 * ou deux requêtes au compte (`/job/get-many`).
 * - `poll` : au plus POLL_MAX générations actives (les plus anciennes) sont relues chez le fournisseur.
 * - `files` : null (aucune lecture de R2), 'view' (voix et vidéo assemblée cherchées dans R2 : `missing` si elles n'y sont plus),
 *   'all' (aussi chaque image : reprise, une fois par lancement).
 * - `hashes` (ou `production` et `ep`, pour les calculer depuis le script enregistré) : empreintes des textes actuels, pour repérer
 *   les voix et images refusées pour leur contenu sur un texte inchangé (voir stillsLeftToDo).
 * États : ceux des clips (voir stateOf), plus `held` (image réservée d'avance, à lancer par vague) ; une voix mesurée illisible
 * (`inputs.bad`) compte comme `missing`.
 */
export async function stillsRunState(ctx, db, row, { poll = false, files = null, production = null, ep = null, hashes = null } = {}) {
  const now = Date.now()
  const plan = stillsPlan({ seconds: row.seconds, resolution: row.resolution })
  const rows = await partsOf(db, row)
  const jobs = await readJobs(ctx, [...new Set(rows.filter((r) => !inputsOf(r)?.photo).map((r) => r.job_id))])
  if (poll) {
    const active = [...jobs.values()].filter((j) => j && isActive(j)).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)).slice(0, POLL_MAX)
    for (const job of active) {
      try {
        jobs.set(job.id, (await advanceJob({ env: ctx.env, acct: ctx.acct, accountId: ctx.uid, origin: job.origin ?? ctx.origin, job })).job)
      } catch (e) {
        console.error('épisode : suivi', job.provider ?? 'fal', e.message) // erreur passagère : au prochain suivi
      }
    }
  }
  const latest = (slot, pick = () => true) => rows.filter((r) => r.slot === slot && pick(r)).at(-1) ?? null
  const attempts = (slot) => rows.filter((r) => r.slot === slot).reduce((n, r) => Math.max(n, r.attempt), 0)
  const item = async (slot, check, cost) => {
    const r = latest(slot)
    const job = r ? jobs.get(r.job_id) ?? null : null
    const inputs = inputsOf(r)
    // Photo de l'utilisateur à cette place : rien n'est généré ni payé, elle est prête d'office.
    if (inputs?.photo) return { slot, row: r, job: null, photo: inputs.photo, status: 'done', attempts: attempts(slot), cost: 0, inputs }
    // Réservée d'avance et pas encore lancée : à lancer sous la demande actuelle, tant que l'exécution est en cours ; sous une demande
    // précédente, ou une exécution arrêtée (en échec : sa réservation est rendue), à refaire.
    const live = r?.request_id === row.request_id && ['busy', 'assembling'].includes(row.status)
    let status = r && !job && inputs?.held ? (live ? 'held' : 'todo') : stateOf(r, job, now)
    if (status === 'done' && inputs?.bad) status = 'missing' // voix illisible : à refaire
    if (status === 'done' && check && !(await present(ctx.env, output(job)))) status = 'missing'
    return { slot, row: r, job, status, attempts: attempts(slot), cost, inputs }
  }
  const voices = []
  const images = []
  for (const [p, part] of (plan.ok ? plan.parts : []).entries()) {
    voices.push({ index: p, ...(await item(voiceSlot(p), files != null, part.voice.cost)) })
    for (const [k, img] of part.images.entries()) images.push({ index: p, p, k, ...(await item(imageSlot(p, k), files === 'all', img.cost)) })
  }
  const cr = latest(COMPOSE, (r) => r.request_id === row.request_id)
  const cj = cr ? jobs.get(cr.job_id) ?? null : null
  const settledAll = [...voices, ...images].every((x) => x.status === 'done' || BAD.includes(x.status))
  let cs = cr ? stateOf(cr, cj, now) : settledAll ? 'todo' : 'waiting'
  if (cs === 'done' && files != null && !(await present(ctx.env, output(cj)))) cs = 'missing'
  // Vidéo assemblée terminée mais jamais copiée dans R2, quand l'épisode a échoué pour cela : à refaire (adresse temporaire de fal).
  if (cs === 'done' && files != null && row.status === 'failed' && !output(cj)?.stored) cs = 'missing'
  const compose = { index: 0, slot: COMPOSE, row: cr, job: cj, status: cs, attempts: attempts(COMPOSE), cost: plan.ok ? plan.compose.cost : 0, inputs: inputsOf(cr) }
  let paid = 0
  let refunded = 0
  for (const job of jobs.values()) {
    if (!job) continue
    paid += (job.cost ?? 0) - (job.refund ?? 0)
    refunded += job.refund ?? 0
  }
  // Empreintes des textes actuels, seulement s'il y a un refus pour le contenu à comparer.
  const flagged = [...voices, ...images].some((x) => x.status === 'failed' && failureOf(x.job) === 'moderation')
  if (!hashes && flagged && production && ep && plan.ok) {
    const cut = stillsTexts(production, ep, row.script ?? '', plan.parts.length, row.ratio)
    hashes = cut.error ? null : await hashesOf(cut)
  }
  return { engine: STILLS_ENGINE.id, plan, voices, images, compose, final: compose, paid: round(paid), refunded: round(refunded), hashes }
}

/** La tentative de cette image a-t-elle été faite du texte actuel ? Empreinte sans préfixe (ancien code) : selon l’ancienne formule. */
const sameImage = (x, hashes) => {
  const h = x.row?.text_hash
  if (!h) return false
  return h === hashes?.images?.[x.p]?.[x.k] || (!h.startsWith(SOURCE_V2) && h === hashes?.legacy?.[x.p]?.[x.k])
}
const contentRefused = (x) => x.status === 'failed' && failureOf(x.job) === 'moderation' && Boolean(x.row?.text_hash)
const refusedOn = (x, hash) => contentRefused(x) && x.row.text_hash === hash

/**
 * Reste à payer pour reprendre : voix et images `todo`, échouées, perdues ou absentes de R2, sauf les images refusées pour leur
 * contenu dont le prompt n'a pas changé (elles restent remplacées : jamais payées deux fois pour le même refus), et toujours
 * l'assemblage (sous la nouvelle demande). `refused` : parties à modifier d'abord (voix refusée sur un texte inchangé, ou images
 * refusées sur des prompts inchangés au-delà de ce qui se remplace) ; la reprise est refusée tant qu'il y en a.
 * Rend { voices: [p], images: [[p, k]], parts (parties touchées), cost, refused }.
 */
export function stillsLeftToDo(st, hashes = st.hashes) {
  const voices = st.voices.filter((v) => REDO.includes(v.status))
  const kept = new Set(st.images.filter((x) => contentRefused(x) && sameImage(x, hashes)).map((x) => x.slot))
  const images = st.images.filter((x) => REDO.includes(x.status) && !kept.has(x.slot))
  const done = st.plan.ok ? st.plan.parts.map((part, p) => part.images.map((_, k) => !kept.has(imageSlot(p, k)))) : []
  const subs = done.length ? imageSubstitutes(done) : { ok: true }
  const refused = [...new Set([...st.voices.filter((v) => refusedOn(v, hashes?.voices?.[v.index])).map((v) => v.index), ...(subs.ok ? [] : [subs.part])])].sort((a, b) => a - b)
  const cost = round(sum(voices.map((v) => v.cost)) + sum(images.map((x) => x.cost)) + st.compose.cost)
  const parts = new Set([...voices.map((v) => v.index), ...images.map((x) => x.p)]).size
  return { voices: voices.map((v) => v.index), images: images.map((x) => [x.p, x.k]), parts, cost, refused }
}

/* Vue ---------------------------------------------------------------------------------------------------------------------- */

const ORDER = ['todo', 'held', 'pending', 'queued', 'running'] // du moins au plus avancé

/** Rubrique d'une voix ou d'une image ayant échoué (`failedItem`) : 'voice', 'images' ou null. */
function failedItemOf(row, st) {
  if (!st || row.failed_part == null || !['part_failed', 'missing', 'lost'].includes(row.failure)) return null
  const v = st.voices[row.failed_part]
  return v && (BAD.includes(v.status) || v.status === 'todo') ? 'voice' : 'images'
}

/**
 * La vue d'un épisode « Images + voix off » (voir le README) : `run` gagne `engine` et `voice` ; avec l'état (`st`), une entrée par
 * partie dans `parts` (état le moins avancé de sa voix et de ses images, la voix pour `jobId` et `failure`, durée mesurée de la voix
 * en `secs`, compte de ses images), l'assemblage dans `merges`, `images: { done, total, replaced }`, `voices: { done, total }`,
 * `failedItem` et, en échec, `resume`. `extra` : vidéo prête (stillsDone). `v` : la vue commune, complétée et rendue.
 */
export function stillsViewOf(v, row, st, extra = null) {
  if (v.run) v.run = { ...v.run, engine: STILLS_ENGINE.id, voice: parseStillsModel(row.model)?.voice ?? null }
  if (extra) Object.assign(v, extra)
  if (!st) return v
  const failedItem = failedItemOf(row, st)
  v.parts = st.voices.map((voice, p) => {
    const imgs = st.images.filter((x) => x.p === p)
    const open = [voice, ...imgs].filter((x) => ORDER.includes(x.status))
    let status = BAD.includes(voice.status) ? voice.status
      : open.length ? ORDER[Math.min(...open.map((x) => ORDER.indexOf(x.status)))]
        : imgs.some((x) => x.status === 'done') ? 'done' : 'failed'
    if (row.status === 'failed' && failedItem === 'images' && row.failed_part === p) status = 'failed'
    const ms = voice.inputs?.ms
    return {
      index: p, status, jobId: voice.job?.id ?? voice.row?.job_id ?? null, failure: voice.status === 'failed' ? failureOf(voice.job) : null,
      secs: ms > 0 ? round(ms / 1000) : STILLS_PART_SECS,
      images: { done: imgs.filter((x) => x.status === 'done').length, total: imgs.length, failed: imgs.filter((x) => BAD.includes(x.status)).length },
    }
  })
  const c = st.compose
  v.merges = [{ index: 0, status: c.status, jobId: c.job?.id ?? c.row?.job_id ?? null, failure: c.status === 'failed' ? failureOf(c.job) : null, ...ageOf(c) }]
  // Images remplacées : celles figées dans l'assemblage lancé ; avant lui, celles déjà en échec (elles le seront, dans la tolérance).
  const replaced = Number.isInteger(c.inputs?.replaced) ? c.inputs.replaced : st.images.filter((x) => BAD.includes(x.status)).length
  v.images = { done: st.images.filter((x) => x.status === 'done').length, total: st.images.length, replaced }
  v.voices = { done: st.voices.filter((x) => x.status === 'done').length, total: st.voices.length }
  v.failedItem = failedItem
  v.paid = st.paid
  v.refunded = st.refunded
  if (row.status === 'failed') {
    const left = stillsLeftToDo(st)
    v.resume = { cost: left.cost, parts: left.parts, merges: 1, voices: left.voices.length, images: left.images.length, ...(left.refused.length ? { refused: left.refused } : {}) }
  }
  return v
}

/** Vidéo prête : ses images remplacées, lues dans la tentative d'assemblage qui l'a faite (une lecture D1, sans le Durable Object). */
export async function stillsDone(db, row) {
  if (!row.video_job_id) return null
  const r = await db.prepare(`SELECT inputs FROM episode_parts WHERE production_id = ?1 AND ep_id = ?2 AND run_id = ?3 AND user_id = ?4 AND slot = '${COMPOSE}' AND job_id = ?5`)
    .bind(row.production_id, row.ep_id, row.run_id, row.user_id, row.video_job_id).first()
  const inputs = inputsOf(r)
  if (!Array.isArray(inputs?.images)) return null
  const total = inputs.images.flat().length
  const replaced = Number.isInteger(inputs.replaced) ? inputs.replaced : 0
  return { images: { done: total - replaced, total, replaced }, voices: { done: inputs.voices?.length ?? 0, total: inputs.voices?.length ?? 0 } }
}

/**
 * Le choix « Images + voix off » proposé par `GET …/episodes` (vidéo faceless ou conte animé), en tête de la liste des modèles : ses
 * durées et sa voix par défaut suivent le `kind`.
 */
export const stillsModels = (env, kind = 'faceless') => [{ ...stillsModelView(kind), available: ready(env) }]

/**
 * Devis « Images + voix off » de chaque résolution pour la durée de la production : { '1K': { cost, parts, images, voices, merges, ok,
 * error? }, '2K': … }. Une voix est toujours facturée un bloc : le devis ne dépend jamais du script. `error` : `duration_not_allowed`,
 * `provider_unavailable`, `too_many_parts` (plus de générations que `limits.stills`), `too_expensive`, ou celle du plan.
 */
export function stillsQuotesFor(env, kind, seconds) {
  const limits = episodeLimits(env)
  const allowed = allowedSeconds(kind, seconds, STILLS_ENGINE.id)
  return Object.fromEntries(STILLS_RESOLUTIONS.map((res) => {
    const q = stillsQuote({ seconds, resolution: res })
    if (!q.ok) return [res, { cost: null, parts: 0, images: 0, voices: 0, merges: 0, ok: false, error: allowed ? q.error : 'duration_not_allowed', seconds }]
    const error = !allowed ? 'duration_not_allowed' : !ready(env) ? 'provider_unavailable' : q.items > limits.stills ? 'too_many_parts' : q.cost > limits.cost ? 'too_expensive' : null
    return [res, { cost: q.cost, parts: q.parts, images: q.images, voices: q.voices, merges: 1, seconds, ok: !error, ...(error ? { error } : {}) }]
  }))
}

/* Avancement --------------------------------------------------------------------------------------------------------------- */

/** Durée mesurée d'une voix gardée une fois pour toutes dans sa tentative ({ ms } ou { ms: null, bad: 1 }) ; rejouable. */
const saveMeasure = (db, row, jobId, m) => db.prepare(`UPDATE episode_parts SET inputs = ?1
    WHERE production_id = ?2 AND ep_id = ?3 AND run_id = ?4 AND user_id = ?5 AND job_id = ?6 AND inputs IS NULL`)
  .bind(JSON.stringify(m.ms ? { ms: m.ms } : { ms: null, bad: 1 }), row.production_id, row.ep_id, row.run_id, row.user_id, jobId).run()

/** Adresse de l'image d'une place : la photo de l'utilisateur, ou l'image générée. */
const fileOf = (x) => x.photo ?? output(x.job)?.url

/** Demande d'une image (lancement, ou vague suivante d'après sa tentative réservée d'avance). */
const imageReq = (row, { p, slot, attempt, prompt }) => ({
  ...stillsImageJob({ prompt, ratio: row.ratio, resolution: row.resolution, seed: stillsSeed(row.run_id) }),
  requestId: `ep.${row.run_id}.${slot}.a${attempt}`, production: { id: row.production_id, ep: row.ep_id, part: p },
})
const episodeOf = (row, slot) => ({ production: row.production_id, ep: row.ep_id, run: row.run_id, slot })

/**
 * Fait avancer une exécution « Images + voix off » en cours, sans jamais rien faire deux fois (rejouable par le webhook, le réveil du
 * compte, la lecture, plusieurs à la fois), comme advanceEpisode pour les clips :
 * - une voix échouée, annulée, perdue ou illisible → `failed` (`part_failed`, `lost` ou `missing`, partie en cause) ;
 * - images réservées d'avance → lancées au fil des places (STILLS_MAX_ACTIVE générations de l'exécution à la fois) ;
 * - tout terminé → voix et images cherchées dans R2, images manquantes remplacées (au-delà de la tolérance : `part_failed`), voix
 *   mesurées (durée gardée), chronologie, puis l'assemblage lancé avec sa réservation (`assembling`) ;
 * - assemblage terminé et copié dans R2 → `ready`.
 * `own` : passage de la demande qui vient de lancer ou reprendre, après sa réservation (generateStills).
 */
export async function advanceStills(ctx, db, row, { poll = false, production = null, own = false } = {}) {
  const st = await stillsRunState(ctx, db, row, { poll })
  const { stop, fail } = stopper(ctx, db, row)
  if (!st.plan.ok) return fail('unavailable')
  const limits = episodeLimits(ctx.env)
  // Juste après le lancement ou la reprise (voir advanceEpisode) : une tentative pas encore écrite, ou d'une demande précédente, attend.
  const fresh = row.status === 'busy' && Date.now() - row.updated_at < LOST_AFTER
  const waits = (x) => x.status === 'todo' || (fresh && BAD.includes(x.status) && x.row?.request_id !== row.request_id)
  const code = (s) => (s === 'failed' ? 'part_failed' : s === 'missing' ? 'missing' : 'lost')
  // Une voix ne se remplace pas : son échec arrête la vidéo. Une image échouée attend l'assemblage (remplacée par une voisine).
  const voice = st.voices.find((x) => (waits(x) ? !fresh : BAD.includes(x.status)))
  if (voice) return fail(voice.status === 'todo' ? 'lost' : code(voice.status), voice.index)
  // Les images n'attendent pas ainsi : une image échouée n'arrête rien, et l'assemblage ne part qu'une fois la réservation faite.
  if (st.voices.some(waits)) return row
  const items = [...st.voices, ...st.images]
  const c = st.compose
  // Une génération de la demande actuelle est réservée : la réservation groupée a eu lieu (voir advanceEpisode).
  const reserved = [...items, c].some((x) => x.job && x.row?.request_id === row.request_id)

  // Vagues : images réservées d'avance, lancées tant que l'exécution a moins de STILLS_MAX_ACTIVE générations actives.
  const held = st.images.filter((x) => x.status === 'held')
  if (held.length) {
    if (fresh && !own && !reserved) return row // seule la demande qui a lancé les lance tant que sa réservation n'est pas faite
    const room = Math.max(0, STILLS_MAX_ACTIVE - items.filter((x) => IN_FLIGHT.includes(x.status)).length)
    for (const x of held.slice(0, room)) {
      const r = await createJob(ctx, imageReq(row, { p: x.p, slot: x.slot, attempt: x.row.attempt, prompt: x.inputs.p }), {
        jobId: x.row.job_id, episode: episodeOf(row, x.slot), max: limits.stills, strict: true, hold: holdKey(row.run_id, x.slot, row.request_id),
      })
      if (r.status === 429) break // places d'épisode du compte toutes prises : au prochain passage
      if (r.status === 409) {
        // Réservation pas encore écrite (`hold_pending`, juste après le lancement) : un autre passage réessaiera ; plus utilisable : perdue.
        if (r.body?.error === 'hold_pending' && fresh && !own) return row
        return fail('lost', x.p)
      }
      if (r.status === 402) return fail('insufficient')
      // Refus avant toute génération (contrôles) : l'image ne partira jamais. Refus à l'envoi (502, 422 `moderation`) : la génération
      // existe, échouée et remboursée, et sera remplacée comme une autre.
      if (r.status >= 400 && !(await readJob(ctx, x.row.job_id))) return fail('part_failed', x.p)
    }
    return row
  }
  if (items.some((x) => IN_FLIGHT.includes(x.status))) return row

  // Tout est terminé : l'assemblage.
  if (c.status === 'done') {
    if (!(await present(ctx.env, output(c.job)))) return fail('missing')
    return finishRun(ctx, row, { job: c.job, row: c.row, index: null, secs: null }, st.paid, { poll, stop, fail })
  }
  if (IN_FLIGHT.includes(c.status)) return row
  // Assemblage échoué (ou annulé) sous la demande actuelle : l'épisode échoue (la reprise refait l'assemblage seul, avec une réservation).
  if (c.status === 'failed') return fail('merge_failed')
  // À lancer (jamais lancé sous cette demande, ou tentative perdue sans réservation). Juste après une reprise, seule la demande qui
  // l'a faite le lance tant que sa réservation n'est pas faite.
  if (fresh && !own && !reserved) return row
  for (const x of st.voices) if (!(await present(ctx.env, output(x.job)))) return fail('missing', x.index)
  // Images réussies et encore dans R2 ; les autres sont remplacées par la plus proche réussie de leur partie, dans la tolérance.
  const ok = []
  for (const x of st.images) ok.push(Boolean(x.photo) || (x.status === 'done' && (await present(ctx.env, output(x.job)))))
  const done = st.plan.parts.map((_, p) => ok.slice(p * STILLS_IMAGES_PER_PART, (p + 1) * STILLS_IMAGES_PER_PART))
  const subs = imageSubstitutes(done)
  if (!subs.ok) return fail('part_failed', subs.part)
  // Durée de chaque voix, mesurée une fois et gardée dans sa tentative (en-tête dans R2, adresse, taille, puis fal) ; illisible : la
  // voix est à refaire (`missing`).
  const parts = []
  for (const v of st.voices) {
    let ms = v.inputs?.ms
    if (!(ms > 0)) {
      const m = await measureAudio(ctx.env, output(v.job))
      await saveMeasure(db, row, v.row.job_id, m)
      if (!m.ms) return fail('missing', v.index)
      ms = m.ms
    }
    const imgs = st.images.filter((x) => x.p === v.index)
    parts.push({
      ms, voiceUrl: output(v.job)?.url,
      images: imgs.map((x, k) => ({ url: fileOf(imgs[subs.use[v.index][k]]), w: x.inputs?.w })),
    })
  }
  const tl = stillsTimeline(parts)
  if (!tl) return fail('missing')
  const inputs = composeInputs(tl, row.seconds)
  if (timelineIssue(inputs)) return fail('merge_failed') // impossible avec la narration plafonnée au lancement
  // Ce que l'assemblage utilise, figé dans sa tentative : les voix, l'image affichée à chaque place, les remplacements.
  const frozen = {
    voices: st.voices.map((v) => v.job.id),
    images: st.plan.parts.map((_, p) => subs.use[p].map((k) => st.images[p * STILLS_IMAGES_PER_PART + k].row.job_id)),
    replaced: subs.replaced,
  }
  const attempt = c.attempts + 1
  const jobId = crypto.randomUUID()
  if (!(await insertPart(db, row, { run: row.run_id, slot: COMPOSE, attempt, jobId, cost: c.cost, inputs: frozen }))) return row // une autre lecture le lance
  production ??= await getProduction(db, row.user_id, row.production_id) // webhook : la production n'est pas encore lue
  const req = { kind: 'tool', modelId: STILLS_ENGINE.compose, inputs, requestId: `ep.${row.run_id}.${COMPOSE}.a${attempt}` }
  const r = await createJob(ctx, req, {
    trusted: [...inputs.images, ...inputs.audios], jobId, episode: episodeOf(row, COMPOSE), label: label(production, row), max: limits.stills, strict: true,
    hold: holdKey(row.run_id, COMPOSE, row.request_id), // réservé au lancement (ou à la reprise) : pas de nouveau débit
  })
  if (r.status === 402) return fail('insufficient')
  if (r.status === 429) return row // tentative reprise (perdue, sans débit) au prochain passage
  if (r.status === 409) {
    await dropParts(db, row, row.run_id, [jobId])
    const pending = r.body?.error === 'hold_pending'
    if (pending && fresh && !own) return row
    return fail(pending ? 'lost' : 'merge_failed')
  }
  if (r.status >= 400) return fail('merge_failed')
  if (row.status === 'busy') return (await settle(db, row, { status: 'assembling' })) ?? row
  return row
}

/* Lancement ---------------------------------------------------------------------------------------------------------------- */

/**
 * POST /productions/:id/episodes/:ep pour une vidéo faceless ou un conte animé avec `model: 'stills:<voix>'` (appelé par generateEpisode après le
 * rejeu d'une même demande et le refus d'une exécution en cours). Contrôles dans l'ordre, tous avant le moindre débit (voir le
 * README), devis, reprise ou nouvelle exécution, tentatives écrites en une transaction, réservation tout ou rien (voix et premières
 * images ; autres images et assemblage en réservations), envoi de la première vague. Rend { status, body }.
 */
export async function generateStills(ctx, db, production, ep, row, body, { requestId, show, replay }) {
  const env = ctx.env
  const epId = ep.id
  const parsed = parseStillsModel(body.model)
  if (!parsed?.voice) return out(400, { error: 'unknown_voice' })
  const voice = parsed.voice
  if (!ready(env)) return out(503, { error: 'provider_unavailable' })
  const resolution = body.resolution ?? STILLS_DEFAULT_RESOLUTION
  if (!STILLS_RESOLUTIONS.includes(resolution)) return out(400, { error: 'unsupported_resolution', resolutions: STILLS_RESOLUTIONS })
  const ratio = production.data.format.ratio
  if (!IMAGE_MODEL.caps.ratios.includes(ratio)) return out(400, { error: 'unsupported_ratio' })
  const seconds = episodeSeconds(production.kind, production.data, STILLS_ENGINE.id)
  if (!allowedSeconds(production.kind, seconds, STILLS_ENGINE.id)) return out(400, { error: 'duration_not_allowed', allowed: stillsSecondsFor(production.kind) })
  // Les images, les voix et la vidéo sont lues dans R2 (mesure, assemblage) : sans bucket, rien n'est lancé.
  if (!env.FILES) return out(503, { error: 'storage_unavailable' })
  // Photos de l'utilisateur : chacune prend la place d'une image, ni générée ni facturée (voir photoSlots). Une reprise garde celles du
  // lancement (écrites dans leurs tentatives), quoi qu'elle envoie.
  const { files, error: badFiles } = launchFiles(production, STILLS_ENGINE.id, body.files)
  if (badFiles) return badFiles
  const plan = stillsPlan({ seconds, resolution, photos: files.length })
  if (!plan.ok) return out(400, { error: plan.error })
  const limits = episodeLimits(env)
  if (plan.items > limits.stills) return out(400, { error: 'too_many_parts', max: limits.stills })
  if (plan.cost > limits.cost) return out(400, { error: 'too_expensive', max: limits.cost, cost: plan.cost })

  const script = row?.script ?? ''
  if (!script.trim()) return out(400, { error: 'empty_script' })
  const n = plan.parts.length
  const cut = stillsTexts(production, ep, script, n, ratio)
  if (cut.error) return cut.error
  if (isBlocked(cut.parts.flatMap((p) => [p.narration, ...p.images.map((i) => i.prompt)]).join('\n'))) return out(422, { error: 'moderation' })

  // Reprise (après un échec, mêmes réglages : voix comprise) ou nouvelle exécution (`fresh`, ou première fois).
  const model = stillsModelId(voice)
  const same = row.run_id && row.model === model && row.resolution === resolution && row.ratio === ratio && row.seconds === seconds
  let mode = 'fresh'
  if (body.fresh !== true) {
    if (row.status === 'ready') return out(409, { error: 'already_ready', episode: await show(row) })
    if (row.status === 'failed' && row.run_id) {
      if (!same) return out(409, { error: 'run_mismatch', episode: await show(row) })
      mode = 'resume'
    }
  }
  const hashes = await hashesOf(cut)
  const st = mode === 'resume' ? await stillsRunState(ctx, db, row, { files: 'all', hashes }) : null
  const left = st ? stillsLeftToDo(st, hashes) : { voices: plan.parts.map((_, p) => p), images: plan.parts.flatMap((part, p) => part.images.flatMap((x, k) => (x.photo ? [] : [[p, k]]))), refused: [] }
  const photos = st ? [] : photoSlots(seconds, files.length).map(([p, k], i) => ({ p, k, url: files[i].url, jobId: crypto.randomUUID() }))
  // Refus pour le contenu sur un texte inchangé : rien n'est débité tant que ces parties n'ont pas été modifiées.
  if (left.refused.length) return out(422, { error: 'part_refused', part: left.refused[0], parts: left.refused })

  // Générations à lancer, préparées comme une génération ordinaire (prix serveur, contrôles), sans effet tant qu'elles ne sont pas réservées.
  const runId = mode === 'fresh' ? crypto.randomUUID() : row.run_id
  const seed = stillsSeed(runId)
  const key = (slot, attempt) => {
    const k = `ep.${runId}.${slot}.a${attempt}`
    if (!REQUEST_KEY.test(k)) throw new Error(`clé de demande interne non conforme : ${k}`)
    return k
  }
  const prepare = async (req) => {
    const prepared = await prepareJob(ctx, req)
    if (prepared.error) return { error: prepared.error.body.error === 'too_expensive' ? out(400, { error: 'clip_too_expensive', max: prepared.error.body.max }) : prepared.error }
    return { prepared }
  }
  const todo = []
  for (const p of left.voices) {
    const slot = voiceSlot(p)
    const attempt = (st?.voices[p].attempts ?? 0) + 1
    const text = cut.parts[p].narration
    const { prepared, error } = await prepare({ ...stillsVoiceJob({ text, voice }), requestId: key(slot, attempt), production: { id: production.id, ep: epId, part: p } })
    if (error) return error
    // Une voix est facturée un bloc : plus longue (en unités du fournisseur), elle coûterait plus que le devis.
    if (Math.abs(prepared.price.cost - plan.parts[p].voice.cost) > 0.05) return out(400, { error: 'part_too_long', part: p, max: STILLS_NARRATION_MAX })
    todo.push({ kind: 'voice', p, slot, attempt, key: key(slot, attempt), prepared, hash: hashes.voices[p] })
  }
  for (const [p, k] of left.images) {
    const slot = imageSlot(p, k)
    const attempt = (st?.images[p * STILLS_IMAGES_PER_PART + k].attempts ?? 0) + 1
    const { prompt, w } = cut.parts[p].images[k]
    const { prepared, error } = await prepare({ ...stillsImageJob({ prompt, ratio, resolution, seed }), requestId: key(slot, attempt), production: { id: production.id, ep: epId, part: p } })
    if (error) return error
    todo.push({ kind: 'image', p, slot, attempt, key: key(slot, attempt), prepared, hash: hashes.images[p][k], prompt, w })
  }
  const remaining = round(sum(todo.map((t) => t.prepared.price.cost)) + plan.compose.cost)
  if (typeof body.expectedCost !== 'number' || Math.abs(body.expectedCost - remaining) > 0.05) return out(409, { error: 'price_changed', cost: remaining, mode })
  // L'exécution précédente est arrêtée (échec ou prête) : ses réservations jamais prises sont rendues avant la nouvelle réservation.
  if (row.run_id) await releaseHolds(ctx, row)

  // Empreinte de ce qui est lancé : titre, résumé et script (voir launchHash). Reprise : décidée sur ce qu’elle garde (voir
  // resumeHash), les voix qu’elle ne refait pas et les images terminées ou en cours (les images refusées restent remplacées : elles
  // ne sont pas dans la vidéo). Toutes faites du texte actuel, titre et résumé inchangés : à jour ; sinon la vidéo mêle deux versions.
  const kept = st
    ? [
      ...st.voices.filter((v) => !left.voices.includes(v.index)).map((v) => Boolean(v.row?.text_hash) && v.row.text_hash === hashes.voices[v.index]),
      ...st.images.filter((x) => !x.photo && (x.status === 'done' || IN_FLIGHT.includes(x.status))).map((x) => sameImage(x, hashes)),
    ]
    : null
  const hash = kept ? await resumeHash(production.kind, ep, script, row, kept, left.voices.length + left.images.length) : await launchHash(production.kind, ep, script)
  const started = await startRun(db, row, { run: runId, request: requestId, model, resolution, ratio, seconds, hash })
  if (!started) {
    const now = await getEpisode(db, ctx.uid, production.id, epId)
    if (!now) return out(404, { error: 'not_found' })
    if (now.request_id === requestId) return replay(now)
    return out(409, { error: 'running', episode: await show(now) })
  }
  // Première vague : toutes les voix (mesurées avant l'assemblage), puis les images jusqu'à STILLS_MAX_ACTIVE générations actives de
  // l'exécution (celles d'une demande précédente encore en cours comptent) ; les autres attendent une place, réservées d'avance.
  const busy = st ? [...st.voices, ...st.images].filter((x) => IN_FLIGHT.includes(x.status)).length : 0
  const room = Math.max(0, STILLS_MAX_ACTIVE - busy)
  const now = []
  const later = []
  for (const t of todo) (t.kind === 'voice' || now.length < room ? now : later).push(t)
  for (const t of todo) t.jobId = crypto.randomUUID()
  // Tentatives écrites avant la réservation, en une transaction (INSERT OR IGNORE : une autre demande qui écrit les mêmes → 409).
  const at = Date.now()
  const rows = todo.map((t) => partInsert(db, started, {
    run: runId, slot: t.slot, attempt: t.attempt, jobId: t.jobId, cost: t.prepared.price.cost, textHash: t.hash,
    ...(t.kind === 'voice' ? { secs: STILLS_PART_SECS } : { inputs: { w: t.w, ...(later.includes(t) ? { held: 1, p: t.prompt } : {}) } }),
  }, at))
  for (const x of photos) rows.push(partInsert(db, started, { run: runId, slot: imageSlot(x.p, x.k), attempt: 1, jobId: x.jobId, cost: 0, inputs: { w: cut.parts[x.p].images[x.k].w, photo: x.url } }, at))
  const written = rows.length ? await db.batch(rows) : []
  const ids = [...todo, ...photos].map((t) => t.jobId)
  if (written.some((r) => !((r?.meta?.changes ?? 0) > 0))) {
    await dropParts(db, started, runId, ids)
    await restoreRun(db, row, runId, requestId)
    return out(409, { error: 'running' })
  }
  // Réservations : l'assemblage et chaque image d'une vague suivante, marquées de l'épisode et de l'heure de la prise.
  const holdOf = (slot, amount) => ({ key: holdKey(runId, slot, requestId), amount, run: runId, request: requestId, episode: holdEpisode(started), since: started.updated_at })
  const holds = [...later.map((t) => holdOf(t.slot, t.prepared.price.cost)), holdOf(COMPOSE, plan.compose.cost)]
  const items = now.map((t) => ({ key: t.key, job: draftOf(ctx, t.prepared, { id: t.jobId, episode: { production: production.id, ep: epId, run: runId, slot: t.slot } }), prepared: t.prepared }))
  const r = await ctx.acct('/job/reserve-many', { items: items.map(({ key: k, job }) => ({ key: k, job })), holds, max: limits.stills, need: remaining })
  if (!r.ok) {
    // Refusée avant tout débit (solde, places d'épisode, compte bloqué) : l'épisode redevient ce qu'il était, la même demande peut être rejouée.
    await dropParts(db, started, runId, ids)
    await restoreRun(db, row, runId, requestId)
    const { ok, ...rest } = r
    return out(r.error === 'account_blocked' ? 403 : r.error === 'too_many_active' ? 429 : r.error === 'insufficient' ? 402 : 400, rest)
  }
  if (!r.existing && items.length) {
    // Envoi de la première vague dans cette requête (confié au runtime) ; un envoi refusé est remboursé par submitJob.
    await settled(ctx, Promise.all(items.map((it) => submitJob(ctx, it.prepared, it.job, r.balance).catch((e) => console.error('épisode : envoi', e.message)))))
  }
  const cur = (await getEpisode(db, ctx.uid, production.id, epId)) ?? started
  const next = await advanceStills(ctx, db, cur, { production, own: cur.request_id === requestId })
  return out(202, { episode: await show(next), balance: (await ctx.acct('/balance')).balance, cost: remaining, mode })
}
