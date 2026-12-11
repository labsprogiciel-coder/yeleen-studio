import { Hono } from 'hono'
import { VIDEO_MODELS } from '@studio/catalog'
import { LIMITS, PLAN_TEXT_MAX, findVideoModel, inputIssues } from '@studio/catalog/template-slots'
import { INPUT_COLS, TEMPLATE_COLS, inputsOf, publicTemplate, templateRow, templateSnapshot } from './library.js'
import { mediaInfo } from './media.js'
import { badDuration } from './pricing.js'
import { templateKey } from './storage.js'
import { sameToken, seal, unseal } from './jobs.js'

/**
 * Administration des vidéos à refaire (Modèles, `/admin/templates`) : créer, modifier, publier ou retirer, réordonner, supprimer un
 * modèle, déposer ses fichiers dans R2 (sous `templates/<id>/`), et le voir comme l'application avant de le publier. Montée par
 * admin.js : la garde `/admin/*` d'index.js s'applique (comptes de ADMIN_USER_IDS). D1 seule fait foi : chaque changement est noté
 * dans `template_events` (qui, quand, quoi).
 *
 * Un modèle du générateur de vidéos a des entrées (`template_inputs`, voir templateSlots.js) ; un modèle Genjutsu a une source
 * (`template_genjutsu`) et ses rôles. Un brouillon peut être incomplet (ses problèmes sont rendus dans `issues`) ; un modèle publié
 * ne peut l'être : son enregistrement est refusé (422), et la publication exige zéro problème.
 */
const TOOLS = ['motion-transfer', 'object-swap']
// Problèmes qui rendent les entrées inutilisables : refusés même pour un brouillon. Les autres (capacités du modèle) sont montrés.
const STRUCTURAL = ['bad_inputs', 'bad_idx', 'bad_input', 'bad_kind', 'too_many_inputs']
const ID = /^[\w-]{1,80}$/
const CATEGORY = /^[a-z0-9-]{1,30}$/
const RATIO = /^(auto|\d{1,2}:\d{1,2})$/
const MB = 1024 * 1024
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime']
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const TYPES = {
  video: VIDEO_TYPES, source: VIDEO_TYPES,
  photo: IMAGE_TYPES, // image d'exemple d'un modèle Genjutsu (la photo qui a servi à fabriquer la vidéo résultat)
  input: [...IMAGE_TYPES, 'video/mp4', 'video/webm', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/ogg'],
}
/**
 * Taille maximale d'un fichier déposé : une image (entrée, image d'exemple `photo`), 10 Mo ; l'aperçu (rôle `video`) doit déjà être
 * léger ; une source ou une vidéo d'entrée, 100 Mo.
 */
export const maxUpload = (role, type) => (type.startsWith('image/') ? 10 * MB : type.startsWith('audio/') ? 15 * MB : role === 'video' ? 20 * MB : 100 * MB)
const STREAM_FROM = 25 * MB // au-delà, le corps va à R2 en flux, sans être chargé en mémoire (et la durée n'est pas mesurée)

const oneLine = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : null)
const isKey = (v) => typeof v === 'string' && v.startsWith('templates/') && !v.includes('..') && v.length <= 300
const rand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('')
/** Identifiant d'un nouveau modèle : son nom sans accents (a-z, 0-9, tirets, 40 caractères au plus) et 4 caractères aléatoires. */
export const slug = (name) => `${String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '') || 'modele'}-${rand(4)}`
/** Écriture R2 ; un corps en mémoire est renvoyé après une erreur passagère (0,3 s puis 0,9 s), un flux n'a qu'un essai. */
export async function putRetry(bucket, key, body, opts, waits = [300, 900]) {
  for (let n = 0; ; n++) {
    try { return await bucket.put(key, body, opts) } catch (e) {
      if (!(body instanceof ArrayBuffer) || n >= waits.length) throw e
      await new Promise((r) => setTimeout(r, waits[n]))
    }
  }
}
const parse = (v) => { try { return JSON.parse(v) } catch { return null } }

// Premiers octets attendus pour chaque type accepté : un fichier dont le contenu ne correspond pas à son type est refusé (415).
const at = (b, off, s) => [...s].every((ch, k) => b[off + k] === ch.charCodeAt(0))
const isoBmff = (b) => at(b, 4, 'ftyp')
const wav = (b) => at(b, 0, 'RIFF') && at(b, 8, 'WAVE')
const MAGIC = {
  'image/png': (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, k) => b[k] === x),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => at(b, 0, 'RIFF') && at(b, 8, 'WEBP'),
  'video/mp4': isoBmff, 'audio/mp4': isoBmff,
  'video/quicktime': (b) => ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].some((x) => at(b, 4, x)),
  'video/webm': (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  'audio/mpeg': (b) => at(b, 0, 'ID3') || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0),
  'audio/wav': wav, 'audio/x-wav': wav,
  'audio/ogg': (b) => at(b, 0, 'OggS'),
}
/** Le contenu (ses premiers octets) correspond-il au type annoncé ? */
export const magicOk = (type, bytes) => Boolean(MAGIC[type]?.(bytes))

/** Plans illisibles pour ce modèle : 1 à 4 plans { text (PLAN_TEXT_MAX caractères au plus), dur > 0 }, plusieurs seulement s'il sait enchaîner des plans. */
const badPlans = (plans, model) => !Array.isArray(plans) || !plans.length || plans.length > 4 || (plans.length > 1 && !model?.caps?.multiShot)
  || plans.some((p) => typeof p?.text !== 'string' || p.text.length > PLAN_TEXT_MAX || !(typeof p.dur === 'number' && Number.isFinite(p.dur) && p.dur > 0))
