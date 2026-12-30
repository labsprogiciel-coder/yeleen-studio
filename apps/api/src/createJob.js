/**
 * Création et suivi d'une génération, sortis de la route `POST /jobs` et `GET /jobs/:id` (index.js) sans changement de comportement,
 * pour être appelés aussi par le serveur lui-même : les clips et les fusions d'un épisode (episodes.js), y compris depuis le webhook
 * de fal. Rien ici ne dépend de la requête HTTP : tout passe par un contexte
 * `ctx` = { env, uid, origin, admin, acct(path, body) (POST JSON au Durable Object du compte), read(path) (GET), waitUntil(promesse) }.
 * Les fonctions rendent { status, body } ; la route en fait la réponse.
 */
import { VIDEO_MODELS, audioBilledSecs, editBilledSecs, editTooLong } from '@studio/catalog'
import { findTool } from '@studio/catalog/tools'
import { slotTokens } from '@studio/catalog/template-slots'
import { englishPairs, englishRequest } from './english.js'
import { falClient } from './fal.js'
import { higgsfieldClient } from './higgsfield.js'
import { buildInput, endpointFor, runwareInput, shotsFit } from './inputs.js'
import { advanceJob, isActive, providerCancel, sealWebhook } from './jobs.js'
import { templateSource, videoTemplate } from './library.js'
import { mediaInfo } from './media.js'
import { checkedText, isBlocked } from './moderation.js'
import { priceJob } from './pricing.js'
import { runwareClient } from './runware.js'

export const onRunware = (model) => model.provider === 'runware' // voir le catalogue : Seedance 2.5, Kling 3.0, Veo 3.1 Lite
export const onHiggsfield = (model) => model.provider === 'higgsfield' // Soul 2, Soul Cinema, Soul Standard (image), Cinema Studio 4.0 (vidéo), Genjutsu et Genjutsu Light (outils)
/** Le fournisseur d'un modèle est-il utilisable ici ? Sans clé Runware ou Higgsfield, ses modèles sont refusés avant tout débit. */
export const providerReady = (env, model) => !(onRunware(model) && !env.RUNWARE_KEY) && !(onHiggsfield(model) && !env.HIGGSFIELD_KEY)

/** Clé de demande valable : la même demande rejouée rend la même génération (voir `/job/reserve`). */
export const REQUEST_KEY = /^[\w.-]{8,80}$/

/**
 * Ce que la génération garde de sa demande, pour l'historique (copié dans D1, table `jobs`) : le texte (plans d'une vidéo séparés par « / »),
 * 2 000 caractères au plus, et les réglages (résolution, format, durée…) en JSON, sans les textes ni la clé de demande.
 */
export function requestOf(req, texts) {
  const { prompt, plans, requestId, kind, modelId, inputs, ...rest } = req
  const params = JSON.stringify({ ...rest, ...(plans ? { durations: plans.map((p) => p.dur) } : {}) })
  return { prompt: texts.map((t) => t.trim()).filter(Boolean).join(' / ').slice(0, 2000) || null, params: params.length <= 4000 ? params : null, secs: typeof req.secs === 'number' ? req.secs : null }
}

/**
 * Outil facturé pour une durée ou une résolution maximale (`maxSecs`, `maxP`) : chaque vidéo ou audio fourni doit avoir été
 * téléversé et mesuré par ce compte (POST /uploads) et rester dans ces limites. Sinon le prix débité ne couvrirait pas le coût.
 */
const measured = (ctx, url) => ctx.read(`/media/get?url=${encodeURIComponent(url)}`)
/** Durée d'un fichier fixe d'un modèle (clé R2), lue dans son en-tête ; null s'il manque ou si son format n'est pas mesuré. */
export async function fixedSecs(bucket, key) {
  try {
    const obj = await bucket?.get(key)
    return obj ? mediaInfo(await new Response(obj.body).arrayBuffer(), obj.httpMetadata?.contentType ?? '')?.secs ?? null : null
  } catch (e) {
    console.error('mesure du fichier fixe', e.message)
    return null
  }
}
/** Marge (ms) ajoutée à une durée mesurée : mediaInfo arrondit au dixième de seconde, et l'assemblage ne doit jamais couper une voix. */
export const MEASURE_PAD_MS = 100
const CBR_KBPS = 128 // voix ElevenLabs : mp3_44100_128 par défaut (inputs.js), débit constant
const MP3 = /^audio\/(mpeg|mp3)$/
const METADATA = 'fal-ai/ffmpeg-api/metadata' // réponse { media: { duration (s), … } } : PROVISOIRE, à confirmer par un appel réel
const METADATA_TIMEOUT = 20_000
const toMs = (secs) => (Number.isFinite(secs) && secs > 0 ? Math.ceil(secs * 1000) + MEASURE_PAD_MS : null)