/** Source Genjutsu inutilisable : outil, vidéo source, durée (4 à 20 s), consigne et rôles (1 à 8). */
const genjutsuIncomplete = (g) => !TOOLS.includes(g.tool) || !isKey(g.sourceKey) || !(g.secs >= 4 && g.secs <= 20) || typeof g.prompt !== 'string' || !g.prompt.trim()
  || g.prompt.length > 10000 || !Array.isArray(g.roles) || !g.roles.length || g.roles.length > 8 || g.roles.some((r) => typeof r !== 'string' || !r.trim() || r.length > 120)

/** Problèmes d'un modèle (enregistré ou à enregistrer) : [] s'il peut être publié. */
export function templateIssues({ videoKey, modelId, plans, inputs, genjutsu }) {
  const out = videoKey ? [] : [{ code: 'no_video' }]
  if (genjutsu) return genjutsuIncomplete(genjutsu) ? [...out, { code: 'genjutsu_incomplete' }] : out
  const model = findVideoModel(modelId)
  if (!model) out.push({ code: 'model_removed' })
  else out.push(...inputIssues(model, inputs))
  if (badPlans(plans, model)) out.push({ code: 'bad_plans' })
  else {
    if (plans.some((p) => !p.text.trim())) out.push({ code: 'empty_plan' })
    // Durées : la règle du prix (pricing.js), pour chaque plan et pour leur somme (plusieurs plans). Un son impose la sienne.
    const c = model?.caps
    const total = plans.length > 1 ? plans.reduce((n, p) => n + Math.round(p.dur), 0) : plans[0].dur
    if (c && !c.duration.fromAudio && ((plans.length > 1 && plans.some((p) => badDuration(c, p.dur))) || badDuration(c, total))) out.push({ code: 'bad_duration' })
  }
  return out
}

/**
 * Problèmes des fichiers d'un modèle dans R2 (publication, enregistrement d'un modèle publié) : vidéo d'exemple, source Genjutsu et
 * fichiers fixes doivent exister (`missing_file`), et un fichier fixe doit être de la sorte de son entrée (`kind_mismatch`).
 */
export async function fileIssues(bucket, { videoKey, inputs, genjutsu, photoKey }) {
  if (!bucket) return []
  const files = [
    ...(videoKey ? [{ key: videoKey, kind: 'video' }] : []),
    ...(genjutsu?.sourceKey ? [{ key: genjutsu.sourceKey, kind: 'video' }] : []),
    ...(photoKey ? [{ key: photoKey, kind: 'image' }] : []), // facultative, mais vérifiée quand elle est donnée
    ...(inputs ?? []).filter((i) => i.mode === 'fixed' && i.file).map((i) => ({ key: i.file, kind: i.kind, idx: i.idx })),
  ]
  const heads = await Promise.all(files.map((f) => bucket.head(f.key)))
  return files.flatMap((f, n) => {
    const at = f.idx != null ? { idx: f.idx } : {}
    if (!heads[n]) return [{ code: 'missing_file', key: f.key, ...at }]
    const type = heads[n].httpMetadata?.contentType
    return type && !type.startsWith(`${f.kind}/`) ? [{ code: 'kind_mismatch', key: f.key, kind: f.kind, ...at }] : []
  })
}

/** Un modèle tel que l'administration le reçoit (toutes les données, adresses des fichiers comprises, et ses problèmes). */
export function adminView(t, rows, origin) {
  const url = (key) => (key ? `${origin}/files/${key}` : null)
  const genjutsu = t.g_tool ? { tool: t.g_tool, sourceKey: t.g_source_key, source: url(t.g_source_key), secs: t.g_secs, prompt: t.g_prompt, roles: parse(t.g_roles) } : null
  const plans = genjutsu ? [] : parse(t.plans)
  const inputs = genjutsu ? [] : inputsOf(t, rows)
  return {
    id: t.id, name: t.name, blurb: t.blurb ?? null, category: t.category, videoKey: t.video_key, video: url(t.video_key), modelId: t.model_id,
    plans: Array.isArray(plans) ? plans : [], resolution: t.resolution ?? null, ratio: t.ratio ?? null, sound: Boolean(t.sound), sort: t.sort,
    published: Boolean(t.published), createdAt: t.created_at,
    // Image d'exemple : Genjutsu seulement (voir readTemplate).
    photoKey: genjutsu ? t.photo_key ?? '' : '', photo: genjutsu ? url(t.photo_key) : null,
    inputs: inputs.map((i) => ({ ...i, ...(i.mode === 'fixed' && i.file ? { url: url(i.file) } : {}) })), genjutsu,
    issues: templateIssues({ videoKey: t.video_key, modelId: t.model_id, plans, inputs, genjutsu }),
  }
}

/**
 * Corps de PUT /admin/templates/:id, contrôlé et ramené à ce qui est enregistré : { data } ou { bad } (problèmes qui refusent
 * l'enregistrement même d'un brouillon : champ illisible, entrées inutilisables).
 */
export function readTemplate(b) {
  const bad = []
  const field = (f, extra = {}) => bad.push({ code: 'invalid_field', field: f, ...extra })
  const name = oneLine(b.name)
  if (!name || name.length > 80) field('name')
  const blurb = b.blurb == null ? null : oneLine(b.blurb) || null
  if ((b.blurb != null && typeof b.blurb !== 'string') || (blurb && blurb.length > 160)) field('blurb')
  if (typeof b.category !== 'string' || !CATEGORY.test(b.category)) field('category')
  const videoKey = b.videoKey ?? ''
  if (videoKey !== '' && !isKey(videoKey)) field('videoKey')
  if (typeof b.sound !== 'boolean') field('sound')
  // Image d'exemple (facultative) : contrôlée comme videoKey ; gardée pour un modèle Genjutsu seulement. Celle d'un modèle du
  // générateur vidéo est ignorée (et retirée à l'enregistrement), comme les données Genjutsu quand on passe de l'un à l'autre.
  const photoKey = b.photoKey ?? ''
  if (photoKey !== '' && !isKey(photoKey)) field('photoKey')
  const base = { name, blurb, category: b.category, videoKey, sound: b.sound === true }

  if (b.genjutsu != null) {
    const g = b.genjutsu
    if (typeof g !== 'object') { field('genjutsu'); return { bad } }
    if (!TOOLS.includes(g.tool)) field('genjutsu.tool')
    const sourceKey = g.sourceKey ?? ''
    if (sourceKey !== '' && !isKey(sourceKey)) field('genjutsu.sourceKey')
    const secs = g.secs ?? 0
    if (typeof secs !== 'number' || !Number.isFinite(secs) || secs < 0 || secs > 20) field('genjutsu.secs')
    const prompt = g.prompt ?? ''
    if (typeof prompt !== 'string' || prompt.length > 10000) field('genjutsu.prompt')
    const roles = Array.isArray(g.roles) ? g.roles.map(oneLine) : null
    if (!roles || roles.length > 8 || roles.some((r) => r == null || r.length > 120)) field('genjutsu.roles')
    if (b.ratio != null && (typeof b.ratio !== 'string' || !RATIO.test(b.ratio))) field('ratio')
    if (bad.length) return { bad }
    return { data: { ...base, modelId: g.tool, plans: [], resolution: null, ratio: b.ratio ?? null, inputs: [], genjutsu: { tool: g.tool, sourceKey, secs, prompt, roles }, photoKey } }
  }

  const model = findVideoModel(b.modelId)
  if (!model) bad.push({ code: 'unknown_model' })
  if (badPlans(b.plans, model ?? { caps: { multiShot: true } })) bad.push({ code: 'bad_plans' })
  const c = model?.caps ?? {}
  if (model && b.resolution != null && !c.resolutions?.includes(b.resolution)) field('resolution')
  if (model && b.ratio != null && b.ratio !== 'auto' && !c.ratios?.includes(b.ratio)) field('ratio')
  if (!Array.isArray(b.inputs)) { bad.push({ code: 'bad_inputs' }); return { bad } }
  // Contrôle de forme seulement : il ne dépend pas du modèle (d'où un modèle quelconque si celui-ci est inconnu).
  const shape = inputIssues(model ?? VIDEO_MODELS[0], b.inputs).filter((i) => STRUCTURAL.includes(i.code))
  if (shape.length) { bad.push(...shape); return { bad } }
  const inputs = [...b.inputs].sort((x, y) => x.idx - y.idx).map((i) => {
    const at = { idx: i.idx }
    if (i.mode === 'fixed') {
      if (i.file != null && !isKey(i.file)) field('inputs.file', at)
      return { idx: i.idx, slot: i.slot, kind: i.kind, mode: 'fixed', ...(i.file ? { file: i.file } : {}), optional: false }
    }
    if (i.mode === 'user') {
      const label = i.label == null ? '' : oneLine(i.label)
      if (label == null || label.length > LIMITS.label) field('inputs.label', at)
      if (i.optional != null && typeof i.optional !== 'boolean') field('inputs.optional', at)
      return { idx: i.idx, slot: i.slot, kind: i.kind, mode: 'user', ...(label ? { label } : {}), optional: i.optional === true }
    }
    const prompt = i.prompt ?? ''
    if (typeof prompt !== 'string' || prompt.length > LIMITS.prompt) field('inputs.prompt', at)
    if (i.from != null && !Number.isInteger(i.from)) field('inputs.from', at)
    return { idx: i.idx, slot: i.slot, kind: i.kind, mode: 'generated', ...(prompt ? { prompt } : {}), ...(i.from != null ? { from: i.from } : {}), optional: false }
  })
  if (bad.length) return { bad }
  return { data: { ...base, modelId: b.modelId, plans: b.plans.map((p) => ({ text: p.text, dur: p.dur })), resolution: b.resolution ?? null, ratio: b.ratio ?? null, inputs, genjutsu: null, photoKey: '' } }
}

const origin = (c) => new URL(c.req.url).origin
const gone = (c) => c.json({ error: 'not_found' }, 404)
// ON CONFLICT(id) DO NOTHING (et non OR IGNORE) : seul l'identifiant déjà pris est ignoré (ticket déjà utilisé) ; une ligne qui
// viole une autre contrainte (action inconnue, auteur absent) lève toujours une erreur.
const insertEvent = (db, { id = crypto.randomUUID(), actor, templateId, action, detail = null }) =>
  db.prepare('INSERT INTO template_events (id, at, actor, template_id, action, detail) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO NOTHING')
    .bind(id, Date.now(), actor, templateId, action, detail == null ? null : JSON.stringify(detail)).run()