/**
 * Durée d'une voix produite (une sortie de génération : { url, key?, contentType? }), en millisecondes entières, pour placer les
 * images d'un épisode « Images + voix off ». Essais dans l'ordre :
 * 1. l'en-tête du fichier copié dans R2 (`key`), lu par mediaInfo ;
 * 2. sans copie dans R2 (`stored: false`, pas de `key`), l'en-tête du fichier lu à son adresse (fal) ;
 * 3. sa taille (dans R2, ou celle du fichier lu) au débit constant de la voix (mp3 seulement) ;
 * 4. les métadonnées de fal (ffmpeg-api/metadata, à partir de son adresse, publique).
 * La durée est arrondie à la milliseconde au-dessus, plus MEASURE_PAD_MS. Rend { ms }, ou { ms: null, bad: 1 } si tout échoue :
 * à garder tel quel (la voix compte alors comme manquante, la reprise la refait). Ne lève jamais.
 */
export async function measureAudio(env, output, { fetch: f = fetch } = {}) {
  const url = typeof output?.url === 'string' && /^https:\/\//.test(output.url) ? output.url : null
  const key = typeof output?.key === 'string' && output.key ? output.key : null
  const typeOf = (t) => (output?.contentType ?? t ?? 'audio/mpeg').split(';')[0].trim().toLowerCase()
  let size = null
  if (key && env.FILES) {
    try {
      const obj = await env.FILES.get(key)
      if (obj) {
        const buf = await new Response(obj.body).arrayBuffer()
        size = buf.byteLength
        const ms = toMs(mediaInfo(buf, typeOf(obj.httpMetadata?.contentType))?.secs)
        if (ms) return { ms }
      }
    } catch (e) { console.error('mesure de la voix (R2)', e.message) }
  }
  if (!key && url) {
    try {
      const res = await f(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = await res.arrayBuffer()
      size = buf.byteLength
      const ms = toMs(mediaInfo(buf, typeOf(res.headers.get('content-type')))?.secs)
      if (ms) return { ms }
    } catch (e) { console.error('mesure de la voix (adresse)', e.message) }
  }
  if (MP3.test(typeOf())) {
    if (size == null && key && env.FILES) {
      try { size = (await env.FILES.head(key))?.size ?? null } catch (e) { console.error('mesure de la voix (taille)', e.message) }
    }
    const ms = toMs(size > 0 ? (size * 8) / (CBR_KBPS * 1000) : null)
    if (ms) return { ms }
  }
  if (url && env.FAL_KEY) {
    try {
      const r = await falClient({ key: env.FAL_KEY, fetch: f }).run(METADATA, { media_url: url, extract_frames: false }, { timeout: METADATA_TIMEOUT })
      const ms = toMs(Number(r?.media?.duration ?? r?.duration))
      if (ms) return { ms }
    } catch (e) { console.error('mesure de la voix (fal)', e.message) }
  }
  return { ms: null, bad: 1 }
}

async function mediaIssue(ctx, tool, inputs) {
  if (!tool.maxSecs && !tool.maxP) return null
  for (const f of tool.inputs.filter((x) => x.type === 'video' || x.type === 'audio')) {
    const m = await measured(ctx, inputs[f.key])
    if (!m) return 'unmeasured_media'
    if (tool.maxSecs && m.secs > tool.maxSecs + 0.5) return 'media_too_long'
    if (tool.minSecs && !(m.secs >= tool.minSecs)) return 'media_too_short'
    if (tool.maxP && !(m.short > 0)) return 'unmeasured_media' // taille de l'image inconnue : rien ne garantit la résolution
    if (tool.maxP && m.short > tool.maxP) return 'media_too_large'
  }
  return null
}

/**
 * Fichiers d'une vidéo à refaire, dans l'ordre des entrées (la source d'une image créée ne va pas au modèle vidéo) : fixes → adresse
 * du modèle (sûre), fournies ou créées → adresse envoyée par l'application pour cet `idx`. Rend { files, trusted } ou { error }
 * (`template_input_missing` et son `idx` : entrée obligatoire absente).
 */
export function templateFiles(inputs, given, origin, texts = []) {
  const sent = new Map((Array.isArray(given) ? given : []).filter((x) => Number.isInteger(x?.idx) && typeof x.url === 'string').map((x) => [x.idx, x.url]))
  const files = {}
  const trusted = []
  const elements = []
  const references = []
  // Jetons « @Element2 », « @Image2 » : numérotés dans l'ordre de chaque famille. Une facultative omise ne doit être suivie d'aucune
  // autre de sa famille (sinon les suivantes changeraient de numéro) : la première omise est alors demandée.
  const family = (i) => (i.slot === 'element' ? 'element' : i.slot === 'reference' ? i.kind : null)
  const skipped = {}
  const tokens = slotTokens(inputs)
  const joined = texts.filter((x) => typeof x === 'string').join('\n')
  const cites = (tok) => new RegExp(`${tok}(?!\\d)`).test(joined)
  for (const i of [...inputs].sort((a, b) => a.idx - b.idx)) {
    if (i.slot === 'source') continue
    const f = family(i)
    let url
    if (i.mode === 'fixed') {
      if (!i.file) return { error: { error: 'template_input_missing', idx: i.idx } }
      url = `${origin}/files/${i.file}`
      trusted.push(url)
    } else {
      url = sent.get(i.idx)
      if (!url) {
        if (!(i.mode === 'user' && i.optional)) return { error: { error: 'template_input_missing', idx: i.idx } }
        // Omise mais citée par le texte (« @Element2 ») : le fournisseur recevrait un jeton sans fichier.
        if (tokens[i.idx] && cites(tokens[i.idx])) return { error: { error: 'template_input_missing', idx: i.idx } }
        if (f) skipped[f] ??= i.idx
        continue
      }
    }
    if (f && skipped[f] != null) return { error: { error: 'template_input_missing', idx: skipped[f] } }
    if (i.slot === 'start') files.startImageUrl = url
    else if (i.slot === 'end') files.endImageUrl = url
    else if (i.slot === 'audio') files.audioUrl = url
    else if (i.slot === 'element') elements.push({ kind: i.kind, url })
    else if (i.slot === 'reference') references.push({ kind: i.kind, url })
  }
  if (elements.length) files.elements = elements
  if (references.length) { files.references = references; files.task = 'reference' }
  return { files, trusted }
}

// `timeout` (délai dépassé, voir jobs.js) est présenté comme `provider` : c'est le message que l'interface connaît (« n'a pas répondu à temps »).
export const jobView = (job, extra = {}) => ({ jobId: job.id, status: job.status, outputs: job.outputs, failure: job.failure === 'timeout' ? 'provider' : job.failure, refund: job.refund ?? 0, ...extra })
const out = (status, body) => ({ status, body })

/**
 * Adresse du webhook fal d'une génération : `?k=<jeton opaque>` (compte et génération chiffrés, voir sealWebhook dans jobs.js), pour
 * que ni fal ni les journaux qui gardent l'adresse ne voient le compte. Sans WEBHOOK_SECRET, pas de webhook.
 */
async function falWebhook(ctx, origin, jobId) {
  if (!ctx.env.WEBHOOK_SECRET) return undefined
  return `${origin}/webhooks/fal?${new URLSearchParams({ k: await sealWebhook(ctx.env.WEBHOOK_SECRET, ctx.uid, jobId) })}`
}

/**
 * Demande lue, prix calculé par le serveur et contrôles faits, avant toute réservation : { req, sent, price, texts, tpl } (`sent` : la demande
 * telle qu'elle part au modèle, textes améliorés en anglais) ou { error:
 * { status, body } } (la réponse à rendre). `trusted` : adresses de fichiers fournies par le serveur lui-même (clips d'un épisode pour
 * sa fusion), acceptées comme des fichiers déposés ; jamais venues du client.
 */
export async function prepareJob(ctx, input, { trusted: serverTrusted = [] } = {}) {
  // `english` : la traduction des textes améliorés (voir english.js), jamais gardée avec la demande : l'historique montre le texte de l'utilisateur.
  let { english, ...req } = input
  const env = ctx.env
  // Vidéo à refaire par Genjutsu : la source (la vidéo du modèle), sa durée et la consigne viennent de D1 ; l'application ne fournit
  // que les photos (une par rôle, dans l'ordre) et la résolution.
  // Un administrateur essaie aussi les modèles non publiés (« Essayer sur mon compte »), facturés normalement.
  let tpl = null
  if (req.kind === 'tool' && req.template != null) {
    if (!env.DB) return { error: out(503, { error: 'db_unavailable' }) }
    tpl = await templateSource(env.DB, req.template, { unpublished: ctx.admin })
    if (!tpl || tpl.tool !== req.modelId) return { error: out(400, { error: 'unknown_template' }) }
    const images = req.inputs?.images
    if (!Array.isArray(images) || images.length !== tpl.roles.length) return { error: out(400, { error: 'invalid_file_url' }) }
    req.inputs = { images, resolution: req.inputs?.resolution, video: `${ctx.origin}/files/${tpl.sourceKey}`, prompt: tpl.prompt }
  }
  // Vidéo à refaire par le générateur de vidéos : ses entrées font foi. Les fichiers fixes sont ceux du modèle (servis par /files, sûrs) ;
  // l'application ne fournit que ses entrées à elle (`templateInputs`, adresses fal) ; tout autre fichier envoyé est ignoré.
  let trusted = tpl ? [req.inputs.video] : []
  if (req.kind === 'video' && req.template != null) {
    if (!env.DB) return { error: out(503, { error: 'db_unavailable' }) }
    const vt = await videoTemplate(env.DB, req.template, { unpublished: ctx.admin })
    if (!vt) return { error: out(400, { error: 'unknown_template' }) }
    if (req.modelId !== vt.modelId) return { error: out(400, { error: 'template_model_mismatch' }) }
    const built = templateFiles(vt.inputs, req.templateInputs, ctx.origin, Array.isArray(req.plans) ? req.plans.map((p) => p?.text) : [])
    if (built.error) return { error: out(400, built.error) }
    const { templateInputs, startImageUrl, endImageUrl, audioUrl, elements, references, task, ...rest } = req
    req = { ...rest, ...built.files }
    trusted = built.trusted
  }
  trusted = [...trusted, ...serverTrusted]
  // Vidéo dont la durée est celle de l'audio fourni : le prix suit la durée mesurée au téléversement (POST /uploads), jamais celle
  // qu'annonce l'application. Audio fixe d'un modèle (fichier du serveur) : mesuré dans R2 ; format non mesuré : durée maximale.
  const fromAudio = req.kind === 'video' ? VIDEO_MODELS.find((m) => m.id === req.modelId)?.caps.duration.fromAudio : null
  if (fromAudio && typeof req.audioUrl === 'string') {
    if (trusted.includes(req.audioUrl)) {
      const secs = await fixedSecs(env.FILES, req.audioUrl.slice(`${ctx.origin}/files/`.length))
      req = { ...req, secs: secs > 0 ? audioBilledSecs(fromAudio, secs) : fromAudio.max }
    } else {
      const m = await measured(ctx, req.audioUrl)
      if (!(m?.secs > 0)) return { error: out(400, { error: 'unmeasured_media' }) }
      // Au-dessus du maximum : même marge que les outils (un MP3 mesuré par ses trames dépasse un peu la durée qu'affiche le navigateur).
      if (m.secs < fromAudio.min - 0.05 || m.secs > fromAudio.max + 0.5) return { error: out(400, { error: 'invalid_duration' }) }
      req = { ...req, secs: audioBilledSecs(fromAudio, m.secs) }
    }
  }
  // Outil facturé à la seconde de sa source (Genjutsu) : la durée mesurée au téléversement fixe le prix (sans mesure : la durée maximale).
  const bySecs = req.kind === 'tool' && !tpl ? findTool(req.modelId)?.bySecs : null
  const src = bySecs && typeof req.inputs?.[bySecs] === 'string' ? await measured(ctx, req.inputs[bySecs]) : null
  // Vidéo à modifier (la première jointe, voir seedanceRunware) : la sortie dure autant qu'elle, sa durée mesurée fixe donc le prix.
  const edited = req.kind === 'video' && req.task === 'editing' && Array.isArray(req.references) ? req.references.find((r) => r?.kind === 'video') : null
  const clip = typeof edited?.url === 'string' ? await measured(ctx, edited.url) : null
  const range = VIDEO_MODELS.find((m) => m.id === req.modelId)?.caps.duration
  const sure = clip?.secs > 0 && clip.unsure === false // une mesure d'avant ce contrôle ne dit rien : le fichier est à renvoyer (l'application le fait à chaque envoi)
  if (sure && range) {
    if (editTooLong(range, clip.secs)) return { error: out(400, { error: 'invalid_duration' }) }
    req = { ...req, secs: editBilledSecs(range, clip.secs) }
  }
  const priced = { secs: tpl ? tpl.secs : (src ?? clip)?.secs, trusted }
  const price = priceJob(req, priced)
  if (!price.ok) return { error: out(400, { error: price.error }) }
  // Durée illisible ou douteuse (WebM, fichier d'ailleurs, en-tête plus court que les images) : refusée avant le débit, plutôt que facturée au maximum sans que l'écran l'ait dit.
  if (edited && !sure) return { error: out(400, { error: 'unmeasured_media' }) }
  const texts = req.kind === 'video' ? req.plans.map((p) => p.text)
    : req.kind === 'tool' ? price.model.inputs.filter((f) => f.type === 'text').map((f) => req.inputs?.[f.key] ?? '')
      : req.kind === 'workflow' ? Object.values(req.inputs ?? {}).filter((v) => typeof v === 'string') : [req.prompt ?? '']
  if (isBlocked(checkedText(req, texts))) return { error: out(422, { error: 'moderation' }) }
  // Ce que reçoit le modèle : le texte en anglais, contrôlé comme l'autre. Trop long pour le modèle : le texte de l'utilisateur part.
  // Outils : ceux d'image et de son (musique, ambiances, effets : une description) ; une vidéo peut dire son texte à voix haute, voir « Parler ». Le prix est celui du texte de l'utilisateur : une
  // traduction qui coûterait autre chose (prix au caractère) ne part pas.
  // Champs : les textes que l'on peut améliorer, jamais un fichier ni un texte à garder tel quel (`enhance: false`).
  const fields = !tpl && (req.kind === 'workflow' || (req.kind === 'tool' && ['image', 'audio'].includes(price.model.output))) ? price.model.inputs : []
  const keys = fields.filter((f) => f.type === 'text' && f.enhance !== false).map((f) => f.key)
  const translated = tpl || req.kind === 'audio' ? null : englishRequest(req, englishPairs(english), keys)
  const inEn = translated ? priceJob(translated, priced) : null
  const sent = inEn?.ok && inEn.cost === price.cost && shotsFit(price.model, translated) ? translated : req // un plan traduit serait coupé : l'original
  if (sent !== req && isBlocked([sent.prompt, ...(sent.plans ?? []).map((p) => p.text), ...keys.map((k) => sent.inputs?.[k])].filter((t) => typeof t === 'string').join('\n'))) return { error: out(422, { error: 'moderation' }) }
  // Garde-fou tant qu'il n'y a ni connexion ni plafond par compte : on refuse une seule demande très coûteuse.
  const cap = Number(env.MAX_JOB_COST ?? 600) // 600 : une vidéo Genjutsu de 20 s en 720p (environ 490 cauris) passe
  if (price.cost > cap) return { error: out(400, { error: 'too_expensive', max: cap }) }
  // Sans clé Runware, ses modèles sont refusés avant tout débit : les servir chez fal coûterait plus que leur prix au catalogue.
  if (onRunware(price.model) && !env.RUNWARE_KEY) return { error: out(503, { error: 'provider_unavailable' }) }
  if (onHiggsfield(price.model) && !env.HIGGSFIELD_KEY) return { error: out(503, { error: 'provider_unavailable' }) }
  if (req.kind === 'tool' && !tpl) { // la source d'un modèle est mesurée d'avance (template_genjutsu.secs)
    const issue = await mediaIssue(ctx, price.model, req.inputs ?? {})
    if (issue) return { error: out(400, { error: issue }) }
  }
  return { req, sent, price, texts, tpl }
}

/**
 * La génération telle qu'elle est réservée (`submitting` : pas encore envoyée au fournisseur). `id` : identifiant choisi d'avance
 * (clips et fusions d'un épisode, enregistrés dans D1 avant la réservation) ; `episode` : { production, ep, run } quand elle
 * appartient à un épisode (sa place est comptée à part, voir `/job/reserve`) ; `label` : son nom dans l'historique s'il n'a pas de texte.
 */
export function draftOf(ctx, { req, price, texts }, { id = crypto.randomUUID(), episode, label } = {}) {
  const provider = onRunware(price.model) ? 'runware' : onHiggsfield(price.model) ? 'higgsfield' : 'fal'
  const kept = requestOf(req, texts)
  return {
    id, kind: req.kind, modelId: price.model.id, provider, endpoint: endpointFor(price.model, req), cost: price.cost, count: price.count, status: 'IN_QUEUE',
    submitting: true, origin: ctx.origin, createdAt: Date.now(), ...kept, ...(label && !kept.prompt ? { prompt: label.slice(0, 2000) } : {}), ...(episode ? { episode } : {}),
  }
}

// Génération déjà enregistrée (même clé, ou terminée pendant l'envoi) : rendue avec son vrai statut, 202 si elle est encore active.
const existing = (job, cost, balance, extra = {}) => out(isActive(job) ? 202 : 200, { ...jobView(job), cost: job.cost ?? cost, balance, ...extra })

/**
 * Envoi d'une génération réservée au fournisseur, enregistrement, échec remboursé. Rend { status, body } : 202 { jobId, status, cost,
 * balance } ; 422 moderation ou 502 provider (remboursée) ; la génération enregistrée si elle a été échouée ou annulée entre-temps.
 * Une erreur imprévue (Durable Object injoignable) est levée.
 */
export async function submitJob(ctx, { req, sent = req, price }, draft, balance) {
  const { id, provider, endpoint } = draft
  let sub
  try {
    const withUser = { ...sent, count: price.count, endUserId: ctx.uid }
    sub = provider === 'runware' ? await runwareClient({ key: ctx.env.RUNWARE_KEY }).submit(runwareInput(price.model, withUser))
      : provider === 'higgsfield' ? await higgsfieldClient({ key: ctx.env.HIGGSFIELD_KEY }).submit(endpoint, buildInput(req.kind, price.model, withUser), { idempotencyKey: id })
      : await falClient({ key: ctx.env.FAL_KEY }).submit(endpoint, buildInput(req.kind, price.model, withUser), { webhookUrl: await falWebhook(ctx, draft.origin, id) })
  } catch (e) {
    console.error(`submit ${provider}`, e.message)
    const policy = e?.isContentPolicy === true // FalError, RunwareError ou HiggsfieldError
    // Remboursée et notée FAILED d'un coup : la génération existe, le nouvel essai de l'interface (même clé) et son suivi la retrouvent.
    const back = await ctx.acct('/job/fail', { jobId: id, failure: policy ? 'moderation' : 'provider' })
    return out(policy ? 422 : 502, { error: policy ? 'moderation' : 'provider', refunded: back.refunded ?? back.job?.refund ?? 0, balance: back.balance })
  }

  // Runware n'a pas de file visible ni d'annulation : la génération est « en cours » dès l'envoi (et une annulation n'est pas remboursée).
  const status = provider === 'runware' ? 'IN_PROGRESS' : 'IN_QUEUE'
  const { submitting, ...kept } = draft
  const job = { ...kept, status, ...(provider === 'runware' ? { startedAt: Date.now() } : {}), ...sub }
  let put
  try {
    put = await ctx.acct('/job/put', job)
  } catch (e) {
    await providerCancel(ctx.env, job) // jamais enregistrée : le réveil rembourse la réservation, on tente d'arrêter le fournisseur
    throw e
  }
  // Refusée : échouée par le réveil (envoi trop long) ou annulée par l'administration entre-temps, donc déjà remboursée.
  if (put.ok === false) {
    await providerCancel(ctx.env, job)
    return existing(put.job ?? job, price.cost, (await ctx.acct('/balance')).balance)
  }
  return out(202, { jobId: id, status, cost: price.cost, balance })
}

/** Confiée au runtime (waitUntil) puis attendue : jamais rejetée en route, l'erreur est rendue à l'appelant, qui la relance. */
export async function settled(ctx, p) {
  const work = p.then((res) => ({ res }), (err) => ({ err }))
  ctx.waitUntil(work)
  const done = await work
  if (done.err) throw done.err
  return done.res
}

/**
 * Soumission : contrôle du texte et prix serveur → débit → envoi au fournisseur du modèle (fal, Runware ou Higgsfield). Si l'envoi échoue,
 * remboursement immédiat. Rend { status, body }. Options (appels du serveur seulement) : `trusted` (voir prepareJob), `jobId`, `episode`,
 * `label` (voir draftOf), `max` (places actives, MAX_ACTIVE_JOBS par défaut), `hold` (fusion d'épisode : clé de sa réservation faite au
 * lancement de l'épisode, prise au lieu d'un nouveau débit, voir `/job/reserve`) et `strict` : la clé de demande (`req.requestId`) est
 * fabriquée par le serveur, une clé non conforme est une erreur (levée), jamais une demande sans dédoublonnage.
 */
export async function createJob(ctx, input, { trusted, jobId, episode, label, max, hold, strict = false } = {}) {
  const prepared = await prepareJob(ctx, input, { trusted })
  if (prepared.error) return prepared.error
  const { req, price } = prepared
  // Clé de demande : la même demande rejouée (double clic, nouvel essai après une coupure) ne coûte qu'une fois, et rend toujours la
  // même génération, même échouée (jamais un second envoi au fournisseur sous la même clé).
  const key = typeof req.requestId === 'string' && REQUEST_KEY.test(req.requestId) ? req.requestId : null
  if (strict && !key) throw new Error(`clé de demande interne non conforme : ${String(req.requestId).slice(0, 100)}`)
  // Réservation : la place, le débit et la génération (`submitting` : pas encore envoyée) sont écrits par une seule requête du compte.
  // Si la suite s'arrête quand même (Worker interrompu, erreur), le réveil du compte la fait échouer et la rembourse (voir SUBMIT_DEADLINE).
  const draft = draftOf(ctx, prepared, { id: jobId, episode, label })
  const r = await ctx.acct('/job/reserve', { key, max: max ?? Number(ctx.env.MAX_ACTIVE_JOBS ?? 6), job: draft, ...(hold ? { hold } : {}) })
  if (r.existing) return existing(r.job ?? { id: r.existing, status: 'IN_QUEUE' }, price.cost, r.balance, { deduped: true })
  // { error: 'too_many_active', max }, compte bloqué, ou { error: 'insufficient', missing } : le message que l'interface affiche déjà.
  // Fusion d'épisode dont la réservation n'est pas (ou plus) utilisable (`hold_pending`, `hold_unusable`) : 409, rien de débité.
  if (!r.ok) return out(r.error === 'account_blocked' ? 403 : r.error === 'too_many_active' ? 429 : String(r.error).startsWith('hold_') ? 409 : 402, r)

  // La suite (envoi au fournisseur, enregistrement, échec remboursé) est confiée à waitUntil : si le client coupe pendant l'envoi,
  // elle va quand même au bout, et la génération acceptée par le fournisseur est enregistrée et suivie (le nouvel essai avec la même
  // clé, ou l'historique, la retrouve) au lieu d'être remboursée par le réveil alors que le fournisseur la facture.
  // Limite : après la coupure, waitUntil ne laisse qu'environ 30 s. Un envoi qui traîne plus longtemps retombe sur le réveil
  // (SUBMIT_DEADLINE : échec et remboursement, sans annulation chez le fournisseur).
  return settled(ctx, submitJob(ctx, prepared, draft, r.balance))
}

/**
 * Suivi par l'interface (`GET /jobs/:id`) : on fait avancer la génération tant qu'elle est active (voir jobs.js ; le webhook et le
 * réveil du compte aussi). Rend { status, body }.
 */
export async function refreshJob(ctx, id) {
  const job = await ctx.read(`/job/get?id=${id}`)
  if (!job) return out(404, { error: 'not_found' })
  if (!isActive(job)) return out(200, jobView(job, { balance: (await ctx.acct('/balance')).balance }))
  try {
    const { job: next, balance, ...extra } = await advanceJob({ env: ctx.env, acct: ctx.acct, accountId: ctx.uid, origin: ctx.origin, job })
    return out(200, jobView(next, { ...extra, balance: balance ?? (await ctx.acct('/balance')).balance }))
  } catch (e) {
    console.error(`suivi ${job.provider ?? 'fal'}`, e.message) // erreur passagère : l'interface réessaiera
    return out(502, { error: 'upstream' })
  }
}