/** Note un changement dans `template_events`. Fait après le changement : une panne de D1 ici est journalisée, rien n'est défait. */
const log = async (c, templateId, action, detail = null, actor = c.get('uid')) => {
  try {
    await insertEvent(c.env.DB, { actor, templateId, action, detail })
  } catch (e) {
    console.error('modèles : journal non écrit (D1)', templateId, action, e.message)
  }
}
/** Identifiant de la ligne du journal d'un enregistrement parti de la version `rev` (unique : voir PUT /admin/templates/:id). */
const saveEvent = (t, rev) => `save:${t.id}:${t.created_at}:${rev}`
/** L'erreur levée quand cet identifiant est déjà pris (D1 : « UNIQUE constraint failed: template_events.id … SQLITE_CONSTRAINT »). */
const savedAlready = (e) => [e?.message, e?.cause?.message].some((m) => /UNIQUE constraint failed: template_events\.id\b/.test(m ?? ''))
const roleOk = (role) => typeof role === 'string' && Object.hasOwn(TYPES, role)
const cleanName = (v) => (typeof v === 'string' ? v : '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120)
/** Type et longueur annoncés d'un dépôt, contrôlés comme POST /:id/files : la réponse de refus, ou null. */
const uploadRefusal = (c, role, type, length) => {
  if (!TYPES[role].includes(type)) return c.json({ error: 'unsupported_type' }, 415)
  if (!length) return c.json({ error: 'length_required' }, 411)
  const max = maxUpload(role, type)
  return length > max ? c.json({ error: 'too_large', max }, 413) : null
}

/**
 * Écriture d'un fichier déposé (corps de la requête), commune à POST /admin/templates/:id/files et au dépôt par ticket : clé neuve,
 * contenu contrôlé par ses premiers octets, écriture R2 (renvoyée après une erreur passagère si le corps est en mémoire), modèle
 * toujours là, durée d'une source, journal. `eventId` (dépôt par ticket) : identifiant imposé de la ligne du journal, qui prouve
 * l'usage unique du ticket ; déjà prise (ticket rejoué en même temps), le fichier est effacé et le dépôt refusé (409). `limit` : taille
 * maximale du ticket, contrôlée aussi sur l'objet écrit (pas seulement sur l'en-tête content-length).
 */
async function storeUpload(c, { t, role, type, length, name, actor, eventId = null, limit = Infinity }) {
  const bucket = c.env.FILES
  const max = Math.min(maxUpload(role, type), limit)
  const key = templateKey(t.id, rand(12), type)
  const body = length > STREAM_FROM ? c.req.raw.body : await c.req.arrayBuffer()
  // Contenu contrôlé par ses premiers octets : avant l'écriture quand il est en mémoire, relu dans R2 après l'écriture d'un flux.
  if (body instanceof ArrayBuffer && body.byteLength && !magicOk(type, new Uint8Array(body, 0, Math.min(16, body.byteLength)))) return c.json({ error: 'unsupported_type' }, 415)
  // R2 répond parfois « internal error (10001) » : un corps en mémoire est renvoyé (3 essais) ; un flux ne peut pas être relu.
  let stored
  try { stored = await putRetry(bucket, key, body, { httpMetadata: { contentType: type } }) } catch (e) {
    console.error('template upload: R2 put failed', t.id, role, e?.message)
    return c.json({ error: 'storage_error' }, 503)
  }
  const size = stored?.size ?? length
  if (!size || size > max) { await bucket.delete(key); return c.json({ error: size ? 'too_large' : 'empty', ...(size ? { max } : {}) }, size ? 413 : 400) }
  if (!(body instanceof ArrayBuffer)) {
    const head = await bucket.get(key, { range: { offset: 0, length: 16 } })
    const first = head ? new Uint8Array(await new Response(head.body).arrayBuffer()).subarray(0, 16) : new Uint8Array()
    if (!magicOk(type, first)) { await bucket.delete(key); return c.json({ error: 'unsupported_type' }, 415) }
  }
  // Modèle supprimé pendant le dépôt : le fichier ne doit pas lui survivre.
  if (!(await templateRow(c.env.DB, t.id))) { await bucket.delete(key); return gone(c) }
  // Source Genjutsu : sa durée fixe le prix ; mesurée ici quand le fichier est en mémoire (MP4, MOV), sinon l'éditeur la demande.
  const secs = role === 'source' && body instanceof ArrayBuffer ? mediaInfo(body, type)?.secs : undefined
  const detail = { role, key, size, contentType: type, ...(name ? { name } : {}) }
  if (eventId) {
    // Ticket : la ligne du journal est la preuve d'usage. Sans elle (D1 en panne, ou ticket déjà utilisé), le fichier ne reste pas.
    let changes
    try { changes = (await insertEvent(c.env.DB, { id: eventId, actor, templateId: t.id, action: 'upload', detail })).meta?.changes } catch (e) {
      console.error('modèles : journal du dépôt non écrit (D1)', t.id, e.message)
    }
    if (!changes) { await bucket.delete(key); return changes === 0 ? c.json({ error: 'ticket_used' }, 409) : c.json({ error: 'db_unavailable' }, 503) }
  } else await log(c, t.id, 'upload', detail, actor)
  return c.json({ key, url: `${origin(c)}/files/${key}`, size, contentType: type, ...(secs > 0 ? { secs } : {}) }, 201)
}

/*
 * Ticket de dépôt : un gros fichier (100 Mo sur une connexion lente) met des minutes à arriver, bien plus que la vie du jeton de
 * session Clerk (environ 60 s), vérifié quand la requête arrive à l'API. L'éditeur demande donc d'abord, avec son jeton de session,
 * un ticket (POST /admin/templates/:id/uploads), puis envoie le fichier sans jeton de session à l'adresse rendue
 * (POST /template-uploads/:id, en-tête `authorization: Ticket <ticket>` : jamais dans l'adresse, gardée par les journaux du Worker).
 * Le ticket est chiffré et authentifié (AES-256-GCM, clé tirée de WEBHOOK_SECRET par HKDF, usage distinct du webhook fal) : il porte
 * le modèle, le rôle, le type, la taille maximale, l'administrateur, l'échéance (`ticketTtl`) et un nonce aléatoire. Il ne sert
 * qu'une fois : la ligne `upload` du journal a pour identifiant `ticket:<nonce>`.
 */
export const TICKET_TTL = 30 * 60_000 // durée minimale
export const TICKET_TTL_MAX = 4 * 3600_000
const TICKET_RATE = 20 * 1024 // octets par seconde : connexion lente supposée
/** Durée d'un ticket : 30 minutes, ou le temps d'envoyer `size` octets à 20 Ko/s (100 Mo : environ 85 min), 4 heures au plus. */
export const ticketTtl = (size) => Math.min(TICKET_TTL_MAX, Math.max(TICKET_TTL, Math.ceil(size / TICKET_RATE) * 1000))
const ticketOf = (c) => /^Ticket ([\w-]+)$/.exec(c.req.header('authorization') ?? '')?.[1]
const TICKET_INFO = 'yeleen template upload ticket v1'
const TICKET_MAX = 2048 // longueur maximale du ticket dans l'adresse
const ticketEvent = (nonce) => `ticket:${nonce}`

/** Ticket opaque pour ce dépôt. */
export const sealTicket = (secret, p) => seal(secret, TICKET_INFO, { t: p.templateId, r: p.role, c: p.type, s: p.size, u: p.uid, e: p.expires, n: p.nonce, f: p.name || '' })

/** Contenu d'un ticket de `sealTicket`, ou null s'il est faux, retouché, d'un autre secret ou d'un autre usage (échéance non contrôlée). */
export async function openTicket(secret, token) {
  const v = await unseal(secret, TICKET_INFO, token, TICKET_MAX)
  if (!v || typeof v !== 'object' || ![v.t, v.r, v.c, v.u, v.n].every((x) => typeof x === 'string' && x) || !Number.isSafeInteger(v.s) || !Number.isSafeInteger(v.e)) return null
  return { templateId: v.t, role: v.r, type: v.c, size: v.s, uid: v.u, expires: v.e, nonce: v.n, name: typeof v.f === 'string' ? v.f : '' }
}

/**
 * Dépôt par ticket (`/template-uploads`), hors de la garde Clerk (voir OPEN dans index.js) : le ticket tient lieu de jeton de session.
 * `isAdminId(env, uid)` : l'administrateur du ticket l'est-il toujours ?
 */
export function templateUploadApp({ isAdminId }) {
  const u = new Hono()
  u.use('*', async (c, next) => { await next(); c.header('cache-control', 'no-store') })
  u.post('/:id', async (c) => {
    const secret = c.env.WEBHOOK_SECRET
    if (!secret) return c.json({ error: 'uploads_not_configured' }, 503) // sans secret, aucun ticket ne peut être vérifié
    const tk = await openTicket(secret, ticketOf(c))
    const id = c.req.param('id') ?? ''
    if (!tk || !sameToken(tk.templateId, id) || !roleOk(tk.role)) return c.json({ error: 'invalid_ticket' }, 403)
    if (Date.now() > tk.expires) return c.json({ error: 'ticket_expired' }, 403)
    if (!isAdminId(c.env, tk.uid)) return c.json({ error: 'forbidden' }, 403)
    // Déjà utilisé : refusé avant de lire le corps (un envoi simultané du même ticket est arrêté à l'écriture du journal).
    let used
    try { used = await c.env.DB.prepare('SELECT 1 AS x FROM template_events WHERE id = ?1').bind(ticketEvent(tk.nonce)).first() } catch {
      return c.json({ error: 'db_unavailable' }, 503)
    }
    if (used) return c.json({ error: 'ticket_used' }, 409)
    const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (type !== tk.type) return c.json({ error: 'unsupported_type' }, 415)
    const length = Number(c.req.header('content-length') ?? 0)
    const refused = uploadRefusal(c, tk.role, type, length)
    if (refused) return refused
    if (length > tk.size) return c.json({ error: 'too_large', max: tk.size }, 413)
    const t = ID.test(id) ? await templateRow(c.env.DB, id) : null
    if (!t) return gone(c)
    if (!c.env.FILES) return c.json({ error: 'storage_unavailable' }, 503)
    return storeUpload(c, { t, role: tk.role, type, length, name: tk.name, actor: tk.uid, eventId: ticketEvent(tk.nonce), limit: tk.size })
  })
  return u
}

export function adminTemplatesApp() {
  const a = new Hono()
  a.use('*', async (c, next) => { await next(); c.header('cache-control', 'no-store') }) // jamais gardé en cache : l'éditeur relit l'état réel

  const body = (c) => c.req.json().then((b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : {}), () => ({}))
  /** Le modèle `:id` (ligne D1), ou la réponse 404. */
  const load = async (c) => {
    const id = c.req.param('id')
    const t = ID.test(id ?? '') ? await templateRow(c.env.DB, id) : null
    return t ? { t } : { error: c.json({ error: 'not_found' }, 404) }
  }
  /** Le modèle `id` tel que l'administration le reçoit, ou null s'il a été supprimé entre-temps. */
  const view = async (c, id) => { const { t, rows } = await templateSnapshot(c.env.DB, id); return t ? adminView(t, rows, origin(c)) : null }
  const conflict = (c) => c.json({ error: 'conflict' }, 409)
  /** Version actuelle du modèle (créée à 0 au premier besoin). */
  const revision = async (db, id) => {
    await db.prepare('INSERT OR IGNORE INTO template_revisions (template_id, rev) VALUES (?1, 0)').bind(id).run()
    return (await db.prepare('SELECT rev FROM template_revisions WHERE template_id = ?1').bind(id).first())?.rev ?? 0
  }
  const reply = (c, v, status = 200) => (v ? c.json({ template: v }, status) : gone(c))

  // Tous les modèles, publiés ou non, dans l'ordre de la page Modèles.
  a.get('/', async (c) => {
    const db = c.env.DB
    // Une seule lecture (batch : même instantané), comme la liste publique.
    const [{ results }, { results: all }] = await db.batch([
      db.prepare(`SELECT ${TEMPLATE_COLS} FROM templates t LEFT JOIN template_genjutsu g ON g.template_id = t.id ORDER BY t.sort, t.created_at`).bind(),
      db.prepare(`SELECT ${INPUT_COLS} FROM template_inputs i ORDER BY i.template_id, i.idx`).bind(),
    ])
    const rows = new Map()
    for (const r of all) rows.set(r.template_id, [...(rows.get(r.template_id) ?? []), r])
    return c.json({ templates: results.map((t) => adminView(t, rows.get(t.id) ?? [], origin(c))) })
  })

  // Nouveau brouillon : un nom suffit ; le reste a des valeurs par défaut (Seedance 2.5, un plan vide de 5 s), à la fin de la liste.
  a.post('/', async (c) => {
    const name = oneLine((await body(c)).name)
    if (!name || name.length > 80) return c.json({ error: 'invalid_template', issues: [{ code: 'invalid_field', field: 'name' }] }, 400)
    const db = c.env.DB
    const id = slug(name)
    const { last } = await db.prepare('SELECT MAX(sort) AS last FROM templates').bind().first()
    await db.prepare(`INSERT INTO templates (id, name, blurb, category, video_key, image, model_id, plans, resolution, ratio, sound, photo, sort, published, created_at)
      VALUES (?1, ?2, NULL, 'autres', '', NULL, 'seedance-2-5', '[{"text":"","dur":5}]', NULL, NULL, 1, NULL, ?3, 0, ?4)`).bind(id, name, (last ?? -1) + 1, Date.now()).run()
    await log(c, id, 'create', { name })
    return reply(c, await view(c, id), 201)
  })

  // Nouvel ordre : la liste complète (ou partielle) des identifiants ; chaque modèle prend sa position.
  a.post('/order', async (c) => {
    const ids = (await body(c)).ids
    if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || ids.some((x) => typeof x !== 'string' || !ID.test(x)) || new Set(ids).size !== ids.length) return c.json({ error: 'invalid_ids' }, 400)
    const db = c.env.DB
    const known = new Set((await db.prepare('SELECT id FROM templates').bind().all()).results.map((r) => r.id))
    const missing = ids.filter((x) => !known.has(x))
    if (missing.length) return c.json({ error: 'unknown_template', ids: missing }, 400)
    await db.batch(ids.map((x, i) => db.prepare('UPDATE templates SET sort = ?2 WHERE id = ?1').bind(x, i))) // tout ou rien
    await log(c, '*', 'order', { ids })
    return c.json({ ok: true })
  })

  a.get('/:id', async (c) => {
    const { t, error } = await load(c)
    return error ?? reply(c, await view(c, t.id))
  })

  // Tel que l'application le recevra (GET /templates), publié ou non : pour « Essayer sur mon compte » (Cinéma, ?tpl=<id>).
  a.get('/:id/preview', async (c) => {
    const id = c.req.param('id')
    const { t, rows } = ID.test(id ?? '') ? await templateSnapshot(c.env.DB, id) : { t: null }
    if (!t) return gone(c)
    const out = publicTemplate(t, rows, origin(c))
    return out ? c.json({ template: out }) : c.json({ error: 'invalid_template', issues: adminView(t, rows, origin(c)).issues }, 422)
  })

  // Enregistrement complet. Les entrées sont remplacées (elles font foi : `image` et `photo` sont vidées) ; passer de l'un à l'autre
  // (générateur ↔ Genjutsu) retire les données de l'autre forme.
  a.put('/:id', async (c) => {
    const db = c.env.DB
    const id = c.req.param('id')
    const rev = ID.test(id ?? '') ? await revision(db, id) : 0 // lue avant le modèle : une version plus récente fait échouer l'écriture
    const { t, error } = await load(c)
    if (error) return error
    const { data, bad } = readTemplate(await body(c))
    if (bad) return c.json({ error: 'invalid_template', issues: bad }, 400)
    const issues = templateIssues(data)
    if (t.published) issues.push(...await fileIssues(c.env.FILES, data))
    if (t.published && issues.length) return c.json({ error: 'invalid_template', issues }, 422) // publié : il doit rester utilisable
    // Une seule transaction (batch : tout ou rien, une requête qui échoue défait les autres). 1. La version passe de `rev` à `rev + 1`
    // si la version et l'état publié sont encore ceux qui ont été contrôlés. 2. Si la version vaut alors `rev + 1`, la ligne du journal
    // de cet enregistrement est insérée sous un identifiant propre à sa version de départ (`save:<modèle>:<création>:<rev>`), par un
    // INSERT simple : la version ne passe à `rev + 1` que par un enregistrement parti de `rev`, qui a inséré cette ligne dans la même
    // transaction. Un enregistrement concurrent parti de la même version, arrivé après, trouve donc `rev + 1` et l'identifiant déjà
    // pris : contrainte UNIQUE, tout le batch est défait, rien n'est écrit (409). Si la version a encore bougé (ou si l'état publié a
    // changé, ou le modèle a disparu), la ligne n'est pas insérée et 3. aucune autre requête n'agit (toutes exigent `rev + 1`).
    // La version d'un identifiant survit à la suppression (elle ne repart jamais en arrière : un modèle recréé sous le même identifiant
    // continue la numérotation ; `created_at` dans l'identifiant en plus, si la ligne de version a quand même été perdue : ancienne
    // version de l'API pendant un déploiement). Toutes les requêtes exigent
    // aussi le modèle chargé (même `created_at`) : un enregistrement parti de l'ancien modèle n'écrit jamais dans le nouveau.
    const next = rev + 1
    const born = Number(t.created_at)
    if (!Number.isSafeInteger(born)) throw new Error(`modèle ${t.id} : created_at invalide`)
    const same = `EXISTS (SELECT 1 FROM templates WHERE id = ?1 AND created_at = ${born})`
    const mine = `${same} AND EXISTS (SELECT 1 FROM template_revisions WHERE template_id = ?1 AND rev = ${next})`
    const alive = `WHERE ${mine}`
    const g = data.genjutsu
    let bump
    try {
      [bump] = await db.batch([
        db.prepare(`UPDATE template_revisions SET rev = ?4 WHERE template_id = ?1 AND rev = ?2
          AND EXISTS (SELECT 1 FROM templates WHERE id = ?1 AND created_at = ${born} AND published = ?3)`).bind(t.id, rev, t.published ? 1 : 0, next),
        db.prepare(`INSERT INTO template_events (id, at, actor, template_id, action, detail) SELECT ?2, ?3, ?4, ?1, 'update', ?5 ${alive}`)
          .bind(t.id, saveEvent(t, rev), Date.now(), c.get('uid'), JSON.stringify({ issues: issues.length })),
        db.prepare(`UPDATE templates SET name = ?2, blurb = ?3, category = ?4, video_key = ?5, image = NULL, model_id = ?6, plans = ?7, resolution = ?8, ratio = ?9,
          sound = ?10, photo = NULL WHERE id = ?1 AND ${mine}`).bind(t.id, data.name, data.blurb, data.category, data.videoKey, data.modelId, JSON.stringify(data.plans),
          data.resolution, data.ratio, data.sound ? 1 : 0),
        db.prepare(`DELETE FROM template_inputs WHERE template_id = ?1 AND ${mine}`).bind(t.id),
        ...data.inputs.map((i) => db.prepare(`INSERT INTO template_inputs (template_id, idx, slot, kind, mode, file_key, label, optional, prompt, from_idx)
          SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 ${alive}`).bind(t.id, i.idx, i.slot, i.kind, i.mode, i.file ?? null, i.label ?? null, i.optional ? 1 : 0, i.prompt ?? null, i.from ?? null)),
        g ? db.prepare(`INSERT INTO template_genjutsu (template_id, tool, source_key, secs, prompt, roles) SELECT ?1, ?2, ?3, ?4, ?5, ?6 ${alive}
          ON CONFLICT (template_id) DO UPDATE SET tool = excluded.tool, source_key = excluded.source_key, secs = excluded.secs, prompt = excluded.prompt, roles = excluded.roles`)
          .bind(t.id, g.tool, g.sourceKey, g.secs, g.prompt, JSON.stringify(g.roles))
          : db.prepare(`DELETE FROM template_genjutsu WHERE template_id = ?1 AND ${mine}`).bind(t.id),
        data.photoKey ? db.prepare(`INSERT INTO template_photos (template_id, photo_key) SELECT ?1, ?2 ${alive}
          ON CONFLICT (template_id) DO UPDATE SET photo_key = excluded.photo_key`).bind(t.id, data.photoKey)
          : db.prepare(`DELETE FROM template_photos WHERE template_id = ?1 AND ${mine}`).bind(t.id),
      ])
    } catch (e) {
      if (!savedAlready(e)) throw e
      bump = null // version de départ déjà enregistrée par un autre : rien n'a été écrit
    }
    if (!bump?.meta?.changes) return (await templateRow(db, t.id)) ? conflict(c) : gone(c)
    return reply(c, await view(c, t.id))
  })

  // Publier (zéro problème, une vidéo d'exemple) ou retirer de la page Modèles (toujours permis).
  a.post('/:id/publish', async (c) => {
    const db = c.env.DB
    const id = c.req.param('id')
    const rev = ID.test(id ?? '') ? await revision(db, id) : 0 // lue avant le contrôle : un enregistrement entre-temps fait échouer l'écriture
    const { t, error } = await load(c)
    if (error) return error
    const { published } = await body(c)
    if (typeof published !== 'boolean') return c.json({ error: 'invalid_published' }, 400)
    if (published) {
      const v = await view(c, t.id)
      if (!v) return gone(c)
      const issues = [...v.issues, ...await fileIssues(c.env.FILES, v)]
      if (issues.length) return c.json({ error: 'invalid_template', issues }, 422)
      // Publié seulement si la version contrôlée est toujours la dernière (rien n'est publié, même un instant, sinon).
      // Et seulement le modèle contrôlé (même `created_at`) : pas un modèle recréé entre-temps sous le même identifiant.
      const r = await db.prepare(`UPDATE templates SET published = 1 WHERE id = ?1 AND created_at = ?3
        AND EXISTS (SELECT 1 FROM template_revisions WHERE template_id = ?1 AND rev = ?2)`).bind(t.id, rev, t.created_at).run()
      if (!r.meta?.changes) return (await templateRow(db, t.id)) ? conflict(c) : gone(c)
    } else await db.prepare('UPDATE templates SET published = 0 WHERE id = ?1').bind(t.id).run() // retrait : toujours permis
    await log(c, t.id, published ? 'publish' : 'unpublish')
    return reply(c, await view(c, t.id))
  })

  // Suppression définitive : fichiers R2 du dossier du modèle seulement (une autre clé peut être partagée), puis lignes D1 (une panne
  // de R2 en route laisse le modèle en place : on peut réessayer). Refusée (409) si un autre modèle cite un fichier de ce dossier.
  a.delete('/:id', async (c) => {
    const { t, error } = await load(c)
    if (error) return error
    const db = c.env.DB
    const prefix = `templates/${t.id}/`
    const users = (await db.prepare(`SELECT id FROM templates WHERE id != ?1 AND substr(video_key, 1, ?3) = ?2
      UNION SELECT template_id FROM template_inputs WHERE template_id != ?1 AND substr(file_key, 1, ?3) = ?2
      UNION SELECT template_id FROM template_genjutsu WHERE template_id != ?1 AND substr(source_key, 1, ?3) = ?2
      UNION SELECT template_id FROM template_photos WHERE template_id != ?1 AND substr(photo_key, 1, ?3) = ?2`).bind(t.id, prefix, prefix.length).all()).results
    if (users.length) return c.json({ error: 'files_in_use', templates: users.map((r) => r.id).sort() }, 409)
    const bucket = c.env.FILES
    const keys = []
    if (bucket) {
      // Toute la liste d'abord, puis les suppressions : une page suivante ne dépend pas de ce qui a déjà été effacé.
      let cursor
      do {
        const page = await bucket.list({ prefix, ...(cursor ? { cursor } : {}) })
        for (const o of page.objects ?? []) if (o.key.startsWith(prefix)) keys.push(o.key)
        cursor = page.truncated ? page.cursor : undefined
      } while (cursor)
      for (const k of keys) await bucket.delete(k)
    }
    await db.batch(['template_inputs', 'template_genjutsu', 'template_photos'].map((table) => db.prepare(`DELETE FROM ${table} WHERE template_id = ?1`).bind(t.id))
      .concat(db.prepare('DELETE FROM templates WHERE id = ?1').bind(t.id)))
    await log(c, t.id, 'delete', { name: t.name, files: keys.length })
    return c.json({ ok: true })
  })

  // Dépôt d'un fichier (corps brut, avec son type et sa longueur) : aperçu (`video`), source Genjutsu (`source`), image d'exemple
  // Genjutsu (`photo`) ou entrée fixe (`input`).
  // Il est écrit tel quel (aucune conversion) sous une clé neuve : remplacer un fichier, c'est en déposer un autre. Le jeton de session
  // doit encore être valable quand la requête arrive : l'éditeur passe désormais par un ticket (ci-dessous) ; gardé pour un ancien site.
  a.post('/:id/files', async (c) => {
    const role = c.req.query('role')
    if (!roleOk(role)) return c.json({ error: 'invalid_role' }, 400)
    const { t, error } = await load(c)
    if (error) return error
    if (!c.env.FILES) return c.json({ error: 'storage_unavailable' }, 503)
    const type = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const length = Number(c.req.header('content-length') ?? 0)
    const refused = uploadRefusal(c, role, type, length)
    if (refused) return refused
    return storeUpload(c, { t, role, type, length, name: cleanName(c.req.query('name')), actor: c.get('uid') })
  })

  // Ticket de dépôt (voir templateUploadApp) : { role, type, size, name } contrôlés comme le dépôt lui-même ; rend { url, ticket, expires }
  // (le ticket part dans l'en-tête `authorization: Ticket <ticket>`, pas dans l'adresse).
  a.post('/:id/uploads', async (c) => {
    const b = await body(c)
    if (!roleOk(b.role)) return c.json({ error: 'invalid_role' }, 400)
    const { t, error } = await load(c)
    if (error) return error
    if (!c.env.FILES) return c.json({ error: 'storage_unavailable' }, 503)
    const secret = c.env.WEBHOOK_SECRET
    if (!secret) return c.json({ error: 'uploads_not_configured' }, 503)
    const type = typeof b.type === 'string' ? b.type.split(';')[0].trim().toLowerCase() : ''
    const size = Number.isSafeInteger(b.size) && b.size > 0 ? b.size : 0
    const refused = uploadRefusal(c, b.role, type, size)
    if (refused) return refused
    const expires = Date.now() + ticketTtl(size)
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('')
    const k = await sealTicket(secret, { templateId: t.id, role: b.role, type, size, uid: c.get('uid'), expires, nonce, name: cleanName(b.name) })
    return c.json({ url: `${origin(c)}/template-uploads/${encodeURIComponent(t.id)}`, ticket: k, expires }, 201)
  })

  return a
}
